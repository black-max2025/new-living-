/* Neural voice glue shared by the book reader (dock.js), the PDF reader and the audio export:
   one place that knows which packs are installed, which voice the user chose for each language (kept globally, per language),
   and keeps loaded engines in memory so starting to read again does not load the models again. */
(function (root) {
  'use strict';
  var NT = root.NT = root.NT || {}, KEY = 'li-nv2', G = NT.glue = {};
  G.NAME = { 'kitten-en': 'Kitten TTS', 'kitten-fr': 'Kitten TTS', 'kitten-es': 'Kitten TTS', 'kitten-it': 'Kitten TTS', 'voca-ar': 'Pico-Voca', 'arbo-id': 'ArboTTS Nano', 'arbo-en': 'ArboTTS Nano', 'arbo-omar': 'ArboTTS', 'arbo-nina': 'ArboTTS' };
  G.DEFAULT = { ar: '1' }; // 'am6' had the lowest speech-recognition error on the test sentence; one sentence is weak evidence, the user's own choice always wins
  function ls() { try { return root.localStorage; } catch (e) { return null; } }
  G.prefs = function () { try { return JSON.parse(ls().getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  G.getSel = function (lang) { return (G.prefs().sel || {})[lang] || ''; };
  G.setSel = function (lang, val) { var p = G.prefs(); p.sel = p.sel || {}; p.sel[lang] = val; try { ls().setItem(KEY, JSON.stringify(p)); } catch (e) {} };
  G.installed = {};
  G.refresh = function () { var ids = Object.keys(NT.packDefs()); return Promise.all(ids.map(function (id) { return NT.packs.installed(id).then(function (ok) { G.installed[id] = ok; }); })).then(function () { return G.installed; }); };
  // every voice the user can pick for a language: the voices of all installed packs for that language
  G.options = function (lang) {
    var out = []; (NT.langPacks[lang] || []).forEach(function (pk) {
      if (!G.installed[pk]) return; var vl = NT.makeEngine(pk).voiceList(), only = vl.length === 1;
      vl.forEach(function (v, i) { out.push({ val: pk + '|' + v.id, pack: pk, voice: v.id, name: v.n, g: v.g, st: v.st, idx: i + 1, engine: G.NAME[pk], single: only }); });
    });
    return out;
  };
  G.pick = function (lang) {
    var o = G.options(lang); if (!o.length) return null; var s = G.getSel(lang), hit = o.filter(function (x) { return x.val === s; })[0];
    if (!hit && G.DEFAULT[lang]) hit = o.filter(function (x) { return x.voice === G.DEFAULT[lang] && x.pack === (NT.langPacks[lang] || [])[0]; })[0];
    return hit || o[0];
  };
  // loaded engines stay in memory (one per pack)
  var engines = {};
  G.engine = function (pack) {
    if (!engines[pack]) { var e = NT.makeEngine(pack); engines[pack] = e.load().then(function () { return e; }, function (x) { delete engines[pack]; throw x; }); }
    return engines[pack];
  };
  G.release = function (pack) { delete engines[pack]; };
  // -> { eng, pack, voice, opt } or rejects with {code:'nolang'|'nopack'|...}
  G.prepare = function (lang) {
    if (!NT.simd()) return Promise.reject({ code: 'nosimd' });
    return G.refresh().then(function () {
      if (!(NT.langPacks[lang] || []).length) throw { code: 'nolang' };
      var o = G.pick(lang); if (!o) throw { code: 'nopack' };
      return G.engine(o.pack).then(function (eng) { return { eng: eng, pack: o.pack, voice: o.voice, opt: o }; });
    });
  };
  // load the models and run one tiny sentence once, so the first real sentence does not pay for runtime start-up
  var SAMPLE = { en: 'Hello.', fr: 'Bonjour.', es: 'Hola.', it: 'Ciao.', id: 'Halo.', ar: 'مرحبا.' }, warmed = {};
  G.warm = function (lang) {
    G.prepare(lang).then(function (x) { var k = x.pack + '|' + x.voice; if (warmed[k]) return; warmed[k] = 1; return x.eng.synth(SAMPLE[lang] || SAMPLE.en, { voice: x.voice, speed: 1, first: true }); }).catch(function () {});
  };
  G.label = function (o, T) { var g = o.g === 'f' ? T('أنثى', 'Female') : o.g === 'm' ? T('ذكر', 'Male') : ''; var nm = o.st ? T('الصوت', 'Voice') + ' ' + o.idx : o.name; return nm + (g ? ' — ' + g : '') + ' · ' + o.engine; };
})(typeof window !== 'undefined' ? window : globalThis);
