# Living Ideas V4: Rust Core (phase 0 and phase 1)

Branch `feature/waraqa-arabic-ocr`. `main` and the published releases are untouched. Nothing here moves an application function to Rust yet.

| File | Content |
| --- | --- |
| `00-reference-baseline.md` | Current behaviour kept as the reference, tests that guard it, what is not in the repository |
| `01-inventory.md` | Functions, files, call interfaces, storage, formats, what stays and what may move |
| `02-dependencies-licenses.md` | Direct and transitive licences, Rust crates, native libraries |
| `03-dir-v1.md` | Document Intermediate Representation v1 (language neutral) |
| `04-onnx-toolchain-matrix.md` | ONNX Runtime and Rust toolchain per platform, compatibility gate |
| `05-phase1-status.md` | What phase 1 built, what each CI step proves and what it does not |

Rules that hold for every phase: six interface languages (ar, en, fr, es, it, id) and both OCR engines stay (Waraqa for Arabic, Paddle for Latin scripts and as the announced fallback for Arabic); no ONNX Runtime Web upgrade (1.22.0); TTS and translation inference stay where they are; storage names, keys and the `.lilib` format do not change.
