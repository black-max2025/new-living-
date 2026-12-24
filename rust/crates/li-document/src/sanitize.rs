//! HTML sanitizer shared by every format: scripts, handlers, active content and remote resources are removed,
//! ids/links/images can be re-addressed (EPUB), inline styles are filtered. One policy for Windows and Android.

use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex};

use html5ever::tendril::StrTendril;
use html5ever::tokenizer::states::RawKind;
use html5ever::tokenizer::{BufferQueue, TagKind, Token, TokenSink, TokenSinkResult, Tokenizer, TokenizerOpts};

use percent_encoding::percent_decode_str;

#[derive(Clone)]
pub enum Mode {
    /// Single stand-alone document (HTML reading mode, Markdown): ids kept, links `#`/http(s)/mailto, images only as data:.
    Plain,
    /// One document of an EPUB: ids prefixed `e<index>-`, relative links mapped to chapters, images become `li-img:<path>` tokens.
    Epub,
}

#[derive(Clone)]
pub struct Ctx {
    pub mode: Mode,
    pub index: usize,
    pub doc_path: String,
    pub spine: Arc<HashMap<String, usize>>,
    pub nav_paths: Arc<HashSet<String>>,
    pub images: Arc<Mutex<Vec<String>>>,
    pub fixed: bool,
}

impl Ctx {
    pub fn plain() -> Ctx {
        Ctx { mode: Mode::Plain, index: 0, doc_path: String::new(), spine: Default::default(), nav_paths: Default::default(), images: Default::default(), fixed: false }
    }
}

pub fn normalize_path(p: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    for s in p.split('/') {
        match s { "" | "." => {} ".." => { out.pop(); } x => out.push(x) }
    }
    out.join("/")
}

pub fn resolve(base_doc: &str, rel: &str) -> String {
    let rel = percent_decode_str(rel).decode_utf8_lossy().into_owned();
    if let Some(r) = rel.strip_prefix('/') { return normalize_path(r) }
    let dir = base_doc.rfind('/').map(|i| &base_doc[..i + 1]).unwrap_or("");
    normalize_path(&format!("{dir}{rel}"))
}

fn is_image_data(v: &str) -> bool {
    let l = v.trim_start().to_ascii_lowercase();
    ["data:image/png", "data:image/jpeg", "data:image/jpg", "data:image/gif", "data:image/webp", "data:image/avif", "data:image/bmp", "data:image/svg+xml"].iter().any(|p| l.starts_with(p))
}

fn rewrite_href(v: &str, c: &Ctx) -> Option<String> {
    let t = v.trim();
    if t.is_empty() { return None }
    let l = t.to_ascii_lowercase();
    if l.starts_with("http://") || l.starts_with("https://") || l.starts_with("mailto:") { return Some(t.to_owned()) }
    match c.mode {
        Mode::Plain => if t.starts_with('#') { Some(t.to_owned()) } else { None },
        Mode::Epub => {
            if let Some(frag) = t.strip_prefix('#') { return Some(if frag.is_empty() { format!("#ch{}", c.index) } else { format!("#e{}-{}", c.index, percent_decode_str(frag).decode_utf8_lossy()) }) }
            if l.contains(':') && !l.starts_with("http") { return None } // javascript:, data:, file:, kindle:, …
            let (path, frag) = match t.split_once('#') { Some((p, f)) => (p, Some(f)), None => (t, None) };
            let target = resolve(&c.doc_path, path);
            if c.nav_paths.contains(&target) { return Some("#toc".into()) }
            let idx = *c.spine.get(&target)?;
            Some(match frag { Some(f) if !f.is_empty() => format!("#e{idx}-{}", percent_decode_str(f).decode_utf8_lossy()), _ => format!("#ch{idx}") })
        }
    }
}

