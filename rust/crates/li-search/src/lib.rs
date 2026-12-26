//! Search and Index Core (Phase 4).
//!
//! One engine for Windows (napi) and Android (JNI). It owns normalisation, vocabulary, matching, snippets and highlight ranges; the records themselves stay in
//! the app's own IndexedDB database `li-ft` (stores `c`, `v`, `m`, unchanged) and are loaded here into a bounded in-process cache, so a search sends only the query.
//! Only text crosses the bridge. Matching semantics are those of the previous JS engine (substring match on normalised text, phrase = ordered normalised
//! phrase) so results are identical; the original text is always what is returned and highlighted.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use unicode_normalization::char::decompose_canonical;

/// Name reported by `li_core::info_json`.
pub const MODULE: &str = "search";

// ---------------------------------------------------------------- normalisation
/// Same marks as the JS engine: U+064B..065F, U+0670 (dagger alef), U+0640 (tatweel), U+06D6..06ED (Quranic marks).
fn is_diac(c: char) -> bool { matches!(c, '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{0640}' | '\u{06D6}'..='\u{06ED}') }
fn fold_ar(c: char) -> char {
    match c {
        'أ' | 'إ' | 'آ' | 'ٱ' => 'ا', 'ى' | 'ئ' | 'ی' => 'ي', 'ة' => 'ه', 'ؤ' => 'و', 'ک' => 'ك',
        '\u{0660}'..='\u{0669}' => (b'0' + (c as u32 - 0x660) as u8) as char,
        _ => c,
    }
}
/// Normalised text plus, for every normalised char, the UTF-16 span `[s, e)` of the original char it came from (so highlights point into the original text).
pub struct Norm { pub text: String, pub chars: Vec<char>, pub s: Vec<u32>, pub e: Vec<u32> }
pub fn normalize_map(src: &str) -> Norm {
    let mut chars = Vec::with_capacity(src.len()); let mut s = Vec::new(); let mut e = Vec::new(); let mut u = 0u32;
    for c in src.chars() {
        let w = c.len_utf16() as u32;
        for lc in c.to_lowercase() {
            decompose_canonical(lc, |d| {
                if ('\u{0300}'..='\u{036F}').contains(&d) || is_diac(d) { return }
                chars.push(fold_ar(d)); s.push(u); e.push(u + w);
            });
        }
        u += w;
    }
    Norm { text: chars.iter().collect(), chars, s, e }
}
pub fn normalize(src: &str) -> String {
    let mut out = String::with_capacity(src.len());
    for c in src.chars() { for lc in c.to_lowercase() { decompose_canonical(lc, |d| { if !(('\u{0300}'..='\u{036F}').contains(&d) || is_diac(d)) { out.push(fold_ar(d)) } }); } }
    out
}
fn is_js_space(c: char) -> bool { c.is_whitespace() || c == '\u{FEFF}' }
fn is_word_char(c: char) -> bool {
    !(is_js_space(c) || ('\u{0}'..='/').contains(&c) || (':'..='@').contains(&c) || ('['..='`').contains(&c) || ('{'..='\u{BF}').contains(&c) || ('\u{2000}'..='\u{206F}').contains(&c) || matches!(c, '،' | '؛' | '؟' | '«' | '»'))
}
/// Per-book vocabulary string, same format as before (`' ' + words joined by ' '`; words of 2..29 UTF-16 units, first-seen order).
pub fn vocab_of<'a, I: IntoIterator<Item = &'a str>>(paras: I) -> String {
    let mut seen = std::collections::HashSet::new(); let mut out = String::from(" ");
    let mut first = true;
    for p in paras {
        let n = normalize(p); let mut w = String::new();
        let mut flush = |w: &mut String, out: &mut String, first: &mut bool| {
            let l: usize = w.chars().map(|c| c.len_utf16()).sum();
            if l > 1 && l < 30 && seen.insert(w.clone()) { if !*first { out.push(' ') } out.push_str(w); *first = false }
            w.clear();
        };
        for c in n.chars() { if is_word_char(c) { w.push(c) } else if !w.is_empty() { flush(&mut w, &mut out, &mut first) } }
        if !w.is_empty() { flush(&mut w, &mut out, &mut first) }
    }
    out
}

