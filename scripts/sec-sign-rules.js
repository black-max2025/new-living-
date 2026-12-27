#!/usr/bin/env node
// Maintainer tool (never shipped in the app): signs a security-rules file for the Phase 7 updater. The PRIVATE key is never stored in this repository.
//   node scripts/sec-sign-rules.js gen <private.pem>            -> writes the private key, prints the public key entry to pin in security-keys.json
//   node scripts/sec-sign-rules.js sign <private.pem> <rules.json> [kid] > envelope.json
// rules.json: {"v":<int, must grow>,"issued":<ms>,"blockedSchemes":[..],"blockedExt":[..],"blockedHosts":[..]}
const crypto = require('crypto'), fs = require('fs'); const [cmd, keyFile, rulesFile, kid = 'k1'] = process.argv.slice(2);
const rawPub = pub => pub.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
if (cmd === 'gen' && keyFile) { const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519'); fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 }); console.log(JSON.stringify({ keys: [{ kid, pub: rawPub(publicKey) }] }, null, 1)); }
else if (cmd === 'sign' && keyFile && rulesFile) { const sk = crypto.createPrivateKey(fs.readFileSync(keyFile)); const body = Buffer.from(JSON.stringify(JSON.parse(fs.readFileSync(rulesFile, 'utf8')))); console.log(JSON.stringify({ payload: body.toString('base64'), sig: crypto.sign(null, body, sk).toString('base64'), sha256: crypto.createHash('sha256').update(body).digest('hex'), kid })); }
else { console.error('usage: gen <private.pem> | sign <private.pem> <rules.json> [kid]'); process.exit(2); }
