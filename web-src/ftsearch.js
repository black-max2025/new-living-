/* Living Ideas: local full-text search engine (offline, no server).
   - Indexes the text of HTML / converted books once, in IndexedDB database "li-ft" (separate from the library data).
   - Dedupes identical content by text hash.
   - Search = tiny per-book vocabulary filter first, then a paragraph scan of only the candidate books.
   - Arabic is normalised only for matching (diacritics, tatweel, alef/ya/ta-marbuta variants); the original text is what is displayed. */
(function () {
  'use strict';
  var DB = null, REC = {}, LRU = [], VOC = null, busy = false, queue = [], listeners = [];
  var DIAC = /[ً-ٰٟـۖ-ۭ]/g;
  function norm(s) {
    s = String(s == null ? '' : s).toLowerCase();
    try { s = s.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) {}
    return s.replace(DIAC, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/[ک]/g, 'ك').replace(/[ی]/g, 'ي')
      .replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 0x660); });
  }
  function hash(s) { var h = 5381, i = s.length; while (i) h = (h * 33) ^ s.charCodeAt(--i); return (h >>> 0).toString(36) + ':' + s.length; }
  // ---- Rust core adapter (Phase 4) ----
  // The engine in rust/crates/li-search (+ ft_extract in li-document) does extraction, vocabulary, matching, snippets and highlight ranges. Records stay in this
  // module's IndexedDB `li-ft` (stores c, v, m, same keys); the core only keeps a bounded cache of them. Rollback: localStorage['li-doc-ft']='js' or window.__liDocOff.ft.
  // Any core failure (missing, too large for the Capacitor bridge, error) falls back to the JS code below for that call, with identical results.
  function coreOn() {
    try { if (localStorage.getItem('li-doc-ft') === 'js' || (window.__liDocOff && window.__liDocOff.ft)) return false; } catch (e) {}
    return !!(window.LiCore && window.LiCore.available && window.LiCore.available() && window.LiCore.doc);
  }
  // Searching through the core keeps records in the core's memory. On Windows (IPC) that is cheap; through the Capacitor bridge every record has to be sent in
  // <=150K-character parts (0.1-0.3 s per part measured on the CI emulator), which loses against the in-page scan, so Android searches in JS unless forced
  // (localStorage 'li-ft-native'='1'). Extraction and vocabulary use the core on both platforms when the book's HTML fits the bridge limit.
  function coreSearchOn() { try { if (window.LiSec && window.LiSec.isStopped && window.LiSec.isStopped('search-core')) return false; } catch (e) {} try { if (window.__liFtNative === false) return false; if (window.__liFtNative === true || localStorage.getItem('li-ft-native') === '1') return coreOn(); } catch (e) {} return coreOn() && !!(window.liDesk && window.liDesk.core); }
  var PART = 150000;
  function loadIntoCore(th) {
    return op('c', 'readonly', function (st) { return st.get(th); }).then(function (r) {
      if (!r || !r.paras || r.paras.length !== (r.sec || []).length) return Promise.reject(new Error('damaged record'));
      var parts = [], from = 0, n = 0;
      for (var i = 0; i < r.paras.length; i++) { n += r.paras[i].length; if (n >= PART || i === r.paras.length - 1) { parts.push([from, i + 1]); from = i + 1; n = 0; } }
      if (!parts.length) parts.push([0, 0]);
      return parts.reduce(function (pr, rg, k) {
        return pr.then(function () { return window.LiCore.doc({ op: 'ft_load', th: th, part: k, last: k === parts.length - 1, paras: r.paras.slice(rg[0], rg[1]), sec: r.sec.slice(rg[0], rg[1]), el: (r.el || []).slice(rg[0], rg[1]), ch: (r.ch || []).slice(rg[0], rg[1]), secs: k === 0 ? r.secs : undefined }); });
      }, Promise.resolve());
    });
  }
  // ---- storage ----
  function open() {
    if (DB) return DB;
    DB = new Promise(function (ok, no) {
      var r = indexedDB.open('li-ft', 1);
      r.onupgradeneeded = function () { var d = r.result; d.createObjectStore('c'); d.createObjectStore('v'); d.createObjectStore('m'); };
      r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); };
    });
    return DB;
  }
  function op(store, mode, fn) { return open().then(function (db) { return new Promise(function (ok, no) { var t = db.transaction(store, mode), s = t.objectStore(store), out = fn(s); t.oncomplete = function () { ok(out && typeof IDBRequest !== 'undefined' && out instanceof IDBRequest ? out.result : out); }; t.onerror = function () { no(t.error); }; t.onabort = function () { no(t.error); }; }); }); }
  function all(store) { return open().then(function (db) { return new Promise(function (ok, no) { var out = {}, r = db.transaction(store, 'readonly').objectStore(store).openCursor(); r.onsuccess = function () { var c = r.result; if (c) { out[c.key] = c.value; c.continue(); } else ok(out); }; r.onerror = function () { no(r.error); }; }); }); }
  // ---- extraction ----
  var BLOCK = 'p,li,blockquote,h1,h2,h3,h4,h5,h6,td,th,pre,dd,dt,figcaption,div';
  function extract(html, isTpl) {
    html = String(html).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/(<img[^>]*?)\ssrc=(["'])data:[^"']*\2/gi, '$1');
    var doc = new DOMParser().parseFromString(html, 'text/html'), body = doc.body || doc.documentElement, paras = [], sec = [], secs = [], curLabel = '', curSec = -1, lastId = null, nl = 0;
    var els = body.querySelectorAll(BLOCK);
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (e.tagName === 'DIV' && e.querySelector(BLOCK)) continue;           // only leaf blocks
      if (e.closest('nav,#toc-list,[hidden],.li-ui')) continue;
      var t = (e.textContent || '').replace(/^\s+|\s+$/g, '');
      if (t.length < 2) continue;
      if (/^H[1-6]$/.test(e.tagName)) { curLabel = t.replace(/\s+/g, ' ').slice(0, 90); curSec = -1; }
      var idEl = e.id ? e : e.closest('[id]'), sid = idEl ? idEl.id : '';
      if (curSec < 0 || (isTpl && sid && sid !== lastId)) { secs.push({ id: sid || '', l: curLabel }); curSec = secs.length - 1; lastId = sid; }
      paras.push(t.slice(0, 6000)); sec.push(curSec); nl += t.length;
    }
    var ar = 0, la = 0, samp = paras.slice(0, 60).join(' ').slice(0, 6000); for (var k = 0; k < samp.length; k++) { var c = samp.charCodeAt(k); if (c >= 0x600 && c <= 0x6FF) ar++; else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0xC0 && c <= 0x24F)) la++; }
    return { paras: paras, sec: sec, secs: secs, n: nl, lang: ar > la ? 'ar' : 'la' };
  }
  function vocabOf(paras) { var seen = {}, out = [], re = /[^\s\u0000-/:-@[-`{-¿ -⁯،؛؟«»]+/g; paras.forEach(function (p) { var m, n = norm(p); while ((m = re.exec(n))) { var w = m[0]; if (w.length > 1 && w.length < 30 && !seen[w]) { seen[w] = 1; out.push(w); } } }); return ' ' + out.join(' '); }
  // ---- index maintenance ----
  function emit(st) { listeners.forEach(function (f) { try { f(st); } catch (e) {} }); }
  function on(f) { listeners.push(f); }
  function sigOf(b) { return (b.hash || '') + '|' + (b.bytes || 0) + '|' + (b.words || 0) + '|' + (b.tpl ? 1 : 0); }
  function indexable(b) { return (b.format === 'html' || b.format === 'epub') && !b.hidden; }
  function indexOne(b, getHtml) {
    return getHtml(b.id).then(function (html) {
      if (!html) throw new Error('empty');
      var pre = coreOn() ? window.LiCore.doc({ op: 'ft_extract', html: html, tpl: !!b.tpl }).catch(function () { return null; }) : Promise.resolve(null);
      return pre.then(function (cx) { return indexRec(b, cx && cx.paras && cx.paras.length ? cx : null, html); });
    });
  }
  function indexRec(b, cx, html) {
    return Promise.resolve().then(function () {
      var x = cx || extract(html, !!b.tpl), th = hash(x.paras.join('\n'));
      return op('c', 'readonly', function (s) { return s.get(th); }).then(function (have) {
        var w = have ? Promise.resolve() : op('c', 'readwrite', function (s) { s.put(cx ? { paras: x.paras, sec: x.sec, secs: x.secs, n: x.n, lang: x.lang, el: x.el, ch: x.ch } : { paras: x.paras, sec: x.sec, secs: x.secs, n: x.n, lang: x.lang }, th); }).then(function () { return op('v', 'readwrite', function (s) { s.put(cx && cx.vocab ? cx.vocab : vocabOf(x.paras), th); }); });
        return w.then(function () { return op('m', 'readwrite', function (s) { s.put({ sig: sigOf(b), th: th, lang: x.lang, n: x.n, tpl: !!b.tpl, t: Date.now() }, b.id); }); });
      });
    });
  }
  // sync(books, getHtml): index new/changed books, forget deleted ones, GC orphaned content. Safe to call often:
  // one worker drains a queue that every call refreshes, so overlapping calls never double-index or drop work.
  var idleP = null, getH = null, totalNow = 0, doneNow = 0;
  function work(jc) {
    return new Promise(function (resolve) {
      var stop = function () { busy = false; VOC = null; emit({ state: 'ready', total: totalNow, done: doneNow }); resolve(); };
      var step = function () {
        if (jc && jc.isCancelled()) return stop();      // cancelled by the job manager: what is indexed stays, the rest is picked up by the next sync
        var b = queue.shift();
        if (!b) { busy = false; VOC = null; emit({ state: 'ready', total: totalNow, done: totalNow }); return resolve(); }
        emit({ state: 'indexing', total: totalNow, done: doneNow, title: b.title });
        indexOne(b, getH).catch(function (e) { try { console.warn('li-ft index failed', b.id, e && e.message); } catch (x) {} }).then(function () {
          doneNow++; VOC = null; if (jc) jc.progress(doneNow, totalNow, 'index');
          (jc ? jc.tick() : Promise.resolve()).then(function () { setTimeout(step, 30); }, stop);
        });
      };
      step();
    });
  }
  function sync(books, getHtml) {
    var want = {}; books.forEach(function (b) { if (indexable(b)) want[b.id] = b; });
    getH = getHtml;
    return all('m').then(function (m) {
      var todo = [], gone = [];
      Object.keys(want).forEach(function (id) { if (!m[id] || m[id].sig !== sigOf(want[id])) todo.push(want[id]); });
      Object.keys(m).forEach(function (id) { if (!want[id]) gone.push(id); });
      totalNow = Object.keys(want).length; doneNow = totalNow - todo.length;
      var del = gone.length ? op('m', 'readwrite', function (s) { gone.forEach(function (id) { s.delete(id); }); }).then(gc) : Promise.resolve();
      return del.then(function () {
        queue = todo;
        if (!todo.length && !busy) { emit({ state: 'ready', total: totalNow, done: totalNow }); return { total: totalNow, todo: 0 }; }
        if (!busy) { busy = true; idleP = window.LiJobs ? window.LiJobs.run({ kind: 'index', key: 'ft', priority: 'idle', heavy: true }, function (jc) { return work(jc); }).catch(function () { busy = false; }) : work(); }
        return idleP.then(function () { return { total: totalNow, todo: 0 }; });
      });
    });
  }
  function gc() { var dropped = []; return all('m').then(function (m) { var used = {}; Object.keys(m).forEach(function (k) { used[m[k].th] = 1; }); return open().then(function (db) { return new Promise(function (ok) { var t = db.transaction(['c', 'v'], 'readwrite'), r = t.objectStore('c').openKeyCursor(); r.onsuccess = function () { var c = r.result; if (c) { if (!used[c.key]) { t.objectStore('c').delete(c.key); t.objectStore('v').delete(c.key); delete REC[c.key]; dropped.push(c.key); } c.continue(); } }; t.oncomplete = function () { if (dropped.length && coreOn()) window.LiCore.doc({ op: 'ft_drop', ths: dropped }).catch(function () {}); ok(); }; t.onerror = ok; }); }); }); }
  // repair(): find damaged records (missing / inconsistent content or vocabulary), delete only those and the meta that points to them, so the next sync() re-indexes just the
  // affected books. Healthy books are not touched and nothing is re-hashed or re-indexed for them.
  function repair() {
    return open().then(function (db) { return new Promise(function (ok) {
      var bad = {}, cKeys = {}, vOk = {}, mTh = {}, t = db.transaction(['c', 'v', 'm'], 'readonly'), cs = t.objectStore('c').openCursor(), vs = t.objectStore('v').openCursor(), ms = t.objectStore('m').openCursor();
      cs.onsuccess = function () { var c = cs.result; if (c) { var r = c.value; cKeys[c.key] = 1; if (!r || !Array.isArray(r.paras) || !Array.isArray(r.sec) || r.paras.length !== r.sec.length || !Array.isArray(r.secs) || (r.el && r.el.length !== r.paras.length)) bad[c.key] = 1; c.continue(); } };
      vs.onsuccess = function () { var c = vs.result; if (c) { if (typeof c.value === 'string') vOk[c.key] = 1; c.continue(); } };
      ms.onsuccess = function () { var c = ms.result; if (c) { if (c.value && c.value.th) mTh[c.value.th] = 1; c.continue(); } };
      t.oncomplete = function () {
        Object.keys(cKeys).forEach(function (k) { if (!vOk[k]) bad[k] = 1; });
        Object.keys(mTh).forEach(function (k) { if (!cKeys[k]) bad[k] = 1; });   // a book whose content record is gone
        var ks = Object.keys(bad), fixed = 0;
        if (!ks.length) return ok({ records: 0, books: 0 });
        var t2 = db.transaction(['c', 'v', 'm'], 'readwrite'), mc = t2.objectStore('m').openCursor();
        ks.forEach(function (k) { t2.objectStore('c').delete(k); t2.objectStore('v').delete(k); delete REC[k]; });
        mc.onsuccess = function () { var c = mc.result; if (c) { if (!c.value || !c.value.th || bad[c.value.th]) { c.delete(); fixed++; } c.continue(); } };
        t2.oncomplete = function () { if (coreOn()) window.LiCore.doc({ op: 'ft_drop', ths: ks }).catch(function () {}); VOC = null; ok({ records: ks.length, books: fixed }); };
        t2.onerror = function () { ok({ records: 0, books: 0, error: true }); };
      };
      t.onerror = function () { ok({ records: 0, books: 0, error: true }); };
    }); });
  }
  function status() { return all('m').then(function (m) { return { books: Object.keys(m).length }; }); }
  // ---- search ----
  function loadRec(th) {
    if (REC[th]) { LRU = LRU.filter(function (k) { return k !== th; }); LRU.push(th); return Promise.resolve(REC[th]); }
    return op('c', 'readonly', function (s) { return s.get(th); }).then(function (r) { if (!r) return null; r.nn = r.paras.map(norm); REC[th] = r; LRU.push(th); while (LRU.length > 5) delete REC[LRU.shift()]; return r; });
  }
  function termRe(t) {   // regex that finds an (accent / hamza / diacritic-insensitive) term in the ORIGINAL text, for highlighting
    var cls = { 'ا': '[اأإآٱ]', 'ي': '[يىئی]', 'ه': '[هة]', 'و': '[وؤ]', 'ك': '[كک]' };
    var lat = { a: 'aàáâãäå', e: 'eèéêë', i: 'iìíîï', o: 'oòóôõö', u: 'uùúûü', c: 'cç', n: 'nñ' };
    var out = '', ign = '[ً-ٰٟـ̀-ͯ]*';
    for (var i = 0; i < t.length; i++) { var ch = t[i]; out += (cls[ch] || (lat[ch] ? '[' + lat[ch] + ch.toUpperCase() + ']' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))) + ign; }
    return out;
  }
  function parseQ(q) { var phrase = /^"(.+)"$/.exec(q.trim()), terms = norm(phrase ? phrase[1] : q).split(/[\s،,;:!?()\[\]{}"«»]+/).filter(function (t) { return t.length > 0; }).slice(0, 8); return { terms: terms, phrase: !!phrase && terms.length > 1, text: phrase ? norm(phrase[1]).replace(/\s+/g, ' ').trim() : '' }; }
  function loadVoc() { if (VOC) return Promise.resolve(VOC); return all('v').then(function (v) { return (VOC = v); }); }
  // search(q, {books:[book...] (already filtered by the UI), limit, perBook, onPart})
  function search(q, o) {
    if (coreSearchOn()) return coreSearch(q, o).catch(function (e) { try { console.warn('li-ft core search failed, using the JS engine:', e && e.message); } catch (x) {} try { window.LiSec && window.LiSec.component('search-core', 'fail'); } catch (x) {} return jsSearch(q, o); });
    return jsSearch(q, o);
  }
  // Same candidate rules as jsSearch (vocabulary filter, title/author matches first); the scan, matching, snippets and highlight ranges run in the core.
  function coreSearch(q, o) {
    o = o || {}; var P = parseQ(q), limit = o.limit || 250, perBook = o.perBook || 25, t0 = Date.now();
    if (!P.terms.length || (P.terms.length === 1 && P.terms[0].length < 2)) return Promise.resolve({ results: [], ms: 0, books: 0, scanned: 0 });
    return Promise.all([all('m'), loadVoc()]).then(function (a) {
      var m = a[0], voc = a[1], cand = [];
      (o.books || []).forEach(function (b) { var e = m[b.id]; if (!e) return; var v = voc[e.th] || ''; if (P.terms.every(function (t) { return v.indexOf(t) >= 0; })) cand.push({ b: b, e: e }); });
      var tq = norm(q); cand.sort(function (x, y) { var sx = norm(x.b.title + ' ' + x.b.author).indexOf(tq) >= 0 ? 0 : 1, sy = norm(y.b.title + ' ' + y.b.author).indexOf(tq) >= 0 ? 0 : 1; return sx - sy; });
      // batches whose records fit the core's cache together
      var batches = [], cur = [], size = 0; cand.forEach(function (c) { var n = c.e.n || 0; if (cur.length && size + n > 3000000) { batches.push(cur); cur = []; size = 0; } cur.push(c); size += n; }); if (cur.length) batches.push(cur);
      var out = [], scanned = 0, byK = {}; cand.forEach(function (c) { byK[c.b.id] = c; });
      function one(list) {
        var req = { op: 'ft_search', q: q, limit: limit - out.length, perBook: perBook, cands: list.map(function (c) { return { k: c.b.id, th: c.e.th }; }) };
        return window.LiCore.doc(req).then(function (r) {
          if (r.missing && r.missing.length) {
            var seen = {}; return r.missing.filter(function (t) { return !seen[t] && (seen[t] = 1); }).reduce(function (pr, th) { return pr.then(function () { return loadIntoCore(th); }); }, Promise.resolve()).then(function () { return window.LiCore.doc(req); });
          }
          return r;
        }).then(function (r) {
          if (r.missing && r.missing.length) throw new Error('records not loaded');
          scanned += r.scanned;
          r.results.forEach(function (h) { var c = byK[h.k]; out.push({ bid: c.b.id, b: c.b, th: h.th, pi: h.pi, para: h.para, label: h.label, secId: h.secId, pct: h.pct, lang: c.e.lang, terms: h.terms, tpl: !!c.b.tpl, sn: h.sn, quote: h.quote, eid: h.eid, ch: h.ch, ranges: h.ranges }); });
        });
      }
      return batches.reduce(function (pr, bt) { return pr.then(function () { if (out.length < limit) return one(bt); }); }, Promise.resolve()).then(function () { return { results: out, ms: Date.now() - t0, books: cand.length, scanned: scanned }; });
    });
  }
  function jsSearch(q, o) {
    o = o || {}; var P = parseQ(q), limit = o.limit || 250, perBook = o.perBook || 25, t0 = Date.now();
    if (!P.terms.length || (P.terms.length === 1 && P.terms[0].length < 2)) return Promise.resolve({ results: [], ms: 0, books: 0, scanned: 0 });
    return Promise.all([all('m'), loadVoc()]).then(function (a) {
      var m = a[0], voc = a[1], cand = [];
      (o.books || []).forEach(function (b) { var e = m[b.id]; if (!e) return; var v = voc[e.th] || ''; var okAll = P.terms.every(function (t) { return v.indexOf(t) >= 0; }); if (okAll) cand.push({ b: b, e: e }); });
      var tq = norm(q); cand.sort(function (x, y) { var sx = norm(x.b.title + ' ' + x.b.author).indexOf(tq) >= 0 ? 0 : 1, sy = norm(y.b.title + ' ' + y.b.author).indexOf(tq) >= 0 ? 0 : 1; return sx - sy; });
      var out = [], scanned = 0, i = 0, seenTh = {};
      var next = function () {
        if (i >= cand.length || out.length >= limit) return { results: out, ms: Date.now() - t0, books: cand.length, scanned: scanned };
        var c = cand[i++]; if (seenTh[c.e.th + c.b.id]) return next();
        return loadRec(c.e.th).then(function (r) {
          if (r) {
            scanned++; var hits = 0, tot = r.nn.length, acc = 0;
            for (var p = 0; p < tot && hits < perBook && out.length < limit; p++) {
              var n = r.nn[p], ok = true, pos = -1;
              if (P.phrase) { pos = n.replace(/\s+/g, ' ').indexOf(P.text); ok = pos >= 0; pos = ok ? n.indexOf(P.terms[0]) : -1; } else { for (var k = 0; k < P.terms.length; k++) { var ix = n.indexOf(P.terms[k]); if (ix < 0) { ok = false; break; } if (k === 0) pos = ix; } }
              if (ok) { hits++; out.push({ bid: c.b.id, b: c.b, th: c.e.th, pi: p, para: r.paras[p], label: (r.secs[r.sec[p]] || {}).l || '', secId: (r.secs[r.sec[p]] || {}).id || '', pct: tot > 1 ? Math.round(p / (tot - 1) * 1000) / 10 : 0, lang: c.e.lang, terms: P.terms, tpl: !!c.b.tpl }); }
            }
          }
          return next();
        });
      };
      return next();
    });
  }
  // build highlighted snippet pieces from the original paragraph
  function snippet(res, width) {
    if (res.sn && (!width || width === 90)) return res.sn;   // computed by the core (same pieces)
    width = width || 90; var p = res.para.replace(/\s+/g, ' '), best = -1, bl = 0;
    res.terms.forEach(function (t) { var m = new RegExp(termRe(t), 'i').exec(p); if (m && (best < 0 || m.index < best)) { best = m.index; bl = m[0].length; } });
    if (best < 0) best = 0;
    var s = Math.max(0, best - width), e = Math.min(p.length, best + bl + width), cut = p.slice(s, e), pieces = [], re = new RegExp('(' + res.terms.map(termRe).join('|') + ')', 'gi'), last = 0, m;
    while ((m = re.exec(cut)) && m[0].length) { if (m.index > last) pieces.push([cut.slice(last, m.index), 0]); pieces.push([m[0], 1]); last = m.index + m[0].length; }
    if (last < cut.length) pieces.push([cut.slice(last), 0]);
    return { pre: s > 0, post: e < p.length, pieces: pieces };
  }
  // the "go" object the library hands to openBook so the reader lands on the exact passage
  function target(res) {
    if (res.tpl && res.secId) return { section: res.secId };
    if (res.quote != null && res.quote !== '') return { annot: { id: 'sr', type: 'sr', quote: res.quote, prefix: '', pct: res.pct } };
    var p = res.para, best = -1; res.terms.forEach(function (t) { var m = new RegExp(termRe(t), 'i').exec(p); if (m && (best < 0 || m.index < best)) best = m.index; }); if (best < 0) best = 0;
    var q = p.slice(best, best + 70).replace(/\s+$/, '');
    return { annot: { id: 'sr', type: 'sr', quote: q, prefix: '', pct: res.pct } };
  }
  window.LiFT = { repair: repair, norm: norm, extract: extract, sync: sync, search: search, snippet: snippet, target: target, on: on, status: status, _hash: hash, _vocab: vocabOf };
})();
