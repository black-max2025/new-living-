/* One face for the Rust core (API v1) on both platforms: Android (Capacitor plugin) and Windows (Electron IPC).
   Nothing in the app depends on it yet; without the native library every call rejects and the app behaves as before. */
(function () {
  'use strict';
  var seq = 0, LAST_EVENT_WAIT_MS = 3000, LIMIT = 256 * 1000, SAFE_MAX = 12 * 1000 * 1000;
  function plugin() {
    var c = window.Capacitor;
    return c && c.Plugins && c.isNativePlatform && c.isNativePlatform() ? c.Plugins.LiCore : null;
  }
  function desk() { return window.liDesk && window.liDesk.core; }
  function call(name, arg) {
    if (desk()) return desk()[name](arg);
    var p = plugin();
    if (p) return p[name](arg || {});
    return Promise.reject(new Error('Rust core not available'));
  }
  /* Android security channel (Phase 8+): window.LiSecBridge exists only when the native layer created it for this app's own origin (WebMessageListener); the native side accepts
     the main frame of that origin only. When it does not exist (old WebView) the security engine is simply unreachable here: there is no wider fallback. */
  var secWait = {}, secSeq = 0, secHooked = false;
  function secCall(req) {
    var b = window.LiSecBridge;
    if (!b || !b.postMessage) return Promise.reject(new Error('security-channel-unavailable'));
    if (!secHooked) { secHooked = true; b.onmessage = function (ev) { var m; try { m = JSON.parse(ev.data); } catch (e) { return; } var w = secWait[m.i]; if (w) { delete secWait[m.i]; clearTimeout(w.t); w.ok(m.r); } }; }
    return new Promise(function (ok, no) { var i = ++secSeq; secWait[i] = { ok: ok, t: setTimeout(function () { delete secWait[i]; no(new Error('security-timeout')); }, 8000) }; b.postMessage(JSON.stringify({ i: i, q: req })); });
  }
  window.LiCore = {
    apiVersion: 1, limit: LIMIT, safeMax: SAFE_MAX,
    available: function () { return !!(desk() || plugin()); },
    securityChannel: function () { return !!(desk() || window.LiSecBridge); },
    info: function () { return call('info'); },
    ortProbe: function () { return call('ortProbe'); },
    /* Document Core (Phase 3): request object in, reply object out; text only. Rejects when the native core is missing. */
    doc: function (req) {
      if (req && typeof req.op === 'string' && req.op.indexOf('sec_') === 0 && !desk()) return secCall(req);   // Android: security operations only through the verified native channel
      var json = JSON.stringify(req);
      if (desk() && desk().doc) return desk().doc(json).then(function (s) { return JSON.parse(s); });
      var p = plugin();
      // Capacitor bridge limits, measured on the API 34 emulator in CI (docs/v4/09-phase3-report.md, gap 6): a text request of 0.5M-8M characters took 5-22 s
      // and 16M characters ran the Java heap out of memory. Requests above LIMIT are refused here ('doc-too-large') and every caller then uses its own JS
      // converter, which keeps reading speed. The reading-mode sanitizer is the exception because refusing it would mean showing unsanitized HTML: it keeps
      // the hard memory cap only (SAFE_MAX), and its caller shows a notice instead of the raw file above that.
      var big = json.length > (req && req.op === 'html_sanitize' ? SAFE_MAX : LIMIT);
      if (p && p.docProcess && big) return Promise.reject(new Error('doc-too-large'));
      if (p && p.docProcess) return p.docProcess({ json: json }).then(function (r) { return JSON.parse(r.json); });
      return Promise.reject(new Error('Rust core not available'));
    },
    activeJobs: function () { return call('activeJobs').then(function (r) { return r.count; }); },
    /* Native Waraqa (official waraqa-rs). Windows: through the main process (sidecar); Android: Kotlin plugin.
       Android has no binary channel: one lossless PNG per page travels as base64 (bounded, read at once). */
    waraqaPage: function (pngBase64) { var p = plugin(); return p ? p.waraqaPage({ png: pngBase64 }) : Promise.reject(new Error('Native Waraqa is not available here')); },
    waraqaClose: function () { var p = plugin(); return p ? p.waraqaClose({}) : Promise.resolve({ closed: true }); },
    cancel: function (id) { return call('cancel', { id: id }).then(function (r) { return r.cancelled; }); },
    /* onEvent({id, step, total, state}); resolves with "done" or "cancelled".
       Progress events and the call's reply travel on different channels (Electron: separate IPC paths; Capacitor: listener vs call), so the reply can overtake
       events that were sent before it. The job's last event (state other than "running") is sent after all earlier ones on the same channel, so the promise waits
       for that event (bounded by a short timeout in case a platform never delivers it) before it stops listening: the caller sees every event, none is dropped. */
    selfTest: function (opts, onEvent) {
      var id = opts.id || 'job' + Date.now() + '-' + (++seq), sub = null, gotLast = null;
      var last = new Promise(function (r) { gotLast = r; });
      var arg = { id: id, steps: opts.steps || 10, stepMs: opts.stepMs == null ? 20 : opts.stepMs };
      var hear = function (e) { if (e.id !== id) return; if (onEvent) onEvent(e); if (e.state !== 'running') gotLast(); };
      var off = function () { if (sub) { if (sub.remove) sub.remove(); else sub(); sub = null; } };
      var ready = desk() ? Promise.resolve(desk().onProgress(hear)) : plugin() ? Promise.resolve(plugin().addListener('progress', hear)) : Promise.resolve(null);
      return ready.then(function (s) { sub = s; return call('selfTest', arg); })
        .then(function (r) {
          return Promise.race([last, new Promise(function (t) { setTimeout(t, LAST_EVENT_WAIT_MS); })]).then(function () { off(); return r.state; });
        }, function (e) { off(); throw e; });
    }
  };
})();
