# Phase 3: Universal Document Core & Layout Engine. Final scope and coverage matrix (revision 2)

Status: **proposal, nothing implemented, no converter run.** Revision 2 applies the owner's decisions of 2026-12-23. Waiting for approval to start 3.0. Branch `feature/waraqa-arabic-ocr` only; `main`, PR #1 and published releases untouched.

Basis: reading the code (`platform/platform-android.js`, `web-src/convert.js`, `formats.js`, `pdfgeo.js`) and `docs/v4/01-inventory.md`. "Now" columns are from code reading and become fact only after the baseline run (3.0). Anything marked **VERIFY** is a technical claim I have not tested and will not state as fact before a spike proves it.

## 1. Decisions recorded
| # | Decision | Effect on the plan |
|---|---|---|
| 1 | Document Core, DIR and shared analysis run in Rust on **both** Windows and Android with the same logic. JS keeps adapters/parsers that exist, plus UI and DOM. No Base64 for books or large files. | No permanent JS layout path on Android. JS rollback exists per format until approval, then goes. Section 3. |
| 2 | DIR v1 extended with optional fields and documented extensions, all v1 fields kept. | Done in `03-dir-v1.md` ("DIR v1 extensions"). |
| 3 | Existing books are never changed automatically; no bulk conversion. New imports get the improvement. Re-import of an original is optional and never replaces the book, its id, reading data or highlights without a tested migration. | Re-import creates a **separate new book** (new id). Replace/merge is out of 3.0 to 3.4 unless a migration design is approved. |
| 4 | EPUB keeps publisher CSS, isolated and cleaned; nav/NCX, internal links, footnotes, chapter properties restored; fixed-layout EPUB supported by a suitable view path. HTML/HTM stored unchanged; optional non-destructive reading style; **no scripts or active content in the reader**. | Sections 2, 5, 6. |
| 5 | Synthetic fixtures for all formats, public licensed samples when available, clear split between synthetic and real. Tests for reading position, highlights, bookmarks, search, translation, audio and word-highlight sync. | Section 7. |
| 6 | Order kept: 3.0 Baseline, 3.1 DIR + Core in shadow mode, 3.2 TXT/MD/FB2/DOCX/EPUB, 3.3 MOBI/AZW/PRC/CBZ, 3.4 PDF, scanned and mixed. | Section 8. |

Consequence to confirm, not a question: stored HTML that came from the user's own HTML/HTM import may contain scripts. Rendering it without scripts is a display-time rule (stored bytes unchanged). The app's own pages (seed books, templates marked `li-orig-data` / `toc-list`) rely on scripts and are treated separately. Rendering is **sandboxed without scripts for imported foreign HTML**, template pages keep working as today. If you want imported HTML scripts to run in any case, say so; the default follows your instruction.

## 2. Findings (unchanged, still valid)
1. EPUB today strips `<style>`, inline `style`, scripts, reads neither nav nor NCX, rewrites links: the preserved-CSS/TOC/links/footnotes rule is an improvement to build.
2. Only converted HTML is stored (no originals) for DOCX, FB2, TXT, MOBI, PDF-to-HTML, CBZ. Improvement applies to new imports (decision 3).
3. Reader features depend on output structure (`.epub-ch`, `ch<N>`, TOC anchors, search exclusion of `nav,#toc-list`, `dir`). These are invariants (section 6).
4. Repository has no sample books except two PDFs: synthetic fixtures are built in 3.0 (section 7).

## 3. Rust Core on both platforms, and how data gets there
**Shared crate:** `li-document` (new content in the existing skeleton) compiled into `li_core.node` (Windows, Node-API) and `li_android` (Android, JNI). One code base, same output on both; CI proves it (test C11).

**Division of work**
| Layer | Where | Content |
|---|---|---|
| Format adapters | JS (kept) and Rust (new where no mature JS parser exists) | see matrix 5 |
| Document Core | **Rust** | DIR model, validation, lossless serialization, extension carry-over, style resolution and merging, link/anchor resolution across files, notes linking |
| Shared analysis | **Rust** | chapter segmentation, TOC building, lists/tables/poems normalization, bidi and language per run, reading order, header/footer and footnote detection, PDF geometry analysis |
| Sanitizer | **Rust** | HTML and CSS cleaning and scoping, active-content removal (DIR rule 1 and 2) |
| Container safety | **Rust** | unzip with Zip-slip protection, size, entry-count and ratio limits, media extraction to files |
| Presentation renderer | **Rust** produces the HTML file; JS shows it | DIR to reading HTML plus assets as files; DOM, reader UI, themes stay JS |
| UI, DOM, reader, input, TTS/translation clients | JS | unchanged |

