# Living Ideas — progress manifest (Final Completion: Parts A, B, C)

Updated after each milestone. Remote: aviiros/new-living- `main`. Legacy repo is never pushed.

## Part A — audiobook background playback: DONE in code (commit 19c0b77)
- Done: duplicate Windows player entry removed; next/previous media actions (Android MediaSession); Windows keeps playing when the window is closed (hide to tray, tray Play/Pause); powerSaveBlocker while audio plays; queue next/prev handled in the library.
- Not done / not verified: no real Android device or packaged Windows app was available — background playback, lock-screen controls and Bluetooth buttons are NOT verified on a device. Native Media3 was not adopted (audiobooks live in IndexedDB; duplicating them for ExoPlayer was judged riskier). Audio focus handling left as in the existing code.

## Part B — Living Ideas Collection (100 classics)
- Source of truth: `web-src/catalog/classics-100.json`, verbatim from the supplied file (not edited). 100 records; 44 direct URLs, 56 official download pages only. `download_verified` is false for all records: downloads were NOT tested.
- Integrated: offline catalog view (`#clsv`), featured picks, search, filters (region, edition language, subject, period, download type), generated covers, details with rights/source, direct download with progress into the existing library (`api.fetchCatalog`, host allowlist; Windows IPC `cat:fetch`), page-only records open the official page. No auto-download.
- Tests run (Chromium, stubbed network): scripts/test-collection.js.

## Remaining
- Push, CI result, APK build (build-apk.yml), Windows Setup + Portable candidate build from the same final commit, final report.

## Builds
- Android APK: not built yet for the final commit.
- Windows Setup/Portable: not built yet for the final commit.


## Luminous 3D Fluent visual transformation
- Base commit: c105075. One focused visual commit follows (hash in the final report).
- Files: web-src/ds.css (8 themes as tokens + material/depth/3D/motion/brand CSS), web-src/library.html (skins, migration, motion wiring, preview, tilt, G.A. placements), web-src/brand.js (NEW vector G.A. monogram), web-src/covergen.js (optional publisher mark, off by default), web-src/quotestudio.js (signature), web-src/player.html + pdfviewer.html (bright tokens, depth), fonts Alexandria + Manrope (OFL, licences included), scripts/test-luminous.js (NEW) and updated skin/motion/home tests.
- Done: Pearl Orange default (always bright), 8 distinct themes, 3D covers, motion modes with real differences, settings preview, G.A. in splash/home/sidebar/about/Cover Studio/Quote Studio, optional exports.
- Not verified: real-device (Redmi 8) performance, packaged Windows app.


## Complete Visual & Reading Experience Correction
- Done: discreet G.A.; Living Ideas Studio entry (Settings) + manual cover editing; redesigned Settings; theme picker with a full mini-app sample; stronger motion modes; Arabic/English More menu anchored beside its button (measured, RTL-aware, flips/clamps); reader controls follow the theme (dock.js); reader page layout: single page / two-page spread (hidden under 640px) / continuous scroll; direction-aware page-turn effect per motion mode; fit width / fit page / zoom / go-to-page / chapter navigation; audio panel shows current paragraph + progress (same TTS engine).
- Tests: scripts/test-polish.js, scripts/test-reader-modes.js (Chromium only).
- Known limits: reflowed HTML pages are NOT original PDF page numbers (no source-page mapping is stored by the converter); no rotation in the HTML reader (not meaningful for reflowable text); no real-device checks; global alignment audit only covered Settings/Studio/menus.


## Motion + page turning (this milestone)
- Root cause of motion not working: a blanket `@media(prefers-reduced-motion)` rule in library.html disabled every animation/transition whenever the OS (Android "remove animations", Windows animations off) asked for it, whatever mode the user picked; curMotion() also defaulted to reduced.
- Root cause of no page turning: the reader only faded/slid the new content; the outgoing page never moved. Now a two-phase 3D turn (single page) and a paper leaf over the gutter (two-page).
- Builds: build-apk.yml and build-windows-candidate.yml both run on push and upload to the same release preview-<sha7> (versioned names).
- Tests: scripts/test-motion-e2e.js (real library + real reader frame), scripts/test-reader-modes.js.
- Language consistency: empty-library Arabic leak (drop hint hardcoded; also 'finished/new' pills and the Arabic percent sign) fixed through T(); 78 missing UI keys added to fr/it/es/id; tests scripts/test-i18n-keys.js + scripts/test-language.js (empty library, all six languages, rendered).


