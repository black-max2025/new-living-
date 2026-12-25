/* One face for the Rust core (API v1) on both platforms: Android (Capacitor plugin) and Windows (Electron IPC).
   Nothing in the app depends on it yet; without the native library every call rejects and the app behaves as before. */
(function () {
  'use strict';
  var seq = 0;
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
  window.LiCore = {
    apiVersion: 1,
    available: function () { return !!(desk() || plugin()); },
    info: function () { return call('info'); },
    ortProbe: function () { return call('ortProbe'); },
    /* Document Core (Phase 3): request object in, reply object out; text only. Rejects when the native core is missing. */
    doc: function (req) {
      var json = JSON.stringify(req);
      if (desk() && desk().doc) return desk().doc(json).then(function (s) { return JSON.parse(s); });
      var p = plugin();
      // Measured on the API 34 emulator (CI): 16 MB of text crosses the Capacitor bridge, 32 MB runs the Java heap out of memory.
      // Above ~12M characters the request is refused here, so the caller uses its JS converter instead of risking the app.
      if (p && p.docProcess && json.length > 12 * 1000 * 1000) return Promise.reject(new Error('doc-too-large'));
      if (p && p.docProcess) return p.docProcess({ json: json }).then(function (r) { return JSON.parse(r.json); });
      return Promise.reject(new Error('Rust core not available'));
    },
    activeJobs: function () { return call('activeJobs').then(function (r) { return r.count; }); },
    /* Native Waraqa (official waraqa-rs). Windows: through the main process (sidecar); Android: Kotlin plugin.
       Android has no binary channel: one lossless PNG per page travels as base64 (bounded, read at once). */
    waraqaPage: function (pngBase64) { var p = plugin(); return p ? p.waraqaPage({ png: pngBase64 }) : Promise.reject(new Error('Native Waraqa is not available here')); },
    waraqaClose: function () { var p = plugin(); return p ? p.waraqaClose({}) : Promise.resolve({ closed: true }); },
    cancel: function (id) { return call('cancel', { id: id }).then(function (r) { return r.cancelled; }); },
    /* onEvent({id, step, total, state}); resolves with "done" or "cancelled" */
    selfTest: function (opts, onEvent) {
      var id = opts.id || 'job' + Date.now() + '-' + (++seq), sub = null;
      var arg = { id: id, steps: opts.steps || 10, stepMs: opts.stepMs == null ? 20 : opts.stepMs };
      var hear = function (e) { if (e.id === id && onEvent) onEvent(e); };
      var off = function () { if (sub) { if (sub.remove) sub.remove(); else sub(); sub = null; } };
      var ready = desk() ? Promise.resolve(desk().onProgress(hear)) : plugin() ? Promise.resolve(plugin().addListener('progress', hear)) : Promise.resolve(null);
      return ready.then(function (s) { sub = s; return call('selfTest', arg); })
        .then(function (r) { off(); return r.state; }, function (e) { off(); throw e; });
    }
  };
})();
