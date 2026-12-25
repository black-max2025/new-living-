//! EPUB assembly: the JS adapter reads the zip (with its limits) and hands over text; this turns spine documents into
//! sanitized, scoped, cross-linked chapters plus a table of contents restored from nav.xhtml / NCX. Both platforms call it.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use crate::css::{scope_css, CssReport};
use crate::dir::{self, Asset, Attrs, Chapter, CssEntry, Dir, TocEntry};
use crate::sanitize::{self, resolve, Ctx, Mode};

fn lower(s: &str) -> String { s.to_ascii_lowercase() }

fn esc(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;") }

fn decode_entities(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'").replace("&nbsp;", " ").replace("&amp;", "&")
}

fn strip_tags(s: &str) -> String {
    let (mut out, mut inside) = (String::new(), false);
    for ch in s.chars() { match ch { '<' => inside = true, '>' => { inside = false; out.push(' ') } c if !inside => out.push(c), _ => {} } }
    decode_entities(&out).split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Value of attribute `name` inside one tag's text (`<a href="x">`).
fn attr(tag: &str, name: &str) -> Option<String> {
    let l = lower(tag);
    let mut from = 0;
    while let Some(i) = l[from..].find(name) {
        let s = from + i;
        let before_ok = s > 0 && !l.as_bytes()[s - 1].is_ascii_alphanumeric() && l.as_bytes()[s - 1] != b'-' && l.as_bytes()[s - 1] != b':';
        let after = &tag[s + name.len()..];
        let t = after.trim_start();
        if before_ok && t.starts_with('=') {
            let t = t[1..].trim_start();
            let q = t.chars().next()?;
            if q == '"' || q == '\'' { let e = t[1..].find(q)?; return Some(t[1..1 + e].to_owned()) }
            let e = t.find(|c: char| c.is_whitespace() || c == '>').unwrap_or(t.len());
            return Some(t[..e].to_owned());
        }
        from = s + name.len();
    }
    None
}

fn tags<'a>(html: &'a str, name: &str) -> Vec<&'a str> {
    let l = lower(html);
    let needle = format!("<{name}");
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(i) = l[from..].find(&needle) {
        let s = from + i;
        let nb = l.as_bytes().get(s + needle.len()).copied().unwrap_or(b'>');
        if nb == b' ' || nb == b'>' || nb == b'/' || nb == b'\n' || nb == b'\t' || nb == b'\r' {
            if let Some(e) = l[s..].find('>') { out.push(&html[s..s + e + 1]); from = s + e + 1; continue }
        }
        from = s + needle.len();
    }
    out
}

pub(crate) fn blocks<'a>(html: &'a str, name: &str) -> Vec<&'a str> {
    let l = lower(html);
    let (open, close) = (format!("<{name}"), format!("</{name}>"));
    let (mut out, mut from) = (Vec::new(), 0);
    while let Some(i) = l[from..].find(&open) {
        let s = from + i;
        let Some(gt) = l[s..].find('>') else { break };
        let Some(c) = l[s + gt..].find(&close) else { break };
        out.push(&html[s + gt + 1..s + gt + c]);
        from = s + gt + c + close.len();
    }
    out
}

pub(crate) struct Doc<'a> { pub body: &'a str, pub lang: Option<String>, pub dir: Option<String>, pub body_class: Option<String>, pub sheets: Vec<String>, pub inline: Vec<&'a str>, pub viewport: Option<(u32, u32)> }

