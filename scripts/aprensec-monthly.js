#!/usr/bin/env node
/* Aprensec MONTHLY pack tool (maintainer machine only; never shipped in the app, the key never leaves this machine).
   input (one of): --zip <yaraify-rules.zip> | --dir <folder of .yar> | --fetch <https url of the public YARAhub zip> [env YARAIFY_AUTH_KEY, optional; a missing key is never a reason to stop: use --zip]
     node scripts/aprensec-monthly.js --zip rules.zip --key <prod.pem> --kid <kid> --out <site-dir> [--previous <site-dir>] [--days 62] [--approve-review] [--dry-run] [--accept-clear off]
   Steps: fetch/unzip -> per-rule licence+TLP filter (sec-build-yarahub) -> explicit SHA-256 only -> dedupe -> compare with the previous release (new/changed/withdrawn/expired) -> safety gates ->
   full replacement pack, version = previous + 1 (never lower) -> issued/expires (62 days: monthly cycle + margin) -> Ed25519 signature -> verify it -> manifest.json -> atomic swap of <site-dir>.
   Output <site-dir>: rules.json (the signed envelope the app downloads), manifest.json, provenance.json, archive/yara-archive.yar (documentation only, NOT executed), _headers.
   Empty / short / unexpected data never replaces the published pack: gates exit 3 and write nothing (use --approve-review only after a human looked at review-needed.json). */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 && !String(process.argv[i + 1]).startsWith('--') ? process.argv[i + 1] : d; }, flag = n => process.argv.includes('--' + n);
