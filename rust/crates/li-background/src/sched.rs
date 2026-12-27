//! Unified Job Manager, queues and Resource Manager (Phase 6).
//!
//! Pure decision logic with an explicit clock: the engines (conversion, OCR, indexing, downloads, backup, audio) keep running where they
//! run today (JavaScript, native services, sidecars); this module decides WHAT may start, WHEN, under which limits, and enforces the job
//! state machine. Nothing here sleeps, spawns or touches the file system, so Windows and Android share exactly the same behaviour.
//!
//! States: queued, running, pausing, paused, cancelling, done, failed, cancelled. Every other transition is refused.
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, OnceLock};

const PRIOS: [&str; 5] = ["interactive", "high", "normal", "low", "idle"];
const KEEP_TERMINAL: usize = 50;
const MAX_JOBS: usize = 2000;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum St { Queued, Running, Pausing, Paused, Cancelling, Done, Failed, Cancelled }
impl St {
    fn name(self) -> &'static str { match self { St::Queued => "queued", St::Running => "running", St::Pausing => "pausing", St::Paused => "paused", St::Cancelling => "cancelling", St::Done => "done", St::Failed => "failed", St::Cancelled => "cancelled" } }
    fn parse(s: &str) -> Option<St> { Some(match s { "queued" => St::Queued, "running" => St::Running, "pausing" => St::Pausing, "paused" => St::Paused, "cancelling" => St::Cancelling, "done" => St::Done, "failed" => St::Failed, "cancelled" => St::Cancelled, _ => return None }) }
    fn terminal(self) -> bool { matches!(self, St::Done | St::Failed | St::Cancelled) }
    fn live(self) -> bool { matches!(self, St::Running | St::Pausing | St::Cancelling) }
}

#[derive(Clone)]
struct Job {
    id: String, kind: String, key: String, heavy: bool, prio: u8, st: St, pct: f64, stage: String, done: u64, total: u64,
    queued_at: u64, started: u64, finished: u64, attempts: u32, max_retries: u32, retry_at: u64, retrying: bool, resumable: bool,
    fp: String, checkpoint: Value, input: Value, output: Value, error: String, cleanup: Vec<String>,
}
impl Job {
    fn view(&self) -> Value {
        json!({"id": self.id, "kind": self.kind, "key": self.key, "class": if self.heavy { "heavy" } else { "light" }, "priority": PRIOS[self.prio as usize], "state": self.st.name(),
            "progress": self.pct, "stage": self.stage, "done": self.done, "total": self.total, "queuedAt": self.queued_at, "startedAt": self.started, "finishedAt": self.finished,
            "attempts": self.attempts, "retrying": self.retrying, "resumable": self.resumable, "error": self.error, "cleanup": self.cleanup, "checkpoint": self.checkpoint, "output": self.output})
    }
    fn stored(&self) -> Value {
        json!({"id": self.id, "kind": self.kind, "key": self.key, "heavy": self.heavy, "prio": self.prio, "state": self.st.name(), "pct": self.pct, "stage": self.stage, "done": self.done, "total": self.total,
            "queuedAt": self.queued_at, "startedAt": self.started, "finishedAt": self.finished, "attempts": self.attempts, "maxRetries": self.max_retries, "resumable": self.resumable, "fp": self.fp,
            "checkpoint": self.checkpoint, "input": self.input, "output": self.output, "error": self.error, "cleanup": self.cleanup})
    }
}

struct Cfg { max_total: usize, max_heavy: usize, age_ms: u64, starve_ms: u64 }
struct Sched { jobs: BTreeMap<String, Job>, seq: u64, cfg: Cfg, paused_kinds: Vec<String> }
fn sched() -> MutexGuard<'static, Sched> {
    static S: OnceLock<Mutex<Sched>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(Sched { jobs: BTreeMap::new(), seq: 0, cfg: Cfg { max_total: 3, max_heavy: 1, age_ms: 60_000, starve_ms: 300_000 }, paused_kinds: vec![] })).lock().unwrap_or_else(|e| e.into_inner())
}

