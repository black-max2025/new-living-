//! JNI bridge used by the Kotlin class `com.livingideas.library.core.LiCoreNative`.

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::sync::OnceLock;

use jni::objects::{JClass, JObject, JString, JValue};
use jni::sys::{jboolean, jint, jstring};
use jni::JNIEnv;

fn jobs() -> &'static li_core::Jobs {
    static JOBS: OnceLock<li_core::Jobs> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}

/// Turns errors and panics into Java exceptions; a panic must never cross the JNI boundary.
fn guard<'l>(env: &mut JNIEnv<'l>, f: impl FnOnce(&mut JNIEnv<'l>) -> Result<String, String>) -> jstring {
    let result = catch_unwind(AssertUnwindSafe(|| f(env))).unwrap_or_else(|_| Err("Rust panic".into()));
    let message = match result.and_then(|s| env.new_string(s).map_err(|e| e.to_string())) {
        Ok(s) => return s.into_raw(),
        Err(m) => m,
    };
    if !env.exception_check().unwrap_or(true) {
        let _ = env.throw_new("java/lang/IllegalStateException", message);
    }
    std::ptr::null_mut()
}

fn text(env: &mut JNIEnv<'_>, s: &JString<'_>) -> Result<String, String> {
    env.get_string(s).map(Into::into).map_err(|e| e.to_string())
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_info<'l>(mut env: JNIEnv<'l>, _class: JClass<'l>) -> jstring {
    guard(&mut env, |_| Ok(li_core::info_json()))
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_documentProcess<'l>(mut env: JNIEnv<'l>, _class: JClass<'l>, request: JString<'l>) -> jstring {
    guard(&mut env, |env| {
        let request = text(env, &request)?;
        li_core::document_process(&request)
    })
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_ortProbe<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    library: JString<'l>,
) -> jstring {
    guard(&mut env, |env| {
        let library = text(env, &library)?;
        li_core::ort_probe_json(Path::new(&library))
    })
}

/// Blocking: call from a background thread. `listener.onStep(step, total)` runs on that thread.
#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_selfTest<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    id: JString<'l>,
    steps: jint,
    step_ms: jint,
    listener: JObject<'l>,
) -> jstring {
    guard(&mut env, |env| {
        let id = text(env, &id)?;
        let job = jobs().start(&id)?;
        let mut failed = None;
        let outcome = job.run(steps.max(0) as u32, step_ms.max(0) as u64, |i, n| {
            if failed.is_none() {
                let args = [JValue::Int(i as jint), JValue::Int(n as jint)];
                failed = env.call_method(&listener, "onStep", "(II)V", &args).err().map(|e| e.to_string());
            }
        });
        match failed {
            Some(e) => Err(e),
            None => Ok(outcome.as_str().to_owned()),
        }
    })
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_cancel<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    id: JString<'l>,
) -> jboolean {
    text(&mut env, &id).map(|id| jobs().cancel(&id)).unwrap_or(false).into()
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_cancelAll<'l>(_env: JNIEnv<'l>, _class: JClass<'l>) {
    jobs().cancel_all();
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_activeJobs<'l>(_env: JNIEnv<'l>, _class: JClass<'l>) -> jint {
    jobs().active() as jint
}

// ---- Waraqa (phase 2). Blocking: call from a background thread.

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_waraqaLoad<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    models_dir: JString<'l>,
    ort_library: JString<'l>,
    threads: jint,
) -> jstring {
    guard(&mut env, |env| {
        let (dir, lib) = (text(env, &models_dir)?, text(env, &ort_library)?);
        li_core::ocr::load(Path::new(&dir), Path::new(&lib), threads.max(1) as usize).map(|l| l.json)
    })
}

/// `png` is a lossless PNG of the page.
#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_waraqaRead<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    png: jni::objects::JByteArray<'l>,
) -> jstring {
    guard(&mut env, |env| {
        let bytes = env.convert_byte_array(&png).map_err(|e| e.to_string())?;
        li_core::ocr::read_encoded(&bytes)
    })
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_waraqaClose<'l>(_env: JNIEnv<'l>, _class: JClass<'l>) {
    li_core::ocr::close();
}

#[no_mangle]
pub extern "system" fn Java_com_livingideas_library_core_LiCoreNative_waraqaLoaded<'l>(_env: JNIEnv<'l>, _class: JClass<'l>) -> jboolean {
    li_core::ocr::is_loaded().into()
}
