# 18 — Aprensec threat data pipeline and build-tool vulnerabilities

Branch `feature/waraqa-arabic-ocr`. Nothing here touches neural voice, OCR, PDF, EPUB, books DB or `.lilib`.

## A. Aprensec threat database

### Honest status
**No real threat pack exists yet. Real rules counted: 0.** Reasons, all verified in this session:
- abuse.ch hosts (yaraify.abuse.ch, yaraify-api.abuse.ch) are refused by the build environment's network allow-list (HTTP 403 at the proxy).
- The YARAhub bulk download ("Download all YARA rules") and API need an abuse.ch Auth-Key, which must be the owner's.
- The app engine (Rust `li-security`) has **no YARA interpreter** and no IP/certificate matching. It matches exact SHA-256 plus magic numbers/extensions. Therefore **YARA does not work in the app** and is not claimed to. crates.io is also unreachable here, so no `yara-x` was evaluated; no heavy engine or new dependency was added.
- Engine limit: 20 000 hashes per pack. The existing builder default cap (200 000) was wrong and is now 20 000.

### Sources reviewed
| Source | Decision |
|---|---|
| YARAhub rules | Allowed **per rule** only: `yarahub_license = "CC0 1.0"` and both `yarahub_rule_matching_tlp` and `yarahub_rule_sharing_tlp` = `TLP:WHITE`. TLP:CLEAR needs the explicit `--accept-clear`. Any `malpedia_*` metadata (private Malpedia rules) excluded. Missing/other licence excluded. |
| Feodo Tracker / SSLBL | Not used as file signatures (IPs, certificate/JA3 fingerprints are not file hashes; Feodo dataset is empty since Operation Endgame). |
| MalwareBazaar, URLhaus | Not used: licence/subscription for commercial redistribution unresolved. |
| ThreatFox | abuse.ch FAQ describes CC0 data; not used, needs owner approval. |
| GPL YARA-Rules | Not used. |

### Importer: `scripts/sec-build-yarahub.js`
Offline (no network, nothing sent anywhere). Input: files the owner downloaded. Output: `pack.json`, `yara-archive.yar`, `provenance.json`.
- Per-rule filters with recorded reasons: licence, both TLPs, Malpedia, uuid validity, withdrawn, duplicate uuid, uuid conflict (both dropped), duplicate body, files with `include` refused.
- Only SHA-256 values that a CC0 rule itself declares in its metadata become pack entries (confidence `low`, verdict `suspicious`, never `confirmed`). Zero/empty-file hashes ignored.
- YARA text is archived for provenance only and marked "not executed".
- Per rule: source, licence, TLPs, collection date, expiry (default 45 days), uuid, confidence, FP-risk flags, rule hash.
- Withdrawal/expiry: each pack is a **full replacement**; `--previous provenance.json` records rules that vanished or changed licence, with their removed hashes; `--withdraw-uuids` withdraws explicitly. Refuses an empty pack and a pack over 20 000 hashes.

### Owner command (real pack, on the owner's machine)
```
# download "all YARA rules" from YARAhub with your own Auth-Key, unzip to ./yarahub
node scripts/sec-build-yarahub.js ./yarahub --out ./out --source-note "YARAhub CC0 TLP:WHITE" --bump <N> [--previous last/provenance.json]
node scripts/sec-sign-rules.js sign <PRODUCTION_KEY.pem outside the repo> ./out/pack.json
```
No production private key is in the repo, app or CI; test keys exist only in temp dirs during tests.

### Tests (`scripts/test-yarahub.js`, 32 checks, ALL OK; `test-sec-build.js` ALL OK)
All fixture data is **synthetic and labelled**; statistics from it are not real-threat statistics (19 synthetic rules: 6 accepted, 12 excluded with reasons, 1 file refused for `include`).
Real `li-doc` engine proves: no flag before a pack; pack signed by another key refused; modified pack refused; expired pack refused; older version refused (anti-rollback); signed pack installed; declared SHA-256 → `suspicious`/`known-fingerprint`; unknown hash → `no-match` (not "malicious", never blocks opening); EICAR baseline survives every pack; a file matching archived YARA text is **not** detected by it (proof the engine does not run YARA); full-replacement pack after withdrawal by uuid / by source disappearance / licence change removes the withdrawn hash.
Not done: rollback of an installed pack to a previous one beyond the anti-rollback refusal; monthly-schedule UI; merging YARAhub and Aprensec CSV hashes into one pack (a pack replaces entirely).

## B. Build-tool vulnerabilities

Evidence: `docs/v4/audit/*.json` (`npm audit --json`, before and after).

