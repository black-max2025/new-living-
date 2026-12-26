// Pinned Waraqa v1 model artifacts, copied from the official waraqa-rs source (crates/waraqa/src/models.rs, v0.1.1):
// exact byte size and SHA-256. Official origin: https://huggingface.co/ieasybooks-org/waraqa (revision v1). Apache-2.0.
// A file that does not match both values is refused (never loaded).
export const WARAQA_MODELS = {
  lines: { file: 'lines.onnx', hfPath: 'book/lines.onnx', bytes: 4826590, sha256: '6e58ad7b36ebe196f8dfabc26bb5a47e2dde247d8aba0c084149a00ef67af85e' },
  'v1-int8': { file: 'v1-int8.onnx', hfPath: 'models/v1-int8.onnx', bytes: 14430201, sha256: '37acb6288f5d557b0dbf16cbd864baa7aedd6cd10e630fbf8f4f2b5ce5b9f8a6' },
  v1: { file: 'v1.onnx', hfPath: 'models/v1.onnx', bytes: 24262301, sha256: '4b365feb518204c465543c94174d839234c07d3f00444d1ed9b7d963ee3b65d5' },
};
// Default reader: FP16 `v1` (matches the official Rust output on ONNX Runtime 1.22; accuracy first).
// `v1-int8` stays pinned as an opt-in alternative, but its file is not bundled.
export const DEFAULT_VARIANT = 'v1';