// ---------------------------------------------------------------- query
pub struct Query { pub terms: Vec<String>, pub phrase: bool, pub text: String }
fn is_sep(c: char) -> bool { is_js_space(c) || matches!(c, '،' | ',' | ';' | ':' | '!' | '?' | '(' | ')' | '[' | ']' | '{' | '}' | '"' | '«' | '»') }
fn collapse(s: &str) -> String { let mut o = String::with_capacity(s.len()); let mut sp = false; for c in s.chars() { if is_js_space(c) { if !sp { o.push(' ') } sp = true } else { o.push(c); sp = false } } o }
pub fn parse_query(q: &str) -> Query {
    let t = q.trim();
    let phrase_src = if t.len() > 2 && t.starts_with('"') && t.ends_with('"') { Some(&t[1..t.len() - 1]) } else { None };
    let n = normalize(phrase_src.unwrap_or(q));
    let terms: Vec<String> = n.split(is_sep).filter(|x| !x.is_empty()).take(8).map(String::from).collect();
    let phrase = phrase_src.is_some() && terms.len() > 1;
    let text = phrase_src.map(|p| collapse(&normalize(p)).trim().to_string()).unwrap_or_default();
    Query { terms, phrase, text }
}

// ---------------------------------------------------------------- records and cache
#[derive(Default, Clone)]
struct Rec { paras: Vec<String>, nn: Vec<String>, sec: Vec<u32>, secs: Vec<(String, String)>, el: Vec<String>, ch: Vec<String>, chars: usize }
struct Store { recs: HashMap<String, Rec>, order: Vec<String>, pending: HashMap<String, Rec>, budget: usize, used: usize }
static STORE: Mutex<Option<Store>> = Mutex::new(None);
fn with_store<R>(f: impl FnOnce(&mut Store) -> R) -> R {
    let mut g = STORE.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(|| Store { recs: HashMap::new(), order: Vec::new(), pending: HashMap::new(), budget: 8_000_000, used: 0 }))
}
impl Store {
    fn touch(&mut self, k: &str) { self.order.retain(|x| x != k); self.order.push(k.to_string()); }
    fn put(&mut self, k: String, r: Rec) {
        if let Some(o) = self.recs.remove(&k) { self.used -= o.chars }
        self.used += r.chars; self.recs.insert(k.clone(), r); self.touch(&k);
        while self.used > self.budget && self.order.len() > 1 { let old = self.order.remove(0); if old == k { self.order.push(old); break }
            if let Some(o) = self.recs.remove(&old) { self.used -= o.chars } }
    }
}
fn strs(v: &Value) -> Vec<String> { v.as_array().map(|a| a.iter().map(|x| x.as_str().unwrap_or("").to_string()).collect()).unwrap_or_default() }

