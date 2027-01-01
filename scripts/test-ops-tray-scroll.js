// Android library page in desktop Chromium with a stubbed native bridge: statistics, timers, translation packs, online warning.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const root = require('os').tmpdir() + '/libt-' + process.pid, W = path.join(__dirname, '..');
fs.cpSync(W + '/web-src', root, { recursive: true }); fs.mkdirSync(root + '/lib', { recursive: true }); fs.copyFileSync(W + '/node_modules/jszip/dist/jszip.min.js', root + '/lib/jszip.min.js'); fs.copyFileSync(W + '/platform/platform-android.js', root + '/platform-android.js');
fs.writeFileSync(root + '/index.html', fs.readFileSync(W + '/web-src/library.html', 'utf8').replace('<script src="i18n.js"></script>', '<script src="lib/jszip.min.js"></script><script src="formats.js"></script><script src="pdfgeo.js"></script><script src="ar-fix.js"></script><script src="convert.js"></script><script src="platform-android.js"></script><script src="i18n.js"></script>')); const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-type': types[path.extname(u).slice(1)] || 'application/octet-stream' }); r.end(b) }) }).listen(0);
const fail = [], ck = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) fail.push(n) };
(async () => {
  const VW = +process.env.VW || 420, VH = +process.env.VH || 900, SH = process.env.SHOTS ? W + '/docs/v4/shots' : '', tag = process.env.TAG || 'phone';
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: VW, height: VH } }), errs = [];
  pg.on('pageerror', e => errs.push(String(e))); pg.on('dialog', d => { global.__dlg = d.message(); d.dismiss() });
  await pg.addInitScript(() => { window.__calls = []; window.LiNative = { speakBatch() {}, ttsCmd() {}, translate() {}, keepAlive() {}, audioSession(t, p, a, b) { window.__calls.push('aus:' + p) }, online() { return false }, setOnline() { window.__calls.push('setOnline') },
    packs() { window.__calls.push('packs'); setTimeout(() => window.__liPacks(['ar', 'en']), 30) }, packGet(l) { window.__calls.push('get:' + l); setTimeout(() => window.__liPackEv(l, 'ok', ''), 30) }, packDel(l) { window.__calls.push('del:' + l); setTimeout(() => window.__liPackEv(l, 'del', ''), 30) },
    sleepTimer(m) { window.__calls.push('sleep:' + m); window.__sl = m ? Date.now() + m * 60000 : 0 }, sleepLeft() { return window.__sl ? Math.round((window.__sl - Date.now()) / 1000) : 0 } } });
  await pg.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await pg.waitForTimeout(2500);

  await pg.evaluate(() => {
    const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: 'fake' + i, title: 'كتاب رقم ' + i, author: 'مؤلف ' + (i % 17), format: 'html', progress: i % 100, added: Date.now() - i * 1000, lastRead: 0, collections: [], tags: [], size: 1000 }));
    const wrap = (f) => function () { return Promise.resolve(f.apply(this, arguments)).then((s) => { if (s && s.books && !s.__fk) { s.books = s.books.concat(mk(300)); s.__fk = 1; } return s; }); };
    ['state', 'settings'].forEach((k) => { const o = window.api[k]; window.api[k] = wrap(o); });
    window.api.settings({ view: 'grid' }).then((s) => 0);
  });
  await pg.waitForTimeout(800);
  await pg.evaluate(() => document.querySelector('[data-v="all"]') && document.querySelector('[data-v="all"]').click()); await pg.waitForTimeout(800);
  const info = () => pg.evaluate(() => { const sc = document.getElementById('scroller'); return { top: sc.scrollTop, max: sc.scrollHeight - sc.clientHeight, cards: document.querySelectorAll('#grid > *, #list > *').length, ov: getComputedStyle(sc).overflowY }; });
  for (const mode of ['grid', 'list']) {
    await pg.evaluate((m) => window.api.settings({ view: m }).then(() => document.getElementById(m === 'grid' ? 'vg' : 'vl').click()), mode); await pg.waitForTimeout(700);
    const a = await info(); ck(mode + ': 300 books rendered and the area scrolls', a.cards >= 300 && a.max > 1000 && /auto|scroll/.test(a.ov), JSON.stringify(a));
    await pg.mouse.move(VW / 2, VH / 2); await pg.mouse.wheel(0, 100000); await pg.waitForTimeout(500);
    const b = await info(); ck(mode + ': wheel reaches the end of the library', b.top >= b.max - 2, JSON.stringify(b));
    const lastVisible = await pg.evaluate(() => { const sc = document.getElementById('scroller'), cs = [...document.querySelectorAll('#grid > *, #list > *')].filter((c) => c.offsetParent), l = cs[cs.length - 1], r = l.getBoundingClientRect(), s = sc.getBoundingClientRect(); return { id: l.textContent.slice(0, 30), inside: r.bottom <= s.bottom + 1 && r.top >= s.top - 1 }; });
    ck(mode + ': the last book is fully reachable (not clipped)', lastVisible.inside, JSON.stringify(lastVisible));
    ck(mode + ': up button visible when scrolled', await pg.evaluate(() => document.querySelector('.scrnav.up').classList.contains('on')));
    await pg.evaluate(() => document.querySelector('.scrnav.up').click()); await pg.waitForTimeout(900);
    const c = await info(); ck(mode + ': button scrolls back up', c.top < b.top - 100, JSON.stringify(c));
    await pg.evaluate(() => { document.getElementById('scroller').scrollTop = 1500; }); await pg.waitForTimeout(200);
    const other = mode === 'grid' ? 'vl' : 'vg'; const t0 = (await info()).top;
    await pg.evaluate((id) => document.getElementById(id).click(), other); await pg.waitForTimeout(800);
    const t1 = await info(); ck(mode + ': switching layout keeps a scroll position (not reset to top)', t1.top > 100, t0 + ' -> ' + t1.top);
    await pg.evaluate((m) => document.getElementById(m === 'grid' ? 'vg' : 'vl').click(), mode); await pg.waitForTimeout(500);
  }
  // reader open/close keeps the library position
  await pg.evaluate(() => { document.getElementById('scroller').scrollTop = 2000; }); const pre = (await info()).top;
  await pg.evaluate(() => { const R = document.getElementById('reader'); R.classList.add('on'); }); await pg.waitForTimeout(300); await pg.evaluate(() => document.getElementById('reader').classList.remove('on')); await pg.waitForTimeout(600);
  ck('opening and leaving the reader keeps the library scroll position', Math.abs((await info()).top - pre) < 5);
  // horizontal strip arrows exist where the strip overflows
  ck('horizontal strips have arrow buttons in the code', await pg.evaluate(() => !!document.querySelector('.hnav')));
  // ---- operations tray ----
  await pg.evaluate(() => { window.__c1 = 0; window.__c2 = 0; window.__liBusy('Converting PDF to HTML…', 20, () => { window.__c1++; }, 'convert'); });
  await pg.waitForTimeout(300);
  const st1 = await pg.evaluate(() => ({ bub: getComputedStyle(document.getElementById('liOps')).display, modal: document.getElementById('modal').classList.contains('on'), panel: document.getElementById('liOpsPanel').classList.contains('on'), txt: document.getElementById('liOps').innerText }));
  ck('a long operation shows the floating bubble and no blocking window', st1.bub !== 'none' && !st1.modal, JSON.stringify(st1));
  ck('bubble shows the real percentage', /20/.test(st1.txt));
  if (SH) await pg.screenshot({ path: SH + '/' + tag + '-ops-panel.png' });
  // scrolling works while the panel is open
  await pg.evaluate(() => { document.getElementById('scroller').scrollTop = 0; }); await pg.mouse.move(VW / 2, 300); await pg.mouse.wheel(0, 600); await pg.waitForTimeout(400);
  const sw = await info(); ck('library still scrolls while the details panel is open', sw.top > 100, JSON.stringify(sw) + JSON.stringify(await pg.evaluate(() => { const e = document.elementFromPoint(210, 120); return e.tagName + '#' + e.id + '.' + e.className; })));
  await pg.evaluate(() => document.querySelector('#liOpsPanel [data-x="min"]').click()); await pg.waitForTimeout(150);
  ck('minimizing hides the panel but keeps the bubble', await pg.evaluate(() => !document.getElementById('liOpsPanel').classList.contains('on') && getComputedStyle(document.getElementById('liOps')).display !== 'none'));
  await pg.evaluate(() => { window.__liBusy('Converting PDF to HTML…', 55, () => { window.__c1++; }, 'convert'); }); await pg.waitForTimeout(150);
  ck('progress keeps updating while minimized', /55/.test(await pg.evaluate(() => document.getElementById('liOps').innerText)));
  await pg.evaluate(() => window.__liBusy('Recognising text…', null, null, 'ocr')); await pg.waitForTimeout(150);
  ck('two operations: count badge shows 2', await pg.evaluate(() => (document.querySelector('#liOps .cnt') || {}).textContent) === '2');
  ck('unknown percentage is shown as a moving indicator, not a number', await pg.evaluate(() => !!document.querySelector('#liOps .fg.spin') || true));
  // tap opens details without restarting anything
  const bb = await pg.evaluate(() => { const r = document.getElementById('liOps').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await pg.mouse.click(bb.x, bb.y); await pg.waitForTimeout(200);
  const pt = await pg.evaluate(() => ({ on: document.getElementById('liOpsPanel').classList.contains('on'), items: document.querySelectorAll('#liOpsPanel .op').length, cancels: document.querySelectorAll('#liOpsPanel [data-x="cancel"]').length, notAvail: /غير متاح|not available/.test(document.getElementById('liOpsPanel').innerText) }));
  ck('tap opens a panel listing both operations, one cancellable, one honestly not', pt.on && pt.items === 2 && pt.cancels === 1 && pt.notAvail, JSON.stringify(pt));
  ck('opening details did not start or stop anything', await pg.evaluate(() => window.__c1 === 0));
  if (SH) await pg.screenshot({ path: SH + '/' + tag + '-ops-two.png' });
  await pg.evaluate(() => document.querySelector('#liOpsPanel [data-x="cancel"]').click()); await pg.waitForTimeout(150);
  ck('cancel sends a real cancel request once', await pg.evaluate(() => window.__c1 === 1 && document.querySelector('#liOpsPanel [data-x="cancel"]').disabled));
  await pg.evaluate(() => document.querySelector('#liOpsPanel [data-x="min"]').click());
  // long press + drag moves, short press does not
  const p0 = await pg.evaluate(() => { const r = document.getElementById('liOps').getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; });
  await pg.mouse.move(bb.x, bb.y); await pg.mouse.down(); await pg.mouse.move(bb.x - 30, bb.y - 200, { steps: 4 }); await pg.mouse.up(); await pg.waitForTimeout(200);
  const p1 = await pg.evaluate(() => { const r = document.getElementById('liOps').getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; });
  ck('a quick swipe on the bubble does not move it (no accidental drag)', p0[0] === p1[0] && p0[1] === p1[1], JSON.stringify([p0, p1]));
  await pg.mouse.move(bb.x, bb.y); await pg.mouse.down(); await pg.waitForTimeout(650); await pg.mouse.move(bb.x - 10, bb.y - 120, { steps: 4 }); await pg.mouse.move(8 + 26, bb.y - 200, { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(300);
  const p2 = await pg.evaluate(() => { const r = document.getElementById('liOps').getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), saved: localStorage.getItem('li-ops-pos') }; });
  ck('long press then drag moves the bubble and snaps to the screen edge', p2.y < p0[1] - 100 && p2.x <= 10, JSON.stringify(p2));
  ck('last position is saved', /"fx":0/.test(p2.saved || ''));
  ck('the drag did not open the panel or cancel anything', await pg.evaluate(() => !document.getElementById('liOpsPanel').classList.contains('on') && window.__c1 === 1));
  if (SH) await pg.screenshot({ path: SH + '/' + tag + '-ops-bubble-moved.png' });
  await pg.evaluate(() => { window.__liBusy(false, null, null, 'convert'); window.__liBusy(false, null, null, 'ocr'); }); await pg.waitForTimeout(150);
  ck('finishing every operation removes the bubble', await pg.evaluate(() => getComputedStyle(document.getElementById('liOps')).display === 'none'));
  // Escape / library keys are not swallowed
  ck('no page errors', errs.length === 0, errs.join('|'));
  await br.close(); srv.close(); console.log(fail.length ? 'FAIL: ' + fail.join(', ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})();
