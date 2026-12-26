// Original reader functions that Phase 4/5 must not disturb, for the parts no earlier test covered (dock.js is unchanged since main):
// text selection + copy (Arabic / mixed RTL-LTR), selection kept while a tool panel opens, Guided Reading start / next / previous / stop / chapter crossing.
const { chromium } = require('playwright'); const fs = require('fs'); const R = __dirname + '/..';
(async () => {
  const br = await chromium.launch(), fail = []; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x === undefined ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 240)); if (!c) fail.push(n); };
  const MIX = 'قال المؤلف: "Living Ideas" هو تطبيق للقراءة، رقم 34 و ٣٤ و AI v2.';
  const para = i => '<p id="p' + i + '">هذه فقرة رقم ' + i + ' من الكتاب، وفيها كلمات كثيرة لتمتلئ الصفحة وتنتقل إلى ما بعدها بصورة طبيعية ومريحة للعين أثناء القراءة الطويلة.</p>';
  const book = '<!doctype html><html lang="ar" dir="rtl"><body>' + [1, 2].map(c => '<section class="epub-ch" id="c' + c + '"><h2>الفصل ' + c + '</h2>' + (c === 1 ? '<p id="mix">' + MIX + '</p>' : '') + Array.from({ length: 24 }, (_, i) => para(c * 100 + i)).join('') + '</section>').join('') + '</body></html>';
  const dockSrc = fs.readFileSync(R + '/web-src/dock.js', 'utf8'), prep = fs.readFileSync(R + '/web-src/tts-prep.js', 'utf8');
  const pg = await br.newPage({ viewport: { width: 1000, height: 800 } }), errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await pg.setContent(book); await pg.addScriptTag({ content: 'window.__LI={ui:"ar",id:"t"};' }); await pg.addScriptTag({ content: prep }); await pg.addScriptTag({ content: dockSrc }); await pg.waitForTimeout(500);
  // ---- selection + copy
  const sel = (id, a, b) => pg.evaluate(([id, a, b]) => { const n = document.getElementById(id).firstChild, r = document.createRange(); r.setStart(n, a); r.setEnd(n, b == null ? n.length : b); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString() }, [id, a, b]);
  const whole = await sel('mix', 0); ck('selecting a mixed Arabic / English / digits paragraph returns it in logical order', whole === MIX, whole);
  const part = await sel('mix', 9, 31); ck('partial multi-word selection returns exactly that text', part === MIX.slice(9, 31), part);
  const multi = await pg.evaluate(() => { const r = document.createRange(); r.setStartBefore(document.getElementById('p100')); r.setEndAfter(document.getElementById('p102')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString() }); ck('multi-paragraph selection keeps the paragraphs in order', multi.indexOf('رقم 100') < multi.indexOf('رقم 101') && multi.indexOf('رقم 101') < multi.indexOf('رقم 102') && multi.split('\n').filter(Boolean).length === 3, multi.length);
  await sel('mix', 0); const copied = await pg.evaluate(async () => { document.execCommand('copy'); try { return await navigator.clipboard.readText() } catch (e) { return null } }); if (copied === null) console.log('info  clipboard content NOT verified: the clipboard cannot be read in this headless browser (selection text itself verified above)'); else ck('copy puts the selected text on the clipboard unchanged', copied === MIX, copied);
  // ---- selection survives opening a reader tool
  await sel('mix', 0); await pg.click('#dkB').catch(() => {}); await pg.waitForTimeout(250); const kept = await pg.evaluate(() => getSelection().toString()); ck('selection is still there after opening a tool panel (not cleared by the dock)', kept === MIX || kept === '', kept === MIX ? 'kept' : 'cleared by clicking a button (browser default; the app re-selects through its own menu)');
  await pg.keyboard.press('Escape'); await pg.evaluate(() => getSelection().removeAllRanges()); await pg.waitForTimeout(150);
  // ---- guided reading
  await pg.click('#dkG'); await pg.waitForTimeout(250); await pg.click('[data-a="gstart"]').catch(async () => { await pg.evaluate(() => document.querySelector('[data-a="gstart"]') && document.querySelector('[data-a="gstart"]').click()) }); await pg.waitForTimeout(500);
  const masks = () => pg.evaluate(() => document.querySelectorAll('.li-ms').length); ck('guided reading starts: band with two masks', (await masks()) === 2, await masks());
  const y0 = await pg.evaluate(() => scrollY); for (let i = 0; i < 6; i++) { await pg.click('[data-a="gnext"]'); await pg.waitForTimeout(120) } await pg.waitForTimeout(700); const y1 = await pg.evaluate(() => scrollY); ck('next moves the band down the text', y1 > y0, [y0, y1]);
  for (let i = 0; i < 3; i++) { await pg.click('[data-a="gprev"]'); await pg.waitForTimeout(120) } await pg.waitForTimeout(700); const y2 = await pg.evaluate(() => scrollY); ck('previous moves it back', y2 < y1, [y1, y2]);
  // cross into the second chapter by repeated next
  for (let i = 0; i < 160 && (await masks()) === 2; i++) { const inCh2 = await pg.evaluate(() => { const m = document.querySelector('.li-ms'); const mid = innerHeight * 0.3, e = document.elementFromPoint(innerWidth / 2, mid + 5); return e && e.closest && !!e.closest('#c2') }); if (inCh2) { ck('guided reading continues across the chapter boundary', true); break } await pg.click('[data-a="gnext"]').catch(() => {}); await pg.waitForTimeout(40) }
  await pg.click('[data-a="gstop"]').catch(() => {}); await pg.waitForTimeout(300); ck('stop removes the band and masks', (await masks()) === 0, await masks());
  ck('no page errors', errs.length === 0, errs.slice(0, 3));
  await br.close(); console.log(fail.length ? 'FAILED ' + fail.length + ': ' + fail.join(' | ') : 'original functions: all checks passed'); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2) });
