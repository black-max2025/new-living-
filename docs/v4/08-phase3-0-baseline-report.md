# Living Ideas V4 — Phase 3.0 Baseline Report

Branch `feature/waraqa-arabic-ocr` · no app code changed in 3.0 · all results below are **observed** (the converters were actually run) unless a section says "code reading".
Label legend: **S** synthetic fixture · **P** public licensed sample · **U** user's real file.
**This report covers S only. P: none. U: none.** Nothing here says anything about the quality on real books.

## 1. What was run
- `scripts/phase3/gen-fixtures.mjs` → 46 S fixtures (0.8 MB) with per-fixture expectations (`docs/v4/phase3/fixtures.json`, sha256 each). Every sentence carries a unique marker token (`qx…`) so content survival is checked mechanically, in any language.
- `scripts/phase3/baseline.mjs` → loads the **current, unmodified** `web-src/*` + `platform/platform-android.js` in Chromium 158 (desktop, stubbed `LiNative`), imports each fixture through `window.api.addFile` (the real import path), reads the stored `index.html`, computes metrics (counts of chapters/headings/tables/lists/links/notes/formatting/unsafe elements/TOC/dir/lang), compares them with the expectation, renders the result in a frame with **the same sandbox attribute as the reader** and takes a screenshot, and imports each file twice to test determinism.
- `scripts/phase3/summarize.mjs` → `docs/v4/phase3/baseline/summary.md` (full table, one row per fixture). Raw per-fixture JSON and 40 screenshots (JPEG) are in `docs/v4/phase3/baseline/`.
- Harness limitation found and fixed during 3.0 (not a converter defect): the page redefines `__liImportOpts`/`__liAsk` after load, so the stubs must be installed after load.

## 2. Coverage by format (S)
| Format | Fixtures | Notes |
|---|---|---|
| EPUB | 2 (FR/NCX), 3 (EN), 3 AR with per-section dir, fixed-layout, hostile, zip-slip names, 64 MB expanding entry | all import |
| DOCX | EN, AR, AR/EN mixed, malformed | styles, nested lists, merged + nested table, footnote/endnote, text box, header/footer, hyperlinks, bookmark, image |
| HTML | EN, AR (`.htm`), hostile, app-template (`li-orig-data`/`toc-list`) | |
| TXT | UTF-8 AR/IT/ID, BOM EN, windows-1256 AR, latin-1 FR, CRLF ES, one-line-per-paragraph, multilingual | |
| Markdown | EN, AR + front matter, hostile raw HTML | all CommonMark basics + tables/strike |
| FB2 | EN, AR, malformed | sections, poem, cite, epigraph, table, note body, binaries |
| CBZ | natural-order names, ComicInfo Manga RTL, 120 pages | junk entries included |
| MOBI/AZW/PRC | MOBI6 EN/AR, `.azw`, `.prc`, DRM-flagged | hand-written test MOBI6 writer |
| PDF | 1-col, 2-col, 3-col Arabic RTL, table+footnote+figure, rotated margin text, mixed-direction, scanned, mixed digital/scanned | Chrome-printed |
Languages: AR, EN, FR, ES, IT, ID + mixed.

**Not covered (stated, not hidden):** AZW3/KF8 (no writer, no licensed sample); **no P samples were fetched and no U files supplied**; image/OCR import (covered by Phase 2); the 26 Arabic pages were never supplied; fixed-layout is only a minimal synthetic book; MOBI fixtures are MOBI6 written by our own test writer (foliate accepted them, but they are not Amazon-produced files).

## 3. Observed baseline (S) — summary
Full table: `docs/v4/phase3/baseline/summary.md`. All 46 fixtures + 2 extra OCR-ask runs gave a definite outcome (no crash/timeout in the final run). Re-import produced a byte-identical stored HTML for every file (0 non-deterministic) — this is the C7 reference hash set.

### Performance / memory (Chromium on this cloud machine — **not** a device number)
Typical fixture: 6–150 ms import, JS heap peak 5–9 MB. PDF fixtures 190–410 ms. Largest: 64 MB expanding EPUB entry 0.8–1.1 s, heap peak ≈138 MB. 120-page CBZ ≈155 ms. No claim is made for Redmi 8 or i5-2400.

