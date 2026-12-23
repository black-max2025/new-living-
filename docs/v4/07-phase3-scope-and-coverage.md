# Phase 3: Universal Document Core & Layout Engine. Scope review and coverage matrix

Status: **proposal, nothing implemented.** Waiting for approval of the final scope. Branch `feature/waraqa-arabic-ocr` only; `main`, PR #1 and published releases untouched.

How this was made: reading the code (`platform/platform-android.js`, `web-src/convert.js`, `web-src/formats.js`, `web-src/pdfgeo.js`, `docs/v4/01-inventory.md`, `03-dir-v1.md`). **No converter was run for this review.** Every "current state" below is from reading code and must be confirmed by the baseline run (step 3.0) before it counts as a fact.

## 1. Findings that change how the scope should be read
1. **EPUB does not keep its CSS today.** `epubToHtml` removes `<style>`, inline `style=` and scripts, flattens the spine into one HTML with the app's own CSS, and reads neither `nav.xhtml` nor NCX (no table of contents from the book). The mandatory rule "EPUB keeps its CSS, chapters, images, index" is therefore an **improvement to build**, not something to preserve.
2. **Only the converted HTML is stored.** For DOCX, FB2, TXT, MOBI, PDF-to-HTML, CBZ the original file is not kept (stored: `id/index.html`, `orig` label). Better conversion therefore applies to **books imported after the change**. Books already in the library can only be improved by a render-time pass over their stored HTML, or by re-importing the original. This needs your decision (section 7).
3. **HTML/HTM is stored byte for byte.** Nothing is converted, so nothing to lose. Any "improvement" would be an optional, non-destructive reading style, never a rewrite of the stored file.
4. **The reader depends on the structure of the output** (`.epub-ch`, `ch<N>` ids, `#toc` / `.bk-toc`, text search ignoring `nav,#toc-list`, read-aloud, translation, highlights). A new renderer must keep these hooks or the audio, translation, search and highlight features break. They are listed as invariants in section 5.
5. **No sample books in the repository** for EPUB, DOCX, MOBI, AZW3, FB2, CBZ (only 2 small PDFs). Acceptance "all formats" cannot be tested without a corpus (section 6).
6. **Android has no binary channel to native code** (Capacitor 6, base64). Moving whole books through it is costly. This limits what is worth moving to Rust (section 4).

## 2. Format coverage matrix
Legend for "now": path in the code. "Keep" = mature parser stays as the adapter.

| Format | Now | Adapter (Phase 3) | Must keep | Planned improvement | Tests |
|---|---|---|---|---|---|
| PDF digital | PDF.js text + `pdfgeo` heuristics, `pageParas` | PDF.js stays; new layout stage on text items | PDF.js, original view mode, Waraqa/Paddle decisions | columns, headers/footers removal, footnotes, tables, rotated text, heading detection, reading order | corpus + CER/order metrics |
| PDF scanned / mixed | OCR per page, Waraqa/Paddle | OCR engines unchanged; regions routed per DIR rules | Phase 2 routing, notice on fallback | region-level order, figures kept as images, per-region language | Phase 2 pages + 26 pages |
| EPUB | `epubToHtml` (JSZip), CSS stripped | keep JSZip unzip; add OPF/nav/NCX/CSS reading | chapters, images, links, cover | keep scoped publisher CSS, TOC from nav/NCX, cross-file links and footnotes, per-section direction | corpus EPUB 2 and 3, RTL, fixed-layout (report only) |
| DOCX | `docxToHtml` (own parser) | keep own parser; extend, not replace | styles, numbering, footnotes, tables, bidi | endnotes, vertical merge, captions, Word TOC, fonts and spacing from styles, text boxes | corpus + output diff old vs new |
| HTML / HTM | stored as is | none (no conversion) | file bytes | optional reading style only | unchanged-bytes test |
| TXT | `txtToHtml`, `#` headings (1 to 3) only | keep decoder (UTF-8 / Windows-1256 / latin1) | encodings, per-block `dir=auto` | chapter detection, lists, quotes, poems by layout, TOC | corpus ar/en/fr + encodings |
| Markdown | same function, headings only | add a CommonMark-level parser (library or Rust `pulldown-cmark`, MIT/Apache) | text content | emphasis, lists, quotes, code, tables, links, images, front matter | CommonMark samples + ar |
| FB2 | `fb2ToHtml` (DOMParser) | keep | cover, poems, epigraphs, images | notes body (footnotes) linked, tables, links, TOC | corpus FB2 with notes and poems |
| CBZ | `cbzImport`, pages under `id/p/` | keep | image-only pages, storage layout | ComicInfo.xml (title, direction), page order edge cases | corpus CBZ incl. manga RTL |
| MOBI / AZW / AZW3 / PRC | foliate `mobi.js` + `cleanSection`, DRM refused | **keep foliate path untouched** | DRM refusal, current output | only post-processing shared with others (TOC, tables, footnotes) when output proven equal or better | corpus MOBI, AZW3, PRC, DRM sample |
| Images / scans | `imagesToHtml` + OCR | keep | OCR choices of Phase 2 | order and region handling via DIR | page photos set |

