/* Living Ideas — neural engines. Each engine: load() then synth(text, opt) -> Promise<{ pcm, sr, words, timing }>.
   words = [{ s, e, t0, t1 }] (source offsets in `text`, seconds in this audio) only when the model's own duration output provides it
   (Kitten Pico, Pico-Voca); timing: 'phoneme' or 'sentence'. ArboTTS Nano and Piper-style Omar/Nina give no durations: sentence timing only. */
(function (root) {
  var NT = root.NT = root.NT || {}; NT.engines = {};
  var G = function () { return NT.g2p; };
  function i64(a) { var b = new BigInt64Array(a.length); for (var i = 0; i < a.length; i++) b[i] = BigInt(a[i]); return b; }
  function T(type, data, dims) { return new root.ort.Tensor(type, data, dims); }
  function txt(buf) { return new TextDecoder().decode(buf); }
  function fade(w) { var f = Math.min(120, w.length >> 3); for (var i = 0; i < f; i++) { var k = i / f; w[i] *= k; w[w.length - 1 - i] *= k; } return w; }

  // ---------------- Kitten TTS 2 Pico (INT4) ----------------
  NT.engines.kitten = function (lang) {
    var st = { lang: lang, sr: 24000 };
    st.load = function () {
      var pk = 'kitten/';
      return NT.ort().then(function () {
        return Promise.all([NT.packs.get(pk + 'kitten_tts_2_pico_' + lang + '_int4.onnx'), NT.packs.get(pk + 'voices_' + lang + '.npz'), NT.packs.get(pk + 'vocab.json')]);
      }).then(function (r) {
        st.vocab = JSON.parse(txt(r[2]));
        return Promise.all([NT.session(r[0]), NT.util.parseNpz(r[1]), lang === 'en' ? Promise.all([NT.packs.get(pk + 'g2p/cmu_misaki_us.json'), NT.packs.get(pk + 'g2p/g2p_bart_en_us/model.safetensors')]).then(function (g) { G().langs.en.load(JSON.parse(txt(g[0])), g[1]); }) : null]);
      }).then(function (r) { st.session = r[0]; st.voices = r[1]; return st; });
    };
    st.voiceList = function () { return NT.voices[lang]; };
    st.synth = function (text, opt) {
      opt = opt || {}; var voice = st.voices[opt.voice] ? opt.voice : NT.voices[lang][0].id, g = G().run(lang, text), ph = g.ph, ids = [0], map = [], i;
      for (i = 0; i < ph.length; i++) { var id = st.vocab[ph[i]]; if (id !== undefined) { map[i] = ids.length; ids.push(id); } else map[i] = -1; }
      if (ids.length < 2) return Promise.resolve({ pcm: new Float32Array(0), sr: st.sr, words: [], timing: 'phoneme', empty: true });
      ids.push(10); ids.push(0);
      var pack = st.voices[voice], row = Math.min(ids.length - 1, pack.length / 256 - 1), style = pack.slice(row * 256, row * 256 + 256);
      return st.session.run({ input_ids: T('int64', i64(ids), [1, ids.length]), style: T('float32', style, [1, 256]), speed: T('float32', new Float32Array([opt.speed || 1]), [1]) }).then(function (o) {
        var w = new Float32Array(o.waveform.data), dur = Array.prototype.map.call(o.durations.data, Number), total = dur.reduce(function (a, b) { return a + b; }, 0);
        var spf = Math.max(1, Math.round(w.length / Math.max(total, 1))), lead = opt.first ? 0 : Math.max(0, dur[0] - 1) * spf, trail = Math.max(0, dur[dur.length - 1] - 1) * spf;
        if (lead + trail + spf >= w.length) { lead = 0; trail = 0; }
        var cum = [0]; dur.forEach(function (d) { cum.push(cum[cum.length - 1] + d); });
        var len = w.length - lead - trail, words = g.words.map(function (x) {
          var f = -1, l = -1; for (var k = x.a; k < x.b; k++) if (map[k] >= 0) { if (f < 0) f = map[k]; l = map[k]; }
          if (f < 0) return null; var t0 = Math.max(0, cum[f] * spf - lead), t1 = Math.min(len, cum[l + 1] * spf - lead);
          return { s: x.s, e: x.e, t0: t0 / st.sr, t1: Math.max(t1, t0 + 1) / st.sr };
        }).filter(Boolean);
        var pcm = fade(w.slice(lead, w.length - trail).map(function (v) { return Math.max(-1, Math.min(1, v)); }));
        return { pcm: pcm, sr: st.sr, words: words, timing: 'phoneme', ph: ph };
      });
    };
    return st;
  };

  // ---------------- Pico-Voca Arabic + CATT diacritizer ----------------
  var BW = { "'": 'ء', '|': 'آ', '>': 'أ', '&': 'ؤ', '<': 'إ', '}': 'ئ', A: 'ا', b: 'ب', p: 'ة', t: 'ت', v: 'ث', j: 'ج', H: 'ح', x: 'خ', d: 'د', '*': 'ذ', r: 'ر', z: 'ز', s: 'س', '$': 'ش', S: 'ص', D: 'ض', T: 'ط', Z: 'ظ', E: 'ع', g: 'غ', f: 'ف', q: 'ق', k: 'ك', l: 'ل', m: 'م', n: 'ن', h: 'ه', w: 'و', Y: 'ى', y: 'ي', F: 'ً', N: 'ٌ', K: 'ٍ', a: 'َ', u: 'ُ', i: 'ِ', '~': 'ّ', o: 'ْ', '{': 'ٱ' };
  var AR2BW = {}; Object.keys(BW).forEach(function (k) { AR2BW[BW[k]] = k; });
  var CLET = ['<PAD>', '<BOS>', '<EOS>', ' ', '$', '&', "'", '*', '<', '>', 'A', 'D', 'E', 'H', 'S', 'T', 'Y', 'Z', 'b', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'p', 'q', 'r', 's', 't', 'v', 'w', 'x', 'y', 'z', '|', '}', '<MASK>'];
  var CTAG = ['<PAD>', '<BOS>', '<EOS>', '<NT>', '<SD>', '<SDD>', '<SF>', '<SFF>', '<SK>', '<SKK>', 'F', 'K', 'N', 'a', 'i', 'o', 'u', '~'];
  var CTAGS = { '<SF>': '~a', '<SD>': '~u', '<SK>': '~i', '<SFF>': '~F', '<SDD>': '~N', '<SKK>': '~K' };
  var HARAKAT = /[ً-ْٰ]/g;
  function diaCount(s) { return (s.match(HARAKAT) || []).length; }
  NT.engines.voca = function () {
    var st = { lang: 'ar', sr: 24000 };
    st.load = function () {
      var pk = 'voca/';
      return NT.ort().then(function () { return Promise.all([NT.packs.get('voca/onnx/model.onnx'), NT.packs.get('voca/onnx/model.json'), NT.packs.get('catt/catt_eo.int8.onnx')]); }).then(function (r) {
        var meta = JSON.parse(txt(r[1])); st.sym = {}; meta.symbols.forEach(function (s, i) { st.sym[s] = i; }); st.hop = meta.hop || 256; st.sr = meta.sample_rate || 24000; st.maxTok = meta.max_tokens || 500;
        return Promise.all([NT.session(r[0]), NT.session(r[2])]);
      }).then(function (s) { st.session = s[0]; st.catt = s[1]; return st; });
    };
    st.voiceList = function () { return NT.voices.ar; };
    // CATT-EO: letters (Buckwalter ids) in, one of 18 tags per letter out
    st.diacritize = function (phrases) {
      var out = [];
      return phrases.reduce(function (p, ph) {
        return p.then(function () {
          if (!ph.trim()) { out.push(''); return; }
          // already (mostly) diacritized text is kept as written
          var letters = ph.replace(/[^ء-ي]/g, '').length; if (letters && diaCount(ph) / letters > 0.4) { out.push(ph); return; }
          var bw = Array.from(ph.replace(HARAKAT, '').replace(/ٱ/g, 'ا')).map(function (c) { return AR2BW[c] || c; });
          var ids = [1]; bw.forEach(function (c) { var k = CLET.indexOf(c); ids.push(k < 0 ? 3 : k); }); ids.push(2);
          var n = ids.length, mask = new Uint8Array(n * n).fill(1);
          return st.catt.run({ src: T('int64', i64(ids), [1, n]), src_mask: T('bool', mask, [1, 1, n, n]) }).then(function (o) {
            var lg = o.dec_decoder_output.data, res = '';
            for (var i = 1; i < n - 1; i++) {
              var best = 0, bv = -1e30; for (var k = 0; k < 18; k++) { var v = lg[i * 18 + k]; if (v > bv) { bv = v; best = k; } }
              var tag = CTAG[best], c = bw[i - 1]; res += c; if (CTAGS[tag]) res += CTAGS[tag]; else if (tag !== '<NT>' && best > 2) res += tag;
              if (best <= 2) { }
            }
            out.push(Array.from(res).map(function (c) { return BW[c] || c; }).join(''));
          });
        });
      }, Promise.resolve()).then(function () { return out; });
    };
    // Persian / presentation-form letters and marks that books contain are folded to the plain Arabic letters the model knows
    function arNorm(t) {
      return t.replace(/\uFDF2/g, 'الله').replace(/[\u0640\u0653-\u0655\u06D6-\u06ED\u200C-\u200F]/g, '').replace(/[\u06CC\u06D2\u06D3]/g, 'ي').replace(/[\u06A9\u06AA]/g, 'ك').replace(/\u06A4/g, 'ف').replace(/\u067E/g, 'ب').replace(/\u0686/g, 'ج').replace(/\u0698/g, 'ز').replace(/\u06AF/g, 'ك')
        .replace(/[\u06C0\u06C1\u06BE\u06D5]/g, 'ه').replace(/[\u06F0-\u06F9]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0x6F0 + 0x660); });
    }
    st.synth = function (text, opt) {
      opt = opt || {}; var N = G().N.ar, items = [], re = /\S+/g, m, srcWords = [];
      while ((m = re.exec(text))) {
        var tok = m[0], punct = '', k;
        for (k = tok.length - 1; k >= 0 && !/[\p{L}\p{N}]/u.test(tok[k]); k--) if (NT.ar.PAUSE.indexOf(tok[k]) >= 0) punct = tok[k];
        var core = arNorm(tok).replace(/[^ء-ْٰٱ٠-٩\d]/g, ''); if (!core) { if (punct && items.length) items[items.length - 1].punct = items[items.length - 1].punct || punct; continue; }
        var id = srcWords.length; srcWords.push({ s: m.index + tok.search(/[\p{L}\p{N}]/u), e: m.index + tok.length - (function () { var c = 0; for (var q = tok.length - 1; q >= 0 && !/[\p{L}\p{N}]/u.test(tok[q]); q--) c++; return c; })() });
        var parts = /[\d٠-٩]/.test(core) ? G().numWords('ar', core.replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x660); })).join(' ').split(' ') : [core];
        parts.forEach(function (p, pi) { items.push({ w: p, id: id, punct: pi === parts.length - 1 ? punct : '' }); });
      }
      if (!items.length) return Promise.resolve({ pcm: new Float32Array(0), sr: st.sr, words: [], timing: 'phoneme', empty: true });
      var phrases = [], cur = []; items.forEach(function (it) { cur.push(it); if (it.punct) { phrases.push({ items: cur, punct: it.punct }); cur = []; } }); if (cur.length) phrases.push({ items: cur, punct: '' });
      return st.diacritize(phrases.map(function (p) { return p.items.map(function (i) { return i.w; }).join(' '); })).then(function (dia) {
        var ph = phrases.map(function (p, i) { var ws = (dia[i] || '').split(' ').filter(Boolean); if (ws.length !== p.items.length) ws = p.items.map(function (x) { return x.w; }); return { words: ws.map(function (w, j) { return { w: w, id: p.items[j].id }; }), punct: p.punct }; });
        var r = NT.ar.phonemize(ph), ids = r.sym.map(function (s) { var v = st.sym[s]; return v === undefined ? st.sym['<unk>'] : v; });
        if (ids.length > st.maxTok) ids = ids.slice(0, st.maxTok - 1).concat([st.sym['<eos>']]);
        var n = ids.length, v = parseInt(opt.voice, 10); if (!(v >= 0 && v < 8)) v = 0;
        return st.session.run({ tokens: T('int64', i64(ids), [1, n]), stress: T('int64', i64(r.stress.slice(0, n)), [1, n]), voice: T('int64', i64([v]), [1]), speed: T('float32', new Float32Array([opt.speed || 1]), [1]), pitch_shift: T('float32', new Float32Array([0]), [1]), pitch_range: T('float32', new Float32Array([1]), [1]) }).then(function (o) {
          var w = new Float32Array(o.audio.data), dur = Array.prototype.map.call(o.durations.data, Number), cum = [0]; dur.forEach(function (d) { cum.push(cum[cum.length - 1] + d); });
          var spf = Math.max(1, Math.round(w.length / Math.max(cum[cum.length - 1], 1))), first = {}, last = {};
          for (var i = 0; i < n; i++) { var wi = r.word[i]; if (wi >= 0) { if (first[wi] === undefined) first[wi] = i; last[wi] = i; } }
          var words = []; Object.keys(first).forEach(function (k2) { var sw = srcWords[k2]; words.push({ s: sw.s, e: sw.e, t0: cum[first[k2]] * spf / st.sr, t1: Math.max(cum[last[k2] + 1] * spf, cum[first[k2]] * spf + 1) / st.sr }); });
          words.sort(function (a, b) { return a.s - b.s; });
          return { pcm: fade(w.map(function (x) { return Math.max(-1, Math.min(1, x)); })), sr: st.sr, words: words, timing: 'phoneme', ph: r.sym.join(' ') };
        });
      });
    };
    return st;
  };

  // ---------------- ArboTTS Nano (id, en) ----------------
  function misakiToEspeak(p) { return p.replace(/A/g, 'eɪ').replace(/I/g, 'aɪ').replace(/O/g, 'oʊ').replace(/W/g, 'aʊ').replace(/Y/g, 'ɔɪ').replace(/ʧ/g, 'tʃ').replace(/ʤ/g, 'dʒ').replace(/T/g, 'ɾ').replace(/ᵊ/g, 'ə').replace(/ᵻ/g, 'ɪ'); }
  function arboPh(lang, text) { var g = G().run(lang, text); return { ph: lang === 'en' ? misakiToEspeak(g.ph) : g.ph.replace(/ʧ/g, 'tʃ').replace(/ʤ/g, 'dʒ'), words: g.words }; }
  NT.engines.arbo = function (lang) {
    var st = { lang: lang, sr: 24000 };
    st.load = function () {
      return NT.ort().then(function () { return Promise.all([NT.packs.get('arbo/arbo_paradee_8m.onnx'), NT.packs.get('arbo/vocab.json')].concat(lang === 'en' ? [NT.packs.get('kitten/g2p/cmu_misaki_us.json'), NT.packs.get('kitten/g2p/g2p_bart_en_us/model.safetensors')] : [])); }).then(function (r) {
        st.vocab = JSON.parse(txt(r[1])); if (lang === 'en') G().langs.en.load(JSON.parse(txt(r[2])), r[3]); return NT.session(r[0]);
      }).then(function (s) { st.session = s; return st; });
    };
    st.voiceList = function () { return NT.voices[lang === 'id' ? 'id' : 'en'].slice(0, 0).concat([{ id: 'nano', n: 'Paradee', g: '?' }]); };
    st.synth = function (text, opt) {
      opt = opt || {}; var a = arboPh(lang, text), ids = [0], i; for (i = 0; i < a.ph.length; i++) { var id = st.vocab[a.ph[i]]; if (id !== undefined) ids.push(id); } ids.push(0);
      return st.session.run({ input_ids: T('int64', i64(ids), [1, ids.length]), speed: T('float32', new Float32Array([opt.speed || 1]), [1]) }).then(function (o) {
        return { pcm: fade(new Float32Array(o.waveform.data).map(function (x) { return Math.max(-1, Math.min(1, x)); })), sr: st.sr, words: null, timing: 'sentence', ph: a.ph };
      });
    };
    return st;
  };

  // ---------------- ArboTTS Omar / Nina (VITS, Piper input format; Indonesian) ----------------
  NT.engines.piper = function (pack) {
    var st = { lang: 'id', sr: 22050 }, v = pack.voice;
    st.load = function () {
      return NT.ort().then(function () { return Promise.all([NT.packs.get('arbo/arbotts_v2_' + v + '_int8.onnx'), NT.packs.get('arbo/arbotts_v2_' + v + '_int8.onnx.json')]); }).then(function (r) {
        st.cfg = JSON.parse(txt(r[1])); st.sr = st.cfg.audio.sample_rate; return NT.session(r[0]);
      }).then(function (s) { st.session = s; return st; });
    };
    st.voiceList = function () { return [{ id: v, n: v === 'omar' ? 'Omar' : 'Nina', g: v === 'omar' ? 'm' : 'f' }]; };
    st.synth = function (text, opt) {
      opt = opt || {}; var map = st.cfg.phoneme_id_map, inf = st.cfg.inference || {}, a = arboPh('id', text), ids = [].concat(map['^'] || [1]), i;
      for (i = 0; i < a.ph.length; i++) { var m = map[a.ph[i]]; if (m) { ids = ids.concat(m); ids = ids.concat(map['_'] || [0]); } }
      ids = ids.concat(map['$'] || [2]);
      var scales = new Float32Array([inf.noise_scale !== undefined ? inf.noise_scale : 0.667, (inf.length_scale !== undefined ? inf.length_scale : 1) / (opt.speed || 1), inf.noise_w !== undefined ? inf.noise_w : 0.8]);
      return st.session.run({ input: T('int64', i64(ids), [1, ids.length]), input_lengths: T('int64', i64([ids.length]), [1]), scales: T('float32', scales, [3]) }).then(function (o) {
        return { pcm: fade(new Float32Array(o.output.data).map(function (x) { return Math.max(-1, Math.min(1, x)); })), sr: st.sr, words: null, timing: 'sentence', ph: a.ph };
      });
    };
    return st;
  };
  NT.makeEngine = function (packId) { var d = NT.packDefs()[packId]; return d.engine === 'kitten' ? NT.engines.kitten(d.lang) : d.engine === 'voca' ? NT.engines.voca() : d.engine === 'arbo' ? NT.engines.arbo(d.lang) : NT.engines.piper(d); };
})(typeof window !== 'undefined' ? window : globalThis);
