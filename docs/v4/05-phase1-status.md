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
