// Writes RELEASE-NOTES.md and DEPENDENCY-LICENSES.md for the public release (pack sizes come from the pinned manifest).
const fs = require('fs'), path = require('path'); global.window = global; const R = path.resolve(__dirname, '../..');
require(R + '/web-src/neural/nt-manifest.js'); require(R + '/web-src/neural/nt-core.js');
const defs = NT.packDefs(), M = NT.manifest, ver = require(R + '/windows/package.json').version, sha = (process.env.GITHUB_SHA || '').slice(0, 7);
const mb = b => (b / 1048576).toFixed(2) + ' MB', LN = { en: 'English', fr: 'French', es: 'Spanish', it: 'Italian', ar: 'Arabic', id: 'Indonesian' };
let rows = Object.values(defs).map(d => `| ${LN[d.lang]} | ${d.id} | ${d.engine === 'kitten' ? 'Kitten TTS 2 Pico (INT4)' : d.engine === 'voca' ? 'Pico-Voca + CATT-EO' : d.id === 'arbo-en' || d.id === 'arbo-id' ? 'ArboTTS Nano' : 'ArboTTS ' + d.voice + ' (optional)'} | ${mb(NT.packs.size(d.id))} | ${d.license} |`).join('\n');
fs.writeFileSync('RELEASE-NOTES.md', `# Living Ideas ${ver} — neural voices (optional)

Commit ${sha}. Android APK, Windows Setup and Windows Portable are built from this same commit.

## What is new
- Optional **neural voice** for reading aloud. It is OFF by default; the browser voice stays the default and is never replaced silently.
- Languages with a local neural voice: English, French, Spanish, Italian, Arabic, Indonesian. The voice follows the **book language**, not the interface language.
- Voice packs are downloaded only when you press Download (the size is shown first), checked with SHA-256, stored on the device and work offline afterwards. You can cancel, retry and delete.
- Word-by-word highlight (Kitten and Pico-Voca: from the model's own timing, on the audio clock). ArboTTS gives no word timing, so only the current sentence is highlighted.
- If the neural voice cannot start, the app tells you and uses the browser voice (or stops if the device has no voice for that language).

## Voice packs (download sizes)
| Language | Pack | Engine | Size | License |
|---|---|---|---|---|
${rows}

Kitten TTS 2 Pico also publishes German, Portuguese, Russian and Hindi models; they are **not** part of this release (no pronunciation front end was built for them and they are not interface languages).

## Verified in CI (GitHub runner, Linux x64, Chromium, real model files downloaded from their real URLs)
- Every pack downloads, passes size and SHA-256 checks, loads and synthesises on all listed voices.
- Speech-recognition check (Whisper small) on the audio: see neural-e2e artifact (word error rate per language).
- Playback layer: queue order, word highlight on the audio clock, pause, resume, stop/cancel; reader panel flow (download, play, highlight, fallback messages) in all six languages.
- Existing reader tests (Browser TTS, reader modes, i18n keys) pass.

## NOT verified
- No test on a Redmi 8 or any real phone, no test on an Intel i5-2400 or any real Windows PC with the packaged app, no ARM / ARMv7 run. Speed on those devices is unknown.
- Reading with the screen off on Android with the neural voice is not verified (the browser voice path is unchanged).
- The Windows packaged app was built, but neural playback inside the packaged Electron window was not exercised.
- Voice quality was checked only by speech recognition, not by human listening.
`);
fs.writeFileSync('DEPENDENCY-LICENSES.md', `# Neural voice dependencies and licenses

No GPL / AGPL / LGPL component is used or shipped. espeak-ng is not used. Pronunciation front ends for French, Spanish, Italian and Indonesian are written for this app (rule based, no copied data).

| Component | Source (pinned) | License |
|---|---|---|
| Kitten TTS 2 Pico models, voices, vocab, English G2P (CMU/misaki lexicon, BART) | ${M.kitten.repo} @ ${M.kitten.rev} | ${M.kitten.license} |
| Pico-Voca Arabic model | ${M.voca.repo} @ ${M.voca.rev} | ${M.voca.license} |
| CATT-EO diacritizer (int8) | ${M.catt.repo} @ ${M.catt.rev} | ${M.catt.license} |
| ArboTTS Nano / Omar / Nina | ${M.arbo.repo} @ ${M.arbo.rev} | ${M.arbo.license} |
| ONNX Runtime Web 1.22.0 | npm onnxruntime-web | MIT |

Each file (name, size, SHA-256, URL) is listed in web-src/neural/nt-manifest.js.
`);
console.log(fs.readFileSync('RELEASE-NOTES.md', 'utf8').split('\n').slice(14, 26).join('\n'));
