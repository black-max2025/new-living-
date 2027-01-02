/* MOBI6 / PRC / AZW (PalmDB) through the real reader path (formats.js mobiToHtml -> Foliate mobi.js, MIT), then EPUB via the new packager.
   ALL FIXTURES ARE SYNTHETIC (scripts/gen-kindle-fixtures.py); there is no real KF8/AZW3 file here (see the report). */
const JAR = cp0().trim();
function cp0() { try { return require('child_process').execSync('python3 -c "import epubcheck,os;print(os.path.join(os.path.dirname(epubcheck.__file__),\'epubcheck.jar\'))"').toString(); } catch (e) { return ''; } }
const H = require('./lib-harness'), fs = require('fs'), cp = require('child_process');
cp.execSync('python3 ' + __dirname + '/gen-kindle-fixtures.py', { stdio: 'ignore' });
(async () => {
  const h = await H.start({ wait: 2500 }), pg = h.pg, fail = []; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : (x || '')); if (!c) fail.push(n); };
  await pg.addScriptTag({ path: __dirname + '/../web-src/epub-writer.js' });
  for (const f of ['mobi6.mobi', 'mobi6-compressed.mobi', 'book.prc', 'book.azw']) {
    const r = await pg.evaluate(async ([b, n]) => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)); try { const x = await window.__FMT.mobiToHtml(new File([u], n)); const e = await window.__EPUB.build(x.html, {}); const v = await window.__EPUB.verify(e.blob); const ab = new Uint8Array(await e.blob.arrayBuffer()); let bs = ''; for (let i = 0; i < ab.length; i += 8192) bs += String.fromCharCode.apply(null, ab.subarray(i, i + 8192)); return { html: x.html, title: x.title, author: x.author, v, ch: e.report.chapters, im: e.report.images, b64: btoa(bs) }; } catch (e) { return { err: String(e && e.message || e) }; } }, [fs.readFileSync('/tmp/kf/' + f).toString('base64'), f]);
    ck(f + ': opens', !r.err, r.err); if (r.err) continue;
    ck(f + ': title and author from the EXTH header', r.title === 'Synthetic Kindle Book' && /Test Author/.test(r.author), r.title + '|' + r.author);
    ck(f + ': Arabic text with diacritics intact', /بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ/.test(r.html));
    const i1 = r.html.indexOf('CH2'), i2 = r.html.indexOf('CH3'); ck(f + ': chapters in reading order (ch1, ch2, ch3)', r.html.indexOf('الفصل الأول') > -1 && i1 > r.html.indexOf('الفصل الأول') && i2 > i1);
    ck(f + ': image resource extracted', /<img[^>]+src="data:image\/png/.test(r.html));
    { const m = /<a [^>]*href="#([^"]+)"/.exec(r.html); ck(f + ': internal link (filepos) resolved to an existing anchor', !!m && r.html.indexOf('id="' + m[1] + '"') > -1, (r.html.match(/<a [^>]*>/g) || []).join(' ')); }
    { const o = '/tmp/kf/' + f + '.epub'; fs.writeFileSync(o, Buffer.from(r.b64, 'base64')); const e = cp.spawnSync('java', ['-jar', JAR, o], { encoding: 'utf8' }); ck(f + ': EPUBCheck of the EPUB made from it (0 errors)', e.status === 0, (e.stdout + e.stderr).slice(0, 400)); }
    ck(f + ': EPUB built from it is structurally valid', r.v.ok && r.ch >= 1 && r.im === 1, JSON.stringify(r.v) + r.ch + '/' + r.im);
  }
  {
    const f = 'kf8.azw3';
    const r = await pg.evaluate(async ([b, n]) => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)); try { const x = await window.__FMT.mobiToHtml(new File([u], n)); const e = await window.__EPUB.build(x.html, {}); const v = await window.__EPUB.verify(e.blob); const ab = new Uint8Array(await e.blob.arrayBuffer()); let bs = ''; for (let i = 0; i < ab.length; i += 8192) bs += String.fromCharCode.apply(null, ab.subarray(i, i + 8192)); return { html: x.html, title: x.title, author: x.author, v, ch: e.report.chapters, im: e.report.images, b64: btoa(bs) }; } catch (e) { return { err: String(e && e.message || e) }; } }, [fs.readFileSync('/tmp/kf/' + f).toString('base64'), f]);
    ck(f + ': KF8 (hand-written minimal fixture) opens', !r.err, r.err);
    if (!r.err) {
      ck(f + ': title and author', r.title === 'Synthetic KF8 Book' && /Test Author/.test(r.author), r.title + '|' + r.author);
      ck(f + ': Arabic text with diacritics intact', /بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ/.test(r.html));
      const i1 = r.html.indexOf('CH2'), i2 = r.html.indexOf('CH3'); ck(f + ': chapters in reading order', i1 > r.html.indexOf('الفصل الأول') && i2 > i1 && r.html.indexOf('الفصل الأول') > -1);
      ck(f + ': image (kindle:embed) extracted', /<img[^>]+src="data:image\/png/.test(r.html));
      ck(f + ': kindle:pos link kept as an in-book link', /<a [^>]*href="#kfs\d+"/.test(r.html), (r.html.match(/<a [^>]*>/g) || []).join(' '));
      { const o = '/tmp/kf/' + f + '.epub'; fs.writeFileSync(o, Buffer.from(r.b64, 'base64')); const e = cp.spawnSync('java', ['-jar', JAR, o], { encoding: 'utf8' }); ck(f + ': EPUBCheck of the EPUB made from it (0 errors)', e.status === 0, (e.stdout + e.stderr).slice(0, 400)); }
    ck(f + ': EPUB built from it is structurally valid', r.v.ok && r.ch >= 3 && r.im === 1, JSON.stringify(r.v) + r.ch + '/' + r.im);
    }
  }
  const d = await pg.evaluate(async b => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)); try { await window.__FMT.mobiToHtml(new File([u], 'drm.azw')); return 'opened'; } catch (e) { return String(e && e.message); } }, fs.readFileSync('/tmp/kf/drm.azw').toString('base64'));
  ck('DRM-flagged file is rejected (no bypass)', d === 'drm', d);
  console.log(fail.length ? '\nFAILED: ' + fail.length : '\nall passed'); await h.close(); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
