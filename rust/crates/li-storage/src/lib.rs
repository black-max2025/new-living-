//! Storage and Integrity Core (Phase 5).
//!
//! Decision logic only. The bytes never cross the bridge: the shell (WebCrypto on Windows/Android, Node `crypto` in the
//! Windows main process) measures size and SHA-256, and this module decides what the numbers mean. Plain JSON in, JSON out.
//!
//! Ops (all pure, no I/O):
//! * `st_check`    expected manifest vs measured files  -> missing / truncated / mismatch / extra
//! * `st_plan`     remembered hashes vs files now        -> which hashes can be reused, which must be recomputed
//! * `st_path`     archive entry names                   -> unsafe paths (Zip Slip), duplicates, entry count
//! * `st_download` expected vs received (size, hash)     -> ok / incomplete / oversize / hash
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

/// Name reported by `li_core::info_json`.
pub const MODULE: &str = "storage";

/// Dispatches one `st_*` op. `Ok(None)` = not a storage op.
pub fn process(op: &str, req: &Value) -> Result<Option<Value>, String> {
    Ok(Some(match op {
        "st_check" => check(req)?,
        "st_plan" => plan(req)?,
        "st_path" => paths(req)?,
        "st_download" => download(req)?,
        _ => return Ok(None),
    }))
}

fn entries(v: &Value, what: &str) -> Result<BTreeMap<String, (u64, String)>, String> {
    let o = v.as_object().ok_or_else(|| format!("{what} must be an object"))?;
    Ok(o.iter().map(|(k, e)| (k.clone(), (e["size"].as_u64().unwrap_or(0), e["sha256"].as_str().unwrap_or("").to_ascii_lowercase()))).collect())
}

/// Compares a recorded manifest with what was measured now.
/// * `missing`   recorded, not found
/// * `truncated` found but shorter than recorded (a cut-off copy / interrupted write)
/// * `mismatch`  same or larger size but different hash (changed or damaged content)
/// * `extra`     found, not recorded (not an error: manifests are additive)
///
/// A file whose hash was not measured (`sha256` empty, e.g. very large audio) is compared by size only.
fn check(req: &Value) -> Result<Value, String> {
    let exp = entries(&req["expected"], "expected")?;
    let act = entries(&req["actual"], "actual")?;
    let (mut missing, mut truncated, mut mismatch, mut extra, mut ok) = (vec![], vec![], vec![], vec![], 0u64);
    for (k, (es, eh)) in &exp {
        match act.get(k) {
            None => missing.push(k.clone()),
            Some((as_, ah)) => {
                if as_ < es { truncated.push(k.clone()) }
                else if as_ > es || (!eh.is_empty() && !ah.is_empty() && eh != ah) { mismatch.push(k.clone()) }
                else { ok += 1 }
            }
        }
    }
    for k in act.keys() { if !exp.contains_key(k) { extra.push(k.clone()) } }
    let clean = missing.is_empty() && truncated.is_empty() && mismatch.is_empty();
    Ok(json!({"ok": clean, "checked": ok, "missing": missing, "truncated": truncated, "mismatch": mismatch, "extra": extra}))
}

/// Which remembered hashes are still valid. A hash is reused only when the file's size and its change stamp (modified
/// time or version counter supplied by the caller) are both unchanged; everything else is recomputed.
fn plan(req: &Value) -> Result<Value, String> {
    let known = req["known"].as_object().ok_or("known must be an object")?;
    let now = req["now"].as_object().ok_or("now must be an object")?;
    let (mut reuse, mut rehash, mut gone) = (vec![], vec![], vec![]);
    for (k, n) in now {
        match known.get(k) {
            Some(o) if !o["sha256"].as_str().unwrap_or("").is_empty() && o["size"] == n["size"] && o["stamp"] == n["stamp"] => reuse.push(k.clone()),
            _ => rehash.push(k.clone()),
        }
    }
    for k in known.keys() { if !now.contains_key(k) { gone.push(k.clone()) } }
    Ok(json!({"reuse": reuse, "rehash": rehash, "gone": gone}))
}

/// True when an archive entry name could escape its folder or is not a plain relative path.
pub fn unsafe_name(n: &str) -> bool {
    if n.is_empty() || n.starts_with('/') || n.starts_with('\\') || n.contains('\\') || n.contains('\0') { return true }
    if n.len() >= 2 && n.as_bytes()[1] == b':' && n.as_bytes()[0].is_ascii_alphabetic() { return true } // C:\ drive paths
    n.split('/').any(|s| s == "..")
}

/// Entry-name audit shared by the backup restore and book packages (the size / ratio limits stay in the Phase 3 zip guard).
fn paths(req: &Value) -> Result<Value, String> {
    let names = req["names"].as_array().ok_or("names must be an array")?;
    let max = req["max"].as_u64().unwrap_or(200_000) as usize;
    let (mut bad, mut dup, mut seen) = (vec![], vec![], BTreeSet::new());
    for n in names.iter().filter_map(|v| v.as_str()) {
        if unsafe_name(n) { bad.push(n.to_string()) }
        if !seen.insert(n.to_ascii_lowercase()) { dup.push(n.to_string()) }
    }
    Ok(json!({"ok": bad.is_empty() && dup.is_empty() && names.len() <= max, "count": names.len(), "unsafe": bad, "duplicates": dup, "tooMany": names.len() > max}))
}

