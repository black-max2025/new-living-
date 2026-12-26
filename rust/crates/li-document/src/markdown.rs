//! Markdown (CommonMark + tables, strikethrough, footnotes, task lists, YAML front matter) → sanitized HTML.

use pulldown_cmark::{html, Event, Options, Parser, Tag, TagEnd};
use serde_json::{json, Value};

use crate::sanitize::{clean, Ctx};

pub fn render(text: &str) -> Value {
    let mut o = Options::empty();
    o.insert(Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_FOOTNOTES | Options::ENABLE_TASKLISTS | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS);
    let (mut title, mut author, mut meta_text, mut in_meta) = (String::new(), String::new(), String::new(), false);
    let events: Vec<Event> = Parser::new_ext(text, o).filter_map(|e| match e {
        Event::Start(Tag::MetadataBlock(_)) => { in_meta = true; None }
        Event::End(TagEnd::MetadataBlock(_)) => { in_meta = false; None }
        Event::Text(t) if in_meta => { meta_text.push_str(&t); None }
        other => Some(other),
    }).collect();
    for line in meta_text.lines() {
        if let Some((k, v)) = line.split_once(':') {
            let v = v.trim().trim_matches(|c| c == '"' || c == '\'').to_owned();
            match k.trim().to_ascii_lowercase().as_str() { "title" => title = v, "author" | "authors" => author = v, _ => {} }
        }
    }
    let mut raw = String::new();
    html::push_html(&mut raw, events.into_iter());
    let raw = raw.replace("<table>", "<div class=\"li-tbl\"><table>").replace("</table>", "</table></div>");
    let body = clean(&raw, &Ctx::plain());
    // first level-1 heading is the book title when the front matter has none
    if title.is_empty() { if let Some(s) = body.find("<h1") { if let Some(e) = body[s..].find("</h1>") { let inner = &body[s..s + e]; if let Some(g) = inner.find('>') { title = inner[g + 1..].replace(['<', '>'], "").trim().to_owned() } } } }
    json!({"ok": true, "html": body, "title": title, "author": author})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn basics() {
        let o = render("---\ntitle: T1\nauthor: A\n---\n# H\n\n- a\n- b\n\n| x | y |\n|---|---|\n| 1 | 2 |\n\n~~s~~ **b** `c` <script>x</script>\n");
        let h = o["html"].as_str().unwrap();
        assert!(h.contains("<h1") && h.contains("<ul>") && h.contains("<table>") && h.contains("<del>") && h.contains("<strong>") && h.contains("<code>") && !h.contains("script"), "{h}");
        assert_eq!((o["title"].as_str(), o["author"].as_str()), (Some("T1"), Some("A")));
        assert!(!h.contains("title:"), "{h}");
    }
}
