# License report — TTS Bench (standalone technical test)

Status: information gathered from the upstream packages; this is not legal advice. Review before any distribution inside a product.

| Component | Where it comes from | License | What it requires |
|---|---|---|---|
| Supertonic 3 model weights (INT8 files: duration_predictor, text_encoder, vector_estimator, vocoder, voice.bin, unicode_indexer.bin, tts.json) | Downloaded by the user at run time, NOT inside the APK | BigScience OpenRAIL-M (Aug 18, 2022) | Commercial use and redistribution are allowed. The license text must accompany any redistribution, and its use restrictions must be passed on in the terms of use. Prohibited uses include presenting machine-generated speech as human without disclosure, impersonating a person, and giving medical advice. |
| Supertonic sample code (LICENSE file in the model archive) | Model archive | MIT | Covers sample code only, not the weights. |
| Sherpa-ONNX 2.0.3 (libsherpa-onnx-jni.so, Kotlin API Tts.kt) | Official release v2.0.3 Android tarball (SHA-256 2a30b222…1df0) | Apache-2.0 | Keep license and notices; state changes. |
| ONNX Runtime (libonnxruntime.so) | Shipped inside the same Sherpa-ONNX tarball | MIT | Keep copyright and license notice. |
| Apache Commons Compress 1.26.2 | Maven Central (used to unpack the model archive) | Apache-2.0 | Keep license and notices. |
| Test sentences (Texts.kt) | Written for this test | Project-owned | None. |

Notes
- Libraries shipped in the APK: arm64-v8a and armeabi-v7a only (libonnxruntime.so, libsherpa-onnx-jni.so).
- Transitive native/runtime dependencies inside the Sherpa-ONNX build (for example espeak-ng, kaldi-native-fbank, ICU or similar, if compiled in) were not individually audited here; the upstream tarball README should be checked before any product use.
- Nothing here approves the engine for Living Ideas. Adoption would need the OpenRAIL-M use restrictions to appear in the app terms and the license text to ship with the voice pack.
