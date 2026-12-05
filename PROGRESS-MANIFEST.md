# Living Ideas — progress manifest (Final Completion: Parts A, B, C)

Updated after each milestone. Remote: aviiros/new-living- `main`. Legacy repo is never pushed.

## Part A — audiobook background playback: DONE in code (commit 19c0b77)
- Done: duplicate Windows player entry removed; next/previous media actions (Android MediaSession); Windows keeps playing when the window is closed (hide to tray, tray Play/Pause); powerSaveBlocker while audio plays; queue next/prev handled in the library.
- Not done / not verified: no real Android device or packaged Windows app was available — background playback, lock-screen controls and Bluetooth buttons are NOT verified on a device. Native Media3 was not adopted (audiobooks live in IndexedDB; duplicating them for ExoPlayer was judged riskier). Audio focus handling left as in the existing code.

## Part B — Living Ideas Collection (100 classics)
- Source of truth: `web-src/catalog/classics-100.json`, verbatim from the supplied file (not edited). 100 records; 44 direct URLs, 56 official download pages only. `download_verified` is false for all records: downloads were NOT tested.
- Integrated: offline catalog view (`#clsv`), featured picks, search, filters (region, edition language, subject, period, download type), generated covers, details with rights/source, direct download with progress into the existing library (`api.fetchCatalog`, host allowlist; Windows IPC `cat:fetch`), page-only records open the official page. No auto-download.
- Tests run (Chromium, stubbed network): scripts/test-collection.js.

## Remaining
- Push, CI result, APK build (build-apk.yml), Windows Setup + Portable candidate build from the same final commit, final report.

## Builds
- Android APK: not built yet for the final commit.
- Windows Setup/Portable: not built yet for the final commit.
