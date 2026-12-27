//! Security & Self-Healing core (Phase 7).
//!
//! Lives in the trusted layer (Rust, beside the Document Core) and is driven through the same op channel as every other module. It decides; the
//! platform layers (Electron main, Kotlin) perform the allowed actions. It never sees book content, and the page that shows its state cannot
//! switch it off: there is no op that disables it, and the only way to change its state is through these checked operations.
//!
//! Ops: `sec_event` (classify + respond), `sec_status`, `sec_heal` (what a repair may do), `sec_component` (failure counting, Safe Mode),
//! `sec_safe`, `sec_rules_verify` / `sec_rules_commit` / `sec_rules_rollback` (signed rule updates), `sec_check` (url / file name policy),
//! `sec_export` / `sec_import` (persisted by the platform layer, re-verified on import), `sec_reset` (tests).
//! Not an antivirus: it covers the application's own boundary (imported content, bridges, bundled files, models, downloads, rule updates).
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, OnceLock};

pub const MODULE: &str = "security";
const BASELINE: &str = r#"{"v":1,"blockedSchemes":["javascript","vbscript","data","file","blob","about","chrome","app","intent","content"],"blockedExt":["exe","dll","bat","cmd","com","scr","msi","ps1","vbs","vbe","jse","wsf","lnk","pif","reg","jar","so","dylib","sys"],"blockedHosts":[],"maxRulesBytes":262144}"#;
const MAX_EVENTS: usize = 200;
const WINDOW_MS: u64 = 600_000;
const HEAL_MAX: usize = 3;
const SAFE_AFTER: usize = 3;
/// Components that are never stopped: stopping them would be the same as breaking reading or the library.
const CRITICAL: [&str; 4] = ["reader", "library", "storage", "security"];

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Level { Info, Suspicious, High, Critical }
impl Level {
    fn name(self) -> &'static str { ["informational", "suspicious", "high", "critical"][self as usize] }
    fn up(self) -> Level { match self { Level::Info => Level::Suspicious, Level::Suspicious => Level::High, l => l } }
}

struct Rules { v: u64, body: Value, envelope: Option<Value> }
struct Sec {
    events: Vec<Value>, seq: u64, hits: BTreeMap<String, Vec<u64>>, rules: Rules, prev: Option<Rules>, floor: u64, last_update: u64,
    comps: BTreeMap<String, Vec<u64>>, stopped: Vec<String>, safe: bool, quarantine: Vec<String>, heal: BTreeMap<String, Vec<u64>>, last_scan: u64,
}
fn baseline() -> Rules { let body: Value = serde_json::from_str(BASELINE).unwrap_or(Value::Null); Rules { v: 1, body, envelope: None } }
fn st() -> MutexGuard<'static, Sec> {
    static S: OnceLock<Mutex<Sec>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(fresh())).lock().unwrap_or_else(|e| e.into_inner())
}
fn fresh() -> Sec { Sec { events: vec![], seq: 0, hits: BTreeMap::new(), rules: baseline(), prev: None, floor: 1, last_update: 0, comps: BTreeMap::new(), stopped: vec![], safe: false, quarantine: vec![], heal: BTreeMap::new(), last_scan: 0 } }
fn now_of(r: &Value) -> u64 { r["now"].as_u64().unwrap_or_else(|| std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)) }
fn clip(v: &Value, n: usize) -> String { v.as_str().unwrap_or("").chars().take(n).collect() }