fn rewrite_src(v: &str, c: &Ctx) -> Option<String> {
    let t = v.trim();
    if is_image_data(t) { return Some(t.to_owned()) }
    if let Mode::Epub = c.mode {
        let l = t.to_ascii_lowercase();
        if t.is_empty() || l.contains(':') || t.starts_with("//") { return None }
        let p = resolve(&c.doc_path, t.split('#').next().unwrap_or(""));
        if let Ok(mut g) = c.images.lock() { if !g.contains(&p) { g.push(p.clone()) } }
        return Some(format!("li-img:{p}"));
    }
    None
}

/// Counts dangerous constructs present in the input, for the report ("what was removed").
pub fn scan_risks(html: &str) -> BTreeMap<&'static str, usize> {
    let l = html.to_ascii_lowercase();
    let mut m = BTreeMap::new();
    let count = |needle: &str| l.matches(needle).count();
    for (k, n) in [("script", "<script"), ("iframe", "<iframe"), ("object", "<object"), ("embed", "<embed"), ("form", "<form"), ("svg", "<svg"), ("meta-refresh", "http-equiv"), ("javascript-url", "javascript:"), ("data-html-url", "data:text/html"), ("style-tag", "<style"), ("link-tag", "<link")] {
        let c = count(n); if c > 0 { m.insert(k, c); }
    }
    let on = l.match_indices(" on").filter(|(i, _)| { let r = &l[i + 3..]; r.chars().take_while(|c| c.is_ascii_alphabetic()).count() >= 3 && r.trim_start_matches(|c: char| c.is_ascii_alphabetic()).trim_start().starts_with('=') }).count();
    if on > 0 { m.insert("event-handler", on); }
    let remote = l.matches("http://").count() + l.matches("https://").count() - l.matches("<a ").count().min(l.matches("http://").count() + l.matches("https://").count());
    if remote > 0 { m.insert("remote-reference-candidates", remote); }
    m
}

/// Replaces `<svg>` blocks that only wrap a single <image> by an <img> (cover pages); every other svg is dropped by the cleaner.
fn simplify_svg(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let (mut out, mut pos) = (String::with_capacity(html.len()), 0);
    while let Some(rel) = lower[pos..].find("<svg") {
        let s = pos + rel;
        let Some(e_rel) = lower[s..].find("</svg>") else { break };
        let e = s + e_rel + 6;
        out.push_str(&html[pos..s]);
        let block = &html[s..e];
        let bl = &lower[s..e];
        let img = bl.find("<image").and_then(|i| {
            let tag_end = bl[i..].find('>')? + i;
            let tag = &block[i..=tag_end];
            let tl = &bl[i..=tag_end];
            let k = tl.find("xlink:href=").map(|x| x + 11).or_else(|| tl.find("href=").map(|x| x + 5))?;
            let q = tag.as_bytes().get(k).copied()?;
            if q != b'"' && q != b'\'' { return None }
            let end = tag[k + 1..].find(q as char)? + k + 1;
            Some(tag[k + 1..end].to_owned())
        });
        let active = bl.contains("<script") || bl.contains("<foreignobject") || bl.contains(" on");
        if let (Some(src), false) = (img, active) { out.push_str(&format!("<img src=\"{}\" alt=\"\">", src.replace('"', "&quot;"))); }
        pos = e;
    }
    out.push_str(&html[pos..]);
    out
}

const ALLOWED_TAGS: &[&str] = &["a", "abbr", "article", "aside", "b", "bdi", "bdo", "blockquote", "br", "caption", "cite", "code", "col", "colgroup", "dd", "del", "details", "dfn", "div", "dl", "dt", "em",
    "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "img", "ins", "kbd", "li", "mark", "nav", "ol", "p", "pre", "q", "rp", "rt", "ruby", "s", "samp",
    "section", "small", "span", "strike", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "tt", "u", "ul", "var", "wbr"];
const VOID: &[&str] = &["br", "hr", "img", "col", "wbr"];
/// Elements whose whole content is dropped.
const DROP_WITH_CONTENT: &[&str] = &["script", "style", "noscript", "template", "iframe", "object", "embed", "svg", "math", "head", "title", "textarea", "select", "button", "xmp", "noembed", "noframes", "applet", "audio", "video", "canvas"];
const GENERIC_ATTRS: &[&str] = &["class", "id", "lang", "dir", "title", "style", "epub:type", "role", "translate"];

