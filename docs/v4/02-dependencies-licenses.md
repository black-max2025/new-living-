# Dependencies and licences

## Added by phase 1
| Component | Licence | Shipped in |
| --- | --- | --- |
| ONNX Runtime 1.31.1 (`onnxruntime-android` AAR from Maven Central; `onnxruntime-win-x64` zip from the official GitHub release, SHA-256 checked against the digest GitHub publishes) | MIT | APK, installer |
| Rust crates (direct): `serde_json`, `libloading` (ISC), `napi`, `napi-derive`, `napi-build` (MIT), `jni` (MIT/Apache-2.0) | MIT, Apache-2.0, ISC | libraries |
| Rust crates (transitive, from `cargo metadata`): all MIT, Apache-2.0, ISC, Unlicense-or-MIT, or `(MIT OR Apache-2.0) AND Unicode-3.0` (`unicode-ident`) | permissive | libraries |
| Kotlin Gradle plugin 1.9.24 | Apache-2.0 | build only |
No GPL, AGPL or LGPL component. `rust/Cargo.lock` pins every crate version.

## Added by phase 4 and 5
| Component | Licence | Shipped in |
| --- | --- | --- |
| Rust crate `unicode-normalization` 0.1 (+ transitive `tinyvec`, `tinyvec_macros`) for NFD folding of Latin text in `li-search` | MIT OR Apache-2.0 (tinyvec: Zlib OR Apache-2.0 OR MIT) | libraries |
Phase 5 adds no dependency: hashing uses WebCrypto (renderer) and Node `crypto` (Windows main process); `li-storage` only decides.

## Added in Phase 6 and 7
| Component | Licence | Shipped in |
| --- | --- | --- |
| Rust `ed25519-dalek` 2 (+ `curve25519-dalek`, `curve25519-dalek-derive`, `ed25519`, `signature`, `subtle`, `zeroize`) for verifying signed security-rule updates in `li-security` | BSD-3-Clause (ed25519-dalek, curve25519-dalek, subtle); MIT OR Apache-2.0 (the rest) | libraries |
| Rust `sha2` 0.10 (+ `digest`, `block-buffer`, `crypto-common`, `generic-array`, `typenum`, `cpufeatures`, `cfg-if`) for file fingerprints | MIT OR Apache-2.0 | libraries |
| Rust `base64` 0.22 for the rules envelope | MIT OR Apache-2.0 | libraries |
Phase 6 (`li-background` scheduler) adds only `serde_json`, already in the workspace. `node scripts/sbom.js` regenerates `docs/v4/sbom.json` and fails on any GPL/AGPL/LGPL/MPL/unknown licence.

## Already in the project
Capacitor, JSZip (used under MIT), foliate-js, onnxruntime-web/-node, pngjs, Electron, electron-builder: MIT. pdf.js, Waraqa code and models, PaddleOCR, `@huggingface/transformers`, tesseract.js: Apache-2.0. yaml: ISC. Fonts: OFL. **`@browsermt/bergamot-translator` is MPL-2.0** (file-level copyleft, used unmodified). See `THIRD_PARTY.md`.

## Open points for the owner
- `THIRD_PARTY.md` says the starter books are included "for the owner's personal use": review before any public distribution.
- There is no `LICENSE` or `NOTICE` file at the repository root. Not added: the project licence is yours to choose. The ONNX Runtime and Waraqa licence texts must ship with the app when distributed; the Windows build copies ONNX Runtime's `LICENSE` and `ThirdPartyNotices.txt` next to the DLL.
- Model licences (Waraqa Apache-2.0; Paddle models Apache-2.0; TTS packs) are as listed in `THIRD_PARTY.md` and the pack manifests; nothing changed.