/// (level, action, safe to repeat) per event type. Unknown types are Suspicious and only logged: an unknown event never triggers a repair.
fn table(t: &str) -> (Level, &'static str) {
    match t {
        "sanitized-content" | "external-link" | "rules-updated" | "scan-ok" | "integrity-ok" => (Level::Info, "log"),
        "active-content-blocked" | "csp-violation" => (Level::Suspicious, "block"),
        "rules-update-failed" => (Level::Suspicious, "rollback"),
        "setting-corrupt" => (Level::Suspicious, "restore-setting"),
        "service-failed" => (Level::Suspicious, "restart-service"),
        "native-bad-input" => (Level::Suspicious, "reject"),
        "job-abnormal" => (Level::Suspicious, "stop-job"),
        "temp-corrupt" => (Level::Info, "clean-temp"),
        "bridge-access" | "ipc-untrusted" => (Level::High, "block"),
        "archive-rejected" => (Level::High, "refuse"),
        "file-untrusted" => (Level::High, "isolate"),
        "model-mismatch" => (Level::High, "refuse"),
        "rules-rollback" => (Level::High, "reject"),
        "integrity-mismatch" => (Level::High, "isolate"),
        "integrity-core-mismatch" => (Level::Critical, "safe-mode"),
        _ => (Level::Suspicious, "log"),
    }
}

fn event(s: &mut Sec, req: &Value) -> Result<Value, String> {
    let ty = req["type"].as_str().filter(|t| !t.is_empty() && t.len() <= 40).ok_or("type missing")?; let now = now_of(req);
    let comp = clip(&req["component"], 32); let (mut level, action) = table(ty);
    let key = format!("{ty}|{comp}"); let h = s.hits.entry(key).or_default(); h.retain(|t| now.saturating_sub(*t) < WINDOW_MS); h.push(now);
    let escalated = h.len() >= 5 && level < Level::High; if escalated { level = level.up() }
    s.seq += 1;
    let e = json!({"id": s.seq, "at": now, "type": ty, "level": level.name(), "action": action, "component": comp, "detail": clip(&req["detail"], 160), "target": clip(&req["target"], 120), "escalated": escalated});
    s.events.push(e.clone()); if s.events.len() > MAX_EVENTS { let d = s.events.len() - MAX_EVENTS; s.events.drain(..d); }
    if action == "isolate" { let t = clip(&req["target"], 120); if !t.is_empty() && !s.quarantine.contains(&t) && s.quarantine.len() < 200 { s.quarantine.push(t) } }
    if action == "safe-mode" { s.safe = true }
    Ok(e)
}

fn status(s: &Sec, now: u64) -> Value {
    let active: Vec<&Value> = s.events.iter().filter(|e| e["level"] != "informational" && now.saturating_sub(e["at"].as_u64().unwrap_or(0)) < 86_400_000).collect();
    let level = active.iter().map(|e| match e["level"].as_str().unwrap_or("") { "critical" => 3, "high" => 2, _ => 1 }).max().unwrap_or(0);
    let names = ["none", "suspicious", "high", "critical"]; let top = names[level];
    let by = |l: &str| s.events.iter().filter(|e| e["level"] == l).count();
    json!({"protection": if s.safe { "safe-mode" } else if level >= 2 { "attention" } else { "active" }, "highestRecent": top, "safeMode": s.safe,
        "rules": {"version": s.rules.v, "signed": s.rules.envelope.is_some(), "updatedAt": s.last_update, "previousVersion": s.prev.as_ref().map(|p| p.v), "floor": s.floor},
        "stopped": s.stopped, "quarantined": s.quarantine, "counts": {"informational": by("informational"), "suspicious": by("suspicious"), "high": by("high"), "critical": by("critical")},
        "lastScan": s.last_scan, "recent": s.events.iter().rev().take(20).collect::<Vec<_>>()})
}

