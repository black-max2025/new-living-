#!/usr/bin/env node
// Aprensec rules from YARAhub (abuse.ch YARAify). Input = the rule files the OWNER downloaded from https://yaraify.abuse.ch/yarahub/ ("Download all YARA rules", TLP:WHITE set; needs an abuse.ch
// Auth-Key and network access that this repository's CI does not have) and unzipped into a directory.  Nothing is downloaded here and nothing of any user is sent anywhere.
//   node scripts/sec-build-yarahub.js <dir-or-.yar>... --out <dir> --source-note "<what you verified, and the download date>" [--collected YYYY-MM-DD] [--days 45] [--bump N]
//        [--previous <old provenance.json>] [--withdraw-uuids a,b,...] [--accept-clear] [--max 20000]
// LICENCE IS DECIDED PER RULE, from the rule's own meta, never from the name of the source:
//   kept only if yarahub_license == "CC0 1.0" AND yarahub_rule_matching_tlp == "TLP:WHITE" AND yarahub_rule_sharing_tlp == "TLP:WHITE" (TLP:CLEAR is the renamed WHITE: refused unless --accept-clear),
//   it has a valid yarahub_uuid, and it carries no malpedia_* meta (Malpedia rules belong to Malpedia, whatever TLP the author typed). Anything else is listed in `excluded` with its reason.
// WHAT THE APP CAN RUN: the Rust engine (rust/crates/li-security) matches exact SHA-256 values and blocked extensions/hosts/schemes. It has NO YARA interpreter. So:
//   * sample SHA-256 values that the CC0 rule's own meta declares become pack entries (confidence "low" = reported as suspicious, not as confirmed),
//   * the YARA rule text is ARCHIVED (yara-archive.yar + provenance) and is NOT executed; no claim of YARA detection is made until a local YARA engine exists.
// IPs, domains, certificates and JA3 (Feodo Tracker, SSLBL) are not file fingerprints and never go into the file-hash list; MalwareBazaar / ThreatFox / URLhaus are not read by this tool.
// The pack REPLACES the previous one: a rule or hash that disappeared from the source, changed licence/TLP, or was withdrawn by hand (--withdraw-uuids) is gone from the next pack and is listed in `withdrawn`.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const SHA = s => crypto.createHash('sha256').update(s).digest('hex');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const COMMON = ['http://', 'https://', 'cmd.exe', 'powershell', 'kernel32', 'this program cannot be run in dos mode', 'user32', 'windows', 'mozilla/5.0', '.exe', '.dll', 'software\\microsoft'];

