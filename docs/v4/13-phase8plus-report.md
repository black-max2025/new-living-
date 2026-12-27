# Phase 8+ — Security boundary, protection engines, user data, integrity (report)

Branch `feature/waraqa-arabic-ocr`, base commit `75f0979`. `main` and PR #1 untouched; no release created or modified.
Classes: **A** = code + real test, **B** = code only, **C** = unverified, **D** = known unresolved issue.
Nothing here was run on a real device. Android Kotlin/Gradle changes compile only in CI.

## 1. Security status before / after

| Area | Before (75f0979) | After | Class |
|---|---|---|---|
| Security ops from page | any caller of the plugin channel | Rust `gate()`: page-tagged calls limited to `PAGE_OK`; reset/pin/export/import/rollback/floor refused even from main; 240 `sec_*`/min | A (Rust + Node tests) |
| Key trust | keys could be supplied by request | keys pinned once natively (`sec_pin`); request keys honoured only under tests; page cannot replace | A |
| Rules expiry | none | `expires` enforced (`expired`) | A |
| Kill switches `li-sec-zip` / `li-sec-html` | localStorage could disable ZIP guard / HTML sanitising | removed; no switch exists in production code | A (test) |
| Archive content | ZIP guard only (size/ratio/slip) | + bounded `sec_scan` at EPUB import (MZ/ELF/Mach-O/DEX/class/macro/blocked ext.), refuses and logs `archive-rejected` | A (EPUB with MZ `.bin` refused, library unchanged) |
| Windows | IPC guard | + `sec-native.js`: main-process marker tagging, keys/floor pinned from app files, state persisted natively (atomic + .bak), app-file hash manifest verified once per version | A (Node tests with stand-in core) |
| Android | security state in JS | `LiSecurityBroker.kt`: `WebViewCompat.addWebMessageListener` (origin set = app origin, main-frame + `sourceOrigin` check, ≤64 KB, no fallback bridge), state persisted natively, plugin tags other calls as `page` | B (CI compile only; JS protocol A via harness) |

## 2. Function matrix (main → branch → V4)
Re-used from `12-phase8-report.md` (all original functions present, none D). Regression re-run after this phase, all pass: `test-p8-legacy` (highlight, note, real-clipboard copy, persistence, meta-refresh), `test-jobs`, `test-library-android`, `test-reader-modes`, `test-storage` (+`ST_CORE=1`), `test-ftsearch` (+`FT_CORE=1`), `test-original-functions`, `test-security`; Rust `li-background`, `li-security`, `li-document` tests and workspace clippy `-D warnings`. These are class **A** for library/open/save/convert/reading modes/search/highlights/notes/clipboard/jobs/security dashboard.
Still **C**: word-highlight timing with the real TTS engine, background audio/resume, ML Kit and Bergamot translation, real WebView CSP behaviour, OCR on device, quote→PNG→share on device, native share sheets.
No function was found missing (D) in this phase.

## 3. Android native boundary
- `LiSecurityBroker.kt`: verify/permission side in Kotlin; policy decisions stay in Rust (`li-security`). JS cannot supply trust keys, cannot change state, cannot call blocked ops. Unknown ops are refused in Rust.
- Old WebView without `WEB_MESSAGE_LISTENER`: `install` returns false and **no wide bridge is installed**; the security engine is then unreachable from JS (degraded: CSP and import-time checks stay in effect, JS-side scan is skipped). The dashboard does not yet show this state (open item).
- Inventory of `addJavascriptInterface` (`LiNative`, 32 methods) and Capacitor bridge: both are injected into **all frames including the book frame**.
- **Book isolation: decision needed (D, not implemented).** Today: same-origin srcdoc iframe + strict CSP (nonce scripts, `connect-src none`, no frames, no forms) + native channel gating. Frame code uses `parent.LiNative`, `parent.localStorage`, `parent.T`, `parent.liTtsPrep`, `parent.liNtLoad` (live neural-TTS object) and 32 synchronous `LiNative` reads. A real opaque-origin or separate-WebView isolation needs: RPC layer replacing sync reads, moving the neural engine behind messages, storage proxy. This risks selection, quote PNG, TTS word-sync, so it is **not done**. Staged option: (1) typed async RPC for reader↔host, (2) `sandbox` without `allow-same-origin` + origin-checked `postMessage`, (3) remove `LiNative` from the book context by serving the book in a second WebView without the interface. Each stage needs device tests.

## 4. Windows
Verified in code/tests: IPC guard (top-frame sender, `app:`/`file:` URL, blocklist, size cap), main-process marker so a frame cannot forge `main`, protected ops not reachable from renderer. `contextIsolation`/`sandbox` settings were audited in Phase 8 (`12-phase8-report.md`). Book frame on Windows has the same same-origin+CSP limitation as §3 (the book frame cannot reach Node, but can reach `parent.liDesk`).

## 5. Protection engines
- **YARA-X 1.25.0** (BSD-3): builds on host, but 191 crates even without default features (wasmtime/cranelift), 24.7 MB test binary, 5m40s compile; Android API 24 unproven. **Not integrated.** Alternative implemented: in-house bounded scanner `sec_scan` (≤2000 entries, ≤2048 head bytes each, no continuous scanning).
- **tough 0.24.1** (MIT/Apache): 130 crates (aws-lc-sys C crypto, rustls, tokio), no advisories, heavy for verify-only; Android API 24 / Rust 1.99.1 CI build unproven. **Not integrated.** Alternative: existing Ed25519 envelope + pinned key + version floor + expiry + rollback; threshold signatures/TUF metadata roles are **not** implemented.
- No ClamAV, no GPL/AGPL code added.

