// Native Waraqa (official waraqa-rs in the Rust sidecar, ONNX Runtime 1.31) against the JavaScript port (onnxruntime-node) and against the ground truth.
// For every page: are the two readers' texts identical, character error rate against the ground truth (when there is one), milliseconds per page, peak memory.
// Env: LI_NATIVE_DIR (folder with li-ocr-sidecar[.exe] and ort/), PAGES (folders separated by the path delimiter; default scripts/ocr-eval/pages/raw), THREADS (default 2).
// Run after "npm install" in windows/ and "node scripts/build-rust.mjs <platform>". Writes a Markdown table to $GITHUB_STEP_SUMMARY and waraqa-native-compare.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const winRequire = createRequire(process.env.LI_NODE_PKG || path.join(root, 'windows', 'package.json'));
const ort = winRequire('onnxruntime-node'), { PNG } = winRequire('pngjs');
const win = process.platform === 'win32';
const dir = process.env.LI_NATIVE_DIR || path.join(root, 'windows', 'native', 'rust');
const threads = Number(process.env.THREADS || 2);
const models = path.join(root, 'web-src', 'waraqa', 'models');
const folders = (process.env.PAGES || path.join(root, 'scripts', 'ocr-eval', 'pages', 'raw')).split(path.delimiter).filter((d) => fs.existsSync(d));
const { makeNativeWaraqa } = await import(pathToFileURL(path.join(root, 'windows', 'waraqa-native.mjs')).href);
const { makeWaraqaEngine } = await import(pathToFileURL(path.join(root, 'web-src', 'waraqa', 'waraqa-engine.mjs')).href);

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
function cer(a, b) { // Levenshtein distance / length of the truth
  a = [...norm(a)]; b = [...norm(b)]; if (!b.length) return a.length ? 1 : 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[b.length] / b.length;
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const decode = (f) => { const p = PNG.sync.read(fs.readFileSync(f)), d = p.data; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a < 255) { const k = a / 255; for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * k + 255 * (1 - k); d[i + 3] = 255; } } return { w: p.width, h: p.height, data: d }; };
const pages = folders.flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.png')).sort().map((f) => ({ name: path.basename(d) + '/' + f.replace(/\.png$/, ''), file: path.join(d, f), gt: path.join(d, '..', 'gt', f.replace(/\.png$/, '.json')) })));
const gtOf = (p) => { try { return JSON.parse(fs.readFileSync(p.gt, 'utf8')).lines.join(' '); } catch (e) { return null; } };

const native = makeNativeWaraqa({ exe: path.join(dir, win ? 'li-ocr-sidecar.exe' : 'li-ocr-sidecar'), ort: path.join(dir, 'ort', win ? 'onnxruntime.dll' : 'libonnxruntime.so.1'), models, threads });
const rows = [];
let nativeRssMax = 0;
for (const p of pages) {
  const img = decode(p.file), t0 = Date.now();
  let r = null, err = '';
  try { r = await native.page(img); } catch (e) { err = String((e && e.message) || e); }
  rows.push({ page: p.name, nativeWall: Date.now() - t0, nativeMs: r && r.ms, nativeText: r ? r.lines.map((l) => l.text).join(' ') : '', nativeLines: r ? r.lines.length : 0, err, gt: gtOf(p), rss: r ? r.peakRssBytes : 0 });
  if (r) nativeRssMax = Math.max(nativeRssMax, r.peakRssBytes);
}
await native.close(); native.stop();

const engine = makeWaraqaEngine({
  Tensor: ort.Tensor,
  createSession: (b) => ort.InferenceSession.create(b, { executionProviders: ['cpu'], intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: 'all', logSeverityLevel: 3 }),
  loadBytes: async (n) => new Uint8Array(fs.readFileSync(path.join(models, n))), sha256: async (b) => sha(b)
});
for (let i = 0; i < pages.length; i++) {
  const t0 = Date.now(), r = await engine.page(decode(pages[i].file)), row = rows[i];
  row.jsMs = Date.now() - t0; row.jsText = r.lines.map((l) => l.text).join(' '); row.jsLines = r.lines.length;
}
const jsRssMB = Math.round(process.resourceUsage().maxRSS / 1024);

const pct = (x) => (x == null ? 'n/a' : (x * 100).toFixed(2) + '%');
let md = `### Native Waraqa (waraqa-rs ${process.platform}) vs JavaScript port, ${threads} threads\n\n| page | lines native/js | identical text | CER native | CER js | native ms (read) | js ms | native peak MB |\n|---|---|---|---|---|---|---|---|\n`;
let same = 0, bad = 0;
for (const r of rows) {
  if (r.err) { bad++; md += `| ${r.page} | ERROR ${r.err} | | | | | | |\n`; continue; }
  const eq = norm(r.nativeText) === norm(r.jsText); if (eq) same++;
  md += `| ${r.page} | ${r.nativeLines}/${r.jsLines} | ${eq ? 'yes' : 'NO'} | ${pct(r.gt ? cer(r.nativeText, r.gt) : null)} | ${pct(r.gt ? cer(r.jsText, r.gt) : null)} | ${r.nativeMs} | ${r.jsMs} | ${Math.round(r.rss / 1048576)} |\n`;
}
const withGt = rows.filter((r) => !r.err && r.gt), mean = (f) => withGt.length ? withGt.reduce((s, r) => s + f(r), 0) / withGt.length : null;
md += `\nPages: ${rows.length}, identical to the JS port: ${same}, errors: ${bad}. Mean CER vs ground truth (${withGt.length} pages): native ${pct(mean((r) => cer(r.nativeText, r.gt)))}, js ${pct(mean((r) => cer(r.jsText, r.gt)))}.\n`;
md += `Peak memory: sidecar ${Math.round(nativeRssMax / 1048576)} MB; JS reader process ${jsRssMB} MB (includes this script). Machine: ${process.platform}/${process.arch}, runner hardware, not a user device.\n`;
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
fs.writeFileSync('waraqa-native-compare.json', JSON.stringify(rows.map(({ nativeText, jsText, gt, ...x }) => x), null, 1));
process.exit(bad ? 1 : 0);