fn load(req: &Value) -> Result<Value, String> {
    let th = req["th"].as_str().ok_or("th missing")?.to_string();
    let first = req["part"].as_u64().unwrap_or(0) == 0;
    let (paras, sec) = (strs(&req["paras"]), req["sec"].as_array().map(|a| a.iter().map(|x| x.as_u64().unwrap_or(0) as u32).collect::<Vec<_>>()).unwrap_or_default());
    if sec.len() != paras.len() { return Err("sec/paras length mismatch".into()) }
    let done = with_store(|s| {
        if first { s.pending.insert(th.clone(), Rec::default()); }
        let r = s.pending.get_mut(&th).ok_or("part order")?;
        if first { r.secs = req["secs"].as_array().map(|a| a.iter().map(|x| (x["id"].as_str().unwrap_or("").to_string(), x["l"].as_str().unwrap_or("").to_string())).collect()).unwrap_or_default(); }
        let (el, ch) = (strs(&req["el"]), strs(&req["ch"]));
        for (i, p) in paras.iter().enumerate() { r.chars += p.chars().count(); r.nn.push(normalize(p)); r.el.push(el.get(i).cloned().unwrap_or_default()); r.ch.push(ch.get(i).cloned().unwrap_or_default()); }
        r.paras.extend(paras); r.sec.extend(sec);
        if req["last"].as_bool().unwrap_or(true) { let r = s.pending.remove(&th).unwrap_or_default(); let n = r.paras.len(); s.put(th.clone(), r); Ok::<Option<usize>, &str>(Some(n)) } else { Ok(None) }
    })?;
    Ok(json!({"ok": true, "loaded": done.is_some(), "paras": done.unwrap_or(0)}))
}

fn find_all(hay: &str, needle: &str) -> Vec<usize> { let mut v = Vec::new(); if needle.is_empty() { return v } let mut from = 0; while let Some(i) = hay[from..].find(needle) { v.push(from + i); from += i + needle.len().max(1); while !hay.is_char_boundary(from) { from += 1 } } v }

/// Ranges `[start,end)` (UTF-16 units of the original paragraph) of every query term.
fn ranges_in(para: &str, terms: &[String]) -> Vec<(u32, u32)> {
    let nm = normalize_map(para); let mut cuts: Vec<usize> = nm.text.char_indices().map(|(b, _)| b).collect(); cuts.push(nm.text.len());
    let ci = |b: usize| cuts.binary_search(&b).unwrap_or_else(|x| x);
    let mut out: Vec<(u32, u32)> = Vec::new();
    // a match keeps the marks (tashkeel, accents) that follow its last letter, so the highlight is the whole written word form
    let oc: Vec<char> = para.chars().collect(); let ou = u16_to_char_idx(&oc);
    let is_mark = |c: char| is_diac(c) || ('\u{0300}'..='\u{036F}').contains(&c);
    for t in terms { for b in find_all(&nm.text, t) { let (a, z) = (ci(b), ci(b + t.len())); if z > a && z <= nm.chars.len() {
        let mut end = nm.e[z - 1]; let mut k = ou.binary_search(&(end as usize)).unwrap_or_else(|x| x);
        while k < oc.len() && is_mark(oc[k]) { end += oc[k].len_utf16() as u32; k += 1 }
        out.push((nm.s[a], end)); } } }
    out.sort(); let mut m: Vec<(u32, u32)> = Vec::new();
    for r in out { if let Some(l) = m.last_mut() { if r.0 <= l.1 { l.1 = l.1.max(r.1); continue } } m.push(r) }
    m
}
fn u16_to_char_idx(chars: &[char]) -> Vec<usize> { let mut v = Vec::with_capacity(chars.len() + 1); let mut u = 0; for c in chars { v.push(u); u += c.len_utf16() } v.push(u); v }

fn snippet(para: &str, ranges: &[(u32, u32)], width: usize) -> Value {
    // whitespace-collapsed copy of the original with a map from original char index to collapsed index
    let oc: Vec<char> = para.chars().collect(); let u = u16_to_char_idx(&oc);
    let (mut cc, mut cmap, mut sp) = (Vec::with_capacity(oc.len()), Vec::with_capacity(oc.len()), false);
    for c in &oc { cmap.push(cc.len()); if is_js_space(*c) { if !sp { cc.push(' ') } sp = true } else { cc.push(*c); sp = false } }
    let to_c = |x: u32| -> usize { let i = u.binary_search(&(x as usize)).unwrap_or_else(|p| p); if i >= cmap.len() { cc.len() } else { cmap[i] } };
    let rs: Vec<(usize, usize)> = ranges.iter().map(|r| (to_c(r.0), to_c(r.1).max(to_c(r.0)))).collect();
    let (best, bl) = rs.iter().min_by_key(|r| r.0).map(|r| (r.0, r.1 - r.0)).unwrap_or((0, 0));
    let (s, e) = (best.saturating_sub(width), (best + bl + width).min(cc.len()));
    let mut pieces: Vec<Value> = Vec::new(); let mut last = s;
    for (a, z) in rs.iter().filter(|r| r.1 > s && r.0 < e) { let (a, z) = ((*a).max(last).max(s), (*z).min(e)); if z <= a { continue }
            if a > last { pieces.push(json!([cc[last..a].iter().collect::<String>(), 0])) } pieces.push(json!([cc[a..z].iter().collect::<String>(), 1])); last = z }
    if last < e { pieces.push(json!([cc[last..e].iter().collect::<String>(), 0])) }
    json!({"pre": s > 0, "post": e < cc.len(), "pieces": pieces})
}