## 6. Rules and updates
Rules are built in (official Living Ideas rule pack; no third-party rules copied, so no rule licence issue). Update policy: at most one silent check per 30 days (`li-sec-lastcheck`), only when online/idle, plus a manual button; offline uses last good rules. Rules are data only (patterns/blocked ext/schemes/hosts; may tighten); signature + fingerprint + monotonic version + expiry + atomic apply + rollback + last-good retained. No native code is ever downloaded. **Owner action needed**: generate the signing key (`scripts/sec-sign-rules.js gen`), keep the private key offline, put the public key in `security-keys.json`, set `rulesUrl`. Until then, updates are disabled (built-in rules only). GitHub hosting alone is not trusted; the signature is.

## 7. User data protection (assessment only — nothing changed)
Currently **nothing is encrypted**: originals, converted books, IndexedDB (`livingideas-library`, notes/highlights/positions/settings), `.lilib` backups, model files and temp files are plain local files protected only by OS app sandboxing (Android) or user profile permissions (Windows). Security engine state (Windows `userData/li-sec`, Android `filesDir/li-sec`) is plain JSON; integrity relies on re-verification of signed rules, not secrecy.
Options: AES-256-GCM with Android Keystore / Windows DPAPI-wrapped key for app-private state; password-derived key (scrypt/Argon2 + AES-GCM) for optional `.lilib` backup export. Risks: key loss = data loss, migration of existing IndexedDB/books, `.lilib` compatibility, restore tests. **Per the brief, no encryption or format change was implemented; it requires your decision** and a migration + restore-test plan (suggested first step: opt-in encrypted backup only, old `.lilib` import unchanged).

## 8. Integrity / self-healing
Kept existing engine. Added: Windows app-file hash manifest verified once per app version (`integrity-mismatch` event, `verified.json`); archive scan refusing unsafe imports; rules rollback/last-good already present. Not done (C/B): model file re-verification after download (hashed at download/install only), Safe Mode UI state for a component that cannot start, Android app-file verification. No automatic repair deletes user data.

## 9. Performance / UX
Archive scan runs only at import, on ≤200 unexpected-extension entries, ≤2 KB each; rule check monthly, silent; no polling or periodic scanning. Not measured on devices; no Redmi 8 / i5-2400 claims. Server-side CPU/RAM numbers exist only for the YARA-X/tough build evaluation.

## 10. Dependencies / licences
`node scripts/sbom.js` now also lists Android direct Gradle coordinates (androidx.webkit 1.9.0, appcompat, ML Kit translate 17.0.3, onnxruntime-android 1.31.1, Capacitor) — **transitive Gradle tree not resolved and no Android vuln scan was run** (OSV API blocked by the proxy). `cargo audit`: clean except RUSTSEC-2026-0620 (curve25519-dalek AVX-512, unreachable on stable; ignored with reason). `npm audit` root: 0. Open licence items: **sharp/libvips LGPL-3.0 (Windows)** — decision needed (keep with notice vs remove); ML Kit translate is under Google SDK terms (not OSS; existing component, terms not reviewed); Bergamot MPL-2.0 approved earlier. sharp also has npm-audit highs via `@huggingface/transformers`, unreachable (text only).

## 11. Test evidence
`scripts/test-security.js` (ALL OK): gate/marker, page forging, pin once, export/import/reset/rollback/floor refusal, rate limit, scan flags ELF, Windows `sec-native` (pin, floor, state persistence restore, integrity once per version + mismatch event), IPC guard, `li-core.js` `LiSecBridge` protocol, EPUB with MZ file refused. Rust: li-security 12, li-document 15, workspace clippy clean. UI/regression suites listed in §2.
Not tested: forged Origin and subframe messages against a real Android WebView, API 24 vs 34 behaviour, real-device Windows renderer bypass attempts, malicious-sample YARA tests (engine not integrated), download interrupted mid-way for rules (atomic apply covered by unit logic only), model fingerprint change after download. All **C**.

## 12. Remaining risks
Book frame can reach `LiNative`/Capacitor on Android (CSP only barrier); security channel absent on old WebViews; user data unencrypted; no Android dependency scan; LGPL sharp; rule-update signing key not yet created; monthly update path untested against a real endpoint.

## 13. Commits / CI
- `204e226` Phase 8+ implementation: CI verify success, android build (Kotlin compiled) success, but two tests failed: Windows packaged-app smoke (progress events lost: the subscription is removed when the 15 ms job resolves, a pre-existing timing race) and the API 34 Capacitor transport test (`window.LiCore` undefined at warm-up; cause not established, page reload during start-up suspected, not proven).
- `6e4791d` test-only fixes (smoke job steps spaced 40 ms; transport test waits for LiCore): Branch CI **success** (verify, android incl. API 24 and API 34 emulators, windows). The Android transport failure was not reproduced afterwards, so its root cause remains unexplained (class C).
- Not published as release; `main`, PR #1 and earlier releases untouched.
