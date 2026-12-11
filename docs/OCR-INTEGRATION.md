# Arabic OCR recognizer integration (built-in medyas/arabic_PP-OCRv6_small_rec)

**Where it sits in the chain** (nothing else was changed): page image -> text detection (PP-OCRv5 mobile det) -> line boxes/ordering -> **line recognizer** -> RTL order fix -> text.
Only the Arabic line recognizer is replaced. Detection, line splitting, column order, skew correction and RTL handling are untouched.

**Files**
- Model (ONNX, converted with paddle2onnx from the published Paddle export, no retraining): `web-src/ocr-models/medyas-ar-rec.onnx` + `.yml`, licence `LICENSE-Apache-2.0.txt`, `NOTICE.txt` (hash, size, origin).
- Windows: `windows/ai-registry.mjs` (`bundledArabic()`, `ppSpec` -> new recognizer first, complete older spec in `spec.fallback`). The build copies `web-src` to `windows/app`, so the file ships as a real file next to the app (asar is off, the native runtime can open it).
- Android / page reader: `web-src/pp-web.js` (`loadLocal`, `SPEC_NEW`, `curSpec`). The model is a local app file; nothing is downloaded for it.
- Shared: `web-src/pp-core.mjs` = `windows/pp-core.mjs` (identical, checked by the build): `spec.fallback` -> if the first recognizer cannot be loaded or run, the page is read again with the older one and the first is not tried again until restart.

**Fallback (automatic)**: model file missing / damaged / unreadable (Windows: file check, Android: size + character list check) -> older v5 Arabic recognizer. Older recognizer files are still downloaded with the OCR bundle as before. Tesseract stays the last engine, as before.

**Roll back**: delete `web-src/ocr-models/medyas-ar-rec.onnx` (the app then uses the older recognizer by itself, no code change), or check out commit `aeabe72` (the state right before the integration; a tag could not be pushed, so the commit id is the marker).

**Measured effect**: see `docs/ocr-eval/` (integrated-*.md).
