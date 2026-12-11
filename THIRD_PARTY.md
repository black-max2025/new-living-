# Third-party components
- Capacitor (core, android, app, browser, filesystem, local-notifications, share) — MIT
- JSZip — MIT or GPLv3 (used under MIT)
- pdf.js (pdfjs-dist 3.11.174) — Apache-2.0 (license file in web-src/pdfjs/)
- Amiri font — SIL Open Font License 1.1
- IBM Plex Sans Arabic (subset, UI font) — SIL Open Font License 1.1 (web-src/fonts/OFL-IBMPlexSansArabic.txt)
- EB Garamond font — SIL Open Font License 1.1
Living Ideas logo and starter-book texts belong to their respective owners; the starter books are included for the owner's personal use.
- foliate-js (mobi.js, fflate bundle) — MIT, © John Factotum — MOBI/AZW3 parsing (web-src/lib/, license in FOLIATE-LICENSE.txt)
- Arabic text recognizer for OCR: medyas/arabic_PP-OCRv6_small_rec (PaddleOCR / PP-OCRv6 small), converted to ONNX with paddle2onnx — Apache-2.0 (web-src/ocr-models/: LICENSE-Apache-2.0.txt, NOTICE.txt with origin, size and SHA-256)
- PaddleOCR detection and older recognizers (PP-OCRv5/v6 ONNX from the PaddlePaddle organisation on Hugging Face; downloaded by the app when the OCR bundle is installed, not shipped inside the app) — Apache-2.0
- ONNX Runtime (onnxruntime-web, onnxruntime-node) — MIT
- pdf.js legacy build (pdfjs-dist 3.11.174 /legacy, lowered to older JavaScript syntax with esbuild, plus small polyfills in scripts/pdfjs-old-polyfills.js) — Apache-2.0 (esbuild, MIT, is a build tool only and is not shipped) — used only on Android System WebView older than Chrome 85 (web-src/pdfjs/legacy/)
- Build/test tools, not shipped: paddlepaddle, paddle2onnx (Apache-2.0), rapidfuzz (MIT), ffmpeg (used only to decode test audio in CI)
