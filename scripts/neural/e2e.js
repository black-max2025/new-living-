// Neural voice end-to-end test in real Chromium: downloads every pack from its real URL (SHA-256 verified), loads each engine,
// synthesises test texts, checks word timing, writes WAVs + report. CI machine numbers are NOT phone numbers.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../..'), OUT = process.env.NT_OUT || path.join(ROOT, 'neural-out');
fs.mkdirSync(OUT, { recursive: true });
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/neural-testdata.json'), 'utf8'));
const ORT = path.join(ROOT, 'node_modules/onnxruntime-web/dist');
const only = (process.env.NT_ONLY || '').split(',').filter(Boolean);
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (q.method === 'POST' && u.startsWith('/save/')) { const ch = []; q.on('data', d => ch.push(d)); q.on('end', () => { fs.writeFileSync(path.join(OUT, path.basename(u)), Buffer.concat(ch)); r.end('ok'); }); return; }
  let f = u === '/' ? null : u.startsWith('/ort/') ? path.join(ORT, u.slice(5)) : u.startsWith('/neural/') ? path.join(ROOT, 'web-src/neural', u.slice(8)) : null;
  if (u === '/') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><meta charset=utf-8><body>nt-test'); }
  if (f && fs.existsSync(f)) { r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); return fs.createReadStream(f).pipe(r); }
  r.statusCode = 404; r.end('nf');
}).listen(0);
(async () => {
  const port = srv.address().port, base = 'http://localhost:' + port;
  const br = await chromium.launch(), ctx = await br.newContext(), page = await ctx.newPage();
  page.on('console', m => { const t = m.text(); if (!/^\[wasm/.test(t)) console.log('  [page]', t.slice(0, 300)); });
  page.on('pageerror', e => console.log('  [pageerror]', String(e).slice(0, 400)));
  // GitHub release assets send no CORS header (browser limitation, handled natively in the Android app); emulate the native path here
  await ctx.route(/github\.com\/ARBO-TEAM\/arboTTS\/releases\/download\//, async route => {
    const r = await fetch(route.request().url()); const b = Buffer.from(await r.arrayBuffer());
    route.fulfill({ status: r.status, body: b, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } });
  });
  await page.goto(base + '/');
  await page.evaluate(() => { window.__ntOrtBase = '/ort/'; });
  for (const f of ['nt-manifest', 'nt-core', 'nt-g2p', 'nt-en', 'nt-ar', 'nt-engines', 'nt-play']) await page.addScriptTag({ url: '/neural/' + f + '.js' });
  const report = await page.evaluate(async ({ DATA, only }) => {
    const R = { packs: [], synth: [], errors: [] };
    function wav(pcm, sr) { const n = pcm.length, b = new DataView(new ArrayBuffer(44 + n * 2)); const w = (o, s) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)); }; w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, sr, true); b.setUint32(28, sr * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 2, true); for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true); return b.buffer; }
    const order = ['kitten-en', 'kitten-fr', 'kitten-es', 'kitten-it', 'voca-ar', 'arbo-id', 'arbo-en', 'arbo-omar', 'arbo-nina'].filter(p => !only.length || only.includes(p));
    const defs = NT.packDefs();
    for (const id of order) {
      const d = defs[id], lang = d.lang, P = { id, size: NT.packs.size(id) };
      try {
        let t0 = performance.now(), last = 0; await NT.packs.install(id, (a, b) => { last = a; }); P.install_s = (performance.now() - t0) / 1000; P.installed = await NT.packs.installed(id);
        t0 = performance.now(); const eng = NT.makeEngine(id); await eng.load(); P.load_s = (performance.now() - t0) / 1000;
        const voices = eng.voiceList(); P.voices = voices.map(v => v.n);
        for (const v of voices) {
          const kinds = process.env.NT_ALLKINDS || v === voices[0] ? ['short', 'medium', 'num'].concat(lang === 'ar' ? ['voweled'] : []) : ['short'];
          for (const k of kinds) {
            const text = DATA[lang][k]; if (!text) continue; const S = { pack: id, lang, voice: v.n, kind: k, chars: text.length };
            try {
              const a = performance.now(); const r = await eng.synth(text, { voice: v.id, speed: 1, first: true }); S.gen_s = (performance.now() - a) / 1000;
              S.audio_s = r.pcm.length / r.sr; S.rtf = S.gen_s / Math.max(S.audio_s, 1e-6); S.timing = r.timing; S.words = r.words ? r.words.length : 0;
              let peak = 0, sum = 0; for (let i = 0; i < r.pcm.length; i++) { const x = Math.abs(r.pcm[i]); if (x > peak) peak = x; sum += x * x; } S.peak = +peak.toFixed(3); S.rms = +Math.sqrt(sum / Math.max(1, r.pcm.length)).toFixed(4);
              if (r.words && r.words.length) { let mono = true, prev = -1; for (const w of r.words) { if (w.t0 < prev - 1e-6 || w.t1 < w.t0) mono = false; prev = w.t0; } S.word_mono = mono; S.last_end = +r.words[r.words.length - 1].t1.toFixed(2); S.first = text.slice(r.words[0].s, r.words[0].e); S.last = text.slice(r.words[r.words.length - 1].s, r.words[r.words.length - 1].e); }
              S.ph = (r.ph || '').slice(0, 160);
              const name = `${id}_${v.id}_${k}.wav`; S.file = name; await fetch('/save/' + name, { method: 'POST', body: wav(r.pcm, r.sr) });
            } catch (e) { S.error = String(e && e.message || e).slice(0, 300); R.errors.push(id + '/' + v.n + '/' + k + ': ' + S.error); }
            R.synth.push(S);
          }
        }
      } catch (e) { P.error = String(e && e.message || e).slice(0, 400); R.errors.push(id + ': ' + P.error); }
      R.packs.push(P);
    }
    return R;
  }, { DATA, only });
  // ---- playback layer: queue order, audio-clock word highlight, pause/resume, cancel (real engine, real AudioContext) ----
  const play = await page.evaluate(async () => {
    const R = {}; const doc = document; doc.body.innerHTML = '<p id="p1">The old library was quiet. The rain tapped softly on the windows.</p><p id="p2">Maria opened the book and began to read aloud.</p>';
    const units = [doc.getElementById('p1'), doc.getElementById('p2')], tx = i => units[i].textContent.replace(/\s+/g, ' ').trim();
    const ctx = new AudioContext(); await ctx.resume(); const eng = NT.makeEngine('kitten-en'); await eng.load();
    R.hl = NT.hl.ok(window); const ev = [], words = [], sents = []; let t0 = null;
    await new Promise((ok, no) => {
      const P = NT.player({ ctx, engine: eng, voice: 'eleanor', speed: 1, count: 2, text: tx, hooks: {
        unit: i => ev.push('unit' + i), chunk: (i, s, e) => { sents.push(tx(i).slice(s, e)); const r = NT.hl.range(units[i], s, e); NT.hl.set(window, 'li-sent', r); },
        word: (i, s, e) => { words.push(tx(i).slice(s, e)); const r = NT.hl.range(units[i], s, e); NT.hl.set(window, 'li-word', r); R.lastWordHL = r ? r.toString() : null; },
        done: i => ev.push('done' + i), end: () => { ev.push('end'); ok(); }, error: e => no(e) } });
      t0 = performance.now(); P.start(0); setTimeout(() => { P.pause().then(() => { R.pausedState = ctx.state; setTimeout(() => { P.resume(); }, 600); }); }, 2500); setTimeout(() => no(new Error('timeout 40s')), 40000);
    });
    R.events = ev; R.words = words; R.sentences = sents; R.total_s = (performance.now() - t0) / 1000;
    // cancel test: start, stop at once, nothing may keep firing
    let late = 0; const P2 = NT.player({ ctx, engine: eng, voice: 'eleanor', speed: 1, count: 2, text: tx, hooks: { unit: () => late++, chunk: () => late++, word: () => late++, end: () => late++ } });
    P2.start(0); P2.stop(); await new Promise(r => setTimeout(r, 2500)); R.afterStop = late;
    return R;
  }).catch(e => ({ error: String(e && e.message || e) }));
  console.log('PLAYBACK', JSON.stringify(play)); if (play.error || play.afterStop || !play.events || play.events.slice(-1)[0] !== 'end') report.errors.push('playback: ' + JSON.stringify(play).slice(0, 300));
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  fs.writeFileSync(path.join(OUT, 'texts.json'), JSON.stringify(DATA, null, 1));
  console.log('PACKS'); report.packs.forEach(p => console.log(' ', p.id, (p.size / 1048576).toFixed(1) + 'MB', 'install', p.install_s && p.install_s.toFixed(1) + 's', 'installed', p.installed, 'load', p.load_s && p.load_s.toFixed(2) + 's', 'voices', (p.voices || []).join('/'), p.error ? 'ERROR ' + p.error : ''));
  console.log('SYNTH'); report.synth.forEach(s => console.log(' ', s.pack, s.voice, s.kind, s.error ? 'ERROR ' + s.error : `gen ${s.gen_s.toFixed(2)}s audio ${s.audio_s.toFixed(1)}s RTF ${s.rtf.toFixed(2)} ${s.timing} words ${s.words} mono ${s.word_mono} peak ${s.peak} rms ${s.rms}`));
  console.log('ERRORS', report.errors.length); report.errors.forEach(e => console.log('  ', e));
  await br.close(); srv.close(); process.exit(report.errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
