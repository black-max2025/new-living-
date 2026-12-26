# Phase 2 report: official waraqa-rs inside the app

Branch `feature/waraqa-arabic-ocr`, candidate commit `fee890d`, CI run 51274671176 (all jobs green). Test pre-release: `waraqa-test-fee890d`.

## What was built
- `li-ocr` uses the official crate `waraqa =0.1.1` (Apache-2.0, `default-features = false`, no download code). Nothing of its pipeline is re-implemented. `lines.onnx` and `v1.onnx` (FP16, 24,262,301 B) are verified by size and SHA-256 (`models::verify`) before loading. ONNX Runtime Native 1.31.1 is loaded by explicit path.
- Windows: `li-ocr-sidecar` is a separate process spawned by `pp-ocr-server.mjs`; images go through a temporary file (deleted after the page); ORT 1.31.1 never meets `onnxruntime-node` 1.21 (they ran side by side in one CI job).
- Android: Kotlin `LiCorePlugin` (`waraqaPage`, `waraqaLoad`, `waraqaClose`) over JNI; models are copied once from the APK assets to app storage; the reader is released after 30 s idle. minSdk 24.
- Routing is unchanged: Waraqa for Arabic, Paddle for Latin, Paddle Arabic fallback with the existing notice. The JavaScript path stays as the temporary rollback: automatic on any native failure (remembered per session), or forced with `LI_WARAQA_IMPL=js` / file `waraqa-impl-js` in the cache folder (Windows) and `localStorage['li-waraqa-impl']='js'` (Android). Results carry `impl: native|js`.

## Accuracy
- Native output equals the five official Rust reference outputs exactly (text, order, boxes): Rust test on Windows (ORT 1.31.1 DLL) and on the Android emulators API 24 and API 34 (x86_64).
- On the 9 test pages native text is identical to the JavaScript port on both Linux (local) and the Windows runner: 9/9. Mean CER vs ground truth is 11.91% for both (table 52.63%, tashkeel 30.31%, mixed_english 19.88% are inherent to these pages and equal in both readers; the other six are 0.00-1.83%).
- The 26 Arabic pages have not been supplied yet: nothing is claimed about them. Put them in `scripts/ocr-eval/pages26/` (+ `gt/`) and the same comparison runs on them.

## Performance and memory (CI machines, NOT user devices)
| platform | ms/page (read) | peak memory |
|---|---|---|
| Windows x64 runner, sidecar, 2 threads | 481 to 1119 (JS port 560 to 1635) | 212 MB sidecar (JS reader process 574 MB) |
| Android API 24 emulator x86_64, 2 threads | 477 to 1128 | 251 MB |
| Android API 34 emulator x86_64, 2 threads | 722 to 2299 | 442 MB |
Native was faster than the JS port on 6 of 9 pages on Windows and used much less memory. Packaged Windows app, through its own OCR worker: `impl: native`, 11/11 expected lines, 2.9 s including sidecar start.

## Compatibility
- Windows x64: build, load, run and packaged-app integration proven on a GitHub runner. The i5-2400 (no AVX2) is not tested: the Rust/ORT binaries use no `target-cpu=native`; ORT 1.31 dispatches by CPU at run time, but this must be confirmed on the machine.
- Android API 24 to 34: native Waraqa runs and matches the official output (x86_64 emulators).
- ARM64: the APK contains all four ABIs. A best-effort step ran an arm64-only APK on an API 34 x86_64 emulator with ARM translation: the process reported `os.arch=aarch64`, `primaryCpuAbi=arm64-v8a`, the libraries loaded, and the page was read (11 lines, 99 s because of translation; speed means nothing). This shows the ARM64 binaries execute; it is **not real hardware**. Redmi 8 results (speed, memory, thermal) are still to be measured by the user.

## Honest limits and deviations
- Android: Capacitor 6 has no binary channel and cleartext loopback is disabled, so one lossless PNG per page travels as base64 (cap 16 MB, one page at a time). This deviates from "no Base64 for large images"; the cost is a transient copy per page.
- The official crate needs Rust 1.99.1; it was built only in CI (local dev used 1.97 with `--ignore-rust-version`, never shipped).
- Two earlier, incomplete test pre-releases exist from failed intermediate cycles: `waraqa-test-edfd2ae`, `waraqa-test-4f98119` (Windows files only). Not deleted, awaiting the owner's decision.