/// Verdict for one finished download. `status`: "ok" | "hash" | "incomplete" | "oversize" | "empty".
/// `expSize`/`expSha` are optional (third-party books have neither, voice and model packs have both);
/// `declared` is the server's Content-Length when it is trustworthy (no content-encoding).
fn download(req: &Value) -> Result<Value, String> {
    let got = req["got"].as_u64().ok_or("got missing")?;
    let max = req["max"].as_u64().unwrap_or(0);
    let exp = req["expSize"].as_u64().or_else(|| req["declared"].as_u64()).filter(|v| *v > 0);
    let want = req["expSha"].as_str().unwrap_or("").to_ascii_lowercase();
    let have = req["sha256"].as_str().unwrap_or("").to_ascii_lowercase();
    let status = if got == 0 { "empty" }
        else if max > 0 && got > max { "oversize" }
        else if exp.is_some_and(|e| got < e) { "incomplete" }
        else if exp.is_some_and(|e| got > e) && req["expSize"].as_u64().is_some() { "oversize" }
        else if !want.is_empty() && want != have { "hash" }
        else { "ok" };
    Ok(json!({"ok": status == "ok", "status": status}))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run(op: &str, v: Value) -> Value { process(op, &v).unwrap().unwrap() }
    #[test] fn check_classifies() {
        let r = run("st_check", json!({
            "expected": {"a": {"size": 10, "sha256": "AA"}, "b": {"size": 10, "sha256": "bb"}, "c": {"size": 10, "sha256": "cc"}, "d": {"size": 10, "sha256": "dd"}, "e": {"size": 10, "sha256": ""}},
            "actual":   {"a": {"size": 10, "sha256": "aa"}, "b": {"size": 4, "sha256": "x"}, "c": {"size": 10, "sha256": "zz"}, "f": {"size": 1, "sha256": "f"}, "e": {"size": 10, "sha256": "anything"}}}));
        assert_eq!(r["ok"], false); assert_eq!(r["checked"], 2);
        assert_eq!(r["missing"], json!(["d"])); assert_eq!(r["truncated"], json!(["b"])); assert_eq!(r["mismatch"], json!(["c"])); assert_eq!(r["extra"], json!(["f"]));
    }
    #[test] fn check_size_only_and_clean() {
        let r = run("st_check", json!({"expected": {"x": {"size": 5, "sha256": ""}}, "actual": {"x": {"size": 5, "sha256": ""}}})); assert_eq!(r["ok"], true);
        let r = run("st_check", json!({"expected": {"x": {"size": 5, "sha256": ""}}, "actual": {"x": {"size": 6, "sha256": ""}}})); assert_eq!(r["mismatch"], json!(["x"]));
    }
    #[test] fn plan_reuses_unchanged() {
        let r = run("st_plan", json!({"known": {"a": {"size": 1, "stamp": 5, "sha256": "h"}, "b": {"size": 1, "stamp": 5, "sha256": "h"}, "z": {"size": 1, "stamp": 1, "sha256": "h"}},
            "now": {"a": {"size": 1, "stamp": 5}, "b": {"size": 1, "stamp": 6}, "c": {"size": 2, "stamp": 1}}}));
        assert_eq!(r["reuse"], json!(["a"])); assert_eq!(r["rehash"], json!(["b", "c"])); assert_eq!(r["gone"], json!(["z"]));
    }
    #[test] fn paths_catch_zip_slip() {
        let r = run("st_path", json!({"names": ["books/b1/index.html", "../x", "books/../../y", "/abs", "C:/win", "a\\b", "books/b1/INDEX.html"]}));
        assert_eq!(r["ok"], false); assert_eq!(r["unsafe"].as_array().unwrap().len(), 5); assert_eq!(r["duplicates"], json!(["books/b1/INDEX.html"]));
        assert_eq!(run("st_path", json!({"names": ["library.json", "books/b1/cover.png"]}))["ok"], true);
        assert_eq!(run("st_path", json!({"names": ["a", "b"], "max": 1}))["tooMany"], true);
    }
    #[test] fn download_verdicts() {
        let v = |j: Value| run("st_download", j)["status"].as_str().unwrap().to_string();
        assert_eq!(v(json!({"got": 0})), "empty"); assert_eq!(v(json!({"got": 10, "declared": 20})), "incomplete");
        assert_eq!(v(json!({"got": 10, "expSize": 10, "expSha": "AB", "sha256": "ab"})), "ok");
        assert_eq!(v(json!({"got": 10, "expSize": 10, "expSha": "ab", "sha256": "cd"})), "hash");
        assert_eq!(v(json!({"got": 11, "expSize": 10})), "oversize"); assert_eq!(v(json!({"got": 300, "max": 200})), "oversize");
        assert_eq!(v(json!({"got": 25, "declared": 20})), "ok"); // declared length can be a compressed size
    }
    #[test] fn not_a_storage_op() { assert!(process("ft_search", &json!({})).unwrap().is_none()); }
}
