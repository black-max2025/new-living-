// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Builds bidi-fixtures.json for bidi.test.mjs: a corpus of strings plus the Rust oracle's results
// [logical_from_visual(s), visual_label(s,0), visual_label(s,1)] from the scratch shim (bidi.rs copied verbatim,
// only `visual_label` made pub(crate)).
// Usage: node gen-bidi-fixtures.mjs <shim-binary> <ocr-json-dir>
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shim = process.argv[2] ?? '/home/claude/waraqa-port/scratch-bidi/shim/target/release/bidishim';
const ocrDir = process.argv[3] ?? '/home/claude/waraqa-port/scratch-bidi/ocr';

const corpus = new Set();
const add = (s) => { if (typeof s === 'string') corpus.add(s); };

// 1. official unit-test strings (visual and logical sides)
const official = [
  ['.ابحرم', 'مرحبا.'], ['.CPU ىلع ONNX Runtime دمتعت', 'تعتمد ONNX Runtime على CPU.'],
  ['.٢٠٢٦ ماع (١٤٢) ةحفص', 'صفحة (١٤٢) عام ٢٠٢٦.'], ['«ةينلا»', '«النية»'], ['.﴾ركذلا﴿', '﴿الذكر﴾.'],
  ['Plain English 123 (2026)', 'Plain English 123 (2026)'], ['١٢٣', '١٢٣'], ['١٢٣ ABC لاثم', 'مثال ABC ١٢٣'],
  ['Figure 1: مثال (2026)', ''], ['Figure 1: مثال (ABC)', ''], ['-123', ''], ['10 - 25', ''], ['(123)', ''],
  ['-١٢٣', '١٢٣-'], ['١٢٣-', '-١٢٣'], ['١٠ - ٢٥', '٢٥ - ١٠'], ['٢٥ - ١٠', '١٠ - ٢٥'], ['(١٢٣)', '(١٢٣)'],
];
for (const [a, b] of official) { add(a); add(b); }

// 2. OCR visual (and logical) strings from the official CLI --json
let ocrCount = 0;
if (fs.existsSync(ocrDir)) {
  for (const f of fs.readdirSync(ocrDir).filter((x) => x.endsWith('.json')).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(ocrDir, f), 'utf8'));
    for (const l of j.lines) { add(l.visual); add(l.text); ocrCount++; }
  }
}
const ocrOnly = new Set(corpus);

// 3. synthetic mixed strings (seeded PRNG: deterministic)
let seed = 0x9e3779b9;
const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const AR = range(0x627, 0x64a);
const TASH = range(0x64b, 0x652);
const AIDIG = range(0x660, 0x669);
const EAIDIG = range(0x6f0, 0x6f9);
const LAT = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const DIG = [...'0123456789'];
const BR = [...'()[]{}<>«»‹›﴾﴿'];
const PUNCT = [...'.,:;-+/%$#!?"\'*&=_~|\\@'].concat(['،', '؛', '؟', '٪', '٫', '٬', '–', '—', '…', '°', '±']);
const SPACE = [' ', ' ', ' ', ' ', '\u00a0'];
const MISC = ['\u200c', '\u200d', '\u200e', '\u200f', '\u061c', '\u202a', '\u202e', '\u2066', '\t', '\n', '\u0600', '\u0605', '\ufdf2', '\ufb50', '\ufe8e', '\u05d0', '\u05e9', '\u05b0', '😀', '\u{1e900}', '中', 'é', 'ß', '\u00ad', '\u0000', '\u007f'];
const POOLS = [[AR, 10], [TASH, 1], [AIDIG, 3], [EAIDIG, 1], [LAT, 5], [DIG, 4], [BR, 4], [PUNCT, 3], [SPACE, 5], [MISC, 1]];
const total = POOLS.reduce((s, [, w]) => s + w, 0);
const pickPool = (weights) => { let r = rnd() * weights.reduce((s, [, w]) => s + w, 0); for (const [p, w] of weights) { r -= w; if (r < 0) return p; } return weights[0][0]; };
const word = (pool, lo, hi) => Array.from({ length: lo + Math.floor(rnd() * (hi - lo + 1)) }, () => pick(pool)).join('');
const arWord = () => word(AR, 1, 7) + (rnd() < 0.1 ? pick(TASH) : '');
const laWord = () => word(LAT, 1, 7);
const num = () => word(rnd() < 0.5 ? DIG : (rnd() < 0.7 ? AIDIG : EAIDIG), 1, 5);
const sym = () => pick(BR) + '';
const TOK = [[arWord, 6], [laWord, 3], [num, 3], [() => pick(PUNCT), 2], [() => pick(BR), 2],
  [() => '(' + (rnd() < 0.5 ? arWord() : laWord() + ' ' + num()) + ')', 2], [() => '[' + arWord() + ' ' + laWord() + ']', 1],
  [() => num() + pick(['-', '/', '.', ',', ':', '%', '+']) + num(), 2], [() => '«' + arWord() + ' ' + arWord() + '»', 1]];
const tok = () => { let r = rnd() * TOK.reduce((s, [, w]) => s + w, 0); for (const [f, w] of TOK) { r -= w; if (r < 0) return f(); } return arWord(); };
const synthetic = new Set();
while (synthetic.size < 1500) { // char soup
  const n = 1 + Math.floor(rnd() * 24);
  let s = '';
  for (let k = 0; k < n; k++) s += pick(pickPool(POOLS));
  synthetic.add(s);
}
while (synthetic.size < 3000) { // token strings
  const n = 1 + Math.floor(rnd() * 9);
  const parts = [];
  for (let k = 0; k < n; k++) parts.push(tok());
  let s = parts.join(rnd() < 0.9 ? ' ' : '');
  if (rnd() < 0.3) s += pick(['.', '،', ':', ' ', '؟']);
  if (rnd() < 0.1) s = ' ' + s;
  synthetic.add(s);
}
for (const s of synthetic) add(s);
add(''); add(' '); add('\n');

const list = [...corpus];
const hex = (s) => Buffer.from(s, 'utf8').toString('hex');
const r = spawnSync(shim, [], { input: list.map(hex).join('\n') + '\n', maxBuffer: 1 << 28 });
if (r.status !== 0) throw new Error('shim failed: ' + r.stderr);
const outLines = r.stdout.toString().trimEnd().split('\n');
if (outLines.length !== list.length) throw new Error('shim line count mismatch');
const unhex = (h) => Buffer.from(h, 'hex').toString('utf8');
const cases = list.map((s, i) => [s, ...outLines[i].split(' ').map(unhex)]);
fs.writeFileSync(path.join(here, 'bidi-fixtures.json'), JSON.stringify({ note: 'Rust oracle: [visual, logical_from_visual(visual), visual_label(visual,0), visual_label(visual,1)]', ocrLines: ocrCount, cases }));
console.log(`cases=${cases.length} (ocr lines ${ocrCount}, synthetic ${synthetic.size})`);
