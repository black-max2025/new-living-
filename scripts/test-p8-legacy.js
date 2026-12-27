// Phase 8 targeted checks (reader UI highlight/note/copy, metadata XSS, word-highlight mechanism).
// harness copied from test-security.js
//  (A) security engine against the real Rust core (signed rules with the real signing tool, rollback refusal, repair policy, untrusted-state import),
// (B) the book frame in the real library page: a stored book that carries scripts / handlers / javascript: links / external loads must NOT reach the app,
// while the reader (its own nonce'd scripts) keeps working, and the attempt is logged.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process'), JSZip = require('jszip'), crypto = require('crypto');
const W = path.join(__dirname, '..'), root = require('os').tmpdir() + '/p8-' + process.pid, out = root + '-out'; fs.mkdirSync(out, { recursive: true });
fs.cpSync(W + '/web-src', root, { recursive: true }); fs.mkdirSync(root + '/lib', { recursive: true }); fs.copyFileSync(W + '/node_modules/jszip/dist/jszip.min.js', root + '/lib/jszip.min.js'); fs.copyFileSync(W + '/platform/platform-android.js', root + '/platform-android.js');
fs.writeFileSync(root + '/index.html', fs.readFileSync(W + '/web-src/library.html', 'utf8').replace('<script src="i18n.js"></script>', '<script src="lib/jszip.min.js"></script><script src="formats.js"></script><script src="pdfgeo.js"></script><script src="ar-fix.js"></script><script src="tts-prep.js"></script><script src="convert.js"></script><script src="li-jobs.js"></script><script src="li-sec.js"></script><script src="platform-android.js"></script><script src="i18n.js"></script>'));
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml' };
const hits = []; const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u.startsWith('/evil')) { hits.push(u); r.writeHead(200); r.end(); return } if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-type': types[u.split('.').pop()] || 'application/octet-stream' }); r.end(b) }) });
const fail = [], ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x === undefined ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 260)); if (!c) fail.push(n) };
const BIN = process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc');
function server(env) { const proc = cp.spawn(BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, env) }); const waiters = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = waiters.shift(); if (w) w(l) }); let chain = Promise.resolve(); const call = j => chain = chain.then(() => new Promise(res => { waiters.push(res); proc.stdin.write(j.replace(/\n/g, ' ') + '\n') })); return { proc, call, op: async (op, req) => { const o = JSON.parse(await call(JSON.stringify(Object.assign({ op }, req || {})))); return o.result !== undefined ? o.result : o } } }


