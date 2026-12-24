//! Publisher CSS: allowlisted, scoped, free of external references. Hand written on purpose (a CSS-parser crate
//! would add an MPL-2.0 dependency, which needs approval first). It is a filter for untrusted input, not a CSS engine.

use std::collections::BTreeMap;

#[derive(Default, Debug, Clone)]
pub struct CssReport {
    pub rules_kept: usize,
    pub rules_dropped: usize,
    pub declarations_dropped: usize,
    pub at_rules_dropped: Vec<String>,
    pub removed: BTreeMap<&'static str, usize>,
}

impl CssReport {
    fn bump(&mut self, k: &'static str) { *self.removed.entry(k).or_insert(0) += 1; self.declarations_dropped += 1; }
    pub fn merge(&mut self, o: &CssReport) {
        self.rules_kept += o.rules_kept; self.rules_dropped += o.rules_dropped; self.declarations_dropped += o.declarations_dropped;
        self.at_rules_dropped.extend(o.at_rules_dropped.iter().cloned());
        for (k, v) in &o.removed { *self.removed.entry(k).or_insert(0) += v; }
    }
}

const ALLOWED: &[&str] = &[
    "font", "font-family", "font-size", "font-style", "font-weight", "font-variant", "font-variant-caps", "font-variant-numeric", "font-feature-settings", "font-kerning",
    "color", "background-color", "background", "opacity",
    "text-align", "text-align-last", "text-indent", "text-decoration", "text-decoration-line", "text-decoration-style", "text-decoration-color", "text-transform", "text-shadow", "text-justify",
    "line-height", "letter-spacing", "word-spacing", "white-space", "word-break", "overflow-wrap", "word-wrap", "hyphens", "-webkit-hyphens", "tab-size",
    "direction", "unicode-bidi", "writing-mode", "text-orientation", "vertical-align", "quotes",
    "margin", "margin-top", "margin-bottom", "margin-left", "margin-right", "margin-inline-start", "margin-inline-end", "margin-block-start", "margin-block-end",
    "padding", "padding-top", "padding-bottom", "padding-left", "padding-right", "padding-inline-start", "padding-inline-end", "padding-block-start", "padding-block-end",
    "border", "border-top", "border-bottom", "border-left", "border-right", "border-color", "border-style", "border-width", "border-radius", "border-collapse", "border-spacing",
    "border-top-color", "border-bottom-color", "border-left-color", "border-right-color", "border-top-style", "border-bottom-style", "border-left-style", "border-right-style",
    "border-top-width", "border-bottom-width", "border-left-width", "border-right-width", "caption-side", "empty-cells", "table-layout",
    "width", "max-width", "min-width", "height", "max-height", "min-height",
    "display", "float", "clear", "visibility", "list-style", "list-style-type", "list-style-position", "orphans", "widows",
    "page-break-before", "page-break-after", "page-break-inside", "break-before", "break-after", "break-inside", "box-sizing", "object-fit", "aspect-ratio",
    "ruby-position", "-epub-writing-mode", "-webkit-writing-mode", "-epub-hyphens", "-epub-text-align-last",
];
const FIXED_EXTRA: &[&str] = &["position", "top", "left", "right", "bottom", "transform", "transform-origin"];

fn strip_comments(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if i + 1 < b.len() && b[i] == b'/' && b[i + 1] == b'*' {
            i += 2;
            while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') { i += 1; }
            i = (i + 2).min(b.len());
        } else {
            let ch = s[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

/// Index of the matching close for the `{` at `open`, honouring strings and nested braces.
fn matching_brace(s: &str, open: usize) -> Option<usize> {
    let (mut depth, mut quote) = (0i32, None::<u8>);
    for (i, &c) in s.as_bytes().iter().enumerate().skip(open) {
        match quote {
            Some(q) => { if c == q { quote = None } }
            None => match c {
                b'"' | b'\'' => quote = Some(c),
                b'{' => depth += 1,
                b'}' => { depth -= 1; if depth == 0 { return Some(i) } }
                _ => {}
            },
        }
    }
    None
}

fn split_top(s: &str, sep: u8) -> Vec<String> {
    let (mut out, mut cur, mut depth, mut quote) = (Vec::new(), String::new(), 0i32, None::<char>);
    for ch in s.chars() {
        if let Some(q) = quote { cur.push(ch); if ch == q { quote = None } continue; }
        match ch {
            '"' | '\'' => { quote = Some(ch); cur.push(ch) }
            '(' | '[' => { depth += 1; cur.push(ch) }
            ')' | ']' => { depth -= 1; cur.push(ch) }
            c if c as u32 == sep as u32 && depth <= 0 => { out.push(std::mem::take(&mut cur)) }
            _ => cur.push(ch),
        }
    }
    if !cur.trim().is_empty() { out.push(cur) }
    out
}

fn bad_value(v: &str) -> Option<&'static str> {
    let l = v.to_ascii_lowercase();
    if l.contains("url(") || l.contains("image-set(") || l.contains("src(") { return Some("css-url") }
    if l.contains("expression(") || l.contains("javascript:") || l.contains("behavior") || l.contains("-moz-binding") || l.contains("@import") { return Some("css-active") }
    if l.contains("var(") || l.contains("env(") { return Some("css-var") }
    // viewport units
    let b = l.as_bytes();
    for i in 1..b.len().saturating_sub(1) {
        if b[i - 1].is_ascii_digit() || b[i - 1] == b'.' {
            let rest = &l[i..];
            if rest.starts_with("vh") || rest.starts_with("vw") || rest.starts_with("vmin") || rest.starts_with("vmax") || rest.starts_with("dvh") || rest.starts_with("svh") { return Some("viewport-unit") }
        }
    }
    None
}

fn clean_declarations(body: &str, fixed: bool, rep: &mut CssReport) -> String {
    let mut out = String::new();
    for d in split_top(body, b';') {
        let Some(c) = d.find(':') else { continue };
        let (prop, val) = (d[..c].trim().to_ascii_lowercase(), d[c + 1..].trim());
        if prop.is_empty() || val.is_empty() { continue }
        let allowed = ALLOWED.contains(&prop.as_str()) || (fixed && FIXED_EXTRA.contains(&prop.as_str()));
        if !allowed {
            rep.bump(if prop == "position" || prop == "z-index" { "position-or-z-index" } else { "property-not-allowed" });
            continue;
        }
        let val = val.trim_end_matches("!important").trim_end();
        let val = if let Some(p) = val.to_ascii_lowercase().rfind("!important") { val[..p].trim_end() } else { val };
        if let Some(why) = bad_value(val) { rep.bump(why); continue }
        if prop == "position" && !matches!(val.to_ascii_lowercase().as_str(), "absolute" | "relative") { rep.bump("position-or-z-index"); continue }
        out.push_str(&prop); out.push(':'); out.push_str(val); out.push(';');
    }
    out
}

fn scope_selector(sel: &str, scope: &str) -> Option<String> {
    let s = sel.trim();
    if s.is_empty() || s.contains('{') || s.contains('}') || s.to_ascii_lowercase().contains("javascript") { return None }
    // pseudo-elements/classes that need the document are fine; html/body/:root map to the scope itself
    let l = s.to_ascii_lowercase();
    for root in ["html", "body", ":root"] {
        if l == root { return Some(scope.to_owned()) }
        if l.starts_with(root) {
            let rest = &s[root.len()..];
            if rest.starts_with([' ', '>', '+', '~']) { return Some(format!("{scope}{rest}")) }
            if rest.starts_with(':') || rest.starts_with('.') || rest.starts_with('#') || rest.starts_with('[') { return Some(format!("{scope}{rest}")) }
        }
    }
    if s == "*" { return Some(format!("{scope} *")) }
    Some(format!("{scope} {s}"))
}

fn walk(css: &str, scope: &str, fixed: bool, rep: &mut CssReport, depth: u8) -> String {
    let mut out = String::new();
    let mut i = 0;
    while i < css.len() {
        let rest = &css[i..];
        let Some(brace) = rest.find(['{', ';']) else { break };
        let head = rest[..brace].trim();
        if rest.as_bytes()[brace] == b';' {
            // statement at-rule: @import, @charset, @namespace
            if head.starts_with('@') { rep.at_rules_dropped.push(head.split_whitespace().next().unwrap_or("@").to_ascii_lowercase()) }
            i += brace + 1;
            continue;
        }
        let open = i + brace;
        let Some(close) = matching_brace(css, open) else { break };
        let inner = &css[open + 1..close];
        i = close + 1;
        if head.starts_with('@') {
            let name = head.split_whitespace().next().unwrap_or("@").to_ascii_lowercase();
            if name == "@media" && depth < 3 && !head.to_ascii_lowercase().contains("expression") {
                let body = walk(inner, scope, fixed, rep, depth + 1);
                if !body.is_empty() { out.push_str(head); out.push('{'); out.push_str(&body); out.push('}') }
            } else { rep.at_rules_dropped.push(name) }
            continue;
        }
        let decl = clean_declarations(inner, fixed, rep);
        let sels: Vec<String> = split_top(head, b',').iter().filter_map(|s| scope_selector(s, scope)).collect();
        if decl.is_empty() || sels.is_empty() { rep.rules_dropped += 1; continue }
        rep.rules_kept += 1;
        out.push_str(&sels.join(",")); out.push('{'); out.push_str(&decl); out.push('}');
    }
    out
}

/// Filters `css`, keeps only allowlisted declarations and prefixes every selector with `scope` (e.g. `.li-s1`).
pub fn scope_css(css: &str, scope: &str, fixed: bool) -> (String, CssReport) {
    let mut rep = CssReport::default();
    let clean = strip_comments(css);
    let out = walk(&clean, scope, fixed, &mut rep, 0);
    (out, rep)
}

/// Inline `style="…"`: allowlisted declarations only (no position, no urls).
pub fn clean_inline_style(style: &str, fixed: bool) -> String {
    let mut rep = CssReport::default();
    clean_declarations(&strip_comments(style), fixed, &mut rep)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scopes_and_filters() {
        let (o, r) = scope_css("@import url(http://x/y.css); body{color:red;position:fixed;z-index:9;background:url(http://e/x.png)} .a,.b p{margin:1em;height:100vh;width:50%!important} @font-face{src:url(f.woff)} @media print{.c{color:blue}}", ".s1", false);
        assert!(o.contains(".s1{color:red;}"), "{o}");
        assert!(o.contains(".s1 .a,.s1 .b p{margin:1em;width:50%;}"), "{o}");
        assert!(o.contains("@media print{.s1 .c{color:blue;}}"), "{o}");
        assert!(!o.contains("url(") && !o.contains("fixed") && !o.contains("vh") && !o.contains("z-index"), "{o}");
        assert!(r.at_rules_dropped.contains(&"@import".to_string()) && r.at_rules_dropped.contains(&"@font-face".to_string()));
    }
    #[test]
    fn fixed_layout_keeps_absolute() {
        let (o, _) = scope_css(".p{position:absolute;left:10px;top:5px;position:fixed}", ".s", true);
        assert!(o.contains("position:absolute;left:10px;top:5px;"), "{o}");
        assert!(!o.contains("fixed"), "{o}");
    }
    #[test]
    fn inline_style() { assert_eq!(clean_inline_style("color:#333; position:fixed; background:url(x)", false), "color:#333;"); }
}
