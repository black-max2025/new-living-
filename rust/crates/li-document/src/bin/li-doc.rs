//! Test/CI tool: reads one JSON request from stdin (or the file given as argument), writes the JSON reply to stdout.
use std::io::{BufRead, Read, Write};
fn main() {
    // `--serve`: one JSON request per line in, one reply per line out, one process (the search cache keeps its state between lines)
    if std::env::args().nth(1).as_deref() == Some("--serve") {
        let (stdin, mut out) = (std::io::stdin(), std::io::stdout());
        for line in stdin.lock().lines().map_while(Result::ok) {
            let r = match li_document::process(&line) { Ok(s) => s, Err(e) => format!("{{\"error\":{}}}", serde_json::to_string(&e).unwrap_or_default()) };
            let _ = writeln!(out, "{r}"); let _ = out.flush();
        }
        return;
    }
    let mut input = String::new();
    match std::env::args().nth(1) {
        Some(p) => input = std::fs::read_to_string(p).expect("read request"),
        None => { std::io::stdin().read_to_string(&mut input).expect("read stdin"); }
    }
    match li_document::process(&input) {
        Ok(s) => println!("{s}"),
        Err(e) => { eprintln!("{e}"); std::process::exit(2) }
    }
}