## 3. Element coverage matrix (current state, from code reading, to be confirmed)
✔ handled, ◐ partial, ✘ missing, ? cannot tell from code.

| Element | PDF | EPUB | DOCX | HTML | TXT/MD | FB2 | CBZ | MOBI |
|---|---|---|---|---|---|---|---|---|
| Headings / chapters | ◐ outline + size | ✔ spine = chapters | ✔ styles, split | ✔ own | ◐ `#` only, 1 section | ✔ section depth | n/a | ✔ sections |
| Paragraphs | ◐ heuristics | ✔ | ✔ | ✔ | ✔ | ✔ | n/a | ✔ |
| Fonts / CSS | ✘ app CSS | ✘ stripped | ◐ run styles | ✔ own | ✘ | ✘ | n/a | ✘ cleaned |
| Spacing | ◐ | app CSS | ◐ | ✔ own | app CSS | app CSS | n/a | app CSS |
| Tables | ✘ | ◐ kept as HTML | ✔ colspan, ✘ vertical merge? | ✔ | ✘ (MD tables) | ✘ flattened | n/a | ◐ |
| Images | ◐ | ◐ data URL, each under 6 MB | ✔ | ✔ | ✘ (MD images) | ✔ | ✔ | ✔ |
| Captions | ✘ | ✔ if in markup | ◐ | ✔ | ✘ | ◐ | n/a | ◐ |
| Footnotes | ✘ | ✘ cross-file links lost | ✔ footnotes, ✘ endnotes? | ✔ | ✘ | ✘ notes body dropped | n/a | ? |
| Quotes | ✘ | ✔ | ✔ blockquote | ✔ | ✘ | ✔ cite, epigraph | n/a | ✔ |
| Lists | ✘ | ✔ | ✔ numbering | ✔ | ✘ | ✘ | n/a | ✔ |
| Poems | ✘ | ◐ by markup | ✘ | ✔ | ✘ | ✔ stanza | n/a | ? |
| Links | ✘ | ◐ external only | ✔ | ✔ | ✘ | ✘ | n/a | ? |
| Table of contents | ◐ from outline | ✘ nav/NCX unread | ✔ generated | ◐ own | ✘ | ✘ | n/a | ? |
| RTL / LTR | ✔ per run (Phase 2 rules) | ◐ book level | ✔ bidi | ✔ own | ✔ `dir=auto` | ◐ heuristic | n/a | ? |

## 4. Architecture and the Rust boundary (proposal)
- **Adapters stay where their library lives** (JS: JSZip, DOMParser, PDF.js, foliate, OCR). They emit DIR v1 (already specified in `03-dir-v1.md`, language neutral). No forced port of parsers.
- **Rust `li-document`:** DIR types, validation, lossless serialization, the HTML presentation renderer, and the PDF layout analysis (columns, order, tables, headers/footers, footnotes) because that is geometry on numbers, where Rust gives a measurable gain and the data is small (text items and boxes, not files).
- **Whole-book HTML does not cross the Android bridge** unless a measurement shows it pays: on Android the renderer and layout run where the data is (JS) unless the PDF geometry step is proven faster natively. Windows can call Rust directly through the Node module.
- Rule kept from Phase 2: JS path stays as rollback per format, switch per format, automatic fallback on error.
- Unknown elements are kept (`unknown` with the original fragment or region image). Nothing silently dropped.