fn now_of(req: &Value) -> u64 {
    req["now"].as_u64().unwrap_or_else(|| std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0))
}
fn prio_of(v: &Value) -> u8 { v.as_str().and_then(|s| PRIOS.iter().position(|p| *p == s)).or_else(|| v.as_u64().map(|n| n.min(4) as usize)).unwrap_or(2) as u8 }

/// Resource decision from cheap, event-time samples (the caller samples when it dispatches, never on a timer).
/// `pressure`: ok < high < critical. Activity (reader open, audio playing) and weak hardware reduce what may run beside it.
struct Decision { pressure: &'static str, max_total: usize, max_heavy: usize, defer_background: bool, budget_bytes: u64, chunk: u32 }
fn decide(cfg: &Cfg, r: &Value) -> Decision {
    let (used, limit) = (r["heapUsed"].as_f64().unwrap_or(0.0), r["heapLimit"].as_f64().unwrap_or(0.0));
    let ratio = if limit > 0.0 { used / limit } else { 0.0 };
    let pressure = if ratio >= 0.85 || r["lowMemory"].as_bool() == Some(true) { "critical" } else if ratio >= 0.65 { "high" } else { "ok" };
    let mem = r["memGB"].as_f64().unwrap_or(0.0); let cores = r["cores"].as_u64().unwrap_or(4);
    let weak = cores <= 2 || (mem > 0.0 && mem <= 4.0);
    let active = r["readerActive"].as_bool() == Some(true) || r["audioActive"].as_bool() == Some(true);
    let mut total = cfg.max_total; let mut heavy = cfg.max_heavy;
    if weak { total = total.min(2); heavy = 1 }
    if active { total = total.saturating_sub(1).max(1); heavy = heavy.min(1) }
    if pressure == "high" { total = total.min(2) }
    if pressure == "critical" { total = 1; heavy = 0 }
    let budget = if mem > 0.0 { ((mem * 1024.0 * 1024.0 * 1024.0) * if weak { 0.08 } else { 0.15 }) as u64 } else { 64 << 20 };
    Decision { pressure, max_total: total, max_heavy: heavy, defer_background: active, budget_bytes: budget, chunk: if weak || pressure != "ok" { 40 } else { 120 } }
}
fn decision_json(d: &Decision) -> Value { json!({"pressure": d.pressure, "maxTotal": d.max_total, "maxHeavy": d.max_heavy, "deferBackground": d.defer_background, "heavyBudgetBytes": d.budget_bytes, "chunk": d.chunk}) }

fn fail(m: &str) -> Result<Value, String> { Err(m.to_string()) }
fn job_mut<'a>(s: &'a mut Sched, req: &Value) -> Result<&'a mut Job, String> {
    let id = req["id"].as_str().ok_or("id missing")?; s.jobs.get_mut(id).ok_or_else(|| "unknown job".to_string())
}

fn submit(s: &mut Sched, req: &Value) -> Result<Value, String> {
    let kind = req["kind"].as_str().filter(|k| !k.is_empty() && k.len() <= 48).ok_or("kind missing")?.to_string();
    let key = req["key"].as_str().unwrap_or("").to_string(); let now = now_of(req);
    if !key.is_empty() {
        let mode = req["dedupe"].as_str().unwrap_or("join");
        if mode != "none" {
            if let Some(j) = s.jobs.values().find(|j| j.kind == kind && j.key == key && !j.st.terminal()) {
                if mode == "reject" { return fail("duplicate job") }
                return Ok(json!({"id": j.id, "joined": true, "state": j.st.name()}));
            }
        }
    }
    if s.jobs.len() >= MAX_JOBS { prune(s, 0) }
    if s.jobs.len() >= MAX_JOBS { return fail("too many jobs") }
    s.seq += 1;
    let id = req["id"].as_str().filter(|i| !i.is_empty() && i.len() <= 64).map(String::from).unwrap_or_else(|| format!("j{}", s.seq));
    if s.jobs.contains_key(&id) { return fail("job id already exists") }
    let heavy = match req["class"].as_str() { Some("heavy") => true, Some("light") | Some("interactive") => false, _ => false };
    let j = Job { id: id.clone(), kind, key, heavy, prio: prio_of(&req["priority"]), st: St::Queued, pct: 0.0, stage: String::new(), done: 0, total: 0, queued_at: now, started: 0, finished: 0, attempts: 0,
        max_retries: req["maxRetries"].as_u64().unwrap_or(0).min(5) as u32, retry_at: 0, retrying: false, resumable: req["resumable"].as_bool() == Some(true), fp: req["fp"].as_str().unwrap_or("").to_string(),
        checkpoint: Value::Null, input: req["input"].clone(), output: Value::Null, error: String::new(), cleanup: vec![] };
    s.jobs.insert(id.clone(), j);
    Ok(json!({"id": id, "joined": false, "state": "queued"}))
}