## Neural TTS integration (new direction, 2026-12-07)
- DONE: Supertonic path stopped (report/files kept). Standalone bench APK fa53762 was run by the user on Redmi 8 (results zip received, not analysed further per new direction).
- DONE: model facts verified in CI (docs/NEURAL-TTS-FINDINGS.md): Kitten Pico int4 + per-language voices, Pico-Voca + CATT, Arbo Nano.
- FOUND: fr/es/it Kitten needs espeak-ng (GPL) phonemes -> own G2P required; Arbo MCU .bin not downloadable -> Nano; Arbo Nano = 1 voice, no timing.
- TODO: provider layer + settings UI (6 languages), model manager (consent, SHA-256, offline), ORT-web WASM runner, JS G2P (en, es, it, fr, id), Arabic frontend + CATT, word sync from durations, builds, release.

## Neural voices — implementation state (2026-12-08)
- DONE: independent JS pronunciation (en lexicon+BART port, fr/es/it/id rules, Arabic front end port), engines (Kitten Pico INT4, Pico-Voca+CATT-EO, ArboTTS Nano/Omar/Nina) on onnxruntime-web, pack download manager (IndexedDB, SHA-256, cancel/retry/delete, in-use guard), playback queue + audio-clock highlight (`nt-play.js`), reader integration in `dock.js` (off by default, explicit fallback to browser voice), 6-language UI strings, ORT copied for Windows too, GitHub CORS header in the Windows app.
- CI proof: `neural-e2e.yml` (real Chromium, real model files, ASR word error rate, playback test, reader-dock flow per language). Release: `release-public.yml`.
- NOT DONE / NOT VERIFIED: de/pt/ru/hi Kitten models (no front end); real phone / real PC speed; packaged Electron playback; Android screen-off neural reading; Omar/Nina download on Android (native HTTP path, GitHub release files have no CORS header).

## Neural voices — fix round (2026-12-09), NOT tested (testing was stopped by the owner)
- Voice choice: one list of every installed voice per book language (all engines), saved globally per language (`li-nv2`), default when missing; the click on the list no longer clears the choice (bug).
- Indonesian / GitHub release files: Windows main process downloads them (`nt:fetch`), phone uses native HTTP; no cache header on fetches; Arbo vocab shipped in the app.
- Arabic "empty audio": text with nothing speakable is skipped, Persian/presentation letters folded, real errors shown (no silent browser switch).
- PDF reader now uses the same neural engines (utterance queue `NT.speaker`); HTML/EPUB/converted books use `dock.js`.
- Save book as audio: `neural/nt-export.js` (AAC→M4A, WAV fallback), Windows save dialog + system speech as audio data (PowerShell), Android document picker + phone speech engine (`MainActivity.java`).
- Speed: engines stay loaded, warm-up sentence, short first piece.

## Testing prerelease (2026-12-09)
Compressed export (AAC 48 kbps M4A, Ogg/Opus fallback, WAV only by choice) + prerelease test-v3.27.0-c203404 built from c20340454c7c. Not runtime-tested.

## OCR recognizer integration + Android WebView fixes (2026-12-11) — see docs/OCR-INTEGRATION.md
- Built-in Arabic OCR recognizer (medyas/arabic_PP-OCRv6_small_rec as ONNX, Apache-2.0) is tried first on Windows (windows/ai-registry.mjs) and in the page reader (web-src/pp-web.js); the older v5 Arabic recognizer is the automatic fallback (pp-core `spec.fallback`). Rollback: delete web-src/ocr-models/medyas-ar-rec.onnx or check out aeabe72.
- Measured only on CI servers (Linux and Windows server CPU with the app's real code; Chromium for the Android code path) with generated test pages: docs/ocr-eval/integrated-*.md. NOT measured: real scans, a real Windows PC, Redmi 8, Android WebView with SIMD.
- Neural voice: real run-time WebAssembly SIMD check (NT.simd) with a clear message and fallback to the system voice; PDF viewer on WebView older than Chrome 85: pdf.js 3.11.174 legacy build (esbuild-lowered + polyfills) chosen by really trying the syntax.
