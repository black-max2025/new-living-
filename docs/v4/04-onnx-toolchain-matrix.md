# ONNX Runtime and Rust toolchain matrix

| | Windows 10 x64 | Android |
| --- | --- | --- |
| Existing engines (OCR Paddle, Waraqa JS port, TTS, translation) | `onnxruntime-node` 1.21.0 (Node processes) | ONNX Runtime Web 1.22.0 in the WebView. **Not upgraded.** |
| Rust Waraqa (phase 2) | ONNX Runtime 1.31.1 `onnxruntime.dll`, loaded by full path **inside `li-ocr-sidecar.exe`**, a separate process | ONNX Runtime 1.31.1 from the official AAR (`libonnxruntime.so`), loaded by the Rust library inside the app |
| Rust bridge | Node-API module `li_core.node` (no ONNX Runtime in it) + sidecar over stdin/stdout JSON lines (protocol 1, paths not Base64, 64 KB request limit, ends with the parent) | Kotlin `LiCoreNative` (JNI) + Capacitor plugin `LiCore` |
| Minimum OS | Windows 10 | **Android 7.0, API 24** (the ONNX Runtime AAR declares API 24 since 1.21) |
| ABIs | x64 | all four ABIs of the official AAR (arm64-v8a, armeabi-v7a, x86, x86_64) are built and checked in the APK |
| CPU | no AVX2 assumed, no `target-cpu=native` | no GPU, ARM NEON baseline of the targets |

- Rust toolchain: `rust/rust-toolchain.toml` pins **1.99.1**, the version the official `waraqa-rs` v0.1.1 pins (`rust-version = 1.99`). `rust/Cargo.lock` is committed and CI builds with `--locked`. No `--ignore-rust-version`. (The local checks of this phase ran on rustc 1.97; the CI runs on 1.99.1.)
- `waraqa-rs` v0.1.1 uses `ort = =2.0.0-rc.15` with `load-dynamic` and `api-31`: it refuses a runtime older than 1.31. The phase 1 probe asks the loaded library for API level 31, so an incompatible runtime is found before any OCR work.
- Two ONNX Runtimes never share a process: ORT Web is WASM in the WebView, `onnxruntime-node` 1.21 lives in Node processes of the app, 1.31 lives in the sidecar (Windows) or in the Rust library (Android, where nothing else loads a native ONNX Runtime).
- Downloads happen in Actions only (official Maven Central AAR through Gradle; official GitHub release zip with SHA-256 check).

## Compatibility gate before any native OCR (phase 2)
1. `waraqa-rs` built with the official toolchain. 2. Same approved model files (size and SHA-256 as pinned). 3. The reference pages give the same text, reading order and coordinates as the current JS path and as the official fixtures. 4. Windows x64 passes. 5. Android passes on the emulator and then on the Redmi 8 (ARM64). Speed and memory on the Redmi 8 and the i5-2400 are measured on those devices only; CI numbers are not used for that claim.