fn tag_attrs(tag: &str) -> &'static [&'static str] {
    match tag {
        "a" => &["href", "hreflang"], "img" => &["src", "alt", "width", "height"], "td" => &["colspan", "rowspan", "headers", "scope"], "th" => &["colspan", "rowspan", "headers", "scope", "abbr"],
        "col" | "colgroup" => &["span"], "ol" => &["start", "reversed", "type"], "li" => &["value"], "time" => &["datetime"], _ => &[],
    }
}

fn esc_text(s: &str, out: &mut String) { for c in s.chars() { match c { '&' => out.push_str("&amp;"), '<' => out.push_str("&lt;"), '>' => out.push_str("&gt;"), c => out.push(c) } } }
fn esc_attr(s: &str) -> String { s.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;") }

fn attr_value(c: &Ctx, el: &str, attr: &str, value: &str) -> Option<String> {
    match (el, attr) {
        (_, "id") => Some(match c.mode { Mode::Plain => value.to_owned(), Mode::Epub => format!("e{}-{}", c.index, value) }),
        (_, "style") => { let s = crate::css::clean_inline_style(value, c.fixed); if s.is_empty() { None } else { Some(s) } }
        ("a", "href") => rewrite_href(value, c),
        ("img", "src") => rewrite_src(value, c),
        ("img", "width") | ("img", "height") => if value.chars().all(|ch| ch.is_ascii_digit() || ch == '%' || ch == '.') { Some(value.to_owned()) } else { None },
        (_, "class") => { let v = value.split_whitespace().filter(|x| x.chars().all(|ch| ch.is_alphanumeric() || ch == '-' || ch == '_' || ch == ':')).collect::<Vec<_>>().join(" "); if v.is_empty() { None } else { Some(v) } }
        (_, "dir") => { let l = value.to_ascii_lowercase(); if l == "rtl" || l == "ltr" || l == "auto" { Some(l) } else { None } }
        _ => Some(value.to_owned()),
    }
}

struct Sink { ctx: Ctx, st: RefCell<St> }
#[derive(Default)]
struct St { out: String, stack: Vec<String>, skip: Option<(String, usize)> }

impl TokenSink for Sink {
    type Handle = ();
    fn process_token(&self, token: Token, _line: u64) -> TokenSinkResult<()> {
        let mut st = self.st.borrow_mut();
        match token {
            Token::TagToken(t) => {
                let name: &str = &t.name;
                if let Some((n, depth)) = st.skip.as_mut() {
                    if name == n.as_str() { match t.kind { TagKind::StartTag if !t.self_closing => *depth += 1, TagKind::EndTag => { if *depth <= 1 { st.skip = None } else { *depth -= 1 } } _ => {} } }
                    return TokenSinkResult::Continue;
                }
                match t.kind {
                    TagKind::StartTag => {
                        if DROP_WITH_CONTENT.contains(&name) {
                            if !t.self_closing && !VOID.contains(&name) { st.skip = Some((name.to_owned(), 1)); }
                            return match name { "script" => TokenSinkResult::RawData(RawKind::ScriptData), "style" | "noscript" | "iframe" | "xmp" | "noembed" | "noframes" => TokenSinkResult::RawData(RawKind::Rawtext), "textarea" | "title" => TokenSinkResult::RawData(RawKind::Rcdata), _ => TokenSinkResult::Continue };
                        }
                        if !ALLOWED_TAGS.contains(&name) { return TokenSinkResult::Continue }
                        let mut s = format!("<{name}");
                        let mut seen: Vec<String> = Vec::new();
                        for a in &t.attrs {
                            let an: &str = &a.name.local;
                            if seen.iter().any(|x| x == an) { continue }
                            let ok = GENERIC_ATTRS.contains(&an) || tag_attrs(name).contains(&an);
                            if !ok { continue }
                            if let Some(v) = attr_value(&self.ctx, name, an, &a.value) { seen.push(an.to_owned()); s.push_str(&format!(" {an}=\"{}\"", esc_attr(&v))); }
                        }
                        if name == "a" && seen.iter().any(|x| x == "href") { s.push_str(" rel=\"noopener noreferrer\""); }
                        if name == "img" && !seen.iter().any(|x| x == "alt") { s.push_str(" alt=\"\""); }
                        s.push('>');
                        st.out.push_str(&s);
                        if !VOID.contains(&name) { st.stack.push(name.to_owned()); }
                    }
                    TagKind::EndTag => {
                        if VOID.contains(&name) || !ALLOWED_TAGS.contains(&name) { return TokenSinkResult::Continue }
                        if let Some(pos) = st.stack.iter().rposition(|x| x == name) {
                            while st.stack.len() > pos { let n = st.stack.pop().unwrap(); st.out.push_str(&format!("</{n}>")); }
                        }
                    }
                }
            }
            Token::CharacterTokens(s) => { if st.skip.is_none() { let mut o = std::mem::take(&mut st.out); esc_text(&s, &mut o); st.out = o; } }
            Token::NullCharacterToken => {}
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

/// Cleans an HTML fragment (the inside of <body>). Token-level allowlist: nothing outside the allowlist is ever written.
pub fn clean(html: &str, ctx: &Ctx) -> String {
    let sink = Sink { ctx: ctx.clone(), st: RefCell::new(St::default()) };
    let tok = Tokenizer::new(sink, TokenizerOpts::default());
    let q = BufferQueue::default();
    q.push_back(StrTendril::from_slice(&simplify_svg(html)));
    let _ = tok.feed(&q);
    tok.end();
    let mut st = tok.sink.st.borrow_mut();
    while let Some(n) = st.stack.pop() { st.out.push_str(&format!("</{n}>")); }
    std::mem::take(&mut st.out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn removes_active_content() {
        let h = r#"<p onclick="x()" style="color:red;position:fixed">a<script>bad()</script><b>ok</b></p><iframe src="http://e/"></iframe><form action="x"><input></form><a href="javascript:alert(1)">j</a><img src="http://e/i.png"><object data="x"></object><svg onload="x()"><script>1</script></svg>"#;
        let o = clean(h, &Ctx::plain());
        for bad in ["script", "onclick", "iframe", "form", "javascript", "http://", "object", "svg", "position"] { assert!(!o.contains(bad), "{bad} in {o}") }
        assert!(o.contains("<b>ok</b>") && o.contains("color:red"), "{o}");
    }
    #[test]
    fn epub_links_and_ids() {
        let mut c = Ctx::plain(); c.mode = Mode::Epub; c.index = 2; c.doc_path = "OEBPS/text/ch2.xhtml".into();
        c.spine = Arc::new([("OEBPS/text/notes.xhtml".to_string(), 4usize), ("OEBPS/text/ch2.xhtml".to_string(), 2)].into_iter().collect());
        let o = clean(r##"<p id="a"><a href="notes.xhtml#n1" epub:type="noteref">1</a><a href="#a">s</a><a href="missing.xhtml">m</a><img src="../img/c%20x.png"></p>"##, &c);
        assert!(o.contains(r##"id="e2-a""##) && o.contains(r##"href="#e4-n1""##) && o.contains(r##"href="#e2-a""##), "{o}");
        assert!(!o.contains("missing.xhtml") && o.contains("li-img:OEBPS/img/c x.png"), "{o}");
        assert_eq!(c.images.lock().unwrap().len(), 1);
    }
    #[test]
    fn svg_cover_becomes_img() {
        let mut c = Ctx::plain(); c.mode = Mode::Epub; c.doc_path = "a/b.xhtml".into();
        let o = clean(r#"<svg xmlns:xlink="x"><image width="1" xlink:href="cover.jpg"/></svg>"#, &c);
        assert!(o.contains("li-img:a/cover.jpg"), "{o}");
    }
}
