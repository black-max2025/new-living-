/* Is the text layer of a PDF page usable? Judged by what the text says, not by how long it is.
   Classes: 'valid' (real text), 'corrupt' (text exists but is damaged), 'none' (no readable word: scanned or empty).
   'partial' is decided in convert.js, which also knows the page's pictures (a big picture with only a small, valid text layer on top).
   Evidence of damage (all checked against the Arabic word list, ar-fix.js):
   - swap: a word that is not in the list but becomes a listed word by swapping ONE neighbouring pair of letters (exactly one swap must work). This is how
     ligature glyphs (lam+jeem, lam+meem, lam+alef maqsura ...) come out of some PDFs: "اجلزء" for "الجزء", "إىل" for "إلى".
   - stray marks: a vowel mark / shadda that stands alone after a space ("إن ّه").
   - garbage: U+FFFD or private-use characters (a font without a usable text map).
   - unknown: most Arabic words are unknown to the list although none of the patterns above fits.
   Without the word list (not loaded) Arabic words cannot be checked; only the pattern checks run and `checked` is false. */
(function (root) {
  var MARK = '\u064B-\u0652\u0670', LET = '\u0621-\u064A\u0671';
  var TOK = new RegExp('[' + LET + MARK + '\u0640]+', 'g'), STRAY = new RegExp('[' + LET + ']\\s[' + MARK + ']|(^|\\s)[' + MARK + ']', 'g'), GARB = /[\uFFFD\uE000-\uF8FF]/g;
  var norm = function (w) { return w.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0649/g, '\u064A').replace(/\u0629/g, '\u0647'); };
  // the one word list answer for a word of 2+ letters; tiny function words are exact (they are too short for the list's stem rules)
  var SHORT = { 'إىل': 'إلى', 'عىل': 'على', 'اىل': 'إلى', 'يف': 'في', 'حىت': 'حتى', 'مىت': 'متى' };
  // candidates produced by swapping one neighbouring pair (a two-letter ligature glyph whose letters came out in the wrong order; lam pairs are the common case)
  function lamSwaps(raw, known) {
    var w = norm(raw), hit = [], seen = {};
    for (var i = 0; i + 1 < w.length; i++) {
      if (w[i] === w[i + 1]) continue;
      var c = w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
      if (!seen[c] && known(c)) { seen[c] = 1; hit.push({ i: i, c: c, lam: w[i] === '\u0644' || w[i + 1] === '\u0644' }); }
    }
    // lam ligatures are by far the commonest cause: when one of the candidates swaps a lam pair, only those count
    var L = hit.filter(function (h) { return h.lam; }); return L.length ? L : hit;
  }
  function repairWord(raw, known) {
    if (SHORT[raw]) return SHORT[raw];
    if (/[\u064B-\u065F\u0670]/.test(raw)) return raw;
    var w = norm(raw); if (w.length < 4 || known(w)) return raw;
    var h = lamSwaps(raw, known); if (h.length !== 1) return raw;
    // apply the same swap to the original letters (they line up one to one: no marks, no tatweel here)
    if (w.length !== raw.length) return raw;
    var i = h[0].i; return raw.slice(0, i) + raw[i + 1] + raw[i] + raw.slice(i + 2);
  }
  function repair(text, ar) { if (!ar || !ar.known) return text; return String(text).replace(TOK, function (t) { return repairWord(t, ar.known); }); }
  function assess(text, ar) {
    text = String(text || '');
    var toks = (text.match(TOK) || []).filter(function (t) { return norm(t).length >= 2; }), checked = !!(ar && ar.known), kn = 0, swap = 0, unk = 0, tot = 0;
    toks.forEach(function (t) {
      var w = norm(t); if (w.length < 3 && !SHORT[t]) return; tot++;
      if (SHORT[t]) { swap++; return; }
      if (!checked) return;
      if (ar.known(w)) kn++; else if (w.length >= 4 && lamSwaps(t, ar.known).length === 1 && !/[\u064B-\u065F\u0670]/.test(t)) swap++; else unk++;
    });
    var stray = (text.match(STRAY) || []).length, garb = (text.match(GARB) || []).length, latin = (text.match(/[A-Za-z]{3,}/g) || []).length;
    var words = (checked ? kn : tot) + latin, cls, why = '';
    if (garb > 0) { cls = 'corrupt'; why = 'garbage'; }
    else if (swap >= 2 || (swap >= 1 && tot < 40)) { cls = 'corrupt'; why = 'swap'; }
    else if (stray >= 2) { cls = 'corrupt'; why = 'stray-marks'; }
    else if (checked && tot >= 5 && kn / tot < 0.5) { cls = 'corrupt'; why = 'unknown'; }
    else if (words === 0) { cls = 'none'; }
    else cls = 'valid';
    return { cls: cls, why: why, checked: checked, tokens: tot, known: kn, swap: swap, stray: stray, garbage: garb, latin: latin };
  }
  root.LiPdfQuality = { assess: assess, repair: repair, norm: norm };
  if (typeof module !== 'undefined') module.exports = root.LiPdfQuality;
})(typeof window !== 'undefined' ? window : globalThis);
