/* Rules pipeline with SYNTHETIC CSV data and TEST keys generated into a temp dir (never production keys): builder counts, malformed/duplicate handling, signed pack accepted by the real Rust engine,
   tampered / wrong-key / expired / older pack refused, known hash detected, unknown hash not flagged, withdrawal of a hash in the next full pack. */
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const W = path.join(__dirname, '..'), tmp = fs.mkdtempSync(require('os').tmpdir() + '/secb-'), BIN = process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc');
const { parse } = require('./sec-build-rules');
let bad = 0; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) bad++; };
const H = s => crypto.createHash('sha256').update(s).digest('hex');
const A = H('synthetic-bad-A'), B = H('synthetic-bad-B'), C = H('synthetic-bad-C');
const csv = ['# synthetic test data, not from any real feed', 'sha256,family', A + ',x', B.toUpperCase() + ',y', A + ',dup', 'zz' + A.slice(2) + ',malformed', A.slice(0, 63) + ',short', A + ' ' + B + ',two-in-one', '0'.repeat(64) + ',zero', C + ',z'].join('\n');
const r = parse(csv); ck('builder: counts original/valid/duplicate/rejected', r.counts.original === 7 + 1 - 0 && r.counts.valid === 3 && r.counts.duplicate === 1 && r.counts.rejected === 4, r.counts);
ck('builder: upper-case normalised, order kept, only valid unique', r.hashes.map(x => x.h).join() === [A, B, C].join(), r.hashes);
ck('builder: headerless / extra-column lists work', parse(A + '\n' + B + ',x,y\n').counts.valid === 2);
const key = tmp + '/test.pem', pub = JSON.parse(cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'gen', key]).toString()), keys = pub.keys, key2 = tmp + '/other.pem'; cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'gen', key2]);
const build = (name, text, bump, days) => { fs.writeFileSync(tmp + '/' + name + '.csv', text); const a = [W + '/scripts/sec-build-rules.js', tmp + '/' + name + '.csv', tmp + '/' + name + '.json', '--source-note', 'SYNTHETIC test data', '--archive', tmp + '/arch', '--bump', String(bump)]; if (days) a.push('--days', days); cp.execFileSync('node', a); return tmp + '/' + name + '.json'; };
const sign = (f, k) => JSON.parse(cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'sign', k || key, f]).toString());
try { cp.execFileSync('node', [W + '/scripts/sec-build-rules.js', tmp + '/x.csv', tmp + '/y.json'], { stdio: 'pipe' }); ck('builder refuses to run without a source note', false); } catch (e) { ck('builder refuses to run without a source note', e.status === 2); }
const f1 = build('p1', csv, 10); const rep = JSON.parse(fs.readFileSync(f1 + '.report.json', 'utf8'));
ck('report has source, note, counts, source sha, archive copy', rep.counts.valid === 3 && rep.licenceNote === 'SYNTHETIC test data' && rep.sourceSha256 === H(fs.readFileSync(tmp + '/p1.csv')) && fs.readdirSync(tmp + '/arch').length === 1, rep);
const proc = cp.spawn(BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, { LI_TEST: '1' }) }); const q = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = q.shift(); if (w) w(l); });
const op = o => new Promise(res => { q.push(l => { const j = JSON.parse(l); res(j.result !== undefined ? j.result : j); }); proc.stdin.write(JSON.stringify(o) + '\n'); });
const scan = h => op({ op: 'sec_scan', entries: [{ name: '(file)', head: '41', sha256: h, size: 1 }] });
(async () => {
  await op({ op: 'sec_reset' });
  ck('before any pack: known hash is not flagged (no hash = not malicious)', (await scan(A)).verdict !== 'threat-confirmed');
  ck('wrong-key pack refused', (await op({ op: 'sec_rules_commit', envelope: sign(f1, key2), keys })).ok === false);
  const e1 = sign(f1); const t = JSON.parse(JSON.stringify(e1)); const pb = Buffer.from(t.payload, 'base64'); pb[20] ^= 1; t.payload = pb.toString('base64');
  ck('tampered pack refused', (await op({ op: 'sec_rules_commit', envelope: t, keys })).ok === false);
  const exp = build('pe', csv, 11, 0.00001); await new Promise(r => setTimeout(r, 1200)); ck('expired pack refused', (await op({ op: 'sec_rules_commit', envelope: sign(exp), keys })).ok === false);
  const c1 = await op({ op: 'sec_rules_commit', envelope: e1, keys }); ck('valid signed pack accepted', c1.ok === true && c1.version === 10, c1);
  ck('known bad hash detected', (await scan(A)).verdict === 'threat-confirmed' && (await scan(C)).verdict === 'threat-confirmed');
  ck('unknown hash not flagged', (await scan(H('innocent'))).verdict !== 'threat-confirmed');
  const old = build('po', csv, 9); ck('older version refused (anti-rollback)', (await op({ op: 'sec_rules_commit', envelope: sign(old), keys })).ok === false);
  const f2 = build('p2', [A, B].join('\n'), 12); const c2 = await op({ op: 'sec_rules_commit', envelope: sign(f2), keys }); ck('newer full pack accepted', c2.ok === true && c2.version === 12, c2);
  ck('withdrawn hash (C) no longer flagged; others still are', (await scan(C)).verdict !== 'threat-confirmed' && (await scan(A)).verdict === 'threat-confirmed');
  ck('the built-in baseline (EICAR) survives every pack', (await scan('275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f')).verdict === 'threat-confirmed');
  proc.kill(); console.log(bad ? 'FAIL' : 'ALL OK'); process.exit(bad ? 1 : 0);
})();
