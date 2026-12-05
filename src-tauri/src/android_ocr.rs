#[cfg(target_os = "android")]
pub fn recognize_image(base64: &str) -> Result<String, String> {
    call_ocr("recognizeImage", &[base64])
}

#[cfg(target_os = "android")]
pub fn recognize_pdf(base64: &str, max_pages: usize) -> Result<String, String> {
    let max_pages_text = max_pages.to_string();
    call_ocr("recognizePdf", &[base64, &max_pages_text])
}

#[cfg(not(target_os = "android"))]
pub fn recognize_image(_base64: &str) -> Result<String, String> {
    Err("OCR hanya tersedia di Android".to_string())
}

#[cfg(not(target_os = "android"))]
pub fn recognize_pdf(_base64: &str, _max_pages: usize) -> Result<String, String> {
    Err("OCR hanya tersedia di Android".to_string())
}

#[cfg(target_os = "android")]
fn call_ocr(method: &str, args: &[&str]) -> Result<String, String> {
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
    let class_name = env.new_string("com.fazax.nexora.OcrEngine").map_err(|err| err.to_string())?;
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
    let signature = if args.len() == 1 {
        "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;"
    } else {
        "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;"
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
