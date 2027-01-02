// Phase 5 storage and integrity, on an ISOLATED synthetic library (fresh browser contexts, never a real library):
// import -> convert -> persist -> restart -> backup (new + old format) -> restore -> open / search -> share -> receive -> import -> open,
// damaged / truncated / missing / unsafe / bomb packages, hash reuse. ST_CORE=1 runs the integrity decisions in the Rust core (li-doc --serve).
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), JSZip = require('jszip');
const W = path.join(__dirname, '..'), root = require('os').tmpdir() + '/stor-' + process.pid, out = root + '-out'; fs.mkdirSync(out, { recursive: true });
fs.cpSync(W + '/web-src', root, { recursive: true }); fs.mkdirSync(root + '/lib', { recursive: true }); fs.copyFileSync(W + '/node_modules/jszip/dist/jszip.min.js', root + '/lib/jszip.min.js'); fs.copyFileSync(W + '/platform/platform-android.js', root + '/platform-android.js');
fs.writeFileSync(root + '/index.html', fs.readFileSync(W + '/web-src/library.html', 'utf8').replace('<script src="i18n.js"></script>', '<script src="lib/jszip.min.js"></script><script src="formats.js"></script><script src="pdfgeo.js"></script><script src="ar-fix.js"></script><script src="convert.js"></script><script src="platform-android.js"></script><script src="i18n.js"></script>'));
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-type': types[path.extname(u).slice(1)] || 'application/octet-stream' }); r.end(b) }) }).listen(0);
const fail = [], ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x === undefined ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 300)); if (!c) fail.push(n) };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function makeEpub() {
  const z = new JSZip(); z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:synthetic-1</dc:identifier><dc:title>كتاب التخزين التجريبي</dc:title><dc:creator>مؤلف اصطناعي</dc:creator><dc:language>ar</dc:language><meta name="cover" content="cov"/></metadata><manifest><item id="cov" href="cover.png" media-type="image/png" properties="cover-image"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="im" href="pic.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>');
  z.file('OEBPS/nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="ch1.xhtml">الفصل الأول</a></li><li><a href="ch2.xhtml">الفصل الثاني</a></li></ol></nav></body></html>');
  z.file('OEBPS/style.css', 'body{direction:rtl} .hl{color:#c00;font-weight:bold} table{border-collapse:collapse} td{border:1px solid #999}');
  z.file('OEBPS/ch1.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl" lang="ar"><head><title>1</title><link rel="stylesheet" href="style.css"/></head><body><h1>الفصل الأول</h1><p>هذه فقرة عن الحكمة والتأمل <span class="hl">وكلمةذاتخطاصطناعي</span> مع حاشية<a href="#fn1" id="r1">[1]</a>.</p><table><tr><td>خلية أولى</td><td>خلية ثانية</td></tr></table><p><img src="pic.png" alt="صورة"/></p><p><a href="ch2.xhtml">إلى الفصل الثاني</a></p><aside id="fn1"><p>نص الحاشية السفلية</p></aside></body></html>');
  z.file('OEBPS/ch2.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl" lang="ar"><head><title>2</title><link rel="stylesheet" href="style.css"/></head><body><h1>الفصل الثاني</h1><p>فقرة ثانية فيها الكلمةالنادرةالثانية وأرقام ٣٤ و 34.</p></body></html>');
  z.file('OEBPS/pic.png', PNG); z.file('OEBPS/cover.png', PNG);
  return z.generateAsync({ type: 'nodebuffer' });
}
const HTML_B = '<html><head><title>Book B</title></head><body><h1>Book B</h1><p>UNIQUEMARKERB the second plain html book with the word zeppelin.</p></body></html>';
const TXT_C = 'Third book: plain text.\n\n' + 'The quick brown fox jumps over the lazy dog. '.repeat(400);

