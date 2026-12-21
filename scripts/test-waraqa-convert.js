// The real "scanned PDF -> HTML" path of the Android app (convert.js -> pp-web.js -> pp-core.mjs -> Waraqa) in Chromium, on a phone that has
// never downloaded Paddle. Every request that leaves the local server is blocked and recorded: the Arabic book must convert with none.
// Run after "node scripts/prepare-www.js && cp scripts/waraqa-convert-test.html www/". Needs playwright + chromium.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..', 'www'), pages = path.join(__dirname, 'ocr-eval', 'pages', 'raw');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const names = ['modern_clean', 'two_columns'];
const words = (s) => String(s).normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
srv.listen(0, '127.0.0.1', async () => {
  const local = 'http://127.0.0.1:' + srv.address().port, b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), ctx = await b.newContext(), outside = [], logs = [];
  await ctx.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith(local) || u.startsWith('blob:') || u.startsWith('data:')) return r.continue(); outside.push(u); return r.abort(); });
  // a scanned PDF: each page is only a picture, there is no text layer
  const mk = await ctx.newPage();
  await mk.setContent('<style>@page{size:800px 1100px;margin:0}body{margin:0}img{display:block;width:800px;height:1099px;object-fit:contain;break-after:page}</style>' + names.map((n) => '<img src="data:image/png;base64,' + fs.readFileSync(path.join(pages, n + '.png')).toString('base64') + '">').join(''));
  const pdf = await mk.pdf({ width: '800px', height: '1100px', printBackground: true });
  const pg = await ctx.newPage();
  pg.on('console', (m) => { const t = m.text(); logs.push(t); if (/li-ocr|OCR/.test(t)) console.log('  app log: ' + t.slice(0, 200)); });
  pg.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
  await pg.goto(local + '/waraqa-convert-test.html');
  const r = await pg.evaluate(async (b64) => {
    const asked = [], labels = []; window.__liAsk = (t, body) => { asked.push(t); return Promise.resolve(false); };
    const buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer, t0 = Date.now();
    const before = await window.liPP.have();
    const out = await window.__FMT.pdfToHtml(buf, 'scan.pdf', (p, l) => { if (l && labels[labels.length - 1] !== l) labels.push(l); }, { ocr: true });
    return { before, after: await window.liPP.have(), asked, labels, ocr: out.ocr, html: out.html, sec: Math.round((Date.now() - t0) / 1000) };
  }, pdf.toString('base64'));
  console.log('  progress labels: ' + r.labels.join(' | '));
  const text = r.html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' '), got = new Set(words(text));
  for (const n of names) {
    const want = words(JSON.parse(fs.readFileSync(path.join(__dirname, 'waraqa-tests', 'fixtures', 'rust-v1-' + n + '.json'))).lines.map((l) => l.text).join(' '));
    const hit = want.filter((w) => got.has(w)).length;
    ok(hit >= want.length * 0.9, `${n}: ${hit}/${want.length} words of the official Waraqa output are in the converted book`);
  }
  ok(r.ocr === true, 'the PDF was converted through the OCR path (' + r.sec + ' s)');
  ok(logs.some((l) => /page 1 read by Waraqa/.test(l)) && logs.some((l) => /page 2 read by Waraqa/.test(l)), 'log: both pages read by Waraqa');
  ok(r.labels.some((l) => /Waraqa/.test(l)) && !r.labels.some((l) => /PaddleOCR/.test(l)), 'progress shows Waraqa, never PaddleOCR');
  ok(r.before === false && r.after === false, 'Paddle was not on the device before, and was not downloaded');
  ok(outside.length === 0, 'no request left the device (' + outside.length + (outside.length ? ': ' + outside[0] : '') + ')');
  ok(r.asked.length === 0, 'the person was not asked to download anything (' + r.asked.join(', ') + ')');
  await b.close(); srv.close(); console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
});