// ---- a small YARA reader: finds rules, meta and strings; it never evaluates anything ----
function parseRules(text) {
  const rules = [], imports = [], includes = []; let i = 0; const n = text.length;
  const ws = () => { for (;;) { while (i < n && /\s/.test(text[i])) i++; if (text.startsWith('//', i)) { while (i < n && text[i] !== '\n') i++; } else if (text.startsWith('/*', i)) { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; } else break; } };
  const word = () => { const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i, i + 200)); if (!m) return ''; i += m[0].length; return m[0]; };
  while (i < n) {
    ws(); if (i >= n) break; const st = i; let w = word();
    if (w === 'import') { ws(); const m = /^"([^"]*)"/.exec(text.slice(i, i + 200)); if (m) { imports.push(m[1]); i += m[0].length; } continue; }
    if (w === 'include') { ws(); const m = /^"([^"]*)"/.exec(text.slice(i, i + 300)); if (m) { includes.push(m[1]); i += m[0].length; } continue; }
    let mods = []; while (w === 'private' || w === 'global') { mods.push(w); ws(); w = word(); }
    if (w !== 'rule') { i = Math.max(i, st + 1); while (i < n && text[i] !== '\n') i++; continue; }
    ws(); const name = word(); ws(); const tags = []; if (text[i] === ':') { i++; for (;;) { ws(); const t = word(); if (!t) break; tags.push(t); } }
    ws(); if (text[i] !== '{') continue; const bodyStart = i; let depth = 0, prev = '', prevWord = '';
    for (; i < n; i++) {
      const c = text[i];
      if (c === '"') { i++; while (i < n && text[i] !== '"') { if (text[i] === '\\') i++; i++; } prev = '"'; continue; }
      if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 1; continue; }
      if (c === '/' && (prev === '=' || prevWord === 'matches')) { i++; while (i < n && text[i] !== '/' && text[i] !== '\n') { if (text[i] === '\\') i++; i++; } prev = '/'; continue; }
      if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) { i++; break; } }
      if (!/\s/.test(c)) { prev = c; if (/[A-Za-z]/.test(c)) { const m = /^[A-Za-z_]+/.exec(text.slice(i, i + 20)); prevWord = m ? m[0] : ''; i += (m ? m[0].length : 1) - 1; } else prevWord = ''; }
    }
    if (depth !== 0) break; const full = text.slice(st, i), body = text.slice(bodyStart, i);
    rules.push(Object.assign({ name, tags, mods, text: full, body }, sections(body)));
  }
  return { rules, imports, includes };
}
function sections(body) {
  const strip = body.replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n').map(l => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
  const mi = strip.search(/\bmeta\s*:/), si = strip.search(/\bstrings\s*:/), ci = strip.search(/\bcondition\s*:/);
  const cut = (a, others) => { if (a < 0) return ''; const e = others.filter(x => x > a).sort((p, q) => p - q)[0]; return strip.slice(a, e === undefined ? strip.length : e); };
  const metaTxt = cut(mi, [si, ci]), strTxt = cut(si, [mi, ci]), cond = cut(ci, [mi, si]).replace(/^\s*condition\s*:/, '').replace(/\}\s*$/, '').trim();
  const meta = {}; const re = /(?:^|[\s;])([A-Za-z_][A-Za-z0-9_]*)\s*=\s*("(?:[^"\\]|\\.)*"|-?\d+(?![\w.])|true(?![\w])|false(?![\w]))/g; let m;
  while ((m = re.exec(metaTxt.replace(/^\s*meta\s*:/, '')))) { const v = m[2]; if (!(m[1] in meta)) meta[m[1]] = v[0] === '"' ? v.slice(1, -1).replace(/\\(.)/g, '$1') : v; }
  const strings = []; const sr = /(?:^|\s)(\$[A-Za-z0-9_]*)\s*=\s*("(?:[^"\\]|\\.)*"|\{[^}]*\}|\/(?:[^/\\\n]|\\.)+\/[a-z]*)/g;
  while ((m = sr.exec(strTxt))) { const v = m[2]; strings.push(v[0] === '"' ? { id: m[1], kind: 'text', value: v.slice(1, -1) } : v[0] === '{' ? { id: m[1], kind: 'hex', value: v } : { id: m[1], kind: 'regex', value: v }); }
  return { meta, strings, condition: cond };
}
function fpRisk(r) {
  const f = []; const s = r.strings;
  if (!s.length) f.push('no-strings'); else {
    const lens = s.map(x => x.kind === 'text' ? x.value.length : x.kind === 'hex' ? x.value.replace(/[^0-9A-Fa-f]/g, '').length / 2 : 99);
    if (Math.max(...lens) < 4) f.push('only-very-short-strings');
    if (s.length === 1 && lens[0] < 8) f.push('single-short-string');
    const common = s.filter(x => x.kind === 'text' && COMMON.some(c => x.value.toLowerCase().includes(c))).length; if (common && common === s.length) f.push('only-common-strings');
  }
  if (/^\s*(filesize|uint16|uint32|uint8)\b[^$]*$/i.test(r.condition) && !/\$|them/.test(r.condition)) f.push('condition-without-strings');
  if (/\bany of them\b/.test(r.condition) && s.length && s.length < 3) f.push('any-of-few-strings');
  return f;
}
function bodyKey(r) { return SHA(r.text.replace(/\bmeta\s*:[\s\S]*?(?=\bstrings\s*:|\bcondition\s*:)/, '').replace(/rule\s+[A-Za-z0-9_]+/, 'rule X').replace(/\s+/g, ' ').trim()); }
// Only meta keys that name a sample/file hash are used. Goodware, certificate, authentihash, padding, example-file, fingerprint and unlabeled keys are NOT file-hash claims and are skipped (never turned into signatures).
const KEY_DENY = /good|clean|benign|legit|cert|thumb|authenti|(^|_)ca_|import|padding|example|finger|tlsh|ssdeep|rich/i;
const KEY_ALLOW = /sha-?256|(^|_)hash|hash(\d|_|$)|^sample(_|$)|^reference_sample$/i;
const hashKeyOk = k => !/^yarahub_(uuid|license|rule_)/.test(k) && !KEY_DENY.test(k) && KEY_ALLOW.test(k);
function metaHashes(meta, skipped) {
  const out = new Set(); for (const [k, v] of Object.entries(meta)) { if (/^yarahub_(uuid|license|rule_)/.test(k)) continue; const x = String(v).trim().toLowerCase(); if (!/^[0-9a-f]{64}$/.test(x) || /^0+$/.test(x) || x === EMPTY_SHA) continue; if (hashKeyOk(k)) out.add(x); else if (skipped) skipped.push(k); } return [...out];
}

