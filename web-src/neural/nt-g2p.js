/* Living Ideas — own rule-based grapheme-to-phoneme converters (es, it, fr, id) and the shared word tokenizer.
   Written from scratch from public pronunciation rules. No espeak-ng, no GPL/LGPL/AGPL code or data.
   Output is IPA with the symbols of the model vocabularies (affricates as ʧ ʤ ʦ ʣ, diphthongs as I A W Y O, nasal vowels as base + U+0303).
   window.NT.g2p.run(lang, text, ctx) -> { ph: "ˈola, mˈundo", words: [{ s, e, a, b }] }  (s,e = offsets in `text`; a,b = range in `ph`). */
(function (root) {
  var NT = root.NT = root.NT || {}; var G = NT.g2p = NT.g2p || {};
  var LET = /[\p{L}\p{N}]/u;
  var PUNCT = { ',': ',', ';': ';', ':': ':', '.': '.', '!': '!', '?': '?', '…': '…', '،': ',', '؛': ';', '؟': '?', '—': '—', '–': '—', '。': '.' };

  // ---------- number words ----------
  var N = {};
  N.es = function (n) {
    var u = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
    var d = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
    var c = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
    function h(x) { if (x < 30) return u[x]; if (x < 100) return d[Math.floor(x / 10)] + (x % 10 ? ' y ' + u[x % 10] : ''); if (x === 100) return 'cien'; return c[Math.floor(x / 100)] + (x % 100 ? ' ' + h(x % 100) : ''); }
    if (n < 1000) return h(n); if (n < 1e6) { var k = Math.floor(n / 1000); return (k === 1 ? 'mil' : h(k) + ' mil') + (n % 1000 ? ' ' + h(n % 1000) : ''); }
    var m = Math.floor(n / 1e6); return (m === 1 ? 'un millón' : N.es(m) + ' millones') + (n % 1e6 ? ' ' + N.es(n % 1e6) : '');
  };
  N.it = function (n) {
    var u = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
    var d = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
    function h(x) { if (x < 20) return u[x]; if (x < 100) { var t = d[Math.floor(x / 10)], o = x % 10; if (o === 1 || o === 8) t = t.slice(0, -1); return t + (o ? (o === 3 ? 'tré' : u[o]) : ''); } var c = Math.floor(x / 100), r = x % 100; return (c === 1 ? 'cento' : u[c] + 'cento') + (r ? (r >= 80 && r < 90 ? h(r).replace(/^o/, '') : h(r)) : ''); }
    if (n < 1000) return h(n); if (n < 1e6) { var k = Math.floor(n / 1000); return (k === 1 ? 'mille' : h(k) + 'mila') + (n % 1000 ? ' ' + h(n % 1000) : ''); }
    var m = Math.floor(n / 1e6); return (m === 1 ? 'un milione' : N.it(m) + ' milioni') + (n % 1e6 ? ' ' + N.it(n % 1e6) : '');
  };
  N.fr = function (n) {
    var u = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
    var d = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
    function h(x) {
      if (x < 20) return u[x];
      if (x < 70) { var o = x % 10; return d[Math.floor(x / 10)] + (o === 1 ? ' et un' : o ? '-' + u[o] : ''); }
      if (x < 80) return 'soixante' + (x === 71 ? ' et onze' : '-' + u[x - 60]);
      if (x < 100) return 'quatre-vingt' + (x === 80 ? 's' : '-' + u[x - 80]);
      var c = Math.floor(x / 100), r = x % 100; return (c === 1 ? 'cent' : u[c] + ' cent' + (r ? '' : 's')) + (r ? ' ' + h(r) : '');
    }
    if (n < 1000) return h(n); if (n < 1e6) { var k = Math.floor(n / 1000); return (k === 1 ? 'mille' : h(k) + ' mille') + (n % 1000 ? ' ' + h(n % 1000) : ''); }
    var m = Math.floor(n / 1e6); return (m === 1 ? 'un million' : N.fr(m) + ' millions') + (n % 1e6 ? ' ' + N.fr(n % 1e6) : '');
  };
  N.id = function (n) {
    var u = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];
    function h(x) {
      if (x < 10) return u[x]; if (x === 10) return 'sepuluh'; if (x === 11) return 'sebelas'; if (x < 20) return u[x - 10] + ' belas';
      if (x < 100) return u[Math.floor(x / 10)] + ' puluh' + (x % 10 ? ' ' + u[x % 10] : '');
      if (x < 200) return 'seratus' + (x % 100 ? ' ' + h(x % 100) : ''); return u[Math.floor(x / 100)] + ' ratus' + (x % 100 ? ' ' + h(x % 100) : '');
    }
    if (n < 1000) return h(n); if (n < 1e6) { var k = Math.floor(n / 1000); return (k === 1 ? 'seribu' : h(k) + ' ribu') + (n % 1000 ? ' ' + h(n % 1000) : ''); }
    var m = Math.floor(n / 1e6); return N.id(m) + ' juta' + (n % 1e6 ? ' ' + N.id(n % 1e6) : '');
  };
  N.en = function (n) {
    var u = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    var d = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    function h(x) { if (x < 20) return u[x]; if (x < 100) return d[Math.floor(x / 10)] + (x % 10 ? ' ' + u[x % 10] : ''); return u[Math.floor(x / 100)] + ' hundred' + (x % 100 ? ' ' + h(x % 100) : ''); }
    if (n < 1000) return h(n); if (n < 1e6) return h(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + h(n % 1000) : '');
    if (n < 1e9) return h(Math.floor(n / 1e6)) + ' million' + (n % 1e6 ? ' ' + N.en(n % 1e6) : ''); return h(Math.floor(n / 1e9)) + ' billion' + (n % 1e9 ? ' ' + N.en(n % 1e9) : '');
  };
  N.ar = function (n) {
    var u = ['صفر', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
    var d = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
    var c = ['', 'مئة', 'مئتان', 'ثلاثمئة', 'أربعمئة', 'خمسمئة', 'ستمئة', 'سبعمئة', 'ثمانمئة', 'تسعمئة'];
    function h(x) { if (x < 20) return u[x]; if (x < 100) return (x % 10 ? u[x % 10] + ' و' : '') + d[Math.floor(x / 10)]; return c[Math.floor(x / 100)] + (x % 100 ? ' و' + h(x % 100) : ''); }
    if (n < 1000) return h(n);
    if (n < 1e6) { var k = Math.floor(n / 1000), t = k === 1 ? 'ألف' : k === 2 ? 'ألفان' : (k < 11 ? h(k) + ' آلاف' : h(k) + ' ألف'); return t + (n % 1000 ? ' و' + h(n % 1000) : ''); }
    var m = Math.floor(n / 1e6), t2 = m === 1 ? 'مليون' : m === 2 ? 'مليونان' : (m < 11 ? h(m) + ' ملايين' : h(m) + ' مليون'); return t2 + (n % 1e6 ? ' و' + N.ar(n % 1e6) : '');
  };
  var DEC = { es: 'coma', it: 'virgola', fr: 'virgule', id: 'koma', en: 'point', ar: 'فاصلة' };
  // "1,234.5" "3,14" "2024" -> words in the language of the text
  function numWords(lang, tok) {
    var m = /^(\d{1,3}(?:[.,\s]\d{3})+|\d+)(?:[.,](\d+))?$/.exec(tok.replace(/[%٪]$/, '')); if (!m) return tok.replace(/\D+/g, ' ').trim().split(/\s+/).map(function (d) { return N[lang](parseInt(d, 10) || 0); });
    var ip = m[1].replace(/[.,\s](?=\d{3}(\D|$))/g, ''), n = parseInt(ip, 10); if (!isFinite(n) || n >= 1e12) return tok.split('').map(function (d) { return /\d/.test(d) ? N[lang](+d) : ''; }).filter(Boolean);
    var out = [N[lang](n)];
    if (m[2]) { out.push(DEC[lang]); m[2].split('').forEach(function (d) { out.push(N[lang](+d)); }); }
    if (/[%٪]$/.test(tok)) out.push({ es: 'por ciento', it: 'per cento', fr: 'pour cent', id: 'persen', en: 'percent', ar: 'بالمئة' }[lang]);
    return out.join(' ').split(' ');
  }
  G.numWords = numWords; G.N = N;

  // ---------- shared engine: tokenise, number-expand, call the language's word converter ----------
  G.langs = G.langs || {};
  G.run = function (lang, text, ctx) {
    var L = G.langs[lang]; if (!L) throw new Error('no G2P for ' + lang);
    var ph = '', words = [], re = /\S+/g, m;
    while ((m = re.exec(text))) {
      var tok = m[0], s = m.index, lead = 0, k;
      while (lead < tok.length && !LET.test(tok[lead])) lead++;
      var end = tok.length; while (end > lead && !LET.test(tok[end - 1])) end--;
      var core = tok.slice(lead, end), tail = tok.slice(end), parts;
      if (!core) { var pu = ''; for (k = 0; k < tok.length; k++) if (PUNCT[tok[k]]) pu += PUNCT[tok[k]]; ph += pu; continue; }
      if (/\d/.test(core) && !/[\p{L}]/u.test(core.replace(/[%٪]$/, ''))) parts = numWords(lang, core); else parts = [core];
      var a = ph.length + (ph && !/\s$/.test(ph) && ph.length ? 1 : 0), first = true;
      parts.forEach(function (p) {
        p.split(/(?<=\p{L})-(?=\p{L})/u).forEach(function (q) {
          if (!q) return; var w = L.word(q.toLowerCase().replace(/’/g, "'"), ctx || {}, q); if (!w) return;
          ph += (ph && ph[ph.length - 1] !== ' ' && /\S$/.test(ph) ? ' ' : '') + w; first = false;
        });
      });
      var b = ph.length; var pu2 = ''; for (k = 0; k < tail.length; k++) if (PUNCT[tail[k]]) pu2 += PUNCT[tail[k]];
      if (!first) words.push({ s: s + lead, e: s + end, a: a, b: b });
      ph += pu2;
    }
    return { ph: ph.trim(), words: words };
  };

  function syl(list, isV) { var n = 0, i; for (i = 0; i < list.length; i++) if (isV(list[i])) n++; return n; }

  // ---------- Spanish ----------
  (function () {
    var UNSTR = { 'de': 1, 'la': 1, 'el': 1, 'en': 1, 'y': 1, 'a': 1, 'que': 1, 'los': 1, 'las': 1, 'un': 1, 'una': 1, 'se': 1, 'su': 1, 'con': 1, 'por': 1, 'al': 1, 'del': 1, 'lo': 1, 'me': 1, 'te': 1, 'o': 1, 'u': 1, 'e': 1, 'mi': 1, 'tu': 1, 'es': 0 };
    var V = 'aeiouáéíóúü'; function isv(c) { return !!c && V.indexOf(c) >= 0; }
    G.langs.es = { word: function (w) {
      w = w.replace(/[^a-záéíóúüñç']/g, ''); if (!w) return ''; if (/[aeiou]y$/.test(w)) w = w.slice(0, -1) + 'i';
      var out = [], i = 0, n = w.length, prev = '';
      // nuclei: [{idx in out, acc}]; weak vowels forming glides do not count
      var nuc = [];
      function isStart() { return out.length === 0; }
      function lastIsVowelish() { return prev && isv(prev); }
      while (i < n) {
        var c = w[i], nx = w[i + 1] || '', n2 = w[i + 2] || '';
        if (isv(c)) {
          var acc = 'áéíóú'.indexOf(c) >= 0, base = c.replace('á', 'a').replace('é', 'e').replace('í', 'i').replace('ó', 'o').replace('ú', 'u').replace('ü', 'u');
          var weak = (base === 'i' || base === 'u') && !acc;
          // falling diphthong: a/e/o + unaccented i/u (not before another vowel unless final) -> single symbol
          if ((base === 'a' || base === 'e' || base === 'o') && (nx === 'i' || nx === 'u' || nx === 'y' && i + 1 === n - 1 + 0 && false) && !isv(n2 || 'x')) {
            var pair = base + (nx === 'u' ? 'u' : 'i'), sym = { ai: 'I', au: 'W', ei: 'A', oi: 'Y', eu: 'eʊ', ou: 'O', ou2: 'O' }[pair];
            nuc.push({ i: out.length, acc: acc }); out.push(sym); i += 2; prev = 'a'; continue;
          }
          if ((c === 'y') ) { }
          if (weak && isv(nx) && !(('áéíóú').indexOf(nx) < 0 && false)) { // rising: ia ie io iu ua ue ui uo
            if (!(nx === 'i' || nx === 'u') || true) { out.push(base === 'i' ? 'j' : 'w'); i++; prev = 'a'; continue; }
          }
          nuc.push({ i: out.length, acc: acc }); out.push(base); i++; prev = 'a'; continue;
        }
        var ph = null, adv = 1;
        switch (c) {
          case 'c': if (nx === 'h') { ph = 'ʧ'; adv = 2; } else if (nx === 'e' || nx === 'i' || nx === 'é' || nx === 'í') ph = 'θ'; else ph = 'k'; break;
          case 'z': ph = 'θ'; break;
          case 'q': ph = 'k'; if (nx === 'u') adv = 2; break;
          case 'k': ph = 'k'; break;
          case 'g': if (nx === 'u' && (n2 === 'e' || n2 === 'i' || n2 === 'é' || n2 === 'í')) { ph = lastIsVowelish() ? 'ɣ' : 'ɡ'; adv = 2; }
            else if (nx === 'ü') { ph = (lastIsVowelish() ? 'ɣ' : 'ɡ'); }
            else if (nx === 'e' || nx === 'i' || nx === 'é' || nx === 'í') ph = 'x'; else ph = lastIsVowelish() ? 'ɣ' : 'ɡ'; break;
          case 'j': ph = 'x'; break;
          case 'h': ph = ''; break;
          case 'b': case 'v': ph = (isStart() || !lastIsVowelish()) ? 'b' : 'β'; break;
          case 'd': ph = (lastIsVowelish() || prev === 'r') && !isStart() ? 'ð' : 'd'; break;
          case 'l': if (nx === 'l') { ph = 'ʎ'; adv = 2; } else ph = 'l'; break;
          case 'r': if (nx === 'r') { ph = 'r'; adv = 2; } else ph = (isStart() || prev === 'n' || prev === 'l' || prev === 's') ? 'r' : 'ɾ'; break;
          case 'ñ': ph = 'ɲ'; break;
          case 'ç': ph = 's'; break;
          case 'x': ph = isStart() ? 's' : 'ks'; break;
          case 'y': ph = (i === n - 1 || !isv(nx)) && i === n - 1 ? null : 'ʝ'; if (ph === null) { nuc.push({ i: out.length, acc: false }); out.push('i'); i++; prev = 'a'; continue; } break;
          case 'w': ph = 'w'; break;
          case 'n': ph = (nx === 'c' && n2 !== 'h' || nx === 'g' || nx === 'q' || nx === 'j' || nx === 'x') ? 'ŋ' : (nx === 'b' || nx === 'p' || nx === 'v') ? 'm' : 'n'; break;
          case 'm': case 'p': case 't': case 'f': case 's': ph = c; break;
          case "'": ph = ''; break;
          default: ph = c;
        }
        if (nx === c && adv === 1 && 'bcdfgklmnprstvz'.indexOf(c) >= 0 && c !== 'r' && c !== 'c' && c !== 'l' && c !== 'n') adv = 2;
        if (ph) out.push(ph); prev = c; i += adv;
      }
      // stress
      var sIdx = -1, k = nuc.length;
      for (var j = 0; j < k; j++) if (nuc[j].acc) sIdx = j;
      if (sIdx < 0 && k > 1) { var last = w[n - 1]; sIdx = ('aeiouns'.indexOf(last) >= 0 && last !== undefined) ? k - 2 : k - 1; if (/[aeiou][aeiou]*$/.test(w) === false && last === 's' && /[^aeiou]s$/.test(w)) sIdx = k - 1; }
      if (sIdx < 0 && k === 1 && !UNSTR[w]) sIdx = 0;
      if (sIdx >= 0) out.splice(nuc[sIdx].i, 0, 'ˈ');
      return out.join('');
    } };
  })();

  // ---------- Italian ----------
  (function () {
    var V = 'aeiouàèéìíòóùú'; function isv(c) { return !!c && V.indexOf(c) >= 0; }
    var UNSTR = { 'e': 1, 'a': 1, 'di': 1, 'da': 1, 'il': 1, 'lo': 1, 'la': 1, 'i': 1, 'gli': 1, 'le': 1, 'un': 1, 'una': 1, 'in': 1, 'con': 1, 'su': 1, 'per': 1, 'tra': 1, 'fra': 1, 'che': 1, 'si': 1, 'mi': 1, 'ti': 1, 'ci': 1, 'vi': 1, 'ne': 1, 'ma': 1, 'o': 1, 'ed': 1, 'non': 1, 'del': 1, 'al': 1, 'dal': 1, 'nel': 1, 'sul': 1 };
    var STR_ANTE = /(?:ibile|abile|evole|issimo|issima|ologo|ologa|ico|ica|ici|ice|ile|ola|olo|ero|ere)$/; // very rough hint only for common antepenult endings
    G.langs.it = { word: function (w) {
      w = w.replace(/[^a-zàèéìíòóùúç']/g, ''); if (!w) return ''; var out = [], nuc = [], i = 0, n = w.length;
      function pushV(sym, acc) { nuc.push({ i: out.length, acc: acc }); out.push(sym); }
      while (i < n) {
        var c = w[i], nx = w[i + 1] || '', n2 = w[i + 2] || '', n3 = w[i + 3] || '', prevIsV = out.length && isv(w[i - 1] || ''), adv = 1, ph = null;
        if (isv(c)) {
          var acc = 'àèéìíòóùú'.indexOf(c) >= 0, b = { à: 'a', è: 'e', é: 'e', ì: 'i', í: 'i', ò: 'o', ó: 'o', ù: 'u', ú: 'u' }[c] || c;
          var sym = b; if (acc) { if (c === 'è') sym = 'ɛ'; else if (c === 'ò') sym = 'ɔ'; }
          // glides: i / u (unaccented) before a vowel, after a consonant (cia, gio, qua...) are consumed by the consonant or glide
          if ((b === 'i' || b === 'u') && !acc && isv(nx) && out.length) {
            var pc = w[i - 1] || ''; if ((b === 'i' && (pc === 'c' || pc === 'g' || pc === 's' && w[i - 2] === 'c' || pc === 'l' && w[i - 2] === 'g' || pc === 'n' && w[i - 2] === 'g')) && !'iíìèéàòóùú'.includes(nx + '') && 'aouàòóùú'.indexOf(nx) >= 0) { i++; continue; }
            out.push(b === 'i' ? 'j' : 'w'); i++; continue;
          }
          if ((b === 'i' || b === 'u') && !acc && isv(nx) === false) { }
          if (b === 'i' && !acc && !out.length && isv(nx)) { out.push('j'); i++; continue; }
          // falling diphthongs ai au ei eu oi
          if ((b === 'a' || b === 'e' || b === 'o') && (nx === 'i' || nx === 'u') && !isv(n2) && !acc) { pushV({ ai: 'I', au: 'W', ei: 'A', oi: 'Y', eu: 'eʊ', ou: 'O' }[b + nx] || b, false); i += 2; continue; }
          pushV(sym, acc); i++; continue;
        }
        var dbl = nx === c ? 1 : 0;
        switch (c) {
          case 'c': if (nx === 'h') { ph = 'k'; adv = 2; } else if (nx === 'e' || nx === 'i' || nx === 'è' || nx === 'é' || nx === 'ì') { ph = 'ʧ'; if (dbl) { } } else ph = 'k'; if (nx === 'c') { var t = n2; if (t === 'e' || t === 'i' || t === 'è' || t === 'é' || t === 'ì') { out.push('ʧ'); ph = 'ʧ'; adv = 2; } else { out.push('k'); ph = 'k'; adv = 2; } } break;
          case 'g': if (nx === 'l' && n2 === 'i' && isv(n3) ) { ph = 'ʎʎ'; adv = 2; } else if (nx === 'l' && n2 === 'i' && !n3) { ph = 'ʎi'; adv = 3; }
            else if (nx === 'n') { ph = 'ɲɲ'; adv = 2; }
            else if (nx === 'h') { ph = 'ɡ'; adv = 2; }
            else if (nx === 'e' || nx === 'i' || nx === 'è' || nx === 'é' || nx === 'ì') ph = 'ʤ';
            else if (nx === 'g') { var t2 = n2; if (t2 === 'e' || t2 === 'i' || t2 === 'è' || t2 === 'é') { out.push('ʤ'); ph = 'ʤ'; } else { out.push('ɡ'); ph = 'ɡ'; } adv = 2; }
            else ph = 'ɡ'; break;
          case 's': if (nx === 'c' && (n2 === 'e' || n2 === 'i' || n2 === 'è' || n2 === 'é')) { ph = 'ʃʃ'; adv = 2; } else if (nx === 'c' && n2 === 'h') { ph = 'sk'; adv = 3; } else if (nx === 's') { ph = 's'; out.push('s'); adv = 2; } else if (prevIsV && isv(nx)) ph = 'z'; else if (nx === 'b' || nx === 'd' || nx === 'g' || nx === 'v' || nx === 'l' || nx === 'm' || nx === 'n' || nx === 'r') ph = 'z'; else ph = 's'; break;
          case 'z': if (nx === 'z') { ph = 'ʦ'; out.push('ʦ'); adv = 2; } else ph = out.length === 0 ? 'ʣ' : 'ʦ'; break;
          case 'q': ph = 'k'; if (nx === 'u') { out.push('k'); out.push('w'); i += 2; continue; } break;
          case 'h': ph = ''; break;
          case 'n': ph = (nx === 'c' && n2 !== 'e' && n2 !== 'i' || nx === 'g' && n2 !== 'e' && n2 !== 'i' || nx === 'q') ? 'ŋ' : 'n'; break;
          case 'r': ph = 'r'; break;
          case 'j': ph = 'j'; break;
          case 'k': ph = 'k'; break;
          case 'w': ph = 'w'; break;
          case 'x': ph = 'ks'; break;
          case 'y': ph = 'j'; break;
          case "'": ph = ''; break;
          case 'ç': ph = 'ʧ'; break;
          default: ph = c;
        }
        if (dbl && adv === 1 && ph && ph.length === 1 && c !== 'c' && c !== 'g') { out.push(ph); adv = 2; }
        if (ph) out.push(ph); i += adv;
      }
      // open / closed e,o for the stressed vowel (heuristic), then stress
      var k = nuc.length, sIdx = -1, last = w[n - 1];
      for (var j = 0; j < k; j++) if (nuc[j].acc) sIdx = j;
      if (sIdx < 0 && k > 1) sIdx = k - 2;
      if (sIdx < 0 && k === 1 && !UNSTR[w]) sIdx = 0;
      if (sIdx >= 0) { var ix = nuc[sIdx].i; if (out[ix] === 'e' && !nuc[sIdx].acc) out[ix] = 'ɛ'; else if (out[ix] === 'o' && !nuc[sIdx].acc) { var nextC = out[ix + 1] || ''; out[ix] = (nextC === 'n' || nextC === 'm' || nextC === 'ŋ') ? 'o' : 'ɔ'; } out.splice(ix, 0, 'ˈ'); }
      return out.join('');
    } };
  })();

  // ---------- French ----------
  (function () {
    var FW = { 'le': 'lə', 'la': 'la', 'les': 'le', 'de': 'də', 'des': 'de', 'un': 'œ̃', 'une': 'yn', 'et': 'e', 'est': 'ɛ', 'à': 'a', 'a': 'a', 'au': 'o', 'aux': 'o', 'du': 'dy', 'ce': 'sə', 'ces': 'se', 'cet': 'sɛt', 'cette': 'sɛt', 'que': 'kə', 'qui': 'ki', 'ne': 'nə', 'se': 'sə', 'me': 'mə', 'te': 'tə', 'je': 'ʒə', 'tu': 'ty', 'il': 'il', 'elle': 'ɛl', 'nous': 'nu', 'vous': 'vu', 'ils': 'il', 'elles': 'ɛl', 'on': 'ɔ̃', 'en': 'ɑ̃', 'y': 'i', 'pour': 'puʁ', 'par': 'paʁ', 'sur': 'syʁ', 'avec': 'avɛk', 'dans': 'dɑ̃', 'mais': 'mɛ', 'ou': 'u', 'où': 'u', 'pas': 'pa', 'son': 'sɔ̃', 'sa': 'sa', 'ses': 'se', 'mon': 'mɔ̃', 'ma': 'ma', 'mes': 'me', 'ton': 'tɔ̃', 'ta': 'ta', 'tes': 'te', 'leur': 'lœʁ', 'leurs': 'lœʁ', 'ni': 'ni', 'si': 'si', 'car': 'kaʁ', 'donc': 'dɔ̃k', 'or': 'ɔʁ', 'sous': 'su', 'chez': 'ʃe', 'sans': 'sɑ̃', 'vers': 'vɛʁ', 'entre': 'ɑ̃tʁ', 'comme': 'kɔm', 'quand': 'kɑ̃', 'quoi': 'kwa', 'dont': 'dɔ̃' };
    var NASAL_ENT = { 'souvent': 1, 'présent': 1, 'absent': 1, 'argent': 1, 'vent': 1, 'cent': 1, 'dent': 1, 'lent': 1, 'parent': 1, 'moment': 1, 'comment': 1, 'évident': 1, 'différent': 1, 'important': 1, 'intelligent': 1, 'content': 1, 'client': 1, 'patient': 1, 'ancient': 1, 'gent': 1, 'serpent': 1, 'accident': 1, 'président': 1, 'excellent': 1, 'récent': 1, 'urgent': 1, 'agent': 1, 'tant': 1, 'dent': 1, 'cependant': 1, 'pendant': 1, 'avant': 1, 'maintenant': 1, 'enfant': 1, 'vraiment': 1, 'seulement': 1, 'rapidement': 1, 'lentement': 1 };
    var EX = { 'monsieur': 'məsjø', 'madame': 'madam', 'femme': 'fam', 'fils': 'fis', 'plus': 'plys', 'tous': 'tus', 'sens': 'sɑ̃s', 'ville': 'vil', 'mille': 'mil', 'tranquille': 'tʁɑ̃kil', 'fille': 'fij', 'famille': 'famij', 'deux': 'dø', 'trois': 'tʁwa', 'six': 'sis', 'dix': 'dis', 'huit': 'ɥit', 'neuf': 'nœf', 'sept': 'sɛt', 'cinq': 'sɛ̃k', 'cent': 'sɑ̃', 'vingt': 'vɛ̃', 'quatre': 'katʁ', 'mille': 'mil', 'million': 'miljɔ̃', 'millions': 'miljɔ̃', 'être': 'ɛtʁ', 'avoir': 'avwaʁ', 'sont': 'sɔ̃', 'ont': 'ɔ̃', 'suis': 'sɥi', 'es': 'ɛ', 'été': 'ete', 'fait': 'fɛ', 'dit': 'di', 'tout': 'tu', 'très': 'tʁɛ', 'bien': 'bjɛ̃', 'oui': 'wi', 'non': 'nɔ̃', 'jamais': 'ʒamɛ', 'toujours': 'tuʒuʁ', 'aussi': 'osi', 'alors': 'alɔʁ', 'encore': 'ɑ̃kɔʁ', 'peut': 'pø', 'veut': 'vø', 'doit': 'dwa', 'fois': 'fwa', 'homme': 'ɔm', 'hommes': 'ɔm', 'ils': 'il', 'eux': 'ø', 'lui': 'lɥi', 'moi': 'mwa', 'toi': 'twa', 'soi': 'swa', 'quelque': 'kɛlkə', 'quelques': 'kɛlkə', 'chaque': 'ʃak', 'autre': 'otʁ', 'autres': 'otʁ', 'même': 'mɛm', 'monde': 'mɔ̃d', 'temps': 'tɑ̃', 'corps': 'kɔʁ', 'travail': 'tʁavaj', 'vie': 'vi', 'ça': 'sa', 'cela': 'səla', 'ceci': 'səsi', 'ici': 'isi', 'là': 'la', 'peu': 'pø', 'beaucoup': 'boku', 'jour': 'ʒuʁ', 'nuit': 'nɥi', 'livre': 'livʁ', 'lecture': 'lɛktyʁ', 'lire': 'liʁ', 'lis': 'li', 'lit': 'li', 'dire': 'diʁ', 'voir': 'vwaʁ', 'faire': 'fɛʁ', 'aller': 'ale', 'sait': 'sɛ', 'pays': 'pei', 'mer': 'mɛʁ', 'ciel': 'sjɛl', 'bonjour': 'bɔ̃ʒuʁ', 'merci': 'mɛʁsi', 'oeil': 'œj', 'yeux': 'jø', 'second': 'səgɔ̃', 'août': 'ut', 'clef': 'kle', 'clé': 'kle', 'ex': 'ɛks' };
    var VOW = 'aeiouyàâäéèêëîïôöùûüœ'; function isv(c) { return !!c && VOW.indexOf(c) >= 0; }
    G.langs.fr = { word: function (w, ctx, raw) {
      w = w.replace(/[^a-zàâäçéèêëîïôöùûüœæ']/g, ''); if (!w) return ''; w = w.replace(/œ/g, 'oe').replace(/æ/g, 'ae');
      if (w.indexOf("'") >= 0) { var ps = w.split("'"); return ps.map(function (p, i) { return G.langs.fr.word(p + (i < ps.length - 1 ? '' : ''), ctx); }).join(''); }
      if (FW[w]) return FW[w]; if (EX[w]) { var e = EX[w]; if (e.indexOf('ˈ') < 0 && !FW[w]) { /* stress on last vowel */ e = stressLast(e); } return e; }
      var s = w;
      // verb ending -ent (silent) and plural s / e, handled by letting the rules below drop them
      if (/ent$/.test(s) && s.length > 4 && !NASAL_ENT[s] && !/ment$/.test(s)) s = s.slice(0, -3) + '#'; // ent -> silent (marker)
      else if (/ent$/.test(s) && /ment$/.test(s) === false && NASAL_ENT[s]) { }
      s = s.replace(/(an|en|in|on|un|ain|ein)(t|d)(s?)$/, '$1$3');
      var out = [], i = 0, n = s.length;
      function L(k) { return s[i + k] || ''; }
      function endOf(k) { return i + k >= n; }
      function consAfter(k) { var c = s[i + k]; return c && !isv(c) && c !== '#'; }
      while (i < n) {
        var c = s[i], nx = L(1), n2 = L(2), n3 = L(3), adv = 1, ph = '';
        if (c === '#') { i++; continue; }
        if (isv(c)) {
          var rest = s.slice(i);
          // nasals
          var m;
          if ((m = /^(ain|aim|ein|eim|yn|ym)(?![aeiouyâéèêîôûàù]|n|m)/.exec(rest))) { ph = 'ɛ̃'; adv = m[1].length; }
          else if ((m = /^(oin)(?![aeiouyn])/.exec(rest))) { ph = 'wɛ̃'; adv = 3; }
          else if ((m = /^(ien)(?![aeiouyn])/.exec(rest))) { ph = 'jɛ̃'; adv = 3; }
          else if ((m = /^(in|im)(?![aeiouyâéèêîôûàù]|n|m)/.exec(rest))) { ph = 'ɛ̃'; adv = 2; }
          else if ((m = /^(an|am|en|em)(?![aeiouyâéèêîôûàù]|n|m)/.exec(rest))) { ph = 'ɑ̃'; adv = 2; }
          else if ((m = /^(on|om)(?![aeiouyâéèêîôûàù]|n|m)/.exec(rest))) { ph = 'ɔ̃'; adv = 2; }
          else if ((m = /^(un|um)(?![aeiouyâéèêîôûàù]|n|m)/.exec(rest))) { ph = 'œ̃'; adv = 2; }
          else if (/^eau/.test(rest)) { ph = 'o'; adv = 3; }
          else if (/^oeu/.test(rest)) { ph = (consAfter(3) && !/^(oeuvre)/.test(rest)) ? 'œ' : 'ø'; if (/^oeur/.test(rest)) ph = 'œ'; adv = 3; }
          else if (/^(au)/.test(rest)) { ph = 'o'; adv = 2; }
          else if (/^(ou|où|oû)/.test(rest)) { ph = 'u'; adv = 2; }
          else if (/^(oi|oî)/.test(rest)) { ph = 'wa'; adv = 2; }
          else if (/^(ai|aî|ei)/.test(rest)) { ph = (endOf(2) || (n === i + 3 && /[st]$/.test(s))) ? 'ɛ' : 'ɛ'; adv = 2; }
          else if (/^eu/.test(rest)) { ph = (consAfter(2) && !/^eu[sx]?$/.test(rest) && !/^eu[sz]e/.test(rest)) ? 'œ' : 'ø'; if (/^eus?$/.test(rest) || /^eu[sz]e?s?$/.test(rest)) ph = 'ø'; adv = 2; }
          else if (/^(ui)/.test(rest)) { ph = 'ɥi'; adv = 2; }
          else if (/^(oy)(?=[aeiou])/.test(rest)) { ph = 'waj'; adv = 2; }
          else if (c === 'y') { ph = isv(nx) ? 'j' : 'i'; if (!out.length && isv(nx)) ph = 'j'; }
          else if (c === 'a' || c === 'à' || c === 'â' || c === 'ä') ph = 'a';
          else if (c === 'é') ph = 'e';
          else if (c === 'è' || c === 'ê' || c === 'ë') ph = 'ɛ';
          else if (c === 'i' || c === 'î' || c === 'ï') ph = (isv(nx) && !/^(ie|ia|io|iu|ï)/.test(rest.slice(0, 1) + '') && false) ? 'j' : (isv(nx) && nx !== 'e' && !(nx === 'é' || nx === 'è') ? 'j' : (isv(nx) ? 'j' : 'i'));
          else if (c === 'o' || c === 'ô' || c === 'ö') { ph = (c === 'ô') ? 'o' : ((nx === 's' && endOf(2)) || endOf(1) ? 'o' : (nx === 'z' ? 'o' : (consAfter(1) ? 'ɔ' : 'o'))); }
          else if (c === 'u' || c === 'ù' || c === 'û' || c === 'ü') ph = 'y';
          else if (c === 'e') {
            if (endOf(1)) { ph = ''; if (n === 1) ph = 'ə'; }
            else if (nx === 's' && endOf(2) && n > 2) ph = '';
            else if (nx === 'r' && endOf(2)) { ph = 'e'; adv = 2; }
            else if (nx === 'z' && endOf(2)) { ph = 'e'; adv = 2; }
            else if ((nx === 't' || nx === 'd') && endOf(2)) { ph = nx === 't' ? 'ɛ' : 'e'; adv = 2; if (nx === 'd') { } }
            else if (consAfter(1) && consAfter(2) && !/[lr]/.test(n2) ) ph = 'ɛ';
            else if (consAfter(1) && n2 && consAfter(2) && /[lr]/.test(n2) && nx !== n2) ph = 'ə';
            else if (consAfter(1) && endOf(2)) ph = 'ɛ';
            else if (consAfter(1) && nx === n2) ph = 'ɛ';
            else if (consAfter(1) && (nx === 'x')) ph = 'ɛ';
            else ph = 'ə';
          }
          else ph = c;
          if (!/^(an|am|en|em|in|im|on|om|un|um|ain|ein|yn|ym|oin|ien)/.test(rest) || adv === 1) { }
          out.push({ v: 1, ph: ph }); i += adv; continue;
        }
        switch (c) {
          case 'c': if (nx === 'h') { ph = 'ʃ'; adv = 2; } else if ('eiyéèêî'.indexOf(nx) >= 0 && nx) ph = 's'; else if (nx === 'c') { ph = ('eiyéèê'.indexOf(n2) >= 0 && n2) ? 'ks' : 'k'; adv = 2; } else if (nx === 'k') { ph = 'k'; adv = 2; } else ph = endOf(1) && /[aeiouyé]/.test(s[i - 1] || '') && false ? '' : 'k'; if (endOf(1) && out.length > 1 && !isvPrev() ) ph = ''; break;
          case 'ç': ph = 's'; break;
          case 'g': if (nx === 'n') { ph = 'ɲ'; adv = 2; } else if ('eiyéèê'.indexOf(nx) >= 0 && nx) ph = 'ʒ'; else if (nx === 'u' && 'eiyéèê'.indexOf(n2) >= 0 && n2) { ph = 'ɡ'; adv = 2; } else ph = (endOf(1) && out.length > 1) ? '' : 'ɡ'; break;
          case 'h': ph = ''; break;
          case 'j': ph = 'ʒ'; break;
          case 'k': ph = 'k'; break;
          case 'q': ph = 'k'; if (nx === 'u') adv = 2; break;
          case 'p': if (nx === 'h') { ph = 'f'; adv = 2; } else ph = (endOf(1) && out.length > 1) ? '' : 'p'; break;
          case 'r': ph = 'ʁ'; if (nx === 'r') adv = 2; break;
          case 's': if (nx === 's') { ph = 's'; adv = 2; } else if (endOf(1) && out.length > 1) ph = ''; else if (out.length && out[out.length - 1].v && isv(nx) ) ph = 'z'; else ph = 's'; break;
          case 't': if (nx === 'h') { ph = 't'; adv = 2; } else if (nx === 'i' && n2 === 'o' && out.length) { ph = 's'; } else if (nx === 't') { ph = 't'; adv = 2; } else ph = (endOf(1) && out.length > 1) ? '' : 't'; break;
          case 'd': ph = (endOf(1) && out.length > 1) ? '' : 'd'; if (nx === 'd') adv = 2; break;
          case 'x': ph = endOf(1) && out.length > 1 ? '' : ((out.length === 0 && isv(nx)) || (out.length === 1 && s[0] === 'e' && isv(nx)) ? 'ɡz' : 'ks'); break;
          case 'z': ph = endOf(1) && out.length > 1 ? '' : 'z'; break;
          case 'w': ph = 'v'; break;
          case 'l': if (nx === 'l') { var pv = out.length && out[out.length - 1]; ph = (pv && pv.ph === 'i' && !/^(ville|mille|tranquille)/.test(s)) ? 'j' : 'l'; if (pv && pv.ph === 'i' && ph === 'j') { out.pop(); out.push({ v: 1, ph: 'i' }); } adv = 2; } else ph = 'l'; break;
          case 'm': ph = 'm'; if (nx === 'm') adv = 2; break;
          case 'n': ph = 'n'; if (nx === 'n') adv = 2; break;
          case 'b': ph = 'b'; if (nx === 'b') adv = 2; break;
          case 'f': ph = 'f'; if (nx === 'f') adv = 2; break;
          case 'v': ph = 'v'; break;
          default: ph = c;
        }
        out.push({ v: 0, ph: ph }); i += adv;
      }
      function isvPrev() { return false; }
      // nasal-vowel fix: "ɛ̃" etc. are multi-char; stress goes before the last vowel group
      var idx = -1, j; for (j = out.length - 1; j >= 0; j--) if (out[j].v && out[j].ph) { idx = j; break; }
      var str = out.map(function (o, k) { return (k === idx ? 'ˈ' : '') + o.ph; }).join('');
      return str;
    } };
    function stressLast(e) { var m = /([aeiouyøœɛɔɑ̃̃]+)(?=[^aeiouyøœɛɔɑ̃̃]*$)/.exec(e); return m ? e.slice(0, m.index) + 'ˈ' + e.slice(m.index) : e; }
  })();

  // ---------- Indonesian ----------
  (function () {
    var TAL = /^(bebek|meja|sore|capek|sate|tempe|lele|tante|nenek|kakek|kolega|model|modern|konser|paket|tiket|presiden|hotel|kafe|periode|tema|teks|pesta|desa|daerah|merah|lewat|pena|belok|tenda|level|elemen|kue|kode|mode|ide|tape|toge|onde|bemo|cek|enak|enam|ekor|emas|empat|era|es|ember|rem|seks|sen|se|ke|de)$/;
    var PEP = /^(ber|bel|be|mem|men|meng|meny|me|per|pel|pe|pem|pen|peng|ter|te|se|ke|de)(?=[^aeiou])/;
    G.langs.id = { word: function (w) {
      w = w.replace(/[^a-z']/g, '').replace(/'/g, ''); if (!w) return ''; var out = [], nuc = [], i = 0, n = w.length; var tal = TAL.test(w);
      function pushV(s) { nuc.push(out.length); out.push(s); }
      var vcount = (w.match(/[aeiou]/g) || []).length, vi = 0;
      while (i < n) {
        var c = w[i], nx = w[i + 1] || '', n2 = w[i + 2] || '', a = 1, p = null;
        if ('aeiou'.indexOf(c) >= 0) {
          vi++;
          if (c === 'e') { var finalSyl = vi === vcount; var pep = !tal && (vcount === 1 || !finalSyl || false); if (!tal && finalSyl && vcount > 1) pep = false; if (!tal && vcount > 1 && !finalSyl) pep = true; if (!tal && vcount > 1 && finalSyl && /[^aeiou]$/.test(w) === false) pep = false;
            if (!tal && vcount > 1 && finalSyl) pep = false; if (!tal && vcount === 1) pep = true;
            if (vcount > 1 && vi === 1 && PEP.test(w) && /^(ber|bel|be|me|mem|men|meng|meny|per|pel|pe|ter|te|se|ke|de)/.test(w) && !tal) pep = true;
            pushV(pep ? 'ə' : 'e'); i++; continue; }
          if (c === 'a' && (nx === 'i' || nx === 'u') && !/[aeiou]/.test(n2)) { pushV(nx === 'i' ? 'aɪ' : 'aʊ'); vi++; i += 2; continue; }
          if (c === 'o' && nx === 'i' && !/[aeiou]/.test(n2)) { pushV('ɔɪ'); vi++; i += 2; continue; }
          pushV(c); i++; continue;
        }
        if (c === 'n' && nx === 'g' && n2 === 'g') { p = 'ŋɡ'; a = 3; } else if (c === 'n' && nx === 'g') { p = 'ŋ'; a = 2; } else if (c === 'n' && nx === 'y') { p = 'ɲ'; a = 2; } else if (c === 's' && nx === 'y') { p = 'ʃ'; a = 2; } else if (c === 'k' && nx === 'h') { p = 'x'; a = 2; } else if (c === 'g' && nx === 'h') { p = 'ɣ'; a = 2; }
        else { p = { c: 'ʧ', j: 'ʤ', q: 'k', x: 'ks', y: 'j', g: 'ɡ' }[c]; if (p === undefined) p = c; }
        if (c === 'k' && i === n - 1) p = 'ʔ'.length ? 'k' : 'k';
        out.push(p); i += a;
      }
      var k = nuc.length, sIdx = k > 1 ? k - 2 : 0; if (k === 1 && /^(yang|di|ke|dan|si)$/.test(w)) sIdx = -1; if (k > 1) { var ni = nuc[sIdx]; if (out[ni] === 'ə') sIdx = k - 1; }
      if (sIdx >= 0 && nuc[sIdx] !== undefined) out.splice(nuc[sIdx], 0, 'ˈ');
      return out.join('');
    } };
  })();
})(typeof window !== 'undefined' ? window : globalThis);