fn search(req: &Value) -> Result<Value, String> {
    let q = parse_query(req["q"].as_str().ok_or("q missing")?);
    let (limit, per_book, width) = (req["limit"].as_u64().unwrap_or(250) as usize, req["perBook"].as_u64().unwrap_or(25) as usize, req["width"].as_u64().unwrap_or(90) as usize);
    if q.terms.is_empty() || (q.terms.len() == 1 && q.terms[0].chars().count() < 2) { return Ok(json!({"results": [], "scanned": 0, "missing": []})) }
    let cands = req["cands"].as_array().ok_or("cands missing")?;
    let missing: Vec<String> = with_store(|s| cands.iter().filter_map(|c| c["th"].as_str()).filter(|t| !s.recs.contains_key(*t)).map(String::from).collect());
    if !missing.is_empty() { return Ok(json!({"results": [], "scanned": 0, "missing": missing})) }
    let mut results: Vec<Value> = Vec::new(); let mut scanned = 0;
    with_store(|s| { for c in cands {
        if results.len() >= limit { break }
        let (th, k) = (c["th"].as_str().unwrap_or(""), c["k"].as_str().unwrap_or(""));
        s.touch(th); let r = match s.recs.get(th) { Some(r) => r, None => continue };
        scanned += 1; let (mut hits, tot) = (0, r.nn.len());
        for (p, n) in r.nn.iter().enumerate() {
            if hits >= per_book || results.len() >= limit { break }
            let ok = if q.phrase { n.contains(&q.terms[0]) && collapse(n).contains(&q.text) } else { q.terms.iter().all(|t| n.contains(t.as_str())) };
            if !ok { continue }
            hits += 1;
            let rg = ranges_in(&r.paras[p], &q.terms); let sn = snippet(&r.paras[p], &rg, width);
            let oc: Vec<char> = r.paras[p].chars().collect(); let u = u16_to_char_idx(&oc);
            let st = rg.iter().map(|x| x.0).min().unwrap_or(0); let ci = u.binary_search(&(st as usize)).unwrap_or_else(|x| x);
            let quote: String = oc[ci.min(oc.len())..(ci + 70).min(oc.len())].iter().collect::<String>().trim_end().to_string();
            let sec = r.sec.get(p).copied().unwrap_or(0) as usize; let (sid, lab) = r.secs.get(sec).cloned().unwrap_or_default();
            let pct = if tot > 1 { ((p as f64 / (tot - 1) as f64) * 1000.0).round() / 10.0 } else { 0.0 };
            results.push(json!({"k": k, "th": th, "pi": p, "para": r.paras[p], "label": lab, "secId": sid, "pct": pct, "terms": q.terms, "sn": sn, "quote": quote, "eid": r.el[p], "ch": r.ch[p], "ranges": rg}));
        } } });
    Ok(json!({"results": results, "scanned": scanned, "missing": []}))
}

