// Waraqa integration test (JS port of the official waraqa-rs v1 pipeline, web-src/waraqa/):
//  1. bundled model files match the official pinned size + SHA-256, and a modified file is refused
//  2. Arabic through the real shared reader (pp-core makeReader) + real engine + onnxruntime-web 1.22 (WASM, the Android runtime)
//     equals the official Rust output (fixtures made with the official waraqa CLI, ONNX Runtime 1.31) - boxes, order, text
//  3. Latin never goes through Waraqa; when Waraqa fails the page is read by the Paddle path, ONCE notified
// Run: node scripts/test-waraqa-integration.mjs                 (ONNX Runtime Web / WASM = the Android runtime; needs npm install in the repo root)
//      WARAQA_ORT=node node scripts/test-waraqa-integration.mjs  (onnxruntime-node from windows/node_modules = the Windows runtime)
// Fixtures come from the official Rust CLI on ONNX Runtime 1.31; other ONNX Runtime versions can differ in the last float digits.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const root = new URL('../', import.meta.url), R = (p) => new URL(p, root);
const require = createRequire(R('package.json'));
const NODE_RT = process.env.WARAQA_ORT === 'node';
const winRequire = createRequire(R('windows/package.json'));
const ort = NODE_RT ? winRequire('onnxruntime-node') : await import('onnxruntime-web');
console.log('runtime: ' + (NODE_RT ? 'onnxruntime-node ' + winRequire('onnxruntime-node/package.json').version : 'onnxruntime-web ' + (ort.env.versions && ort.env.versions.web || '1.22.0')));
const { PNG } = NODE_RT ? winRequire('pngjs') : require('pngjs');
const { WARAQA_MODELS } = await import(R('web-src/waraqa/waraqa-models.mjs').href);
const { makeWaraqaEngine, WaraqaUnavailable } = await import(R('web-src/waraqa/waraqa-engine.mjs').href);
const C = await import(R('web-src/pp-core.mjs').href);
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const mdir = R('web-src/waraqa/models/');