/// Effective priority: waiting jobs age one level per `age_ms`, never above "high" (interactive work is never overtaken by aging).
fn eff_prio(j: &Job, now: u64, age: u64) -> u8 { let bump = (now.saturating_sub(j.queued_at) / age.max(1)) as u8; j.prio.saturating_sub(bump).max(if j.prio == 0 { 0 } else { 1 }) }

fn next(s: &mut Sched, req: &Value) -> Result<Value, String> {
    let now = now_of(req); let d = decide(&s.cfg, &req["res"]);
    let (mut run_total, mut run_heavy) = (s.jobs.values().filter(|j| j.st.live()).count(), s.jobs.values().filter(|j| j.st.live() && j.heavy).count());
    let mut cand: Vec<(u8, u64, String)> = s.jobs.values().filter(|j| j.st == St::Queued && j.retry_at <= now && !s.paused_kinds.contains(&j.kind)).map(|j| (eff_prio(j, now, s.cfg.age_ms), j.queued_at, j.id.clone())).collect();
    cand.sort();
    let (mut start, mut deferred) = (vec![], 0usize);
    for (ep, _, id) in cand {
        let j = &s.jobs[&id]; let waited = now.saturating_sub(j.queued_at);
        let starving = waited >= s.cfg.starve_ms;
        let ok = run_total < d.max_total && (!j.heavy || run_heavy < d.max_heavy) && match d.pressure {
            "critical" => j.prio <= 1 && !j.heavy,
            "high" => j.prio <= 2 || starving && j.prio <= 3,
            _ => !(d.defer_background && j.heavy && ep >= 3 && !starving),
        };
        if !ok { deferred += 1; continue }
        run_total += 1; if j.heavy { run_heavy += 1 }
        let j = s.jobs.get_mut(&id).unwrap(); j.st = St::Running; j.started = now; j.attempts += 1; j.retrying = false; start.push(id);
    }
    Ok(json!({"start": start, "deferred": deferred, "resource": decision_json(&d)}))
}

fn update(s: &mut Sched, req: &Value) -> Result<Value, String> {
    let now = now_of(req); let ev = req["event"].as_str().ok_or("event missing")?.to_string();
    let j = job_mut(s, req)?;
    let bad = |j: &Job| Err(format!("illegal transition: {} on {}", ev, j.st.name()));
    match ev.as_str() {
        "progress" => {
            if !j.st.live() { return bad(j) }
            if let Some(d) = req["done"].as_u64() { j.done = d }
            if let Some(t) = req["total"].as_u64() { j.total = t }
            if let Some(st) = req["stage"].as_str() { j.stage = st.chars().take(48).collect() }
            let p = req["pct"].as_f64().or_else(|| if j.total > 0 { Some(j.done as f64 / j.total as f64) } else { None });
            if let Some(p) = p { j.pct = j.pct.max(p.clamp(0.0, 0.99)) }   // monotonic, and never 100% before the job reports done
        }
        "checkpoint" => { if !j.st.live() { return bad(j) } j.checkpoint = req["checkpoint"].clone() }
        "cleanup" => { if let Some(a) = req["paths"].as_array() { for p in a.iter().filter_map(|v| v.as_str()) { if !j.cleanup.iter().any(|c| c == p) && j.cleanup.len() < 64 { j.cleanup.push(p.to_string()) } } } }
        "done" => { if !j.st.live() { return bad(j) } j.st = St::Done; j.pct = 1.0; j.finished = now; j.output = req["output"].clone(); j.cleanup.clear() }
        "fail" => {
            if !j.st.live() { return bad(j) }
            j.error = req["error"].as_str().unwrap_or("failed").chars().take(200).collect();
            if j.st == St::Cancelling { j.st = St::Cancelled; j.finished = now }
            else if req["transient"].as_bool() == Some(true) && j.attempts <= j.max_retries { j.st = St::Queued; j.retrying = true; j.retry_at = now + (1000u64 << (j.attempts - 1).min(6)).min(60_000); j.queued_at = now }
            else { j.st = St::Failed; j.finished = now }
        }
        "cancelled" => { if !matches!(j.st, St::Cancelling | St::Running | St::Pausing) { return bad(j) } j.st = St::Cancelled; j.finished = now }
        "paused" => { if !matches!(j.st, St::Pausing | St::Running) { return bad(j) } j.st = St::Paused }
        _ => return fail("unknown event"),
    }
    Ok(j.view())
}

