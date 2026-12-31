/* Aprensec real-data test: the committed YARAhub dataset (aprensec/yarahub-2026-12-31, CC0 1.0 + TLP:WHITE rules supplied by the owner) is rebuilt from its archive,
   signed with a TEST key generated here (never a production key), installed in the REAL Rust engine and scanned. Detection checks use the real SHA-256 values as TEST INPUT (hash strings only; no malware file is stored or executed). */
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const W = path.join(__dirname, '..'), D = W + '/aprensec/yarahub-2026-12-31', BIN = process.env.LI_DOC_BIN || W + '/rust/target/release/li-doc', tmp = fs.mkdtempSync(os.tmpdir() + '/ar-');
let bad = 0; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) bad++; };
const node = (...a) => cp.execFileSync('node', a, { stdio: 'pipe', maxBuffer: 1 << 28 }).toString();
const prov = JSON.parse(fs.readFileSync(D + '/provenance.json', 'utf8')), committed = JSON.parse(fs.readFileSync(D + '/pack.json', 'utf8'));
ck('dataset: every accepted rule is CC0 1.0 and TLP:WHITE/WHITE with uuid, collected and expires dates', prov.rules.length > 1000 && prov.rules.every(r => r.licence === 'CC0 1.0' && r.matchTlp === 'TLP:WHITE' && r.shareTlp === 'TLP:WHITE' && r.uuid && r.collected && r.expires), prov.rules.length);
ck('dataset: no malpedia_* metadata (the only mentions are comments saying it was omitted)', !/^\s*malpedia_\w*\s*=/im.test(fs.readFileSync(D + '/yara-archive.yar', 'utf8')));
ck('dataset: pack hashes = unique hashes declared by accepted rules (' + committed.hashes.length + '), all 64-hex lowercase, all low confidence', new Set(committed.hashes.map(h => h.h)).size === committed.hashes.length && committed.hashes.every(h => /^[0-9a-f]{64}$/.test(h.h) && h.t === 'low') && committed.hashes.length === new Set(prov.rules.flatMap(r => r.hashes)).size, committed.hashes.length);
ck('pack carries no YARA text', !JSON.stringify(committed).includes('condition:'));
const mk = (out, bump, extra) => { node(W + '/scripts/sec-build-yarahub.js', D + '/yara-archive.yar', '--out', out, '--source-note', 'archive rebuild (test)', '--collected', '2026-12-31', '--bump', String(bump), ...(extra || [])); return JSON.parse(fs.readFileSync(out + '/pack.json', 'utf8')); };
const key = tmp + '/t.pem', key2 = tmp + '/o.pem', keys = JSON.parse(node(W + '/scripts/sec-sign-rules.js', 'gen', key)).keys; node(W + '/scripts/sec-sign-rules.js', 'gen', key2);
const sign = (f, k) => JSON.parse(node(W + '/scripts/sec-sign-rules.js', 'sign', k || key, f));
const p1 = mk(tmp + '/p1', 300); const H = p1.hashes.map(h => h.h);
ck('rebuild from the archive reproduces the committed hash set', JSON.stringify(H.slice().sort()) === JSON.stringify(committed.hashes.map(h => h.h).sort()));
const proc = cp.spawn(BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, { LI_TEST: '1' }) }); const q = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = q.shift(); if (w) w(l); });
const op = o => new Promise(res => { q.push(l => { const j = JSON.parse(l); res(j.result !== undefined ? j.result : j); }); proc.stdin.write(JSON.stringify(o) + '\n'); });
const scan = (h, name, head) => op({ op: 'sec_scan', entries: [{ name: name || 'book.epub', head: head || '504b0304', sha256: h, size: 10 }] });
(async () => {
  await op({ op: 'sec_reset' });
  const before = await Promise.all(H.slice(0, 20).map(h => scan(h))); ck('before any pack: nothing flagged', before.every(r => r.verdict === 'no-match'));
  const e1 = sign(tmp + '/p1/pack.json');
  ck('wrong-key pack refused', (await op({ op: 'sec_rules_commit', envelope: sign(tmp + '/p1/pack.json', key2), keys })).ok === false);
  const t = JSON.parse(JSON.stringify(e1)); const pb = Buffer.from(t.payload, 'base64'); pb[pb.length >> 1] ^= 1; t.payload = pb.toString('base64');
  ck('modified pack refused', (await op({ op: 'sec_rules_commit', envelope: t, keys })).ok === false);
  mk(tmp + '/pe', 301, ['--days', '0.00001']); await new Promise(r => setTimeout(r, 1200));
  ck('expired pack refused', (await op({ op: 'sec_rules_commit', envelope: sign(tmp + '/pe/pack.json'), keys })).ok === false);
  const c1 = await op({ op: 'sec_rules_commit', envelope: e1, keys }); ck('signed pack with ' + H.length + ' real SHA-256 installed', c1.ok === true && c1.version === 300, c1);
  let hit = 0, conf = 0, wrong = null; for (const h of H) { const r = await scan(h); if (r.verdict === 'suspicious' && r.findings.some(f => f.rule === 'known-fingerprint')) hit++; if (r.confirmed) conf++; if (r.verdict !== 'suspicious' && !wrong) wrong = [h, r]; }
  ck('detection: every extracted SHA-256 is found locally (' + hit + '/' + H.length + '), as suspicious (low confidence), never confirmed', hit === H.length && conf === 0, wrong);
  const eicar = await scan('275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f'); ck('baseline EICAR still confirmed', eicar.verdict === 'threat-confirmed', eicar);
  const crypto = require('crypto'); let fpn = 0; for (let i = 0; i < 300; i++) if ((await scan(crypto.createHash('sha256').update('clean-' + i).digest('hex'))).verdict !== 'no-match') fpn++;
  ck('300 unrelated hashes: no false match', fpn === 0, fpn);
  const base = await scan(crypto.createHash('sha256').update('x').digest('hex'), 'run.exe', '4d5a9000'); ck('baseline magic/extension checks still work with the pack installed', base.findings.length > 0 || base.verdict !== 'no-match', base);
  ck('older pack refused (anti-rollback)', (await op({ op: 'sec_rules_commit', envelope: sign((mk(tmp + '/po', 299), tmp + '/po/pack.json')), keys })).ok === false);
  // withdrawal: owner withdraws one rule that carries hashes; full replacement
  const w = prov.rules.find(r => r.hashes.length && r.hashes.every(h => prov.rules.filter(x => x !== r && x.hashes.includes(h)).length === 0)), wset = new Set(w.hashes);
  const p2 = mk(tmp + '/p2', 302, ['--withdraw-uuids', w.uuid]); ck('withdrawn rule: its exclusive hashes leave the pack, the rest stay', w.hashes.every(h => !p2.hashes.some(x => x.h === h)) && p2.hashes.length === H.length - wset.size, [w.name, p2.hashes.length]);
  ck('replacement pack accepted', (await op({ op: 'sec_rules_commit', envelope: sign(tmp + '/p2/pack.json'), keys })).ok === true);
  ck('withdrawn hash no longer flagged; others still flagged; EICAR kept', (await scan(w.hashes[0])).verdict === 'no-match' && (await scan(H.find(h => !wset.has(h)))).verdict === 'suspicious' && (await scan('275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f')).verdict === 'threat-confirmed');
  const y = await scan(crypto.createHash('sha256').update('f').digest('hex'), 'b.epub', Buffer.from('rule-text-only: yara is not executed').toString('hex')); ck('engine does not run YARA (archive is documentation only)', y.verdict === 'no-match', y);
  proc.kill(); console.log(bad ? 'FAIL' : 'ALL OK'); process.exit(bad ? 1 : 0);
})();