// ---- the licence / provenance filter and the pack ----
function build(inputs, opt) {
  opt = opt || {}; const seen = { files: 0, rules: 0, fileRefused: [] }, excluded = [], accepted = [], byUuid = new Map(), bodies = new Map(), conflicts = new Set();
  const withdraw = new Set((opt.withdrawUuids || []).map(x => x.toLowerCase())), clear = !!opt.acceptClear;
  const files = []; const walk = p => { const st = fs.statSync(p); if (st.isDirectory()) fs.readdirSync(p).sort().forEach(f => walk(path.join(p, f))); else if (/\.(yar|yara)$/i.test(p)) files.push(p); };
  inputs.forEach(walk); files.sort();
  const now = opt.collected ? Date.parse(opt.collected + 'T00:00:00Z') : Date.now(), days = opt.days || 45, expires = now + days * 86400000;
  for (const f of files) {
    seen.files++; const txt = fs.readFileSync(f, 'utf8'), P = parseRules(txt);
    if (P.includes.length) { seen.fileRefused.push({ file: path.basename(f), reason: 'include-statement' }); continue; }
    for (const r of P.rules) {
      seen.rules++; const m = r.meta, uuid = (m.yarahub_uuid || '').toLowerCase(), ref = { name: r.name, uuid: uuid || null, file: path.basename(f) }; const no = why => excluded.push(Object.assign({ reason: why }, ref, why === 'licence-not-cc0' ? { licence: m.yarahub_license || null } : {}));
      if (!m.yarahub_license) { no('licence-missing'); continue; }
      if (m.yarahub_license !== 'CC0 1.0') { no('licence-not-cc0'); continue; }
      const mt = m.yarahub_rule_matching_tlp, sh = m.yarahub_rule_sharing_tlp;
      const okTlp = t => t === 'TLP:WHITE' || (clear && t === 'TLP:CLEAR');
      if (!okTlp(mt) || !okTlp(sh)) { no(mt === 'TLP:CLEAR' || sh === 'TLP:CLEAR' ? 'tlp-clear-not-accepted' : (!okTlp(mt) ? 'matching-tlp-not-white' : 'sharing-tlp-not-white')); continue; }
      if (Object.keys(m).some(k => /^malpedia_/i.test(k))) { no('malpedia-metadata'); continue; }
      if (!UUID.test(uuid)) { no('uuid-invalid'); continue; }
      if (withdraw.has(uuid)) { no('withdrawn-by-owner'); continue; }
      if (byUuid.has(uuid)) { const o = byUuid.get(uuid); if (o.sha !== SHA(r.text)) { conflicts.add(uuid); } no('duplicate-uuid'); continue; }
      const bk = bodyKey(r); if (bodies.has(bk)) { no('duplicate-body'); continue; }
      const skippedKeys = []; const rec = { uuid, name: r.name, file: path.basename(f), author: m.author || null, date: m.date || null, licence: m.yarahub_license, matchTlp: mt, shareTlp: sh, imports: P.imports.slice(), fpRisk: fpRisk(r), ruleSha256: SHA(r.text), bodyKey: bk, hashes: metaHashes(m, skippedKeys), skippedKeys, text: r.text };
      byUuid.set(uuid, { sha: rec.ruleSha256 }); bodies.set(bk, uuid); accepted.push(rec);
    }
  }
  // a uuid that appears twice with different text is ambiguous: neither copy is used
  const acc2 = accepted.filter(a => { if (conflicts.has(a.uuid)) { excluded.push({ reason: 'uuid-conflict', name: a.name, uuid: a.uuid, file: a.file }); return false; } return true; });
  const hset = new Map(); acc2.forEach(r => r.hashes.forEach(h => { if (!hset.has(h)) hset.set(h, r); }));
  const hashes = [...hset.entries()].map(([h, r]) => ({ h, n: ('YARAhub ' + r.name).slice(0, 60), t: 'low' }));
  const prev = opt.previous || null, withdrawn = [];
  if (prev) { const now2 = new Set(acc2.map(a => a.uuid)), ex = new Map(excluded.filter(e => e.uuid).map(e => [e.uuid, e.reason]));
    (prev.rules || []).forEach(p => { if (!now2.has(p.uuid)) withdrawn.push({ uuid: p.uuid, name: p.name, reason: ex.get(p.uuid) || 'gone-from-source', hashes: p.hashes || [] }); }); }
  const hv = new Set(hashes.map(x => x.h)), removedHashes = [...new Set(withdrawn.flatMap(w => w.hashes))].filter(h => !hv.has(h));
  const by = (arr, f) => arr.reduce((o, x) => { const k = f(x); o[k] = (o[k] || 0) + 1; return o; }, {});
  const stats = { source: opt.sourceLabel || 'YARAhub (abuse.ch YARAify)', filesRead: seen.files, filesRefused: seen.fileRefused, rulesSeen: seen.rules, rulesAccepted: acc2.length, excludedByReason: by(excluded, e => e.reason),
    sha256Unique: hashes.length, sha256SkippedNotFileHashKey: (() => { const o = {}; acc2.forEach(r => r.skippedKeys.forEach(k => { o[k] = (o[k] || 0) + 1; })); return o; })(), sha256DuplicateDeclarations: acc2.reduce((s, r) => s + r.hashes.length, 0) - hashes.length, yaraArchivedNotExecuted: acc2.length, yaraWithFpRiskFlags: acc2.filter(r => r.fpRisk.length).length,
    byType: { 'sha256-file-hash (engine runs)': hashes.length, 'yara-rule (archived, NOT executed)': acc2.length }, bySource: { [opt.sourceLabel || 'YARAhub (abuse.ch YARAify)']: { rules: acc2.length, sha256: hashes.length } }, byLicence: by(acc2, r => r.licence), byTlp: by(acc2, r => r.matchTlp + '/' + r.shareTlp) };
  return { accepted: acc2, excluded, hashes, withdrawn, removedHashes, stats, now, expires, days };
}
module.exports = { parseRules, build, fpRisk, metaHashes };