**Moving data without Base64 (to be decided by a measured spike at the start of 3.1; none of this is claimed as working today)**
| Option | How | Notes |
|---|---|---|
| A. Source by path | Windows: the Electron main process gets the file path and gives it to Rust. Android: Kotlin copies the picked `content://` stream to an app cache file and Rust reads it; JS never carries the book bytes. Adapters that must stay in JS read text parts from Rust in bounded chunks (strings, not Base64 of binaries). | Needs the Android picker call to go through the Kotlin plugin for document formats; UI unchanged. Preferred. |
| B. Binary message channel | Android WebView message listener with ArrayBuffer messages, in bounded chunks. | **VERIFY** minimum WebView / androidx.webkit support on API 24 devices. May not exist on old WebViews. |
| C. Output by file | Rust writes DIR/HTML/assets to the app's storage; JS loads them by file URL through the existing local server path; Windows by `file`/custom scheme. | Already how Capacitor serves files; no encoding cost. |
| Excluded | Base64 for books/images; loopback HTTP (cleartext disabled); Capacitor Filesystem plugin (Base64). | |
Small structured data (DIR JSON of PDF page items, bounded to a few MB per call) may use text JSON. The spike reports memory and time on a 50 MB book and a 2,000-page PDF; if neither A nor B is possible on an API level, **I stop and report** instead of falling back silently to a JS layout path.

**Crates under review (licenses to confirm in 3.1 before adding):** `zip`, `quick-xml`, `html5ever`/`ammonia` (HTML sanitize), a CSS parser (`cssparser`/`lightningcss`: MPL-2.0, file-level copyleft, to approve), `pulldown-cmark` (Markdown), `unicode-bidi`, `encoding_rs`. No GPL/AGPL.

## 4. DIR
Specification: `docs/v4/03-dir-v1.md` plus its extensions section (style, runs with styles and notes, list, table, href, note, poem, anchors, chapters, toc, css, fixed, assets, `x-<format>`, `src_ref`, `unknown_src`). Backward compatible; round trip keeps unknown fields; old DIR v1 documents keep validating (test C10).

## 5. Final matrix: coverage of every format and function, and where it runs
Legend: **R** Rust, **JS** JavaScript, **JS→R** JS adapter emits DIR, Rust does the rest. "Reader" = the existing reader UI, unchanged.

### 5a. By format
| Format | Container / parse | Adapter | Core + analysis | Sanitize + CSS | Render to reading HTML | Kept as today | Acceptance (ids in section 7) |
|---|---|---|---|---|---|---|---|
| EPUB 2/3 reflowable | R (zip, OPF, nav, NCX) | R for container+OPF+nav; XHTML→DIR **R** (html5ever) | R | R (publisher CSS scoped) | R | cover, chapters, images, external links | C1-C12, E1-E7, R1-R7 |
| EPUB fixed-layout | R | R (page size, spreads, per-page CSS) | R (`fixed`) | R | R: page view mode (section 5c) | same | C1-C12, E8, R1-R3 |
| DOCX | R (zip, parts) | **JS parser kept and extended** (it exists and works); emits DIR; later R port only after proven equal | R | R | R | styles, numbering, footnotes, tables, bidi | C1-C12, D1-D8, R1-R7 |
| HTML / HTM | none | none | none | display only: sandbox, no scripts | none (bytes unchanged); optional reading style as a CSS layer applied at display | stored file | H1-H4, R1-R7 |
| TXT | R (decode: UTF-8, Windows-1256, latin1, BOM) | R | R | n/a | R | encodings, per-block `dir` | C1-C12, T1-T3 |
| Markdown | R (`pulldown-cmark`) | R | R | R (raw HTML in MD sanitized) | R | text | C1-C12, M1-M3 |
| FB2 | R (xml) | **JS kept** first (DOMParser works); R port optional after parity | R | R | R | cover, poems, epigraphs, images | C1-C12, F1-F4 |
| CBZ | R (zip, natural sort, `ComicInfo.xml`) | R | R (page list, direction) | n/a | R (image pages; assets as files) | page storage layout `id/p/` | C1-C12, B1-B4 |
| MOBI / AZW / AZW3 / PRC | **foliate `mobi.js` kept** (JS), DRM refusal kept | JS emits sections; HTML→DIR in R | R | R | R only after output equal or better than today's | current foliate path | C1-C12, K1-K4, R1-R7 |
| PDF digital | PDF.js (JS) | JS emits text items + geometry → DIR input | **R layout engine** | R | R | original-PDF view, PDF.js | C1-C12, P1-P8 (3.4) |
| PDF scanned / mixed | PDF.js + OCR (JS, Phase 2 routing) | JS emits OCR lines with boxes, language, source | R (regions, order) | R | R | Waraqa/Paddle decisions, notice on fallback | C1-C12, P1-P8, S1-S4 |
| Images | JS + OCR | JS | R | R | R | OCR choices | C1-C12, S1-S4 |

