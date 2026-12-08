// Real reader dock (web-src/dock.js) + neural voices in Chromium: pack download from the panel, play, word / sentence highlight, pause, stop,
// language chosen from the BOOK (page language), explicit fallback messages. Browser voice is a stand-in recorder (no real device voices in CI).
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../..'), ORT = path.join(ROOT, 'node_modules/onnxruntime-web/dist');
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html' };
const BOOKS = {
  en: ['en', 'The old library was quiet, and the rain tapped softly on the windows. Maria opened the book and began to read aloud.', 'kitten-en'],
  fr: ['fr', 'La vieille bibliothèque était silencieuse, et la pluie tombait doucement sur les fenêtres. Marie ouvrit le livre et commença à lire.', 'kitten-fr'],
  es: ['es', 'La vieja biblioteca estaba en silencio, y la lluvia golpeaba suavemente las ventanas. María abrió el libro y empezó a leer.', 'kitten-es'],
  it: ['it', 'La vecchia biblioteca era silenziosa, e la pioggia batteva dolcemente sulle finestre. Maria aprì il libro e cominciò a leggere.', 'kitten-it'],
  ar: ['ar', 'كانت المكتبة القديمة هادئة، وكان المطر يطرق النوافذ بلطف. فتحت مريم الكتاب وبدأت تقرأ بصوت عال.', 'voca-ar'],
  id: ['id', 'Perpustakaan tua itu sunyi, dan hujan mengetuk jendela dengan lembut. Maria membuka buku itu dan mulai membaca.', 'arbo-id']
};
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]); let f = null;
  if (u.startsWith('/ort/')) f = path.join(ORT, u.slice(5)); else if (u.startsWith('/neural/')) f = path.join(ROOT, 'web-src/neural', u.slice(8)); else if (/^\/(dock|tts-prep|i18n-x)\.js$/.test(u)) f = path.join(ROOT, 'web-src', u.slice(1));
  if (u === '/book') { const [lang, text, , ui] = JSON.parse(Buffer.from(q.url.split('?')[1] || '', 'base64').toString() || '[]'); r.setHeader('content-type', 'text/html'); return r.end(`<!doctype html><html lang="${lang}"><meta charset=utf-8><body><p>${text}</p><p>${text}</p><p>${text}</p><p>${text}</p><script>window.__LI={ui:"${ui}",id:"t"};window.__ntOrtBase='/ort/';window.__sp=[];window.__vs=${lang === 'de' ? '[{name:"de-local",lang:"de-DE",localService:true}]' : '[]'};window.SpeechSynthesisUtterance=function(t){this.text=t};Object.defineProperty(window,'speechSynthesis',{value:{getVoices:function(){return window.__vs},speak:function(u){window.__sp.push({t:u.text,v:u.voice&&u.voice.name});setTimeout(function(){u.onstart&&u.onstart();u.onend&&u.onend()},50)},cancel:function(){},pause:function(){},resume:function(){}}});</script><script src="/tts-prep.js"></script><script src="/dock.js"></script>`); }
  if (f && fs.existsSync(f)) { r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); return fs.createReadStream(f).pipe(r); } r.statusCode = 404; r.end('nf');
}).listen(0);
(async () => {
  const base = 'http://localhost:' + srv.address().port, br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), ctx = await br.newContext(), fail = [], out = [];
  const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x || ''); if (!c) fail.push(n); };
  async function open(lang, text, ui, neural) {
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(String(e).slice(0, 200))); pg.on('dialog', d => d.accept()); pg.on('console', m => { if (/neural install/.test(m.text())) console.log('  [page]', m.text()); });
    await pg.addInitScript(n => { try { localStorage.setItem('li-dock', JSON.stringify(n ? { neural: true } : {})); } catch (e) {} }, neural);
    await pg.goto(base + '/book?' + Buffer.from(JSON.stringify([lang, text, '', ui])).toString('base64')); await pg.waitForTimeout(500); pg.errs = errs; return pg;
  }
  // 1) neural is OFF by default: playing uses the browser voice only
  { const pg = await open('de', 'Die alte Bibliothek war still. Maria öffnete das Buch.', 'en', false); await pg.click('#dkL'); await pg.click('[data-a="splay"]'); await pg.waitForTimeout(800);
    const sp = await pg.evaluate(() => window.__sp.length); ck('default: browser voice reads, no neural audio', sp > 0 && !(await pg.evaluate(() => CSS.highlights.has('li-sent')))); await pg.close(); }
  // 2) book language with no neural pack (German) + browser voice present: explicit message, browser voice reads
  { const pg = await open('de', 'Die alte Bibliothek war still. Maria öffnete das Buch.', 'en', true); await pg.click('#dkL'); await pg.click('[data-a="splay"]'); await pg.waitForTimeout(2500);
    const msg = await pg.evaluate(() => (document.querySelector('.li-pn') || {}).textContent || ''), sp = await pg.evaluate(() => window.__sp.length);
    ck('no neural pack for the book language: message shown and browser voice reads', /No neural voice exists/.test(msg) && sp > 0, msg.slice(0, 160)); await pg.close(); }

  for (const k of Object.keys(BOOKS).filter(k => !process.env.NT_LANGS || process.env.NT_LANGS.split(',').includes(k))) {
    const [lang, text, pack] = BOOKS[k], S = { lang: k, pack }; out.push(S);
    // UI language deliberately different from the book language: the voice must follow the BOOK
    const ui = k === 'ar' ? 'en' : 'ar', pg = await open(lang, text, ui, true); await pg.waitForTimeout(300);
    await pg.click('#dkL'); await pg.waitForSelector(`[data-a="nvdl"][data-v="${pack}"]`, { timeout: 30000 });
    const t0 = Date.now(); await pg.click(`[data-a="nvdl"][data-v="${pack}"]`); await pg.waitForSelector(`[data-a="nvdel"][data-v="${pack}"]`, { timeout: 120000 }).catch(async e => { console.log('DL-STUCK panel:', (await pg.evaluate(() => (document.querySelector('.li-pn') || {}).textContent || '')).slice(-500), pg.errs); throw e; }); S.dl_s = (Date.now() - t0) / 1000;
    ck(`${k}: pack downloaded from the panel`, true, S.dl_s.toFixed(1) + 's');
    const nvsel = await pg.$('select[data-a="nvvoice"]'); S.voices = nvsel ? await nvsel.evaluate(s => [].map.call(s.options, o => o.textContent)) : [];
    ck(`${k}: voice list shown`, S.voices.length >= 1, S.voices.join(' | '));
    await pg.click('[data-a="splay"]'); await pg.waitForTimeout(9000);
    const st = await pg.evaluate(() => ({ speak: !!document.querySelector('.li-speak'), sent: CSS.highlights.has('li-sent'), word: CSS.highlights.has('li-word'), wtxt: CSS.highlights.has('li-word') ? [...CSS.highlights.get('li-word')][0].toString() : '', browser: window.__sp.length, pl: !!(window.NT && window.NT.player) }));
    S.state = st; ck(`${k}: neural reads (unit marked, sentence highlighted)`, st.speak && st.sent && st.browser === 0, JSON.stringify(st));
    if (pack.indexOf('arbo') === 0) ck(`${k}: sentence-only highlight (no word guess)`, !st.word); else ck(`${k}: word highlight follows audio`, st.word && text.includes(st.wtxt.replace(/[^\p{L}\p{N}]/gu, '')), st.wtxt);
    await pg.click('[data-a="splay"]'); await pg.waitForTimeout(400); const susp = await pg.evaluate(() => 1); const w1 = await pg.evaluate(() => CSS.highlights.has('li-word') ? [...CSS.highlights.get('li-word')][0].toString() : ''); await pg.waitForTimeout(1200);
    const w2 = await pg.evaluate(() => CSS.highlights.has('li-word') ? [...CSS.highlights.get('li-word')][0].toString() : ''); ck(`${k}: pause freezes the highlight`, w1 === w2, w1 + '/' + w2);
    await pg.click('[data-a="splay"]'); await pg.waitForTimeout(1500); await pg.click('[data-a="sstop"]'); await pg.waitForTimeout(500);
    const after = await pg.evaluate(() => ({ speak: !!document.querySelector('.li-speak'), hl: CSS.highlights.has('li-sent') || CSS.highlights.has('li-word') }));
    ck(`${k}: stop clears marks`, !after.speak && !after.hl); ck(`${k}: no page errors`, pg.errs.length === 0, pg.errs.join(' | ')); await pg.close();
  }
  fs.writeFileSync(process.env.NT_OUT + '/dock.json', JSON.stringify(out, null, 1));
  console.log(fail.length ? 'FAIL: ' + fail.join(' ; ') : 'PASS'); await br.close(); srv.close(); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
