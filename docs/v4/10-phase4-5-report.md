# Phase 4 (Search & Index Core) and Phase 5 (Storage & Integrity Core)

Branch `feature/waraqa-arabic-ocr` only. `main`, PR #1 and every release / pre-release untouched. All numbers below are from Chromium / CI runners with synthetic data; **no real device (Redmi 8, i5-2400) was measured**.

## Part 1 – what was verified before touching code
App code changed since `main` is small (`git diff main..HEAD`): `reader.js` gained only the comic-pager block (gated to image-only books); `dock.js`, `quotestudio.js`, `tts-prep.js`, `neural/` are byte-identical to `main`. Highlight / note / selection / quote code is therefore the original code; the question is only whether the data around it survives.

## Phase 4 – Search & Index Core
**Moved to Rust (`li-search`, `li-document/ft.rs`)**: text extraction from a book page through DIR v1 (`ft_extract`: paragraph, section, chapter id, DIR element id per paragraph), normalisation with an offset map (`ft_norm`), vocabulary (`ft_vocab`), paragraph scan, phrase / multi-word matching, snippet, highlight ranges in the *original* text and the reader quote (`ft_search`), bounded in-process cache (`ft_load`/`ft_drop`, 8M chars, LRU).
**Kept**: the `li-ft` IndexedDB store (`c`/`v`/`m`, same keys, same record shape; two optional extra fields `el`,`ch` on records written through the core), `LiFT.search/snippet/target/sync/on` and the whole library search UI. `ftsearch.js` is the compatible adapter; the old JS scan stays only as the fallback when the core is off or fails (`localStorage li-doc-ft='js'`), not as a second engine in normal use.
**Where it runs**: Windows: extraction and search in the core. Android: extraction in the core when the page fits the 256K-char bridge limit; search stays in JS by default because each bridge hop costs more than the scan (`__liFtNative=true` forces the core). This is a measured decision, not an untested claim: see timings below.
**Index structure / updates**: path `book → chapter id → DIR element id → paragraph offset → character range`; vocabulary filter per book, then paragraph scan. Incremental: add on import, update when content changes (content hash), remove on delete (gc), no duplicates (key = content hash). New `LiFT.repair()` finds damaged / orphaned records (including a book whose content record is gone) and drops only those, so the next `sync` re-indexes only the affected books. No re-hash and no re-index of unchanged books (tested).
**Languages tested** (synthetic, 6 × 4 books): Arabic (with / without tashkeel, alef / hamza / ya / ta-marbuta variants, Arabic-Indic and Western digits, mixed text), English, French, Spanish, Italian, Indonesian (accents folded for matching, original text shown). 27 queries give identical book / paragraph / chapter / position / quote / snippet window in the JS engine and the core. One deliberate difference: the core also highlights digits that match after normalisation (`٣٤` ≙ `34`), which the old regex highlighter could not.
**Position correctness**: result → book → chapter (`ch2`) → element (`e22`) → paragraph → highlight range returns the original word with its diacritics; script / nav / hidden blocks are never indexed; DIR extraction equals the DOM extractor on lists, tables, nested blocks, quotes, code, captions.
**Performance (Chromium + pipe to `li-doc`, 60 books × 1500 paragraphs; runner numbers, not a device)**: index 3.3 s; common word 44 ms (JS) vs 13 ms warm (core, first call 146 ms includes loading the records); phrase 190–230 ms (JS) vs 14–16 ms warm (core); rare word equal. Android emulation not measured for search.

