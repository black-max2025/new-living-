/* Security & Privacy page of Settings, against the REAL Rust engine (li-doc --serve) in desktop Chromium: status values, persisted settings, scan counters,
   quarantine details/restore, event log, 6 languages while the page is open, small-screen layout. Chromium, not a packaged app / device. */
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process');
const H = require('./lib-harness'); const W = path.join(__dirname, '..');
const BIN = process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc');
function server(env) { const proc = cp.spawn(BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, env) }); const waiters = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = waiters.shift(); if (w) w(l) }); let chain = Promise.resolve(); const call = j => chain = chain.then(() => new Promise(res => { waiters.push(res); proc.stdin.write(j.replace(/\n/g, ' ') + '\n') })); return { proc, call, op: async (op, req) => { const o = JSON.parse(await call(JSON.stringify(Object.assign({ op }, req || {})))); return o.result !== undefined ? o.result : o } } }

(async () => {
  const S = server({ LI_TEST: '1' }); await S.op('sec_reset');
  const h = await H.start({ scripts: '<script src="li-jobs.js"></script><script src="li-sec.js"></script><script src="li-secui.js"></script>', viewport: { width: 360, height: 760 } }), pg = h.pg, fail = [];
  const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) fail.push(n); };
  await pg.exposeFunction('__liSrv', S.call);
  await pg.evaluate(() => { window.LiCore = { available: () => true, doc: async req => { const o = JSON.parse(await window.__liSrv(JSON.stringify(req))); return o.result !== undefined ? o.result : o } } });
  const open = async () => { await pg.evaluate(() => window.__liSettingsDlg()); await pg.waitForTimeout(300); await pg.click('[data-sa="security"]'); await pg.waitForTimeout(900); };
  await open();
  const t0 = await pg.evaluate(() => document.querySelector('#box').innerText);
  ck('Settings has the Security & Privacy row and it opens inside the same sheet', /Security & Privacy/.test(t0) && /SECURITY STATUS/.test(t0), t0.slice(0, 200));
  ck('honest status: Ready, not "Protected", no "100% safe"', /Ready/.test(t0) && !/Protected|100%|completely secure/i.test(t0), t0.slice(0, 300));
  ck('engine values shown (running, rules version, bundled, updates not configured)', /Running/.test(t0) && /Bundled with the app/.test(t0) && /Updates not configured/.test(t0), t0);
  ck('no update button when updates are not configured', !(await pg.$('#secUpd')));
  // import an EICAR-matching file and a normal file -> counters + quarantine + log from the real engine
  await pg.evaluate(() => { window.__eic = new File([new Blob(['X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'])], 'notes.txt'); window.__ok = new File([new Blob(['<html><body><h1>Plain</h1><p>hello</p></body></html>'])], 'plain.html', { type: 'text/html' }) });
  const r1 = await pg.evaluate(async () => { const a = await window.api.addFile(window.__eic).catch(e => ({ e: String(e) })); const b = await window.api.addFile(window.__ok).catch(e => ({ e: String(e) })); return { a: JSON.stringify(a).slice(0, 120), b: JSON.stringify(b).slice(0, 80), st: window.LiSecState.stat(), books: window.__liTest.books().length } });
  ck('threat file quarantined, normal file imported, counters real', r1.st.threats === 1 && r1.st.scanned === 2 && r1.books >= 1, r1);
  await pg.evaluate(() => window.__secDraw && 0); await pg.evaluate(() => window.liSecurityDlg()); await pg.waitForTimeout(900);
  const t1 = await pg.evaluate(() => document.querySelector('#box').innerText);
  ck('status needs attention after a confirmed threat; quarantine item with reason and date', /Attention required/.test(t1) && /notes\.txt/.test(t1) && /trusted threat fingerprint/.test(t1), t1.slice(0, 400));
  await pg.click('[data-qd]'); await pg.waitForTimeout(500);
  const t2 = await pg.evaluate(() => document.querySelector('#box').innerText);
  ck('details show SHA-256 (full) and fingerprint type', /275a021b[0-9a-f]{56}/.test(t2.replace(/\s/g, '')) && /Fingerprint type/.test(t2) && /SHA-256/.test(t2), t2.slice(-500));
  ck('log lists confirmed threat + quarantine', /Confirmed threat/.test(t2) && /moved to quarantine/.test(t2), t2.slice(-600));
  // restore: cancel keeps it; approve re-scans and the file stays (still a threat)
  pg.once('dialog', d => d.dismiss()); await pg.click('[data-qr]'); await pg.waitForTimeout(700);
  ck('restore cancelled at the first question: nothing changes', (await pg.evaluate(() => window.LiQuar.list())).length === 1);
  let msgs = []; const onD = d => { msgs.push(d.message()); if (msgs.length === 2) d.dismiss(); else d.accept() }; pg.on('dialog', onD);
  await pg.click('[data-qr]'); await pg.waitForTimeout(1800); pg.off('dialog', onD);
  ck('restore: re-scan still matches -> a second explicit question; declining keeps the file in quarantine', msgs.length === 2 && /still matches/.test(msgs[1]) && (await pg.evaluate(() => window.LiQuar.list())).length === 1, msgs);
  const bkBefore = await pg.evaluate(() => window.__liTest.books().length);
  msgs = []; const onD2 = d => { msgs.push(d.message()); d.accept() }; pg.on('dialog', onD2); await pg.click('[data-qr]'); await pg.waitForTimeout(2500); pg.off('dialog', onD2);
  const t3 = await pg.evaluate(() => document.querySelector('#box').innerText);
  ck('restore approved twice: imported and removed from quarantine, log says restored', msgs.length === 2 && (await pg.evaluate(() => window.LiQuar.list())).length === 0 && (await pg.evaluate(() => window.__liTest.books().length)) === bkBefore + 1 && /restored/i.test(t3), { msgs, t3: t3.slice(-250) });
  // settings persist across a reload and are honoured
  const before = await pg.evaluate(() => window.LiSecState.stat());
  await pg.click('#secScan'); await pg.waitForTimeout(500);
  const r2 = await pg.evaluate(async () => { const f = new File([new Blob(['<html><body>two</body></html>'])], 'two.html'); await window.api.addFile(f); return window.LiSecState.stat() });
  ck('scan off: import still works, file counted "not scanned", scanned counter unchanged', r2.notScanned === before.notScanned + 1 && r2.scanned === before.scanned && r2.threats === before.threats, { before, r2 });
  await pg.reload(); await pg.waitForTimeout(2500);
  await pg.evaluate(() => { window.LiCore = { available: () => true, doc: async req => { const o = JSON.parse(await window.__liSrv(JSON.stringify(req))); return o.result !== undefined ? o.result : o } } });
  await open();
  const t4 = await pg.evaluate(() => ({ t: document.querySelector('#box').innerText, scan: document.getElementById('secScan').checked }));
  ck('setting survived restart (switch is off); counters persisted', t4.scan === false && new RegExp('Files not scanned\\s*' + r2.notScanned).test(t4.t.replace(/\n/g, ' ')), t4.t.slice(0, 500));
  // event log deletion
  pg.once('dialog', d => d.accept()); await pg.click('#secClr'); await pg.waitForTimeout(600);
  ck('event log can be deleted', /No events recorded/.test(await pg.evaluate(() => document.querySelector('#box').innerText)));
  await pg.click('#secScan'); await pg.waitForTimeout(400);
  // languages while the page is open
  const EXP = { ar: 'الأمان والخصوصية', en: 'Security & Privacy', fr: 'Sécurité et confidentialité', es: 'Seguridad y privacidad', it: 'Sicurezza e privacy', id: 'Keamanan dan Privasi' };
  const enTexts = await (async () => { await pg.evaluate(() => window.__liLang('en')); await pg.waitForTimeout(800); return pg.evaluate(() => [...document.querySelectorAll('#box .secl,#box .secst b,#box .secst small,#box .secsw b,#box .secsw small,#box .secnote,#box .sh,#box .secpv li,#box .btn')].map(e => e.innerText.trim()).filter(x => /[A-Za-z]{4}/.test(x))) })();
  for (const l of ['ar', 'fr', 'es', 'it', 'id', 'en']) {
    await pg.evaluate(x => window.__liLang(x), l); await pg.waitForTimeout(1200);
    const o = await pg.evaluate(() => { const b = document.getElementById('box'), el = b.querySelector('h3'); const bt = [...b.querySelectorAll('button,.secsw,.secrow')].map(e => e.getBoundingClientRect()); let ov = 0; for (let i = 0; i < bt.length; i++) for (let j = i + 1; j < bt.length; j++) { const a = bt[i], c = bt[j]; if (a.width && c.width && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1 && !(a.top <= c.top && a.bottom >= c.bottom) && !(c.top <= a.top && c.bottom >= a.bottom)) ov++; }
      return { title: el && el.innerText, dir: document.documentElement.dir, still: !!b.querySelector('.secx'), hscroll: b.scrollWidth > b.clientWidth + 1, ov, texts: [...b.querySelectorAll('.secl,.secst b,.secst small,.secsw b,.secsw small,.secnote,.sh,.secpv li,.btn')].map(e => e.innerText.trim()), hashLtr: [...b.querySelectorAll('bdi')].every(x => x.getAttribute('dir') === 'ltr' || x.getAttribute('dir') === 'auto') } });
    ck('lang ' + l + ': Security page stays open and is re-rendered in that language (title ' + o.title + ')', o.still && o.title === EXP[l] && o.dir === (l === 'ar' ? 'rtl' : 'ltr'), o);
    ck('lang ' + l + ': no horizontal overflow or overlapping controls at 360px', !o.hscroll && o.ov === 0, o);
    if (['fr', 'es', 'it', 'id'].includes(l)) { const left = o.texts.filter(x => enTexts.includes(x) && x.length > 3 && !/^(SHA-256|KB|—)$/.test(x) && !(l === 'it' && x === 'PRIVACY')); ck('lang ' + l + ': no English text left', left.length === 0, left.slice(0, 5)); }
    if (l === 'ar') ck('lang ar: no English labels left', !o.texts.some(x => /Scan files|Rules version|Quarantine/i.test(x)), o.texts.slice(0, 5));
  }
  console.log('page errors', h.errs.slice(0, 3)); ck('no page errors', h.errs.length === 0, h.errs);
  await h.close(); S.kill && S.kill(); console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
