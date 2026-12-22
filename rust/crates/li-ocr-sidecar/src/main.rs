//! Separate process that will host waraqa-rs on Windows with its own ONNX Runtime 1.31.
//! Protocol: one JSON object per line on stdin and stdout. Ends on "shutdown" or when stdin closes,
//! so it cannot outlive the app. Images will be passed as file paths, never as Base64.

use std::io::{BufRead, Read, Write};
use std::path::PathBuf;

use serde_json::{json, Value};

const PROTOCOL: u64 = 1;
const MAX_LINE: u64 = 64 * 1024;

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
}

fn handle(line: &[u8], ort: &std::path::Path) -> (Value, bool) {
    let Ok(request) = serde_json::from_slice::<Value>(line) else {
        return (json!({ "v": PROTOCOL, "id": null, "error": "bad request" }), false);
    };
    let id = request["id"].clone();
    if request["v"] != PROTOCOL {
        return (json!({ "v": PROTOCOL, "id": id, "error": "unsupported protocol version" }), false);
    }
    match request["op"].as_str() {
        Some("probe") => match li_core::ort_probe_json(ort) {
            Ok(text) => (json!({ "v": PROTOCOL, "id": id, "ort": serde_json::from_str::<Value>(&text).unwrap_or(Value::Null) }), false),
            Err(error) => (json!({ "v": PROTOCOL, "id": id, "error": error }), false),
        },
        Some("shutdown") => (json!({ "v": PROTOCOL, "id": id, "bye": true }), true),
        _ => (json!({ "v": PROTOCOL, "id": id, "error": "unknown op" }), false),
    }
}
