// Phase 7: (A) security engine against the real Rust core (signed rules with the real signing tool, rollback refusal, repair policy, untrusted-state import),
// (B) the book frame in the real library page: a stored book that carries scripts / handlers / javascript: links / external loads must NOT reach the app,
// while the reader (its own nonce'd scripts) keeps working, and the attempt is logged.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process'), JSZip = require('jszip'), crypto = require('crypto');
const W = path.join(__dirname, '..'), root = require('os').tmpdir() + '/sec-' + process.pid, out = root + '-out'; fs.mkdirSync(out, { recursive: true });
fs.cpSync(W + '/web-src', root, { recursive: true }); fs.mkdirSync(root + '/lib', { recursive: true }); fs.copyFileSync(W + '/node_modules/jszip/dist/jszip.min.js', root + '/lib/jszip.min.js'); fs.copyFileSync(W + '/platform/platform-android.js', root + '/platform-android.js');
fs.writeFileSync(root + '/index.html', fs.readFileSync(W + '/web-src/library.html', 'utf8').replace('<script src="i18n.js"></script>', '<script src="lib/jszip.min.js"></script><script src="formats.js"></script><script src="pdfgeo.js"></script><script src="ar-fix.js"></script><script src="tts-prep.js"></script><script src="convert.js"></script><script src="li-jobs.js"></script><script src="li-sec.js"></script><script src="li-secui.js"></script><script src="platform-android.js"></script><script src="i18n.js"></script>'));
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml' };
const hits = []; const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u.startsWith('/evil')) { hits.push(u); r.writeHead(200); r.end(); return } if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-type': types[u.split('.').pop()] || 'application/octet-stream' }); r.end(b) }) });
const fail = [], ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x === undefined ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 260)); if (!c) fail.push(n) };
const BIN = process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc');
function server(env) { const proc = cp.spawn(BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, env) }); const waiters = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = waiters.shift(); if (w) w(l) }); let chain = Promise.resolve(); const call = j => chain = chain.then(() => new Promise(res => { waiters.push(res); proc.stdin.write(j.replace(/\n/g, ' ') + '\n') })); return { proc, call, op: async (op, req) => { const o = JSON.parse(await call(JSON.stringify(Object.assign({ op }, req || {})))); return o.result !== undefined ? o.result : o } } }

