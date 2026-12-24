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
| PDF | In shared JS `pdfgeo.js` (not Rust — see §4): N-column detection from an x-projection profile, RTL column order, table detection (aligned multi-cell rows → `div.li-tbl`). Old geometry kept as `pageLinesV1` behind `li-doc-pdf='js'`. Phase 2 OCR routing untouched. |

## 2. Before / after (synthetic fixtures, same harness; reference in `docs/v4/phase3/baseline` vs `docs/v4/phase3/after`)

| Format | Baseline defect | After |
|---|---|---|
| EPUB | D1 internal links broken 4/4; D2 no TOC; D3 CSS dropped; D5 fixed layout flattened; D6 hostile content kept; D7 64 MB entry accepted | broken links 0, TOC from nav/NCX (4 entries), scoped publisher CSS kept, fixed-layout pages kept, hostile fixture: no script/iframe/object/form/remote loads, 64 MB expanding entry rejected (`zip-limits`) |
| HTML | D8 script runs in reader frame | `scriptsRanInFrame=false` in Reading Mode; stored file byte-identical; app's own template untouched |
| Markdown | D9/D10 raw text / front matter | headings, tables, lists, images as structure; front-matter title/author; 2 chapters; hostile inline HTML neutralized |
| TXT | D11 one chapter, only `#` headings | chapters 1→2/3 (5 on multilang), lists, quotes; all 10/10 phrases kept |
| DOCX | D12/D13 nested table, endnote, text box, colors/fonts/sizes lost | phrases 31→34 (34→37), nested table, endnotes chapter, text boxes, run formatting kept (allowlisted) |
| FB2 | D15 annotation/notes/tables/links lost | phrases 16→18, tables, notes + links, annotation |
| CBZ | D17 manga RTL ignored | ComicInfo read (title/author/lang/RTL meta); order unchanged. Reader has no paged comic mode yet, so no visible RTL effect |
| PDF | D18 3-column Arabic order wrong; D21 tables flat | 3-column RTL `orderOk` false→true; table detected (`table` 0→1). pdf1col/2col/mixlang/mixed unchanged |
| MOBI/AZW3-family, scanned PDF | work | unchanged (no regression) |

Run results: 0 non-deterministic fixtures; `compare-baseline` lists 26 intended differences, none a loss (every phrase count equal or higher; the only lower count, `p` 25→24 on pdf3colar, is paragraphs merged correctly per column).

## 3. Tests

Run locally and kept: Rust `li-document` 10 unit tests, clippy `-D warnings` clean on li-document/li-core/li-node/li-android; `test-pdf-scan`, `test-library-android`, `test-reader-modes`, `test-ftsearch`, `test-bookmarks-hub` pass. `test-waraqa-convert` fails locally in the same way with and without these changes (environment, not caused by Phase 3). Existing stored books are never converted; existing stored files stay byte-identical; no storage schema, localStorage key, ID or `.lilib` change.

Added for CI (single consolidated cycle): `phase3-baseline.yml` now runs `cargo test -p li-document`, builds `li-doc`, runs the harness in native mode and compares with `docs/v4/phase3/after`; `DocumentInstrumentedTest` (JNI sanitize/markdown + 1/4/16 MB text round trip, timings logged) runs in the existing API 24 and API 34 emulator steps of `waraqa-ci`.

## 4. Not done / limits (stated plainly)

- No full DIR objects or round-trip serializer in Rust: the core emits chapter HTML/TOC/report, not DIR v1 structs. DIR v1 extensions are specified (doc 03) but not implemented as types.
- PDF layout lives in shared JS (`pdfgeo.js`), not Rust: the geometry is pure arithmetic over PDF.js items and already shared by Windows and Android; moving it adds a text-JSON hop with no demonstrated benefit. Digital-PDF figures and footnote linking are not addressed; rotated margin stamps are still intentionally dropped; headers/footers filter only on documents ≥4 pages (existing rule).
- The Capacitor JSON bridge limit for very large chapters and API 24 behavior is **unproven**; the JNI path is measured in CI, the Capacitor hop is not. WebView `shouldInterceptRequest` cannot read POST bodies, so a chunked binary channel was rejected.
- DOCX headers/footers are not rendered (page furniture, by design); CBZ manga paging, AZW3, P/U samples, real-device performance, and the 26 Arabic pages remain open.
- Stray pre-releases `waraqa-test-edfd2ae`, `waraqa-test-4f98119` still exist, awaiting your decision.

## 4b. Android gate: BLOCKED (tests did not start)

Android instrumented tests (API 24, API 34, JNI `DocumentInstrumentedTest`, large-text round trips) have **not run**: no pass and no fail is claimed. In Branch CI run 51658698567 the API 24 emulator step stopped before any test: the emulator printed `FATAL | Not enough space to create userdata partition. Available: 3193.42 MB ... need 7372.80 MB`, so `emulator-5554` never existed and adb waited on it until timeout. The API 34 step, APK artifact and test-pre-release upload were skipped as a consequence. The preceding steps (APK build, minSdk 24 in the APK and every ABI library, Waraqa content check, KVM) passed. The cause is runner disk space during the job, not app code; whether the added Rust crates made the margin smaller is plausible but not measured. A disk-freeing step was added to the workflow only (no app change) and still has to prove itself in the next cycle. **Phase 3 is not complete until Android passes.**

Separate infrastructure issue: GitHub's artifact storage quota is full (`phase3-baseline` upload failed after all its checks passed). No artifacts, releases or pre-releases were deleted.

**Update (run 51661846401, cancelled by me after the API 34 step hung):** with the disk step, the **API 24 emulator booted and the instrumented tests passed** (including `DocumentInstrumentedTest`; JNI text round trips on Android 7.0 x86_64 emulator: 0.52M chars 87 ms, 2.1M chars 150 ms, 8.4M chars 424 ms; emulator numbers, not a phone; the Capacitor bridge hop is still not measured). The API 34 step then failed to start its emulator for the same disk reason, only 42 MB short (7331 of 7373 MB), so API 34 is still BLOCKED. A second disk-freeing step before API 34 was added (workflow only).

## 5. Candidate builds

Windows build passed in run 51658698567; the Android candidate is blocked as above. Produced by the CI cycle (`[publish]` mechanism, test pre-release only). No official release, no merge, no change to Stable/Pre-release.
