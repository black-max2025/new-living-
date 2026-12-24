//! Document Core (Phase 3): one JSON-in / JSON-out entry used by Windows (Node-API) and Android (JNI), so the
//! sanitizing and structuring logic exists once. Text only: images and other binaries never cross this boundary.

pub mod css;
pub mod epub;
pub mod markdown;
pub mod sanitize;
pub mod txt;

use serde_json::{json, Value};

/// Name reported by `li_core::info_json`.
pub const MODULE: &str = "document";
pub const API: u32 = 1;

pub fn process(request: &str) -> Result<String, String> {
    let req: Value = serde_json::from_str(request).map_err(|e| format!("bad request: {e}"))?;
    let out = match req["op"].as_str().unwrap_or("") {
        "info" => json!({"ok": true, "api": API, "ops": ["epub_render", "html_sanitize", "md_render", "txt_render", "pdf_layout"]}),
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
            json!({"ok": true, "html": sanitize::clean(doc.body, &sanitize::Ctx::plain()), "css": css, "lang": doc.lang, "dir": doc.dir, "title": title,
                   "report": {"removed_risks": risks, "css_rules_kept": rep.rules_kept, "css_declarations_dropped": rep.declarations_dropped, "css_at_rules_dropped": rep.at_rules_dropped}})
        }
        "md_render" => markdown::render(req["text"].as_str().ok_or("text missing")?),
        "txt_render" => txt::render(req["text"].as_str().ok_or("text missing")?),
        other => return Err(format!("unknown op: {other}")),
    };
    Ok(out.to_string())
}