### 5b. By function
| Function | Formats | Where | Status now (code reading) | Test |
|---|---|---|---|---|
| Headings, chapters, `chapters[]` | all text formats | R | ◐ varies, EPUB spine only, TXT none | C2, per format |
| TOC from source (nav, NCX, Word TOC, outline) | EPUB, DOCX, PDF, FB2, MOBI | R | ✘ EPUB, ◐ DOCX generated, ◐ PDF | C2, E3, D5 |
| Paragraphs, spacing, alignment, indent | all | R (`style`) | ◐ | C2, C6 |
| Fonts, sizes, colors, weight, inline formatting | EPUB, DOCX, HTML, FB2, MOBI | R (`style`, `runs`) | ✘ EPUB/MOBI, ◐ DOCX | C2, C6 |
| Publisher CSS | EPUB (all), MOBI where present | R sanitizer + scope | ✘ stripped | C5, E1, E2 |
| Tables (spans, merge, header rows, borders) | DOCX, EPUB, HTML, FB2, MD, PDF | R | ◐/✘ | C2, D4, F3, M2 |
| Images, figures, captions | all | R assets as files | ◐ data URLs, 6 MB cap in EPUB | C1, C12 |
| Footnotes, endnotes, marginal notes | EPUB, DOCX, FB2, MOBI, PDF | R (`note`) | ✘ EPUB cross-file, ✘ FB2 | C2, E5, D3, F2 |
| Quotes, lists, poems | all | R | ◐ | C2, per format |
| Internal and external links, cross-file anchors | EPUB, DOCX, FB2, MOBI, HTML | R (`href`, `anchor`) | ✘/◐ | C2, E4 |
| Direction and language per run | all | R | ◐ | C3 |
| Fixed layout | EPUB | R + page view | ✘ | E8 |
| Unknown elements preserved | all | R (`unknown_src`) | ✘ | C4 |
| Sanitizing, no active content | EPUB, MOBI, FB2, MD, HTML display | R | ◐ partial strip | C5 |
| Archive safety | EPUB, DOCX, CBZ | R | ✘ unspecified | C8 |
| Reading position, highlights, bookmarks | all (reader) | JS, unchanged | works today | R1-R3 |
| Full-text search, translation, audio, word highlight | all (reader) | JS, unchanged | works today | R4-R6 |
| Library: dedupe, ids, backup/restore, existing books untouched | all | JS, unchanged | works today | R7 |

### 5c. Fixed-layout EPUB view path (design to confirm in 3.1, not tested)
Each fixed page is stored as its own section carrying its page size, scoped CSS and assets as files; the reader shows the page scaled to the screen in a page-by-page mode (no reflow). Text search and read-aloud use the page text; highlights are per page. If scaling cannot be done in CSS alone on API 24 WebViews, a minimal display-time scaling by the reader (not by the book) is used; no book scripts. **VERIFY.**

## 6. Invariants (each has a test on every format)
Audio, TTS and translation code; IndexedDB stores and keys; `.lilib`, `library.json`; book ids; `format:'epub'` + `orig`; original-PDF mode; Waraqa/Paddle decisions; `.epub-ch` + `ch<N>` ids; TOC anchors; search exclusion of `nav,#toc-list`; `dir` attributes; cover handling; template marker `li-orig-data`. Existing library books: **byte-identical stored files before and after the upgrade** (test R7).

## 7. Tests and fixtures
**Provenance label on every result: S = synthetic, P = public licensed sample, U = user's real file.** Reports show them in separate columns; quality on real books is never inferred from S. Public samples are used only where the license is checked and recorded in the repo (name, source, license); until then S only. Synthetic fixtures are generated by scripts in the repo (reproducible): EPUB 2 and 3, fixed-layout EPUB, DOCX (styles, numbering, nested tables with merges, footnotes, endnotes, text box, bidi), HTML (with and without scripts), TXT (UTF-8, Windows-1256, latin1, BOM), Markdown, FB2 (notes, poems, tables), CBZ (normal, manga RTL, ComicInfo), MOBI/AZW3/PRC (built by a small test-only writer or a licensed sample; labelled), PDFs (columns, tables, footnotes, rotated, scanned, mixed), adversarial files (zip-slip, zip bomb, huge entry counts, malformed XML, scripts and hostile CSS). Arabic, English, French, Spanish, Italian, Indonesian and mixed content in each family where the format allows.

