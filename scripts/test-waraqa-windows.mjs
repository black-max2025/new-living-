// The Windows reading path on a computer that has never downloaded Paddle: windows/ocr-worker.mjs -> pp-ocr-server.mjs -> pp-core.mjs -> Waraqa,
// driven with the same messages main.js sends. Nothing may be downloaded for an Arabic page; a Latin page must say that Paddle is missing.
// Run after "node scripts/prepare-www.js --desktop" and "npm install" in windows/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), pages = path.join(root, 'scripts', 'ocr-eval', 'pages', 'raw');
const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'li-wq-'));
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const w = new Worker(path.join(root, 'windows', 'ocr-worker.mjs'), { workerData: { cache, runner: '' } });
const wait = new Map(), downloads = []; let seq = 0;
w.on('message', (m) => { if (m.kind === 'prog') { downloads.push(m.text); return; } const f = wait.get(m.id); if (f) { wait.delete(m.id); f(m); } });
w.on('error', (e) => { console.log('worker error', e); process.exit(1); });
const call = (msg) => new Promise((done) => { const id = ++seq; wait.set(id, done); w.postMessage({ id, ...msg }); });
const image = (n) => 'data:image/png;base64,' + fs.readFileSync(path.join(pages, n + '.png')).toString('base64');
const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [e.name]));

const st = await call({ kind: 'status' });
console.log('status: ' + JSON.stringify({ have: st.have, arabic: st.arabic, paddle: st.paddle }));
ok(st.have === true && st.arabic === true && st.paddle === false, 'status: Arabic ready (Waraqa) while Paddle is not downloaded');
for (const n of ['modern_clean', 'two_columns']) {
  const r = await call({ kind: 'page', image: image(n), lang: '' });
  const want = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'waraqa-tests', 'fixtures', 'rust-v1-' + n + '.json'))).lines.map((l) => l.text);
  const got = String(r.text || '').replace(/\s+/g, ' '), hit = want.filter((l) => got.includes(l.replace(/\s+/g, ' '))).length;
  console.log(`page ${n}: kind=${r.kind} engine=${r.engine} impl=${r.impl} paddleSkipped=${r.paddleSkipped} lines=${hit}/${want.length}` + (r.kind === 'ok' ? '' : ' ' + r.text));
  ok(r.kind === 'ok' && r.engine === 'Waraqa' && hit >= want.length * 0.9, `${n}: read by Waraqa, matches the official output`);
  if (process.env.LI_EXPECT_NATIVE) ok(r.impl === 'native', `${n}: read by the native (Rust sidecar) reader`);
}
ok(downloads.length === 0 && !files(cache).some((f) => /ppocr.*\.onnx$/.test(f)), 'nothing was downloaded (no Paddle model on disk)');
const lat = await call({ kind: 'page', image: image('modern_clean'), lang: 'latin' });
ok(lat.kind === 'err' && /PADDLE_MISSING/.test(lat.text), 'a Latin read reports that Paddle is missing (the app then asks before downloading)');
await call({ kind: 'stop' });
await w.terminate(); fs.rmSync(cache, { recursive: true, force: true });
console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
