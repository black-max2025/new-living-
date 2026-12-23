//! Separate process that hosts waraqa-rs on Windows with its own ONNX Runtime 1.31.
//! Protocol 1: one JSON object per line on stdin, one per line on stdout. Images are passed as file
//! paths (never inline). The process ends on "shutdown" or when stdin closes, so it cannot outlive the app.
//!
//! ops: probe | load {models, threads} | read {file, fmt: rgba|gray|png, w, h} | close | shutdown

use std::io::{BufRead, Read, Write};
use std::path::PathBuf;

use serde_json::{json, Value};

const PROTOCOL: u64 = 1;
const MAX_LINE: u64 = 64 * 1024;
const MAX_FILE: u64 = 256 * 1024 * 1024;

fn main() {
    let mut args = std::env::args_os().skip(1);
    let ort = match (args.next(), args.next()) {
        (Some(flag), Some(path)) if flag == "--ort" => PathBuf::from(path),
        _ => {
            eprintln!("usage: li-ocr-sidecar --ort <full path to onnxruntime>");
            std::process::exit(2);
        }
    };
    let mut input = std::io::stdin().lock();
    let mut output = std::io::stdout().lock();
    loop {
        let mut line = Vec::new();
        match input.by_ref().take(MAX_LINE + 1).read_until(b'\n', &mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) if line.len() as u64 > MAX_LINE => break, // oversized request: give up, the parent restarts
            Ok(_) => {}
        }
        let (reply, stop) = handle(&line, &ort);
        if writeln!(output, "{reply}").and_then(|()| output.flush()).is_err() || stop {
            break;
        }
    }
    li_core::ocr::close();
}

fn fail(id: &Value, error: impl ToString) -> Value {
    json!({ "v": PROTOCOL, "id": id, "error": error.to_string() })
}

fn handle(line: &[u8], ort: &std::path::Path) -> (Value, bool) {
    let Ok(request) = serde_json::from_slice::<Value>(line) else {
        return (fail(&Value::Null, "bad request"), false);
    };
    let id = request["id"].clone();
    if request["v"] != PROTOCOL {
        return (fail(&id, "unsupported protocol version"), false);
    }
    let reply = match request["op"].as_str() {
        Some("probe") => li_core::ort_probe_json(ort)
            .map(|t| json!({ "v": PROTOCOL, "id": id, "ort": serde_json::from_str::<Value>(&t).unwrap_or(Value::Null) })),
        Some("load") => load(&request, ort).map(|j| json!({ "v": PROTOCOL, "id": id, "loaded": j })),
        Some("read") => read(&request).map(|j| json!({ "v": PROTOCOL, "id": id, "page": j })),
        Some("close") => {
            li_core::ocr::close();
            Ok(json!({ "v": PROTOCOL, "id": id, "closed": true }))
        }
        Some("shutdown") => return (json!({ "v": PROTOCOL, "id": id, "bye": true }), true),
        _ => Err("unknown op".to_owned()),
    };
    (reply.unwrap_or_else(|e| fail(&id, e)), false)
}

fn load(request: &Value, ort: &std::path::Path) -> Result<Value, String> {
    let models = request["models"].as_str().ok_or("models is required")?;
    let threads = request["threads"].as_u64().unwrap_or(2) as usize;
    let loaded = li_core::ocr::load(std::path::Path::new(models), ort, threads)?;
    serde_json::from_str(&loaded.json).map_err(|e| e.to_string())
}

fn read(request: &Value) -> Result<Value, String> {
    let file = request["file"].as_str().ok_or("file is required")?;
    let size = std::fs::metadata(file).map_err(|e| format!("cannot open the image file: {e}"))?.len();
    if size > MAX_FILE {
        return Err("image file is too large".into());
    }
    let bytes = std::fs::read(file).map_err(|e| format!("cannot read the image file: {e}"))?;
    let (w, h) = (request["w"].as_u64().unwrap_or(0) as u32, request["h"].as_u64().unwrap_or(0) as u32);
    let text = match request["fmt"].as_str() {
        Some("rgba") => li_core::ocr::read_raw(w, h, 4, bytes),
        Some("gray") => li_core::ocr::read_raw(w, h, 1, bytes),
        Some("png") => li_core::ocr::read_encoded(&bytes),
        _ => Err("fmt must be rgba, gray or png".into()),
    }?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}
