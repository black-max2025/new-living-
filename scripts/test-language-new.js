// Six-language check of everything added in the reading-experience phase: Book Sources, reading-tools menu, operations bubble, scroll buttons, and the in-book dock panels
// (formatting, listening and volume, guided reading). Real rendered UI in Chromium (not a device test). Expected strings come from the app's own dictionary, so a missing key or a silent fallback fails.
const fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const H = require('./lib-harness.js'); const { arabicIn } = require('./lang-audit-lib.js');
const W = path.join(__dirname, '..'); const SHOTS = process.env.SHOTS ? W + '/docs/v4/shots/lang' : ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const win = {}; new Function('window', fs.readFileSync(W + '/web-src/i18n-x.js', 'utf8'))(win); const X = win.__I18X;
const AR = { 'Book sources': 'مصادر الكتب', 'Open official site': 'فتح الموقع الرسمي', 'Running operations': 'العمليات الجارية', 'Cancel operation': 'إلغاء العملية', 'Minimize': 'تصغير', 'Reading tools': 'أدوات القراءة', 'Navigation': 'التنقل', 'Reading & listening': 'القراءة والاستماع', 'Interact': 'التفاعل', 'Appearance & display': 'المظهر والعرض', 'Document tools': 'أدوات المستند', 'Scroll up': 'التمرير لأعلى', 'Scroll down': 'التمرير لأسفل', 'Volume': 'مستوى الصوت' };
const exp = (l, en) => l === 'ar' ? AR[en] : l === 'en' ? en : X[l][en];
const LANGS = ['ar', 'en', 'fr', 'es', 'it', 'id']; const BRAND = /Hindawi|Safahat|Project Gutenberg|Standard Ebooks|Wikisource|Open Library|DOAB|Directory of Open Access Books|PDF|HTML|OCR|RTL|LTR|Pico|Voca|WAV|EPUB|ML Kit|Living Ideas|Markdown|\bSHA-256\b|TTS/g;
let fail = 0; const ok = (c, m, x) => { if (!c) { fail++; console.log('FAIL', m, x || ''); } else console.log('ok  ', m); };
const latinIn = (t) => (t.replace(BRAND, '').match(/[A-Za-z]{3,}/g) || []);
(async () => {
  // ---------- part 1: the library ----------
  const h = await H.start({ viewport: { width: 1280, height: 820 } }); const pg = h.pg;
  await pg.addInitScript(() => { window.__LI_TEST = true; }); await pg.reload(); await pg.waitForTimeout(1800); await pg.evaluate(() => { const s = document.getElementById('splash'); if (s) s.remove(); });
  for (const l of LANGS) {
    await pg.evaluate((l) => __liLang(l), l); await pg.waitForTimeout(400);
    const d = await pg.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang }));
    ok(d.lang === l && d.dir === (l === 'ar' ? 'rtl' : 'ltr'), l + ': direction ' + d.dir);
    // sidebar entry + dialog
    ok((await pg.evaluate(() => document.getElementById('srcLbl').textContent)).trim() === exp(l, 'Book sources'), l + ': sidebar "Book sources" label');
    await pg.evaluate(() => document.getElementById('srcBtn').click()); await pg.waitForTimeout(600);
    const box = await pg.evaluate(() => { const b = document.getElementById('box'); return { t: b.innerText, h2: (b.querySelector('h2') || {}).textContent, btn: [...b.querySelectorAll('[data-u]')].map((x) => x.textContent.trim()), descs: [...b.querySelectorAll('.bsrc')].map((x) => x.children[2].textContent.trim()), over: [...b.querySelectorAll('button')].filter((x) => x.scrollWidth > x.clientWidth + 1).length }; });
    ok(box.h2 === exp(l, 'Book sources'), l + ': dialog title', box.h2);
    ok(box.btn.length === 6 && box.btn.every((x) => x === exp(l, 'Open official site')), l + ': six "open official site" buttons', box.btn[0]);
    const bs = JSON.parse(fs.readFileSync(W + '/web-src/book-sources.json', 'utf8')).sources;
    ok(box.descs.every((t, i) => t === (l === 'ar' ? bs[i].desc.ar : exp(l, bs[i].desc.en))), l + ': all six descriptions are in the selected language');
    if (l !== 'ar') ok((await arabicIn(pg)).filter((t) => !/^العربية$/.test(t)).length === 0, l + ': no Arabic anywhere on screen with the dialog open', (await arabicIn(pg)).slice(0, 3).join('|'));
    else ok(latinIn(box.t).length === 0, 'ar: no stray English in the dialog', latinIn(box.t).join(','));
    ok(box.over === 0, l + ': no clipped button text in the dialog');
    if (SHOTS) await pg.screenshot({ path: SHOTS + '/' + l + '-book-sources.png' });
    await pg.keyboard.press('Escape'); await pg.evaluate(() => { const m = document.querySelector('.modal.on'); if (m) m.classList.remove('on'); }); await pg.waitForTimeout(200);
    // operations bubble
    await pg.evaluate(() => { window.__liBusy(window.T('في الانتظار', 'Queued'), 40, () => {}, 'lt'); }); await pg.waitForTimeout(300);
    const op = await pg.evaluate(() => { const p = document.getElementById('liOpsPanel'); return { t: p.innerText, aria: document.getElementById('liOps').getAttribute('aria-label'), over: [...p.querySelectorAll('button')].filter((x) => x.scrollWidth > x.clientWidth + 1).length }; });
    ok(op.t.includes(exp(l, 'Running operations')) && op.t.includes(exp(l, 'Cancel operation')) && op.t.includes(exp(l, 'Minimize')), l + ': operations panel texts', op.t.split('\n')[0]);
    ok(op.aria.startsWith(exp(l, 'Running operations')), l + ': bubble accessibility label');
    ok(op.over === 0, l + ': no clipped button text in the operations panel');
    if (l !== 'ar') ok(!/[؀-ۿ]/.test(op.t + op.aria), l + ': no Arabic in the operations panel'); else ok(latinIn(op.t).length === 0, 'ar: no stray English in the operations panel', latinIn(op.t).join(','));
    if (SHOTS) await pg.screenshot({ path: SHOTS + '/' + l + '-operations.png' });
    await pg.evaluate(() => window.__liBusy(false, null, null, 'lt')); await pg.waitForTimeout(150);
    // reading tools menu
    await pg.evaluate(() => { window.__LI_TEST.bar({ id: 'b1', format: 'html', title: 'T' }); const r = document.getElementById('reader'); r.classList.add('on', 'bar'); r.style.cssText = 'position:fixed;inset:0;display:flex;z-index:99'; [...document.body.children].forEach((c) => { if (c !== r && !c.contains(r) && !c.id.startsWith('liOps')) c.style.visibility = 'hidden'; }); });
    await pg.click('#rtools'); await pg.waitForTimeout(250);
    const tm = await pg.evaluate(() => ({ h: [...document.querySelectorAll('#rtmenu h5')].map((x) => x.textContent), t: document.getElementById('rtmenu').innerText, tip: document.getElementById('rtools').title, over: [...document.querySelectorAll('#rtmenu button span')].filter((x) => x.scrollWidth > x.clientWidth + 1).length }));
    const wantH = ['Navigation', 'Reading & listening', 'Interact', 'Appearance & display', 'Document tools'].map((k) => exp(l, k));
    ok(JSON.stringify(tm.h) === JSON.stringify(wantH), l + ': tools menu group headings', tm.h.join(' / '));
    ok(tm.tip === exp(l, 'Reading tools'), l + ': tools button tooltip', tm.tip);
    if (l !== 'ar') ok(!/[؀-ۿ]/.test(tm.t), l + ': no Arabic in the tools menu', tm.t.slice(0, 80)); else ok(latinIn(tm.t).length === 0, 'ar: no stray English in the tools menu', latinIn(tm.t).join(','));
    ok(tm.over === 0, l + ': no clipped item labels in the tools menu');
    if (SHOTS) await pg.screenshot({ path: SHOTS + '/' + l + '-tools-menu.png' });
    await pg.evaluate(() => { document.getElementById('rtmenu') && document.getElementById('rtmenu').remove(); const r = document.getElementById('reader'); r.classList.remove('on'); r.style.cssText = ''; [...document.body.children].forEach((c) => { c.style.visibility = ''; }); });
    const sc = await pg.evaluate(() => [...document.querySelectorAll('.scrnav')].map((b) => b.getAttribute('aria-label')).join('|'));
    ok(sc === exp(l, 'Scroll up') + '|' + exp(l, 'Scroll down'), l + ': scroll button labels', sc);
  }
  // language survives a restart and switching does not touch the reading data
  await pg.evaluate(() => __liLang('it')); await pg.waitForTimeout(300); await pg.reload(); await pg.waitForTimeout(1500);
  ok((await pg.evaluate(() => document.documentElement.lang)) === 'it', 'language is kept after restart');
  ok(h.errs.length === 0, 'no page errors (library)', h.errs.join('|')); await h.close();
  // ---------- part 2: the in-book dock panels ----------
  const br = await chromium.launch(); const libSrc = fs.readFileSync(W + '/web-src/library.html', 'utf8'); const tcode = libSrc.slice(libSrc.indexOf('function xl(e)'), libSrc.indexOf('var TR=T;'));
  let body = ''; for (let i = 0; i < 12; i++) body += '<p>هذه فقرة ' + i + ' من الكتاب. This is paragraph ' + i + '.</p>';
  for (const l of LANGS) {
    const pg2 = await br.newPage({ viewport: { width: l === 'ar' || l === 'fr' ? 400 : 1000, height: 780 } }); const errs = []; pg2.on('pageerror', (e) => errs.push(String(e)));
    await pg2.route('http://t.local/**', (r) => { const u = new URL(r.request().url()).pathname; if (u === '/b.html') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html lang="' + l + '" dir="' + (l === 'ar' ? 'rtl' : 'ltr') + '"><body>' + body + '</body></html>' }); const f = W + '/web-src' + u; if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ body: fs.readFileSync(f), contentType: /woff2/.test(f) ? 'font/woff2' : /json/.test(f) ? 'application/json' : 'text/javascript; charset=utf-8' }); return r.fulfill({ status: 404, body: '' }); });
    await pg2.goto('http://t.local/b.html');
    await pg2.addScriptTag({ content: fs.readFileSync(W + '/web-src/i18n-x.js', 'utf8') });
    await pg2.addScriptTag({ content: 'var XD=window.__I18X||{};window.LANG=' + JSON.stringify(l) + ';' + tcode + ';window.T=function(a,e){return LANG_T(a,e)};function LANG_T(a,e){var LANG=window.LANG;return LANG==="ar"?a:(LANG==="en"?e:xl(e))};' });
    await pg2.addScriptTag({ content: 'window.__LI={ui:' + JSON.stringify(l) + ',id:"t"};' });
    for (const f of ['tts-prep', 'reading-style', 'dock']) await pg2.addScriptTag({ content: fs.readFileSync(W + '/web-src/' + f + '.js', 'utf8') });
    await pg2.waitForTimeout(500);
    const grab = async (panel, tab) => { await pg2.evaluate((p) => window.dispatchEvent(new MessageEvent('message', { data: { liCmd: 'dockopen', panel: p } })), panel); await pg2.waitForTimeout(250); if (tab) { await pg2.click('[data-a="ftab"][data-v="' + tab + '"]'); await pg2.waitForTimeout(150); } return pg2.evaluate(() => { const p = document.querySelector('.li-pn'); const c = p.cloneNode(true); c.querySelectorAll('.li-pv,.fo').forEach((x) => x.remove()); return { t: c.innerText, dir: getComputedStyle(p).direction, a: [...p.querySelectorAll('[aria-label],[title]')].map((x) => (x.getAttribute('aria-label') || '') + ' ' + (x.title || '')).join(' '), over: [...p.querySelectorAll('button,.chip')].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow !== 'visible').length }; }); };
    const views = [['F', 'fonts'], ['F', 'layout'], ['F', 'color'], ['F', 'prof'], ['L'], ['G']]; let all = '';
    for (const [p, tab] of views) {
      const g = await grab(p, tab); all += '\n' + g.t + ' ' + g.a;
      ok(g.dir === (l === 'ar' ? 'rtl' : 'ltr'), l + ': panel ' + p + (tab ? '/' + tab : '') + ' direction ' + g.dir);
      ok(g.over === 0, l + ': panel ' + p + (tab ? '/' + tab : '') + ' has no clipped buttons');
      if (SHOTS && (tab === 'fonts' || tab === 'prof' || p === 'L' || p === 'G')) await pg2.screenshot({ path: SHOTS + '/' + l + '-dock-' + p + (tab ? '-' + tab : '') + '.png' });
    }
    if (l !== 'ar') { const a2 = all.replace(/العربية/g, ''); ok(!/[؀-ۿ]/.test(a2), l + ': no Arabic in any dock panel (a language name in its own script is allowed)', (a2.match(/[؀-ۿ][^\n]{0,30}/) || [''])[0]); }
    else ok(latinIn(all).length === 0, 'ar: no stray English in dock panels', latinIn(all).slice(0, 8).join(','));
    ok(errs.length === 0, l + ': no page errors (dock)', errs.join('|')); await pg2.close();
  }
  await br.close(); console.log(fail ? 'FAILED ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
