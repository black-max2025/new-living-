// CBZ reader paging + direction (web-src/reader.js comic pager). Chromium only; no real device.
const { chromium } = require('playwright'); const fs = require('fs'); const R = __dirname + '/..';
(async () => {
  const br = await chromium.launch(), fail = []; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x || ''); if (!c) fail.push(n); };
  const rd = fs.readFileSync(R + '/web-src/reader.js', 'utf8');
  const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  async function open(rtl, n, meta, legacy) {
    const pg = await br.newPage({ viewport: { width: 400, height: 600 } }); const errs = []; pg.on('pageerror', (e) => errs.push(String(e))); pg.errs = errs;
    const imgs = Array.from({ length: n }, () => '<img src="' + px + '" alt="">').join('\n');
    await pg.setContent('<!doctype html><html' + (rtl ? ' dir="rtl"' : '') + '><head>' + (legacy ? '' : '<meta name="li-comic" content="1">') + (rtl && meta ? '<meta name="li-reading-direction" content="rtl">' : '') + '</head><body>' + imgs + '</body></html>');
    await pg.evaluate(() => { window.__msgs = []; parent.postMessage = parent.postMessage; });
    await pg.addScriptTag({ content: 'window.__LI={ui:"ar",id:"cbz1"};' + rd }); await pg.waitForTimeout(200); return pg;
  }
  let pg = await open(true, 5, true);
  let s = await pg.evaluate(() => ({ on: window.__liComic && window.__liComic.on, rtl: window.__liComic.rtl, n: window.__liComic.count, page: window.__liComic.page, shown: window.__liComic.shown() }));
  ck('manga detected: RTL, 5 pages, one page shown', s.on && s.rtl && s.n === 5 && s.page === 0 && s.shown === 1, JSON.stringify(s));
  await pg.keyboard.press('ArrowLeft'); ck('RTL: ArrowLeft = next page', await pg.evaluate(() => window.__liComic.page) === 1);
  await pg.keyboard.press('ArrowRight'); ck('RTL: ArrowRight = previous page', await pg.evaluate(() => window.__liComic.page) === 0);
  await pg.mouse.click(40, 300); ck('RTL: tap left = next', await pg.evaluate(() => window.__liComic.page) === 1);
  await pg.mouse.click(360, 300); ck('RTL: tap right = previous', await pg.evaluate(() => window.__liComic.page) === 0);
  await pg.mouse.click(200, 300); ck('tap centre does not turn', await pg.evaluate(() => window.__liComic.page) === 0);
  await pg.keyboard.press('End'); ck('End = last page, one shown', await pg.evaluate(() => [window.__liComic.page, window.__liComic.shown()].join()) === '4,1');
  await pg.keyboard.press('ArrowLeft'); ck('cannot go past the last page', await pg.evaluate(() => window.__liComic.page) === 4);
  ck('no page errors', pg.errs.length === 0, pg.errs.join('|'));
  pg = await open(false, 4, false);
  s = await pg.evaluate(() => ({ rtl: window.__liComic.rtl }));
  ck('LTR comic detected', s.rtl === false);
  await pg.keyboard.press('ArrowRight'); ck('LTR: ArrowRight = next', await pg.evaluate(() => window.__liComic.page) === 1);
  await pg.mouse.click(360, 300); ck('LTR: tap right = next', await pg.evaluate(() => window.__liComic.page) === 2);
  await pg.evaluate(() => window.__liComic.go(0));
  // swipe
  await pg.touchscreen; 
  const sw = await pg.evaluate(() => { const t = (type, x) => { const e = new Event(type, { bubbles: true }); e[type === 'touchend' ? 'changedTouches' : 'touches'] = [{ clientX: x, clientY: 300 }]; e.changedTouches = e.changedTouches || [{ clientX: x, clientY: 300 }]; dispatchEvent(e); }; t('touchstart', 300); t('touchend', 100); return window.__liComic.page; });
  ck('LTR: swipe left = next', sw === 1, String(sw));
  pg = await open(true, 3, true, true);
  ck('legacy stored comic (no li-comic meta) still detected', await pg.evaluate(() => !!window.__liComic));
  // a normal book is untouched
  const p2 = await br.newPage(); await p2.setContent('<body><p>hello world</p><img src="' + px + '"></body>'); await p2.addScriptTag({ content: 'window.__LI={ui:"ar",id:"b"};' + rd }); await p2.waitForTimeout(150);
  ck('text book with an image is not treated as a comic', await p2.evaluate(() => !window.__liComic));
  await br.close(); console.log(fail.length ? 'FAILED ' + fail.length : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})();