if (require.main === module) {
  const a = process.argv.slice(2), pos = [], o = {}; for (let i = 0; i < a.length; i++) { if (a[i] === '--accept-clear') o['accept-clear'] = '1'; else if (a[i].startsWith('--')) o[a[i].slice(2)] = a[++i]; else pos.push(a[i]); }
  if (!pos.length || !o.out || !o['source-note']) { console.error('usage: sec-build-yarahub.js <dir|.yar>... --out <dir> --source-note "<licence/TLP check + download date>" [--collected YYYY-MM-DD] [--days 45] [--bump N] [--previous provenance.json] [--withdraw-uuids a,b] [--accept-clear] [--max 20000]'); process.exit(2); }
  let previous = null; if (o.previous) previous = JSON.parse(fs.readFileSync(o.previous, 'utf8'));
  const R = build(pos, { collected: o.collected, days: +o.days || 45, previous, withdrawUuids: o['withdraw-uuids'] ? o['withdraw-uuids'].split(',').map(s => s.trim()).filter(Boolean) : [], acceptClear: !!o['accept-clear'] });
  const max = +o.max || 20000; if (R.hashes.length > max) { console.error('refusing: ' + R.hashes.length + ' hashes exceed the engine limit of ' + max + ' per pack (rust/crates/li-security accepts at most 20000). Narrow the input; nothing was written.'); process.exit(1); }
  if (!R.accepted.length) { console.error('no rule passed the per-rule licence/TLP filter: refusing to write an empty pack. Excluded: ' + JSON.stringify(R.stats.excludedByReason)); process.exit(1); }
  fs.mkdirSync(o.out, { recursive: true }); const v = o.bump ? +o.bump : Math.floor(R.now / 60000), collected = new Date(R.now).toISOString().slice(0, 10), expISO = new Date(R.expires).toISOString().slice(0, 10);
  const body = { blockedSchemes: [], blockedExt: [], blockedHosts: [], domains: [], v, issued: R.now, expires: R.expires, hashes: R.hashes };
  fs.writeFileSync(path.join(o.out, 'pack.json'), JSON.stringify(body));
  fs.writeFileSync(path.join(o.out, 'yara-archive.yar'), '// ARCHIVE ONLY: these CC0 1.0 / TLP:WHITE rules are kept with their provenance; the Living Ideas engine does NOT execute YARA.\n' + R.accepted.map(r => r.text).join('\n\n') + '\n');
  const prov = { format: 'li-yarahub-provenance-v1', source: 'YARAhub https://yaraify.abuse.ch/yarahub/', sourceNote: o['source-note'], collected, expires: expISO, packVersion: v, engineRuns: 'sha256 only', stats: R.stats,
    rules: R.accepted.map(r => ({ uuid: r.uuid, name: r.name, file: r.file, author: r.author, date: r.date, licence: r.licence, matchTlp: r.matchTlp, shareTlp: r.shareTlp, collected, expires: expISO, confidence: r.fpRisk.length ? 'low' : 'medium', hashConfidence: 'low', fpRisk: r.fpRisk, ruleSha256: r.ruleSha256, hashes: r.hashes, engine: 'yara: archived, not executed' + (r.hashes.length ? '; sha256 entries: executed' : '') })),
    excluded: R.excluded, withdrawn: R.withdrawn, removedHashes: R.removedHashes };
  fs.writeFileSync(path.join(o.out, 'provenance.json'), JSON.stringify(prov, null, 1));
  console.log(JSON.stringify(R.stats)); console.log('pack.json:', R.hashes.length, 'sha256 entries, version', v, '| archive:', R.accepted.length, 'YARA rules (not executed) | withdrawn:', R.withdrawn.length, '| next: node scripts/sec-sign-rules.js sign <private.pem> ' + path.join(o.out, 'pack.json') + ' > envelope.json');
}