### Before (d7ded5b): windows 15 (1 critical, 11 high, 3 moderate) + root 5 (1 critical, 1 high, 3 moderate). The earlier "16" figure was inaccurate.
| Tree | Package | Range | Severity | Path | Kind / when run |
|---|---|---|---|---|---|
| windows | tar (≈40 node-tar GHSAs) | ≤8.2.0 | critical | electron-builder → app-builder-lib / node-gyp / @electron/rebuild | devDependency; packaging |
| windows | electron-builder, app-builder-lib, builder-util, builder-util-runtime, dmg-builder, electron-publish, electron-builder-squirrel-windows | ≤26.14.0 etc. | high | direct devDep | devDependency; packaging (incl. electron-updater GHSA-7g7r-gx96-252g, GHSA-p2f4-r6v6-j797 via builder-util-runtime) |
| windows | @electron/rebuild, node-gyp, make-fetch-happen, cacache | see audit json | high | via electron-builder | devDependency; packaging/native rebuild |
| windows | @electron/universal, glob, minimatch | see json | moderate | via app-builder-lib | devDependency; packaging |
| root | tar | ≤8.2.0 | critical | @capacitor/cli | devDependency; `cap sync` (CI Android) |
| root | @capacitor/cli | ≤7.4.5 | high | direct | devDependency; `cap sync` |
| root | glob, minimatch, rimraf | see json | moderate | via @capacitor/cli | devDependency; `cap sync` |

### Fixes (no `--force`, no hiding, no check removed)
- `windows/package.json`: electron-builder ^25.1.8 → ^26.18.0; overrides: `tar ^8.2.3`, `semver ^7.8.6`, `minimatch ^11.0.31` scoped to app-builder-lib / node-gyp / @electron/universal / onnxruntime-node.
- Root: `tar` override to a local compatibility wrapper (`vendor/tar-compat`, packaged as `vendor/tar-8.2.3-living-ideas-compat.tgz`) around real tar 8.2.3, because @capacitor/cli 6 calls `require("tar").default.extract` and tar 8 CJS has no `default`; rimraf 6.1.7 with glob ^15.0.20. A major @capacitor/cli upgrade (needs Node ≥22, CI uses 20) was deliberately not done.
- Compatibility verified locally: `electron-builder --win --dir --x64` completed (electron download, rebuild, archive extraction through tar 8, packaging); `npx cap sync android` completed with no git changes in `android/`.

### After
| Scan | Result |
|---|---|
| windows, full tree (dev+prod) | 0 |
| windows, shipped (`--omit=dev`) | 0 |
| root, full tree | 0 |
| root, shipped (`--omit=dev`) | 0 |
`scripts/sbom.js`: no open licence decision; only approved exceptions (Bergamot MPL-2.0, Google ML Kit terms).

### Limits
Windows installer was verified locally only by a `--dir` dry packaging with dummy native files and in CI; the installer is unsigned and the debug APK is debug-signed (not an official release). No real-device tests. This is not a claim of complete security.

## C. Real YARAhub dataset (added after the owner supplied `yaraify-rules.zip`)

Data: `aprensec/yarahub-2026-12-31/` (`pack.json` unsigned pack body, `provenance.json`, `yara-archive.yar`). Collected 2026-12-31, rules expire 2027-02-14 (45 days). **Not signed**: signing needs the owner's production key, which is not in the repo. Engine, Rust, Windows and Android code unchanged.

| Item | Count |
|---|---|
| Files / rules read | 2316 / 2328 |
| Rules accepted (CC0 1.0, TLP:WHITE both, no Malpedia metadata, deduplicated) | **1423** |
| Rules rejected | **905** = 822 other licence (CC BY 4.0 691, CC BY-NC-SA 54, CC BY-SA 37, CC BY-NC 35, CC BY-NC-ND 4, and so on) + 12 licence missing + 65 `malpedia_*` metadata + 5 duplicate body + 1 matching TLP not WHITE |
| Accepted rules that declare an explicit SHA-256 | 818 |
| Unique SHA-256 extracted and added | **901** (40 repeated declarations merged) |
| Source / licence | YARAhub (abuse.ch YARAify), CC0 1.0, TLP:WHITE/WHITE, all 901 |
| YARA rules archived (not executed) | 1423, 70 with false-positive risk flags |

Hash policy: only a 64-hex value under a key that names a sample/file hash. Skipped as not file-hash claims: `Goodware_Hash`, certificate/CA hashes, authentihash, `fingerprint` (35), `padding`, `example_file`, an unlabelled `reference`, and `dll_*`/`iso_*`/`zip_*` keys (about 56 values). No MD5 or SHA-1 was converted or guessed; the source contains 32-hex and 40-hex quoted strings, all ignored. Entries are confidence `low`, so a match gives "suspicious" and never "confirmed".

Tests (`scripts/test-aprensec-real.js`, ALL OK, real `li-doc` engine, test key only): wrong-key, modified, expired and older (anti-rollback) packs refused; the signed pack with 901 hashes installed; **901 of 901** hashes detected as suspicious, 0 confirmed; EICAR baseline still confirmed; baseline extension and magic-number checks still work; 300 unrelated hashes give no match; withdrawing one rule by uuid yields a full-replacement pack that drops only its exclusive hashes; archived YARA text is not executed.

**Effective SHA-256 entries in Aprensec once the signed pack is installed: 902** (901 YARAhub + the built-in EICAR baseline entry; baseline rules and blocked extensions/schemes stay). There was no earlier Aprensec CSV data, so nothing else was merged. 901 hashes from 818 rules is a small database: the pack holds only hashes that rule authors wrote into their metadata, and no hashes were inferred.

Next owner step: sign `pack.json` (rebuild with the next `--bump` and a fresh date shortly before release) using the production key outside the repo, then ship the envelope.
