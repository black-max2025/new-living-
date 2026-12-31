# 19 — Aprensec operations: production key, monthly release, hosting

Status of the closing criteria (what is done in the repo, and what only the owner can do):

| # | Criterion | Status |
|---|---|---|
| 1 | Production key + public key pinned in the app | **Pending owner step.** The build workspace is temporary, so no production key was created here. Run `scripts/aprensec-key.js init` on your machine (below). Until a public key is pinned in `web-src/security-keys.json` and `rulesUrl` is set in `web-src/security-config.json`, the app shows "updates not configured" and contacts nobody. |
| 2 | Pack actually signed with the production key | **Pending** (needs 1). `aprensec/yarahub-2026-12-31/` holds the unsigned pack body; `aprensec-monthly.js` rebuilds and signs it. |
| 3 | Monthly build/sign tool | Done: `scripts/aprensec-monthly.js`. |
| 4 | In-app update that works | Done and tested (manual button, opt-in monthly check, switch-off, last success, rule count, expiry, next due, failure reasons). |
| 5 | Configurable host + full download/update test | Done against a **local test server only**. No real host exists in the project; nothing was tested over the internet. |
| 6 | No rollback / tamper / untrusted key | Done (`test-aprensec-update.js`). |
| 7 | Nothing about the user leaves the device | Test: the only request is `GET <rulesUrl>` with no query, body, cookie, referer or identifier. |
| 8 | Reading never blocked by a failed update | Done: every failure keeps the current rules; updates run when idle and are monthly at most, a failed attempt is retried after a day at the earliest. |

## 1. Create the production key (once, on your own computer)
```
node scripts/aprensec-key.js init --pin web-src/security-keys.json
```
- Writes `aprensec-prod.pem` to `~/.living-ideas/aprensec/` (owner-only permissions; refuses any folder inside this repository or any git work tree) and never prints it.
- Writes an AES-256-GCM encrypted backup (scrypt key from your passphrase, 14+ characters) next to it: copy it **offline** (USB / safe) and keep the passphrase somewhere else.
- Pins the PUBLIC key (kid + raw Ed25519 key) in `web-src/security-keys.json`; commit that file. Never commit the `.pem`, the backup or the passphrase; CI holds no key.
- Restore: `node scripts/aprensec-key.js restore <backup.json> <new.pem>`. Check which key a file is: `... pubkey <pem>`.
- Rotation: run `init` again with a new `--kid`; the new public key is added next to the old one; ship an app release containing both; sign new packs with the new key; remove the old entry in a later release.
- Revocation (key lost or leaked): remove its entry from `web-src/security-keys.json` and ship a new app release; packs signed by that key are then refused. Since trust lives in the app, revocation reaches users only through an app update, so keep the key offline and the backup encrypted.

## 2. Monthly release
```
node scripts/aprensec-monthly.js --zip yaraify-rules.zip --key ~/.living-ideas/aprensec/aprensec-prod.pem --kid <kid> --out <site-folder>
```
Inputs: `--zip` (YARAhub "download all rules" file), `--dir`, or `--fetch <https url>` (optional `YARAIFY_AUTH_KEY`; a missing key only means "use --zip"). Per-rule filter: CC0 1.0 and matching + sharing TLP WHITE (or CLEAR), no Malpedia metadata, deduplicated; only explicit SHA-256 under keys that name a sample hash become entries (never MD5/SHA-1 conversion). YARA text is archived under `archive/` for documentation and is **not executed**.
Output folder: `rules.json` (signed envelope), `manifest.json` (version, dates, counts, source, pack fingerprint, changes vs. the previous release), `provenance.json`, `archive/`, `_headers`.
- Version = previous + 1, never lower. Valid 62 days (monthly cycle + margin for late connections).
- Gates (exit 3, nothing published): fewer than 75% of the previous hashes or rules, more than half of the hashes replaced, fewer than 50 accepted rules, empty data. Review `review-needed.json`, rerun with `--approve-review` only after a person checked it; the manifest records that.
- The site folder is replaced atomically only after everything succeeded.

## 3. Hosting (the one external thing needed)
Any static HTTPS host you control, separate from the code repository and not GitHub (for example Cloudflare Pages / R2, Netlify, your own server). Put the folder from step 2 at a fixed address and set `rulesUrl` in `web-src/security-config.json` to `https://<your-host>/rules.json`. Trust comes only from the pinned Ed25519 key, so the host cannot forge a pack; it can only withhold one. Keep the publish credential (upload rights) on your machine, never in the app, the repository or CI; public read access is all the app needs. Claims that monthly updates work over the internet must wait for a test against that real address.

## 4. In the app
Settings → Security & Privacy → Rules update: current version, last successful update, SHA-256 rule count, pack validity (shown as expired when it is), next due date, last attempt with its reason, a "check now" button, a monthly switch (off by default, opt-in) and a permanent off switch. Nothing is contacted while opening, reading, listening or running OCR; an unknown file is never called malicious and a missing fingerprint never blocks opening a book.
