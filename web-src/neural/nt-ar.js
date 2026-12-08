/* Arabic (Modern Standard Arabic) front end for Pico-Voca Arabic (oddadmix/pico-voca-arabic, Apache-2.0).
   JavaScript port of the model's published rule-based phonemizer (code/arabic_frontend.py, Apache-2.0): the same rules, written in JS.
   The diacritizer (CATT, Apache-2.0) runs in nt-engines.js; this file turns diacritized words into phones with a word index and stress. */
(function (root) {
  var NT = root.NT = root.NT || {}; var A = NT.ar = {};
  var FATHA = 'َ', DAMMA = 'ُ', KASRA = 'ِ', SUKUN = 'ْ', SHADDA = 'ّ', FATHATAN = 'ً', DAMMATAN = 'ٌ', KASRATAN = 'ٍ', DAGGER = 'ٰ';
  var MARKS = [FATHA, DAMMA, KASRA, SUKUN, SHADDA, FATHATAN, DAMMATAN, KASRATAN, DAGGER];
  var SHORT = {}; SHORT[FATHA] = 'a'; SHORT[DAMMA] = 'u'; SHORT[KASRA] = 'i';
  var TANWEEN = {}; TANWEEN[FATHATAN] = 'a'; TANWEEN[DAMMATAN] = 'u'; TANWEEN[KASRATAN] = 'i';
  var CONS = { 'ء': 'ʔ', 'أ': 'ʔ', 'إ': 'ʔ', 'ؤ': 'ʔ', 'ئ': 'ʔ', 'ب': 'b', 'ت': 't', 'ث': 'θ', 'ج': 'dʒ', 'ح': 'ħ', 'خ': 'x', 'د': 'd', 'ذ': 'ð', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'ʃ', 'ص': 'sˤ', 'ض': 'dˤ', 'ط': 'tˤ', 'ظ': 'ðˤ', 'ع': 'ʕ', 'غ': 'ɣ', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w', 'ي': 'j', 'ة': 't' };
  var SUN = 'تثدذرزسشصضطظلن', EMPHATIC = ['sˤ', 'dˤ', 'tˤ', 'ðˤ', 'q', 'lˤ'], BACKING = ['x', 'ɣ', 'r'];
  var VOWELS = ['a', 'i', 'u', 'aː', 'iː', 'uː', 'ɑ', 'ɑː'], LONG = ['aː', 'iː', 'uː', 'ɑː'];
  var PAUSE = '،,.؟?!:;؛…';
  var LEX = { 'هذا': 'haːðaː', 'هذه': 'haːðihi', 'هذان': 'haːðaːni', 'هذين': 'haːðajni', 'هؤلاء': 'haːʔulaːʔi', 'ذلك': 'ðaːlika', 'ذلكم': 'ðaːlikum', 'تلك': 'tilka', 'لكن': 'laːkin', 'لكنه': 'laːkinnahu', 'لكنها': 'laːkinnahaː', 'لكنني': 'laːkinnaniː', 'لكني': 'laːkinniː', 'أولئك': 'ʔulaːʔika', 'هكذا': 'haːkaðaː', 'الله': 'ʔallˤaːh', 'والله': 'wallˤaːhi', 'بالله': 'billaːhi', 'لله': 'lillaːhi', 'الرحمن': 'ʔarraħmaːn', 'إله': 'ʔilaːh', 'طه': 'tˤaːhaː', 'داود': 'daːwuːd', 'عمرو': 'ʕamr', 'مئة': 'miʔa', 'مائة': 'miʔa' };
  function has(a, x) { return a.indexOf(x) >= 0; }
  function stripMarks(s) { return Array.from(s).filter(function (c) { return !has(MARKS, c); }).join(''); }
  function letters(word) { var out = []; Array.from(word).forEach(function (ch) { if (has(MARKS, ch) && out.length) out[out.length - 1][1].push(ch); else if ((ch >= 'ء' && ch <= 'ي') || ch === 'ٱ') out.push([ch, []]); }); return out; }
  function mk(m, set) { for (var i = 0; i < m.length; i++) if (set[m[i]] !== undefined) return m[i]; return null; }
  function anyIn(m, arr) { for (var i = 0; i < m.length; i++) if (has(arr, m[i])) return true; return false; }
  function wordPhones(word, firstIn, lastIn) {
    var bare = stripMarks(word), re = /dʒ|sˤ|dˤ|tˤ|ðˤ|lˤ|[a-zʔʕħθðʃɣχ]ː?/g, seq, i;
    if (LEX[bare] !== undefined) {
      seq = LEX[bare].match(re) || []; if (bare.indexOf('ال') === 0 && !firstIn) seq = seq.slice(2);
      var wasl0 = bare.indexOf('ال') === 0;
      if (lastIn === false && 'aiu'.indexOf(LEX[bare].slice(-1)) >= 0 && seq.length > 1) return { seq: seq.map(function (s, k) { return [s, k === seq.length - 1]; }), wasl: wasl0 };
      return { seq: seq.map(function (s) { return [s, false]; }), wasl: wasl0 };
    }
    var L = letters(word); if (!L.length) return { seq: [], wasl: false };
    var out = [], wasl = false; i = 0; var pro = [], artL = false;
    if (L.length > 2 && 'وفبك'.indexOf(L[0][0]) >= 0 && L[1][0] === 'ا' && L[2][0] === 'ل') { pro.push(L[0]); i = 1; }
    if (i === 0 && L.length > 2 && L[0][0] === 'ل' && L[1][0] === 'ل' && !has(L[0][1], SUKUN)) { out.push(['l', false], ['i', false]); i = 1; artL = true; }
    pro.forEach(function (p) { var m = p[1], c = p[0], v = SHORT[mk(m, SHORT)] || (c !== 'ب' ? 'a' : 'i'); out.push([CONS[c], false], [v, false]); });
    if (!artL && i < L.length - 1 && 'اٱ'.indexOf(L[i][0]) >= 0 && L[i + 1][0] === 'ل') {
      var nxt = i + 2 < L.length ? L[i + 2][0] : '';
      if (!pro.length) { wasl = true; if (firstIn) out.push(['ʔ', false], ['a', false]); }
      i += 1;
      if (nxt && SUN.indexOf(nxt) >= 0) { i += 1; if (L[i][0] !== 'ل' && !has(L[i][1], SHADDA)) L[i][1].push(SHADDA); } else { out.push(['l', false]); i += 1; }
    } else if (artL) {
      i = 1; var n2 = L.length > 2 ? L[2][0] : '';
      if (n2 && SUN.indexOf(n2) >= 0 && n2 !== 'ل') { i = 2; if (!has(L[2][1], SHADDA)) L[2][1].push(SHADDA); } else { out.push(['l', false]); i = 2; }
    } else if (i === 0 && 'اٱ'.indexOf(L[0][0]) >= 0) {
      wasl = true; var v0 = SHORT[mk(L[0][1], SHORT)] || 'i'; if (firstIn) out.push(['ʔ', false], [v0, false]); i = 1;
    }
    var n = L.length;
    while (i < n) {
      var c = L[i][0], m = L[i][1], last = i === n - 1, nx = i + 1 < n ? L[i + 1] : null, pv = out.length ? out[out.length - 1][0] : '';
      if (c === 'ا') {
        if (pv === 'a' || pv === 'ɑ') out[out.length - 1] = [pv === 'a' ? 'aː' : 'ɑː', false];
        else if (last && L.length > 1 && L[i - 1][0] === 'و') { }
        else if (i && has(L[i - 1][1], FATHATAN)) { }
        else out.push(['aː', false]);
        i++; continue;
      }
      if (c === 'آ') { out.push(['ʔ', false], ['aː', false]); i++; continue; }
      if (c === 'ى') {
        if (pv === 'a' || pv === 'ɑ' || !pv) { if (out.length) out[out.length - 1] = ['aː', false]; else out.push(['aː', false]); }
        else if (pv === 'i') out[out.length - 1] = ['iː', false]; else out.push(['aː', false]);
        i++; continue;
      }
      if ((c === 'و' || c === 'ي') && !(anyIn(m, MARKS.filter(function (x) { return x !== SUKUN && x !== DAGGER; })))) {
        var lv = c === 'و' ? ['u', 'uː'] : ['i', 'iː'];
        if (pv === lv[0]) { out[out.length - 1] = [lv[1], false]; i++; continue; }
        if ((pv === 'a' || pv === 'ɑ') && has(m, SUKUN)) { out.push([CONS[c], false]); i++; continue; }
        if (!pv || has(VOWELS, pv)) { if (!has(m, SUKUN) && !m.length && !has(VOWELS, pv)) { out.push([lv[1], false]); i++; continue; } }
      }
      var cons; if (c === 'ة') { if (lastIn) { i++; continue; } cons = 't'; } else cons = CONS[c];
      if (cons === undefined) { i++; continue; }
      out.push([cons, false]);
      if ((c === 'أ' || c === 'إ') && !anyIn(m, [FATHA, DAMMA, KASRA, FATHATAN, DAMMATAN, KASRATAN, SUKUN]) && nx && 'اوي'.indexOf(nx[0]) < 0) m = m.concat([c === 'إ' ? KASRA : FATHA]);
      if (has(m, SHADDA)) out.push([cons, false]);
      if (has(m, DAGGER)) out.push(['aː', false]);
      var tv = mk(m, TANWEEN), sv = mk(m, SHORT);
      if (tv) { var v = TANWEEN[tv]; if (lastIn) { if (v === 'a' && c !== 'ة') out.push(['aː', false]); } else out.push([v, true], ['n', true]); }
      else if (sv) { var v2 = SHORT[sv]; if (last && lastIn) { } else out.push([v2, last]); }
      i++;
    }
    return { seq: out, wasl: wasl };
  }
  function emphasis(seq) {
    var out = seq.slice();
    for (var k = 0; k < out.length; k++) { var p = out[k]; if (p !== 'a' && p !== 'aː') continue; var pr = k ? out[k - 1] : '', nx = k + 1 < out.length ? out[k + 1] : ''; if (has(EMPHATIC, pr) || has(BACKING, pr) || has(EMPHATIC, nx)) out[k] = p === 'a' ? 'ɑ' : 'ɑː'; }
    return out;
  }
  function stressIdx(ph) {
    var v = []; ph.forEach(function (p, k) { if (has(VOWELS, p)) v.push(k); }); if (!v.length) return -1; var syl = [];
    v.forEach(function (k, j) { var coda = j + 1 < v.length ? v[j + 1] - k - 2 : ph.length - k - 1; coda = Math.max(coda, 0); var isL = has(LONG, ph[k]); var w = (!isL && coda === 0) ? 1 : (((isL ? 1 : 0) + coda === 1) ? 2 : 3); syl.push([k, w]); });
    if (syl.length === 1) return syl[0][0]; if (syl[syl.length - 1][1] === 3) return syl[syl.length - 1][0]; if (syl[syl.length - 2][1] >= 2 || syl.length === 2) return syl[syl.length - 2][0]; return syl[syl.length - 3][0];
  }
  /* items: [{ w: diacritized word, id: source word index (for timing) }], puncts between phrases are items { p: ',' }.
     Returns { sym: [...symbol strings incl. <bos>,<sp>,<eos>], stress: [...], word: [...source word idx or -1] } */
  A.phonemize = function (phrases) {
    // phrases: [{ words: [{w, id}], punct: '' }]
    var sym = ['<bos>'], st = [0], wd = [-1];
    function push(s, stress, w) { sym.push(s); st.push(stress || 0); wd.push(w === undefined ? -1 : w); }
    phrases.forEach(function (ph) {
      var words = ph.words, pw = [], j;
      words.forEach(function (o, k) { var r = wordPhones(o.w, k === 0, k === words.length - 1); pw.push([r.seq, r.wasl]); });
      for (j = 1; j < pw.length; j++) if (pw[j][1] && pw[j - 1][0].length) {
        var prev = pw[j - 1][0], last = prev[prev.length - 1][0];
        if (has(LONG, last)) prev[prev.length - 1] = [{ 'aː': 'a', 'iː': 'i', 'uː': 'u', 'ɑː': 'ɑ' }[last], false];
        else if (!has(VOWELS, last)) { var bw = stripMarks(words[j - 1].w); prev.push([['هم', 'أنتم', 'لكم', 'عليهم', 'بكم', 'منهم'].indexOf(bw) >= 0 ? 'u' : (bw === 'من' ? 'a' : 'i'), false]); }
        else if (prev[prev.length - 1][1]) prev[prev.length - 1] = [last, false];
      }
      for (j = 1; j < pw.length; j++) if (stripMarks(words[j].w) === 'الله' && pw[j - 1][0].length && pw[j - 1][0][pw[j - 1][0].length - 1][0] === 'i') pw[j][0] = pw[j][0].map(function (x) { return [x[0] === 'lˤ' ? 'l' : x[0], x[1]]; });
      var first = true;
      pw.forEach(function (o, jj) {
        var seq = o[0]; if (!seq.length) return; var ps = emphasis(seq.map(function (x) { return x[0]; })), s = stressIdx(ps);
        if (!first) push('<sp>', 0, -1); first = false;
        ps.forEach(function (p, k) { push(p, k === s ? 1 : 0, words[jj].id); });
      });
      var pu = ph.punct ? ({ '،': ',', ',': ',', '.': '.', '؟': '?', '?': '?', '!': '!', '؛': ';', ';': ';', ':': ':', '…': '…' }[ph.punct] || ',') : '';
      if (pu) { if (sym[sym.length - 1] === '<sp>') { sym.pop(); st.pop(); wd.pop(); } if (!(sym[sym.length - 1] && ',.?!;:…'.indexOf(sym[sym.length - 1]) >= 0)) push(pu, 0, -1); } else if (sym[sym.length - 1] !== '<sp>' && sym[sym.length - 1] !== '<bos>') push('<sp>', 0, -1);
    });
    if (sym[sym.length - 1] === '<sp>') { sym.pop(); st.pop(); wd.pop(); }
    push('<eos>', 0, -1);
    return { sym: sym, stress: st, word: wd };
  };
  A.stripMarks = stripMarks; A.PAUSE = PAUSE;
})(typeof window !== 'undefined' ? window : globalThis);
