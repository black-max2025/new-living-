# Living Ideas v4 — master closing report (branch `feature/waraqa-arabic-ocr`)

> **Correction (later commit):** this report said neural voices were not available in the isolated PDF reader and left one Android instrumented test failing. Both are superseded by `17-regression-fix-report.md` (neural voices restored through a validated broker in PDF and book frames; the Android test hardened; dependency/LGPL findings fixed).


Scope: PDF.js upgrade and PDF frame isolation, PDF→HTML conversion fixes, Security & Privacy page, Aprensec rules pipeline, audits. Nothing here is a claim of complete protection:
the app is **not** an antivirus; it compares SHA-256 fingerprints of imported files with local rules and isolates what it can.
Environment of every test below: **desktop Chromium (Playwright) and the real Rust engine `li-doc`**, plus the CI jobs. **No real device (Redmi 8, i5-2400, any phone) was used.**

## A. Security & Privacy page
- Location: Settings → "Security & Privacy" (new section/row in the existing Settings sheet; `web-src/li-secui.js`, row in `library.html`). Same visual classes as the other settings sheets.
- Real data only: engine status and rules version/source from `LiSec.status()` (Rust core), quarantine from `LiQuar`, counters/log/settings from `LiSecState` (`platform/platform-android.js`).
  States shown: Ready, Scanning, Scan is turned off, Attention required, Engine unavailable, Updates not configured/Update disabled. "Protected" is never shown.
- Settings that really work and persist (own localStorage keys `li-secset-v1`, `li-secstat-v1`, `li-seclog-v1`, outside the library DB and `.lilib`): *scan files when importing*, *turn off rules updates*, *check once a month* (opt-in, default off).
  Not offered because the engine cannot do them: pause/resume/stop and resource limits (the scan is one short in-memory hash+header check at import), background scan, defer-while-reading (nothing is scanned while reading/listening/OCR by construction).
  The page cannot switch off the engine's boundary checks or touch trust keys.
- Rules update: version/date/last attempt shown; button only when a trusted key and rules URL are configured (**not configured in this build**, so no button and the page says so); the app never contacts Aprensec.
- Quarantine: name, date, reason, fingerprint type, status, details (full SHA-256); restore = confirmation → **re-scan** (`LiQuar.recheck`) → if it still matches, a second explicit confirmation → import; cancel keeps the file untouched; per-file permanent delete with confirmation; no bulk delete, no automatic deletion.
- Local event log (200 entries max, deletable, no book content, only file names ≤60 chars), privacy text.
- 6 languages (AR/EN/FR/ES/IT/ID) through the existing system (`T()` + `__I18X`, 94 English keys appended once to `i18n-x.js`, numbers as `#` per `xl()`); hashes/numbers in `dir=ltr` `<bdi>`.
- Tests (`scripts/test-security-ui.js`, all pass on Chromium at 360 px width): row exists; honest status; engine values; import of an EICAR-matching file → quarantine, counters and log; details; restore cancel / re-scan / second approval; scan-off counted as "not scanned"; settings survive a page reload; log deletion; each of 6 languages switched **while the page is open** (title, direction, no English text left, no overflow/overlap).
- Unfinished / not verified: no RTL/LTR check on a real device; page not run in packaged Electron/WebView (shares the code path with the library page).

## B. PDF
- pdf.js **3.11.174 → 6.5.438** (legacy build bundled by `scripts/vendor-pdfjs.sh` with esbuild to classic scripts, Chrome 70 syntax). Fixed: CVE-2024-4367 (font `eval`; 3.11 was only protected by `isEvalSupported:false`, now fixed upstream **and** still disabled) and CVE-2026-16633 range (affects 5.6.83; not present in 6.5). `enableScripting` is not enabled; CSP forbids `eval`.
- Isolation (Android and Windows share this code): the reader is an opaque-origin sandboxed frame (`allow-scripts …`, no `allow-same-origin`), CSP `default-src 'none'`, worker via `data:`, fonts as data URLs. `window.parent` inside the frame is a small facade; real parent access throws `SecurityError`.
  Parent-side broker: capability string per open (only the newest honoured), `event.source` check, rising request id (replay rejected), rate limit, allowlist `res | file | doc | ocr | blank | packs`, filename/kind validation, size caps, ImageBitmap-only OCR input; a message-type gate drops everything else from the frame.
