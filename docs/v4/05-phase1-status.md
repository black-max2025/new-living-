# Phase 1: what was built and what each check proves

Built: Rust workspace `rust/` (six module crates, `li-core` API v1, `li-node` Node-API bridge, `li-android` JNI bridge, `li-ocr-sidecar`), Kotlin `LiCoreNative` + Capacitor plugin `LiCore`, Electron IPC `licore:*`, `window.LiCore`, `minSdkVersion 24`, ONNX Runtime 1.31.1 on both platforms. Application functions moved to Rust: **none**. The only callable functions are `info`, `ortProbe`, `selfTest`, `cancel`, `activeJobs`.

Separate levels, as asked:
| Level | Android | Windows |
| --- | --- | --- |
| Build | Gradle APK for 4 ABIs; `aapt` shows minSdk 24 | Node module, sidecar, installer |
| Libraries load | emulator API 24 test: `libli_android.so` and `libonnxruntime.so` load, ONNX Runtime reports 1.31.x with API 31 | sidecar loads `onnxruntime.dll` 1.31.1 by full path and reports API 31 |
| Runtime | progress events, cancel, job table empty afterwards, errors become Java exceptions | same, plus protocol errors answered without crashing |
| Integration in the app | emulator API 34: page to Capacitor to Kotlin to Rust and back | packaged app started with `LI_CORE_SMOKE`: page to preload to main to Rust and back |
| Performance on target devices | **not measured** (Redmi 8) | **not measured** (i5-2400, no AVX2) |

Local checks done before CI (Linux x64, rustc 1.97): unit tests, clippy, Node module, sidecar protocol, JNI with `-Xcheck:jni` including a throwing listener.

Known limits: 32-bit and x86 ABIs are built and packaged but only x86_64 is executed in CI; the ARM libraries are built, not run, until a device test. The Windows installer now expects `windows/native/rust/` (made by `node scripts/build-rust.mjs windows`).

## CI result (run 51195388356, commit `1443afc`, all jobs green)
- **Rust, Windows runner:** `cargo clippy -D warnings` and `cargo test --locked` on the pinned toolchain; ONNX Runtime 1.31.1 zip SHA-256 `5869e26b...ab4b2c` matched the digest GitHub publishes.
- **Windows integration:** packaged app run with `LI_CORE_SMOKE`: `info` (api 1, windows-x86_64), sidecar probe `1.31.1`, API 31 available, progress events, cancel, 0 jobs left, `"ok":true`.
- **Android build:** `sdkVersion 24`; native-code `arm64-v8a armeabi-v7a x86 x86_64`; `libli_android.so` and `libonnxruntime.so` present in all four; AAR 1.31.1 SHA-256 `d4d50660...467b49` (from Maven Central through Gradle).
- **Android emulator API 24 (Android 7.0):** 4 tests started; library load, ONNX Runtime 1.31 probe, progress/cancel pass; the page-to-Rust test is skipped on purpose (old WebView).
- **Android emulator API 34:** all 4 tests pass, including page to Rust and back inside the app.
- Existing verify job (OCR, converter, Waraqa tests) passed unchanged.
- Not proven: speed or memory on a Redmi 8 or an i5-2400; ARM libraries were built and packaged but not executed; the installer and APK are unsigned test builds (3-day artifacts `li-core-windows-installer`, `li-core-debug-apk`).