/// Entry point for the document dispatcher. `None` = not a search op.
pub fn process(op: &str, req: &Value) -> Option<Result<Value, String>> {
    Some(match op {
        "ft_norm" => Ok(json!({"norm": strs(&req["texts"]).iter().map(|t| normalize(t)).collect::<Vec<_>>()})),
        "ft_vocab" => Ok(json!({"vocab": vocab_of(strs(&req["paras"]).iter().map(|s| s.as_str()))})),
        "ft_load" => load(req),
        "ft_search" => search(req),
        "ft_drop" => { with_store(|s| { for t in strs(&req["ths"]) { if let Some(o) = s.recs.remove(&t) { s.used -= o.chars } s.order.retain(|x| *x != t); } }); Ok(json!({"ok": true})) }
        "ft_config" => { with_store(|s| { if let Some(b) = req["budget"].as_u64() { s.budget = b as usize } }); Ok(json!({"ok": true})) }
        "ft_stats" => Ok(with_store(|s| json!({"records": s.recs.len(), "chars": s.used, "budget": s.budget}))),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn arabic_and_latin_fold() {
        assert_eq!(normalize("التأمُّل"), "التامل"); assert_eq!(normalize("الحكمة"), "الحكمه"); assert_eq!(normalize("العُلا"), "العلا");
        assert_eq!(normalize("Café Müller ÑANDÚ"), "cafe muller nandu"); assert_eq!(normalize("٣٤٥"), "345"); assert_eq!(normalize("مؤمن قائم"), "مومن قايم");
    }
    #[test] fn map_points_into_original() {
        let t = "قالَ التَّأمُّلُ جميل"; let rg = ranges_in(t, &["التامل".to_string()]);
        let u: Vec<u16> = t.encode_utf16().collect(); let s = String::from_utf16(&u[rg[0].0 as usize..rg[0].1 as usize]).unwrap(); assert_eq!(s, "التَّأمُّلُ"); }
    #[test] fn query_parse() {
        let q = parse_query("\"Universally Acknowledged\""); assert!(q.phrase && q.terms == ["universally", "acknowledged"] && q.text == "universally acknowledged");
        assert!(!parse_query("\"one\"").phrase); assert_eq!(parse_query("a، b;c").terms, ["a", "b", "c"]);
    }
    #[test] fn vocab_matches_old_format() { assert_eq!(vocab_of(["Hello, World! a hello"]), " hello world"); }
    #[test] fn load_and_search() {
        let r = process("ft_load", &json!({"th": "t1", "paras": ["في البدء كانت الكلمة، والتأمُّل في الحياة", "A truth universally acknowledged"], "sec": [0, 1], "secs": [{"id": "a", "l": "الفصل"}, {"id": "b", "l": "Ch"}], "el": ["e1", "e2"], "ch": ["ch1", "ch2"], "part": 0, "last": true})).unwrap().unwrap(); assert_eq!(r["loaded"], true);
        let s = process("ft_search", &json!({"q": "التامل", "cands": [{"k": "b1", "th": "t1"}]})).unwrap().unwrap(); assert_eq!(s["results"].as_array().unwrap().len(), 1);
        let h = &s["results"][0]; assert_eq!(h["eid"], "e1"); assert_eq!(h["ch"], "ch1"); assert_eq!(h["label"], "الفصل");
        assert!(h["sn"]["pieces"].as_array().unwrap().iter().any(|p| p[1] == 1 && p[0].as_str().unwrap().contains("التَّأمُّل") || p[1] == 1 && p[0].as_str().unwrap().contains("التأمُّل")));
        let m = process("ft_search", &json!({"q": "zeppelin", "cands": [{"k": "b1", "th": "nope"}]})).unwrap().unwrap(); assert_eq!(m["missing"][0], "nope");
        let p = process("ft_search", &json!({"q": "\"acknowledged universally\"", "cands": [{"k": "b1", "th": "t1"}]})).unwrap().unwrap(); assert!(p["results"].as_array().unwrap().is_empty());
    }
}
