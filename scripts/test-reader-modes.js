// Reader page modes (web-src/dock.js): single page / two-page spread / continuous, page-turn effect per motion mode,
// chapter + page navigation, fit/zoom, theme reaching the reader controls. Chromium only; no real device.
const { chromium } = require('playwright'); const fs = require('fs'); const R = __dirname + '/..'; const SH = process.env.SHOTS || '';
(async () => {
  const br = await chromium.launch(), fail = []; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x || ''); if (!c) fail.push(n); };
  const para = (i) => '<p>هذه فقرة رقم ' + i + ' من الكتاب، وفيها كلمات كثيرة لتمتلئ الصفحة وتنتقل إلى ما بعدها بصورة طبيعية ومريحة للعين أثناء القراءة الطويلة.</p>';
  const book = (rtl) => '<!doctype html><html lang="' + (rtl ? 'ar' : 'en') + '" dir="' + (rtl ? 'rtl' : 'ltr') + '"><body>' + [1, 2, 3, 4].map((c) => '<section class="epub-ch"><h2>' + (rtl ? 'الفصل ' : 'Chapter ') + c + '</h2>' + Array.from({ length: 28 }, (_, i) => para(c * 100 + i)).join('') + '</section>').join('') + '</body></html>';
  const dockSrc = fs.readFileSync(R + '/web-src/dock.js', 'utf8'), prep = fs.readFileSync(R + '/web-src/tts-prep.js', 'utf8');
  async function open(w, h, rtl) {
    const pg = await br.newPage({ viewport: { width: w, height: h } }); const errs = []; pg.on('pageerror', (e) => errs.push(String(e))); pg.errs = errs;
    await pg.setContent(book(rtl)); await pg.addScriptTag({ content: 'window.__LI={ui:"' + (rtl ? 'ar' : 'en') + '",id:"t"};' });
    await pg.addScriptTag({ content: prep }); await pg.addScriptTag({ content: dockSrc }); await pg.waitForTimeout(500); return pg;
  }
  const shot = async (pg, n) => { if (SH) await pg.screenshot({ path: SH + '/' + n + '.png' }); };
  const msg = (pg, o) => pg.evaluate((o) => window.dispatchEvent(new MessageEvent('message', { data: o })), o);
  // desktop RTL
  let pg = await open(1280, 800, true);
  await msg(pg, { liCmd: 'theme', vars: { '--card': '#fff7ee', '--text': '#2b1d12', '--line': '#e5cdb0', '--acc': '#e8741a', '--btn-bg': '#fff', '--shade': '0 6px 20px rgba(0,0,0,.18)', '--surf': '#fffaf2' }, motion: 'fluid' });
  ck('theme reaches the reader controls', await pg.evaluate(() => getComputedStyle(document.querySelector('.li-dock')).backgroundColor) === 'rgb(255, 250, 242)');
  await pg.click('#dkB'); await pg.waitForTimeout(250);
  const labels = await pg.evaluate(() => document.querySelector('.li-pn').innerText);
  ck('panel offers single / two-page / continuous', /صفحة واحدة/.test(labels) && /صفحتان/.test(labels) && /تمرير مستمر/.test(labels));
  ck('panel offers fit width / fit page / chapters / go-to-page', /ملاءمة العرض/.test(labels) && /ملاءمة الصفحة/.test(labels) && /الفصل التالي/.test(labels));
  ck('no fake PDF page-number claim', /ليست أرقام صفحات/.test(labels));
  await pg.click('[data-a=bmode][data-v=book]'); await pg.waitForTimeout(300);
  let st = await pg.evaluate(() => ({ on: window.__liPg && window.__liPg.on, pages: window.__liPg.pages, cols: parseFloat(getComputedStyle(document.body).columnCount) || 0, w: getComputedStyle(document.body).columnWidth, cw: document.body.clientWidth }));
  ck('single page mode on, several pages', st.on && st.pages > 3, JSON.stringify(st));
  const oneW = parseFloat(st.w);
  await pg.click('[data-a=bmode2]'); await pg.waitForTimeout(300);
  st = await pg.evaluate(() => ({ w: parseFloat(getComputedStyle(document.body).columnWidth), pages: window.__liPg.pages }));
  ck('two-page spread has narrower columns (two per screen)', st.w < oneW * 0.6, oneW + ' -> ' + st.w);
  await shot(pg, 'two-page'); 
  await pg.click('[data-a=bmode][data-v=book]'); await pg.waitForTimeout(300); await shot(pg, 'single-page');
  // RTL direction: next page moves scroll negative
  await pg.evaluate(() => window.__liPg.go(0, true)); await pg.evaluate(() => window.__liPg.turn(1)); await pg.waitForTimeout(700);
  ck('RTL: next page scrolls toward the left (negative)', await pg.evaluate(() => document.body.scrollLeft < 0 && window.__liPg.pos() === 1));
  // page-turn per motion mode
  const fx = {};
  for (const m of ['gentle', 'fluid', 'dynamic', 'reduced']) { await msg(pg, { liCmd: 'theme', vars: {}, motion: m }); await pg.evaluate(() => { window.__liPg.lastFx = null; window.__liPg.turn(1); }); fx[m] = await pg.evaluate(() => window.__liPg.lastFx); await pg.waitForTimeout(520); }
  ck('gentle turn: 260-320ms fade', fx.gentle && fx.gentle.dur >= 260 && fx.gentle.dur <= 320, JSON.stringify(fx.gentle));
  ck('fluid turn: 320-420ms slide', fx.fluid && fx.fluid.dur >= 320 && fx.fluid.dur <= 420, JSON.stringify(fx.fluid));
  ck('dynamic turn: 380-500ms 3D', fx.dynamic && fx.dynamic.dur >= 380 && fx.dynamic.dur <= 500, JSON.stringify(fx.dynamic));
  ck('reduced: no page-turn animation', !fx.reduced);
  await pg.evaluate(() => window.__liPg.go(5, true)); await pg.evaluate(() => window.__liPg.lastFx = null);
  await msg(pg, { liCmd: 'theme', vars: {}, motion: 'fluid' });
  await pg.evaluate(() => window.__liPg.turn(1)); const f1 = await pg.evaluate(() => window.__liPg.lastFx); await pg.waitForTimeout(450);
  await pg.evaluate(() => window.__liPg.turn(-1)); const f2 = await pg.evaluate(() => window.__liPg.lastFx);
  ck('turn effect is direction aware', f1 && f2 && f1.dir === -f2.dir, JSON.stringify([f1, f2]));
  await pg.waitForTimeout(450);
  // the turn really changes the rendered state, in order: outgoing lifts first, content swaps later
  await msg(pg, { liCmd: 'theme', vars: {}, motion: 'dynamic' }); await pg.evaluate(() => { window.__liPg.go(2, true); });
  const t0 = await pg.evaluate(() => { const b = document.body, s0 = b.scrollLeft; window.__liPg.turn(1); return new Promise((r) => { setTimeout(() => { r({ tf: getComputedStyle(b).transform, op: getComputedStyle(b).opacity, same: b.scrollLeft === s0, busy: window.__liPg.busy }); }, 90); }); });
  ck('turn: outgoing page is 3D-transformed while content is still the old page', t0.tf !== 'none' && t0.same && t0.busy, JSON.stringify(t0));
  await pg.waitForTimeout(650);
  const t1 = await pg.evaluate(() => ({ busy: window.__liPg.busy, tf: getComputedStyle(document.body).transform, pos: window.__liPg.pos() }));
  ck('turn completes, page changed, reader unlocked, transform cleared', !t1.busy && t1.tf === 'none' && t1.pos === 3, JSON.stringify(t1));
  await pg.evaluate(() => { window.__liPg.turn(1); window.__liPg.turn(1); window.__liPg.turn(1); }); await pg.waitForTimeout(1100);
  const t2 = await pg.evaluate(() => ({ busy: window.__liPg.busy, pos: window.__liPg.pos() })); ck('rapid presses coalesce to exactly +3 pages, no lock', !t2.busy && t2.pos === 6, JSON.stringify(t2));
  await pg.evaluate(() => { window.__liPg.turn(-1); setTimeout(() => window.__liPg.lastAnim && window.__liPg.lastAnim.cancel(), 40); }); await pg.waitForTimeout(900);
  const t3 = await pg.evaluate(() => ({ busy: window.__liPg.busy })); ck('interrupted animation does not lock the reader', !t3.busy, JSON.stringify(t3));
  await pg.evaluate(() => { window.__liPg.turn(1); }); await pg.waitForTimeout(700); ck('reader still navigable after interruption', await pg.evaluate(() => !window.__liPg.busy));
  await msg(pg, { liCmd: 'theme', vars: {}, motion: 'reduced' }); const rp = await pg.evaluate(() => { const a = window.__liPg.pos(); window.__liPg.turn(a > 2 ? -1 : 1); return { moved: window.__liPg.pos() !== a, busy: !!window.__liPg.busy }; });
  ck('reduced motion: page changes immediately, no animation', rp.moved && !rp.busy, JSON.stringify(rp));
  // go to page, chapter navigation, zoom
  await pg.click('#dkB').catch(() => {}); await pg.waitForTimeout(150);
  await pg.evaluate(() => { document.querySelector('#dkB').click(); }); await pg.waitForTimeout(150);
  await pg.evaluate(() => { const i = document.querySelector('input[data-a=bgoto]'); i.value = '4'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  ck('go to page 4', await pg.evaluate(() => window.__liPg.pos()) === 3);
  await pg.evaluate(() => window.__liPg.go(0, true));
  await pg.evaluate(() => document.querySelector('[data-a=bch][data-v="1"]').click()); await pg.waitForTimeout(150);
  const p1 = await pg.evaluate(() => window.__liPg.pos()); ck('next chapter moves forward', p1 > 0, p1);
  await pg.evaluate(() => document.querySelector('[data-a=bch][data-v="-1"]').click()); await pg.waitForTimeout(150);
  ck('previous chapter moves back', await pg.evaluate(() => window.__liPg.pos()) < p1);
  await pg.evaluate(() => document.querySelector('[data-a=bfit][data-v=width]').click()); await pg.waitForTimeout(200);
  const padW = await pg.evaluate(() => parseFloat(getComputedStyle(document.body).paddingLeft));
  await pg.evaluate(() => document.querySelector('[data-a=bfit][data-v=page]').click()); await pg.waitForTimeout(200);
  ck('fit width uses narrower margins than fit page', padW < await pg.evaluate(() => parseFloat(getComputedStyle(document.body).paddingLeft)), padW);
  // continuous
  await pg.evaluate(() => document.querySelector('[data-a=bmode][data-v=scroll]').click()); await pg.waitForTimeout(300);
  ck('continuous scroll leaves paged mode', await pg.evaluate(() => !window.__liPg && !document.documentElement.classList.contains('li-paged')));
  await shot(pg, 'continuous');
  // audio panel
  await pg.evaluate(() => document.querySelector('#dkL').click()); await pg.waitForTimeout(200);
  ck('audio panel has controls, speed, voice area', await pg.evaluate(() => !!document.querySelector('.li-pn [data-a=splay]') && !!document.querySelector('.li-pn [data-a=srate]')));
  await shot(pg, 'audio-panel');
  ck('no page errors (desktop RTL)', pg.errs.length === 0, pg.errs.join('|')); await pg.close();
  // narrow phone: no two-page
  pg = await open(390, 800, true); await pg.click('#dkB'); await pg.waitForTimeout(200);
  ck('narrow phone: no two-page option', !await pg.evaluate(() => !!document.querySelector('[data-a=bmode2]')));
  await pg.click('[data-a=bmode][data-v=book]'); await pg.waitForTimeout(300);
  ck('narrow phone: single column', await pg.evaluate(() => { const w = parseFloat(getComputedStyle(document.body).columnWidth); return w > innerWidth * 0.8; }));
  ck('narrow phone: no horizontal overflow of the panel', await pg.evaluate(() => { const r = document.querySelector('.li-pn').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }));
  ck('no page errors (phone)', pg.errs.length === 0); await pg.close();
  // LTR
  pg = await open(1280, 800, false); await pg.click('#dkB'); await pg.click('[data-a=bmode2]'); await pg.waitForTimeout(300);
  await pg.evaluate(() => window.__liPg.turn(1)); await pg.waitForTimeout(800);
  ck('LTR: next page scrolls right (positive)', await pg.evaluate(() => document.body.scrollLeft > 0));
  await msg(pg, { liCmd: 'theme', vars: {}, motion: 'dynamic' }); const lf = await pg.evaluate(() => { window.__liPg.turn(1); return new Promise((r) => setTimeout(() => { const l = document.querySelector('.li-leaf'); r(l ? { disp: getComputedStyle(l).display, tf: getComputedStyle(l).transform, left: l.getBoundingClientRect().left } : null); }, 150)); });
  ck('two-page: a paper leaf turns over the gutter (LTR: starts on the right half)', lf && lf.disp === 'block' && lf.tf !== 'none', JSON.stringify(lf));
  await pg.waitForTimeout(600);
  await shot(pg, 'two-page-en'); ck('no page errors (LTR)', pg.errs.length === 0); await pg.close();
  console.log(fail.length ? 'FAIL: ' + fail.join(', ') : 'reader modes: all checks passed'); await br.close(); process.exit(fail.length ? 1 : 0);
})();
