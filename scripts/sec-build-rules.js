#!/usr/bin/env node
// Builds rules.json (input of scripts/sec-sign-rules.js) from a MalwareBazaar CSV export that the OWNER downloads.
//   node scripts/sec-build-rules.js <malwarebazaar.csv> <out rules.json> [maxHashes=15000] [validDays=45]
// Licence (checked 2026-12-29 on mb-api.abuse.ch/faq): "All datasets offered by MalwareBazaar can be used for both, commercial and non-commercial purpose for free without any limitations (CC0)".
// Only the SHA-256 column is used (a fact, not the samples). Nothing here downloads anything, and no file of the user is ever sent anywhere.
// Not covered by this script: ThreatFox (commercial use stated in its FAQ, but no CC0 grant), SSLBL (sources disagree about commercial integration) and Feodo (IP addresses only): add them only after their terms are re-read.
'use strict';
const fs = require('fs');
const [, , inp, out, max = '15000', days = '45'] = process.argv;
if (!inp || !out) { console.error('usage: sec-build-rules.js <malwarebazaar.csv> <out.json> [maxHashes] [validDays]'); process.exit(2); }
const seen = new Set(), hashes = [];
for (const line of fs.readFileSync(inp, 'utf8').split(/\r?\n/)) {
  if (!line || line[0] === '#') continue;
  const f = line.split(',').map(x => x.replace(/^"|"$/g, '').trim());
  const h = f.find(x => /^[0-9a-f]{64}$/i.test(x)); if (!h || seen.has(h.toLowerCase())) continue;
  seen.add(h.toLowerCase()); hashes.push({ h: h.toLowerCase(), n: (f[8] || f[5] || 'MalwareBazaar').slice(0, 60), t: 'high' });
  if (hashes.length >= +max) break;
}
const now = Date.now(), base = { blockedSchemes: [], blockedExt: [], blockedHosts: [], domains: [] };   // the app merges its own baseline into every update, so empty lists weaken nothing
const body = Object.assign({}, base, { v: Math.floor(now / 60000), issued: now, expires: now + (+days) * 86400000, hashes });
fs.writeFileSync(out, JSON.stringify(body));
console.log('wrote', out, hashes.length, 'fingerprints, valid', days, 'days. Next: node scripts/sec-sign-rules.js sign <private.pem> <rules.json> <out envelope.json>');
