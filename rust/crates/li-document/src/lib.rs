//! Document Core (Phase 3): one JSON-in / JSON-out entry used by Windows (Node-API) and Android (JNI), so the
//! sanitizing and structuring logic exists once. Text only: images and other binaries never cross this boundary.

pub mod css;
pub mod dir;
pub mod ft;
pub mod epub;
pub mod markdown;
pub mod sanitize;
pub mod txt;

use serde_json::{json, Value};

/// Name reported by `li_core::info_json`.
pub const MODULE: &str = "document";
pub const API: u32 = 1;

/// Sanitized HTML body → DIR document (elements numbered, languages collected).
pub fn build_dir(format: &str, html: &str) -> dir::Dir {
    let mut d = dir::Dir::new(format);
    d.elements = dir::from_html(html);
    for e in d.elements.iter_mut() { e.src = format.to_owned() }
    d.finalize();
    d
}

/// An adapter result `{html, ...}` becomes a DIR document; the reader's HTML is rendered back from it.
fn via_dir(mut out: Value, format: &str, req: &Value) -> Value {
    let html = out["html"].as_str().unwrap_or("").to_owned();
    let d = build_dir(format, &html);
    out["html"] = Value::String(dir::to_html(&d.elements));
    if req["dir"].as_bool().unwrap_or(false) { out["dir"] = d.to_value(); }
    out
}

pub fn process(request: &str) -> Result<String, String> {
    // The native layers tag requests that came from the web view with a leading control marker (never part of valid JSON, so the page cannot fake or remove it):
    // "\u{1}main\u{1}" = proven to come from the app's own top frame and origin, "\u{1}page\u{1}" = arrived through the general channel (any frame). Untagged = native caller.
    let (src, request) = if let Some(r) = request.strip_prefix("\u{1}main\u{1}") { (Some(true), r) } else if let Some(r) = request.strip_prefix("\u{1}page\u{1}") { (Some(false), r) } else { (None, request) };
    let req: Value = serde_json::from_str(request).map_err(|e| format!("bad request: {e}"))?;
    if let Some(verified) = src {
        let op = req["op"].as_str().unwrap_or("");
        li_security::gate(op, verified).map_err(|e| e.to_string())?;
        if op.starts_with("sec_") { li_security::gate_rate().map_err(|e| e.to_string())? }
    }
    let out = match req["op"].as_str().unwrap_or("") {
        "info" => json!({"ok": true, "api": API, "ops": ["epub_render", "html_sanitize", "md_render", "txt_render", "dir_from_html", "ft_extract", "ft_norm", "ft_vocab", "ft_load", "ft_search", "ft_drop", "ft_config", "ft_stats", "st_check", "st_plan", "st_path", "st_download", "sec_event", "sec_status", "sec_heal", "sec_component", "sec_safe", "sec_rules_verify", "sec_rules_commit", "sec_rules_rollback", "sec_check", "sec_scan_done", "sec_export", "sec_import", "bg_submit", "bg_next", "bg_update", "bg_cancel", "bg_pause", "bg_resume", "bg_pause_queue", "bg_get", "bg_list", "bg_prune", "bg_snapshot", "bg_restore", "bg_resource", "bg_config", "pdf_lines", "pdf_stats", "pdf_paras", "pdf_blocks"]}),
        "epub_render" => epub::render(&req)?,
        "html_sanitize" => {
            // Reading mode for imported HTML: no scripts, handlers, remote resources, forms or frames; the page's own CSS is
            // kept only after allowlisting and scoping to `.li-pub`.
            let html = req["html"].as_str().ok_or("html missing")?;
            let risks = sanitize::scan_risks(html);
            let doc = epub::parse_doc(html, "");
            let mut sheet = String::new();
            for st in epub::blocks(html, "style") { sheet.push_str(st); sheet.push('\n'); }
            let (css, rep) = css::scope_css(&sheet, ".li-pub", false);
            let l = html.to_ascii_lowercase();
            let title = l.find("<title").and_then(|s| { let g = l[s..].find('>')? + s + 1; let e = l[g..].find("</title>")? + g; Some(html[g..e].trim().to_owned()) }).unwrap_or_default();
            let cleaned = sanitize::clean(doc.body, &sanitize::Ctx::plain());
            let d = build_dir("html", &cleaned);
            let mut o = json!({"ok": true, "html": dir::to_html(&d.elements), "css": css, "lang": doc.lang, "dir": doc.dir, "title": title,
                   "report": {"removed_risks": risks, "css_rules_kept": rep.rules_kept, "css_declarations_dropped": rep.declarations_dropped, "css_at_rules_dropped": rep.at_rules_dropped}});
            if req["dir"].as_bool().unwrap_or(false) { o["dir"] = d.to_value(); }
            o
        }
        "dir_from_html" => dir_from_html(&req)?,
        "ft_extract" => ft::extract(&req)?,
        op if op.starts_with("sec_") => li_security::process(op, &req).ok_or("bad security request")??,
        op if op.starts_with("bg_") => li_background::bg_process(op, &req).ok_or("bad background request")??,
        op if op.starts_with("st_") => li_storage::process(op, &req)?.ok_or("bad storage request")?,
        op if op.starts_with("ft_") => li_search::process(op, &req).ok_or("bad search request")??,
        op @ ("pdf_lines" | "pdf_stats" | "pdf_paras" | "pdf_blocks") => li_layout::pdf::process(op, &req).ok_or("bad pdf request")??,
        "md_render" => via_dir(markdown::render(req["text"].as_str().ok_or("text missing")?), "markdown", &req),
        "txt_render" => via_dir(txt::render(req["text"].as_str().ok_or("text missing")?), "txt", &req),
        other => return Err(format!("unknown op: {other}")),
    };
    Ok(out.to_string())
}

/// For adapters that build their own (trusted) page in JS — DOCX, FB2, PDF, CBZ: the page body becomes a DIR document and is rendered back.
/// `html` returned only differs from the input in attribute order / canonical markup; `check` says whether text and a second pass are identical,
/// and the caller keeps its own HTML when `check.ok` is false.
fn dir_from_html(req: &Value) -> Result<Value, String> {
    let page = req["html"].as_str().ok_or("html missing")?;
    let format = req["format"].as_str().unwrap_or("html");
    let low = page.to_ascii_lowercase();
    let (head, body, tail) = match low.find("<body") {
        Some(s) => {
            let open_end = low[s..].find('>').map(|g| s + g + 1).ok_or("bad body tag")?;
            let close = low.rfind("</body>").filter(|c| *c >= open_end).unwrap_or(page.len());
            (&page[..open_end], &page[open_end..close], &page[close..])
        }
        None => ("", page, ""),
    };
    let d = build_dir(format, body);
    let rendered = dir::to_html(&d.elements);
    let again = dir::to_html(&dir::from_html(&rendered));
    let text_equal = dir::text_of(body) == dir::text_of(&rendered);
    let stable = again == rendered;
    let mut o = json!({"ok": true, "html": format!("{head}{rendered}{tail}"), "check": {"text_equal": text_equal, "stable": stable, "ok": text_equal && stable},
                       "elements": d.elements.len()});
    if req["dir"].as_bool().unwrap_or(false) { o["dir"] = d.to_value(); }
    Ok(o)
}
