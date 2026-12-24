//! Plain text → structured HTML blocks: headings (`#…` and "Chapter N"-style lines), lists, quotes, line-preserving paragraphs.
//! The adapter decodes the bytes; this only reads text.

use serde_json::{json, Value};

fn esc(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;") }

fn bullet(line: &str) -> Option<(bool, &str)> {
    let t = line.trim_start();
    for p in ["- ", "* ", "• ", "– ", "+ "] { if let Some(r) = t.strip_prefix(p) { return Some((false, r.trim())) } }
    let digits = t.chars().take_while(|c| c.is_ascii_digit() || ('٠'..='٩').contains(c)).count();
    if digits > 0 && digits <= 3 {
        let rest = &t[t.char_indices().nth(digits).map(|(i, _)| i).unwrap_or(t.len())..];
        for p in [". ", ") ", "- "] { if let Some(r) = rest.strip_prefix(p) { return Some((true, r.trim())) } }
    }
    None
}

fn chapter_line(b: &str) -> bool {
    if b.contains('\n') || b.chars().count() > 70 { return false }
    let l = b.trim().to_lowercase();
    ["chapter ", "part ", "chapitre ", "partie ", "capítulo ", "capitulo ", "parte ", "capitolo ", "bab ", "bagian ", "الفصل ", "الباب ", "الجزء ", "القسم ", "المقدمة", "خاتمة", "الخاتمة"]
        .iter().any(|k| l.starts_with(k) || l == k.trim())
}

pub fn render(text: &str) -> Value {
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n").replace('\r', "\n");
    let text = text.trim();
    let mut title = String::new();
    let mut blocks: Vec<String> = text.split("\n\n").flat_map(|s| s.split("\n\n\n")).map(|s| s.trim_matches('\n').to_owned()).filter(|s| !s.trim().is_empty()).collect();
    // blank lines may carry spaces
    if blocks.len() < 2 { blocks = text.split('\n').map(|s| s.to_owned()).filter(|s| !s.trim().is_empty()).collect(); }
    if blocks.len() < 4 && text.chars().count() > 2000 { blocks = text.split('\n').map(|s| s.to_owned()).filter(|s| !s.trim().is_empty()).collect(); }
    let mut out: Vec<String> = Vec::new();
    for b in &blocks {
        let b = b.trim();
        if b.is_empty() { continue }
        let one_line = !b.contains('\n');
        if one_line {
            let hashes = b.chars().take_while(|&c| c == '#').count();
            if (1..=3).contains(&hashes) && b[hashes..].starts_with(' ') {
                let t = b[hashes + 1..].trim();
                if out.is_empty() && hashes == 1 { title = t.to_owned() }
                out.push(format!("<h{0} dir=\"auto\">{1}</h{0}>", hashes + 1, esc(t))); continue;
            }
            if chapter_line(b) { out.push(format!("<h2 dir=\"auto\">{}</h2>", esc(b))); continue }
        }
        let lines: Vec<&str> = b.lines().map(|l| l.trim_end()).filter(|l| !l.trim().is_empty()).collect();
        if !lines.is_empty() && lines.iter().all(|l| bullet(l).is_some()) && (lines.len() > 1 || bullet(lines[0]).is_some()) {
            let ordered = bullet(lines[0]).map(|x| x.0).unwrap_or(false);
            let tag = if ordered { "ol" } else { "ul" };
            out.push(format!("<{tag}>{}</{tag}>", lines.iter().map(|l| format!("<li dir=\"auto\">{}</li>", esc(bullet(l).unwrap().1))).collect::<String>()));
            continue;
        }
        if lines.iter().all(|l| l.trim_start().starts_with('>')) {
            let inner: Vec<String> = lines.iter().map(|l| esc(l.trim_start().trim_start_matches('>').trim())).collect();
            out.push(format!("<blockquote dir=\"auto\"><p>{}</p></blockquote>", inner.join("<br>"))); continue;
        }
        out.push(format!("<p dir=\"auto\">{}</p>", lines.iter().map(|l| esc(l)).collect::<Vec<_>>().join("<br>")));
    }
    json!({"ok": true, "html": out.join("\n"), "title": title, "blocks": out.len()})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn structure() {
        let o = render("# Book\n\nChapter 1\n\nText line one\nline two\n\n- a\n- b\n\n1. x\n2. y\n\n> quote\n\nالفصل الأول\n\nمرحبا");
        let h = o["html"].as_str().unwrap();
        assert!(h.contains("<h2 dir=\"auto\">Book</h2>") && h.contains("<h2 dir=\"auto\">Chapter 1</h2>") && h.contains("<ul>") && h.contains("<ol>") && h.contains("<blockquote") && h.contains("الفصل الأول</h2>"), "{h}");
        assert!(h.contains("Text line one<br>line two"), "{h}");
        assert_eq!(o["title"], "Book");
    }
}
