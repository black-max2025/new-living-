// Android library page in desktop Chromium with a stubbed native bridge: statistics, timers, translation packs, online warning.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const root = require('os').tmpdir() + '/libt-' + process.pid, W = path.join(__dirname, '..');
fs.cpSync(W + '/web-src', root, { recursive: true }); fs.mkdirSync(root + '/lib', { recursive: true }); fs.copyFileSync(W + '/node_modules/jszip/dist/jszip.min.js', root + '/lib/jszip.min.js'); fs.copyFileSync(W + '/platform/platform-android.js', root + '/platform-android.js');
fs.writeFileSync(root + '/index.html', fs.readFileSync(W + '/web-src/library.html', 'utf8').replace('<script src="i18n.js"></script>', '<script src="lib/jszip.min.js"></script><script src="formats.js"></script><script src="pdfgeo.js"></script><script src="ar-fix.js"></script><script src="convert.js"></script><script src="platform-android.js"></script><script src="i18n.js"></script>')); const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-type': types[path.extname(u).slice(1)] || 'application/octet-stream' }); r.end(b) }) }).listen(0);
const fail = [], ck = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) fail.push(n) };
(async () => {
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 420, height: 900 } }), errs = [];
  pg.on('pageerror', e => errs.push(String(e))); pg.on('dialog', d => { global.__dlg = d.message(); d.dismiss() });
  await pg.addInitScript(() => { window.__calls = []; window.LiNative = { speakBatch() {}, ttsCmd() {}, translate() {}, keepAlive() {}, audioSession(t, p, a, b) { window.__calls.push('aus:' + p) }, online() { return false }, setOnline() { window.__calls.push('setOnline') },
    packs() { window.__calls.push('packs'); setTimeout(() => window.__liPacks(['ar', 'en']), 30) }, packGet(l) { window.__calls.push('get:' + l); setTimeout(() => window.__liPackEv(l, 'ok', ''), 30) }, packDel(l) { window.__calls.push('del:' + l); setTimeout(() => window.__liPackEv(l, 'del', ''), 30) },
    sleepTimer(m) { window.__calls.push('sleep:' + m); window.__sl = m ? Date.now() + m * 60000 : 0 }, sleepLeft() { return window.__sl ? Math.round((window.__sl - Date.now()) / 1000) : 0 } } });
  await pg.addInitScript(() => { window.__LI_TEST = true; });
  await pg.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await pg.waitForTimeout(2500);
  const SH = process.env.SHOTS ? W + '/docs/v4/shots' : '';
  await pg.evaluate(() => { window.__open = []; window.api.openUrl = (u) => window.__open.push(u); });
  await pg.evaluate(() => document.getElementById('srcBtn').click()); await pg.waitForTimeout(500);
  const n = await pg.$$eval('.bsrc', (e) => e.length), urls = await pg.$$eval('.bsrc [data-u]', (e) => e.map((x) => x.dataset.u));
  ck('book sources: six sources listed', n === 6, n);
  ck('book sources: all official links are https', urls.length === 6 && urls.every((u) => /^https:\/\//.test(u)));
  ck('book sources: warning that free is not always public domain', /ليس كل كتاب|public domain/.test(await pg.evaluate(() => document.getElementById('box').innerText)));
  await pg.click('[data-f="ar"]'); await pg.waitForTimeout(300); ck('book sources: filter by language', (await pg.$$eval('.bsrc', (e) => e.length)) === 2);
  await pg.click('.bsrc [data-u]'); ck('book sources: link goes to the external browser only', (await pg.evaluate(() => window.__open)).length === 1);
  if (SH) await pg.screenshot({ path: SH + '/phone-book-sources.png' });
  await pg.click('#no').catch(() => pg.keyboard.press('Escape')); await pg.waitForTimeout(300);
  // unified tools menu (html book)
  await pg.evaluate(() => { window.__LI_TEST.bar({ id: 'b1', format: 'html', title: 'Test' }); const R = document.getElementById('reader'); R.classList.add('on', 'bar', 'fix'); });
  ck('tools button present', !!(await pg.$('#rtools')));
  await pg.click('#rtools'); await pg.waitForTimeout(200);
  const groups = await pg.$$eval('#rtmenu h5', (e) => e.map((x) => x.textContent)), items = await pg.$$eval('#rtmenu button', (e) => e.length);
  ck('tools menu: grouped (navigation / listening / interact / appearance / document)', groups.length === 5, JSON.stringify(groups));
  ck('tools menu: every item has an icon and a label', await pg.$$eval('#rtmenu button', (b) => b.every((x) => x.querySelector('svg') && x.querySelector('span').textContent.trim())), items);
  await pg.evaluate(() => { const r = document.getElementById('reader'); r.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;display:flex;z-index:99'; }); await pg.waitForTimeout(300); console.log('DBG', JSON.stringify(await pg.evaluate(() => { const m = document.getElementById('rtmenu'), b = m.querySelector('button'); const c = getComputedStyle(m), r = m.getBoundingClientRect(), br = b.getBoundingClientRect(); const rd = document.getElementById('reader').getBoundingClientRect(); return { rd: [rd.x, rd.y, rd.width, rd.height], r: [r.x, r.y, r.width, r.height], b: [br.width, br.height], disp: c.display, pos: c.position, ov: c.overflow, html: m.innerHTML.length }; })));
  if (SH) await pg.screenshot({ path: SH + '/phone-tools-menu.png' });
  await pg.evaluate(() => { window.__posted = []; const f = document.getElementById('frame'); f.contentWindow.postMessage = (m) => window.__posted.push(m); });
  const li = await pg.$$eval('#rtmenu button span', (e) => e.map((x) => x.textContent)); const gi = li.findIndex((t) => /القراءة الموجّهة|Guided/.test(t));
  await pg.click('#rtmenu button:nth-of-type(' + (gi + 1) + ')').catch(async () => { await pg.evaluate((i) => document.querySelectorAll('#rtmenu button')[i].click(), gi); });
  const posted = await pg.evaluate(() => window.__posted); ck('tools menu: guided reading sends dockopen G to the book', posted.some((m) => m.liCmd === 'dockopen' && m.panel === 'G'), JSON.stringify(posted));
  ck('tools menu closes after a choice', !(await pg.$('#rtmenu')));
  ck('old reader buttons still there', !!(await pg.$('#rtoc')) && !!(await pg.$('#rfind')) && !!(await pg.$('#raa')) && !!(await pg.$('#rfs')));
  ck('no page errors', errs.length === 0, errs.join('|'));
  await br.close(); srv.close(); console.log(fail.length ? 'FAIL: ' + fail.join(', ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})();