fn cancel(s: &mut Sched, req: &Value) -> Result<Value, String> {
    let now = now_of(req); let j = job_mut(s, req)?;
    match j.st {
        St::Queued | St::Paused => { j.st = St::Cancelled; j.finished = now }
        St::Running | St::Pausing => j.st = St::Cancelling,
        St::Cancelling => {}
        _ => return Err(format!("illegal transition: cancel on {}", j.st.name())),
    }
    Ok(j.view())
}
fn pause(s: &mut Sched, req: &Value) -> Result<Value, String> {
    let j = job_mut(s, req)?;
    match j.st { St::Queued => j.st = St::Paused, St::Running => j.st = St::Pausing, St::Pausing | St::Paused => {} _ => return Err(format!("illegal transition: pause on {}", j.st.name())) }
    Ok(j.view())
}
fn resume(s: &mut Sched, req: &Value) -> Result<Value, String> {
    let now = now_of(req); let j = job_mut(s, req)?;
    if j.st != St::Paused { return Err(format!("illegal transition: resume on {}", j.st.name())) }
    j.st = St::Queued; j.queued_at = now; Ok(j.view())
}
fn prune(s: &mut Sched, keep: usize) {
    let mut term: Vec<(u64, String)> = s.jobs.values().filter(|j| j.st.terminal()).map(|j| (j.finished, j.id.clone())).collect();
    term.sort(); let drop = term.len().saturating_sub(keep);
    for (_, id) in term.into_iter().take(drop) { s.jobs.remove(&id); }
}

