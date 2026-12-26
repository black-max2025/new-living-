# Inventory (read from the code, not from file names)

## Interfaces the UI calls
- **Android, `window.LiNative` (MainActivity.java, `@JavascriptInterface`):** blockMenu, bars, init, voices, speak, speakBatch, ttsCmd, ttsMeta, ttsActive, translate, cancelPending, trStats, trStatsReset, setConc, sleepTimer, sleepLeft, packs, packGet, packDel, audioSession, keepAlive, screenshot, kaStopped, online, setOnline, printHtml, stop, expOpen, expWrite, expPatch, expClose, synthWav.
- **Windows, `window.liDesk` (preload.js to main.js IPC):** `nt:fetch`, `ex:*` (export parts), `exp:*` (file export), `sapi:voices|synth`, `tr:go|install|pairs|cancel`, `ai:ocr:begin|end|status|prep|paddle|page|lines|stop`, `ai:*` (model registry, download, verify), `ntf:schedule|cancel`, `pdf:print`, `pref:get|set`, `app:awake|audio`, `cat:fetch`, `win:fs`, `open-url`.
- **New, API v1:** `window.LiCore` (`web-src/li-core.js`): Android through the Capacitor plugin `LiCore`, Windows through `liDesk.core`. Calls: info, ortProbe, selfTest, cancel, activeJobs. No application feature uses it yet.
- Page-level globals shared by the scripts: `__PDFGEO`, `__FMT`, `liOcrLines`, `liPP`, `liPrep`, `__liTts`, `__liTr`, `LiFT`, `LiCover`, `LiQuote`, `LiBrand`.

## Storage
| Store | Where | Notes |
| --- | --- | --- |
| `livingideas-library` v1: `kv`, `files` | platform-android.js:30 | books, notes, highlights, bookmarks, collections, progress, stats; blobs |
| `li-pdf-ocr` v1 | :741 | OCR results per PDF |
| `li-tr` v1 (`c`), `li-pdftr` v1 (`c`) | :538, :1066 | translation caches |
| `li-neural` v1 | neural/nt-core.js:34 | voice packs, SHA-256 verified |
| `li-ft` v1 (`c`, `v`, `m`) | ftsearch.js:21 | full-text index |
| localStorage | many | `li-dock`, `li-ai-ocr2`, `li-pl-mini`, `li-tr-bm`, `li-thought`, `li-rtimer`, `li-splash-seen`, `li-saved`, `li-quote`, `li-myq`, `li-hidq`, `li-bgq`, `li-aq`, `li.skin`, `li-pdf-tr:<id>`, `li:<id>:li-tr-target:<id>`, `li-ocrp:<id>` (OCR resume) |
Backup/restore: JSZip, `library.json` plus `.lilib` (platform-android.js ~1634-1659).

## Formats (all imports go through platform-android.js, extension list at :101, duplicates refused by hash)
| Format | Path | Kept as | Rust candidate |
| --- | --- | --- | --- |
| HTML/HTM | decoded by meta charset | html | no |
| EPUB | `epubToHtml` (JSZip) | `format:'epub'` | later: unzip with size limits |
| DOCX | `docxToHtml` (styles, numbering, footnotes, tables, rtl) | epub+`orig` | only after output comparison |
| PDF | as is, or `pdfToHtml` (PDF.js text, OCR when scanned/mixed) | pdf / epub+`orig` | phase 3 layout engine |
| TXT/MD, FB2 | `txtToHtml`, `fb2ToHtml` | epub+`orig` | low priority |
| CBZ | `cbzImport`, images under `id/p/` | epub+`orig` | unzip |
| MOBI/AZW/AZW3/PRC | foliate `mobi.js`, DRM refused | epub+`orig` | no (mature library) |
| Images and scans | `imagesToHtml` with OCR | epub+`orig` | image preparation |
| Audio MP3/M4A/M4B/AAC/OGG/Opus/WAV/FLAC | stored and played | audio | no |

## OCR and languages
`pp-core.mjs` (identical copy in `windows/`), `pp-web.js` (Android, ORT Web), `waraqa/` (JS port, ORT Web 1.22 or onnxruntime-node), `windows/ocr-worker.mjs`, `pp-ocr-server.mjs`, `ai-registry.mjs`. Routing today: Waraqa reads Arabic; Latin pages and Latin lines inside Arabic pages go to Paddle; Paddle Arabic only after Waraqa fails, with a notice; a Latin page is never sent to Waraqa. The interface has six languages (ar, en, fr, es, it, id) in `i18n.js` and `i18n-x.js`. Paddle Latin packs cover en, fr, es, it, id; Tesseract with ara/eng/fra/spa/ita/ind data is the last resort on Android.

## Audio, translation, native services (unchanged by V4 phases 0 and 1)
Neural TTS `web-src/neural/nt-*.js` (Kitten TTS 2 Pico INT4 en/fr/es/it, Pico-Voca Arabic with CATT, ArboTTS Nano id, optional Omar/Nina voices; own G2P, no espeak), Android `Speaker.java` (system TextToSpeech), Windows SAPI in `main.js`. Translation: ML Kit (Android), Bergamot/Marian/Hy-MT3 and llama.cpp (Windows). Services: ReaderAudioService, AudioSessionService, KeepAliveService, printing, export, notifications, Electron main/preload, `li-runner.c` CPU limiter.

## Stays JS or native / may move to Rust later
Stays: whole UI, library and storage access, formats from mature libraries, TTS and translation inference, system services. May move (each after a measured, identical-output test): Waraqa reading (phase 2), PDF layout (phase 3), search index (4), hashing/zip safety/downloads (5), job queue and resource limits (6).
