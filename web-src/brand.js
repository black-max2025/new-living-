/* Living Ideas / G.A. signature. One geometry, three renderers:
   LiBrand.svg(px)            inline SVG with metallic gradients (UI: splash, sidebar, home, about, studios)
   LiBrand.ops(cx,cy,px,pal)  flat path ops (solid colours) used by Quote Studio canvas export and Cover Studio scene/SVG
   LiBrand.lockup(px)         emblem + "LIVING IDEAS" / "G.A." as HTML
   Never inserted into book text. Plain vector paths: no images, no fonts needed. */
(function () {
  var A = 'M52 75L66 29L80 75M57.5 61H74.5', G = 'M54 40A20 20 0 1 0 56 61L56 53L42 53', RING = 'M3 50a47 47 0 1 0 94 0a47 47 0 1 0 -94 0';
  var DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
    '<linearGradient id="gaO" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb066"/><stop offset=".45" stop-color="#ee7f26"/><stop offset="1" stop-color="#a94205"/></linearGradient>' +
    '<linearGradient id="gaS" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#b9bec6"/><stop offset="1" stop-color="#8d939c"/></linearGradient>' +
    '<radialGradient id="gaP" cx=".35" cy=".25" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ece9e3"/></radialGradient></defs></svg>';
  function svg(px, o) {
    o = o || {}; var fill = o.flat ? '#f6f3ee' : 'url(#gaP)';
    return '<svg class="gaem" viewBox="0 0 100 100" width="' + px + '" height="' + px + '" role="img" aria-label="Living Ideas G.A." focusable="false">' +
      '<circle cx="50" cy="50" r="48" fill="' + fill + '" stroke="url(#gaS)" stroke-width="3"/><circle cx="50" cy="50" r="42.5" fill="none" stroke="#c9a66b" stroke-opacity=".55" stroke-width=".8"/>' +
      '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="' + A + '" stroke="#5c3a1c" stroke-opacity=".28" stroke-width="7" transform="translate(1.2 1.8)"/><path d="' + A + '" stroke="url(#gaS)" stroke-width="6.4"/>' +
      '<path d="' + A + '" stroke="#fff" stroke-opacity=".65" stroke-width="1.2" transform="translate(-1.4 -1.6)"/>' +
      '<path d="' + G + '" stroke="#5c2503" stroke-opacity=".35" stroke-width="7.6" transform="translate(1.3 1.9)"/><path d="' + G + '" stroke="url(#gaO)" stroke-width="7"/>' +
      '<path d="' + G + '" stroke="#ffe2c2" stroke-opacity=".8" stroke-width="1.3" transform="translate(-1.5 -1.7)"/></g></svg>';
  }
  function lockup(px, o) { o = o || {}; return '<span class="galock' + (o.row ? ' row' : '') + '">' + svg(px) + '<span class="gat"><b>LIVING IDEAS</b><i>G.A.</i></span></span>'; }
  // flat ops for canvas / scene. Same path data, scaled into (cx,cy) with size px.
  function scale(d, k, ox, oy) { var n = 0; return d.replace(/-?\d+(\.\d+)?/g, function (v) { var i = n++, c = parseFloat(v); return String(+(i % 2 === 0 ? ox + c * k : oy + c * k).toFixed(2)); }); }
  function arcFix(d, k, ox, oy) { // path data with arc flags: scale only the coordinates, keep radii/flags consistent
    return d.replace(/([MLHVAZmlhvaz])([^MLHVAZmlhvaz]*)/g, function (m, c, rest) {
      var v = (rest.match(/-?\d+(\.\d+)?/g) || []).map(parseFloat), o = c;
      if (c === 'M' || c === 'L') o += [ox + v[0] * k, oy + v[1] * k].map(r2).join(' ');
      else if (c === 'H') o += r2(ox + v[0] * k); else if (c === 'V') o += r2(oy + v[0] * k);
      else if (c === 'A') o += [v[0] * k, v[1] * k, v[2], v[3], v[4], ox + v[5] * k, oy + v[6] * k].map(r2).join(' ');
      else if (c === 'a') o += [v[0] * k, v[1] * k, v[2], v[3], v[4], v[5] * k, v[6] * k].map(r2).join(' ');
      else o += v.map(r2).join(' ');
      return o;
    });
  }
  function r2(n) { return String(+n.toFixed(2)); }
  function ops(cx, cy, px, pal) {
    pal = pal || {}; var k = px / 100, ox = cx - px / 2, oy = cy - px / 2, d = function (p, dx, dy) { return arcFix(p, k, ox + (dx || 0) * k, oy + (dy || 0) * k); };
    var o = pal.orange || '#d9701b', hi = pal.hi || '#ffd9b3', sil = pal.silver || '#a7adb6', ring = pal.ring || sil;
    return [
      { d: d(RING), s: ring, sw: 3 * k, o: pal.ringO == null ? .9 : pal.ringO },
      { d: d(A, 1.2, 1.8), s: '#3a2412', sw: 7 * k, o: .22 }, { d: d(A), s: sil, sw: 6.4 * k, o: 1 }, { d: d(A, -1.4, -1.6), s: '#ffffff', sw: 1.2 * k, o: .6 },
      { d: d(G, 1.3, 1.9), s: '#3a1a05', sw: 7.6 * k, o: .28 }, { d: d(G), s: o, sw: 7 * k, o: 1 }, { d: d(G, -1.5, -1.7), s: hi, sw: 1.3 * k, o: .8 }
    ];
  }
  function paint(x, list, alpha) { x.save(); x.lineJoin = 'round'; x.lineCap = 'round'; x.setLineDash([]); list.forEach(function (q) { x.globalAlpha = (alpha == null ? 1 : alpha) * (q.o == null ? 1 : q.o); x.strokeStyle = q.s; x.lineWidth = q.sw; x.stroke(new Path2D(q.d)); }); x.restore(); }
  function mount() { fill(); if (document.getElementById('gaDefs')) return; var d = document.createElement('div'); d.id = 'gaDefs'; d.setAttribute('aria-hidden', 'true'); d.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'; d.innerHTML = DEFS; (document.body || document.documentElement).insertBefore(d, (document.body || document.documentElement).firstChild); }
  function fill(r) { [].forEach.call((r || document).querySelectorAll('[data-ga]'), function (e) { if (e.dataset.done) return; e.dataset.done = 1; var px = +e.dataset.ga || 40; e.innerHTML = lockup(px, { row: !!e.dataset.row }); }); }
  window.LiBrand = { fill: fill, svg: svg, lockup: lockup, ops: ops, paint: paint, mount: mount, PATHS: { A: A, G: G, RING: RING } };
})();

if (document.body) window.LiBrand.mount(); else document.addEventListener('DOMContentLoaded', function () { window.LiBrand.mount(); });