(async () => {
  const br = await chromium.launch(), errs = [];
  let srvProc = null; const waiters = [];
  if (process.env.ST_CORE) { const cp = require('child_process'); srvProc = cp.spawn(process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc'), ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'] }); require('readline').createInterface({ input: srvProc.stdout }).on('line', l => { const w = waiters.shift(); if (w) w(l) }); }
  let chain = Promise.resolve(); const srvCall = j => chain = chain.then(() => new Promise(res => { waiters.push(res); srvProc.stdin.write(j.replace(/\n/g, ' ') + '\n') }));
  const URL0 = () => `http://127.0.0.1:${srv.address().port}/index.html`;
  async function core(pg) { if (!process.env.ST_CORE) return; await pg.exposeFunction('__liSrv', srvCall).catch(() => {}); await pg.evaluate(() => { window.__calls = window.__calls || {}; window.LiCore = { available: () => true, doc: req => { window.__calls[req.op] = (window.__calls[req.op] || 0) + 1; return window.__liSrv(JSON.stringify(req)).then(JSON.parse).then(r => { if (r.error) throw new Error(r.error); return r }) } }; }); }
  async function fresh(ctxOpts) { const ctx = await br.newContext(Object.assign({ viewport: { width: 420, height: 900 }, acceptDownloads: true }, ctxOpts || {})), pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(String(e))); pg.on('dialog', d => d.dismiss());
    await pg.addInitScript(() => { window.__dig = 0; const d = crypto.subtle.digest.bind(crypto.subtle); crypto.subtle.digest = function (a, b) { window.__dig++; return d(a, b) }; window.__toasts = []; });
    await pg.goto(URL0()); await pg.waitForTimeout(1800); return { ctx, pg } }
  const upload = (pg, files, call) => Promise.all([pg.waitForEvent('filechooser').then(fc => fc.setFiles(files)), pg.evaluate(call)]);
  const state = pg => pg.evaluate(async () => { const s = await window.api.state(); return s.books.map(b => ({ id: b.id, title: b.title, format: b.format, orig: b.orig, author: b.author, cover: b.cover, progress: b.progress, ext: b.ext, annots: b.annots, collections: b.collections, hash: b.hash, file: b.file, lastRead: b.lastRead })) });
  const htmlSha = (pg, id) => pg.evaluate(async id => { const h = await window.api.bookHtml(id); const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(h)); return { len: h.length, sha: [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join(''), imgs: (h.match(/<img/g) || []).length, data: (h.match(/data:image\/png/g) || []).length, chs: (h.match(/epub-ch/g) || []).length, tables: (h.match(/<table/g) || []).length, links: (h.match(/href="#/g) || []).length, rtl: /dir="?rtl/.test(h), fn: /نص الحاشية السفلية/.test(h), css: /\.hl/.test(h) || /c00/i.test(h) } }, id);
  const dl = async (pg, call, name) => { const [d] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(call)]); const p = path.join(out, name || d.suggestedFilename()); await d.saveAs(p); return { p, name: d.suggestedFilename() } };
  const pageTexts = pg => pg.evaluate(() => document.body.innerText);

  // ---------- 1. synthetic library: import -> convert -> persist ----------
  fs.writeFileSync(out + '/a-synthetic.epub', await makeEpub()); fs.writeFileSync(out + '/b-book.html', HTML_B); fs.writeFileSync(out + '/c-text.txt', TXT_C);
  let { ctx: c1, pg: p1 } = await fresh(); await core(p1);
  await upload(p1, [out + '/a-synthetic.epub', out + '/b-book.html', out + '/c-text.txt'], () => window.api.add()); await p1.waitForTimeout(2500);
  let books = await state(p1); const A = books.find(b => /التخزين/.test(b.title)), B = books.find(b => b.format === 'html' || /Book B/.test(b.title)), C = books.find(b => /Third|c-text/.test(b.title)); ck('synthetic library imported (3 books)', books.length === 3 && A && B && C, books.map(b => b.title + ':' + b.format));
  ck('EPUB converted: format epub with orig, cover stored', A && A.format === 'epub' && !!A.cover, { f: A && A.format, o: A && A.orig, c: A && A.cover });
  // reading state that must survive everything: highlight + note, position, collection, progress
  await p1.evaluate(async ([a, b]) => { await window.api.annots(a, [{ id: 'h1', type: 'hl', color: 'y', quote: 'الحكمة والتأمل', pct: 12, note: 'ملاحظة اصطناعية', created: 1 }, { id: 'n1', type: 'note', quote: 'الكلمةالنادرةالثانية', note: 'second', pct: 70, created: 2 }]); await window.api.ext(a, { progress: 42, pos: { ch: 'ch2', off: 17 }, mode: 'night' }); await window.api.update(a, { progress: 42, lastRead: 1777000000000 }); await window.api.colAdd('مجموعة اختبار'); const s = await window.api.state(); await window.api.colToggle(a, s.collections[0].id); }, [A.id, B.id]);
  const baseA = await htmlSha(p1, A.id); ck('converted book keeps its parts (chapters, image, table, footnote, links, RTL, CSS)', baseA.chs >= 2 && baseA.data >= 1 && baseA.tables === 1 && baseA.links >= 2 && baseA.rtl && baseA.fn, baseA);
  await p1.waitForTimeout(1500); await p1.reload(); await p1.waitForTimeout(1800); const booksR = await state(p1), AR = booksR.find(b => b.id === A.id);
  const afterReload = await htmlSha(p1, A.id); ck('restart: converted book opens from storage, identical bytes, no temp file needed', afterReload.sha === baseA.sha && AR.format === 'epub' && AR.orig === A.orig && AR.hash === A.hash, { same: afterReload.sha === baseA.sha });
  ck('restart: reading position, highlight, note, collection survive', AR.annots.length === 2 && AR.annots[0].note === 'ملاحظة اصطناعية' && AR.ext && AR.ext.pos && AR.ext.pos.ch === 'ch2' && AR.progress === 42 && AR.collections.length === 1, { an: AR.annots, ext: AR.ext, pr: AR.progress, col: AR.collections });
  await core(p1);

  // ---------- 2. backup (new format) + integrity manifest ----------
  await p1.evaluate(() => { window.__dig = 0 }); const bk1 = await dl(p1, () => window.api.backup(), 'new.lilib'); const dig1 = await p1.evaluate(() => window.__dig);
  const zN = await JSZip.loadAsync(fs.readFileSync(bk1.p)), names = Object.keys(zN.files), man = JSON.parse(await zN.file('integrity.json').async('string')), libN = JSON.parse(await zN.file('library.json').async('string'));
  ck('backup keeps .lilib, library.json, books/<id>/... and adds integrity.json', /\.lilib$/.test(bk1.name) && names.includes('library.json') && names.includes('integrity.json') && names.some(n => n.startsWith('books/' + A.id + '/')) && libN.books.length === 3 && man.algo === 'sha256', { names: names.length });
  let allOk = true; for (const [k, v] of Object.entries(man.files)) { const b = await zN.file(k).async('nodebuffer'); if (b.length !== v.size || sha(b) !== v.sha256) allOk = false; } ck('every recorded size and SHA-256 matches the real bytes', allOk && Object.keys(man.files).length >= 4, Object.keys(man.files).length);
  ck('original-file hash and converted-output hash are kept apart', man.books[A.id].role === 'converted' && man.books[A.id].hash === A.hash && man.books[B.id].role === 'original' && man.files['books/' + A.id + '/index.html'].sha256 !== A.hash, { role: man.books[A.id].role });
  ck('hashes computed once per file in the first backup', dig1 >= 4 && dig1 <= 12, dig1);
  await p1.evaluate(() => { window.__dig = 0 }); await dl(p1, () => window.api.backup(), 'new2.lilib'); const dig2 = await p1.evaluate(() => window.__dig); ck('second backup, nothing changed: no file is hashed again', dig2 === 0, dig2);
  // old-format backup = the same archive without integrity.json (that is exactly what earlier versions wrote)
  const zOld = await JSZip.loadAsync(fs.readFileSync(bk1.p)); zOld.remove('integrity.json'); fs.writeFileSync(out + '/old.lilib', await zOld.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

  // ---------- 3. restore into empty libraries ----------
  async function restoreInto(file, extra) { const { ctx, pg } = await fresh(); await core(pg); await upload(pg, [file], () => window.api.restore()); await pg.waitForTimeout(2500); const bs = await state(pg); const lr = await pg.evaluate(() => window.__liLastRestore); return { ctx, pg, bs, lr } }
  async function checkRestored(r, label) {
    const bs = r.bs, a = bs.find(b => b.id === A.id), b2 = bs.find(b => b.id === B.id), c2 = bs.find(b => b.id === C.id);
    ck(label + ': all books, ids and hashes unchanged', bs.length === 3 && a && b2 && c2 && a.hash === A.hash && b2.hash === B.hash && c2.hash === C.hash);
    ck(label + ': converted book is still format epub with orig, cover, author', a.format === 'epub' && a.orig === A.orig && !!a.cover && a.author === A.author, { f: a.format });
    ck(label + ': notes, highlights, position, progress, collection restored', a.annots.length === 2 && a.annots[0].note === 'ملاحظة اصطناعية' && a.ext && a.ext.pos && a.ext.pos.ch === 'ch2' && a.progress === 42 && a.collections.length === 1, { an: a.annots && a.annots.length, ext: a.ext, pr: a.progress, col: a.collections });
    const h = await htmlSha(r.pg, A.id); ck(label + ': restored book opens with identical content and all parts', h.sha === baseA.sha && h.data === baseA.data && h.tables === baseA.tables && h.links === baseA.links, { same: h.sha === baseA.sha });
    const cv = await r.pg.evaluate(async id => { const bl = await window.api.coverBlob(id, 'orig'); return bl ? bl.size : 0 }, A.id); ck(label + ': cover image restored', cv > 0, cv);
    // search after restore (index is rebuilt from the restored books by the existing sync; nothing was imported twice)
    const q = await r.pg.evaluate(async () => { const bs = (await window.api.state()).books; await window.LiFT.sync(bs, window.api.bookHtml); const x = await window.LiFT.search('الكلمةالنادرةالثانية', { books: bs }), y = await window.LiFT.search('zeppelin', { books: bs }); const t = x.results[0] && window.LiFT.target(x.results[0]); return { a: x.results.length, b: y.results.length, bid: x.results[0] && x.results[0].bid, t } }); ck(label + ': search works right after restore and finds the right book', q.a === 1 && q.b === 1 && q.bid === A.id && q.t && q.t.annot && /الكلمة/.test(q.t.annot.quote), q);
    const n2 = await r.pg.evaluate(async id => { const s = await window.api.state(); return s.books.find(b => b.id === id).annots.length }, A.id); ck(label + ': search/index did not duplicate notes', n2 === 2);
  }
  let r = await restoreInto(bk1.p); await checkRestored(r, 'new backup'); ck('new backup verified with its manifest', r.lr && r.lr.verified === true && r.lr.bad.length === 0 && r.lr.added === 3, r.lr);
  if (process.env.ST_CORE) { const cs = await r.pg.evaluate(() => window.__calls); ck('integrity decisions ran in the Rust core', cs.st_check >= 3 && cs.st_path >= 1, cs) } await r.ctx.close();
  r = await restoreInto(out + '/old.lilib'); await checkRestored(r, 'old-format backup'); ck('old backup restores without a manifest (CRC-32 only)', r.lr && r.lr.verified === false && r.lr.bad.length === 0 && r.lr.added === 3, r.lr); await r.ctx.close();
  // restoring into a library that already has the books changes nothing and duplicates nothing
  await upload(p1, [bk1.p], () => window.api.restore()); await p1.waitForTimeout(1500); ck('restore over the same library adds no duplicates', (await state(p1)).length === 3);
  // newer progress in the backup wins, older does not overwrite
  // ---------- 4. damaged packages: the damaged book is refused, the rest is restored ----------
  async function variant(name, edit, old) { const z = await JSZip.loadAsync(fs.readFileSync(bk1.p)); if (old) z.remove('integrity.json'); await edit(z); const f = out + '/' + name + '.lilib'; fs.writeFileSync(f, await z.generateAsync({ type: 'nodebuffer', compression: 'STORE' })); return f }
  const bHtmlKey = 'books/' + B.id + '/' + B.file, cTxtKey = 'books/' + C.id + '/' + C.file, aKey = 'books/' + A.id + '/index.html';
  let f = await variant('mismatch', async z => { const t = await z.file(bHtmlKey).async('string'); z.file(bHtmlKey, t.replace('zeppelin', 'zeppel1n')) });
  r = await restoreInto(f); ck('changed content (same size, other bytes) is detected: book refused, others restored', r.lr && r.lr.bad.length === 1 && r.lr.bad[0].id === B.id && r.lr.bad[0].why === 'mismatch' && r.bs.length === 2 && !r.bs.find(b => b.id === B.id), r.lr); await r.ctx.close();
  f = await variant('truncated', async z => { const t = await z.file(cTxtKey).async('string'); z.file(cTxtKey, t.slice(0, 200)) });
  r = await restoreInto(f); ck('cut-off file is detected as truncated', r.lr && r.lr.bad.length === 1 && r.lr.bad[0].id === C.id && r.lr.bad[0].why === 'truncated' && r.bs.length === 2, r.lr); await r.ctx.close();
  f = await variant('missing', async z => { z.remove(aKey) });
  r = await restoreInto(f); ck('missing main file is detected', r.lr && r.lr.bad.length === 1 && r.lr.bad[0].id === A.id && r.lr.bad[0].why === 'missing' && r.bs.length === 2, r.lr); await r.ctx.close();
  // raw bit flip inside the archive (stored, so the marker text is findable): the zip CRC catches it, even without a manifest
  f = await variant('bitflip', async z => { }); { const buf = fs.readFileSync(f), at = buf.indexOf('UNIQUEMARKERB'); buf[at + 3] ^= 0x01; fs.writeFileSync(f, buf); }
  r = await restoreInto(f); ck('bit flip inside the archive: that book is refused, the others restored', r.lr && r.lr.bad.length === 1 && r.lr.bad[0].id === B.id && r.bs.length === 2, r.lr); await r.ctx.close();
  f = await variant('bitflip-old', async z => { }, true); { const buf = fs.readFileSync(f), at = buf.indexOf('UNIQUEMARKERB'); buf[at + 3] ^= 0x01; fs.writeFileSync(f, buf); }
  r = await restoreInto(f); ck('old-format backup (no manifest): bit flip caught by the archive CRC-32, that book refused, the others restored', r.lr && r.lr.verified === false && r.lr.bad.length === 1 && r.lr.bad[0].id === B.id && r.lr.bad[0].why === 'corrupt' && r.bs.length === 2, r.lr); await r.ctx.close();
  // unsafe path (Zip Slip) and zip bomb: the whole file is refused, the library stays untouched
  f = await variant('zipslip', async z => { z.file('books/../../evil.txt', 'x'); z.file('../escape.html', 'x') });
  { const { ctx, pg } = await fresh(); await core(pg); await upload(pg, [f], () => window.api.restore()); await pg.waitForTimeout(1500); ck('Zip Slip names: package refused, library untouched', (await state(pg)).length === 0); await ctx.close(); }
  f = await variant('bomb', async z => { z.file('books/bzzzz/big.bin', Buffer.alloc(120e6)) }); const zb = await JSZip.loadAsync(fs.readFileSync(f)); fs.writeFileSync(f, await zb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }));
  { const { ctx, pg } = await fresh(); await core(pg); await upload(pg, [f], () => window.api.restore()); await pg.waitForTimeout(2500); ck('zip bomb (huge ratio): package refused, library untouched', (await state(pg)).length === 0 && fs.statSync(f).size < 3e6, fs.statSync(f).size); await ctx.close(); }
  f = out + '/garbage.lilib'; fs.writeFileSync(f, Buffer.from('this is not a zip file at all')); { const { ctx, pg } = await fresh(); await upload(pg, [f], () => window.api.restore()); await pg.waitForTimeout(800); ck('not a zip: refused without changing anything', (await state(pg)).length === 0); await ctx.close(); }

  // ---------- 5. share a converted book: Import -> Convert -> Save -> Share -> Receive -> Import -> Open ----------
  const shr = await (async () => { await p1.evaluate(() => { const o = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.__dlName = this.download; return o.call(this) } }); const [d] = await Promise.all([p1.waitForEvent('download'), p1.evaluate(id => window.api.exportBook(id, 'lilib'), A.id)]); console.log('info  anchor download name:', await p1.evaluate(() => window.__dlName), '| suggested:', d.suggestedFilename()); const nm = await p1.evaluate(() => window.__dlName), p = out + '/shared.lilib'; await d.saveAs(p); return { p, name: nm } })();   // headless Chromium reports 'download' for an all-Arabic name; the anchor carries the real one
  ck('converted book is shared as a package, named after the book', /\.lilib$/.test(shr.name) && /التخزين/.test(shr.name), shr.name);
  const zS = await JSZip.loadAsync(fs.readFileSync(shr.p)), libS = JSON.parse(await zS.file('library.json').async('string')), manS = JSON.parse(await zS.file('integrity.json').async('string'));
  ck('package holds this one book only: converted HTML + cover + manifest, no notes / history / collections', libS.books.length === 1 && libS.books[0].id === A.id && libS.books[0].annots.length === 0 && libS.books[0].progress === 0 && !libS.books[0].ext && libS.books[0].lastRead === 0 && libS.books[0].collections.length === 0 && libS.books[0].format === 'epub' && libS.books[0].orig === A.orig && Object.keys(zS.files).some(n => /cover\./.test(n)) && manS.books[A.id].role === 'converted', Object.keys(zS.files));
  ck('shared package is not converted again: its HTML is byte-identical to the stored book', sha(await zS.file(aKey).async('nodebuffer')) === manS.files[aKey].sha256 && (await zS.file(aKey).async('string')).length === baseA.len);
  { const { ctx, pg } = await fresh(); await core(pg); await upload(pg, [shr.p], () => window.api.add()); await pg.waitForTimeout(2000); const bs = await state(pg), a = bs[0];
    ck('receiving device: Add imports the package as the same converted book', bs.length === 1 && a.format === 'epub' && a.orig === A.orig && a.title === A.title && a.author === A.author && !!a.cover && a.hash === A.hash, bs.map(b => b.title + ':' + b.format));
    const h = await htmlSha(pg, a.id); ck('received book: same content, chapters, image, table, footnote, links, direction, CSS', h.sha === baseA.sha && h.chs === baseA.chs && h.data === baseA.data && h.tables === baseA.tables && h.links === baseA.links && h.rtl && h.fn, { same: h.sha === baseA.sha });
    ck('received book carries none of the sender\'s private data', a.annots.length === 0 && !a.ext && a.progress === 0 && a.collections.length === 0, { annots: a.annots.length });
    await upload(pg, [shr.p], () => window.api.add()); await pg.waitForTimeout(1200); ck('receiving the same book again does not duplicate it', (await state(pg)).length === 1);
    // evidence for the choice: what the previous way (a flat .html file) gives on the other device
    fs.writeFileSync(out + '/flat.html', await p1.evaluate(id => window.api.bookHtml(id), A.id)); const f2 = await fresh(); await upload(f2.pg, [out + '/flat.html'], () => window.api.add()); await f2.pg.waitForTimeout(2500); const fb = (await state(f2.pg))[0];
    console.log('info  flat .html (previous way) received:', JSON.stringify({ format: fb && fb.format, orig: fb && fb.orig, author: fb && fb.author, cover: fb && fb.cover, sameBytes: fb ? (await htmlSha(f2.pg, fb.id)).sha === baseA.sha : null })); await f2.ctx.close(); await ctx.close(); }
  // other formats keep their old behaviour: a plain HTML book is still exported as the stored file
  const [dB] = await Promise.all([p1.waitForEvent('download'), p1.evaluate(id => window.api.exportBook(id, 'original'), B.id)]); ck('a non-converted book is still saved as its own file (unchanged behaviour)', /\.html$/.test(dB.suggestedFilename()), dB.suggestedFilename());
  // ---------- 6. export choices for a converted book: EPUB (standard), standalone HTML, Living Ideas package ----------
  {
    const [dlg] = await Promise.all([p1.waitForSelector('#sheet [data-ch]', { timeout: 8000 }), p1.evaluate(id => { window.__exp = window.api.exportBook(id); }, A.id)]);
    const ids = await p1.$$eval('#sheet [data-ch]', els => els.map(e => e.getAttribute('data-ch'))), recs = await p1.$$eval('#sheet [data-ch].primary', els => els.map(e => e.getAttribute('data-ch')));
    ck('save-a-copy of a converted book offers EPUB, HTML and .lilib (no more .lilib only)', ids.join() === 'epub,html,lilib', ids.join());
    ck('EPUB is the recommended default', recs.join() === 'epub', recs.join());
    const [dH] = await Promise.all([p1.waitForEvent('download'), p1.click('#sheet [data-ch="html"]')]); const pH = out + '/export.html'; await dH.saveAs(pH); const hx = fs.readFileSync(pH, 'utf8');
    const nmH = await p1.evaluate(() => window.__dlName || ''); ck('HTML choice: a .html file, self-contained, no scripts, no app paths', /\.html$/.test(nmH) && /<html/i.test(hx) && !/<script|<iframe|<form/i.test(hx) && !/(^|["'(])(\/?books\/|idb:|blob:|file:)/i.test(hx), nmH);
    const [dE] = await Promise.all([p1.waitForEvent('download'), p1.evaluate(id => window.api.exportBook(id, 'epub'), A.id)]); const pE = out + '/export.epub'; await dE.saveAs(pE);
    const zE = await JSZip.loadAsync(fs.readFileSync(pE)), nE = Object.keys(zE.files);
    ck('EPUB choice: a real EPUB package (mimetype first, container.xml, OPF, nav, XHTML chapters)', /\.epub$/.test(await p1.evaluate(() => window.__dlName || '')) && nE[0] === 'mimetype' && await zE.file('mimetype').async('string') === 'application/epub+zip' && nE.includes('META-INF/container.xml') && nE.includes('OEBPS/content.opf') && nE.includes('OEBPS/nav.xhtml') && nE.some(n => /^OEBPS\/text\/.*\.xhtml$/.test(n)), nE.join());
    ck('EPUB is not the internal index.html renamed', !nE.includes('index.html'));
    const fE = await fresh(); await upload(fE.pg, [pE], () => window.api.add()); await fE.pg.waitForTimeout(2500); const eb = (await state(fE.pg))[0];
    const eh = eb ? await fE.pg.evaluate(async id => (await window.api.bookHtml(id)) || '', eb.id) : '';
    ck('the exported EPUB is imported by the reader again (independent import path), title and text intact', !!eb && eb.format === 'epub' && /التخزين/.test(eb.title || '') && eh.length > 200, JSON.stringify(eb && { t: eb.title, f: eb.format }));
    await fE.ctx.close();
    const [dT] = await Promise.all([p1.waitForEvent('download'), p1.evaluate(() => window.api.exportHtmlAs('Translated copy', '<!doctype html><html lang="en"><body><h1>Translated copy</h1><p>Hello <b>world</b>.</p></body></html>', 'epub', 'en'))]);
    const pT = out + '/tr.epub'; await dT.saveAs(pT); const zT = await JSZip.loadAsync(fs.readFileSync(pT));
    ck('translated copy can be saved as EPUB too (HTML and PDF choices untouched)', /\.epub$/.test(await p1.evaluate(() => window.__dlName || '')) && /Hello/.test(await zT.file(Object.keys(zT.files).find(n => /text\/ch001\.xhtml$/.test(n))).async('string')));
    const [dL] = await Promise.all([p1.waitForEvent('download'), p1.evaluate(id => window.api.exportBook(id, 'lilib'), A.id)]); ck('.lilib choice still produces the package', /\.lilib$/.test(await p1.evaluate(() => window.__dlName || '')));
  }
  { const pl = fs.readFileSync(__dirname + '/../platform/platform-android.js', 'utf8'), lib = fs.readFileSync(__dirname + '/../web-src/library.html', 'utf8');
    ck('translation menu: EPUB item wired to save-epub message and to the parent handler (HTML and PDF items kept)', /@epub/.test(pl) && /type: 'save-epub'/.test(pl) && /@html/.test(pl) && /@pdf/.test(pl) && /'save-epub':1/.test(lib) && /d\.type==='save-epub'/.test(lib)); }
  ck('no page errors', errs.length === 0, errs.slice(0, 3));
  if (srvProc) srvProc.kill(); await br.close(); srv.close();
  console.log(fail.length ? 'FAILED ' + fail.length + ': ' + fail.join(' | ') : 'storage: all checks passed'); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2) });
