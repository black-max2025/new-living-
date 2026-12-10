// Bench-only copy of the shipped reader with two optional changes (the shipped file is not touched):
//   REC=<onnx>,<yml>            B: use this recognizer instead of the shipped Arabic one
//   REC2=<onnx>,<yml> MINCONF=x C: shipped recognizer first; lines with confidence < x are read again by REC2 (second stage)
// usage: node bench_ocr2.mjs <manifest> <out.json> <modelsdir> <variants,comma> <label>
import fs from 'node:fs'; import { createRequire } from 'node:module';
let src = fs.readFileSync(new URL('./pp-core.mjs', import.meta.url), 'utf8');
const old = "else if (script === 'arabic') { const bx = await det(A), rs = await rec(bx, A); if (A.reverse !== false) fixOrder(rs); items = mk(bx, rs); }";
if (!src.includes(old)) throw new Error('pp-core.mjs changed: patch point missing');
const neu = "else if (script === 'arabic') { const bx = await det(A), rs = await rec(bx, A); if (A.reverse !== false) fixOrder(rs); " +
 "if (spec.rec2) { const low = rs.map((x, i) => i).filter((i) => rs[i].conf < spec.minConf); st.rec2 = low.length; if (low.length) { const r2 = await recognize(img, low.map((i) => bx[i]), spec.rec2.rec, spec.rec2.recYml, pad); if (A.reverse !== false) fixOrder(r2); low.forEach((i, j) => { st.raw2 = st.raw2 || []; st.raw2.push({ a: rs[i].text, ca: rs[i].conf, b: r2[j].text, cb: r2[j].conf }); if (r2[j].text.trim() && (spec.take === 'always' || r2[j].conf > rs[i].conf)) rs[i] = r2[j]; }); } } items = mk(bx, rs); }";
fs.writeFileSync(new URL('./pp-core-eval.mjs', import.meta.url), src.replace(old, neu));
const C = await import('./pp-core-eval.mjs');
const require = createRequire(import.meta.url), ort = require('onnxruntime-node'), { PNG } = require('pngjs'), YAML = require('yaml');
const [,, mani, outf, mdir, vlist, label] = process.argv, M = JSON.parse(fs.readFileSync(mani, 'utf8')), threads = +(process.env.THREADS || 2);
const sess = new Map(), ym = new Map();
const session = (f) => { if (!sess.has(f)) sess.set(f, ort.InferenceSession.create(f, { executionProviders: ['cpu'], intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: 'all' })); return sess.get(f); };
const conf = (f) => { if (!ym.has(f)) ym.set(f, YAML.parse(fs.readFileSync(f, 'utf8'))); return ym.get(f); };
const chars = (f) => C.charsOf(conf(f));
const reader = C.makeReader({ Tensor: ort.Tensor, session, chars, conf: (f) => conf(f).PostProcess || {} });
const P = (n) => mdir + '/' + n, two = (s) => { const [a, b] = s.split(','); return { rec: a, recYml: b }; };
const arabic = { det: P('ppocrv5-mobile-det.onnx'), detYml: P('ppocrv5-mobile-det.yml'), rec: P('ppocrv5-arabic-rec.onnx'), recYml: P('ppocrv5-arabic-rec.yml'), reverse: true };
if (process.env.REC) Object.assign(arabic, two(process.env.REC));
const spec = { threads, pipelines: { latin: { det: P('ppocrv6-small-det.onnx'), detYml: P('ppocrv6-small-det.yml'), rec: P('ppocrv6-small-rec.onnx'), recYml: P('ppocrv6-small-rec.yml') }, arabic } };
if (process.env.REC2) { spec.rec2 = two(process.env.REC2); spec.minConf = +(process.env.MINCONF || 0.8); spec.take = process.env.TAKE || 'better'; }
const dec = (f) => { const p = PNG.sync.read(fs.readFileSync(f)); return { w: p.width, h: p.height, data: p.data }; };
const res = {}; let first = true; const lineDump = {};
for (const v of vlist.split(',')) for (const [pid, files] of Object.entries(M[v] || {})) {
  if (first) { await reader(dec(files[0]), 'ar', spec); first = false; }
  const t0 = Date.now(), texts = []; let lines = 0;
  for (const f of files) { const r = await reader(dec(f), 'ar', spec); texts.push(r.md); lines += r.lines; }
  (res[v] = res[v] || {})[pid] = { text: texts.join('\n'), sec: (Date.now() - t0) / 1000, lines };
  console.log(label, v, pid, ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
res._meta = { engine: label, threads, maxRssMB: Math.round(process.resourceUsage().maxRSS / 1024), cpuSec: (process.cpuUsage().user + process.cpuUsage().system) / 1e6, env: { REC: process.env.REC || null, REC2: process.env.REC2 || null, MINCONF: process.env.MINCONF || null } };
fs.writeFileSync(outf, JSON.stringify(res));
