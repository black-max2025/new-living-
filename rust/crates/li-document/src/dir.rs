//! DIR v1 objects (docs/v4/03-dir-v1.md, plus the Phase 3 extensions). Every adapter in this crate builds a `Dir`; the HTML the
//! reader shows is rendered from it (`to_html`). The builder reads already sanitized HTML (or trusted HTML produced by an adapter
//! of the app itself) through the html5ever tokenizer, so no new parser and no extra dependency is involved.
//!
//! Model notes (all additive, optional fields):
//! * `tag` keeps the source element name so that rendering is faithful; `type` is the coarse DIR class.
//! * inline content is `runs`: `{text}` or `{tag, class, href, ..., runs:[...]}` (nested), `text` is the plain concatenation.
//! * list items are `children`; a table's cells are elements of type `cell` with `cell:{row,col,rowspan,colspan,header}` and `children`.
//! * added types: `container`, `quote`, `code`, `break`, `cell` (the spec list is not closed by its "..." rows).

use std::cell::RefCell;
use std::collections::BTreeMap;

use html5ever::tendril::StrTendril;
use html5ever::tokenizer::{BufferQueue, Tag as HTag, TagKind, Token, TokenSink, TokenSinkResult, Tokenizer, TokenizerOpts};
use html5ever::tokenizer::states::RawKind;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const VOID: &[&str] = &["br", "hr", "img", "wbr", "meta", "link", "input", "col", "source"];
const RAW: &[&str] = &["style", "script"];
const INLINE: &[&str] = &["a", "abbr", "b", "bdi", "bdo", "big", "br", "cite", "code", "del", "dfn", "em", "i", "img", "ins", "kbd", "mark", "q", "rp", "rt", "ruby", "s", "samp", "small", "span", "strike", "strong", "sub", "sup", "time", "tt", "u", "var", "wbr", "font", "label"];

#[allow(clippy::ptr_arg)]
fn is_empty_s(s: &String) -> bool { s.is_empty() }

