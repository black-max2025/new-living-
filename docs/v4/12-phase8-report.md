# V4 Phase 8 — Independent security audit and hardening

Evidence classes: **A** = confirmed by code and a test that ran; **B** = confirmed by code only; **C** = not verified. Nothing here was measured on a Redmi 8 or an i5-2400.

## 1. Findings (severity after the audit; "fixed" = fixed and tested in this phase)
| # | Sev. | Finding | Status |
|---|------|---------|--------|
| 1 | High (my own regression) | Phase 7 blocked `sec_export`/`sec_import` in the Windows IPC, but the page needs both to keep the security state between runs: persistence was silently broken on Windows | **fixed** — gate moved to `windows/ipc-guard.js`, only reset / rule rollback / `bg_reset` are refused; unit-tested |
| 2 | High (reporting) | The Phase 7 SBOM did not resolve `windows/package.json` (not installed locally), so it hid Bergamot (MPL-2.0) and sharp/libvips (LGPL-3.0) and wrongly said "no MPL" | **fixed** — `scripts/sbom.js` resolves every manifest, an unresolved dependency fails the check, MPL Bergamot is printed as an *approved exception*, LGPL libvips as *open decision*; `THIRD_PARTY.md` updated |
| 3 | High, decision needed | `@huggingface/transformers` pulls `sharp`, whose Windows binaries bundle libvips (**LGPL-3.0**, dynamic, unmodified) and have `npm audit` high advisories (libvips, libheif, librsvg). The app uses transformers for text translation only and never calls sharp, so the advisories are not reachable, but the LGPL binary is in the installer | **open** — see §6 |
| 4 | Medium | Rollback protection (rule-version floor) lived only in page storage: wiping it re-allowed older signed rules | **fixed** — build-time `minRulesVersion` in `security-config.json` → `sec_floor` (monotonic); tested |
| 5 | Medium | Android had no op gate at all for the core; Windows gate allowed `sec_rules_rollback` | **fixed** — same refusal list in `LiCorePlugin.kt` (Android code compiled by CI only; not run on a device) |
| 6 | Medium | A stored (legacy) book could redirect itself with `<meta http-equiv=refresh>`; the CSP does not stop navigation | **fixed** — stripped in the display copy; test shows the book still reads and no request leaves (I did not run the negative case without the fix) |
| 7 | Medium | Safe Mode / "stopped component" were advisory: only the indexing queue reacted | partly fixed — the search-core fallback is now wired (`search-core`); other components still have no consumer (documented limit) |
| 8 | Medium (limit) | Protection logic is in Rust, but the caller is the app page's JS; only the IPC/plugin gate is native. A compromise of the app page itself (not a book) is outside what Phase 7 defends | accepted limit, B |
| 9 | Low | `cargo audit`: RUSTSEC-2026-0620 in `curve25519-dalek` 4.1.3 (AVX-512 backend). Only reachable on nightly with AVX-512 runtime selection; we build on stable 1.99.1 without `target-cpu` | documented ignore in `rust/.cargo/audit.toml`; no other advisories (157 crates) |
| 10 | Low | Android Gradle dependencies (ML Kit translate, ONNX Runtime AAR, Capacitor, AndroidX) are not in the SBOM or any vulnerability scan; ML Kit is under Google's terms, not an open-source licence | **open**, C |
| 11 | Low | Models are hashed at download/install, not at every start; app-file manifest detects accidental corruption only | accepted limit |
| 12 | Low | Electron `will-navigate` covers the main frame only; a book sub-frame can navigate itself inside its sandbox (no access to the app) | accepted, B |
| 13 | Info | Android `addJavascriptInterface` objects exist in every frame including the book frame; the only barrier is the CSP (works in Chromium, A; not run in a real WebView, C) | accepted, defence = CSP + nonce |

Checked and found sound: book title/author markup is rendered inert in the library, search results and bookmark hub (A, test-p8-legacy; the converter also strips markup); search snippets and library lists escape all book-derived text (B); Electron uses `contextIsolation`, no `nodeIntegration`, preload only in the main frame (B); Phase 7 signature chain, rollback refusal, repair policy and Safe Mode bounds (A, 12+ checks).

## 2. Functions: `main` → current branch
Unchanged files since `main`: `dock.js`, `quotestudio.js`, `tts-prep.js`, `neural/*`. `reader.js` only gained the comic block. Nuqta was removed earlier by decision and is still removed (code comment and old smoke scripts only). **No original function was found lost or regressed.**

