# Phase 3 — Universal formats: final report (3.0 – 3.4)

Branch `feature/waraqa-arabic-ocr` (PR #1 open, not merged; `main` untouched). Synthetic (S) fixtures only: no P (public licensed) or U (user) samples, no AZW3 fixture, and the 26 Arabic pages were never supplied. Nothing here says anything about real-book quality or speed on a Redmi 8 / i5-2400.

## 1. What was built

| Area | Result |
|---|---|
| Shared Rust core | `li-document` (one crate, used by Windows via napi `li-node` and Android via JNI `li-android`): `epub_render`, `html_sanitize`, `md_render`, `txt_render`, `info`. Only **text JSON** crosses the bridge; images/binaries stay in JS (`li-img:<path>` tokens). |
| Adapters, not rewrites | Existing readers (JSZip, DOMParser, foliate, PDF.js) are kept; JS adapters feed the core. Old converters remain as rollback. |
| Switches | One per format: `localStorage li-doc-<fmt>='js'` (or `window.__liDocOff.<fmt>`) returns to the old converter (`epub`, `txt`, `md`, `pdf`). `li-sec-zip='off'` disables the zip guard, `li-sec-html='off'` disables HTML Reading Mode. Native failure falls back to the old converter with a console warning. `window.__liLastImpl` shows which path ran (not stored in book objects). |
| Security | Zip guard (entries 12000; text ≤16 MB; other ≤64 MB; total ≤400 MB; ratio ≤250 for entries >1 MB), also for CBZ. Own token-level HTML sanitizer on html5ever (allowlist; scripts, handlers, `javascript:`, `data:text/html`, iframe/object/embed, forms, remote resources, active SVG removed and reported). Own CSS filter/scoper (property allowlist, no `@import`/`url()`/`var()`/viewport units/fixed positioning, per-document scope). HTML Reading Mode is non-destructive: stored HTML is byte-identical, a sanitized copy is rendered. |
| Licenses | MIT/Apache-2.0/Unicode/Unlicense only. `ammonia` was dropped because it pulls `cssparser` (MPL-2.0); no MPL/GPL dependency added. |
| PDF | In the shared Rust core (`li-layout`, see §4); JS `pdfgeo.js` only as rollback/fallback: N-column detection from an x-projection profile, RTL column order, table detection (aligned multi-cell rows → `div.li-tbl`). Old geometry kept as `pageLinesV1` behind `li-doc-pdf='js'`. Phase 2 OCR routing untouched. |

## 2. Before / after (synthetic fixtures, same harness; reference in `docs/v4/phase3/baseline` vs `docs/v4/phase3/after`)

| Format | Baseline defect | After |
|---|---|---|
| EPUB | D1 internal links broken 4/4; D2 no TOC; D3 CSS dropped; D5 fixed layout flattened; D6 hostile content kept; D7 64 MB entry accepted | broken links 0, TOC from nav/NCX (4 entries), scoped publisher CSS kept, fixed-layout pages kept, hostile fixture: no script/iframe/object/form/remote loads, 64 MB expanding entry rejected (`zip-limits`) |
| HTML | D8 script runs in reader frame | `scriptsRanInFrame=false` in Reading Mode; stored file byte-identical; app's own template untouched |
| Markdown | D9/D10 raw text / front matter | headings, tables, lists, images as structure; front-matter title/author; 2 chapters; hostile inline HTML neutralized |
| TXT | D11 one chapter, only `#` headings | chapters 1→2/3 (5 on multilang), lists, quotes; all 10/10 phrases kept |
| DOCX | D12/D13 nested table, endnote, text box, colors/fonts/sizes lost | phrases 31→34 (34→37), nested table, endnotes chapter, text boxes, run formatting kept (allowlisted) |
| FB2 | D15 annotation/notes/tables/links lost | phrases 16→18, tables, notes + links, annotation |
| CBZ | D17 manga RTL ignored | ComicInfo read (title/author/lang/RTL meta); order unchanged. Reader now pages comics right-to-left (§4) |
| PDF | D18 3-column Arabic order wrong; D21 tables flat | 3-column RTL `orderOk` false→true; table detected (`table` 0→1). pdf1col/2col/mixlang/mixed unchanged |
| MOBI/AZW3-family, scanned PDF | work | unchanged (no regression) |

Run results: 0 non-deterministic fixtures; `compare-baseline` lists 26 intended differences, none a loss (every phrase count equal or higher; the only lower count, `p` 25→24 on pdf3colar, is paragraphs merged correctly per column).

## 3. Tests

Run locally and kept: Rust `li-document` 10 unit tests, clippy `-D warnings` clean on li-document/li-core/li-node/li-android; `test-pdf-scan`, `test-library-android`, `test-reader-modes`, `test-ftsearch`, `test-bookmarks-hub` pass. `test-waraqa-convert` fails locally in the same way with and without these changes (environment, not caused by Phase 3). Existing stored books are never converted; existing stored files stay byte-identical; no storage schema, localStorage key, ID or `.lilib` change.

Added for CI (single consolidated cycle): `phase3-baseline.yml` now runs `cargo test -p li-document`, builds `li-doc`, runs the harness in native mode and compares with `docs/v4/phase3/after`; `DocumentInstrumentedTest` (JNI sanitize/markdown + 1/4/16 MB text round trip, timings logged) runs in the existing API 24 and API 34 emulator steps of `waraqa-ci`.

## 4. Gap closure (review of 2026-12-24) and remaining limits

| # | Gap | Status | Evidence / limit |
|---|---|---|---|
| 1 | Universal DIR objects | Done | `li-document/src/dir.rs`: real DIR v1 model (typed elements with ids/order, runs, list/table/cell info, chapters, toc, css, assets, `x-<format>`). EPUB, Markdown, TXT and HTML-sanitize render **from the DIR**; DOCX/FB2/CBZ/PDF (JS adapters) pass their page through op `dir_from_html`, adopted only if the check (text equal + stable round trip) passes, otherwise the adapter's own HTML is kept. 4 DIR unit tests (round trip stable and text-preserving, typed elements, raw `<style>`, JSON). Limit: MOBI/AZW3 are not routed through the DIR. Stored HTML hashes changed for all converted formats (re-rendered from DIR); text, chapters, tables, images, phrases are equal. |
| 2 | PDF layout in the shared Rust core | Done | `li-layout/src/pdf.rs` (lines, N-column, RTL order, tables, paragraphs/headings/lists, body stats, figure placement); ops `pdf_lines/pdf_stats/pdf_paras/pdf_blocks` reached from Windows (napi) and Android (JNI) through the same `li-document` dispatcher. 5 Rust tests. The JS geometry stays only as rollback (`li-doc-pdf='js'`) and automatic fallback if the core fails. Result on the seven PDF fixtures: identical metrics to the previous JS result. |
| 3 | DOCX headers/footers | Done | Header/footer parts read per section (first-page variant honoured), emitted once per section as `<header|footer class="docx-hf">`; identical repeats collapsed; PAGE/NUMPAGES fields dropped. Fixtures `qxdocx{en,ar,mixed}HDR/FTR` phrases now found (+2 each; 34→36, 37→39). Limit: no per-page repetition, even/odd headers not distinguished. |
| 4 | PDF figures | Done (raster only) | Raster images (and image-heavy regions) are cropped from a 2x page render, placed in reading order as `<figure class="li-fig">` (JPEG q0.78, max side 1100 px, 48 MB budget, <=40 per page, min 40 pt / 1.2% of page). `pdftblfn` img 0→1; `pdfmixed` img 0→2 (a scanned page image and a page image; both kept). Limits: vector charts/drawings that are not images are not extracted; figures over the budget are dropped and counted, not silently. |
| 5 | CBZ manga direction and paging | Done | Reader pager in `web-src/reader.js`: one page at a time, only the current page shown, direction from ComicInfo (`li-reading-direction`/`dir=rtl`); RTL: left arrow / left tap / swipe right = next; LTR reverse; Home/End; position kept per book. Works for already-stored comics (detected from the body). `scripts/test-comic-reader.js`: 15 checks pass in Chromium. Limit: no two-page spread and no zoom for comics; not tested on a real device. |
| 6 | Capacitor transfer of large chapters | Measured (API 34 only), limit enforced | `CapacitorTransportInstrumentedTest` (package `core`; runs only on API 30+ — the API 24 image's WebView is too old to run the app page, same rule as the existing `javascriptReachesRustAndBack` — so the Capacitor hop is measured on API 34 only; API 24 has only the JNI measurement) drives the real path WebView JS → Capacitor bridge → `LiCorePlugin.docProcess` → JNI → Rust and back with 1/4/16/32 MB text chapters built inside the WebView; logs time, JS heap delta, native/Java heap (`LiWaraqa` tag). Only text JSON crosses; images never go through the bridge; no Base64 of large data. 1 MB and 4 MB are asserted; 16/32 MB are measured and reported as found. **Measured on the API 34 emulator in two CI runs (51760340959, 51765295724; text only; all correct): 1 MB chapter 12.0 s / 4.7 s, 4 MB 5.2 s / 14.0 s, 16 MB 17.9 s / 22.2 s — the emulator is noisy (same size varied 2-3x between runs), so treat these as an order of magnitude. 32 MB failed in the first run with a Java heap OutOfMemory (growth limit 192 MB), reported as a JS rejection, not a crash.** For comparison the JNI hop alone took 0.56/1.2/2.5 s for 1/4/16 MB on the same emulator, so the Capacitor/JSON bridge dominates. Consequence implemented: `LiCore.doc` refuses requests above 12M characters (`doc-too-large`) and the caller uses its JS converter. The bridge hop was **not** measured on API 24 (its WebView cannot run the page; CI skips it), and the numbers are emulator/runner numbers, never real-device numbers. The JS heap delta column read 0 in every row, so it carries no information: JS-side memory is unmeasured. After the guard, the second run rejected 32 MB with `doc-too-large` in 0.6 s. |

Remaining limits, stated plainly:
- AZW3: no AZW3 fixture exists (`azw6-en`, `mobi6-*` cover the MOBI family only); AZW3/KF8 coverage is untested. No real books (P/U samples) and the 26 Arabic pages were never supplied: synthetic fixtures do not prove real-book quality.
- Real-device performance is unmeasured (CI emulator numbers only).
- HTML/EPUB security: hostile fixtures re-run after the changes (`epub-hostile`, `epub-zip-slip-names`, `html-hostile`, `md-hostile-html`): no script/handler/`javascript:`/iframe/object/embed/form/remote resource in converted output; `html-hostile` stored file stays byte-identical and its Reading Mode output contains only a plain `rel="noopener noreferrer"` link; the 64 MB entry is still refused.
- Stray pre-releases `waraqa-test-edfd2ae`, `waraqa-test-4f98119` still exist, awaiting your decision.


## 4b. Android gate: PASSED (CI run 51665189677, commit 6c9759b)

Earlier cycles were blocked by the runner, not by the app: run 51658698567 (emulator `FATAL: Not enough space to create userdata partition`, 3193 of 7373 MB) and run 51661846401 (API 24 passed; API 34 emulator 42 MB short, then cancelled by me). Only the workflow was changed (disk-freeing steps; one YAML slip of mine in run 51664495390 was fixed at once). No app code, release, pre-release or artifact was changed or deleted.

Run 51665189677 (all jobs green): instrumented tests in `com.livingideas.library.core` passed on the **API 24 (Android 7.0) and API 34 x86_64 emulators**, including `DocumentInstrumentedTest` (sanitize/Markdown through JNI, large text round trips). JNI text round trip, emulator timings (not phone numbers):

| chars | API 24 | API 34 |
|---|---|---|
| 0.52 M | 60 ms | 1608 ms |
| 2.1 M | 106 ms | 855 ms |
| 8.4 M | 429 ms | 2209 ms |

The Capacitor JSON-bridge hop for very large chapters is still not measured (JNI only). GitHub's artifact storage quota is a separate infrastructure issue that did not affect these results.

## 5. Candidate builds

Windows and Android candidates were built by run 51665189677 and published by the `[publish]` mechanism to the test pre-release `waraqa-test-6c9759b`. Produced by the CI cycle (`[publish]` mechanism, test pre-release only). No official release, no merge, no change to Stable/Pre-release.
