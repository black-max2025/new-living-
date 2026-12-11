// Integrated Arabic recognizer in the in-page reader (Android code path) in Chromium: built-in model used, older one as fallback, works with the network blocked.
// Needs: node scripts/prepare-www.js ; cp scripts/pp-test.html www/ ; the committed test pages in scripts/ocr-eval/pages ; internet only for the older models (Hugging Face) the first time.
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright');
const root = path.join(__dirname, '..', 'www'), PG = path.join(__dirname, 'ocr-eval', 'pages');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.onnx': 'application/octet-stream', '.yml': 'text/plain' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0);
const R = { checks: [] }, ok = (n, v, i) => { R.checks.push({ n, ok: !!v, i: i == null ? '' : String(i).slice(0, 300) }); console.log((v ? 'PASS ' : 'FAIL ') + n + (i != null && i !== '' ? ' :: ' + String(i).slice(0, 300) : '')); };
(async () => {
  const port = srv.address().port, b = await chromium.launch(), ctx = await b.newContext(), pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); pg.on('console', (m) => { if (/OCR:/.test(m.text())) console.log('console:', m.text().slice(0, 200)); });
  pg.on('response', (r) => { if (r.status() >= 400) console.log('HTTP ' + r.status() + ' ' + r.request().method() + ' ' + r.url().slice(0, 160)); });
  await pg.goto('http://127.0.0.1:' + port + '/pp-test.html');
  const sec0 = await pg.evaluate(async () => { const t = Date.now(); await window.liPP.prep(); return (Date.now() - t) / 1000; });
  const pages = fs.readdirSync(path.join(PG, 'raw')).filter((f) => f.endsWith('.png')).sort(); R.pages = pages.length;
  const read = (f, lang) => pg.evaluate(async ([b64, lang]) => { const img = new Image(); await new Promise((ok) => { img.onload = ok; img.src = 'data:image/png;base64,' + b64; }); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); const t = performance.now(); const md = await window.liPP.page(c, lang); return { md: md, ms: performance.now() - t, heap: performance.memory ? performance.memory.usedJSHeapSize : 0, isNew: window.liPP._isNew() }; }, [fs.readFileSync(path.join(PG, 'raw', f)).toString('base64'), lang]);
  const run = async (label, lang) => { const out = { raw: {} }; let t = 0, heap = 0, isNew = true; for (const f of pages) { const r = await read(f, lang); out.raw[f.slice(0, -4)] = { text: r.md, sec: r.ms / 1000, lines: r.md.split('\n').length }; t += r.ms; heap = Math.max(heap, r.heap); isNew = isNew && r.isNew; } out._meta = { engine: label, platform: 'chromium-web (Android code path)', totalSec: t / 1000, peakJsHeapMB: Math.round(heap / 1048576), usedBuiltIn: isNew }; fs.mkdirSync('results-web', { recursive: true }); fs.writeFileSync('results-web/' + label + '.json', JSON.stringify(out)); return out._meta; };
  ok('built-in recognizer is the one in use after prep()', await pg.evaluate(() => window.liPP._isNew()), 'prep ' + sec0.toFixed(1) + ' s');
  const mNew = await run('Web_new_ar', 'ar'); ok('reads the test pages with the built-in recognizer', mNew.usedBuiltIn, JSON.stringify(mNew));
  await pg.evaluate(() => window.liPP._force(true)); const mOld = await run('Web_old_ar', 'ar'); ok('older recognizer (forced) reads the same pages', !mOld.usedBuiltIn, JSON.stringify(mOld)); await pg.evaluate(() => window.liPP._force(false));
  const mAuto = await run('Web_new_auto', 'auto'); ok('automatic language mode with the built-in recognizer', mAuto.usedBuiltIn, JSON.stringify(mAuto));
  // network blocked: the built-in model is a local file; the older models come from the browser cache
  await ctx.route(/huggingface\.co|\.hf\.co|github/, (r) => r.abort()); await pg.evaluate(() => window.liPP.stop()); const mOff = await run('Web_new_ar_offline', 'ar'); ok('works with the network blocked after a restart of the reader', mOff.usedBuiltIn && (await pg.evaluate(() => window.liPP.have())), JSON.stringify(mOff));
  // damaged built-in model: must fall back by itself and still read
  await pg.evaluate(() => window.liPP.stop()); await pg.evaluate(() => window.liPP.prep()); await pg.evaluate(() => window.liPP._break()); const r1 = await read(pages[0], 'ar'); const r1b = await read(pages[0], 'ar');
  ok('damaged built-in model: page is still read (automatic fallback)', r1.md.length > 100 && r1b.md.length > 100, 'chars ' + r1.md.length + ' / ' + r1b.md.length);
  ok('no uncaught JavaScript errors', errs.length === 0, errs.join(' | '));
  fs.writeFileSync('pp-web-model-report.json', JSON.stringify(R, null, 1)); await b.close(); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(2); });
