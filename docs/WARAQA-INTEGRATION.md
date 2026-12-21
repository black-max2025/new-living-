# Waraqa Arabic OCR (branch `feature/waraqa-arabic-ocr`)

**Routing.** Arabic pages: Waraqa reads them from line detection to the final text. Latin languages: Paddle, unchanged.
Paddle Arabic is used for Arabic only when Waraqa fails (model missing or damaged, runtime error); the person then sees a notice
(`li-ocr-notice` event -> toast in all six UI languages) and a failed Waraqa is not retried for every page. A custom Arabic recognizer
added by the person keeps priority (Waraqa off). Lines Waraqa reads as mostly Latin letters are re-read with the Paddle Latin recognizer (same rule as before).

**What is ported (web-src/waraqa/).** A step-for-step JavaScript port of the official `waraqa-rs` v0.1.1 pipeline: gray conversion and contrast
normalisation, DBNet line detection (`lines.onnx`) with the same post-processing, reading order, line crops, width-sorted batching, CTC decoding,
auto-orientation probe, and BiDi reordering (Unicode Bidi_Class table generated from the `unicode-bidi` crate). The two ONNX calls are injected, so the same files run in
Node (Windows, `onnxruntime-node`) and in a browser (Android, ONNX Runtime Web WASM inside a module worker, with an in-page fallback if the WebView has no module workers).
Reader settings (alphabet, line height, max width, stride) are read from the model file itself. Model files are refused unless size and SHA-256 equal the official pins (`waraqa-models.mjs`).
No ONNX Runtime upgrade and no native dependency was added; the app keeps ONNX Runtime Web 1.22.0.

**Why JavaScript and not the Rust crate.** The crate refuses any ONNX Runtime older than 1.31 at load time, needs a native build for Windows x64 and Android ARM64
(JNI + `libonnxruntime.so` 1.31) and cannot run in the WebView. The models themselves load and run on 1.22.

**Verification against the official implementation** (official `waraqa` CLI built from source, ONNX Runtime 1.31, nine synthetic pages, 97 lines, boxes + order + visual + logical text):
- JS port on `onnxruntime-node` 1.31: identical on all 97 lines (confidence differs by < 1e-7).
- JS port, FP16 model, `onnxruntime-node` 1.22: identical.
- JS port, INT8 model, ONNX Runtime 1.22 (native and WASM): identical on 6 of 9 pages; the other 3 differ in a few lines (INT8 kernels changed between 1.22 and 1.31).
  The tashkeel page also gets one different box edge on WASM (float convolution differences). This is a runtime effect, not a port difference.
- Not measured: speed and memory on a Redmi 8 or an i5-2400, behaviour without AVX2, `onnxruntime-node` version shipped in the Windows build (CI prints it).

**Default model: FP16 `v1.onnx` (24.3 MB), chosen by the owner for Arabic accuracy.** `v1-int8` stays pinned in `waraqa-models.mjs` as an opt-in (`variant: 'v1-int8'`), but its file is no longer bundled.
One-page check (classical_clean, 11 lines, ORT 1.22 native, 1 thread, server CPU - not a device): peak memory 391 MB (INT8) vs 463 MB (FP16), +72 MB; time 1.74 s vs 2.33 s, +34%. Phone numbers are unmeasured.
The test fixtures are now the official Rust FP16 output (`rust-v1-*.json`).

Tests: `node scripts/test-waraqa-integration.mjs` (add `WARAQA_ORT=node` for the Windows runtime), `node scripts/waraqa-tests/bidi.test.mjs`, `node scripts/test-pp-core.mjs`,
`node scripts/test-waraqa-web.js` (Chromium, worker path). CI: `.github/workflows/waraqa-ci.yml`.

## Readiness: Waraqa and Paddle are separate (PDF to HTML conversion)
- Waraqa ships inside the app, so an Arabic book converts with nothing downloaded (Android and Windows).
- Paddle is downloaded only when a page needs it (Latin page, Latin lines inside an Arabic page, or a Waraqa failure), after the person says yes.
  Without it, Latin lines inside an Arabic page keep Waraqa's text; a page that cannot be read otherwise is offered to Tesseract.
- The progress line shows the engine that read the last page.
- Tests: `scripts/test-waraqa-convert.js` (scanned PDF to HTML in Chromium, all outside requests blocked), `scripts/test-waraqa-windows.mjs` (Windows reader path).
