/* Page reader inside the page (Android): ONNX Runtime Web (WebAssembly), no server and no Python.
   Arabic is read by Waraqa (web-src/waraqa/, shipped inside the app, nothing to download).
   PaddleOCR (PP-OCRv6 small for Latin scripts + PP-OCRv5 mobile for the Arabic fallback, about 44 MB) is downloaded only when a page needs it.
   window.liPP = { arabicReady(), start(), have(), prep(onProgress), page(canvas, lang, {ask, onProg}) -> Promise<markdown>, stop() }   */
(function () {
  var HF = 'https://huggingface.co/PaddlePaddle/', VER = 'li-pp-v1';
  var F = {
    det6: ['PP-OCRv6_small_det_onnx', 9880512], rec6: ['PP-OCRv6_small_rec_onnx', 21159378],
    det5: ['PP-OCRv5_mobile_det_onnx', 4826518], recar: ['arabic_PP-OCRv5_mobile_rec_onnx', 7998947]
  };
  var Y = { det6: 'PP-OCRv6_small_det_onnx', rec6: 'PP-OCRv6_small_rec_onnx', det5: 'PP-OCRv5_mobile_det_onnx', recar: 'arabic_PP-OCRv5_mobile_rec_onnx' };
  var SPEC_OLD = { autoDet: 'latin' /* auto mode finds the lines once, with the Latin-pack detector (CI: small and degraded Arabic text is found far better than with the Arabic-pack one) */, pipelines: { latin: { det: 'det6', detYml: 'det6', rec: 'rec6', recYml: 'rec6' }, arabic: { det: 'det5', detYml: 'det5', rec: 'recar', recYml: 'recar', reverse: true } } };
  // Arabic recognizer that ships inside the app (medyas/arabic_PP-OCRv6_small_rec as ONNX, Apache-2.0): a local file, no download, works offline. If it cannot be read, loaded or run, the older
  // v5 Arabic recognizer (downloaded with the bundle) is used instead (pp-core: spec.fallback).
  var LOCAL = { recmed: 'ocr-models/medyas-ar-rec' }, LOCAL_BYTES = 12466872, LOCAL_SHA = '0e8c13a49b73e8dfa268546b280ea82fc0fb1b382b32e8a10e6dfa04effc6def'; // size and SHA-256 of the shipped file (ocr-models/NOTICE.txt)
  var SPEC_NEW = { autoDet: SPEC_OLD.autoDet, pipelines: { latin: SPEC_OLD.pipelines.latin, arabic: { det: 'det5', detYml: 'det5', rec: 'recmed', recYml: 'recmed', reverse: true } }, fallback: SPEC_OLD };
  var forceOld = false; // tests only
  function curSpec() { return !forceOld && buffers.recmed && confs.recmed ? SPEC_NEW : SPEC_OLD; }
  function loadLocal() {
    var get = function (ext, text) { return fetch(new URL(LOCAL.recmed + ext, document.baseURI).href).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return text ? r.text() : r.arrayBuffer(); }); };
    return Promise.all([get('.onnx'), get('.yml', true)]).then(function (r) {
      if (!r[0] || r[0].byteLength !== LOCAL_BYTES) throw new Error('model file has the wrong size');
      return crypto.subtle.digest('SHA-256', r[0]).then(function (h) { var hex = Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); if (hex !== LOCAL_SHA) throw new Error('model file is damaged (hash differs)'); return r; });
    }).then(function (r) {
      confs.recmed = parseYml(r[1]); if (!confs.recmed.PostProcess.character_dict || confs.recmed.PostProcess.character_dict.length < 100) throw new Error('character list missing');
      buffers.recmed = r[0];
    }).catch(function (e) { delete buffers.recmed; delete confs.recmed; try { console.warn('OCR: the built-in Arabic recognizer is not available, using the older one: ' + e); } catch (x) {} });
  }
  var ort = null, core = null, reader = null, paddleIn = false, job = null /* options of the page being read: { ask(), onProg(pc) } */, sessions = {}, confs = {}, charsC = {}, buffers = {}, chain = Promise.resolve();
  // ---- Waraqa (official waraqa-rs v1 pipeline ported to JS; web-src/waraqa/): reads Arabic from line detection to the final text.
  // It runs in a module worker (page preprocessing is heavy JS: the page must not freeze). If the WebView cannot start a module worker it runs in the page instead.
  // If Waraqa fails for any reason, pp-core reads the page with the Paddle Arabic reader and the 'li-ocr-notice' event tells the person.
  var wqW = null, wqSeq = 0, wqWait = {}, wqNoWorker = false, wqMain = null;
  function wqStart() {
    var w = new Worker(new URL('waraqa/waraqa-worker.mjs', document.baseURI).href, { type: 'module' });
    w.onmessage = function (e) { var m = e.data, f = wqWait[m.id]; if (!f) return; delete wqWait[m.id]; if (m.ok) f.ok(m.result); else f.no(new Error(m.error)); };
    w.onerror = function () { var e = new Error('worker'); e.workerDead = true; try { w.terminate(); } catch (x) {} if (wqW === w) wqW = null; Object.keys(wqWait).forEach(function (k) { var f = wqWait[k]; delete wqWait[k]; f.no(e); }); };
    return w;
  }
  function wqViaWorker(img) {
    return new Promise(function (ok, no) {
      try { if (!wqW) wqW = wqStart(); } catch (x) { var e = new Error('worker'); e.workerDead = true; return no(e); }
      var id = ++wqSeq; wqWait[id] = { ok: ok, no: no }; wqW.postMessage({ id: id, op: 'page', img: img });
    });
  }
  function wqViaMain(img) {
    if (!wqMain) wqMain = import(new URL('waraqa/waraqa-engine.mjs', document.baseURI).href).then(function (M) {
      return M.makeWaraqaEngine({
        Tensor: ort.Tensor,
        createSession: function (b) { return ort.InferenceSession.create(b, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); },
        loadBytes: function (n) { return fetch(new URL('waraqa/models/' + n, document.baseURI).href).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); }); },
        sha256: function (b) { return crypto.subtle.digest('SHA-256', b).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
      });
    });
    return wqMain.then(function (eng) { return eng.page(img); });
  }
  // Native Waraqa (official waraqa-rs through the Kotlin plugin, ONNX Runtime 1.31 native). The JavaScript reader below stays as the temporary rollback path:
  // any native problem is remembered for this session and the page is read by the JavaScript engine. Switch back by hand: localStorage['li-waraqa-impl'] = 'js'.
  var nativeBad = false;
  function nativeOn() {
    try { if (localStorage.getItem('li-waraqa-impl') === 'js') return false; } catch (x) {}
    var c = window.Capacitor;
    return !nativeBad && !!window.LiCore && !!c && c.isNativePlatform && c.isNativePlatform();
  }
  function pagePng(img) { // lossless PNG of the page, as base64
    var cv = document.createElement('canvas'); cv.width = img.w; cv.height = img.h;
    var ctx = cv.getContext('2d'), id = ctx.createImageData(img.w, img.h), d = id.data;
    if (img.gray) { var g = img.gray; for (var i = 0, j = 0; i < g.length; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = g[i]; d[j + 3] = 255; } } else d.set(img.data);
    ctx.putImageData(id, 0, 0);
    return new Promise(function (ok, no) { cv.toBlob(function (b) { if (!b) return no(new Error('png')); var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1]); }; r.onerror = function () { no(new Error('png')); }; r.readAsDataURL(b); }, 'image/png'); });
  }
  function waraqaNative(img) {
    return pagePng(img).then(function (b64) { return window.LiCore.waraqaPage(b64); }).then(function (r) { r.impl = 'native'; return r; });
  }
  function waraqaPage(img) {
    if (nativeOn()) return waraqaNative(img).catch(function (e) { nativeBad = true; try { console.warn('OCR: native Waraqa failed, using the JavaScript reader: ' + ((e && e.message) || e)); } catch (x) {} return waraqaJs(img); });
    return waraqaJs(img);
  }
  function waraqaJs(img) {
    if (wqNoWorker) return wqViaMain(img).then(function (r) { r.impl = 'js'; return r; });
    return wqViaWorker(img).catch(function (e) { if (e && e.workerDead) { wqNoWorker = true; return wqViaMain(img); } throw e; }).then(function (r) { r.impl = 'js'; return r; });
  }
  function waraqaRelease() {
    if (wqW) { try { wqW.postMessage({ id: 0, op: 'release' }); } catch (x) {} }
    if (window.LiCore && window.LiCore.waraqaClose && !nativeBad) { try { window.LiCore.waraqaClose().catch(function () {}); } catch (x) {} }
    var m = wqMain; wqMain = null; if (m) m.then(function (eng) { return eng.release(); }).catch(function () {});
  }
  function url(k, f) { return HF + F[k][0] + '/resolve/main/' + f; }
  function cache() { return (window.caches && caches.open) ? caches.open(VER) : Promise.reject(new Error('no-cache')); }
  // minimal reader of the parts of a PaddleOCR inference.yml that the reader needs (settings and the character list)
  function parseYml(t) {
    var out = { PostProcess: {} }, lines = String(t).replace(/\r/g, '').split('\n'), inPP = false, inDict = false, P = out.PostProcess;
    var unq = function (v) {
      v = v.trim();
      if (v[0] === "'" && v[v.length - 1] === "'" && v.length >= 2) return v.slice(1, -1).replace(/''/g, "'");
      if (v[0] === '"' && v[v.length - 1] === '"' && v.length >= 2) { try { return JSON.parse(v); } catch (e) { return v.slice(1, -1); } }
      return v;
    };
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i]; if (!l.trim()) continue;
      if (/^\S/.test(l)) { inPP = /^PostProcess\s*:/.test(l); inDict = false; continue; }
      if (!inPP) continue;
      var m = /^\s+([A-Za-z_]+)\s*:\s*(.*)$/.exec(l);
      if (m && !/^\s*-/.test(l)) {
        inDict = m[1] === 'character_dict'; if (inDict) { P.character_dict = []; continue; }
        var v = m[2].trim(); if (v !== '' && !isNaN(Number(v))) P[m[1]] = Number(v); else if (v !== '') P[m[1]] = unq(v);
        continue;
      }
      if (inDict) { var d = /^[ \t]*- ?(.*)$/.exec(l); if (d) P.character_dict.push(d[1].length && !d[1].trim() ? d[1] : unq(d[1])); }
    }
    return out;
  }
  function fetchTo(k, f, bytes, onP) {
    return cache().then(function (c) {
      var u = url(k, f);
      return c.match(u).then(function (hit) {
        if (hit) return hit.arrayBuffer();
        return fetch(u).then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          var total = Number(r.headers.get('content-length')) || bytes, got = 0, parts = [], rd = r.body && r.body.getReader ? r.body.getReader() : null;
          if (!rd) return r.arrayBuffer();
          var pump = function () { return rd.read().then(function (x) { if (x.done) return; parts.push(x.value); got += x.value.length; if (onP) onP(got, total); return pump(); }); };
          return pump().then(function () {
            var buf = new Uint8Array(got), o = 0; parts.forEach(function (p) { buf.set(p, o); o += p.length; });
            if (bytes && buf.length !== bytes) throw new Error('size ' + buf.length + ' != ' + bytes);
            return c.put(u, new Response(buf.buffer.slice(0), { headers: { 'content-length': String(buf.length) } })).then(function () { return buf.buffer; });
          });
        });
      });
    });
  }
  function have() {
    return cache().then(function (c) {
      return Promise.all(Object.keys(F).reduce(function (a, k) { return a.concat([c.match(url(k, 'inference.onnx')), c.match(url(k, 'inference.yml'))]); }, [])).then(function (r) { return r.every(Boolean); });
    }).catch(function () { return false; });
  }
  // Paddle (Latin scripts + Arabic fallback): downloads what is missing, then keeps the files in memory
  function loadPaddle(onP) {
    var keys = Object.keys(F), total = keys.reduce(function (s, k) { return s + F[k][1]; }, 0), done = 0;
    var next = function (i) {
      if (i >= keys.length) return Promise.resolve();
      var k = keys[i], base = done;
      if (buffers[k] && confs[k]) { done += F[k][1]; return next(i + 1); }
      return fetchTo(k, 'inference.yml', 0).then(function (t) { confs[k] = parseYml(new TextDecoder().decode(t)); })
        .then(function () { return fetchTo(k, 'inference.onnx', F[k][1], function (g) { if (onP) onP(Math.min(99, Math.round((base + g) / total * 100))); }); })
        .then(function (b) { buffers[k] = b; done += F[k][1]; return next(i + 1); });
    };
    return next(0).then(function () { return buffers.recmed ? null : loadLocal(); }).then(function () { paddleIn = true; });
  }
  function prep(onP) { return loadPaddle(onP).then(function () { return init(); }); }
  // Called by the reader only when a page really needs Paddle. Nothing is downloaded without a yes from the person.
  function needPaddle() {
    var spec = function () { return optX ? Object.assign({}, curSpec(), optX) : curSpec(); };
    if (paddleIn) return Promise.resolve(spec());
    var o = job || {}, no = function () { var e = new Error('PADDLE_MISSING: the Latin / backup reading model is not downloaded'); e.noPaddle = true; throw e; };
    return have().then(function (h) {
      if (h) return loadPaddle();
      return Promise.resolve(o.ask ? o.ask() : false).then(function (yes) { if (!yes) no(); return loadPaddle(o.onProg); });
    }).then(spec);
  }
  // Waraqa ships inside the app: it is ready whatever the state of the Paddle download
  function arabicReady() {
    if (!window.WebAssembly) return Promise.resolve(false);
    return fetch(new URL('waraqa/waraqa-engine.mjs', document.baseURI).href).then(function (r) { return r.ok; }).catch(function () { return false; });
  }
  function loadScript(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('script ' + src)); }; document.head.appendChild(s); }); }
  function init() {
    if (reader) return Promise.resolve();
    var base = (window.__ppBase || 'ort/');
    return (window.ort ? Promise.resolve() : loadScript(base + 'ort.wasm.min.js')).then(function () {
      ort = window.ort; ort.env.wasm.wasmPaths = new URL(base, document.baseURI).href; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = true; /* inference in a worker: the page never freezes */
      return import(new URL('pp-core.mjs', document.baseURI).href);
    }).then(function (m) {
      core = m;
        reader = core.makeReader({
          Tensor: ort.Tensor,
          session: function (k) { return sessions[k] || (sessions[k] = ort.InferenceSession.create(buffers[k], { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }).catch(function (e) { if (!ort.env.wasm.proxy) throw e; ort.env.wasm.proxy = false; return ort.InferenceSession.create(buffers[k], { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); })); },
          chars: function (k) { return charsC[k] || (charsC[k] = core.charsOf(confs[k])); },
          conf: function (k) { return confs[k].PostProcess || {}; },
          waraqa: { page: waraqaPage },
          paddle: needPaddle,
          notice: function (n) { try { window.dispatchEvent(new CustomEvent('li-ocr-notice', { detail: n })); } catch (x) {} }
        });
    });
  }
  var optX = null, last = null; // measuring only (scripts/test-pp-web.js): extra reader settings and the numbers of the last page
  // The picture for the reader: the page clean-up leaves a grey page as one byte per pixel (cv.__gray): no full-size RGBA copy is made for it.
  function image(cv) {
    if (cv.__gray && cv.__gray.length === cv.width * cv.height) return { w: cv.width, h: cv.height, gray: cv.__gray };
    var d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height); return { w: cv.width, h: cv.height, data: d.data };
  }
  // canvas (any size) -> markdown text, pages one after the other
  function page(cv, lang, o) {
    var run = function () {
      return init().then(function () {
        job = o || null;
        return reader(image(cv), lang || 'auto', optX ? Object.assign({}, curSpec(), optX) : curSpec());
      }).then(function (r) { last = { engine: r.engine === 'waraqa' ? 'Waraqa' : 'PaddleOCR', impl: r.engine === 'waraqa' ? (r.impl || 'js') : '', paddleSkipped: !!r.paddleSkipped, waraqaFailed: r.waraqaFailed || '', ms: r.ms, dets: r.dets, recLines: r.recLines, recovered: r.recovered, lines: r.lines, script: r.script, w: r.w, h: r.h }; return r.md; });
    };
    var p = chain.then(run, run); chain = p.catch(function () {}); return p;
  }
  // the same, but the lines with their boxes: {w, h, rows:[{t, b:[x0,y0,x1,y1]}]}
  function lines(cv, lang, o) {
    var run = function () {
      return init().then(function () {
        job = o || null;
        return reader(image(cv), lang || 'auto', optX ? Object.assign({}, curSpec(), optX) : curSpec());
      }).then(function (r) { return { w: r.w, h: r.h, rows: r.rows || [], script: r.script }; });
    };
    var p = chain.then(run, run); chain = p.catch(function () {}); return p;
  }
  // Stop queues behind any page being processed (never tears down a session mid-inference), then releases every ONNX session.
  var stopCount = 0;
  function stop() {
    var run = function () {
      var ss = sessions; sessions = {}; reader = null; buffers = {}; paddleIn = false; job = null; stopCount++;
      waraqaRelease();
      return Promise.all(Object.keys(ss).map(function (k) {
        return Promise.resolve(ss[k]).then(function (se) { return se && se.release ? se.release() : null; }).catch(function (e) { try { console.warn('ONNX release ' + k + ': ' + e); } catch (x) {} });
      }));
    };
    var p = chain.then(run, run); chain = p.catch(function () {}); return p;
  }
  window.liPP = { _force: function (v) { forceOld = !!v; }, _isNew: function () { return curSpec() === SPEC_NEW; }, _break: function () { if (buffers.recmed) buffers.recmed = buffers.recmed.slice(0, 100000); delete sessions.recmed; }, have: have, prep: prep, start: init, arabicReady: arabicReady, page: page, lines: lines, stop: stop, _stats: function () { return { sessions: Object.keys(sessions).length, stops: stopCount, buffers: Object.keys(buffers).length }; }, parseYml: parseYml, _F: F, _Y: Y, _set: function (o) { optX = o; }, _last: function () { return last; } };
})();
