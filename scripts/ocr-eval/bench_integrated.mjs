// Runs the REAL integrated code (windows/ai-registry.mjs ppSpec + windows/pp-core.mjs) on the test pages.
// usage: node bench_integrated.mjs <manifest> <out.json> <cacheDir> <mode: old|new|broken> <lang: ar|auto> <variants,comma> <label>
//   old    = the older Arabic recognizer alone (spec.fallback of the integrated spec)
//   new    = the integrated spec: built-in recognizer first, older one as fallback
//   broken = like new, but the built-in model file is damaged (truncated) -> must fall back by itself
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), W = path.resolve(here, '../../windows');
const C = await import(pathToFileURL(path.join(W, 'pp-core.mjs')).href), R = await import(pathToFileURL(path.join(W, 'ai-registry.mjs')).href);
const require = createRequire(path.join(W, 'x.js')); let ort, PNG, YAML; for (const n of ['onnxruntime-node', 'pngjs', 'yaml']) { try { require.resolve(n); } catch (e) { throw new Error('missing ' + n); } } ort = require('onnxruntime-node'); PNG = require('pngjs').PNG; YAML = require('yaml');
const [,, mani, outf, cache, mode, lang, vlist, label] = process.argv, M = JSON.parse(fs.readFileSync(mani, 'utf8')), threads = +(process.env.THREADS || 2);
let spec = R.ppSpec(cache, null, threads); if (!spec.fallback) throw new Error('integration missing: ppSpec returned no fallback (built-in model not found at ' + JSON.stringify(R.bundledArabic()) + ')');
const builtin = R.bundledArabic(); if (!builtin) throw new Error('built-in Arabic model not found');
if (mode === 'old') { spec = spec.fallback; }
if (mode === 'broken') { const t = path.join(os.tmpdir(), 'broken-rec.onnx'); fs.writeFileSync(t, fs.readFileSync(builtin.rec).subarray(0, 100000)); spec.pipelines.arabic.rec = t; }
const sess = new Map(), ym = new Map();
const session = (f) => { if (!sess.has(f)) sess.set(f, ort.InferenceSession.create(f, { executionProviders: ['cpu'], intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: 'all' })); return sess.get(f); };
const conf = (f) => { if (!ym.has(f)) ym.set(f, YAML.parse(fs.readFileSync(f, 'utf8'))); return ym.get(f); };
const reader = C.makeReader({ Tensor: ort.Tensor, session, chars: (f) => C.charsOf(conf(f)), conf: (f) => conf(f).PostProcess || {} });
const dec = (f) => { const p = PNG.sync.read(fs.readFileSync(f)); return { w: p.width, h: p.height, data: p.data }; };
const res = {}; let first = true, fell = null; const t00 = Date.now();
for (const v of vlist.split(',')) for (const [pid, files] of Object.entries(M[v] || {})) {
  if (first) { const t = Date.now(); const r0 = await reader(dec(files[0]), lang, spec); first = false; res._warm = { sec: (Date.now() - t) / 1000 }; if (r0.fellBack) fell = r0.fellBack; }
  const t0 = Date.now(), texts = []; let lines = 0;
  for (const f of files) { const r = await reader(dec(f), lang, spec); texts.push(r.md); lines += r.lines; if (r.fellBack) fell = r.fellBack; }
  (res[v] = res[v] || {})[pid] = { text: texts.join('\n'), sec: (Date.now() - t0) / 1000, lines };
}
res._meta = { engine: label, mode, lang, platform: process.platform, node: process.version, threads, cpus: os.cpus().length, cpuModel: os.cpus()[0].model, maxRssMB: Math.round(process.resourceUsage().maxRSS / 1024), cpuSec: +((process.cpuUsage().user + process.cpuUsage().system) / 1e6).toFixed(1), wallSec: (Date.now() - t00) / 1000, fellBack: fell, builtinFiles: builtin, builtinBytes: fs.statSync(builtin.rec).size };
fs.writeFileSync(outf, JSON.stringify(res)); console.log('DONE ' + label + ' ' + JSON.stringify(res._meta));