## 5. Invariants that must not change
Audio, TTS and translation code; IndexedDB stores and keys; `.lilib` and `library.json`; book ids; `format:'epub'` + `orig`; the original-PDF view mode; Waraqa/Paddle decisions of Phase 2; Latin/Arabic OCR tests. In the output HTML: `.epub-ch` sections and `ch<N>` ids, the TOC anchors, the search exclusion of `nav,#toc-list`, `dir` attributes, cover handling, `li-orig-data` template marker. A structural test checks each of these on every format.

## 6. Acceptance tests and corpus
| Test | What it proves |
|---|---|
| Baseline run (3.0): current converters on the corpus, output saved with screenshots | the "now" column becomes fact |
| Content preservation: text of the source (extracted independently) equals text of the output; image count; link count; footnote count | nothing lost |
| Structure: headings, TOC entries, list and table counts vs source | structure kept or improved |
| Direction: per element `dir`, mixed Arabic/Latin lines | RTL/LTR correct |
| Visual: Chromium screenshots before/after, **side by side for your review** | quality is judged by you, not by a number |
| Invariants test (section 5) | reader features keep working |
| Unknown-element test: every unclassified source node appears as `unknown` | no silent loss |
| Rollback test: switch to the old converter gives byte-identical output to today | safe return |
| Performance and memory on the largest corpus book, on the CI runner | no regressions (user-device numbers are yours to measure) |

**Corpus needed.** I can generate synthetic files for each format (small, controlled), but real books show real problems. Please supply, if you can, at least one real file per format, with RTL and LTR examples (a footnote-heavy EPUB, a DOCX with tables/footnotes, a poem-heavy book, a MOBI/AZW3, a manga CBZ). Without them I will say clearly that results are on synthetic files only. The 26 Arabic pages from Phase 2 join the PDF/scan part.

## 7. Decisions I need from you
1. **Existing library books:** improve only new imports, or also a render-time pass over stored HTML (risk: highlights and read position anchors), or offer "re-import from the original" when the file is available?
2. **EPUB CSS:** keep the publisher's CSS (scoped so it cannot break the app's themes and dark mode), or keep structure only and apply the app style? The brief says keep CSS; confirm scoping is acceptable.
3. **HTML/HTM:** leave untouched (recommended), or add an optional reading style?
4. **Corpus:** will you provide real files, or accept synthetic ones for the first checkpoint?
5. **Order of work** (proposal below) and whether Android may keep layout in JS when native is not measurably better.

## 8. Proposed sub-phases (one approval per checkpoint)
- **3.0 Baseline, no behavior change:** corpus, metrics, screenshot gallery of today's output, structural invariants test. Checkpoint 1: you review the baseline and the "now" column.
- **3.1 DIR + Document Core in shadow mode:** adapters emit DIR next to the current HTML; DIR renderer output compared with today's, nothing user-visible. Checkpoint 2.
- **3.2 Text-family formats first** (TXT, Markdown, FB2, then DOCX, EPUB): best quality gain at lowest risk, enabled per format behind a switch, before/after gallery. Checkpoint 3.
- **3.3 MOBI/AZW/PRC post-processing, CBZ metadata, HTML optional style.** Checkpoint 4.
- **3.4 PDF and scanned layout** on the DIR rules and Phase 2 routing. Checkpoint 5.

Each step: CI, candidate builds for both platforms, report with numbers, then stop.

## 9. Limits of this review
Code reading only; no converter executed; no real-book corpus; Rust-versus-JS split is a hypothesis that step 3.0/3.1 measurements must confirm or change.
