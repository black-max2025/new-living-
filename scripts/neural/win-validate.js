// Packaged Windows app validation: starts the REAL installed / portable app, attaches over the debugging port, loads the neural layer from inside the app
// (ORT files + model packs), downloads packs from their real URLs and synthesises. usage: node win-validate.js <exe> <full|light> <out.json>
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright');
const [exe, mode, outf] = process.argv.slice(2), DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '../neural-testdata.json'), 'utf8'));
(async () => {
  const R = { exe, mode, errors: [], packs: [] }, port = 9333 + Math.floor(Math.random() * 300);
  const child = spawn(exe, ['--remote-debugging-port=' + port], { stdio: 'ignore', detached: false });
  let br = null; for (let i = 0; i < 60 && !br; i++) { await new Promise(r => setTimeout(r, 1500)); try { br = await chromium.connectOverCDP('http://127.0.0.1:' + port); } catch (e) {} }
  if (!br) { R.errors.push('app did not open a debugging port (app not started?)'); fs.writeFileSync(outf, JSON.stringify(R, null, 1)); process.exit(1); }
  let page = null; for (let i = 0; i < 40 && !page; i++) { await new Promise(r => setTimeout(r, 1000)); page = br.contexts().flatMap(c => c.pages()).find(p => /^app:\/\//.test(p.url())); }
  if (!page) { R.errors.push('no app:// window'); fs.writeFileSync(outf, JSON.stringify(R, null, 1)); process.exit(1); }
  const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 200))); R.url = page.url(); R.ua = await page.evaluate(() => navigator.userAgent);
  R.files = await page.evaluate(async () => { const o = {}; for (const f of ['ort/ort.wasm.min.js', 'ort/ort-wasm-simd-threaded.wasm', 'ort/ort-wasm-simd-threaded.mjs', 'neural/nt-core.js', 'neural/nt-play.js', 'neural/arbo-vocab.json']) { try { const r = await fetch(f); o[f] = r.status + ' ' + (await r.arrayBuffer()).byteLength; } catch (e) { o[f] = 'ERR ' + e.message; } } return o; });
  R.loaded = await page.evaluate(async () => { for (const n of ['nt-manifest', 'nt-core', 'nt-g2p', 'nt-en', 'nt-ar', 'nt-engines', 'nt-play']) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'neural/' + n + '.js'; s.onload = ok; s.onerror = () => no(new Error(n)); document.head.appendChild(s); }); const o = await NT.ort(); return { ort: !!o, version: o.env.versions && o.env.versions.web, wasmPaths: o.env.wasm.wasmPaths }; }).catch(e => ({ error: String(e) }));
  if (R.loaded.error) R.errors.push('load: ' + R.loaded.error);
  const ids = mode === 'full' ? ['kitten-en', 'kitten-fr', 'kitten-es', 'kitten-it', 'voca-ar', 'arbo-id', 'arbo-en', 'arbo-omar', 'arbo-nina'] : ['kitten-en', 'voca-ar'];
  for (const id of ids) {
    const P = await page.evaluate(async ({ id, DATA }) => {
      const d = NT.packDefs()[id], o = { id, lang: d.lang }; try {
        let t = performance.now(); await NT.packs.install(id, () => {}); o.install_s = +((performance.now() - t) / 1000).toFixed(1); o.installed = await NT.packs.installed(id);
        t = performance.now(); const e = NT.makeEngine(id); await e.load(); o.load_s = +((performance.now() - t) / 1000).toFixed(2); const v = e.voiceList()[0];
        t = performance.now(); const r = await e.synth(DATA[d.lang].short, { voice: v.id, speed: 1, first: true }); o.gen_s = +((performance.now() - t) / 1000).toFixed(2); o.audio_s = +(r.pcm.length / r.sr).toFixed(2);
        let pk = 0, sm = 0; for (const x of r.pcm) { if (Math.abs(x) > pk) pk = Math.abs(x); sm += x * x; } o.peak = +pk.toFixed(3); o.rms = +Math.sqrt(sm / r.pcm.length).toFixed(4); o.timing = r.timing; o.words = r.words ? r.words.length : 0;
        o.ok = o.installed && o.audio_s > 1 && o.rms > 0.01;
      } catch (e) { o.error = String(e && e.message || e).slice(0, 300); } return o; }, { id, DATA });
    R.packs.push(P); console.log(JSON.stringify(P)); if (!P.ok) R.errors.push(id + ': ' + (P.error || 'silent or too short'));
  }
  R.pageerrors = errs; if (errs.length) R.errors.push('pageerrors ' + errs.length);
  fs.writeFileSync(outf, JSON.stringify(R, null, 1)); try { await br.close(); } catch (e) {} try { child.kill(); } catch (e) {}
  console.log(R.errors.length ? 'FAIL ' + R.errors.join(' ; ') : 'PASS'); process.exit(R.errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