const W = path.join(__dirname, '..'), sha = b => crypto.createHash('sha256').update(b).digest('hex'), rawPub = pk => crypto.createPublicKey(pk).export({ type: 'spki', format: 'der' }).subarray(-32);
const GATE = { dropRatio: 0.75, changeRatio: 0.5, minRules: 50 };    // below 75% of the previous hashes/rules, or more than half of the hashes replaced, or fewer than 50 accepted rules => human review
function die(code, m) { console.error(m); process.exit(code); }
async function gather(tmp) {
  const zip = arg('zip'), dir = arg('dir'), url = arg('fetch'), into = path.join(tmp, 'in'); fs.mkdirSync(into, { recursive: true });
  if (dir) return path.resolve(dir);
  let file = zip;
  if (!file && url) {
    if (!/^https:\/\//.test(url)) die(2, 'refusing: --fetch needs an https URL');
    const res = await fetch(url, { headers: process.env.YARAIFY_AUTH_KEY ? { 'Auth-Key': process.env.YARAIFY_AUTH_KEY } : {} }).catch(e => ({ ok: false, status: String(e.message) }));
    if (!res.ok) die(4, 'download failed (' + res.status + '). The published pack is unchanged. Download the YARAhub zip manually and rerun with --zip <file>.');
    file = path.join(tmp, 'dl.zip'); fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  if (!file) die(2, 'give --zip, --dir or --fetch');
  const JSZip = require('jszip'), z = await JSZip.loadAsync(fs.readFileSync(file)); let n = 0;
  for (const [name, e] of Object.entries(z.files)) { if (e.dir || !/\.(yar|yara)$/i.test(name)) continue; const base = path.basename(name).replace(/[^A-Za-z0-9._-]/g, '_'); fs.writeFileSync(path.join(into, (n++) + '-' + base), await e.async('nodebuffer')); }
  if (!n) die(1, 'the zip holds no .yar file: nothing to build, published pack unchanged'); return into;
}
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
function prevInfo(dir) {
  if (!dir || !fs.existsSync(path.join(dir, 'rules.json'))) return null; const env = readJson(path.join(dir, 'rules.json')); if (!env || !env.payload) die(1, 'previous release is unreadable: ' + dir);
  const body = JSON.parse(Buffer.from(env.payload, 'base64').toString('utf8')); return { v: body.v, hashes: new Set((body.hashes || []).map(h => h.h)), prov: readJson(path.join(dir, 'provenance.json')), manifest: readJson(path.join(dir, 'manifest.json')) };
}
(async () => {
  const out = arg('out'), keyFile = arg('key'), kid = arg('kid', 'k1'), days = +arg('days', 62), dry = flag('dry-run'); if (!out) die(2, 'usage: --out <site-dir> ... (see header)'); if (!dry && !keyFile) die(2, '--key <production pem> is required (or --dry-run)');
  const prev = prevInfo(arg('previous', fs.existsSync(path.join(out, 'rules.json')) ? out : null));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aprensec-')), stage = path.join(tmp, 'stage');
  try {
    const input = await gather(tmp); const note = 'monthly build ' + new Date().toISOString().slice(0, 10) + '; per-rule filter CC0 1.0 + TLP WHITE/CLEAR; input ' + (arg('zip') ? 'zip ' + path.basename(arg('zip')) : arg('dir') ? 'folder' : 'download');
    const prevProv = prev && prev.prov ? path.join(tmp, 'prev-prov.json') : null; if (prevProv) fs.writeFileSync(prevProv, JSON.stringify(prev.prov));
    const version = Math.max(prev ? prev.v + 1 : 2, +arg('min-version', 0));
    const a = [path.join(W, 'scripts/sec-build-yarahub.js'), input, '--out', stage, '--source-note', note, '--days', String(days), '--bump', String(version)]; if (flag('accept-clear') || arg('accept-clear') !== 'off') a.push('--accept-clear'); if (prevProv) a.push('--previous', prevProv);
    let r; try { r = cp.execFileSync('node', a, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }); } catch (e) { die(1, 'build failed, published pack unchanged: ' + String(e.stderr || e.message).split('\n')[0]); }
    const pack = readJson(path.join(stage, 'pack.json')), prov = readJson(path.join(stage, 'provenance.json')); if (!pack || !prov || !pack.hashes.length) die(1, 'empty result: published pack unchanged');
    // ---- compare with the previous release ----
    const newH = new Set(pack.hashes.map(h => h.h)), old = prev ? prev.hashes : new Set(), pr = prev && prev.prov ? new Map(prev.prov.rules.map(x => [x.uuid, x])) : new Map(), nr = new Map(prov.rules.map(x => [x.uuid, x]));
    const nowMs = Date.now(), ch = { rulesNew: [...nr.keys()].filter(u => !pr.has(u)).length, rulesChanged: [...nr.keys()].filter(u => pr.has(u) && pr.get(u).ruleSha256 !== nr.get(u).ruleSha256).length, rulesWithdrawn: [...pr.keys()].filter(u => !nr.has(u)).length,
      rulesExpiredAtSource: [...pr.values()].filter(x => Date.parse(x.expires) < nowMs && !nr.has(x.uuid)).length, hashesAdded: [...newH].filter(h => !old.has(h)).length, hashesRemoved: [...old].filter(h => !newH.has(h)).length };
    const why = []; if (prev) { if (newH.size < old.size * GATE.dropRatio) why.push('hash count fell from ' + old.size + ' to ' + newH.size); if (pr.size && nr.size < pr.size * GATE.dropRatio) why.push('rule count fell from ' + pr.size + ' to ' + nr.size); if (old.size && (ch.hashesAdded + ch.hashesRemoved) > old.size * GATE.changeRatio) why.push('more than half of the hashes changed (' + ch.hashesAdded + ' added, ' + ch.hashesRemoved + ' removed)'); }
    if (prov.stats.rulesAccepted < GATE.minRules) why.push('only ' + prov.stats.rulesAccepted + ' rules accepted (minimum ' + GATE.minRules + ')');
    if (why.length && !flag('approve-review')) { const f = path.resolve('review-needed.json'); fs.writeFileSync(f, JSON.stringify({ reasons: why, changes: ch, stats: prov.stats }, null, 1)); die(3, 'REVIEW NEEDED, nothing published, pack unchanged:\n - ' + why.join('\n - ') + '\ndetails: ' + f + '\nrerun with --approve-review only after a human checked them.'); }
    const manifest = { format: 'aprensec-manifest-v1', version, previousVersion: prev ? prev.v : null, issued: pack.issued, expires: pack.expires, issuedISO: new Date(pack.issued).toISOString(), expiresISO: new Date(pack.expires).toISOString(), engine: 'sha256-exact (Rust li-security); YARA text archived, not executed',
      source: 'YARAhub (abuse.ch YARAify), CC0 1.0 rules with TLP WHITE/CLEAR only', rules: { seen: prov.stats.rulesSeen, accepted: prov.stats.rulesAccepted, rejected: prov.stats.rulesSeen - prov.stats.rulesAccepted, rejectedByReason: prov.stats.excludedByReason }, sha256Entries: pack.hashes.length, changes: ch, reviewApproved: !!why.length, reviewReasons: why, packSha256: sha(fs.readFileSync(path.join(stage, 'pack.json'))), kid };
    if (dry) { console.log(JSON.stringify(manifest, null, 1)); console.log('dry run: nothing signed or written'); return; }
    // ---- sign + verify with the key's own public half, exactly as the app does ----
    const sk = crypto.createPrivateKey(fs.readFileSync(keyFile)); const body = Buffer.from(JSON.stringify(pack)); const env = { payload: body.toString('base64'), sig: crypto.sign(null, body, sk).toString('base64'), sha256: sha(body), kid };
    if (!crypto.verify(null, body, crypto.createPublicKey(sk), Buffer.from(env.sig, 'base64'))) die(1, 'signature self-check failed'); manifest.envelopeSha256 = sha(Buffer.from(JSON.stringify(env))); manifest.publicKey = rawPub(sk).toString('base64');
    const site = path.join(tmp, 'site'); fs.mkdirSync(path.join(site, 'archive'), { recursive: true });
    fs.writeFileSync(path.join(site, 'rules.json'), JSON.stringify(env)); fs.writeFileSync(path.join(site, 'manifest.json'), JSON.stringify(manifest, null, 1)); fs.copyFileSync(path.join(stage, 'provenance.json'), path.join(site, 'provenance.json')); fs.copyFileSync(path.join(stage, 'yara-archive.yar'), path.join(site, 'archive', 'yara-archive.yar'));
    fs.writeFileSync(path.join(site, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n  Cache-Control: no-store\n/archive/*\n  Content-Type: text/plain; charset=utf-8\n');
    // ---- atomic swap: the published folder is replaced only now, after everything above succeeded ----
    const dest = path.resolve(out), bak = dest + '.old'; fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.rmSync(bak, { recursive: true, force: true }); if (fs.existsSync(dest)) fs.renameSync(dest, bak); try { fs.cpSync(site, dest + '.new', { recursive: true }); fs.renameSync(dest + '.new', dest); } catch (e) { if (fs.existsSync(bak) && !fs.existsSync(dest)) fs.renameSync(bak, dest); die(1, 'publish swap failed, previous release restored: ' + e.message); } fs.rmSync(bak, { recursive: true, force: true });
    console.log('Aprensec v' + version + ' written to ' + dest + ': ' + pack.hashes.length + ' SHA-256 from ' + prov.stats.rulesAccepted + ' rules (' + manifest.rules.rejected + ' rejected); expires ' + manifest.expiresISO.slice(0, 10) + '; changes ' + JSON.stringify(ch) + '\nUpload the folder to your static host (only rules.json must be reachable at the app\'s rulesUrl).');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(e => die(1, 'error: ' + e.message));
