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

## 4. Final status: Done / Partial / Untested

**All results come from synthetic (S) fixtures and CI emulators/runners. No Redmi 8 and no Intel i5-2400 were ever tested; no real device and no real book (P/U) was used; the 26 Arabic pages were never supplied. Synthetic fixtures do not prove real-book quality.**

### Done
| Item | What and evidence |
|---|---|
| Shared Rust core, EPUB/TXT/MD/HTML-sanitize | Windows (napi) and Android (JNI) call the same `li-document`; CI green on Windows, Android API 24 and API 34 (commit `a0e2c38`, run 51767994590 plus earlier gate 51665189677). |
| DIR objects | `dir.rs`: typed DIR v1 model (elements with ids/order, runs, list/table/cell, chapters, toc, css, assets, `x-<format>`). **Rendered directly from the DIR:** EPUB, Markdown, TXT, HTML-sanitize. **Through a DIR pass (adapter HTML → DIR → HTML, adopted only if text is equal and a second pass is stable, otherwise the adapter HTML is kept):** DOCX, FB2, CBZ, PDF, and now MOBI and PRC (the existing Foliate output feeds the pass; Foliate stays the converter). Local harness: `mobi6-en`, `mobi6-ar`, `prc6-en` report `js+dir`. Embedded pictures (data: URLs) are replaced by short placeholders before the page goes to the core and restored afterwards (checked: PDF figure image intact, no placeholder left). |
| PDF layout in the Rust core | `li-layout/src/pdf.rs`; JS geometry is only rollback (`li-doc-pdf='js'`) and automatic fallback. Seven PDF fixtures: metrics identical to the previous result. |
| DOCX headers/footers | Per section, first-page variant honoured, collapsed repeats; fixtures +2 phrases each. |
| CBZ manga direction and paging | One page at a time, RTL from ComicInfo; arrows/tap/swipe; `scripts/test-comic-reader.js` 15 checks in Chromium. |
| PDF figures, no silent loss | Raster pictures cropped in reading order. **New:** vector drawings (painted shapes >= 6 pt, >= 6 of them, >= 5% of the page, outside raster boxes) become figures too; a vector region on a page where the layout found a table is treated as table rules and skipped (text kept). A figure that cannot be extracted (48 MB extraction budget, render/encode failure, more than 39 regions on a page) is replaced by **one reference image of the whole page** (max side 700 px, own 24 MB budget); if even that is refused a visible line `[Page N: figure not extracted]` stays in the book. Local tests: normal budget → figures; budget forced to 1 byte → page references on `pdftblfn` and `pdfmixed`; new vector fixture → chart extracted, ruled-table page not duplicated. |
| Security (HTML/EPUB) | Hostile fixtures re-run: no script/handler/`javascript:`/iframe/object/embed/form/remote resource in converted output; 64 MB zip entry refused; `html-hostile` stored file byte-identical. |
| Capacitor large-chapter limit | See below. |

### Capacitor bridge: measurements and limit
Measured on the API 34 emulator only (runs 51760340959 and 51765295724; text only, no Base64): a 1 MB chapter took 4.7-12 s, 4 MB 5.2-14 s, 16 MB 17.9-22 s (same size varied 2-3x between runs); 32 MB ran the Java heap out of memory (192 MB growth limit), surfaced as a JS rejection. The JNI hop alone took 0.56/1.2/2.5 s for 1/4/16 MB. **The Capacitor hop was not measured on API 24** (its WebView cannot run the app page; the test is skipped there, same rule as the existing JS→Rust test).
**Limit implemented (`web-src/li-core.js`):** a core request above **256,000 characters** is refused (`doc-too-large`) before it reaches the bridge and the caller uses its own JS converter (EPUB, TXT, MD and the DIR pass all have one), so reading speed is that of the previous converters. Small requests (PDF page layout, chapters) still use the core. Exception: the reading-mode HTML sanitizer, because refusing it would mean showing unsanitized HTML; it keeps only a 12M-character memory cap and above that shows a notice instead of the file. Windows is unaffected (IPC, not Capacitor). Consequence to state plainly: on Android a typical whole-book EPUB (above 256K characters) is converted by the JS converter, not the Rust one. The limit value is conservative; the new instrumented test (`CapacitorTransportInstrumentedTest`, API 30+) times 4K-200K requests, 50 small calls and the refusal of a 300K request; its numbers are in section 4c.

### Partial
- PDF vector graphics: heuristic (painted shapes only; line-art made only of thin strokes, shaded gradients and clipped drawings can be missed; a page with both a table and a chart skips the chart region). Missed content is not guaranteed to get a reference.
- DOCX: no per-page header repetition; even/odd headers not distinguished.
- CBZ: no two-page spread, no zoom; only tested in Chromium.
- Large Android books use the JS converters (limit above), so the Rust path on Android is exercised for small inputs and PDF layout.
- MOBI/PRC DIR pass exists, but image-heavy or very large MOBI pages go through the same size limit (JS adapter HTML is kept).

### Untested
- **AZW3/KF8**: no fixture and no real file; classified untested. The `azw6-en` fixture is a MOBI6 container (`.azw`); it is not routed through the DIR. Not all formats use the DIR directly: the table above says which do.
- Real devices (Redmi 8, i5-2400), real books, real scans, the 26 Arabic pages; real-device performance and memory.
- Capacitor hop on API 24.
- Stray pre-releases `waraqa-test-edfd2ae`, `waraqa-test-4f98119` remain; nothing was deleted.


### 4c. Capacitor hop under the limit (API 34 emulator, CI run 51822894742, commit 261efc9; API 24 skipped by design)
Median of 3 calls through WebView JS → Capacitor → JNI → Rust → back, text only, after one warm-up call: 16K chars 88 ms, 64K 293 ms, 128K 124 ms, 200K 155 ms (first sizes noisier: the very first measured call took 6.2 s even after a warm-up call, so first-use latency on a cold emulator is real and unexplained; later calls were 26-40 ms for 4K chars). 50 consecutive 4K-char calls took 1.67 s (about 33 ms each). A 300K-char request was refused in 9 ms (`doc-too-large`). Memory after the run: native heap 22 MB, Java heap 7 MB of 192 MB. Emulator numbers only; no real device.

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