/// What a repair may do. Allowed automatically only when it is reversible and touches nothing that belongs to the user; everything else is
/// refused or needs the user's explicit consent. Attempts are bounded per action+target (3 per 10 minutes, with growing waits).
fn heal(s: &mut Sec, req: &Value) -> Result<Value, String> {
    let act = req["action"].as_str().ok_or("action missing")?; let now = now_of(req);
    let class = req["target"]["class"].as_str().unwrap_or(""); let tgt = clip(&req["target"]["path"], 120);
    const NEEDS_CONSENT: [&str; 9] = ["delete-book", "delete-backup", "change-id", "edit-annotation", "edit-progress", "rebuild-userdb", "replace-user-file", "edit-quote", "delete-user-data"];
    const FORBIDDEN: [&str; 2] = ["update-native-lib", "download-executable"];
    if FORBIDDEN.contains(&act) { return Ok(json!({"allowed": false, "needsConsent": false, "reason": "native components change only through a signed app release"})) }
    if NEEDS_CONSENT.contains(&act) { return Ok(json!({"allowed": false, "needsConsent": true, "reason": "touches user data: needs the user's explicit approval"})) }
    let ok_class = match act {
        "clean-temp" => class == "temp",
        "quarantine-file" => matches!(class, "imported" | "temp" | "download" | "unverified"),   // moved aside, never deleted; the user's library entry stays
        "restart-service" => class == "service-optional",
        "retry-job" | "rollback-rules" | "enter-safe-mode" => true,
        "restore-setting" => class == "security-setting",
        "reinit-native-resource" => class == "native-resource",
        _ => return Ok(json!({"allowed": false, "needsConsent": false, "reason": "not a known repair"})),
    };
    if !ok_class { return Ok(json!({"allowed": false, "needsConsent": act != "restart-service", "reason": format!("{} is not allowed on '{}'", act, class)})) }
    let k = format!("{act}|{tgt}|{}", clip(&req["target"]["name"], 32)); let h = s.heal.entry(k).or_default(); h.retain(|t| now.saturating_sub(*t) < WINDOW_MS);
    if h.len() >= HEAL_MAX { return Ok(json!({"allowed": false, "needsConsent": false, "gaveUp": true, "reason": "repair limit reached; the component is left stopped instead of looping"})) }
    let wait = if let Some(last) = h.last() { let w = 5_000u64 << (h.len() - 1).min(5); (last + w).saturating_sub(now) } else { 0 };
    if wait > 0 { return Ok(json!({"allowed": false, "needsConsent": false, "waitMs": wait, "reason": "cooldown"})) }
    h.push(now);
    Ok(json!({"allowed": true, "needsConsent": false, "attempt": h.len(), "reversible": act != "clean-temp"}))
}

/// Failure counting per component. Optional components that keep failing are stopped on their own; critical ones are never stopped.
fn component(s: &mut Sec, req: &Value) -> Result<Value, String> {
    let name = req["name"].as_str().filter(|n| !n.is_empty() && n.len() <= 32).ok_or("name missing")?.to_string(); let now = now_of(req);
    match req["event"].as_str().unwrap_or("") {
        "ok" => { s.comps.remove(&name); }
        "restart" => { s.stopped.retain(|c| *c != name); s.comps.remove(&name); }
        "fail" => {
            let h = s.comps.entry(name.clone()).or_default(); h.retain(|t| now.saturating_sub(*t) < WINDOW_MS); h.push(now);
            if h.len() >= SAFE_AFTER && !CRITICAL.contains(&name.as_str()) && !s.stopped.contains(&name) { s.stopped.push(name.clone()); }
            if h.len() >= SAFE_AFTER && CRITICAL.contains(&name.as_str()) { s.safe = true }
        }
        _ => return Err("unknown event".into()),
    }
    let n = s.comps.get(&name).map(|h| h.len()).unwrap_or(0);
    Ok(json!({"name": name, "failures": n, "stopped": s.stopped.contains(&name), "safeMode": s.safe, "critical": CRITICAL.contains(&name.as_str())}))
}

