#[cfg(target_os = "android")]
pub fn sync(alarms_json: &str) -> Result<String, String> {
    call_alarm("sync", &[alarms_json])
}

#[cfg(target_os = "android")]
pub fn status() -> Result<String, String> {
    call_alarm("status", &[])
}

#[cfg(target_os = "android")]
pub fn ringing_alarm() -> Result<String, String> {
    call_alarm("ringingAlarm", &[])
}

#[cfg(target_os = "android")]
pub fn stop_ringing() -> Result<String, String> {
    call_alarm("stopRinging", &[])
}

#[cfg(target_os = "android")]
pub fn request_permissions() -> Result<String, String> {
    call_alarm("requestAlarmPermissions", &[])
}

#[cfg(not(target_os = "android"))]
pub fn sync(_alarms_json: &str) -> Result<String, String> {
    Ok(unavailable_status())
}

#[cfg(not(target_os = "android"))]
pub fn status() -> Result<String, String> {
    Ok(unavailable_status())
}

#[cfg(not(target_os = "android"))]
pub fn ringing_alarm() -> Result<String, String> {
    Ok("{}".to_string())
}

#[cfg(not(target_os = "android"))]
pub fn stop_ringing() -> Result<String, String> {
    Ok(unavailable_status())
}

#[cfg(not(target_os = "android"))]
pub fn request_permissions() -> Result<String, String> {
    Ok(unavailable_status())
}

#[cfg(not(target_os = "android"))]
fn unavailable_status() -> String {
    r#"{"available":false,"exact_allowed":false,"notification_allowed":false,"full_screen_allowed":false,"scheduled_count":0,"next_trigger_at":null,"message":"Alarm native hanya tersedia di Android"}"#.to_string()
}

#[cfg(target_os = "android")]
fn call_alarm(method: &str, args: &[&str]) -> Result<String, String> {
    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::JavaVM;

    let context = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(context.vm().cast()) }.map_err(|err| err.to_string())?;
    let mut env = vm.attach_current_thread().map_err(|err| err.to_string())?;
    let android_context = unsafe { JObject::from_raw(context.context().cast()) };
    let class_loader = env
        .call_method(&android_context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
        .map_err(|err| err.to_string())?
        .l()
        .map_err(|err| err.to_string())?;
    let class_name = env.new_string("com.fazax.nexora.AlarmScheduler").map_err(|err| err.to_string())?;
    let clazz_object = env
        .call_method(&class_loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&class_name)])
        .map_err(|err| err.to_string())?
        .l()
        .map_err(|err| err.to_string())?;
    let clazz = JClass::from(clazz_object);

    let mut jstrings = Vec::new();
    for arg in args {
        jstrings.push(env.new_string(*arg).map_err(|err| err.to_string())?);
    }
    let mut values = vec![JValue::Object(&android_context)];
    for value in &jstrings {
        values.push(JValue::Object(value));
    }
    let signature = if args.is_empty() {
        "(Landroid/content/Context;)Ljava/lang/String;"
    } else {
        "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;"
    };
    let result = env
        .call_static_method(&clazz, method, signature, &values)
        .map_err(|err| err.to_string())?
        .l()
        .map_err(|err| err.to_string())?;
    let result_string = JString::from(result);
    let value = env.get_string(&result_string).map_err(|err| err.to_string())?;
    Ok(value.to_string_lossy().into_owned())
}