- Privileges removed from the frame: app origin, `liDesk`, real `LiNative`/`LiSecBridge`, app IndexedDB/localStorage, network (connect-src `data: blob:`), `eval`.
- **Still broader than needed (documented):** (1) `convert.js` (PDF→HTML import) still runs pdf.js in the app origin (not isolated); (2) the reader frame keeps `allow-popups/allow-forms/allow-modals/allow-downloads` (links/save); a popup opened by it stays sandboxed; (3) **neural TTS is not available inside the isolated PDF reader** (system voices work) — a functional regression I could not avoid without exposing the native bridge.
- Tests: `scripts/test-pdf-isolation.js` (production path, Chromium, stubbed native bridge): opaque origin; real parent/top/storage/liDesk unreachable; app IndexedDB, app-origin fetch, external fetch, `eval`/`Function`, top navigation all blocked; from inside the frame: unknown/prototype ops, bad `res` kinds, `../`, bad `doc` ops, fake bitmaps, replayed/huge ids, forged cap — all rejected; forged message from the main window with the leaked cap denied; rendering, text layer, find, selection still work. `test-app-frames.js` updated (frame can no longer fetch app files). Windows packaged-app smoke extended (`windows/main.js`: pdf worker/fonts reachable, opaque sandbox frame cannot reach `parent.document`/`liDesk`) — **runs only in CI**.
- Not tested: real Android WebView API 24/34 for the PDF reader (instrumented WebView tests are skipped on API<30), packaged-Electron end-to-end PDF reading, OCR/translation inside the reader other than through stubs, WebView engines older than ~Chrome 80 with pdf.js 6 (support unverified).

### Answers to the four questions
1. pdf.js 6.5.438 (was 3.11.174); fixes above.
2. On Chromium: yes, opaque origin and broker as tested. On Android WebView / packaged Windows: same code and sandbox attribute, **not verified there except the CI smoke (Windows) and emulator runs**.
3. Yes: the three items above.
4. See table E.

## C. Aprensec rules pipeline
- `scripts/sec-build-rules.js` rewritten for the Aprensec SHA-256 list: tolerant column detection, strict 64-hex validation, dedupe, counts original/valid/duplicate/rejected, refuses to run without an owner-supplied `--source-note`, writes `<out>.report.json` (source, URL, note, dates, source SHA-256, sizes), archives a verbatim copy, produces a **full replaceable** pack (withdrawn hashes disappear), keeps the built-in baseline.
- **Not done:** the Aprensec feed could not be downloaded from this environment (network allow-list), so no real pack was built; record counts of the real list, last-update date and pack size are therefore **unknown**. The CC0 statement was **not verified by me** — the owner must verify it and record it with `--source-note`. The source's "two-source confirmation" claim is the source's, not audited here.
- Signing: Ed25519, owner's private key only (`scripts/sec-sign-rules.js gen` on the owner's machine). Verified with **test keys only** (`scripts/test-sec-build.js`, real Rust engine): wrong key, tampered payload, expired and older-version packs refused; valid pack accepted; known hash detected; unknown hash not flagged; hash removed in the next full pack is no longer flagged; EICAR baseline survives.
- Production update readiness: **waiting for the owner** (public key pinned in `security-keys.json`, hosted envelope URL, downloaded CSV).

## D. Privacy
- Scanning is local (hash + header of the file already in memory; `LiCore` op `sec_scan`). No upload, no hash lookup, no telemetry in code. `scripts/test-network-silence.js`: start, HTML import, open, Security page, language switch → 7 requests, all to the app's own origin.
- Network connections in the product: only the optional rules-pack download (not configured) and the existing optional language-pack downloads; none is needed to read, listen, OCR or translate with installed packs.
- Updates disabled/offline: books still open; imports are scanned against current rules; failure never blocks anything (`not-scanned` ≠ safe, no match ≠ safe).
- Stored security data: the three localStorage keys above (plain text, **not encrypted**), quarantine files (Android `files/quarantine/`, excluded from backup; Windows app data), rules state in the native core. No Keystore/DPAPI encryption was added; I claim no encryption of this data.

## E. Tests
| Result | Items |
|---|---|
| Passed on real device | none |
| Passed on emulator | CI instrumented tests of the previous green run (`17aec09`); **this commit's CI run is pending** |
| Passed locally (Chromium/Rust, unit/integration) | test-pdf-quality, test-pdf-geo, test-pdf-convert, test-pdf-isolation, test-security-ui, test-sec-build, test-network-silence, test-security, test-app-frames, test-native-isolation, test-p8-legacy, test-library-android, test-original-functions, test-reader-modes, test-android-translate, test-pdf-scan, test-android-pdf-translate, `cargo test -p li-layout` |
| Failed (pre-existing) | `test-pdf-tools.js` "listen panel" (also fails on the baseline) |
| Not tested | real devices, API 24/34 WebView PDF reader, packaged Windows PDF end-to-end, 8 formats × 6 languages matrix beyond existing suites, Paddle fallback after a real Waraqa failure (stubbed only), i5-2400/Sandy Bridge run |