### Observed defects (D-numbers; each reproducible by `baseline.mjs`)
| # | Format | Observation (S fixture) | Evidence |
|---|---|---|---|
| D1 | EPUB | All internal links are broken: 4/4 `#…` links point to ids that do not exist in the output (note refs, cross-file link) | `epub3-en`, `epub2-fr-ncx`, `epub3-ar-mixed-section` |
| D2 | EPUB | nav/NCX not restored: `0/4` TOC entries; no `#toc`/`.bk-toc` | same |
| D3 | EPUB | Publisher CSS dropped (class kept, rules gone); `<style>`/inline style stripped | `pubmark` found in class only |
| D4 | EPUB | Footnote body (`aside`) kept in line but not linked to its marker | D1 |
| D5 | EPUB | Fixed-layout flattened into 2 reflow sections with images; no page geometry | `epub3-fixed-layout` |
| D6 | EPUB | Hostile EPUB: scripts and `on*` removed, but `iframe`, `object`, 2 form elements and 5 remote references remain in stored HTML | `epub-hostile` |
| D7 | EPUB | 64 MB expanding entry accepted without any size/ratio limit (≈138 MB heap peak) | `epub-expanding-entry-64mb` |
| D8 | HTML | Stored byte-identical (as decided). Hostile HTML **runs its script** in the reader frame (title became `pwned`) because the frame sandbox has `allow-scripts allow-same-origin`; remote refs, `javascript:` link, meta refresh, form, iframe all remain | `html-hostile`: `ran: true` |
| D9 | MD | Markdown is not parsed: `#` headings, lists, tables, emphasis, code appear as literal text (0 headings, 0 lists, 0 tables, 0 bold) | `md-en`, `md-ar-frontmatter`, `md-hostile-html` |
| D10 | MD | Front matter is shown as text | `md-ar-frontmatter` |
| D11 | TXT | Only `#`-style headings 1–3 recognised; 1 chapter instead of 2; lists (0/2) and quote (0/1) not structured | all `txt-*` |
| D12 | DOCX | Nested table lost (tables 1/2; nested text `TN` missing); endnote 2 missing; text box missing; header/footer text missing | `docx-en/ar/ar-en-mixed` |
| D13 | DOCX | Run formatting colour/highlight/font family/size not preserved (0 occurrences); bold/italic/underline/strike preserved | metrics `fmt` |
| D14 | all via `bookPage` | Not a defect, a measurement note: DOCX/PDF/TXT output is wrapped by the app's own page (title header, "Contents", section headings, prev/next links), so heading/TOC counts exceed the fixture expectation by the wrapper's own elements (DOCX: 7 vs 4, TOC links 3 vs 1) | metrics; compare per-format, not against raw expectation |
| D15 | FB2 | `<annotation>` and note body dropped (2 markers missing); table flattened to text (0/1); links dropped (0/1 int, 0/1 ext) | `fb2-en`, `fb2-ar` |
| D16 | MOBI | works on MOBI6 fixtures (2 chapters, heading, table, image, list, quote all present); DRM flag → clean "Protected file" error | |
| D17 | CBZ | Natural page order correct (hash order matches expectation); ComicInfo Manga RTL **not** applied (`dir=ltr`, no reading direction stored) | `cbz-comicinfo-manga-rtl` |
| D18 | PDF | 3-column Arabic RTL: reading order wrong (columns interleaved: markers 1–8 then 9–16 then 17–24 placed out of sequence) | `pdf3colar` `orderOk=false` |
| D19 | PDF | Rotated margin text lost (1/6 markers) | `pdfrot` |
| D20 | PDF | Running header/footer text is kept inside the body flow, once per page (`pdf1col`: header 2×, footer 2×) | `headerFooterSeen` |
| D21 | PDF | Tables/figure not reconstructed (tables 0/1, images 0/1) | `pdftblfn` |
| D22 | PDF | Scanned PDF: opens as PDF with no HTML conversion; with OCR "ask" → message "Text recognition is not available in this version" in this harness (OCR engine absent here; Phase 2 covers OCR separately) | `pdfscan` |
| D23 | Malformed | `docx-malformed` and `fb2-malformed` give a clean error, no crash, nothing stored | |
| D24 | PDF metadata | Fixture PDFs carry title `about:blank` (Chrome print artefact) and the book title becomes `about:blank` — fixture artefact, not counted as converter defect | |

Passing observations worth keeping as protected behaviour: all text markers survive in EPUB/DOCX(partial)/HTML/TXT (all encodings incl. windows-1256, latin-1, BOM, CRLF)/MD/MOBI/AZW/PRC; `.epub-ch` + `ch<N>` ids present for EPUB, DOCX, MOBI, PDF; images survive in EPUB/DOCX/FB2/MOBI; RTL `dir` preserved for AR fixtures; per-section `lang`/`dir` preserved for the mixed EPUB; `li-orig-data`/`toc-list` template detected (`tpl`) and stored unchanged.

## 4. Anchoring Audit (code reading — **not** observed behaviour except where tied to a test above)
The reader is the same script injected into every non-template book (`web-src/reader.js`). Everything anchors to the **rendered text of `document.body`**, not to ids.

