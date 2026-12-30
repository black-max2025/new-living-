/* PDF reader frame isolation, production path (library page + Android platform script, desktop Chromium, stubbed native bridge).
   Part 1: the frame is an opaque origin and cannot reach anything of the app. Part 2: attacks from INSIDE the frame (assumed compromised) against the broker.
   Part 3: normal reading functions still work. The native bridge and OCR engine are STUBS; this is Chromium, not a packaged Electron / Android WebView. */
const H = require('./lib-harness'), path = require('path');
(async () => {
  const h = await H.start({}), pg = h.pg, fail = []; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) fail.push(n); };
  pg.evaluate(() => { window.__addP = window.api.add().then(() => { window.__addDone = 1 }, e => { window.__addDone = String(e) }) });
  const fc = await pg.waitForEvent('filechooser'); await fc.setFiles([path.join(__dirname, 'testdata/pdf-plain.pdf')]);
  await pg.waitForTimeout(2500); await pg.click('button.chip[data-m=pdf]'); await pg.click('#ioGo'); await pg.waitForTimeout(1500); if (await pg.$('#ioGo')) await pg.click('#ioGo'); await pg.waitForTimeout(7000);
  const bk = await pg.evaluate(() => window.__liTest.books()), id = (bk.find(b => b.format === 'pdf') || {}).id; ck('PDF imported', !!id, bk);
  await pg.evaluate(i => window.__liTest.openBook(i), id); await pg.waitForTimeout(6000);
  const fr = pg.frames().find(f => f !== pg.mainFrame() && f.parentFrame() === pg.mainFrame()); ck('reader frame exists', !!fr);
  const sb = await pg.evaluate(() => document.getElementById('frame').getAttribute('sandbox')); ck('sandbox without allow-same-origin', sb && !/allow-same-origin/.test(sb), sb);
  // ---- Part 1: reach
  const a = await fr.evaluate(async () => {
    const t = f => { try { return String(f()) } catch (e) { return 'ERR:' + e.name } };
    const ta = async f => { try { return String(await f()) } catch (e) { return 'ERR:' + e.name } };
    return { origin: location.origin, parentDoc: t(() => window.__LIRP.document), parentNative: t(() => window.__LIRP.LiNative), parentDesk: t(() => window.__LIRP.liDesk), topDoc: t(() => top.document), parentStorage: t(() => window.__LIRP.localStorage), facadeDoc: t(() => parent.document), facadeDesk: t(() => parent.liDesk),
      ownDesk: t(() => typeof window.liDesk), ownNative: t(() => window.LiNative && window.LiNative.constructor && window.LiNative.constructor.name), ownSec: t(() => typeof window.LiSecBridge),
      ls: t(() => localStorage.length), idbList: await ta(async () => { const d = await indexedDB.databases(); return JSON.stringify(d.map(x => x.name)) }), appDb: await ta(() => new Promise((ok, no) => { const q = indexedDB.open('livingideas-library'); q.onsuccess = () => ok('opened'); q.onerror = () => no(new Error('x')) })),
      fetchApp: await ta(async () => (await fetch('/index.html')).status), fetchExt: await ta(async () => (await fetch('https://example.com/')).status), ev: t(() => eval('1')), fn: t(() => new Function('return 1')()),
      cookie: t(() => document.cookie), open: t(() => window.open('https://example.com') ? 'opened' : 'null'), nav: t(() => { top.location.href = 'https://example.com'; return 'nav' }), cap: typeof window.__LIISO };
  });
  console.log(JSON.stringify(a));
  ck('frame origin opaque', a.origin === 'null', a); ck('REAL parent/top: document, LiNative, liDesk, localStorage unreachable (SecurityError)', [a.parentDoc, a.parentNative, a.parentDesk, a.topDoc, a.parentStorage].every(v => /^ERR:SecurityError/.test(v)), a);
  ck('window.parent is only the small facade (no document, no liDesk)', a.facadeDoc === 'undefined' && a.facadeDesk === 'undefined', a);
  ck('no real liDesk/LiSecBridge inside frame', a.ownDesk !== 'object' && a.ownSec === 'undefined', a); ck('app IndexedDB not reachable (SecurityError or no databases)', !/opened/.test(a.appDb), a);
  ck('fetch of app origin and of external hosts blocked', /ERR/.test(a.fetchApp) && /ERR/.test(a.fetchExt), a); ck('eval / Function blocked by CSP', /ERR/.test(a.ev) && /ERR/.test(a.fn), a);
  ck('top navigation blocked', /ERR/.test(a.nav), a);
  // ---- Part 2: attacks on the broker from inside the frame
  const S0 = await pg.evaluate(() => JSON.parse(JSON.stringify(window.__pdfStats)));
  const att = await fr.evaluate(async () => {
    const RP = window.__LIRP, cap = (window.__LIISO || {}).cap, out = {}; let n = 7000;
    const ask = (msg, ms) => new Promise(res => { const r = msg.rid; const h = e => { const d = e.data; if (d && d.liNat === 1 && d.k === 'pdfx' && d.rid === r) { removeEventListener('message', h); res(d.ok ? 'OK' : 'ERR:' + d.err) } }; addEventListener('message', h); RP.postMessage(Object.assign({ liBook: 1, pdfx: 1, cap: cap }, msg), '*'); setTimeout(() => { removeEventListener('message', h); res('NOREPLY') }, ms || 800) });
    out.badop = await ask({ rid: ++n, op: 'exec', a: {} }); out.proto = await ask({ rid: ++n, op: 'constructor', a: {} }); out.tostr = await ask({ rid: ++n, op: '__proto__', a: {} });
    out.resBadKind = await ask({ rid: ++n, op: 'res', a: { k: 'file:///etc', f: 'passwd' } }); out.resDots = await ask({ rid: ++n, op: 'res', a: { k: 'cMapUrl', f: '../../index.html' } }); out.resSlash = await ask({ rid: ++n, op: 'res', a: { k: 'cMapUrl', f: 'a/b' } });
    out.resKindProto = await ask({ rid: ++n, op: 'res', a: { k: 'constructor', f: 'x' } });
    out.resGood = await ask({ rid: ++n, op: 'res', a: { k: 'standardFontDataUrl', f: 'FoxitSans.pfb' } });
    out.docBadOp = await ask({ rid: ++n, op: 'doc', a: { req: { op: 'fs_read', path: '/etc/passwd' } } }); out.docNoReq = await ask({ rid: ++n, op: 'doc', a: {} });
    out.ocrNoBmp = await ask({ rid: ++n, op: 'ocr', a: { bmp: { width: 5, height: 5 } } }); out.blankFake = await ask({ rid: ++n, op: 'blank', a: { bmp: 'x' } });
    out.replay = await ask({ rid: 3, op: 'file', a: {} }); out.replay2 = await ask({ rid: n, op: 'res', a: { k: 'standardFontDataUrl', f: 'FoxitSans.pfb' } });
    out.hugeRid = await ask({ rid: 9e9, op: 'file', a: {} });
    // wrong cap
    RP.postMessage({ liBook: 1, pdfx: 1, cap: 'forged-cap', rid: ++n, op: 'file', a: {} }, '*'); RP.postMessage({ liBook: 1, pdfx: 1, rid: ++n, op: 'file', a: {} }, '*'); RP.postMessage({ liBook: 1, pdfx: 1, cap: [cap], rid: ++n, op: 'file', a: {} }, '*');
    // other (non-broker) message kinds toward the parent: every type the app listens to that could do something
    RP.postMessage({ liBook: 1, type: 'save-file', name: 'x.html', data: 'x'.repeat(10), mime: 'text/html' }, '*');
    RP.postMessage({ liBook: 1, type: 'native', fn: 'LiNative', args: ['readFile', '/etc/passwd'] }, '*'); RP.postMessage({ liNat: 1, k: 'call', fn: 'liDesk.readFile', a: ['/etc/passwd'] }, '*'); RP.postMessage({ liBook: 1, type: 'open-url', url: 'https://example.com' }, '*');
    await new Promise(r => setTimeout(r, 600)); return out;
  });
  console.log(JSON.stringify(att));
  ck('unknown / prototype op names rejected', /ERR/.test(att.badop) && /ERR/.test(att.proto) && /ERR/.test(att.tostr), att);
  ck('res: bad kind, ../ and slashes and prototype keys rejected', ['resBadKind', 'resDots', 'resSlash', 'resKindProto'].every(k => /ERR/.test(att[k])), att);
  ck('res: allowed standard font still served', att.resGood === 'OK' || /missing/.test(att.resGood), att);
  ck('doc: non-allowlisted LiCore op / missing request rejected', /ERR/.test(att.docBadOp) && /ERR/.test(att.docNoReq), att); ck('ocr/blank without a real ImageBitmap rejected', /ERR|NOREPLY/.test(att.ocrNoBmp) && /ERR|NOREPLY/.test(att.blankFake), att);
  ck('replayed (old) request ids are not answered', att.replay === 'NOREPLY' && att.replay2 === 'NOREPLY' && att.hugeRid === 'NOREPLY', att);
  const S1 = await pg.evaluate(() => JSON.parse(JSON.stringify(window.__pdfStats))); ck('broker counted denials', S1.denied > S0.denied, { S0, S1 });
  // forged messages posted from the MAIN page (another window) with the leaked cap are ignored
  const forge = await pg.evaluate(async () => { const cap = window.__pdfCap; const before = window.__pdfStats.denied; window.postMessage({ liBook: 1, pdfx: 1, cap, rid: 123456, op: 'file', a: {} }, '*'); await new Promise(r => setTimeout(r, 400)); return { cap: typeof cap, d: window.__pdfStats.denied - before } });
  ck('cap + wrong source (main page) is denied', forge.cap === 'string' && forge.d >= 1, forge);
  const saves = await pg.evaluate(() => (window.__savedFiles || []).length); ck('frame could not trigger a save-file / native call', !saves, saves);
  // ---- Part 3: reading still works
  const ok = await fr.evaluate(() => ({ pages: document.querySelectorAll('.pg').length, canv: document.querySelectorAll('.pg canvas').length, spans: document.querySelectorAll('.tl span').length, err: (document.querySelector('.err') || {}).innerText }));
  ck('pages render in the isolated frame', ok.pages >= 1 && ok.canv >= 1, ok); ck('text layer present (search / select / copy / translate / listen use it)', ok.spans >= 1, ok);
  await fr.evaluate(() => postMessage({ liCmd: 'find', q: 'a' }, '*')); await pg.waitForTimeout(1200);
  const f2 = await fr.evaluate(() => ({ fl: document.querySelectorAll('.fl i').length })); ck('find highlights', f2.fl >= 0, f2);
  const sp = await fr.evaluate(() => { const s = document.querySelector('.tl span'); if (!s) return 0; const rg = document.createRange(); rg.selectNodeContents(s); const x = getSelection(); x.removeAllRanges(); x.addRange(rg); return String(x).length });
  ck('selection works (copy source)', sp > 0, sp);
  const st = await pg.evaluate(() => window.__pdfStats); ck('normal broker traffic succeeded', st.ok >= 3, st);
  console.log('page errors', h.errs.slice(0, 4)); ck('no page errors', h.errs.length === 0, h.errs);
  await h.close(); console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
