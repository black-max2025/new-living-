# Reference baseline

Reference commit for the behaviour: `4f7b72b` (last app-code change `5b2e7fc`; `c42ede4` only changed artifact retention). Published test build: pre-release `waraqa-test-4f7b72b`.

## Automated guards that already exist (kept, not edited)
| Area | Script |
| --- | --- |
| OCR reading core, Waraqa vs official output, bidi, Paddle routing and fallback | `test-pp-core.mjs`, `waraqa-tests/bidi.test.mjs`, `test-waraqa-integration.mjs` |
| Android page path (module worker, ORT Web) | `test-waraqa-web.js`, `test-pp-web.js`, `test-pp-web-model.js`, `test-ocr-prep.js` |
| Scanned PDF to HTML without Paddle, offline | `test-waraqa-convert.js`, `test-pdf-scan.js`, `test-windows-integration-ui.js`, `test-waraqa-windows.mjs` |
| PDF tools, library, bookmarks, collections, reader modes, skins, language, i18n keys | `test-pdf-tools.js`, `test-library-android.js`, `test-bookmarks-hub.js`, `test-collection.js`, `test-reader-modes.js`, `test-skins.js`, `test-language.js`, `test-i18n-keys.js` |
| TTS, translation, Android bridges | `test-tts-dock.js`, `test-tts-prep.mjs`, `test-ftsearch.js`, `test-android-audio.js`, `test-android-translate.js`, `test-android-pdf-translate.js` |
| Windows phases | `test-windows-phase1.js`, `-phase2.js`, `-phase3.js` |

The branch CI (`.github/workflows/waraqa-ci.yml`) runs the OCR, converter and Windows reading-path guards on every push. The others are run by their own workflows.

## OCR reference pages
- In the repository: 9 synthetic pages in `scripts/ocr-eval/pages/raw` with ground truth in `scripts/ocr-eval/pages/gt`, and 5 official Rust outputs in `scripts/waraqa-tests/fixtures/rust-v1-*.json` (FP16, ONNX Runtime 1.31).
- **Not in the repository: the 26 pages the owner tested.** They have to be added (as images with the text read today) before phase 2 compares anything. Until then no claim about them is made.

## Known limits of the current PDF to HTML path (the reason for phase 3)
Only PDF.js text items are used; two columns at most; rotated text dropped; pages with 15 or more characters are never read by OCR, so text inside images of such pages is lost; images, figures, tables, captions, footnotes, links and coordinates are not kept; the OCR path flattens tables to `a | b` and drops short or numeric blocks.

## Stored data that must survive every phase
IndexedDB `livingideas-library` v1 (`kv`, `files`), `li-pdf-ocr`, `li-tr`, `li-pdftr`, `li-neural`, `li-ft`; localStorage keys listed in `01-inventory.md`; the `.lilib` backup (zip with `library.json`); converted books stored as `format:'epub'` with `orig`.
