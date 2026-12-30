// PDF viewer and audio player frames (app-made templates): policy and isolation, in desktop Chromium with Capacitor reported as native. NOT a phone test.
const H = require('./lib-harness');
const fail = [], ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x === undefined ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 300)); if (!c) fail.push(n) };
(async () => {
  const h = await H.start({ init: { content: '(' + (() => { if (window.top !== window) return; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; }) + ')()' }, wait: 1800 });
  const pg = h.pg, os = require('os'), fsx = require('fs'), dir = os.tmpdir() + '/af-' + process.pid; fsx.mkdirSync(dir, { recursive: true });
  const wav = Buffer.alloc(44 + 8000); wav.write('RIFF', 0); wav.writeUInt32LE(36 + 8000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(8000, 40);
  fsx.writeFileSync(dir + '/T.wav', wav);
  { const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', null, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
    const st = 'BT /F1 18 Tf 30 150 Td (Hello PDF frame test text) Tj ET'; objs[3] = '<</Length ' + st.length + '>>\nstream\n' + st + '\nendstream';
    let pdf = '%PDF-1.4\n'; const off = []; objs.forEach((o, k) => { off.push(pdf.length); pdf += (k + 1) + ' 0 obj\n' + o + '\nendobj\n' }); const x = pdf.length;
    pdf += 'xref\n0 6\n0000000000 65535 f \n' + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer<</Size 6/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF'; fsx.writeFileSync(dir + '/T.pdf', pdf); }
  await Promise.all([pg.waitForEvent('filechooser').then(fc => fc.setFiles([dir + '/T.wav'])), pg.evaluate(() => window.api.add())]); await pg.waitForTimeout(3000);
  const bk = await pg.evaluate(() => window.__liTest.books()); const out = { pdf: 'static', aud: (bk.find(b => b.format === 'audio') || {}).id };
  ck('audio imported', !!out.aud, out);
  // the PDF frame's policy is taken from the real function in platform-android.js and applied to a same-origin frame (importing a PDF needs the real pdf.js pipeline, which this harness does not run)
  const src = fsx.readFileSync(require('path').join(__dirname, '..', 'platform', 'platform-android.js'), 'utf8'), m = /function withAppCsp\(h, kind\) \{[\s\S]*?\n  \}\n/.exec(src);
  ck('policy function found; PDF template uses it and disables eval in pdf.js', !!m && /withAppCsp\(r\[1\], 'pdf'\)/.test(src) && /withAppCsp\(r\[1\], 'audio'\)/.test(src) && /isEvalSupported:false/.test(fsx.readFileSync(require('path').join(__dirname, '..', 'web-src', 'pdfviewer.html'), 'utf8')));
  const pdfDoc = new Function(m[0] + '; return withAppCsp')()('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>', 'pdf');
  await pg.evaluate(d => { window.__pdfCsp = d }, pdfDoc);
  const fs_ = await pg.evaluate(async o => { const L = (await window.api.state()).books; const a = await window.api.frameSrc(L.find(b => b.id === o.aud)), p = { srcdoc: window.__pdfCsp }; return { aIso: a.iso, aCsp: /Content-Security-Policy/.test(a.srcdoc), pCsp: /Content-Security-Policy/.test(p.srcdoc), pNoEval: !/unsafe-eval/.test(p.srcdoc), aNoEval: !/unsafe-eval/.test(a.srcdoc), pNet: /connect-src data: blob:/.test(p.srcdoc) } }, out);
  ck('audio frame is opaque-origin (iso) with a policy; PDF frame has a policy; neither allows eval', fs_.aIso === true && fs_.aCsp && fs_.pCsp && fs_.pNoEval && fs_.aNoEval && fs_.pNet, fs_);
  // audio frame really playing in an opaque origin
  const au = await pg.evaluate(async o => { window.__test = true; await window.__liTest.openBook(o.aud); await new Promise(r => setTimeout(r, 2500)); const f = document.getElementById('frame'); return { sb: f.getAttribute('sandbox') } }, out).catch(e => ({ err: String(e) }));
  ck('audio frame sandbox has no allow-same-origin', au.sb && !/allow-same-origin/.test(au.sb), au);
  const fr = pg.frames().find(f => f !== pg.mainFrame() && f.parentFrame() === pg.mainFrame());
  if (fr) {
    const pr = await fr.evaluate(async () => { const t = f => { try { return String(f()) } catch (e) { return 'ERR:' + e.name } }; const a = document.querySelector('audio'); await new Promise(r => setTimeout(r, 1500)); return { origin: location.origin, parentNative: t(() => parent.LiNative), parentDoc: t(() => parent.document.title), meta: a ? (a.readyState >= 1 || a.duration > 0) : 'noaudio', dur: a && a.duration, err: a && a.error && a.error.code, rs: a && a.readyState, src: a && a.src.slice(0, 40), ev: t(() => eval('1+1')), fetchExt: await fetch('https://example.com/', { mode: 'no-cors' }).then(() => 'LOADED', () => 'blocked') } });
    ck('audio frame: origin opaque, parent unreachable, eval and network blocked', pr.origin === 'null' && /^ERR:SecurityError/.test(pr.parentNative) && /^ERR:SecurityError/.test(pr.parentDoc) && /^ERR/.test(pr.ev) && pr.fetchExt === 'blocked', pr);
    ck('audio still loads its file in the isolated frame (metadata read)', pr.meta === true, pr);
  } else ck('audio frame found', false);
  await pg.evaluate(() => window.__liTest.closeBook()); await pg.waitForTimeout(800);
  const pr = await pg.evaluate(d => new Promise(res => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts allow-same-origin'); f.srcdoc = d.replace('</body>', '<script>(async()=>{const t=f=>{try{return String(f())}catch(e){return "ERR:"+e.name}};const r={ev:t(()=>eval("1+1")),fn:t(()=>new Function("return 1")()),fetchExt:await fetch("https://example.com/",{mode:"no-cors"}).then(()=>"LOADED",()=>"blocked"),selfFetch:await fetch("/index.html").then(x=>x.ok?"ok":"bad",()=>"blocked"),blob:await fetch(URL.createObjectURL(new Blob(["x"]))).then(x=>x.ok?"ok":"bad",()=>"blocked"),remote:await new Promise(rs=>{const s=document.createElement("script");s.src="https://example.com/x.js";s.onload=()=>rs("LOADED");s.onerror=()=>rs("blocked");document.head.appendChild(s)}),worker:t(()=>{new Worker("/pdfjs/pdf.worker.min.js");return "created"})};parent.postMessage({pdfProbe:r},"*")})()<\/script></body>'); window.addEventListener('message', e => { if (e.data && e.data.pdfProbe) res(e.data.pdfProbe) }); document.body.appendChild(f); setTimeout(() => res({ timeout: 1 }), 8000) }), pdfDoc);
  ck('PDF frame policy: eval, Function, external network and external scripts are blocked; app-origin files are not reachable (resources come only through the broker), blob: and the data: worker still work', /^ERR/.test(pr.ev) && /^ERR/.test(pr.fn) && pr.fetchExt === 'blocked' && pr.remote === 'blocked' && pr.selfFetch === 'blocked' && pr.blob === 'ok' && pr.worker === 'created', pr);
  ck('no page errors', h.errs.length === 0, h.errs.slice(0, 3));
  await h.close(); console.log(fail.length ? 'FAILED: ' + fail.join('; ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2) });