// ---------- signed rules ----------
fn envelope_parts(env: &Value) -> Result<(Vec<u8>, Vec<u8>, String, String), String> {
    let p = B64.decode(env["payload"].as_str().ok_or("payload missing")?).map_err(|_| "bad-encoding")?;
    let sig = B64.decode(env["sig"].as_str().ok_or("sig missing")?).map_err(|_| "bad-encoding")?;
    Ok((p, sig, env["sha256"].as_str().unwrap_or("").to_ascii_lowercase(), env["kid"].as_str().unwrap_or("").to_string()))
}
/// Order matters: size, content fingerprint, signature, then version rules. Any failure leaves the active rules untouched.
fn rules_check(s: &Sec, req: &Value) -> Result<(u64, Value), String> {
    let env = &req["envelope"]; let (payload, sig, sha, kid) = envelope_parts(env).map_err(|e| e.to_string())?;
    let max = s.rules.body["maxRulesBytes"].as_u64().unwrap_or(262_144) as usize;
    if payload.len() > max { return Err("too-large".into()) }
    if sha.is_empty() || hex(&Sha256::digest(&payload)) != sha { return Err("fingerprint-mismatch".into()) }
    let keys = req["keys"].as_array().ok_or("no-keys")?;
    let key = keys.iter().find(|k| k["kid"].as_str() == Some(kid.as_str())).and_then(|k| k["pub"].as_str()).ok_or("unknown-key")?;
    let kb: [u8; 32] = B64.decode(key).ok().and_then(|b| b.try_into().ok()).ok_or("bad-key")?;
    let vk = VerifyingKey::from_bytes(&kb).map_err(|_| "bad-key")?;
    let sg = Signature::from_slice(&sig).map_err(|_| "bad-signature")?;
    vk.verify(&payload, &sg).map_err(|_| "bad-signature")?;
    let body: Value = serde_json::from_slice(&payload).map_err(|_| "bad-payload")?;
    let v = body["v"].as_u64().ok_or("no-version")?; let now = now_of(req);
    if v < s.floor || v < s.rules.v { return Err("rollback".into()) }   // an older (possibly vulnerable) ruleset is never reactivated
    if v == s.rules.v { return Err("same-version".into()) }
    if body["issued"].as_u64().is_some_and(|i| i > now + 86_400_000) { return Err("issued-in-future".into()) }
    for k in ["blockedSchemes", "blockedExt", "blockedHosts"] { if !body[k].is_array() { return Err("bad-payload".into()) } }
    Ok((v, body))
}
fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }

fn rules_commit(s: &mut Sec, req: &Value) -> Result<Value, String> {
    let now = now_of(req);
    match rules_check(s, req) {
        Ok((v, body)) => {
            let old = std::mem::replace(&mut s.rules, Rules { v, body, envelope: Some(req["envelope"].clone()) });
            s.prev = Some(old); s.last_update = now; s.floor = s.floor.max(v.saturating_sub(5).max(1));   // keeps one step back possible, forbids anything much older
            event(s, &json!({"type": "rules-updated", "detail": format!("v{v}"), "component": "rules", "now": now}))?;
            Ok(json!({"ok": true, "version": v}))
        }
        Err(why) => {
            let ty = if why == "rollback" { "rules-rollback" } else { "rules-update-failed" };
            event(s, &json!({"type": ty, "detail": why, "component": "rules", "now": now}))?;
            Ok(json!({"ok": false, "reason": why, "active": s.rules.v}))
        }
    }
}
fn rules_rollback(s: &mut Sec, req: &Value) -> Result<Value, String> {
    match s.prev.take() { Some(p) => { s.rules = p; event(s, &json!({"type": "rules-update-failed", "detail": "rolled back", "component": "rules", "now": now_of(req)}))?; Ok(json!({"ok": true, "version": s.rules.v})) } None => Ok(json!({"ok": false, "reason": "no-previous", "version": s.rules.v})) }
}

