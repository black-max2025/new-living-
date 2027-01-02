/* Living Ideas — Android/web platform layer.
   Re-implements the desktop (Electron) main process inside the WebView so the very same UI runs unchanged.
   Storage: IndexedDB (library metadata + book files). Plugins (all optional): Filesystem, Share, LocalNotifications, App, Browser. */
(function () {
  'use strict';
  var PL = new Proxy({}, { get: function (t, k) { return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[k]) || undefined; } });
  var NATIVE = function () { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); };
  document.documentElement.dataset.platform = 'android';
  // The Capacitor page can start loading before MainActivity registers the LiNative bridge (it only reaches pages loaded later).
  // If it is missing on a real device, reload ONCE (flag in sessionStorage, so no reload loop; nothing is lost: nothing has run yet).
  (function () {
    try {
      if (window.top !== window || !NATIVE() || window.LiNative) { window.__liBridge = !!window.LiNative; if (window.LiNative) sessionStorage.removeItem('li-bridge-reload'); return; }
      if (sessionStorage.getItem('li-bridge-reload') !== '1') { sessionStorage.setItem('li-bridge-reload', '1'); console.warn('LiNative missing at start: reloading once'); location.reload(); return; }
      window.__liBridge = false; console.error('LiNative still missing after one reload');
    } catch (e) {}
  })();
  var DEF_SET = { theme: 'system', sort: 'recent', view: 'grid', size: 140 };
  var DEF_GOALS = { enabled: true, daily: 5, yearly: 12, days: {}, notified: '', remind: false, remindAt: '20:00', remindedOn: '' };
  var lib = { books: [], collections: [], settings: Object.assign({}, DEF_SET), goals: JSON.parse(JSON.stringify(DEF_GOALS)), seeded: [] };
  var cbState = [], cbToast = [], coverURL = {}, live = [], textCache = {};
  var M = function (ar, en) { try { if (typeof window.T === 'function') return window.T(ar, en); } catch (e) {} return (window.LANG || lib.settings.lang || 'ar') !== 'ar' ? en : ar; };
  var today = function () { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var find = function (id) { return lib.books.find(function (b) { return b.id === id; }); };
  var toast = function (m) { cbToast.forEach(function (f) { f(m); }); };
  var push = function () { cbState.forEach(function (f) { f(lib); }); };
  var rid = function (n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); };
  // ---------- IndexedDB ----------
  var dbp = null;
  function idb() { if (dbp) return dbp; dbp = new Promise(function (res, rej) { var r = indexedDB.open('livingideas-library', 1); r.onupgradeneeded = function () { r.result.createObjectStore('kv'); r.result.createObjectStore('files'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); return dbp; }
  function tx(store, mode, fn) { return idb().then(function (db) { return new Promise(function (res, rej) { var t = db.transaction(store, mode), s = t.objectStore(store), out = fn(s); t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); }; t.onerror = function () { rej(t.error); }; }); }); }
  var kvGet = function (k) { return tx('kv', 'readonly', function (s) { return s.get(k); }); };
  var kvSet = function (k, v) { return tx('kv', 'readwrite', function (s) { s.put(v, k); }); };
  var fGet = function (k) { return tx('files', 'readonly', function (s) { return s.get(k); }); };
  var fVer = {};   // in-session change counter per file key: a remembered hash is reused only while it is unchanged (Phase 5)
  var fSet = function (k, v) { fVer[k] = (fVer[k] || 0) + 1; return tx('files', 'readwrite', function (s) { s.put(v, k); }); };
  var fDelPrefix = function (p) { Object.keys(fVer).forEach(function (k) { if (k.indexOf(p) === 0) fVer[k]++; }); return tx('files', 'readwrite', function (s) { s.delete(IDBKeyRange.bound(p, p + '\uffff')); }); };
  var fKeys = function (p) { return idb().then(function (db) { return new Promise(function (res) { var out = [], r = db.transaction('files', 'readonly').objectStore('files').openKeyCursor(IDBKeyRange.bound(p, p + '\uffff')); r.onsuccess = function () { var c = r.result; if (c) { out.push(c.key); c.continue(); } else res(out); }; }); }); };
  var saveT = null;
  function save(now) { clearTimeout(saveT); var w = function () { return kvSet('lib', JSON.stringify(lib)); }; if (now) return w(); saveT = setTimeout(w, 250); return Promise.resolve(); }
  addEventListener('pagehide', function () { save(true); }); document.addEventListener('visibilitychange', function () { if (document.hidden) { save(true); try { syncQuotes(false); } catch (e) {} } });
  // ---------- helpers ----------
  var unesc = function (t) { return String(t || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); }).replace(/\s+/g, ' ').trim(); };
  var baseName = function (n) { return n.replace(/\.[^.]+$/, ''); };
  var extOf = function (n) { var m = /\.([A-Za-z0-9]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
  function meta(html, name) {
    var t = unesc((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1]) || baseName(name);
    t = t.split('|')[0].replace(/\s*[·•]\s*[\d.]+\s*$/, '').trim();
    var author = unesc((/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i.exec(html) || [])[1]), parts = t.split(/\s[—–-]\s/);
    if (!author && parts.length > 1) { author = parts.slice(1).join(' — ').trim(); t = parts[0].trim(); }
    return { title: t || M('كتاب بلا عنوان', 'Untitled'), author: author };
  }
  function b64ToBlob(b64, type) { var bin = atob(b64), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: type }); }
  function bytesToB64(u8) { var s = '', CH = 0x8000; for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); }
  function blobToB64(b) { return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1]); }; r.readAsDataURL(b); }); }
  function coverFromHtml(html) { var m = /<img[^>]*class=["'][^"']*welcome-portrait[^"']*["'][^>]*src=["']data:image\/(jpeg|png|webp|svg\+xml);base64,([A-Za-z0-9+\/=]+)["']/i.exec(html); if (!m) return null; var ext = m[1] === 'svg+xml' ? 'svg' : m[1] === 'jpeg' ? 'jpg' : m[1]; return { ext: ext, blob: b64ToBlob(m[2], m[1] === 'svg+xml' ? 'image/svg+xml' : 'image/' + m[1]) }; }
  var wordCount = function (html) { return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length; };
  function setCoverURL(b, blob) { var k = b.id; if (coverURL[k]) URL.revokeObjectURL(coverURL[k].u); coverURL[k] = { u: URL.createObjectURL(blob), v: b.coverV || b.cover }; }
  var PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

  // ---------- Phase 3: Document Core switches and zip guard ----------
  // One independent switch per format: localStorage['li-doc-<fmt>']='js' (or window.__liDocOff.<fmt>) keeps the previous converter.
  function docOn(fmt) {
    try { if (window.__liDocOff && window.__liDocOff[fmt]) return false; if (localStorage.getItem('li-doc-' + fmt) === 'js') return false; } catch (e) {}
    return !!(window.LiCore && window.LiCore.available && window.LiCore.available() && window.LiCore.doc);
  }
  // DIR pass for adapters that build their page in JS (DOCX, FB2, CBZ, PDF): the Document Core turns the page body into a DIR document and renders it back.
  // The core's own check (same text, stable second pass) decides whether its HTML replaces the adapter's; a failure keeps the adapter's HTML.
  function dirPass(r, orig) {
    var fmt = { DOCX: 'docx', FB2: 'fb2', CBZ: 'cbz', PDF: 'pdf', MOBI: 'mobi' }[orig];   // AZW3/KF8 deliberately not listed: untested, no sample
    if (!fmt || !docOn('dir') || !window.LiCore || !window.LiCore.doc) return Promise.resolve(r);
    // Embedded pictures are data: URLs. They never cross the bridge: the page goes out with short placeholders and the originals are put back afterwards.
    var keep = [], slim = r.html.replace(/(src|href)="(data:[^"]*)"/g, function (m, a, u) { keep.push(u); return a + '="li-data:' + (keep.length - 1) + '"'; });
    return docCall({ op: 'dir_from_html', html: slim, format: fmt }).then(function (o) {
      if (o.check && o.check.ok) { o.html = o.html.replace(/li-data:(\d+)/g, function (m, i) { return keep[+i] != null ? keep[+i] : m; }); if (/li-data:\d/.test(o.html)) o.check.ok = false; }
      try { window.__liLastDir = { format: fmt, ok: !!(o.check && o.check.ok), elements: o.elements, check: o.check }; } catch (e) {}
      if (o.check && o.check.ok) { r.html = o.html; r.impl = (r.impl || 'js') + '+dir'; }
      return r;
    }).catch(function (e) { try { console.warn('DIR pass (' + fmt + ') failed, keeping the adapter HTML:', e && e.message); } catch (x) {} return r; });
  }
  function docCall(req) { return window.LiCore.doc(req).then(function (r) { if (!r || r.ok !== true) throw new Error('doc-core'); return r; }); }
  window.__liZipGuard = function (z) { return zipGuard(z); };
  var ZIP_LIMITS = { entries: 12000, text: 16e6, entry: 64e6, total: 400e6, ratio: 250 };
  // A whole-library backup / book package legitimately holds big audio files and many assets: same guard, same ratio rule, wider size limits.
  var BACKUP_LIMITS = { entries: 200000, text: 512e6, entry: 2e9, total: 16e9, ratio: 250 };
  // Archive limits (zip bomb / entry flood). JSZip keeps sizes in the central directory, so nothing is inflated to check them.
  function zipGuard(zip, profile) {
    var ZL = profile === 'backup' ? BACKUP_LIMITS : ZIP_LIMITS;
    var names = Object.keys(zip.files); if (names.length > ZL.entries) throw new Error('zip-limits');
    var total = 0;
    names.forEach(function (n) {
      var f = zip.files[n]; if (f.dir) return; var d = f._data || {}, u = d.uncompressedSize, c = d.compressedSize;
      if (typeof u !== 'number') return;
      var lim = /\.(x?html?|css|xml|opf|ncx|txt)$/i.test(n) ? ZL.text : ZL.entry;
      if (u > lim || (u > 1e6 && c > 0 && u / c > ZL.ratio)) throw new Error('zip-limits');
      total += u; if (total > ZL.total) throw new Error('zip-limits');
    });
  }
  // Every entry is judged by its content, never by its name: first bytes + SHA-256 go to the native engine (li-security `sec_scan`) in batches that fit its message limit. Entries bigger than
  // SCAN_MAX or beyond SCAN_CAP are counted as NOT scanned (never as clean). A finding does not refuse the book: the listed entries are removed from the in-memory archive and reading goes on.
  // When the engine is unavailable nothing is claimed: the result says "not scanned" and the status screen shows it.
  var SCAN_MAX = 8 * 1048576, SCAN_CAP = 5000, SCAN_BATCH = 24;
  window.__liScan = window.__liScan || { last: null };
  function hx(u) { var o = ''; for (var i = 0; i < u.length; i++) o += (u[i] < 16 ? '0' : '') + u[i].toString(16); return o; }
  function sha256Hex(u) { try { return crypto.subtle.digest('SHA-256', u).then(function (d) { return hx(new Uint8Array(d)); }, function () { return ''; }); } catch (e) { return Promise.resolve(''); } }
  function archiveScan(zip, label) {
    var rec = { name: label || '', at: Date.now(), total: 0, scanned: 0, unscanned: 0, excluded: [], verdict: 'not-scanned', engine: false };
    window.__liScan.last = rec;
    var names = Object.keys(zip.files).filter(function (n) { return !zip.files[n].dir; }); rec.total = names.length;
    if (!(window.LiCore && window.LiCore.available && window.LiCore.available())) { rec.unscanned = names.length; rec.reason = 'engine-unavailable'; return Promise.resolve(rec); }
    rec.engine = true;
    var todo = names.slice(0, SCAN_CAP), skipped = names.length - todo.length, entries = [], i = 0;
    function one(n) {
      var f = zip.files[n], d = f._data || {}, u = d.uncompressedSize, c = d.compressedSize;
      if (typeof u === 'number' && u > SCAN_MAX) { skipped++; return Promise.resolve(); }
      return zip.file(n).async('uint8array').then(function (b) { return sha256Hex(b).then(function (h) { entries.push({ name: n, head: hx(b.subarray(0, 512)), sha256: h, size: typeof u === 'number' ? u : b.length, csize: typeof c === 'number' ? c : 0 }); }); }, function () { skipped++; });
    }
    function pump() { var chunk = todo.slice(i, i + 8); i += 8; if (!chunk.length) return Promise.resolve(); return Promise.all(chunk.map(one)).then(pump); }
    return pump().then(function () {
      var batches = []; for (var k = 0; k < entries.length; k += SCAN_BATCH) batches.push(entries.slice(k, k + SCAN_BATCH));
      if (!batches.length) batches.push([]);
      var chain = Promise.resolve(), verdict = 'no-match';
      batches.forEach(function (bt, bi) { chain = chain.then(function () { return window.LiCore.doc({ op: 'sec_scan', entries: bt, unscanned: bi === 0 ? skipped : 0 }); }).then(function (r) {
        if (!r) throw new Error('no-reply'); rec.scanned += r.scanned || 0;
        (r.excluded || []).forEach(function (n) { rec.excluded.push(n); try { zip.remove(n); } catch (e) {} });
        if (r.verdict === 'threat-confirmed') verdict = 'threat-confirmed'; else if (r.verdict === 'suspicious' && verdict !== 'threat-confirmed') verdict = 'suspicious'; }); });
      return chain.then(function () { rec.unscanned = skipped; rec.verdict = verdict === 'no-match' && skipped ? 'not-scanned' : verdict; return rec; });
    }).catch(function (e) { rec.unscanned = names.length - rec.scanned; rec.reason = String(e && e.message || e); rec.verdict = rec.excluded.length ? 'suspicious' : 'not-scanned'; return rec; });
  }
  function loadChecked(buf) { return JSZip.loadAsync(buf).then(function (zip) { zipGuard(zip); return archiveScan(zip).then(function () { return zip; }); }); }   // never refuses on a scan result: findings are removed from the archive, a failed scan is recorded as not scanned
  // ---------- EPUB -> single HTML (port of the desktop converter) ----------
  function epubToHtml(buf) {
    return loadChecked(buf).then(function (zip) {
      var rd = function (n, t) { var f = zip.file(n); return f ? f.async(t || 'string') : Promise.resolve(null); };
      return rd('META-INF/container.xml').then(function (cont) {
        var opfPath = (/full-path=["']([^"']+)["']/.exec(cont || '') || [])[1]; if (!opfPath) throw new Error('epub');
        return rd(opfPath).then(function (opf) {
          var dirn = opfPath.indexOf('/') > 0 ? opfPath.slice(0, opfPath.lastIndexOf('/')) + '/' : '';
          var dc = function (tag) { return unesc(((new RegExp('<dc:' + tag + '[^>]*>([\\s\\S]*?)</dc:' + tag + '>', 'i').exec(opf) || [])[1] || '')).replace(/<[^>]+>/g, ''); };
          var items = {}; (opf.match(/<item\b[^>]*>/gi) || []).forEach(function (t) { var g = function (k) { return (new RegExp(k + '=["\']([^"\']*)["\']', 'i').exec(t) || [])[1]; }; if (g('id')) { var h = g('href') || ''; try { h = decodeURIComponent(h); } catch (e) {} items[g('id')] = { href: h, type: g('media-type') || '', props: g('properties') || '' }; } });
          var spine = (opf.match(/<itemref\b[^>]*>/gi) || []).map(function (t) { return (/idref=["']([^"']+)["']/.exec(t) || [])[1]; }).filter(function (x) { return items[x]; });
          var mime = function (p) { return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' }[extOf(p)] || ''; };
          var norm = function (p) { var out = []; p.split('/').forEach(function (s) { if (s === '..') out.pop(); else if (s !== '.' && s !== '') out.push(s); }); return out.join('/'); };
          var lang = dc('language') || 'ar', rtl = /^(ar|fa|he|ur)/i.test(lang), out = [], chain = Promise.resolve(), tocHtml = '', extraCss = '', impl = 'js';
          var fixedLayout = /rendition:layout[^>]*>\s*pre-paginated/i.test(opf), useNative = docOn('epub');
          if (useNative) chain = epubNative(rd, opf, items, spine, dirn, lang, fixedLayout).then(function (r) { out = r.sections; tocHtml = r.toc; extraCss = r.css; impl = 'native'; }, function (e) { if (/zip-limits/.test(String(e && e.message))) throw e; try { console.warn('Document Core (EPUB) failed, using the previous converter:', e && e.message); } catch (x) {} out = []; });
          chain = chain.then(function () { if (out.length) return; return epubLegacy(); }); function epubLegacy() { var c2 = Promise.resolve();
          spine.forEach(function (id, i) { c2 = c2.then(function () {
            var it = items[id]; if (!/x?html/.test(it.type)) return;
            return rd(dirn + it.href).then(function (h) {
              if (!h) return; var body = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(h) || [null, h])[1], ddir = (dirn + it.href).indexOf('/') > 0 ? (dirn + it.href).slice(0, (dirn + it.href).lastIndexOf('/') + 1) : '';
              var x = body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/\sstyle=("[^"]*"|'[^']*')/gi, '').replace(/\son\w+=("[^"]*"|'[^']*')/gi, '').replace(/<a\b([^>]*?)href=("|')(?!#|https?:|mailto:)[^"']*\2/gi, '<a$1href="#"');
              var refs = []; x.replace(/(<(?:img|image)\b[^>]*?\b(?:xlink:)?(?:src|href)=)(["'])([^"']+)\2/gi, function (m, a, q, s) { if (!/^data:/.test(s) && mime(s)) refs.push(s); return m; });
              var uniq = refs.filter(function (v, k) { return refs.indexOf(v) === k; }), map = {};
              return Promise.all(uniq.map(function (s) { var p = norm(ddir + decodeURIComponent(s.split('#')[0])); return rd(p, 'uint8array').then(function (u8) { if (u8 && u8.length < 6e6) map[s] = 'data:' + mime(s) + ';base64,' + bytesToB64(u8); }); })).then(function () {
                x = x.replace(/(<(?:img|image)\b[^>]*?\b(?:xlink:)?(?:src|href)=)(["'])([^"']+)\2/gi, function (m, a, q, s) { return map[s] ? a + '"' + map[s] + '"' : m; });
                if (x.replace(/<[^>]+>/g, '').trim().length < 3 && !/<img/i.test(x)) return; out.push('<section class="epub-ch" id="ch' + (i + 1) + '">' + x + '</section>');
              });
            });
          }); }); return c2; }
          return chain.then(function () {
            if (!out.length) throw new Error('epub-empty');
            var title = dc('title') || M('كتاب EPUB', 'EPUB book'), author = dc('creator'), cm = /<meta[^>]+name=["']cover["'][^>]+content=["']([^"']+)["']/i.exec(opf) || /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']cover["']/i.exec(opf);
            var ci = Object.keys(items).map(function (k) { return items[k]; }).filter(function (v) { return /cover-image/.test(v.props); })[0] || (cm && items[cm[1]]);
            var css = 'body{font-family:"Amiri","EB Garamond",Georgia,serif;line-height:1.9;font-size:20px;max-width:760px;margin:0 auto;padding:40px 22px 90px;background:#fbf7ec;color:#14262e}.epub-ch{margin-bottom:56px;padding-bottom:36px;border-bottom:1px solid #d9cdb0}img,svg{max-width:100%;height:auto}h1,h2,h3{line-height:1.4}a{color:#a85a38}table{max-width:100%;display:block;overflow:auto}';
            var html = '<!DOCTYPE html><html lang="' + lang + '" dir="' + (rtl ? 'rtl' : 'ltr') + '"><head><meta charset="utf-8"><title>' + title.replace(/</g, '&lt;') + '</title>' + (author ? '<meta name="author" content="' + author.replace(/"/g, '&quot;') + '">' : '') + '<meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + extraCss + '</style></head><body>' + tocHtml + out.join('\n') + '</body></html>';
            var res = { html: html, title: title, author: author, cover: null, impl: impl };
            if (!ci) return res; return rd(dirn + ci.href, 'blob').then(function (bl) { if (bl) res.cover = { ext: (extOf(ci.href) || 'jpg').replace('jpeg', 'jpg'), blob: bl }; return res; });
          });
        });
      });
    });
  }

  // EPUB through the Document Core: this adapter only reads the archive (existing JSZip code); sanitizing, CSS scoping,
  // link/id mapping and the table of contents come from Rust. Images stay here (never sent to Rust) and are inlined as before.
  function epubNative(rd, opf, items, spine, dirn, lang, fixed) {
    var mime = function (p) { return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' }[extOf(p)] || ''; };
    var docs = [], css = {}, jobs = [];
    spine.forEach(function (id, i) { var it = items[id]; if (!/x?html/.test(it.type)) return; var path = dirn + it.href; jobs.push(rd(path).then(function (h) { if (h) docs[i] = { index: i + 1, path: path, html: h }; })); });
    Object.keys(items).forEach(function (k) { var it = items[k]; if (/text\/css/.test(it.type)) { var path = dirn + it.href; jobs.push(rd(path).then(function (t) { if (t) css[path] = t; })); } });
    var navItem = Object.keys(items).map(function (k) { return items[k]; }).filter(function (v) { return /(^|\s)nav(\s|$)/.test(v.props); })[0], kind = 'nav';
    if (!navItem) { navItem = Object.keys(items).map(function (k) { return items[k]; }).filter(function (v) { return /dtbncx/.test(v.type); })[0]; kind = 'ncx'; }
    var nav = null; if (navItem) jobs.push(rd(dirn + navItem.href).then(function (t) { if (t) nav = { kind: kind, path: dirn + navItem.href, text: t }; }));
    return Promise.all(jobs).then(function () {
      docs = docs.filter(Boolean);
      return docCall({ op: 'epub_render', fixed: !!fixed, meta: { lang: lang }, spine: docs, css: css, nav: nav });
    }).then(function (r) {
      var map = {}, uniq = r.images || [];
      return Promise.all(uniq.map(function (p) { return rd(p, 'uint8array').then(function (u8) { if (u8 && u8.length < 6e6 && mime(p)) map[p] = 'data:' + mime(p) + ';base64,' + bytesToB64(u8); }); })).then(function () {
        var sections = r.chapters.map(function (c) { return c.html.replace(/li-img:([^"]*)/g, function (m, p) { var k = p.replace(/&amp;/g, '&').replace(/&quot;/g, '"'); return map[k] || PIXEL; }); });
        try { window.__liLastEpubReport = r.report; } catch (e) {}
        return { sections: sections, toc: r.toc_html || '', css: r.css || '' };
      });
    });
  }
  // ---------- import ----------
  function sha1(buf) { return crypto.subtle.digest('SHA-1', buf).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }); }
  var ALLOWED = /\.(lilib|html?|epub|pdf|docx|jpe?g|png|webp|bmp|txt|md|fb2|cbz|mobi|azw3?|prc|mp3|m4a|m4b|aac|ogg|opus|wav|flac)$/i;
  // ---------- progress card, photos (camera / gallery) -> OCR book ----------
  var busyUI = function (m, p, c) { try { window.__liBusy && window.__liBusy(m, p, c); } catch (e) {} }, unbusyUI = function () { try { window.__liBusy && window.__liBusy(false); } catch (e) {} }, tickUI = function () { return new Promise(function (r) { setTimeout(r, 60); }); };
  var IMGRE = /\.(jpe?g|png|webp|bmp)$/i;
  function importImages(files, nameHint) {
    var F = window.__FMT; if (!F || !F.imagesToHtml) return Promise.resolve({ err: M('تعذر قراءة الصور في هذه النسخة', 'Could not read the images in this version') });
    var base = nameHint || (files.length === 1 ? baseName(files[0].name) : baseName(files[0].name) + ' (' + files.length + ')');
    return files[0].arrayBuffer().then(sha1).then(function (h) {
      var hash = h + '-' + files.length + '-' + files.reduce(function (a, f) { return a + f.size; }, 0), dup = lib.books.filter(function (b) { return b.hash === hash; })[0]; if (dup) return { dup: dup };
      return (window.__liImportOpts ? window.__liImportOpts(base, 'img').catch(function () { return { tr: '' }; }) : Promise.resolve({ tr: '' })).then(function (o) {
        if (o.skip) return { skipped: true };
        var cx = { stop: false }; busyUI(M('جارٍ تجهيز قراءة النص…', 'Preparing text recognition…'), 0, function () { cx.stop = true; });
        return tickUI().then(function () { return F.imagesToHtml(files, base, function (p, l) { busyUI(l || M('جارٍ القراءة…', 'Reading…'), p, function () { cx.stop = true; }); }, cx); }).then(function (r) {
          var id = 'b' + rid(6), b = { id: id, hash: hash, format: 'epub', orig: 'OCR', file: 'index.html', title: r.title || base, author: '', series: '', rating: 0, hidden: false, want: false, cover: null, added: Date.now(), lastRead: 0, progress: 0, finished: false, readSec: 0, collections: [], bytes: files.reduce(function (a, f) { return a + f.size; }, 0), tpl: false, words: wordCount(r.html), ext: null, annots: [], audio: null };
          if (o.tr) { try { localStorage.setItem('li:' + id + ':li-tr-target:' + id, o.tr); } catch (e) {} }
          return fSet(id + '/index.html', new Blob([r.html], { type: 'text/html' })).then(function () {
            var cv = r.cover; var p = cv ? (b.cover = 'cover.' + cv.ext, fSet(id + '/' + b.cover, cv.blob).then(function () { setCoverURL(b, cv.blob); })) : Promise.resolve();
            return p.then(function () { lib.books.push(b); unbusyUI(); return { book: b }; });
          });
        }).catch(function (e) { unbusyUI(); var m = e && e.message; return { err: m === 'cancel' ? M('أُلغي التحويل', 'Conversion cancelled') : m === 'ocr-missing' ? M('ميزة قراءة النص غير متوفرة في هذه النسخة', 'Text recognition is not available in this version') : m === 'noText' ? M('لم أستطع قراءة نص من الصور. جرّب صورة أوضح وإضاءة أفضل', 'Could not read any text from the images. Try a clearer photo with better light') : e && e.liOcrEngine ? m : M('تعذر تحويل الصور إلى كتاب', 'Could not turn the images into a book') }; });
      });
    });
  }
  function pickCam() {
    return new Promise(function (res) {
      var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.setAttribute('capture', 'environment'); i.style.display = 'none'; document.body.appendChild(i);
      var done = false, fin = function (f) { if (done) return; done = true; try { i.remove(); } catch (e) {} res(f); };
      i.onchange = function () { fin([].slice.call(i.files || [])); }; i.oncancel = function () { fin([]); };
      addEventListener('focus', function once() { setTimeout(function () { if (!done && !(i.files && i.files.length)) fin([]); }, 3500); removeEventListener('focus', once); });
      i.click();
    });
  }
  function scanFlow() {
    var shots = [];
    var next = function () {
      return pickCam().then(function (f) {
        if (!f.length) return shots;
        shots.push(f[0]);
        return (window.__liScanAsk ? window.__liScanAsk(shots.length) : Promise.resolve(false)).then(function (a) { return a === 'cancel' ? [] : a ? next() : shots; });
      });
    };
    return next();
  }
  var INFL = {};
  // ---------- local security state (settings, counters, event log) ----------
  // Three switches only (scan imports / no rule updates / monthly check), counters and a size-limited log. Kept in their own localStorage keys, never in the library database,
  // never in a .lilib or a library backup, and never able to touch the trust keys or the rules version (those live in the security core / native layer).
  var LiSecState = (function () {
    var KS = 'li-secset-v1', KT = 'li-secstat-v1', KL = 'li-seclog-v1', DEF = { scan: true, monthly: false, noUpdate: false }, busy = 0;
    function rd(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : d; } catch (e) { return d; } }
    function wr(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
    function stat() { var t = rd(KT, {}); return { scanned: t.scanned | 0, threats: t.threats | 0, notScanned: t.notScanned | 0, lastScanAt: +t.lastScanAt || 0, lastRules: t.lastRules && typeof t.lastRules === 'object' ? t.lastRules : null, lastRulesOk: t.lastRulesOk && typeof t.lastRulesOk === 'object' ? t.lastRulesOk : null }; }
    return {
      get: function () { var v = rd(KS, {}), o = {}; Object.keys(DEF).forEach(function (k) { o[k] = typeof v[k] === 'boolean' ? v[k] : DEF[k]; }); return o; },
      set: function (p) { var o = LiSecState.get(); Object.keys(DEF).forEach(function (k) { if (p && typeof p[k] === 'boolean') o[k] = p[k]; }); wr(KS, o); return o; },
      stat: stat, busy: function (d) { if (d) busy = Math.max(0, busy + d); return busy; },
      count: function (what) { var t = stat(); if (what === 'scanned') { t.scanned++; t.lastScanAt = Date.now(); } else if (what === 'threat') { t.scanned++; t.threats++; t.lastScanAt = Date.now(); } else if (what === 'notScanned') t.notScanned++; wr(KT, t); },
      rules: function (r, x) { var t = rd(KT, {}); x = x || {}; t.lastRules = { at: Date.now(), r: r, why: typeof x.why === 'string' ? x.why.slice(0, 40) : '' }; if (r === 'ok') t.lastRulesOk = { at: Date.now(), n: x.n | 0, exp: +x.exp || 0, v: x.v | 0 }; wr(KT, t); },
      log: function (t, d) { if (typeof t !== 'string') { return rd(KL, { l: [] }).l || []; } var o = rd(KL, { l: [] }), l = Array.isArray(o.l) ? o.l : []; l.push({ at: Date.now(), t: t.slice(0, 24), d: String(d || '').slice(0, 60) }); while (l.length > 200) l.shift(); wr(KL, { l: l }); },
      clearLog: function () { wr(KL, { l: [] }); }
    };
  })();
  window.LiSecState = LiSecState;
  // ---------- real quarantine ----------
  // A file whose SHA-256 matches a TRUSTED fingerprint is not imported: it is kept, unchanged and inert, in its own IndexedDB store (never opened or executed from there), with its fingerprint, source name,
  // date and reason. Nothing is deleted automatically. Restoring needs the user's explicit approval and re-checks the file first.
  var LiQuar = (function () {
    var DB = 'li-quarantine', DIR = 'quarantine';
    // Android (real Capacitor Filesystem): files and metadata live in the app's private files folder under quarantine/, which the backup rules exclude, apart from the library's IndexedDB.
    // Elsewhere (Windows, desktop browsers, tests): a separate IndexedDB database in the app's own profile (the app's .lilib export never includes it).
    var FS = function () { var f = PL.Filesystem; return (NATIVE() && f && f.readdir && f.writeFile) ? f : null; };
    function open() { return new Promise(function (res, rej) { var r = indexedDB.open(DB, 1); r.onupgradeneeded = function () { r.result.createObjectStore('q', { keyPath: 'id' }); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
    function tx(mode, fn) { return open().then(function (db) { return new Promise(function (res, rej) { var t = db.transaction('q', mode), st = t.objectStore('q'), out = fn(st); t.oncomplete = function () { db.close(); res(out && out.result !== undefined ? out.result : undefined); }; t.onerror = function () { db.close(); rej(t.error); }; }); }); }
    var pub = function (r) { return { id: r.id, name: r.name, size: r.size, sha256: r.sha256, rule: r.rule, why: r.why, at: r.at }; };
    function fput(f, file, meta) { var id = meta.id; return blobToB64(file).then(function (b64) { return f.mkdir({ path: DIR, directory: 'DATA', recursive: true }).catch(function () {}).then(function () { return f.writeFile({ path: DIR + '/' + id + '.bin', data: b64, directory: 'DATA' }); }); }).then(function () { return f.writeFile({ path: DIR + '/' + id + '.json', data: btoa(unescape(encodeURIComponent(JSON.stringify(meta)))), directory: 'DATA' }); }); }
    return {
      backend: function () { return FS() ? 'files' : 'indexeddb'; },
      put: function (file, meta) {
        var id = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), rec = { id: id, name: file.name, size: file.size, sha256: meta.sha256, rule: meta.rule, why: meta.why, at: Date.now() }, f = FS();
        if (f) return fput(f, file, rec).then(function () { if (window.LiSecState) window.LiSecState.log('quarantined', file.name); return id; });
        rec.blob = file.slice(0, file.size, 'application/octet-stream'); return tx('readwrite', function (st) { return st.put(rec); }).then(function () { if (window.LiSecState) window.LiSecState.log('quarantined', file.name); return id; });
      },
      list: function () { var f = FS();
        if (f) return f.readdir({ path: DIR, directory: 'DATA' }).then(function (r) { var ms = (r.files || []).map(function (x) { return typeof x === 'string' ? x : x.name; }).filter(function (n) { return /\.json$/.test(n); });
          return Promise.all(ms.map(function (n) { return f.readFile({ path: DIR + '/' + n, directory: 'DATA' }).then(function (d) { try { return pub(JSON.parse(decodeURIComponent(escape(atob(d.data))))); } catch (e) { return null; } }); })); }, function () { return []; }).then(function (a) { return a.filter(Boolean); });
        return tx('readonly', function (st) { return st.getAll(); }).then(function (a) { return (a || []).map(pub); }); },
      get: function (id) { var f = FS();
        if (f) return LiQuar.list().then(function (l) { var m = l.filter(function (x) { return x.id === id; })[0]; if (!m) return null; return f.readFile({ path: DIR + '/' + id + '.bin', directory: 'DATA' }).then(function (d) { m.blob = b64ToBlob(d.data, 'application/octet-stream'); return m; }); });
        return tx('readonly', function (st) { return st.get(id); }); },
      // explicit user action only
      remove: function (id) { var f = FS();
        if (f) return Promise.all(['.bin', '.json'].map(function (e) { return f.deleteFile({ path: DIR + '/' + id + e, directory: 'DATA' }).catch(function () {}); }));
        return tx('readwrite', function (st) { return st.delete(id); }); },
      // a new scan of the quarantined file (never imports it); the person sees the result before deciding
      recheck: function (id) { return LiQuar.get(id).then(function (r) { if (!r) throw new Error('not-found'); return fileVerdict(new File([r.blob], r.name, { type: '' }), true); }); },
      restore: function (id, approved) {
        if (approved !== true) return Promise.reject(new Error('needs-user-approval'));
        return LiQuar.get(id).then(function (r) { if (!r) throw new Error('not-found'); var f = new File([r.blob], r.name, { type: '' }); f.__liApproved = true;
          return fileVerdict(f, true).then(function (v) { return importFile(f, true).then(function (res) { if (res && res.book) return LiQuar.remove(id).then(function () { return { restored: true, recheck: v.verdict, result: res }; }); return { restored: false, recheck: v.verdict, result: res }; }); }); });
      }
    };
  })();
  window.LiQuar = LiQuar;
  // Whole-file check by content: SHA-256 of the file + its first bytes (not its name). Returns the engine's verdict; "not-scanned" when the engine is unavailable or the file is too large to hash in memory.
  function fileVerdict0(file) {
    if (!(window.LiCore && window.LiCore.available && window.LiCore.available()) || file.size > 60 * 1048576) return Promise.resolve({ verdict: 'not-scanned' });
    return file.arrayBuffer().then(function (buf) { var u = new Uint8Array(buf); return sha256Hex(u).then(function (h) { return window.LiCore.doc({ op: 'sec_scan', entries: [{ name: '(file)', head: hx(u.subarray(0, 512)), sha256: h, size: u.length }] }).then(function (r) { r = r || {}; return { verdict: r.verdict || 'not-scanned', sha256: h, finding: (r.findings || [])[0] }; }); }); }).catch(function () { return { verdict: 'not-scanned' }; });
  }
  // The scan never decides whether a file may be OPENED or imported by itself: it only reports. Setting off, no engine, an error or a very large file all give "not-scanned" (never "safe").
  function fileVerdict(file, force) {
    var S = window.LiSecState; if (!S) return fileVerdict0(file);
    if (!force && !S.get().scan) { S.count('notScanned'); S.log('scan-off', file && file.name); return Promise.resolve({ verdict: 'not-scanned' }); }
    S.busy(1);
    return fileVerdict0(file).then(function (v) {
      S.busy(-1); v = v || { verdict: 'not-scanned' };
      if (v.verdict === 'threat-confirmed') { S.count('threat'); S.log('scan-threat', file && file.name); } else if (v.verdict === 'not-scanned') { S.count('notScanned'); S.log('scan-skipped', file && file.name); } else { S.count('scanned'); S.log('scan-done', file && file.name); }
      return v;
    }, function () { S.busy(-1); S.count('notScanned'); S.log('scan-failed', file && file.name); return { verdict: 'not-scanned' }; });
  }
  function importFile(file, forced) {
    var key = file.name + '|' + file.size + '|' + (forced ? 'f' : ''); if (INFL[key]) return Promise.resolve({ skipped: true });
    INFL[key] = 1; var done = function (r) { delete INFL[key]; return r; };
    return importFile0(file, forced).then(done, function (e) { delete INFL[key]; throw e; });
  }
  var AUDIO_RE = /\.(mp3|m4a|m4b|aac|ogg|oga|opus|wav|flac)$/i;
  var AUDIO_MIME = { mp3: 'audio/mpeg', m4b: 'audio/mp4', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus', flac: 'audio/flac', wav: 'audio/wav' };
  // Audiobooks can be hundreds of MB: the file is never read into memory. Identity = size + 5 sampled 256 KB slices; the file itself is stored as a
  // Blob (IndexedDB copies it outside the JS heap), re-typed by slice() without reading it.
  function sampleHash(file) {
    var n = file.size, K = 262144, parts = [file.slice(0, Math.min(K, n))];
    if (n > K * 4) { [0.25, 0.5, 0.75].forEach(function (f) { var o = Math.floor(n * f); parts.push(file.slice(o, o + K)); }); parts.push(file.slice(n - K, n)); }
    return new Blob(parts).arrayBuffer().then(sha1).then(function (h) { return h + ':' + n; });
  }
  function importAudio(file) {
    var ext = extOf(file.name), mime = file.type && /^audio\//.test(file.type) ? file.type : (AUDIO_MIME[ext] || 'audio/mpeg');
    try { if (!document.createElement('audio').canPlayType(mime)) return Promise.resolve({ err: M('صيغة الصوت هذه (' + ext + ') غير مدعومة على هذا الجهاز: ', 'This audio format (' + ext + ') is not supported on this device: ') + file.name }); } catch (e) {}
    return sampleHash(file).then(function (hash) {
      var dup = lib.books.filter(function (b) { return b.hash === hash; })[0]; if (dup) return { dup: dup };
      var id = 'b' + rid(6), name = 'audio.' + ext;
      var b = { id: id, hash: hash, format: 'audio', file: name, title: baseName(file.name), author: '', series: '', rating: 0, hidden: false, want: false, cover: null, added: Date.now(), lastRead: 0, progress: 0, finished: false, readSec: 0, collections: [], bytes: file.size, tpl: false, words: 0, ext: ext, annots: [], audio: { pos: 0, dur: 0, bm: [] } };
      return fSet(id + '/' + name, file.slice(0, file.size, mime)).then(function () { lib.books.push(b); return { book: b }; });
    }).catch(function (e) { return { err: M('تعذر إضافة الملف الصوتي: ', 'Could not add the audio file: ') + file.name + ' (' + (e && e.message || e) + ')' }; });
  }
  function importFile0(file, forced) {
    if (/\.lilib$/i.test(file.name)) return importPackage(file);
    if (!file.__liApproved && !AUDIO_RE.test(file.name) && ALLOWED.test(file.name)) return fileVerdict(file).then(function (v) {
      if (v.verdict === 'threat-confirmed') return LiQuar.put(file, { sha256: v.sha256, rule: v.finding && v.finding.rule, why: 'trusted fingerprint match' }).then(function (id) { return { quarantined: id, err: M('وُضع الملف في الحجر لأنه يطابق بصمة تهديد موثوقة (لم يُحذف ولم يُفتح): ', 'The file was placed in quarantine because it matches a trusted threat fingerprint (not deleted, not opened): ') + file.name }; });
      return importFile1(file, forced);
    });
    return importFile1(file, forced);
  }
  function importFile1(file, forced) {
    if (!ALLOWED.test(file.name)) return Promise.resolve({ err: M('صيغة غير مدعومة: ', 'Unsupported format: ') + file.name });
    if (AUDIO_RE.test(file.name)) return importAudio(file);
    return file.arrayBuffer().then(function (buf) { return sha1(buf).then(function (hash) {
      var ext = extOf(file.name), dup = ext === 'pdf' ? null : lib.books.filter(function (b) { return b.hash === hash; })[0]; if (dup) return { dup: dup };
      var id = 'b' + rid(6), base = baseName(file.name);
      var b = { id: id, hash: hash, format: 'html', file: 'index.html', title: base, author: '', series: '', rating: 0, hidden: false, want: false, cover: null, added: Date.now(), lastRead: 0, progress: 0, finished: false, readSec: 0, collections: [], bytes: file.size, tpl: false, words: 0, ext: null, annots: [], audio: null };
      var finish = function (cv) { var p = cv ? (b.cover = 'cover.' + cv.ext, fSet(id + '/' + b.cover, cv.blob).then(function () { setCoverURL(b, cv.blob); })) : Promise.resolve(); return p.then(function () { lib.books.push(b); return { book: b }; }); };
      if (/^html?$/.test(ext)) { var html = new TextDecoder('utf-8').decode(buf), m = meta(html, file.name); Object.assign(b, { title: m.title, author: m.author, tpl: /id=["']li-orig-data["']|id=["']toc-list["']/.test(html), words: wordCount(html) }); return fSet(id + '/index.html', new Blob([buf], { type: 'text/html' })).then(function () { return finish(coverFromHtml(html)); }); }
      if (ext === 'epub') return epubToHtml(buf).then(function (r) { try { window.__liLastImpl = r.impl || 'js'; } catch (e) {} Object.assign(b, { format: 'epub', title: r.title, author: r.author, words: wordCount(r.html) }); return fSet(id + '/index.html', new Blob([r.html], { type: 'text/html' })).then(function () { return finish(r.cover); }); }).catch(function () { return { err: M('تعذر استيراد الملف: ', 'Could not import the file: ') + file.name }; });
      var F = window.__FMT, fin = function (r, orig) { return dirPass(r, orig).then(function (r) { return fin0(r, orig); }); }, fin0 = function (r, orig) { try { window.__liLastImpl = r.impl || 'js'; } catch (e) {} Object.assign(b, { format: 'epub', orig: orig, title: r.title || base, author: r.author || '', words: orig === 'CBZ' ? 0 : wordCount(r.html) }); return fSet(id + '/index.html', new Blob([r.html], { type: 'text/html' })).then(function () { return finish(r.cover); }); };
      var bad = function (e) { return { err: (e && e.message === 'drm' ? M('ملف محمي (DRM): ', 'Protected file (DRM): ') : M('تعذر استيراد الملف: ', 'Could not import the file: ')) + file.name }; };
      var setTr = function (o) { if (o && o.tr) { try { localStorage.setItem(ext === 'pdf' && o.mode !== 'html' ? 'li-pdf-tr:' + id : 'li:' + id + ':li-tr-target:' + id, o.tr); /* same key the book page reads (its storage is prefixed per book) */ } catch (e) {} } };
      var askOpts = function () { if (forced) return Promise.resolve(forced); return window.__liImportOpts ? window.__liImportOpts(file.name, ext).catch(function () { return { mode: ext === 'pdf' ? 'pdf' : 'html', tr: '' }; }) : Promise.resolve({ mode: ext === 'pdf' ? 'pdf' : 'html', tr: '' }); };
      var busy = busyUI, unbusy = unbusyUI, tick = tickUI, cxp = null;
      var prog = function (p, l) { busy(l || M('جارٍ تحويل الملف…', 'Converting the file…'), p, cxp ? function () { cxp.stop = true; } : null); };
      var asPdf = function (o) { setTr(o); var head = new TextDecoder('latin1').decode(new Uint8Array(buf, Math.max(0, buf.byteLength - 20000))), info = function (k) { var mm = new RegExp('/' + k + '\\s*\\(([^)]{1,200})\\)').exec(head); return mm ? mm[1].replace(/\\(.)/g, '$1').trim() : ''; }; Object.assign(b, { format: 'pdf', file: 'book.pdf', title: (/^[\x20-\x7E]*$/.test(info('Title')) && info('Title')) || base, author: /^[\x20-\x7E]*$/.test(info('Author')) ? info('Author') : '' }); return fSet(id + '/book.pdf', new Blob([buf], { type: 'application/pdf' })).then(function () { return finish(null); }); };
      if (F && ext === 'docx') return askOpts().then(function (o) { if (o.skip) return { skipped: true }; busy(M('جارٍ تحويل الملف…', 'Converting the file…')); return tick().then(function () { return F.docxToHtml(buf, file.name); }).then(function (r) { setTr(o); return fin(r, 'DOCX'); }).then(function (x) { unbusy(); return x; }, function (e) { unbusy(); return bad(e); }); }).catch(bad);
      if (ext === 'pdf') return askOpts().then(function (o) {
        if (o.skip) return { skipped: true };
        var asHtml = o.mode === 'html' && F && F.pdfToHtml, same = lib.books.filter(function (x) { return x.hash === hash && (asHtml ? x.format !== 'pdf' : x.format === 'pdf'); })[0];
        if (same) return { dup: same };
        if (o.mode !== 'html' || !F || !F.pdfToHtml) return asPdf(o);
        cxp = { stop: false }; busy(M('جارٍ تحويل الملف…', 'Converting the file…'), 0);
        var run = function (ocr) { return F.pdfToHtml(buf, file.name, prog, { ocr: ocr, cancel: cxp }); };
        return tick().then(function () { return run(false); }).catch(function (e) {
          if (!(e && (e.message === 'scanned' || e.message === 'mixed'))) throw e;
          unbusy();
          var ask = window.__liAsk ? window.__liAsk((e.message === 'mixed' ? M('الملف مختلط: ' + e.blank + ' صفحة مصوّرة', 'Mixed file: ' + e.blank + ' scanned pages') : M('الملف مصوّر (صور بلا نص)', 'Scanned file (images without text)')), M('سنقرأ النص من الصفحات بتقنية التعرف على النص (OCR) ثم نحوّله إلى كتاب يمكن ترجمته. تُزال العلامات المائية الفاتحة تلقائياً. قد يستغرق وقتاً (' + (e.pages || '') + ' صفحة)، ويعمل بدون إنترنت.', 'We will read the text from the pages with text recognition (OCR) and turn it into a book that can be translated. Light watermarks are removed automatically. This can take a while (' + (e.pages || '') + ' pages) and works offline.'), M('تحويل إلى نص', 'Convert to text'), M('فتحه كما هو', 'Open as it is')) : Promise.resolve(false);
          return ask.then(function (yes) { if (!yes) { var x = new Error('keep'); throw x; } cxp = { stop: false }; busy(M('جارٍ تجهيز قراءة النص…', 'Preparing text recognition…'), 0); return tick().then(function () { return run(true); }); });
        }).then(function (r) { setTr(o); return fin(r, 'PDF'); }).then(function (x) { unbusy(); return x; }, function (e) {
          unbusy(); var m = e && e.message;
          if (m === 'keep') return asPdf(o);
          if (m === 'cancel') { toast(M('أُلغي التحويل، فُتح الملف كما هو', 'Conversion cancelled. The file was opened as it is')); return asPdf(o); }
          if (m === 'ocr-missing') { toast(M('ميزة قراءة النص غير متوفرة في هذه النسخة، فُتح الملف كما هو', 'Text recognition is not available in this version. The file was opened as it is')); return asPdf(o); }
          if (m === 'noText') { toast(M('تعذّرت قراءة نص من الملف، فُتح كما هو', 'Could not read any text from the file. It was opened as it is')); return asPdf(o); }
          if (e && e.liOcrEngine) { toast(m, 9000); return asPdf(o); }
          return bad(e);
        });
      });
      if (F && (ext === 'txt' || ext === 'md')) return (docOn(ext) && F.textNative ? F.textNative(buf, file.name, ext, docCall).catch(function (e) { if (/empty/.test(String(e && e.message))) throw e; try { console.warn('Document Core (' + ext + ') failed, using the previous converter:', e && e.message); } catch (x) {} return F.txtToHtml(buf, file.name); }) : F.txtToHtml(buf, file.name)).then(function (r) { return fin(r, ext === 'md' ? 'MD' : 'TXT'); }).catch(bad);
      if (F && ext === 'fb2') return F.fb2ToHtml(buf).then(function (r) { return fin(r, 'FB2'); }).catch(bad);
      if (F && ext === 'cbz') return F.cbzImport(buf, id, fSet, file.name).then(function (r) { return fin(r, 'CBZ'); }).catch(function (e) { return fDelPrefix(id + '/').then(function () { return bad(e); }); });
      if (F && /^(mobi|azw3?|prc)$/.test(ext)) return F.mobiToHtml(new Blob([buf])).then(function (r) { return fin(r, ext === 'mobi' || ext === 'prc' ? 'MOBI' : 'AZW3'); }).catch(bad);
      var name = 'audio.' + ext; Object.assign(b, { format: 'audio', file: name, audio: { pos: 0, dur: 0, bm: [] } }); var AMIME = { mp3: 'audio/mpeg', m4b: 'audio/mp4', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus', flac: 'audio/flac', wav: 'audio/wav', weba: 'audio/webm', webm: 'audio/webm' };
      var mime = (file.type && /^audio\//.test(file.type)) ? file.type : (AMIME[ext] || 'application/octet-stream');
      try { var cp = document.createElement('audio').canPlayType(mime); if (!cp) { fDelPrefix(id + '/'); return Promise.resolve({ err: M('صيغة الصوت هذه (' + ext + ') غير مدعومة على هذا الجهاز: ', 'This audio format (' + ext + ') is not supported on this device: ') + file.name }); } } catch (e) {}
      return fSet(id + '/' + name, new Blob([buf], { type: mime })).then(function () { return finish(null); });
    }); }).catch(function () { return { err: M('تعذر استيراد الملف: ', 'Could not import the file: ') + file.name }; });
  }
  // Unified Job Manager (Phase 6): without the manager (older builds, tests) the work simply runs as before
  var NOCTX = { progress: function () { }, tick: function () { return Promise.resolve(); }, isCancelled: function () { return false; }, save: function () { }, cleanup: function () { } };
  function job(spec, fn) { return window.LiJobs ? window.LiJobs.run(spec, fn) : fn(NOCTX); }
  function addMany(files, opts) { return job({ kind: 'import', priority: 'high', heavy: true }, function (ctx) { return addMany0(files, opts, ctx); }); }
  function addMany0(files, opts, ctx) {
    var n = 0, d = 0, errs = [], chain = Promise.resolve(), imgs = files.filter(function (f) { return IMGRE.test(f.name) || /^image\//.test(f.type || ''); });
    if (imgs.length) {
      files = files.filter(function (f) { return imgs.indexOf(f) < 0; });
      if (!(opts && opts.keep)) imgs.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      chain = chain.then(function () { return importImages(imgs, opts && opts.name).then(function (r) { if (r.book) n++; else if (r.dup) d++; else if (r.err) errs.push(r.err); }); });
    }
    var total = files.length + (imgs.length ? 1 : 0), doneN = imgs.length ? 1 : 0;
    files.forEach(function (f) { chain = chain.then(function () { return ctx.tick(); }).then(function () { return importFile(f).then(function (r) { ctx.progress(++doneN, total, 'import'); if (r.book) n++; else if (r.dup) d++; else if (r.err) errs.push(r.err); }); }); });
    return chain.then(function () { return save(true); }).then(function () { push(); if (n) toast(M('أُضيف ' + n + (n === 1 ? ' كتاب' : ' كتب'), 'Added ' + n + (n === 1 ? ' book' : ' books'))); if (d) toast(M('موجود مسبقاً في المكتبة (' + d + ')', 'Already in your library (' + d + ')')); errs.forEach(toast); return lib; });
  }
  function pick(accept, multiple) { return new Promise(function (res) { var i = document.createElement('input'); i.type = 'file'; if (accept) i.accept = accept; i.multiple = !!multiple; i.style.display = 'none'; document.body.appendChild(i); var done = false; i.onchange = function () { done = true; var f = [].slice.call(i.files || []); i.remove(); res(f); }; addEventListener('focus', function once() { setTimeout(function () { if (!done) { i.remove(); res([]); } }, 800); removeEventListener('focus', once); }); i.click(); }); }
  // ---------- Phase 5: storage integrity ----------
  // li-storage (Rust, ops st_*) decides what sizes and hashes mean; WebCrypto measures them. File bytes never cross the bridge.
  var HASH_MAX = 128e6, hashMemo = {};   // above HASH_MAX a file is checked by size only
  function hexOf(ab) { var u = new Uint8Array(ab), o = ''; for (var i = 0; i < u.length; i++) o += (u[i] < 16 ? '0' : '') + u[i].toString(16); return o; }
  // {size, sha256} of a blob; with a store key the answer is remembered while the file is unchanged (size + in-session change counter)
  function measure(blob, key) {
    var m = key && hashMemo[key]; if (m && m.size === blob.size && m.ver === (fVer[key] || 0)) return Promise.resolve({ size: m.size, sha256: m.sha256 });
    var ver = key ? (fVer[key] || 0) : 0;
    var p = (blob.size > HASH_MAX || !(window.crypto && crypto.subtle)) ? Promise.resolve('') : blob.arrayBuffer().then(function (ab) { return crypto.subtle.digest('SHA-256', ab); }).then(hexOf);
    return p.then(function (h) { if (key) hashMemo[key] = { size: blob.size, ver: ver, sha256: h }; return { size: blob.size, sha256: h }; });
  }
  function stOn() { try { return !!(window.LiCore && window.LiCore.available && window.LiCore.available() && window.LiCore.doc && !(window.__liDocOff && window.__liDocOff.st) && localStorage.getItem('li-doc-st') !== 'js'); } catch (e) { return false; } }
  // the same two decisions in plain JS, used only when the core is switched off / unavailable
  var ST_JS = {
    st_check: function (r) { var res = { ok: true, checked: 0, missing: [], truncated: [], mismatch: [], extra: [] }; Object.keys(r.expected).forEach(function (k) { var e = r.expected[k], a = r.actual[k]; if (!a) res.missing.push(k); else if (a.size < e.size) res.truncated.push(k); else if (a.size > e.size || (e.sha256 && a.sha256 && e.sha256.toLowerCase() !== a.sha256.toLowerCase())) res.mismatch.push(k); else res.checked++; }); Object.keys(r.actual).forEach(function (k) { if (!r.expected[k]) res.extra.push(k); }); res.ok = !(res.missing.length || res.truncated.length || res.mismatch.length); return res; },
    st_download: function (r) { var exp = r.expSize || r.declared || 0, st = !r.got ? 'empty' : (r.max && r.got > r.max) ? 'oversize' : (exp && r.got < exp) ? 'incomplete' : (r.expSize && r.got > r.expSize) ? 'oversize' : (r.expSha && r.expSha.toLowerCase() !== String(r.sha256 || '').toLowerCase()) ? 'hash' : 'ok'; return { ok: st === 'ok', status: st }; },
    st_path: function (r) { var bad = [], dup = [], seen = {}; r.names.forEach(function (n) { if (!n || n[0] === '/' || n.indexOf('\\') >= 0 || n.indexOf('\0') >= 0 || /^[a-z]:/i.test(n) || n.split('/').indexOf('..') >= 0) bad.push(n); var l = n.toLowerCase(); if (seen[l]) dup.push(n); seen[l] = 1; }); var max = r.max || 200000; return { ok: !bad.length && !dup.length && r.names.length <= max, count: r.names.length, unsafe: bad, duplicates: dup, tooMany: r.names.length > max }; }
  };
  function stCall(op, req) {
    if (stOn()) { var q = Object.assign({ op: op }, req); return window.LiCore.doc(q).then(function (r) { if (!r || r.error || (r.ok === undefined && !r.status && !r.reuse)) throw new Error('st-core'); return r; }).catch(function () { return ST_JS[op](req); }); }
    return Promise.resolve(ST_JS[op](req));
  }
  function bookRole(b) { return b.format === 'epub' ? 'converted' : 'original'; }   // format 'epub' = the stored file is the converted output; b.hash is the hash of the source file
  // Packs books (full backup or a single shared book) with an additive integrity manifest. library.json and books/<key> are exactly what backups always had.
  function packBooks(books, libJson, ctx) {
    ctx = ctx || NOCTX; var nDone = 0;
    var z = new JSZip(), files = {}, info = {}, missing = 0; z.file('library.json', JSON.stringify(libJson));
    return books.reduce(function (pr, b) { return pr.then(function () { return ctx.tick(); }).then(function () { return fKeys(b.id + '/').then(function (ks) { return ks.reduce(function (p2, k) { return p2.then(function () { return fGet(k).then(function (bl) { if (!bl) { missing++; return; } return measure(bl, k).then(function (m) { z.file('books/' + k, bl); files['books/' + k] = m; }); }); }); }, Promise.resolve()); }).then(function () { info[b.id] = { hash: b.hash, role: bookRole(b), file: b.file || null }; ctx.progress(++nDone, books.length, 'books'); }); }); }, Promise.resolve())
      .then(function () { z.file('integrity.json', JSON.stringify({ v: 1, algo: 'sha256', note: 'files: size + SHA-256 of the stored files; books[].hash is the hash of the ORIGINAL source file, files[] are the stored (converted) output', files: files, books: info })); return z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 1 } }); })
      .then(function (bl) { bl.__missing = missing; return bl; });
  }
  // CRC-32 of a stored entry, for backups written before the manifest existed (the manifest's SHA-256 covers newer ones)
  var CRC_T = null;
  function crcOk(bl, e) { var want = e && e._data && e._data.crc32; if (typeof want !== 'number') return Promise.resolve(true); if (!CRC_T) { CRC_T = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; } }
    return bl.arrayBuffer().then(function (ab) { var u = new Uint8Array(ab), c = 0xFFFFFFFF; for (var i = 0; i < u.length; i++) c = CRC_T[(c ^ u[i]) & 255] ^ (c >>> 8); return ((c ^ 0xFFFFFFFF) >>> 0) === (want >>> 0); }); }
  // Reads a .lilib (old backups, new backups, shared books). Returns { added:[books], merged:n, bad:[{id,title,why}] }.
  function unpack(file, ctx) {
    ctx = ctx || NOCTX; var nDone = 0;
    return JSZip.loadAsync(file).then(function (z) {   // CRC-32 is checked per book below, so one damaged book does not sink the whole backup
      zipGuard(z, 'backup');
      return stCall('st_path', { names: Object.keys(z.files), max: BACKUP_LIMITS.entries }).then(function (pv) {
        if (!pv.ok) throw new Error('zip-paths');
        var lj = z.file('library.json'); if (!lj) throw new Error('no library.json');
        return Promise.all([lj.async('string'), z.file('integrity.json') ? z.file('integrity.json').async('string').catch(function () { return null; }) : Promise.resolve(null)]).then(function (a) {
          var j = JSON.parse(a[0]), man = null; try { man = a[1] ? JSON.parse(a[1]) : null; } catch (e) { man = null; }
          if (man && !(man.files && typeof man.files === 'object')) man = null;   // an old backup has none: CRC-32 is then the only check
          var res = { added: [], merged: 0, bad: [], j: j, verified: !!man };
          return (j.books || []).reduce(function (chain, b) { return chain.then(function () { return ctx.tick(); }).then(function () {
            ctx.progress(++nDone, (j.books || []).length, 'books');
            if (!b || !/^b[0-9a-f]+$/.test(b.id)) return;
            var ex = lib.books.filter(function (x) { return x.hash === b.hash; })[0];
            if (ex) { res.merged++; res.existing = ex; if ((b.lastRead || 0) > (ex.lastRead || 0)) ['progress', 'finished', 'lastRead', 'ext', 'annots', 'audio', 'rating', 'want', 'hidden', 'series', 'readSec'].forEach(function (k) { ex[k] = b[k]; }); return; }
            var pre = 'books/' + b.id + '/', ents = z.file(new RegExp('^' + pre)), bad = function (why) { res.bad.push({ id: b.id, title: b.title || b.id, why: why }); };
            if (b.file && !z.file(pre + b.file)) return bad('missing');
            return ents.reduce(function (p, e) { return p.then(function (acc) { return e.async('blob').then(function (bl) { return (man ? Promise.resolve(true) : crcOk(bl, e)).then(function (good) { if (!good) throw new Error('zip-crc'); return measure(bl); }).then(function (m) { acc.blobs.push([e.name.slice(6), bl]); acc.actual[e.name] = m; return acc; }); }); }); }, Promise.resolve({ blobs: [], actual: {} })).then(function (acc) {
              var expected = {}; if (man) Object.keys(man.files).forEach(function (k) { if (k.indexOf(pre) === 0) expected[k] = man.files[k]; });
              return (man ? stCall('st_check', { expected: expected, actual: acc.actual }) : Promise.resolve({ ok: true })).then(function (c) {
                if (!c.ok) return bad(c.truncated && c.truncated.length ? 'truncated' : c.missing && c.missing.length ? 'missing' : 'mismatch');
                return acc.blobs.reduce(function (p, kv) { return p.then(function () { return fSet(kv[0], kv[1]); }); }, Promise.resolve()).then(function () { lib.books.push(b); res.added.push(b); if (b.cover) return fGet(b.id + '/' + b.cover).then(function (bl) { if (bl) setCoverURL(b, bl); }); }, function () { return fDelPrefix(b.id + '/').then(function () { bad('write'); }); });
              });
            });
          }).catch(function (e) { if (/zip-|CRC|crc|Corrupted|End of data/i.test(String(e && e.message || e))) { res.bad.push({ id: b && b.id, title: b && b.title, why: 'corrupt' }); return fDelPrefix(b.id + '/'); } throw e; }); }, Promise.resolve()).then(function () { return res; });
        });
      });
    });
  }
  // a shared copy of a converted book: the same package format, the book only: no notes, highlights, reading history or collections
  function shareCopy(b) { var c = JSON.parse(JSON.stringify(b)); c.annots = []; c.ext = null; c.audio = null; c.progress = 0; c.finished = false; delete c.finishedAt; c.lastRead = 0; c.readSec = 0; c.listenSec = 0; c.rating = 0; c.want = false; c.hidden = false; c.collections = []; c.order = undefined; return c; }
  function importPackage(file) {
    return unpack(file).then(function (r) {
      return save(true).then(function () {
        if (r.added.length) return { book: r.added[0], count: r.added.length };
        if (r.existing && r.merged) return { dup: r.existing };
        return { err: M('الحزمة تالفة أو غير مكتملة: ', 'The package is damaged or incomplete: ') + file.name };
      });
    }).catch(function (e) { return { err: M('تعذر قراءة الحزمة: ', 'Could not read the package: ') + file.name + ' (' + (e && e.message || e) + ')' }; });
  }
  // EPUB / standalone-HTML output from the reader projection (web-src/epub-writer.js). Built off to the side, checked, and only then handed over.
  function needEpub() { if (window.__EPUB) return Promise.resolve(window.__EPUB); return new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = 'epub-writer.js'; sc.onload = function () { window.__EPUB ? res(window.__EPUB) : rej(new Error('epub-writer')); }; sc.onerror = function () { rej(new Error('epub-writer')); }; document.head.appendChild(sc); }); }
  function buildOut(html, kind, o) {
    return needEpub().then(function (E) {
      if (kind === 'html') return E.toHtml(html, {}).then(function (x) { if (!x || !x.blob || !x.blob.size) throw new Error('empty'); return { blob: x.blob, ext: x.kind === 'zip' ? 'zip' : 'html', report: { missingImages: x.missingImages, removed: x.report.removed, zip: x.kind === 'zip' } }; });
      return E.build(html, o || {}).then(function (x) { return E.verify(x.blob).then(function (v) { if (!v.ok) throw new Error('epub-verify: ' + v.errors.join('; ')); return { blob: x.blob, ext: 'epub', report: { missingImages: x.report.missingImages, removed: x.report.removed, interactive: x.report.interactive } }; }); });
    }).catch(function (e) { toast(M('تعذر إنشاء الملف، لم يُحفظ شيء: ', 'Could not create the file, nothing was saved: ') + (e && e.message || '')); return null; });
  }
  function outNote(r) {
    if (!r) return; var rm = r.removed || {}, live = (rm.scripts || 0) + (rm.forms || 0) + (rm.embeds || 0) + (rm.iframe || 0) + (rm.form || 0) + (rm.script || 0), bits = [];
    if (r.missingImages) bits.push(M('صور غير مضمّنة لم تُنقل: ', 'Images that were not embedded and were left out: ') + r.missingImages);
    if (live) bits.push(M('أُزيلت عناصر تفاعلية (سكربتات أو نماذج أو إطارات).', 'Interactive parts (scripts, forms or frames) were removed.'));
    if (r.zip) bits.push(M('الملف كبير فحُفظ كحزمة ZIP فيها index.html ومجلد images.', 'The book is large, so it was saved as a ZIP with index.html and an images folder.'));
    toast(bits.length ? M('تم الحفظ. ', 'Saved. ') + bits.join(' ') : M('تم حفظ الملف', 'The file was saved'), bits.length ? 9000 : 3000);
  }
  function exportConverted(b, kind, nameOf) {
    return job({ kind: 'export', key: 'export:' + b.id + ':' + kind, priority: 'high', heavy: true }, function (ctx) {
      return fGet(b.id + '/' + b.file).then(function (bl) { return bl.text(); }).then(function (html) {
        var cv = b.cover ? fGet(b.id + '/' + b.cover).catch(function () { return null; }) : Promise.resolve(null);
        return cv.then(function (c) { return buildOut(html, kind, { cover: c, title: b.title, author: b.author, id: b.id + ':' + (b.hash || '') }); });
      });
    }).then(function (o) { if (!o) return; return saveBlob(nameOf(o.ext), o.blob).then(function () { outNote(o.report); }); });
  }
  function saveBlob(name, blob) {
    if (NATIVE() && PL.Filesystem && PL.Share) return blobToB64(blob).then(function (b64) { return PL.Filesystem.writeFile({ path: 'shared/' + name, data: b64, directory: 'CACHE', recursive: true }); }).then(function (r) { return PL.Share.share({ title: name, url: r.uri, dialogTitle: name }); }).catch(function () {});
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); return Promise.resolve();
  }
  // ---------- goals / notifications ----------
  function notify(title, body) { if (NATIVE() && PL.LocalNotifications) { PL.LocalNotifications.requestPermissions().then(function () { return PL.LocalNotifications.schedule({ notifications: [{ id: Math.floor(Math.random() * 1e6) + 10, title: title, body: body, schedule: { at: new Date(Date.now() + 400) } }] }); }).catch(function () {}); } else if (window.Notification && Notification.permission === 'granted') { try { new Notification(title, { body: body }); } catch (e) {} } }
  function syncReminder() {
    if (!(NATIVE() && PL.LocalNotifications)) return; var g = lib.goals, LN = PL.LocalNotifications;
    LN.cancel({ notifications: [{ id: 7001 }] }).catch(function () {});
    if (!g.enabled || !g.remind) return; var p = String(g.remindAt || '20:00').split(':');
    LN.requestPermissions().then(function () { return LN.schedule({ notifications: [{ id: 7001, title: M('وقت القراءة', 'Reading time'), body: M('كتابك ينتظرك — هدف اليوم ' + g.daily + ' دقيقة.', 'Your book is waiting — today’s goal is ' + g.daily + ' min.'), schedule: { on: { hour: +p[0] || 20, minute: +p[1] || 0 }, allowWhileIdle: true } }] }); }).catch(function () {});
  }
  // Reading and listening are recorded separately and automatically (no manual counter, goals on or off).
  function tickGoals(sec, bid, kind) {
    if (!(sec > 0 && sec <= 120)) return lib; kind = kind === 'listen' ? 'listen' : 'read';
    var g = lib.goals, d = today(), b = find(bid), now = Date.now();
    if (kind === 'read') { g.days[d] = (g.days[d] || 0) + sec; if (b) b.readSec = (b.readSec || 0) + sec; }
    else { lib.listenDays = lib.listenDays || {}; lib.listenDays[d] = (lib.listenDays[d] || 0) + sec; if (b) b.listenSec = (b.listenSec || 0) + sec; }
    var ss = lib.sessions = lib.sessions || [], last = ss[ss.length - 1];
    if (last && last.b === bid && last.k === kind && now - last.end < 180000) { last.end = now; last.s += sec; }
    else { ss.push({ b: bid, t: b ? b.title : '', k: kind, d: d, start: now - sec * 1000, end: now, s: sec }); if (ss.length > 400) ss.splice(0, ss.length - 400); }
    if (kind === 'read' && g.enabled && g.days[d] >= g.daily * 60 && g.notified !== d) { g.notified = d; notify(M('أحسنت! 🎉', 'Well done! 🎉'), M('أنجزتَ هدف القراءة اليومي (' + g.daily + ' دقيقة).', 'You reached your daily reading goal (' + g.daily + ' min).')); }
    save(); return lib;
  }
  // Reading-session timer: a local notification fires at the end even if the app is closed; the book is never closed by it.
  window.liTimers = {
    readStart: function (min) { var end = Date.now() + min * 60000; try { localStorage.setItem('li-rtimer', String(end)); } catch (e) {}
      if (NATIVE() && PL.LocalNotifications) PL.LocalNotifications.requestPermissions().then(function () { return PL.LocalNotifications.schedule({ notifications: [{ id: 7002, title: M('انتهت جلسة القراءة', 'Reading session finished'), body: M('أحسنتَ! مرّت ' + min + ' دقيقة من القراءة.', 'Well done! ' + min + ' minutes of reading.'), schedule: { at: new Date(end), allowWhileIdle: true } }] }); }).catch(function () {}); return end; },
    readStop: function () { try { localStorage.removeItem('li-rtimer'); } catch (e) {} if (NATIVE() && PL.LocalNotifications) PL.LocalNotifications.cancel({ notifications: [{ id: 7002 }] }).catch(function () {}); },
    readEnd: function () { try { var v = +localStorage.getItem('li-rtimer'); return v > 0 ? v : 0; } catch (e) { return 0; } }
  };
  // ---------- notes ----------
  function notesOf(b) {
    var rows = [], e = b.ext || {};
    (e.highlights || []).forEach(function (h) { rows.push({ type: M('تظليل', 'Highlight'), text: h.text, note: '', where: h.sectionLabel || '' }); });
    (e.notes || []).forEach(function (n) { rows.push({ type: n.kind === 'experience' ? M('تجربة شخصية', 'Personal reflection') : M('ملاحظة', 'Note'), text: n.selectedText || n.prompt || '', note: n.body || n.text || '', where: n.sectionLabel || '' }); });
    (e.bookmarks || []).forEach(function (m) { rows.push({ type: M('إشارة مرجعية', 'Bookmark'), text: m.text || '', note: '', where: m.sectionLabel || '' }); });
    (b.annots || []).forEach(function (a) { rows.push({ type: a.type === 'bm' ? M('إشارة مرجعية', 'Bookmark') : a.note ? M('ملاحظة', 'Note') : M('تظليل', 'Highlight'), text: a.quote || '', note: a.note || '', where: a.pct != null ? Math.round(a.pct) + '%' : '' }); });
    ((b.audio && b.audio.bm) || []).forEach(function (m) { rows.push({ type: M('إشارة صوتية', 'Audio bookmark'), text: '', note: m.note || '', where: Math.floor(m.t / 60) + ':' + String(Math.floor(m.t % 60)).padStart(2, '0') }); });
    return rows;
  }
  var md = function (b) { var s = '# ' + b.title + '\n' + (b.author ? '_' + b.author + '_\n' : '') + '\n'; notesOf(b).forEach(function (x) { s += '- **' + x.type + '**' + (x.where ? ' (' + x.where + ')' : '') + (x.text ? ': «' + x.text + '»' : '') + (x.note ? '\n  - ' + M('ملاحظتي', 'My note') + ': ' + x.note : '') + '\n'; }); return s + '\n'; };
  // ---------- book frames ----------
  var INJECT_JS = null;
  function getText(url) { if (textCache[url]) return Promise.resolve(textCache[url]); return fetch(url).then(function (r) { return r.text(); }).then(function (t) { return (textCache[url] = t); }); }


  // Measurements of the translation (shown in Translation language packs > Diagnostics): the translator's own numbers from the phone side + the page's timings.
  window.__liTrProf = {};
  // ---- audio export on the phone: the system document picker (user chooses name and place) and the phone's own speech engine as audio data; used by neural/nt-export.js
  (function () {
    var pend = {}, nid = 0, openRes = null;
    function NN() { var n = window.LiNative; return n && n.synthWav && n.expOpen ? n : null; }
    function b64(u8) { var o = '', i; for (i = 0; i < u8.length; i += 0x8000) o += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(o); }
    window.liNativeAvail = function () { return !!NN(); };
    window.__liSynthDone = function (id, data, err) {
      var ids = id === '*' ? Object.keys(pend) : [id];
      ids.forEach(function (k) { var p = pend[k]; if (!p) return; delete pend[k]; if (err || !data) p.no(new Error(err || 'no audio')); else { var bin = atob(data), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); p.ok(u); } });
    };
    window.liNativeSynth = function (text, voice, rate, lang) {
      return new Promise(function (ok, no) { var n = NN(); if (!n) return no({ code: 'nosource' }); var id = 's' + (++nid); pend[id] = { ok: ok, no: no }; try { n.synthWav(id, text, voice || '', +rate || 1, lang || ''); } catch (e) { delete pend[id]; no(e); } });
    };
    window.__liExpOpened = function (shown) { var r = openRes; openRes = null; if (r) r(shown); };
    window.liNativeSink = function (name, ext) {
      return new Promise(function (ok, no) {
        var n = NN(); if (!n) return no({ code: 'nosink' }); openRes = function (shown) {
          if (shown == null) return ok(null);
          ok({ path: String(shown).replace(/^.*[\/:]/, ''), write: function (u8) { return n.expWrite(b64(u8)) ? Promise.resolve() : Promise.reject(new Error('write failed')); }, patch: function (pos, u8) { return n.expPatch(pos, b64(u8)) ? Promise.resolve() : Promise.reject(new Error('write failed')); }, close: function (good) { try { n.expClose(!!good); } catch (e) {} return Promise.resolve(); } });
        };
        try { n.expOpen(name + '.' + ext, ext === 'm4a' ? 'audio/mp4' : ext === 'ogg' ? 'audio/ogg' : 'audio/x-wav'); } catch (e) { openRes = null; no(e); }
      });
    };
  })();
  window.liTrStatsReset = function () { window.__liTrProf = {}; try { window.LiNative && window.LiNative.trStatsReset && window.LiNative.trStatsReset(); } catch (e) {} };
  window.liTrStatsText = function () {
    var out = [], P = window.__liTrProf || {}, S = null; try { S = JSON.parse(window.LiNative.trStats()); } catch (e) {}
    if (S) { var sec = S.mlMs / 1000; out.push('ML Kit requests: ' + S.reqs + '  chars: ' + S.chars + '  failed: ' + S.fail + '  cancelled: ' + S.cancelled);
      out.push('translator time: ' + sec.toFixed(1) + ' s  avg/request: ' + (S.reqs ? Math.round(S.mlMs / S.reqs) : 0) + ' ms  max: ' + S.maxMs + ' ms  first: ' + S.firstMs + ' ms');
      out.push('speed: ' + (sec > 0 ? Math.round(S.chars / sec) : 0) + ' chars/s  (' + (sec > 0 ? Math.round(S.chars / 5.5 / sec * 60) : 0) + ' words/min)  waiting in queue: ' + Math.round(S.queueMs / 1000) + ' s');
      out.push('translator creations: ' + S.inits + ' (' + S.initMs + ' ms)  concurrent: ' + S.conc + '  peak queue: ' + S.peakQueue + '  peak memory (PSS): ' + Math.round(S.peakPssKb / 1024) + ' MB  java heap: ' + Math.round(S.peakJavaKb / 1024) + ' MB'); }
    Object.keys(P).forEach(function (k) { var r = P[k]; if (r && r.n != null) out.push(k + ': ' + r.n + ' x, total ' + Math.round(r.ms) + ' ms, avg ' + (r.n ? Math.round(r.ms / r.n) : 0) + ' ms'); });
    if (P.probe) out.push('mode probe: batch ' + (P.probe.batchMsPerChar == null ? 'n/a' : P.probe.batchMsPerChar.toFixed(2)) + ' ms/char, single ' + (P.probe.singleMsPerChar == null ? 'n/a' : P.probe.singleMsPerChar.toFixed(2)) + ' ms/char, fallbacks ' + Math.round((P.probe.fallbackRate || 0) * 100) + '%');
    try { out.push('request mode: ' + (parent.__liTrMode || localStorage.getItem('li-tr-bm') || 'measuring')); } catch (e) {}
    return out.join('\n');
  };
  window.liTrLog = []; window.liTrDbg = function (m) { var l = window.liTrLog; l.push(new Date().toTimeString().slice(0, 8) + ' ' + m); if (l.length > 80) l.shift(); try { console.log('[li-tr] ' + m); } catch (e) {} };
  window.__liTr = function (id, kind, text) { window.liTrDbg('native -> page ' + (id || '-') + ' ' + kind + (text && kind !== 'ok' ? ': ' + String(text).slice(0, 100) : kind === 'ok' ? ' (' + String(text).length + ' chars)' : '')); ['frame', 'pframe', 'bgframe'].forEach(function (n) { var f = document.getElementById(n); try { f.contentWindow.postMessage({ liTr: 1, id: id, kind: kind, text: text }, '*'); } catch (e) {} }); };
  window.__liTts = function (id, type, a, b) { if (typeof type === 'string' && type.indexOf('diag') === 0) { var er = type.indexOf('diagerr:') === 0, m = type.slice(er ? 8 : 5); window.liTrDbg('TTS ' + (er ? 'ERROR ' : '') + m); if (er && window.liToast && Date.now() - (window.__liDiagT || 0) > 6000) { window.__liDiagT = Date.now(); window.liToast(M('الصوت: ', 'Voice: ') + m.slice(0, 140)); } return; } ['frame', 'pframe'].forEach(function (n) { var f = document.getElementById(n); try { f.contentWindow.postMessage({ liTts: 1, id: id, type: type, a: a, b: b }, '*'); } catch (e) {} }); };
  // Runs INSIDE every book page: (1) saves/shares files the book creates (quote images, backups),
  // (2) rebuilds speechSynthesis on top of the phone's own text-to-speech.
  function TTSX() {
    var N = window.LiNative; if (!N || !N.speak) return;
    var pre = 'u' + Math.floor(Math.random() * 1e6).toString(36) + '_', seq = 0, live = {}, q = [], pend = [], vc = null, ls = [], spkT = null, spkOn = false, batchOk = !!N.speakBatch;
    function note(on) { clearTimeout(spkT); if (on) { if (!spkOn) { spkOn = true; try { parent.postMessage({ liBook: 1, type: 'speak-state', on: true }, '*'); } catch (e) {} } } else spkT = setTimeout(function () { if (!S.speaking && spkOn) { spkOn = false; try { parent.postMessage({ liBook: 1, type: 'speak-state', on: false }, '*'); } catch (e) {} } }, 2500); }
    window.addEventListener('message', function (e) { var d = e.data; if (d && d.liCmd === 'spkstop') { try { S.cancel(); } catch (x) {} try { window.__liDock && window.__liDock.act('sstop'); } catch (x) {} try { window.__liPdfStop && window.__liPdfStop(); } catch (x) {} } });
    function voices() { if (vc) return vc; var a = []; try { a = JSON.parse(N.voices() || '[]'); } catch (e) {} if (!a.length) return []; vc = a.map(function (v) { return { name: v[0], lang: v[1], voiceURI: v[0], localService: true, default: false }; }); return vc; }
    function U(t) { this.text = t === undefined ? '' : String(t); this.lang = ''; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null; this.onstart = this.onend = this.onerror = this.onboundary = this.onpause = this.onresume = null; }
    // Sentences are handed to the phone's own reader in one go (it keeps its queue and goes on by itself while this page sleeps).
    function flush() {
      var a = pend; pend = []; if (!a.length) return;
      var arr = a.map(function (ent) { var u = ent.u; return { id: ent.id, t: u.text, l: u.lang || (u.voice && u.voice.lang) || '', v: u.voice ? u.voice.name : '', r: +u.rate || 1, p: +u.pitch || 1, vo: u.volume == null ? 1 : +u.volume, g: u.__g !== undefined ? String(u.__g) : ent.id, b: u.onboundary ? 1 : 0 }; });
      try { if (batchOk) N.speakBatch(JSON.stringify(arr), false); else arr.forEach(function (o) { N.speak(o.id, o.t, o.l, o.v, o.r, o.p); }); } catch (e) {}
    }
    // A book that reads sentence by sentence starts the next one from a short timer inside its "end" handler. Hidden pages slow timers down
    // (to once a minute after a while), so such short timers started from there run at once instead and the voice never waits.
    var inEnd = false, stOrig = window.setTimeout;
    window.setTimeout = function (f, t) { if (inEnd && typeof f === 'function' && (+t || 0) <= 150) { var a = [].slice.call(arguments, 2); Promise.resolve().then(function () { f.apply(window, a); }); return 0; } return stOrig.apply(window, arguments); };
    var S = { speaking: false, pending: false, paused: false, onvoiceschanged: null, getVoices: voices,
      speak: function (u) { var id = pre + (++seq), ent = { u: u, id: id }; live[id] = ent; q.push(ent); S.speaking = true; note(true); pend.push(ent); if (pend.length === 1) Promise.resolve().then(flush); },
      cancel: function () { live = {}; q = []; pend = []; S.speaking = false; S.paused = false; note(false); try { N.stop(); } catch (e) {} },
      pause: function () { if (!S.speaking || S.paused) return; S.paused = true; try { N.ttsCmd('pause'); } catch (e) {} if (q[0] && q[0].u.onpause) try { q[0].u.onpause({}); } catch (x) {} },
      resume: function () { if (!S.paused) return; S.paused = false; try { N.ttsCmd('resume'); } catch (e) {} if (q[0] && q[0].u.onresume) try { q[0].u.onresume({}); } catch (x) {} },
      addEventListener: function (n, f) { if (n === 'voiceschanged') ls.push(f); }, removeEventListener: function (n, f) { ls = ls.filter(function (x) { return x !== f; }); }, dispatchEvent: function () { return true; } };
    try { Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: U }); Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: function () { return S; } }); } catch (e) { window.SpeechSynthesisUtterance = U; window.speechSynthesis = S; }
    window.addEventListener('message', function (e) {
      var d = e.data; if (!d || !d.liTts) return;
      if (d.type === 'voices') { vc = null; var ev = { type: 'voiceschanged' }; if (S.onvoiceschanged) try { S.onvoiceschanged(ev); } catch (x) {} ls.slice().forEach(function (f) { try { f(ev); } catch (x) {} }); return; }
      if (d.type === 'paused') { if (S.speaking) S.paused = true; return; }
      if (d.type === 'resumed') { S.paused = false; return; }
      var ent = live[d.id]; if (!ent) return; var u = ent.u;
      if (d.type === 'start') { if (u.onstart) try { u.onstart({}); } catch (x) {} }
      else if (d.type === 'boundary') { if (u.onboundary) try { u.onboundary({ charIndex: d.a, charLength: d.b, name: 'word', utterance: u }); } catch (x) {} }
      else { delete live[d.id]; q = q.filter(function (x) { return x !== ent; }); if (!q.length) { S.speaking = false; note(false); } var h = d.type === 'end' ? u.onend : u.onerror; if (h) { inEnd = true; try { h(d.type === 'end' ? {} : { error: 'synthesis-failed' }); } catch (x) {} inEnd = false; } }
    });
  }
  function SHIMX() {
    function send(name, mime, blob) { var r = new FileReader(); r.onload = function () { parent.postMessage({ liBook: 1, type: 'save-file', name: name || 'file', mime: mime || blob.type || '', data: r.result }, '*'); }; r.readAsDataURL(blob); }
    function grab(a) { var h = a.href; fetch(h).then(function (r) { return r.blob(); }).then(function (b) { send(a.getAttribute('download'), b.type, b); }).catch(function () {}); }
    var isDl = function (a) { return a && a.hasAttribute && a.hasAttribute('download') && /^(blob:|data:)/.test(a.href || ''); };
    try { var oc = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (isDl(this)) { grab(this); return; } return oc.apply(this, arguments); }; } catch (e) {}
    document.addEventListener('click', function (e) { var a = e.target && e.target.closest && e.target.closest('a[download]'); if (isDl(a)) { e.preventDefault(); e.stopPropagation(); grab(a); } }, true);
    try {
      navigator.canShare = function (d) { return !!(d && ((d.files && d.files.length) || d.text || d.url || d.title)); };
      navigator.share = function (d) {
        if (d && d.files && d.files.length) { [].forEach.call(d.files, function (f) { send(f.name, f.type, f); }); return Promise.resolve(); }
        if (d && (d.text || d.url)) { parent.postMessage({ liBook: 1, type: 'share-text', text: [d.title, d.text, d.url].filter(Boolean).join('\n') }, '*'); return Promise.resolve(); }
        return Promise.reject(new TypeError('Nothing to share'));
      };
    } catch (e) {}
    // In-page links (#section, relative links) must never navigate the book away to the app itself.
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented) return;
      var a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a) return;
      var raw = a.getAttribute('href') || '';
      if (/^(blob:|data:|mailto:|tel:|javascript:|https?:)/i.test(raw)) return;
      e.preventDefault();
      var h = raw.indexOf('#') >= 0 ? raw.slice(raw.indexOf('#') + 1) : ''; if (!h) return;
      try { h = decodeURIComponent(h); } catch (x) {}
      var el = document.getElementById(h) || document.getElementsByName(h)[0];
      if (el) { try { el.scrollIntoView({ block: 'start' }); } catch (x) { el.scrollIntoView(); } try { history.replaceState(null, '', '#' + encodeURIComponent(h)); } catch (x) {} }
    }, false);
    window.addEventListener('message', function (e) {
      var d = e.data; if (!d || !d.liCmd) return;
      if (d.liCmd === 'toc') {
        var hs = [].slice.call(document.querySelectorAll('.epub-ch h1,.epub-ch h2,main h1,main h2,body > h1,body > h2,body > section > h1,body > section > h2,h1,h2')), seen = [], out = [];
        hs.forEach(function (h) { if (seen.indexOf(h) >= 0 || h.closest('.li-ui,#li-tr-ui,#toc,.bk-toc,.bk-title')) return; seen.push(h); var t = (h.textContent || '').replace(/\s+/g, ' ').trim(); if (!t || t.length > 140 || out.length >= 600) return; if (!h.id) h.id = 'li-h' + out.length; out.push({ t: t, id: h.id, l: h.tagName === 'H1' ? 1 : 2 }); });
        parent.postMessage({ liBook: 1, type: 'toc', items: out }, '*');
      } else if (d.liCmd === 'jump') { var el = document.getElementById(d.id); if (el) { try { el.scrollIntoView({ block: 'start' }); } catch (x) { el.scrollIntoView(); } } }
    });
    // N was never defined in this scope (ReferenceError swallowed): get the bridge explicitly and log any failure.
    try {
      var NB = window.LiNative || (parent && parent.LiNative);
      if (NB && NB.init) NB.init(); else console.warn('LiNative missing in SHIMX: TTS not initialised');
    } catch (e) { console.error('SHIMX N.init failed: ' + e); }
  }

  var TRS = (function () {
    var NAMES = { ar: 'العربية', en: 'English', fr: 'Français', es: 'Español', it: 'Italiano', id: 'Indonesia' };
    var TX = {
      ar: { tfail: 'تعذّرت ترجمة جزء من الصفحة', bbad: 'صفحات تعذّرت ترجمتها', onw: 'سيُرسَل النص الذي تترجمه إلى خدمة جوجل عبر الإنترنت، ولن يبقى على جهازك. هل تريد تفعيل الترجمة عبر الإنترنت؟', pk: 'حزم لغات الترجمة', bulk: 'ترجمة الكتاب كاملاً', bulkp: 'جارٍ ترجمة الكتاب', pdfx: 'حفظ الترجمة كملف PDF جديد', pdfp: 'جارٍ إنشاء الملف', pdfok: 'أُضيف الملف المترجم إلى مكتبتك', pdfno: 'تعذّر إنشاء الملف', hq: 'الترجمة بنموذج الذكاء (متقدم: أبطأ، ويحتاج تنزيل النموذج مرة واحدة)', toh: 'تحويل إلى كتاب HTML', on: 'دقة أعلى عبر الإنترنت (يرسل النص إلى Google)', tr: 'ترجمة', sh: 'حفظ الترجمة كملف HTML', sp: 'حفظ الترجمة كملف PDF', se: 'حفظ الترجمة كملف EPUB', wait: 'الترجمة لم تكتمل بعد، انتظر قليلاً', orig: 'الأصل', prep: 'تجهيز اللغة (مرة واحدة)…', work: 'جارٍ الترجمة', mt: 'ترجمة آلية', fail: 'تعذرت الترجمة. اتصل بالإنترنت مرة واحدة لتحميل اللغة.', scan: 'هذا الملف صور ممسوحة بلا نص، فلا يمكن ترجمته', hl: 'التظليل متاح على النص الأصلي فقط' },
      en: { tfail: 'Could not translate part of page', bbad: 'pages failed', onw: 'The text you translate will be sent to Google over the internet and will leave your device. Turn on online translation?', pk: 'Translation language packs', bulk: 'Translate the whole book', bulkp: 'Translating the book', pdfx: 'Save translation as a new PDF', pdfp: 'Building the PDF', pdfok: 'Translated PDF added to your library', pdfno: 'Could not build the PDF', hq: 'Translate with the AI model (advanced: slower, needs a one-time model download)', toh: 'Convert to HTML book', on: 'Higher accuracy online (sends text to Google)', tr: 'Translate', sh: 'Save translation as HTML', sp: 'Save translation as PDF', se: 'Save translation as EPUB', wait: 'Translation is not finished yet', orig: 'Original', prep: 'Preparing language (one time)…', work: 'Translating', mt: 'Machine translation', fail: 'Translation failed. Connect to the internet once to download the language.', scan: 'This PDF is scanned images with no text, so it can’t be translated', hl: 'Highlighting works on the original text only' },
      fr: { tfail: 'Impossible de traduire une partie de la page', bbad: 'pages en échec', onw: 'Le texte traduit sera envoyé à Google via Internet et quittera votre appareil. Activer la traduction en ligne ?', pk: 'Packs de langues de traduction', bulk: 'Traduire tout le livre', bulkp: 'Traduction du livre', pdfx: 'Enregistrer la traduction en nouveau PDF', pdfp: 'Création du PDF', pdfok: 'PDF traduit ajouté à votre bibliothèque', pdfno: 'Impossible de créer le PDF', hq: 'Traduire avec le modèle d’IA (avancé : plus lent, téléchargement unique du modèle)', toh: 'Convertir en livre HTML', on: 'Précision accrue en ligne (envoie le texte à Google)', tr: 'Traduire', sh: 'Enregistrer la traduction en HTML', sp: 'Enregistrer la traduction en PDF', se: 'Enregistrer la traduction en EPUB', wait: 'La traduction n’est pas terminée', orig: 'Original', prep: 'Préparation de la langue (une fois)…', work: 'Traduction', mt: 'Traduction automatique', fail: 'Échec. Connectez-vous une fois à Internet pour télécharger la langue.', scan: 'Ce PDF est fait d’images sans texte : traduction impossible', hl: 'Le surlignage ne fonctionne que sur le texte original' },
      es: { tfail: 'No se pudo traducir parte de la página', bbad: 'páginas con error', onw: 'El texto que traduzcas se enviará a Google por Internet y saldrá de tu dispositivo. ¿Activar la traducción en línea?', pk: 'Paquetes de idiomas de traducción', bulk: 'Traducir todo el libro', bulkp: 'Traduciendo el libro', pdfx: 'Guardar la traducción como PDF nuevo', pdfp: 'Creando el PDF', pdfok: 'PDF traducido añadido a tu biblioteca', pdfno: 'No se pudo crear el PDF', hq: 'Traducir con el modelo de IA (avanzado: más lento, requiere descargar el modelo una vez)', toh: 'Convertir en libro HTML', on: 'Mayor precisión en línea (envía el texto a Google)', tr: 'Traducir', sh: 'Guardar la traducción como HTML', sp: 'Guardar la traducción como PDF', se: 'Guardar la traducción como EPUB', wait: 'La traducción aún no ha terminado', orig: 'Original', prep: 'Preparando el idioma (una vez)…', work: 'Traduciendo', mt: 'Traducción automática', fail: 'Falló. Conéctate a Internet una vez para descargar el idioma.', scan: 'Este PDF son imágenes escaneadas sin texto; no se puede traducir', hl: 'El subrayado solo funciona en el texto original' },
      it: { tfail: 'Impossibile tradurre parte della pagina', bbad: 'pagine non tradotte', onw: 'Il testo tradotto verrà inviato a Google tramite Internet e uscirà dal dispositivo. Attivare la traduzione online?', pk: 'Pacchetti lingua di traduzione', bulk: 'Traduci tutto il libro', bulkp: 'Traduzione del libro', pdfx: 'Salva la traduzione come nuovo PDF', pdfp: 'Creazione del PDF', pdfok: 'PDF tradotto aggiunto alla libreria', pdfno: 'Impossibile creare il PDF', hq: 'Traduci con il modello di IA (avanzato: più lento, richiede il download del modello una volta)', toh: 'Converti in libro HTML', on: 'Maggiore precisione online (invia il testo a Google)', tr: 'Traduci', sh: 'Salva la traduzione come HTML', sp: 'Salva la traduzione come PDF', se: 'Salva la traduzione come EPUB', wait: 'La traduzione non è ancora terminata', orig: 'Originale', prep: 'Preparazione della lingua (una volta)…', work: 'Traduzione', mt: 'Traduzione automatica', fail: 'Non riuscita. Connettiti a Internet una volta per scaricare la lingua.', scan: 'Questo PDF è fatto di immagini senza testo: non si può tradurre', hl: 'L’evidenziazione funziona solo sul testo originale' },
      id: { tfail: 'Sebagian halaman tidak dapat diterjemahkan', bbad: 'halaman gagal', onw: 'Teks yang diterjemahkan akan dikirim ke Google melalui internet dan keluar dari perangkat Anda. Aktifkan terjemahan online?', pk: 'Paket bahasa terjemahan', bulk: 'Terjemahkan seluruh buku', bulkp: 'Menerjemahkan buku', pdfx: 'Simpan terjemahan sebagai PDF baru', pdfp: 'Membuat PDF', pdfok: 'PDF terjemahan ditambahkan ke pustaka', pdfno: 'Gagal membuat PDF', hq: 'Terjemahkan dengan model AI (lanjutan: lebih lambat, perlu unduh model sekali)', toh: 'Ubah ke buku HTML', on: 'Akurasi lebih tinggi online (mengirim teks ke Google)', tr: 'Terjemahkan', sh: 'Simpan terjemahan sebagai HTML', sp: 'Simpan terjemahan sebagai PDF', se: 'Simpan terjemahan sebagai EPUB', wait: 'Terjemahan belum selesai', orig: 'Asli', prep: 'Menyiapkan bahasa (sekali saja)…', work: 'Menerjemahkan', mt: 'Terjemahan mesin', fail: 'Gagal. Sambungkan internet sekali untuk mengunduh bahasa.', scan: 'PDF ini berupa gambar pindaian tanpa teks, sehingga tidak bisa diterjemahkan', hl: 'Penyorotan hanya berfungsi pada teks asli' }
    };
    return { NAMES: NAMES, TX: TX };
  })();
  // Runs INSIDE every book page: translates the visible text in place (markup, links and layout stay as they are).
  // Text helpers shared by the book translator and the PDF translator (injected into the page as window.__TRU).
  function TRU() {
    var ABBR = /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|cf|al|Inc|Ltd|Co|Vol|pp|ca|approx|Fig|Eq|No|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|e\.g|i\.e|Mme|Mlle|M|Sra|Sr|Sig|Dott|Ing)\.$/i;
    function sentences(t) {
      var out = [], re = /([.!?؟…]+["'”’»)\]]*)\s+(?=\S)/g, last = 0, m;
      while ((m = re.exec(t))) {
        var end = m.index + m[1].length, head = t.slice(last, end), nxt = t.charAt(m.index + m[0].length);
        if (m[1].charAt(0) === '.') {
          if (ABBR.test(head) || /(?:^|[\s(])\p{Lu}\.$/u.test(head) || /^\(?\d{1,3}[.)]$/.test(head.trim())) continue;
          if (/^[a-zà-ÿ]/.test(nxt)) continue;
        }
        out.push(head); last = m.index + m[0].length;
      }
      out.push(t.slice(last));
      return out.filter(function (x) { return x.trim(); });
    }
    function splitLong(s, max) {
      if (s.length <= max * 1.5) return [s];
      var parts = s.match(/[^;:؛]+[;:؛]?\s*/g) || [s], res = [], cur = '';
      parts.forEach(function (p) {
        if (p.length > max * 1.5) { var sub = p.match(/[^,،]+[,،]?\s*/g) || [p]; sub.forEach(function (q) { if (cur && (cur + q).length > max) { res.push(cur); cur = q; } else cur += q; }); }
        else if (cur && (cur + p).length > max) { res.push(cur); cur = p; } else cur += p;
      });
      if (cur) res.push(cur);
      var out = []; res.forEach(function (r) { while (r.length > max * 2) { var cut = r.lastIndexOf(' ', max * 1.5); if (cut < max * 0.5) cut = max; out.push(r.slice(0, cut)); r = r.slice(cut); } out.push(r); });
      return out;
    }
    // Break a paragraph into pieces of about `max` characters that end at sentence boundaries.
    function chunks(text, max) {
      max = max || 380; var out = [], cur = '';
      sentences(text.replace(/\s+/g, ' ').trim()).forEach(function (s) {
        splitLong(s, max).forEach(function (x) { x = x.trim(); if (!x) return; if (cur && (cur + ' ' + x).length > max) { out.push(cur); cur = x; } else cur = cur ? cur + ' ' + x : x; });
      });
      if (cur) out.push(cur);
      return out;
    }
    // Tidy a machine translation so it reads like the original was typeset: spacing, punctuation, digits, no stray final full stop.
    function clean(out, orig, tgt) {
      var s = String(out || '').replace(/\s+/g, ' ').trim();
      s = s.replace(/\s+([.,;:!?،؛؟…%)\]»])/g, '$1').replace(/([(\[«])\s+/g, '$1');
      if (tgt === 'ar') {
        s = s.replace(/(?<=[؀-ۿ])\s*,/g, '،').replace(/(?<=[؀-ۿ])\s*\?/g, '؟').replace(/(?<=[؀-ۿ])\s*;/g, '؛');
        s = s.replace(/(?<=[؀-ۿ] ?)"([^"]+)"/g, '«$1»');
      } else s = s.replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); }).replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); }).replace(/،/g, ',').replace(/؟/g, '?').replace(/؛/g, ';');
      var o = String(orig || '').trim();
      if (o && !/[.!?؟…:;"”»)\]]$/.test(o) && o.length < 140) s = s.replace(/[.。]+$/, '');   // headings and list items do not gain a full stop
      if (o && /^\p{Lu}/u.test(o) && tgt !== 'ar') s = s.charAt(0).toUpperCase() + s.slice(1);
      return s;
    }
    // ---- requests to the phone's translator: small pieces are sent together (fewer, bigger requests), but only when the measurement on THIS phone says it is faster
    // (the first requests are sent both ways and the milliseconds per character that the translator itself reports are compared), only when the translator keeps the
    // line breaks (the answer is checked: same number of parts, otherwise each piece is asked again on its own), and never across languages.
    function mkQ(N) {
      var BCH = 900, BMAX = 12, PROBE_B = 6, PROBE_S = 10, SEP = '\n\n', P = null;
      try { P = parent.__liTrProf || null; } catch (e) {}
      var add = function (k, ms, n) { if (!P) return; var r = P[k] || (P[k] = { ms: 0, n: 0 }); r.ms += ms; r.n += (n == null ? 1 : n); };
      var mem = null; try { mem = parent.__liTrMode || null; } catch (e) {}
      var saved = null; try { saved = localStorage.getItem('li-tr-bm'); } catch (e) {}
      var Q = { items: [], out: {}, seq: 0, mode: (mem || saved) === 's' ? 's' : (mem || saved) === 'b' ? 'b' : 'probeB', ph: { n: 0, s0: null }, res: {}, batchN: 0, fb: 0, add: add };
      function stats() { try { return JSON.parse(N.trStats()); } catch (e) { return null; } }
      function setMode(m, why) { Q.mode = m; try { parent.__liTrMode = m === 's' || m === 'b' ? m : parent.__liTrMode; } catch (e) {} if (m === 's' || m === 'b') { try { localStorage.setItem('li-tr-bm', m); } catch (e) {} } try { parent.liTrDbg('request mode -> ' + m + (why ? ' (' + why + ')' : '')); } catch (e) {} }
      var batching = function () { return Q.mode === 'b' || Q.mode === 'probeB'; };
      // how many pieces a page may keep in flight (a batch is several pieces)
      Q.win = function (n) { return batching() ? n * 4 : n; };
      Q.low = function (n) { return batching() ? Math.floor(n * 4 / 2) : n - 1; };   // refill when the number in flight is at or below this (a batch needs several pieces at once)
      function phaseDone(kind) {
        if (Q.mode !== 'probeB' && Q.mode !== 'probeS') return;
        if (Q.mode === 'probeB' && kind !== 'b') return; if (Q.mode === 'probeS' && kind !== 's') return;
        Q.ph.n++; var lim = Q.mode === 'probeB' ? PROBE_B : PROBE_S; if (Q.ph.n < lim) return;
        var s1 = stats(), s0 = Q.ph.s0, mpc = (s1 && s0 && s1.chars > s0.chars) ? (s1.mlMs - s0.mlMs) / (s1.chars - s0.chars) : null;
        if (Q.mode === 'probeB') { Q.res.b = mpc; Q.mode = 'probeS'; Q.ph = { n: 0, s0: s1 }; try { parent.liTrDbg('probe batch: ' + (mpc == null ? 'n/a' : mpc.toFixed(2) + ' ms/char') + ' fallbacks ' + Q.fb + '/' + Q.batchN); } catch (e) {} return; }
        Q.res.s = mpc; var bad = Q.batchN ? Q.fb / Q.batchN : 0, useB = bad <= 0.2 && (Q.res.b != null && Q.res.s != null ? Q.res.b <= Q.res.s * 0.92 : false);
        try { parent.__liTrProf && (parent.__liTrProf.probe = { batchMsPerChar: Q.res.b, singleMsPerChar: Q.res.s, fallbackRate: bad }); } catch (e) {}
        setMode(useB ? 'b' : 's', 'batch ' + (Q.res.b == null ? 'n/a' : Q.res.b.toFixed(2)) + ' vs single ' + (Q.res.s == null ? 'n/a' : Q.res.s.toFixed(2)) + ' ms/char, fallback ' + Math.round(bad * 100) + '%');
      }
      function direct(it, fb) { var o = { t0: Date.now(), chars: it.core.length, kind: 's', fb: !!fb }; Q.out[it.id] = o; N.translate(it.id, it.core, it.src, it.tgt); }
      Q.send = function (id, core, src, tgt) { Q.items.push({ id: id, core: core, src: src, tgt: tgt }); };
      Q.flush = function () {
        var its = Q.items; Q.items = []; if (!its.length) return;
        if (Q.mode === 'probeB' && !Q.ph.s0) Q.ph.s0 = stats();
        if (Q.mode === 'probeS' && !Q.ph.s0) Q.ph.s0 = stats();
        if (!batching()) { its.forEach(function (it) { direct(it); }); return; }
        var cur = [], len = 0, go = function () { if (!cur.length) return; if (cur.length === 1) direct(cur[0]); else { var bid = 'B' + (BG0() + (++Q.seq)); Q.out[bid] = { t0: Date.now(), chars: len, kind: 'b', items: cur, batch: true }; N.translate(bid, cur.map(function (x) { return x.core; }).join(SEP), cur[0].src, cur[0].tgt); Q.batchN++; } cur = []; len = 0; };
        its.forEach(function (it) { if (cur.length && (len + it.core.length + SEP.length > BCH || cur.length >= BMAX || cur[0].src !== it.src || cur[0].tgt !== it.tgt)) go(); cur.push(it); len += it.core.length + SEP.length; });
        go();
      };
      function BG0() { return (window.name === 'li-bg' ? 'g' : 'r'); }
      // Called for every answer from the phone. Returns true when it was a batch (it delivers the parts itself through deliver(id, kind, text)).
      Q.intercept = function (d, deliver) {
        var o = Q.out[d.id]; if (!o) return false; delete Q.out[d.id]; add('roundTrip', Date.now() - o.t0, 1);
        if (!o.batch) { phaseDone('s'); return false; }
        var parts = d.kind === 'ok' && d.text ? String(d.text).split(/\n\s*\n|\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x; }) : null;
        if (parts && parts.length === o.items.length) { phaseDone('b'); o.items.forEach(function (it, i) { deliver({ liTr: 1, id: it.id, kind: 'ok', text: parts[i] }); }); return true; }
        Q.fb++; phaseDone('b');   // the translator did not keep the pieces apart (or failed): each piece is asked again on its own
        if (Q.batchN >= 4 && Q.fb / Q.batchN > 0.3 && batching()) setMode('s', 'too many answers could not be split: ' + Q.fb + '/' + Q.batchN);
        o.items.forEach(function (it) { if (!Q.alive || Q.alive(it.id)) direct(it, true); }); return true;
      };
      Q.cancelAll = function () { var ids = Object.keys(Q.out); Q.items = []; Q.out = {}; if (ids.length) { try { N.cancelPending && N.cancelPending(JSON.stringify(ids)); } catch (e) {} } };
      return Q;
    }
    window.__TRU = { sentences: sentences, chunks: chunks, clean: clean, mkQ: mkQ };
  }

  function TRX() {
    var N = window.LiNative; if (!N || !N.translate) return;
    var UI = window.__TRS.UI || (window.__LI && window.__LI.ui) || 'ar';
    var NAMES = window.__TRS.NAMES, TX = window.__TRS.TX, U = window.__TRU, BID = window.__TRS.ID || '';
    var L = function (k) { return (TX[UI] || TX.en)[k]; };
    var STOP = { id: [' yang ', ' dan ', ' di ', ' untuk ', ' dengan ', ' ini ', ' itu ', ' dari '], fr: [' le ', ' la ', ' les ', ' des ', ' et ', ' est ', ' une ', ' que '], es: [' el ', ' los ', ' las ', ' que ', ' una ', ' por ', ' con ', ' para '], it: [' il ', ' che ', ' della ', ' una ', ' per ', ' non ', ' sono ', ' con '], en: [' the ', ' and ', ' of ', ' to ', ' is ', ' in ', ' that ', ' with '] };
    var BLK = {}; 'P,LI,H1,H2,H3,H4,H5,H6,BLOCKQUOTE,FIGCAPTION,TD,TH,DT,DD,DIV,SECTION,ARTICLE,ASIDE,CAPTION,SUMMARY,PRE,HEADER,FOOTER,NAV,UL,OL,TABLE,TR,FORM,FIELDSET,MAIN,BODY'.split(',').forEach(function (t) { BLK[t] = 1; });
    function skip(p) { return !p || p.closest('script,style,noscript,pre,code,svg,textarea,input,select,option,#li-tr-ui,[translate="no"],[data-notranslate]'); }
    function textNodes() { var out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n; while ((n = w.nextNode())) { var v = n.__o !== undefined ? n.__o : n.nodeValue; if (/\p{L}/u.test(v) && !/^\s*(?:https?:\/\/|www\.)\S+\s*$/i.test(v) && !skip(n.parentElement)) out.push(n); } return out; }
    function blockOf(n) { var e = n.parentElement; while (e && !BLK[e.tagName]) e = e.parentElement; return e || document.body; }
    function ov(n) { return n.__o !== undefined ? n.__o : n.nodeValue; }
    function brBetween(a, b) { try { var r = document.createRange(); r.setStartAfter(a); r.setEndBefore(b); return !!r.cloneContents().querySelector('br'); } catch (e) { return false; } }
    function bodyText() { return textNodes().map(ov).join(' '); }   // not innerText: it is empty while the page is hidden
    function detect() {
      var body = bodyText(), s = (body.slice(0, 2500) + ' ' + body.slice(Math.floor(body.length / 2), Math.floor(body.length / 2) + 2500)), ar = (s.match(/[؀-ۿ]/g) || []).length, lt = (s.match(/[A-Za-z]/g) || []).length;
      if (ar > lt) return 'ar';
      var low = ' ' + s.toLowerCase().replace(/[^a-zàâçéèêëîïôûùüÿñáíóúäöß\s]/g, ' ').replace(/\s+/g, ' ') + ' ', best = 'en', bs = -1;
      Object.keys(STOP).forEach(function (k) { var c = 0; STOP[k].forEach(function (w) { c += low.split(w).length - 1; }); if (c > bs && c > 0) { bs = c; best = k; } });
      return best;
    }
    function getSrc() { if (!SRC && bodyText().length > 200) SRC = detect(); return SRC || detect(); }
    var Q = U.mkQ(N), PF = function (k, ms, n) { Q.add(k, ms, n); };
    var SRC = null, state = { tgt: null, run: 0, total: 0, done: 0, failed: false, errs: 0, bad: 0 }, pend = {}, seq = 0, inflight = 0, queue = [], units = [];
    var key = 'li-tr-target:' + BID, saved = null; try { saved = localStorage.getItem(key); } catch (e) {}
    // ---- cache (per book, on this device); "2|" marks the paragraph-level format
    var db = null, dbq = [];
    try { var rq = indexedDB.open('li-tr', 1); rq.onupgradeneeded = function () { rq.result.createObjectStore('c'); }; rq.onsuccess = function () { db = rq.result; dbq.forEach(function (f) { f(); }); dbq = []; }; rq.onerror = function () { db = false; dbq.forEach(function (f) { f(); }); dbq = []; }; } catch (e) { db = false; }
    function h(s) { var x = 5381; for (var i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return (x >>> 0).toString(36) + '.' + s.length; }
    function cget(k, cb) { var go = function () { if (!db) return cb(null); try { var r = db.transaction('c').objectStore('c').get(k); r.onsuccess = function () { cb(r.result || null); }; r.onerror = function () { cb(null); }; } catch (e) { cb(null); } }; db === null ? dbq.push(go) : go(); }
    var wq = [];   // finished pieces are written to the saved copy in groups (one transaction), not one by one
    function cflush() { if (!wq.length || !db) { if (!db) wq = []; return; } var a = wq; wq = []; var t0 = Date.now(); try { var tx = db.transaction('c', 'readwrite'), st = tx.objectStore('c'); a.forEach(function (x) { st.put(x[1], x[0]); }); tx.oncomplete = function () { PF('cacheWrite', Date.now() - t0, a.length); }; } catch (e) {} }
    function cput(k, v) { wq.push([k, v]); if (wq.length >= 16) cflush(); }
    try { addEventListener('pagehide', cflush); document.addEventListener('visibilitychange', function () { if (document.hidden) cflush(); }); } catch (e) {}
    function cmany(keys, cb) {
      var go = function () {
        if (!db || !keys.length) return cb({});
        try { var st = db.transaction('c').objectStore('c'), out = {}, n = keys.length, one = function () { if (--n === 0) cb(out); };
          keys.forEach(function (k) { var r = st.get(k); r.onsuccess = function () { if (r.result) out[k] = r.result; one(); }; r.onerror = one; });
        } catch (e) { cb({}); }
      };
      if (db !== null) go(); else dbq.push(go);   // db === false: no saved copy available, go() then answers at once (it used to wait forever)
    }
    // ---- UI
    var ui = document.createElement('div'); ui.id = 'li-tr-ui'; ui.setAttribute('translate', 'no');
    ui.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483000;font:600 13px/1.2 system-ui,sans-serif;direction:ltr';
    var btn = document.createElement('button'); btn.type = 'button'; btn.setAttribute('aria-label', L('tr'));
    btn.style.cssText = 'min-width:42px;height:42px;padding:0 12px;border-radius:21px;border:1px solid rgba(176,141,87,.8);background:rgba(29,43,51,.88);color:#f5eedd;font:700 15px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);touch-action:manipulation';
    btn.textContent = 'A文'; ui.appendChild(btn);
    var menu = document.createElement('div'); menu.style.cssText = 'display:none;position:absolute;bottom:50px;left:0;min-width:170px;background:#fbf7ec;color:#1d2b33;border:1px solid #d9cdb0;border-radius:14px;padding:6px;box-shadow:0 8px 24px rgba(0,0,0,.25)'; ui.appendChild(menu);
    var tip = document.createElement('div'); tip.style.cssText = 'display:none;position:absolute;bottom:50px;left:0;width:max-content;max-width:78vw;line-height:1.4;background:rgba(29,43,51,.92);color:#f5eedd;border-radius:10px;padding:7px 11px;font:600 12px system-ui,sans-serif'; ui.appendChild(tip);
    var tipT = 0; function say(t, ms) { tip.textContent = t; tip.style.display = 'block'; clearTimeout(tipT); if (ms) tipT = setTimeout(function () { tip.style.display = 'none'; }, ms); }
    function mount() { if (document.body && !ui.parentNode) document.body.appendChild(ui); }
    if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
    // ---- plan: paragraphs (not loose text pieces) are what gets translated
    function plan() {
      var groups = [], map = new Map();
      textNodes().forEach(function (n) { var b = blockOf(n), g = map.get(b); if (!g) { g = { b: b, nodes: [] }; map.set(b, g); groups.push(g); } g.nodes.push(n); });
      var out = [];
      groups.forEach(function (g) {
        var runs = [], cur = [];
        g.nodes.forEach(function (n, i) { if (i && brBetween(g.nodes[i - 1], n)) { runs.push(cur); cur = []; } cur.push(n); });
        if (cur.length) runs.push(cur);
        runs.forEach(function (ns) {
          var inLink = ns.some(function (n) { return n.parentElement && n.parentElement.closest('a[href]'); });
          var parts = ns.length > 1 && inLink ? ns.map(function (n) { return [n]; }) : [ns];   // links inside a sentence keep their own text
          parts.forEach(function (p) {
            var text = p.map(ov).join('').replace(/\s+/g, ' ').trim(); if (!text) return;
            var main = p.filter(function (n) { return n.parentElement === g.b; }).sort(function (a, b) { return ov(b).length - ov(a).length; })[0] || p.slice().sort(function (a, b) { return ov(b).length - ov(a).length; })[0];
            out.push({ b: g.b, nodes: p, main: main, text: text, chunks: U.chunks(text, 380), res: [], left: 0 });
          });
        });
      });
      return out;
    }
    function align(b) {
      if (b.hasAttribute('data-li-dir')) return;
      b.setAttribute('data-li-dir', b.hasAttribute('dir') ? b.getAttribute('dir') : '\u0000'); b.setAttribute('dir', 'auto');
      try { var ta = getComputedStyle(b).textAlign; if (ta === 'left' || ta === 'right') { b.setAttribute('data-li-ta', b.style.textAlign || '\u0000'); b.style.textAlign = 'start'; } } catch (e) {}
    }
    function applyUnit(u) {
      var tr = u.chunks.map(function (c, i) { return u.res[i] != null ? u.res[i] : c; }).join(' ');
      u.nodes.forEach(function (n) { if (n.__o === undefined) n.__o = n.nodeValue; });
      var o = u.main.__o, lead = (o.match(/^\s*/) || [''])[0], trail = (o.match(/\s*$/) || [''])[0];
      u.nodes.forEach(function (n) { if (n !== u.main) n.nodeValue = ''; });
      u.main.nodeValue = lead + tr + trail; align(u.b);
    }
    function progress() { var p = state.total ? Math.min(state.done >= state.total ? 100 : 99, Math.floor(state.done / state.total * 100)) : 100; btn.textContent = state.done >= state.total ? 'A文' : p + '%'; if (state.done >= state.total) { btn.style.background = 'rgba(93,101,64,.95)'; if (state.quiet) { state.quiet = false; reveal(); } else say(state.bad ? L('tfail') + ': ' + state.bad + ' ⚠ / ' + (state.total - state.bad) + ' ✓ · ' + NAMES[state.tgt] : L('mt') + ' · ' + NAMES[state.tgt], state.bad ? 9000 : 3500); } }
    function finishChunk(job, text, ok) {
      var u = job.u; u.res[job.i] = text; if (!ok) state.bad++; u.left--; state.done++;
      if (u.left === 0) applyUnit(u);
      progress(); report(state.done >= state.total);
    }
    var lazy = false, budget = 1e9, rt = 0, BG = window.name === 'li-bg', lastRep = 0;
    function report(force) { var n = Date.now(); if (!force && n - lastRep < 700) return; lastRep = n;
      if (state.tgt && state.total > 0 && state.done >= state.total && state.sent !== state.run && !state.failed) { state.sent = state.run; try { parent.postMessage({ liBook: 1, type: 'tr-done', id: window.__TRS && window.__TRS.ID, tgt: state.tgt, html: exportHtml() }, '*'); } catch (e) {} }
      try { parent.postMessage({ liBook: 1, type: 'tr-state', id: window.__TRS && window.__TRS.ID, tgt: state.tgt, done: state.done, total: state.total, bg: BG }, '*'); } catch (e) {} }
    function reprio() {
      if (!queue.length) return; var vh = innerHeight, cache = new Map();
      queue.forEach(function (j) { var d = cache.get(j.u); if (d == null) { var r = j.u.b.getBoundingClientRect(); d = r.bottom < -vh * 0.3 ? 1e6 - r.bottom : Math.max(0, r.top); cache.set(j.u, d); } j._d = d; });
      queue.sort(function (a, b) { return a._d - b._d || a.i - b.i; });
    }
    window.addEventListener('scroll', function () { if (!lazy || !state.tgt) return; clearTimeout(rt); rt = setTimeout(function () { if (budget < 10) { reprio(); budget = 24; pump(state.run); } }, 350); }, { passive: true });
    function pump(run) {
      var sent = false;
      while (inflight < Q.win(3) && queue.length && run === state.run && budget > 0) {
        budget--;
        var job = queue.shift(), core = job.u.chunks[job.i];
        if (!/\p{L}/u.test(core)) { finishChunk(job, core, true); continue; }
        inflight++;
        var id = (BG ? 'g' : 'r') + (++seq); pend[id] = { job: job, core: core, k: job.k || ('2|' + state.tgt + '|' + SRC + '|' + h(core)), run: run };
        Q.send(id, core, SRC, state.tgt); sent = true;      // the saved copy was already read for the whole section in start()
      }
      if (sent) Q.flush();
      if (!queue.length && !inflight) cflush();
    }
    Q.alive = function (id) { return !!pend[id]; };
    function onRes(d) {
      var p = pend[d.id]; if (!p) return; delete pend[d.id]; inflight--;
      if (p.run !== state.run) return;
      if (d.kind === 'ok' && d.text) { state.errs = 0; var v = U.clean(d.text, p.core, state.tgt); cput(p.k, { t: p.core, v: v }); var t1 = Date.now(); finishChunk(p.job, v, true); PF('apply', Date.now() - t1, 1); }
      else { if (d.text && ++state.errs >= 6) { failAll(d.text); return; } finishChunk(p.job, p.core, false); }
      if (inflight <= Q.low(3) || !queue.length) pump(p.run);
    }
    window.addEventListener('message', function (e) {
      var d = e.data; if (!d || !d.liTr) return;
      if (!d.id) { if (d.kind === 'prep') say(L('prep'), 0); else if (d.kind === 'ready') say(L('work') + '…', 1500); else if (d.kind === 'nomodel' || d.kind === 'err-all') failAll(d.text); return; }
      if (Q.intercept(d, onRes)) return;
      onRes(d);
    });
    function failAll(why) { revert(true); state.failed = true; say(L('fail') + (why ? ' [' + String(why).slice(0, 160) + ']' : ''), 12000); }
    function reveal() { try { document.documentElement.style.visibility = ''; } catch (e) {} }
    function start(tgt, auto) {
      revert(true); state.quiet = !!auto; state.errs = 0; state.bad = 0; state.tgt = tgt; state.run++; state.failed = false; SRC = getSrc();
      if (SRC === tgt) { state.tgt = null; return; }
      units = plan();
      var vh = innerHeight, first = 0;
      for (var i = 0; i < units.length; i++) { var r = units[i].b.getBoundingClientRect(); if (r.bottom > 0 && (r.width || r.height)) { first = i; break; } }
      var ordered = units.slice(first).concat(units.slice(0, first)), jobs = [];
      ordered.forEach(function (u) { u.left = u.chunks.length; u.chunks.forEach(function (c, i) { jobs.push({ u: u, i: i }); }); });
      lazy = !BG && !!(N.slow && N.slow()); budget = lazy ? 24 : 1e9;
      queue = jobs; state.total = jobs.length; state.done = 0; window.__LI_TR = true; try { localStorage.setItem(key, tgt); } catch (e) {}
      btn.classList.remove('on'); btn.textContent = '0%'; if (!auto) say(L('work') + '…', 0);
      document.documentElement.setAttribute('data-li-lang', tgt);
      if (!jobs.length) { progress(); reveal(); return; }
      // Finished work is read back from the saved copy in one go, so reopening a translated book shows it at once instead of translating again.
      var run0 = state.run, keys = [];
      jobs.forEach(function (j) { var core = j.u.chunks[j.i]; j.core = core; j.k = /\p{L}/u.test(core) ? '2|' + tgt + '|' + SRC + '|' + h(core) : null; if (j.k) keys.push(j.k); });
      var tc0 = Date.now();
      cmany(keys, function (hit) {
        PF('cacheRead', Date.now() - tc0, keys.length);
        if (run0 !== state.run) return;
        var rest = [];
        jobs.forEach(function (j) { var c = j.k && hit[j.k]; if (c && c.t === j.core) finishChunk(j, c.v, true); else rest.push(j); });
        if (run0 !== state.run) return;
        queue = rest; reveal();
        if (rest.length && state.quiet) { state.quiet = false; }
        pump(state.run);
      });
    }
    function revert(quiet) {
      try { Q.cancelAll(); } catch (e) {}
      state.run++; queue = []; pend = {}; inflight = 0; units = [];
      [].forEach.call(document.querySelectorAll('[data-li-dir]'), function (b) { var v = b.getAttribute('data-li-dir'); if (v === '\u0000') b.removeAttribute('dir'); else b.setAttribute('dir', v); b.removeAttribute('data-li-dir'); if (b.hasAttribute('data-li-ta')) { var t = b.getAttribute('data-li-ta'); b.style.textAlign = t === '\u0000' ? '' : t; b.removeAttribute('data-li-ta'); } });
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n; while ((n = w.nextNode())) { if (n.__o !== undefined) { n.nodeValue = n.__o; delete n.__o; } }
      window.__LI_TR = false; state.tgt = null; btn.textContent = 'A文'; btn.classList.remove('on'); tip.style.display = 'none';
      document.documentElement.removeAttribute('data-li-lang');
      try { localStorage.removeItem(key); } catch (e) {} if (!quiet) say(L('orig'), 1500);
    }
    // Save the translated book: as an HTML file (opens anywhere) or as a PDF (print to PDF).
    function exportHtml() {
      var c = document.documentElement.cloneNode(true);
      [].forEach.call(c.querySelectorAll('#li-tr-ui,script,base,#li-sel-bar,.li-ui,#li-dock-css,#li-font-css,#li-pg-css'), function (x) { x.remove(); }); c.classList.remove('li-paged'); [].forEach.call(c.querySelectorAll('.li-speak'), function (x) { x.classList.remove('li-speak'); });
      [].forEach.call(c.querySelectorAll('[data-li-dir],[data-li-ta]'), function (x) { x.removeAttribute('data-li-dir'); x.removeAttribute('data-li-ta'); });
      c.style.zoom = ''; c.style.touchAction = ''; c.style.visibility = ''; if (!c.getAttribute('style')) c.removeAttribute('style'); c.setAttribute('lang', state.tgt); c.setAttribute('dir', state.tgt === 'ar' ? 'rtl' : 'ltr'); c.removeAttribute('data-li-lang');
      var st = document.createElement('style'); st.textContent = '@page{margin:18mm}@media print{#li-tr-ui{display:none}}'; (c.querySelector('head') || c).appendChild(st);
      return '<!doctype html>\n' + c.outerHTML;
    }
    function saveAs(kind) {
      if (state.done < state.total) { if (lazy) { lazy = false; budget = 1e9; pump(state.run); } say(L('wait'), 4000); return; }
      var base = (document.title || 'book').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) + ' - ' + state.tgt, html = exportHtml();
      if (kind === 'pdf') { parent.postMessage({ liBook: 1, type: 'print-pdf', name: base, html: html }, '*'); return; }
      if (kind === 'epub') { parent.postMessage({ liBook: 1, type: 'save-epub', name: base, html: html, lang: state.tgt }, '*'); return; }
      var r = new FileReader(); r.onload = function () { parent.postMessage({ liBook: 1, type: 'save-file', name: base + '.html', mime: 'text/html', data: r.result }, '*'); }; r.readAsDataURL(new Blob([html], { type: 'text/html' }));
    }
    function showMenu() {
      SRC = getSrc(); menu.innerHTML = '';
      var items = []; if (state.tgt) { items.push(['', L('orig')]); items.push(['@html', L('sh')]); items.push(['@epub', L('se')]); if (N.printHtml) items.push(['@pdf', L('sp')]); }
      Object.keys(NAMES).forEach(function (k) { if (k !== SRC) items.push([k, NAMES[k]]); });
      if (N.packs) items.push(['@packs', L('pk')]); if (N.setOnline) items.push(['@online', (N.online && N.online() ? '✓ ' : '') + L('on')]); if (N.setHQ) items.push(['@hq', (N.hq && N.hq() ? '✓ ' : '') + L('hq')]);
      items.forEach(function (it) { var b = document.createElement('button'); b.type = 'button'; b.textContent = it[1]; b.style.cssText = 'display:block;width:100%;text-align:start;border:0;background:' + (it[0] === state.tgt ? '#e8dec3' : 'none') + ';padding:9px 12px;border-radius:9px;font:600 14px system-ui,sans-serif;color:#1d2b33'; b.onclick = function (ev) { ev.stopPropagation(); menu.style.display = 'none'; if (it[0] === '@html') saveAs('html'); else if (it[0] === '@epub') saveAs('epub'); else if (it[0] === '@pdf') saveAs('pdf'); else if (it[0] === '@packs') { try { parent.liPacksDlg && parent.liPacksDlg(); } catch (x) {} } else if (it[0] === '@online') { try { if (N.online() || confirm(L('onw'))) N.setOnline(!N.online()); } catch (x) {} } else if (it[0] === '@hq') { try { N.setHQ(!N.hq()); } catch (x) {} } else if (it[0]) { if (BG) start(it[0]); else parent.postMessage({ liBook: 1, type: 'tr-want', id: window.__TRS && window.__TRS.ID, tgt: it[0] }, '*'); } else revert(); }; menu.appendChild(b); });
      menu.style.display = 'block';
    }
    var lp = 0, longp = false;
    btn.addEventListener('touchstart', function () { longp = false; lp = setTimeout(function () { longp = true; showMenu(); }, 550); }, { passive: true });
    btn.addEventListener('touchend', function () { clearTimeout(lp); }, { passive: true });
    btn.addEventListener('click', function (e) {
      e.stopPropagation(); if (longp) { longp = false; return; }
      if (menu.style.display === 'block') { menu.style.display = 'none'; return; }
      if (state.tgt) { showMenu(); return; }
      SRC = getSrc(); showMenu();
    });
    document.addEventListener('click', function (e) { if (!ui.contains(e.target)) menu.style.display = 'none'; }, true);
    if (saved && NAMES[saved]) { try { document.documentElement.style.visibility = 'hidden'; } catch (e) {} setTimeout(reveal, 3500); var go0 = function () { var t0 = Date.now(); (function tryGo() { if (bodyText().length < 200 && Date.now() - t0 < 2500) { setTimeout(tryGo, 150); return; } if (getSrc() !== saved) start(saved, true); else reveal(); })(); }; setTimeout(go0, 60); }
    window.__liTrAPI = { start: start, revert: revert, state: state, menu: showMenu };
    window.addEventListener('message', function (e) { var d = e.data; if (d && d.liCmd === 'trmenu') { showMenu(); } else if (d && d.liCmd === 'trgo' && NAMES[d.tgt]) { start(d.tgt); } else if (d && d.liCmd === 'trstop') { queue.length = 0; try { N.cancelPending && N.cancelPending(Object.keys(pend)); } catch (x) {} state.run++; btn.textContent = 'A文'; } });
  }


  // Runs INSIDE the PDF viewer page: search, bookmarks, highlights and notes, and the contents list of a PDF opened as it is.
  // It speaks the same small messages as the HTML books, so the library's own search bar, notes panel and contents list work for PDF too.
  function PDFN() {
    var lib = window['pdfjs-dist/build/pdf'], sc = document.getElementById('sc'), pagesEl = document.getElementById('pages'); if (!lib || !sc || !pagesEl) return;
    var UI = (window.__LI && window.__LI.ui) || 'ar';
    var S = {
      ar: { ocr: 'جارٍ قراءة نص الصفحة', hl: 'تظليل', note: 'ملاحظة', copy: 'نسخ', del: 'حذف', save: 'حفظ', ph: 'اكتب ملاحظتك…', bmOn: 'أُضيفت إشارة مرجعية', bmOff: 'أُزيلت الإشارة المرجعية', none: 'لا توجد نتائج', scan: 'هذا الملف صور فقط، فلا يمكن البحث فيه. حوّله إلى كتاب HTML.', pg: 'صفحة', done: 'تم النسخ' },
      en: { ocr: 'Reading the text of page', hl: 'Highlight', note: 'Note', copy: 'Copy', del: 'Delete', save: 'Save', ph: 'Write your note…', bmOn: 'Bookmark added', bmOff: 'Bookmark removed', none: 'No results', scan: 'This file is only images, so it cannot be searched. Convert it to an HTML book.', pg: 'Page', done: 'Copied' },
      fr: { ocr: 'Lecture du texte de la page', hl: 'Surligner', note: 'Note', copy: 'Copier', del: 'Supprimer', save: 'Enregistrer', ph: 'Écrivez votre note…', bmOn: 'Signet ajouté', bmOff: 'Signet retiré', none: 'Aucun résultat', scan: 'Ce fichier ne contient que des images : recherche impossible. Convertissez-le en livre HTML.', pg: 'Page', done: 'Copié' },
      es: { ocr: 'Leyendo el texto de la página', hl: 'Subrayar', note: 'Nota', copy: 'Copiar', del: 'Eliminar', save: 'Guardar', ph: 'Escribe tu nota…', bmOn: 'Marcador añadido', bmOff: 'Marcador eliminado', none: 'Sin resultados', scan: 'Este archivo solo tiene imágenes, así que no se puede buscar. Conviértelo en libro HTML.', pg: 'Página', done: 'Copiado' },
      it: { ocr: 'Lettura del testo della pagina', hl: 'Evidenzia', note: 'Nota', copy: 'Copia', del: 'Elimina', save: 'Salva', ph: 'Scrivi la tua nota…', bmOn: 'Segnalibro aggiunto', bmOff: 'Segnalibro rimosso', none: 'Nessun risultato', scan: 'Questo file contiene solo immagini, quindi non si può cercare. Convertilo in libro HTML.', pg: 'Pagina', done: 'Copiato' },
      id: { ocr: 'Membaca teks halaman', hl: 'Sorot', note: 'Catatan', copy: 'Salin', del: 'Hapus', save: 'Simpan', ph: 'Tulis catatan Anda…', bmOn: 'Penanda ditambahkan', bmOff: 'Penanda dihapus', none: 'Tidak ada hasil', scan: 'File ini hanya gambar, jadi tidak bisa dicari. Ubah menjadi buku HTML.', pg: 'Halaman', done: 'Disalin' }
    };
    var s = S[UI] || S.en, AN = [], pg = [], dims = {}, tcs = {}, outline = null, Q = { q: '', n: '', pageNo: 0, k: -1, matches: {} };
    function P(m) { m.liBook = 1; try { parent.postMessage(m, '*'); } catch (e) {} }
    function doc() { return window.__pdoc || null; }
    function curPage() { return window.__pcur ? window.__pcur() : 1; }
    function pageEl(n) { return document.querySelectorAll('.pg')[n - 1]; }

    // ---- scanned pages (pictures only): the text is read once by the local reader, kept, and then behaves like the text of any PDF:
    // search, selection, highlights, translation and reading aloud all get it through getTextContent below.
    var ocrC = {}, ocrQ = Promise.resolve();
    function idb() { return new Promise(function (ok, no) { try { var q = indexedDB.open('li-pdf-ocr', 1); q.onupgradeneeded = function () { q.result.createObjectStore('p'); }; q.onsuccess = function () { ok(q.result); }; q.onerror = function () { no(q.error); }; } catch (e) { no(e); } }); }
    function idbGet(k) { return idb().then(function (db) { return new Promise(function (ok) { var r = db.transaction('p').objectStore('p').get(k); r.onsuccess = function () { ok(r.result || null); }; r.onerror = function () { ok(null); }; }); }).catch(function () { return null; }); }
    function idbSet(k, v) { return idb().then(function (db) { db.transaction('p', 'readwrite').objectStore('p').put(v, k); }).catch(function () {}); }
    function readRows(p, n) {
      var lp = parent && parent.liOcrLines; if (!lp) return Promise.resolve(null);
      var v1 = p.getViewport({ scale: 1 }), sc2 = Math.min(3, 2000 / Math.max(v1.width, v1.height)), vp = p.getViewport({ scale: sc2 }), cv = document.createElement('canvas'), cx = cv.getContext('2d');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      return p.render({ canvasContext: cx, viewport: vp }).promise.then(function () {
        var bl = parent.liBlank ? parent.liBlank(cv) : Promise.resolve(false);
        return bl.then(function (isB) { if (isB) { cv.width = cv.height = 1; return { rows: [], blank: true }; } toast(s.ocr + ' ' + n + '…'); return lp(cv).then(function (r) { cv.width = cv.height = 1; return r; }); });
      }).then(function (r) { if (!(r && r.rows)) { var w = parent.liOcrWhy; if (w && !window.__liOcrTold) { window.__liOcrTold = 1; toast(w); } } return r && r.rows ? r.rows : null; });
    }
    function toItems(p, rows) {
      var v = p.getViewport({ scale: 1 }), W = v.width, H = v.height, vw = p.view || [0, 0, W, H];
      return rows.filter(function (r) { return r.t && r.t.trim(); }).map(function (r) {
        var fs = Math.max(4, r.h * H * 0.9);
        return { str: r.t, dir: /[֐-ࣿ]/.test(r.t) ? 'rtl' : 'ltr', transform: [fs, 0, 0, fs, r.x * W + vw[0], vw[3] - (r.y + r.h * 0.82) * H], width: r.w * W, height: fs, fontName: 'ocr', hasEOL: true };
      });
    }
    // A page's OCR only starts if the page is still wanted when its turn comes: near the page on screen, explicitly requested (reading aloud),
    // or while a document-wide job (search) is running. Otherwise the job resolves at once as SKIP (not cached), so nothing piles up while the user moves on.
    var SKIP = { skip: 1 };
    function ocrWanted(n) { return Math.abs(n - curPage()) <= 2 || !!(window.__liPrio && window.__liPrio[n]) || !!window.__liOcrWide; }
    function ocrItems(p, n) {
      if (ocrC[n]) return ocrC[n];
      var key = ((window.__LI && window.__LI.id) || '') + ':' + n;
      if (window.__liListening && !(window.__liPrio && window.__liPrio[n])) return idbGet(key).then(function (hit) { return hit && hit.length ? toItems(p, hit) : null; }); // the voice has the reader first
      return ocrC[n] = idbGet(key).then(function (hit) {
        if (hit) return hit;   // includes [] : pages already found empty or blank are never read again
        if (!ocrWanted(n)) return SKIP;
        var job = ocrQ.then(function () { return ocrWanted(n) ? readRows(p, n) : SKIP; }); ocrQ = job.catch(function () {});
        return job.then(function (rows) { if (rows && rows !== SKIP) idbSet(key, rows); return rows; });   // an empty result [] is cached too
      }).then(function (rows) {
        if (rows === SKIP) { delete ocrC[n]; return SKIP; }
        if (!rows) delete ocrC[n];   // reader unavailable or failed: allowed to try again later
        return rows && rows.length ? toItems(p, rows) : null;
      }).catch(function () { delete ocrC[n]; return null; });
    }
    var ocrReady = new Promise(function (ok) { (function installOcr() {
      var d = doc(); if (!d) return setTimeout(installOcr, 300);
      d.getPage(1).then(function (p) {
        var pr = Object.getPrototypeOf(p); if (pr.__lio) return; pr.__lio = 1; var orig = pr.getTextContent;
        pr.getTextContent = function (o) {
          var self = this;
          return orig.call(self, o).then(function (tc) {
            if (tc.items.some(function (i) { return i.str && i.str.trim(); })) return tc;
            return ocrItems(self, self.pageNumber).then(function (items) { if (items === SKIP) return { items: tc.items, styles: tc.styles || {}, __ocrSkipped: true }; return items ? { items: items, styles: tc.styles || {} } : tc; });
          });
        };
      }).then(ok, ok);
    })(); });
    function rid() { return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    var st = document.createElement('style');
    st.textContent = '.tl,.fl,.hl{position:absolute;inset:0;overflow:hidden}.tl{z-index:3;line-height:1;-webkit-user-select:text;user-select:text}.tl span{position:absolute;white-space:pre;color:transparent;transform-origin:0 0;cursor:text}.tl span::selection{background:rgba(70,130,255,.35);color:transparent}.fl{z-index:1;pointer-events:none}.hl{z-index:2;pointer-events:none}.fl i{position:absolute;background:rgba(255,200,0,.35);border-radius:2px}.fl i.cur{background:rgba(255,120,0,.5);outline:2px solid rgba(255,120,0,.9)}.hl i{position:absolute;background:rgba(255,214,0,.42);mix-blend-mode:multiply;border-radius:2px}.hl i.n{box-shadow:0 2px 0 #c3714c}body.night .hl i{mix-blend-mode:screen;background:rgba(255,214,0,.3)}.bk{position:absolute;top:0;inset-inline-end:14px;width:18px;height:30px;background:#c3714c;clip-path:polygon(0 0,100% 0,100% 100%,50% 78%,0 100%);z-index:4;pointer-events:none}#lipop{position:fixed;z-index:20;display:none;background:var(--bar);color:var(--tx);border:1px solid var(--ln);border-radius:10px;padding:6px;box-shadow:0 4px 18px rgba(0,0,0,.35);gap:6px;font-size:13px;direction:ltr}#lipop button{border:1px solid var(--ln);background:none;color:inherit;border-radius:8px;height:30px;padding:0 10px;cursor:pointer;font:inherit}#lipop button:hover{background:rgba(195,113,76,.18)}#lipop textarea{width:230px;height:72px;font:inherit;border:1px solid var(--ln);border-radius:8px;background:transparent;color:inherit;padding:6px;resize:none}#litoast{position:fixed;z-index:21;left:50%;bottom:64px;transform:translateX(-50%);background:rgba(20,30,36,.92);color:#fff;border-radius:10px;padding:8px 14px;font-size:13px;display:none;max-width:80vw;text-align:center}';
    document.head.appendChild(st);
    var toastT = null, tEl = document.createElement('div'); tEl.id = 'litoast'; document.body.appendChild(tEl);
    function toast(t) { tEl.textContent = t; tEl.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(function () { tEl.style.display = 'none'; }, 2600); }
    function save() { P({ type: 'annots', annots: AN.slice() }); }
    // ---- page text, with its place on the page as a fraction of the page size
    function dim(n) { return dims[n] || (dims[n] = doc().getPage(n).then(function (p) { var v = p.getViewport({ scale: 1 }); return { page: p, vp: v, w: v.width, h: v.height }; })); }
    function text(n) {
      if (tcs[n]) return tcs[n];
      return tcs[n] = ocrReady.then(function () { return dim(n); }).then(function (d) {
        return d.page.getTextContent().then(function (tc) {
          if (tc.__ocrSkipped) setTimeout(function () { delete tcs[n]; }, 0);
          var items = [], i;
          for (i = 0; i < tc.items.length; i++) {
            var it = tc.items[i]; if (!it.str) continue;
            var t = lib.Util.transform(d.vp.transform, it.transform), hh = Math.abs(it.height) || Math.hypot(t[2], t[3]) || 8, w = Math.abs(it.width) || 0;
            items.push({ str: it.str, x: t[4] / d.w, y: (t[5] - hh * 0.85) / d.h, w: w / d.w, h: hh * 1.1 / d.h, fs: hh, rtl: it.dir === 'rtl' || /[֐-ࣿ]/.test(it.str) });
          }
          var norm = '', map = [];
          items.forEach(function (it, k) {
            for (var c = 0; c < it.str.length; c++) { var ch = nz(it.str[c]); for (var q = 0; q < ch.length; q++) { norm += ch[q]; map.push([k, c]); } }
            norm += ' '; map.push([k, it.str.length]);
          });
          var sq = '', sqpos = []; for (i = 0; i < norm.length; i++) if (norm[i] !== ' ') { sq += norm[i]; sqpos.push(i); }
          return { skipped: !!tc.__ocrSkipped, items: items, norm: norm, map: map, has: norm.trim().length > 0, pw: d.w, sq: sq, sqpos: sqpos, glyph: items.length > 20 && sq.length / items.length < 1.6 };
        });
      });
    }
    function nz(c) { var x = c.normalize('NFKC').toLowerCase(); if (/[ً-ٰٟـ]/.test(x)) return ''; return x.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه'); }
    function nq(q) { var o = ''; for (var i = 0; i < q.length; i++) o += nz(q[i]); return o.replace(/\s+/g, ' ').trim(); }
    function rectsOf(t, a, b, vis) { // match [a,b) in the normalised page text -> boxes (fractions of the page)
      var by = {}, out = [], k;
      for (var i = a; i < b; i++) { var m = t.map[i]; if (!m || m[0] === undefined) continue; var it = t.items[m[0]]; if (!it || m[1] >= it.str.length) continue; var o = by[m[0]] || (by[m[0]] = [1e9, -1]); if (m[1] < o[0]) o[0] = m[1]; if (m[1] > o[1]) o[1] = m[1]; }
      for (k in by) { var it2 = t.items[k], L = it2.str.length || 1, c0 = by[k][0], c1 = by[k][1] + 1, x = (it2.rtl && !vis) ? it2.x + it2.w * (1 - c1 / L) : it2.x + it2.w * (c0 / L); out.push([x, it2.y, it2.w * (c1 - c0) / L, it2.h]); }
      return out;
    }
    function pctRects(list, cls) { return list.map(function (r) { return '<i class="' + (cls || '') + '" style="left:' + (r[0] * 100).toFixed(3) + '%;top:' + (r[1] * 100).toFixed(3) + '%;width:' + (r[2] * 100).toFixed(3) + '%;height:' + (r[3] * 100).toFixed(3) + '%"></i>'; }).join(''); }
    // ---- layers on every page that has been drawn
    function build(el, n) {
      if (el.querySelector('.tl')) return;
      if (Math.abs(n - curPage()) > 1 && !tcs[n]) return; // far pages are filled when they come near
      var fl = document.createElement('div'), hl = document.createElement('div'), tl = document.createElement('div'); fl.className = 'fl'; hl.className = 'hl'; tl.className = 'tl';
      el.appendChild(fl); el.appendChild(hl); el.appendChild(tl);
      paintAnnots(el, n);
      text(n).then(function (t) {
        if (!el.contains(tl)) return;
        if (t.skipped) { try { fl.remove(); hl.remove(); tl.remove(); } catch (x) {} return; }   // OCR was postponed: build again when the page is near
        var W = el.offsetWidth, H = el.offsetHeight, spans = [];
        t.items.forEach(function (it) {
          if (!it.str.trim()) return;
          var sp = document.createElement('span'); sp.textContent = it.str; sp.style.cssText = 'left:' + (it.x * 100).toFixed(3) + '%;top:' + (it.y * 100).toFixed(3) + '%;font-size:' + (it.fs * W / t.pw).toFixed(2) + 'px;direction:' + (it.rtl ? 'rtl' : 'ltr');
          tl.appendChild(sp); spans.push([sp, it]);
        });
        var meas = spans.map(function (x) { return x[0].offsetWidth; });
        spans.forEach(function (x, i) { var want = x[1].w * W; if (meas[i] > 1 && want > 1) x[0].style.transform = 'scaleX(' + (want / meas[i]).toFixed(4) + ')'; });
        paintFind(el, n);
      });
    }
    function paintAnnots(el, n) {
      var hl = el.querySelector('.hl'); if (!hl) return; var h = '';
      AN.forEach(function (a) { if (a.type === 'hl' && a.page === n && a.rects) h += pctRects(a.rects, a.note ? 'n' : ''); });
      hl.innerHTML = h; var b = el.querySelector('.bk'), has = AN.some(function (a) { return a.type === 'bm' && a.page === n; });
      if (has && !b) { b = document.createElement('div'); b.className = 'bk'; el.appendChild(b); } else if (!has && b) b.remove();
    }
    function paintFind(el, n) {
      var fl = el.querySelector('.fl'); if (!fl) return;
      if (!Q.n) { fl.innerHTML = ''; return; }
      text(n).then(function (t) {
        var ms = matchesIn(t, Q.n), h = ''; ms.forEach(function (m, k) { h += pctRects(rectsOf(t, m.i, m.e, m.vis), (Q.pageNo === n && Q.k === k) ? 'cur' : ''); }); fl.innerHTML = h;
      });
    }
    // Some Arabic PDFs keep their text in the order it is drawn (letters reversed). The reversed word is searched too, and such a match is placed from the left.
    function matchesIn(t, q) {
      var out = [], i = -1, r = q.split('').reverse().join(''), ar = /[\u0600-\u06ff]/.test(q); if (!q) return out;
      while ((i = t.norm.indexOf(q, i + 1)) >= 0) out.push({ i: i, e: i + q.length, vis: false });
      if (r !== q && ar) { i = -1; while ((i = t.norm.indexOf(r, i + 1)) >= 0) out.push({ i: i, e: i + q.length, vis: true }); }
      if (t.glyph && !out.length) { // a PDF that stores every letter as its own piece: search without the spaces between pieces
        var qq = q.replace(/ /g, ''), rr = qq.split('').reverse().join('');
        [[qq, false], [rr, true]].forEach(function (c) { if (c[1] && (rr === qq || !ar)) return; i = -1; while ((i = t.sq.indexOf(c[0], i + 1)) >= 0) out.push({ i: t.sqpos[i], e: t.sqpos[i + c[0].length - 1] + 1, vis: c[1] }); });
      }
      return out.sort(function (a, b) { return a.i - b.i; });
    }
    function repaint() { [].forEach.call(document.querySelectorAll('.pg'), function (el, i) { if (el.querySelector('.tl')) { paintAnnots(el, i + 1); paintFind(el, i + 1); } }); }
    var moT = 0, raf = 0, pass = function () { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; [].forEach.call(document.querySelectorAll('.pg'), function (el, i) { if (el.querySelector('canvas') && !el.querySelector('.tl')) { build(el, i + 1); } }); }); }, mo = new MutationObserver(function () { clearTimeout(moT); moT = setTimeout(pass, 120); }), scT = null;
    sc.addEventListener('scroll', function () { clearTimeout(scT); scT = setTimeout(pass, 300); });
    mo.observe(pagesEl, { childList: true, subtree: true });
    function scaleBase() {}
    // ---- go to a page
    function goPage(n, y) { var el = pageEl(n); if (!el) return; sc.scrollTop = el.offsetTop - sc.offsetTop + (y ? y * el.offsetHeight - sc.clientHeight * 0.3 : -8); }
    // ---- search
    function find(q, back) {
      var nqv = nq(q || ''); if (!nqv) { window.__liOcrWide = false; Q.n = ''; Q.q = ''; Q.pageNo = 0; Q.k = -1; repaint(); return; }
      var d = doc(); if (!d) return; var total = d.numPages, fresh = nqv !== Q.n, seen = false, tok = Q.tok = (Q.tok || 0) + 1;
      Q.q = q; Q.n = nqv;
      var start = fresh ? curPage() : (Q.pageNo || curPage()), k0 = fresh ? (back ? Infinity : -1) : Q.k;
      window.__liOcrWide = true;   // a search is an explicit document-wide request: scanned pages may be read for it
      function step(pn, k, tried) {
        if (tok !== Q.tok) { return; }
        if (tried > total) { window.__liOcrWide = false; toast(seen ? s.none : s.scan); Q.pageNo = 0; Q.k = -1; repaint(); return; }
        return text(pn).then(function (t) {
          if (t.has) seen = true;
          var ms = matchesIn(t, nqv), pick = back ? (k === Infinity ? ms.length - 1 : k - 1) : k + 1;
          if (pick >= 0 && pick < ms.length) {
            Q.pageNo = pn; Q.k = pick; var r = rectsOf(t, ms[pick].i, ms[pick].e, ms[pick].vis)[0];
            window.__liOcrWide = false; goPage(pn, r ? r[1] : 0); setTimeout(repaint, 350); setTimeout(repaint, 900); return;
          }
          var next = pn + (back ? -1 : 1); if (next > total) next = 1; if (next < 1) next = total;
          return step(next, back ? Infinity : -1, tried + 1);
        });
      }
      step(start, k0, 0);
    }
    // ---- bookmarks
    function bookmark() {
      var n = curPage(), i = -1; AN.forEach(function (a, k) { if (a.type === 'bm' && a.page === n) i = k; });
      var total = (doc() && doc().numPages) || 1;
      if (i >= 0) { AN.splice(i, 1); toast(s.bmOff + ' · ' + s.pg + ' ' + n); }
      else { AN.push({ id: rid(), type: 'bm', page: n, pct: total > 1 ? (n - 1) / (total - 1) * 100 : 0, quote: s.pg + ' ' + n, date: Date.now() }); toast(s.bmOn + ' · ' + s.pg + ' ' + n); }
      save(); repaint();
    }
    // ---- contents
    function flat(list, l, out) { (list || []).forEach(function (o) { out.push({ t: o.title || '', l: l, dest: o.dest }); flat(o.items, l + 1, out); }); return out; }
    function toc() {
      var d = doc(); if (!d) return P({ type: 'toc', items: [] });
      var go = outline ? Promise.resolve(outline) : d.getOutline().then(function (o) { return (outline = flat(o, 1, [])); }).catch(function () { return (outline = []); });
      go.then(function (list) { if (!list.some(function (x) { return x.dest && x.t.trim(); })) { var pgs = []; for (var k = 1; k <= d.numPages && k <= 2000; k++) pgs.push({ t: s.pg + ' ' + k, l: 1, pg: k }); list = outline = pgs; } P({ type: 'toc', items: list.filter(function (x) { return (x.dest || x.pg) && x.t.trim(); }).map(function (x, i) { x.id = i; return { id: i, t: x.t.trim(), l: Math.min(2, x.l) }; }) }); });
    }
    function jump(id) {
      var list = (outline || []).filter(function (x) { return (x.dest || x.pg) && x.t.trim(); }), it = list[id]; if (!it) return; if (it.pg) { goPage(it.pg); return; } var d = doc();
      Promise.resolve(typeof it.dest === 'string' ? d.getDestination(it.dest) : it.dest).then(function (arr) { if (!arr) return; var ref = arr[0]; return (typeof ref === 'object' && ref ? d.getPageIndex(ref) : Promise.resolve(ref | 0)).then(function (ix) { goPage(ix + 1); }); }).catch(function () {});
    }
    // ---- highlights and notes
    var pop = document.createElement('div'); pop.id = 'lipop'; document.body.appendChild(pop);
    function hide() { pop.style.display = 'none'; pop.innerHTML = ''; }
    function showAt(x, y) { pop.style.display = 'flex'; var w = pop.offsetWidth, h = pop.offsetHeight; pop.style.left = Math.max(6, Math.min(x - w / 2, innerWidth - w - 6)) + 'px'; pop.style.top = Math.max(48, Math.min(y, innerHeight - h - 10)) + 'px'; }
    function selection() {
      var sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      var r = sel.getRangeAt(0), node = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode, tl = node && node.closest && node.closest('.tl'); if (!tl) return null;
      var el = tl.parentNode, n = [].indexOf.call(document.querySelectorAll('.pg'), el) + 1, b = el.getBoundingClientRect(), rs = [].slice.call(r.getClientRects()).filter(function (q) { return q.width > 1 && q.height > 2; });
      if (!rs.length) return null;
      rs = rs.filter(function (q) { return q.top >= b.top - 2 && q.bottom <= b.bottom + 2; });
      // join the pieces of one line
      rs.sort(function (a, c) { return a.top - c.top || a.left - c.left; }); var lines = [];
      rs.forEach(function (q) { var l = lines[lines.length - 1]; if (l && Math.abs(l.top - q.top) < q.height * 0.5 && q.left <= l.right + 6) { l.left = Math.min(l.left, q.left); l.right = Math.max(l.right, q.right); l.top = Math.min(l.top, q.top); l.bottom = Math.max(l.bottom, q.bottom); } else lines.push({ left: q.left, right: q.right, top: q.top, bottom: q.bottom }); });
      return { n: n, text: sel.toString().replace(/\s+/g, ' ').trim(), rects: lines.map(function (l) { return [(l.left - b.left) / b.width, (l.top - b.top) / b.height, (l.right - l.left) / b.width, (l.bottom - l.top) / b.height]; }), at: [lines[0].left + (lines[0].right - lines[0].left) / 2, lines[0].top - 46] };
    }
    function addAnnot(sl, note) {
      var total = (doc() && doc().numPages) || 1;
      AN.push({ id: rid(), type: 'hl', page: sl.n, rects: sl.rects, quote: sl.text.slice(0, 600), note: note || '', pct: total > 1 ? (sl.n - 1) / (total - 1) * 100 : 0, date: Date.now() });
      save(); repaint(); try { window.getSelection().removeAllRanges(); } catch (e) {} hide();
    }
    var selT = null;
    document.addEventListener('selectionchange', function () {
      clearTimeout(selT); selT = setTimeout(function () {
        if (pop.querySelector('textarea')) return;
        var sl = selection(); if (!sl || !sl.text) { if (!pop.querySelector('textarea')) hide(); return; }
        pop.innerHTML = '<button data-a="hl">' + s.hl + '</button><button data-a="nt">' + s.note + '</button><button data-a="cp">' + s.copy + '</button>'; showAt(sl.at[0], sl.at[1]);
        pop.onclick = function (e) {
          var a = e.target.getAttribute && e.target.getAttribute('data-a'); if (!a) return;
          if (a === 'hl') addAnnot(sl); else if (a === 'cp') { try { navigator.clipboard.writeText(sl.text); } catch (x) {} toast(s.done); hide(); }
          else if (a === 'nt') { pop.innerHTML = '<textarea placeholder="' + s.ph + '"></textarea><button data-a="sv">' + s.save + '</button>'; var ta = pop.querySelector('textarea'); ta.focus(); pop.onclick = function (e2) { if (e2.target.getAttribute && e2.target.getAttribute('data-a') === 'sv') addAnnot(sl, ta.value.trim()); }; }
        };
      }, 300);
    });
    // a tap on a highlight opens it: edit the note, copy, delete
    sc.addEventListener('click', function (e) {
      if (pop.contains(e.target)) return; var sel = window.getSelection(); if (sel && !sel.isCollapsed) return;
      var el = e.target.closest && e.target.closest('.pg'); if (!el) { hide(); return; }
      var n = [].indexOf.call(document.querySelectorAll('.pg'), el) + 1, b = el.getBoundingClientRect(), fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height, hit = null;
      AN.forEach(function (a) { if (a.type === 'hl' && a.page === n) (a.rects || []).forEach(function (r) { if (fx >= r[0] && fx <= r[0] + r[2] && fy >= r[1] && fy <= r[1] + r[3]) hit = a; }); });
      if (!hit) { hide(); return; }
      pop.innerHTML = '<textarea placeholder="' + s.ph + '"></textarea><button data-a="sv">' + s.save + '</button><button data-a="cp">' + s.copy + '</button><button data-a="dl">' + s.del + '</button>';
      var ta = pop.querySelector('textarea'); ta.value = hit.note || ''; showAt(e.clientX, e.clientY + 14);
      pop.onclick = function (e2) { var a = e2.target.getAttribute && e2.target.getAttribute('data-a'); if (!a) return;
        if (a === 'sv') { hit.note = ta.value.trim(); save(); repaint(); hide(); } else if (a === 'dl') { AN = AN.filter(function (x) { return x !== hit; }); save(); repaint(); hide(); } else if (a === 'cp') { try { navigator.clipboard.writeText(hit.quote || ''); } catch (x) {} toast(s.done); hide(); } };
    });
    // ---- messages from the library
    window.addEventListener('message', function (e) {
      var d = e.data; if (!d || !d.liCmd) return;
      if (d.liCmd === 'init') { AN = Array.isArray(d.annots) ? d.annots.slice() : []; scaleBase(); repaint(); }
      else if (d.liCmd === 'find') find(String(d.q || ''), !!d.back);
      else if (d.liCmd === 'bookmark') bookmark();
      else if (d.liCmd === 'toc') toc();
      else if (d.liCmd === 'jump') jump(d.id | 0);
      else if (d.liCmd === 'goto') { var a = d.annot; if (a && a.page) { goPage(a.page, a.rects && a.rects[0] ? a.rects[0][1] : 0); } }
      else if (d.liCmd === 'delannot') { AN = AN.filter(function (x) { return x.id !== d.id; }); save(); repaint(); }
    });
    window.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); P({ type: 'findkey' }); } else if (e.key === 'Escape') hide(); }, true);
    setTimeout(scaleBase, 1500);
  }

  // Runs INSIDE the PDF viewer page: guided reading. A dark mask leaves a bright band of a few lines; the page moves under it by buttons, keys, a tap on the dark area, or by itself at a chosen speed.
  function PDFG() {
    var UI = (window.__LI && window.__LI.ui) || 'ar', $ = function (i) { return document.getElementById(i); };
    var S = {
      ar: { t: 'القراءة الموجهة', n: 'التالي', p: 'السابق', a: 'تلقائي', x: 'إغلاق', w: 'كلمة/د', b: 'أسطر' },
      en: { t: 'Guided reading', n: 'Next', p: 'Previous', a: 'Auto', x: 'Close', w: 'wpm', b: 'lines' },
      fr: { t: 'Lecture guidée', n: 'Suivant', p: 'Précédent', a: 'Auto', x: 'Fermer', w: 'mots/min', b: 'lignes' },
      es: { t: 'Lectura guiada', n: 'Siguiente', p: 'Anterior', a: 'Auto', x: 'Cerrar', w: 'palabras/min', b: 'líneas' },
      it: { t: 'Lettura guidata', n: 'Avanti', p: 'Indietro', a: 'Auto', x: 'Chiudi', w: 'parole/min', b: 'righe' },
      id: { t: 'Membaca terpandu', n: 'Berikutnya', p: 'Sebelumnya', a: 'Otomatis', x: 'Tutup', w: 'kata/mnt', b: 'baris' }
    };
    var s = S[UI] || S.en, sc = $('sc'), bar = $('bar'); if (!sc || !bar) return;
    var st = { on: false, auto: false, wpm: 180, band: 3, timer: null, lh: 0, wpl: 8 }, mt = null, mb = null, pn = null, key = 'li-pdf-guide';
    try { var sv = JSON.parse(localStorage.getItem(key) || '{}'); if (sv.wpm) st.wpm = sv.wpm; if (sv.band) st.band = sv.band; } catch (e) {}
    var save = function () { try { localStorage.setItem(key, JSON.stringify({ wpm: st.wpm, band: st.band })); } catch (e) {} };
    var btn = document.createElement('button'); btn.id = 'gd'; btn.title = s.t; btn.setAttribute('aria-label', s.t); btn.textContent = '▤'; bar.appendChild(btn);
    var bandTop = function () { return Math.round(bar.offsetHeight + sc.clientHeight * 0.26); };
    var bandPx = function () { return Math.round(st.band * (st.lh || 26)); };
    // line height and words per line of the page now on screen, from its text (a scanned page without text keeps the defaults)
    function measure() {
      var d = window.__pdoc, n = window.__pcur ? window.__pcur() : 1; if (!d) return;
      d.getPage(n).then(function (pg) {
        var vp1 = pg.getViewport({ scale: 1 }), el = document.querySelectorAll('.pg')[n - 1], r = el ? el.offsetHeight / vp1.height : 1;
        return pg.getTextContent().then(function (tc) {
          var hs = [], rows = {}, words = 0;
          tc.items.forEach(function (it) { if (!it.str || !it.str.trim()) return; if (it.height > 2) hs.push(it.height); var y = Math.round(it.transform[5] / 3); rows[y] = 1; words += it.str.trim().split(/\s+/).length; });
          if (!hs.length) return; hs.sort(function (a, b) { return a - b; });
          st.lh = Math.max(14, hs[hs.length >> 1] * r * 1.35); var nr = Object.keys(rows).length; st.wpl = Math.max(3, words / Math.max(1, nr));
        });
      }).catch(function () {});
    }
    function masks() {
      if (!mt) {
        mt = document.createElement('div'); mb = document.createElement('div');
        [mt, mb].forEach(function (m) { m.style.cssText = 'position:fixed;left:0;right:0;z-index:6;background:rgba(0,0,0,.58);cursor:pointer'; document.body.appendChild(m); });
        mt.addEventListener('click', function () { move(-1); }); mb.addEventListener('click', function () { move(1); });
      }
      var t = bandTop(), h = bandPx(); mt.style.top = bar.offsetHeight + 'px'; mt.style.height = (t - bar.offsetHeight) + 'px'; mb.style.top = (t + h) + 'px'; mb.style.bottom = '0';
    }
    function panel() {
      if (pn) return; pn = document.createElement('div');
      pn.style.cssText = 'position:fixed;z-index:7;left:50%;bottom:12px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:12px;background:var(--bar);border:1px solid var(--ln);color:var(--tx);font-size:13px;direction:ltr;box-shadow:0 4px 18px rgba(0,0,0,.35)';
      var b = function (id, txt, ttl) { return '<button id="' + id + '" title="' + ttl + '" aria-label="' + ttl + '" style="border:1px solid var(--ln);background:none;color:inherit;border-radius:8px;height:30px;min-width:34px;cursor:pointer;font:inherit">' + txt + '</button>'; };
      pn.innerHTML = b('gdp', '▲', s.p) + b('gda', '▶', s.a) + b('gdn', '▼', s.n) + '<input id="gdw" type="range" min="80" max="450" step="10" style="width:90px" title="' + s.w + '"><span id="gdv" style="min-width:74px"></span>' + b('gdb', '3 ' + s.b, s.b) + b('gdx', '✕', s.x);
      document.body.appendChild(pn);
      var up = function () { $('gdv').textContent = st.wpm + ' ' + s.w; $('gda').textContent = st.auto ? '❚❚' : '▶'; $('gdb').textContent = st.band + ' ' + s.b; $('gdw').value = st.wpm; };
      pn.up = up; up();
      $('gdp').onclick = function () { move(-1); }; $('gdn').onclick = function () { move(1); }; $('gdx').onclick = stop;
      $('gda').onclick = function () { st.auto = !st.auto; up(); sched(); };
      $('gdw').oninput = function () { st.wpm = +this.value; save(); up(); };
      $('gdb').onclick = function () { st.band = st.band >= 5 ? 2 : st.band + 1; save(); up(); masks(); };
    }
    function sched() { clearTimeout(st.timer); st.timer = null; if (!st.on || !st.auto) return; var ms = Math.max(900, st.wpl * st.band * 0.9 / st.wpm * 60000); st.timer = setTimeout(function () { move(1); }, ms); }
    function move(dir) { sc.scrollBy({ top: dir * bandPx() * 0.9, behavior: 'smooth' }); setTimeout(measure, 500); sched(); }
    function start() { st.on = true; measure(); masks(); panel(); btn.style.background = 'rgba(195,113,76,.3)'; }
    function stop() { st.on = false; st.auto = false; clearTimeout(st.timer); [mt, mb, pn].forEach(function (x) { if (x) x.remove(); }); mt = mb = pn = null; btn.style.background = ''; }
    btn.onclick = function () { st.on ? stop() : start(); };
    window.addEventListener('resize', function () { if (st.on) masks(); });
    window.addEventListener('keydown', function (e) {
      if (!st.on) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') { move(1); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { move(-1); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === 'Escape') stop();
    }, true);
  }

  // Runs INSIDE the PDF viewer page: translates page text and paints it over the original text, in place.
  function PDFX() {
    var N = window.LiNative; if (!N || !N.translate) return;
    var lib = window['pdfjs-dist/build/pdf']; if (!lib) return;
    var T = window.__TRS, U = window.__TRU, NAMES = T.NAMES, UI = (window.__LI && window.__LI.ui) || 'ar', L = function (k) { return (T.TX[UI] || T.TX.en)[k]; };
    var doc = null, own = null; try { var og = lib.getDocument; lib.getDocument = function () { var t = og.apply(lib, arguments); try { t.promise.then(function (d) { doc = d; }); } catch (e) {} return t; }; } catch (e) {}
    // pdf.js may not allow patching its exports; then open the file a second time ourselves.
    function getDoc() { if (doc) return Promise.resolve(doc); if (window.__pdoc) { doc = window.__pdoc; return Promise.resolve(doc); }
      // the viewer publishes the document it opened as window.__pdoc: wait for it (up to 6 s) instead of opening the file a second time
      if (!own && !getDoc.w) { getDoc.w = new Promise(function (res) { var n = 0, t = setInterval(function () { if (window.__pdoc || ++n > 60) { clearInterval(t); res(window.__pdoc || null); } }, 100); }); }
      if (!own && getDoc.w) return getDoc.w.then(function (d) { if (d) { doc = d; return d; } return getDoc.own2(); });
      return getDoc.own2(); }
    getDoc.own2 = function () { if (doc) return Promise.resolve(doc); if (!own) { var I = window.__LI || {}; own = lib.getDocument({ url: I.url, cMapUrl: I.base + 'cmaps/', cMapPacked: true, standardFontDataUrl: I.base + 'standard_fonts/' }).promise.then(function (d) { doc = d; return d; }); } return own; };
    var SRC = null, tgt = null, run = 0, store = {}, pend = {}, seq = 0, busy = 0, noText = 0, asked = {};
    var db = null, dbq = [];
    try { var rq = indexedDB.open('li-pdftr', 1); rq.onupgradeneeded = function () { rq.result.createObjectStore('c'); }; rq.onsuccess = function () { db = rq.result; dbq.forEach(function (f) { f(); }); dbq = []; }; rq.onerror = function () { db = false; dbq.forEach(function (f) { f(); }); dbq = []; }; } catch (e) { db = false; }
    function h(s) { var x = 5381; for (var i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return (x >>> 0).toString(36) + '.' + s.length; }
    function cget(k, cb) { var go = function () { if (!db) return cb(null); try { var r = db.transaction('c').objectStore('c').get(k); r.onsuccess = function () { cb(r.result || null); }; r.onerror = function () { cb(null); }; } catch (e) { cb(null); } }; db === null ? dbq.push(go) : go(); }
    var NOQ = { add: function () {}, send: function (id, core, src, tgt) { N.translate(id, core, src, tgt); }, flush: function () {}, intercept: function () { return false; }, cancelAll: function () {}, alive: null, win: function (n) { return n; }, low: function (n) { return n - 1; } };
    var Q = (U && U.mkQ) ? U.mkQ(N) : NOQ, PF = function (k, ms, n) { Q.add(k, ms, n); }, wq = [];
    function cflush() { if (!wq.length || !db) { if (!db) wq = []; return; } var a = wq; wq = []; var t0 = Date.now(); try { var tx = db.transaction('c', 'readwrite'), st = tx.objectStore('c'); a.forEach(function (x) { st.put(x[1], x[0]); }); tx.oncomplete = function () { PF('cacheWrite', Date.now() - t0, a.length); }; } catch (e) {} }
    function cput(k, v) { wq.push([k, v]); if (wq.length >= 16) cflush(); }
    try { addEventListener('pagehide', cflush); document.addEventListener('visibilitychange', function () { if (document.hidden) cflush(); }); } catch (e) {}
    function cmany(keys, cb) {
      var go = function () {
        if (!db || !keys.length) return cb({});
        try { var st = db.transaction('c').objectStore('c'), out = {}, n = keys.length, one = function () { if (--n === 0) cb(out); };
          keys.forEach(function (k) { var r = st.get(k); r.onsuccess = function () { if (r.result) out[k] = r.result; one(); }; r.onerror = one; });
        } catch (e) { cb({}); }
      };
      if (db !== null) go(); else dbq.push(go);   // db === false: no saved copy available, go() then answers at once (it used to wait forever)
    }
    var STOP = { id: [' yang ', ' dan ', ' di ', ' untuk ', ' dengan ', ' ini ', ' itu '], fr: [' le ', ' la ', ' les ', ' des ', ' et ', ' est ', ' une '], es: [' el ', ' los ', ' las ', ' que ', ' una ', ' por ', ' con '], it: [' il ', ' che ', ' della ', ' una ', ' per ', ' non ', ' sono '], en: [' the ', ' and ', ' of ', ' to ', ' is ', ' in ', ' that '] };
    function detect(s) { var ar = (s.match(/[؀-ۿ]/g) || []).length, lt = (s.match(/[A-Za-z]/g) || []).length; if (ar > lt) return 'ar'; var low = ' ' + s.toLowerCase().replace(/[^a-zàâçéèêëîïôûùüÿñáíóúäöß\s]/g, ' ').replace(/\s+/g, ' ') + ' ', best = 'en', bs = -1; Object.keys(STOP).forEach(function (k) { var c = 0; STOP[k].forEach(function (w) { c += low.split(w).length - 1; }); if (c > bs && c > 0) { bs = c; best = k; } }); return best; }
    // ---- UI
    var st = document.createElement('style'); st.textContent = '.tro{position:absolute;inset:0;pointer-events:none;overflow:hidden}body.night .tro{filter:invert(.92) hue-rotate(180deg)}body.sepia .tro{filter:sepia(.45) contrast(.95)}.tro .c{position:absolute}.tro .t{position:absolute;overflow:visible;line-height:1.18;font-family:system-ui,"Noto Naskh Arabic","Noto Sans",sans-serif;word-break:break-word}';
    document.head.appendChild(st);
    var ui = document.createElement('div'); ui.setAttribute('translate', 'no'); ui.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483000;font:600 13px/1.2 system-ui,sans-serif;direction:ltr';
    var IC = { tr: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h9M8.5 3v2M6 5c.6 3.3 2.7 6 5.5 7.5M12 5c-.7 3.4-3 6.2-6.4 8M13 20l4-9 4 9M14.6 17h4.8"/></svg>',
      sp: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5l5 4v-13l-5 4z"/><path d="M16 9a4 4 0 0 1 0 6M18.7 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
      pl: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.9l11-6.8a1 1 0 0 0 0-1.8l-11-6.8A1 1 0 0 0 8 5.2z"/></svg>',
      pa: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>',
      pv: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="5" y="5" width="2.6" height="14" rx="1"/><path d="M19 6v12a.8.8 0 0 1-1.25.65L9.4 12.65a.8.8 0 0 1 0-1.3l8.35-6A.8.8 0 0 1 19 6z"/></svg>',
      nx: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="16.4" y="5" width="2.6" height="14" rx="1"/><path d="M5 6v12a.8.8 0 0 0 1.25.65l8.35-6a.8.8 0 0 0 0-1.3l-8.35-6A.8.8 0 0 0 5 6z"/></svg>',
      x: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
      mn: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5l6 6 6-6"/></svg>',
      mx: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14.5l6-6 6 6"/></svg>' };
    var st2 = document.createElement('style'); st2.textContent = ':root{--lx-bg:rgba(251,247,236,.97);--lx-fg:#14262e;--lx-ln:#d9cdb0;--lx-ac:#b08d57;--lx-soft:rgba(20,38,46,.07)}body.night{--lx-bg:rgba(26,42,50,.97);--lx-fg:#f5eedd;--lx-ln:#2c3f48;--lx-soft:rgba(245,238,221,.09)}'
      + '.lix{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:44px;height:44px;padding:0;border-radius:22px;border:1px solid var(--lx-ln);background:var(--lx-bg);color:var(--lx-fg);font:700 13px system-ui,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.25);cursor:pointer;-webkit-tap-highlight-color:transparent}.lix:active{transform:scale(.94)}.lix.on{background:var(--lx-ac);color:#fff;border-color:var(--lx-ac)}'
      + '@keyframes lxp{0%{box-shadow:0 0 0 0 rgba(176,141,87,.55)}100%{box-shadow:0 0 0 12px rgba(176,141,87,0)}}.lix.live{animation:lxp 1.6s ease-out infinite}'
      + '#bar .lix{height:28px;min-width:30px;width:auto;padding:0 4px;border-radius:8px;box-shadow:0 1px 1px rgba(74,52,30,.18);flex:none}#bar .lix svg{width:18px;height:18px}#bar .lix.live{animation:none;box-shadow:0 0 0 2px rgba(176,141,87,.55)}'
      + '#li-pl{display:none;position:fixed;left:50%;bottom:66px;transform:translateX(-50%);z-index:2147483001;width:min(94vw,350px);box-sizing:border-box;background:var(--lx-bg);color:var(--lx-fg);border:1px solid var(--lx-ln);border-radius:22px;box-shadow:0 8px 28px rgba(0,0,0,.3);padding:10px 12px 12px;font:13px system-ui,sans-serif}'
      + '#li-pl .hd{display:flex;align-items:center;gap:8px;direction:ltr}#li-pl .hd b{flex:1;font-weight:700;text-align:center}#li-pl .ib{width:34px;height:34px;min-width:34px;border-radius:17px;border:0;background:var(--lx-soft);color:var(--lx-fg);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0}'
      + '#li-pl .cr{display:flex;align-items:center;justify-content:center;gap:14px;margin:10px 0 4px;direction:ltr}#li-pl .cr button{width:46px;height:46px;border-radius:23px;border:0;background:var(--lx-soft);color:var(--lx-fg);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0}#li-pl .cr button.big{width:60px;height:60px;border-radius:30px;background:var(--lx-ac);color:#fff}'
      + '#li-pl .rw{display:flex;align-items:center;gap:10px;margin-top:10px}#li-pl .rw span{min-width:70px;opacity:.85}#li-pl .rw b{min-width:38px;text-align:center}#li-pl input[type=range]{direction:ltr;flex:1;accent-color:var(--lx-ac);height:28px}#li-pl select{flex:1;min-width:0;height:34px;border-radius:10px;border:1px solid var(--lx-ln);background:var(--lx-soft);color:var(--lx-fg)}'
      + '#li-pl.mini{display:flex!important;direction:ltr!important;align-items:center;gap:6px;width:auto;max-width:94vw;padding:6px 10px;border-radius:30px}#li-pl.mini .hd,#li-pl.mini .cr{display:contents}#li-pl.mini .hd b,#li-pl.mini .rw,#li-pl.mini [data-r=nv],#li-pl.mini [data-r=st],#li-pl.mini [data-a=html]{display:none!important}#li-pl.mini .cr button{width:38px;height:38px;border-radius:19px}#li-pl.mini .cr button.big{width:44px;height:44px;border-radius:22px}#li-pl.mini .ib[data-a=x]{order:9}#li-pl.mini .hd .hx{order:0}#li-pl.mini .cr button[data-a=pv]{order:1}#li-pl.mini .cr button[data-a=pp]{order:2}#li-pl.mini .cr button[data-a=nx]{order:3}';
    document.head.appendChild(st2);
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'lix'; btn.innerHTML = IC.tr; btn.setAttribute('aria-label', L('tr')); ui.appendChild(btn); ui.style.display = 'flex'; ui.style.gap = '10px'; ui.style.alignItems = 'center';
    var menu = document.createElement('div'); menu.style.cssText = 'display:none;position:absolute;bottom:50px;left:0;min-width:150px;background:#fbf7ec;color:#1d2b33;border:1px solid #d9cdb0;border-radius:14px;padding:6px;box-shadow:0 6px 18px rgba(0,0,0,.25)'; ui.appendChild(menu);
    var tip = document.createElement('div'); tip.style.cssText = 'display:none;position:absolute;bottom:50px;left:0;max-width:78vw;background:rgba(29,43,51,.92);color:#f5eedd;border-radius:10px;padding:7px 11px;font:600 12px/1.4 system-ui,sans-serif'; ui.appendChild(tip);
    var tt = 0; function say(t, ms) { tip.textContent = t; tip.style.display = 'block'; clearTimeout(tt); if (ms) tt = setTimeout(function () { tip.style.display = 'none'; }, ms); }
    document.body.appendChild(ui);
    function label() { if (busy > 0) btn.textContent = '…'; else btn.innerHTML = IC.tr; }
    // ---- extract text blocks of one page
    function blocksOf(items, vp) {
      var G = window.__PDFGEO; if (G && G.blocksAsync) return G.blocksAsync(items, vp.width, vp.height).then(function (bl) { return bl.map(function (b) { return { text: b.txt, l: b.l, r: b.r, t: b.t, b: b.b, fs: b.fs, rtl: b.rtl }; }); }).catch(function () { return blocksOfJs(items, vp); });
      return blocksOfJs(items, vp);
    }
    function blocksOfJs(items, vp) {
      var G = window.__PDFGEO; if (G) { try { return G.pageBlocks(items, vp.width, vp.height).map(function (b) { return { text: b.txt, l: b.l, r: b.r, t: b.t, b: b.b, fs: b.fs, rtl: b.rtl }; }); } catch (e) {} }
      var its = items.filter(function (i) { return i.str && i.str.trim(); }).map(function (i) { var fs = Math.hypot(i.transform[0], i.transform[1]) || i.height || 10; return { s: i.str, x: i.transform[4], y: vp.height - i.transform[5], w: i.width || 0, fs: fs }; });
      its.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
      var lines = [], cur = null;
      its.forEach(function (i) { if (cur && Math.abs(i.y - cur.y) < Math.max(i.fs, cur.fs) * 0.45) cur.it.push(i); else { cur = { y: i.y, it: [i] }; lines.push(cur); } });
      var segs = [];
      lines.forEach(function (ln) {
        ln.it.sort(function (a, b) { return a.x - b.x; });
        var g = [ln.it[0]];
        for (var k = 1; k <= ln.it.length; k++) { var a = ln.it[k - 1], b = ln.it[k]; if (b && b.x - (a.x + a.w) <= Math.max(a.fs, b.fs) * 2.2) { g.push(b); continue; } if (g.length) { segs.push(mkSeg(g)); } g = b ? [b] : []; }
      });
      function mkSeg(g) { var raw = g.map(function (i) { return i.s; }).join(''), rtl = (raw.match(/[؀-ۿ]/g) || []).length > raw.length / 3, arr = rtl ? g.slice().reverse() : g, txt = ''; arr.forEach(function (i, n) { var p = arr[n - 1]; if (n) { var gap = rtl ? (p.x - (i.x + i.w)) : (i.x - (p.x + p.w)); if (gap > i.fs * 0.15 && !/^\s/.test(i.s) && !/\s$/.test(p.s)) txt += ' '; } txt += i.s; }); var fs = 0, l = 1e9, r = -1e9; g.forEach(function (i) { fs = Math.max(fs, i.fs); l = Math.min(l, i.x); r = Math.max(r, i.x + i.w); }); return { text: txt.replace(/\s+/g, ' ').trim(), l: l, r: r, t: g[0].y - fs * 0.85, b: g[0].y + fs * 0.25, fs: fs, rtl: rtl }; }
      segs.sort(function (a, b) { return a.t - b.t || a.l - b.l; });
      var bl = [];
      segs.forEach(function (s) {
        var best = null;
        for (var i = bl.length - 1; i >= 0 && i > bl.length - 40; i--) { var b = bl[i], ov = Math.min(b.r, s.r) - Math.max(b.l, s.l), minw = Math.min(b.r - b.l, s.r - s.l);
          if (s.t - b.b <= s.fs * 0.9 && s.t >= b.t && ov > minw * 0.4 && Math.abs(b.fs - s.fs) <= s.fs * 0.2 && (Math.abs(b.l - s.l) < s.fs * 3 || Math.abs(b.r - s.r) < s.fs * 3)) { best = b; break; } }
        if (best) { var j = /-$/.test(best.text) && /^[a-zà-ÿ]/.test(s.text) ? '' : ' '; best.text = (j ? best.text : best.text.slice(0, -1)) + j + s.text; best.l = Math.min(best.l, s.l); best.r = Math.max(best.r, s.r); best.b = s.b; }
        else bl.push({ text: s.text, l: s.l, r: s.r, t: s.t, b: s.b, fs: s.fs, rtl: s.rtl });
      });
      return bl.filter(function (b) { return /\p{L}{2}/u.test(b.text); });
    }
    function pageEl(n) { return document.querySelectorAll('.pg')[n - 1]; }
    function rect(n) { var el = pageEl(n); return el && el.clientWidth ? el : null; }
    // ---- paint translated blocks of page n
    function paint(n) {
      var d = store[n]; if (!d || !d.done || !tgt) return; var el = rect(n), cv = el && el.querySelector('canvas'); if (!el || !cv) return;
      var old = el.querySelector('.tro'); if (old) old.remove();
      var box = document.createElement('div'); box.className = 'tro'; el.appendChild(box); var k = el.clientWidth / d.w, kv = el.clientHeight / d.h, ctx = null; try { ctx = cv.getContext('2d'); } catch (e) {}
      var sx = cv.width / d.w, sy = cv.height / d.h, rtlT = tgt === 'ar';
      d.blocks.forEach(function (b, bi) {
        if (!b.tr) return; var pad = b.fs * 0.15, L0 = b.l - pad, T0 = b.t - pad * 0.6, W0 = b.r - b.l + pad * 2, H0 = b.b - b.t + pad * 1.2, bg = '#fff', fg = '#111';
        try { var px = ctx.getImageData(Math.max(0, Math.floor(L0 * sx) - 1), Math.max(0, Math.floor(T0 * sy) - 1), 1, 1).data; if (px[3]) { bg = 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')'; var lum = (px[0] * 299 + px[1] * 587 + px[2] * 114) / 1000; fg = lum > 140 ? '#111' : '#f5f5f5'; } } catch (e) {}
        var c = document.createElement('div'); c.className = 'c'; c.style.cssText = 'left:' + L0 * k + 'px;top:' + T0 * kv + 'px;width:' + W0 * k + 'px;height:' + H0 * kv + 'px;background:' + bg; box.appendChild(c);
        var nxt = d.blocks.reduce(function (m, o) { return (o !== b && o.t >= b.b - 1 && Math.min(o.r, b.r) - Math.max(o.l, b.l) > 0 && o.t < m) ? o.t : m; }, d.h);
        var maxH = Math.max(H0, nxt - T0 - b.fs * 0.3) * kv, t = document.createElement('div'); t.className = 't'; t.textContent = b.tr; t.dir = rtlT ? 'rtl' : 'ltr';
        var fs = b.fs * k * 0.97, minfs = fs * 0.5; t.style.cssText = 'left:' + L0 * k + 'px;top:' + T0 * kv + 'px;width:' + W0 * k + 'px;color:' + fg + ';text-align:' + (rtlT ? 'right' : 'left') + ';font-size:' + fs + 'px';
        box.appendChild(t); var guard = 0; while (t.scrollHeight > maxH && fs > minfs && guard++ < 30) { fs *= 0.93; t.style.fontSize = fs + 'px'; }
        t.style.background = 'transparent';
      });
    }
    // ---- translate one page
    function ensure(n) {
      if (!tgt) return; var s = store[n]; if (s) { if (s.done) paint(n); return; }
      s = store[n] = { done: false, blocks: [], w: 1, h: 1 }; var myRun = run, tx0 = Date.now(); busy++; label();
      getDoc().then(function (dd) { return dd.getPage(n); }).then(function (pg) { var vp = pg.getViewport({ scale: 1 }); s.w = vp.width; s.h = vp.height; return pg.getTextContent().then(function (tc) { return blocksOf(tc.items, vp); }); }).then(function (bl) {
        if (myRun !== run) { busy--; label(); return; } s.blocks = bl; PF('extract', Date.now() - tx0, 1);
        if (!bl.length) { noText++; s.done = true; busy--; label(); if (noText >= 2 && !asked.scan) { asked.scan = 1; say(L('scan'), 6000); } return; }
        if (!SRC) { SRC = detect(bl.map(function (b) { return b.text; }).join(' ').slice(0, 4000)); if (SRC === tgt) { busy--; label(); revert(true); return; } }
        var left = bl.length; function one() { left--; if (left <= 0) { s.done = true; cflush(); busy--; label(); if (myRun === run) { paint(n); if (s.failed) say(L('tfail') + ' ' + n + ' [' + s.failed + ']', 10000); else say(L('mt') + ' · ' + NAMES[tgt], 2200); } } }
        var work = [];
        bl.forEach(function (b) {
          b.chunks = U.chunks(b.text, 380); b.res = []; b.left = b.chunks.length;
          var fin = function (ci, v, bad) { b.res[ci] = v; if (bad) b.bad = bad; if (--b.left === 0) { b.tr = b.bad ? '' : b.res.join(' '); if (b.bad) { s.failed = s.failed || b.bad; lastWhy = b.bad; } one(); } };
          b.chunks.forEach(function (core, ci) {
            if (!/\p{L}/u.test(core)) { fin(ci, core); return; }
            work.push({ b: b, ci: ci, core: core, k: '2|' + tgt + '|' + SRC + '|' + h(core), fin: fin });
          });
        });
        // the saved copy is read for the whole page at once, the pieces that are not in it go out together
        var tc0 = Date.now();
        cmany(work.map(function (w) { return w.k; }), function (hit) {
          PF('cacheRead', Date.now() - tc0, work.length); if (myRun !== run) return;
          var any = false;
          work.forEach(function (w) { var c = hit[w.k]; if (c && c.t === w.core) { w.fin(w.ci, c.v); return; } var id = 'p' + (++seq); pend[id] = { b: w.b, ci: w.ci, core: w.core, k: w.k, run: myRun, fin: w.fin }; Q.send(id, w.core, SRC, tgt); any = true; });
          if (any) Q.flush();
        });
      }).catch(function () { busy--; label(); delete store[n]; });
    }
    Q.alive = function (id) { return !!pend[id]; };
    function onRes(d) {
      var p = pend[d.id]; if (!p) return; delete pend[d.id]; if (p.run !== run) return;
      if (d.kind === 'ok' && d.text) { var v = U.clean(d.text, p.core, tgt); cput(p.k, { t: p.core, v: v }); p.fin(p.ci, v); } else { var why = String(d.text || d.kind || 'error').slice(0, 90); try { console.error('[li-tr] page translate failed: ' + why); } catch (x) {} p.fin(p.ci, p.core, why); }
    }
    window.addEventListener('message', function (e) {
      var d = e.data; if (!d || !d.liTr) return;
      if (!d.id) { if (d.kind === 'prep') say(L('prep'), 0); else if (d.kind === 'ready') say(L('work') + '…', 1500); else if (d.kind === 'nomodel' || d.kind === 'err-all') { revert(true); say(L('fail') + (d.text ? ' [' + String(d.text).slice(0, 160) + ']' : ''), 12000); } return; }
      if (Q.intercept(d, onRes)) return;
      onRes(d);
    });
    function visible() { var sc = document.getElementById('sc'); if (!sc) return []; var t = sc.scrollTop, b = t + sc.clientHeight, out = []; [].forEach.call(document.querySelectorAll('.pg'), function (el, i) { var top = el.offsetTop - sc.offsetTop, bot = top + el.offsetHeight; if (bot > t - 400 && top < b + 400) out.push(i + 1); }); return out; }
    function refresh() { if (!tgt) return; var v = visible(); v.forEach(ensure); if (v.length) ensure(v[v.length - 1] + 1); }
    var rt = 0; function later() { clearTimeout(rt); rt = setTimeout(refresh, 160); }
    var sc0 = document.getElementById('sc'); if (sc0) sc0.addEventListener('scroll', later, { passive: true });
    new MutationObserver(function (ms) { if (!tgt) return; for (var i = 0; i < ms.length; i++) { var m = ms[i]; if ([].some.call(m.addedNodes, function (x) { return x.nodeType === 1 && x.tagName === 'CANVAS'; })) { later(); break; } } }).observe(document.getElementById('pages') || document.body, { childList: true, subtree: true });
    function start(t) { revert(true); tgt = t; run++; SRC = null; store = {}; noText = 0; asked = {}; btn.classList.add('on'); say(L('work') + '…', 0); try { localStorage.setItem('li-pdf-tr:' + (window.__LI && window.__LI.id), t); } catch (e) {} refresh(); }
    function revert(quiet) { try { Q.cancelAll(); } catch (e) {} bulkStop(true); run++; pend = {}; tgt = null; store = {}; busy = 0; label(); [].forEach.call(document.querySelectorAll('.tro'), function (x) { x.remove(); }); btn.classList.remove('on'); tip.style.display = 'none'; try { localStorage.removeItem('li-pdf-tr:' + (window.__LI && window.__LI.id)); } catch (e) {} if (!quiet) say(L('orig'), 1500); }
    // ---- whole-book translation: runs in the background page by page (3 at a time), keeps the app alive, resumes when the book is opened again
    var B = null, bseq = 0, lastWhy = '';
    function bkey() { return 'li-pdf-bulk:' + (window.__LI && window.__LI.id); }
    function bnote(on) { try { parent.postMessage({ liBook: 1, type: 'bulk-state', on: !!on, done: B ? B.done : 0, total: B ? B.total : 0 }, '*'); } catch (e) {} }
    function ensureP(n) {
      return new Promise(function (res) {
        ensure(n); var t = setInterval(function () { var s = store[n]; if (!tgt || !s || s.done) { clearInterval(t); res(!!(s && s.done && !s.failed && s.blocks && s.blocks.length)); } }, 250);
      });
    }
    function bulkStart() {
      if (!tgt || (B && B.on)) return;
      getDoc().then(function (dd) {
        var cur = (window.__pcur && window.__pcur()) || 1, order = [], i;
        for (i = cur; i <= dd.numPages; i++) order.push(i); for (i = 1; i < cur; i++) order.push(i);
        B = { on: true, total: dd.numPages, done: 0, i: 0, fly: 0, order: order, run: run, id: ++bseq };
        try { localStorage.setItem(bkey(), '1'); } catch (e) {} bnote(true); bkick(B);
      });
    }
    function bkick(b) {
      if (!b.on || b.run !== run || b !== B) return;
      while (b.fly < 3 && b.i < b.order.length) {
        var n = b.order[b.i++]; b.fly++;
        ensureP(n).then(function (ok) { b.fly--; b.done++; if (!ok && store[n] && store[n].failed) b.bad = (b.bad || 0) + 1; if (b.on && b === B) { say(L('bulkp') + ' · ' + b.done + ' / ' + b.total + (b.bad ? ' · ' + L('bbad') + ' ' + b.bad : ''), b.done >= b.total ? 6000 : 0); if (b.done % 5 === 0) bnote(true); bkick(b); } });
      }
      if (b.done >= b.total) { b.on = false; B = null; bnote(false); window.__liBulkDone = (window.__liBulkDone || 0) + 1; }
    }
    function bulkStop(keepFlag) { if (B) { B.on = false; B = null; bnote(false); } if (!keepFlag) { try { localStorage.removeItem(bkey()); } catch (e) {} } }
    // ---- save the translation as a new PDF (original pages with the translated text drawn over them) and add it to the library
    function wrapDraw(ctx, text, x, y, w, lh, rtl) {
      var words = text.split(/\s+/), lines = [], cur = '';
      words.forEach(function (wd) { var t = cur ? cur + ' ' + wd : wd; if (cur && ctx.measureText(t).width > w) { lines.push(cur); cur = wd; } else cur = t; });
      if (cur) lines.push(cur); return lines;
    }
    function drawPage(ctx, cv, d, sc) {
      d.blocks.forEach(function (b) {
        if (!b.tr) return; var pad = b.fs * 0.15, L0 = (b.l - pad) * sc, T0 = (b.t - pad * 0.6) * sc, W0 = (b.r - b.l + pad * 2) * sc, H0 = (b.b - b.t + pad * 1.2) * sc, bg = '#fff', fg = '#111';
        try { var px = ctx.getImageData(Math.max(0, Math.floor(L0) - 1), Math.max(0, Math.floor(T0) - 1), 1, 1).data; if (px[3]) { bg = 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')'; fg = (px[0] * 299 + px[1] * 587 + px[2] * 114) / 1000 > 140 ? '#111' : '#f5f5f5'; } } catch (e) {}
        var nxt = d.blocks.reduce(function (m, o) { return (o !== b && o.t >= b.b - 1 && Math.min(o.r, b.r) - Math.max(o.l, b.l) > 0 && o.t < m) ? o.t : m; }, d.h), maxH = Math.max(H0, (nxt - (b.t - pad * 0.6) - b.fs * 0.3) * sc);
        ctx.fillStyle = bg; ctx.fillRect(L0, T0, W0, H0);
        var rtl = tgt === 'ar', fs = b.fs * sc * 0.97, lines, g = 0;
        ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = rtl ? 'right' : 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = fg;
        do { ctx.font = fs + 'px "Segoe UI",Tahoma,Arial,sans-serif'; lines = wrapDraw(ctx, b.tr, 0, 0, W0, fs * 1.25, rtl); if (lines.length * fs * 1.25 <= maxH || fs < b.fs * sc * 0.5) break; fs *= 0.93; } while (g++ < 30);
        if (lines.length * fs * 1.25 > H0) { ctx.fillStyle = bg; ctx.fillRect(L0, T0, W0, lines.length * fs * 1.25); ctx.fillStyle = fg; }
        lines.forEach(function (ln, i) { ctx.fillText(ln, rtl ? L0 + W0 : L0, T0 + i * fs * 1.25); });
      });
    }
    function buildPdf(pgs) {
      var parts = [], off = 0, xref = [], enc = new TextEncoder();
      function w(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); off += b.length; }
      function obj(n, body) { xref[n] = off; w(n + ' 0 obj\n' + body + '\nendobj\n'); }
      w('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'); var kids = [];
      pgs.forEach(function (p, i) { kids.push((5 + 3 * i) + ' 0 R'); });
      obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pgs.length + ' >>');
      pgs.forEach(function (p, i) {
        var im = 3 + 3 * i, ct = 4 + 3 * i, pg = 5 + 3 * i, c = 'q ' + p.pw + ' 0 0 ' + p.ph + ' 0 0 cm /Im0 Do Q';
        xref[im] = off; w(im + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpg.length + ' >>\nstream\n'); w(p.jpg); w('\nendstream\nendobj\n');
        obj(ct, '<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream');
        obj(pg, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + p.pw + ' ' + p.ph + '] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + ct + ' 0 R >>');
      });
      var n = 3 + 3 * pgs.length, x0 = off, tb = 'xref\n0 ' + n + '\n0000000000 65535 f \n'; for (var k = 1; k < n; k++) tb += ('0000000000' + xref[k]).slice(-10) + ' 00000 n \n';
      w(tb + 'trailer\n<< /Size ' + n + ' /Root 1 0 R >>\nstartxref\n' + x0 + '\n%%EOF'); var out = new Uint8Array(off), o = 0; parts.forEach(function (b) { out.set(b, o); o += b.length; }); return out;
    }
    var exporting = false;
    function exportPdf() {
      if (!tgt || exporting) return; exporting = true; var myRun = run, pgs = [], dd0;
      function fail(e) { exporting = false; say(L('pdfno') + (e && e.message ? ' [' + String(e.message).slice(0, 60) + ']' : ''), 8000); }
      getDoc().then(function (dd) {
        dd0 = dd; var n = 1;
        function next() {
          if (myRun !== run) { exporting = false; return; }
          if (n > dd0.numPages) return done();
          say(L('pdfp') + ' · ' + n + ' / ' + dd0.numPages, 0);
          return ensureP(n).then(function () { if (store[n] && store[n].failed) throw new Error('page ' + n + ': ' + store[n].failed); return dd0.getPage(n); }).then(function (pg) {
            var vp1 = pg.getViewport({ scale: 1 }), sc = Math.min(1.6, 1500 / vp1.width), vp = pg.getViewport({ scale: sc }), cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
            var ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
            return pg.render({ canvasContext: ctx, viewport: vp }).promise.then(function () { var d = store[n]; if (d && d.done) drawPage(ctx, cv, d, sc); return new Promise(function (r) { cv.toBlob(r, 'image/jpeg', 0.74); }); }).then(function (bl) { return bl.arrayBuffer(); }).then(function (ab) {
              pgs.push({ jpg: new Uint8Array(ab), w: cv.width, h: cv.height, pw: Math.round(vp1.width * 100) / 100, ph: Math.round(vp1.height * 100) / 100 }); cv.width = cv.height = 0; n++;
              return new Promise(function (r) { setTimeout(r, 0); }).then(next);
            });
          });
        }
        return next();
      }).catch(fail);
      function done() {
        var bytes = buildPdf(pgs), nm = (window.__LI && (window.__LI.title || window.__LI.name)) || document.title || 'Book';
        try { parent.postMessage({ liBook: 1, type: 'save-pdf', name: String(nm).replace(/\.pdf$/i, '') + ' (' + NAMES[tgt] + ')', buf: bytes.buffer }, '*', [bytes.buffer]); exporting = false; say(L('pdfok'), 6000); } catch (e) { fail(e); }
      }
    }
    window.__liBulk = { start: bulkStart, stop: bulkStop, state: function () { return B; } }; window.__liExportPdf = exportPdf;
    function sample() { return getDoc().then(function (dd) { return dd.getPage(Math.min(dd.numPages, 2)); }).then(function (pg) { return pg.getTextContent(); }).then(function (tc) { return tc.items.map(function (i) { return i.str; }).join(' ').slice(0, 3000); }).catch(function () { return ''; }); }
    function showMenu() { menu.innerHTML = ''; var items = []; if (tgt) items.push(['', L('orig')]); Object.keys(NAMES).forEach(function (k) { if (k !== SRC) items.push([k, NAMES[k]]); }); if (N.packs) items.push(['@packs', L('pk')]); if (N.setOnline) items.push(['@online', (N.online && N.online() ? '✓ ' : '') + L('on')]); if (N.setHQ) items.push(['@hq', (N.hq && N.hq() ? '✓ ' : '') + L('hq')]); items.push(['@html', L('toh')]); if (tgt) { items.push(['@bulk', (B && B.on ? '✓ ' : '') + L('bulk')]); items.push(['@pdf', L('pdfx')]); } items.forEach(function (it) { var b = document.createElement('button'); b.type = 'button'; b.textContent = it[1]; b.style.cssText = 'display:block;width:100%;text-align:start;border:0;background:' + (it[0] === tgt ? '#e8dec3' : 'none') + ';padding:9px 12px;border-radius:9px;font:600 14px system-ui,sans-serif;color:#1d2b33'; b.onclick = function (ev) { ev.stopPropagation(); menu.style.display = 'none'; if (it[0] === '@packs') { try { parent.liPacksDlg && parent.liPacksDlg(); } catch (x) {} } else if (it[0] === '@online') { try { if (N.online() || confirm(L('onw'))) N.setOnline(!N.online()); } catch (x) {} } else if (it[0] === '@hq') { try { N.setHQ(!N.hq()); } catch (x) {} } else if (it[0] === '@html') { parent.postMessage({ liBook: 1, type: 'pdf-to-html', tr: tgt || '' }, '*'); } else if (it[0] === '@bulk') { if (B && B.on) bulkStop(); else bulkStart(); } else if (it[0] === '@pdf') { exportPdf(); } else if (it[0]) start(it[0]); else revert(); }; menu.appendChild(b); }); menu.style.display = 'block'; }
    var lp = 0, longp = false;
    btn.addEventListener('touchstart', function () { longp = false; lp = setTimeout(function () { longp = true; sample().then(function (s) { SRC = SRC || detect(s); showMenu(); }); }, 550); }, { passive: true });
    btn.addEventListener('touchend', function () { clearTimeout(lp); }, { passive: true });
    btn.addEventListener('click', function (e) { e.stopPropagation(); if (longp) { longp = false; return; } if (menu.style.display === 'block') { menu.style.display = 'none'; return; } if (tgt) { showMenu(); return; }
      sample().then(function (s) { SRC = SRC || detect(s); showMenu(); }); });
    // ---- read aloud, page after page (works with the screen off through the notification) ----
    var LS = { on: false, tok: 0 };
    function lsay(on) { try { parent.postMessage({ liBook: 1, type: 'plisten-state', on: on }, '*'); } catch (e) {} }
    function lchunks(t) {
      var TP = parent.liTtsPrep || window.liTtsPrep; if (TP) return TP.chunks(t);
      var out = [], re = /[^.!?؟۔…\n]+[.!?؟۔…]*\s*/g, m, c = '';
      while ((m = re.exec(t))) { var x = m[0]; while (x.length > 240) { var cut = x.lastIndexOf(' ', 220); if (cut < 80) cut = 220; if (c) { out.push(c); c = ''; } out.push(x.slice(0, cut)); x = x.slice(cut); } if ((c + x).length > 220 && c) { out.push(c); c = x; } else c += x; }
      if (c.trim()) out.push(c); out = out.filter(function (x) { return /[A-Za-z0-9\u00C0-\u024F\u0600-\u06FF]/.test(x); }); return out;
    }
    function llang(t) {
      var TP = parent.liTtsPrep || window.liTtsPrep;
      if (TP ? TP.lang(t, 'en') === 'ar' : /[؀-ۿ]/.test(t)) return 'ar'; var l = ' ' + t.slice(0, 1500).toLowerCase() + ' ', best = 'en', bs = 0;
      var W = { fr: [' le ', ' la ', ' les ', ' des ', ' est ', ' une '], es: [' el ', ' los ', ' que ', ' una ', ' es ', ' por '], it: [' il ', ' che ', ' di ', ' una ', ' è ', ' per '], id: [' yang ', ' dan ', ' di ', ' ini ', ' itu ', ' dengan '], en: [' the ', ' and ', ' of ', ' to ', ' is ', ' in '] };
      Object.keys(W).forEach(function (k) { var c = 0; W[k].forEach(function (w) { c += l.split(w).length - 1; }); if (c > bs) { bs = c; best = k; } }); return best;
    }
    // Text of a page in reading order, ready for the voice. Lines are rebuilt from the item positions; Arabic lines that some PDF makers store
    // in screen order (letters or words reversed) are turned back by checking which order gives real Arabic words (the same word list the converter uses).
    var AR = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/, DG = /[0-9٠-٩۰-۹]+/g;
    function revDigits(t) { return t.replace(DG, function (m) { return m.split('').reverse().join(''); }); }
    function arScore(t, ar) { var w = t.split(/[^؀-ۿ]+/).filter(function (x) { return x.length > 1; }); if (!w.length || !ar) return -1; var nm = parent.liArFixNorm || function (z) { return z; }, k = 0; w.forEach(function (x) { if (ar.known(nm(x))) k++; }); return k / w.length; }
    function joinItems(its) {
      var o = '', prev = null;
      its.forEach(function (it) {
        if (!it.s) return;
        if (prev && !/^\s/.test(it.s) && !/\s$/.test(prev.s)) { var gap = Math.max(it.x - (prev.x + prev.w), prev.x - (it.x + it.w)); if (gap > 0.22 * Math.max(it.h, prev.h, 1) || (prev.s.length > 2 && it.s.length > 2 && gap > -0.1 * it.h)) o += ' '; }
        o += it.s; prev = it;
      });
      return o;
    }
    function lineText(its, ar) {
      var A = joinItems(its); if (!AR.test(A)) return A;
      var R = its.slice().reverse(), B = revDigits(joinItems(R)), C = revDigits(joinItems(R.map(function (it) { return { s: it.s.split('').reverse().join(''), x: it.x, w: it.w, h: it.h }; })));
      var D = joinItems(its.map(function (it) { return { s: it.s.split('').reverse().join(''), x: it.x, w: it.w, h: it.h }; }));
      var cand = [A, B, C, D], sc = cand.map(function (c) { return arScore(c, ar); }), best = 0;
      if (sc[0] < 0) return A;
      for (var i = 1; i < 4; i++) if (sc[i] > sc[best] + 0.15) best = i; // keep the stored order unless another order is clearly better
      return cand[best];
    }
    // Words stored letter-by-letter in screen order: keep the order that gives real Arabic words.
    function fixPara(t, ar) {
      if (!ar || !AR.test(t)) return t;
      var rv = t.replace(/[؀-ۿ]+/g, function (w) { return w.split('').reverse().join(''); });
      return arScore(rv, ar) > arScore(t, ar) + 0.2 ? revDigits(rv) : t;
    }
    function ptextLines(tc, ar) {
      var lines = [], cur = null;
      tc.items.forEach(function (it) {
        var str = String(it.str == null ? '' : it.str).normalize('NFKC'); if (!str) return;
        var tr = it.transform || [1, 0, 0, 1, 0, 0], h = Math.abs(it.height) || Math.hypot(tr[2], tr[3]) || 8, o = { s: str, x: tr[4], y: tr[5], w: Math.abs(it.width) || 0, h: h };
        if (cur && Math.abs(cur.y - o.y) < 0.55 * Math.max(cur.h, h)) cur.its.push(o); else { cur = { y: o.y, h: h, its: [o] }; lines.push(cur); }
        if (it.hasEOL) cur = null;
      });
      return lines.map(function (l) { return lineText(l.its, ar).replace(/\s+/g, ' ').trim(); }).filter(Boolean).join(' ');
    }
    // Text of a page in reading order: the same page geometry as the HTML converter (columns, headers and page numbers left out), then the Arabic order check.
    function ptext(n) {
      var arP = Promise.resolve(null); try { arP = parent.liArFix ? parent.liArFix.load().catch(function () { return null; }) : arP; } catch (e) {}
      window.__liPrio = window.__liPrio || {}; window.__liPrio[n] = 1;
      return Promise.all([getDoc().then(function (d) { return d.getPage(n); }), arP]).then(function (r) {
        var pg = r[0], ar = r[1], G = window.__PDFGEO;
        return pg.getTextContent().then(function (tc) {
          delete window.__liPrio[n]; var vp = pg.getViewport({ scale: 1 }), out = '';
          var fin = function () { if (!out) out = ptextLines(tc, ar).replace(/\s+/g, ' ').trim(); return out; };
          if (G && G.blocksAsync) return G.blocksAsync(tc.items, vp.width, vp.height).then(function (bl) { out = bl.map(function (b) { return fixPara(b.txt, ar); }).join('. ').replace(/\s+/g, ' ').trim(); return fin(); }).catch(function () { try { out = G.pageBlocks(tc.items, vp.width, vp.height).map(function (b) { return fixPara(b.txt, ar); }).join('. ').replace(/\s+/g, ' ').trim(); } catch (e) { out = ''; } return fin(); });
          return fin();
        });
      });
    }
    // ---- neural voice in the PDF reader: the same engines, voice choice and loaded models as the book reader (parent.liNtLoad); pieces are queued ahead
    function nvOn() { return !!gget().neural; }
    function nstart(lg, G) {
      return parent.liNtLoad().then(function (N) {
        return N.glue.prepare(lg).then(function (x) {
          var AC = window.AudioContext || window.webkitAudioContext; LS.ctx = LS.ctx || new AC(); LS.ctx.resume();
          N.packs.inUse(x.pack, true); LS.use = x.pack;
          return { N: N, sp: N.speaker({ ctx: LS.ctx, engine: x.eng, voice: x.voice, speed: G.rate || 1, vol: G.vol == null ? 1 : G.vol }) };
        });
      });
    }
    function nstop() {
      var p = LS.nsp; LS.nsp = null; if (p) p.then(function (x) { x.sp.close(); }, function () {});
      if (LS.use) { try { parent.NT.packs.inUse(LS.use, false); } catch (e) {} LS.use = null; }
    }
    function nfail(err, lg, tk, pg) {
      if (tk !== LS.tok || !LS.on) return; var code = err && err.code;
      if (code === 'nolang' || code === 'nopack' || code === 'nosimd') { LS.nbrowser = true; LS.err = code === 'nosimd' ? P.ns : P.nb; lrestart(pg); return; } // said on screen, then the browser voice (never another language's neural voice)
      var m = P.nf + (err && err.message ? ' (' + String(err.message).slice(0, 120) + ')' : ''); lstop(); try { alert(m); } catch (e) {}
    }
    function lstop() { nstop(); LS.on = false; window.__liListening = false; window.__liPrio = {}; LS.wait = null; LS.paused = false; LS.err = ''; LS.tok++; try { window.speechSynthesis.cancel(); } catch (e) {} lsay(false); lpanel(); }
    // Pages are queued ahead (on the phone the whole rest of the document), so reading continues by itself while the page is frozen in the background.
    function lpage(n, tok) {
      var Q = { np: n, out: 0, loading: false, total: 0, start: n }; LS.q = Q;
      // Look-ahead is bounded: at most LOOK pages beyond the one being spoken are prepared (text of text pages is instant; a scanned page is read by OCR
      // only when it is about to be needed). The page being requested is always first; blank pages come back empty and are skipped at once.
      var LOOK = 3;
      function top() {
        if (!LS.on || tok !== LS.tok || Q.loading) return;
        if (Q.np - (Q.cur || Q.start) > LOOK) return;
        if (Q.out >= (Q.slow ? 80 : ((window.LiNative || parent.LiNative) ? 1e6 : 400))) return;
        if (Q.total && Q.np > Q.total) { if (Q.out <= 0) { lstop(); LS.offer = true; LS.xmsg = ''; lpanel(); } return; }
        Q.loading = true; var t0 = Date.now(), tm = setInterval(function () { if (!Q.loading || !LS.on || tok !== LS.tok) { clearInterval(tm); return; } LS.wait = { n: Q.np, s: Math.round((Date.now() - t0) / 1000) }; lpanel(); }, 1000);
        getDoc().then(function (d) { Q.total = d.numPages; if (Q.np > d.numPages) return ''; return ptext(Q.np); }).then(function (t) {
          Q.loading = false; LS.wait = null; if (Date.now() - t0 > 500) Q.slow = true; if (!LS.on || tok !== LS.tok) return;
          var pn = Q.np; Q.np++;
          if (!t) { LS.note = { n: pn, at: Date.now() }; lpanel(); top(); return; }
          var cs = lchunks(t), lg = llang(t), G = {}; try { G = JSON.parse(parent.localStorage.getItem('li-dock') || '{}') || {}; } catch (e) {}
          if (G.neural && !LS.nbrowser) {
            LS.lg = lg; if (!Q.nsp) { Q.nsp = nstart(lg, G); LS.nsp = Q.nsp; }
            var tk = tok, pg = pn;
            Q.nsp.then(function (x) {
              if (!LS.on || tk !== LS.tok) return;
              cs.forEach(function (c, k) {
                var fin = false; Q.out++;
                var dn = function () { if (fin) return; fin = true; Q.out--; if (!LS.on || tk !== LS.tok) return; top(); };
                x.sp.speak(c, { start: function () { if (k === 0 && LS.on && tk === LS.tok) { LS.cur = Q.cur = pg; lpanel(); try { window.__pgo && window.__pgo(pg); } catch (e) {} top(); } }, end: dn, error: function (e) { fin = true; Q.out--; nfail(e, lg, tk, pg); } });
              });
            }, function (e) { nfail(e, lg, tk, pg); });
            top(); return;
          }
          cs.forEach(function (c, k) {
            var TP = parent.liTtsPrep || window.liTtsPrep, cl = TP ? TP.lang(c, lg) : lg, u = new SpeechSynthesisUtterance(c); u.__g = 'p' + pn; u.lang = cl === 'ar' ? 'ar-SA' : cl; u.rate = G.rate || 1; u.volume = (G.vol == null ? 1 : G.vol); LS.lg = lg;
            try { var all = window.speechSynthesis.getVoices() || [], pick; if (TP) pick = TP.pickVoice(all, cl, G.voice); else { var vs = all.filter(function (v) { return (v.lang || '').toLowerCase().indexOf(lg) === 0; }); pick = vs.filter(function (v) { return v.name === G.voice; })[0] || vs[0]; } if (pick) { u.voice = pick; u.lang = pick.lang; } } catch (e) {}
            var fin = false; Q.out++;
            u.onstart = function () { if (k === 0 && LS.on && tok === LS.tok) { LS.cur = Q.cur = pn; lpanel(); try { window.__pgo && window.__pgo(pn); } catch (e) {} top(); } };
            var done = function () { if (fin) return; fin = true; Q.out--; if (!LS.on || tok !== LS.tok) return; top(); };
            u.onend = done; u.onerror = function (ev) { if (ev && (ev.error === 'interrupted' || ev.error === 'canceled')) return; done(); };
            try { window.speechSynthesis.speak(u); } catch (e) { lstop(); }
          });
          top();
        }).catch(function () { Q.loading = false; lstop(); });
      }
      top();
    }
    window.__liPdfStop = function () { if (LS.on) lstop(); };
    window.__liPtext = ptext;
    // ---- player: entry button + control panel (play/pause, previous/next page, speed, volume, voice), like the book reader's dock
    var PL = { en: { ns: 'Neural voices are not available on this device: its WebView is too old (no WebAssembly SIMD). Update Android System WebView in the store. The system voice is used.', l: 'Listen', pp: 'Play / pause', pv: 'Previous page', nx: 'Next page', sp: 'Speed', vo: 'Volume', vc: 'Voice', x: 'Stop', pg: 'Page', au: 'Automatic', nv: 'No voice for this language is installed on this device. Add one in the system speech settings.', prep: 'Reading the text of page #…', nt: 'Page # has no readable text — skipped', toh: 'Convert to an HTML book (faster, better listening)', mn: 'Minimize', mx: 'Expand', nvl: 'Neural voice', nvd: 'Download voice', sv: 'Save the book as an audio file', xp: 'Preparing the audio file — page #', xd: 'Audio file saved', xf: 'The audio file could not be made', xc: 'Saving was cancelled', xn: 'This device cannot save the normal voice as an audio file. Turn on the neural voice.', nf: 'The neural voice failed. Reading stopped.', nb: 'No neural voice is ready for this language; the browser voice is used.', nl: 'Loading voice…', dlq: 'Download the voice pack? Size:', dlf: 'Download failed.', xs: 'Cancel saving' },
      ar: { ns: 'الصوت العصبي غير متاح على هذا الجهاز: مكوّن WebView قديم ولا يدعم WebAssembly SIMD. حدّث «Android System WebView» من المتجر. سيُستخدم صوت النظام.', l: 'استماع', pp: 'تشغيل / إيقاف مؤقت', pv: 'الصفحة السابقة', nx: 'الصفحة التالية', sp: 'السرعة', vo: 'مستوى الصوت', vc: 'الصوت', x: 'إيقاف', pg: 'الصفحة', au: 'تلقائي', nv: 'لا يوجد صوت لهذه اللغة على هذا الجهاز. أضف صوتًا من إعدادات النطق في النظام.', prep: 'جارٍ قراءة نص الصفحة #…', nt: 'الصفحة # بلا نص مقروء — تم تخطيها', toh: 'تحويل إلى كتاب HTML (استماع أسرع وأدق)', mn: 'تصغير', mx: 'تكبير', nvl: 'الصوت العصبي', nvd: 'تنزيل الصوت', sv: 'حفظ الكتاب كملف صوتي', xp: 'جارٍ تجهيز الملف الصوتي — الصفحة #', xd: 'تم حفظ الملف الصوتي', xf: 'تعذّر إنشاء الملف الصوتي', xc: 'أُلغي الحفظ', xk: 'هذا الجهاز لا يملك ضاغط صوت (AAC أو Opus). لم يُحفظ شيء.', xn: 'هذا الجهاز لا يستطيع حفظ الصوت العادي كملف. فعّل الصوت العصبي.', nf: 'تعذّر تشغيل الصوت العصبي. توقفت القراءة.', nb: 'لا يوجد صوت عصبي جاهز لهذه اللغة؛ سيُستخدم صوت المتصفح.', nl: 'جارٍ تحميل الصوت…', dlq: 'هل تريد تنزيل حزمة الصوت؟ الحجم:', dlf: 'فشل التنزيل.', xs: 'إلغاء الحفظ' },
      fr: { ns: 'Les voix neuronales ne sont pas disponibles sur cet appareil : son WebView est trop ancien (pas de WebAssembly SIMD). Mettez à jour Android System WebView dans la boutique. La voix du système est utilisée.', l: 'Écouter', pp: 'Lecture / pause', pv: 'Page précédente', nx: 'Page suivante', sp: 'Vitesse', vo: 'Volume', vc: 'Voix', x: 'Arrêter', pg: 'Page', au: 'Automatique', nv: 'Aucune voix pour cette langue n’est installée. Ajoutez-en une dans les paramètres vocaux du système.', prep: 'Lecture du texte de la page #…', nt: 'La page # n’a pas de texte lisible — ignorée', toh: 'Convertir en livre HTML (écoute plus rapide et plus précise)', mn: 'Réduire', mx: 'Agrandir', nvl: 'Voix neuronale', nvd: 'Télécharger la voix', sv: 'Enregistrer le livre en fichier audio', xp: 'Préparation du fichier audio — page #', xd: 'Fichier audio enregistré', xf: 'Le fichier audio n’a pas pu être créé', xc: 'Enregistrement annulé', xk: 'Aucun compresseur audio (AAC ou Opus) sur cet appareil. Rien n’a été enregistré.', xn: 'Cet appareil ne peut pas enregistrer la voix normale en fichier audio. Activez la voix neuronale.', nf: 'La voix neuronale a échoué. Lecture arrêtée.', nb: 'Aucune voix neuronale n’est prête pour cette langue ; la voix du navigateur est utilisée.', nl: 'Chargement de la voix…', dlq: 'Télécharger le pack vocal ? Taille :', dlf: 'Échec du téléchargement.', xs: 'Annuler l’enregistrement' },
      es: { ns: 'Las voces neuronales no están disponibles en este dispositivo: su WebView es demasiado antiguo (sin WebAssembly SIMD). Actualiza Android System WebView en la tienda. Se usa la voz del sistema.', l: 'Escuchar', pp: 'Reproducir / pausa', pv: 'Página anterior', nx: 'Página siguiente', sp: 'Velocidad', vo: 'Volumen', vc: 'Voz', x: 'Detener', pg: 'Página', au: 'Automático', nv: 'No hay una voz instalada para este idioma. Añade una en los ajustes de voz del sistema.', prep: 'Leyendo el texto de la página #…', nt: 'La página # no tiene texto legible — omitida', toh: 'Convertir en libro HTML (escucha más rápida y precisa)', mn: 'Minimizar', mx: 'Ampliar', nvl: 'Voz neuronal', nvd: 'Descargar la voz', sv: 'Guardar el libro como archivo de audio', xp: 'Preparando el archivo de audio — página #', xd: 'Archivo de audio guardado', xf: 'No se pudo crear el archivo de audio', xc: 'Se canceló el guardado', xk: 'Este dispositivo no tiene compresor de audio (AAC u Opus). No se guardó nada.', xn: 'Este dispositivo no puede guardar la voz normal como archivo de audio. Active la voz neuronal.', nf: 'La voz neuronal falló. Lectura detenida.', nb: 'No hay una voz neuronal lista para este idioma; se usa la voz del navegador.', nl: 'Cargando la voz…', dlq: '¿Descargar el paquete de voz? Tamaño:', dlf: 'Descarga fallida.', xs: 'Cancelar el guardado' },
      it: { ns: 'Le voci neurali non sono disponibili su questo dispositivo: il suo WebView è troppo vecchio (senza WebAssembly SIMD). Aggiorna Android System WebView dallo store. Viene usata la voce di sistema.', l: 'Ascolta', pp: 'Riproduci / pausa', pv: 'Pagina precedente', nx: 'Pagina successiva', sp: 'Velocità', vo: 'Volume', vc: 'Voce', x: 'Ferma', pg: 'Pagina', au: 'Automatico', nv: 'Nessuna voce installata per questa lingua. Aggiungine una nelle impostazioni vocali del sistema.', prep: 'Lettura del testo della pagina #…', nt: 'La pagina # non ha testo leggibile — saltata', toh: 'Converti in libro HTML (ascolto più rapido e preciso)', mn: 'Riduci', mx: 'Espandi', nvl: 'Voce neurale', nvd: 'Scarica la voce', sv: 'Salva il libro come file audio', xp: 'Preparazione del file audio — pagina #', xd: 'File audio salvato', xf: 'Non è stato possibile creare il file audio', xc: 'Salvataggio annullato', xk: 'Nessun compressore audio (AAC o Opus) su questo dispositivo. Non è stato salvato nulla.', xn: 'Questo dispositivo non può salvare la voce normale come file audio. Attiva la voce neurale.', nf: 'La voce neurale non è riuscita. Lettura interrotta.', nb: 'Nessuna voce neurale è pronta per questa lingua; viene usata la voce del browser.', nl: 'Caricamento della voce…', dlq: 'Scaricare il pacchetto vocale? Dimensione:', dlf: 'Download non riuscito.', xs: 'Annulla il salvataggio' },
      id: { ns: 'Suara neural tidak tersedia di perangkat ini: WebView-nya terlalu lama (tanpa WebAssembly SIMD). Perbarui Android System WebView di toko aplikasi. Suara sistem dipakai.', l: 'Dengarkan', pp: 'Putar / jeda', pv: 'Halaman sebelumnya', nx: 'Halaman berikutnya', sp: 'Kecepatan', vo: 'Volume', vc: 'Suara', x: 'Berhenti', pg: 'Halaman', au: 'Otomatis', nv: 'Belum ada suara untuk bahasa ini di perangkat. Tambahkan di pengaturan suara sistem.', prep: 'Membaca teks halaman #…', nt: 'Halaman # tidak memiliki teks yang terbaca — dilewati', toh: 'Ubah ke buku HTML (mendengarkan lebih cepat dan akurat)', mn: 'Perkecil', mx: 'Perbesar', nvl: 'Suara neural', nvd: 'Unduh suara', sv: 'Simpan buku sebagai berkas audio', xp: 'Menyiapkan berkas audio — halaman #', xd: 'Berkas audio disimpan', xf: 'Berkas audio tidak dapat dibuat', xc: 'Penyimpanan dibatalkan', xk: 'Perangkat ini tidak punya kompresor audio (AAC atau Opus). Tidak ada yang disimpan.', xn: 'Perangkat ini tidak dapat menyimpan suara biasa sebagai berkas audio. Aktifkan suara neural.', nf: 'Suara neural gagal. Pembacaan dihentikan.', nb: 'Belum ada suara neural yang siap untuk bahasa ini; suara peramban digunakan.', nl: 'Memuat suara…', dlq: 'Unduh paket suara? Ukuran:', dlf: 'Unduhan gagal.', xs: 'Batalkan penyimpanan' } };
    var P = PL[UI] || PL.en;
    var lb = document.createElement('button'); lb.type = 'button'; lb.id = 'li-pl-btn'; lb.className = 'lix'; lb.title = P.l; lb.setAttribute('aria-label', P.l); lb.innerHTML = IC.sp; ui.insertBefore(lb, btn.nextSibling);
    var pn = document.createElement('div'); pn.id = 'li-pl'; pn.setAttribute('translate', 'no'); pn.style.direction = UI === 'ar' ? 'rtl' : 'ltr';
    var mini = false; try { mini = localStorage.getItem('li-pl-mini') === '1'; } catch (e) {}
    function ab(a, t, c) { return '<button type="button" data-a="' + a + '" title="' + t + '" aria-label="' + t + '"' + (c ? ' class="' + c + '"' : '') + '>' + IC[a] + '</button>'; }
    pn.innerHTML = '<div class="hd"><button type="button" class="ib hx" data-a="mn" aria-label="' + P.mn + '" title="' + P.mn + '">' + IC.mn + '</button><b data-r="pg"></b><button type="button" class="ib" data-a="x" aria-label="' + P.x + '" title="' + P.x + '">' + IC.x + '</button></div>'
      + '<div class="cr"><button type="button" data-a="pv" title="' + P.pv + '" aria-label="' + P.pv + '">' + IC.pv + '</button><button type="button" class="big" data-a="pp" title="' + P.pp + '" aria-label="' + P.pp + '">' + IC.pa + '</button><button type="button" data-a="nx" title="' + P.nx + '" aria-label="' + P.nx + '">' + IC.nx + '</button></div>'
      + '<div data-r="st" style="display:none;margin-top:8px;font-size:12px;line-height:1.5;text-align:center;opacity:.9"></div><button type="button" data-a="html" style="display:none;width:100%;margin-top:6px;padding:8px 10px;border-radius:12px;border:0;background:var(--lx-soft);color:var(--lx-fg);font:600 12px system-ui,sans-serif;cursor:pointer">' + P.toh + '</button>'
      + '<label class="rw"><span>' + P.sp + '</span><input data-r="sp" type="range" min="0.6" max="2" step="0.1"><b data-r="spv"></b></label>'
      + '<label class="rw"><span>' + P.vo + '</span><input data-r="vo" type="range" min="0" max="1" step="0.05"><b data-r="vov"></b></label>'
      + '<label class="rw"><span>' + P.nvl + '</span><input data-r="nvt" type="checkbox"></label><button type="button" data-a="nvd" style="display:none;width:100%;margin-top:6px;padding:8px 10px;border-radius:12px;border:0;background:var(--lx-soft);color:var(--lx-fg);font:600 12px system-ui,sans-serif;cursor:pointer"></button>'
      + '<button type="button" data-a="sv" style="display:none;width:100%;margin-top:6px;padding:8px 10px;border-radius:12px;border:0;background:var(--lx-soft);color:var(--lx-fg);font:600 12px system-ui,sans-serif;cursor:pointer;display:block">' + P.sv + '</button>'
      + '<label class="rw"><span>' + P.vc + '</span><select data-r="vc"></select></label><div data-r="nv" style="display:none;margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(176,60,40,.12);font-size:12px;line-height:1.5">' + P.nv + '</div>';
    document.body.appendChild(pn);
    function gset(k, v) { var G = {}; try { G = JSON.parse(parent.localStorage.getItem('li-dock') || '{}') || {}; } catch (e) {} G[k] = v; try { parent.localStorage.setItem('li-dock', JSON.stringify(G)); } catch (e) {} }
    function gget() { var G = {}; try { G = JSON.parse(parent.localStorage.getItem('li-dock') || '{}') || {}; } catch (e) {} return G; }
    function q(r) { return pn.querySelector('[data-r="' + r + '"]'); }
    function fillVoices() {
      var Gv = gget(); if (Gv.neural && parent.NT && parent.NT.glue && LS.lg) {
        var NN = parent.NT, op = NN.glue.options(LS.lg), sl0 = q('vc'), TT = function (a, e) { return UI === 'ar' ? a : e; };
        if (op.length) { var k0 = 'n|' + LS.lg + '|' + op.map(function (o) { return o.val; }).join(','); if (sl0.__k !== k0) { sl0.innerHTML = ''; op.forEach(function (o) { var x = document.createElement('option'); x.value = o.val; x.textContent = NN.glue.label(o, TT); sl0.appendChild(x); }); sl0.__k = k0; } sl0.value = NN.glue.pick(LS.lg).val; q('nv').style.display = 'none'; return; }
      }
      var sel = q('vc'), G = gget(), vs = []; try { vs = window.speechSynthesis.getVoices() || []; } catch (e) {}
      var f = LS.lg ? vs.filter(function (v) { return (v.lang || '').toLowerCase().indexOf(LS.lg) === 0; }) : []; if (!f.length) f = vs;
      q('nv').style.display = (vs.length && LS.lg && !vs.some(function (v) { return (v.lang || '').toLowerCase().indexOf(LS.lg) === 0; })) ? 'block' : 'none'; var key = f.map(function (v) { return v.name; }).join('|'); if (sel.__k === key) { sel.value = G.voice || ''; return; } sel.__k = key;
      sel.innerHTML = ''; var o = document.createElement('option'); o.value = ''; o.textContent = P.au; sel.appendChild(o);
      f.forEach(function (v) { var x = document.createElement('option'); x.value = v.name; x.textContent = v.name + ' (' + v.lang + ')'; sel.appendChild(x); }); sel.value = G.voice || '';
    }
    function lpanel() {
      lb.classList.toggle('live', !!LS.on && !LS.paused); lb.classList.toggle('on', !!LS.on);
      if (!LS.on && !LS.xp && !LS.offer) { pn.classList.remove('mini'); pn.style.display = 'none'; return; }
      pn.style.display = 'block'; pn.classList.toggle('mini', mini); var G = gget(), hx = pn.querySelector('.hx'); hx.innerHTML = mini ? IC.mx : IC.mn; hx.title = mini ? P.mx : P.mn;
      q('sp').value = G.rate || 1; q('spv').textContent = (+(G.rate || 1)).toFixed(1) + '×'; q('vo').value = G.vol == null ? 1 : G.vol; q('vov').textContent = Math.round((G.vol == null ? 1 : G.vol) * 100) + '%';
      q('pg').textContent = P.pg + ' ' + (LS.cur || '') + (LS.q && LS.q.total ? ' / ' + LS.q.total : '') + (LS.q && LS.q.loading && LS.on && !LS.paused ? '  …' : ''); pn.querySelector('[data-a="pp"]').innerHTML = LS.paused ? IC.pl : IC.pa; if (!mini) fillVoices();
      var stE = q('st'), hb = pn.querySelector('[data-a="html"]'), w = LS.wait, nt = LS.note && Date.now() - LS.note.at < 6000 ? LS.note : null;
      var er = LS.xmsg || LS.err; stE.style.display = (w || nt || er) ? 'block' : 'none'; stE.textContent = er ? er : (w ? P.prep.replace('#', w.n) + (w.s > 2 ? ' · ' + w.s + 's' : '') : (nt ? P.nt.replace('#', nt.n) : ''));
      var svb = pn.querySelector('[data-a="sv"]'); if (svb) svb.textContent = LS.xp ? P.xs : P.sv; var nvt = pn.querySelector('[data-r="nvt"]'); if (nvt) nvt.checked = nvOn(); var nvd = pn.querySelector('[data-a="nvd"]'); if (nvd) { var NN = parent.NT, pk = NN && NN.glue && LS.lg && (NN.langPacks[LS.lg] || [])[0]; var need = nvOn() && pk && !NN.glue.options(LS.lg).length && !LS.dl; nvd.style.display = need ? 'block' : 'none'; if (need) nvd.textContent = P.nvd + ' (' + (NN.packs.size(pk) / 1048576).toFixed(1) + ' MB)'; } hb.style.display = (w && w.s > 40) ? 'block' : 'none';
    }
    function lrestart(n) { if (!LS.on) return; LS.paused = false; var tok = ++LS.tok; nstop(); try { window.speechSynthesis.cancel(); } catch (e) {} LS.cur = n; lpanel(); setTimeout(function () { if (LS.on && tok === LS.tok) lpage(n, tok); }, 120); }
    function lstart() { if (LS.on) { lstop(); return; } if (!window.speechSynthesis) return; LS.on = true; LS.offer = false; LS.xmsg = ''; LS.err = ''; LS.nbrowser = false; if (nvOn()) { try { var AC0 = window.AudioContext || window.webkitAudioContext; LS.ctx = LS.ctx || new AC0(); LS.ctx.resume(); } catch (x) {} } window.__liListening = true; mini = false; try { localStorage.setItem('li-pl-mini', '0'); } catch (x) {} LS.paused = false; var tok = ++LS.tok; lsay(true); LS.cur = (window.__pcur && window.__pcur()) || 1; lpanel(); lpage(LS.cur, tok); }
    var plt = 0; function plLater(f) { clearTimeout(plt); plt = setTimeout(f, 450); }
    pn.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-a]') : null; if (!b) return; var a = b.getAttribute('data-a'), n = LS.cur || 1;
      if (a === 'html') { try { parent.postMessage({ liBook: 1, type: 'pdf-to-html', tr: '' }, '*'); } catch (x) {} } else if (a === 'sv') { var Wp = null; try { Wp = parent.liDesk && parent.liDesk.exBegin ? parent : null; } catch (x) {} if (Wp) { parent.postMessage({ liBook: 1, type: 'open-export' }, '*'); } else pdfExport(); } else if (a === 'nvd') nvDl(); else if (a === 'x') { LS.offer = false; LS.xmsg = ''; if (LS.xp) LS.xp.abort(); lstop(); } else if (a === 'mn') { mini = !mini; try { localStorage.setItem('li-pl-mini', mini ? '1' : '0'); } catch (x) {} lpanel(); } else if (a === 'pv') lrestart(Math.max(1, n - 1)); else if (a === 'nx') lrestart(Math.min((LS.q && LS.q.total) || 1e6, n + 1));
      else if (a === 'pp') { if (LS.paused) lrestart(n); else { LS.paused = true; LS.tok++; nstop(); try { window.speechSynthesis.cancel(); } catch (x) {} lpanel(); } }
    });
    q('sp').addEventListener('input', function () { gset('rate', +this.value); q('spv').textContent = (+this.value).toFixed(1) + '×'; plLater(function () { if (LS.on && !LS.paused) lrestart(LS.cur || 1); }); });
    q('vo').addEventListener('input', function () { gset('vol', +this.value); q('vov').textContent = Math.round(this.value * 100) + '%'; plLater(function () { if (LS.on && !LS.paused) lrestart(LS.cur || 1); }); });
    q('vc').addEventListener('change', function () { if (nvOn() && parent.NT && parent.NT.glue && LS.lg && this.value.indexOf('|') > 0) parent.NT.glue.setSel(LS.lg, this.value); else gset('voice', this.value); if (LS.on && !LS.paused) lrestart(LS.cur || 1); });
    pn.addEventListener('change', function (e) { var t = e.target; if (t && t.getAttribute && t.getAttribute('data-r') === 'nvt') { gset('neural', !!t.checked); if (t.checked) { LS.err = P.nl; lpanel(); parent.liNtLoad().then(function () { if (!parent.NT.simd()) { gset('neural', false); LS.err = P.ns; lpanel(); return; } LS.err = ''; lpanel(); if (LS.on) lrestart(LS.cur || 1); }, function (x) { LS.err = P.nf + ' (' + (x && x.message) + ')'; lpanel(); }); } else { LS.err = ''; if (LS.on) lrestart(LS.cur || 1); else lpanel(); } } });
    function nvDl() {
      var N = parent.NT, id = N && LS.lg && (N.langPacks[LS.lg] || [])[0]; if (!id || LS.dl) return; var mb = (N.packs.size(id) / 1048576).toFixed(1) + ' MB'; if (!confirm(P.dlq + ' ' + mb)) return;
      LS.dl = true; N.packs.install(id, function (a, b) { LS.err = P.nvd + ' ' + Math.round(a / Math.max(1, b) * 100) + '%'; lpanel(); }).then(function () { return N.glue.refresh(); }).then(function () { LS.dl = false; LS.err = ''; lpanel(); if (LS.on) lrestart(LS.cur || 1); }, function (e) { LS.dl = false; LS.err = P.dlf + ' (' + (e && (e.message || e.code)) + ')'; lpanel(); });
    }
    function pdfExport() {
      if (LS.xp) { LS.xp.abort(); return; }
      var ctl = new AbortController(), Gx = gget(), N = null, sink = null, pg = 1, total = 0, lg = 'en'; LS.xp = ctl; LS.offer = true; LS.xmsg = P.nl; lpanel();
      var fin = function (m) { LS.xp = null; LS.xmsg = m; lpanel(); };
      parent.liNtLoad().then(function (n) { N = n; return getDoc(); }).then(function (d) { total = d.numPages; return (function find(i) { if (i > total) return Promise.resolve(''); return ptext(i).then(function (t) { return t ? t : find(i + 1); }); })(1); })
        .then(function (t0) { lg = llang(t0 || ''); return N.exporter.source(lg, { neural: !!Gx.neural, voice: Gx.voice, rate: Gx.rate }); })
        .then(function (src) { return N.exporter.pickFormat(src.sr, '').then(function (pk) { if (!pk) throw { code: 'nocodec' }; return N.exporter.sink((window.__LI && window.__LI.title) || document.title || 'book', pk.fmt).then(function (sk) { if (sk) sk.pick = pk; return sk; }); }).then(function (sk) {
          if (!sk) { fin(P.xc); return; } sink = sk;
          return N.exporter.run({ sink: sk, pick: sk.pick, synth: src.synth, signal: ctl.signal, total: total, onProgress: function () {}, next: function () { return (function nx() { if (pg > total) return Promise.resolve(null); var n = pg++; LS.xmsg = P.xp.replace('#', n + ' / ' + total); lpanel(); return ptext(n).then(function (t) { return t ? { text: t } : nx(); }); })(); } })
            .then(function (r) { return sk.close(true).then(function () { fin(r.partial ? P.xf + ' (' + (r.error || '') + ')' : P.xd + (sk.path ? ': ' + sk.path : '')); }); });
        }); })
        .catch(function (e) { if (sink) { try { sink.close(false); } catch (x) {} } var c = e && e.code; fin(c === 'abort' ? P.xc : c === 'nosource' ? P.xn : c === 'nocodec' ? P.xk : P.xf + (e && e.message ? ' (' + String(e.message).slice(0, 100) + ')' : '')); });
    }
    try { window.speechSynthesis.addEventListener('voiceschanged', function () { if (LS.on) fillVoices(); }); } catch (e) {}
    lb.addEventListener('click', function (e) { e.stopPropagation(); if (LS.on && mini) { mini = false; try { localStorage.setItem('li-pl-mini', '0'); } catch (x) {} lpanel(); return; } lstart(); });
    window.__liPdfListen = lstart;
    window.__liPdfInfo = function () { return { on: !!LS.on, paused: !!LS.paused, cur: LS.cur || 1 }; };
    window.addEventListener('message', function (e) { var d = e.data; if (!d || !d.liCmd) return;
      if (d.liCmd === 'spkpp' && LS.on) { var n = LS.cur || 1; if (LS.paused) lrestart(n); else { LS.paused = true; LS.tok++; nstop(); try { window.speechSynthesis.cancel(); } catch (x) {} lpanel(); } }
      else if (d.liCmd === 'xchap') {
        var rep = function (m) { try { parent.postMessage(Object.assign({ liBook: 1, type: 'xchap-r' }, m), '*'); } catch (x) {} };
        getDoc().then(function (dd) {
          var tot = dd.numPages;
          return dd.getOutline().catch(function () { return null; }).then(function (ol) {
            if (!ol || !ol.length) return [];
            return Promise.all(ol.map(function (it) { var dest = it.dest; return Promise.resolve(typeof dest === 'string' ? dd.getDestination(dest) : dest).then(function (x) { return x && x[0] ? dd.getPageIndex(x[0]).then(function (i) { return { title: String(it.title || '').trim(), page: i + 1 }; }) : null; }).catch(function () { return null; }); }));
          }).then(function (pts) {
            var seen = {}, a = (pts || []).filter(function (x) { if (!x || !x.title || seen[x.page]) return false; seen[x.page] = 1; return true; }).sort(function (p, q) { return p.page - q.page; }), chs = [], kind = 'pages';
            if (a.length >= 2) { kind = 'outline'; if (a[0].page > 1) chs.push({ title: '', from: 1, to: a[0].page - 1, kind: 'front' }); a.forEach(function (x, i) { chs.push({ title: x.title, from: x.page, to: i + 1 < a.length ? a[i + 1].page - 1 : tot, kind: 'chapter' }); }); }
            else { for (var f = 1; f <= tot; f += 10) chs.push({ title: '', from: f, to: Math.min(tot, f + 9), kind: 'pages' }); }
            return (function find(i) { if (i > tot) return Promise.resolve(''); return ptext(i).then(function (t) { return t ? t : find(i + 1); }); })(1).then(function (t0) { rep({ kind: kind, total: tot, chapters: chs, lang: llang(t0 || '') }); });
          });
        }).catch(function (x) { rep({ error: String(x && x.message || x) }); });
      }
      else if (d.liCmd === 'xpage') { ptext(d.n | 0).then(function (t) { parent.postMessage({ liBook: 1, type: 'xpage-r', n: d.n | 0, text: t || '' }, '*'); }, function (x) { parent.postMessage({ liBook: 1, type: 'xpage-r', n: d.n | 0, text: '', error: String(x && x.message || x) }, '*'); }); }
      else if (d.liCmd === 'spkq' && LS.on !== undefined) { try { parent.postMessage({ liBook: 1, type: 'spk-info', info: { on: !!LS.on, paused: !!LS.paused, cur: LS.cur || 1, total: (LS.q && LS.q.total) || 0 } }, '*'); } catch (x) {} } });
    window.addEventListener('message', function (e) { var d = e.data; if (d && d.liCmd === 'plisten') lstart(); });
    window.addEventListener('message', function (e) { var d = e.data; if (d && d.liCmd === 'trmenu') sample().then(function (s) { SRC = SRC || detect(s); showMenu(); }); });
    document.addEventListener('click', function (e) { if (!ui.contains(e.target)) menu.style.display = 'none'; }, true);
    var saved = null; try { saved = localStorage.getItem('li-pdf-tr:' + (window.__LI && window.__LI.id)); } catch (e) {}
    if (saved && NAMES[saved]) setTimeout(function () { sample().then(function (s) { SRC = detect(s); if (SRC !== saved) { start(saved); var bf = null; try { bf = localStorage.getItem(bkey()); } catch (e) {} if (bf) setTimeout(bulkStart, 1500); } }); }, 1500);
    window.__liPdfTr = { start: start, revert: revert, store: function () { return store; } };
  }
  function GEST() {
    var y3 = null, x3 = 0, fired = false, av = function (t, k) { return (t[0][k] + t[1][k] + t[2][k]) / 3; };
    addEventListener('touchstart', function (e) { if (e.touches.length === 3) { y3 = av(e.touches, 'clientY'); x3 = av(e.touches, 'clientX'); fired = false; } }, { passive: true });
    addEventListener('touchmove', function (e) { if (e.touches.length === 3 && y3 !== null && !fired && av(e.touches, 'clientY') - y3 > 120 && Math.abs(av(e.touches, 'clientX') - x3) < 140) { fired = true; parent.postMessage({ liBook: 1, type: 'shot' }, '*'); } }, { passive: true });
    addEventListener('touchend', function (e) { if (e.touches.length === 0) y3 = null; }, { passive: true });
  }
  // Phase 7: the book frame is same-origin with the app (the reader scripts need that), so a script that arrives INSIDE a book would reach the app and its native bridges.
  // Only the scripts this file injects carry the per-load nonce; everything else a book contains (script tags, on* handlers, javascript: links) is refused by the browser,
  // and so is every network request and external resource. The policy comes first in the document, a book cannot loosen it.
  function bookNonce() { var a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a); var o = ''; for (var i = 0; i < a.length; i++) o += (a[i] < 16 ? '0' : '') + a[i].toString(16); return o; }
  function withCsp(h, nonce) {
    var meta = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'nonce-' + nonce + '\'; style-src \'unsafe-inline\' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src \'none\'; frame-src \'none\'; object-src \'none\'; form-action \'none\'">';
    h = h.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh[^>]*>/gi, '');   // an automatic redirect would carry the frame out of the policy (and leak a request)
    var m = /^(\uFEFF?\s*<!doctype[^>]*>)/i.exec(h); return m ? m[1] + meta + h.slice(m[1].length) : meta + h;
  }
  // App-made frames (PDF viewer, audio player): no script from outside the app, no eval (pdf.js < 4.2.67 has an eval-based code-execution flaw triggered by a crafted font, CVE-2024-4367),
  // no network except the app's own files and blob:/data:. The audio frame also runs without allow-same-origin (opaque origin); the PDF frame stays same-origin (see docs/v4/15).
  function withAppCsp(h, kind) {
    var pdf = kind === 'pdf', q = String.fromCharCode(39), U = q + 'unsafe-inline' + q, N = q + 'none' + q;
    var csp = 'default-src ' + N + '; script-src ' + U + '; worker-src ' + (pdf ? 'data:' : N) + '; style-src ' + U + ' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src ' + (pdf ? 'data: blob:' : 'data: blob:') + '; frame-src ' + N + '; object-src ' + N + '; form-action ' + N + '; base-uri ' + N;
    var meta = '<meta http-equiv="Content-Security-Policy" content="' + csp + '">';
    var m = /^(\uFEFF?\s*<!doctype[^>]*>)/i.exec(h); return m ? m[1] + meta + h.slice(m[1].length) : meta + h;
  }
  // ---------- isolated book frames (Android) ----------
  // Imported HTML/EPUB runs in a frame WITHOUT allow-same-origin: an opaque origin. It cannot reach window.parent's objects, localStorage, IndexedDB or any native
  // interface (there is none on the page any more: see li-native.js). Everything the reader scripts still need arrives by message and is checked here, in the trusted page.
  var CAPS = {}, CAPN = [], LASTCAP = '';   // capability -> { id } : binds a frame's storage requests to ITS book (the page decides the prefix, never the frame)
  function newCap(id) { var a = new Uint8Array(16), c = ''; crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) c += (a[i] < 16 ? '0' : '') + a[i].toString(16); CAPS[c] = { id: id, w: [], t: 0, last: 0 }; LASTCAP = c; CAPN.push(c); while (CAPN.length > 12) { var old = CAPN.shift(); ntGone(CAPS[old]); delete CAPS[old]; } return c; }
  function isoPre(id) {
    var P = 'li:' + id + ':', ls = {}, tot = 0, g = null;
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(P) === 0) { var v = localStorage.getItem(k); tot += v.length; if (tot < 3e6) ls[k.slice(P.length)] = v; } } g = localStorage.getItem('li-dock'); } catch (e) {}
    var D = { cap: newCap(id), ls: ls, g: g, nat: window.LiNative && window.__liNatFramesCache ? window.__liNatFramesCache() : null };
    return '<script>window.__LIISO=' + JSON.stringify(D).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + ';<\/script><script>(' + ISOX.toString() + ')();<\/script><script>(function(){';
  }
  // Runs INSIDE the isolated frame, before the book and the reader scripts.
  function ISOX() {
    var D = window.__LIISO || {}, cap = D.cap, store = {}, k0, RP = window.parent; window.__LIRP = RP;
    for (k0 in (D.ls || {})) if (Object.prototype.hasOwnProperty.call(D.ls, k0)) store[k0] = D.ls[k0];
    function post(m) { m.liBook = 1; m.cap = cap; try { RP.postMessage(m, '*'); } catch (e) {} }
    function has(k) { return Object.prototype.hasOwnProperty.call(store, k); }
    function keys() { return Object.keys(store); }
    var base = { getItem: function (k) { k = String(k); return has(k) ? store[k] : null; }, setItem: function (k, v) { k = String(k); v = String(v); store[k] = v; post({ type: 'ls', k: k, v: v }); }, removeItem: function (k) { k = String(k); delete store[k]; post({ type: 'ls', k: k, v: null }); }, clear: function () { store = {}; post({ type: 'ls', clear: 1 }); }, key: function (n) { var a = keys(); return a[n] === undefined ? null : a[n]; } };
    var LSP = new Proxy(base, { get: function (t, k) { if (k === 'length') return keys().length; if (k in t) return t[k]; return has(String(k)) ? store[String(k)] : undefined; }, set: function (t, k, v) { base.setItem(k, v); return true; }, deleteProperty: function (t, k) { base.removeItem(k); return true; }, has: function (t, k) { return k in t || has(String(k)); }, ownKeys: function () { return keys(); }, getOwnPropertyDescriptor: function (t, k) { return has(String(k)) ? { value: store[String(k)], enumerable: true, configurable: true, writable: true } : undefined; } });
    try { Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return LSP; } }); } catch (e) {}
    try { Object.defineProperty(window, 'sessionStorage', { configurable: true, get: function () { return LSP; } }); } catch (e) {}
    // reader-wide settings (the dock): the only value of the app's own storage a book frame may see or write
    var gv = D.g; window.__liGS = { getItem: function (k) { return k === 'li-dock' ? gv : null; }, setItem: function (k, v) { if (k === 'li-dock') { gv = String(v); post({ type: 'ls-g', v: gv }); } } };
    // translation cache (database 'li-tr', store 'c'): kept by the page under this book's own name; nothing else can be opened
    var rid = 0, waits = {};
    function rpc(op, data, cb, dbn) { var r = ++rid; waits[r] = cb; post({ type: 'idb', op: op, rid: r, data: data, db: dbn || 'li-tr' }); setTimeout(function () { if (waits[r]) { var f = waits[r]; delete waits[r]; f(null); } }, 20000); }
    var gets = [], puts = [], sched = false;
    function flushIdb() {
      sched = false; var g = gets, p = puts; gets = []; puts = [];
      var dbs = {}; g.concat(p).forEach(function (x) { dbs[x.db] = 1; });
      Object.keys(dbs).forEach(function (dn) {
        var g1 = g.filter(function (x) { return x.db === dn; }), p1 = p.filter(function (x) { return x.db === dn; });
        if (g1.length) rpc('get', { keys: g1.map(function (x) { return x.k; }) }, function (res) { g1.forEach(function (x) { x.r.result = res && Object.prototype.hasOwnProperty.call(res, x.k) ? res[x.k] : undefined; if (x.r.onsuccess) x.r.onsuccess({ target: x.r }); }); }, dn);
        if (p1.length) rpc('put', { pairs: p1.map(function (x) { return [x.k, x.v]; }) }, function (ok) { p1.forEach(function (x) { if (ok && x.r.onsuccess) x.r.onsuccess({ target: x.r }); else if (!ok && x.r.onerror) x.r.onerror({ target: x.r }); }); var seen = []; p1.forEach(function (x) { if (seen.indexOf(x.tx) < 0) { seen.push(x.tx); if (ok && x.tx.oncomplete) x.tx.oncomplete({ target: x.tx }); else if (!ok && x.tx.onerror) x.tx.onerror({ target: x.tx }); } }); }, dn);
      });
    }
    function queue() { if (!sched) { sched = true; Promise.resolve().then(flushIdb); } }
    var IDBOK = { 'li-tr': 1, 'li-pdftr': 1, 'li-pdf-ocr': 1 };
    function mkDb(dn) { return { transaction: function () { var tx = { oncomplete: null, onerror: null }; tx.objectStore = function () { return { get: function (k) { var r = { result: undefined, onsuccess: null, onerror: null }; gets.push({ k: String(k), r: r, db: dn }); queue(); return r; }, put: function (v, k) { var r = { result: undefined, onsuccess: null, onerror: null }; puts.push({ k: String(k), v: v, r: r, tx: tx, db: dn }); queue(); return r; } }; }; return tx; }, close: function () {} }; }
    var fakeIdb = { open: function (name) { var r = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null }; setTimeout(function () { if (!IDBOK[name]) { r.error = new Error('not available here'); if (r.onerror) r.onerror({ target: r }); return; } r.result = mkDb(name); if (r.onsuccess) r.onsuccess({ target: r }); }, 0); return r; }, deleteDatabase: function () { var r = { onsuccess: null, onerror: null }; setTimeout(function () { if (r.onsuccess) r.onsuccess({ target: r }); }, 0); return r; } };
    try { Object.defineProperty(window, 'indexedDB', { configurable: true, get: function () { return fakeIdb; } }); } catch (e) {}
    // the few native reader functions: requests go to the page, which checks them again; the answers to the synchronous ones are the last values the page sent
    var nc = D.nat || null;
    if (nc) {
      var N = {};
      ['init', 'speak', 'speakBatch', 'ttsCmd', 'ttsMeta', 'translate', 'cancelPending', 'setConc', 'stop', 'setOnline', 'trStatsReset'].forEach(function (m) { N[m] = function () { try { RP.postMessage({ liBook: 1, type: 'native', m: m, a: [].slice.call(arguments) }, '*'); } catch (e) {} }; });
      var ask = function () { try { RP.postMessage({ liBook: 1, type: 'native-refresh' }, '*'); } catch (e) {} };
      N.voices = function () { ask(); return nc.voices || '[]'; }; N.trStats = function () { ask(); return nc.trStats || '{}'; }; N.ttsActive = function () { return !!nc.ttsActive; }; N.online = function () { return !!nc.online; };
      N.packs = function () {}; N.printHtml = function () {};   // present only so the menus offer their entries: the choice is passed to the page, which does the work
      window.LiNative = N;
      window.addEventListener('message', function (e) { if (e.source !== RP) return; var d = e.data; if (!d) return; if (d.liNat === 1 && d.k === 'cache' && d.v) { nc = Object.assign({}, nc, d.v); } });
    }
    window.addEventListener('message', function (e) { if (e.source !== RP) return; var d = e.data; if (d && d.liNat === 1 && d.k === 'idb' && waits[d.rid]) { var f = waits[d.rid]; delete waits[d.rid]; f(d.res); } });
    // reading fonts: the catalogue's WOFF2 files are handed over by the page on request (the frame itself may not load anything from the network or the app); one file per request, only on demand
    var fw = {}; window.__liFont = function (id, w, cb) { var r = ++rid; fw[r] = cb; post({ type: 'font', id: id, w: w, rid: r }); setTimeout(function () { if (fw[r]) { var f = fw[r]; delete fw[r]; f(null); } }, 20000); };
    window.addEventListener('message', function (e) { if (e.source !== RP) return; var d = e.data; if (d && d.liNat === 1 && d.k === 'font' && fw[d.rid]) { var f = fw[d.rid]; delete fw[d.rid]; f(d.buf instanceof ArrayBuffer ? d.buf : null); } });
  }
  // The page side of the frames' storage requests: validated, bound to the book that the capability was issued for, size and rate limited.
  var IDBS = {};
  var IDBMAP = { 'li-tr': 'c', 'li-pdftr': 'c', 'li-pdf-ocr': 'p' };   // the only databases a frame may reach, each under its own book's prefix (the names the old same-origin shim used, so existing caches are still found)
  function bookDb(id, name) { var K = id + '|' + name, st = IDBMAP[name]; return IDBS[K] || (IDBS[K] = new Promise(function (ok, no) { try { var r = indexedDB.open('li:' + id + ':' + name, 1); r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(st)) r.result.createObjectStore(st); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { delete IDBS[K]; no(r.error); }; } catch (e) { delete IDBS[K]; no(e); } })); }
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || d.liBook !== 1 || (d.type !== 'ls' && d.type !== 'ls-g' && d.type !== 'idb' && d.type !== 'font')) return;
    var c = typeof d.cap === 'string' ? CAPS[d.cap] : null; if (!c) return;
    var fr = ['frame', 'bgframe'].map(function (n) { return document.getElementById(n); }); if (!fr.some(function (f) { try { return f && f.contentWindow === e.source; } catch (x) { return false; } })) return;
    var now = Date.now(); c.w = c.w.filter(function (t) { return now - t < 10000; }); if (c.w.length > 600) return; c.w.push(now);
    var P = 'li:' + c.id + ':';
    try {
      if (d.type === 'ls') {
        if (d.clear) { for (var i = localStorage.length - 1; i >= 0; i--) { var kk = localStorage.key(i); if (kk && kk.indexOf(P) === 0) localStorage.removeItem(kk); } return; }
        if (typeof d.k !== 'string' || d.k.length > 200 || d.k.length === 0) return;
        if (d.v === null) localStorage.removeItem(P + d.k); else if (typeof d.v === 'string' && d.v.length <= 1000000) localStorage.setItem(P + d.k, d.v);
      } else if (d.type === 'font') {
        // only catalogue files, by id and weight (never a path from the frame), at most 400 KB each
        var fsrc = e.source, frid = d.rid, frep = function (buf) { try { fsrc.postMessage({ liNat: 1, k: 'font', rid: frid, buf: buf }, '*', buf ? [buf] : []); } catch (x) {} };
        if (typeof d.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(d.id) || (d.w !== 'r' && d.w !== 'b')) return frep(null);
        (window.__liFontCat || (window.__liFontCat = fetch('fonts/catalog.json').then(function (r) { return r.json(); }))).then(function (cat) {
          var fam = (cat.families || []).filter(function (f) { return f.id === d.id; })[0]; if (!fam) return frep(null);
          return fetch('fonts/' + (d.w === 'b' ? fam.bold.file : fam.regular.file)).then(function (r) { return r.arrayBuffer(); }).then(function (buf) { frep(buf.byteLength <= 400000 ? buf : null); });
        }).catch(function () { frep(null); });
      } else if (d.type === 'ls-g') { if (typeof d.v === 'string' && d.v.length <= 20000) { JSON.parse(d.v); localStorage.setItem('li-dock', d.v); } }
      else if (d.type === 'idb') {
        var rid = d.rid, src = e.source, reply = function (res) { try { src.postMessage({ liNat: 1, k: 'idb', rid: rid, res: res }, '*'); } catch (x) {} }, q = d.data || {};
        var dbn = typeof d.db === 'string' && Object.prototype.hasOwnProperty.call(IDBMAP, d.db) ? d.db : 'li-tr', stn = IDBMAP[dbn];
        bookDb(c.id, dbn).then(function (db) {
          if (d.op === 'get' && Array.isArray(q.keys) && q.keys.length <= 400) {
            var out = {}, n = q.keys.length; if (!n) return reply({});
            var st = db.transaction(stn).objectStore(stn); q.keys.forEach(function (k) { if (typeof k !== 'string' || k.length > 300) { if (--n === 0) reply(out); return; } var r = st.get(k); r.onsuccess = function () { if (r.result !== undefined) out[k] = r.result; if (--n === 0) reply(out); }; r.onerror = function () { if (--n === 0) reply(out); }; });
          } else if (d.op === 'put' && Array.isArray(q.pairs) && q.pairs.length <= 64) {
            var okp = q.pairs.every(function (p) { return Array.isArray(p) && typeof p[0] === 'string' && p[0].length <= 300 && JSON.stringify(p[1] === undefined ? null : p[1]).length <= 600000; });
            if (!okp) return reply(false);
            var tx = db.transaction(stn, 'readwrite'), s2 = tx.objectStore(stn); q.pairs.forEach(function (p) { s2.put(p[1], p[0]); }); tx.oncomplete = function () { reply(true); }; tx.onerror = function () { reply(false); };
          } else reply(null);
        }, function () { reply(null); });
      }
    } catch (x) {}
  });

  // ---------- the isolated PDF viewer frame ----------
  // The PDF frame is an opaque-origin sandbox like the book frames (no allow-same-origin). It holds pdf.js and the PDF reading tools, nothing else: the page never gives it an object, it answers
  // a short list of requests (below). Every request carries the frame's capability (one per opening, only the newest is honoured), a rising request number (a repeated or older number is dropped),
  // comes from the live #frame window, has a known operation name, arguments of the expected kind and size, and is rate limited.
  var PDFOPS = { res: 1, file: 1, doc: 1, ocr: 1, blank: 1, packs: 1 }, PDF_DOCOPS = { pdf_lines: 1, pdf_stats: 1, pdf_paras: 1, pdf_blocks: 1 };
  var PDF_RES = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm', iccUrl: 'iccs' };
  window.__pdfStats = { ok: 0, denied: 0, last: '' };
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || d.liBook !== 1 || d.pdfx !== 1) return;
    var deny = function (why) { window.__pdfStats.denied++; window.__pdfStats.last = why; };
    var c = typeof d.cap === 'string' ? CAPS[d.cap] : null; if (!c || !c.pdf || d.cap !== window.__pdfCap) return deny('cap');
    var f = document.getElementById('frame'); if (!f || f.contentWindow !== e.source) return deny('source');
    if (typeof d.rid !== 'number' || d.rid !== Math.floor(d.rid) || d.rid <= c.last || d.rid > c.last + 100000) return deny('replay');
    c.last = d.rid; var now = Date.now(); c.w = c.w.filter(function (t) { return now - t < 10000; }); if (c.w.length > 500) return deny('rate'); c.w.push(now);
    var src = e.source, rid = d.rid;
    var reply = function (ok, res, tr) { try { src.postMessage({ liNat: 1, k: 'pdfx', rid: rid, ok: ok, res: ok ? res : undefined, err: ok ? undefined : String(res || 'denied') }, '*', tr || []); } catch (x) {} };
    if (typeof d.op !== 'string' || !Object.prototype.hasOwnProperty.call(PDFOPS, d.op)) { deny('op'); return reply(false, 'op'); }
    var a = d.a && typeof d.a === 'object' ? d.a : {}; window.__pdfStats.ok++;
    try {
      if (d.op === 'res') {
        if (a.k === 'arwords' && a.f === 'ar-words.txt.gz') return fetch('ar-words.txt.gz').then(function (r) { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }).then(function (b) { reply(true, b, [b]); }, function () { reply(false, 'missing'); });
        var dir = PDF_RES[a.k], fn = a.f;
        if (!(typeof a.k === 'string' && Object.prototype.hasOwnProperty.call(PDF_RES, a.k) && typeof fn === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(fn) && fn.indexOf('..') < 0)) { deny('res'); return reply(false, 'res'); }
        return fetch(location.origin + '/pdfjs/' + dir + '/' + fn).then(function (r) { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }).then(function (b) { reply(true, b, [b]); }, function () { reply(false, 'missing'); });
      }
      if (d.op === 'file') return c.blob ? reply(true, c.blob) : reply(false, 'nofile');
      if (d.op === 'doc') {
        var rq = a.req, C = window.LiCore;
        if (!(rq && typeof rq === 'object' && typeof rq.op === 'string' && Object.prototype.hasOwnProperty.call(PDF_DOCOPS, rq.op) && C && C.available && C.available() && C.doc)) { deny('doc'); return reply(false, 'doc'); }
        var js = ''; try { js = JSON.stringify(rq); } catch (x) {} if (!js || js.length > 8e6) { deny('doc-size'); return reply(false, 'size'); }
        return C.doc(rq).then(function (r) { reply(true, r); }, function (x) { reply(false, 'doc-error'); });
      }
      if (d.op === 'ocr' || d.op === 'blank') {
        var bm = a.bmp, fn2 = d.op === 'ocr' ? window.liOcrLines : window.liBlank;
        if (!(typeof ImageBitmap !== 'undefined' && bm instanceof ImageBitmap && bm.width > 0 && bm.height > 0 && bm.width * bm.height <= 24e6 && typeof fn2 === 'function')) { deny(d.op); return reply(false, d.op); }
        c.busy = (c.busy || 0) + 1; if (c.busy > 2) { c.busy--; try { bm.close(); } catch (x) {} return reply(false, 'busy'); }
        var cv = document.createElement('canvas'); cv.width = bm.width; cv.height = bm.height; cv.getContext('2d').drawImage(bm, 0, 0); try { bm.close(); } catch (x) {}
        return Promise.resolve().then(function () { return fn2(cv); }).then(function (r) { c.busy--; cv.width = cv.height = 1; if (d.op === 'blank') return reply(true, { r: !!r }); var js2 = ''; try { js2 = JSON.stringify(r); } catch (x) {} if (js2 && js2.length > 4e6) return reply(false, 'size'); reply(true, { r: r, why: typeof window.liOcrWhy === 'string' ? window.liOcrWhy.slice(0, 300) : '' }); }, function () { c.busy--; cv.width = cv.height = 1; reply(false, 'error'); });
      }
      if (d.op === 'packs') { if (typeof window.liPacksDlg === 'function') window.liPacksDlg(); return reply(true, 1); }
    } catch (x) { reply(false, 'error'); }
  });
  // ---------- neural voice for the isolated frames (book frames and the PDF frame) ----------
  // The models, ONNX Runtime, the downloaded packs and their IndexedDB stay in THIS page. A frame asks (web-src/neural/nt-frame.js) for a handle to a pack's engine, then for audio of a piece
  // of text, and gets the samples back; it can also read the install state and choose a voice. Every request carries the frame's capability, comes from the live #frame (PDF: only the
  // PDF capability) or #bgframe window, has a rising request number, is rate limited, and its arguments are checked against the real pack list here (no path, URL or code from the frame is used).
  var NTX_OPS = { state: 1, engine: 1, synth: 1, release: 1, setSel: 1, inUse: 1, install: 1, abort: 1, remove: 1, bye: 1 };
  var NTX_MAXH = 6, NTX_MAXBUSY = 3, NTX_MAXTEXT = 6000, NTX_MAXPCM = 24000 * 300, ntInstall = null, ntVoices = null;
  window.__ntxStats = { ok: 0, denied: 0, last: '' };
  function ntReal() { return typeof window.liNtLoad === 'function' ? window.liNtLoad() : Promise.reject(Object.assign(new Error('neural scripts missing'), { code: 'noscripts' })); }
  function ntGone(c) {
    if (!c) return; var nh = c.nh || {}, iu = c.iu || {}, NT = window.NT; c.nh = {}; c.nsh = {}; c.iu = {}; c.nbusy = 0;
    if (ntInstall && ntInstall.c === c) { try { ntInstall.ac.abort(); } catch (e) {} }
    Object.keys(iu).forEach(function (k) { for (var i = 0; i < iu[k]; i++) { try { NT.packs.inUse(k, false); } catch (e) {} } });
    Object.keys(nh).forEach(function (k) { var h = nh[k]; if (h && h.own && h.eng && h.eng.release) { try { h.eng.release(); } catch (e) {} } });
  }
  function ntSnap(NT) {
    var defs = NT.packDefs(), out = { simd: !!NT.simd(), langPacks: JSON.parse(JSON.stringify(NT.langPacks)), defs: {}, installed: {}, sel: (NT.glue.prefs().sel || {}), voices: {}, inUse: {} };
    if (!ntVoices) { ntVoices = {}; Object.keys(defs).forEach(function (id) { try { ntVoices[id] = NT.makeEngine(id).voiceList().map(function (v) { return { id: String(v.id), n: String(v.n || ''), g: String(v.g || ''), st: v.st ? String(v.st) : undefined }; }); } catch (e) { ntVoices[id] = []; } }); }
    Object.keys(defs).forEach(function (id) { out.defs[id] = { id: id, engine: defs[id].engine, lang: defs[id].lang, size: NT.packs.size(id), voice: defs[id].voice, license: defs[id].license }; out.inUse[id] = NT.packs.isInUse(id) ? 1 : 0; });
    out.voices = ntVoices; return NT.glue.refresh().then(function (inst) { Object.keys(defs).forEach(function (id) { out.installed[id] = !!inst[id]; }); return out; });
  }
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || d.liBook !== 1 || d.type !== 'ntx') return;
    var deny = function (why) { window.__ntxStats.denied++; window.__ntxStats.last = why; };
    var c = typeof d.cap === 'string' ? CAPS[d.cap] : null; if (!c) return deny('cap');
    var fm = document.getElementById('frame'), bg = document.getElementById('bgframe'), okSrc = false;
    try { okSrc = c.pdf ? (d.cap === window.__pdfCap && !!fm && fm.contentWindow === e.source) : ((!!fm && fm.contentWindow === e.source) || (!!bg && bg.contentWindow === e.source)); } catch (x) { okSrc = false; }
    if (!okSrc) return deny('source');
    if (typeof d.rid !== 'number' || d.rid !== Math.floor(d.rid) || d.rid <= (c.nl || 0) || d.rid > (c.nl || 0) + 100000) return deny('replay');
    c.nl = d.rid; var now = Date.now(); c.nw = (c.nw || []).filter(function (t) { return now - t < 10000; }); if (c.nw.length > 400) return deny('rate'); c.nw.push(now);
    // a window that opens a new document gets a new capability: whatever the old one held is released
    CAPN.forEach(function (k) { var o = CAPS[k]; if (o && o !== c && o.win === e.source) { ntGone(o); o.win = null; } }); c.win = e.source;
    var src = e.source, rid = d.rid;
    var reply = function (ok, res, tr) { var er; if (!ok) { var m = res && res.message || res; er = { message: String(m || 'denied').slice(0, 200), code: res && res.code ? String(res.code).slice(0, 24) : undefined }; } try { src.postMessage({ liNat: 1, k: 'ntx', rid: rid, ok: ok, res: ok ? res : undefined, err: er }, '*', tr || []); } catch (x) {} };
    if (typeof d.op !== 'string' || !Object.prototype.hasOwnProperty.call(NTX_OPS, d.op)) { deny('op'); return reply(false, 'op'); }
    var a = d.a && typeof d.a === 'object' ? d.a : {}; window.__ntxStats.ok++;
    if (d.op === 'bye') { ntGone(c); return; }
    if (d.op === 'abort') { if (ntInstall && ntInstall.c === c && ntInstall.rq === a.rq) { try { ntInstall.ac.abort(); } catch (x) {} } return reply(true, 1); }
    if (d.op === 'release') { var hh = c.nh && c.nh[a.h]; if (hh) { delete c.nh[a.h]; if (hh.own && hh.eng.release) { try { hh.eng.release(); } catch (x) {} } if (c.nsh && c.nsh[hh.pack] === a.h) delete c.nsh[hh.pack]; } return reply(true, 1); }
    ntReal().then(function (NT) {
      var defs = NT.packDefs(), has = function (o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); };
      if (d.op === 'state') return ntSnap(NT).then(function (s) { reply(true, s); });
      if (d.op === 'engine') {
        if (!has(defs, a.pack)) return reply(false, { message: 'pack', code: 'nopack' });
        if (!NT.simd()) return reply(false, { message: 'simd', code: 'nosimd' });
        c.nh = c.nh || {}; c.nsh = c.nsh || {}; var own = !!a.own;
        if (!own && c.nsh[a.pack] !== undefined && c.nh[c.nsh[a.pack]]) { var ex = c.nh[c.nsh[a.pack]]; return reply(true, { h: c.nsh[a.pack], sr: ex.eng.sr || 24000 }); }
        if (Object.keys(c.nh).length >= NTX_MAXH) return reply(false, { message: 'too many engines', code: 'limit' });
        return NT.packs.installed(a.pack).then(function (ins) {
          if (!ins) return reply(false, { message: 'not installed', code: 'nopack' });
          if (!ntVoices) return ntSnap(NT).then(function () { return null; }).then(function () { return true; });
          return true;
        }).then(function (go) {
          if (go === undefined) return;
          var pe = own ? (function () { var en = NT.makeEngine(a.pack); return en.load().then(function () { return en; }); })() : NT.glue.engine(a.pack);
          return pe.then(function (eng) {
            if (Object.keys(c.nh).length >= NTX_MAXH) return reply(false, { message: 'too many engines', code: 'limit' });
            c.nn = (c.nn || 0) + 1; var id = c.nn; c.nh[id] = { pack: a.pack, eng: eng, own: own, voices: (ntVoices && ntVoices[a.pack] || []).map(function (v) { return v.id; }) }; if (!own) c.nsh[a.pack] = id; reply(true, { h: id, sr: eng.sr || 24000 });
          });
        });
      }
      if (d.op === 'synth') {
        var h = c.nh && typeof a.h === 'number' ? c.nh[a.h] : null; if (!h) return reply(false, { message: 'handle', code: 'handle' });
        if (typeof a.text !== 'string' || !a.text.length || a.text.length > NTX_MAXTEXT) return reply(false, { message: 'text', code: 'arg' });
        if (typeof a.speed !== 'number' || !(a.speed >= 0.25 && a.speed <= 4)) return reply(false, { message: 'speed', code: 'arg' });
        if (typeof a.voice !== 'string' || h.voices.indexOf(a.voice) < 0) return reply(false, { message: 'voice', code: 'arg' });
        if ((c.nbusy || 0) >= NTX_MAXBUSY) return reply(false, { message: 'busy', code: 'busy' });
        c.nbusy = (c.nbusy || 0) + 1;
        return Promise.resolve().then(function () { return h.eng.synth(a.text, { voice: a.voice, speed: a.speed, first: !!a.first }); }).then(function (r) {
          c.nbusy = Math.max(0, (c.nbusy || 1) - 1); if (!r || !r.pcm || !(r.pcm.length <= NTX_MAXPCM)) return reply(false, { message: 'audio', code: 'audio' });
          var pcm = new Float32Array(r.pcm.length); pcm.set(r.pcm);
          var words = r.timing === 'phoneme' && Array.isArray(r.words) && r.words.length <= 5000 ? r.words.map(function (w) { return { s: +w.s || 0, e: +w.e || 0, t0: +w.t0 || 0 }; }) : null;
          reply(true, { pcm: pcm, sr: +r.sr || 24000, words: words, timing: r.timing === 'phoneme' ? 'phoneme' : 'sentence', empty: !!r.empty }, [pcm.buffer]);
        }, function (er) { c.nbusy = Math.max(0, (c.nbusy || 1) - 1); reply(false, { message: er && er.message || 'synth', code: er && er.code }); });
      }
      if (d.op === 'setSel') {
        if (!has(NT.langPacks, a.lang) || typeof a.val !== 'string' || a.val.length > 80) return reply(false, { message: 'arg', code: 'arg' });
        return NT.glue.refresh().then(function () { var o = NT.glue.options(a.lang); if (!o.some(function (x) { return x.val === a.val; })) return reply(false, { message: 'voice', code: 'arg' }); NT.glue.setSel(a.lang, a.val); reply(true, 1); });
      }
      if (d.op === 'inUse') {
        if (!has(defs, a.pack)) return reply(false, { message: 'pack', code: 'arg' }); c.iu = c.iu || {};
        if (a.on) { var tot = 0; Object.keys(c.iu).forEach(function (k) { tot += c.iu[k]; }); if (tot >= 24) return reply(false, { message: 'limit', code: 'limit' }); c.iu[a.pack] = (c.iu[a.pack] || 0) + 1; NT.packs.inUse(a.pack, true); }
        else if (c.iu[a.pack] > 0) { c.iu[a.pack]--; NT.packs.inUse(a.pack, false); }
        return reply(true, 1);
      }
      if (d.op === 'install') {
        if (!has(defs, a.id)) return reply(false, { message: 'pack', code: 'nopack' }); if (ntInstall) return reply(false, { message: 'busy', code: 'busy' });
        var ac = new AbortController(), last = 0; ntInstall = { c: c, ac: ac, rq: rid };
        return NT.packs.install(a.id, function (done, total, key) { var t = Date.now(); if (t - last < 150 && done < total) return; last = t; try { src.postMessage({ liNat: 1, k: 'ntx-ev', rid: rid, done: +done || 0, total: +total || 0, key: String(key || '').slice(0, 120) }, '*'); } catch (x) {} }, ac.signal).then(function () { ntInstall = null; reply(true, 1); }, function (er) { ntInstall = null; reply(false, { message: er && er.message || 'install', code: er && er.code }); });
      }
      if (d.op === 'remove') {
        if (!has(defs, a.id)) return reply(false, { message: 'pack', code: 'nopack' });
        return NT.packs.remove(a.id).then(function () { NT.glue.release(a.id); reply(true, 1); }, function (er) { reply(false, { message: er && er.message || 'remove', code: er && er.code }); });
      }
    }).catch(function (er) { reply(false, { message: er && er.message || 'error', code: er && er.code }); });
  });

  // Runs INSIDE the isolated PDF frame (after ISOX). The reading tools were written against `parent`; here `parent` is replaced by this small object that forwards only what the page allows.
  function PDFISO() {
    var RP = window.__LIRP, D = window.__LIISO || {}, X = window.__LIPDF || {}, cap = D.cap, rid = 0, W = {};
    function call(op, a, tr) { return new Promise(function (ok, no) { var r = ++rid, t = setTimeout(function () { if (W[r]) { delete W[r]; no(new Error('timeout')); } }, 180000); W[r] = [ok, no, t]; try { RP.postMessage({ liBook: 1, pdfx: 1, cap: cap, rid: r, op: op, a: a }, '*', tr || []); } catch (e) { delete W[r]; clearTimeout(t); no(e); } }); }
    window.addEventListener('message', function (e) { if (e.source !== RP) return; var d = e.data; if (!d || d.liNat !== 1 || d.k !== 'pdfx') return; var w = W[d.rid]; if (!w) return; delete W[d.rid]; clearTimeout(w[2]); if (d.ok) w[0](d.res); else w[1](new Error(String(d.err || 'denied'))); });
    window.__pdfCall = call;
    var why = '', G = window.__liGS, bmp = function (cv) { return typeof createImageBitmap === 'function' ? createImageBitmap(cv) : Promise.reject(new Error('no-bitmap')); };
    var fac = {
      postMessage: function (m) { RP.postMessage(m, '*'); },
      localStorage: { getItem: function (k) { return G ? G.getItem(k) : null; }, setItem: function (k, v) { if (G) G.setItem(k, v); } },
      liTtsPrep: window.liTtsPrep, liArFixNorm: window.liArFixNorm, liArFix: window.liArFix, LiNative: window.LiNative,
      liNtLoad: function () { return typeof window.liNtLoad === 'function' ? window.liNtLoad() : Promise.reject(new Error('neural voices need the voice proxy')); },
      liPacksDlg: function () { call('packs').catch(function () {}); },
      liTrDbg: function () {}, __liTrMode: undefined, __liTrProf: {}
    };
    Object.defineProperty(fac, 'NT', { get: function () { return window.NT && window.NT.glue && window.NT.__frame ? window.NT : undefined; } });
    if (X.exp) fac.liDesk = { exBegin: true };
    if (X.ocr) { fac.liOcrLines = function (cv) { return bmp(cv).then(function (b) { return call('ocr', { bmp: b }, [b]); }).then(function (x) { why = (x && x.why) || ''; return x ? x.r : null; }); }; Object.defineProperty(fac, 'liOcrWhy', { get: function () { return why; } }); fac.liBlank = function (cv) { return bmp(cv).then(function (b) { return call('blank', { bmp: b }, [b]); }).then(function (x) { return !!(x && x.r); }); }; }
    if (X.core) window.LiCore = { available: function () { return true; }, doc: function (req) { return call('doc', { req: req }); } };
    try { Object.defineProperty(window, 'parent', { value: fac, configurable: true }); } catch (e) {}
    // the Arabic word list comes through the page as bytes and is unpacked here
    if (window.liArFix && window.liArFixMake) { var inst = null, pend = null; window.liArFix.load = function () { if (inst) return Promise.resolve(inst); if (pend) return pend; pend = call('res', { k: 'arwords', f: 'ar-words.txt.gz' }).then(function (b) { return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); }).then(function (t) { inst = window.liArFixMake(new Set(t.split('\n'))); return inst; }).catch(function () { pend = null; return null; }); return pend; }; }
    // pdf.js: the page makes the worker from code that arrived inside this document (a data: URL), and every file/font/CMap byte arrives through `res`
    var FILE = null, lib = null;
    window.__pdfBoot = function () {
      lib = window['pdfjs-dist/build/pdf']; if (!lib) return; var og = lib.getDocument;
      try { var tx = document.getElementById('__pdfw').textContent; lib.GlobalWorkerOptions.workerPort = new Worker('data:text/javascript;base64,' + btoa(unescape(encodeURIComponent(tx)))); } catch (e) { window.__pdfWorkerErr = String(e && e.message); }
      var BDF = function () {}; BDF.prototype.fetch = function (o) { return call('res', { k: o.kind, f: o.filename }).then(function (b) { return new Uint8Array(b); }); };
      var bytes = function () { return (FILE ? Promise.resolve(FILE) : call('file').then(function (b) { FILE = b; return b; })).then(function (b) { return new Promise(function (ok, no) { var fr = new FileReader(); fr.onload = function () { ok(new Uint8Array(fr.result)); }; fr.onerror = function () { no(fr.error); }; fr.readAsArrayBuffer(b); }); }); };
      lib.getDocument = function (o) {
        var t = null, dead = false, p = bytes().then(function (u8) { if (dead) throw new Error('destroyed'); var q = Object.assign({}, o || {}); delete q.url; q.data = u8; q.isEvalSupported = false; q.useSystemFonts = false; q.useWorkerFetch = false; q.cMapUrl = 'c/'; q.cMapPacked = true; q.standardFontDataUrl = 'f/'; q.wasmUrl = 'w/'; q.BinaryDataFactory = BDF; t = og.call(lib, q); return t.promise; });
        return { promise: p, destroy: function () { dead = true; return t ? t.destroy() : Promise.resolve(); }, get onProgress() { return t && t.onProgress; }, set onProgress(v) { if (t) t.onProgress = v; } };
      };
    };
  }
  // The book frame's first scripts. Same-origin variant (PDF, audio, desktop): the old localStorage/IndexedDB virtualisation. Isolated variant (Android, imported HTML/EPUB): see ISOX.
  var SHIM_HEAD = '<base href="about:srcdoc"><script>document.addEventListener("securitypolicyviolation",function(e){try{parent.postMessage({liBook:1,type:"li-csp",dir:e.violatedDirective,blocked:String(e.blockedURI||"").slice(0,60)},"*")}catch(x){}})<\/script>';
  var SHIM_ALIAS = '<script>try{if(!window.LiNative&&parent.LiNative)window.LiNative=parent.LiNative}catch(e){}<\/script>';
  var SHIM_VIRT = function (id) { return '<script>(function(){try{var P="li:' + id + ':",R=window.localStorage;function keys(){var a=[];for(var i=0;i<R.length;i++){var k=R.key(i);if(k&&k.indexOf(P)===0)a.push(k.slice(P.length))}return a}var base={getItem:function(k){return R.getItem(P+k)},setItem:function(k,v){R.setItem(P+k,String(v))},removeItem:function(k){R.removeItem(P+k)},clear:function(){keys().forEach(function(k){R.removeItem(P+k)})},key:function(n){var a=keys();return a[n]===undefined?null:a[n]}};var LSP=new Proxy(base,{get:function(t,k){if(k==="length")return keys().length;if(k in t)return t[k];return R.getItem(P+String(k))},set:function(t,k,v){R.setItem(P+String(k),String(v));return true},deleteProperty:function(t,k){R.removeItem(P+String(k));return true},has:function(t,k){return k in t||R.getItem(P+String(k))!==null},ownKeys:function(){return keys()},getOwnPropertyDescriptor:function(t,k){return R.getItem(P+String(k))!==null?{value:R.getItem(P+String(k)),enumerable:true,configurable:true,writable:true}:undefined}});Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return LSP}});var o=indexedDB.open.bind(indexedDB);indexedDB.open=function(n,v){return v===undefined?o(P+n):o(P+n,v)};var d=indexedDB.deleteDatabase.bind(indexedDB);indexedDB.deleteDatabase=function(n){return d(P+n)}}catch(e){}'; };
  var SHIM_TAIL = 'document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(a&&/^(https?:|mailto:)/i.test(a.href)&&a.origin!==location.origin){e.preventDefault();parent.postMessage({liBook:1,type:"open-url",url:a.href},"*")}},true)})();<\/script>';
  var SHIM = function (id, iso) { return SHIM_HEAD + (iso ? isoPre(id) : SHIM_ALIAS + SHIM_VIRT(id)) + SHIM_TAIL + '<script>(' + SHIMX.toString() + ')();<\/script><script>(' + TTSX.toString() + ')();<\/script>' + '<script>window.__TRS=' + JSON.stringify(TRS) + ';window.__TRS.UI=' + JSON.stringify(lib.settings.lang || 'ar') + ';window.__TRS.ID=' + JSON.stringify(id) + ';<\/script><script>(' + TRU.toString() + ')();<\/script><script>(' + TRX.toString() + ')();<\/script>'; };
  function revokeLive() { live.forEach(function (u) { URL.revokeObjectURL(u); }); live = []; }
  // Imported HTML is untrusted: it is shown through the Document Core's reading mode (no scripts, handlers, frames, forms or remote
  // resources; own CSS allowlisted and scoped). The stored file is never touched. App templates (tpl), app-made books and
  // already converted formats are not affected.. There is no switch to turn it off: Phase 8+ removed the localStorage switches (any script that could reach the page could have set them).
  function readingMode(b, h) {
    if (b.format !== 'html' || b.tpl || b.trOf || b.orig || !docOn('html')) return h;
    return docCall({ op: 'html_sanitize', html: h }).then(function (r) {
      var esc = function (x) { return String(x || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
      var attrs = (r.lang ? ' lang="' + esc(r.lang) + '"' : '') + (/^(rtl|ltr)$/i.test(r.dir || '') ? ' dir="' + r.dir.toLowerCase() + '"' : '');
      try { window.__liLastReading = r.report; } catch (e) {}
      return '<!DOCTYPE html><html' + attrs + '><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(r.title || b.title) + '</title><style>' + (r.css || '') + '</style></head><body class="li-pub">' + r.html + '</body></html>';
    }, function (e) { if (e && /doc-too-large/.test(String(e.message))) return '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:sans-serif;padding:2em"><p dir="auto">This HTML file is too large to be shown safely in reading mode (over 12 million characters).</p></body></html>'; try { console.warn('Document Core (reading mode) failed, showing the stored file:', e && e.message); } catch (x) {} return h; });
  }
  // the neural voice pieces that run inside an isolated frame (playback, voice-choice glue, export, and the proxy that asks the page for audio): see web-src/neural/nt-frame.js
  function ntFrameJs() { return Promise.all(['nt-play', 'nt-glue', 'nt-export', 'nt-frame'].map(function (n) { return getText('neural/' + n + '.js').catch(function () { return ''; }); })).then(function (a) { return a.join('\n;'); }); }
  var pdfFonts = {};
  function frameSrc(b) {
    revokeLive(); var lang = (lib.settings.lang || 'ar') === 'ar' ? 'ar' : 'en';
    if (b.format === 'html' || b.format === 'epub') return Promise.all([fGet(b.id + '/index.html'), INJECT_JS ? INJECT_JS : Promise.all([getText('reader.js'), getText('dock.js').catch(function () { return ''; }), getText('tts-prep.js').catch(function () { return ''; }), ntFrameJs(), getText('reading-style.js').catch(function () { return ''; })]).then(function (x) { return x[2] + '\n' + x[3] + '\n' + x[0] + '\n' + x[4] + '\n' + x[1]; })]).then(function (r) {
      INJECT_JS = r[1]; return r[0].text().then(function (h) { return readingMode(b, h); }).then(function (h) { return b.orig === 'CBZ' && window.__FMT ? window.__FMT.resolvePages(h, function (n) { return fGet(b.id + '/' + n); }, function (u) { live.push(u); }) : h; }).then(function (h) { var nonce = bookNonce(), tag = '<script nonce="' + nonce + '">window.__LI=' + JSON.stringify({ tpl: !!b.tpl, id: b.id, lang: lang, ui: lib.settings.lang || 'ar' }) + ';' + INJECT_JS + '<\/script>', iso = NATIVE(), shim = SHIM(b.id, iso).replace(/<script>/g, '<script nonce="' + nonce + '">');
        h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, function (m) { return m + shim; }) : shim + h; h = /<\/body>/i.test(h) ? h.replace(/<\/body>/i, function () { return tag + '</body>'; }) : h + tag; return { srcdoc: withCsp(h, nonce), iso: iso }; }); });
    if (b.format === 'audio') return Promise.all([fGet(b.id + '/' + b.file), getText('player.html')]).then(function (r) { var u = URL.createObjectURL(r[0]); live.push(u); var cu = (coverURL[b.id] || {}).u || ''; var iso = NATIVE(), tpl = withAppCsp(r[1], 'audio'); if (iso) tpl = tpl.replace(/ src="book:\/\/__ID__\/__file"/, '').replace('__HASCOVER__', '0'); var send = iso ? { liCmd: 'file', blob: r[0] } : null; return (iso && cu ? fetch(cu).then(function (x) { return x.blob(); }).then(function (cb) { send.cover = cb; }, function () { }) : Promise.resolve()).then(function () { return { iso: iso, audioFile: send, srcdoc: tpl.replace(/book:\/\/__ID__\/__file/g, u).replace(/book:\/\/__ID__\/__cover/g, cu).replace(/__ID__/g, b.id).replace(/__TITLE__/g, b.title.replace(/</g, '&lt;')).replace(/__AUTHOR__/g, (b.author || '').replace(/</g, '&lt;')).replace('__HASCOVER__', b.cover ? '1' : '0').replace(/__LANG__/g, lang) }; }); });
    // The PDF viewer runs in an opaque-origin sandbox frame (no allow-same-origin, see PDFISO and the broker above). pdf.js 6 is bundled as classic scripts lowered to old-engine syntax (scripts/vendor-pdfjs.sh).
    var pdfFont = function (n) { if (pdfFonts[n]) return Promise.resolve(pdfFonts[n]); return fetch('fonts/' + n).then(function (x) { return x.blob(); }).then(function (bl) { return new Promise(function (ok, no) { var fr = new FileReader(); fr.onload = function () { ok(pdfFonts[n] = fr.result); }; fr.onerror = no; fr.readAsDataURL(bl); }); }).catch(function () { return 'fonts/' + n; }); };
    if (b.format === 'pdf') return Promise.all([fGet(b.id + '/' + b.file), getText('pdfviewer.html'), getText('pdfgeo.js').catch(function () { return ''; }), getText('pdfjs/pdf.min.js'), getText('pdfjs/pdf.worker.min.js'), getText('ar-fix.js').catch(function () { return ''; }), getText('tts-prep.js').catch(function () { return ''; }), pdfFont('Manrope-VF.ttf'), pdfFont('Alexandria-VF.ttf'), ntFrameJs()]).then(function (r) {
      var esc = function (t) { return t.replace(/<\/script/gi, '<\\/script'); };
      var head = SHIM_HEAD.replace(/<base[^>]*>/, '') + isoPre(b.id) + SHIM_TAIL, cap = LASTCAP; CAPS[cap].pdf = 1; CAPS[cap].blob = r[0]; window.__pdfCap = cap;
      CAPN.forEach(function (k) { if (k !== cap && CAPS[k]) delete CAPS[k].blob; });
      var flags = { ocr: typeof window.liOcrLines === 'function', core: !!(window.LiCore && window.LiCore.available && window.LiCore.available()), exp: !!(window.liDesk && window.liDesk.exBegin) };
      var pre = '<script>window.__LIPDF=' + JSON.stringify(flags) + ';<\/script><script>' + esc(r[6]) + '<\/script><script>' + esc(r[9]) + '<\/script><script>' + esc(r[5]) + '<\/script><script>(' + PDFISO.toString() + ')();<\/script>'
        + '<script>window.__TRS=' + JSON.stringify(TRS) + ';<\/script><script>(' + TTSX.toString() + ')();<\/script><script>(' + GEST.toString() + ')();<\/script><script>(' + TRU.toString() + ')();<\/script><script>' + esc(r[2]) + '<\/script><script>window.__LI=' + JSON.stringify({ ui: lib.settings.lang || 'ar', id: b.id }) + ';<\/script>';
      var post = '<script>window.__pdfBoot();<\/script><script>(' + PDFX.toString() + ')();<\/script><script>(' + PDFG.toString() + ')();<\/script><script>(' + PDFN.toString() + ')();<\/script>';
      var html = withAppCsp(r[1], 'pdf').replace(/url\(fonts\/Manrope-VF\.ttf\)/, function () { return 'url(' + r[7] + ')'; }).replace(/url\(fonts\/Alexandria-VF\.ttf\)/, function () { return 'url(' + r[8] + ')'; }).replace(/book:\/\/__ID__\/__file/g, '').replace(/__ID__/g, b.id).replace(/__TITLE__/g, b.title.replace(/</g, '&lt;')).replace(/__LANG__/g, lang);
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, function (m) { return m + head; }) : head + html;
      html = html.replace(/<script src="book:\/\/[^"]*pdf\.min\.js"><\/script>/, function () { return pre + '<script type="text/plain" id="__pdfw">' + esc(r[4]) + '<\/script><script>' + esc(r[3]) + '<\/script>' + post; });
      return { srcdoc: html, iso: true };
    });
    return { src: 'about:blank' };
  }
  // ---------- seeds ----------
  // The app no longer ships any books. Books that an older version added by itself are removed once, but only if untouched
  // (never opened, no notes/highlights/marks, not renamed, not finished); anything you used or changed stays.
  var OLD_SEED = ['شبكة المعتقد', 'مشكلات الفلسفة', 'ماذا يعني كل هذا؟', 'حكمة الحياة', 'The Web of Belief', 'The Problems of Philosophy', 'What Does It All Mean?', 'The Wisdom of Life'];
  function seeds() {
    if (lib.seedPurged) return Promise.resolve();
    var untouched = function (b) { return !b.progress && !b.finished && !b.want && !b.readSec && !b.listenSec && !(b.annots && b.annots.length) && !(b.ext && Object.keys(b.ext).length) && !b.trOf && !(b.collections && b.collections.length) && !b.rating; };
    var gone = lib.books.filter(function (b) { return lib.seeded && lib.seeded.length && (OLD_SEED.indexOf(b.title) >= 0 || OLD_SEED.indexOf(b.titleEn) >= 0) && untouched(b); });
    return Promise.all(gone.map(function (b) { var i = lib.books.indexOf(b); if (i >= 0) lib.books.splice(i, 1); if (coverURL[b.id]) { try { URL.revokeObjectURL(coverURL[b.id].u); } catch (e) {} delete coverURL[b.id]; } return fDelPrefix(b.id + '/'); })).then(function () { lib.seedPurged = true; lib.seeded = []; return save(true); });
  }
  // Daily quote notifications: the next 7 days are scheduled, and refreshed every time the app opens or goes to the background.
  function syncQuotes(ask) {
    if (!(NATIVE() && PL.LocalNotifications)) return; var LN = PL.LocalNotifications, ids = [];
    for (var i = 0; i < 7; i++) ids.push({ id: 7100 + i });
    LN.cancel({ notifications: ids }).catch(function () {});
    if (!lib.settings.quoteNotify) return;
    var skip = [M('إشارة مرجعية', 'Bookmark'), M('إشارة صوتية', 'Audio bookmark')], pool = [];
    lib.books.forEach(function (b) { if (b.hidden) return; notesOf(b).forEach(function (x) { var t = String(x.text || '').replace(/\s+/g, ' ').trim(); if (t.length >= 15 && skip.indexOf(x.type) < 0) pool.push({ t: t, b: b }); }); });
    if (!pool.length) return;
    for (var si = pool.length - 1; si > 0; si--) { var sj = Math.floor(Math.random() * (si + 1)), tmp = pool[si]; pool[si] = pool[sj]; pool[sj] = tmp; }
    var p = String(lib.settings.quoteAt || '09:00').split(':'), now = Date.now(), list = [], n = 0;
    for (var d = 0; d < 8 && n < 7; d++) {
      var at = new Date(); at.setDate(at.getDate() + d); at.setHours(+p[0] || 9, +p[1] || 0, 0, 0); if (at.getTime() <= now + 60000) continue;
      var q = pool[n % pool.length];
      var full = '«' + q.t + '» — ' + q.b.title; list.push({ id: 7100 + n, title: M('اقتباس اليوم', 'Quote of the day'), body: full.length > 140 ? '«' + q.t.slice(0, 120) + '…» — ' + q.b.title : full, largeBody: full, summaryText: 'Living Ideas', schedule: { at: at, allowWhileIdle: true } }); n++;
    }
    if (!list.length) return;
    var go = function () { return LN.schedule({ notifications: list }); };
    LN.checkPermissions().then(function (r) { if (r && r.display === 'granted') return go(); if (ask) return LN.requestPermissions().then(function (r2) { if (r2 && r2.display === 'granted') return go(); }); }).catch(function () {});
  }
  // ---------- init ----------
  var ready = kvGet('lib').then(function (j) { if (j) { try { var o = JSON.parse(j); lib = Object.assign(lib, o); lib.settings = Object.assign({}, DEF_SET, o.settings || {}); lib.goals = Object.assign({}, DEF_GOALS, o.goals || {}); } catch (e) {} } if (!lib.settings.lang) { var nl = (navigator.language || '').slice(0, 2).toLowerCase(); lib.settings.lang = ['ar', 'fr', 'es', 'it', 'id'].indexOf(nl) >= 0 ? nl : 'en'; } return seeds(); }).then(function () {
    return Promise.all(lib.books.filter(function (b) { return b.cover; }).map(function (b) { return fGet(b.id + '/' + b.cover).then(function (bl) { if (bl) setCoverURL(b, bl); }); }));
  }).then(function () { syncReminder(); syncQuotes(false); if (PL.App && PL.App.addListener) PL.App.addListener('backButton', function () { if (!(window.__li && window.__li.onBack && window.__li.onBack())) PL.App.exitApp(); }); history.replaceState({ root: 1 }, ''); history.pushState({ li: 1 }, ''); addEventListener('popstate', function () { if (window.__li && window.__li.onBack && window.__li.onBack()) history.pushState({ li: 1 }, ''); }); });
  var A = function (f) { return function () { var a = arguments; return ready.then(function () { return f.apply(null, a); }); }; };
  var api = {
    platform: 'android', noFullscreen: true, shareFile: function (name, blob) { return saveBlob(name, blob); },
    coverUrl: function (b) { var c = coverURL[b.id]; return c ? c.u : PIXEL; },
    frameSrc: A(frameSrc), openUrl: function (u) { if (!/^(https?:|mailto:)/i.test(u)) return; if (PL.Browser && PL.Browser.open && /^https?:/i.test(u)) PL.Browser.open({ url: u }); else window.open(u, '_blank'); },
    pathOf: function () { return ''; }, onOpen: function () {}, onState: function (f) { cbState.push(f); }, onToast: function (f) { cbToast.push(f); },
    state: A(function () { return lib; }),
    bookHtml: function (id) { return fGet(id + '/index.html').then(function (bl) { return bl && bl.text ? bl.text() : ''; }).catch(function () { return ''; }); },
    notify: function (t, b) { try { notify(t, b); } catch (e) {} return Promise.resolve(); },
    askNotif: function () { try { if (NATIVE() && PL.LocalNotifications) return PL.LocalNotifications.requestPermissions().catch(function () {}); } catch (e) {} return Promise.resolve(); },
    convertPdf: A(function (id, tr) {
      var b = lib.books.filter(function (x) { return x.id === id; })[0]; if (!b) return lib;
      return fGet(b.id + '/' + b.file).then(function (blob) { return importFile(new File([blob], (b.title || 'book') + '.pdf', { type: 'application/pdf' }), { mode: 'html', tr: tr || '' }); }).then(function (r) {
        if (r && r.book) toast(M('أُضيفت نسخة قابلة لإعادة التدفق إلى مكتبتك (يمكن حفظها كـEPUB من «حفظ نسخة من الكتاب»)' + (tr ? ' وسيُترجم عند فتحه' : ''), 'The reflowable copy was added to your library (save it as EPUB from “Save a copy of the book”)' + (tr ? ' and will be translated when opened' : ''))); else if (r && r.dup) toast(M('هذا الكتاب موجود بصيغة HTML', 'This book already exists as HTML')); else if (r && r.err) toast(r.err);
        return lib;
      });
    }),
    scan: A(function () { return scanFlow().then(function (f) { return f.length ? addMany(f, { name: M('مسح ضوئي ', 'Scan ') + new Date().toLocaleDateString(), keep: true }) : lib; }); }),
    add: A(function () { return pick('.jpg,.jpeg,.png,.webp,.bmp,image/*,.lilib,.html,.htm,.epub,.pdf,.docx,.txt,.md,.fb2,.cbz,.mobi,.azw,.azw3,.prc,.mp3,.m4a,.m4b,.aac,.ogg,.opus,.wav,.flac,text/html,application/epub+zip,application/pdf,audio/*,*/*', true).then(function (f) { return f.length ? addMany(f) : lib; }); }),
    // the audiobook interface's own "Add audiobook" button: Android file picker, audio files only, queued by the page afterwards
    addAudio: A(function () { return pick('.mp3,.m4a,.m4b,.aac,.ogg,.oga,.opus,.wav,.flac,audio/*', true).then(function (f) { f = f.filter(function (x) { return AUDIO_RE.test(x.name); }); return f.length ? addMany(f) : lib; }); }),
    addPaths: A(function () { return lib; }),
    addFile: A(function (file) { return addMany([file]); }),
    addTranslated: A(function (srcId, tgt, html, tname) {
      var src = find(srcId); if (!src || !html || html.length < 200) return { err: 1 };
      var ex = lib.books.filter(function (x) { return x.trOf === srcId && x.trLang === tgt; })[0], id = ex ? ex.id : 'b' + rid(6), title = String(src.title || '').replace(/\s*\([^()]*\)\s*$/, '') + ' (' + tname + ')';
      var b = ex || { id: id, hash: 'tr-' + srcId + '-' + tgt, format: 'html', file: 'index.html', title: title, author: src.author || '', series: src.series || '', rating: 0, hidden: false, want: false, cover: null, added: Date.now(), lastRead: 0, progress: 0, finished: false, readSec: 0, collections: (src.collections || []).slice(), bytes: html.length, tpl: false, words: 0, ext: null, annots: [], audio: null, trOf: srcId, trLang: tgt };
      b.words = wordCount(html); b.bytes = html.length;
      return fSet(id + '/index.html', new Blob([html], { type: 'text/html' })).then(function () {
        var cv = src.cover ? fGet(srcId + '/' + src.cover) : Promise.resolve(null);
        return cv.then(function (bl) { if (bl && !b.cover) { b.cover = src.cover; return fSet(id + '/' + b.cover, bl).then(function () { setCoverURL(b, bl); }); } });
      }).then(function () { if (!ex) lib.books.push(b); save(true); return { book: b, existed: !!ex }; });
    }),
    update: A(function (id, patch) { var b = find(id); if (b) { ['title', 'author', 'series', 'rating', 'hidden', 'want', 'progress', 'finished', 'finishedAt', 'lastRead', 'audio', 'pdf'].forEach(function (k) { if (k in patch) b[k] = patch[k]; }); save(); } return lib; }),
    remove: A(function (id) { var i = lib.books.findIndex(function (b) { return b.id === id; }); if (i < 0) return lib; lib.books.splice(i, 1); if (coverURL[id]) { URL.revokeObjectURL(coverURL[id].u); delete coverURL[id]; } return fDelPrefix(id + '/').then(function () { save(true); return lib; }); }),
    ext: A(function (id, x) { var b = find(id); if (b && x) { b.ext = x; if (b.tpl && typeof x.progress === 'number') b.progress = Math.max(0, Math.min(100, Math.round(x.progress))); save(); } return lib; }),
    annots: A(function (id, a) { var b = find(id); if (b && Array.isArray(a)) { b.annots = a.slice(0, 5000); save(); } return lib; }),
    tick: A(tickGoals),
    goals: A(function (g) { ['enabled', 'daily', 'yearly', 'remind', 'remindAt'].forEach(function (k) { if (k in g) lib.goals[k] = g[k]; }); lib.goals.daily = Math.max(1, Math.min(600, Math.round(lib.goals.daily) || 5)); lib.goals.yearly = Math.max(1, Math.min(999, Math.round(lib.goals.yearly) || 12)); save(); syncReminder(); return lib; }),
    clearGoals: A(function () { lib.goals.days = {}; lib.goals.notified = ''; lib.listenDays = {}; lib.sessions = []; lib.books.forEach(function (b) { b.readSec = 0; b.listenSec = 0; }); save(); return lib; }),
    setCover: A(function (id) { var b = find(id); if (!b) return lib; return pick('image/*', false).then(function (f) { if (!f[0]) return lib; var ext = (extOf(f[0].name) || 'png').replace('jpeg', 'jpg'), p = b.cover ? fDelPrefix(id + '/cover.') : Promise.resolve(); return p.then(function () { return fSet(id + '/cover.' + ext, f[0]); }).then(function () { b.cover = 'cover.' + ext; b.coverV = Date.now(); if (b.cg) { b.cg.orig = b.cover; b.cg.sel = 'orig'; b.cg.selected = b.cover; } setCoverURL(b, f[0]); save(true); return lib; }); }); }),
    exportBook: A(function (id, kind) { var b = find(id); if (!b) return; var nameOf = function (ext) { return b.title.replace(/[\\/:*?"<>|]/g, '') + '.' + ext; };
      if (b.orig === 'CBZ') return fKeys(id + '/p/').then(function (ks) { var z = new JSZip(); return Promise.all(ks.map(function (k) { return fGet(k).then(function (bl) { z.file(k.slice(id.length + 3), bl); }); })).then(function () { return z.generateAsync({ type: 'blob' }); }); }).then(function (bl) { return saveBlob(nameOf('cbz'), bl); });
      var lilib = function () { return job({ kind: 'export', key: 'export:' + b.id, priority: 'high', heavy: true }, function (ctx) { return packBooks([b], { v: 1, books: [shareCopy(b)], collections: [], goals: {} }, ctx); }).then(function (bl) { return saveBlob(nameOf('lilib'), bl); }); };
      // A book kept as reader HTML (format 'epub' is only the internal label: the stored file is index.html) can leave in three ways. The stored book is never changed.
      if (b.format === 'epub' || b.format === 'html') {
        var own = function () { return fGet(id + '/' + b.file).then(function (bl) { return saveBlob(nameOf(extOf(b.file)), bl); }); };
        if (kind === 'lilib') return lilib(); if (kind === 'original' && b.format === 'html') return own();
        var pick = kind === 'epub' || kind === 'html' ? Promise.resolve(kind) : fGet(id + '/' + b.file).then(function (bl) { return bl.text(); }).then(function (h) {
          var live = /<script[\s>]|<form[\s>]|<iframe[\s>]|\son[a-z]+\s*=/i.test(h);
          var opts = [{ id: 'epub', rec: true, label: M('EPUB قياسي (.epub)', 'Standard EPUB (.epub)'), desc: M('ملف كتاب قياسي يفتح في Apple Books وKindle (عبر Send to Kindle) وأغلب تطبيقات القراءة.', 'A standard book file that opens in Apple Books, Kindle (through Send to Kindle) and most reading apps.') },
            { id: 'html', label: M('HTML مستقل (.html)', 'Standalone HTML (.html)'), desc: M('صفحة ويب واحدة بنصها وتنسيقها وصورها، تُفتح في أي متصفح. ليست صيغة كتاب.', 'One web page with its text, formatting and images. Opens in any browser. Not a book format.') },
            { id: 'lilib', label: M('حزمة Living Ideas (.lilib)', 'Living Ideas package (.lilib)'), desc: M('لنقل الكتاب إلى جهاز آخر يستخدم Living Ideas مع غلافه وبيانات تحويله. لا تفتحها تطبيقات أخرى.', 'To move the book to another device that runs Living Ideas, with its cover and conversion data. Other apps cannot open it.') }];
          if (b.format === 'html') opts.push({ id: 'original', label: M('الملف الأصلي كما هو (.html)', 'Original file as it is (.html)'), desc: M('النسخة المخزّنة دون أي تعديل.', 'The stored file without any change.') });
          if (!window.__liChoose) return 'lilib';
          return window.__liChoose(M('حفظ نسخة من الكتاب', 'Save a copy of the book'), '', opts, live ? M('يحتوي هذا الكتاب على سكربتات أو نماذج. نسخة EPUB وHTML ثابتة: لا تُنقل السكربتات والنماذج والإطارات المضمّنة.', 'This book contains scripts or forms. EPUB and HTML copies are static: scripts, forms and embedded frames are not carried over.') : '');
        });
        return pick.then(function (k) { if (!k) return; if (k === 'lilib') return lilib(); if (k === 'original') return own(); return exportConverted(b, k, nameOf); });
      }
      return fGet(id + '/' + b.file).then(function (bl) { return saveBlob(nameOf(extOf(b.file)), bl); }); }),
    exportHtmlAs: A(function (name, html, kind, lang) { return buildOut(html, kind, { title: name, lang: lang || '' }).then(function (o) { return o && saveBlob(name.replace(/[\\/:*?"<>|]/g, '') + '.' + o.ext, o.blob).then(function () { outNote(o.report); }); }); }),
    exportNotes: A(function (id) { var b = find(id); if (!b) return; if (!notesOf(b).length) return toast(M('لا ملاحظات لهذا الكتاب', 'This book has no notes')); return saveBlob(M('ملاحظات - ', 'Notes - ') + b.title.replace(/[\\/:*?"<>|]/g, '') + '.md', new Blob(['\ufeff' + md(b)], { type: 'text/markdown' })).then(function () { toast(M('تم تصدير الملاحظات', 'Notes exported')); }); }),
    exportAllNotes: A(function () { var bs = lib.books.filter(function (b) { return notesOf(b).length; }); if (!bs.length) return toast(M('لا ملاحظات بعد', 'No notes yet')); return saveBlob(M('ملاحظاتي - Living Ideas.md', 'My Notes - Living Ideas.md'), new Blob(['\ufeff' + bs.map(md).join('\n---\n\n')], { type: 'text/markdown' })).then(function () { toast(M('تم تصدير ملاحظات ' + bs.length + ' كتب', 'Exported notes of ' + bs.length + ' books')); }); }),
    // ---- The Living Ideas Collection: fetch ONE book on demand from an allow-listed free-library host (never automatic).
    // Windows: the main process downloads (no CORS). Android: native Filesystem.downloadFile (progress events). Plain browser: fetch().
    fetchCatalog: function (url, onProgress) { url = String(url || '');
      var OK = /^https:\/\/(?:[a-z0-9-]+\.)*(?:gutenberg\.org|aozora\.gr\.jp|archive\.org|wikisource\.org|hindawi\.org|standardebooks\.org)\//i;
      if (!OK.test(url)) return Promise.reject(new Error('host not allowed'));
      var prog = function (g, t) { try { onProgress && onProgress(g, t); } catch (e) { } };
      if (window.liDesk && window.liDesk.catalogFetch) return window.liDesk.catalogFetch(url, prog).then(function (ab) { return new Blob([ab]); });
      var MAXB = 200 * 1024 * 1024, verify = function (blob, declared) { return stCall('st_download', { got: blob.size, declared: declared || 0, max: MAXB }).then(function (v) { if (!v.ok) throw new Error('download-' + v.status); return blob; }); };   // empty / cut-off / too large is refused before anything is imported
      if (NATIVE() && PL.Filesystem && PL.Filesystem.downloadFile) { var nm = 'li-dl-' + Date.now() + '.bin', h = null, declared = 0;
        var rm = function () { try { PL.Filesystem.deleteFile({ path: nm, directory: 'CACHE' }).catch(function () { }); } catch (e) { } };   // the temporary file never stays behind, success or failure
        var drop = function () { if (h && h.remove) h.remove(); };
        return Promise.resolve(PL.Filesystem.addListener ? PL.Filesystem.addListener('progress', function (e) { if (e && e.url === url) { if (e.contentLength > 0) declared = e.contentLength; prog(e.bytes, e.contentLength); } }) : null).then(function (l) { h = l; return PL.Filesystem.downloadFile({ url: url, path: nm, directory: 'CACHE', progress: true }); })
          .then(function () { return PL.Filesystem.readFile({ path: nm, directory: 'CACHE' }); }).then(function (r) { var bin = atob(r.data), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u]); })
          .then(function (b) { return verify(b, declared); }).then(function (b) { drop(); rm(); return b; }, function (e) { drop(); rm(); throw e; }); }
      return fetch(url, { redirect: 'follow' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); try { if (!OK.test(new URL(r.url).href)) throw new Error('host not allowed'); } catch (x) { if (/not allowed/.test(x.message)) throw x; } var enc = r.headers.get('content-encoding'), cl = enc ? 0 : (+r.headers.get('content-length') || 0); return r.blob().then(function (b) { return verify(b, cl); }); });
    },
    // ---- Cover Studio storage. b.cover stays THE selected cover file, so every library view keeps working unchanged.
    // b.cg = { id, orig (file of the original cover or null), gen (generated file), sel ('orig'|'gen'), selected, style, palette, variant, typo, settings, created, updated }
    // Files: <id>/cover.<ext> (original, never rewritten) and <id>/covergen.<ext> (generated). Nothing is duplicated or deleted.
    coverSave: A(function (id, blob, meta, ext) { var b = find(id); if (!b || !blob) return lib; ext = /^(png|webp|jpg)$/.test(ext) ? ext : 'png'; var cg = b.cg || (b.cg = { id: id, orig: b.cover || null, created: Date.now() }); if (!('orig' in cg)) cg.orig = b.cover || null; var old = cg.gen, name = 'covergen.' + ext;
      return fSet(id + '/' + name, blob).then(function () { return old && old !== name ? fDelPrefix(id + '/' + old) : null; }).then(function () { meta = meta || {}; cg.gen = name; cg.sel = 'gen'; cg.selected = name; cg.style = meta.style; cg.palette = meta.palette; cg.variant = meta.variant; cg.typo = meta.typo; cg.settings = meta.settings; cg.updated = Date.now(); b.cover = name; b.coverV = Date.now(); setCoverURL(b, blob); return save(true); }).then(function () { return lib; }); }),
    coverUse: A(function (id, which) { var b = find(id); if (!b || !b.cg) return lib; var cg = b.cg, name = which === 'gen' ? cg.gen : cg.orig; if (which === 'gen' && !name) return lib;
      return (name ? fGet(id + '/' + name) : Promise.resolve(null)).then(function (bl) { if (name && !bl) { if (which === 'orig') { cg.orig = null; name = null; } else return lib; } cg.sel = which; cg.selected = name || null; cg.updated = Date.now(); b.coverV = Date.now(); if (name) { b.cover = name; setCoverURL(b, bl); } else { b.cover = null; if (coverURL[id]) { try { URL.revokeObjectURL(coverURL[id].u); } catch (e) { } delete coverURL[id]; } } return save(true); }).then(function () { return lib; }); }),
    coverBlob: A(function (id, which) { var b = find(id); if (!b) return null; var n = which === 'gen' ? (b.cg && b.cg.gen) : (b.cg ? b.cg.orig : b.cover); return n ? fGet(id + '/' + n) : null; }),
    backup: A(function () { return job({ kind: 'backup', key: 'backup', priority: 'high', heavy: true }, function (ctx) { return save(true).then(function () { return packBooks(lib.books, lib, ctx); }).then(function (bl) { return saveBlob(M('Living-Ideas-نسخة-احتياطية-', 'Living-Ideas-backup-') + today() + '.lilib', bl).then(function () { toast(bl.__missing ? M('تم إنشاء النسخة الاحتياطية — ' + bl.__missing + ' ملف مفقود تم تخطيه', 'Backup created — ' + bl.__missing + ' missing file(s) skipped') : M('تم إنشاء النسخة الاحتياطية', 'Backup created')); }); }).catch(function () { toast(M('تعذر إنشاء النسخة الاحتياطية', 'Could not create the backup')); }); }); }),
    restore: A(function () { return pick('.lilib,application/zip,application/octet-stream', false).then(function (f) { if (!f[0]) return lib; return job({ kind: 'restore', key: 'restore', priority: 'high', heavy: true }, function (ctx) { return unpack(f[0], ctx); }).then(function (r) { var j = r.j;
      (j.collections || []).forEach(function (c) { if (!lib.collections.filter(function (x) { return x.id === c.id; })[0]) lib.collections.push(c); }); if (j.goals && j.goals.days) Object.keys(j.goals.days).forEach(function (d) { lib.goals.days[d] = Math.max(lib.goals.days[d] || 0, j.goals.days[d]); });
      return save(true).then(function () { var n = r.added.length; toast(M('تمت الاستعادة: ' + n + ' كتاب جديد' + (r.bad.length ? ' — تعذّر استعادة ' + r.bad.length + ' كتاب (ملف تالف أو ناقص)' : ''), 'Restored: ' + n + ' new books' + (r.bad.length ? ' — ' + r.bad.length + ' book(s) could not be restored (damaged or incomplete)' : ''))); try { window.__liLastRestore = { added: n, merged: r.merged, bad: r.bad, verified: r.verified }; } catch (e) {} return lib; }); }); }).catch(function () { toast(M('ملف النسخة الاحتياطية غير صالح', 'The backup file is not valid')); return lib; }); }),
    notify: A(notify), copy: function (t) { try { return navigator.clipboard.writeText(String(t || '')); } catch (e) { return Promise.resolve(); } },
    colAdd: A(function (n) { n = String(n || '').trim().slice(0, 60); if (n) { lib.collections.push({ id: 'c' + rid(4), name: n }); save(); } return lib; }),
    colRename: A(function (id, n) { var c = lib.collections.filter(function (x) { return x.id === id; })[0]; n = String(n || '').trim().slice(0, 60); if (c && n) { c.name = n; save(); } return lib; }),
    colDel: A(function (id) { lib.collections = lib.collections.filter(function (c) { return c.id !== id; }); lib.books.forEach(function (b) { b.collections = (b.collections || []).filter(function (x) { return x !== id; }); }); save(); return lib; }),
    colToggle: A(function (bid, cid) { var b = find(bid); if (b) { b.collections = b.collections || []; var i = b.collections.indexOf(cid); if (i >= 0) b.collections.splice(i, 1); else b.collections.push(cid); save(); } return lib; }),
    order: A(function (ids) { (ids || []).forEach(function (id, i) { var b = find(id); if (b) b.order = i; }); save(); return lib; }),
    settings: A(function (s) { s = s || {}; Object.keys(s).forEach(function (k) { if (s[k] === undefined || (k === 'fs' && !(typeof s[k] === 'number' && isFinite(s[k]) && s[k] > 0))) delete s[k]; }); /* an undefined / invalid value must never overwrite a saved setting (font size) */ Object.assign(lib.settings, s); if ('lang' in s) syncReminder(); if ('lang' in s || 'quoteNotify' in s || 'quoteAt' in s) syncQuotes(true); save(); return lib; }),
    fullscreen: function () { return Promise.resolve(); }, reveal: function () { return Promise.resolve(); }
  };
  window.api = api; window.__liReady = ready;
})();
