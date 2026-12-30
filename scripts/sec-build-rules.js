#!/usr/bin/env node
// Builds a FULL, replaceable rules pack (input of scripts/sec-sign-rules.js) from the Aprensec SHA-256 malware list that the OWNER downloads on the owner's machine.
//   node scripts/sec-build-rules.js <aprensec-malware.csv> <out rules.json> --source-note "<licence/date note you verified>" [--max 200000] [--days 45] [--archive <dir>] [--bump <int>]
// Source: https://www.aprensec.com/docs/threat-data  (feed https://www.aprensec.com/feeds/hashes/malware/aprensec-malware.csv). The data licence (stated as CC0 by the source) was NOT verified by
// the author of this script: the owner must check it and pass the result in --source-note; the script refuses to run without it and never invents one.
// Only SHA-256 values are used (no IP addresses, no domains). Nothing is downloaded here and nothing of any user is sent anywhere. The pack REPLACES the previous one entirely:
// a hash that disappeared from the list disappears from the next pack (withdrawal), it is never append-only. The app merges its own built-in baseline into every pack.
// Besides <out> it writes <out>.report.json (counts, source, dates, SHA-256 of the source copy, size) and, with --archive, a verbatim copy of the source CSV there.
// Counts: original = data rows read; valid = unique valid SHA-256; duplicate = repeated valid hashes; rejected = rows without exactly one valid SHA-256 (malformed). The "two sources
// confirmed" wording of the source is the source's own claim, not something this project audited.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
function parse(text, opt) {
  opt = opt || {}; const lines = text.split(/\r?\n/), seen = new Set(), hashes = []; const c = { original: 0, valid: 0, duplicate: 0, rejected: 0, truncated: 0, comments: 0, header: 0 };
  let col = -1, ncol = -1;
  const split = l => { const o = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { o.push(cur); cur = ''; } else cur += ch; } o.push(cur); return o.map(x => x.trim()); };
  for (const line of lines) {
    if (!line.trim()) continue; if (line.trim()[0] === '#') { c.comments++; continue; }
    const f = split(line);
    if (col < 0 && !c.original && f.some(x => /^(sha-?256|sha256_hash|hash)$/i.test(x))) { col = f.findIndex(x => /^(sha-?256|sha256_hash|hash)$/i.test(x)); ncol = f.length; c.header++; continue; }   // named header: use that column
    c.original++;
    let cand = col >= 0 ? (f.length === ncol ? [f[col]] : []) : f.filter(x => /^[0-9a-fA-F]{64}$/.test(x));
    if (col >= 0 && f.length !== ncol) { c.rejected++; continue; }
    cand = cand.filter(x => /^[0-9a-fA-F]{64}$/.test(x)); if (cand.length !== 1) { c.rejected++; continue; }
    const h = cand[0].toLowerCase(); if (/^0{64}$/.test(h)) { c.rejected++; continue; }
    if (seen.has(h)) { c.duplicate++; continue; } seen.add(h); c.valid++;
    if (hashes.length >= (opt.max || 200000)) { c.truncated++; continue; }
    hashes.push({ h, n: 'Aprensec', t: 'high' });
  }
  return { hashes, counts: c };
}
module.exports = { parse };
if (require.main === module) {
  const a = process.argv.slice(2), pos = [], o = {}; for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) o[a[i].slice(2)] = a[++i]; else pos.push(a[i]); }
  const [inp, out] = pos;
  if (!inp || !out || !o['source-note']) { console.error('usage: sec-build-rules.js <aprensec.csv> <out.json> --source-note "<licence + download date you verified>" [--max N] [--days N] [--archive dir] [--bump N]'); process.exit(2); }
  const raw = fs.readFileSync(inp), { hashes, counts } = parse(raw.toString('utf8'), { max: +o.max || 200000 });
  if (!hashes.length) { console.error('no valid SHA-256 found: refusing to write an empty pack'); process.exit(1); }
  const now = Date.now(), days = +o.days || 45, v = o.bump ? +o.bump : Math.floor(now / 60000);
  const body = { blockedSchemes: [], blockedExt: [], blockedHosts: [], domains: [], v, issued: now, expires: now + days * 86400000, hashes };
  fs.writeFileSync(out, JSON.stringify(body));
  const srcSha = crypto.createHash('sha256').update(raw).digest('hex');
  const rep = { source: 'Aprensec malware SHA-256 list', url: 'https://www.aprensec.com/feeds/hashes/malware/aprensec-malware.csv', licenceNote: o['source-note'], builtAt: new Date(now).toISOString(), expiresAt: new Date(body.expires).toISOString(), version: v, sourceSha256: srcSha, sourceBytes: raw.length, counts, packBytes: fs.statSync(out).size, packHashes: hashes.length };
  fs.writeFileSync(out + '.report.json', JSON.stringify(rep, null, 1));
  if (o.archive) { fs.mkdirSync(o.archive, { recursive: true }); fs.writeFileSync(path.join(o.archive, 'aprensec-malware-' + new Date(now).toISOString().slice(0, 10) + '-' + srcSha.slice(0, 8) + '.csv'), raw); }
  console.log(JSON.stringify(rep.counts), 'pack', hashes.length, 'hashes,', rep.packBytes, 'bytes, valid', days, 'days. Next: node scripts/sec-sign-rules.js sign <private.pem> ' + out + ' > envelope.json');
}
