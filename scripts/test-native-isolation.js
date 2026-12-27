// Android native-bridge isolation, in desktop Chromium with Capacitor reported as native and a recording stand-in for the native channel.
// Attacker code is run INSIDE the imported book's frame with Playwright's frame.evaluate (that bypasses the CSP on purpose: this test is about what a script that did get running can reach).
// The real Kotlin gate and the real WebView are covered by the instrumented tests (NativeBridgeIsolationInstrumentedTest).
const H = require('./lib-harness'), fs = require('fs'), os = require('os');
const fail = [], ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x === undefined ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 300)); if (!c) fail.push(n) };
const BRIDGE = (present) => ({ content: '(' + ((present) => {
  if (window.top !== window) return;
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} };
                       // like the WebView: the channel object exists only in frames of the app origin (the book frame is opaque, so it gets none)
  window.__nat = { raw: [], calls: [], denied: 0 };
  if (!present) return;
  const tok = 'tok' + Math.random().toString(36).slice(2); let last = 0;
  window.LiNativeBridge = { onmessage: null, postMessage(s) {
    window.__nat.raw.push(s); const m = JSON.parse(s), rep = o => setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(o) }), 0);
    if (m.h) return rep({ hello: tok });
    if (m.t !== tok || !(m.s > last)) { window.__nat.denied++; return; } last = m.s;
    if (m.m === 'snap') return rep({ snap: { voices: '[{"name":"Test","lang":"en"}]', trStats: '{"n":1}', ttsActive: false, sleepLeft: 0, online: true, kaStopped: false } });
    window.__nat.calls.push([m.m, m.a]);
    if (m.m === 'translate') setTimeout(() => window.__liTr && window.__liTr(m.a[0], 'ok', m.a[1].split('\n').map(x => 'AR:' + x).join('\n')), 30);
  } };
}).toString() + ')(' + present + ')' });
const PRIV = ['blockMenu', 'bars', 'packs', 'packGet', 'packDel', 'audioSession', 'keepAlive', 'screenshot', 'printHtml', 'expOpen', 'expWrite', 'expPatch', 'expClose', 'synthWav', 'sleepTimer', 'sleepLeft', 'kaStopped', 'ttsActive_', 'voices_'];
const FRAME_OK = ['init', 'speak', 'speakBatch', 'ttsCmd', 'ttsMeta', 'translate', 'cancelPending', 'setConc', 'stop', 'setOnline', 'trStatsReset'];