// 1. pins
for (const k of ['lines', 'v1']) { const m = WARAQA_MODELS[k], b = fs.readFileSync(new URL(m.file, mdir)); ok(b.length === m.bytes && sha(b) === m.sha256, `${m.file}: official size and SHA-256`); }
if (!NODE_RT) ort.env.wasm.numThreads = 1;
const host = (over) => Object.assign({
  Tensor: ort.Tensor,
  createSession: (b) => ort.InferenceSession.create(b, { executionProviders: [NODE_RT ? 'cpu' : 'wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 }),
  loadBytes: async (n) => new Uint8Array(fs.readFileSync(new URL(n, mdir))), sha256: async (b) => sha(b)
}, over || {});
{ // a modified file must be refused (one byte flipped), a missing file too
  const e1 = makeWaraqaEngine(host({ loadBytes: async (n) => { const b = new Uint8Array(fs.readFileSync(new URL(n, mdir))); if (n === 'v1.onnx') b[1000] ^= 1; return b; } }));
  let err = null; try { await e1.page({ w: 64, h: 64, gray: new Uint8Array(4096).fill(255) }); } catch (e) { err = e; }
  ok(err instanceof WaraqaUnavailable && /damaged/.test(err.message), 'a modified reader model is refused (SHA-256)');
  const e2 = makeWaraqaEngine(host({ loadBytes: async () => { throw new Error('nope'); } })); err = null; try { await e2.page({ w: 64, h: 64, gray: new Uint8Array(4096).fill(255) }); } catch (e) { err = e; }
  ok(err instanceof WaraqaUnavailable, 'a missing model file is reported as unavailable');
}

// 2. Arabic == official output
const engine = makeWaraqaEngine(host());
const pngRGBA = (f) => { const p = PNG.sync.read(fs.readFileSync(R('scripts/ocr-eval/pages/raw/' + f + '.png'))); return { w: p.width, h: p.height, data: p.data }; };
const spec = { pipelines: { latin: { det: 'd', detYml: 'd', rec: 'r', recYml: 'r' }, arabic: { det: 'd', detYml: 'd', rec: 'r', recYml: 'r' } } };
let used = 0, noticed = [];
const stub = { Tensor: class { constructor(t, d, s) { this.data = d; this.dims = s; } }, session: async () => ({ inputNames: ['x'], outputNames: ['y'], run: async () => ({ y: { data: new Float32Array(4000 * 4000), dispose() {} } }) }), chars: () => ['', 'a'], conf: () => ({}) };
const reader = C.makeReader(Object.assign({}, stub, { waraqa: { page: (i) => { used++; return engine.page(i); } }, notice: (n) => noticed.push(n) }));
for (const name of ['modern_clean', 'two_columns']) {
  const fx = JSON.parse(fs.readFileSync(new URL('./waraqa-tests/fixtures/rust-v1-' + name + '.json', import.meta.url)));
  const r = await reader(pngRGBA(name), 'ar', spec);
  const want = fx.lines.map((l) => l.text), got = r.rows.map((x) => x.t);
  ok(r.engine === 'waraqa' && r.script === 'arabic', `${name}: read by Waraqa`);
  ok(JSON.stringify(got) === JSON.stringify(want), `${name}: ${want.length} lines, order and text equal to the official Rust output`);
  ok(fx.lines.every((l, i) => r.rows[i] && r.rows[i].b[0] === l.bounds.x0 && r.rows[i].b[1] === l.bounds.y0 && r.rows[i].b[2] === l.bounds.x1 && r.rows[i].b[3] === l.bounds.y1), `${name}: line boxes equal`);
  ok(typeof r.md === 'string' && r.md.length > 20 && !noticed.length, `${name}: markdown produced, no notice`);
}
{ // gray page input (the Android page clean-up leaves one byte per pixel)
  const p = pngRGBA('modern_clean'), g = new Uint8Array(p.w * p.h); for (let i = 0; i < g.length; i++) g[i] = Math.round(0.299 * p.data[i * 4] + 0.587 * p.data[i * 4 + 1] + 0.114 * p.data[i * 4 + 2]);
  const r = await reader({ w: p.w, h: p.h, gray: g }, 'auto', spec);
  ok(r.engine === 'waraqa' && r.lines >= 10, 'auto + gray page: Arabic detected and read by Waraqa');
}

// 3. Latin and failure paths
used = 0; const lat = await reader(pngRGBA('modern_clean'), 'latin', spec); ok(used === 0 && lat.engine !== 'waraqa', 'latin: Waraqa is not used');
let calls = 0; noticed = [];
const bad = C.makeReader(Object.assign({}, stub, { waraqa: { page: async () => { calls++; throw new Error('model file damaged'); } }, notice: (n) => noticed.push(n) }));
const a = await bad(pngRGBA('modern_clean'), 'ar', spec), b2 = await bad(pngRGBA('modern_clean'), 'ar', spec);
ok(a.waraqaFailed && a.engine !== 'waraqa', 'Waraqa failure: the page is read by the Paddle Arabic path');
ok(noticed.length === 1 && noticed[0].kind === 'waraqa-failed', 'the person is notified once');
ok(calls === 1 && b2.waraqaFailed, 'a failed Waraqa is not retried on every page');
await engine.release();
{ // when is Paddle asked for? (env.paddle is the hook that downloads it)
  const spec = { waraqa: true, pipelines: { latin: { det: 'd', detYml: 'd', rec: 'r', recYml: 'r' }, arabic: { det: 'd', detYml: 'd', rec: 'r', recYml: 'r' } } };
  const img = { w: 64, h: 64, gray: new Uint8Array(4096).fill(255) };
  const line = (text) => ({ bounds: { x0: 1, y0: 1, x1: 60, y1: 20 }, text, confidence: 0.9 });
  const run = async (page, lang) => {
    const events = [], missing = () => { const e = new Error('PADDLE_MISSING'); e.noPaddle = true; throw e; };
    const read = C.makeReader({ Tensor: ort.Tensor, session: missing, chars: missing, conf: () => ({}), waraqa: { page }, notice: () => events.push('notice'), paddle: async () => { events.push('paddle'); missing(); } });
    try { const r = await read(img, lang, spec); return { r, events }; } catch (e) { return { err: e, events }; }
  };
  const arabic = await run(async () => ({ rotation: 0, lines: [line('هذا سطر عربي كامل')] }), 'auto');
  ok(arabic.r && arabic.r.engine === 'waraqa' && !arabic.events.length, 'an Arabic page never asks for Paddle');
  const blank = await run(async () => ({ rotation: 0, lines: [] }), 'auto');
  ok(blank.r && blank.r.engine === 'waraqa' && !blank.events.length, 'a page with no lines never asks for Paddle');
  const mixed = await run(async () => ({ rotation: 0, lines: [line('هذا سطر عربي كامل وطويل جدا في الصفحة'), line('English words')] }), 'auto');
  ok(mixed.r && mixed.r.paddleSkipped === true && mixed.events.join() === 'paddle', 'mixed page: Paddle is asked for the Latin line; without it the page keeps the Waraqa text');
  const latin = await run(async () => ({ rotation: 0, lines: [line('This page is written in English only')] }), 'auto');
  ok(latin.err && latin.err.noPaddle && latin.events.join() === 'paddle', 'Latin page: Paddle is needed');
  const broken = await run(async () => { throw new Error('boom'); }, 'auto');
  ok(broken.err && broken.events.join() === 'notice,paddle', 'Waraqa failure: the person is told first, then Paddle is prepared');
}
console.log(fail ? 'FAILED: ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
