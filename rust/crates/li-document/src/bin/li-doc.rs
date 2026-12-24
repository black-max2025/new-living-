//! Test/CI tool: reads one JSON request from stdin (or the file given as argument), writes the JSON reply to stdout.
use std::io::Read;
fn main() {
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