## F. Dependencies and risks
- Root `npm audit --omit=dev`: 0 vulnerabilities. `windows/` lockfile audit: 3 high — `sharp` (via `@huggingface/transformers`, libvips advisories) and `tar` (node-tar advisories); neither is exercised on untrusted archives by the app code path I know of, **not fixed** (fix needs a breaking `@huggingface/transformers` upgrade).
- Licences (`scripts/sbom.js`): **open decision remains**: LGPL-3.0 libvips inside the Windows `sharp` binaries (pulled by `@huggingface/transformers`); MPL-2.0 Bergamot (approved); Google ML Kit terms (not reviewed). pdf.js is Apache-2.0, esbuild MIT.
- Scans that could not run: OSV (blocked), `cargo audit/deny` (toolchain download blocked), Android Gradle dependency scan.

## G. Readiness verdicts
- Code completeness: PDF isolation, conversion fixes, Security page, rules pipeline implemented; items in B ("still broader") and the unverified Aprensec data remain.
- Security UI completeness: complete for what the engine does; no pause/limits by design.
- Isolation readiness: good on Chromium; **not proven** on WebView/packaged Electron until CI/device results.
- Rules-update readiness: tooling ready and tested with test keys; **production not ready** (owner key, hosting, real feed).
- Real-device readiness: **none tested**.
- Production release: **not ready** — external requirements: rules signing key + `rulesUrl`, Aprensec CSV download and licence check, Android release keystore secret, Windows code-signing certificate, real-device tests, decision on the LGPL libvips item.

## H. PDF→HTML conversion — answers
1. **Why a page with invalid Arabic counted as valid:** `convert.js` judged only length (`chars >= 15`). Now `LiPdfQuality` judges validity (garbage code points, swapped letter pairs against the word list, stray marks, unknown-word ratio) and classes pages valid / corrupt / partial / none.
2. **Why 7 pages of 100:** the OCR job was started for the subset list and its progress/label used `list.length` as the total, so only the OCR subset was ever shown. Progress now shows the document total, the OCR subset and original page numbers; results are merged by original page number.
3. **Letter-order disturbance:** *proven*: (a) mark-only items (shadda/fatha drawn as separate items) were sorted/spaced as words → detached marks — fixed in `pdfgeo.js` and `li-layout/pdf.rs` (`attachMarks`), tested in JS and Rust; (b) the length rule let corrupt pages skip OCR — fixed. *Unproven*: that the swapped pairs (اجلزء، إىل، يف) come from the PDF's own text map/ligature ToUnicode — consistent with the screenshots, **the original PDF was not available**; `scripts/pdf-text-dump.js` lets the owner prove it on the real file. Pages that really are in this state are now detected (swap check) and sent to OCR, or, without OCR, repaired only where the dictionary confirms a unique fix.
4. Files: `web-src/convert.js`, `web-src/pdf-quality.js` (new), `web-src/pdfgeo.js`, `rust/crates/li-layout/src/pdf.rs`, `scripts/prepare-www.js`.
5. Tests: `test-pdf-quality` (16 checks), `test-pdf-geo` (split words, marks, mixed AR/digits/Latin, Latin unchanged, no reversal, two-column order), `cargo test -p li-layout`, `test-pdf-convert` (100-page PDF: 93 native + 7 image-only → classes 100/93/7, exactly 7 OCR calls, progress shows 100 and original numbers, results in order at their positions; fully scanned PDF; corrupt-text page and partial-text page routed to OCR; Waraqa-failure fallback output; same name + same page count different content not reused; Latin unchanged; no-OCR case still raises the error instead of dropping pages).
6. Mixed PDFs: **synthetic only** (`scripts/gen-pdf-fixtures.py`, no user files). OCR engine is a stub: routing and merging are proven, recognition quality and the fallback *notice text* are not.
7. Non-regression: Latin PDF and the earlier PDF/translate/reader suites pass; EPUB path untouched and covered by the existing suites listed in E (no separate EPUB conversion test added).
8. Not verified: the real user PDFs, real Waraqa/Paddle output on them, OCR resume across an app restart (cache key now includes content fingerprint, page list and engine settings but resume was not exercised end to end), real-device behaviour.