| Id | Test |
|---|---|
| C1 | Content preserved: text, image, link and note counts vs an independent extraction of the source |
| C2 | Structure: headings, chapters, TOC, lists, tables, poems vs source |
| C3 | Direction and language per element and run, mixed Arabic/Latin lines |
| C4 | Every unclassified source node appears as `unknown` |
| C5 | Sanitizer: no script, event attributes, `javascript:`, iframes, remote loads; hostile CSS cannot escape its scope; reader theme, dark mode, font size, line spacing, direction settings still apply on top of publisher CSS |
| C6 | Visual: Chromium snapshots old vs new, side-by-side gallery for the owner |
| C7 | Rollback: old converter selected per format gives byte-identical output to today |
| C8 | Archive safety: zip-slip, bombs, entry and size limits, malformed input fails cleanly |
| C9 | DIR round trip lossless, unknown fields and `x-*` preserved |
| C10 | Old DIR v1 documents validate and render the same |
| C11 | Windows (Node-API) and Android (JNI, API 24 and 34 emulators) produce byte-identical DIR and HTML for the same input |
| C12 | No Base64 for books or large files (static check plus runtime assertion); memory and time on a 50 MB book and a 2,000-page PDF |
| E1-E8 | EPUB: scoped CSS, hostile CSS, nav TOC, NCX TOC, cross-file links, noteref footnotes, per-section lang/dir, fixed-layout pages |
| D1-D8 | DOCX: styles to headings, numbering, merged cells, footnotes, endnotes, Word TOC, text boxes, images and captions, bidi |
| H1-H4 | HTML: stored bytes identical, optional reading style off by default and removable, scripts never run for imported pages, template pages still work |
| T1-T3 / M1-M3 | TXT encodings and chapters; Markdown CommonMark subset, tables, raw HTML sanitized |
| F1-F4 | FB2 notes linked, poems, tables, images and cover |
| B1-B4 | CBZ order, ComicInfo, manga direction, large archives |
| K1-K4 | MOBI/AZW3/PRC: output equal or better than the current foliate path, DRM refusal kept, images |
| P1-P8, S1-S4 | PDF and scans (3.4): columns, order, headers/footers, footnotes, tables, rotated text, region language routing, Phase 2 notices, the 26 Arabic pages |
| R1 | Reading position saved and restored after import, reopen, restart |
| R2 | Highlights created, persisted, reloaded, exported |
| R3 | Bookmarks and notes created, persisted, reloaded |
| R4 | Full-text index and query (Arabic with and without diacritics, Latin) on the new output |
| R5 | Translation: paragraph mapping, cache keys, structure kept (test engine, no TTS/translation code changed) |
| R6 | Audio: sentence segmentation of the new output, word-highlight sync with simulated speech timing events, chapter boundaries |
| R7 | Library: dedupe by hash, ids unchanged, backup/restore round trip, existing books byte-identical |
Anchoring audit (read-only, first task of 3.0): how position, highlights, bookmarks, search and word sync anchor into the HTML today, so the renderer keeps what they rely on. The report lists it before any change.

## 8. Sub-phases and exit criteria
| Step | Content | No user-visible change? | Exit criteria (then stop for approval) |
|---|---|---|---|
| 3.0 Baseline | fixtures, harness, metrics, anchoring audit, run current converters, screenshots, invariants tests | yes | Baseline report: "now" column turned into facts; fixtures and provenance listed |
| 3.1 DIR + Core, shadow | transfer spike (A/B/C), `li-document` core, DIR extensions, sanitizer, adapters emit DIR beside the current output; C9-C12 | yes | Transfer decision with numbers; DIR round trip; DIR output compared to today's; parity Windows/Android |
| 3.2 TXT, Markdown, FB2, DOCX, EPUB (incl. fixed-layout) | renderer on, per-format switch, new imports only | improved output for new imports | Gallery before/after; C1-C8, E, D, T, M, F, R1-R7 green; candidate builds both platforms |
| 3.3 MOBI/AZW/PRC, CBZ | post-processing, ComicInfo and direction | CBZ metadata, MOBI equal or better | K, B green, foliate path preserved |
| 3.4 PDF, scanned, mixed | layout engine on DIR, Phase 2 routing, 26 pages | improved output for new imports | P, S green, numbers and device notes |
Each step: one CI cycle at a time, builds for both platforms, report (accuracy, speed, memory, compatibility), what is **not** proven (user devices), then stop. Old converter stays per format as rollback until you approve its removal.

## 9. Not decided here / open technical items
- VERIFY items: Android binary message channel on API 24 WebViews; CSS-only scaling for fixed layout; CSS crate license.
- Re-import with migration (replace/merge keeping reading data) is out of scope until a design is approved.
- This document was produced without running any converter and without new research rounds.

> Phase 3.0 update: the "now" behaviour of every format is measured in `08-phase3-0-baseline-report.md` (defects D1–D24, S fixtures only).
