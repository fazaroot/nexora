#[cfg(target_os = "android")]
pub fn check() -> Result<String, String> {
    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::JavaVM;

    let context = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(context.vm().cast()) }.map_err(|err| err.to_string())?;
    let mut env = vm.attach_current_thread().map_err(|err| err.to_string())?;
    let android_context = unsafe { JObject::from_raw(context.context().cast()) };
    let class_loader = env.call_method(&android_context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[]).map_err(|err| err.to_string())?.l().map_err(|err| err.to_string())?;
    let class_name = env.new_string("com.fazax.nexora.LocationIntegrity").map_err(|err| err.to_string())?;
    let clazz_object = env.call_method(&class_loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&class_name)]).map_err(|err| err.to_string())?.l().map_err(|err| err.to_string())?;
    let clazz = JClass::from(clazz_object);
    let result = env.call_static_method(&clazz, "check", "(Landroid/content/Context;)Ljava/lang/String;", &[JValue::Object(&android_context)]).map_err(|err| err.to_string())?.l().map_err(|err| err.to_string())?;
    let result_string = JString::from(result);
    let value = env.get_string(&result_string).map_err(|err| err.to_string())?;
    Ok(value.to_string_lossy().into_owned())
}

#[cfg(not(target_os = "android"))]
pub fn check() -> Result<String, String> {
    Ok(r#"{"permission_granted":false,"status":"unavailable","message":"Anti Fake GPS hanya tersedia di Android","mock_apps":[]}"#.to_string())
}
