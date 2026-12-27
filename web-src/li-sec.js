/* Security face (Phase 7). The decisions live in the Rust core (li-security, ops sec_*): classification, repair policy, Safe Mode, signed rule updates.
   This file only (1) reports events from the places that can see them, (2) performs the repairs the core allowed, (3) shows the state. The page has no op
   that switches protection off, and what a book's own scripts could do is closed one level below, by the Content-Security-Policy that platform-android.js
   puts on every book frame. Not an antivirus: it covers the application's own boundary. */
(function () {
  'use strict';
  var KEY = 'li-sec-v1', mem = [], perfMin = {}, perf = null, saveT = null, stopped = {}, performers = {}, cfg = null, keys = null, ready = null;
  function core() { return !!(window.LiCore && window.LiCore.available && window.LiCore.available() && window.LiCore.doc); }
  function call(op, req) { return window.LiCore.doc(Object.assign({ op: op }, req || {})); }
  function ar() { return (window.LANG || document.documentElement.lang || 'ar').slice(0, 2) === 'ar'; }
  function T(a, e) { return ar() ? a : e; }
  // The security state is kept by the native layer (Windows main process / Android broker), which also pins the trust keys: nothing is stored or imported from here.
  function save() { }
  function json(url) { return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  function loadCfg() {
    if (cfg) return Promise.resolve(cfg);
    return Promise.all([json('security-config.json'), json('security-keys.json')]).then(function (a) { cfg = a[0] || {}; keys = (a[1] && a[1].keys) || []; return cfg; });
  }
  // events are rate limited per type so a hostile page cannot flood the log or the bridge
  function limited(type) { var m = Math.floor(Date.now() / 60000), k = type; if (perfMin[k] && perfMin[k].m === m) { if (++perfMin[k].n > 20) return true; } else perfMin[k] = { m: m, n: 1 }; return false; }

  var Sec = window.LiSec = {
    event: function (type, o) {
      o = o || {}; if (limited(type)) return Promise.resolve(null);
      var rec = { type: type, component: o.component || '', detail: o.detail || '', target: o.target || '' };
      if (!core()) { mem.push(Object.assign({ at: Date.now() }, rec)); if (mem.length > 50) mem.shift(); return Promise.resolve(null); }
      return call('sec_event', rec).then(function (e) { save(); return e; }).catch(function () { return null; });
    },
    component: function (name, ev) {
      if (!core()) return Promise.resolve(null);
      return call('sec_component', { name: name, event: ev }).then(function (r) { if (r.stopped) stopped[name] = true; else delete stopped[name]; if (r.safeMode) Sec._safe(true); save(); return r; }).catch(function () { return null; });
    },
    isStopped: function (name) { return !!stopped[name]; },
    check: function (what, value) { return core() ? call('sec_check', { what: what, value: value }).catch(function () { return { ok: true }; }) : Promise.resolve({ ok: true }); },
    status: function () { return core() ? call('sec_status').catch(function () { return null; }) : Promise.resolve(null); },
    /* ask the core whether a repair is allowed, then let the platform perform it; performers are registered by the layer that owns the resource */
    heal: function (action, target) {
      if (!core()) return Promise.resolve({ allowed: false, reason: 'no core' });
      return call('sec_heal', { action: action, target: target || {} }).then(function (p) {
        if (!p.allowed) return p; var f = performers[action]; if (!f) return Object.assign({}, p, { performed: false });
        return Promise.resolve(f(target || {})).then(function (n) { Sec.event(action === 'clean-temp' ? 'scan-ok' : 'rules-updated', { detail: 'repair ' + action, component: 'self-heal' }); return Object.assign({}, p, { performed: true, result: n }); }, function (e) { return Object.assign({}, p, { performed: false, error: String(e && e.message || e) }); });
      }).catch(function () { return { allowed: false }; });
    },
    performer: function (action, fn) { performers[action] = fn; },
    safeMode: function (on) { return core() ? call('sec_safe', { on: !!on }).then(function (r) { Sec._safe(r.safeMode); save(); return r; }) : Promise.resolve(null); },
    _safe: function (on) { try { if (window.LiJobs) window.LiJobs.pauseQueue('index', on); } catch (e) { } },
    /* signed rule updates: nothing is downloaded unless a pinned key AND an update address are configured; nothing about the library is sent */
    // Monthly at most (idle time after launch, silent); `manual` is the dashboard's "check now". No daily contact, no periodic timer.
    updateRules: function (manual) {
      return loadCfg().then(function () {
        if (!core()) return { ok: false, reason: 'no-core' };
        if (!keys.length || !cfg.rulesUrl) return { ok: false, reason: 'disabled' };
        var LK = 'li-sec-lastcheck', last = 0; try { last = +localStorage.getItem(LK) || 0; } catch (e) { }
        if (!manual && Date.now() - last < 30 * 86400000) return { ok: false, reason: 'not-due' };
        try { localStorage.setItem(LK, String(Date.now())); } catch (e) { }
        return fetch(cfg.rulesUrl, { cache: 'no-store', credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); }).then(function (env) {
          return call('sec_rules_commit', { envelope: env }).then(function (r) { save(); return r; });
        }, function () { return { ok: false, reason: 'offline' }; });     // no connection: keep the last good rules, say nothing
      });
    },
    /* bundled files against the manifest written at build time; runs once per launch while idle, only the files that matter for the trust boundary */
    checkAppFiles: function () {
      if (!core() || !window.crypto || !crypto.subtle) return Promise.resolve(null);
      return json('app-integrity.json').then(function (m) {
        if (!m || !m.files) return null; var names = Object.keys(m.files), actual = {};
        return names.reduce(function (p, n) { return p.then(function () { return fetch(n, { cache: 'force-cache' }).then(function (r) { return r.ok ? r.arrayBuffer() : null; }).then(function (ab) { if (!ab) return; return crypto.subtle.digest('SHA-256', ab).then(function (d) { actual[n] = { size: ab.byteLength, sha256: Array.prototype.map.call(new Uint8Array(d), function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('') }; }); }).catch(function () { }); }); }, Promise.resolve())
          .then(function () { return call('st_check', { expected: m.files, actual: actual }); }).then(function (c) {
            var bad = [].concat(c.missing || [], c.truncated || [], c.mismatch || []);
            var core_ = bad.filter(function (n) { return /^(platform-android|li-core|li-jobs|li-sec|reader|dock|library)\./.test(n); });
            var evs = bad.length >= 3 && core_.length >= 3 ? [Sec.event('integrity-core-mismatch', { component: 'app-files', detail: core_.slice(0, 3).join(',') })] : bad.slice(0, 5).map(function (n) { return Sec.event('integrity-mismatch', { component: 'app-files', target: n }); });
            if (!bad.length) evs.push(Sec.event('integrity-ok', { component: 'app-files', detail: names.length + ' files' }));
            return Promise.all(evs).then(function () { return call('sec_scan_done', {}); }).then(function () { save(); return { checked: names.length, bad: bad }; });
          });
      });
    },
    start: function () {
      if (ready) return ready;
      ready = loadCfg().then(function () {
        if (!core()) return null;
        return call('sec_status').then(function (s) { if (s && s.safeMode) Sec._safe(true); (s && s.stopped || []).forEach(function (n) { stopped[n] = true; }); return s; });
      });
      var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 2500); };
      idle(function () { ready.then(function () { return Sec.checkAppFiles(); }).then(function () { return Sec.updateRules(); }).catch(function () { }); });
      return ready;
    },
    openDashboard: function () {
      var old = document.getElementById('liSecPanel'); if (old) old.remove();
      Promise.all([Sec.status(), window.LiJobs ? window.LiJobs.list() : [], window.LiJobs ? window.LiJobs.resource() : null]).then(function (a) {
        var s = a[0], jobs = a[1] || [], res = a[2], o = document.createElement('div'); o.id = 'liSecPanel';
        o.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:12px';
        var b = document.createElement('div'); b.dir = ar() ? 'rtl' : 'ltr'; b.style.cssText = 'background:var(--bg,#fff);color:var(--fg,#222);max-width:520px;width:100%;max-height:88vh;overflow:auto;border-radius:14px;padding:16px 18px;font:14px/1.6 system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.35)';
        function h(t) { var e = document.createElement('h3'); e.textContent = t; e.style.cssText = 'margin:14px 0 4px;font-size:15px'; b.appendChild(e); }
        function p(t) { var e = document.createElement('div'); e.textContent = t; e.style.cssText = 'opacity:.85'; b.appendChild(e); }
        var t0 = document.createElement('h2'); t0.textContent = T('الحماية والمهام', 'Protection and tasks'); t0.style.cssText = 'margin:0 0 6px;font-size:17px'; b.appendChild(t0);
        if (!s) { p(T('محرك الحماية غير متاح في هذه النسخة (النواة الأصلية غير محمّلة).', 'The protection engine is not available in this build (native core not loaded).')); }
        else {
          var label = { active: T('الحماية تعمل', 'Protection is active'), attention: T('هناك ما يستحق الانتباه', 'Something needs attention'), 'safe-mode': T('الوضع الآمن مفعّل', 'Safe Mode is on') }[s.protection] || s.protection; p(label);
          h(T('قواعد الحماية', 'Protection rules')); p(T('الإصدار ', 'Version ') + s.rules.version + (s.rules.signed ? T(' (موقّع)', ' (signed)') : T(' (مدمج في التطبيق)', ' (bundled)')) + (s.rules.updatedAt ? ' — ' + new Date(s.rules.updatedAt).toLocaleDateString() : ''));
          h(T('آخر فحص', 'Last check')); p(s.lastScan ? new Date(s.lastScan).toLocaleString() : T('لم يُجرَ بعد', 'not yet'));
          h(T('ملفات معزولة', 'Isolated files')); p((s.quarantined || []).length ? s.quarantined.join('، ') : T('لا يوجد', 'none'));
          if ((s.stopped || []).length) { h(T('مكوّنات متوقفة تلقائياً', 'Components stopped automatically')); p(s.stopped.join('، ')); }
          h(T('أحداث حديثة', 'Recent events')); var any = false; (s.recent || []).filter(function (e) { return e.level !== 'informational'; }).slice(0, 8).forEach(function (e) { any = true; p(new Date(e.at).toLocaleTimeString() + ' · ' + e.type + ' · ' + e.action + (e.target ? ' · ' + e.target : '')); }); if (!any) p(T('لا شيء', 'nothing'));
          if (keys && keys.length && cfg && cfg.rulesUrl) { var ub = document.createElement('button'); ub.textContent = T('تحقق من تحديث القواعد الآن', 'Check for rule update now'); ub.style.cssText = 'margin:10px 8px 0 0;padding:8px 12px'; ub.onclick = function () { ub.disabled = true; Sec.updateRules(true).then(function (r) { ub.textContent = r && r.ok ? T('تم التحديث', 'Updated') : T('لا تحديث الآن', 'No update now'); }); }; b.appendChild(ub); }
          if (s.safeMode) { var bt = document.createElement('button'); bt.textContent = T('الخروج من الوضع الآمن', 'Leave Safe Mode'); bt.style.cssText = 'margin-top:10px;padding:8px 12px'; bt.onclick = function () { Sec.safeMode(false).then(function () { o.remove(); }); }; b.appendChild(bt); }
        }
        h(T('المهام', 'Tasks')); var act = jobs.filter(function (j) { return ['queued', 'running', 'pausing', 'paused', 'cancelling'].indexOf(j.state) >= 0; });
        if (!act.length) p(T('لا توجد مهام قيد التنفيذ', 'No tasks in progress')); act.slice(0, 10).forEach(function (j) { p(j.kind + ' — ' + j.state + ' — ' + Math.round((j.progress || 0) * 100) + '%' + (j.stage ? ' — ' + j.stage : '')); });
        if (res) { h(T('الموارد', 'Resources')); p(T('ضغط الذاكرة: ', 'Memory pressure: ') + res.pressure + ' · ' + T('مهام متزامنة حتى ', 'up to ') + res.maxTotal); }
        var c = document.createElement('button'); c.textContent = T('إغلاق', 'Close'); c.style.cssText = 'margin-top:14px;padding:8px 14px'; c.onclick = function () { o.remove(); }; b.appendChild(c);
        o.onclick = function (e) { if (e.target === o) o.remove(); }; o.appendChild(b); document.body.appendChild(o);
      });
    }
  };
  /* what the book frame reports: a blocked script or handler (CSP) is an event, never an action; it is logged and rate limited */
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || !d.liBook || d.type !== 'li-csp') return; var f = document.getElementById('frame'); if (!f || e.source !== f.contentWindow) return;
    Sec.event('csp-violation', { component: 'book', detail: String(d.dir || '').slice(0, 40) + ' ' + String(d.blocked || '').slice(0, 60) });
  });
})();