## Phase 5 – Storage & Integrity Core
**`li-storage` (Rust, pure decisions, no I/O, no bytes over the bridge)**: `st_check` (expected manifest vs measured → missing / truncated / mismatch / extra; size-only when a hash was not measured), `st_plan` (which remembered hashes can be reused), `st_path` (unsafe archive names, duplicates, entry count), `st_download` (empty / incomplete / oversize / hash). 6 unit tests. WebCrypto measures SHA-256 in the renderer (files > 128 MB are checked by size only); the Windows main process keeps Node `crypto` for model and voice packs. A tiny JS fallback of the same decisions exists for when the core is switched off.
**Backup**: unchanged format (`.lilib` = ZIP, `library.json`, `books/<id>/…`) plus one additive entry `integrity.json` {size, SHA-256 per file, per-book `hash` = hash of the ORIGINAL source, role `converted|original`}. Hashes are computed once per file per session (in-session change counter); a second backup with nothing changed hashes nothing (tested).
**Restore**: same mechanism and merge rules. New: Phase 3 zip guard with wider backup limits (same ratio rule), entry-name audit (Zip Slip, absolute / drive paths, duplicates) through `li-storage`, per-book verification (manifest when present, archive CRC-32 per entry for old backups), a damaged / truncated / missing book is refused and reported while the others are restored, a failed write removes that book's partial files. Old backups (no `integrity.json`) restore exactly as before.
**Converted books**: stored form untouched (`index.html` + cover, `format:'epub'`). Verified: reload → identical bytes, nothing from temp files.
**Sharing a converted book**: the previous way saved the stored HTML as a flat `.html`; received on another device that gave `format:'html'`, no cover (bytes of the HTML were intact). A converted book is now shared as a single-book `.lilib` package (same format, same integrity manifest) holding the stored HTML, cover and metadata, **without** notes, highlights, reading position, collections or ratings. "Add" accepts `.lilib`. Never re-converted. Other formats are saved exactly as before.
**Downloads**: voice packs (pinned SHA-256, per-hop redirect check, atomic write) and local models (`.part` + SHA-256) were already verified and are unchanged; consent and automatic-download behaviour unchanged, nothing new downloads by itself. Collection books: empty / cut-off / oversize responses are now refused (Windows main process and Android / browser path), the Android temp file is removed on success and failure, final redirect host checked on the browser path. Network behaviour of these checks is covered by the decision unit tests only, not by a live download.
**Not done / limits**: Android `saveBlob` still writes the whole backup as Base64 (existing behaviour, memory risk on large libraries; not changed because it needs a native streaming write); the whole archive is still opened in memory by JSZip as before; audio > 128 MB is size-checked only.

## Tests (new)
`scripts/test-ftsearch-parity.js`, `scripts/test-ftsearch.js` (+`FT_CORE=1`), `scripts/test-storage.js` (+`ST_CORE=1`: isolated synthetic library, import → convert → restart → backup → restore (old + new) → open + search → share → receive → import → open, damaged / truncated / missing / bit-flipped / Zip Slip / zip bomb / not-a-zip, hash reuse), `scripts/test-original-functions.js`. Regression (affected files only): library-android, home-library, collection, cover-studio, bookmarks-hub, android-translate, android-audio, quote-studio, reader-modes, tts-dock — all pass locally.

## Original functions
Statuses: ✔ موجودة وتعمل · ◐ موجودة وبها خلل/فقد جزئي (ثم أُصلح) · ✖ مفقودة · — لم تكن موجودة. "Tested" = what a test actually exercised.

| Function | Original | Now | Responsible files | Evidence | Gap |
| --- | --- | --- | --- | --- | --- |
| A. Quote → PNG (selection, card, Arabic/RTL, save) | yes | ✔ | `quotestudio.js` (= main) | test-quote-studio | share sheet on a device untested |
| B. Selection and copy (Arabic, mixed, multi-paragraph) | yes | ✔ | `reader.js`, `dock.js` | test-original-functions | clipboard content not readable in headless Chromium: not verified |
| C. Highlights and notes | yes | ✔ (code = main) | `reader.js`, `platform-android.js annots` | persistence through restart, backup, restore verified (test-storage); creation through the UI not re-tested | UI creation untested here |
| D. Book modes | yes | ✔ | `dock.js` | test-reader-modes | — |
| E. Guided reading | yes | ✔ | `dock.js` | test-original-functions (start, next, previous, chapter crossing, stop) | word-sync audio untested; TTS engines untouched (test-tts-dock) |
| F1. Bookmarks, reading position | yes | ✔ | `platform-android.js`, `reader.js` | test-bookmarks-hub; position persisted across restart / restore (test-storage) | — |
| F2. Search and navigation | yes | ✔ | `ftsearch.js`, `li-search` | parity + ftsearch tests | UI jump to position on a device untested |
| F3. Translation | yes | ✔ | unchanged | test-android-translate | — |
| F4. Chapters / TOC / covers / metadata | yes | ✔ | `convert.js`, cover studio | test-storage (chapters, links, footnote, cover, author survive), test-cover-studio | — |
| F5. Book sharing | yes | ◐ → fixed (converted books lost `format` and cover when shared) | `platform-android.js exportBook/importPackage` | test-storage round trip | other devices' share sheet untested |
| F6. Backup / restore | yes | ✔ (hardened) | `platform-android.js` | test-storage (old + new, damage cases) | Base64 write on Android kept |
| F7. Collections, audio import | yes | ✔ | unchanged | test-collection, test-android-audio | — |

No function was found missing.
