/* Android: the only path from page JavaScript to the phone's privileged functions (speech, translation packs, file export, notifications, screenshots, printing...).
   There is no addJavascriptInterface any more: the native side registers ONE message listener (AndroidX WebKit WebMessageListener) for this app's own origin and answers
   main-frame messages only. Where the WebView cannot do that, LiNativeBridge does not exist, window.LiNative is not defined, and every feature that needs it is simply
   unavailable (fail closed - no wider fallback).
   Layers: (1) the native gate checks frame + origin + session token + strictly rising sequence number + method allowlist + argument shape + rate, (2) book frames never
   get this object: they run in an opaque origin (no allow-same-origin) and can only send the few reader requests listed in FRAME_OK, which are checked again here before
   anything reaches the native gate. Nothing in this file is a security decision on its own. */
(function () {
  'use strict';
  var B = window.LiNativeBridge;
  if (window.top !== window || !B || typeof B.postMessage !== 'function') return;
  var post = B.postMessage.bind(B), setHandler = function (f) { B.onmessage = f; };
  try { delete window.LiNativeBridge; } catch (e) {}
  try { if (window.LiNativeBridge) Object.defineProperty(window, 'LiNativeBridge', { value: undefined, configurable: false }); } catch (e) {}

  var token = null, seq = 0, queue = [], pendingHello = false, helloTimer = 0;
  var cache = { voices: '[]', ttsActive: false, trStats: '{}', sleepLeft: 0, kaStopped: false, online: true }, cacheAt = 0, expFail = false, listeners = [];
  function hello() { if (pendingHello) return; pendingHello = true; token = null; try { post(JSON.stringify({ h: 1 })); } catch (e) { pendingHello = false; } clearTimeout(helloTimer); helloTimer = setTimeout(function () { pendingHello = false; }, 4000); }
  function send(m, a, want) {
    if (!token) { queue.push([m, a, want]); if (queue.length > 200) queue.shift(); hello(); return; }
    var s = ++seq; try { post(JSON.stringify({ t: token, s: s, m: m, a: a || [] })); } catch (e) {}
  }
  function flush() { var q = queue; queue = []; q.forEach(function (x) { send(x[0], x[1], x[2]); }); }
  function refresh(force) { var n = Date.now(); if (!force && n - cacheAt < 400) return; cacheAt = n; send('snap', []); }
  setHandler(function (ev) {
    var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.hello) { token = String(m.hello); seq = 0; pendingHello = false; flush(); refresh(true); return; }
    if (m.x === 'token') { token = null; hello(); return; }   // the native side did not know this session (page reloaded elsewhere): start a new one
    if (m.snap) { var s = m.snap; if (typeof s.voices === 'string') cache.voices = s.voices; if (typeof s.trStats === 'string') cache.trStats = s.trStats; cache.ttsActive = !!s.ttsActive; cache.sleepLeft = s.sleepLeft | 0; cache.online = !!s.online; if (s.kaStopped) cache.kaStopped = true; listeners.forEach(function (f) { try { f(cache); } catch (e) {} }); return; }
    if (m.w === 0 && typeof m.s === 'number') { expFail = true; }
  });

  var N = {};
  function v(name) { N[name] = function () { send(name, [].slice.call(arguments)); }; }
  ['blockMenu', 'bars', 'init', 'speak', 'speakBatch', 'ttsCmd', 'ttsMeta', 'translate', 'cancelPending', 'trStatsReset', 'setConc', 'sleepTimer', 'packs', 'packGet', 'packDel', 'audioSession', 'keepAlive', 'screenshot', 'setOnline', 'printHtml', 'stop', 'expClose'].forEach(v);
  N.expOpen = function (n, mime) { expFail = false; send('expOpen', [n, mime]); };
  N.expWrite = function (b64) { send('expWrite', [b64]); return !expFail; };
  N.expPatch = function (pos, b64) { send('expPatch', [pos, b64]); return !expFail; };
  N.synthWav = function (id, text, voice, rate, lang) { send('synthWav', [id, text, voice, rate, lang]); return true; };
  /* state the page reads synchronously: the last value the native side reported (refreshed in the background) */
  N.voices = function () { refresh(); return cache.voices; };
  N.ttsActive = function () { refresh(); return !!cache.ttsActive; };
  N.trStats = function () { refresh(); return cache.trStats; };
  N.sleepLeft = function () { refresh(); return cache.sleepLeft | 0; };
  N.online = function () { refresh(); return !!cache.online; };
  N.kaStopped = function () { refresh(); var k = !!cache.kaStopped; cache.kaStopped = false; return k; };
  try { Object.freeze(N); } catch (e) {}
  Object.defineProperty(window, 'LiNative', { value: N, writable: false, configurable: false, enumerable: true });
  hello();

  /* ---- requests from book frames (opaque origin): a few reader functions only, checked here again ---- */
  var FRAME_OK = { init: '', speak: 's,s,s,s,n,n', speakBatch: 'j,b', ttsCmd: 's', ttsMeta: 's,s', translate: 's,s,s,s', cancelPending: 's', setConc: 'n', stop: '', setOnline: 'b', trStatsReset: '' };
  var LIM = { s: 20000, j: 262144 }, frames = function () { return ['frame', 'bgframe'].map(function (n) { return document.getElementById(n); }).filter(Boolean); };
  function argsOk(spec, a) {
    var t = spec ? spec.split(',') : []; if (!Array.isArray(a) || a.length !== t.length) return false;
    for (var i = 0; i < t.length; i++) {
      var x = a[i], k = t[i];
      if (k === 's' && !(typeof x === 'string' && x.length <= LIM.s)) return false;
      if (k === 'j' && !(typeof x === 'string' && x.length <= LIM.j)) return false;
      if (k === 'n' && !(typeof x === 'number' && isFinite(x))) return false;
      if (k === 'b' && typeof x !== 'boolean') return false;
    }
    return true;
  }
  var budget = { t: Date.now(), n: 0 };
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || d.liBook !== 1 || (d.type !== 'native' && d.type !== 'native-refresh')) return;
    var ok = frames().some(function (f) { try { return f.contentWindow === e.source; } catch (x) { return false; } }); if (!ok) return;
    var now = Date.now(); if (now - budget.t > 1000) { budget.t = now; budget.n = 0; } if (++budget.n > 120) return;   // one frame cannot flood the native side
    if (d.type === 'native-refresh') { refresh(); return; }
    if (typeof d.m !== 'string' || !Object.prototype.hasOwnProperty.call(FRAME_OK, d.m) || !argsOk(FRAME_OK[d.m], d.a)) return;
    N[d.m].apply(null, d.a);
  });
  /* the frames' copy of the synchronous state (see the frame proxy in platform-android.js) */
  listeners.push(function (c) { frames().forEach(function (f) { try { f.contentWindow.postMessage({ liNat: 1, k: 'cache', v: { voices: c.voices, trStats: c.trStats, ttsActive: c.ttsActive, online: c.online } }, '*'); } catch (e) {} }); });
  window.__liNatFramesCache = function () { return { voices: cache.voices, trStats: cache.trStats, ttsActive: cache.ttsActive, online: cache.online }; };
})();
