//! One Waraqa reader per process, created on demand and released on request (phones have little memory).

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::Instant;

use image::{DynamicImage, GrayImage, RgbaImage};
use serde_json::{json, Value};
use waraqa::{models, InferenceOptions, Model, Waraqa};

use crate::memory::peak_rss_bytes;

/// Largest image the interface accepts (bytes of pixels or of the encoded file).
const MAX_BYTES: usize = 256 * 1024 * 1024;

struct State {
    reader: Waraqa,
    threads: usize,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);

fn state() -> MutexGuard<'static, Option<State>> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

/// What `load` reports.
pub struct Loaded {
    pub json: String,
    /// False when the reader was already loaded (nothing was done).
    pub fresh: bool,
}

fn guarded<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|_| Err("Rust panic inside the OCR reader".into()))
}

/// Verifies `lines.onnx` and `v1.onnx` in `models_dir` (exact size and SHA-256 pinned by the official
/// crate) and loads them with the ONNX Runtime at `ort`. Calling it again is cheap.
pub fn load(models_dir: &Path, ort: &Path, threads: usize) -> Result<Loaded, String> {
    guarded(|| {
        let mut guard = state();
        if let Some(s) = guard.as_ref() {
            return Ok(Loaded { json: info(&s.reader, s.threads, 0), fresh: false });
        }
        let t0 = Instant::now();
        models::verify(Model::V1, models_dir).map_err(|e| format!("model files rejected: {e}"))?;
        let threads = threads.clamp(1, 8);
        let options = InferenceOptions { threads, ..InferenceOptions::default() };
        let reader = Waraqa::load_with_runtime(Model::V1, models_dir, ort, &options).map_err(|e| format!("cannot load Waraqa: {e}"))?;
        let json = info(&reader, threads, t0.elapsed().as_millis() as u64);
        *guard = Some(State { reader, threads });
        Ok(Loaded { json, fresh: true })
    })
}

fn info(reader: &Waraqa, threads: usize, load_ms: u64) -> String {
    json!({ "model": "v1", "version": reader.version(), "threads": threads, "loadMs": load_ms, "peakRssBytes": peak_rss_bytes() }).to_string()
}

pub fn is_loaded() -> bool {
    state().is_some()
}

/// Releases the ONNX sessions and their memory. The next `load` starts again.
pub fn close() {
    *state() = None;
}

fn page(image: &DynamicImage) -> Result<String, String> {
    let mut guard = state();
    let s = guard.as_mut().ok_or("Waraqa is not loaded")?;
    let t0 = Instant::now();
    let result = s.reader.recognize_page(image).map_err(|e| format!("Waraqa failed: {e}"))?;
    let mut value = serde_json::to_value(&result).map_err(|e| e.to_string())?;
    if let Value::Object(map) = &mut value {
        map.insert("ms".into(), json!(t0.elapsed().as_millis() as u64));
        map.insert("peakRssBytes".into(), json!(peak_rss_bytes()));
        map.insert("impl".into(), json!("native"));
    }
    Ok(value.to_string())
}

/// `channels` is 1 (grey) or 4 (RGBA, alpha already flattened on white by the caller).
pub fn read_raw(width: u32, height: u32, channels: u32, data: Vec<u8>) -> Result<String, String> {
    guarded(|| {
        let expected = (width as usize).checked_mul(height as usize).and_then(|n| n.checked_mul(channels as usize));
        if expected != Some(data.len()) || data.len() > MAX_BYTES {
            return Err("image size does not match its dimensions or is too large".into());
        }
        let image = match channels {
            1 => GrayImage::from_raw(width, height, data).map(DynamicImage::ImageLuma8),
            4 => RgbaImage::from_raw(width, height, data).map(DynamicImage::ImageRgba8),
            _ => return Err("channels must be 1 or 4".into()),
        };
        page(&image.ok_or("bad image buffer")?)
    })
}

/// A PNG (lossless) as written by the page. Transparency is flattened on white, like the JavaScript path does.
pub fn read_encoded(bytes: &[u8]) -> Result<String, String> {
    guarded(|| {
        if bytes.len() > MAX_BYTES {
            return Err("image file is too large".into());
        }
        let decoded = image::load_from_memory_with_format(bytes, image::ImageFormat::Png).map_err(|e| format!("cannot decode the page image: {e}"))?;
        let mut rgba = decoded.into_rgba8();
        for p in rgba.pixels_mut() {
            let a = u32::from(p[3]);
            if a < 255 {
                for c in &mut p.0[..3] {
                    *c = ((u32::from(*c) * a + 255 * (255 - a) + 127) / 255) as u8;
                }
                p[3] = 255;
            }
        }
        page(&DynamicImage::ImageRgba8(rgba))
    })
}
