/* English: CMUdict-in-misaki-alphabet lexicon (g2p/cmu_misaki_us.json, Apache-2.0) + the 0.75M-parameter character BART (g2p_bart_en_us, Apache-2.0) for unknown words.
   The BART is evaluated here in plain JavaScript from its safetensors file (greedy decoding). */
(function (root) {
  var NT = root.NT = root.NT || {}; var G = NT.g2p = NT.g2p || {}; G.langs = G.langs || {};
  var DICT = null, BART = null, memo = {};
  var GCH = "____AIOWYbdfhijklmnpstuvwz'-.BCDEFGHJKLMNPQRSTUVXZacegoqrxy";
  var PCH = "____AIOWYbdfhijklmnpstuvwzæðŋɑɔəɛɜɡɪɹɾʃʊʌʒʔʤʧˈˌθᵊᵻ";
  var LETTERS = { a: 'ˈA', b: 'bˈi', c: 'sˈi', d: 'dˈi', e: 'ˈi', f: 'ˈɛf', g: 'ʤˈi', h: 'ˈAʧ', i: 'ˈI', j: 'ʤˈA', k: 'kˈA', l: 'ˈɛl', m: 'ˈɛm', n: 'ˈɛn', o: 'ˈO', p: 'pˈi', q: 'kjˈu', r: 'ˈɑɹ', s: 'ˈɛs', t: 'tˈi', u: 'jˈu', v: 'vˈi', w: 'dˈʌbᵊljˌu', x: 'ˈɛks', y: 'wˈI', z: 'zˈi' };
  function matmul(x, T, W, b, I, O) { // x: T x I ; W: O x I (row per output) ; returns T x O
    var y = new Float32Array(T * O);
    for (var t = 0; t < T; t++) { var xo = t * I; for (var o = 0; o < O; o++) { var s = b ? b[o] : 0, wo = o * I; for (var i = 0; i < I; i++) s += x[xo + i] * W[wo + i]; y[t * O + o] = s; } }
    return y;
  }
  function ln(x, T, D, g, b) { var y = new Float32Array(T * D); for (var t = 0; t < T; t++) { var m = 0, v = 0, i; for (i = 0; i < D; i++) m += x[t * D + i]; m /= D; for (i = 0; i < D; i++) { var d = x[t * D + i] - m; v += d * d; } v = 1 / Math.sqrt(v / D + 1e-5); for (i = 0; i < D; i++) y[t * D + i] = (x[t * D + i] - m) * v * g[i] + b[i]; } return y; }
  function gelu(v) { return 0.5 * v * (1 + erf(v / Math.SQRT2)); }
  function erf(x) { var s = x < 0 ? -1 : 1; x = Math.abs(x); var t = 1 / (1 + 0.3275911 * x); return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); }
  function attn(q, Tq, k, Tk, v, D, mask) { // single head; q,k,v already projected (q scaled)
    var out = new Float32Array(Tq * D), sc = new Float32Array(Tk);
    for (var i = 0; i < Tq; i++) { var mx = -1e30, j, d; for (j = 0; j < Tk; j++) { if (mask && j > i) { sc[j] = -1e30; continue; } var s = 0; for (d = 0; d < D; d++) s += q[i * D + d] * k[j * D + d]; sc[j] = s; if (s > mx) mx = s; }
      var z = 0; for (j = 0; j < Tk; j++) { sc[j] = sc[j] <= -1e29 ? 0 : Math.exp(sc[j] - mx); z += sc[j]; }
      for (j = 0; j < Tk; j++) { var w = sc[j] / z; if (w) for (d = 0; d < D; d++) out[i * D + d] += w * v[j * D + d]; } }
    return out;
  }
  function parseST(buf) {
    var dv = new DataView(buf), hl = Number(dv.getBigUint64(0, true)), hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))), base = 8 + hl, T = {};
    Object.keys(hdr).forEach(function (k) { if (k === '__metadata__') return; var o = hdr[k].data_offsets; T[k] = { shape: hdr[k].shape, data: new Float32Array(buf.slice(base + o[0], base + o[1])) }; });
    return T;
  }
  function loadBart(buf) {
    var T = parseST(buf), D = 128;
    function g(n) { var t = T[n]; if (!t) throw new Error('BART tensor missing: ' + n); return t.data; }
    function gs(n, alt) { return T[n] ? T[n].data : g(alt); }
    var emb = gs('model.shared.weight', 'model.encoder.embed_tokens.weight');
    var L = {
      ep: g('model.encoder.embed_positions.weight'), dp: g('model.decoder.embed_positions.weight'),
      elg: g('model.encoder.layernorm_embedding.weight'), elb: g('model.encoder.layernorm_embedding.bias'),
      dlg: g('model.decoder.layernorm_embedding.weight'), dlb: g('model.decoder.layernorm_embedding.bias'), flb: g('final_logits_bias')
    };
    function lin(pfx) { return { w: g(pfx + '.weight'), b: g(pfx + '.bias') }; }
    function ap(pfx) { return { q: lin(pfx + '.q_proj'), k: lin(pfx + '.k_proj'), v: lin(pfx + '.v_proj'), o: lin(pfx + '.out_proj') }; }
    function nm(pfx) { return { g: g(pfx + '.weight'), b: g(pfx + '.bias') }; }
    var e = 'model.encoder.layers.0.', d = 'model.decoder.layers.0.';
    var E = { sa: ap(e + 'self_attn'), san: nm(e + 'self_attn_layer_norm'), fc1: lin(e + 'fc1'), fc2: lin(e + 'fc2'), fn: nm(e + 'final_layer_norm') };
    var Dc = { sa: ap(d + 'self_attn'), san: nm(d + 'self_attn_layer_norm'), ca: ap(d + 'encoder_attn'), can: nm(d + 'encoder_attn_layer_norm'), fc1: lin(d + 'fc1'), fc2: lin(d + 'fc2'), fn: nm(d + 'final_layer_norm') };
    var FF = E.fc1.b.length, V = L.flb.length, sc = 1 / Math.sqrt(D);
    function emb_(ids, pos) { var T_ = ids.length, x = new Float32Array(T_ * D); for (var t = 0; t < T_; t++) for (var i = 0; i < D; i++) x[t * D + i] = emb[ids[t] * D + i] + pos[(t + 2) * D + i]; return x; }
    function add(a, b) { var y = new Float32Array(a.length); for (var i = 0; i < a.length; i++) y[i] = a[i] + b[i]; return y; }
    function mha(P, xq, Tq, xkv, Tk, mask) { var q = matmul(xq, Tq, P.q.w, P.q.b, D, D), k = matmul(xkv, Tk, P.k.w, P.k.b, D, D), v = matmul(xkv, Tk, P.v.w, P.v.b, D, D); for (var i = 0; i < q.length; i++) q[i] *= sc; return matmul(attn(q, Tq, k, Tk, v, D, mask), Tq, P.o.w, P.o.b, D, D); }
    function ffn(P, x, T_) { var h = matmul(x, T_, P.fc1.w, P.fc1.b, D, FF); for (var i = 0; i < h.length; i++) h[i] = gelu(h[i]); return matmul(h, T_, P.fc2.w, P.fc2.b, FF, D); }
    return { run: function (chars) {
      var ids = [1], i; for (i = 0; i < chars.length; i++) { var gi = GCH.indexOf(chars[i]); if (gi > 3) ids.push(gi); } ids.push(2);
      var Te = ids.length, x = ln(emb_(ids, L.ep), Te, D, L.elg, L.elb);
      x = ln(add(x, mha(E.sa, x, Te, x, Te, false)), Te, D, E.san.g, E.san.b); x = ln(add(x, ffn(E, x, Te)), Te, D, E.fn.g, E.fn.b);
      var dec = [1], out = '';
      for (var step = 0; step < 63; step++) {
        var Td = dec.length, y = ln(emb_(dec, L.dp), Td, D, L.dlg, L.dlb);
        y = ln(add(y, mha(Dc.sa, y, Td, y, Td, true)), Td, D, Dc.san.g, Dc.san.b);
        y = ln(add(y, mha(Dc.ca, y, Td, x, Te, false)), Td, D, Dc.can.g, Dc.can.b);
        y = ln(add(y, ffn(Dc, y, Td)), Td, D, Dc.fn.g, Dc.fn.b);
        var best = -1, bv = -1e30, last = (Td - 1) * D;
        for (var v = 0; v < V; v++) { if (v === 0) continue; var s = L.flb[v], eo = v * D; for (i = 0; i < D; i++) s += y[last + i] * emb[eo + i]; if (s > bv) { bv = s; best = v; } }
        if (best === 2) break; dec.push(best); if (best > 3) out += PCH[best] || '';
      }
      return out.replace(/ɾ/g, 'T').replace(/ʔ/g, 't');
    } };
  }
  function bart(word) { if (!BART) return ''; if (memo[word] !== undefined) return memo[word]; var w = word.normalize('NFKD').replace(/[̀-ͯ]/g, ''), out = ''; for (var i = 0; i < w.length; i += 62) out += BART.run(w.slice(i, i + 62).split('').filter(function (c) { return GCH.indexOf(c) > 3; }).join('')); return (memo[word] = out); }
  function look(w) {
    if (DICT[w]) return DICT[w];
    if (/'s$/.test(w) && DICT[w.slice(0, -2)]) { var st = DICT[w.slice(0, -2)], l = st[st.length - 1]; return st + ('ptkfθ'.indexOf(l) >= 0 ? 's' : 'szʃʒʧʤ'.indexOf(l) >= 0 ? 'ᵻz' : 'z'); }
    if (/s$/.test(w) && w.length > 3 && DICT[w.slice(0, -1)]) { var s2 = DICT[w.slice(0, -1)], l2 = s2[s2.length - 1]; return s2 + ('ptkfθ'.indexOf(l2) >= 0 ? 's' : 'szʃʒʧʤ'.indexOf(l2) >= 0 ? 'ᵻz' : 'z'); }
    return null;
  }
  var ABBR = { 'mr': 'mister', 'mrs': 'missus', 'ms': 'miss', 'dr': 'doctor', 'st': 'saint', 'vs': 'versus', 'etc': 'et cetera', 'prof': 'professor', 'no': 'no' };
  G.langs.en = {
    ready: function () { return !!DICT; },
    load: function (dict, bartBuf) { DICT = dict; if (bartBuf) BART = loadBart(bartBuf); },
    word: function (w, ctx, raw) {
      if (!DICT) throw new Error('English lexicon not loaded');
      w = w.replace(/[^a-z'À-ɏ-]/g, '').replace(/^'+|'+$/g, ''); if (!w) return '';
      if (raw && /^[A-Z]{2,5}$/.test(raw.replace(/[^A-Za-z]/g, '')) && !DICT[w]) return w.split('').map(function (c) { return LETTERS[c] || ''; }).join(' ');
      if (ABBR[w] && raw && /^[A-Z][a-z]*\.?$/.test(raw)) w = ABBR[w].split(' ').length > 1 ? ABBR[w] : ABBR[w];
      if (w.indexOf(' ') >= 0) return w.split(' ').map(function (x) { return G.langs.en.word(x, ctx); }).join(' ');
      var d = look(w); if (d) return d; var n = w.normalize('NFKD').replace(/[̀-ͯ]/g, ''); d = look(n); if (d) return d;
      return bart(n) || n.split('').map(function (c) { return LETTERS[c] || ''; }).join('');
    }, _bart: function (w) { return bart(w); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
