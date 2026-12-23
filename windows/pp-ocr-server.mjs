// Page reader with the PaddleOCR models (PP-OCRv6 small for Latin languages, PP-OCRv5 mobile for Arabic).
// Runs as its own small process (started by the app under the CPU limit) and answers on localhost:
//   GET /health      POST /ocr?lang=auto|ar|latin   (body: PNG image)   ->  { md, lines, script, ms }
// Start:  <node> pp-ocr-server.mjs --port N --spec spec.json
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import * as C from './pp-core.mjs';
const require = createRequire(import.meta.url);

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : ''; };
const spec = JSON.parse(fs.readFileSync(arg('spec'), 'utf8'));
let ort = null; const getOrt = () => ort || (ort = require('onnxruntime-node'));
const { PNG } = require('pngjs'), YAML = require('yaml');

const sess = new Map();
// Models are read only when a page first needs them (Arabic or Latin), not at start-up: less memory and a faster start.
// A model file that is missing gives a clear error for that page instead of a crash; a failed load is not remembered, so it can work after the file is restored.
async function session(file) {
  if (!file || !fs.existsSync(file)) { const e = new Error('model file not found: ' + String(file || '').split(/[\\/]/).pop()); e.missing = true; throw e; }
  if (!sess.has(file)) { const p = getOrt().InferenceSession.create(file, { executionProviders: ['cpu'], intraOpNumThreads: spec.threads || 2, interOpNumThreads: 1, graphOptimizationLevel: 'all', logSeverityLevel: 3 }); sess.set(file, p); p.catch(() => { if (sess.get(file) === p) sess.delete(file); }); }
  return sess.get(file);
}
const ymls = new Map();
function conf(file) { if (!ymls.has(file)) { if (!file || !fs.existsSync(file)) { const e = new Error('model settings file not found: ' + String(file || '').split(/[\\/]/).pop()); e.missing = true; throw e; } ymls.set(file, YAML.parse(fs.readFileSync(file, 'utf8'))); } return ymls.get(file); }
function chars(file) { const k = 'c:' + file; if (!ymls.has(k)) { const d = (conf(file).PostProcess || {}).character_dict || []; ymls.set(k, [''].concat(d.map(String), [' '])); } return ymls.get(k); }

function decodePng(buf) {
  const p = PNG.sync.read(buf), d = p.data; // flatten transparency onto white
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a < 255) { const k = a / 255; d[i] = d[i] * k + 255 * (1 - k); d[i + 1] = d[i + 1] * k + 255 * (1 - k); d[i + 2] = d[i + 2] * k + 255 * (1 - k); d[i + 3] = 255; } }
  return { w: p.width, h: p.height, data: d };
}

// Waraqa (Arabic OCR, official waraqa-rs v1 pipeline in JS): loaded on first use from spec.waraqa.dir; any failure makes the shared reader fall back to Paddle Arabic and tell the person (pendingNotice).
let wq = null, pendingNotice = null, nativeWq = null, nativeBad = false;
const waraqa = spec.waraqa && spec.waraqa.dir ? { page: async (img) => {
  // native first (official waraqa-rs in the Rust sidecar); on any problem the JavaScript reader below does the page (rollback path)
  if (spec.waraqa.native && !nativeBad) {
    try {
      if (!nativeWq) nativeWq = (await import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'waraqa-native.mjs')).href)).makeNativeWaraqa({ ...spec.waraqa.native, threads: spec.threads || 2 });
      const r = await nativeWq.page(img); r.impl = 'native'; return r;
    } catch (e) {
      nativeBad = true; try { nativeWq && nativeWq.stop(); } catch (x) { /* ignore */ }
      try { console.warn('OCR: native Waraqa failed, using the JavaScript reader: ' + String((e && e.message) || e).slice(0, 200)); } catch (x) { /* no console */ }
    }
  }
  if (!wq) {
    const dir = spec.waraqa.dir, M = await import(pathToFileURL(path.join(dir, 'waraqa-engine.mjs')).href), o = getOrt();
    wq = M.makeWaraqaEngine({
      Tensor: o.Tensor, variant: spec.waraqa.variant,
      createSession: (bytes) => o.InferenceSession.create(bytes, { executionProviders: ['cpu'], intraOpNumThreads: spec.threads || 2, interOpNumThreads: 1, graphOptimizationLevel: 'all', logSeverityLevel: 3 }),
      loadBytes: (name) => fs.promises.readFile(path.join(dir, 'models', name)),
      sha256: async (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
    });
  }
  const r = await wq.page(img); r.impl = 'js'; return r;
} } : null;
// Paddle's downloaded files are needed only for Latin text and for the Arabic fallback: say so clearly when they are not there
function needPaddle() {
  const gone = [spec.pipelines.latin, (spec.fallback || spec).pipelines.arabic].some((p) => [p.det, p.detYml, p.rec, p.recYml].some((f) => !f || !fs.existsSync(f)));
  if (gone) { const e = new Error('PADDLE_MISSING' + (pendingNotice ? ' WARAQA_FAILED' : '')); e.noPaddle = true; throw e; }
}
const reader = C.makeReader({
  paddle: async () => needPaddle(),
  get Tensor() { return getOrt().Tensor; },
  session: (f) => session(f),
  chars: (f) => chars(f),
  conf: (f) => conf(f).PostProcess || {},
  waraqa,
  notice: (n) => { pendingNotice = n; }
});
const readPage = (png, lang) => reader(decodePng(png), lang, spec);

let chain = Promise.resolve(), loaded = false;
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/health')) { res.writeHead(loaded ? 200 : 503); return res.end(loaded ? 'ok' : 'loading'); }
  if (req.url.startsWith('/loaded')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify([...sess.keys()].map((f) => f.split(/[\\/]/).pop()))); }
  if (req.method === 'POST' && req.url.startsWith('/ocr')) {
    const u = new URL(req.url, 'http://x'), lang = u.searchParams.get('lang') || 'auto', parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      chain = chain.then(() => readPage(Buffer.concat(parts), lang)).then((r) => { if (pendingNotice) { r.notice = pendingNotice; pendingNotice = null; } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r)); }, (e) => { res.writeHead(e && e.missing ? 424 : 500); res.end(String((e && e.message) || e)); });
    });
    return;
  }
  res.writeHead(404); res.end();
});
srv.listen(Number(arg('port')) || 0, '127.0.0.1');
// nothing is loaded here on purpose (lazy loading); the server is ready as soon as it listens
loaded = true;