/// Persistable view: unfinished jobs plus the last few finished ones. Inputs/outputs are small descriptors, never book content.
fn snapshot(s: &Sched) -> Value {
    let mut v: Vec<Value> = s.jobs.values().filter(|j| !j.st.terminal()).map(|j| j.stored()).collect();
    let mut t: Vec<&Job> = s.jobs.values().filter(|j| j.st.terminal()).collect(); t.sort_by_key(|j| std::cmp::Reverse(j.finished));
    v.extend(t.into_iter().take(10).map(|j| j.stored()));
    json!({"v": 1, "seq": s.seq, "jobs": v, "pausedKinds": s.paused_kinds})
}
/// After a restart nothing runs by itself: a job whose input is unchanged (same fingerprint) and that declared itself resumable goes back to
/// the queue with its checkpoint; anything else that was unfinished is marked failed with the reason. A changed or unknown input is never resumed.
fn restore(s: &mut Sched, req: &Value) -> Result<Value, String> {
    let snap = &req["snapshot"]; if snap["v"] != 1 { return fail("bad snapshot") }
    let now = now_of(req); let fps = req["fps"].as_object().cloned().unwrap_or_else(Map::new);
    s.seq = s.seq.max(snap["seq"].as_u64().unwrap_or(0));
    let (mut resumed, mut failed, mut kept) = (vec![], vec![], 0u32);
    for e in snap["jobs"].as_array().ok_or("jobs missing")? {
        let id = e["id"].as_str().ok_or("bad job")?.to_string(); if s.jobs.contains_key(&id) { continue }
        let st = St::parse(e["state"].as_str().unwrap_or("")).ok_or("bad state")?;
        let mut j = Job { id: id.clone(), kind: e["kind"].as_str().unwrap_or("").into(), key: e["key"].as_str().unwrap_or("").into(), heavy: e["heavy"].as_bool() == Some(true), prio: e["prio"].as_u64().unwrap_or(2).min(4) as u8,
            st, pct: e["pct"].as_f64().unwrap_or(0.0), stage: e["stage"].as_str().unwrap_or("").into(), done: e["done"].as_u64().unwrap_or(0), total: e["total"].as_u64().unwrap_or(0), queued_at: now, started: e["startedAt"].as_u64().unwrap_or(0),
            finished: e["finishedAt"].as_u64().unwrap_or(0), attempts: e["attempts"].as_u64().unwrap_or(0) as u32, max_retries: e["maxRetries"].as_u64().unwrap_or(0) as u32, retry_at: 0, retrying: false, resumable: e["resumable"].as_bool() == Some(true),
            fp: e["fp"].as_str().unwrap_or("").into(), checkpoint: e["checkpoint"].clone(), input: e["input"].clone(), output: e["output"].clone(), error: e["error"].as_str().unwrap_or("").into(), cleanup: e["cleanup"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default() };
        if !st.terminal() {
            let same = !j.fp.is_empty() && fps.get(&id).and_then(|v| v.as_str()) == Some(j.fp.as_str());
            if j.resumable && same { j.st = if st == St::Paused { St::Paused } else { St::Queued }; resumed.push(id.clone()) }
            else { j.st = St::Failed; j.finished = now; j.error = if j.resumable { "input-changed".into() } else { "interrupted".into() }; failed.push(json!({"id": id, "why": j.error, "cleanup": j.cleanup})) }
        } else { kept += 1 }
        s.jobs.insert(id, j);
    }
    s.paused_kinds = snap["pausedKinds"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
    Ok(json!({"resumed": resumed, "failed": failed, "kept": kept}))
}

pub fn process(op: &str, req: &Value) -> Option<Result<Value, String>> {
    if !op.starts_with("bg_") { return None }
    if op == "bg_resource" { return Some(Ok(decision_json(&decide(&sched().cfg, &req["res"])))) }
    let mut s = sched();
    Some(match op {
        "bg_config" => { if let Some(n) = req["maxTotal"].as_u64() { s.cfg.max_total = (n as usize).clamp(1, 8) }
        if let Some(n) = req["maxHeavy"].as_u64() { s.cfg.max_heavy = (n as usize).clamp(1, 4) }
            if let Some(n) = req["ageMs"].as_u64() { s.cfg.age_ms = n.max(1) }
        if let Some(n) = req["starveMs"].as_u64() { s.cfg.starve_ms = n } Ok(json!({"maxTotal": s.cfg.max_total, "maxHeavy": s.cfg.max_heavy, "ageMs": s.cfg.age_ms, "starveMs": s.cfg.starve_ms})) }
        "bg_submit" => submit(&mut s, req), "bg_next" => next(&mut s, req), "bg_update" => update(&mut s, req), "bg_cancel" => cancel(&mut s, req),
        "bg_pause" => pause(&mut s, req), "bg_resume" => resume(&mut s, req),
        "bg_pause_queue" => { let k = req["kind"].as_str().unwrap_or("").to_string(); s.paused_kinds.retain(|x| *x != k); if req["on"].as_bool() == Some(true) && !k.is_empty() { s.paused_kinds.push(k) } Ok(json!({"pausedKinds": s.paused_kinds})) }
        "bg_get" => job_mut(&mut s, req).map(|j| j.view()),
        "bg_list" => { let (kind, st) = (req["kind"].as_str(), req["state"].as_str()); Ok(json!({"jobs": s.jobs.values().filter(|j| kind.is_none_or(|k| j.kind == k) && st.is_none_or(|x| j.st.name() == x)).map(|j| j.view()).collect::<Vec<_>>(), "pausedKinds": s.paused_kinds})) }
        "bg_prune" => { prune(&mut s, req["keep"].as_u64().unwrap_or(KEEP_TERMINAL as u64) as usize); Ok(json!({"jobs": s.jobs.len()})) }
        "bg_snapshot" => Ok(snapshot(&s)), "bg_restore" => restore(&mut s, req),
        "bg_reset" if cfg!(test) || std::env::var_os("LI_TEST").is_some() => { s.jobs.clear(); s.paused_kinds.clear(); s.seq = 0; Ok(json!({"ok": true})) }
        _ => Err("unknown background op".into()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run(op: &str, v: Value) -> Result<Value, String> { process(op, &v).unwrap() }
    fn ok(op: &str, v: Value) -> Value { run(op, v).unwrap() }
    // the scheduler is process-wide state: tests that touch it run one after another
    static LOCK: Mutex<()> = Mutex::new(());
    fn fresh() -> MutexGuard<'static, ()> { let g = LOCK.lock().unwrap_or_else(|e| e.into_inner()); ok("bg_reset", json!({})); ok("bg_config", json!({"maxTotal": 3, "maxHeavy": 1, "ageMs": 60000, "starveMs": 300000})); g }
    fn sub(kind: &str, prio: &str, heavy: bool, now: u64) -> String { ok("bg_submit", json!({"kind": kind, "priority": prio, "class": if heavy {"heavy"} else {"light"}, "now": now}))["id"].as_str().unwrap().to_string() }
    const IDLE: Value = Value::Null;

    #[test] fn lifecycle_and_illegal_transitions() { let _g = fresh();
        let a = sub("import", "normal", false, 0); let r = ok("bg_next", json!({"now": 1, "res": IDLE})); assert_eq!(r["start"], json!([a]));
        ok("bg_update", json!({"id": a, "event": "progress", "done": 3, "total": 4, "stage": "images"}));
        let v = ok("bg_update", json!({"id": a, "event": "progress", "done": 4, "total": 4})); assert!(v["progress"].as_f64().unwrap() < 1.0, "never 100% before done");
        ok("bg_update", json!({"id": a, "event": "progress", "pct": 0.1})); assert!(ok("bg_get", json!({"id": a}))["progress"].as_f64().unwrap() >= 0.98, "monotonic");
        let d = ok("bg_update", json!({"id": a, "event": "done", "output": {"n": 1}, "now": 5})); assert_eq!((d["state"].as_str().unwrap(), d["progress"].as_f64().unwrap()), ("done", 1.0));
        assert!(run("bg_cancel", json!({"id": a})).is_err()); assert!(run("bg_update", json!({"id": a, "event": "done"})).is_err()); assert!(run("bg_resume", json!({"id": a})).is_err()); }
    #[test] fn priorities_and_limits() { let _g = fresh();
        let low = sub("index", "low", true, 0); let hi = sub("open", "interactive", false, 1); let n1 = sub("convert", "normal", true, 2); let n2 = sub("ocr", "normal", true, 3);
        let r = ok("bg_next", json!({"now": 4, "res": IDLE})); let s = r["start"].as_array().unwrap(); assert_eq!(s[0], json!(hi)); assert_eq!(s.len(), 2, "total limit 3, heavy limit 1: interactive + one heavy"); assert_eq!(s[1], json!(n1));
        let _ = (low, n2); assert_eq!(ok("bg_next", json!({"now": 5, "res": IDLE}))["start"].as_array().unwrap().len(), 0, "a free slot, but the heavy limit is reached and only heavy work is waiting");
    }
    #[test] fn duplicates_join_or_reject() { let _g = fresh();
        let a = ok("bg_submit", json!({"kind": "index", "key": "book1", "now": 0})); let b = ok("bg_submit", json!({"kind": "index", "key": "book1", "now": 1}));
        assert_eq!((b["joined"].as_bool(), &b["id"]), (Some(true), &a["id"])); assert!(run("bg_submit", json!({"kind": "index", "key": "book1", "dedupe": "reject"})).is_err());
        assert_eq!(ok("bg_submit", json!({"kind": "index", "key": "book2"}))["joined"], false); assert_eq!(ok("bg_submit", json!({"kind": "convert", "key": "book1"}))["joined"], false, "same key, other kind"); }
    #[test] fn aging_prevents_starvation() { let _g = fresh(); ok("bg_config", json!({"maxTotal": 1, "maxHeavy": 1}));
        let idle = sub("index", "idle", false, 0); let mut first = String::new();
        for i in 0..6 { let n = sub("x", "normal", false, i * 70_000 + 1); let r = ok("bg_next", json!({"now": i * 70_000 + 2})); let s = r["start"][0].as_str().unwrap_or("").to_string(); if i == 0 { first = s.clone() }; if s == idle { break }
            ok("bg_update", json!({"id": s, "event": "done"})); let _ = n; }
        assert_ne!(first, idle, "a fresh normal job goes first"); assert_eq!(ok("bg_get", json!({"id": idle}))["state"], "running", "the idle job eventually runs"); }
    #[test] fn activity_and_pressure_defer_background_work() { let _g = fresh();
        let idx = sub("index", "idle", true, 0); let open = sub("open", "interactive", false, 0);
        let active = json!({"readerActive": true, "audioActive": true, "cores": 4, "memGB": 8, "heapUsed": 100, "heapLimit": 1000});
        let r = ok("bg_next", json!({"now": 1, "res": active})); assert_eq!(r["start"], json!([open]), "idle heavy work waits while reading / listening"); assert_eq!(r["deferred"], 1);
        let r = ok("bg_next", json!({"now": 400_000, "res": active})); assert_eq!(r["start"], json!([idx]), "after the starvation limit it runs anyway (pressure ok)");
        let _g2 = (); ok("bg_reset", json!({})); let n = sub("convert", "normal", true, 0); let p = sub("open", "interactive", false, 0);
        let crit = json!({"heapUsed": 900, "heapLimit": 1000}); let r = ok("bg_next", json!({"now": 1, "res": crit})); assert_eq!(r["start"], json!([p]), "critical memory: only interactive light work"); let _ = n; }
    #[test] fn retry_with_backoff_then_fail() { let _g = fresh();
        let a = ok("bg_submit", json!({"kind": "download", "maxRetries": 2, "now": 0}))["id"].as_str().unwrap().to_string();
        ok("bg_next", json!({"now": 0})); let v = ok("bg_update", json!({"id": a, "event": "fail", "transient": true, "error": "net", "now": 10})); assert_eq!((v["state"].as_str().unwrap(), v["retrying"].as_bool().unwrap()), ("queued", true));
        assert_eq!(ok("bg_next", json!({"now": 500}))["start"].as_array().unwrap().len(), 0, "backoff not over"); assert_eq!(ok("bg_next", json!({"now": 2000}))["start"], json!([a]));
        ok("bg_update", json!({"id": a, "event": "fail", "transient": true, "now": 2100})); ok("bg_next", json!({"now": 10_000}));
        let v = ok("bg_update", json!({"id": a, "event": "fail", "transient": true, "error": "net", "now": 10_100})); assert_eq!(v["state"], "failed", "limit reached"); assert_eq!(v["attempts"], 3);
        let b = ok("bg_submit", json!({"kind": "x"}))["id"].as_str().unwrap().to_string(); ok("bg_next", json!({})); assert_eq!(ok("bg_update", json!({"id": b, "event": "fail", "error": "bad input"}))["state"], "failed", "non-transient never retries"); }
    #[test] fn cancel_pause_resume() { let _g = fresh();
        let q = sub("a", "normal", false, 0); assert_eq!(ok("bg_cancel", json!({"id": q, "now": 1}))["state"], "cancelled", "queued: immediate");
        let r = sub("b", "normal", false, 0); ok("bg_next", json!({})); assert_eq!(ok("bg_cancel", json!({"id": r}))["state"], "cancelling", "running: waits for the engine to stop");
        ok("bg_update", json!({"id": r, "event": "cleanup", "paths": ["tmp/b.part", "tmp/b.part"]})); let v = ok("bg_update", json!({"id": r, "event": "cancelled", "now": 3})); assert_eq!((v["state"].as_str().unwrap(), v["cleanup"].as_array().unwrap().len()), ("cancelled", 1), "temp list reported once for the caller to remove");
        let p = sub("c", "normal", false, 0); ok("bg_next", json!({})); assert_eq!(ok("bg_pause", json!({"id": p}))["state"], "pausing"); ok("bg_update", json!({"id": p, "event": "paused"})); assert!(run("bg_update", json!({"id": p, "event": "progress", "pct": 0.5})).is_err());
        assert_eq!(ok("bg_resume", json!({"id": p, "now": 9}))["state"], "queued"); assert_eq!(ok("bg_next", json!({"now": 9}))["start"], json!([p])); }
    #[test] fn queue_pause_isolates_one_kind() { let _g = fresh();
        let a = sub("index", "normal", false, 0); let b = sub("import", "normal", false, 0); ok("bg_pause_queue", json!({"kind": "index", "on": true}));
        assert_eq!(ok("bg_next", json!({}))["start"], json!([b])); ok("bg_pause_queue", json!({"kind": "index", "on": false})); assert_eq!(ok("bg_next", json!({}))["start"], json!([a])); }
    #[test] fn restart_resumes_only_valid_work() { let _g = fresh();
        let r1 = ok("bg_submit", json!({"kind": "index", "resumable": true, "fp": "h1", "now": 0}))["id"].as_str().unwrap().to_string();
        let r2 = ok("bg_submit", json!({"kind": "index", "resumable": true, "fp": "h2", "now": 0}))["id"].as_str().unwrap().to_string();
        let n = ok("bg_submit", json!({"kind": "download", "now": 0}))["id"].as_str().unwrap().to_string();
        ok("bg_next", json!({"now": 1, "res": {"cores": 8}})); ok("bg_update", json!({"id": r1, "event": "checkpoint", "checkpoint": {"at": 7}}));
        let snap = ok("bg_snapshot", json!({})); ok("bg_reset", json!({}));
        let r = ok("bg_restore", json!({"snapshot": snap, "fps": {r1.clone(): "h1", r2.clone(): "CHANGED"}, "now": 100}));
        assert_eq!(r["resumed"], json!([r1])); let why: Vec<_> = r["failed"].as_array().unwrap().iter().map(|f| (f["id"].as_str().unwrap(), f["why"].as_str().unwrap())).collect();
        assert!(why.contains(&(r2.as_str(), "input-changed")) && why.contains(&(n.as_str(), "interrupted")));
        assert_eq!(ok("bg_get", json!({"id": r1}))["checkpoint"], json!({"at": 7})); assert_eq!(ok("bg_next", json!({"now": 101}))["start"], json!([r1]), "validated work goes back to the queue; nothing was started by the restore itself");
        assert!(run("bg_restore", json!({"snapshot": {"v": 9}})).is_err()); }
    #[test] fn resource_decision() { let _g = fresh();
        let weak = ok("bg_resource", json!({"res": {"cores": 4, "memGB": 3, "readerActive": true}})); assert_eq!((weak["maxTotal"].as_u64(), weak["maxHeavy"].as_u64(), weak["pressure"].as_str()), (Some(1), Some(1), Some("ok")));
        let strong = ok("bg_resource", json!({"res": {"cores": 8, "memGB": 16}})); assert_eq!((strong["maxTotal"].as_u64(), strong["chunk"].as_u64()), (Some(3), Some(120)));
        assert_eq!(ok("bg_resource", json!({"res": {"heapUsed": 70, "heapLimit": 100}}))["pressure"], "high"); assert_eq!(ok("bg_resource", json!({"res": {"lowMemory": true}}))["pressure"], "critical"); }
}
