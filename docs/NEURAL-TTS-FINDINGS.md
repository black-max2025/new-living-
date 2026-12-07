# Neural TTS — verified facts (from the models' own files, read in CI on 2026-12-07)

Source of every line: `scripts/model-inspect.py` run by `.github/workflows/model-inspect.yml` (downloads the official files, prints sizes, SHA-256, ONNX tensors, licenses). Nothing here was run on a phone or on the i5-2400.

## Kitten TTS 2 Pico (KittenML/kitten-tts-2-pico, repo revision a5632dea…)
- Apache-2.0 (models, voice packs, bundled G2P files). 24 kHz. 8 languages; we need en, fr, es, it.
- The declared size matches INT4: `kitten_tts_2_pico_<lang>_int4.onnx` ≈ 3.97 MB (INT8 ≈ 7.95 MB). Per language also `voices_<lang>.npz` ≈ 2.09 MB (4 voices) and `vocab.json` (1.3 KB). English also needs `g2p/cmu_misaki_us.json` (3.4 MB) and `g2p/g2p_bart_en_us/` (3.0 MB). So the real download for French/Spanish/Italian ≈ 6.1 MB each, English ≈ 12.5 MB.
- ONNX tensors: in `input_ids` int64 [1,tokens], `style` f32 [1,256], `speed` f32 [1]; out `waveform` f32, `durations` int64 [tokens]. INT4 graph uses opset 21 (needs onnxruntime ≥ 1.20).
- `durations` per token is a REAL timing source: samples per frame = len(wave) / sum(durations). Word timing can be derived from phoneme tokens (to be verified in a browser run).
- Voices: en Eleanor(f) Edith(f) Otis(m) Frank(m); fr Amelie(f) Lea(f) Theo(m) Baptiste(m); es Sofia(f) Elena(f) Pablo(m) Mateo(m); it Francesca(f) Alessandro(m) Giorgio(m) Davide(m). Style vector = pack[min(len(tokens)-1, rows-1)].
- **BLOCKER for fr/es/it:** the input is IPA phonemes. For every language except English the model was trained on **espeak-ng** output (official frontend: `misaki EspeakG2P`). espeak-ng is GPL-3.0. Per the project rule (no unsuitable licenses) it is NOT shipped. A clean replacement is an own rule-based G2P for fr/es/it that writes the same IPA symbols; its accuracy must be measured (CI may use espeak only as a reference to compare, never shipped).
- English G2P is clean: misaki lexicon + 1-layer BART (d_model 128) for unknown words + `tts_norm` text normalisation (Python, to be ported to JS).

## Pico-Voca Arabic (oddadmix/pico-voca-arabic, rev d181fe1a…)
- Apache-2.0. 563k parameters, ONNX 5.5 MB, 24 kHz, Modern Standard Arabic only (not dialects).
- Tensors: in tokens, stress (int64 [1,N]), voice int64, speed, pitch_shift, pitch_range; out audio, durations. Voices 0–7: a000 f, am6 m, nf2 f, nm2 m, sf1 f, sm3 m, pf4 f, pm2 m (assistant/news/story/promo). Max 500 phonemes or 32 s per call.
- Frontend is Python: numbers → MSA words, then **CATT diacritizer** (neural), then rule-based phonemizer (49 symbols). CATT-EO int8 ONNX exists (TigreGotico/catt-diacritizer, 21.6 MB, Apache-2.0, ~4.3% DER on its test set). So Arabic needs ≈ 27 MB and a JS port of the diacritizer tokenizer + phonemizer. Already-diacritized text can skip CATT.
- Phones carry a word index and the model returns durations → real word timing is possible.

## ArboTTS (ARBO-TEAM/arboTTS, MIT repo)
- The 1.55 MB MCU `.bin` (C99, for ESP32) has **no downloadable release asset** (release v2.5.0 has none), so it cannot be used. Fallback allowed by the brief: Nano ONNX `arbo_paradee_8m.onnx` 9,037,971 bytes (≈ 8.62 MiB) + `vocab.json`, v2.4.0, 24 kHz, onnxruntime-web WASM in the official demo, G2P in plain JS (MIT demo repo; the demo repo itself shows no license file — must be confirmed before copying code).
- Nano tensors: in `input_ids`, `speed`; out `waveform` only. **One voice, no durations**: sentence-level highlighting only. The demo's "7 personas" are DSP (pitch/formant) tricks, not real voices, so they are not offered.
- Real extra voices: separate VITS models Omar (male, int8 19,329,002 bytes) and Nina (female, int8 19,329,003 bytes), optional packs, never auto-downloaded.

## Not used
- SanoTTS, espeak-ng (GPL). Supertonic path stopped; old report and files kept.
