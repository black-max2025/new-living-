/* Neural voice inside the ISOLATED reader frames (HTML book frame and PDF frame), production path (library page + Android platform script, desktop Chromium).
   The ONNX models are NOT available here (no downloaded packs, no inference runtime offline). So the app page gets a clearly labelled FAKE engine layer (window.__FAKE_NT):
   same pack list, voice lists, glue and broker as production, but "installed" state and synthesis (a sine tone, one word-timing entry per word) are fake.
   What this proves: the frame -> page protocol, validation, voice choice persistence, install/remove/in-use semantics, playback + highlight clocks in the frame, and that
   the frame stays isolated. It does NOT prove real model quality or speed (see docs/v4/17-regression-fix-report.md). */
const H = require('./lib-harness'), path = require('path'), os = require('os'), fs = require('fs');
(async () => {
  const dir = os.tmpdir() + '/nf-' + process.pid; fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/book.html', '<!DOCTYPE html><html><head><meta charset="utf-8"><title>NV Book</title></head><body><h1>Chapter one</h1><p>Hello world. This is the first paragraph of the book, it has enough text for the reader.</p><p>Second paragraph with more words to read aloud, in English.</p><p>Third paragraph. The voice should reach here too.</p></body></html>');
  const h = await H.start({ init: { content: '(' + (() => { if (window.top !== window) return; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; window.LiNative = { speakBatch() {}, ttsCmd() {}, translate() {}, keepAlive() {}, audioSession() {}, online() { return false }, setOnline() {}, packs() {}, sleepTimer() {}, sleepLeft() { return 0 }, voices() { return '[]' }, trStats() { return '{}' } }; }) + ')()' }, wait: 1800 });
  const pg = h.pg, fail = []; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) fail.push(n); };
  // ---- the FAKE neural layer in the app page (labelled) ----
  const fake = await pg.evaluate(async () => {
    const N = await window.liNtLoad(); window.__FAKE_NT = true;
    const inst = { 'kitten-en': true, 'voca-ar': true }; window.__inst = inst; window.__synth = []; window.__installs = []; window.__loads = 0; const real = N.makeEngine;
    N.simd = () => true;
    N.packs.installed = id => Promise.resolve(!!inst[id]);
    N.packs.install = (id, cb, sig) => new Promise((ok, no) => { window.__installs.push(id); let n = 0; const t = setInterval(() => { if (sig && sig.aborted) { clearInterval(t); const e = new Error('aborted'); e.code = 'abort'; return no(e) } n++; cb && cb(n * 1000, 3000, 'fake/' + id); if (n === 3) { clearInterval(t); inst[id] = true; ok() } }, 200) });
    const rm = N.packs.remove; N.packs.remove = id => N.packs.isInUse(id) ? Promise.reject(Object.assign(new Error('in use'), { code: 'inuse' })) : (delete inst[id], Promise.resolve([]));
    N.makeEngine = pack => { const r = real(pack); return { sr: 24000, pack, voiceList: r.voiceList, load() { window.__loads++; return Promise.resolve() }, synth(text, o) { window.__synth.push({ pack, text, voice: o.voice, speed: o.speed }); const words = [], re = /\S+/g; let m, t = 0; while ((m = re.exec(text))) { words.push({ s: m.index, e: m.index + m[0].length, t0: t }); t += 0.07 } const dur = Math.max(0.15, t), n = Math.round(dur * 24000), pcm = new Float32Array(n); for (let i = 0; i < n; i++) pcm[i] = 0.05 * Math.sin(i * 2 * Math.PI * 220 / 24000); return Promise.resolve({ pcm, sr: 24000, words, timing: 'phoneme' }) } } };
    N.glue.release('kitten-en'); N.glue.release('voca-ar'); return { fake: window.__FAKE_NT, simd: N.simd() };
  });
  ck('FAKE neural layer installed in the app page (test double, not real models)', fake.fake === true && fake.simd === true, fake);

  // ---- import: one HTML book and one PDF ----
  const imp = async (file, pdf) => { const fcp = pg.waitForEvent('filechooser'); pg.evaluate(() => { window.api.add().catch(() => {}) }); const fc = await fcp; await fc.setFiles([file]); await pg.waitForTimeout(2500); if (pdf) { await pg.click('button.chip[data-m=pdf]').catch(() => {}); await pg.click('#ioGo').catch(() => {}); await pg.waitForTimeout(1500); if (await pg.$('#ioGo')) await pg.click('#ioGo'); await pg.waitForTimeout(7000); } else await pg.waitForTimeout(1500); };
  await imp(dir + '/book.html', false); await imp(path.join(__dirname, 'testdata/pdf-plain.pdf'), true);
  const bk = await pg.evaluate(() => window.__liTest.books()), hb = bk.find(b => b.format === 'html' || b.format === 'epub'), pb = bk.find(b => b.format === 'pdf');
  ck('HTML book and PDF imported', !!hb && !!pb, bk.map(b => b.format));

  // ---- the same checks in either frame ----
  async function frameChecks(label, fr, viaParent) {
    await fr.locator('body').click({ timeout: 4000 }).catch(() => {});
    const r = await fr.evaluate(async viaParent => {
      const out = {}, lw = viaParent ? parent.liNtLoad : window.liNtLoad;
      out.hasLoader = typeof lw; const N = await lw(); out.proxy = !!N.__frame; out.simd = N.simd();
      out.realCore = typeof N.makeEngine === 'function' && !N.core;   // the models are not in the frame
      out.noOrt = typeof window.ort === 'undefined';
      out.parentNT = viaParent ? typeof parent.NT : 'n/a';
      out.langs = Object.keys(N.langPacks).sort().join(',');
      await N.glue.refresh(); out.optEn = N.glue.options('en').map(o => o.val).join(','); out.optAr = N.glue.options('ar').length; out.optFr = N.glue.options('fr').length;
      out.size = N.packs.size('kitten-en') > 0;
      out.pickEn = (N.glue.pick('en') || {}).val;
      // missing language pack -> same error code as before (reader shows its normal fallback)
      out.nopack = await N.glue.prepare('fr').then(() => 'ok', e => e && e.code); out.nolang = await N.glue.prepare('zz').then(() => 'ok', e => e && e.code);
      // voice choice persists in the APP (shared by every reader), not in the frame
      const second = N.glue.options('en')[1]; N.glue.setSel('en', second.val); await new Promise(r => setTimeout(r, 400)); out.selAfter = N.glue.getSel('en'); out.chosen = second.val;
      const x = await N.glue.prepare('en'); out.prepVoice = x.voice; out.prepPack = x.pack; out.sr = x.eng.sr;
      const s = await x.eng.synth('Hello brave new world', { voice: x.voice, speed: 1.25, first: true });
      out.pcm = s.pcm instanceof Float32Array && s.pcm.length > 1000; out.timing = s.timing; out.nwords = (s.words || []).length;
      // playback: speaker (PDF reader style) with callbacks driven by the audio clock in the frame
      const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC(); await ctx.resume().catch(() => {}); out.ctx = ctx.state;
      const ev = []; const sp = N.speaker({ ctx, engine: x.eng, voice: x.voice, speed: 1, vol: 1 });
      await new Promise(res => { sp.speak('First sentence here.', { start: () => ev.push('s1'), end: () => ev.push('e1') }); sp.speak('Second one follows.', { start: () => ev.push('s2'), end: () => { ev.push('e2'); res() }, error: e => { ev.push('err'); res() } }); setTimeout(res, 6000); });
      out.speakEv = ev.join(','); sp.close();
      // player (book reader style): unit/chunk/word hooks, pause/resume, speed
      const txt = ['Alpha beta gamma delta.', 'Epsilon zeta eta theta.'], hk = []; let ended = null; const pe = new Promise(r => ended = r);
      const pl = N.player({ ctx, engine: x.eng, voice: x.voice, speed: 1, count: 2, stopAt: Infinity, text: i => txt[i], hooks: { unit: i => hk.push('u' + i), chunk: (i, s, e) => hk.push('c' + i), word: (i, s, e) => hk.push('w'), end: () => { hk.push('end'); ended() }, error: e => { hk.push('err:' + (e && e.message)); ended() } } });
      pl.start(0, 0); await new Promise(r => setTimeout(r, 700)); pl.pause(); const pp = pl.pos(); await new Promise(r => setTimeout(r, 300)); const during = hk.length; pl.resume(); pl.setSpeed(1.5);
      await Promise.race([pe, new Promise(r => setTimeout(r, 7000))]); out.hooks = hk.join(','); out.pausePos = pp; out.paused = typeof during === 'number'; pl.stop();
      // pack accounting (a pack being read cannot be removed)
      N.packs.inUse('kitten-en', true); await new Promise(r => setTimeout(r, 300)); out.inUseRm = await N.packs.remove('kitten-en').then(() => 'removed', e => e && e.code);
      N.packs.inUse('kitten-en', false); await new Promise(r => setTimeout(r, 300));
      return out;
    }, viaParent);
    console.log(label, JSON.stringify(r));
    ck(label + ': loader exists, proxy NT (no models / ORT inside the frame)', r.hasLoader === 'function' && r.proxy && r.simd && r.noOrt, r);
    ck(label + ': languages, installed voices, picker work (en 2 packs? kitten voices, ar, fr none)', /ar/.test(r.langs) && /kitten-en\|eleanor/.test(r.optEn) && r.optAr > 0 && r.optFr === 0 && r.size && /kitten-en/.test(r.pickEn), r);
    ck(label + ': missing pack / language -> same error codes as before (nopack / nolang)', r.nopack === 'nopack' && r.nolang === 'nolang', r);
    ck(label + ': chosen voice stored in the app and used', r.selAfter === r.chosen && r.prepVoice === r.chosen.split('|')[1] && r.prepPack === 'kitten-en', r);
    ck(label + ': synth returns audio + phoneme word timing across the broker', r.pcm && r.timing === 'phoneme' && r.nwords === 4 && r.sr === 24000, r);
    ck(label + ': speaker plays queued pieces in order (start/end events)', /^s1,e1,s2,e2$/.test(r.speakEv) || (r.ctx !== 'running' && /s1/.test(r.speakEv) === false), r);
    ck(label + ': player hooks fire for units / chunks / words and finish', /u0/.test(r.hooks) && /c0/.test(r.hooks) && /w/.test(r.hooks) && /u1/.test(r.hooks) && /end$/.test(r.hooks) && !/err/.test(r.hooks), r);
    ck(label + ': pack in use cannot be removed', r.inUseRm === 'inuse', r);
    if (viaParent) ck(label + ': parent.NT facade available after load', r.parentNT === 'object', r);
  }
  await pg.evaluate(id => window.__liTest.openBook(id), hb.id); await pg.waitForTimeout(3500);
  let fr = pg.frames().find(f => f !== pg.mainFrame() && f.parentFrame() === pg.mainFrame());
  const sb = await pg.evaluate(() => document.getElementById('frame').getAttribute('sandbox')); ck('book frame is sandboxed without allow-same-origin', sb && !/allow-same-origin/.test(sb), sb);
  await frameChecks('HTML frame', fr, false);
  // ---- install / abort / remove through the broker (fake download, real validation) ----
  const ins = await fr.evaluate(async () => {
    const N = await window.liNtLoad(), out = {}, prog = [];
    await N.packs.install('kitten-fr', (d, t, k) => prog.push(d + '/' + t)).then(() => out.inst = 'ok', e => out.inst = 'ERR:' + e.message);
    out.progress = prog.length; out.nowInstalled = await N.packs.installed('kitten-fr'); out.optFr = (await N.glue.refresh(), N.glue.options('fr').length);
    const ac = new AbortController(); const p = N.packs.install('kitten-es', null, ac.signal).then(() => 'ok', e => 'ERR:' + (e.code || e.message)); setTimeout(() => ac.abort(), 250); out.abort = await p; out.esInstalled = await N.packs.installed('kitten-es');
    const p1 = N.packs.install('kitten-it', null).then(() => 'ok', e => 'ERR:' + (e.code || e.message)), p2 = N.packs.install('kitten-es', null).then(() => 'ok', e => 'ERR:' + (e.code || e.message)); out.two = [await p1, await p2];
    await N.packs.remove('kitten-fr').then(() => out.rm = 'ok', e => out.rm = 'ERR:' + e.code); out.frGone = !(await N.packs.installed('kitten-fr'));
    return out;
  });
  console.log(JSON.stringify(ins));
  ck('install via broker: progress events arrive, pack becomes available to the picker', ins.inst === 'ok' && ins.progress >= 2 && ins.nowInstalled && ins.optFr > 0, ins);
  ck('install can be aborted from the frame', /^ERR:abort/.test(ins.abort) && !ins.esInstalled, ins);
  ck('only one install at a time', ins.two.filter(x => x === 'ok').length === 1 && ins.two.some(x => /busy/.test(x)), ins);
  ck('remove via broker works for a pack that is not in use', ins.rm === 'ok' && ins.frGone, ins);
  const synthBook = await pg.evaluate(() => window.__synth.length); ck('the page (not the frame) ran the engine', synthBook >= 3, synthBook);
  // the reader\'s own listen panel (dock) uses the same loader: it must find a working loader inside the frame
  const dk = await fr.evaluate(() => ({ iso: typeof window.__LIISO, ld: typeof window.liNtLoad, origin: location.origin })); ck('book frame opaque origin with loader', dk.origin === 'null' && dk.ld === 'function', dk);

  // ---- PDF frame ----
  await pg.evaluate(id => window.__liTest.openBook(id), pb.id); await pg.waitForTimeout(6000);
  fr = pg.frames().find(f => f !== pg.mainFrame() && f.parentFrame() === pg.mainFrame());
  const sb2 = await pg.evaluate(() => document.getElementById('frame').getAttribute('sandbox')); ck('PDF frame is sandboxed without allow-same-origin', sb2 && !/allow-same-origin/.test(sb2), sb2);
  await frameChecks('PDF frame', fr, true);

  // ---- attacks from inside the (assumed compromised) PDF frame against the ntx broker ----
  const S0 = await pg.evaluate(() => JSON.parse(JSON.stringify(window.__ntxStats)));
  const att = await fr.evaluate(async () => {
    const RP = window.__LIRP, cap = (window.__LIISO || {}).cap, out = {}; let n = 90000;
    const ask = (msg, ms) => new Promise(res => { const r = msg.rid; const hnd = e => { const d = e.data; if (d && d.liNat === 1 && d.k === 'ntx' && d.rid === r) { removeEventListener('message', hnd); res(d.ok ? 'OK' : 'ERR:' + (d.err && d.err.code || d.err && d.err.message)) } }; addEventListener('message', hnd); RP.postMessage(Object.assign({ liBook: 1, type: 'ntx', cap }, msg), '*'); setTimeout(() => { removeEventListener('message', hnd); res('NOREPLY') }, ms || 900) });
    const eng = await ask({ rid: ++n, op: 'engine', a: { pack: 'kitten-en' } }); out.engine = eng;
    // a valid handle number: take it from a fresh proxy call
    const N = await window.liNtLoad(); const e2 = await N.glue.engine('kitten-en'); const h = (() => { let hh = null; try { hh = e2.__h } catch (e) {} return hh })();
    out.badop = await ask({ rid: ++n, op: 'exec', a: {} }); out.proto = await ask({ rid: ++n, op: '__proto__', a: {} }); out.ctor = await ask({ rid: ++n, op: 'constructor', a: {} });
    out.unknownPack = await ask({ rid: ++n, op: 'engine', a: { pack: '../../etc/passwd' } }); out.protoPack = await ask({ rid: ++n, op: 'engine', a: { pack: 'constructor' } }); out.notInstalled = await ask({ rid: ++n, op: 'engine', a: { pack: 'kitten-fr' } });
    out.badHandle = await ask({ rid: ++n, op: 'synth', a: { h: 99999, text: 'x', voice: 'eleanor', speed: 1 } }); out.strHandle = await ask({ rid: ++n, op: 'synth', a: { h: '1', text: 'x', voice: 'eleanor', speed: 1 } });
    const hs = [1, 2, 3, 4]; let okh = null; for (const k of hs) { const r = await ask({ rid: ++n, op: 'synth', a: { h: k, text: 'ok', voice: 'eleanor', speed: 1 } }); if (r === 'OK') { okh = k; break } } out.okh = okh;
    const hh = okh || 1;
    out.hugeText = await ask({ rid: ++n, op: 'synth', a: { h: hh, text: 'x'.repeat(6001), voice: 'eleanor', speed: 1 } }); out.emptyText = await ask({ rid: ++n, op: 'synth', a: { h: hh, text: '', voice: 'eleanor', speed: 1 } });
    out.fastSpeed = await ask({ rid: ++n, op: 'synth', a: { h: hh, text: 'x', voice: 'eleanor', speed: 50 } }); out.zeroSpeed = await ask({ rid: ++n, op: 'synth', a: { h: hh, text: 'x', voice: 'eleanor', speed: 0 } }); out.nanSpeed = await ask({ rid: ++n, op: 'synth', a: { h: hh, text: 'x', voice: 'eleanor', speed: 'fast' } });
    out.badVoice = await ask({ rid: ++n, op: 'synth', a: { h: hh, text: 'x', voice: '../../model', speed: 1 } }); out.otherPackVoice = await ask({ rid: ++n, op: 'synth', a: { h: hh, text: 'x', voice: '1', speed: 1 } });
    out.selBad = await ask({ rid: ++n, op: 'setSel', a: { lang: 'en', val: 'kitten-en|evil' } }); out.selLang = await ask({ rid: ++n, op: 'setSel', a: { lang: '__proto__', val: 'x' } }); out.selNotInst = await ask({ rid: ++n, op: 'setSel', a: { lang: 'fr', val: 'kitten-fr|amelie' } });
    out.instBad = await ask({ rid: ++n, op: 'install', a: { id: 'https://evil.example/model' } }); out.instProto = await ask({ rid: ++n, op: 'install', a: { id: 'toString' } }); out.rmBad = await ask({ rid: ++n, op: 'remove', a: { id: '../x' } });
    out.inUseBad = await ask({ rid: ++n, op: 'inUse', a: { pack: 'nope', on: true } });
    out.replay = await ask({ rid: 5, op: 'state', a: {} }); out.hugeRid = await ask({ rid: 9e9, op: 'state', a: {} });
    // other capabilities / sources
    RP.postMessage({ liBook: 1, type: 'ntx', cap: 'forged', rid: ++n, op: 'state', a: {} }, '*'); RP.postMessage({ liBook: 1, type: 'ntx', rid: ++n, op: 'state', a: {} }, '*'); RP.postMessage({ liBook: 1, type: 'ntx', cap: [cap], rid: ++n, op: 'state', a: {} }, '*');
    // flood: the rate limit must cut it off without answering everything
    const n0 = n; let fl = 0; const cnt = e => { const d = e.data; if (d && d.liNat === 1 && d.k === 'ntx' && d.rid > n0) fl++ }; addEventListener('message', cnt); for (let i = 0; i < 1500; i++) RP.postMessage({ liBook: 1, type: 'ntx', cap, rid: n + i + 1, op: 'inUse', a: { pack: 'kitten-en', on: false } }, '*'); await new Promise(r => setTimeout(r, 900)); out.flood = fl; removeEventListener('message', cnt);
    return out;
  });
  console.log(JSON.stringify(att));
  ck('unknown / prototype ops rejected', ['badop', 'proto', 'ctor'].every(k => /ERR/.test(att[k])), att);
  ck('unknown / path-like / prototype / not-installed pack ids rejected', ['unknownPack', 'protoPack', 'notInstalled'].every(k => /ERR/.test(att[k])), att);
  ck('bad / string handles rejected', /ERR/.test(att.badHandle) && /ERR/.test(att.strHandle), att);
  ck('text too long / empty, speed out of range or not a number rejected', ['hugeText', 'emptyText', 'fastSpeed', 'zeroSpeed', 'nanSpeed'].every(k => /ERR/.test(att[k])), att);
  ck('voice must belong to the handle\'s pack', /ERR/.test(att.badVoice) && /ERR/.test(att.otherPackVoice), att);
  ck('setSel: voice not in the installed options, bad language, language without installed pack rejected', ['selBad', 'selLang', 'selNotInst'].every(k => /ERR/.test(att[k])), att);
  ck('install / remove / inUse only for real pack ids (no URL, no prototype keys)', ['instBad', 'instProto', 'rmBad', 'inUseBad'].every(k => /ERR/.test(att[k])), att);
  ck('replayed / far-future request numbers not answered', att.replay === 'NOREPLY' && att.hugeRid === 'NOREPLY', att);
  ck('request flood is rate limited (some answered, not all)', att.flood > 0 && att.flood < 1000, att.flood);
  const S1 = await pg.evaluate(() => JSON.parse(JSON.stringify(window.__ntxStats))); ck('broker counted denials', S1.denied > S0.denied + 3, { S0, S1 });
  // forged from the MAIN page (wrong source) with the leaked PDF capability
  const forge = await pg.evaluate(async () => { const cap = window.__pdfCap, b = window.__ntxStats.denied; window.postMessage({ liBook: 1, type: 'ntx', cap, rid: 777777, op: 'state', a: {} }, '*'); await new Promise(r => setTimeout(r, 300)); return { d: window.__ntxStats.denied - b, last: window.__ntxStats.last } });
  ck('cap + wrong source (main page) denied', forge.d >= 1 && forge.last === 'source', forge);
  // the isolation itself is unchanged
  const iso = await fr.evaluate(() => { const t = f => { try { return String(f()) } catch (e) { return 'ERR:' + e.name } }; return { origin: location.origin, doc: t(() => window.__LIRP.document), desk: t(() => typeof window.liDesk), native: t(() => window.__LIRP.LiNative), idb: t(() => typeof window.indexedDB), ntdb: null } });
  ck('isolation intact: opaque origin, parent/native unreachable, no liDesk', iso.origin === 'null' && /^ERR:Securit/.test(iso.doc) && iso.desk === 'undefined' && /^ERR:Securit/.test(iso.native), iso);
  const nt = await fr.evaluate(() => new Promise(r => { const q = indexedDB.open('li-neural'); q.onsuccess = () => r('OPENED'); q.onerror = () => r('blocked') }));
  ck('app neural database (li-neural) not reachable from the frame', nt === 'blocked', nt);
  // closing the PDF releases what the frame held (pack no longer "in use")
  await pg.evaluate(() => { document.getElementById('frame').src = 'about:blank' }); await pg.waitForTimeout(1200);
  const left = await pg.evaluate(() => window.NT.packs.isInUse('kitten-en')); ck('after the frame is closed nothing stays marked "in use"', left === false, left);
  console.log('page errors', h.errs.slice(0, 4)); ck('no page errors', h.errs.length === 0, h.errs);
  await h.close(); console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})();
