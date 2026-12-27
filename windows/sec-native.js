'use strict';
// Phase 8+: the trusted (main-process) side of the security engine on Windows.
// Trust keys come from the signed application files, the security state lives in a file only the main process writes, and the page can neither read nor replace either.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
function atomicWrite(f, data) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, data); try { if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak'); } catch (e) { } fs.renameSync(t, f); }
const MUTATING = new Set(['sec_event', 'sec_heal', 'sec_component', 'sec_safe', 'sec_rules_commit', 'sec_scan', 'sec_scan_done']);
function create(opts) {
  const core = opts.core, root = opts.root, dir = opts.dir, file = path.join(dir, 'state.json'); let timer = null, ready = false;
  const op = (o, r) => { try { return JSON.parse(core.documentProcess(JSON.stringify(Object.assign({ op: o }, r || {})))); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } };
  function persist() { if (timer) return; timer = setTimeout(() => { timer = null; try { const s = op('sec_export'); if (s && s.v === 1) atomicWrite(file, JSON.stringify(s)); } catch (e) { } }, 1000); if (timer.unref) timer.unref(); }
  function init() {
    const keys = (readJson(path.join(root, 'security-keys.json')) || {}).keys || [], cfg = readJson(path.join(root, 'security-config.json')) || {};
    op('sec_pin', { keys });                                   // once: from now on the page cannot supply keys
    if (cfg.minRulesVersion) op('sec_floor', { min: +cfg.minRulesVersion || 1 });
    const st = readJson(file) || readJson(file + '.bak'); if (st) op('sec_import', { state: st, keys });   // rules inside are re-verified against the pinned keys
    ready = true; return { keys: keys.length };
  }
  // Called for every request that arrives from the web view, after the sender check: marks it as page-originated (the engine's gate decides) and persists changes.
  function fromPage(json) {
    let o; try { o = JSON.parse(json); } catch (e) { return null; }
    const out = core.documentProcess('\u0001main\u0001' + json); if (MUTATING.has(o.op)) persist(); return out;   // marker: the sender check already passed (ipc-guard)
  }
  // App-file integrity of the files on the trust boundary: checked after an app update (version change) or when asked, never on a timer.
  function checkFiles(version) {
    const st = readJson(path.join(dir, 'verified.json')) || {}; if (st.version === version && !st.bad) return { skipped: true };
    const man = readJson(path.join(root, 'app-integrity.json')), bad = [];
    if (man && man.files) for (const [n, m] of Object.entries(man.files)) { try { const b = fs.readFileSync(path.join(root, n)); if (b.length !== m.size || crypto.createHash('sha256').update(b).digest('hex') !== m.sha256) bad.push(n); } catch (e) { bad.push(n); } }
    bad.forEach((n) => op('sec_event', { type: 'integrity-mismatch', component: 'app-files', detail: n }));
    op('sec_scan_done'); atomicWrite(path.join(dir, 'verified.json'), JSON.stringify({ version, bad: bad.length })); persist(); return { checked: man ? Object.keys(man.files || {}).length : 0, bad };
  }
  return { init, fromPage, checkFiles, persist, op, get ready() { return ready; } };
}
module.exports = { create };