pub(crate) fn parse_doc<'a>(html: &'a str, path: &str) -> Doc<'a> {
    let l = lower(html);
    let head_end = l.find("<body").unwrap_or(0);
    let head = &html[..head_end];
    let sheets = tags(head, "link").into_iter().filter(|t| attr(t, "rel").map(|r| lower(&r).contains("stylesheet")).unwrap_or(false)).filter_map(|t| attr(t, "href")).map(|h| resolve(path, &h)).collect();
    let inline = blocks(head, "style");
    let viewport = tags(head, "meta").into_iter().find(|t| attr(t, "name").map(|n| lower(&n) == "viewport").unwrap_or(false)).and_then(|t| attr(t, "content")).and_then(|c| {
        let g = |k: &str| c.split(',').find_map(|p| { let (a, b) = p.split_once('=')?; if a.trim().eq_ignore_ascii_case(k) { b.trim().trim_end_matches("px").parse::<u32>().ok() } else { None } });
        Some((g("width")?, g("height")?))
    });
    let html_tag = tags(html, "html").into_iter().next().unwrap_or("");
    let body_tag = tags(html, "body").into_iter().next().unwrap_or("");
    let body = match (l.find("<body"), l.rfind("</body>")) {
        (Some(s), Some(e)) => { let gt = l[s..].find('>').map(|x| s + x + 1).unwrap_or(s); &html[gt..e.max(gt)] }
        (Some(s), None) => { let gt = l[s..].find('>').map(|x| s + x + 1).unwrap_or(s); &html[gt..] }
        _ => html,
    };
    let pick = |n: &str| attr(body_tag, n).or_else(|| attr(html_tag, n)).filter(|v| !v.is_empty());
    let lang = pick("xml:lang").or_else(|| pick("lang"));
    Doc { body, lang, dir: pick("dir"), body_class: attr(body_tag, "class"), sheets, inline, viewport }
}