fn check(s: &Sec, req: &Value) -> Result<Value, String> {
    let what = req["what"].as_str().ok_or("what missing")?; let v = req["value"].as_str().ok_or("value missing")?; let r = &s.rules.body;
    let list = |k: &str| r[k].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_ascii_lowercase())).collect::<Vec<_>>()).unwrap_or_default();
    Ok(match what {
        "url" => {
            let l = v.trim().to_ascii_lowercase(); let scheme = l.split(':').next().unwrap_or("");
            let host = l.split("://").nth(1).map(|h| h.split(['/', '?', '#', ':', '@']).next().unwrap_or("")).unwrap_or("");
            if l.contains(':') && list("blockedSchemes").iter().any(|x| x == scheme) { json!({"ok": false, "level": "suspicious", "why": "scheme"}) }
            else if !host.is_empty() && list("blockedHosts").iter().any(|h| host == h || host.ends_with(&format!(".{h}"))) { json!({"ok": false, "level": "high", "why": "host"}) }
            else { json!({"ok": true}) }
        }
        "filename" => {
            let l = v.to_ascii_lowercase(); let ext = l.rsplit('.').next().unwrap_or("");
            // every extension in a double-extension name counts ("book.pdf.exe")
            let bad = l.split('.').skip(1).any(|e| list("blockedExt").iter().any(|x| x == e)) && !ext.is_empty();
            if bad { json!({"ok": false, "level": "high", "why": "extension"}) } else { json!({"ok": true}) }
        }
        _ => return Err("unknown check".into()),
    })
}

fn export(s: &Sec) -> Value {
    json!({"v": 1, "rules": s.rules.envelope, "prevRules": s.prev.as_ref().and_then(|p| p.envelope.clone()), "floor": s.floor, "lastUpdate": s.last_update, "safe": s.safe, "stopped": s.stopped, "quarantine": s.quarantine, "events": s.events.iter().rev().take(50).rev().collect::<Vec<_>>(), "seq": s.seq})
}
/// Re-verifies stored rules against the pinned keys before trusting them: a tampered state file can lower nothing and plant no rules.
fn import(s: &mut Sec, req: &Value) -> Result<Value, String> {
    let st_ = &req["state"]; if st_["v"] != 1 { return Err("bad state".into()) }
    let mut fresh_s = fresh(); fresh_s.floor = st_["floor"].as_u64().unwrap_or(1).max(1);
    let now = now_of(req); let mut notes = vec![];
    for (slot, k) in [("prevRules", 1), ("rules", 0)] {
        if st_[slot].is_object() {
            fresh_s.floor = 1; let keep_floor = st_["floor"].as_u64().unwrap_or(1);
            match rules_check(&fresh_s, &json!({"envelope": st_[slot], "keys": req["keys"], "now": now})) {
                Ok((v, body)) => { let old = std::mem::replace(&mut fresh_s.rules, Rules { v, body, envelope: Some(st_[slot].clone()) }); if k == 0 { fresh_s.prev = Some(old).filter(|o| o.envelope.is_some()) } }
                Err(why) => notes.push(format!("{slot}: {why}")),
            }
            fresh_s.floor = keep_floor.max(1);
        }
    }
    fresh_s.floor = fresh_s.floor.max(fresh_s.rules.v.saturating_sub(5).max(1));
    fresh_s.last_update = st_["lastUpdate"].as_u64().unwrap_or(0); fresh_s.safe = st_["safe"].as_bool() == Some(true);
    fresh_s.stopped = st_["stopped"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).take(32).collect()).unwrap_or_default();
    fresh_s.quarantine = st_["quarantine"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).take(200).collect()).unwrap_or_default();
    fresh_s.events = st_["events"].as_array().cloned().unwrap_or_default(); fresh_s.seq = st_["seq"].as_u64().unwrap_or(0);
    *s = fresh_s;
    if !notes.is_empty() { event(s, &json!({"type": "setting-corrupt", "detail": notes.join("; "), "component": "rules", "now": now}))?; }
    Ok(json!({"ok": true, "rules": s.rules.v, "notes": notes}))
}

