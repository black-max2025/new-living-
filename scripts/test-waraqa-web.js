// Android code path of Waraqa in a real Chromium: module worker + ONNX Runtime Web (WASM ESM build) + the page-in-page fallback.
// Run after "npm install" and "node scripts/prepare-www.js && cp scripts/waraqa-test.html www/". Needs playwright + chromium. No network (models are bundled).
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..', 'www'), pages = path.join(__dirname, 'ocr-eval', 'pages', 'raw');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
srv.listen(0, '127.0.0.1', async () => {
  const port = srv.address().port, b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), pg = await b.newPage();
  pg.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
  await pg.goto('http://127.0.0.1:' + port + '/waraqa-test.html');
  for (const name of ['modern_clean', 'two_columns']) {
    const want = JSON.parse(fs.readFileSync(path.join(__dirname, 'waraqa-tests', 'fixtures', 'rust-v1-' + name + '.json'))).lines.map((l) => l.text);
    const b64 = fs.readFileSync(path.join(pages, name + '.png')).toString('base64');
    for (const mode of ['worker', 'page']) {
      const r = await pg.evaluate(async ([b64, mode]) => {
        const blob = await (await fetch('data:image/png;base64,' + b64)).blob(), bm = await createImageBitmap(blob), cv = new OffscreenCanvas(bm.width, bm.height), cx = cv.getContext('2d');
        cx.drawImage(bm, 0, 0); const id = cx.getImageData(0, 0, bm.width, bm.height), img = { w: bm.width, h: bm.height, data: id.data }, t = Date.now();
        if (mode === 'worker') {
          const w = new Worker('waraqa/waraqa-worker.mjs', { type: 'module' });
          const res = await new Promise((ok, no) => { w.onmessage = (e) => (e.data.ok ? ok(e.data.result) : no(new Error(e.data.error))); w.onerror = () => no(new Error('worker load error')); w.postMessage({ id: 1, op: 'page', img }); });
          w.terminate(); return { lines: res.lines.map((l) => l.text), ms: Date.now() - t };
        }
        const M = await import('/waraqa/waraqa-engine.mjs'); ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = '/ort/';
        const hex = (u) => crypto.subtle.digest('SHA-256', u).then((h) => Array.prototype.map.call(new Uint8Array(h), (x) => ('0' + x.toString(16)).slice(-2)).join(''));
        const eng = M.makeWaraqaEngine({ Tensor: ort.Tensor, createSession: (u) => ort.InferenceSession.create(u, { executionProviders: ['wasm'] }), loadBytes: (n) => fetch('/waraqa/models/' + n).then((x) => x.arrayBuffer()).then((x) => new Uint8Array(x)), sha256: hex });
        const res = await eng.page(img); await eng.release(); return { lines: res.lines.map((l) => l.text), ms: Date.now() - t };
      }, [b64, mode]).catch((e) => ({ err: String(e).slice(0, 200) }));
      ok(!r.err && JSON.stringify(r.lines) === JSON.stringify(want), `${name} via ${mode}: ${want.length} lines equal to the official output` + (r.ms ? ` (${(r.ms / 1000).toFixed(1)} s on this machine)` : '') + (r.err ? ' ' + r.err : ''));
    }
  }
  await b.close(); srv.close(); console.log(fail ? 'FAILED: ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
});
