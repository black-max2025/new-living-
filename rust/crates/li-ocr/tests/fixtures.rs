//! Native Waraqa must reproduce the official waraqa-rs reference output exactly (text, order, boxes).
//! Runs when LI_ORT_LIB, LI_WARAQA_MODELS, LI_WARAQA_PAGES and LI_WARAQA_FIXTURES are set (CI sets them).

use std::path::PathBuf;

use serde_json::Value;

// One reader per process: the tests must not overlap.
static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn env(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).map(PathBuf::from)
}

#[test]
fn matches_official_rust_fixtures() {
    let _lock = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let (Some(ort), Some(models), Some(pages), Some(fixtures)) =
        (env("LI_ORT_LIB"), env("LI_WARAQA_MODELS"), env("LI_WARAQA_PAGES"), env("LI_WARAQA_FIXTURES"))
    else {
        return;
    };
    let loaded = li_ocr::load(&models, &ort, 2).expect("load");
    assert!(loaded.fresh);
    for name in ["classical_clean", "footnotes", "modern_clean", "table", "two_columns"] {
        let png = std::fs::read(pages.join(format!("{name}.png"))).unwrap();
        let got: Value = serde_json::from_str(&li_ocr::read_encoded(&png).unwrap()).unwrap();
        let want: Value = serde_json::from_slice(&std::fs::read(fixtures.join(format!("rust-v1-{name}.json"))).unwrap()).unwrap();
        let (g, w) = (got["lines"].as_array().unwrap(), want["lines"].as_array().unwrap());
        assert_eq!(g.len(), w.len(), "{name}: line count");
        for (i, (a, b)) in g.iter().zip(w).enumerate() {
            assert_eq!(a["text"], b["text"], "{name}: line {i} text");
            assert_eq!(a["bounds"], b["bounds"], "{name}: line {i} bounds");
        }
        println!("{name}: {} lines identical, {} ms, peak {} MB", g.len(), got["ms"], got["peakRssBytes"].as_u64().unwrap() / 1048576);
    }
    li_ocr::close();
    assert!(!li_ocr::is_loaded());
}

#[test]
fn rejects_a_bad_models_directory() {
    let _lock = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    li_ocr::close();
    let dir = std::env::temp_dir().join("li-no-models");
    std::fs::create_dir_all(&dir).unwrap();
    assert!(li_ocr::load(&dir, std::path::Path::new("/none"), 1).is_err());
}
