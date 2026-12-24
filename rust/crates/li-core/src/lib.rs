//! The one API both platforms call. Versioned: a breaking change means a new `API_VERSION`.

pub use li_background::{Job, Jobs, Outcome};
pub use li_ocr as ocr;

pub const API_VERSION: u32 = 1;

pub fn info_json() -> String {
    serde_json::json!({
        "api": API_VERSION,
        "core": env!("CARGO_PKG_VERSION"),
        "target": format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
        "modules": [li_document::MODULE, li_layout::MODULE, li_ocr::MODULE, li_search::MODULE, li_storage::MODULE, li_background::MODULE],
    })
    .to_string()
}

/// Document Core entry (JSON in, JSON out); same call on Windows and Android.
pub fn document_process(request: &str) -> Result<String, String> {
    li_document::process(request)
}

pub fn ort_probe_json(path: &std::path::Path) -> Result<String, String> {
    li_ocr::probe(path).map(|i| i.to_json())
}