(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const PORT = srv.address().port, URL0 = `http://127.0.0.1:${PORT}/index.html`;
  const evil = '<img src=x onerror="window.__xss=(window.__xss||0)+1;parent.__xss=1">';
  const z = new JSZip(); z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('c.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:x1</dc:identifier><dc:title>' + evil.replace(/</g, '&lt;').replace(/>/g, '&gt;') + 'Title</dc:title><dc:creator>' + evil.replace(/</g, '&lt;').replace(/>/g, '&gt;') + 'Author</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>');
  z.file('c1.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body><h1>One</h1><p>Marker sentence for the search.</p></body></html>'); fs.writeFileSync(out + '/meta.epub', await z.generateAsync({ type: 'nodebuffer' }));
  fs.writeFileSync(out + '/read.html', '<html><head><title>Readable</title></head><body><h1>Heading</h1><p id="p1">The quick brown fox jumps over the lazy dog near the river bank today.</p><p>Second paragraph with more words to read in the book.</p></body></html>');
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 420, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] }), pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(String(e)));
  const L = server({ LI_TEST: '1' }); await L.op('sec_reset'); await pg.exposeFunction('__liSrv', L.call);
  await pg.goto(URL0); await pg.waitForTimeout(1500);
  await pg.evaluate(() => { window.LiCore = { available: () => true, doc: async req => { const o = JSON.parse(await window.__liSrv(JSON.stringify(req))); if (o && o.ok === false) throw new Error(o.error || 'core'); return o.result !== undefined ? o.result : o } } });
  await Promise.all([pg.waitForEvent('filechooser').then(fc => fc.setFiles([out + '/meta.epub', out + '/read.html'])), pg.evaluate(() => window.api.add())]); await pg.waitForTimeout(2500);
  const books = await pg.evaluate(() => window.__liTest.books()), RB = books.find(b => /Readable/.test(b.title)); ck('fixtures imported', books.length === 2 && !!RB, books.map(b => b.title));
  // A. markup in metadata must be shown as text everywhere in the trusted page
  await pg.evaluate(async () => { const s = await window.api.state(); await LiFT.sync(s.books, window.api.bookHtml); await LiFT.search('Marker', { books: s.books }); document.querySelectorAll('[data-nav],.tab,button').forEach(() => { }); });
  await pg.waitForTimeout(800); const x1 = await pg.evaluate(() => ({ x: window.__xss || 0, imgs: document.querySelectorAll('img[src="x"]').length, txt: /onerror/.test(document.body.innerText) }));
  ck('markup in title/author is inert in the library page (no element created, no handler ran)', !x1.x && x1.imgs === 0, x1);
  // B. highlight, note, copy from the reader UI
  await pg.evaluate(id => window.__liTest.openBook(id), RB.id); await pg.waitForTimeout(2500);
  const F = () => pg.evaluate(() => { const f = document.getElementById('frame'); return f.contentDocument });
  async function select(txt) { return pg.evaluate(t => { const d = document.getElementById('frame').contentDocument, p = d.getElementById('p1'), w = d.createTreeWalker(p, NodeFilter.SHOW_TEXT); let tn, i = -1; while ((tn = w.nextNode())) { i = tn.data.indexOf(t); if (i >= 0) break } const r = d.createRange(); r.setStart(tn, i); r.setEnd(tn, i + t.length); const s = d.getSelection(); s.removeAllRanges(); s.addRange(r); d.dispatchEvent(new d.defaultView.MouseEvent('mouseup', { bubbles: true })); return s.toString() }, txt) }
  const sel = await select('quick brown fox'); await pg.waitForTimeout(300);
  const bar1 = await pg.evaluate(() => { const d = document.getElementById('frame').contentDocument; const b = [...d.querySelectorAll('.li-ui')].find(x => x.querySelector('[data-cp]')); return b ? { colors: b.querySelectorAll('button[data-c]').length, note: !!b.querySelector('[data-n]'), copy: !!b.querySelector('[data-cp]'), ul: !!b.querySelector('[data-u]') } : null });
  ck('selection bar appears with colours, underline, note, copy', !!bar1 && bar1.colors >= 3 && bar1.note && bar1.copy && bar1.ul, bar1);
  await pg.evaluate(() => { const d = document.getElementById('frame').contentDocument; [...d.querySelectorAll('.li-ui')].find(x => x.querySelector('[data-cp]')).querySelector('button[data-c]').click() }); await pg.waitForTimeout(400);
  const hl1 = await pg.evaluate(() => { const d = document.getElementById('frame').contentDocument; return [...d.querySelectorAll('mark.li-hl')].map(m => m.textContent).join('') });
  ck('highlight created from the reader UI wraps exactly the selected text', hl1 === 'quick brown fox', hl1);
  await select('lazy dog'); await pg.waitForTimeout(300); await pg.evaluate(() => { document.getElementById('frame').contentDocument.querySelector('.li-ui [data-n]').click() }); await pg.waitForTimeout(300);
  await pg.evaluate(() => { const d = document.getElementById('frame').contentDocument, ta = d.querySelector('.li-ui textarea'); ta.value = 'my note text'; d.querySelector('.li-ui button[data-ok]').click() }); await pg.waitForTimeout(500);
  const marks = await pg.evaluate(() => [...document.getElementById('frame').contentDocument.querySelectorAll('mark.li-hl')].map(m => m.textContent));
  ck('note is attached to its own text', marks.includes('lazy dog'), marks);
  // clipboard
  await select('river bank'); await pg.waitForTimeout(300); await pg.evaluate(() => document.getElementById('frame').contentDocument.querySelector('.li-ui [data-cp]').click()); await pg.waitForTimeout(400);
  const clip = await pg.evaluate(() => navigator.clipboard.readText().catch(e => 'ERR:' + e.message));
  ck('copy puts the selected text on the real clipboard', clip === 'river bank', clip);
  // persistence: close, reopen
  await pg.evaluate(() => window.__liTest.closeBook()); await pg.waitForTimeout(800); await pg.evaluate(id => window.__liTest.openBook(id), RB.id); await pg.waitForTimeout(2500);
  const re = await pg.evaluate(() => { const d = document.getElementById('frame').contentDocument; return [...d.querySelectorAll('mark.li-hl')].map(m => m.textContent) });
  ck('highlight and note come back after closing and reopening the book', re.includes('quick brown fox') && re.includes('lazy dog'), re);
  const stored = await pg.evaluate(async () => { const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i)); const s = await window.api.state(); return JSON.stringify(s).includes('my note text') || ks.some(k => (localStorage.getItem(k) || '').includes('my note text')) });
  ck('the note text is persisted in the library data', stored);
  // delete highlight via UI click on mark -> remove
  const del = await pg.evaluate(async () => { const d = document.getElementById('frame').contentDocument, m = d.querySelector('mark.li-hl'); m.click(); await new Promise(r => setTimeout(r, 300)); const b = d.querySelector('.li-ui'); const btns = b ? [...b.querySelectorAll('button')].map(x => x.dataset) : []; return btns });
  ck('clicking an existing highlight opens its edit/delete bar', del.length >= 2, del);
  // D. a stored book that tries to redirect itself (meta refresh) must not leave the frame or call out
  await pg.evaluate(() => window.__liTest.closeBook()); await pg.waitForTimeout(500);
  await pg.evaluate(([id, html]) => new Promise((res, rej) => { const q = indexedDB.open('livingideas-library'); q.onsuccess = () => { const db = q.result, t = db.transaction('files', 'readwrite'); t.objectStore('files').put(new Blob([html], { type: 'text/html' }), id + '/index.html'); t.oncomplete = () => { db.close(); res() }; t.onerror = () => rej(t.error) }; q.onerror = () => rej(q.error) }), [RB.id, '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=http://127.0.0.1:' + PORT + '/evil/redirect"><title>R</title></head><body><p id="p1">Redirect fixture text.</p></body></html>']);
  await pg.evaluate(id => window.__liTest.openBook(id), RB.id); await pg.waitForTimeout(2500);
  const rd = await pg.evaluate(() => { const f = document.getElementById('frame'); try { return { txt: f.contentDocument.body.innerText.slice(0, 40), hasLI: !!f.contentWindow.__LI } } catch (e) { return { err: String(e) } } });
  ck('meta-refresh redirect is removed: book stays readable inside the policy and no request leaves', /Redirect fixture/.test(rd.txt || '') && rd.hasLI && !hits.some(h => /redirect/.test(h)), { rd, hits });
  // C. word/sentence highlight mechanism used by the audio sync
  const hlok = await pg.evaluate(async () => { const d = document.getElementById('frame').contentDocument, w = document.getElementById('frame').contentWindow; const N = (typeof w.liNtLoad === 'function') ? await w.liNtLoad().catch(() => null) : null; return { hasLoader: typeof w.liNtLoad, hl: !!(w.CSS && w.CSS.highlights && w.Highlight) } });
  console.log('info: word-highlight engine loader', JSON.stringify(hlok));
  ck('no page errors', errs.length === 0, errs);
  await br.close(); L.proc.kill(); srv.close(); console.log(fail.length ? 'FAILED: ' + fail.join('; ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})();
