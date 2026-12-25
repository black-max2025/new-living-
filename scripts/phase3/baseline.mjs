// Phase 3.0 baseline harness: runs the CURRENT converters (no app change) on every fixture and records what they produce.
// usage: node scripts/phase3/baseline.mjs [fixturesDir] [outDir]
import fs from 'fs'; import path from 'path'; import http from 'http'; import crypto from 'crypto'; import os from 'os';
import { createRequire } from 'module'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url), { chromium } = require('playwright-core');
const W = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FX = path.resolve(process.argv[2] || 'build/phase3/fixtures'), OUT = path.resolve(process.argv[3] || 'build/phase3/baseline');
const only = process.env.ONLY ? process.env.ONLY.split(',') : null, SHOTS = process.env.NO_SHOTS ? false : true;
fs.mkdirSync(OUT, { recursive: true });
const root = path.join(os.tmpdir(), 'p3base-' + process.pid);
fs.cpSync(W + '/web-src', root, { recursive: true }); fs.mkdirSync(root + '/lib', { recursive: true });
fs.copyFileSync(W + '/node_modules/jszip/dist/jszip.min.js', root + '/lib/jszip.min.js'); fs.copyFileSync(W + '/platform/platform-android.js', root + '/platform-android.js');
let lib = fs.readFileSync(W + '/web-src/library.html', 'utf8');
const tags = ['lib/jszip.min.js', 'formats.js', 'pdfgeo.js', 'ar-fix.js', 'convert.js', 'platform-android.js'].filter(f => fs.existsSync(root + '/' + f)).map(f => `<script src="${f}"></script>`).join('');
if (!lib.includes('<script src="i18n.js"></script>')) throw new Error('library.html anchor changed');
fs.writeFileSync(root + '/index.html', lib.replace('<script src="i18n.js"></script>', '<script src="i18n.js"></script>' + tags));
const mime = { html: 'text/html', js: 'application/javascript', css: 'text/css', png: 'image/png', json: 'application/json' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-type': mime[u.split('.').pop()] || 'application/octet-stream' }); r.end(b) }) }).listen(0);
await new Promise(r => srv.on('listening', r)); const base = `http://127.0.0.1:${srv.address().port}/index.html`;
const man = JSON.parse(fs.readFileSync(FX + '/fixtures.json', 'utf8')), sha = b => crypto.createHash('sha256').update(b).digest('hex');
const br = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--enable-precise-memory-info', '--no-sandbox'] });

// in-page analysis of the stored HTML (runs in the browser)
const analyze = ([html, bookId]) => {
  const d = new DOMParser().parseFromString(html, 'text/html'), q = s => [...d.querySelectorAll(s)], txt = (d.body.innerText || d.body.textContent || '');
  const ids = new Set(q('[id]').map(e => e.id)), a = q('a[href]'), hrefs = a.map(e => e.getAttribute('href'));
  const int = hrefs.filter(h => h.startsWith('#')), ext = hrefs.filter(h => /^(https?:|mailto:)/i.test(h)), other = hrefs.filter(h => !h.startsWith('#') && !/^(https?:|mailto:)/i.test(h));
  const imgs = q('img'), srcs = imgs.map(i => i.getAttribute('src') || '');
  const all = q('*'), on = all.reduce((n, e) => n + [...e.attributes].filter(x => /^on/i.test(x.name)).length, 0);
  const rem = [...html.matchAll(/(?:src|href|action|data)=["'](https?:\/\/[^"']+)/gi)].map(m => m[1]);
  const remoteLoads = [...q('img[src],source[src],script[src],iframe[src],embed[src],video[src],audio[src],input[src]').map(e => e.getAttribute('src')), ...q('link[href]').map(e => e.getAttribute('href')), ...q('object[data]').map(e => e.getAttribute('data')), ...q('form[action]').map(e => e.getAttribute('action'))].filter(u => /^(https?:)?\/\//i.test(u || '')).length + (/url\(\s*["']?https?:/i.test(html) ? 1 : 0);
  const tocEls = q('#toc,.bk-toc,nav,#toc-list'), tocLinks = tocEls.flatMap(e => [...e.querySelectorAll('a[href^="#"]')]);
  const dirs = {}; q('[dir]').forEach(e => { const v = e.getAttribute('dir'); dirs[v] = (dirs[v] || 0) + 1 }); const langs = {}; q('[lang]').forEach(e => { const v = e.getAttribute('lang'); langs[v] = (langs[v] || 0) + 1 });
  const cnt = s => q(s).length, styleTxt = q('style').map(s => s.textContent).join('\n');
  const chs = q('.epub-ch'), chIds = chs.map(c => c.id);
  return {
    bytes: new Blob([html]).size, textLen: txt.length, textHead: txt.replace(/\s+/g, ' ').trim().slice(0, 160),
    chapters: chs.length, chapterIds: chIds.slice(0, 12), chapterIdsPattern: chIds.every(i => /^ch\d+$/.test(i)), chaptersLang: chs.map(c => c.getAttribute('lang')), chaptersDir: chs.map(c => c.getAttribute('dir')),
    headings: { h1: cnt('h1'), h2: cnt('h2'), h3: cnt('h3'), h4: cnt('h4'), h5: cnt('h5'), h6: cnt('h6'), total: cnt('h1,h2,h3,h4,h5,h6') },
    p: cnt('p'), li: cnt('li'), ul: cnt('ul'), ol: cnt('ol'), blockquote: cnt('blockquote'), pre: cnt('pre'), code: cnt('code'), hr: cnt('hr'),
    table: cnt('table'), tr: cnt('tr'), colspan: cnt('[colspan]'), rowspan: cnt('[rowspan]'), nestedTables: cnt('table table'),
    img: imgs.length, imgDataUri: srcs.filter(s => s.startsWith('data:')).length, imgRemote: srcs.filter(s => /^https?:/i.test(s)).length, imgDataPage: cnt('img[data-page]'), imgOther: srcs.filter(s => s && !s.startsWith('data:') && !/^https?:/i.test(s)).length, figure: cnt('figure'), figcaption: cnt('figcaption'), svg: cnt('svg'),
    links: { internal: int.length, internalBroken: int.filter(h => !ids.has(decodeURIComponent(h.slice(1)))).length, external: ext.length, other: other.length, otherSamples: other.slice(0, 5) },
    notesCandidates: { sup: cnt('sup'), noterefHref: cnt('a[href^="#"][epub\\:type],a[href^="#"].noteref'), footnoteIds: q('[id]').filter(e => /note|fn|footnote|endnote|bookmark/i.test(e.id)).length, aside: cnt('aside') },
    poem: { classPoem: cnt('[class*=poem],[class*=stanza],[class*=verse]'), brCount: cnt('br') },
    fmt: { b: cnt('b,strong'), i: cnt('i,em'), u: cnt('u'), s: cnt('s,del,strike'), sup: cnt('sup'), sub: cnt('sub'), mark: cnt('mark'), color: cnt('[style*="color"],font[color]'), fontFamily: cnt('[style*="font-family"]'), fontSize: cnt('[style*="font-size"]'), code: cnt('code') },
    unsafe: { styleTags: cnt('style'), styleAttrs: cnt('[style]'), classAttrs: cnt('[class]'), script: cnt('script'), onAttrs: on, iframe: cnt('iframe'), object: cnt('object'), embed: cnt('embed'), form: cnt('form,input,button,textarea,select'), metaRefresh: cnt('meta[http-equiv]'), jsHref: hrefs.filter(h => /^\s*javascript:/i.test(h)).length, dataHtmlHref: hrefs.filter(h => /^\s*data:text\/html/i.test(h)).length, linkRel: cnt('link'), remoteRefs: rem.length, remoteLoads, remoteSamples: rem.slice(0, 5), cssImport: /@import/i.test(styleTxt), cssRemoteUrl: /url\(\s*["']?https?:/i.test(styleTxt), positionFixed: /position\s*:\s*fixed/i.test(html) },
    toc: { tocId: !!d.querySelector('#toc'), bkToc: !!d.querySelector('.bk-toc'), navEls: cnt('nav'), tocListId: !!d.querySelector('#toc-list'), tocLinks: tocLinks.length, tocLinksBroken: tocLinks.filter(l => !ids.has(decodeURIComponent(l.getAttribute('href').slice(1)))).length },
    dir: dirs, lang: langs, rootDir: d.documentElement.getAttribute('dir'), bodyDir: d.body.getAttribute('dir'), mainBk: !!d.querySelector('main.bk'), liOrigData: !!d.querySelector('#li-orig-data,[id*=li-orig-data]'),
    cssPreserved: { pubmarkInStyle: /pubmark/.test(styleTxt), pubmarkInClass: cnt('.pubmark') }, dataPageOrder: imgs.map(i => i.getAttribute('data-page')).filter(Boolean)
  };
};

async function run(fx, askOcr) {
  const buf = fs.readFileSync(path.join(FX, fx.file)), ctx = await br.newContext({ viewport: { width: 900, height: 1100 } }), pg = await ctx.newPage(), res = { id: fx.id, file: fx.file, label: fx.label, askOcr, bytesIn: buf.length };
  const errs = [], logs = []; pg.on('pageerror', e => errs.push('pageerror: ' + String(e).slice(0, 300))); pg.on('crash', () => errs.push('crash')); pg.on('console', m => { if (m.type() === 'error') logs.push(m.text().slice(0, 200)) });
  await pg.addInitScript(ask => { window.LiNative = { speakBatch() {}, ttsCmd() {}, translate() {}, keepAlive() {}, audioSession() {}, online() { return false }, packs() {}, packGet() {}, packDel() {}, sleepTimer() {}, sleepLeft() { return 0 } }; window.__toasts = []; }, askOcr);
  if (process.env.FIG_BUDGET) await pg.addInitScript(b => { window.__liFigBudget = +b; }, process.env.FIG_BUDGET);
  if (NATIVE) await pg.exposeFunction('__liDocCli', docCli);
  await pg.goto(base); await pg.waitForFunction(() => window.api && typeof window.api.addFile === 'function', null, { timeout: 20000 }); await pg.waitForTimeout(400);
  if (NATIVE) await pg.evaluate(() => { window.LiCore = { available: () => true, doc: req => window.__liDocCli(JSON.stringify(req)).then(JSON.parse) }; });
  await pg.evaluate(ask => { window.__liImportOpts = () => Promise.resolve({ mode: 'html', tr: '' }); window.__liAsk = () => Promise.resolve(ask); window.api.onToast(m => window.__toasts.push(String(m))); window.__heap = 0; window.__hs = setInterval(() => { const m = performance.memory && performance.memory.usedJSHeapSize; if (m > window.__heap) window.__heap = m }, 20) }, askOcr);
  const heap0 = await pg.evaluate(() => performance.memory.usedJSHeapSize);
  const b64 = buf.toString('base64'); const t0 = Date.now();
  const imp = await Promise.race([pg.evaluate(async ([b64, name]) => {
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const f = new File([u], name);
    const before = new Set((await window.api.state()).books.map(b => b.id)); const t = performance.now(); let thrown = null;
    try { await window.api.addFile(f) } catch (e) { thrown = String(e && e.message || e) }
    const ms = performance.now() - t, st = await window.api.state(), nb = st.books.filter(b => !before.has(b.id));
    return { ms, thrown, book: nb[0] ? { id: nb[0].id, title: nb[0].title, format: nb[0].format, orig: nb[0].orig, keys: Object.keys(nb[0]), cover: !!nb[0].cover, author: nb[0].author || null } : null, nBooks: nb.length, toasts: window.__toasts.slice(), heapMax: window.__heap };
  }, [b64, fx.file]), new Promise(r => setTimeout(() => r({ timeout: true }), 120000))]);
  Object.assign(res, imp); res.wallMs = Date.now() - t0; res.heapStartMB = +(heap0 / 1048576).toFixed(1); res.heapPeakMB = imp.heapMax ? +(imp.heapMax / 1048576).toFixed(1) : null; delete res.heapMax;
  res.errors = errs.concat(logs.slice(0, 5)); res.impl = await pg.evaluate(() => window.__liLastImpl || 'js'); res.epubReport = await pg.evaluate(() => window.__liLastEpubReport || null);
  if (res.book) {
    const html = await pg.evaluate(async id => { try { const h = await window.api.bookHtml(id); return typeof h === 'string' ? h : (h && h.html) || '' } catch (e) { return '' } }, res.book.id);
    res.htmlSha = sha(html); res.metrics = await pg.evaluate(analyze, [html, res.book.id]); res.outputHtml = html.length > 0; if (process.env.DUMP_HTML) fs.writeFileSync(path.join(OUT, fx.id + '.html'), html);
    // phrases / order
    const text = await pg.evaluate(html => { const d = new DOMParser().parseFromString(html, 'text/html'); return d.body.textContent }, html), exp = fx.exp || {};
    if (exp.phrases) { res.phrasesFound = exp.phrases.filter(p => text.includes(p)).length; res.phrasesMissing = exp.phrases.filter(p => !text.includes(p)); }
    if (exp.ordered) { const pos = exp.ordered.map(p => text.indexOf(p)), ok = pos.every(x => x >= 0) && pos.every((x, i) => i === 0 || x > pos[i - 1]); res.orderOk = ok; if (!ok) res.orderPos = pos }
    if (Array.isArray(exp.headerFooter)) res.headerFooterSeen = exp.headerFooter.map(p => (text.split(p).length - 1));
    if (fx.format === 'html') res.storedByteIdentical = html === buf.toString('utf8') || null;
    if (fx.format === 'cbz') { // stored page order by hash
      res.cbz = await Promise.race([pg.evaluate(async id => { const items = await new Promise(r => { const o = indexedDB.open('livingideas-library'); o.onerror = () => r('err-open'); o.onsuccess = () => { try { const tx = o.result.transaction('files'), st = tx.objectStore('files'), out = []; const c = st.openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return; if (String(cur.key).startsWith(id + '/p/')) out.push([String(cur.key), cur.value]); cur.continue() }; tx.oncomplete = () => r(out); tx.onerror = () => r('err-tx') } catch (e) { r('err:' + e) } } }); if (!Array.isArray(items)) return items; items.sort((a, b) => a[0] < b[0] ? -1 : 1); const out = []; for (const [k, v] of items) { const ab = v instanceof Blob ? await v.arrayBuffer() : (v && v.buffer ? v.buffer : v); const h = await crypto.subtle.digest('SHA-256', ab); out.push([k, [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('')]) } return out }, res.book.id), new Promise(r => setTimeout(() => r('timeout'), 20000))]);
      if (Array.isArray(res.cbz)) { const byKey = Object.fromEntries(res.cbz), order = res.metrics.dataPageOrder.map(k => byKey[res.book.id + '/' + k]); res.cbzOrderMatchesExpected = JSON.stringify(order) === JSON.stringify(exp.pages); res.cbzStoredPages = res.cbz.length; delete res.cbz }
    }
    if (SHOTS && res.metrics.textLen > 0 && !res.metrics.imgDataPage) {
      try {
                const shot = await pg.evaluate(async id => { const l = await window.api.state(), b = l.books.find(x => x.id === id), s = await window.api.frameSrc(b); return s }, res.book.id);
        if (shot && (shot.srcdoc != null || shot.src)) { await pg.evaluate(s => { document.body.innerHTML = ''; window.__hs && clearInterval(window.__hs); const f = document.createElement('iframe'); f.id = 'shotf'; f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-modals allow-downloads allow-popups allow-forms'); f.style.cssText = 'width:880px;height:1080px;border:0;background:#fff'; if (s.srcdoc != null) f.srcdoc = s.srcdoc; else f.src = s.src; document.body.appendChild(f); window.__ran = false; window.addEventListener('message', e => { if (e.data && e.data.__ran) window.__ran = true }) }, shot); await pg.waitForTimeout(2500); res.readingReport = await pg.evaluate(() => window.__liLastReading || null); res.scriptsRanInFrame = await pg.evaluate(() => { try { const w = document.getElementById('shotf').contentWindow; return { ran: !!w.__ran, title: w.document.title, sandboxAttr: document.getElementById('shotf').getAttribute('sandbox') } } catch (e) { return 'cross-origin' } }); await pg.screenshot({ path: path.join(OUT, fx.id + (askOcr ? '.ocr' : '') + '.jpg'), type: 'jpeg', quality: 55 }); res.screenshot = fx.id + (askOcr ? '.ocr' : '') + '.jpg' }
      } catch (e) { res.screenshotError = String(e).slice(0, 200) }
    }
  }
  await ctx.close(); return res;
}

const NATIVE = process.env.LI_DOC === 'native', CLI = process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc');
const { spawn } = await import('child_process');
const docCli = json => new Promise((ok, no) => { const c = spawn(CLI, [], { stdio: ['pipe', 'pipe', 'pipe'] }); let o = '', e = ''; c.stdout.on('data', d => o += d); c.stderr.on('data', d => e += d); c.on('close', code => code === 0 ? ok(o.trim()) : no(new Error(e || 'li-doc exit ' + code))); c.stdin.end(json) });
const results = [];
for (const fx of man.fixtures) {
  if (only && !only.includes(fx.id)) continue;
  const scanned = /^pdf(scan|mixed)$/.test(fx.id);
  for (const ask of scanned ? [false, true] : [false]) {
    process.stdout.write(`${fx.id}${ask ? ' [ocr-ask]' : ''} … `); let r;
    try { r = await run(fx, ask) } catch (e) { r = { id: fx.id, file: fx.file, label: fx.label, askOcr: ask, harnessError: String(e).slice(0, 400) } }
    if (!r.harnessError && r.book && !ask && process.env.DETERMINISM) { const r2 = await run(fx, ask).catch(() => null); r.deterministic = r2 && r2.htmlSha === r.htmlSha }
    results.push(r); fs.writeFileSync(path.join(OUT, fx.id + (ask ? '.ocr' : '') + '.json'), JSON.stringify(r, null, 1));
    console.log(r.harnessError ? 'HARNESS ERROR ' + r.harnessError : r.timeout ? 'TIMEOUT' : r.book ? `ok ${Math.round(r.ms)} ms, ${r.metrics.chapters} ch, phrases ${r.phrasesFound ?? '-'}/${(fx.exp.phrases || []).length}` : `no book (${(r.thrown || r.toasts || []).toString().slice(0, 90)})`);
  }
}
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ generated: new Date().toISOString(), chrome: br.version(), node: process.version, results }, null, 1));
await br.close(); srv.close(); process.exit(0);
