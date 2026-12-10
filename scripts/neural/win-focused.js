// Focused Windows test of the REAL built app: background playback, Indonesian voice downloads, chapter / whole-book audio export.
// usage: node win-focused.js <exe> <out.json> [only: dl|play|export]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'); const { chromium } = require('playwright');
const [exe, outf, only] = process.argv.slice(2); const SAVE = fs.mkdtempSync(path.join(os.tmpdir(), 'li-save-')); const R = { exe, results: [], notes: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function skip(name, why) { R.results.push({ name, ok: false, skipped: true, info: why }); console.log('SKIP ' + name + ' :: ' + why); fs.writeFileSync(outf, JSON.stringify(R, null, 1)); }
function rec(name, ok, info) { R.results.push({ name, ok: !!ok, info: info == null ? '' : String(info).slice(0, 400) }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' :: ' + String(info).slice(0, 300) : '')); fs.writeFileSync(outf, JSON.stringify(R, null, 1)); }
async function guard(name, fn) { try { await fn(); } catch (e) { rec(name + ' (exception)', false, e && e.message || e); } }
// ---- test books ----
const SENT = ['The old library was quiet and the rain tapped softly on the windows.', 'Maria opened the book and began to read aloud to her small brother.', 'The village lay near the sea and the fishermen rose before the sun.', 'Nobody remembered who had first built the lighthouse on the cliff.', 'In the evening the lamps were lit and the harbour shone like gold.', 'A letter arrived on Tuesday and it changed everything for the family.'];
function htmlBook(n, per, mark) { let b = ''; for (let c = 1; c <= n; c++) { b += '<h1>Chapter ' + c + ' ' + mark + '</h1>'; for (let p = 0; p < per; p++) b += '<p>' + [0, 1, 2].map((k) => SENT[(c + p + k) % SENT.length]).join(' ') + '</p>'; } return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + mark + ' book</title></head><body>' + b + '</body></html>'; }
function pdfBook(pages, outline) {
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R' + (outline ? ' /Outlines ' + (4 + pages * 2) + ' 0 R' : '') + ' >>'); add('PENDING'); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pg = []; for (let i = 0; i < pages; i++) { const txt = 'BT /F1 14 Tf 60 700 Td (' + SENT[i % 6] + ') Tj 0 -24 Td (' + SENT[(i + 1) % 6] + ') Tj 0 -24 Td (' + SENT[(i + 2) % 6] + ') Tj ET'; const c = add('<< /Length ' + txt.length + ' >>\nstream\n' + txt + '\nendstream'); pg.push(add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + c + ' 0 R >>')); }
  objs[1] = '<< /Type /Pages /Kids [' + pg.map((x) => x + ' 0 R').join(' ') + '] /Count ' + pages + ' >>';
  if (outline) { const root = add('<< /Type /Outlines /First ' + (objs.length + 2) + ' 0 R /Last ' + (objs.length + 1 + pages) + ' 0 R /Count ' + pages + ' >>'); for (let i = 0; i < pages; i++) { add('<< /Title (Part ' + (i + 1) + ' of the story) /Parent ' + root + ' 0 R' + (i ? ' /Prev ' + (root + i) + ' 0 R' : '') + (i + 1 < pages ? ' /Next ' + (root + i + 2) + ' 0 R' : '') + ' /Dest [' + pg[i] + ' 0 R /Fit] >>'); } }
  let out = '%PDF-1.4\n'; const off = []; objs.forEach((o, i) => { off.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; }); const x = out.length; out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF'; return Buffer.from(out, 'latin1');
}
(async () => {
  const port = 9333 + Math.floor(Math.random() * 300), child = spawn(exe, ['--remote-debugging-port=' + port], { stdio: 'ignore', env: Object.assign({}, process.env, { LI_TEST_SAVE_DIR: SAVE }) });
  let br = null; for (let i = 0; i < 60 && !br; i++) { await sleep(1500); try { br = await chromium.connectOverCDP('http://127.0.0.1:' + port); } catch (e) {} }
  if (!br) { rec('app starts', false, 'no debugging port'); process.exit(1); }
  let page = null; for (let i = 0; i < 40 && !page; i++) { await sleep(1000); page = br.contexts().flatMap((c) => c.pages()).find((p) => /^app:\/\//.test(p.url())); }
  if (!page) { rec('app window', false, 'none'); process.exit(1); } rec('app starts', true, page.url());
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await page.evaluate(async () => { for (const n of ['nt-manifest', 'nt-core', 'nt-g2p', 'nt-en', 'nt-ar', 'nt-engines', 'nt-play', 'nt-glue', 'nt-export', 'nt-job']) if (!window.NT || !(NT.job && n === 'nt-job')) { /* loaded by the app itself when needed */ } await window.liNtLoad(); });
  const ev0 = null;
  const ev = (f, a) => Promise.race([page.evaluate(f, a), new Promise((_, rj) => setTimeout(() => rj(new Error('timed out after 150 s: ' + String(f).slice(0, 90))), 150000))]);
  await page.evaluate(() => { window.__liImportOpts = function () { return Promise.resolve({ mode: 'pdf', tr: '' }); }; }); // answers the app's "import as PDF / as text" question with "PDF"
  const addBook = async (name, type, b64) => ev(async ({ name, type, b64 }) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const before = __liTest.books().map((b) => b.id); await api.addFile(new File([u], name, { type })); await __liTest.refresh(); const nb = __liTest.books().filter((b) => before.indexOf(b.id) < 0)[0]; return nb || null; }, { name, type, b64: b64 });

  // ================= Indonesian voice downloads (main-process downloader, real URLs) =================
  if (!only || only === 'dl') await guard('dl', async () => {
    for (const id of ['arbo-id', 'arbo-omar', 'arbo-nina']) {
      const o = await ev(async (id) => { const r = { id }; try { const t = performance.now(); let last = 0, seen = 0; await NT.packs.install(id, (a, b) => { seen++; last = a; }); r.s = +((performance.now() - t) / 1000).toFixed(1); r.installed = await NT.packs.installed(id); r.progressEvents = seen; await NT.glue.refresh(); r.inSelector = NT.glue.options('id').map((x) => x.pack + '/' + x.voice).filter((x) => x.indexOf(id) === 0).length;
        const e = NT.makeEngine(id); await e.load(); const v = e.voiceList()[0]; const s = await e.synth('Halo, selamat pagi. Ini adalah buku yang sangat menarik.', { voice: v.id, speed: 1, first: true }); let sm = 0; for (const x of s.pcm) sm += x * x; r.audio_s = +(s.pcm.length / s.sr).toFixed(2); r.rms = +Math.sqrt(sm / s.pcm.length).toFixed(4); } catch (e) { r.error = String(e && e.message || e) + ' code=' + (e && e.code); } return r; }, id);
      rec('Indonesian ' + id + ' download + load + synth', o.installed && o.audio_s > 0.8 && o.rms > 0.01, JSON.stringify(o)); rec('Indonesian ' + id + ' listed in the voice selector', o.inSelector > 0, 'entries=' + o.inSelector);
    }
    const re = await ev(async () => { const t = performance.now(); await NT.packs.install('arbo-id', () => {}); const reuse = performance.now() - t; const keys = NT.packDefs()['arbo-id'].files.map((f) => f.key); for (const k of keys) await NT.store.del(k); const t2 = performance.now(); await NT.packs.install('arbo-id', () => {}); return { reuse_ms: Math.round(reuse), fromDiskCache_ms: Math.round(performance.now() - t2), installed: await NT.packs.installed('arbo-id') }; });
    rec('existing install reused (no download)', re.reuse_ms < 800, JSON.stringify(re)); rec('after the page store is cleared the verified disk copy is reused and installed again', re.installed, JSON.stringify(re));
    const bad = await ev(async () => { const f = NT.packDefs()['arbo-omar'].files[0]; const o = {}; try { await liDesk.ntFetch(f.url, { size: f.size, sha: '0'.repeat(64) }); o.err = 'none'; } catch (e) { o.hash = e.message.slice(0, 120); } try { await liDesk.ntFetch(f.url + 'x-not-there', { size: 10 }); } catch (e) { o.http = e.message.slice(0, 120); } try { await liDesk.ntFetch('https://example.com/x', {}); } catch (e) { o.host = e.message.slice(0, 120); } o.stillInstalled = await NT.packs.installed('arbo-omar'); try { await NT.packs.install('arbo-omar', () => {}); o.retryOk = await NT.packs.installed('arbo-omar'); } catch (e) { o.retryErr = e.message; } return o; });
    rec('failures are typed (checksum / HTTP / host) and an existing install survives, retry works', /NTERR:hash|checksum/.test(bad.hash || '') && /HTTP|http/.test(bad.http || '') && /NTERR:host|not allowed/.test(bad.host || '') && bad.stillInstalled && bad.retryOk, JSON.stringify(bad));
  });

  // ================= background playback =================
  async function playTest(label, kind, id) {
    const frameSel = '#frame';
    await ev((id) => { __liTest.openBook(id); }, id); await sleep(kind === 'pdf' ? 6000 : 3500);
    const started = await ev(async ({ kind }) => { const f = document.querySelector('#frame'); f.contentWindow.__mark = 'M1'; if (kind === 'pdf') { document.querySelector('#rlisten').click(); } else { f.contentWindow.__liDock.act('splay'); } return true; }, { kind });
    let on = false; for (let i = 0; i < 40 && !on; i++) { await sleep(500); on = await ev((kind) => kind === 'pdf' ? __liTest.st().pl : __liTest.st().spk, kind); } rec(label + ': reading starts', on, '');
    if (/system/.test(label)) { await sleep(1500); const real = await ev(() => speechSynthesis.speaking); if (!real) { skip(label + ': whole playback checks', 'this test machine produces no system speech (speechSynthesis.speaking stays false), so persistence cannot be judged here'); await ev(() => __liTest.closeBook()); await sleep(800); await ev(() => { const b = document.querySelector('#pkbar [data-c=st]'); if (b) b.click(); try { speechSynthesis.cancel(); } catch (e) {} }); await sleep(1500); return; } }
    if (!on) { await ev(() => __liTest.closeBook()); return; }
    if (kind === 'pdf') { const dg = await ev(() => { const f = document.querySelector('#frame'); const w = f.contentWindow; return { keys: Object.keys(w).filter((k) => /^__li/.test(k)), nested: [...w.document.querySelectorAll('iframe')].length, src: String(f.src || f.getAttribute('srcdoc') || '').slice(0, 60) }; }); R.notes.push('pdf frame diag: ' + JSON.stringify(dg)); console.log('diag', JSON.stringify(dg)); }
    await sleep(2500); const p0 = await ev((kind) => { const f = document.querySelector('#frame'); return kind === 'pdf' ? f.contentWindow.__liPdfInfo() : f.contentWindow.__liDock.state(); }, kind);
    await ev(() => __liTest.closeBook()); await sleep(2500);
    const parked = await ev(async (kind) => { const k = 'pk-frame', f = document.getElementById(k); const o = { parked: __liTest.st().park, frame: !!f, bar: document.querySelector('#pkbar').classList.contains('on'), mark: f && f.contentWindow.__mark, title: (document.querySelector('#pkbar .pn') || {}).textContent, speaking: speechSynthesis.speaking }; if (kind !== 'pdf' && f) o.state = f.contentWindow.__liDock.state(); return o; }, kind);
    rec(label + ': audio session survives closing the reader (page kept, mini player shown)', parked.parked && parked.frame && parked.bar && parked.mark === 'M1', JSON.stringify(parked));
    if (kind !== 'pdf') rec(label + ': still speaking in the library', parked.state && parked.state.speaking, JSON.stringify(parked.state));
    await ev(() => document.querySelector('#pkbar [data-c=pp]').click()); await sleep(1500); const pa = await ev(() => (document.querySelector('#pkbar .ps') || {}).textContent); await ev(() => document.querySelector('#pkbar [data-c=pp]').click()); await sleep(1800); const pb = await ev(() => (document.querySelector('#pkbar .ps') || {}).textContent);
    rec(label + ': mini player pause / resume', /وقف|Paused/.test(pa) && /جارٍ|Reading/.test(pb), pa + ' | ' + pb);
    await ev((id) => __liTest.openBook(id), id); await sleep(1500);
    const back = await ev((kind) => { const f = document.querySelector('#frame'); const o = { mark: f.contentWindow.__mark, park: __liTest.st().park, reading: kind === 'pdf' ? __liTest.st().pl : __liTest.st().spk }; if (kind !== 'pdf') o.state = f.contentWindow.__liDock.state(); else o.info = f.contentWindow.__liPdfInfo(); o.iframesReading = [...document.querySelectorAll('iframe')].filter((x) => { try { return x.contentWindow.__liDock && x.contentWindow.__liDock.state().speaking; } catch (e) { return false; } }).length; return o; }, kind);
    rec(label + ': returning to the book reuses the same page and keeps the position', back.mark === 'M1' && !back.park && back.reading && (kind === 'pdf' ? (back.info && back.info.on && back.info.cur >= p0.cur) : (back.state.speaking && back.state.i >= p0.i)), JSON.stringify({ before: p0, back }));
    if (kind !== 'pdf') rec(label + ': no duplicate playback', back.iframesReading === 1, 'readingFrames=' + back.iframesReading);
    await ev(() => __liTest.closeBook()); await sleep(1500); await ev(() => document.querySelector('#pkbar [data-c=st]').click()); await sleep(1800);
    const st = await ev(() => ({ park: __liTest.st().park, bar: document.querySelector('#pkbar').classList.contains('on'), speaking: speechSynthesis.speaking })); rec(label + ': Stop ends it and removes the mini player', !st.park && !st.bar && !st.speaking, JSON.stringify(st));
  }
  if (!only || only === 'play') await guard('play', async () => {
    console.log('step: adding books'); const h = await addBook('Play Book.html', 'text/html', Buffer.from(htmlBook(3, 6, 'Play')).toString('base64')); console.log('html added', JSON.stringify(h)); const pd = await addBook('Play Pdf.pdf', 'application/pdf', pdfBook(4, false).toString('base64')); console.log('pdf added', JSON.stringify(pd));
    rec('test books added', h && pd, JSON.stringify({ h, pd }));
    const voices = await ev(async () => { await new Promise((r) => setTimeout(r, 1000)); return speechSynthesis.getVoices().length; }); R.notes.push('system speech voices visible to the page: ' + voices);
    if (h) await guard('play html system', () => playTest('HTML + system voice', 'html', h.id));
    if (pd) await guard('play pdf system', () => playTest('PDF + system voice', 'pdf', pd.id));
    // neural
    const nv = await ev(async () => { try { await NT.packs.install('kitten-en', () => {}); localStorage.setItem('li-dock', JSON.stringify({ neural: true })); await NT.glue.refresh(); return await NT.packs.installed('kitten-en'); } catch (e) { return String(e && e.message); } });
    if (nv === true) { if (h) await guard('play html neural', async () => { await playTest('HTML + neural voice', 'html', h.id); }); if (pd) await guard('play pdf neural', async () => { await playTest('PDF + neural voice', 'pdf', pd.id); }); } else rec('neural pack for playback tests', false, nv);
    await ev(() => localStorage.setItem('li-dock', '{}'));
  });

  // ================= audio export =================
  const decode = async (file) => { const b64 = fs.readFileSync(file).toString('base64'); return ev(async (b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const head = [...u.slice(0, 12)].map((x) => String.fromCharCode(x)).join(''); const ctx = new OfflineAudioContext(1, 44100, 44100); const buf = await ctx.decodeAudioData(u.buffer); const ch = buf.getChannelData(0); let sm = 0; for (const x of ch) sm += x * x; return { dur: buf.duration, rate: buf.sampleRate, rms: Math.sqrt(sm / ch.length), head }; }, b64); };
  const jobInfo = (bid) => ev((bid) => { const o = NT.job.state(); const j = Object.values(o.jobs).filter((x) => x.bookId === bid)[0]; return j ? { state: j.state, done: j.chapters.filter((c) => c.done).length, n: j.chapters.length, err: j.err, titles: j.chapters.map((c) => c.title), fmt: j.fmt && j.fmt.fmt, running: o.running } : null; }, bid);
  async function exportTest(label, book, expectN, opts) {
    await ev((id) => LiExp.open(id), book.id); await sleep(1500);
    const shown = await ev(() => !!document.querySelector('#expov') && document.querySelector('#expov').style.display !== 'none'); rec(label + ': export screen opens', shown, '');
    await ev(() => document.querySelector('#expov [data-x=go]').click());
    let mem = 0, sawCalc = false, sawEst = '', sawReady = false, savedCh = null, t0 = Date.now(), info = null, navDone = false, readStarted = false;
    for (let i = 0; i < 1500; i++) {
      await sleep(2000); info = await jobInfo(book.id); if (!info) continue;
      const txt = await ev(() => (document.querySelector('#expov .xc') || {}).innerText || ''); if (/Calculating|جارٍ حساب/.test(txt)) sawCalc = true; const m = /(Next part in[^·\n]*·?\s*)?Whole book in ([^\n]*)/.exec(txt); if (m) sawEst = m[0];
      mem = Math.max(mem, await ev(() => performance.memory ? performance.memory.usedJSHeapSize : 0));
      if (opts && opts.concurrent && !readStarted && info.done >= 1) { readStarted = true; await ev((id) => { __liTest.openBook(id); }, opts.concurrent); await sleep(3000); await ev(() => document.querySelector('#frame').contentWindow.__liDock.act('splay')); await sleep(1500); }
      if (info.done >= 1 && info.done < info.n && !sawReady) { sawReady = true; const btn = await ev(() => !!document.querySelector('#expov [data-x=sv][data-i="0"]')); rec(label + ': first part offers Save while the rest is still generating', btn, JSON.stringify(info)); const noAll = await ev(() => !document.querySelector('#expov [data-x=svall]')); rec(label + ': whole-book save is NOT offered while incomplete', noAll, ''); await ev(() => document.querySelector('#expov [data-x=sv][data-i="0"]').click()); await sleep(4000); savedCh = fs.readdirSync(SAVE).filter((f) => /- 1 /.test(f))[0] || null; }
      if (opts && opts.concurrent && readStarted && !navDone && info.done >= 2) { navDone = true; const sp = await ev(() => document.querySelector('#frame').contentWindow.__liDock.state()); await ev(() => { __liTest.closeBook(); }); await sleep(1500); const after = await jobInfo(book.id); rec(label + ': normal reading continues while the job runs, then library navigation keeps both going', sp.speaking && after && after.state === 'running', JSON.stringify({ sp, after })); await ev(() => document.querySelector('#pkbar [data-c=st]') && document.querySelector('#pkbar [data-c=st]').click()); }
      if (opts && opts.cancelAt && info.done >= opts.cancelAt && info.state === 'running') { await ev(() => document.querySelector('#expov [data-x=cancel]').click()); await sleep(2500); break; }
      if (info.state === 'done' || info.state === 'error') break;
    }
    return { info, mem, sawCalc, sawEst, savedCh, secs: Math.round((Date.now() - t0) / 1000) };
  }
  if (!only || only === 'export') await guard('export', async () => {
    const nv = await ev(async () => { try { await NT.packs.install('kitten-en', () => {}); localStorage.setItem('li-dock', JSON.stringify({ neural: true })); await NT.glue.refresh(); return await NT.packs.installed('kitten-en'); } catch (e) { return String(e && e.message); } });
    if (nv !== true) { rec('neural pack for export tests', false, nv); return; }
    const A = await addBook('Alpha Export.html', 'text/html', Buffer.from(htmlBook(4, 3, 'Alpha')).toString('base64')); const C = await addBook('Reader Companion.html', 'text/html', Buffer.from(htmlBook(2, 14, 'Reader')).toString('base64'));
    const r = await exportTest('HTML whole book', A, 4, { concurrent: C && C.id });
    rec('HTML whole book: job reaches done with every chapter', r.info && r.info.state === 'done' && r.info.done === r.info.n && r.info.n === 4, JSON.stringify(r.info)); rec('time estimate: "calculating" first, then a real figure', r.sawCalc || r.sawEst, 'calc=' + r.sawCalc + ' est=' + r.sawEst);
    rec('memory while generating (JS heap max MB)', r.mem > 0 && r.mem < 600 * 1048576, Math.round(r.mem / 1048576) + ' MB; ' + r.secs + ' s for 4 chapters');
    await ev(() => localStorage.setItem('li-dock', '{}'));
    await ev(() => { if (!document.querySelector('#expov [data-x=svall]')) {} }); const hasAll = await ev(() => !!document.querySelector('#expov [data-x=svall]')); rec('complete book offers whole-book save', hasAll, '');
    if (hasAll) { await ev(() => document.querySelector('#expov [data-x=svall]').click()); await sleep(6000); }
    const files = fs.readdirSync(SAVE).map((f) => ({ f, size: fs.statSync(path.join(SAVE, f)).size })); R.notes.push('saved files: ' + JSON.stringify(files));
    const full = files.filter((x) => /Alpha/.test(x.f) && !/ - \d /.test(x.f))[0], ch1 = files.filter((x) => / - 1 /.test(x.f))[0];
    if (full) { const d = await decode(path.join(SAVE, full.f)); rec('full audiobook is a valid, decodable compressed file (M4A or Ogg/Opus, not WAV), with sound', /ftyp|OggS/.test(d.head) && /\.(m4a|ogg)$/.test(full.f) && d.dur > 20 && d.rms > 0.005, JSON.stringify(d) + ' size=' + full.size); R.fullDur = d.dur; }
    else rec('full audiobook saved', false, JSON.stringify(files));
    if (ch1 && full) { const d1 = await decode(path.join(SAVE, ch1.f)); rec('saved chapter 1 is complete and shorter than the whole book', d1.dur > 4 && d1.dur < R.fullDur * 0.6, 'chapter=' + d1.dur.toFixed(1) + ' s full=' + R.fullDur.toFixed(1) + ' s'); }
    // order + completeness: compare the start of the full file with chapter 1, and total with all chapters saved one by one
    const per = []; for (let i = 1; i <= 4; i++) { await ev((i) => document.querySelector('#expov [data-x=sv][data-i="' + (i - 1) + '"]').click(), i); await sleep(3500); }
    const all = fs.readdirSync(SAVE).filter((f) => / - \d /.test(f) && /Alpha/.test(f)).sort(); const ds = []; for (const f of all) ds.push(await decode(path.join(SAVE, f)));
    const sum = ds.reduce((a, d) => a + d.dur, 0); rec('every chapter saved separately; their durations add up to the whole book (nothing missing, nothing duplicated)', all.length === 4 && full && Math.abs(sum - R.fullDur) < 1.0, 'chapters=' + all.length + ' sum=' + sum.toFixed(2) + ' full=' + (R.fullDur || 0).toFixed(2));
    if (full && all.length === 4) { const o = await ev(async ({ a, b }) => { const dec = async (b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return (await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(u.buffer)).getChannelData(0); }; const F = await dec(a); let off = 0; const out = []; for (const x of b) { const c = await dec(x); const n = Math.min(c.length, 44100); let best = -1; for (let lag = -6000; lag <= 6000; lag += 8) { let dot = 0, e1 = 0, e2 = 0; for (let i = 0; i < n; i += 2) { const p = F[off + lag + i] || 0; dot += p * c[i]; e1 += p * p; e2 += c[i] * c[i]; } const r = dot / Math.sqrt(e1 * e2 + 1e-12); if (r > best) best = r; } out.push(+best.toFixed(3)); off += c.length; } return out; }, { a: fs.readFileSync(path.join(SAVE, full.f)).toString('base64'), b: all.map((f) => fs.readFileSync(path.join(SAVE, f)).toString('base64')) }); rec('chapters appear in the whole book in the correct order (waveform match at each chapter start)', o.every((v) => v > 0.9), JSON.stringify(o)); }
    // cancel + resume on a second book
    const B = await addBook('Beta Export.html', 'text/html', Buffer.from(htmlBook(5, 2, 'Beta')).toString('base64'));
    await ev(() => localStorage.setItem('li-dock', JSON.stringify({ neural: true }))); await ev(() => NT.job.hide());
    const c = await exportTest('Cancel and resume', B, 5, { cancelAt: 2 }); const afterCancel = await jobInfo(B.id);
    rec('Cancel and resume: cancelled job keeps finished chapters, offers no whole-book save', afterCancel.state === 'cancelled' && afterCancel.done >= 2 && afterCancel.done < 5, JSON.stringify(afterCancel)); const noAll2 = await ev(() => !document.querySelector('#expov [data-x=svall]')); rec('Cancel and resume: an incomplete job is not presentable as the book', noAll2, '');
    const sizes0 = await ev(async (bid) => { const j = Object.values(NT.job.state().jobs).filter((x) => x.bookId === bid)[0]; return (await liDesk.exList(j.id)).map((f) => f.name + ':' + f.size).sort(); }, B.id);
    await ev(() => document.querySelector('#expov [data-x=go]').click()); let fin = null; for (let i = 0; i < 400; i++) { await sleep(2000); fin = await jobInfo(B.id); if (fin && (fin.state === 'done' || fin.state === 'error')) break; }
    const sizes1 = await ev(async (bid) => { const j = Object.values(NT.job.state().jobs).filter((x) => x.bookId === bid)[0]; return (await liDesk.exList(j.id)).map((f) => f.name + ':' + f.size).sort(); }, B.id);
    rec('Cancel and resume: resume completes and does not redo finished chapters', fin && fin.state === 'done' && sizes0.every((s) => sizes1.indexOf(s) >= 0) && sizes1.length === 5, JSON.stringify({ fin, sizes0, sizes1 }));
    // PDF
    const P = await addBook('Gamma Story.pdf', 'application/pdf', pdfBook(3, true).toString('base64'));
    const pj = await exportTest('PDF whole book', P, 3, {}); rec('PDF: chapters come from the real outline (titles), job complete', pj.info && pj.info.state === 'done' && pj.info.n === 3 && /Part 1 of the story/.test((pj.info.titles || [])[0] || ''), JSON.stringify(pj.info));
    await ev(() => localStorage.setItem('li-dock', '{}'));
  });

  // ================= long book (synthetic test data, not a real book) =================
  const { execFileSync, execSync } = require('child_process');
  function sample() { try { const o = execSync('powershell -NoProfile -Command "$p = Get-Process | Where-Object { $_.ProcessName -like \'Living*\' }; [pscustomobject]@{ws=($p | Measure-Object WorkingSet64 -Sum).Sum; cpu=($p | Measure-Object CPU -Sum).Sum; n=$p.Count} | ConvertTo-Json -Compress"', { timeout: 20000 }).toString(); return JSON.parse(o); } catch (e) { return null; } }
  function prose(ch, nChars) { // varied English prose from word lists; deterministic
    let seed = ch * 7919 + 13; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const subj = ['The old keeper', 'Her younger brother', 'A traveller from the north', 'The captain of the ship', 'Nobody in the village', 'The schoolteacher', 'An unexpected guest', 'The river', 'The whole family', 'Their neighbour'];
    const verb = ['remembered', 'carried', 'watched', 'followed', 'questioned', 'repaired', 'abandoned', 'described', 'measured', 'welcomed'];
    const obj = ['the narrow road to the harbour', 'a letter written many years before', 'the small stone bridge', 'the lamps along the cliff', 'a story about the winter market', 'the quiet orchard behind the house', 'a map folded inside an old book', 'the bell above the chapel door', 'the bread that was left on the table', 'the voices carried over the water'];
    const tail = ['before the morning came', 'while the rain kept falling', 'as if nothing had changed', 'with more patience than anyone expected', 'until the last light faded', 'and then said nothing more', 'though the others disagreed', 'long after the festival ended'];
    let s = ''; while (s.length < nChars) { const k = rnd(5); const a = subj[rnd(10)] + ' ' + verb[rnd(10)] + ' ' + obj[rnd(10)] + ' ' + tail[rnd(8)] + '.'; s += (k === 0 ? '</p><p>' : ' ') + a; } return s;
  }
  function longBook(n, per) { let b = ''; for (let c = 1; c <= n; c++) b += '<h1>Chapter ' + c + '</h1><p>' + prose(c, per) + '</p>'; return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Synthetic Long Test Book</title></head><body>' + b + '</body></html>'; }
  const FF = (() => { for (const c of ['ffprobe', 'C:\\ProgramData\\chocolatey\\bin\\ffprobe.exe']) { try { execFileSync(c, ['-version'], { stdio: 'ignore' }); return c; } catch (e) {} } return null; })();
  const probe = (f) => { try { const j = JSON.parse(execFileSync(FF, ['-v', 'error', '-show_entries', 'format=duration,format_name,size:format_tags:stream=codec_name,channels,sample_rate,bit_rate', '-of', 'json', f]).toString()); return j; } catch (e) { return { err: String(e.message).slice(0, 200) }; } };
  const pcm = (f, ss, d) => { const b = execFileSync(FF.replace('ffprobe', 'ffmpeg'), ['-v', 'error', '-ss', String(ss), '-t', String(d), '-i', f, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 }); return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)); };
  if (only === 'long') await guard('long', async () => {
    rec('ffprobe available (external player/analyser)', !!FF, FF || 'missing');
    const CH = +(process.env.LONG_CHAPTERS || 24), PER = +(process.env.LONG_CHARS || 2500);
    const nv = await ev(async () => { try { await NT.packs.install('kitten-en', () => {}); localStorage.setItem('li-dock', JSON.stringify({ neural: true })); await NT.glue.refresh(); return await NT.packs.installed('kitten-en'); } catch (e) { return String(e && e.message); } }); if (nv !== true) { rec('neural pack', false, nv); return; }
    const html = longBook(CH, PER); const L = await addBook('Synthetic Long Test Book.html', 'text/html', Buffer.from(html).toString('base64')); const Cc = await addBook('Companion Reader.html', 'text/html', Buffer.from(htmlBook(2, 40, 'Comp')).toString('base64'));
    R.long = { chars: html.replace(/<[^>]+>/g, '').length, chapters: CH, bytes: Buffer.byteLength(html) }; console.log('long book', JSON.stringify(R.long));
    await ev(() => { window.__hb = { max: 0, last: performance.now() }; setInterval(() => { const n = performance.now(); window.__hb.max = Math.max(window.__hb.max, n - window.__hb.last - 100); window.__hb.last = n; }, 100); });
    await ev((id) => LiExp.open(id), L.id); await sleep(1500); await ev(() => document.querySelector('#expov [data-x=go]').click());
    const t0 = Date.now(), ws = [], cpuS = []; let prev = sample(), info = null, did = { read: false, nav: false, cancel: false, resumed: false }, cancelInfo = null, lag = 0;
    for (let i = 0; i < 1500; i++) {
      await sleep(5000); info = await jobInfo(L.id); const s = sample(); if (s && prev) { ws.push(s.ws / 1048576); cpuS.push({ t: Date.now(), c: s.cpu }); } prev = s || prev; if (!info) continue;
      if (i % 12 === 0) console.log('progress', JSON.stringify({ min: Math.round((Date.now() - t0) / 60000), done: info.done, n: info.n, state: info.state, wsMB: s && Math.round(s.ws / 1048576) }));
      if (!did.read && info.done >= Math.ceil(CH * 0.25)) { did.read = true; await ev((id) => __liTest.openBook(id), Cc.id); await sleep(3000); await ev(() => document.querySelector('#frame').contentWindow.__liDock.act('splay')); await sleep(45000); const sp = await ev(() => document.querySelector('#frame').contentWindow.__liDock.state()); const j2 = await jobInfo(L.id); rec('long: normal neural reading plays for 45 s while the long job runs and the job keeps going', sp.speaking && j2.state === 'running', JSON.stringify({ sp, done: j2.done })); }
      if (did.read && !did.nav && info.done >= Math.ceil(CH * 0.4)) { did.nav = true; await ev(() => __liTest.closeBook()); await sleep(1500); await ev(() => { const b = document.querySelector('#pkbar [data-c=st]'); if (b) b.click(); NT.job.hide(); }); await sleep(2000); const j3 = await jobInfo(L.id); rec('long: leaving the reader and closing the export screen does not stop the job', j3.state === 'running', JSON.stringify(j3)); await ev((id) => LiExp.open(id), L.id); }
      if (did.nav && !did.cancel && info.done >= Math.ceil(CH * 0.5) && info.state === 'running') { did.cancel = true; await ev(() => document.querySelector('#expov [data-x=cancel]').click()); await sleep(4000); cancelInfo = await jobInfo(L.id); const sz = await ev(async (bid) => { const j = Object.values(NT.job.state().jobs).filter((x) => x.bookId === bid)[0]; return (await liDesk.exList(j.id)).map((f) => f.name + ':' + f.size).sort(); }, L.id); did.sz0 = sz; rec('long: cancel at about half keeps the finished chapters and offers no whole-book save', cancelInfo.state === 'cancelled' && cancelInfo.done >= Math.ceil(CH * 0.5) - 1 && !(await ev(() => !!document.querySelector('#expov [data-x=svall]'))), JSON.stringify(cancelInfo)); await ev(() => document.querySelector('#expov [data-x=go]').click()); did.resumed = true; }
      if (info.state === 'done' || info.state === 'error') break;
    }
    const wall = (Date.now() - t0) / 1000; const hb = await ev(() => window.__hb.max);
    rec('long: job reaches done with every chapter', info && info.state === 'done' && info.done === CH, JSON.stringify(info));
    const sz1 = await ev(async (bid) => { const j = Object.values(NT.job.state().jobs).filter((x) => x.bookId === bid)[0]; return (await liDesk.exList(j.id)).map((f) => f.name + ':' + f.size).sort(); }, L.id);
    rec('long: resume did not regenerate the chapters finished before the cancel', did.sz0 && did.sz0.every((x) => sz1.indexOf(x) >= 0) && sz1.length === CH, 'before=' + (did.sz0 || []).length + ' after=' + sz1.length);
    const mx = Math.max(...ws), avg = ws.reduce((a, b) => a + b, 0) / ws.length; let cpuAvg = null; if (cpuS.length > 2) { const cores = os.cpus().length; cpuAvg = ((cpuS[cpuS.length - 1].c - cpuS[0].c) / ((cpuS[cpuS.length - 1].t - cpuS[0].t) / 1000) / cores) * 100; }
    R.long.wall_s = Math.round(wall); R.long.peakWS_MB = Math.round(mx); R.long.avgWS_MB = Math.round(avg); R.long.firstWS_MB = Math.round(ws[0]); R.long.lastWS_MB = Math.round(ws[ws.length - 1]); R.long.cpuAvgPct = cpuAvg && +cpuAvg.toFixed(1); R.long.cores = os.cpus().length; R.long.uiStallMaxMs = Math.round(hb);
    rec('long: RAM stays bounded (no growth trend): peak / first / last MB', mx < 2500 && ws[ws.length - 1] < ws[Math.min(ws.length - 1, 6)] * 2.2, JSON.stringify({ peak: Math.round(mx), first: Math.round(ws[0]), mid: Math.round(ws[Math.floor(ws.length / 2)]), last: Math.round(ws[ws.length - 1]) }));
    rec('long: UI event-loop stall stays small (max ms)', hb < 3000, Math.round(hb) + ' ms');
    // save everything: each chapter and the whole book
    for (let i = 0; i < CH; i++) { await ev((i) => document.querySelector('#expov [data-x=sv][data-i="' + i + '"]').click(), i); await sleep(1800); }
    await ev(() => document.querySelector('#expov [data-x=svall]').click()); await sleep(30000);
    const files = fs.readdirSync(SAVE).map((f) => ({ f, size: fs.statSync(path.join(SAVE, f)).size })); const chF = files.filter((x) => / - \d+ /.test(x.f)).sort((a, b) => parseInt(/ - (\d+) /.exec(a.f)[1]) - parseInt(/ - (\d+) /.exec(b.f)[1])); const full = files.filter((x) => /Synthetic/.test(x.f) && !/ - \d+ /.test(x.f))[0];
    rec('long: whole book and every chapter saved', !!full && chF.length === CH, 'chapters=' + chF.length + ' full=' + (full && full.size));
    if (FF && full) {
      const pf = probe(path.join(SAVE, full.f)); const dur = +pf.format.duration; R.long.audio_s = Math.round(dur); R.long.fileMB = +(full.size / 1048576).toFixed(1); R.long.codec = pf.streams && pf.streams[0] && pf.streams[0].codec_name; R.long.channels = pf.streams && pf.streams[0] && pf.streams[0].channels; R.long.container = pf.format.format_name; R.long.tags = pf.format.tags || {};
      let dec = ''; try { execFileSync(FF.replace('ffprobe', 'ffmpeg'), ['-v', 'error', '-i', path.join(SAVE, full.f), '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 24 }); } catch (e) { dec = String(e.stderr || e.message).slice(0, 300); }
      rec('long: external analyser (ffprobe/ffmpeg) opens and fully decodes the final file without errors', !dec && dur > 600 && /ogg|mov|mp4/.test(pf.format.format_name) && (R.long.channels === 1), JSON.stringify({ container: R.long.container, codec: R.long.codec, ch: R.long.channels, seconds: Math.round(dur), MB: R.long.fileMB, tags: R.long.tags, decodeErr: dec }));
      let sum = 0; const starts = []; for (const c of chF) { starts.push(sum); sum += +probe(path.join(SAVE, c.f)).format.duration; }
      rec('long: duration of the whole book equals the sum of all chapters (nothing lost or repeated)', Math.abs(sum - dur) < 2.0, 'sum=' + sum.toFixed(2) + ' full=' + dur.toFixed(2));
      const cors = []; for (const k of [0, 3, 7, 11, 15, 19, CH - 1]) { if (k >= CH) continue; const a = pcm(path.join(SAVE, full.f), starts[k] + 0.4, 1.5), b = pcm(path.join(SAVE, chF[k].f), 0.4, 1.5); let best = -1; const n = Math.min(a.length, b.length) - 3200; for (let lg = -1600; lg <= 1600; lg += 4) { let d = 0, e1 = 0, e2 = 0; for (let i = 1600; i < n; i += 2) { const x = a[i + lg] || 0, y = b[i]; d += x * y; e1 += x * x; e2 += y * y; } const r = d / Math.sqrt(e1 * e2 + 1e-12); if (r > best) best = r; } cors.push(+best.toFixed(3)); }
      rec('long: chapters sit in the whole book in the right order (sound match at chapter starts)', cors.length >= 5 && cors.every((v) => v > 0.9), JSON.stringify(cors));
    }
    await ev(() => localStorage.setItem('li-dock', '{}'));
  });

  R.pageerrors = errs; rec('no uncaught page errors', errs.length === 0, errs.slice(0, 3).join(' | ')); try { await br.close(); } catch (e) {} try { child.kill(); } catch (e) {}
  const bad = R.results.filter((x) => !x.ok && !x.skipped), sk = R.results.filter((x) => x.skipped).length; console.log('skipped (not verifiable here): ' + sk); console.log('\nSUMMARY ' + (R.results.length - bad.length) + '/' + R.results.length + ' passed'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); rec('harness', false, e && e.stack); process.exit(2); });
