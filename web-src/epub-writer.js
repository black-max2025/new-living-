/* Living Ideas - EPUB 3 packager.
 * Input: the internal reading projection (HTML built by formats.js shell()). Output: a real EPUB 3 package
 * (mimetype stored first, META-INF/container.xml, OPF with manifest+spine, Navigation Document, XHTML chapters,
 * local CSS, images as files) or a standalone HTML file. The reader's HTML is never changed by this module.
 * Needs: JSZip (global or passed in opts.JSZip), DOMParser / XMLSerializer (browser or jsdom-like). */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.__EPUB = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  var XHTML = 'http://www.w3.org/1999/xhtml', EPUBNS = 'http://www.idpf.org/2007/ops', XMLNS = 'http://www.w3.org/XML/1998/namespace';
  var KEEP = 'address article aside blockquote body div dl dt dd figure figcaption footer h1 h2 h3 h4 h5 h6 header hr li main ol p pre section ul a abbr b bdi bdo br cite code data dfn em i kbd mark q rp rt ruby s samp small span strong sub sup time u var wbr img table caption colgroup col thead tbody tfoot tr td th del ins details summary'.split(' ');
  var DROP = 'script style link meta iframe frame frameset object embed applet form input button select option optgroup textarea audio video source track canvas svg math template noscript base head title map area param datalist output progress meter dialog'.split(' ');
  var KEEPSET = {}, DROPSET = {}; KEEP.forEach(function (t) { KEEPSET[t] = 1; }); DROP.forEach(function (t) { DROPSET[t] = 1; });
  var ATTR = { '*': 'id class lang dir title style', a: 'href hreflang', img: 'src alt width height', td: 'colspan rowspan headers', th: 'colspan rowspan headers scope abbr', ol: 'start reversed type', li: 'value', col: 'span', colgroup: 'span', blockquote: 'cite', q: 'cite', time: 'datetime', del: 'cite datetime', ins: 'cite datetime', data: 'value', details: 'open', bdo: 'dir' };
  var MIMEX = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp' };
  var CSS = 'body{font-family:serif;line-height:1.7;margin:0 5%}h1,h2,h3,h4,h5,h6{line-height:1.35;margin:1.2em 0 .6em;page-break-after:avoid}p{margin:.6em 0;text-align:start}img,svg{max-width:100%;height:auto}figure{margin:1em 0;text-align:center}figcaption{font-size:.9em}blockquote{margin:1em 0;padding:0 1em;border-inline-start:3px solid #999}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #999;padding:.3em .5em;vertical-align:top}pre{white-space:pre-wrap}.poem{margin:1em 0;padding:0 1em}.stanza{margin-bottom:1em}.stanza p{margin:0}p.ta{text-align:end;font-style:italic}.bk-title{text-align:center;margin-bottom:2em}.bk-by{text-align:center}nav ol{list-style:none;padding-inline-start:0}nav li{margin:.4em 0}';

  function xe(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function clean(s) { return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''); }
  function isRtlLang(l) { return /^(ar|fa|he|ur|ps|sd|ug|yi|dv)(-|$)/i.test(l || ''); }
  function b64bytes(b64) { if (typeof atob === 'function') { var bin = atob(b64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; } return new Uint8Array(Buffer.from(b64, 'base64')); }
  function dataUrl(src) {
    var m = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,(.*)$/s.exec(src || ''); if (!m) return null;
    var mime = (m[1] || '').toLowerCase(), raw = m[4];
    try { return { mime: mime, bytes: m[3] ? b64bytes(decodeURIComponent(raw)) : new TextEncoder().encode(decodeURIComponent(raw)) }; } catch (e) { return null; }
  }
  function sniffMime(u) {
    if (u[0] === 0xFF && u[1] === 0xD8) return 'image/jpeg';
    if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4E && u[3] === 0x47) return 'image/png';
    if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return 'image/gif';
    if (u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[8] === 0x57 && u[9] === 0x45) return 'image/webp';
    var h = ''; for (var i = 0; i < Math.min(u.length, 300); i++) h += String.fromCharCode(u[i]);
    if (/<svg[\s>]/i.test(h)) return 'image/svg+xml';
    return '';
  }
  function safeStyle(v) { v = String(v || ''); return /url\(|expression|@|\\|javascript|<|>|\/\*|\{|\}/i.test(v) ? '' : v; }
  function uuidFrom(bytes) { // v5-like deterministic UUID from any 16+ bytes
    var h = []; for (var i = 0; i < 16; i++) h.push(((bytes[i] || 0) & 255)); h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
    var x = h.map(function (n) { return ('0' + n.toString(16)).slice(-2); }).join('');
    return x.slice(0, 8) + '-' + x.slice(8, 12) + '-' + x.slice(12, 16) + '-' + x.slice(16, 20) + '-' + x.slice(20);
  }
  function digest(str) {
    var data = new TextEncoder().encode(str);
    if (root.crypto && root.crypto.subtle) return root.crypto.subtle.digest('SHA-256', data).then(function (d) { return new Uint8Array(d); });
    return Promise.resolve(new Uint8Array(16).map(function (_, i) { return (str.charCodeAt(i * 7 % Math.max(1, str.length)) || 0) ^ (i * 31); }));
  }
  function textOf(n) { return !n ? '' : clean((n.textContent || '').replace(/\s+/g, ' ').trim()); }

  // ---------------------------------------------------------------- reading the internal projection
  function parseProjection(html) {
    var d = new DOMParser().parseFromString(String(html || ''), 'text/html'), de = d.documentElement;
    var title = textOf(d.querySelector('.bk-title h1')) || textOf(d.querySelector('title')) || textOf(d.querySelector('h1'));
    var by = textOf(d.querySelector('.bk-by')), am = d.querySelector('meta[name="author"]');
    var author = (am && am.getAttribute('content')) || by.replace(/^(by|تأليف|المؤلف)\s*[:：]?\s*/i, '');
    var lang = (de.getAttribute('lang') || '').trim(), rtl = (de.getAttribute('dir') || d.body.getAttribute('dir') || '').toLowerCase() === 'rtl' || (!de.getAttribute('dir') && isRtlLang(lang));
    if (!lang) lang = rtl ? 'ar' : 'en';
    return { doc: d, title: title || 'Untitled', author: author, lang: lang, rtl: rtl };
  }

  // ---------------------------------------------------------------- sanitizing to an XHTML-safe subtree
  function Ctx(opts) { this.images = []; this.imgMap = {}; this.report = { chapters: 0, images: 0, missingImages: 0, removed: { scripts: 0, forms: 0, embeds: 0, externalImages: 0, svg: 0, eventAttrs: 0 }, interactive: false }; this.opts = opts; this.ids = {}; this.maxImg = (opts && opts.maxImageBytes) || 40e6; this.total = 0; }
  Ctx.prototype.addImage = function (src) {
    if (this.imgMap[src]) return this.imgMap[src];
    var du = dataUrl(src); if (!du || !du.bytes.length) return null;
    var mime = sniffMime(du.bytes) || (du.mime === 'image/jpg' ? 'image/jpeg' : du.mime);
    if (!MIMEX[mime]) return null;
    this.total += du.bytes.length; if (this.total > this.maxImg) return null;
    var name = 'images/img' + (this.images.length + 1) + '.' + MIMEX[mime];
    this.images.push({ name: name, mime: mime, bytes: du.bytes }); this.imgMap[src] = name; this.report.images++; return name;
  };
  function sanitize(node, ctx, out, doc) {
    // returns nothing; appends cleaned copies of node's children to `out`
    for (var c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { out.appendChild(doc.createTextNode(clean(c.nodeValue))); continue; }
      if (c.nodeType !== 1) continue;
      var tag = c.localName.toLowerCase(), rep = ctx.report.removed;
      if (tag === 'script' || tag === 'noscript') { if (tag === 'script') { rep.scripts++; ctx.report.interactive = true; } continue; }
      if (tag === 'form' || tag === 'input' || tag === 'button' || tag === 'select' || tag === 'textarea') { rep.forms++; ctx.report.interactive = true; if (tag === 'form') { /* keep form's visible text out: forms are interactive content */ } continue; }
      if (tag === 'svg' || tag === 'math') { rep.svg++; continue; }
      if (DROPSET[tag]) { if (/^(iframe|frame|object|embed|applet|audio|video|canvas)$/.test(tag)) { rep.embeds++; ctx.report.interactive = true; } continue; }
      if (c.classList && (c.classList.contains('bk-nav') || c.classList.contains('bk-go'))) continue;
      if (!KEEPSET[tag]) { sanitize(c, ctx, out, doc); continue; }   // unknown / obsolete element: keep its content
      if (tag === 'img') {
        var src = c.getAttribute('src') || '', nm = /^data:/i.test(src) ? ctx.addImage(src) : null;
        if (!nm) { if (/^https?:/i.test(src)) rep.externalImages++; ctx.report.missingImages++; var alt = c.getAttribute('alt'); if (alt) { var sp = doc.createElementNS(XHTML, 'span'); sp.appendChild(doc.createTextNode(clean(alt))); out.appendChild(sp); } continue; }
        var im = doc.createElementNS(XHTML, 'img'); im.setAttribute('src', '../' + nm); im.setAttribute('alt', clean(c.getAttribute('alt') || ''));
        ['width', 'height'].forEach(function (a) { var v = c.getAttribute(a); if (v && /^\d+$/.test(v)) im.setAttribute(a, v); });
        out.appendChild(im); continue;
      }
      var el = doc.createElementNS(XHTML, tag), allow = (ATTR['*'] + ' ' + (ATTR[tag] || '')).split(' ');
      for (var i = 0; i < c.attributes.length; i++) {
        var at = c.attributes[i], an = at.name.toLowerCase(), av = at.value;
        if (/^on/.test(an)) { rep.eventAttrs++; continue; }
        if (allow.indexOf(an) < 0 || !/^[a-z][a-z0-9-]*$/.test(an)) continue;
        if (an === 'style') { av = safeStyle(av); if (!av) continue; }
        if (an === 'id') { av = av.replace(/[^\w.\-\u00C0-\uFFFF]/g, '_'); if (!/^[A-Za-z_\u00C0-\uFFFF]/.test(av)) av = '_' + av; if (ctx.ids[av]) continue; ctx.ids[av] = 1; }
        if (an === 'href') { if (/^\s*(javascript|data|vbscript):/i.test(av)) continue; }
        if (an === 'dir' && !/^(ltr|rtl|auto)$/i.test(av)) continue;
        if (an === 'class') av = av.replace(/[^\w\- ]/g, '');
        if ((an === 'width' || an === 'height' || an === 'colspan' || an === 'rowspan' || an === 'span' || an === 'start' || an === 'value') && !/^\d+$/.test(av)) continue;
        if (an === 'type' && tag === 'ol' && !/^(1|a|A|i|I)$/.test(av)) continue;
        if (an === 'reversed' || an === 'open') av = an;
        if (an === 'scope' && !/^(row|col|rowgroup|colgroup)$/.test(av)) continue;
        el.setAttribute(an, clean(av));
      }
      if (tag === 'a' && !el.hasAttribute('href') && !el.hasAttribute('id')) { sanitize(c, ctx, out, doc); continue; }
      sanitize(c, ctx, el, doc); out.appendChild(el);
    }
  }

  function chapterTitle(sec, n, rtl) {
    var h = sec.querySelector('h1,h2,h3'); var t = h ? textOf(h) : '';
    return t || ((rtl ? 'الفصل ' : 'Chapter ') + n);
  }
  function splitChapters(p) {
    var body = p.doc.body, secs = [].slice.call(body.querySelectorAll(':scope > section.epub-ch, :scope > main > section.epub-ch'));
    if (!secs.length) secs = [].slice.call(body.querySelectorAll('section.epub-ch')).filter(function (s) { return !s.parentNode.closest('section.epub-ch'); });
    var head = body.querySelector('.bk-title');
    if (secs.length) { var its = []; secs.forEach(function (s) { var lv = ['h1', 'h2'].filter(function (t) { return [].filter.call(s.children, function (k) { return k.localName.toLowerCase() === t; }).length > 1; })[0]; if (!lv) { its.push({ node: s, title: chapterTitle(s, its.length + 1, p.rtl), id: s.getAttribute('id') || '' }); return; }
        var cur = null; [].slice.call(s.childNodes).forEach(function (k) { if (k.nodeType === 1 && k.localName.toLowerCase() === lv) { cur = p.doc.createElement('section'); its.push({ node: cur, title: textOf(k) || ((p.rtl ? 'الفصل ' : 'Chapter ') + (its.length + 1)), id: its.length === 0 || !its.some(function (x) { return x.id === s.getAttribute('id'); }) ? (s.getAttribute('id') || '') : '' }); } if (!cur) { cur = p.doc.createElement('section'); its.push({ node: cur, title: chapterTitle(s, its.length + 1, p.rtl), id: s.getAttribute('id') || '' }); } cur.appendChild(k.cloneNode(true)); }); });
      return { head: head, items: its }; }
    // no chapter sections: split at top-level h1/h2 when there are several, otherwise one chapter
    var kids = [].slice.call(body.children).filter(function (k) { return k !== head && !/^(script|style)$/i.test(k.localName); });
    var hs = kids.filter(function (k) { return /^h[12]$/i.test(k.localName); });
    var lvl = hs.some(function (k) { return /^h1$/i.test(k.localName); }) && hs.filter(function (k) { return /^h1$/i.test(k.localName); }).length > 1 ? 'h1' : (hs.length > 1 ? 'h2' : '');
    var items = [], cur = null;
    kids.forEach(function (k) {
      if (lvl && k.localName.toLowerCase() === lvl) { cur = p.doc.createElement('section'); items.push({ node: cur, title: textOf(k) || ((p.rtl ? 'الفصل ' : 'Chapter ') + (items.length + 1)), id: '' }); }
      if (!cur) { cur = p.doc.createElement('section'); items.push({ node: cur, title: p.title, id: '' }); }
      cur.appendChild(k.cloneNode(true));
    });
    if (!items.length) { var s = p.doc.createElement('section'); items.push({ node: s, title: p.title, id: '' }); }
    return { head: head, items: items };
  }

  function xhtmlDoc(title, lang, rtl, cssHref, build, nav) {
    var d = document.implementation.createDocument(XHTML, 'html', null), html = d.documentElement;
    html.setAttributeNS(XMLNS, 'xml:lang', lang); html.setAttribute('lang', lang);
    if (nav) html.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:epub', EPUBNS);
    var head = d.createElementNS(XHTML, 'head'), t = d.createElementNS(XHTML, 'title'), mc = d.createElementNS(XHTML, 'meta'), lk = d.createElementNS(XHTML, 'link');
    t.appendChild(d.createTextNode(clean(title) || ' ')); mc.setAttribute('charset', 'utf-8');
    lk.setAttribute('rel', 'stylesheet'); lk.setAttribute('type', 'text/css'); lk.setAttribute('href', cssHref);
    head.appendChild(mc); head.appendChild(t); head.appendChild(lk); html.appendChild(head);
    var body = d.createElementNS(XHTML, 'body'); body.setAttribute('dir', rtl ? 'rtl' : 'ltr'); html.appendChild(body);
    build(body, d); return d;
  }
  function serialize(d) { return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n' + clean(new XMLSerializer().serializeToString(d)); }

  // ---------------------------------------------------------------- EPUB
  function build(html, opts) {
    opts = opts || {};
    var JS = opts.JSZip || root.JSZip; if (!JS) return Promise.reject(new Error('JSZip missing'));
    var p = parseProjection(html), ctx = new Ctx(opts), nScripts = p.doc.querySelectorAll('script').length, sp = splitChapters(p), lang = opts.lang || p.lang, rtl = opts.rtl != null ? !!opts.rtl : p.rtl;
    var title = clean(opts.title || p.title), author = clean(opts.author != null ? opts.author : p.author);
    var chapters = [], idFile = {}, work = document.implementation.createHTMLDocument('');
    sp.items.forEach(function (it, i) {
      var file = 'text/ch' + (i + 1 < 10 ? '00' : i + 1 < 100 ? '0' : '') + (i + 1) + '.xhtml';
      var holder = work.createElement('div');
      if (i === 0 && sp.head) sanitize(wrapOne(sp.head), ctx, holder, work);
      sanitize(wrapOne(it.node), ctx, holder, work);
      chapters.push({ file: file, title: it.title, holder: holder });
      [].forEach.call(holder.querySelectorAll('[id]'), function (e) { idFile[e.getAttribute('id')] = file; });
      if (it.id && !idFile[it.id]) idFile[it.id] = file;
    });
    function wrapOne(n) { var w = work.createElement('div'); w.appendChild(n.cloneNode(true)); return w; }
    ctx.report.chapters = chapters.length; if (nScripts) { ctx.report.removed.scripts += nScripts; ctx.report.interactive = true; }
    // internal links: #id -> file#id (or removed if the target does not exist)
    chapters.forEach(function (c) {
      [].forEach.call(c.holder.querySelectorAll('a[href]'), function (a) {
        var h = a.getAttribute('href');
        if (h.charAt(0) === '#') { var id = h.slice(1).replace(/[^\w.\-\u00C0-\uFFFF]/g, '_'), f = idFile[id]; if (!f) { a.removeAttribute('href'); return; } a.setAttribute('href', (f === c.file ? '' : f.replace(/^text\//, '')) + '#' + id); }
        else if (!/^(https?:|mailto:)/i.test(h)) a.removeAttribute('href');
      });
    });
    var cover = null;
    var coverP = opts.cover ? Promise.resolve(opts.cover).then(function (cv) { return cv && cv.arrayBuffer ? cv.arrayBuffer().then(function (ab) { return new Uint8Array(ab); }) : (cv && cv.bytes) || cv; }).then(function (u) { if (!u || !u.length) return; var m = sniffMime(u); if (MIMEX[m] && m !== 'image/svg+xml') cover = { name: 'images/cover.' + MIMEX[m], mime: m, bytes: u }; }).catch(function () {}) : Promise.resolve();
    return coverP.then(function () {
      var key = title + '\n' + author + '\n' + lang + '\n' + chapters.map(function (c) { return c.title + c.holder.textContent.length; }).join('|');
      return digest(opts.id || key);
    }).then(function (dg) {
      var uid = opts.identifier || 'urn:uuid:' + uuidFrom(dg);
      var z = new JS(), put = z.file.bind(z); z.file = function (n, d, o) { return put(n, d, Object.assign({ createFolders: false }, o || {})); }; z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
      z.file('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
      z.file('OEBPS/style/book.css', CSS);
      var manifest = [], spine = [], toc = [], mid = 0;
      manifest.push('<item id="css" href="style/book.css" media-type="text/css"/>');
      if (cover) {
        z.file('OEBPS/' + cover.name, cover.bytes); manifest.push('<item id="cover-img" href="' + cover.name + '" media-type="' + cover.mime + '" properties="cover-image"/>');
        var cd = xhtmlDoc(title, lang, rtl, 'style/book.css', function (b, d) { var f = d.createElementNS(XHTML, 'figure'), im = d.createElementNS(XHTML, 'img'); im.setAttribute('src', cover.name); im.setAttribute('alt', title); f.appendChild(im); b.appendChild(f); });
        z.file('OEBPS/cover.xhtml', serialize(cd)); manifest.push('<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'); spine.push('<itemref idref="cover"/>');
      }
      ctx.images.forEach(function (im) { z.file('OEBPS/' + im.name, im.bytes); manifest.push('<item id="im' + (++mid) + '" href="' + im.name + '" media-type="' + im.mime + '"/>'); });
      chapters.forEach(function (c, i) {
        var d = xhtmlDoc(c.title, lang, rtl, '../style/book.css', function (b, dd) { [].forEach.call(c.holder.childNodes, function (n) { b.appendChild(dd.importNode(n, true)); }); if (!b.firstChild) { var pp = dd.createElementNS(XHTML, 'p'); pp.appendChild(dd.createTextNode(' ')); b.appendChild(pp); } });
        z.file('OEBPS/' + c.file, serialize(d)); manifest.push('<item id="c' + (i + 1) + '" href="' + c.file + '" media-type="application/xhtml+xml"/>'); spine.push('<itemref idref="c' + (i + 1) + '"/>');
        toc.push('<li><a href="' + c.file + '">' + xe(c.title) + '</a></li>');
      });
      var firstFile = chapters[0].file;
      var navXml = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="' + XHTML + '" xmlns:epub="' + EPUBNS + '" lang="' + xe(lang) + '" xml:lang="' + xe(lang) + '"><head><meta charset="utf-8"/><title>' + xe(title) + '</title><link rel="stylesheet" type="text/css" href="style/book.css"/></head><body dir="' + (rtl ? 'rtl' : 'ltr') + '"><nav epub:type="toc" id="toc" role="doc-toc"><h1>' + xe(rtl ? 'المحتويات' : 'Contents') + '</h1><ol>' + toc.join('') + '</ol></nav><nav epub:type="landmarks" id="landmarks" hidden="hidden"><h2>' + xe(rtl ? 'معالم' : 'Landmarks') + '</h2><ol>' + (cover ? '<li><a epub:type="cover" href="cover.xhtml">' + xe(rtl ? 'الغلاف' : 'Cover') + '</a></li>' : '') + '<li><a epub:type="bodymatter" href="' + firstFile + '">' + xe(rtl ? 'بداية الكتاب' : 'Start of book') + '</a></li></ol></nav></body></html>';
      z.file('OEBPS/nav.xhtml', navXml); manifest.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
      var mod = (opts.modified || new Date().toISOString()).replace(/\.\d+Z$/, 'Z');
      var opf = '<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bid" xml:lang="' + xe(lang) + '"' + (rtl ? ' dir="rtl"' : '') + '><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bid">' + xe(uid) + '</dc:identifier><dc:title>' + xe(title) + '</dc:title><dc:language>' + xe(lang) + '</dc:language>' + (author ? '<dc:creator>' + xe(author) + '</dc:creator>' : '') + '<meta property="dcterms:modified">' + mod + '</meta>' + (cover ? '<meta name="cover" content="cover-img"/>' : '') + '</metadata><manifest>' + manifest.join('') + '</manifest><spine' + (rtl ? ' page-progression-direction="rtl"' : '') + '>' + spine.join('') + '</spine></package>';
      z.file('OEBPS/content.opf', opf);
      return z.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE', compressionOptions: { level: 6 }, platform: 'UNIX' }).then(function (blob) {
        return { blob: blob, report: ctx.report, identifier: uid, title: title, author: author, lang: lang, rtl: rtl };
      });
    });
  }

  // ---------------------------------------------------------------- standalone HTML (no app paths, no scripts)
  function toHtml(html, opts) {
    opts = opts || {}; var p = parseProjection(html), d = p.doc, rep = { removed: {}, externalImages: 0 };
    [].forEach.call(d.querySelectorAll('script,iframe,object,embed,form,link[rel=preload],base,meta[http-equiv]'), function (e) { var k = e.localName; rep.removed[k] = (rep.removed[k] || 0) + 1; e.remove(); });
    [].forEach.call(d.querySelectorAll('.bk-nav,.bk-go'), function (e) { e.remove(); });
    [].forEach.call(d.querySelectorAll('*'), function (e) { [].slice.call(e.attributes).forEach(function (a) { if (/^on/i.test(a.name)) e.removeAttribute(a.name); else if ((a.name === 'href' || a.name === 'src') && /^\s*javascript:/i.test(a.value)) e.removeAttribute(a.name); }); });
    var missing = 0; [].forEach.call(d.querySelectorAll('img'), function (im) { var s = im.getAttribute('src') || ''; if (!/^data:/i.test(s)) { if (/^https?:/i.test(s)) rep.externalImages++; else if (s) missing++; } });
    if (!d.querySelector('meta[charset]')) { var m = d.createElement('meta'); m.setAttribute('charset', 'utf-8'); d.head.insertBefore(m, d.head.firstChild); }
    var out = '<!DOCTYPE html>\n' + d.documentElement.outerHTML, bytes = new TextEncoder().encode(out);
    var limit = opts.inlineLimit || 48e6;
    if (bytes.length <= limit) return Promise.resolve({ kind: 'html', blob: new Blob([bytes], { type: 'text/html' }), missingImages: missing, report: rep, title: p.title });
    // too big to keep inline: ZIP with index.html + images/
    var JS = opts.JSZip || root.JSZip, n = 0, files = [];
    [].forEach.call(d.querySelectorAll('img'), function (im) { var du = dataUrl(im.getAttribute('src') || ''); if (!du) return; var mm = sniffMime(du.bytes) || du.mime; if (!MIMEX[mm]) return; var nm = 'images/img' + (++n) + '.' + MIMEX[mm]; files.push([nm, du.bytes]); im.setAttribute('src', nm); });
    var z = new JS(); z.file('index.html', '<!DOCTYPE html>\n' + d.documentElement.outerHTML); files.forEach(function (f) { z.file(f[0], f[1]); });
    return z.generateAsync({ type: 'blob', compression: 'DEFLATE' }).then(function (blob) { return { kind: 'zip', blob: blob, missingImages: missing, report: rep, title: p.title }; });
  }

  // ---------------------------------------------------------------- package checks (used before accepting a file)
  function verify(blob, opts) {
    var JS = (opts && opts.JSZip) || root.JSZip;
    return JS.loadAsync(blob).then(function (z) {
      var names = Object.keys(z.files), errs = [];
      if (names[0] !== 'mimetype') errs.push('mimetype is not the first entry');
      var mt = z.file('mimetype'); if (!mt) errs.push('no mimetype');
      names.forEach(function (n) { if (/(^|\/)\.\.(\/|$)|^\/|\\/.test(n)) errs.push('unsafe path ' + n); });
      return Promise.all([mt ? mt.async('string') : '', z.file('META-INF/container.xml') ? z.file('META-INF/container.xml').async('string') : '', z.file('OEBPS/content.opf') ? z.file('OEBPS/content.opf').async('string') : '']).then(function (r) {
        if (r[0] !== 'application/epub+zip') errs.push('bad mimetype');
        if (!/full-path="OEBPS\/content\.opf"/.test(r[1])) errs.push('bad container.xml');
        var opf = r[2]; if (!opf) errs.push('no OPF'); else {
          var hrefs = []; opf.replace(/<item [^>]*href="([^"]+)"/g, function (a, h) { hrefs.push(h); return a; });
          hrefs.forEach(function (h) { if (!z.file('OEBPS/' + h)) errs.push('manifest item missing: ' + h); });
          if (!/properties="nav"/.test(opf)) errs.push('no navigation document');
          if (!/<itemref /.test(opf)) errs.push('empty spine');
        }
        return { ok: !errs.length, errors: errs, entries: names.length };
      });
    });
  }

  return { build: build, toHtml: toHtml, verify: verify, parseProjection: parseProjection };
});