/// Attributes shared by elements and runs. Anything not modelled stays in `other` (name order), so nothing is lost.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Attrs {
    #[serde(default, skip_serializing_if = "is_empty_s")] pub css_id: String,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub class: String,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub dir: String,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub lang: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub style: Option<StyleCss>,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub href: String,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub image: String,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub alt: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")] pub other: BTreeMap<String, String>,
}
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct StyleCss { pub css: String }

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Run {
    #[serde(default, skip_serializing_if = "is_empty_s")] pub text: String,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub tag: String,
    #[serde(flatten)] pub a: Attrs,
    #[serde(default, skip_serializing_if = "Vec::is_empty")] pub runs: Vec<Run>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct ListInfo { pub kind: String, #[serde(default, skip_serializing_if = "Option::is_none")] pub start: Option<i64> }
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct TableInfo { pub header_rows: u32 }
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct CellInfo { pub row: u32, pub col: u32, pub rowspan: u32, pub colspan: u32, pub header: bool }

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Element {
    #[serde(default)] pub id: String,
    #[serde(rename = "type")] pub kind: String,
    #[serde(default)] pub order: u32,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub tag: String,
    #[serde(flatten)] pub a: Attrs,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub level: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub list: Option<ListInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub table: Option<TableInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub cell: Option<CellInfo>,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")] pub runs: Vec<Run>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")] pub children: Vec<Element>,
    /// which reader produced the content (`docx`, `epub`, `markdown`, `pdf-text`, ...)
    #[serde(default, skip_serializing_if = "is_empty_s")] pub src: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub page: Option<u32>,
    #[serde(default, rename = "box", skip_serializing_if = "Option::is_none")] pub bbox: Option<[f32; 4]>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Chapter {
    pub id: String, pub title: String, pub level: u8, pub from: String, pub to: String,
    #[serde(default, skip_serializing_if = "is_empty_s")] pub src: String,
    /// attributes of the wrapper `<section>` the reader expects (class, id, lang, dir)
    #[serde(default)] pub wrapper: Attrs,
}
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct TocEntry { pub title: String, pub target: String, pub level: u8 }
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct CssEntry { pub id: String, pub origin: String, pub scope: String, pub rules: String }
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Asset { pub id: String, pub kind: String, pub path: String }
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Page { pub n: u32, pub w: f32, pub h: f32, pub unit: String, pub kind: String }

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Dir {
    pub dir: u32,
    pub source: Value,
    #[serde(default)] pub languages: Vec<String>,
    #[serde(default)] pub ext: Vec<String>,
    #[serde(default)] pub pages: Vec<Page>,
    #[serde(default)] pub chapters: Vec<Chapter>,
    #[serde(default)] pub toc: Vec<TocEntry>,
    #[serde(default)] pub css: Vec<CssEntry>,
    #[serde(default)] pub assets: Vec<Asset>,
    #[serde(default)] pub x: Value,
    pub elements: Vec<Element>,
}

impl Dir {
    pub fn new(format: &str) -> Dir { Dir { dir: 1, source: json!({"format": format}), ext: vec!["inline-tree".into(), "css".into()], x: json!({}), ..Default::default() } }
    /// ids `e1..`, document-wide reading order, plain text and language set.
    pub fn finalize(&mut self) {
        let mut n = 0u32;
        fn walk(els: &mut [Element], n: &mut u32, langs: &mut Vec<String>) {
            for e in els.iter_mut() {
                *n += 1; e.id = format!("e{n}"); e.order = *n;
                if e.text.is_empty() && !e.runs.is_empty() { e.text = plain(&e.runs); }
                if !e.a.lang.is_empty() { let l = e.a.lang.split('-').next().unwrap_or("").to_ascii_lowercase(); if !l.is_empty() && !langs.contains(&l) { langs.push(l) } }
                walk(&mut e.children, n, langs);
            }
        }
        let mut langs = std::mem::take(&mut self.languages);
        walk(&mut self.elements, &mut n, &mut langs);
        self.languages = langs;
    }
    pub fn to_value(&self) -> Value { serde_json::to_value(self).unwrap_or(Value::Null) }
}

pub fn plain(runs: &[Run]) -> String {
    let mut s = String::new();
    for r in runs { if !r.text.is_empty() { s.push_str(&r.text) } else if r.tag == "br" { s.push('\n') } plain_into(&r.runs, &mut s); }
    s
}
fn plain_into(runs: &[Run], s: &mut String) { for r in runs { if !r.text.is_empty() { s.push_str(&r.text) } else if r.tag == "br" { s.push('\n') } plain_into(&r.runs, s); } }

// ---------------------------------------------------------------- parsing

#[derive(Debug)]
enum Node { Text(String), El { tag: String, attrs: Vec<(String, String)>, kids: Vec<Node> } }

type Open = (String, Vec<(String, String)>, Vec<Node>);
struct TreeSink { stack: RefCell<Vec<Open>>, doctype: RefCell<bool> }

impl TokenSink for TreeSink {
    type Handle = ();
    fn process_token(&self, token: Token, _line: u64) -> TokenSinkResult<()> {
        let mut st = self.stack.borrow_mut();
        match token {
            Token::TagToken(HTag { kind, name, self_closing, attrs, .. }) => {
                let name: String = name.to_string();
                match kind {
                    TagKind::StartTag => {
                        let at: Vec<(String, String)> = attrs.iter().map(|a| (a.name.local.to_string(), a.value.to_string())).collect();
                        if VOID.contains(&name.as_str()) || self_closing {
                            if let Some(top) = st.last_mut() { top.2.push(Node::El { tag: name, attrs: at, kids: vec![] }); }
                            return TokenSinkResult::Continue;
                        }
                        let raw = RAW.contains(&name.as_str());
                        st.push((name.clone(), at, vec![]));
                        if raw { return TokenSinkResult::RawData(if name == "script" { RawKind::ScriptData } else { RawKind::Rawtext }); }
                    }
                    TagKind::EndTag => {
                        if VOID.contains(&name.as_str()) { return TokenSinkResult::Continue }
                        if let Some(pos) = st.iter().rposition(|(n, _, _)| *n == name) {
                            if pos == 0 { return TokenSinkResult::Continue }
                            while st.len() > pos { let (t, a, k) = st.pop().unwrap(); if let Some(top) = st.last_mut() { top.2.push(Node::El { tag: t, attrs: a, kids: k }); } }
                        }
                    }
                }
            }
            Token::CharacterTokens(s) => { if let Some(top) = st.last_mut() { let s = s.to_string(); if let Some(Node::Text(prev)) = top.2.last_mut() { prev.push_str(&s) } else { top.2.push(Node::Text(s)) } } }
            Token::DoctypeToken(_) => { *self.doctype.borrow_mut() = true; }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

fn parse_tree(html: &str) -> Vec<Node> {
    let sink = TreeSink { stack: RefCell::new(vec![("#root".to_owned(), vec![], vec![])]), doctype: RefCell::new(false) };
    let tok = Tokenizer::new(sink, TokenizerOpts::default());
    let q = BufferQueue::default();
    q.push_back(StrTendril::from_slice(html));
    let _ = tok.feed(&q);
    tok.end();
    let mut st = tok.sink.stack.borrow_mut();
    while st.len() > 1 { let (t, a, k) = st.pop().unwrap(); if let Some(top) = st.last_mut() { top.2.push(Node::El { tag: t, attrs: a, kids: k }); } }
    st.pop().map(|r| r.2).unwrap_or_default()
}

fn attrs_of(raw: &[(String, String)], skip: &[&str]) -> Attrs {
    let mut a = Attrs::default();
    for (k, v) in raw {
        if skip.contains(&k.as_str()) { continue }
        match k.as_str() {
            "id" => a.css_id = v.clone(), "class" => a.class = v.clone(), "dir" => a.dir = v.clone(), "lang" => a.lang = v.clone(),
            "style" => a.style = Some(StyleCss { css: v.clone() }), "href" => a.href = v.clone(), "src" => a.image = v.clone(), "alt" => a.alt = v.clone(),
            _ => { a.other.insert(k.clone(), v.clone()); }
        }
    }
    a
}

fn is_inline_node(n: &Node) -> bool { match n { Node::Text(_) => true, Node::El { tag, kids, .. } => INLINE.contains(&tag.as_str()) && !kids.iter().any(has_block) } }
fn has_block(n: &Node) -> bool { match n { Node::Text(_) => false, Node::El { tag, kids, .. } => !INLINE.contains(&tag.as_str()) || kids.iter().any(has_block) } }

fn runs_of(nodes: &[Node]) -> Vec<Run> {
    nodes.iter().map(|n| match n {
        Node::Text(t) => Run { text: t.clone(), ..Default::default() },
        Node::El { tag, attrs, kids } => Run { tag: tag.clone(), a: attrs_of(attrs, &[]), runs: runs_of(kids), ..Default::default() },
    }).collect()
}

fn el(kind: &str, tag: &str, attrs: &[(String, String)], skip: &[&str]) -> Element { Element { kind: kind.into(), tag: tag.into(), a: attrs_of(attrs, skip), ..Default::default() } }

fn convert_blocks(nodes: &[Node]) -> Vec<Element> {
    let mut out = Vec::new();
    let mut buf: Vec<&Node> = Vec::new();
    let flush = |buf: &mut Vec<&Node>, out: &mut Vec<Element>| {
        if buf.is_empty() { return }
        let only_ws = buf.iter().all(|n| matches!(n, Node::Text(t) if t.trim().is_empty()));
        if !only_ws {
            let owned: Vec<Run> = buf.iter().map(|n| match n {
                Node::Text(t) => Run { text: t.clone(), ..Default::default() },
                Node::El { tag, attrs, kids } => Run { tag: tag.clone(), a: attrs_of(attrs, &[]), runs: runs_of(kids), ..Default::default() },
            }).collect();
            out.push(Element { kind: "paragraph".into(), runs: owned, ..Default::default() });
        }
        buf.clear();
    };
    for n in nodes {
        if is_inline_node(n) { buf.push(n); continue }
        flush(&mut buf, &mut out);
        if let Node::El { tag, attrs, kids } = n { out.push(convert_block(tag, attrs, kids)); }
    }
    flush(&mut buf, &mut out);
    out
}

fn class_has(attrs: &[(String, String)], needles: &[&str]) -> bool {
    attrs.iter().any(|(k, v)| k == "class" && v.split_whitespace().any(|c| needles.contains(&c)))
}

fn convert_block(tag: &str, attrs: &[(String, String)], kids: &[Node]) -> Element {
    let t = tag;
    let inline_only = !kids.iter().any(has_block);
    let fill = |mut e: Element| -> Element { if inline_only { e.runs = runs_of(kids) } else { e.children = convert_blocks(kids) } e };
    match t {
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => { let mut e = fill(el("heading", t, attrs, &[])); e.level = Some(t.as_bytes()[1] - b'0'); e }
        "ul" | "ol" => {
            let mut e = el("list", t, attrs, &["start"]);
            e.list = Some(ListInfo { kind: if t == "ol" { "ordered".into() } else { "unordered".into() }, start: attrs.iter().find(|(k, _)| k == "start").and_then(|(_, v)| v.trim().parse().ok()) });
            e.children = kids.iter().filter_map(|k| match k { Node::El { tag, attrs, kids } if tag == "li" => Some(fill_li(attrs, kids)), Node::El { tag, attrs, kids } => Some(convert_block(tag, attrs, kids)), Node::Text(s) if !s.trim().is_empty() => Some(Element { kind: "paragraph".into(), runs: vec![Run { text: s.clone(), ..Default::default() }], ..Default::default() }), _ => None }).collect();
            e
        }
        "table" => convert_table(attrs, kids),
        "figure" => { let mut e = el("figure", t, attrs, &[]); e.children = convert_blocks(kids); e }
        "figcaption" | "caption" => fill(el("caption", t, attrs, &[])),
        "blockquote" => fill(el("quote", t, attrs, &[])),
        "pre" => fill(el("code", t, attrs, &[])),
        "hr" => el("break", t, attrs, &[]),
        "aside" => fill(el("footnote", t, attrs, &[])),
        "li" => fill_li(attrs, kids),
        _ => {
            let kind = if class_has(attrs, &["fn", "footnote", "endnote"]) { "footnote" } else if inline_only { "paragraph" } else { "container" };
            fill(el(kind, t, attrs, &[]))
        }
    }
}
fn fill_li(attrs: &[(String, String)], kids: &[Node]) -> Element {
    let mut e = el("paragraph", "li", attrs, &[]);
    if kids.iter().any(has_block) { e.children = convert_blocks(kids) } else { e.runs = runs_of(kids) }
    e
}

fn convert_table(attrs: &[(String, String)], kids: &[Node]) -> Element {
    let mut e = el("table", "table", attrs, &[]);
    let (mut row, mut header_rows) = (0u32, 0u32);
    let mut cells: Vec<Element> = Vec::new();
    type RowRef<'a> = (&'a Vec<(String, String)>, &'a Vec<Node>, bool);
    fn rows<'a>(kids: &'a [Node], out: &mut Vec<RowRef<'a>>) {
        for k in kids { if let Node::El { tag, attrs, kids } = k { match tag.as_str() { "tr" => out.push((attrs, kids, false)), "thead" => { let n = out.len(); rows(kids, out); for r in out.iter_mut().skip(n) { r.2 = true } } "tbody" | "tfoot" => rows(kids, out), _ => {} } } }
    }
    let mut rs = Vec::new(); rows(kids, &mut rs);
    for (rattrs, rk, in_head) in rs {
        let mut col = 0u32;
        if in_head { header_rows += 1 }
        for c in rk {
            if let Node::El { tag, attrs, kids } = c {
                if tag != "td" && tag != "th" { continue }
                let span = |n: &str| attrs.iter().find(|(k, _)| k == n).and_then(|(_, v)| v.trim().parse::<u32>().ok()).filter(|v| *v >= 1).unwrap_or(1);
                let (rs_, cs) = (span("rowspan"), span("colspan"));
                let mut ce = el("cell", tag, attrs, &["rowspan", "colspan"]);
                ce.cell = Some(CellInfo { row, col, rowspan: rs_, colspan: cs, header: tag == "th" });
                if kids.iter().any(has_block) { ce.children = convert_blocks(kids) } else { ce.runs = runs_of(kids) }
                if col == 0 && !rattrs.is_empty() { ce.a.other.extend(rattrs.iter().map(|(k, v)| (format!("tr-{k}"), v.clone()))); }
                cells.push(ce); col += cs;
            }
        }
        row += 1;
    }
    e.table = Some(TableInfo { header_rows });
    e.children = cells;
    e
}

/// Builds the element list from an HTML fragment.
pub fn from_html(html: &str) -> Vec<Element> { convert_blocks(&parse_tree(html)) }

// ---------------------------------------------------------------- rendering

fn esc_text(s: &str, out: &mut String) { for c in s.chars() { match c { '&' => out.push_str("&amp;"), '<' => out.push_str("&lt;"), '>' => out.push_str("&gt;"), c => out.push(c) } } }
fn esc_attr(s: &str) -> String { s.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;") }

fn push_attrs(a: &Attrs, extra: &[(&str, String)], out: &mut String) {
    let mut put = |k: &str, v: &str| { out.push(' '); out.push_str(k); out.push_str("=\""); out.push_str(&esc_attr(v)); out.push('"'); };
    if !a.css_id.is_empty() { put("id", &a.css_id) }
    if !a.class.is_empty() { put("class", &a.class) }
    if !a.dir.is_empty() { put("dir", &a.dir) }
    if !a.lang.is_empty() { put("lang", &a.lang) }
    if let Some(s) = &a.style { put("style", &s.css) }
    if !a.href.is_empty() { put("href", &a.href) }
    if !a.image.is_empty() { put("src", &a.image) }
    if !a.alt.is_empty() { put("alt", &a.alt) }
    for (k, v) in extra { put(k, v) }
    for (k, v) in &a.other { if k.starts_with("tr-") { continue } put(k, v) }
}

fn render_runs(runs: &[Run], raw: bool, out: &mut String) {
    for r in runs {
        if r.tag.is_empty() { if raw { out.push_str(&r.text) } else { esc_text(&r.text, out) } continue }
        out.push('<'); out.push_str(&r.tag);
        push_attrs(&r.a, &[], out);
        if r.tag == "img" && r.a.alt.is_empty() { out.push_str(" alt=\"\"") }
        out.push('>');
        if VOID.contains(&r.tag.as_str()) { continue }
        render_runs(&r.runs, RAW.contains(&r.tag.as_str()), out);
        out.push_str("</"); out.push_str(&r.tag); out.push('>');
    }
}

pub fn render_elements(els: &[Element], out: &mut String) { for e in els { render_element(e, out) } }

fn render_element(e: &Element, out: &mut String) {
    if e.tag.is_empty() { render_runs(&e.runs, false, out); render_elements(&e.children, out); return }
    if e.kind == "table" {
        out.push_str("<table"); push_attrs(&e.a, &[], out); out.push('>');
        let hr = e.table.as_ref().map(|t| t.header_rows).unwrap_or(0);
        let max_row = e.children.iter().filter_map(|c| c.cell.as_ref().map(|c| c.row)).max();
        if let Some(mr) = max_row {
            for r in 0..=mr {
                if hr > 0 && r == 0 { out.push_str("<thead>") }
                if hr > 0 && r == hr { out.push_str("</thead><tbody>") }
                out.push_str("<tr>");
                for c in e.children.iter().filter(|c| c.cell.as_ref().map(|x| x.row) == Some(r)) { render_element(c, out) }
                out.push_str("</tr>");
            }
            if hr > 0 { out.push_str(if mr + 1 > hr { "</tbody>" } else { "</thead>" }) }
        }
        out.push_str("</table>");
        return;
    }
    let mut extra: Vec<(&str, String)> = Vec::new();
    if let Some(c) = &e.cell { if c.rowspan > 1 { extra.push(("rowspan", c.rowspan.to_string())); }; if c.colspan > 1 { extra.push(("colspan", c.colspan.to_string())) } }
    if let Some(l) = &e.list { if let Some(s) = l.start { extra.push(("start", s.to_string())) } }
    out.push('<'); out.push_str(&e.tag); push_attrs(&e.a, &extra, out); out.push('>');
    if VOID.contains(&e.tag.as_str()) { return }
    render_runs(&e.runs, RAW.contains(&e.tag.as_str()), out);
    render_elements(&e.children, out);
    out.push_str("</"); out.push_str(&e.tag); out.push('>');
}

pub fn to_html(els: &[Element]) -> String { let mut s = String::new(); render_elements(els, &mut s); s }

/// Renders one chapter: its wrapper `<section>` and the elements `from..=to`.
pub fn chapter_html(dir: &Dir, ch: &Chapter) -> String {
    let mut s = String::from("<section");
    push_attrs(&ch.wrapper, &[], &mut s);
    s.push('>');
    let mut on = false;
    for e in &dir.elements { if e.id == ch.from { on = true }; if on { render_element(e, &mut s) }; if e.id == ch.to { break } }
    s.push_str("</section>");
    s
}

/// Plain text with collapsed whitespace, used by the round-trip checks.
pub fn text_of(html: &str) -> String {
    let mut els = from_html(html); let mut d = Dir::new("check"); d.elements = std::mem::take(&mut els); d.finalize();
    fn collect(e: &[Element], s: &mut String) { for x in e { s.push_str(&x.text); s.push(' '); collect(&x.children, s) } }
    let mut s = String::new(); collect(&d.elements, &mut s);
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rt(h: &str) -> String { to_html(&from_html(h)) }

    #[test]
    fn round_trip_is_stable_and_keeps_text() {
        let h = concat!(
            r##"<h2 id="a" dir="auto">Title <em>x</em></h2><p class="k" lang="ar">مرحبا <a href="#e1-n" rel="noopener noreferrer">link</a><br>line &amp; two</p>"##,
            r#"<ul><li>one</li><li>two<ol start="3"><li>three</li></ol></li></ul><blockquote><p>q</p></blockquote><pre>a  b
c</pre><hr>"#,
            r#"<div class="li-tbl"><table><tr><th colspan="2">H</th></tr><tr><td>1</td><td>2</td></tr></table></div>"#,
            r#"<figure><img src="li-img:a/b.png" alt="pic"><figcaption>cap</figcaption></figure><aside class="fn" id="n1">note</aside>"#);
        let once = rt(h);
        assert_eq!(rt(&once), once, "second pass must not change anything");
        assert_eq!(text_of(h), text_of(&once));
        for needle in ["<h2", "colspan=\"2\"", "start=\"3\"", "<figcaption>", "li-img:a/b.png", "<hr>", "<br>", "a  b\nc"] { assert!(once.contains(needle), "{needle} in {once}") }
    }

    #[test]
    fn builds_typed_elements_with_ids_and_order() {
        let mut d = Dir::new("epub");
        d.elements = from_html(r#"<h1 lang="ar-EG">عنوان</h1><p>text</p><table><thead><tr><th>a</th></tr></thead><tr><td>1</td></tr></table>"#);
        d.finalize();
        let v = d.to_value();
        assert_eq!(v["dir"], 1);
        assert_eq!(v["elements"][0]["type"], "heading");
        assert_eq!(v["elements"][0]["level"], 1);
        assert_eq!(v["elements"][0]["text"], "عنوان");
        assert_eq!(v["elements"][2]["type"], "table");
        assert_eq!(v["elements"][2]["table"]["header_rows"], 1);
        assert_eq!(v["elements"][2]["children"][1]["cell"]["row"], 1);
        assert_eq!(v["languages"][0], "ar");
        let order: Vec<u64> = d.elements.iter().map(|e| e.order as u64).collect();
        assert!(order.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn raw_style_text_is_not_escaped() {
        let h = "<style>.a>.b{color:red}</style><p>x</p>";
        assert!(rt(h).contains(".a>.b{color:red}"), "{}", rt(h));
    }

    #[test]
    fn json_round_trip() {
        let mut d = Dir::new("md"); d.elements = from_html("<p>a <b>b</b></p>"); d.finalize();
        let back: Dir = serde_json::from_value(d.to_value()).unwrap();
        assert_eq!(to_html(&back.elements), to_html(&d.elements));
    }
}
