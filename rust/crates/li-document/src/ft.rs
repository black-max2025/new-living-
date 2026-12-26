//! Paragraph extraction for the search index, from the DIR (Phase 4).
//! Same paragraph rules as the JS extractor (leaf blocks, no nav / toc / hidden / `.li-ui`, 2..6000 chars, section label from the last heading), plus the DIR
//! element id and the enclosing chapter id of every paragraph, so a hit can be traced `book -> chapter -> element -> text position`.
use crate::dir::{from_html, Dir, Element};
use serde_json::{json, Value};

struct Ctx { paras: Vec<String>, sec: Vec<u32>, secs: Vec<(String, String)>, el: Vec<String>, ch: Vec<String>, label: String, cur: i64, last_id: String, n: usize, tpl: bool }

fn hidden(e: &Element) -> bool {
    matches!(e.tag.as_str(), "script" | "style" | "noscript" | "nav" | "template") || e.a.css_id == "toc-list" || e.a.other.contains_key("hidden") || e.a.class.split_whitespace().any(|c| c == "li-ui")
}
fn walk(els: &[Element], c: &mut Ctx, chapter: &str, near_id: &str) {
    for e in els {
        if hidden(e) { continue }
        let ch = if e.a.class.split_whitespace().any(|x| x == "epub-ch") && !e.a.css_id.is_empty() { e.a.css_id.as_str() } else { chapter };
        let nid = if e.a.css_id.is_empty() { near_id } else { e.a.css_id.as_str() };
        if !e.children.is_empty() { walk(&e.children, c, ch, nid); continue }
        if e.kind == "break" { continue }
        let t = e.text.trim(); if t.chars().count() < 2 { continue }
        let t: String = t.chars().take(6000).collect();
        if e.kind == "heading" { c.label = t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(90).collect(); c.cur = -1; }
        if c.cur < 0 || (c.tpl && !nid.is_empty() && nid != c.last_id) { c.secs.push((nid.to_string(), c.label.clone())); c.cur = c.secs.len() as i64 - 1; c.last_id = nid.to_string(); }
        c.n += t.chars().count(); c.paras.push(t); c.sec.push(c.cur as u32); c.el.push(e.id.clone()); c.ch.push(ch.to_string());
    }
}
pub fn extract(req: &Value) -> Result<Value, String> {
    let html = req["html"].as_str().ok_or("html missing")?;
    let mut d = Dir::new("ft"); d.elements = from_html(html); d.finalize();
    let mut c = Ctx { paras: vec![], sec: vec![], secs: vec![], el: vec![], ch: vec![], label: String::new(), cur: -1, last_id: String::new(), n: 0, tpl: req["tpl"].as_bool().unwrap_or(false) };
    walk(&d.elements, &mut c, "", "");
    let (mut ar, mut la) = (0, 0);
    for ch in c.paras.iter().take(60).flat_map(|p| p.chars()).take(6000) { let u = ch as u32; if (0x600..=0x6FF).contains(&u) { ar += 1 } else if (65..=90).contains(&u) || (97..=122).contains(&u) || (0xC0..=0x24F).contains(&u) { la += 1 } }
    let vocab = li_search::vocab_of(c.paras.iter().map(|s| s.as_str()));
    Ok(json!({"paras": c.paras, "sec": c.sec, "secs": c.secs.iter().map(|(i, l)| json!({"id": i, "l": l})).collect::<Vec<_>>(), "n": c.n, "lang": if ar > la { "ar" } else { "la" }, "el": c.el, "ch": c.ch, "vocab": vocab}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn paragraphs_ids_and_chapters() {
        let h = r#"<div class="epub-ch" id="ch1"><h1>الفصل الأول</h1><p>نص أول جميل</p><ul><li>عنصر قائمة</li></ul></div><nav><p>skip me</p></nav><div class="epub-ch" id="ch2"><h2>Two</h2><p>second chapter <b>bold</b> text</p><script>var x=1</script></div>"#;
        let r = extract(&json!({"html": h})).unwrap();
        let paras: Vec<&str> = r["paras"].as_array().unwrap().iter().map(|x| x.as_str().unwrap()).collect();
        assert_eq!(paras, ["الفصل الأول", "نص أول جميل", "عنصر قائمة", "Two", "second chapter bold text"]);
        assert_eq!(r["ch"], json!(["ch1", "ch1", "ch1", "ch2", "ch2"])); assert_eq!(r["secs"][0]["l"], "الفصل الأول"); assert_eq!(r["secs"][1]["l"], "Two"); assert!(r["el"][1].as_str().unwrap().starts_with('e'));
        assert_eq!(r["lang"], "ar");
    }
}
