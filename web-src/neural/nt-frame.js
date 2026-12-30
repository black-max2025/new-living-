/* Neural voice INSIDE an isolated reader frame (book frames and the PDF frame; opaque origin, no app objects).
   The models, the ONNX runtime, the downloaded packs and their IndexedDB stay in the trusted app page. This file gives the frame the same `NT` surface the
   readers were written against (NT.glue / NT.packs / NT.makeEngine / NT.player / NT.speaker / NT.exporter ...), where
     - nt-play.js, nt-glue.js and nt-export.js run here unchanged (playback, WebAudio clock, word highlight stay in the frame), and
     - everything that needs the models is one small request to the page: { liBook:1, type:'ntx', cap, rid, op, a } -> { liNat:1, k:'ntx', rid, ok, res|err }.
   The page validates every request (see NTX in platform-android.js). Nothing here receives an object from the page: only plain data and audio samples. */
(function (root) {
  'use strict';
  var D = root.__LIISO; if (!D || !D.cap || !root.__LIRP) return;          // only inside an isolated frame
  var NT = root.NT = root.NT || {}, RP = root.__LIRP, cap = D.cap, rid = 0, W = {}, EV = {};
  var S = { simd: false, langPacks: {}, defs: {}, installed: {}, names: {}, sel: {}, voices: {}, inUse: {} };

  function call(op, a, onEv) {
    return new Promise(function (ok, no) {
      var r = ++rid, t = setTimeout(function () { if (W[r]) { delete W[r]; delete EV[r]; no(new Error('timeout')); } }, op === 'install' ? 3600000 : 180000);
      W[r] = [ok, no, t]; if (onEv) EV[r] = onEv;
      try { RP.postMessage({ liBook: 1, type: 'ntx', cap: cap, rid: r, op: op, a: a || {} }, '*'); } catch (e) { clearTimeout(t); delete W[r]; delete EV[r]; no(e); }
    });
  }
  root.addEventListener('message', function (e) {
    if (e.source !== RP) return; var d = e.data; if (!d || d.liNat !== 1) return;
    if (d.k === 'ntx-ev') { var f = EV[d.rid]; if (f) { try { f(d.done, d.total, d.key); } catch (x) {} } return; }
    if (d.k !== 'ntx') return; var w = W[d.rid]; if (!w) return; delete W[d.rid]; delete EV[d.rid]; clearTimeout(w[2]);
    if (d.ok) w[0](d.res); else { var er = new Error(String(d.err && d.err.message || d.err || 'denied')); if (d.err && d.err.code) er.code = d.err.code; w[1](er); }
  });
  function take(s) { if (!s) return; ['simd', 'langPacks', 'defs', 'installed', 'names', 'sel', 'voices', 'inUse'].forEach(function (k) { if (s[k] !== undefined) S[k] = s[k]; }); }
  function sync() { return call('state').then(function (s) { take(s); return s; }); }

  // ---- the parts of NT.* that describe the installed state: answered from the last snapshot ----
  NT.simd = function () { return !!S.simd; };
  NT.langPacks = S.langPacks; Object.defineProperty(NT, 'langPacks', { configurable: true, get: function () { return S.langPacks; }, set: function () {} });
  NT.packDefs = function () { return S.defs; };
  NT.packs = {
    inUse: function (id, on) { call('inUse', { pack: String(id), on: !!on }).catch(function () {}); S.inUse[id] = on ? 1 : 0; },
    isInUse: function (id) { return !!S.inUse[id]; },
    size: function (id) { var d = S.defs[id]; return d ? d.size : 0; },
    installed: function (id) { return sync().then(function () { return !!S.installed[id]; }); },
    install: function (id, onProgress, signal) {
      var p = call('install', { id: String(id) }, onProgress), rq = rid;
      if (signal && signal.addEventListener) signal.addEventListener('abort', function () { call('abort', { rq: rq }).catch(function () {}); });
      return p.then(function () { return sync(); }).then(function () { return null; });
    },
    remove: function (id) { return call('remove', { id: String(id) }).then(function () { return sync(); }).then(function () { return null; }); }
  };

  // ---- an engine whose model lives in the page ----
  function makeEngine(pack, shared) {
    var h = null, eng = {
      sr: 24000, pack: pack,
      voiceList: function () { return (S.voices[pack] || []).slice(); },
      load: function () { return call('engine', { pack: pack, own: !shared }).then(function (r) { h = r.h; eng.sr = r.sr || 24000; return eng; }); },
      synth: function (text, o) {
        if (h === null) return Promise.reject(new Error('engine not loaded')); o = o || {};
        return call('synth', { h: h, text: String(text), voice: String(o.voice == null ? '' : o.voice), speed: +o.speed || 1, first: !!o.first }).then(function (r) { return { pcm: r.pcm, sr: r.sr, words: r.words, timing: r.timing, empty: r.empty }; });
      },
      release: function () { if (h !== null) { var x = h; h = null; call('release', { h: x }).catch(function () {}); } }
    };
    return eng;
  }
  NT.makeEngine = function (pack) { return makeEngine(String(pack), false); };

  // ---- the shared voice-choice glue (nt-glue.js, unchanged) with its storage and engine cache pointed at the page ----
  var G = NT.glue;
  if (G) {
    G.prefs = function () { return { sel: S.sel }; };
    G.getSel = function (lang) { return (S.sel || {})[lang] || ''; };
    G.setSel = function (lang, val) { S.sel = S.sel || {}; S.sel[lang] = val; call('setSel', { lang: String(lang), val: String(val) }).then(function () { return sync(); }).catch(function () {}); };
    G.refresh = function () { return sync().then(function () { G.installed = S.installed; return G.installed; }); };
    var engines = {};
    G.engine = function (pack) {
      if (!engines[pack]) { var e = makeEngine(pack, true); engines[pack] = e.load().then(function () { return e; }, function (x) { delete engines[pack]; throw x; }); }
      return engines[pack];
    };
    G.release = function (pack) { var p = engines[pack]; delete engines[pack]; if (p) p.then(function (e) { e.release(); }, function () {}); };
  }

  try { root.addEventListener('pagehide', function () { try { RP.postMessage({ liBook: 1, type: 'ntx', cap: cap, rid: ++rid, op: 'bye', a: {} }, '*'); } catch (e) {} }); } catch (e) {}

  var ready = null;
  root.liNtLoad = function () {
    if (ready) return ready;
    return (ready = sync().then(function () { if (NT.glue) NT.glue.installed = S.installed; return NT; }, function (e) { ready = null; throw e; }));
  };
  NT.__frame = true;
})(typeof window !== 'undefined' ? window : globalThis);