pub fn process(op: &str, req: &Value) -> Option<Result<Value, String>> {
    if !op.starts_with("sec_") { return None }
    let mut s = st();
    Some(match op {
        "sec_event" => event(&mut s, req), "sec_status" => Ok(status(&s, now_of(req))), "sec_heal" => heal(&mut s, req), "sec_component" => component(&mut s, req),
        "sec_safe" => { s.safe = req["on"].as_bool() == Some(true); if !s.safe { s.stopped.clear(); s.comps.clear(); s.heal.clear() } Ok(json!({"safeMode": s.safe})) }
        "sec_rules_verify" => rules_check(&s, req).map(|(v, _)| json!({"ok": true, "version": v})).or_else(|why| Ok(json!({"ok": false, "reason": why}))),
        "sec_rules_commit" => rules_commit(&mut s, req), "sec_rules_rollback" => rules_rollback(&mut s, req), "sec_check" => check(&s, req),
        // a minimum rules version shipped inside the (signed) app build: it survives loss of the stored state, so wiping local storage cannot re-open the door to older rule sets
        "sec_floor" => { let m = req["min"].as_u64().unwrap_or(1); s.floor = s.floor.max(m); Ok(json!({"floor": s.floor})) }
        "sec_scan_done" => { s.last_scan = now_of(req); Ok(json!({"ok": true})) }
        "sec_export" => Ok(export(&s)), "sec_import" => import(&mut s, req), "sec_reset" if cfg!(test) || std::env::var_os("LI_TEST").is_some() => { *s = fresh(); Ok(json!({"ok": true})) }   // test harness only: the app has no way to wipe its own security state
        _ => Err("unknown security op".into()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    static LOCK: Mutex<()> = Mutex::new(());
    fn g() -> MutexGuard<'static, ()> { let l = LOCK.lock().unwrap_or_else(|e| e.into_inner()); run("sec_reset", json!({})).unwrap(); l }
    fn run(op: &str, v: Value) -> Result<Value, String> { process(op, &v).unwrap() }
    fn ok(op: &str, v: Value) -> Value { run(op, v).unwrap() }
    fn key() -> SigningKey { SigningKey::from_bytes(&[7u8; 32]) }
    fn keys() -> Value { json!([{"kid": "k1", "pub": B64.encode(key().verifying_key().to_bytes())}]) }
    fn env(v: u64, issued: u64, sk: &SigningKey, tamper: bool) -> Value {
        let body = json!({"v": v, "issued": issued, "blockedSchemes": ["javascript"], "blockedExt": ["exe", "xyz"], "blockedHosts": ["evil.example"]}).to_string().into_bytes();
        let sig = sk.sign(&body); let mut p = body.clone(); if tamper { p[5] ^= 1 }
        json!({"payload": B64.encode(&p), "sig": B64.encode(sig.to_bytes()), "sha256": hex(&Sha256::digest(&body)), "kid": "k1"})
    }
    #[test] fn classification_and_escalation() { let _l = g();
        let e = ok("sec_event", json!({"type": "bridge-access", "component": "book", "detail": "parent.api", "now": 1})); assert_eq!((e["level"].as_str(), e["action"].as_str()), (Some("high"), Some("block")));
        assert_eq!(ok("sec_event", json!({"type": "sanitized-content", "now": 2}))["level"], "informational"); assert_eq!(ok("sec_event", json!({"type": "something-new", "now": 3}))["action"], "log", "unknown: logged only, never repaired");
        let mut last = Value::Null; for i in 0..5 { last = ok("sec_event", json!({"type": "csp-violation", "component": "book", "now": 10 + i})) } assert_eq!((last["level"].as_str(), last["escalated"].as_bool()), (Some("high"), Some(true)));
        let m = ok("sec_event", json!({"type": "integrity-core-mismatch", "now": 50})); assert_eq!(m["level"], "critical"); assert_eq!(ok("sec_status", json!({"now": 60}))["protection"], "safe-mode"); }
    #[test] fn isolate_keeps_a_list_not_a_deletion() { let _l = g();
        ok("sec_event", json!({"type": "file-untrusted", "target": "imports/x.html", "now": 1})); let s = ok("sec_status", json!({"now": 2})); assert_eq!(s["quarantined"], json!(["imports/x.html"])); }
    #[test] fn heal_policy() { let _l = g();
        assert_eq!(ok("sec_heal", json!({"action": "clean-temp", "target": {"class": "temp", "path": "a.part"}, "now": 1}))["allowed"], true);
        assert_eq!(ok("sec_heal", json!({"action": "clean-temp", "target": {"class": "user-book", "path": "b1"}, "now": 1}))["allowed"], false, "never on user files");
        for a in ["delete-book", "delete-backup", "change-id", "edit-annotation", "edit-progress", "rebuild-userdb", "replace-user-file", "edit-quote"] { let r = ok("sec_heal", json!({"action": a, "target": {"class": "user"}, "now": 1})); assert_eq!((r["allowed"].as_bool(), r["needsConsent"].as_bool()), (Some(false), Some(true)), "{a}"); }
        let r = ok("sec_heal", json!({"action": "update-native-lib", "now": 1})); assert_eq!((r["allowed"].as_bool(), r["needsConsent"].as_bool()), (Some(false), Some(false)));
        assert_eq!(ok("sec_heal", json!({"action": "quarantine-file", "target": {"class": "imported", "path": "f"}, "now": 1}))["allowed"], true); assert_eq!(ok("sec_heal", json!({"action": "restart-service", "target": {"class": "service-critical"}, "now": 1}))["allowed"], false); }
    #[test] fn heal_is_bounded_with_cooldown() { let _l = g(); let t = json!({"class": "service-optional", "path": "tts", "name": "tts"});
        assert_eq!(ok("sec_heal", json!({"action": "restart-service", "target": t, "now": 0}))["allowed"], true);
        let r = ok("sec_heal", json!({"action": "restart-service", "target": t, "now": 1000})); assert_eq!((r["allowed"].as_bool(), r["reason"].as_str()), (Some(false), Some("cooldown")));
        assert_eq!(ok("sec_heal", json!({"action": "restart-service", "target": t, "now": 6000}))["allowed"], true); assert_eq!(ok("sec_heal", json!({"action": "restart-service", "target": t, "now": 20000}))["allowed"], true);
        let r = ok("sec_heal", json!({"action": "restart-service", "target": t, "now": 90000})); assert_eq!(r["gaveUp"], true, "no endless repair loop");
        assert_eq!(ok("sec_heal", json!({"action": "restart-service", "target": t, "now": 700_000}))["allowed"], true, "window passed"); }
    #[test] fn components_stop_alone_critical_never() { let _l = g();
        for i in 0..2 { assert_eq!(ok("sec_component", json!({"name": "tts", "event": "fail", "now": i}))["stopped"], false) } assert_eq!(ok("sec_component", json!({"name": "tts", "event": "fail", "now": 3}))["stopped"], true);
        assert_eq!(ok("sec_status", json!({"now": 4}))["safeMode"], false, "one optional component down is not Safe Mode"); assert_eq!(ok("sec_component", json!({"name": "tts", "event": "restart", "now": 5}))["stopped"], false);
        for i in 0..3 { ok("sec_component", json!({"name": "reader", "event": "fail", "now": 10 + i})); } let s = ok("sec_status", json!({"now": 20})); assert_eq!((s["safeMode"].as_bool(), s["stopped"].as_array().unwrap().len()), (Some(true), 0), "critical: Safe Mode, never stopped");
        ok("sec_safe", json!({"on": false})); assert_eq!(ok("sec_status", json!({"now": 21}))["safeMode"], false); }
    #[test] fn rules_signature_fingerprint_version() { let _l = g();
        assert_eq!(ok("sec_rules_verify", json!({"envelope": env(2, 0, &key(), false), "keys": keys(), "now": 5}))["ok"], true);
        assert_eq!(ok("sec_rules_verify", json!({"envelope": env(2, 0, &key(), true), "keys": keys(), "now": 5}))["reason"], "fingerprint-mismatch");
        let other = SigningKey::from_bytes(&[9u8; 32]); assert_eq!(ok("sec_rules_verify", json!({"envelope": env(2, 0, &other, false), "keys": keys(), "now": 5}))["reason"], "bad-signature");
        let mut e = env(2, 0, &key(), false); e["kid"] = json!("zz"); assert_eq!(ok("sec_rules_verify", json!({"envelope": e, "keys": keys()}))["reason"], "unknown-key");
        assert_eq!(ok("sec_rules_verify", json!({"envelope": env(2, 0, &key(), false), "keys": []}))["reason"], "unknown-key");
        assert_eq!(ok("sec_rules_verify", json!({"envelope": env(2, 999_999_999_999, &key(), false), "keys": keys(), "now": 5}))["reason"], "issued-in-future"); assert_eq!(ok("sec_rules_verify", json!({"envelope": env(1, 0, &key(), false), "keys": keys()}))["reason"], "same-version"); }
    #[test] fn commit_rollback_and_no_downgrade() { let _l = g();
        assert_eq!(ok("sec_rules_commit", json!({"envelope": env(3, 0, &key(), false), "keys": keys(), "now": 10}))["version"], 3);
        assert_eq!(ok("sec_check", json!({"what": "filename", "value": "x.XYZ"}))["ok"], false, "new rule is active"); assert_eq!(ok("sec_check", json!({"what": "url", "value": "https://cdn.evil.example/x"}))["ok"], false);
        let r = ok("sec_rules_commit", json!({"envelope": env(2, 0, &key(), false), "keys": keys(), "now": 11})); assert_eq!((r["ok"].as_bool(), r["reason"].as_str()), (Some(false), Some("rollback")), "an older ruleset is refused");
        assert_eq!(ok("sec_status", json!({"now": 12}))["rules"]["version"], 3, "failed update leaves the active rules alone");
        let bad = ok("sec_rules_commit", json!({"envelope": env(4, 0, &key(), true), "keys": keys(), "now": 13})); assert_eq!(bad["ok"], false); assert_eq!(ok("sec_status", json!({"now": 14}))["rules"]["version"], 3);
        assert_eq!(ok("sec_rules_rollback", json!({"now": 15}))["version"], 1, "back to the bundled baseline"); assert_eq!(ok("sec_check", json!({"what": "filename", "value": "x.xyz"}))["ok"], true); }
    #[test] fn baseline_policy_works_offline() { let _l = g();
        for u in ["javascript:alert(1)", "JaVaScRiPt:x", "data:text/html,x", "file:///etc/passwd"] { assert_eq!(ok("sec_check", json!({"what": "url", "value": u}))["ok"], false, "{u}") }
        for u in ["https://example.org/a", "http://example.org", "mailto:a@b.c", "#chapter2", "ch2.xhtml"] { assert_eq!(ok("sec_check", json!({"what": "url", "value": u}))["ok"], true, "{u}") }
        assert_eq!(ok("sec_check", json!({"what": "filename", "value": "book.pdf.exe"}))["ok"], false); assert_eq!(ok("sec_check", json!({"what": "filename", "value": "book.epub"}))["ok"], true); }
    #[test] fn export_import_reverifies() { let _l = g();
        ok("sec_rules_commit", json!({"envelope": env(3, 0, &key(), false), "keys": keys(), "now": 10})); ok("sec_event", json!({"type": "file-untrusted", "target": "q1", "now": 11}));
        let ex = ok("sec_export", json!({})); ok("sec_reset", json!({})); let r = ok("sec_import", json!({"state": ex.clone(), "keys": keys(), "now": 20})); assert_eq!(r["rules"], 3);
        assert_eq!(ok("sec_status", json!({"now": 21}))["quarantined"], json!(["q1"]));
        let mut forged = ex.clone(); forged["rules"] = env(9, 0, &SigningKey::from_bytes(&[1u8; 32]), false); forged["floor"] = json!(1);
        ok("sec_reset", json!({})); let r = ok("sec_import", json!({"state": forged, "keys": keys(), "now": 22})); assert_eq!(r["rules"], 1, "planted rules are dropped, baseline stays"); assert!(!r["notes"].as_array().unwrap().is_empty()); }
}
