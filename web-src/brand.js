/* Living Ideas / G.A. signature. One geometry, three renderers:
   LiBrand.svg(px)            inline SVG with metallic gradients (UI: splash, sidebar, home, about, studios)
   LiBrand.ops(cx,cy,px,pal)  flat path ops (solid colours) used by Quote Studio canvas export and Cover Studio scene/SVG
   LiBrand.sig(px,label)      small signature for About (discreet developer attribution)
   Never inserted into book text. Plain vector paths: no images, no fonts needed. */
(function () {
  var A = 'M58 68L72 32L86 68M62.5 57H81.5', G = 'M44.7 39.7A18 18 0 1 0 48 52L35 52';
  var DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
    '<linearGradient id="gaO" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb066"/><stop offset=".45" stop-color="#ee7f26"/><stop offset="1" stop-color="#a94205"/></linearGradient>' +
    '<linearGradient id="gaS" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9ced6"/><stop offset=".5" stop-color="#8f96a1"/><stop offset="1" stop-color="#626a76"/></linearGradient>' +
    '<radialGradient id="gaP" cx=".35" cy=".25" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ece9e3"/></radialGradient></defs></svg>';
  function svg(px) {
    return '<svg class="gaem" viewBox="8 24 86 52" width="' + Math.round(px * 1.65) + '" height="' + px + '" role="img" aria-label="G.A." focusable="false">' +
      '<g fill="none" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="' + A + '" stroke="url(#gaS)" stroke-width="5.6"/><path d="' + G + '" stroke="url(#gaO)" stroke-width="5.6"/>' +
      '<path d="' + G + '" stroke="#ffe3c6" stroke-opacity=".55" stroke-width="1" transform="translate(-.9 -1)"/><path d="' + A + '" stroke="#fff" stroke-opacity=".5" stroke-width="1" transform="translate(-.9 -1)"/></g></svg>';
  }
  // discreet developer signature (About only): small monogram + line of text
  function sig(px, label) { return '<span class="gasig">' + svg(px) + '<small>' + label + '</small></span>'; }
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
    pal = pal || {}; var k = px / 100, ox = cx - px * .515, oy = cy - px / 2, d = function (p, dx, dy) { return arcFix(p, k, ox + (dx || 0) * k, oy + (dy || 0) * k); };
    var o = pal.orange || '#d9701b', hi = pal.hi || '#ffd9b3', sil = pal.silver || '#a7adb6', ring = pal.ring || sil;
    return [
      { d: d(A, .9, 1.4), s: '#3a2412', sw: 5.8 * k, o: .2 }, { d: d(A), s: pal.silver || '#7d848f', sw: 5.6 * k, o: 1 },
      { d: d(G, .9, 1.4), s: '#3a1a05', sw: 5.8 * k, o: .24 }, { d: d(G), s: o, sw: 5.6 * k, o: 1 }, { d: d(G, -.9, -1), s: hi, sw: 1 * k, o: .6 }
    ];
  }
  function paint(x, list, alpha) { x.save(); x.lineJoin = 'round'; x.lineCap = 'round'; x.setLineDash([]); list.forEach(function (q) { x.globalAlpha = (alpha == null ? 1 : alpha) * (q.o == null ? 1 : q.o); x.strokeStyle = q.s; x.lineWidth = q.sw; x.stroke(new Path2D(q.d)); }); x.restore(); }
  function mount() { fill(); if (document.getElementById('gaDefs')) return; var d = document.createElement('div'); d.id = 'gaDefs'; d.setAttribute('aria-hidden', 'true'); d.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'; d.innerHTML = DEFS; (document.body || document.documentElement).insertBefore(d, (document.body || document.documentElement).firstChild); }
  function fill() {}
  function fill_unused(r) { [].forEach.call((r || document).querySelectorAll('[data-ga]'), function (e) { if (e.dataset.done) return; e.dataset.done = 1; var px = +e.dataset.ga || 40; e.innerHTML = lockup(px, { row: !!e.dataset.row }); }); }
  window.LiBrand = { fill: fill, sig: sig, svg: svg, ops: ops, paint: paint, mount: mount, PATHS: { A: A, G: G } };
})();

if (document.body) window.LiBrand.mount(); else document.addEventListener('DOMContentLoaded', function () { window.LiBrand.mount(); });
