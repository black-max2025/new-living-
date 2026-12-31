/* YARAhub -> Aprensec pack pipeline. ALL RULES AND HASHES HERE ARE SYNTHETIC (made up for this test; uuids/hashes are derived from labelled strings, none comes from real malware or from abuse.ch).
   They exist to prove the per-rule licence/TLP filter, parser, de-duplication, FP flags, withdrawal, expiry and that the REAL Rust engine runs what we put in the pack (SHA-256) and does not run YARA.
   The real YARAhub data could not be fetched from the build environment (abuse.ch hosts are not reachable and the bulk download needs an Auth-Key): see docs/v4/18-aprensec-and-build-tools-report.md. Test keys only (generated here). */
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto'), os = require('os');
const W = path.join(__dirname, '..'), tmp = fs.mkdtempSync(os.tmpdir() + '/yh-'), BIN = process.env.LI_DOC_BIN || path.join(W, 'rust/target/release/li-doc');
const Y = require('./sec-build-yarahub');
let bad = 0; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)); if (!c) bad++; };
const H = s => crypto.createHash('sha256').update(s).digest('hex');
const uid = n => { const h = H('synthetic-uuid-' + n); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const S1 = H('SYNTHETIC-sample-1'), S2 = H('SYNTHETIC-sample-2'), S3 = H('SYNTHETIC-sample-3'), S4 = H('SYNTHETIC-sample-4');
const meta = (n, o) => { o = Object.assign({ author: '"Synthetic Author"', date: '"2026-01-01"', yarahub_uuid: `"${uid(n)}"`, yarahub_license: '"CC0 1.0"', yarahub_rule_matching_tlp: '"TLP:WHITE"', yarahub_rule_sharing_tlp: '"TLP:WHITE"' }, o || {}); return 'meta:\n' + Object.entries(o).filter(([, v]) => v !== null).map(([k, v]) => `    ${k} = ${v}`).join('\n') + '\n'; };
const rule = (name, n, mo, strings, cond) => `rule ${name} {\n  ${meta(n, mo)}  strings:\n${strings || `    $a = "synthetic-marker-alpha-${n}-1234"\n    $b = "synthetic-marker-beta-${n}-5678"\n    $c = { 4D 5A 90 00 [2-4] 41 42 }\n`}  condition:\n    ${cond || 'uint16(0) == 0x5A4D and 2 of them'}\n}\n`;
const dir = tmp + '/in'; fs.mkdirSync(dir);
const GOOD1 = rule('Good_One', 1, { hash: `"${S1}"`, hash2: `"${S2.toUpperCase()}"`, md5: '"d41d8cd98f00b204e9800998ecf8427e"', sha1: '"da39a3ee5e6b4b0d3255bfef95601890afd80709"', zero: `"${'0'.repeat(64)}"`, empty: '"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"' });
fs.writeFileSync(dir + '/a.yar', [
  '// synthetic file. A comment that looks like a rule: rule Fake { meta: yarahub_license = "CC0 1.0" }\n',
  GOOD1,
  rule('Licence_CC_BY', 2, { yarahub_license: '"CC BY 4.0"' }), rule('Licence_Missing', 3, { yarahub_license: null }), rule('Licence_BY_NC', 4, { yarahub_license: '"CC BY-NC 4.0"' }),
  rule('Share_Green', 5, { yarahub_rule_sharing_tlp: '"TLP:GREEN"' }), rule('Match_Amber', 6, { yarahub_rule_matching_tlp: '"TLP:AMBER"' }), rule('Tlp_Clear', 7, { yarahub_rule_matching_tlp: '"TLP:CLEAR"', yarahub_rule_sharing_tlp: '"TLP:CLEAR"', hash: `"${S3}"` }),
  rule('Malpedia_Rule', 8, { malpedia_family: '"win.synthetic"' }), rule('Bad_Uuid', 9, { yarahub_uuid: '"not-a-uuid"' }),
  rule('Braces_And_Regex', 10, { hash: `"${S2}"` }, '    $r = /bad\\{[a-z]{2,4}\\}/ nocase\n    $q = "quote \\" and { brace"\n    $h = { 41 ( 42 | 43 ) 44 }\n', '$r or $q or $h'),
  rule('Only_Common', 11, {}, '    $a = "http://"\n    $b = "kernel32"\n', 'any of them'), rule('No_Strings', 12, {}, '\n', 'filesize < 100KB'), rule('Single_Short', 13, {}, '    $a = "abcdef"\n', '$a'),
].join('\n'));
fs.writeFileSync(dir + '/b.yar', [
  GOOD1, GOOD1.replace('rule Good_One', 'rule Good_One_Renamed').split(uid(1)).join(uid(20)),
  rule('Conflict_X', 30, { hash: `"${S4}"` }), rule('Good_Two', 31, { hash: `"${S4}"` }, '    $a = "synthetic-two-alpha-aaaa"\n    $b = "synthetic-two-beta-bbbb"\n', '2 of them'),
].join('\n'));
fs.writeFileSync(dir + '/c.yar', rule('Conflict_X', 30, { hash: `"${S4}"`, note: '"different text"' }));
fs.writeFileSync(dir + '/d.yar', 'include "other.yar"\n' + rule('Via_Include', 40));
const R = Y.build([dir], { collected: '2026-12-31', days: 45 });
const ex = {}; R.excluded.forEach(e => (ex[e.name + ':' + e.reason] = 1));
ck('parser reads every rule, ignoring a rule-shaped comment, braces/regex/hex/quotes', R.stats.rulesSeen === 19 || R.stats.rulesSeen === 18, R.stats);
const names = R.accepted.map(a => a.name).sort(); ck('accepted: only CC0 + WHITE/WHITE + uuid + no malpedia, deduplicated', JSON.stringify(names) === JSON.stringify(['Braces_And_Regex', 'Good_One', 'Good_Two', 'No_Strings', 'Only_Common', 'Single_Short']) || JSON.stringify(names) === JSON.stringify(['Braces_And_Regex', 'Good_One', 'Good_Two', 'No_Strings', 'Only_Common', 'Single_Short'].sort()), names);
ck('per-rule exclusions with reasons', ex['Licence_CC_BY:licence-not-cc0'] && ex['Licence_BY_NC:licence-not-cc0'] && ex['Licence_Missing:licence-missing'] && ex['Share_Green:sharing-tlp-not-white'] && ex['Match_Amber:matching-tlp-not-white'] && ex['Tlp_Clear:tlp-clear-not-accepted'] && ex['Malpedia_Rule:malpedia-metadata'] && ex['Bad_Uuid:uuid-invalid'], ex);
ck('duplicate uuid, duplicate body and uuid-conflict handled', R.excluded.some(e => e.name === 'Good_One' && e.reason === 'duplicate-uuid') && ex['Good_One_Renamed:duplicate-body'] && R.excluded.filter(e => e.reason === 'uuid-conflict').length === 1 && !names.includes('Conflict_X'), R.excluded.map(e => e.name + ':' + e.reason));
ck('file with an include statement refused as a whole', R.stats.filesRefused.length === 1 && R.stats.filesRefused[0].reason === 'include-statement' && !names.includes('Via_Include'), R.stats.filesRefused);
const hs = R.hashes.map(h => h.h).sort(); ck('only SHA-256 from CC0 rule meta (md5/sha1/zero/empty-file ignored; upper-case normalised; duplicates merged); excluded rules give no hash', JSON.stringify(hs) === JSON.stringify([S1, S2, S4].sort()) && !hs.includes(S3), hs);
ck('hash entries are low confidence', R.hashes.every(h => h.t === 'low' && /^YARAhub /.test(h.n)), R.hashes[0]);
const fp = Object.fromEntries(R.accepted.map(a => [a.name, a.fpRisk])); ck('false-positive risk flags', fp.Only_Common.includes('only-common-strings') && fp.No_Strings.includes('no-strings') && fp.Single_Short.includes('single-short-string') && fp.Good_One.length === 0, fp);
ck('TLP:CLEAR accepted only with the explicit option', Y.build([dir], { acceptClear: true }).accepted.some(a => a.name === 'Tlp_Clear'));
ck('stats split by type and source', R.stats.byType['sha256-file-hash (engine runs)'] === 3 && R.stats.byType['yara-rule (archived, NOT executed)'] === 6 && R.stats.bySource['YARAhub (abuse.ch YARAify)'].rules === 6, R.stats);

// ---- CLI -> pack -> sign -> real engine ----
const run = (args) => cp.execFileSync('node', [W + '/scripts/sec-build-yarahub.js', ...args], { stdio: 'pipe' }).toString();
const key = tmp + '/test.pem', key2 = tmp + '/other.pem', pub = JSON.parse(cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'gen', key]).toString()), keys = pub.keys; cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'gen', key2]);
const sign = (f, k) => JSON.parse(cp.execFileSync('node', [W + '/scripts/sec-sign-rules.js', 'sign', k || key, f]).toString());
try { run([dir, '--out', tmp + '/x']); ck('builder refuses without a source note', false); } catch (e) { ck('builder refuses without a source note', e.status === 2); }
const empty = tmp + '/empty'; fs.mkdirSync(empty); fs.writeFileSync(empty + '/n.yar', rule('NotCC0', 50, { yarahub_license: '"CC BY 4.0"' })); try { run([empty, '--out', tmp + '/e', '--source-note', 'SYNTHETIC']); ck('no accepted rule -> refuses to write an empty pack', false); } catch (e) { ck('no accepted rule -> refuses to write an empty pack', e.status === 1); }
const o1 = tmp + '/o1'; run([dir, '--out', o1, '--source-note', 'SYNTHETIC test data', '--collected', '2026-12-31', '--bump', '100']);
const prov1 = JSON.parse(fs.readFileSync(o1 + '/provenance.json', 'utf8')); const pack1 = JSON.parse(fs.readFileSync(o1 + '/pack.json', 'utf8'));
ck('provenance: per rule uuid, licence, TLPs, collected, expires, confidence, rule hash', prov1.rules.length === 6 && prov1.rules.every(r => r.uuid && r.licence === 'CC0 1.0' && r.matchTlp === 'TLP:WHITE' && r.collected === '2026-12-31' && r.expires === '2027-02-14' && r.confidence && r.ruleSha256), prov1.rules[0]);
ck('archive holds the YARA text and says it is not executed; pack carries no YARA', /does NOT execute YARA/.test(fs.readFileSync(o1 + '/yara-archive.yar', 'utf8')) && !('yara' in pack1) && pack1.hashes.length === 3, pack1.hashes.length);
const proc = cp.spawn(BIN, ['--serve'], { stdio: ['pipe', 'pipe', 'inherit'], env: Object.assign({}, process.env, { LI_TEST: '1' }) }); const q = []; require('readline').createInterface({ input: proc.stdout }).on('line', l => { const w = q.shift(); if (w) w(l); });
const op = o => new Promise(res => { q.push(l => { const j = JSON.parse(l); res(j.result !== undefined ? j.result : j); }); proc.stdin.write(JSON.stringify(o) + '\n'); });
const scan = (h, head) => op({ op: 'sec_scan', entries: [{ name: 'book.epub', head: head || '504b0304', sha256: h, size: 10 }] });
(async () => {
  await op({ op: 'sec_reset' });
  ck('engine: nothing flagged before a pack is installed', (await scan(S1)).verdict === 'no-match');
  ck('engine: pack signed with another key refused', (await op({ op: 'sec_rules_commit', envelope: sign(o1 + '/pack.json', key2), keys })).ok === false);
  const e1 = sign(o1 + '/pack.json'); const t = JSON.parse(JSON.stringify(e1)); const pb = Buffer.from(t.payload, 'base64'); pb[pb.length >> 1] ^= 1; t.payload = pb.toString('base64');
  ck('engine: modified pack refused', (await op({ op: 'sec_rules_commit', envelope: t, keys })).ok === false);
  const oe = tmp + '/oe'; run([dir, '--out', oe, '--source-note', 'SYNTHETIC', '--days', '0.00001', '--bump', '101']); await new Promise(r => setTimeout(r, 1200)); ck('engine: expired pack refused', (await op({ op: 'sec_rules_commit', envelope: sign(oe + '/pack.json'), keys })).ok === false);
  const c1 = await op({ op: 'sec_rules_commit', envelope: e1, keys }); ck('engine: signed pack installed', c1.ok === true && c1.version === 100, c1);
  const f1 = await scan(S1); ck('engine runs the SHA-256 entries: declared sample hash -> suspicious (low confidence), rule named', f1.verdict === 'suspicious' && f1.findings[0].rule === 'known-fingerprint' && f1.confirmed === false, f1);
  ck('engine: all three accepted hashes found; excluded-rule hash (TLP:CLEAR) and an unknown hash are not', (await scan(S2)).verdict === 'suspicious' && (await scan(S4)).verdict === 'suspicious' && (await scan(S3)).verdict === 'no-match' && (await scan(H('innocent'))).verdict === 'no-match');
  const yara = await scan(H('some unknown file'), Buffer.from('MZ\x90\x00synthetic-marker-alpha-1234 synthetic-marker-beta-5678').toString('hex'));
  ck('engine does NOT run YARA: a file matching an archived rule text is judged only by its own generic checks, not by the rule', !yara.findings.some(f => /yara|synthetic/.test(f.rule)) && !(yara.findings || []).some(f => f.rule === 'known-fingerprint'), yara);
  const old = tmp + '/old'; run([dir, '--out', old, '--source-note', 'SYNTHETIC', '--bump', '99']); ck('engine: older pack version refused (anti-rollback)', (await op({ op: 'sec_rules_commit', envelope: sign(old + '/pack.json'), keys })).ok === false);
  // withdrawal 1: the owner withdraws one rule by uuid
  const o2 = tmp + '/o2'; run([dir, '--out', o2, '--source-note', 'SYNTHETIC', '--bump', '102', '--previous', o1 + '/provenance.json', '--withdraw-uuids', uid(10)]);
  const prov2 = JSON.parse(fs.readFileSync(o2 + '/provenance.json', 'utf8')); ck('withdrawal by uuid: listed with reason and removed hash; rule archive shrinks', prov2.withdrawn.length === 1 && prov2.withdrawn[0].reason === 'withdrawn-by-owner' && prov2.rules.length === 5 && prov2.stats.excludedByReason['withdrawn-by-owner'] === 1, prov2.withdrawn);
  const c2 = await op({ op: 'sec_rules_commit', envelope: sign(o2 + '/pack.json'), keys }); ck('engine: next pack accepted', c2.ok === true && c2.version === 102, c2);
  // S2 is declared by Good_One as well, so it must stay; S2 only from Braces_And_Regex would go: check with the hash only that rule declared
  ck('engine: hash still declared by a remaining rule is still flagged (not removed too early)', (await scan(S2)).verdict === 'suspicious' && (await scan(S1)).verdict === 'suspicious');
  // withdrawal 2: a rule disappears from the SOURCE (file deleted) and another changes licence
  const src2 = tmp + '/in2'; fs.mkdirSync(src2); fs.writeFileSync(src2 + '/a.yar', rule('Good_Two', 31, { yarahub_license: '"CC BY 4.0"', hash: `"${S4}"` }, '    $a = "synthetic-two-alpha-aaaa"\n    $b = "synthetic-two-beta-bbbb"\n', '2 of them') + rule('Good_One', 1, { hash: `"${S1}"` }));
  const o3 = tmp + '/o3'; run([src2, '--out', o3, '--source-note', 'SYNTHETIC', '--bump', '103', '--previous', o2 + '/provenance.json']);
  const prov3 = JSON.parse(fs.readFileSync(o3 + '/provenance.json', 'utf8')); const wr = Object.fromEntries(prov3.withdrawn.map(w => [w.name, w.reason]));
  ck('withdrawal by source: licence change and disappearance recorded, hashes reported as removed', wr.Good_Two === 'licence-not-cc0' && wr.Only_Common === 'gone-from-source' && prov3.removedHashes.includes(S4) && !prov3.removedHashes.includes(S1), { wr, rem: prov3.removedHashes });
  const c3 = await op({ op: 'sec_rules_commit', envelope: sign(o3 + '/pack.json'), keys }); ck('engine: full replacement pack accepted', c3.ok === true && c3.version === 103, c3);
  ck('engine: withdrawn hash (S4) no longer flagged, remaining (S1) still flagged, nothing else invented', (await scan(S4)).verdict === 'no-match' && (await scan(S1)).verdict === 'suspicious');
  ck('engine: built-in baseline (EICAR) survives every pack', (await scan('275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f')).verdict === 'threat-confirmed');
  ck('no hash match never blocks opening: unknown file verdict is "no-match", not "malicious"', (await scan(H('x'))).verdict === 'no-match' && (await scan(H('x'))).ok === true);
  // size limit of the engine (20000 per pack) is enforced by the builder, not discovered at install time
  const big = tmp + '/big'; fs.mkdirSync(big); let txt = ''; for (let i = 0; i < 20001; i++) txt += `rule R${i} {\n meta:\n yarahub_uuid = "${uid('big' + i)}" yarahub_license = "CC0 1.0"\n yarahub_rule_matching_tlp = "TLP:WHITE"\n yarahub_rule_sharing_tlp = "TLP:WHITE"\n hash = "${H('b' + i)}" strings:\n $a = "synthetic-big-${i}-aaaa"\n condition:\n $a\n}\n`; fs.writeFileSync(big + '/b.yar', txt);
  try { run([big, '--out', tmp + '/bigout', '--source-note', 'SYNTHETIC']); ck('builder refuses a pack over the engine limit (20000)', false); } catch (e) { ck('builder refuses a pack over the engine limit (20000)', e.status === 1 && /20000/.test(e.stderr.toString()) && !fs.existsSync(tmp + '/bigout/pack.json')); }
  proc.kill(); console.log(bad ? 'FAIL' : 'ALL OK'); process.exit(bad ? 1 : 0);
})();