| Original function | Now | Class | Evidence |
|---|---|---|---|
| Library: add/convert books, covers, collections, categories, authors | same JS, import runs as a job; new "Add `.lilib`" | A | test-library-android, test-home-library, test-collection |
| Reader: Book Modes, themes, fonts, margins, RTL/LTR | same, now inside CSP | A | test-reader-modes |
| Text selection | same | A | test-p8-legacy |
| Highlights (all colours) create from UI, persist across reopen | same | **A (new this phase)** | test-p8-legacy: bar → colour → exact text wrapped, back after reopen |
| Notes attached to text | same | **A (new)** | test-p8-legacy: note saved, text persisted, mark on the right words |
| Edit/delete bar on an existing highlight | same | A (bar opens) / B (delete action) | test-p8-legacy |
| Copy to clipboard | same | **A (new)** | real clipboard read returned the selected text (Chromium; not Android WebView, C) |
| Quote → PNG → share | same | A | test-quote-studio |
| Guided Reading, TTS dock, voice choice, text cleaning | same | A (dock/UI with stand-in engine) | test-tts-dock |
| Word-highlight ↔ audio sync | same code (`dock.js`, `neural/nt-play.js` unchanged); CSS Highlight API present in the frame | B; timing against a real engine C | engines need ONNX/WASM or a device |
| Background audio continuity, notifications | Android/Windows services untouched | B / C | not device-tested |
| Translation (Marian/Bergamot/Hy-MT/ML Kit), model download + SHA-256 | untouched by Phase 6–8 | B | earlier phase tests; not re-run |
| OCR: Waraqa Arabic, Paddle Latin, routing, fallback | Rust/sidecar from Phase 2–3 | A in the Phase 2–3 reports; not re-run now | — |
| Search + exact position | JS adapter over Rust `li-search`, indexing is a job | A | test-ftsearch (+core), parity |
| Bookmarks, progress | same | A | test-bookmarks-hub |
| Backup / restore / `.lilib` share / converted-book export | Rust `li-storage` + jobs | A | test-storage (+core), test-original-functions |
| Sanitising of HTML books | Phase 3 Rust sanitiser | A | Phase 3 tests |
| **New in V4**: Rust core, `li-search`, `li-storage` integrity, job manager, security engine, CSP isolation | new | A | Phase 4–8 tests |

## 3. Performance and experience (this machine only)
- Scheduler cycle (submit + next + done) 0.19 ms; `sec_check` 0.02 ms; per-book cost of the CSP is one string insert; memory/CPU are sampled only when a job is dispatched, with one wake timer only while jobs are deferred; app-file hashing runs once at idle after launch; rules updates are off.
- Not measured: Redmi 8, i5-2400, real WebView, real audio/translation under load (C).

## 4. Tests run in this phase
`test-p8-legacy` (new, 12 checks), `test-security` (now 30 checks incl. floor and IPC guard), `test-jobs`, `test-library-android`, `test-reader-modes`, `test-storage`, `test-ftsearch`, `test-ftsearch-parity`, `test-original-functions`, `cargo test -p li-security`, workspace clippy `-D warnings`, `cargo audit`, `npm audit` (root: 0; Windows deps: 3 high via sharp/tar, see §1 #3).

## 5. Changed files
`web-src/{ftsearch,li-sec}.js`, `platform/platform-android.js`, `windows/{main.js,ipc-guard.js,package.json}`, `android/.../LiCorePlugin.kt`, `rust/crates/li-security/src/lib.rs` (`sec_floor`), `rust/.cargo/audit.toml`, `scripts/{sbom,prepare-www,test-security,test-p8-legacy}.js`, `.github/workflows/waraqa-ci.yml`, `THIRD_PARTY.md`, this report.

## 6. Decisions needed from the owner
1. **sharp / libvips (LGPL-3.0 + advisories) in the Windows installer.** Options: (a) keep, add the LGPL notice and source offer; (b) drop `sharp` from the package (electron-builder `files` exclusion or an npm override with a stub) — removes the licence and advisory issue but must be proven on Windows that translation still starts (transformers may import it at load). I did not change it blind.
2. Pin a public key and set `rulesUrl` to switch signed rule updates on; raise `minRulesVersion` with each ruleset released.
3. Whether to add a Gradle/Android dependency scan to CI.
4. The two stray pre-releases `waraqa-test-edfd2ae`, `waraqa-test-4f98119` (still undecided).
