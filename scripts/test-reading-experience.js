// Reading experience: typography engine in the real dock (fonts, per-book vs global, profiles, position kept), volume (system voice + neural stand-in), guided reading, no regression of old dock settings.
const { chromium } = require('playwright'); const fs = require('fs'); const R = __dirname + '/..';
(async () => {
  const br = await chromium.launch(), fail = []; const T0 = Date.now(); const ck = (n, c, x) => { n = '[' + (Date.now() - T0) + 'ms] ' + n; console.log(c ? 'ok  ' : 'FAIL', n, x || ''); if (!c) fail.push(n); };
  const shots = process.env.SHOTS ? R + '/docs/v4/shots' : null;
  for (const [vn, vp] of [['windows', { width: 1100, height: 760 }], ['phone', { width: 400, height: 780 }]]) {
    const pg = await br.newPage({ viewport: vp }); pg.setDefaultTimeout(8000); pg.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 160)); }); const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
    let body = ''; for (let i = 0; i < 60; i++) body += '<p id="p' + i + '">هذه فقرة رقم ' + i + ' من الكتاب التجريبي ليتم اختبار القراءة والخطوط والتشكيل. This is English paragraph ' + i + ' with digits 12345 and punctuation; ok? ' + 'نص إضافي لملء الفقرة حتى تصبح أطول من سطر واحد في الشاشة الصغيرة. '.repeat(2) + '</p>';
    const html = '<!doctype html><html lang="ar" dir="rtl"><body>' + body + '</body></html>'; await pg.route('http://t.local/**', (r) => { const u = new URL(r.request().url()).pathname; if (u === '/book.html') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }); const f = R + '/web-src' + u; if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ body: fs.readFileSync(f), contentType: /woff2/.test(f) ? 'font/woff2' : /json/.test(f) ? 'application/json' : /js$/.test(f) ? 'text/javascript; charset=utf-8' : 'application/octet-stream' }); return r.fulfill({ status: 404, body: '' }); }); await pg.goto('http://t.local/book.html');
    await pg.addScriptTag({ content: `window.__sp=[];window.__vs=[{name:'ar-local',lang:'ar-SA',localService:true},{name:'en-local',lang:'en-US',localService:true}];
      window.SpeechSynthesisUtterance=function(t){this.text=t};
      Object.defineProperty(window,'speechSynthesis',{value:{getVoices:function(){return window.__vs},speak:function(u){window.__sp.push({t:u.text,vol:u.volume});setTimeout(function(){u.onstart&&u.onstart();},5);},cancel:function(){},pause:function(){},resume:function(){},speaking:false,paused:false,onvoiceschanged:null,addEventListener:function(){}}});` });
    await pg.addScriptTag({ content: 'window.__LI={ui:"ar",id:"t"};' });
    await pg.addScriptTag({ content: fs.readFileSync(R + '/web-src/tts-prep.js', 'utf8') });
    await pg.addScriptTag({ content: fs.readFileSync(R + '/web-src/reading-style.js', 'utf8') });
    await pg.addScriptTag({ content: fs.readFileSync(R + '/web-src/dock.js', 'utf8') }); await pg.waitForTimeout(500);
    const top = () => pg.evaluate(() => { const ps = [...document.querySelectorAll('p')]; const p = ps.find((x) => x.getBoundingClientRect().bottom > 0); return { id: p.id, off: Math.round(p.getBoundingClientRect().top) }; });
    await pg.evaluate(() => document.getElementById('p30').scrollIntoView()); await pg.waitForTimeout(150);
    const before = await top();
    // open formatting panel, pick a font + size + theme
    await pg.click('#dkF'); await pg.waitForTimeout(300);
    ck(vn + ': formatting panel has tabs', await pg.$$eval('[data-a="ftab"]', (e) => e.length) >= 4);
    await pg.click('[data-a="fsc"][data-v="g"]').catch(() => {});
    await pg.evaluate(() => document.querySelector('[data-a="fuse"]') || 0);
    const nAr = await pg.$$eval('[data-a="fprev"][data-v^="arabic:"]', (e) => e.length), nLa = await pg.$$eval('[data-a="fprev"][data-v^="latin:"]', (e) => e.length);
    ck(vn + ': 20 Arabic + 20 Latin fonts offered', nAr >= 20 && nLa >= 20, nAr + '/' + nLa);
    await pg.click('[data-a="fprev"][data-v="arabic:amiri"]'); await pg.click('[data-a="fuse"][data-v="arabic:amiri"]'); await pg.waitForTimeout(400);
    let css = await pg.evaluate(() => document.getElementById('li-font-css').textContent);
    ck(vn + ': chosen font reaches the book', /LiRS Amiri/.test(css));
    await pg.click('[data-a="ftab"][data-v="color"]'); await pg.click('[data-a="th"][data-v="sepia"]'); await pg.waitForTimeout(200);
    await pg.click('[data-a="ftab"][data-v="layout"]'); await pg.evaluate(() => { const i = document.querySelector('input[data-a="rs-lh"]'); i.value = 2; i.dispatchEvent(new Event('input', { bubbles: true })); }); await pg.waitForTimeout(500);
    const after = await top();
    ck(vn + ': position kept after font/theme change', after.id === before.id || Math.abs(+after.id.slice(1) - +before.id.slice(1)) <= 1, JSON.stringify([before, after]));
    // global persistence + per-book
    const g = await pg.evaluate(() => JSON.parse(localStorage.getItem('li-dock') || 'null'));
    if (shots) await pg.screenshot({ path: shots + '/' + vn + '-appearance.png' });
    await pg.click('[data-a="ftab"][data-v="prof"]'); await pg.click('[data-a="profg"][data-v="study"]'); await pg.waitForTimeout(300);
    ck(vn + ': profile saved for all books', await pg.evaluate(() => !!(JSON.parse(localStorage.getItem('li-dock') || '{}').rs)));
    await pg.click('[data-a="ftab"][data-v="color"]'); await pg.click('[data-a="rsreset"]'); await pg.waitForTimeout(200);
    const rt = await top(); ck(vn + ': reset keeps position', Math.abs(+rt.id.slice(1) - 30) <= 2, JSON.stringify(rt));
    // volume
    await pg.click('#dkL'); await pg.waitForTimeout(250);
    ck(vn + ': volume slider, +/- and mute present', !!(await pg.$('input[data-a="vol"]')) && !!(await pg.$('[data-a="volup"]')) && !!(await pg.$('[data-a="voldn"]')) && !!(await pg.$('[data-a="vmute"]')));
    await pg.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('p30')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
    await pg.click('[data-a="sprev"]').catch(() => {});
    await pg.evaluate(() => { const b = [...document.querySelectorAll('#li-dock-panel button,#li-dock-panel [data-a]')].find((x) => /splay|sgo|stoggle/.test(x.dataset.a || '')); b && b.click(); });
    await pg.waitForTimeout(500);
    const first = await pg.evaluate(() => window.__sp.slice());
    ck(vn + ': speech starts at full volume', first.length > 0 && first[first.length - 1].vol === 1, JSON.stringify(first.slice(-1)));
    await pg.fill('input[data-a="vol"]', '40').catch(() => {}); await pg.evaluate(() => { const i = document.querySelector('input[data-a="vol"]'); i.value = 40; i.dispatchEvent(new Event('input', { bubbles: true })); }); await pg.waitForTimeout(600);
    const sp2 = await pg.evaluate(() => window.__sp.slice());
    ck(vn + ': volume 40% reaches the system voice', sp2[sp2.length - 1].vol === 0.4, JSON.stringify(sp2.slice(-1)));
    const k = sp2.findIndex((x) => x.vol === 0.4); ck(vn + ': the piece being read is re-spoken at the new volume, not skipped', k > 0 && sp2[k].t === sp2[k - 1].t, String(k));
    await pg.click('[data-a="vmute"]'); await pg.waitForTimeout(400);
    const sp3 = await pg.evaluate(() => window.__sp.slice()); ck(vn + ': mute -> volume 0', sp3[sp3.length - 1].vol === 0);
    await pg.click('[data-a="vmute"]'); await pg.click('[data-a="volup"]'); await pg.waitForTimeout(400);
    const sp4 = await pg.evaluate(() => window.__sp.slice()); ck(vn + ': unmute + up -> 0.5', sp4[sp4.length - 1].vol === 0.5, String(sp4[sp4.length - 1].vol));
    const gs = await pg.evaluate(() => JSON.parse(localStorage.getItem('li-dock') || '{}')); ck(vn + ': volume saved under the existing vol key', gs.vol === 0.5, JSON.stringify(gs.vol));
    if (shots) await pg.screenshot({ path: shots + '/' + vn + '-listening-volume.png' });
    // guided reading + font change, opened through the same command the unified tools menu sends
    await pg.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { liCmd: 'dockopen', panel: 'G' } }))); await pg.waitForTimeout(250);
    ck(vn + ': tools menu command opens the guided-reading panel', /القراءة الموجهة|Guided/.test(await pg.evaluate(() => document.querySelector('.li-pn').innerText)));
    await pg.click('[data-a="gstart"]').catch(async () => { await pg.evaluate(() => { const b = [...document.querySelectorAll('.li-pn [data-a]')].find((x) => /^g/.test(x.dataset.a)); b && b.click(); }); }); await pg.waitForTimeout(300);
    const band = () => pg.evaluate(() => document.querySelectorAll('.li-ms').length);
    await pg.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { liCmd: 'spkstop' } }))); await pg.waitForTimeout(200); const gb = await top();
    const b0 = await band(); ck(vn + ': guided band is running', b0 >= 2, String(b0));
    await pg.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { liCmd: 'dockopen', panel: 'F' } }))); await pg.waitForTimeout(200);
    await pg.click('[data-a="ftab"][data-v="fonts"]'); await pg.click('[data-a="fprev"][data-v="latin:lora"]'); await pg.click('[data-a="fuse"][data-v="latin:lora"]'); await pg.waitForTimeout(500);
    ck(vn + ': guided band survives a font change', (await band()) >= 2);
    const gt = await top(); ck(vn + ': reading position unchanged after font change during guided reading', Math.abs(+gt.id.slice(1) - +gb.id.slice(1)) <= 1, JSON.stringify([gb, gt]));
    if (shots) { await pg.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { liCmd: 'dockopen', panel: 'G' } }))); await pg.waitForTimeout(250); await pg.screenshot({ path: shots + '/' + vn + '-guided-reading.png' }); }
    ck(vn + ': no page errors', errs.length === 0, errs.join(' | ')); await pg.close();
  }
  console.log(fail.length ? 'FAIL: ' + fail.join(', ') : 'ALL OK'); await br.close(); process.exit(fail.length ? 1 : 0);
})();
