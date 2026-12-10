/* Living Ideas — neural voice core: model packs (definition, download with consent, SHA-256, IndexedDB storage), helpers.
   Everything downloaded is verified against nt-manifest.js (pinned revision + SHA-256). Works offline once installed. */
(function (root) {
  var NT = root.NT = root.NT || {};
  var M = function () { return NT.manifest; };

  // ---------- helpers ----------
  NT.util = {
    hex: function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); },
    sha256: function (buf) { return crypto.subtle.digest('SHA-256', buf).then(NT.util.hex); },
    loadScript: function (src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(new Error('script ' + src)); }; document.head.appendChild(s); }); },
    // .npz = zip of .npy (stored or deflated). Returns { name: Float32Array }
    parseNpz: function (buf) {
      var dv = new DataView(buf), u8 = new Uint8Array(buf), out = {}, p = 0, jobs = [];
      while (p + 30 <= u8.length && dv.getUint32(p, true) === 0x04034b50) {
        var flags = dv.getUint16(p + 6, true), method = dv.getUint16(p + 8, true), csz = dv.getUint32(p + 18, true), nlen = dv.getUint16(p + 26, true), elen = dv.getUint16(p + 28, true);
        var name = new TextDecoder().decode(u8.subarray(p + 30, p + 30 + nlen)).replace(/\.npy$/, ''), ds = p + 30 + nlen + elen;
        if (flags & 8) throw new Error('npz with data descriptor not supported');
        var raw = u8.slice(ds, ds + csz);
        (function (nm, m, r) {
          if (m === 0) out[nm] = NT.util.npy(r.buffer);
          else if (m === 8) jobs.push(new Response(new Blob([r]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer().then(function (ab) { out[nm] = NT.util.npy(ab); }));
          else throw new Error('npz method ' + m);
        })(name, method, raw);
        p = ds + csz;
      }
      return Promise.all(jobs).then(function () { return out; });
    },
    npy: function (ab) { var dv = new DataView(ab), major = dv.getUint8(6), hl = major === 1 ? dv.getUint16(8, true) : dv.getUint32(8, true), off = (major === 1 ? 10 : 12) + hl; return new Float32Array(ab.slice(off)); }
  };

  // ---------- storage (IndexedDB, private to the app) ----------
  var dbp = null;
  function db() { return dbp || (dbp = new Promise(function (res, rej) { var r = indexedDB.open('li-neural', 1); r.onupgradeneeded = function () { r.result.createObjectStore('f'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; })); }
  function tx(mode, fn) { return db().then(function (d) { return new Promise(function (res, rej) { var t = d.transaction('f', mode), st = t.objectStore('f'), rq = fn(st); t.oncomplete = function () { res(rq && rq.result); }; t.onerror = t.onabort = function () { rej(t.error || new Error('idb')); }; }); }); }
  NT.store = {
    get: function (k) { return tx('readonly', function (s) { return s.get(k); }); },
    put: function (k, v) { return tx('readwrite', function (s) { return s.put(v, k); }); },
    del: function (k) { return tx('readwrite', function (s) { return s.delete(k); }); },
    keys: function () { return tx('readonly', function (s) { return s.getAllKeys(); }); }
  };

  // ---------- pack definitions ----------
  var BASE = ''; try { BASE = (document.currentScript && document.currentScript.src || '').replace(/[^\/]*$/, ''); } catch (e) {}
  function mf(group, name) { var f = M()[group].files.filter(function (x) { return x.name === name; })[0]; if (!f) throw new Error('manifest: ' + group + '/' + name); return { key: group + '/' + name, url: /^https?:/.test(f.url) ? f.url : BASE + f.url, size: f.size, sha256: f.sha256, cors: f.cors !== false, rev: M()[group].rev }; }
  var KEN_G2P = ['g2p/cmu_misaki_us.json', 'g2p/g2p_bart_en_us/model.safetensors'];
  NT.voices = {
    en: [{ id: 'eleanor', n: 'Eleanor', g: 'f' }, { id: 'edith', n: 'Edith', g: 'f' }, { id: 'otis', n: 'Otis', g: 'm' }, { id: 'frank', n: 'Frank', g: 'm' }],
    fr: [{ id: 'amelie', n: 'Amélie', g: 'f' }, { id: 'lea', n: 'Léa', g: 'f' }, { id: 'theo', n: 'Théo', g: 'm' }, { id: 'baptiste', n: 'Baptiste', g: 'm' }],
    es: [{ id: 'sofia', n: 'Sofía', g: 'f' }, { id: 'elena', n: 'Elena', g: 'f' }, { id: 'pablo', n: 'Pablo', g: 'm' }, { id: 'mateo', n: 'Mateo', g: 'm' }],
    it: [{ id: 'francesca', n: 'Francesca', g: 'f' }, { id: 'alessandro', n: 'Alessandro', g: 'm' }, { id: 'giorgio', n: 'Giorgio', g: 'm' }, { id: 'davide', n: 'Davide', g: 'm' }],
    ar: [{ id: '0', n: 'a000', g: 'f', st: 'assistant' }, { id: '1', n: 'am6', g: 'm', st: 'assistant' }, { id: '2', n: 'nf2', g: 'f', st: 'news' }, { id: '3', n: 'nm2', g: 'm', st: 'news' }, { id: '4', n: 'sf1', g: 'f', st: 'story' }, { id: '5', n: 'sm3', g: 'm', st: 'story' }, { id: '6', n: 'pf4', g: 'f', st: 'promo' }, { id: '7', n: 'pm2', g: 'm', st: 'promo' }],
    id: [{ id: 'nano', n: 'Paradee', g: '?' }]
  };
  NT.packDefs = function () {
    var P = {};
    ['en', 'fr', 'es', 'it'].forEach(function (l) {
      var fs = [mf('kitten', 'kitten_tts_2_pico_' + l + '_int4.onnx'), mf('kitten', 'voices_' + l + '.npz'), mf('kitten', 'vocab.json')];
      if (l === 'en') KEN_G2P.forEach(function (g) { fs.push(mf('kitten', g)); });
      P['kitten-' + l] = { id: 'kitten-' + l, engine: 'kitten', lang: l, license: 'Apache-2.0', files: fs };
    });
    P['voca-ar'] = { id: 'voca-ar', engine: 'voca', lang: 'ar', license: 'Apache-2.0', files: [mf('voca', 'onnx/model.onnx'), mf('voca', 'onnx/model.json'), mf('catt', 'catt_eo.int8.onnx')] };
    P['arbo-id'] = { id: 'arbo-id', engine: 'arbo', lang: 'id', license: 'MIT', files: [mf('arbo', 'arbo_paradee_8m.onnx'), mf('arbo', 'vocab.json')] };
    P['arbo-en'] = { id: 'arbo-en', engine: 'arbo', lang: 'en', license: 'MIT + Apache-2.0', files: [mf('arbo', 'arbo_paradee_8m.onnx'), mf('arbo', 'vocab.json')].concat(KEN_G2P.map(function (g) { return mf('kitten', g); })) };
    ['omar', 'nina'].forEach(function (v) { P['arbo-' + v] = { id: 'arbo-' + v, engine: 'piper', lang: 'id', voice: v, license: 'MIT', files: [mf('arbo', 'arbotts_v2_' + v + '_int8.onnx'), mf('arbo', 'arbotts_v2_' + v + '_int8.onnx.json')] }; });
    return P;
  };
  // which pack(s) can read each book language, best first
  NT.langPacks = { en: ['kitten-en', 'arbo-en'], fr: ['kitten-fr'], es: ['kitten-es'], it: ['kitten-it'], ar: ['voca-ar'], id: ['arbo-id', 'arbo-omar', 'arbo-nina'] };

  // ---------- manager ----------
  var inUse = {}; // pack id -> count (open reading session)
  NT.packs = {
    inUse: function (id, on) { inUse[id] = Math.max(0, (inUse[id] || 0) + (on ? 1 : -1)); },
    isInUse: function (id) { return (inUse[id] || 0) > 0; },
    size: function (id) { return NT.packDefs()[id].files.reduce(function (a, f) { return a + f.size; }, 0); },
    // bytes still to download (files shared with an installed pack are not counted again)
    missing: function (id) { var d = NT.packDefs()[id]; return Promise.all(d.files.map(function (f) { return NT.store.get(f.key).then(function (r) { return r && r.sha === f.sha256 ? 0 : f.size; }); })).then(function (a) { return a.reduce(function (x, y) { return x + y; }, 0); }); },
    installed: function (id) { return NT.packs.missing(id).then(function (m) { return m === 0; }); },
    get: function (key) { return NT.store.get(key).then(function (r) { if (!r) throw new Error('not installed: ' + key); return r.buf; }); },
    remove: function (id) {
      if (NT.packs.isInUse(id)) return Promise.reject(Object.assign(new Error('in use'), { code: 'inuse' }));
      var defs = NT.packDefs(), mine = defs[id].files.map(function (f) { return f.key; }), others = {};
      Object.keys(defs).forEach(function (k) { if (k !== id) defs[k].files.forEach(function (f) { others[f.key] = 1; }); });
      return Promise.all(mine.filter(function (k) { return !others[k]; }).map(function (k) { return NT.store.del(k); }));
    },
    // download missing files, verifying each with SHA-256. onProgress(doneBytes, totalBytes, fileName)
    install: function (id, onProgress, signal) {
      var d = NT.packDefs()[id], total = 0, done = 0;
      return Promise.all(d.files.map(function (f) { return NT.store.get(f.key).then(function (r) { return { f: f, have: !!(r && r.sha === f.sha256) }; }); })).then(function (st) {
        var todo = st.filter(function (x) { return !x.have; }).map(function (x) { return x.f; });
        todo.forEach(function (f) { total += f.size; });
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
        return todo.reduce(function (p, f) {
          return p.then(function () {
            return fetchFile(f, signal, function (n) { onProgress && onProgress(done + n, total, f.key); }).then(function (buf) {
              return NT.util.sha256(buf).then(function (h) {
                if (h !== f.sha256) throw Object.assign(new Error('SHA-256 mismatch for ' + f.key), { code: 'hash' });
                return NT.store.put(f.key, { buf: buf, sha: h, size: f.size, rev: f.rev, t: Date.now() }).catch(function (e) { throw Object.assign(e, { code: 'storage' }); });
              });
            }).then(function () { done += f.size; onProgress && onProgress(done, total, f.key); });
          });
        }, Promise.resolve());
      });
    }
  };
  function fetchFile(f, signal, prog) {
    var cap = root.Capacitor, http = cap && cap.Plugins && cap.Plugins.CapacitorHttp;
    function viaNative() {
      return http.request({ url: f.url, method: 'GET', responseType: 'blob', readTimeout: 120000, connectTimeout: 20000 }).then(function (r) {
        if (r.status !== 200) throw Object.assign(new Error('HTTP ' + r.status), { code: 'http' });
        var bin = atob(r.data), u8 = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); prog(u8.length); return u8.buffer;
      });
    }
    function viaDesk() {
      var id = 'd' + Math.random().toString(36).slice(2), tot = f.size;
      if (root.liDesk.onNtProg && !NT.__progHook) { NT.__progHook = {}; root.liDesk.onNtProg(function (i, n) { var h = NT.__progHook[i]; if (h) h(n); }); }
      if (NT.__progHook) NT.__progHook[id] = prog;
      return root.liDesk.ntFetch(f.url, { size: f.size, sha: f.sha256, id: id }).then(function (u8) {
        var b = u8 instanceof ArrayBuffer ? new Uint8Array(u8) : new Uint8Array(u8.buffer ? u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) : u8);
        if (b.length !== f.size) throw Object.assign(new Error('size ' + b.length + ' != ' + f.size), { code: 'invalid' }); prog(b.length); return b.buffer;
      }).catch(function (e) {
        var m = /NTERR:(\w+):(.*)$/.exec(e && e.message || ''); if (m) throw Object.assign(new Error(m[2] + ' [' + f.key + ']'), { code: m[1] });
        throw Object.assign(e, { code: (navigator.onLine === false) ? 'offline' : 'network' });
      }).then(function (r) { if (NT.__progHook) delete NT.__progHook[id]; return r; }, function (e) { if (NT.__progHook) delete NT.__progHook[id]; throw e; });
    }
    // GitHub release files send no CORS header: the Windows app downloads them in its main process, the phone app through its native HTTP layer
    if (/^https:/.test(f.url) && root.liDesk && root.liDesk.ntFetch) return viaDesk();
    if (!f.cors && http && cap.isNativePlatform && cap.isNativePlatform()) return viaNative();
    function get(k) {
      return fetch(f.url, { signal: signal }).then(function (r) {
        if (!r.ok && k < 3 && (r.status >= 500 || r.status === 405 || r.status === 429)) return new Promise(function (ok) { setTimeout(ok, 800 * (k + 1)); }).then(function () { return get(k + 1); });
        return r;
      });
    }
    return get(0).then(function (r) {
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status + ' ' + f.key), { code: 'http' });
      var out = new Uint8Array(f.size), n = 0, rd = r.body.getReader();
      return (function pump() { return rd.read().then(function (x) { if (x.done) { if (n !== f.size) throw Object.assign(new Error('size ' + n + ' != ' + f.size), { code: 'hash' }); return out.buffer; } if (n + x.value.length > f.size) throw Object.assign(new Error('size'), { code: 'hash' }); out.set(x.value, n); n += x.value.length; prog(n); return pump(); }); })();
    }).catch(function (e) {
      if (e && e.name === 'AbortError') throw Object.assign(e, { code: 'abort' });
      if (!e.code) e.code = (navigator.onLine === false) ? 'offline' : 'network';
      if (!f.cors && http) return viaNative(); throw e;
    });
  }

  // ---------- ONNX Runtime Web (same files the PDF reader uses) ----------
  var ortp = null;
  // Real run-time check: can this WebView run WebAssembly SIMD? (ONNX Runtime Web 1.22 only ships SIMD builds; old Android System WebView versions, before Chrome 91, cannot run them.)
  NT.simd = function () {
    try { return typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; }
  };
  NT.ort = function () {
    if (ortp) return ortp; var base = root.__ntOrtBase || 'ort/';
    if (!NT.simd()) return Promise.reject(Object.assign(new Error('WebAssembly SIMD is not supported by this WebView'), { code: 'nosimd' }));
    return (ortp = (root.ort ? Promise.resolve() : NT.util.loadScript(base + 'ort.wasm.min.js')).then(function () {
      var o = root.ort; o.env.wasm.wasmPaths = new URL(base, document.baseURI).href; o.env.wasm.numThreads = 1; o.env.wasm.proxy = true; return o;
    }));
  };
  NT.session = function (buf) {
    return NT.ort().then(function (o) {
      var opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      return o.InferenceSession.create(buf, opt).catch(function (e) { if (!o.env.wasm.proxy) throw e; o.env.wasm.proxy = false; return o.InferenceSession.create(buf, opt); });
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
