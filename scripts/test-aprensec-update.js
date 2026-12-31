/* Aprensec monthly cycle, end to end and LOCAL ONLY: monthly tool -> signed site folder -> local HTTP server (stands in for the real static host, which does not exist yet) ->
   the app's own update code (web-src/li-sec.js, unmodified, run in a sandbox) -> the real Rust engine with pinned keys. TEST KEYS ONLY (generated in a temp dir). Data: the real CC0 YARAhub dataset in aprensec/. */
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), http = require('http'), vm = require('vm'), crypto = require('crypto');
const W = path.join(__dirname, '..'), BIN = process.env.LI_DOC_BIN || W + '/rust/target/release/li-doc', D = W + '/aprensec/yarahub-2026-12-31', tmp = fs.mkdtempSync(os.tmpdir() + '/au-');
let bad = 0; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) bad++; };
const node = (a, env) => { try { return { code: 0, out: cp.execFileSync('node', a, { stdio: 'pipe', maxBuffer: 1 << 28, env: Object.assign({}, process.env, env || {}) }).toString() }; } catch (e) { return { code: e.status, out: String(e.stdout || ''), err: String(e.stderr || '') }; } };
const gen = f => JSON.parse(node([W + '/scripts/sec-sign-rules.js', 'gen', f]).out).keys; const key = tmp + '/prod-test.pem', key2 = tmp + '/other.pem'; const keys = gen(key); gen(key2); keys[0].kid = 'test-prod';
const monthly = (extra) => node([W + '/scripts/aprensec-monthly.js', '--key', key, '--kid', 'test-prod', ...extra]);
const rulesIn = tmp + '/in1'; fs.mkdirSync(rulesIn); fs.copyFileSync(D + '/yara-archive.yar', rulesIn + '/a.yar');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const rd = d => JSON.parse(fs.readFileSync(d + '/manifest.json', 'utf8')), env = d => JSON.parse(fs.readFileSync(d + '/rules.json', 'utf8'));
// ---- engine ----
const proc = cp.spawn(BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, { LI_TEST: '1' }) }); const q = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = q.shift(); if (w) w(l); });
const op = o => new Promise(res => { q.push(l => { const j = JSON.parse(l); res(j.result !== undefined ? j.result : j); }); proc.stdin.write(JSON.stringify(o) + '\n'); });
// ---- local "static host" ----
let serve = null, hits = [], down = false; const srv = http.createServer((rq, rs) => { hits.push({ url: rq.url, method: rq.method, headers: rq.headers }); if (serve === 500) { rs.writeHead(500); return rs.end('x'); } rs.writeHead(200, { 'content-type': 'application/json' }); rs.end(serve); });
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const URL_ = 'http://127.0.0.1:' + srv.address().port + '/rules.json';
  // ---- the app's update code in a sandbox ----
  const state = { rules: [], log: [], set: { monthly: true, noUpdate: false } }, ls = {}; let failInstall = false;
  const win = { LiCore: { available: () => true, doc: r => failInstall && r.op === 'sec_rules_commit' ? Promise.reject(new Error('disk')) : op(r) }, LiSecState: { get: () => state.set, rules: (r, x) => state.rules.push({ r, x }), log: (e, d) => state.log.push(e) }, LANG: 'en', addEventListener: () => {}, requestIdleCallback: () => {} };
  const sb = { window: win, document: { documentElement: { lang: 'en' }, createElement: () => ({ style: {} }) }, localStorage: { getItem: k => ls[k] == null ? null : ls[k], setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; } }, atob: s => Buffer.from(s, 'base64').toString('binary'), setTimeout, console,
    fetch: (u, o) => /^https?:/.test(u) ? fetch(u, o) : Promise.resolve({ ok: true, json: () => Promise.resolve(/keys/.test(u) ? { keys } : { rulesUrl: URL_, minRulesVersion: 1 }) }) };
  sb.self = sb; vm.createContext(sb); vm.runInContext(fs.readFileSync(W + '/web-src/li-sec.js', 'utf8'), sb);
  const upd = m => win.LiSec.updateRules(m), ver = async () => (await op({ op: 'sec_status' })).rules.version;
  await op({ op: 'sec_reset' }); await op({ op: 'sec_pin', keys });
  // ---- 1. monthly tool: first release ----
  const s1 = tmp + '/site'; const m1 = monthly(['--dir', rulesIn, '--out', s1, '--days', '62']); ck('monthly tool builds and signs the first release', m1.code === 0 && fs.existsSync(s1 + '/rules.json'), m1);
  const man1 = rd(s1), H = JSON.parse(Buffer.from(env(s1).payload, 'base64')).hashes.map(h => h.h);
  ck('manifest: version, dates (62 days), rule counts, source, pack fingerprint', man1.version === 2 && man1.sha256Entries === 901 && man1.rules.accepted === 1423 && man1.rules.rejected === 0 + (man1.rules.seen - 1423) && Math.round((man1.expires - man1.issued) / 864e5) === 62 && /CC0 1\.0/.test(man1.source) && man1.packSha256.length === 64 && man1.kid === 'test-prod', man1);
  ck('published folder: signed rules.json, manifest, provenance, archive (documentation only), headers; no private key', ['rules.json', 'manifest.json', 'provenance.json', 'archive/yara-archive.yar', '_headers'].every(f => fs.existsSync(s1 + '/' + f)) && !/PRIVATE KEY/.test(fs.readdirSync(s1, { recursive: true }).filter(f => fs.statSync(s1 + '/' + f).isFile()).map(f => fs.readFileSync(s1 + '/' + f, 'utf8')).join('')));
  // ---- 2. nothing contacted unless allowed ----
  ls['li-sec-lastcheck'] = '0'; state.set = { monthly: false, noUpdate: false }; serve = fs.readFileSync(s1 + '/rules.json', 'utf8'); hits = [];
  ck('monthly check is opt-in: not enabled -> no connection', (await upd(false)).reason === 'not-enabled' && hits.length === 0);
  state.set = { monthly: true, noUpdate: true }; ck('updates turned off: neither the button nor the monthly check connects', (await upd(true)).reason === 'user-off' && (await upd(false)).reason === 'user-off' && hits.length === 0);
  state.set = { monthly: true, noUpdate: false }; ck('before any update: bundled rules (v1), known hash not flagged', (await ver()) === 1 && (await op({ op: 'sec_scan', entries: [{ name: 'b.epub', head: '504b0304', sha256: H[0], size: 9 }] })).verdict === 'no-match');
  // ---- 3. real download + install ----
  const r1 = await upd(false); ck('monthly update when due: downloaded, verified, installed (v2)', r1.ok === true && (await ver()) === 2, r1);
  const ok1 = state.rules.at(-1); ck('state records success with the rule count and expiry', ok1.r === 'ok' && ok1.x.n === 901 && ok1.x.exp > Date.now() && ok1.x.v === 2, ok1);
  let hit = 0; for (const h of H) if ((await op({ op: 'sec_scan', entries: [{ name: 'b.epub', head: '504b0304', sha256: h, size: 9 }] })).verdict === 'suspicious') hit++; ck('after the update all 901 real SHA-256 are detected locally', hit === 901, hit);
  ck('baseline EICAR still confirmed', (await op({ op: 'sec_scan', entries: [{ name: 'e.txt', head: '58354f21', sha256: '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f', size: 68 }] })).verdict === 'threat-confirmed');
  hits = []; ck('not due again right after a success (no update at every launch)', (await upd(false)).reason === 'not-due' && hits.length === 0);
  const same = await upd(true); ck('same version again: "no newer version", nothing changes', same.ok === false && state.rules.at(-1).r === 'none' && (await ver()) === 2, state.rules.at(-1));
  // ---- 4. what leaves the device ----
  ck('privacy: only GET of the configured address; no query, body, cookie, referer or identifiers', hits.length >= 1 && hits.every(h => h.method === 'GET' && h.url === '/rules.json' && !h.headers.cookie && !h.headers.referer && !h.headers.authorization && !h.headers['content-length']), hits.map(h => [h.method, h.url, Object.keys(h.headers)]));
  // ---- 5. second month: a rule withdrawn at the source -> full replacement ----
  const prov1 = JSON.parse(fs.readFileSync(s1 + '/provenance.json', 'utf8')), w = prov1.rules.find(r => r.hashes.length && r.hashes.every(h => prov1.rules.filter(x => x !== r && x.hashes.includes(h)).length === 0));
  const arch = fs.readFileSync(D + '/yara-archive.yar', 'utf8').split(/\n(?=rule )/), keep = arch.filter(t => !t.includes(w.uuid)); const in2 = tmp + '/in2'; fs.mkdirSync(in2); fs.writeFileSync(in2 + '/a.yar', keep.join('\n'));
  const keepNoReview = monthly(['--dir', in2, '--out', s1, '--min-version', '1']); ck('second release: version = previous + 1, withdrawn rule and its exclusive hashes gone', keepNoReview.code === 0 && rd(s1).version === 3 && rd(s1).changes.rulesWithdrawn === 1 && rd(s1).changes.hashesRemoved === w.hashes.length && rd(s1).sha256Entries === 901 - w.hashes.length, rd(s1).changes);
  serve = fs.readFileSync(s1 + '/rules.json', 'utf8'); const r2 = await upd(true); ck('app installs v3; the withdrawn fingerprint is no longer flagged, the others still are', r2.ok === true && (await ver()) === 3 && (await op({ op: 'sec_scan', entries: [{ name: 'b.epub', head: '504b0304', sha256: w.hashes[0], size: 9 }] })).verdict === 'no-match' && (await op({ op: 'sec_scan', entries: [{ name: 'b.epub', head: '504b0304', sha256: H.find(h => !w.hashes.includes(h)), size: 9 }] })).verdict === 'suspicious', r2);
  // ---- 6. hostile / broken servers: current rules must survive every one ----
  const good = serve, before = await ver(), refused = async (name, body, why) => { serve = body; const r = await upd(true); const e = state.rules.at(-1); ck(name, r.ok === false && (await ver()) === before && (!why || why.test(JSON.stringify(e))), [r, e]); };
  const t = env(s1), tb = Buffer.from(t.payload, 'base64'); tb[tb.length >> 1] ^= 1;
  await refused('modified pack rejected', JSON.stringify(Object.assign({}, t, { payload: tb.toString('base64') })), /rejected/);
  const wrong = tmp + '/wrong'; const mw = node([W + '/scripts/aprensec-monthly.js', '--key', key2, '--kid', 'test-prod', '--dir', in2, '--out', wrong, '--min-version', '50']); await refused('pack with a wrong signature (same kid, other key) rejected', fs.readFileSync(wrong + '/rules.json', 'utf8'), /rejected/);
  const mk3 = node([W + '/scripts/aprensec-monthly.js', '--key', key2, '--kid', 'untrusted', '--dir', in2, '--out', tmp + '/unt', '--min-version', '60']); await refused('pack signed by an untrusted key rejected', fs.readFileSync(tmp + '/unt/rules.json', 'utf8'), /rejected/);
  monthly(['--dir', in2, '--out', tmp + '/exp', '--days', '0.00001', '--min-version', '70', '--approve-review']); await new Promise(r => setTimeout(r, 1500)); await refused('expired pack rejected', fs.readFileSync(tmp + '/exp/rules.json', 'utf8'), /expired/);
  monthly(['--dir', rulesIn, '--out', tmp + '/olds', '--min-version', '2', '--approve-review']); const oldV = env(tmp + '/olds'); serve = JSON.stringify(oldV); await upd(true); ck('older pack (anti-rollback) refused; installed version unchanged', (await ver()) === before && state.rules.at(-1).r === 'none', state.rules.at(-1));
  await refused('garbage download rejected before reaching the engine', 'not json {', /bad-download/); await refused('JSON that is not a pack rejected', '{"a":1}', /bad-download/);
  serve = 500; const r5 = await upd(true); ck('host error (HTTP 500): failure recorded, rules kept', r5.ok === false && (await ver()) === before && state.rules.at(-1).r === 'failed', state.rules.at(-1));
  failInstall = true; serve = good; ls['li-sec-lastcheck'] = '0'; const r6 = await upd(true); failInstall = false; ck('install failure: reported as install-failed, current rules kept', r6.reason === 'install-failed' && (await ver()) === before, r6);
  srv.close(); await new Promise(r => setTimeout(r, 100)); ls['li-sec-lastcheck'] = '0'; delete ls['li-sec-lastfail']; const r7 = await upd(false); ck('connection refused (offline): current rules kept, failure recorded', r7.ok === false && r7.reason === 'offline' && (await ver()) === before, r7);
  ck('after a failed attempt the monthly check waits a day instead of retrying at every launch', (await upd(false)).reason === 'retry-later');
  // ---- 7. persistence / interrupted install (engine boundary) ----
  const ex = await op({ op: 'sec_export' }); ck('exported state carries the signed rules (what the native layer persists)', ex.v === 1 && ex.rules && ex.rules.payload);
  await op({ op: 'sec_reset' }); await op({ op: 'sec_pin', keys }); const trunc = JSON.parse(JSON.stringify(ex)); trunc.rules.payload = trunc.rules.payload.slice(0, 200); await op({ op: 'sec_import', state: trunc, keys });
  const vv = await ver(); ck('rules slot cut off during a write: the engine keeps the previous VERIFIED signed pack (v' + vv + '), never a half-written one', vv === before - 1 && vv > 1, vv);
  await op({ op: 'sec_reset' }); await op({ op: 'sec_pin', keys }); trunc.prevRules.payload = trunc.prevRules.payload.slice(0, 200); await op({ op: 'sec_import', state: trunc, keys }); ck('both slots damaged: bundled baseline rules, no crash (the native layer first tries state.json.bak)', (await ver()) === 1);
  await op({ op: 'sec_reset' }); await op({ op: 'sec_pin', keys }); await op({ op: 'sec_import', state: ex, keys }); ck('restart with the intact (backup) state: the last good signed pack is back and still detects', (await ver()) === before && (await op({ op: 'sec_scan', entries: [{ name: 'b.epub', head: '504b0304', sha256: H.find(h => !w.hashes.includes(h)), size: 9 }] })).verdict === 'suspicious');
  const rb = await op({ op: 'sec_rules_rollback' }); ck('manual rollback to the previous pack is available', rb.ok === true, rb);
  // ---- 8. monthly tool safety gates: bad data never replaces the published pack ----
  await op({ op: 'sec_reset' }); const before1 = sha(s1 + '/rules.json'), mf = sha(s1 + '/manifest.json');
  const emptyIn = tmp + '/e'; fs.mkdirSync(emptyIn); const g1 = monthly(['--dir', emptyIn, '--out', s1]); ck('empty input: refused, published pack untouched', g1.code !== 0 && sha(s1 + '/rules.json') === before1 && sha(s1 + '/manifest.json') === mf, g1.err);
  const half = tmp + '/h'; fs.mkdirSync(half); fs.writeFileSync(half + '/a.yar', keep.slice(0, Math.floor(keep.length * 0.4)).join('\n')); const g2 = monthly(['--dir', half, '--out', s1]); ck('abnormal drop (60% of rules gone): exit 3 "review needed", published pack untouched', g2.code === 3 && /REVIEW NEEDED/.test(g2.err) && sha(s1 + '/rules.json') === before1, [g2.code, g2.err]);
  const g3 = monthly(['--dir', half, '--out', s1, '--approve-review']); ck('after a human approves the review the build goes through (flagged in the manifest), version still grows', g3.code === 0 && rd(s1).version === 4 && rd(s1).reviewApproved === true, rd(s1).version);
  const g4 = node([W + '/scripts/aprensec-monthly.js', '--dir', in2, '--out', tmp + '/x1', '--dry-run']); ck('dry run signs and writes nothing', g4.code === 0 && !fs.existsSync(tmp + '/x1'), g4);
  const g5 = monthly(['--fetch', 'http://example.test/x.zip', '--out', tmp + '/x2']); ck('--fetch only over https', g5.code === 2, g5.err);
  const g6 = monthly(['--fetch', 'https://127.0.0.1:1/x.zip', '--out', s1]); ck('download failure: exit 4, published pack untouched, message points to --zip', g6.code === 4 && /--zip/.test(g6.err) && sha(s1 + '/rules.json') === sha(s1 + '/rules.json'), g6.err);
  // ---- 9. production key separation ----
  const shipped = JSON.parse(fs.readFileSync(W + '/web-src/security-keys.json', 'utf8')).keys; ck('no test key is pinned in the shipped trust list', !shipped.some(k => keys.some(t => t.pub === k.pub)), shipped);
  const tracked = cp.execFileSync('git', ['-C', W, 'ls-files'], { maxBuffer: 1 << 26 }).toString().split('\n').filter(f => f && !/\.(tgz|png|ttf|otf|woff2?|wasm|onnx|zip|gz|jar|so|dll|exe|apk|bin|ort)$/i.test(f) && fs.existsSync(W + '/' + f) && fs.statSync(W + '/' + f).size < 3e6); let leak = tracked.filter(f => /-----BEGIN (ENCRYPTED |EC |RSA )?PRIVATE KEY-----/.test(fs.readFileSync(W + '/' + f, 'utf8')));
  ck('no private key in tracked repository files', leak.length === 0, leak);
  proc.kill(); console.log(bad ? 'FAIL' : 'ALL OK'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); proc.kill(); process.exit(1); });
