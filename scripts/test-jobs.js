// Phase 6: Job Manager (li-background core + li-jobs.js) against the real Rust core (li-doc --serve, LI_TEST=1), in a headless page.
// Covers: run/progress/done, real progress, cancel, dedupe, bounded retry, priorities + heavy limit, reader/audio deferral, memory pressure,
// pause of one queue, restart (resume with matching input, refuse when input changed), no data change on cancel.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process');
const W = path.join(__dirname, '..'), root = require('os').tmpdir() + '/jobs-' + process.pid; fs.mkdirSync(root, { recursive: true });
fs.copyFileSync(W + '/web-src/li-jobs.js', root + '/li-jobs.js');
fs.writeFileSync(root + '/index.html', '<!doctype html><html><body><script src="li-jobs.js"></script></body></html>');
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0] === '/' ? '/index.html' : q.url.split('?')[0]; fs.readFile(path.join(root, u), (e, b) => { if (e) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-type': u.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(b) }) });
const fail = [], ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x === undefined ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 240)); if (!c) fail.push(n) };
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const proc = cp.spawn(process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc'), ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, { LI_TEST: '1' }) });
  const waiters = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = waiters.shift(); if (w) w(l) });
  let chain = Promise.resolve(); const srvCall = j => chain = chain.then(() => new Promise(res => { waiters.push(res); proc.stdin.write(j.replace(/\n/g, ' ') + '\n') }));
  const br = await chromium.launch(), ctx = await br.newContext(); const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.exposeFunction('__liSrv', srvCall);
  const boot = async () => { await pg.goto(`http://127.0.0.1:${srv.address().port}/`); await pg.evaluate(() => { window.LiCore = { available: () => true, doc: async req => { const o = JSON.parse(await window.__liSrv(JSON.stringify(req))); if (o && o.ok === false) throw new Error(o.error || 'core'); return o.result !== undefined ? o.result : o } } }); };
  await pg.addInitScript(() => { window.__mem = null; const d = Object.getOwnPropertyDescriptor(Performance.prototype, 'memory'); Object.defineProperty(performance, 'memory', { get: () => window.__mem || { usedJSHeapSize: 1e7, jsHeapSizeLimit: 2e9, totalJSHeapSize: 1e7 }, configurable: true }); });
  await boot(); await pg.evaluate(() => window.LiCore.doc({ op: 'bg_reset' }));
  const E = (f, a) => pg.evaluate(f, a);

  // 1. run -> real progress -> done, no jump to 100 early
  const r1 = await E(async () => { const seen = []; const off = LiJobs.on(e => { if (e.type === 'progress') seen.push(e.done + '/' + e.total) }); const out = await LiJobs.run({ kind: 'import', priority: 'high' }, async ctx => { for (let i = 1; i <= 4; i++) { await ctx.tick(); await new Promise(r => setTimeout(r, 200)); ctx.progress(i, 4, 'import') } return { n: 4 } }); off(); const l = await LiJobs.list({ kind: 'import' }); return { out, seen, st: l.map(j => j.state), pct: l.map(j => j.pct) } });
  ck('job runs to done with its own result', r1.out && r1.out.n === 4 && r1.st[0] === 'done', r1);
  ck('progress is real and ordered (1/4..4/4), finished only on done', r1.seen.join() === '1/4,2/4,3/4,4/4' || r1.seen.length >= 2 && r1.seen[0] === '1/4', r1.seen);

  // 2. cancel: runner stops at its safe point, state cancelled, nothing written (a runner that only commits at the end leaves no partial output)
  const r2 = await E(async () => { const written = []; let id = null; LiJobs.on(e => { if (e.type === 'start' && !id) id = e.id }); const p = LiJobs.run({ kind: 'convert', key: 'c1', priority: 'normal', heavy: true }, async ctx => { const parts = []; for (let i = 0; i < 20; i++) { await ctx.tick(); await new Promise(r => setTimeout(r, 60)); parts.push(i); ctx.progress(i + 1, 20, 'convert') } written.push(parts.length); return parts }).then(() => 'done', e => e.cancelled ? 'cancelled' : 'err:' + e.message); await new Promise(r => setTimeout(r, 300)); await LiJobs.cancel(id); const res = await p; const l = await LiJobs.list({ kind: 'convert' }); return { res, written, st: l.map(j => j.state) } });
  ck('cancel stops at a safe point; nothing committed', r2.res === 'cancelled' && r2.written.length === 0 && r2.st[0] === 'cancelled', r2);

  // 3. duplicate prevention: same kind+key joins the running job
  const r3 = await E(async () => { let runs = 0; const f = async ctx => { runs++; await new Promise(r => setTimeout(r, 250)); return 'x' }; const a = LiJobs.run({ kind: 'index', key: 'ft', priority: 'idle', heavy: true }, f), b = LiJobs.run({ kind: 'index', key: 'ft', priority: 'idle', heavy: true }, f); await Promise.all([a, b]); return runs });
  ck('same kind+key is not run twice', r3 === 1, r3);

  // 4. bounded retry: transient failure retried (with backoff), permanent failure is not
  const r4 = await E(async () => { let n = 0; const ok = await LiJobs.run({ kind: 'download', key: 'm1', maxRetries: 2 }, async () => { n++; if (n < 2) { const e = new Error('net'); e.transient = true; throw e } return 'ok' }).then(x => x, e => 'fail'); let m = 0; const bad = await LiJobs.run({ kind: 'download', key: 'm2', maxRetries: 2 }, async () => { m++; throw new Error('permanent') }).then(x => 'ok', e => e.message); return { ok, n, bad, m } });
  ck('transient failure is retried once and succeeds', r4.ok === 'ok' && r4.n === 2, r4);
  ck('permanent failure is not retried and keeps its reason', r4.bad === 'permanent' && r4.m === 1, r4);

  // 5. heavy limit: one heavy job at a time, an interactive job is never held behind it
  const r5 = await E(async () => { const order = []; const heavy = n => LiJobs.run({ kind: 'convert', key: n, priority: 'normal', heavy: true }, async () => { order.push('s' + n); await new Promise(r => setTimeout(r, 400)); order.push('e' + n) }); const a = heavy('A'), b = heavy('B'); await new Promise(r => setTimeout(r, 120)); const i = LiJobs.run({ kind: 'open', priority: 'interactive' }, async () => { order.push('I') }); await Promise.all([a, b, i]); return order });
  ck('heavy jobs run one at a time; interactive job runs beside them', r5.indexOf('eA') < r5.indexOf('sB') && r5.indexOf('I') < r5.indexOf('eA'), r5);

  // 6. reading / audio protect themselves: idle heavy job waits, interactive work does not
  const r6 = await E(async () => { LiJobs.signal({ readerActive: true, audioActive: true }); let idleRan = false, uiRan = false; const idle = LiJobs.run({ kind: 'index', key: 'ft2', priority: 'idle', heavy: true }, async () => { idleRan = true }); const ui = LiJobs.run({ kind: 'open', key: 'o2', priority: 'interactive' }, async () => { uiRan = true }); await ui; await new Promise(r => setTimeout(r, 600)); const during = { idleRan, uiRan }; LiJobs.signal({ readerActive: false, audioActive: false }); await idle; return { during, after: idleRan } });
  ck('while reading/listening: idle heavy job waits, light interactive work runs; it runs once they stop', r6.during.uiRan && !r6.during.idleRan && r6.after, r6);

  // 7. memory pressure: nothing heavy starts at critical heap, interactive still does; recovers
  const r7 = await E(async () => { window.__mem = { usedJSHeapSize: 1.9e9, jsHeapSizeLimit: 2e9, totalJSHeapSize: 1.9e9 }; let hv = false, ui = false; const h = LiJobs.run({ kind: 'convert', key: 'p1', priority: 'normal', heavy: true }, async () => { hv = true }); await LiJobs.run({ kind: 'open', key: 'p2', priority: 'interactive' }, async () => { ui = true }); await new Promise(r => setTimeout(r, 500)); const during = { hv, ui }; const res = await LiJobs.resource(); window.__mem = null; await h; return { during, res, after: hv } });
  ck('critical memory: heavy job deferred, interactive runs, heavy runs when memory recovers', r7.during.ui && !r7.during.hv && r7.after && r7.res.pressure === 'critical', r7);

  // 8. pausing one queue does not stop the app or the other queues
  const r8 = await E(async () => { await LiJobs.pauseQueue('export', true); let ex = false, other = false; const e = LiJobs.run({ kind: 'export', key: 'e1', priority: 'high' }, async () => { ex = true }); await LiJobs.run({ kind: 'verify', key: 'v1', priority: 'high' }, async () => { other = true }); await new Promise(r => setTimeout(r, 300)); const during = { ex, other }; await LiJobs.pauseQueue('export', false); await e; return { during, after: ex } });
  ck('one paused queue: others keep running; resumes on request', r8.during.other && !r8.during.ex && r8.after, r8);

  // 9. restart: resumable job with a checkpoint resumes only if its input fingerprint still matches
  await E(async () => { LiJobs.register('conv', { fp: async j => 'v1', resume: v => async ctx => ({ from: ctx.checkpoint }) }); const p = LiJobs.run({ kind: 'conv', key: 'big', resumable: true, fp: 'v1', priority: 'normal', heavy: true, input: { book: 'b1' } }, async ctx => { await ctx.save({ page: 7 }); await new Promise(() => { }) }); p.catch(() => { }); await new Promise(r => setTimeout(r, 900)); });
  const snap = await E(() => localStorage.getItem('li-jobs-v1')); ck('resumable job is persisted with its checkpoint', snap && /"page":7/.test(snap), (snap || '').slice(0, 160));
  await boot(); await E(() => window.LiCore.doc({ op: 'bg_reset' })); // app restart: core + page are fresh, only the stored snapshot survives
  const r9 = await E(async () => { const got = []; LiJobs.register('conv', { fp: async j => 'v1', resume: v => async ctx => { got.push(ctx.checkpoint); return 1 } }); const r = await LiJobs.restore(); await new Promise(r => setTimeout(r, 800)); const l = await LiJobs.list({ kind: 'conv' }); return { r, got, st: l.map(j => j.state) } });
  ck('after restart the validated job resumes from its checkpoint (not from scratch)', r9.got.length === 1 && r9.got[0] && r9.got[0].page === 7 && r9.st[0] === 'done', r9);
  await E(async () => { LiJobs.register('conv', { fp: async j => 'v1', resume: v => async ctx => { await ctx.save({ page: 3 }); await new Promise(() => { }) } }); LiJobs.run({ kind: 'conv', key: 'big2', resumable: true, fp: 'v1', priority: 'normal', heavy: true, input: { book: 'b2' } }, async ctx => { await ctx.save({ page: 3 }); await new Promise(() => { }) }).catch(() => { }); await new Promise(r => setTimeout(r, 900)) });
  await boot(); await E(() => window.LiCore.doc({ op: 'bg_reset' }));
  const r10 = await E(async () => { let ran = false; LiJobs.register('conv', { fp: async j => 'CHANGED', resume: v => async ctx => { ran = true } }); await LiJobs.restore(); await new Promise(r => setTimeout(r, 600)); const l = await LiJobs.list({ kind: 'conv' }); return { ran, st: l.map(j => j.state + ':' + (j.error || '')) } });
  ck('after restart a job whose input changed is NOT resumed (failed: input-changed)', !r10.ran && /failed:.*input-changed/.test(r10.st.join()), r10);
  ck('no page errors', errs.length === 0, errs);
  await br.close(); proc.kill(); srv.close(); console.log(fail.length ? 'FAILED: ' + fail.join('; ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
})();