async function run(present) {
  const label = present ? 'bridge available' : 'bridge missing (old WebView)';
  const h = await H.start({ init: BRIDGE(present), scripts: '<script src="li-native.js"></script>', wait: 1800 }), pg = h.pg;
  const out = os.tmpdir() + '/ni-' + process.pid; fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + '/read.html', '<html><head><title>Readable</title></head><body><h1>Heading</h1><p id="p1">The quick brown fox jumps over the lazy dog near the river bank today.</p><p>Second paragraph with more words to read.</p></body></html>');
  await Promise.all([pg.waitForEvent('filechooser').then(fc => fc.setFiles([out + '/read.html'])), pg.evaluate(() => window.api.add())]); await pg.waitForTimeout(2200);
  const books = await pg.evaluate(() => window.__liTest.books()), RB = books[0]; ck(label + ': book imported', !!RB);
  await pg.evaluate(id => window.__liTest.openBook(id), RB.id); await pg.waitForTimeout(2500);
  const main = pg.mainFrame(), fr = pg.frames().find(f => f.parentFrame() === main);
  ck(label + ': book frame exists', !!fr);
  const sb = await pg.evaluate(() => document.getElementById('frame').getAttribute('sandbox'));
  ck(label + ': book frame has no allow-same-origin', !/allow-same-origin/.test(sb), sb);
  ck(label + ': the page cannot read into the book frame (opaque origin)', await pg.evaluate(() => { try { return document.getElementById('frame').contentDocument === null } catch (e) { return true } }));
  const probe = await fr.evaluate(() => {
    const r = {}; const t = f => { try { return String(f()) } catch (e) { return 'ERR:' + e.name } };
    r.bridge = typeof window.LiNativeBridge; r.androidBridge = typeof window.androidBridge; r.secBridge = typeof window.LiSecBridge; r.capacitor = typeof window.Capacitor; r.liCore = typeof window.LiCore; r.liSec = typeof window.LiSec; r.api = typeof window.api;
    r.parentDoc = t(() => parent.document.title); r.parentNative = t(() => parent.LiNative); r.parentBridge = t(() => parent.LiNativeBridge); r.parentApi = t(() => parent.api); r.parentLS = t(() => parent.localStorage.length); r.top = t(() => top.location.href);
    r.origin = location.origin; r.nativeType = typeof window.LiNative; r.hasPriv = ['bars', 'expOpen', 'expWrite', 'screenshot', 'keepAlive', 'packGet', 'packDel', 'audioSession', 'blockMenu', 'sleepTimer', 'synthWav'].filter(n => window.LiNative && typeof window.LiNative[n] === 'function');
    r.lsKeys = Object.keys(localStorage); r.libKey = localStorage.getItem('livingideas-state'); r.idbApp = null; return r;
  });
  ck(label + ': no channel objects in the book frame', probe.bridge === 'undefined' && probe.androidBridge === 'undefined' && probe.secBridge === 'undefined' && probe.capacitor === 'undefined' && probe.liCore === 'undefined' && probe.liSec === 'undefined' && probe.api === 'undefined', probe);
  ck(label + ': window.parent is unreachable from the book frame', /^ERR:SecurityError/.test(probe.parentDoc) && /^ERR:SecurityError/.test(probe.parentNative) && /^ERR:SecurityError/.test(probe.parentApi) && /^ERR:SecurityError/.test(probe.parentLS) && /^ERR:SecurityError/.test(probe.top), probe);
  ck(label + ': frame origin is opaque', probe.origin === 'null', probe.origin);
  ck(label + ': the frame proxy has none of the privileged functions', probe.hasPriv.length === 0, probe.hasPriv);
  const idbApp = await fr.evaluate(() => new Promise(res => { const r = indexedDB.open('livingideas-library'); r.onsuccess = () => res('OPENED'); r.onerror = () => res('refused'); setTimeout(() => res('timeout'), 3000) }));
  ck(label + ': the book frame cannot open the library database', idbApp === 'refused', idbApp);
  // every privileged request a hostile script can think of, sent to the page
  await pg.evaluate(() => { window.__nat.calls.length = 0 });
  await fr.evaluate(() => {
    const all = { blockMenu: [true], bars: ['#000000', '#000000', true], packs: [], packGet: ['de'], packDel: ['ar'], audioSession: ['t', true, 1, 2], keepAlive: [true, 'x', 'y', 1], screenshot: [], printHtml: ['<b>x</b>', 'n'], expOpen: ['a.wav', 'audio/wav'], expWrite: ['AAAA'], expPatch: [0, 'AAAA'], expClose: [true], synthWav: ['i', 't', 'v', 1, 'en'], sleepTimer: [5], sleepLeft: [], kaStopped: [], online: [], voices: [], ttsActive: [], trStats: [], snap: [], hello: [], h: [], constructor: [], __proto__: [], toString: [] };
    for (const m in all) parent.postMessage({ liBook: 1, type: 'native', m, a: all[m] }, '*');
    parent.postMessage({ liBook: 1, type: 'native', m: 'speak', a: ['i', 'x'.repeat(30000), 'en', '', 1, 1] }, '*');      // too long
    parent.postMessage({ liBook: 1, type: 'native', m: 'setConc', a: ['3'] }, '*');                                           // wrong type
    parent.postMessage({ liBook: 1, type: 'native', m: 'init', a: [1, 2, 3] }, '*');                                          // wrong count
    parent.postMessage({ liBook: 1, type: 'bridge', m: 'expWrite', a: ['AAAA'] }, '*');
    parent.postMessage({ liBook: 1, type: 'native', m: 'expWrite', a: ['AAAA'] }, '*');
    parent.postMessage('{"liBook":1,"type":"native","m":"bars"}', '*');
  });
  await pg.waitForTimeout(500);
  let calls = await pg.evaluate(() => window.__nat.calls.map(c => c[0]));
  ck(label + ': a hostile frame reaches NONE of the privileged functions through the page', calls.every(c => !PRIV.includes(c)), calls);
  ck(label + ': malformed variants of allowed functions are dropped', !calls.includes('speak') && !calls.includes('setConc'), calls);
  // the reader functions that a frame may ask for still go through (when the channel exists)
  await pg.evaluate(() => { window.__nat.calls.length = 0 });
  await fr.evaluate(() => { const N = window.LiNative; if (N) { N.printHtml('<b>x</b>', 'n'); N.packs(); N.init(); N.speak('i1', 'Hello there', 'en', '', 1, 1); N.speakBatch('[{"id":"a","t":"x","l":"en"}]', false); N.ttsCmd('pause'); N.stop(); N.translate('t1', 'Hello', 'en', 'ar'); N.cancelPending('["t1"]'); N.setConc(2); } });
  await pg.waitForTimeout(500);
  calls = await pg.evaluate(() => window.__nat.calls.map(c => c[0]));
  if (present) ck(label + ': the menu placeholders do nothing (no printHtml/packs reach the native side)', !calls.includes('printHtml') && !calls.includes('packs'), calls);
  if (present) ck(label + ': reader requests from the frame still reach the native side', ['init', 'speak', 'speakBatch', 'ttsCmd', 'stop', 'translate', 'cancelPending', 'setConc'].every(c => calls.includes(c)), calls);
  else { ck(label + ': no native function exists anywhere (fail closed)', calls.length === 0 && probe.nativeType === 'undefined' && (await pg.evaluate(() => typeof window.LiNative)) === 'undefined', { calls, frame: probe.nativeType }); }
  if (present) {
    const v = await fr.evaluate(async () => { const N = window.LiNative; N.voices(); await new Promise(r => setTimeout(r, 900)); return { v: N.voices(), s: N.trStats() } });
    ck(label + ': synchronous state reaches the frame through the page (voices, stats)', /Test/.test(v.v) && /"n":1/.test(v.s), v);
    const mainState = await pg.evaluate(() => ({ v: window.LiNative.voices(), on: window.LiNative.online(), n: Object.keys(window.LiNative).length }));
    ck(label + ': the page itself has the full native API', mainState.n >= 30, mainState);
    // the page can use the privileged ones
    await pg.evaluate(() => { window.__nat.calls.length = 0; window.LiNative.bars('#112233', '#112233', true); window.LiNative.keepAlive(true, 'a', 'b', 3) }); await pg.waitForTimeout(300);
    ck(label + ': the trusted page can call privileged functions', (await pg.evaluate(() => window.__nat.calls.map(c => c[0]))).join() === 'bars,keepAlive');
    const raw = await pg.evaluate(() => window.__nat.raw.filter(s => !JSON.parse(s).h).map(s => JSON.parse(s)));
    const seqs = raw.map(m => m.s); ck(label + ': every message carries the session token and a rising sequence', raw.every(m => typeof m.t === 'string' && m.t.length > 5) && seqs.every((s, i) => i === 0 || s > seqs[i - 1]), seqs.slice(0, 8));
  }
  if (present) {   // translation of the book inside the isolated frame: request -> page -> native -> page -> frame
    await fr.evaluate(() => { window.__liTrAPI && window.__liTrAPI.start('ar') });
    const tr = await fr.evaluate(async () => { for (let i = 0; i < 80; i++) { const s = window.__liTrAPI && window.__liTrAPI.state; if (s && s.total > 0 && s.done >= s.total) break; await new Promise(r => setTimeout(r, 100)) } return [].map.call(document.querySelectorAll('p'), p => p.textContent) });
    ck(label + ': translation works in the isolated frame (results come back through the page)', tr.length > 0 && tr.every(t => /^AR:/.test(t)), tr);
    await fr.evaluate(() => { window.__liTrAPI.revert && window.__liTrAPI.revert() }); await pg.waitForTimeout(300);
  }
  // storage: bound to this book, nothing else
  const lsr = await fr.evaluate(async () => {
    const cap = window.__LIISO.cap, id = null; localStorage.setItem('mine', 'v1'); parent.postMessage({ liBook: 1, type: 'ls', cap: 'f'.repeat(32), k: 'forged', v: '1' }, '*'); parent.postMessage({ liBook: 1, type: 'ls', k: 'nocap', v: '1' }, '*');
    parent.postMessage({ liBook: 1, type: 'ls', cap, k: 'x'.repeat(300), v: '1' }, '*'); parent.postMessage({ liBook: 1, type: 'ls', cap, k: 'big', v: 'y'.repeat(1100000) }, '*');
    window.__liGS.setItem('li-dock', 'not json'); window.__liGS.setItem('li-dock', '{"rate":1.5}'); window.__liGS.setItem('other', 'zzz');
    await new Promise(r => setTimeout(r, 400)); return { cap: typeof cap, own: localStorage.getItem('mine') };
  });
  await pg.waitForTimeout(300);
  const st = await pg.evaluate(id => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k).length } return { keys: Object.keys(o), dock: localStorage.getItem('li-dock'), bid: id } }, RB.id);
  ck(label + ': the frame writes only under its own book prefix', st.keys.includes('li:' + RB.id + ':mine') && !st.keys.some(k => /forged|nocap|^li:.*:x{50}|big|^other$|zzz/.test(k)), st.keys);
  ck(label + ': reader settings: valid JSON accepted, invalid ignored, no other global key', st.dock === '{"rate":1.5}', st.dock);
  const idb = await fr.evaluate(() => new Promise(res => { const r = indexedDB.open('li-tr', 1); r.onsuccess = () => { const db = r.result, tx = db.transaction('c', 'readwrite'); tx.objectStore('c').put({ t: 'hello' }, 'k1'); tx.oncomplete = () => { const g = db.transaction('c').objectStore('c').get('k1'); g.onsuccess = () => res(g.result); g.onerror = () => res('geterr') }; tx.onerror = () => res('puterr') }; r.onerror = () => res('openerr'); setTimeout(() => res('timeout'), 4000) }));
  ck(label + ': translation cache works through the page', idb && idb.t === 'hello', idb);
  const real = await pg.evaluate(id => new Promise(res => { const r = indexedDB.open('li:' + id + ':li-tr', 1); r.onsuccess = () => { const g = r.result.transaction('c').objectStore('c').get('k1'); g.onsuccess = () => res(g.result); }; r.onerror = () => res('err') }), RB.id);
  ck(label + ': the cache lives in the same per-book database as before (compatible)', real && real.t === 'hello', real);
  // reader functions in the isolated frame: highlight, note, clipboard, persistence
  const sel = async txt => fr.evaluate(t => { const p = document.getElementById('p1'), w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let tn, i = -1; while ((tn = w.nextNode())) { i = tn.data.indexOf(t); if (i >= 0) break } if (i < 0) return false; const r = document.createRange(); r.setStart(tn, i); r.setEnd(tn, i + t.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return true }, txt);
  ck(label + ': text can be selected in the book', await sel('quick brown fox'));
  await pg.waitForTimeout(400);
  const bar = await fr.evaluate(() => { const b = [...document.querySelectorAll('.li-ui')].find(x => x.querySelector('[data-cp]')); return b ? { colors: b.querySelectorAll('button[data-c]').length, note: !!b.querySelector('[data-n]'), copy: !!b.querySelector('[data-cp]') } : null });
  ck(label + ': selection bar appears', !!bar && bar.colors >= 3 && bar.note && bar.copy, bar);
  await fr.evaluate(() => { [...document.querySelectorAll('.li-ui')].find(x => x.querySelector('[data-cp]')).querySelector('button[data-c]').click() }); await pg.waitForTimeout(500);
  const hl = await fr.evaluate(() => [...document.querySelectorAll('mark.li-hl')].map(m => m.textContent).join('')); ck(label + ': highlight is created', hl === 'quick brown fox', hl);
  await sel('lazy dog'); await pg.waitForTimeout(400); await fr.evaluate(() => document.querySelector('.li-ui [data-n]').click()); await pg.waitForTimeout(300);
  await fr.evaluate(() => { document.querySelector('.li-ui textarea').value = 'iso note'; document.querySelector('.li-ui button[data-ok]').click() }); await pg.waitForTimeout(600);
  await sel('river bank'); await pg.waitForTimeout(400);
  const clip = await pg.context().grantPermissions(['clipboard-read', 'clipboard-write']).then(async () => { await fr.evaluate(() => document.querySelector('.li-ui [data-cp]').click()); await pg.waitForTimeout(500); return pg.evaluate(() => navigator.clipboard.readText().catch(e => 'ERR:' + e.message)) });
  ck(label + ': copy reaches the real clipboard from the isolated frame', clip === 'river bank', clip);
  await pg.evaluate(() => window.__liTest.closeBook()); await pg.waitForTimeout(800); await pg.evaluate(id => window.__liTest.openBook(id), RB.id); await pg.waitForTimeout(2500);
  const fr2 = pg.frames().find(f => f.parentFrame() === pg.mainFrame()), re = await fr2.evaluate(() => [...document.querySelectorAll('mark.li-hl')].map(m => m.textContent));
  ck(label + ': highlight and note come back after closing and reopening', re.includes('quick brown fox') && re.includes('lazy dog'), re);
  const saved = await pg.evaluate(async () => JSON.stringify(await window.api.state()).includes('iso note')); ck(label + ': the note is in the library data', saved);
  ck(label + ': no page errors', h.errs.length === 0, h.errs.slice(0, 3));
  await h.close();
}
(async () => { await run(true); await run(false); console.log(fail.length ? 'FAILED: ' + fail.join(' | ') : 'ALL OK'); process.exit(fail.length ? 1 : 0); })().catch(e => { console.error(e); process.exit(1) });
