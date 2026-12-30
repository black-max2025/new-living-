/* Proof that normal use makes no network request outside the app itself: start, import an HTML book, open it, scan an import (Security page), switch language.
   Every request is logged; anything not to the local test origin / data: / blob: fails the test. Desktop Chromium; updates are not configured, so no update request is expected either. */
const H = require('./lib-harness'), path = require('path');
(async () => {
  const reqs = []; const h = await H.start({ scripts: '<script src="li-jobs.js"></script><script src="li-sec.js"></script><script src="li-secui.js"></script>', onPage: p => p.on('request', r => reqs.push(r.url())) }), pg = h.pg;
  pg.on('request', r => reqs.push(r.url())); pg.context().on('request', r => reqs.push(r.url()));
  await pg.evaluate(async () => { await window.api.addFile(new File([new Blob(['<html><body><h1>Net</h1><p>text</p></body></html>'])], 'net.html', { type: 'text/html' })); });
  await pg.waitForTimeout(1500);
  const id = (await pg.evaluate(() => window.__liTest.books())).find(b => /Net|net/.test(b.title)).id; await pg.evaluate(i => window.__liTest.openBook(i), id); await pg.waitForTimeout(2500);
  await pg.evaluate(() => window.__liSettingsDlg()); await pg.waitForTimeout(300); await pg.click('[data-sa="security"]'); await pg.waitForTimeout(800); await pg.evaluate(l => window.__liLang(l), 'fr'); await pg.waitForTimeout(800);
  const origin = new URL(pg.url()).origin, out = [...new Set(reqs)].filter(u => !u.startsWith(origin) && !/^(data|blob|about):/.test(u));
  console.log('requests:', new Set(reqs).size, 'external:', out); await h.close();
  console.log(out.length ? 'FAIL' : 'ALL OK'); process.exit(out.length ? 1 : 0);
})();