fn safe_attr(v: &str) -> String { v.chars().filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_').collect() }

struct TocItem { level: usize, title: String, href: String }

fn parse_nav(text: &str) -> Vec<TocItem> {
    let l = lower(text);
    // the <nav> whose epub:type contains "toc"; fall back to the first <nav>
    let navs: Vec<(usize, usize)> = {
        let mut v = Vec::new(); let mut from = 0;
        while let Some(i) = l[from..].find("<nav") { let s = from + i; let Some(e) = l[s..].find("</nav>") else { break }; v.push((s, s + e)); from = s + e + 6; }
        v
    };
    let pick = navs.iter().find(|(s, e)| { let tag_end = l[*s..*e].find('>').map(|x| s + x).unwrap_or(*s); l[*s..tag_end].contains("toc") }).or(navs.first());
    let Some(&(s, e)) = pick else { return vec![] };
    let seg = &text[s..e]; let sl = lower(seg);
    let (mut out, mut level, mut i) = (Vec::new(), 0usize, 0usize);
    while i < sl.len() {
        let Some(rel) = sl[i..].find('<') else { break };
        let p = i + rel;
        if sl[p..].starts_with("<ol") || sl[p..].starts_with("<ul") { level += 1; i = p + 3; }
        else if sl[p..].starts_with("</ol") || sl[p..].starts_with("</ul") { level = level.saturating_sub(1); i = p + 4; }
        else if sl[p..].starts_with("<a") && sl.as_bytes().get(p + 2).map(|c| c.is_ascii_whitespace()).unwrap_or(false) {
            let Some(gt) = sl[p..].find('>') else { break };
            let Some(end) = sl[p + gt..].find("</a>") else { break };
            let href = attr(&seg[p..p + gt + 1], "href").unwrap_or_default();
            let title = strip_tags(&seg[p + gt + 1..p + gt + end]);
            if !title.is_empty() && !href.is_empty() { out.push(TocItem { level: level.max(1), title, href }) }
            i = p + gt + end + 4;
        } else { i = p + 1; }
    }
    out
}

fn parse_ncx(text: &str) -> Vec<TocItem> {
    let l = lower(text);
    let (mut out, mut level, mut i) = (Vec::new(), 0usize, 0usize);
    while i < l.len() {
        let Some(rel) = l[i..].find('<') else { break };
        let p = i + rel;
        if l[p..].starts_with("<navpoint") { level += 1; i = p + 9; }
        else if l[p..].starts_with("</navpoint") { level = level.saturating_sub(1); i = p + 10; }
        else if l[p..].starts_with("<navlabel") {
            let Some(e) = l[p..].find("</navlabel>") else { break };
            let title = strip_tags(&text[p..p + e]);
            let rest = &text[p + e..]; let rl = lower(rest);
            let src = rl.find("<content").and_then(|c| { let g = rl[c..].find('>')?; attr(&rest[c..c + g + 1], "src") });
            if let (false, Some(src)) = (title.is_empty(), src) { out.push(TocItem { level: level.max(1), title, href: src }) }
            i = p + e + 11;
        } else { i = p + 1; }
    }
    out
}

pub fn render(req: &Value) -> Result<Value, String> {
    let fixed = req["fixed"].as_bool().unwrap_or(false);
    let lang_meta = req["meta"]["lang"].as_str().unwrap_or("");
    let spine_in = req["spine"].as_array().ok_or("spine missing")?;
    let css_files: HashMap<String, String> = req["css"].as_object().map(|o| o.iter().filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_owned()))).collect()).unwrap_or_default();
    let mut spine_map: HashMap<String, usize> = HashMap::new();
    for d in spine_in { if let (Some(p), Some(i)) = (d["path"].as_str(), d["index"].as_u64()) { spine_map.insert(p.to_owned(), i as usize); } }
    let nav_path = req["nav"]["path"].as_str().unwrap_or("").to_owned();
    let nav_paths: HashSet<String> = if nav_path.is_empty() { HashSet::new() } else { [nav_path.clone()].into_iter().collect() };
    let (spine_map, nav_paths, images) = (Arc::new(spine_map), Arc::new(nav_paths), Arc::new(Mutex::new(Vec::<String>::new())));

    let mut groups: Vec<String> = Vec::new(); // key per css group
    let mut group_css: Vec<String> = Vec::new();
    let mut css_rep = CssReport::default();
    let mut risks: BTreeMap<&'static str, usize> = BTreeMap::new();
    let mut chapters: Vec<(usize, String, String, Attrs)> = Vec::new(); // (index, path, cleaned html, wrapper)
    let mut skipped = 0usize;

    for d in spine_in {
        let (Some(path), Some(index), Some(html)) = (d["path"].as_str(), d["index"].as_u64(), d["html"].as_str()) else { continue };
        let index = index as usize;
        for (k, v) in sanitize::scan_risks(html) { if k != "style-tag" && k != "link-tag" { *risks.entry(k).or_insert(0) += v } }
        let doc = parse_doc(html, path);
        // stylesheet group
        let mut sheet_text = String::new();
        for s in &doc.sheets { if let Some(t) = css_files.get(s) { sheet_text.push_str(t); sheet_text.push('\n'); } }
        for s in &doc.inline { sheet_text.push_str(s); sheet_text.push('\n'); }
        let class = if sheet_text.trim().is_empty() { String::new() } else {
            let key = sheet_text.clone();
            let k = match groups.iter().position(|g| *g == key) { Some(k) => k, None => {
                groups.push(key); let k = groups.len() - 1;
                let (c, r) = scope_css(&sheet_text, &format!(".li-s{k}"), fixed); css_rep.merge(&r); group_css.push(c); k } };
            format!(" li-s{k}")
        };
        let ctx = Ctx { mode: Mode::Epub, index, doc_path: path.to_owned(), spine: spine_map.clone(), nav_paths: nav_paths.clone(), images: images.clone(), fixed };
        let mut cleaned = sanitize::clean(doc.body, &ctx);
        let plain_len = strip_tags(&cleaned).chars().count();
        if plain_len < 3 && !cleaned.contains("<img") { skipped += 1; continue }
        let mut wrap = Attrs { css_id: format!("ch{index}"), ..Default::default() };
        if let Some(l) = doc.lang.as_deref().map(safe_attr).filter(|s| !s.is_empty()) { wrap.lang = l }
        if let Some(dv) = doc.dir.as_deref().map(lower).filter(|s| s == "rtl" || s == "ltr" || s == "auto") { wrap.dir = dv }
        let bc: String = doc.body_class.as_deref().unwrap_or("").split_whitespace().map(safe_attr).filter(|s| !s.is_empty()).map(|s| format!(" {s}")).collect();
        if fixed {
            let (w, h) = doc.viewport.unwrap_or((0, 0));
            let st = if w > 0 && h > 0 { format!(" style=\"width:{w}px;height:{h}px;position:relative;overflow:hidden\"") } else { String::new() };
            cleaned = format!("<div class=\"li-fxl-page\"{st}>{cleaned}</div>");
        }
        wrap.class = format!("epub-ch{class}{bc}{}", if fixed { " li-fxl" } else { "" });
        chapters.push((index, path.to_owned(), cleaned, wrap));
    }

    // table of contents
    let items: Vec<TocItem> = match (req["nav"]["kind"].as_str(), req["nav"]["text"].as_str()) {
        (Some("nav"), Some(t)) => parse_nav(t), (Some("ncx"), Some(t)) => parse_ncx(t), _ => vec![],
    };
    let present: HashSet<usize> = chapters.iter().map(|c| c.0).collect();
    let toc_base = if nav_path.is_empty() { req["nav"]["base"].as_str().unwrap_or("").to_owned() } else { nav_path.clone() };
    let mut li = String::new(); let mut kept = 0usize; let mut toc_entries: Vec<TocEntry> = Vec::new();
    for it in &items {
        let (path, frag) = match it.href.split_once('#') { Some((p, f)) => (p, Some(f)), None => (it.href.as_str(), None) };
        let target = if path.is_empty() { None } else { spine_map.get(&resolve(&toc_base, path)).copied() };
        let Some(idx) = target.filter(|i| present.contains(i)) else { continue };
        let href = match frag { Some(f) if !f.is_empty() => format!("#e{idx}-{}", percent_encoding::percent_decode_str(f).decode_utf8_lossy()), _ => format!("#ch{idx}") };
        li.push_str(&format!("<li class=\"lv{}\"><a href=\"{}\" dir=\"auto\">{}</a></li>", it.level.min(4), esc(&href), esc(&it.title))); kept += 1;
        toc_entries.push(TocEntry { title: it.title.clone(), target: href.clone(), level: it.level.min(4) as u8 });
    }
    let rtl = ["ar", "fa", "he", "ur"].iter().any(|p| lang_meta.to_ascii_lowercase().starts_with(p));
    let toc_html = if kept > 0 { let t = if rtl { "المحتويات" } else { "Contents" }; format!("<nav class=\"bk-toc\" id=\"toc\" aria-label=\"{t}\"><h2>{t}</h2><ol>{li}</ol></nav>") } else { String::new() };

    let mut css = group_css.join("\n");
    css.push_str("\n.bk-toc{margin:0 0 40px}.bk-toc ol{list-style:none;padding:0;margin:0}.bk-toc li{margin:.35em 0}.bk-toc .lv2{padding-inline-start:1.2em}.bk-toc .lv3{padding-inline-start:2.4em}.bk-toc .lv4{padding-inline-start:3.6em}.li-fxl{overflow-x:auto}.li-fxl-page img{max-width:100%}");
    let imgs = images.lock().map(|g| g.clone()).unwrap_or_default();
    let report = json!({"removed_risks": risks, "css": {"rules_kept": css_rep.rules_kept, "rules_dropped": css_rep.rules_dropped, "declarations_dropped": css_rep.declarations_dropped, "at_rules_dropped": css_rep.at_rules_dropped, "removed": css_rep.removed},
                    "css_groups": groups.len(), "toc_entries_in": items.len(), "toc_entries_kept": kept, "chapters_skipped_empty": skipped, "fixed_layout": fixed});

    // The DIR document: every chapter's blocks become elements; the chapter HTML the reader shows is rendered from it.
    let mut d = Dir::new("epub");
    if !lang_meta.is_empty() { d.languages.push(lang_meta.split('-').next().unwrap_or("").to_ascii_lowercase()) }
    let mut ranges = Vec::new();
    for (index, path, cleaned, wrap) in &chapters {
        let start = d.elements.len();
        let mut els = dir::from_html(cleaned);
        for e in els.iter_mut() { e.src = "epub".into() }
        d.elements.append(&mut els);
        ranges.push((start, d.elements.len(), *index, path.clone(), wrap.clone()));
    }
    d.finalize();
    for (s, e, index, path, wrap) in ranges {
        if s == e { continue }
        let title = d.elements[s..e].iter().find(|x| x.kind == "heading").map(|x| x.text.clone()).unwrap_or_default();
        d.chapters.push(Chapter { id: format!("ch{index}"), title, level: 1, from: d.elements[s].id.clone(), to: d.elements[e - 1].id.clone(), src: path, wrapper: wrap });
    }
    d.toc = toc_entries;
    for (k, c) in group_css.iter().enumerate() { d.css.push(CssEntry { id: format!("li-s{k}"), origin: "epub".into(), scope: format!(".li-s{k}"), rules: c.clone() }) }
    for (k, p) in imgs.iter().enumerate() { d.assets.push(Asset { id: format!("a{}", k + 1), kind: "image".into(), path: p.clone() }) }
    if fixed { d.ext.push("fixed".into()) }
    d.x = json!({"x-epub": report});
    let chapters_json: Vec<Value> = d.chapters.iter().map(|c| { let idx: usize = c.id[2..].parse().unwrap_or(0); json!({"index": idx, "html": dir::chapter_html(&d, c)}) }).collect();
    let mut out = json!({"ok": true, "chapters": chapters_json, "toc_html": toc_html, "css": css, "images": imgs, "report": report});
    if req["dir"].as_bool().unwrap_or(false) { out["dir"] = d.to_value(); }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nav_and_ncx() {
        let n = parse_nav(r##"<nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a><ol><li><a href="c1.xhtml#s">Sub</a></li></ol></li></ol></nav>"##);
        assert_eq!((n.len(), n[0].level, n[1].level, n[1].href.as_str()), (2, 1, 2, "c1.xhtml#s"));
        let x = parse_ncx(r#"<navMap><navPoint><navLabel><text>A</text></navLabel><content src="a.xhtml"/><navPoint><navLabel><text>B</text></navLabel><content src="b.xhtml#x"/></navPoint></navPoint></navMap>"#);
        assert_eq!((x.len(), x[1].level, x[1].title.as_str()), (2, 2, "B"));
    }
    #[test]
    fn renders_chapter_with_css_toc_and_links() {
        let req = json!({"op":"epub_render","meta":{"lang":"en"},"spine":[
            {"index":1,"path":"O/a.xhtml","html":"<html lang=\"en\"><head><link rel=\"stylesheet\" href=\"s.css\"/></head><body class=\"k\"><h1 id=\"t\">A</h1><p class=\"pubmark\">x<a href=\"b.xhtml#n\">1</a></p><script>bad()</script></body></html>"},
            {"index":2,"path":"O/b.xhtml","html":"<html><body><p id=\"n\">note text</p></body></html>"}],
          "css":{"O/s.css":".pubmark{color:#a00;position:fixed} body{margin:0}"},
          "nav":{"kind":"nav","path":"O/nav.xhtml","text":"<nav epub:type=\"toc\"><ol><li><a href=\"a.xhtml\">First</a></li><li><a href=\"b.xhtml#n\">Second</a></li></ol></nav>"}});
        let o = render(&req).unwrap();
        let h0 = o["chapters"][0]["html"].as_str().unwrap();
        assert!(h0.contains("id=\"ch1\"") && h0.contains("li-s0") && h0.contains(" k") && h0.contains("lang=\"en\"") && h0.contains("href=\"#e2-n\"") && !h0.contains("script"), "{h0}");
        assert!(o["css"].as_str().unwrap().contains(".li-s0 .pubmark{color:#a00;}"), "{}", o["css"]);
        assert!(o["toc_html"].as_str().unwrap().contains("href=\"#e2-n\""), "{}", o["toc_html"]);
        assert_eq!(o["report"]["removed_risks"]["script"], 1);
    }
}
