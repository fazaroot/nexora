#[cfg(target_os = "android")]
pub fn status() -> Result<String, String> {
    call_biometric("status", None)
}

#[cfg(target_os = "android")]
pub fn enable(vault_key_base64: &str) -> Result<String, String> {
    call_biometric("enable", Some(vault_key_base64))
}

#[cfg(target_os = "android")]
pub fn unlock() -> Result<String, String> {
    call_biometric("unlock", None)
}

#[cfg(target_os = "android")]
pub fn disable() -> Result<String, String> {
    call_biometric("disable", None)
}

#[cfg(not(target_os = "android"))]
pub fn status() -> Result<String, String> {
    Ok(r#"{"available":false,"enabled":false,"error":"Biometric hanya tersedia di Android"}"#.to_string())
}

#[cfg(not(target_os = "android"))]
pub fn enable(_vault_key_base64: &str) -> Result<String, String> {
    Err("Biometric hanya tersedia di Android".to_string())
}

#[cfg(not(target_os = "android"))]
pub fn unlock() -> Result<String, String> {
    Err("Biometric hanya tersedia di Android".to_string())
}

#[cfg(not(target_os = "android"))]
pub fn disable() -> Result<String, String> {
    Err("Biometric hanya tersedia di Android".to_string())
}

#[cfg(target_os = "android")]
fn call_biometric(method: &str, arg: Option<&str>) -> Result<String, String> {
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
    let class_name = env.new_string("com.fazax.nexora.BiometricVault").map_err(|err| err.to_string())?;
    let clazz_object = env
        .call_method(&class_loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&class_name)])
        .map_err(|err| err.to_string())?
        .l()
        .map_err(|err| err.to_string())?;
    let clazz = JClass::from(clazz_object);

    let result = if let Some(value) = arg {
        let value_string = env.new_string(value).map_err(|err| err.to_string())?;
        env.call_static_method(
            &clazz,
            method,
            "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
            &[JValue::Object(&android_context), JValue::Object(&value_string)],
        )
    } else {
        env.call_static_method(&clazz, method, "(Landroid/content/Context;)Ljava/lang/String;", &[JValue::Object(&android_context)])
    }
    .map_err(|err| err.to_string())?
    .l()
    .map_err(|err| err.to_string())?;

    let result_string = JString::from(result);
    let value = env.get_string(&result_string).map_err(|err| err.to_string())?;
    Ok(value.to_string_lossy().into_owned())
}