| Function | How it anchors | Depends on `.epub-ch` / `ch<N>` / TOC? | Where |
|---|---|---|---|
| Highlights / underline / notes | A tree-walker concatenates all text nodes of `body` (skipping `SCRIPT/STYLE/NOSCRIPT/.li-ui`); an annotation stores `quote` (≤3000 chars) + 24-char `prefix`; re-applied with `locate()` = first match of quote whose preceding text equals prefix; wrapped in `<mark class="li-hl" data-id>` | **No ids**. Depends on text content and its order only; any converter change that alters text (whitespace, added labels, reordering, hidden text) can detach existing highlights | `reader.js` `walk` l.~35, `locate`, `applyAnnots` l.42, `createAnnot` l.57; stored in `b.annots` (library) |
| Bookmarks | `type:'bm'`, `quote` = text of first visible block (`p,li,h1,h2,h3,blockquote,div`), plus `pct` | Block tag set; position fallback by `pct` | `reader.js` l.107, 122 |
| Reading position | Scroll percentage of the whole document (`scrollY / (scrollHeight − innerHeight)`), saved as `progress`; restored by `pct` | No ids; sensitive to **document height** (images, CSS, fonts change it) | `reader.js` l.10–11, 115 |
| Template books (`tpl`) | Mirror their own notebook (`highlights/notes/bookmarks`, `lastSection`) from localStorage into `b.ext` | Depend on the template's own ids; imported HTML must stay separate from these templates | `reader.js` l.14–24; platform `tpl` detection (`li-orig-data`/`toc-list`) l.177 |
| Full-text search index | `extract()` parses stored HTML, takes leaf blocks `p,li,blockquote,h1–h6,td,th,pre,dd,dt,figcaption,div`, **excludes** `nav,#toc-list,[hidden],.li-ui`; section label = last heading; section id = nearest ancestor `[id]` (used only for templates) | Uses headings for labels; ignores `.epub-ch` explicitly; `nav` exclusion means a real TOC in `<nav>` is not indexed (intended) | `ftsearch.js` l.31–47 |
| In-book find | `liCmd:'find'` posted to the frame | text only | `library.html` l.852 |
| TTS / read-aloud / word highlight | Units = leaf `SEL` blocks (`p,li,h1–h6,blockquote,dd,dt,figcaption,pre,td,th`), excluding `.li-ui,script,style,nav,#li-tr-ui,.li-dock,.li-pn`; fallback to `div,section,article` when <3 units; current unit marked with class `li-speak`; sentence splitting in `tts-prep.js` | Block-level structure matters (a converter that emits text in `<div>`/`<br>` instead of `<p>` produces few/huge units) | `dock.js` l.59–65, 120; `tts-prep.js` |
| Translation | Walks **text nodes** of `body`, skips `script,style,noscript,pre,code,svg,form controls,#li-tr-ui,[translate=no]`; original kept in `node.__o` (memory only); block grouping by tag table; target language stored per book in `li:<id>:li-tr-target:<id>` | Text nodes/blocks only; `pre/code` are never translated | `platform-android.js` l.519–535 |
| Paged mode / chapter jumps | Headings list from `.epub-ch,h1,h2` (excluding `.li-ui,.bk-nav`) | **Yes — `.epub-ch` is used as a chapter marker** | `dock.js` l.459 |
| Library chapter list | `.epub-ch h1,.epub-ch h2,main h1,main h2,body > h1,…`, excluding `#toc,.bk-toc,.bk-title,.li-ui,#li-tr-ui` | **Yes — `.epub-ch`, `#toc`, `.bk-toc`** | `platform-android.js` l.384–385 |
| Converter structure | `bookPage` writes `<main class="bk">`, `<nav class="bk-toc" id="toc">`, `section.epub-ch#ch<N>`, prev/next nav | `ch<N>` ids are the targets of the generated TOC and prev/next links (observed: PDF/DOCX/TXT books have `#toc` + working links; EPUB books have none) | `convert.js` `bookPage`; `epubToHtml` l.82 |

Consequences for Phase 3 (statements from the audit, to be validated in the relevant sub-phase):
1. Text order and text content of the **stored HTML are the anchor**. Old books are never regenerated (decision 4), so this is safe for them; for new imports a layout change is invisible to annotations as long as it is deterministic for a given file.
2. `.epub-ch`, `ch<N>`, `#toc`, `.bk-toc`, `nav` (search exclusion), `dir`, `li-orig-data` stay mandatory invariants.
3. Position is percentage-based and therefore height-dependent: scripted CSS/figure sizing changes shift restored positions slightly; not an id problem.
4. Hostile or unusual HTML (D8) is the only place where imported markup reaches a same-origin frame with scripts allowed.

## 5. Mapping to existing tests
Existing scripts that must keep passing during 3.1+: `test-ftsearch.js`, `test-bookmarks-hub.js`, `test-tts-dock.js`, `test-reader-modes.js`, `test-library-android.js` (unchanged, not re-run in 3.0 because nothing changed). New: `gen-fixtures.mjs` + `baseline.mjs` (+ `compare-baseline.mjs` in CI) as the C7 regression reference.

## 6. Limits
S only; Chromium on a cloud machine; MOBI fixtures are our own MOBI6; no AZW3; screenshots are of the reader page as the harness renders it (desktop 880 px), not of a phone; no performance claim for target devices.

## 7. Files
`scripts/phase3/` (generators, harness, summarizer) · `docs/v4/phase3/fixtures.json` · `docs/v4/phase3/baseline/` (`results.json`, `summary.md`, per-fixture JSON, JPEG screenshots) · this report. Fixture binaries are regenerated by `node scripts/phase3/gen-fixtures.mjs`, not committed.