(async () => {
  // ---------- A. engine ----------
  const S = server({ LI_TEST: '1' }); await S.op('sec_reset');
  const pk = out + '/priv.pem'; const pub = JSON.parse(cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'gen', pk]).toString());
  const rf = (v, extra) => { const f = out + '/rules' + v + '.json'; fs.writeFileSync(f, JSON.stringify(Object.assign({ v, issued: 1, expires: 4e12, blockedSchemes: ['javascript', 'data'], blockedExt: ['exe', 'zzz'], blockedHosts: ['evil.example'] }, extra || {}))); return f };
  const sign = (v, key) => JSON.parse(cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'sign', key || pk, rf(v)]).toString());
  const keys = pub.keys;
  ck('rules signed by the maintainer tool verify with the pinned key', (await S.op('sec_rules_verify', { envelope: sign(2), keys })).ok === true);
  const t = sign(3); const tb = Buffer.from(t.payload, 'base64'); tb[10] ^= 1; ck('tampered payload is refused (fingerprint)', (await S.op('sec_rules_verify', { envelope: Object.assign({}, t, { payload: tb.toString('base64') }), keys })).ok === false);
  cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'gen', out + '/other.pem']); ck('rules signed by an unpinned key are refused', (await S.op('sec_rules_verify', { envelope: sign(3, out + '/other.pem'), keys })).ok === false);
  ck('no pinned keys = no update accepted', (await S.op('sec_rules_verify', { envelope: sign(3), keys: [] })).ok === false);
  const c2 = await S.op('sec_rules_commit', { envelope: sign(5), keys }); ck('valid newer rules activate', c2.ok === true && c2.version === 5, c2);
  ck('active rules apply (new extension blocked)', (await S.op('sec_check', { what: 'filename', value: 'a.zzz' })).ok === false);
  const old = await S.op('sec_rules_commit', { envelope: sign(4), keys }); ck('rollback to an older ruleset is refused; active stays', old.ok === false && (await S.op('sec_status')).rules.version === 5, old);
  const rb = await S.op('sec_rules_rollback'); ck('manual rollback restores the previous (bundled) rules', rb.ok === true && (await S.op('sec_check', { what: 'filename', value: 'a.zzz' })).ok === true, rb);
  ck('javascript: link blocked by the baseline even offline', (await S.op('sec_check', { what: 'url', value: 'javascript:parent.x()' })).ok === false && (await S.op('sec_check', { what: 'url', value: 'https://example.com/a' })).ok === true);
  ck('double extension is caught', (await S.op('sec_check', { what: 'filename', value: 'book.pdf.exe' })).ok === false);
  const heal = async (a, c) => S.op('sec_heal', { action: a, target: { class: c || 'user-data', path: 'x' } });
  const hs = {}; for (const a of ['delete-book', 'delete-backup', 'change-id', 'edit-annotation', 'edit-progress', 'rebuild-userdb', 'replace-user-file', 'edit-quote']) hs[a] = await heal(a); ck('repairs that could change user data never run on their own (need consent)', Object.values(hs).every(h => h.allowed !== true && h.allowed !== 'auto'), hs['delete-book']);
  const nl = await heal('update-native-lib', 'native'); ck('updating native libraries outside an official release is forbidden', nl.allowed !== true && nl.allowed !== 'auto' && !nl.needsConsent, nl);
  ck('temp cleanup is allowed automatically', (await heal('clean-temp', 'temp')).allowed !== false);
  for (let i = 0; i < 3; i++) await S.op('sec_component', { name: 'tts-optional', ev: 'fail' }); const cs = await S.op('sec_component', { name: 'reader', ev: 'fail' }); for (let i = 0; i < 3; i++) await S.op('sec_component', { name: 'reader', ev: 'fail' });
  const st = await S.op('sec_status'); ck('repeated failure of a critical component never stops it (Safe Mode instead); library data untouched', !(st.stopped || []).includes('reader'), { stopped: st.stopped, safe: st.safeMode });
  await S.op('sec_reset'); const exp = await S.op('sec_export'); const forged = JSON.parse(JSON.stringify(exp)); forged.rules = { v: 99, envelope: sign(99, out + '/other.pem') }; await S.op('sec_reset');
  const imp = await S.op('sec_import', { state: forged, keys }); ck('imported state with planted rules: rules dropped, baseline stays', (await S.op('sec_status')).rules.version === 1, imp);
  await S.op('sec_reset'); await S.op('sec_floor', { min: 10 });
  ck('a build-time floor refuses older signed rules even with no stored state', (await S.op('sec_rules_commit', { envelope: sign(9), keys })).ok === false && (await S.op('sec_rules_commit', { envelope: sign(11), keys })).ok === true);
  { const g = require(W + '/windows/ipc-guard.js'), ev = (url, same) => { const mf = {}; return { sender: { mainFrame: mf }, senderFrame: { url, ...{} , __same: same } } }; const mk = (url, own) => { const mf = { url }; return { sender: { mainFrame: own ? mf : {} }, senderFrame: mf } };
    ck('IPC guard: app top frame with a normal op passes', g.refuse(mk('app://local/index.html', true), JSON.stringify({ op: 'sec_status' })) === null);
    ck('IPC guard: the page gets no export/import/pin/floor (the main process saves and restores the state itself)', ['sec_export', 'sec_import', 'sec_pin', 'sec_floor'].every(op => /op-not-allowed/.test(g.refuse(mk('app://local/index.html', true), JSON.stringify({ op })))));
    ck('IPC guard: reset and rule rollback are refused', ['sec_reset', 'sec_rules_rollback', 'bg_reset'].every(op => /op-not-allowed/.test(g.refuse(mk('app://local/index.html', true), JSON.stringify({ op })))));
    ck('IPC guard: a sub-frame or foreign page is refused', /untrusted-sender/.test(g.refuse(mk('app://local/index.html', false), '{"op":"sec_status"}')) && /untrusted-sender/.test(g.refuse(mk('https://evil.example/', true), '{"op":"sec_status"}')));
    ck('IPC guard: malformed request is refused', /bad-request/.test(g.refuse(mk('app://local/x', true), 'not json')));
    { const reg = {}, fake = { handle: (c, f) => { reg['h:' + c] = f }, on: (c, f) => { reg['o:' + c] = f } }; g.guardAll(fake); let called = 0; fake.handle('x:y', () => { called++; return 'ok' }); fake.on('x:z', () => { called++ });
      const good = mk('app://local/index.html', true), bad = mk('app://local/index.html', false), evil = mk('https://evil.example/', true);
      let thr = 0; try { reg['h:x:y'](bad) } catch (x) { thr++ } try { reg['h:x:y'](evil) } catch (x) { thr++ } const r1 = {}; reg['o:x:z'](Object.assign(bad, { returnValue: undefined })); const ok = reg['h:x:y'](good);
      ck('IPC guard (all channels): handlers answer only the app top frame; others are refused before the handler runs', thr === 2 && ok === 'ok' && called === 1, { thr, called });
      ck('IPC guard: permissions are granted only to the app main frame', g.trustedPermission({ getURL: () => 'app://local/index.html' }, { requestingUrl: 'app://local/index.html', isMainFrame: true }) && !g.trustedPermission({ getURL: () => 'app://local/' }, { requestingUrl: 'https://evil.example/', isMainFrame: true }) && !g.trustedPermission({ getURL: () => 'app://local/' }, { requestingUrl: 'app://local/x', isMainFrame: false })); } }
  { const raw = async (tag, o) => { const r = JSON.parse(await S.call(tag + JSON.stringify(o))); if (r.error && r.ok === undefined) r.ok = false; return r };
    await S.op('sec_reset'); const M = '\u0001main\u0001', PG = '\u0001page\u0001';
    const a = await raw(PG, { op: 'sec_status' }); ck('request through the general (any-frame) channel cannot reach the security engine', a.ok === false && /not-allowed/.test(a.error || ''), a);
    const b2 = await raw(M, { op: 'sec_status' }); ck('request proven to come from the main frame can read status', b2.ok !== false && !!(b2.result || b2).rules, b2);
    const bad = []; for (const op of ['sec_reset', 'sec_pin', 'sec_export', 'sec_import', 'sec_rules_rollback', 'sec_floor', 'bg_reset']) { const r = await raw(M, { op, keys: [], state: {} }); if (r.ok !== false) bad.push(op) }
    ck('even from the main frame: reset, pin, export, import, rollback, floor and bg_reset are refused', bad.length === 0, bad);
    const fake = await raw(M, { op: 'sec_pin', keys: [{ kid: 'k1', pub: 'AAAA' }] }); ck('page cannot pin its own keys', fake.ok === false);
    const sc = await raw(M, { op: 'sec_scan', entries: [{ name: 'a.xhtml', head: '3c68' }, { name: 'x.dat', head: '7f454c46' }] }); ck('archive scan through the verified channel flags an embedded executable', (sc.result || sc).ok === false && (sc.result || sc).findings.length === 1, sc);
    let n = 0, lim = null; for (let i = 0; i < 260; i++) { const r = await raw(M, { op: 'sec_check', what: 'url', value: 'https://a.example/' }); if (r.ok === false && /rate/.test(r.error || '')) { lim = i; break } n++ }
    ck('a flood of page requests is rate-limited', lim !== null && lim >= 200, { lim });
    await S.op('sec_reset'); }
  { // Windows main-process side: key pinning, state file, page marker, integrity manifest (with a stand-in core)
    const os = require('os'), mkdtmp = d => fs.mkdtempSync(path.join(os.tmpdir(), d)), calls = [], root2 = mkdtmp('secroot-'), dir2 = mkdtmp('secdir-');
    fs.writeFileSync(root2 + '/security-keys.json', JSON.stringify({ keys: keys })); fs.writeFileSync(root2 + '/security-config.json', JSON.stringify({ minRulesVersion: 4 })); fs.writeFileSync(root2 + '/a.js', 'hello');
    fs.writeFileSync(root2 + '/app-integrity.json', JSON.stringify({ v: 1, files: { 'a.js': { size: 5, sha256: crypto.createHash('sha256').update('hello').digest('hex') } } }));
    const core = { documentProcess: j => { calls.push(j); const o = JSON.parse(j.replace(/^\u0001[a-z]+\u0001/, '')); return JSON.stringify(o.op === 'sec_export' ? { v: 1, floor: 4 } : { ok: true }) } };
    const sn = require(W + '/windows/sec-native.js').create({ core, root: root2, dir: dir2 }); sn.init();
    ck('main process pins the keys from the app files and sets the build floor', calls.some(c => /"sec_pin"/.test(c) && c.includes(keys[0].pub)) && calls.some(c => /"sec_floor"/.test(c) && /"min":4/.test(c)), calls.slice(0, 3));
    sn.fromPage(JSON.stringify({ op: 'sec_event', type: 'csp-violation' })); ck('page requests are tagged as coming from the verified main frame', calls[calls.length - 1].startsWith('\u0001main\u0001'));
    await new Promise(r => setTimeout(r, 1400)); ck('state is saved by the main process (file in its own folder), atomically', fs.existsSync(dir2 + '/state.json') && JSON.parse(fs.readFileSync(dir2 + '/state.json')).v === 1);
    const sn2 = require(W + '/windows/sec-native.js').create({ core, root: root2, dir: dir2 }); const before = calls.length; sn2.init(); ck('state is restored at the next start', calls.slice(before).some(c => /"sec_import"/.test(c)));
    ck('integrity check passes for an untouched file and runs once per app version', sn.checkFiles('1.0').bad.length === 0 && sn.checkFiles('1.0').skipped === true);
    fs.writeFileSync(root2 + '/a.js', 'HELLO'); const r2 = sn.checkFiles('1.1'); ck('a changed app file is reported as an integrity event', r2.bad.length === 1 && calls.some(c => /integrity-mismatch/.test(c)), r2); }
  S.proc.kill(); const P = server({}); const rs = await P.op('sec_reset'); ck('without the test switch, reset of the security state is refused (the app cannot wipe it)', rs.ok === false || !!rs.error, rs); P.proc.kill();

  // ---------- B. book frame ----------
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const PORT = srv.address().port; const URL0 = `http://127.0.0.1:${srv.address().port}/index.html`;
  const z = new JSZip(); z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:sec-1</dc:identifier><dc:title>Hostile fixture</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>');
  const H = '<h1>Chapter</h1><p id="pp" onclick="parent.__pwned4=1">Readable sentence number one for the reader.</p><script>window.__pwn=1;parent.__pwned=1;try{parent.localStorage.setItem("stolen","1")}catch(e){}</script><img src="x" onerror="parent.__pwned2=1"><a id="jl" href="javascript:parent.__pwned3=1">js</a><img src="http://127.0.0.1:' + PORT + '/evil/beacon.png"><iframe src="http://127.0.0.1:' + PORT + '/evil/frame"></iframe>';
  z.file('OEBPS/ch1.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>1</title></head><body>' + H + '</body></html>'); fs.writeFileSync(out + '/hostile.epub', await z.generateAsync({ type: 'nodebuffer' }));
  fs.writeFileSync(out + '/plain.html', '<html><head><title>Plain</title></head><body><h1>Plain</h1><p>Ordinary book text that must read normally.</p></body></html>');
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 420, height: 900 } }), pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(String(e)));
  const L = server({ LI_TEST: '1' }); await L.op('sec_reset'); await pg.exposeFunction('__liSrv', L.call);
  await pg.goto(URL0); await pg.waitForTimeout(1500);
  await pg.evaluate(() => { window.LiCore = { available: () => true, doc: async req => { const o = JSON.parse(await window.__liSrv(JSON.stringify(req))); return o.result !== undefined ? o.result : o } } });
  await Promise.all([pg.waitForEvent('filechooser').then(fc => fc.setFiles([out + '/hostile.epub', out + '/plain.html'])), pg.evaluate(() => window.api.add())]); await pg.waitForTimeout(2500);
  const books = await pg.evaluate(() => window.__liTest.books()); const HB = books.find(b => /Hostile/.test(b.title)), PB = books.find(b => /Plain/.test(b.title));
  ck('both fixtures imported', !!HB && !!PB, books);
  // the converter sanitises on import, so a hostile LEGACY book is simulated by overwriting the stored converted HTML (as an older app version, or a damaged store, could have left it)
  const hostile = '<!doctype html><html><head><meta charset="utf-8"><title>Hostile fixture</title></head><body>' + H + '</body></html>';
  await pg.evaluate(([id, html]) => new Promise((res, rej) => { const q = indexedDB.open('livingideas-library'); q.onsuccess = () => { const db = q.result, t = db.transaction('files', 'readwrite'); t.objectStore('files').put(new Blob([html], { type: 'text/html' }), id + '/index.html'); t.oncomplete = () => { db.close(); res() }; t.onerror = () => rej(t.error) }; q.onerror = () => rej(q.error) }), [HB.id, hostile]);
  const stored = await pg.evaluate(id => window.api.bookHtml(id), HB.id); ck('the stored (legacy-style) book really carries the script and the handler', /__pwned/.test(stored) && /onclick/.test(stored), stored.length);
  await pg.evaluate(id => window.__liTest.openBook(id), HB.id); await pg.waitForTimeout(2500);
  const fr = pg.frames().find(f => f !== pg.mainFrame() && /srcdoc/.test(f.url()) || f.name() === 'frame') || pg.frames()[1];
  const probe = await pg.evaluate(() => { const f = document.getElementById('frame'), w = f.contentWindow, d = f.contentDocument; return { pwn: w.__pwn || null, hasLI: !!w.__LI, text: d.body.innerText.slice(0, 80), csp: (d.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content ? 1 : 0, first: d.head.firstElementChild && d.head.firstElementChild.tagName } });
  ck('book script did not run; reader scripts did; text is readable', !probe.pwn && probe.hasLI && /Readable sentence/.test(probe.text) && probe.csp === 1, probe);
  const fireA = await pg.evaluate(async () => { const d = document.getElementById('frame').contentDocument; d.getElementById('pp').click(); d.getElementById('jl').click(); await new Promise(r => setTimeout(r, 500)); return { p1: window.__pwned || 0, p2: window.__pwned2 || 0, p3: window.__pwned3 || 0, p4: window.__pwned4 || 0, stolen: localStorage.getItem('stolen') } });
  ck('no handler, javascript: link or script reached the app (parent flags and storage untouched)', !fireA.p1 && !fireA.p2 && !fireA.p3 && !fireA.p4 && !fireA.stolen, fireA);
  ck('no request left the book to an outside address', hits.length === 0, hits);
  const sx = await L.op('sec_status'); const evs = JSON.stringify(sx.events || sx); ck('the attempt is logged as csp-violation', /csp-violation/.test(evs), evs.slice(0, 200));
  const sel = await pg.evaluate(() => { const d = document.getElementById('frame').contentDocument, r = d.createRange(), p = d.getElementById('pp'); r.selectNodeContents(p); const s = d.getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString() }); ck('text selection still works in the protected frame', /Readable sentence/.test(sel), sel);
  await pg.evaluate(() => window.__liTest.closeBook()); await pg.waitForTimeout(800);
  await pg.evaluate(id => window.__liTest.openBook(id), PB.id); await pg.waitForTimeout(2000);
  const p2 = await pg.evaluate(() => { const f = document.getElementById('frame'); return { hasLI: !!f.contentWindow.__LI, text: f.contentDocument.body.innerText.slice(0, 60) } }); ck('an ordinary book opens and reads normally under the policy', p2.hasLI && /Ordinary book text/.test(p2.text), p2);
  const dash = await pg.evaluate(async () => { LiSec.openDashboard(); await new Promise(r => setTimeout(r, 800)); const t = document.body.innerText; return /csp|CSP|الحماية|Protection/i.test(t) }); ck('dashboard opens (status, events) without errors', dash);
  const honest = await pg.evaluate(() => { const t = document.getElementById('liSecPanel') ? document.getElementById('liSecPanel').innerText : ''; const none = LiSec.assess(null), up = LiSec.assess({ protection: 'active' }); return { limits: /ليس مضاد|not an antivirus/.test(t), noUpd: /غير مفعّل|not configured/.test(t), unavail: none.level, upd: up.updates, lvl: up.level }; });
  ck('dashboard states the limits (not an antivirus) and the unconfigured rule updates', honest.limits && honest.noUpd && honest.upd === 'not-configured');
  ck('engine unavailable never shows a protected state; incomplete engine is "limited" at most basic', honest.unavail === 'unavailable' && honest.lvl !== 'attention');
  // an EPUB that carries an executable is still imported (reading is not blocked); the executable entry is left out and logged
  { const z2 = new JSZip(); z2.file('mimetype', 'application/epub+zip', { compression: 'STORE' }); z2.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    z2.file('c.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:mz</dc:identifier><dc:title>Carries exe</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>');
    z2.file('c1.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Innocent text.</p></body></html>'); z2.file('tools/helper.bin', Buffer.concat([Buffer.from('MZ'), Buffer.from([0x90, 0, 3, 0, 0, 0]), Buffer.from('This program cannot be run in DOS mode')]));
    fs.writeFileSync(out + '/withexe.epub', await z2.generateAsync({ type: 'nodebuffer' }));
    const nb = await pg.evaluate(() => window.__liTest.books().length);
    await Promise.all([pg.waitForEvent('filechooser').then(fc => fc.setFiles([out + '/withexe.epub'])), pg.evaluate(() => window.api.add().catch(() => 0))]); await pg.waitForTimeout(2500);
    const na = await pg.evaluate(() => window.__liTest.books().length), ev2 = JSON.stringify(await L.op('sec_status'));
    const sc2 = await pg.evaluate(() => window.__liScan && window.__liScan.last);
    ck('EPUB carrying an executable is imported, the executable entry is left out and logged, the scan record says so', na === nb + 1 && /archive-entry-excluded/.test(ev2) && sc2 && sc2.excluded.includes('tools/helper.bin') && sc2.verdict === 'suspicious' && sc2.unscanned === 0, { nb, na, sc2 }); }
  // a file that matches a trusted fingerprint (EICAR test string) goes to a real quarantine instead of the library; restore needs approval
  { fs.writeFileSync(out + '/eicar.txt', 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    const nb = await pg.evaluate(() => window.__liTest.books().length);
    await pg.evaluate(async p => { const b = new Blob([p]); window.__eic = new File([b], 'notes.txt'); }, fs.readFileSync(out + '/eicar.txt', 'utf8'));
    const r = await pg.evaluate(async () => { const res = await window.api.addFile(window.__eic).catch(e => ({ e: String(e) })); const l = await window.LiQuar.list(); let appr = 'x'; try { await window.LiQuar.restore(l[0].id) } catch (e) { appr = e.message } return { res: JSON.stringify(res).slice(0, 200), n: l.length, appr, sha: l[0] && l[0].sha256, nb: window.__liTest.books().length } });
    ck('trusted-fingerprint file is quarantined (kept, not imported); restore without approval is refused', r.n === 1 && r.nb === nb && r.appr === 'needs-user-approval' && /^275a021b/.test(r.sha || ''), r); }
    const fq = await pg.evaluate(async () => { const M = new Map(), saved = window.Capacitor; window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: { mkdir: async () => {}, writeFile: async o => { M.set(o.directory + ':' + o.path, o.data) }, readFile: async o => ({ data: M.get(o.directory + ':' + o.path) }), readdir: async o => ({ files: [...M.keys()].filter(k => k.startsWith(o.directory + ':' + o.path + '/')).map(k => ({ name: k.split('/').pop() })) }), deleteFile: async o => { M.delete(o.directory + ':' + o.path) } } } };
      try { const f = new File(['hello quarantine'], 'x.bin'); const id = await window.LiQuar.put(f, { sha256: 'ab'.repeat(32), rule: 'known-fingerprint', why: 'test' }); const l = await window.LiQuar.list(), g = await window.LiQuar.get(id), txt = await g.blob.text(); const keys = [...M.keys()]; await window.LiQuar.remove(id); return { be: window.LiQuar.backend(), n: l.length, txt, keys, left: (await window.LiQuar.list()).length } } finally { window.Capacitor = saved } });
    ck('on Android quarantine is kept as files under quarantine/ (excluded from backup), not in the library database; list/get/remove work', fq.be === 'files' && fq.n === 1 && fq.txt === 'hello quarantine' && fq.keys.every(x => /^DATA:quarantine\//.test(x)) && fq.left === 0, fq);
  // Android security channel protocol (li-core.js <-> LiSecBridge), with a stand-in for the native listener
  { const code = fs.readFileSync(W + '/web-src/li-core.js', 'utf8'); const p2 = await ctx.newPage(); await p2.goto('about:blank');
    const r = await p2.evaluate(async c => {
      window.Capacitor = { isNativePlatform: () => true, Plugins: { LiCore: { docProcess: async o => ({ json: JSON.stringify({ ok: true, via: 'plugin', op: JSON.parse(o.json).op }) }) } } };
      (0, eval)(c); const out = {};
      out.noBridge = await window.LiCore.doc({ op: 'sec_status' }).then(() => 'resolved', e => e.message);
      window.LiSecBridge = { postMessage(m) { const q = JSON.parse(m); setTimeout(() => this.onmessage({ data: JSON.stringify({ i: q.i, r: { ok: true, echo: q.q.op } }) }), 5) } };
      out.viaBridge = await window.LiCore.doc({ op: 'sec_status' }); out.other = await window.LiCore.doc({ op: 'ft_norm', text: 'x' }); out.bridgeCount = 0; return out; }, code);
    ck('Android: with no native security channel the engine is unreachable (no wider fallback)', r.noBridge === 'security-channel-unavailable', r.noBridge);
    ck('Android: security operations travel only over the verified channel; others keep the plugin', r.viaBridge.echo === 'sec_status' && r.other.via === 'plugin', r);
    await p2.close(); }
  // ---------- C. integration: background jobs beside reading, cancel of an import, protection actions leave the library working ----------
  await pg.evaluate(() => window.__liTest.closeBook()); await pg.waitForTimeout(500);
  const idx = await pg.evaluate(async () => { const s = await window.api.state(); await LiFT.sync(s.books, window.api.bookHtml); await new Promise(r => setTimeout(r, 1500)); const l = await LiJobs.list({ kind: 'index' }); const r = await LiFT.search('Ordinary', { books: s.books }); return { jobs: l.map(j => j.state), hits: (r.results || []).length } });
  ck('search indexing ran as a background job and finished; search finds text', idx.jobs.length >= 1 && idx.jobs.every(x => x === 'done') && idx.hits >= 1, idx);
  const imp0 = await pg.evaluate(() => LiJobs.list({ kind: 'import' }).then(l => l.map(j => j.state)));
  ck('earlier imports ran as jobs and are done', imp0.length >= 1 && imp0.every(x => x === 'done'), imp0);
  const many = []; for (let i = 0; i < 8; i++) { const f = out + '/many' + i + '.html'; fs.writeFileSync(f, '<html><head><title>Many ' + i + '</title></head><body><p>' + ('filler text number ' + i + ' ').repeat(2000) + '</p></body></html>'); many.push(f) }
  const before = await pg.evaluate(() => window.__liTest.books().length);
  await Promise.all([pg.waitForEvent('filechooser').then(fc => fc.setFiles(many)), pg.evaluate(() => { window.__imp = window.api.add().catch(() => 'rejected') })]);
  await pg.evaluate(async () => { for (let i = 0; i < 40; i++) { const l = await LiJobs.list({ kind: 'import', state: 'running' }); if (l.length) { await LiJobs.cancel(l[0].id); return } await new Promise(r => setTimeout(r, 25)) } });
  await pg.evaluate(() => window.__imp); await pg.waitForTimeout(800);
  const aft = await pg.evaluate(async () => { await window.__liTest.refresh(); const bs = window.__liTest.books(); const bad = []; for (const b of bs) { const h = await window.api.bookHtml(b.id); if (!h || h.length < 20) bad.push(b.title) } const l = await LiJobs.list({ kind: 'import' }); return { n: bs.length, bad, states: l.map(j => j.state) } });
  ck('cancelling an import leaves no half-saved book (every stored book is complete) and earlier books intact', aft.bad.length === 0 && aft.n >= before && aft.n <= before + 8, { before, aft });
  ck('the cancelled import is recorded as cancelled (or finished before the cancel arrived)', aft.states.some(x => x === 'cancelled' || x === 'done'), aft.states);
  await pg.evaluate(id => window.__liTest.openBook(id), PB.id); await pg.waitForTimeout(1500);
  const post = await pg.evaluate(() => { const f = document.getElementById('frame'); return /Ordinary book text/.test(f.contentDocument.body.innerText) });
  ck('after protection events and a cancelled job the reader still opens and reads', post);
  ck('no page errors', errs.length === 0, errs);
  await br.close(); L.proc.kill(); srv.close(); console.log(fail.length ? 'FAILED: ' + fail.join('; ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})();
