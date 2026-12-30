/* PDF page geometry: turns pdf.js text items into ordered lines, columns and paragraphs. Used by the HTML converter and by the PDF translation overlay. */
(function () {
  var isArabic = function (t) { t = String(t || '').slice(0, 4000); var a = (t.match(/[؀-ۿ]/g) || []).length, l = (t.match(/[A-Za-z]/g) || []).length; return a > l; };
  var median = function (a) { if (!a.length) return 0; a = a.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; };

  // One page → text segments (a line, or one column's part of a line) with geometry and a column mark.
  function makeSeg(its, y, arabic, col) {
    var maxGap = col === 'W' ? 3 : 1e9;   // inside a column the column edge already bounds the line (justified lines have wide word gaps)
    its = its.slice().sort(function (a, b) { return arabic ? b.x - a.x : a.x - b.x; });
    var out = [], cur = null;
    its.forEach(function (it) {
      if (cur && !/\S/.test(it.s)) { cur.txt += it.s; return; }   // blank items must not hide the real gap between cells
      var gap = cur ? (arabic ? cur.x0 - (it.x + it.w) : it.x - cur.x1) : 0, fs = Math.max(it.fs, cur ? cur.fs : 0);
      if (!cur || gap > fs * maxGap) { cur = { y: y, x0: it.x, x1: it.x + it.w, fs: it.fs, txt: it.s, rtl: arabic, chars: it.s.length, col: col }; out.push(cur); }
      else {
        var needSpace = gap > fs * 0.12 && !/\s$/.test(cur.txt) && !/^\s/.test(it.s);
        if (gap > fs * 1.2 && /\S/.test(it.s)) (cur.cuts = cur.cuts || []).push({ at: cur.txt.length + (needSpace ? 1 : 0), x: arabic ? it.x + it.w : it.x });   // wide gap: possible table cell boundary
        cur.txt += (needSpace ? ' ' : '') + it.s; cur.x0 = Math.min(cur.x0, it.x); cur.x1 = Math.max(cur.x1, it.x + it.w); cur.fs = Math.max(cur.fs, it.fs); cur.chars += it.s.length;
      }
    });
    return out;
  }
  // Vowel marks / shadda that a PDF draws as their own tiny text items (above or below the letter) are put back into the word they belong to.
  // Left alone they sort into the wrong place (their own x, their own y) and show up as a stray mark after a space ("إن ّه").
  var MARKONLY = /^[\u064B-\u0652\u0670]+$/, LETTER = /[\u0621-\u064A\u0671]/;
  function attachMarks(its) {
    var marks = [], base = [];
    its.forEach(function (it) { (MARKONLY.test(it.s) ? marks : base).push(it); });
    if (!marks.length) return its;
    var kept = [];
    marks.forEach(function (m) {
      var cx = m.x + m.w / 2, best = null, bd = 1e9;
      base.forEach(function (b) {
        if (!LETTER.test(b.s) || Math.abs(b.y - m.y) > b.fs * 1.2) return;
        var d = cx < b.x ? b.x - cx : (cx > b.x + b.w ? cx - (b.x + b.w) : 0); if (d < bd) { bd = d; best = b; }
      });
      if (!best || bd > best.fs * 0.6) { kept.push(m); return; }
      var ch = Array.from(best.s), pos = []; ch.forEach(function (c, i) { if (LETTER.test(c)) pos.push(i); });
      var n = pos.length, k = 0, kd = 1e9;
      // letters run right to left: the i-th letter of the word sits at x = right edge - (i + 0.5) * width / n
      for (var i = 0; i < n; i++) { var xi = best.x + best.w - (i + 0.5) * best.w / n, dd = Math.abs(xi - cx); if (dd < kd) { kd = dd; k = i; } }
      var at = pos[k] + 1; while (at < ch.length && !LETTER.test(ch[at]) && /[\u064B-\u0652\u0670]/.test(ch[at])) at++;
      ch.splice(at, 0, m.s); best.s = ch.join('');
    });
    return base.concat(kept);
  }
  function prep(items) {
    var its = [];
    items.forEach(function (it) {
      if (typeof it.str !== 'string' || !it.str.length) return;
      var t = it.transform, fs = Math.hypot(t[0], t[1]) || it.height || 10; if (!isFinite(fs) || fs < 1) fs = it.height || 10;
      if (Math.abs(t[1]) > Math.abs(t[0]) * 0.5) return;   // rotated text (side stamps)
      its.push({ s: it.str.normalize('NFKC'), x: t[4], y: t[5], w: it.width || 0, fs: fs });   // NFKC turns Arabic presentation forms back into normal letters
    });
    its = attachMarks(its);
    its.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var rows = [];
    its.forEach(function (it) {
      var ln = null;
      for (var i = rows.length - 1; i >= 0 && i >= rows.length - 6; i--) { if (Math.abs(rows[i].y - it.y) <= Math.max(1.5, Math.min(rows[i].fs, it.fs) * 0.45)) { ln = rows[i]; break; } }
      if (!ln) { ln = { y: it.y, items: [], fs: 0 }; rows.push(ln); }
      ln.items.push(it); ln.fs = Math.max(ln.fs, it.fs);
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    return rows;
  }
  function pageLinesV1(items, vw, vh) {
    var rows = prep(items);
    // find a column gutter: x position where many consecutive rows have text on both sides and nothing crossing
    var cls = function (row, cx) {
      if (row.y > vh * 0.9 || row.y < vh * 0.1) return 'X';   // running header / footer rows are never columns
      var l = 0, r = 0, le = -1e9, rs = 1e9;
      for (var i = 0; i < row.items.length; i++) { var it = row.items[i]; if (!/\S/.test(it.s)) continue; if (it.x + it.w <= cx + 1) { l++; le = Math.max(le, it.x + it.w); } else if (it.x >= cx - 1) { r++; rs = Math.min(rs, it.x); } else return 'X'; }
      if (l && r) return rs - le >= Math.max(14, row.fs * 1.4) ? 'S' : 'X';   // a real gutter, not a stretched word space
      return l ? 'L' : 'R';
    };
    var bestCx = 0, bestRegions = [], bestN = 0;
    if (rows.length >= 10) for (var cx = Math.floor(vw * 0.3); cx <= vw * 0.7; cx += 3) {
      var regions = [], start = -1, lastS = -1, n = 0, sCount = 0;
      var close = function () { if (start >= 0 && sCount >= 3) { regions.push([start, lastS]); n += sCount; } start = -1; lastS = -1; sCount = 0; };
      for (var i = 0; i < rows.length; i++) {
        var c = cls(rows[i], cx);
        if (c === 'X') close();
        else if (c === 'S') { if (start < 0) start = i; lastS = i; sCount++; }
        else if (start < 0) { /* one-sided row before a region: ignore */ }
      }
      close();
      if (n > bestN) { bestN = n; bestCx = cx; bestRegions = regions; }
    }
    var segs = [], inRegion = function (i) { for (var k = 0; k < bestRegions.length; k++) if (i >= bestRegions[k][0] && i <= bestRegions[k][1]) return true; return false; };
    rows.forEach(function (row, i) {
      var arabic = isArabic(row.items.map(function (x) { return x.s; }).join(''));
      if (bestN >= 3 && inRegion(i) && !(row.y > vh * 0.9 || row.y < vh * 0.1)) {
        var L = row.items.filter(function (it) { return it.x + it.w <= bestCx + 1; }), R = row.items.filter(function (it) { return it.x + it.w > bestCx + 1; });
        if (L.length) segs.push.apply(segs, makeSeg(L, row.y, arabic, 'L'));
        if (R.length) segs.push.apply(segs, makeSeg(R, row.y, arabic, 'R'));
      } else segs.push.apply(segs, makeSeg(row.items, row.y, arabic, 'W'));
    });
    segs.forEach(function (s) { s.rawTxt = s.txt; s.txt = s.txt.replace(/\s+/g, ' ').trim(); });
    return segs.filter(function (s) { return s.txt; });
  }


  // Phase 3.3: N-column pages. Gutters come from an x-projection profile of the body rows; rows that cross a gutter stay full width ('W').
  function pageLinesN(items, vw, vh) {
    var rows = prep(items), BIN = 2, nb = Math.max(1, Math.ceil(vw / BIN));
    var edge = function (row) { return row.y > vh * 0.9 || row.y < vh * 0.1; };
    var body = rows.filter(function (r) { return !edge(r); }), gut = [];
    if (body.length >= 10) {
      var cov = new Array(nb).fill(0), fsl = [], lo = nb, hi = 0;
      body.forEach(function (row) {
        var mark = new Uint8Array(nb); fsl.push(row.fs);
        row.items.forEach(function (it) { if (!/\S/.test(it.s)) return; var a = Math.max(0, Math.floor(it.x / BIN)), b = Math.min(nb - 1, Math.floor((it.x + it.w) / BIN)); for (var i = a; i <= b; i++) mark[i] = 1; });
        for (var i = 0; i < nb; i++) { cov[i] += mark[i]; if (mark[i]) { if (i < lo) lo = i; if (i > hi) hi = i; } }
      });
      var fs0 = median(fsl) || 10, minW = Math.max(12, fs0 * 1.2), thr = Math.max(1, Math.floor(body.length * 0.12)), run = -1;
      for (var i = lo; i <= hi + 1; i++) {
        var empty = i <= hi && cov[i] <= thr;
        if (empty && run < 0) run = i;
        if (!empty && run >= 0) { if ((i - run) * BIN >= minW && run > lo) gut.push({ x0: run * BIN, x1: i * BIN }); run = -1; }
      }
      if (gut.length > 5) gut = [];   // a profile that fragmented this much is not columns
    }
    var colOf = function (it) { var c = it.x + it.w / 2, n = 0; for (var k = 0; k < gut.length; k++) if (c > (gut[k].x0 + gut[k].x1) / 2) n++; return n; };
    var crosses = function (it) { for (var k = 0; k < gut.length; k++) if (it.x < gut[k].x1 - 1 && it.x + it.w > gut[k].x0 + 1) return true; return false; };
    var kind = function (row) {
      if (!gut.length || edge(row)) return 'X';
      var seen = {}, n = 0;
      for (var i = 0; i < row.items.length; i++) { var it = row.items[i]; if (!/\S/.test(it.s)) continue; if (crosses(it)) return 'X'; var c = colOf(it); if (!seen[c]) { seen[c] = 1; n++; } }
      return n >= 2 ? 'S' : 'O';
    };
    var regions = [], start = -1, lastS = -1, sCount = 0, bodyN = body.length;
    var close = function () { if (start >= 0 && sCount >= 3 && sCount >= bodyN * 0.2) regions.push([start, lastS]); start = -1; lastS = -1; sCount = 0; };
    rows.forEach(function (row, i) { var k = kind(row); if (k === 'X') close(); else if (k === 'S') { if (start < 0) start = i; lastS = i; sCount++; } });
    close();
    var inRegion = function (i) { for (var k = 0; k < regions.length; k++) if (i >= regions[k][0] && i <= regions[k][1]) return true; return false; };
    var segs = [];
    rows.forEach(function (row, i) {
      var arabic = isArabic(row.items.map(function (x) { return x.s; }).join(''));
      if (inRegion(i) && kind(row) !== 'X') {
        var by = {}; row.items.forEach(function (it) { var c = colOf(it); (by[c] = by[c] || []).push(it); });
        Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).forEach(function (c) { segs.push.apply(segs, makeSeg(by[c], row.y, arabic, 'C' + c)); });
      } else segs.push.apply(segs, makeSeg(row.items, row.y, arabic, 'W'));
    });
    segs.forEach(function (s) { s.rawTxt = s.txt; s.txt = s.txt.replace(/\s+/g, ' ').trim(); });
    return segs.filter(function (s) { return s.txt; });
  }
  function pageLines(items, vw, vh) {
    var off = false; try { off = localStorage.getItem('li-doc-pdf') === 'js' || (window.__liDocOff && window.__liDocOff.pdf); } catch (e) {}
    return off ? pageLinesV1(items, vw, vh) : pageLinesN(items, vw, vh);
  }

  // Reading order from the column marks: wide stretches read straight down; two-column stretches read left column, then right (reverse for Arabic).
  function readingOrder(segs, vw) {
    var byY = function (a, b) { return b.y - a.y; }, all = segs.slice().sort(byY);
    if (!all.some(function (s) { return s.col !== 'W'; })) return { cols: [all], twoCol: false };
    var rtl = isArabic(all.slice(0, 40).map(function (s) { return s.txt; }).join(' ')), cols = [], run = null;
    var ci = function (c) { return c === 'L' ? 0 : c === 'R' ? 1 : +String(c).slice(1); };   // 'L'/'R' (old layout) or 'C<n>'
    var flush = function () {
      if (!run) return;
      if (run.t === 'W') cols.push(run.W);
      else { var ks = Object.keys(run.N).map(Number).sort(function (x, y) { return rtl ? y - x : x - y; }); ks.forEach(function (k) { if (run.N[k].length) cols.push(run.N[k]); }); }
      run = null;
    };
    all.forEach(function (s) {
      var t = s.col === 'W' ? 'W' : 'N';
      if (!run || run.t !== t) { flush(); run = { t: t, W: [], N: {} }; }
      if (t === 'W') run.W.push(s); else (run.N[ci(s.col)] = run.N[ci(s.col)] || []).push(s);
    });
    flush();
    return { cols: cols, twoCol: true };
  }



  // Consecutive lines that split into the same number of aligned segments (>=2) are table rows.
  function cellsOf(s) {
    // txt was whitespace-normalised after the cuts were taken, so locate cuts on the raw text length ratio only when no normalisation changed it
    var out = [], cuts = s.cuts || [], prev = 0, startX = s.rtl ? s.x1 : s.x0, raw = s.rawTxt || s.txt;
    cuts.forEach(function (c) { out.push({ t: raw.slice(prev, c.at).replace(/\s+/g, ' ').trim(), x: startX }); prev = c.at; startX = c.x; });
    out.push({ t: raw.slice(prev).replace(/\s+/g, ' ').trim(), x: startX });
    return out.filter(function (c) { return c.t; });
  }
  function tableRuns(col) {
    var groups = [];
    col.forEach(function (s, k) { var g = groups.length && Math.abs(groups[groups.length - 1].y - s.y) < 0.6 ? groups[groups.length - 1] : null; if (!g) { g = { y: s.y, ix: [], segs: [], cells: [] }; groups.push(g); } g.ix.push(k); g.segs.push(s); g.cells = g.cells.concat(cellsOf(s)); });
    var res = {}, i = 0;
    var aligned = function (a, b) { if (a.cells.length !== b.cells.length) return false; var tol = Math.max(8, a.segs[0].fs * 1.5); for (var m = 0; m < a.cells.length; m++) if (Math.abs(a.cells[m].x - b.cells[m].x) > tol) return false; return true; };
    while (i < groups.length) {
      var g = groups[i];
      if (g.cells.length < 2) { i++; continue; }
      var j = i + 1;
      while (j < groups.length && aligned(groups[j - 1], groups[j]) && groups[j - 1].y - groups[j].y < groups[j].segs[0].fs * 3.2) j++;
      if (j - i >= 2) {
        var segs = [], rows = [];
        for (var q = i; q < j; q++) { rows.push(groups[q].cells.map(function (x) { return x.t; })); segs = segs.concat(groups[q].segs); }
        var first = true;
        for (var q2 = i; q2 < j; q2++) groups[q2].ix.forEach(function (k) { if (first) { res[k] = { rows: rows, segs: segs }; first = false; } else res[k] = 'skip'; });
      }
      i = j;
    }
    return res;
  }

  // Group one page's ordered segments into paragraphs / headings / list items with their boxes (top-left origin).
  function paragraphs(segs, pw, ph, body, pitch) {
    var out = [], ord = readingOrder(segs, pw);
    ord.cols.forEach(function (col, ci) {
      var tblAt = col.every(function (s) { return s.col === 'W'; }) ? tableRuns(col) : {};
      var left = col.reduce(function (m, s) { return Math.min(m, s.x0); }, 1e9), right = col.reduce(function (m, s) { return Math.max(m, s.x1); }, 0), prev = null, cur = null;
      var rtl = isArabic(col.slice(0, 30).map(function (s) { return s.txt; }).join(' '));
      var box = function (it, s) { var tp = ph - (s.y + s.fs * 0.82), bt = ph - (s.y - s.fs * 0.25); it.l = Math.min(it.l == null ? 1e9 : it.l, s.x0); it.r = Math.max(it.r == null ? 0 : it.r, s.x1); it.t = Math.min(it.t == null ? 1e9 : it.t, tp); it.b = Math.max(it.b == null ? -1e9 : it.b, bt); it.fs = Math.max(it.fs || 0, s.fs); it.rtl = rtl; };
      col.forEach(function (s, k) {
        var tb = tblAt[k];
        if (tb === 'skip') return;
        if (tb) { cur = { head: false, tbl: tb.rows, txt: tb.rows.map(function (r) { return r.join(' '); }).join(' ') }; tb.rows.forEach(function () {}); tb.segs.forEach(function (x) { box(cur, x); }); out.push(cur); prev = null; cur = null; return; }
        var big = s.fs / body, isHead = (big >= 1.22 && s.txt.length < 140) || (big >= 1.12 && s.txt.length < 70 && !/[.,،;:]$/.test(s.txt));
        var bullet = /^([•●▪◦‣·\-–—*]|\(?\d{1,2}[.)]|[a-z][.)])\s+\S/.test(s.txt) && s.txt.length > 3;
        var lineH = prev ? prev.y - s.y : 0, gap = prev ? lineH > Math.max(pitch * 1.42, s.fs * 1.25) : false;
        var indent = rtl ? (right - s.x1) > s.fs * 0.9 : (s.x0 - left) > s.fs * 0.9;
        var prevShort = prev && (rtl ? (prev.x0 - left) : (right - prev.x1)) > (right - left) * 0.25 && /[.!?؟:”"»)]$/.test(prev.txt);
        var sizeShift = prev && Math.abs(prev.fs - s.fs) > 1.2;
        if (isHead) {
          var lvl = big >= 1.7 ? 1 : big >= 1.35 ? 2 : 3;
          if (cur && cur.head && cur.lvl === lvl && Math.abs(cur.lastY - s.y) < s.fs * 1.9) { cur.txt += ' ' + s.txt; cur.lastY = s.y; box(cur, s); }
          else { cur = { head: true, lvl: lvl, txt: s.txt, lastY: s.y }; box(cur, s); out.push(cur); }
        } else if (!cur || cur.head || gap || indent || bullet || prevShort || sizeShift) {
          cur = { head: false, li: bullet, txt: s.txt, cont: k === 0 && !bullet && !indent }; box(cur, s); out.push(cur);
        } else {
          var t = cur.txt; cur.txt = /[A-Za-z]-$/.test(t) && /^[a-z]/.test(s.txt) ? t.slice(0, -1) + s.txt : t + ' ' + s.txt; box(cur, s);
        }
        prev = s;
      });
    });
    return out;
  }
  function bodyStats(pageSegs) {
    var sizes = {}; pageSegs.forEach(function (p) { p.segs.forEach(function (s) { var k = Math.round(s.fs * 2) / 2; sizes[k] = (sizes[k] || 0) + s.chars; }); });
    var body = 12, bc = 0; Object.keys(sizes).forEach(function (k) { if (sizes[k] > bc) { bc = sizes[k]; body = +k; } });
    var deltas = []; pageSegs.forEach(function (p) { var o = readingOrder(p.segs, p.w); o.cols.forEach(function (c) { for (var i = 1; i < c.length; i++) { var d = c[i - 1].y - c[i].y; if (d > 0 && d < body * 2.6 && Math.abs(c[i].fs - body) < 1.5 && Math.abs(c[i - 1].fs - body) < 1.5) deltas.push(d); } }); });
    return { body: body, pitch: Math.max(median(deltas) || body * 1.3, body * 1.05) };
  }
  // For the translated overlay on the original PDF: paragraphs of one page with their boxes.
  function pageBlocks(rawItems, w, h) {
    var segs = pageLines(rawItems, w, h).filter(function (s) { var edge = s.y > h * 0.93 || s.y < h * 0.05; return !(edge && /^[\-–—\s]*(\d{1,4}|[ivxlc]{1,6})[\-–—\s]*$/i.test(s.txt)); });
    var st = bodyStats([{ segs: segs, w: w }]);
    return paragraphs(segs, w, h, st.body, st.pitch).filter(function (b) { return /\p{L}{2}/u.test(b.txt); });
  }

  // ---- Phase 3: the same geometry runs in the shared Rust core (li-layout) when it is available; the JS above is the rollback and the browser fallback.
  var jsOnly = false;
  function core() {
    try {
      if (jsOnly || localStorage.getItem('li-doc-pdf') === 'js' || (window.__liDocOff && window.__liDocOff.pdf)) return null;
      var c = window.LiCore || (window.parent && window.parent.LiCore);
      return c && c.available && c.available() && c.doc ? c : null;
    } catch (e) { return null; }
  }
  function call(req) { var c = core(); return c.doc(req).then(function (r) { if (!r || r.ok !== true) throw new Error('doc-core'); return r; }); }
  function norm(items) {   // PDF.js items → plain numbers for the core (NFKC turns Arabic presentation forms back into letters; rotated stamps are not text lines)
    var out = [];
    items.forEach(function (it) {
      if (typeof it.str !== 'string' || !it.str.length) return;
      var t = it.transform, fs = Math.hypot(t[0], t[1]) || it.height || 10; if (!isFinite(fs) || fs < 1) fs = it.height || 10;
      if (Math.abs(t[1]) > Math.abs(t[0]) * 0.5) return;
      out.push({ s: it.str.normalize('NFKC'), x: t[4], y: t[5], w: it.width || 0, fs: fs });
    });
    return out;
  }
  function native() { return !!core(); }
  function linesAsync(items, w, h) {
    if (!core()) return Promise.resolve(pageLines(items, w, h));
    return call({ op: 'pdf_lines', pages: [{ w: w, h: h, items: norm(items) }] }).then(function (r) { return r.pages[0].segs; });
  }
  function statsAsync(pages) {   // pages: [{segs}] from linesAsync of the same mode
    if (!core()) return Promise.resolve(bodyStats(pages));
    return call({ op: 'pdf_stats', pages: pages.map(function (p) { return { segs: p.segs }; }) }).then(function (r) { return { body: r.body, pitch: r.pitch }; });
  }
  // picture boxes → reading order (same rule as li-layout::pdf::place_figures)
  function placeFigs(paras, figs, w) {
    figs.map(function (f, i) { return { f: f, i: i }; }).sort(function (a, b) { return a.f.t - b.f.t; }).forEach(function (o) {
      var f = o.f, wide = (f.r - f.l) >= w * 0.6, at = -1;
      for (var k = 0; k < paras.length; k++) { var p = paras[k]; if (p.fig != null) continue; var ov = Math.max(0, Math.min(p.r, f.r) - Math.max(p.l, f.l)); if (p.t >= f.t - 2 && (wide || ov >= 0.4 * Math.max(1, Math.min(p.r - p.l, f.r - f.l)))) { at = k; break; } }
      paras.splice(at < 0 ? paras.length : at, 0, { fig: o.i, head: false, li: false, cont: false, txt: '', l: f.l, r: f.r, t: f.t, b: f.b, fs: 0, rtl: false });
    });
    return paras;
  }
  function parasAsync(pages, st) {   // pages: [{w,h,segs}] → array (per page) of paragraph lists
    if (!core()) return Promise.resolve(pages.map(function (p) { return placeFigs(paragraphs(p.segs, p.w, p.h, st.body, st.pitch), p.figs || [], p.w); }));
    return call({ op: 'pdf_paras', body: st.body, pitch: st.pitch, pages: pages.map(function (p) { return { w: p.w, h: p.h, segs: p.segs, figs: p.figs || [] }; }) }).then(function (r) { return r.pages.map(function (p) { return p.paras; }); });
  }
  function blocksAsync(items, w, h) {
    if (!core()) return Promise.resolve(pageBlocks(items, w, h));
    return call({ op: 'pdf_blocks', w: w, h: h, items: norm(items) }).then(function (r) { return r.blocks; });
  }
  window.__PDFGEO = { native: native, forceJs: function (v) { jsOnly = !!v; }, linesAsync: linesAsync, statsAsync: statsAsync, parasAsync: parasAsync, blocksAsync: blocksAsync, pageLines: pageLines, readingOrder: readingOrder, paragraphs: paragraphs, bodyStats: bodyStats, pageBlocks: pageBlocks, median: median };
})();
