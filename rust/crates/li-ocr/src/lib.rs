//! Image and OCR Core. Phase 1: only checks that the native ONNX Runtime can be loaded and offers
//! the API level waraqa-rs needs. No model is loaded and no page is read yet (Phase 2).

use std::ffi::{c_char, c_void, CStr};
use std::path::Path;

pub const MODULE: &str = "ocr";
/// `ort` in waraqa-rs v0.1.1 is built with the `api-31` feature.
pub const REQUIRED_API: u32 = 31;

#[repr(C)]
struct OrtApiBase {
    get_api: unsafe extern "system" fn(u32) -> *const c_void,
    get_version_string: unsafe extern "system" fn() -> *const c_char,
}

type OrtGetApiBase = unsafe extern "system" fn() -> *const OrtApiBase;

#[derive(Debug)]
pub struct OrtInfo {
    pub version: String,
    pub has_required_api: bool,
}

impl OrtInfo {
    pub fn to_json(&self) -> String {
        serde_json::json!({ "version": self.version, "api": REQUIRED_API, "apiAvailable": self.has_required_api }).to_string()
    }
}

/// Loads ONNX Runtime from `path` (a full path on Windows, so a system copy is never picked up;
/// the soname `libonnxruntime.so` on Android, resolved inside the app) and asks for its version.
/// The library stays loaded for the life of the process.
pub fn probe(path: &Path) -> Result<OrtInfo, String> {
    // SAFETY: the symbol and the layout of OrtApiBase are part of ONNX Runtime's stable C ABI.
    unsafe {
        let lib = libloading::Library::new(path).map_err(|e| format!("cannot load ONNX Runtime: {e}"))?;
        let entry = lib
            .get::<OrtGetApiBase>(b"OrtGetApiBase\0")
            .map_err(|e| format!("not an ONNX Runtime library: {e}"))?;
        let base = entry();
        if base.is_null() {
            return Err("OrtGetApiBase returned null".into());
        }
        let version = CStr::from_ptr(((*base).get_version_string)()).to_string_lossy().into_owned();
        // Asking for a newer API than the library has returns null (and prints a warning).
        let has_required_api = !((*base).get_api)(REQUIRED_API).is_null();
        std::mem::forget(lib);
        Ok(OrtInfo { version, has_required_api })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_library_is_an_error() {
        assert!(probe(Path::new("/no/such/onnxruntime")).is_err());
    }

    /// Runs when LI_ORT_LIB points at a real ONNX Runtime 1.31 library (set by CI).
    #[test]
    fn real_runtime_offers_api_31() {
        let Ok(path) = std::env::var("LI_ORT_LIB") else { return };
        let info = probe(Path::new(&path)).unwrap();
        assert!(info.version.starts_with("1.31."), "{}", info.version);
        assert!(info.has_required_api);
    }
}
