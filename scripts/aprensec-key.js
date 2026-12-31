#!/usr/bin/env node
/* Aprensec PRODUCTION key tool. Run it ON THE OWNER'S OWN MACHINE, never in CI and never inside this repository.
   The private key is written to a directory outside any git work tree with owner-only permissions, is never printed, and an AES-256-GCM (scrypt) encrypted backup is written next to it.
     node scripts/aprensec-key.js init [--dir <dir>] [--kid <id>] [--pin web-src/security-keys.json]
     node scripts/aprensec-key.js backup <key.pem> <backup.json>      (re-create an encrypted backup)
     node scripts/aprensec-key.js restore <backup.json> <key.pem>     (restore from the encrypted backup)
     node scripts/aprensec-key.js pubkey <key.pem>                    (prints the public entry only)
   Passphrase: environment variable APRENSEC_BACKUP_PASSPHRASE (at least 14 characters) or a hidden prompt. Rotation / revocation: docs/v4/19-aprensec-operations.md */
const crypto = require('crypto'), fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const rawPub = pub => pub.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
function ask(q) { return new Promise(res => { if (process.env.APRENSEC_BACKUP_PASSPHRASE) return res(process.env.APRENSEC_BACKUP_PASSPHRASE); if (!process.stdin.isTTY) { console.error('no passphrase: set APRENSEC_BACKUP_PASSPHRASE or run in a terminal'); process.exit(2); } process.stdout.write(q); const rl = require('readline').createInterface({ input: process.stdin, terminal: true }); rl._writeToOutput = () => { }; rl.question('', a => { rl.close(); process.stdout.write('\n'); res(a); }); }); }
const okPass = p => typeof p === 'string' && p.length >= 14;
function seal(pem, pass) { const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), N = 1 << 15, key = crypto.scryptSync(pass, salt, 32, { N, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const ct = Buffer.concat([c.update(pem), c.final()]); return JSON.stringify({ format: 'aprensec-key-backup-v1', kdf: 'scrypt', N, r: 8, p: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') }); }
function open(js, pass) { const o = JSON.parse(js); if (o.format !== 'aprensec-key-backup-v1') throw new Error('not a backup file'); const key = crypto.scryptSync(pass, Buffer.from(o.salt, 'base64'), 32, { N: o.N, r: o.r, p: o.p, maxmem: 128 * 1024 * 1024 }); const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(o.iv, 'base64')); d.setAuthTag(Buffer.from(o.tag, 'base64')); return Buffer.concat([d.update(Buffer.from(o.ct, 'base64')), d.final()]); }
function inGitTree(dir) { try { cp.execFileSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { stdio: 'pipe' }); return true; } catch (e) { return false; } }
const pubOf = pem => rawPub(crypto.createPublicKey(crypto.createPrivateKey(pem)));
const cmd = process.argv[2];
(async () => {
  if (cmd === 'init') {
    const dir = path.resolve(arg('dir', path.join(os.homedir(), '.living-ideas', 'aprensec'))), kid = arg('kid', 'aprensec-' + new Date().toISOString().slice(0, 7)), pem = path.join(dir, 'aprensec-prod.pem');
    if (dir.startsWith(path.resolve(__dirname, '..'))) { console.error('refusing: the key directory is inside this repository. Choose another --dir.'); process.exit(2); }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); if (inGitTree(dir)) { console.error('refusing: the key directory is inside a git work tree / this repository. Choose another --dir.'); process.exit(2); }
    if (fs.existsSync(pem)) { console.error('refusing to overwrite an existing key: ' + pem); process.exit(2); }
    let pass = await ask('Backup passphrase (min 14 chars, hidden): '); if (!okPass(pass)) { console.error('passphrase too short'); process.exit(2); }
    if (!process.env.APRENSEC_BACKUP_PASSPHRASE && (await ask('Repeat passphrase: ')) !== pass) { console.error('passphrases differ'); process.exit(2); }
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519'), priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
    fs.writeFileSync(pem, priv, { mode: 0o600 }); fs.writeFileSync(path.join(dir, 'aprensec-prod.backup.json'), seal(Buffer.from(priv), pass), { mode: 0o600 });
    try { if (process.platform === 'win32') cp.execFileSync('icacls', [dir, '/inheritance:r', '/grant:r', (process.env.USERNAME || 'User') + ':(OI)(CI)F'], { stdio: 'ignore' }); } catch (e) { }
    const entry = { kid, pub: rawPub(publicKey) }; const pin = arg('pin');
    if (pin) { const j = fs.existsSync(pin) ? JSON.parse(fs.readFileSync(pin, 'utf8')) : { keys: [] }; j.keys = (j.keys || []).filter(k => k.kid !== kid).concat([entry]); fs.writeFileSync(pin, JSON.stringify(j, null, 1) + '\n'); console.log('public key pinned in ' + pin); }
    console.log('Private key stored: ' + pem + ' (owner-only). Encrypted backup: ' + path.join(dir, 'aprensec-prod.backup.json') + ' -> copy it OFFLINE (USB/safe) and keep the passphrase separately.');
    console.log('PUBLIC entry (safe to commit):'); console.log(JSON.stringify({ keys: [entry] }, null, 1));
  } else if (cmd === 'backup' && process.argv[3] && process.argv[4]) { const pass = await ask('Backup passphrase: '); if (!okPass(pass)) { console.error('passphrase too short'); process.exit(2); } fs.writeFileSync(process.argv[4], seal(fs.readFileSync(process.argv[3]), pass), { mode: 0o600 }); console.log('backup written; public key ' + pubOf(fs.readFileSync(process.argv[3]))); }
  else if (cmd === 'restore' && process.argv[3] && process.argv[4]) { if (fs.existsSync(process.argv[4])) { console.error('refusing to overwrite ' + process.argv[4]); process.exit(2); } const pem = open(fs.readFileSync(process.argv[3], 'utf8'), await ask('Backup passphrase: ')); fs.writeFileSync(process.argv[4], pem, { mode: 0o600 }); console.log('restored; public key ' + pubOf(pem)); }
  else if (cmd === 'pubkey' && process.argv[3]) console.log(pubOf(fs.readFileSync(process.argv[3])));
  else { console.error('usage: init [--dir d] [--kid id] [--pin file] | backup <pem> <out> | restore <backup> <pem> | pubkey <pem>'); process.exit(2); }
})().catch(e => { console.error('error:', e.message); process.exit(1); });
