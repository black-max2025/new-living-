// Reading dock for every ordinary book (converted PDF/Word, EPUB, translated copies):
// continuous listening, guided reading, page ("book") mode and typography.
// Injected after reader.js into the book frame. Template books (their own engine) are left alone.
(function () {
  'use strict';
  var LI = window.__LI || {}; if (LI.tpl) return;
  var D = document, root = D.documentElement;
  var P = function (m) { m.liBook = 1; try { parent.postMessage(m, '*'); } catch (e) {} };
  var T = function (a, e) { try { if (parent && typeof parent.T === 'function') return parent.T(a, e); } catch (x) {} return (LI.ui || 'ar') === 'ar' ? a : e; };
  var GS = null; try { GS = window.__liGS || parent.localStorage; } catch (e) {}   // isolated frame (Android): __liGS is the page-mediated store of the reader settings only
  var G = {}; try { G = JSON.parse(GS.getItem('li-dock') || '{}') || {}; } catch (e) {}
  function saveG() { try { GS.setItem('li-dock', JSON.stringify(G)); } catch (e) {} }
  function bget(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function bset(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function SSf() { return window.speechSynthesis; }
  var RD = function () { return window.__liRd || {}; };

  // ---------- styles ----------
  var css = D.createElement('style'); css.id = 'li-dock-css';
  css.textContent = [
    '.li-dock{position:fixed;left:50%;bottom:calc(10px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483001;display:flex;gap:2px;background:var(--li-surf,rgba(251,247,236,.97));color:var(--li-ink,#14262e);border:1px solid var(--li-line,#d9cdb0);border-radius:26px;box-shadow:var(--li-shade,0 6px 22px rgba(0,0,0,.26));padding:4px 6px;font:13px "Segoe UI",Tahoma,sans-serif;direction:ltr;transition:opacity .25s,transform .25s}',
    '.li-dock.min{opacity:.0;pointer-events:none;transform:translateX(-50%) translateY(14px)}',
    '.li-dock button,.li-pn button,.li-pn select{font:inherit;color:inherit;border:0;background:transparent;cursor:pointer}',
    '.li-dock>button{width:42px;height:40px;border-radius:20px;display:flex;align-items:center;justify-content:center}',
    '.li-dock>button.on{background:var(--li-acc,#14262e);color:var(--li-onacc,#fbf7ec)}.li-dock svg,.li-pn svg{margin:0;max-width:none;border-radius:0;display:block}.li-dock svg{width:21px;height:21px;min-width:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '.li-handle{position:fixed;left:50%;bottom:0;transform:translateX(-50%);z-index:2147483000;width:64px;height:18px;opacity:.0}',
    '.li-pn{position:fixed;left:50%;bottom:calc(66px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483001;box-sizing:border-box;width:min(94vw,420px);max-height:60vh;overflow:auto;background:var(--li-card,#fbf7ec);color:var(--li-ink,#14262e);border:1px solid var(--li-line,#d9cdb0);border-radius:16px;box-shadow:var(--li-shade,0 8px 28px rgba(0,0,0,.3));padding:12px;font:13px "Segoe UI",Tahoma,sans-serif;display:none}',
    '.li-pn.on{display:block}.li-pn h4{margin:10px 0 6px;font-size:12px;opacity:.7;font-weight:600}.li-pn h4:first-child{margin-top:0}',
    '.li-pn .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.li-pn .row.c{justify-content:center}',
    '.li-pn .ch{padding:7px 11px;border-radius:14px;border:1px solid var(--li-line,#d9cdb0);background:var(--li-btn,#fff)}.li-pn .ch.on{background:var(--li-acc,#14262e);color:var(--li-onacc,#fbf7ec);border-color:var(--li-ink,#14262e)}',
    '.li-pn .big{width:46px;height:46px;border-radius:23px;background:var(--li-acc,#14262e);color:var(--li-onacc,#fbf7ec);display:flex;align-items:center;justify-content:center}',
    '.li-pn .big svg,.li-pn .sm svg{width:22px;height:22px;fill:currentColor;stroke:none}',
    '.li-pn .sm{width:40px;height:40px;border-radius:20px;border:1px solid var(--li-line,#d9cdb0);background:var(--li-btn,#fff);display:flex;align-items:center;justify-content:center}',
    '.li-pn select{width:100%;padding:8px;border:1px solid var(--li-line,#d9cdb0);border-radius:10px;background:var(--li-btn,#fff)}',
    '.li-pn .hint{font-size:12px;opacity:.75;line-height:1.5;margin-top:6px}.li-pn input[type=range]{width:100%}',
    '.li-fl{max-height:150px;overflow:auto;border:1px solid var(--li-bd,#ddd);border-radius:10px;margin:6px 0}.fo{display:block;width:100%;text-align:start;padding:7px 10px;border:0;background:none;color:inherit;font:inherit;cursor:pointer;min-height:36px}.fo.on{background:var(--li-on,rgba(120,120,120,.2));font-weight:700}.li-pv{margin:8px 0;padding:10px;border:1px solid var(--li-bd,#ddd);border-radius:10px;line-height:1.7}.row.vol{align-items:center;gap:6px}'+
    '.li-now{margin-top:10px;padding:8px 10px;border-radius:12px;background:var(--li-btn,#fff);border:1px solid var(--li-line,#d9cdb0)}.li-nowt{font-size:12.5px;line-height:1.5;max-height:3.1em;overflow:hidden}.li-nowbar{height:4px;border-radius:3px;background:var(--li-line,#d9cdb0);margin-top:8px;overflow:hidden}.li-nowbar i{display:block;height:100%;background:var(--li-acc,#14262e);border-radius:3px}',
    '::highlight(li-sent){background:rgba(255,196,64,.30);color:inherit}::highlight(li-word){background:rgba(255,140,0,.62);color:inherit}',
    '.li-speak{background:rgba(255,196,64,.34)!important;box-shadow:0 0 0 4px rgba(255,196,64,.34)!important;border-radius:4px}',
    '.li-ms{position:fixed;left:0;right:0;z-index:2147482990;background:rgba(10,14,18,.62);touch-action:pan-y}',
    '.li-pg{position:fixed;left:50%;bottom:calc(58px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147482990;font:12px "Segoe UI",Tahoma,sans-serif;background:rgba(20,38,46,.8);color:#fff;padding:2px 10px;border-radius:10px;pointer-events:none}',
    'html.li-paged{overflow:hidden!important;height:100%!important}',
    'html.li-paged body{margin:0!important;height:100%!important;box-sizing:border-box!important;column-fill:auto!important;overflow:hidden!important;max-width:none!important;width:auto!important;position:static!important}',
    'html.li-paged body img,html.li-paged body svg,html.li-paged body video,html.li-paged body table{max-width:100%!important;max-height:86%!important;object-fit:contain;break-inside:avoid}',
    'html.li-paged body p,html.li-paged body li,html.li-paged body blockquote{orphans:2;widows:2}'
  ].join('\n');
  D.head.appendChild(css);

  var ICON = {
    listen: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 010 7"/><path d="M19 6a8.5 8.5 0 010 12"/></svg>',
    guide: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 18h16"/><rect x="4" y="10" width="16" height="4" rx="1"/></svg>',
    book: '<svg viewBox="0 0 24 24"><path d="M12 6c-2-1.5-5-2-8-1.5V18c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5C17 4 14 4.5 12 6z"/><path d="M12 6v13.5"/></svg>',
    fmt: '<svg viewBox="0 0 24 24"><path d="M4 19l5.5-14L15 19M6 14h7"/><path d="M17 8h4M19 8v11"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><path d="M6 6h12v12H6z"/></svg>', prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>', next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
    vol: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 010 7"/></svg>', mute: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M12 6l8 10H4z"/></svg>', down: '<svg viewBox="0 0 24 24"><path d="M12 18L4 8h16z"/></svg>'
  };

  // ---------- helpers ----------
  var SEL = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,figcaption,pre,td,th';
  var units = [];
  function ctext(e) { return (e.textContent || '').replace(/\s+/g, ' ').trim(); }
  function nwords(t) { return t ? t.split(/\s+/).filter(Boolean).length : 0; }
  function collect() {
    units = [].filter.call(D.body.querySelectorAll(SEL), function (e) { return !e.closest('.li-ui,script,style,nav,#li-tr-ui,.li-dock,.li-pn') && !e.querySelector(SEL) && ctext(e).length > 1; });
    if (units.length < 3) units = [].filter.call(D.body.querySelectorAll('div,section,article'), function (e) { if (e.closest('.li-ui,.li-dock,.li-pn,#li-tr-ui') || e.querySelector(SEL + ',div')) return false; return ctext(e).length > 1; });
    return units;
  }
  function visible(e) { var r = e.getBoundingClientRect(); return r.bottom > 40 && r.top < innerHeight - 70 && r.right > 0 && r.left < innerWidth; }
  function firstVisible() { collect(); for (var i = 0; i < units.length; i++) if (visible(units[i])) return i; return 0; }
  function isRtl() { try { return getComputedStyle(D.body).direction === 'rtl'; } catch (e) { return false; } }
  function btn(h, cls, id) { return '<button' + (id ? ' id="' + id + '"' : '') + (cls ? ' class="' + cls + '"' : '') + '>' + h + '</button>'; }

  // ---------- dock + panels ----------
  var dock = D.createElement('div'); dock.className = 'li-ui li-dock';
  dock.innerHTML = btn(ICON.listen, '', 'dkL').replace('<button', '<button aria-label="' + T('استماع', 'Listen') + '" title="' + T('استماع', 'Listen') + '"') +
    btn(ICON.guide, '', 'dkG').replace('<button', '<button aria-label="' + T('القراءة الموجهة', 'Guided reading') + '" title="' + T('القراءة الموجهة', 'Guided reading') + '"') +
    btn(ICON.book, '', 'dkB').replace('<button', '<button aria-label="' + T('وضع الكتاب', 'Book mode') + '" title="' + T('وضع الكتاب', 'Book mode') + '"') +
    btn(ICON.fmt, '', 'dkF').replace('<button', '<button aria-label="' + T('التنسيق', 'Formatting') + '" title="' + T('التنسيق', 'Formatting') + '"');
  var pn = D.createElement('div'); pn.className = 'li-ui li-pn'; pn.setAttribute('dir', (LI.ui || 'ar') === 'ar' ? 'rtl' : 'ltr');
  var handle = D.createElement('div'); handle.className = 'li-ui li-handle';
  function mount() { D.body.appendChild(dock); D.body.appendChild(pn); D.body.appendChild(handle); }
  var cur = '', hideT = null;
  function wake() { dock.classList.remove('min'); clearTimeout(hideT); hideT = setTimeout(function () { if (!cur && !S.on && !GD.on) dock.classList.add('min'); }, 4500); }
  ['touchstart', 'mousemove', 'keydown', 'click'].forEach(function (e) { addEventListener(e, function (ev) { if (e === 'mousemove' && ev.clientY < innerHeight - 140) return; wake(); }, { passive: true, capture: true }); });
  handle.addEventListener('click', wake); handle.addEventListener('touchstart', wake, { passive: true });
  function open(name) { cur = cur === name ? '' : name; render(); wake(); }
  // The Windows shell keeps the computer from suspending the app while a voice reads (liDesk.awake, driven by the library page on 'speak-state').
  // On the phone this message comes from the native speech shim; here (Chromium speechSynthesis) the dock reports the state itself.
  var spkLast = false;
  function reportSpk() { var on = !!(S.on && !S.paused); if (NATIVE_TTS || on === spkLast) return; spkLast = on; P({ type: 'speak-state', on: on }); }
  function render() {
    reportSpk();
    ['L', 'G', 'B', 'F'].forEach(function (k) { dock.querySelector('#dk' + k).classList.toggle('on', cur === k || (k === 'L' && S.on) || (k === 'G' && GD.on) || (k === 'B' && PG.on)); });
    pn.classList.toggle('on', !!cur); if (!cur) return;
    pn.innerHTML = cur === 'L' ? panelL() : cur === 'G' ? panelG() : cur === 'B' ? panelB() : panelF();
  }
  dock.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; if (b.id === 'dkL') open('L'); else if (b.id === 'dkG') open('G'); else if (b.id === 'dkB') open('B'); else if (b.id === 'dkF') open('F'); });
  pn.addEventListener('click', function (e) { var b = e.target.closest('[data-a]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT') return; act(b.dataset.a, b.dataset.v); });
  pn.addEventListener('change', function (e) { var s = e.target.closest('[data-a]'); if (s && s.type !== 'range') act(s.dataset.a, s.value); });
  pn.addEventListener('input', function (e) { var s = e.target.closest('input[data-a]'); if (s) act(s.dataset.a, s.value); });
  var chip = function (a, v, label, on) { return '<button class="ch' + (on ? ' on' : '') + '" data-a="' + a + '" data-v="' + v + '">' + label + '</button>'; };

  // ---------- listening ----------
  // Reader volume: a multiplier 0..1 applied to the speech itself (never above what the device / system volume allows), kept in the reader settings under the same 'vol' key the PDF player uses,
  // and independent of anything in the app's own interface. Mute keeps reading (position, highlighting and guided band go on) and just silences it.
  function effBase() { return G.vol == null ? 1 : Math.max(0, Math.min(1, +G.vol)); }
  function effVol() { return G.mute ? 0 : effBase(); }
  var volT = null;
  function volApply(fromSlider) {
    if (S.on && S.neural && NV.pl && NV.pl.setVolume) { try { NV.pl.setVolume(effVol()); } catch (e) {} }          // neural voice: takes effect at once, nothing restarts
    else if (S.on && !S.paused) { clearTimeout(volT); volT = setTimeout(function () { S.tok++; cancelSpeech(); speakUnit(S.i, S.k); }, fromSlider ? 260 : 60); }   // system voice: the volume belongs to each spoken piece, so the current piece is re-issued at the same place
    var pct = Math.round((G.mute ? 0 : effBase()) * 100), lb = D.getElementById('li-volv'); if (lb) lb.textContent = G.mute ? T('مكتوم', 'Muted') : pct + '%';
  }
  function volRow() {
    var pct = Math.round(effBase() * 100);
    return '<h4>' + T('مستوى الصوت', 'Volume') + ': <span id="li-volv">' + (G.mute ? T('مكتوم', 'Muted') : pct + '%') + '</span></h4><div class="row vol">' + btn(G.mute || pct === 0 ? ICON.mute : ICON.vol, 'sm', '').replace('<button', '<button data-a="vmute" aria-pressed="' + (G.mute ? 'true' : 'false') + '" aria-label="' + (G.mute ? T('إلغاء الكتم', 'Unmute') : T('كتم الصوت', 'Mute')) + '" title="' + (G.mute ? T('إلغاء الكتم', 'Unmute') : T('كتم الصوت', 'Mute')) + '"') + btn('−', 'sm', '').replace('<button', '<button data-a="voldn" aria-label="' + T('خفض الصوت', 'Volume down') + '"') + '<input type="range" min="0" max="100" step="1" value="' + (G.mute ? 0 : pct) + '" data-a="vol" aria-label="' + T('مستوى الصوت', 'Volume') + '" style="flex:1;min-width:90px">' + btn('+', 'sm', '').replace('<button', '<button data-a="volup" aria-label="' + T('رفع الصوت', 'Volume up') + '"') + '</div>';
  }
  var S = { on: false, paused: false, i: 0, k: 0, tok: 0, stop: Infinity };
  var TP = function () { try { return window.liTtsPrep || (parent && parent.liTtsPrep) || null; } catch (e) { return window.liTtsPrep || null; } };  // text preparation shared with the PDF audiobook player (tts-prep.js)
  function chunks(t) {
    var P = TP(); if (P) { var pc = P.chunks(t); return pc.length ? pc : [t]; }
    var out = [], re = /[^.!?؟۔…\n]+[.!?؟۔…]*\s*/g, m, cur2 = '';
    while ((m = re.exec(t))) { var s = m[0]; while (s.length > 240) { var cut = s.lastIndexOf(' ', 220); if (cut < 80) cut = 220; if (cur2) { out.push(cur2); cur2 = ''; } out.push(s.slice(0, cut)); s = s.slice(cut); } if ((cur2 + s).length > 220 && cur2) { out.push(cur2); cur2 = s; } else cur2 += s; }
    if (cur2.trim()) out.push(cur2); return out.length ? out : [t];
  }
  function voices() { try { return SSf() ? SSf().getVoices() || [] : []; } catch (e) { return []; } }
  function langOf(t) { var P = TP(); if (P) return P.lang(t, (root.getAttribute('lang') || 'en').slice(0, 2).toLowerCase()); return /[؀-ۿ]/.test(t) ? 'ar' : ((root.getAttribute('lang') || 'en').slice(0, 2).toLowerCase()); }
  function voiceFor(lang) {
    var P = TP(); if (P) return P.pickVoice(voices(), lang, G.voice);
    var vs = voices().filter(function (v) { return (v.lang || '').toLowerCase().indexOf(lang) === 0; }); if (!vs.length) return null;
    var pick = G.voice && vs.filter(function (v) { return v.name === G.voice; })[0]; if (pick) return pick;
    vs.sort(function (a, b) { var sa = (/natural|online/i.test(a.name) ? 2 : 0) + (a.localService ? 1 : 0), sb = (/natural|online/i.test(b.name) ? 2 : 0) + (b.localService ? 1 : 0); return sb - sa; }); return vs[0];
  }
  function mark(el) { [].forEach.call(D.querySelectorAll('.li-speak'), function (x) { x.classList.remove('li-speak'); }); if (el) { el.classList.add('li-speak'); if (GD.on && GD.voice) { var ix = units.indexOf(el); if (ix >= 0 && (ix !== GD.i || GD.off)) { GD.i = ix; GD.off = 0; gShow(); } } else reveal(el); } }
  function reveal(el) {
    if (PG.on) { PG.toEl(el); return; }
    var r = el.getBoundingClientRect(); if (r.top < 70 || r.bottom > innerHeight - 130) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); } }
  }
  // Many sentences are handed to the speech engine ahead of time, so reading goes on by itself even when the page is frozen
  // by the phone (screen off / another app open). The page only follows along (highlight, position) when it is awake.
  // Phone (native batching: Speaker.java takes the whole rest of the book): unlimited. Windows / Chromium speechSynthesis: a small bounded queue,
  // refilled as each piece ends, so pause / stop / cancel act at once and the engine never holds thousands of utterances.
  // The Windows shell also defines window.LiNative (translation), so the test is the native speech entry point, not the object itself.
  var NATIVE_TTS = false; try { var NN = window.LiNative || (parent && parent.LiNative); NATIVE_TTS = !!(NN && typeof NN.speakBatch === 'function'); } catch (e) {}
  var LOOK = NATIVE_TTS ? 1e6 : 6;
  function speakUnit(i, k0) {
    if (!SSf()) { S.on = false; render(); return; }
    var tok = ++S.tok, Q = { ni: i, nk: k0 || 0, out: 0, cache: {} }, shown = -1;
    function cs(ix) { return Q.cache[ix] || (Q.cache[ix] = (function () { var t = ctext(units[ix]); return { t: t, lang: langOf(t), c: chunks(t) }; })()); }
    function top() {
      if (tok !== S.tok || !S.on) return;
      while (Q.out < LOOK && Q.ni < units.length && Q.ni <= S.stop) {
        var ix = Q.ni, info = cs(ix);
        if (Q.nk >= info.c.length) { Q.ni++; Q.nk = 0; continue; }
        (function (ix, k, info) {
          var u = new SpeechSynthesisUtterance(info.c[k]); u.__g = ix; var cl = TP() ? TP().lang(info.c[k], info.lang) : info.lang; u.lang = cl === 'ar' ? 'ar-SA' : cl; u.rate = G.rate || 1; u.volume = effVol(); var v = voiceFor(cl); if (v) { u.voice = v; u.lang = v.lang; }
          var last = k === info.c.length - 1, fin = false;
          u.onstart = function () { if (tok !== S.tok || !S.on) return; S.i = ix; S.k = k; if (shown !== ix) { shown = ix; mark(units[ix]); if (cur === 'L' && pn.classList.contains('on')) { var q = pn.querySelector('.li-now'); if (q) render(); } } };
          function done() { if (fin) return; fin = true; Q.out--; if (tok !== S.tok || !S.on) return; if (last) bset('li-spk', String(ix + 1)); top(); }
          u.onend = done;
          u.onerror = function (e) { if (e && (e.error === 'interrupted' || e.error === 'canceled')) return; done(); };
          Q.out++; try { SSf().speak(u); } catch (e) { Q.out--; endSpeak(); }
        })(ix, Q.nk, info); Q.nk++;
        if (tok !== S.tok || !S.on) return;
      }
      if (Q.out <= 0 && (Q.ni >= units.length || Q.ni > S.stop)) endSpeak(true);
    }
    S.i = i; mark(units[i]); shown = i; top();
  }
  function cancelSpeech() { try { SSf() && SSf().cancel(); } catch (e) {} }
  function endSpeak(done) { neuralStop(); S.on = false; S.paused = false; S.tok++; cancelSpeech(); mark(null); if (done) { bset('li-spk', '0'); if (S.stop === Infinity && !XP.on) { XP.offer = true; XP.msg = ''; cur = 'L'; } } render(); }
  // ---------- Neural voice (optional, off by default). The voice the user picks is kept per language; models stay loaded in memory ----------
  var NV = { tok: 0, ctx: null, pl: null, use: null, msg: '', st: '', dl: {}, N: null, bits: {} };
  var XPW = false; // WAV only when the user chooses it
  var XP = { on: false, done: 0, total: 0, msg: '', ctl: null, ok: false, offer: false };
  var LANG_NAME = { ar: 'العربية', en: 'English', fr: 'Français', es: 'Español', it: 'Italiano', id: 'Indonesia' };
  var NT_SAMPLE = { en: 'Hello, this is a preview of this voice.', fr: 'Bonjour, ceci est un aperçu de cette voix.', es: 'Hola, esta es una muestra de esta voz.', it: 'Ciao, questa è un’anteprima di questa voce.', id: 'Halo, ini adalah contoh suara ini.', ar: 'مرحبا، هذه تجربة لهذا الصوت.' };
  function loadNT() {
    if (NV.N) return Promise.resolve(NV.N); var L = null; try { L = parent.liNtLoad; } catch (e) {} L = L || window.liNtLoad;
    if (!L) return Promise.reject(new Error('neural scripts missing')); return L().then(function (N) { NV.N = N; return N; });
  }
  function bookLang() { var u = null; for (var i = 0; i < units.length && i < 40; i++) if (ctext(units[i]).length > 20) { u = units[i]; break; } return (langOf(ctext(u || units[0] || { textContent: '' })) || 'en').slice(0, 2); }
  function neuralStop() {
    NV.tok++; if (NV.pl) { try { NV.pl.stop(); } catch (e) {} NV.pl = null; }
    if (NV.use && NV.N) { NV.N.packs.inUse(NV.use, false); } NV.use = null; S.neural = false;
    try { if (NV.N && NV.N.hl) NV.N.hl.clear(window); } catch (e) {}
  }
  function errText(err) { var m = err && (err.message || err.code); return m ? ' (' + String(m).replace(/[<&]/g, '').slice(0, 140) + ')' : ''; }
  function neuralFail(code, err, from) {
    var at = NV.pl ? NV.pl.pos().i : from; neuralStop(); S.on = false; S.paused = false; S.tok++; mark(null); NV.st = ''; cur = 'L';
    if (code === 'nolang' || code === 'nopack' || code === 'nosimd') {
      // no neural voice exists / was downloaded for this book language: say so and read with the browser voice (never with another language's neural voice)
      var msg = code === 'nosimd' ? T('الصوت العصبي غير متاح على هذا الجهاز: مكوّن WebView قديم ولا يدعم WebAssembly SIMD. حدّث «Android System WebView» من المتجر. سيُستخدم صوت المتصفح.', 'Neural voices are not available on this device: its WebView is too old (no WebAssembly SIMD). Update Android System WebView in the store. The browser voice is used.') : code === 'nolang' ? T('لا يوجد صوت عصبي للغة هذا الكتاب. سيُستخدم صوت المتصفح.', 'No neural voice exists for this book language. The browser voice is used.') : T('حزمة الصوت لهذه اللغة غير منزّلة. سيُستخدم صوت المتصفح.', 'The voice pack for this language is not downloaded. The browser voice is used.');
      var hasBV = false; try { hasBV = NATIVE_TTS || !!voiceFor(bookLang()); } catch (e) {}
      if (hasBV && SSf()) { NV.msg = msg; startBrowser(at); return; }
      NV.msg = msg.replace(/ ?(سيُستخدم|The browser voice is used\.).*$/, '') + ' ' + T('ولا يوجد صوت في المتصفح لهذه اللغة أيضًا. توقفت القراءة.', 'No browser voice exists for this language either. Reading stopped.'); render(); return;
    }
    // a neural engine that was supposed to work failed: show the real reason and stop (no silent switch to the browser voice)
    NV.msg = T('تعذّر تشغيل الصوت العصبي. توقفت القراءة.', 'The neural voice failed. Reading stopped.') + errText(err); render();
  }
  function startNeural(from) {
    collect(); if (!units.length) return; if (GD.on && !GD.voice) stopGuide(); S.stop = Infinity;
    if (G.scope === 'ch') { var h = null; for (var j = from + 1; j < units.length; j++) if (/^H[1-3]$/.test(units[j].tagName)) { h = j; break; } if (h) S.stop = h - 1; }
    neuralStop(); cancelSpeech();
    var AC = window.AudioContext || window.webkitAudioContext; try { NV.ctx = NV.ctx || new AC(); NV.ctx.resume(); } catch (e) { neuralFail('run', e, from); return; }
    var my = ++NV.tok, lang = bookLang(), texts = {};
    S.on = true; S.paused = false; S.neural = true; S.i = from; NV.msg = ''; NV.st = T('جارٍ تحميل الصوت…', 'Loading voice…'); mark(units[from]); render(); wake();
    loadNT().then(function (N) { return N.glue.prepare(lang); }).then(function (x) {
      if (my !== NV.tok) return; var N = NV.N; NV.use = x.pack; N.packs.inUse(x.pack, true);
      NV.st = ''; NV.bits.timing = x.pack.indexOf('arbo') === 0 ? 'sentence' : 'phoneme'; var hl = N.hl.ok(window);
      NV.pl = N.player({ ctx: NV.ctx, engine: x.eng, voice: x.voice, speed: G.rate || 1, vol: effVol(), count: units.length, stopAt: S.stop, text: function (i) { return texts[i] || (texts[i] = ctext(units[i])); },
        hooks: {
          unit: function (i) { if (my !== NV.tok) return; S.i = i; S.k = 0; mark(units[i]); if (cur === 'L' && pn.classList.contains('on')) { var q = pn.querySelector('.li-now'); if (q) render(); } },
          chunk: function (i, s, e) { if (my !== NV.tok || !hl) return; N.hl.set(window, 'li-word', null); N.hl.set(window, 'li-sent', N.hl.range(units[i], s, e)); },
          word: function (i, s, e) { if (my !== NV.tok || !hl) return; N.hl.set(window, 'li-word', N.hl.range(units[i], s, e)); },
          done: function (i) { if (my === NV.tok) bset('li-spk', String(i + 1)); },
          end: function () { if (my === NV.tok) { endSpeak(true); } },
          error: function (e) { if (my === NV.tok) neuralFail('run', e, S.i); }
        } });
      render(); return NV.pl.start(from);
    }).catch(function (e) { if (my === NV.tok) neuralFail(e && (e.code === 'nolang' || e.code === 'nopack' || e.code === 'nosimd') ? e.code : 'run', e, from); });
  }
  function nvErrText(e) {
    var c = e && e.code, m = e && e.message ? ' (' + String(e.message).replace(/[<&]/g, '').slice(0, 140) + ')' : '';
    if (c === 'abort') return T('أُلغي التنزيل.', 'Download cancelled.');
    if (c === 'offline') return T('فشل التنزيل: لا يوجد اتصال بالإنترنت.', 'Download failed: no internet connection.');
    if (c === 'network') return T('فشل التنزيل: انقطع الاتصال بالخادم. اضغط إعادة المحاولة.', 'Download failed: the connection to the server broke. Press retry.') + m;
    if (c === 'timeout') return T('فشل التنزيل: الخادم لم يرسل بيانات لمدة طويلة.', 'Download failed: the server stopped sending data.') + m;
    if (c === 'http') return T('فشل التنزيل: ردّ الخادم برمز خطأ.', 'Download failed: the server answered with an error.') + m;
    if (c === 'host') return T('فشل التنزيل: عنوان غير مسموح به.', 'Download failed: address not allowed.') + m;
    if (c === 'invalid') return T('فشل التنزيل: وصلت صفحة أو ملف ناقص بدل ملف النموذج.', 'Download failed: a web page or an incomplete file arrived instead of the model.') + m;
    if (c === 'hash') return T('فشل التنزيل: الملف لا يطابق بصمته.', 'Download failed: the file did not match its checksum.') + m;
    if (c === 'storage') return T('فشل التنزيل: تعذّر الحفظ (مساحة أو صلاحيات).', 'Download failed: could not save it (space or permissions).') + m;
    return T('فشل التنزيل.', 'Download failed.') + errText(e);
  }
  function nvDownload(id) {
    var N = NV.N; if (!N || (NV.dl[id] && NV.dl[id].on)) return; var mb = (N.packs.size(id) / 1048576).toFixed(1) + ' MB';
    if (!confirm(T('هل تريد تنزيل حزمة الصوت؟ الحجم:', 'Download the voice pack? Size:') + ' ' + mb)) return;
    var ctl = new AbortController(), d = NV.dl[id] = { on: true, done: 0, total: N.packs.size(id), ctl: ctl, err: '' }, tm = 0;
    function soon() { if (tm) return; tm = setTimeout(function () { tm = 0; if (cur === 'L') render(); }, 350); }
    N.packs.install(id, function (a, b) { d.done = a; d.total = b || d.total; soon(); }, ctl.signal).then(function () { d.on = false; return N.glue.refresh(); }, function (e) { d.on = false; d.err = nvErrText(e); try { console.warn('neural install', id, e && e.code, e && e.message); } catch (x) {} }).then(function () { render(); }); render();
  }
  function nvDelete(id) {
    var N = NV.N; if (!N) return; if (N.packs.isInUse(id)) { NV.msg = T('هذه الحزمة مستخدمة في القراءة الحالية.', 'This pack is in use by the current reading.'); render(); return; }
    if (!confirm(T('هل تريد حذف حزمة الصوت هذه من الجهاز؟', 'Delete this voice pack from the device?'))) return;
    N.glue.release(id); N.packs.remove(id).then(function () { return N.glue.refresh(); }, function (e) { NV.msg = e && e.code === 'inuse' ? T('هذه الحزمة مستخدمة في القراءة الحالية.', 'This pack is in use by the current reading.') : nvErrText(e); }).then(function () { render(); });
  }
  function nvPreview() {
    var N = NV.N, lang = bookLang(); if (!N) return; var AC = window.AudioContext || window.webkitAudioContext; try { NV.ctx = NV.ctx || new AC(); NV.ctx.resume(); } catch (e) { return; }
    NV.st = T('جارٍ تحميل الصوت…', 'Loading voice…'); render();
    N.glue.prepare(lang).then(function (x) { return x.eng.synth(NT_SAMPLE[lang] || NT_SAMPLE.en, { voice: x.voice, speed: 1, first: true }); }).then(function (r) {
      NV.st = ''; render(); var b = NV.ctx.createBuffer(1, r.pcm.length, r.sr); b.copyToChannel(r.pcm, 0); var s = NV.ctx.createBufferSource(); s.buffer = b; s.connect(NV.ctx.destination); s.start();
    }).catch(function (e) { NV.st = ''; NV.msg = T('تعذّر تشغيل الصوت العصبي.', 'The neural voice failed.') + errText(e); render(); });
  }
  // chapters for the audiobook job: real headings only (h1, else h2, else h3); with none, plainly labelled sections of similar length
  function chapterList() {
    collect(); var lv = 0, idx = [], i;
    [1, 2, 3].some(function (L) { var a = []; for (i = 0; i < units.length; i++) if (units[i].tagName === 'H' + L) a.push(i); if (a.length >= 2) { lv = L; idx = a; return true; } return false; });
    var out = [], tx = units.map(ctext);
    function chars(a) { var n = 0; a.forEach(function (t) { n += t.length; }); return n; }
    if (!lv) { var cur = [], n = 0, k = 1; tx.forEach(function (t) { cur.push(t); n += t.length; if (n >= 15000) { out.push({ title: '', texts: cur, kind: 'section' }); cur = []; n = 0; } }); if (cur.length) { if (out.length && n < 3000) out[out.length - 1].texts = out[out.length - 1].texts.concat(cur); else out.push({ title: '', texts: cur, kind: 'section' }); } return { kind: 'sections', chapters: out }; }
    if (idx[0] > 0) out.push({ title: '', texts: tx.slice(0, idx[0]), kind: 'front' });
    idx.forEach(function (st, j) { var en = j + 1 < idx.length ? idx[j + 1] : units.length; out.push({ title: tx[st], texts: tx.slice(st, en), kind: 'chapter' }); });
    var m = []; out.forEach(function (c) { if (m.length && m[m.length - 1].small) { c.texts = m[m.length - 1].texts.concat(c.texts); if (!c.title) c.title = m[m.length - 1].title; m.pop(); } c.small = chars(c.texts) < 80; m.push(c); });
    m.forEach(function (c) { delete c.small; });
    return { kind: 'headings', chapters: m.filter(function (c) { return c.texts.length; }) };
  }
  // ---------- save the book as one audio file (neural voice, or the normal voice where the system can give audio data) ----------
  function bookTitle() { var t = ''; try { t = (D.title || (window.__LI && window.__LI.title) || '').trim(); } catch (e) {} return t || 'book'; }
  function exportBook() {
    if (XP.on) return; collect(); if (!units.length) return; var lang = bookLang(), list = [];
    for (var i = 0; i < units.length; i++) { var t = ctext(units[i]); if (t) list.push(t); }
    endSpeak(); XP = { on: true, done: 0, total: list.length, msg: '', ctl: new AbortController(), ok: false, offer: false }; cur = 'L'; render();
    var sink = null, N = null, tm = 0, k = 0;
    function soon() { if (tm) return; tm = setTimeout(function () { tm = 0; if (cur === 'L') render(); }, 400); }
    loadNT().then(function (n) { N = n; return N.exporter.source(lang, { neural: !!G.neural, voice: G.voice, rate: G.rate }); }).then(function (src) {
      return N.exporter.pickFormat(src.sr, XPW ? 'wav' : '').then(function (pk) { if (!pk) throw { code: 'nocodec' }; return N.exporter.sink(bookTitle(), pk.fmt).then(function (sk) { if (sk) sk.pick = pk; return sk; }); }).then(function (sk) {
        if (!sk) { XP.on = false; XP.msg = T('أُلغي الحفظ.', 'Saving was cancelled.'); render(); return; } sink = sk;
        return N.exporter.run({ sink: sk, pick: sk.pick, synth: src.synth, signal: XP.ctl.signal, total: list.length, next: function () { return Promise.resolve(k < list.length ? { text: list[k++] } : null); }, onProgress: function (d) { XP.done = d; soon(); } }).then(function (r) {
          return sk.close(true).then(function () {
            XP.on = false; XP.ok = !r.partial; var where = sk.path ? ' ' + sk.path : '';
            XP.msg = r.partial ? T('الملف الصوتي غير مكتمل: توقف عند الجزء', 'The audio file is incomplete: it stopped at part') + ' ' + r.at + '/' + list.length + errText({ message: r.error }) + ' — ' + T('يمكنك المحاولة مرة أخرى.', 'you can try again.') : T('تم حفظ الملف الصوتي:', 'Audio file saved:') + where; render();
          });
        });
      });
    }).catch(function (e) {
      XP.on = false; var c = e && e.code;
      if (sink) { try { sink.close(false); } catch (x) {} }
      XP.msg = c === 'abort' ? T('أُلغي الحفظ.', 'Saving was cancelled.') : c === 'nosource' ? T('هذا الجهاز لا يستطيع حفظ الصوت العادي كملف. فعّل الصوت العصبي لحفظ الكتاب.', 'This device cannot save the normal voice as an audio file. Turn on the neural voice to save the book.') : c === 'nocodec' ? T('هذا الجهاز لا يملك ضاغط صوت (AAC أو Opus). لم يُحفظ شيء. يمكنك اختيار حفظ WAV (حجمه كبير) إن أردت.', 'This device has no audio compressor (AAC or Opus). Nothing was saved. You can choose WAV (large file) if you want.') : c === 'empty' ? T('لم يُنتَج أي صوت لهذا الكتاب.', 'No sound was produced for this book.') : (c === 'nolang' || c === 'nopack') ? T('لا يوجد صوت عصبي منزّل للغة هذا الكتاب.', 'No neural voice is downloaded for this book language.') : T('تعذّر إنشاء الملف الصوتي.', 'The audio file could not be made.') + errText(e);
      render();
    });
  }
  function panelN() {
    var h = '<h4>' + T('الصوت العصبي (اختياري)', 'Neural voice (optional)') + '</h4><div class="hint">' + T('يعمل على جهازك بعد تنزيل حزمة صوت. يبقى صوت المتصفح هو الأساس.', 'Runs on your device after you download a voice pack. The browser voice stays the default.') + '</div>';
    h += '<div class="row" style="margin-top:6px">' + chip('nvtog', '1', T('استخدام الصوت العصبي', 'Use neural voice') + ': ' + (G.neural ? T('تشغيل', 'On') : T('إيقاف', 'Off')), !!G.neural) + '</div>';
    if (NV.st) h += '<div class="hint" role="status">' + NV.st + '</div>';
    if (NV.msg) h += '<div class="hint" role="alert" style="color:#b3261e">' + NV.msg + '</div>';
    if (!NV.N) { loadNT().then(function () { render(); }, function (e) { NV.msg = T('تعذّر تشغيل الصوت العصبي.', 'The neural voice failed.') + errText(e); render(); }); h += '<div class="hint">' + T('جارٍ تحميل الصوت…', 'Loading voice…') + '</div>'; return h + panelX(); }
    var N = NV.N, lang = bookLang(), ids = N.langPacks[lang] || [];
    h += '<h4>' + T('لغة الكتاب', 'Book language') + ': ' + LANG_NAME[lang] + '</h4>';
    if (!ids.length) return h + '<div class="hint">' + T('لا يوجد صوت عصبي للغة هذا الكتاب. سيُستخدم صوت المتصفح.', 'No neural voice exists for this book language. The browser voice is used.') + '</div>' + panelX();
    ids.forEach(function (id) {
      var d = NV.dl[id], mb = (N.packs.size(id) / 1048576).toFixed(1) + ' MB', inst = !!N.glue.installed[id], line = '<b>' + N.glue.NAME[id] + (id === 'arbo-omar' ? ' Omar' : id === 'arbo-nina' ? ' Nina' : '') + '</b> · ' + mb + ' · ';
      line += d && d.on ? T('جارٍ التنزيل', 'Downloading') + ' ' + Math.round(d.done / Math.max(1, d.total) * 100) + '%' : inst ? T('مثبّتة', 'Installed') : T('غير منزّلة', 'Not downloaded');
      var b = d && d.on ? chip('nvcancel', id, T('إلغاء', 'Cancel'), false) : !inst ? chip('nvdl', id, (d && d.err ? T('إعادة المحاولة', 'Retry') : T('تنزيل', 'Download')), false) : chip('nvdel', id, T('حذف', 'Delete'), false);
      h += '<div class="row" style="margin:4px 0;justify-content:space-between"><span dir="auto">' + line + '</span><span>' + b + '</span></div>';
      if (d && d.err && !d.on) h += '<div class="hint" role="alert" style="color:#b3261e">' + d.err + '</div>';
    });
    var opts = N.glue.options(lang), sel = N.glue.pick(lang);
    if (sel) {
      h += '<h4>' + T('الصوت', 'Voice') + '</h4><div class="row"><select data-a="nvvoice">' + opts.map(function (o) { return '<option value="' + o.val + '"' + (o.val === sel.val ? ' selected' : '') + '>' + N.glue.label(o, T) + '</option>'; }).join('') + '</select>' + chip('nvprev', '1', T('تجربة', 'Preview'), false) + '</div>';
      h += '<div class="hint">' + (sel.pack.indexOf('arbo') === 0 ? T('هذا الصوت يظلّل الجملة الجارية فقط.', 'This voice highlights the current sentence only.') : T('تُظلَّل الجملة الجارية والكلمة الجارية.', 'The current sentence and word are highlighted.')) + '</div>';
    }
    return h + panelX();
  }
  function panelX() {
    var h = '<h4>' + T('حفظ الكتاب كملف صوتي', 'Save the book as an audio file') + '</h4>';
    if (XP.offer) h += '<div class="hint" role="status">' + T('انتهت قراءة الكتاب كاملًا. يمكنك الآن حفظه كملف صوتي.', 'The whole book has been read. You can now save it as an audio file.') + '</div>';
    if (XP.on) h += '<div class="row" style="justify-content:space-between"><span>' + T('جارٍ تجهيز الملف الصوتي', 'Preparing the audio file') + ' ' + XP.done + ' / ' + XP.total + ' (' + Math.round(XP.done / Math.max(1, XP.total) * 100) + '%)</span>' + chip('xpcancel', '1', T('إلغاء', 'Cancel'), false) + '</div>';
    else h += '<div class="row">' + chip('xpwav', '1', T('WAV بلا ضغط (حجم كبير)', 'WAV, uncompressed (large)') + ': ' + (XPW ? T('نعم', 'Yes') : T('لا', 'No')), XPW) + '</div><div class="row">' + chip('xpgo', '1', (XP.msg && !XP.ok ? T('إعادة المحاولة', 'Retry') : T('حفظ الكتاب كملف صوتي', 'Save the book as an audio file')), !!XP.offer) + '</div>';
    if (XP.msg) h += '<div class="hint" role="' + (XP.ok ? 'status' : 'alert') + '" dir="auto"' + (XP.ok ? '' : ' style="color:#b3261e"') + '>' + XP.msg + '</div>';
    return h;
  }
  window.addEventListener('pagehide', function () { neuralStop(); });
  if (G.neural) setTimeout(function () { collect(); if (units.length) loadNT().then(function (N) { N.glue.warm(bookLang()); }, function () {}); }, 2500);
  function startSpeak(from) { collect(); neuralStop(); if (G.neural && units.length) startNeural(from); else startBrowser(from); }
  function startBrowser(from) {
    if (!SSf()) { alert(T('القراءة الصوتية غير متاحة على هذا الجهاز', 'Text to speech is not available on this device')); return; }
    collect(); if (!units.length) return; if (GD.on && !GD.voice) stopGuide(); S.stop = Infinity;
    if (G.scope === 'ch') { var h = null; for (var j = from + 1; j < units.length; j++) if (/^H[1-3]$/.test(units[j].tagName)) { h = j; break; } if (h) S.stop = h - 1; }
    S.on = true; S.paused = false; cancelSpeech(); speakUnit(from, 0); render(); wake();
  }
  function selUnit() { var s = getSelection(); if (!s || s.isCollapsed || !s.anchorNode) return -1; collect(); var n = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement; for (var i = 0; i < units.length; i++) if (units[i] === n || units[i].contains(n)) return i; return -1; }
  function panelL() {
    var rates = [0.75, 1, 1.25, 1.5, 1.75], saved = parseInt(bget('li-spk') || '0', 10) || 0, lang = langOf(units.length ? ctext(units[0]) : (root.lang || 'en')), vs = voices().filter(function (v) { return (v.lang || '').toLowerCase().indexOf(lang) === 0; });
    var h = '<h4>' + T('الاستماع', 'Listen') + '</h4><div class="row c">' + btn(ICON.prev, 'sm', '') .replace('<button', '<button data-a="sprev" aria-label="' + T('السابق', 'Previous') + '"') + btn(S.on && !S.paused ? ICON.pause : ICON.play, 'big', '').replace('<button', '<button data-a="splay" aria-label="' + T('تشغيل / إيقاف مؤقت', 'Play / pause') + '"') + btn(ICON.next, 'sm', '').replace('<button', '<button data-a="snext" aria-label="' + T('التالي', 'Next') + '"') + btn(ICON.stop, 'sm', '').replace('<button', '<button data-a="sstop" aria-label="' + T('إيقاف', 'Stop') + '"') + '</div>';
    if (S.on && units[S.i]) { var cu = (ctext(units[S.i]) || '').replace(/\s+/g, ' ').slice(0, 110), pr = units.length > 1 ? Math.round(S.i / (units.length - 1) * 100) : 0; h += '<div class="li-now" dir="auto"><div class="li-nowt">' + cu.replace(/[<&]/g, function (c) { return c === '<' ? '&lt;' : '&amp;'; }) + (ctext(units[S.i]).length > 110 ? '…' : '') + '</div><div class="li-nowbar"><i style="width:' + pr + '%"></i></div><div class="hint" style="text-align:center;margin-top:4px">' + pr + '%</div></div>'; }
    if (saved > 0 && !S.on) h += '<div class="row c" style="margin-top:8px">' + chip('sresume', '1', T('استئناف من آخر نقطة', 'Resume where I stopped'), false) + chip('sfromsel', '1', T('من النص المحدد / الظاهر', 'From selection / screen'), false) + '</div>';
    h += '<h4>' + T('السرعة', 'Speed') + '</h4><div class="row">' + rates.map(function (r) { return chip('srate', r, r + '×', (G.rate || 1) === r); }).join('') + '</div>';
    h += volRow();
    h += '<h4>' + T('المدى', 'Scope') + '</h4><div class="row">' + chip('sscope', 'all', T('حتى نهاية الكتاب', 'To the end of the book'), G.scope !== 'ch') + chip('sscope', 'ch', T('هذا الفصل فقط', 'This chapter only'), G.scope === 'ch') + '</div>';
    h += '<h4>' + T('الصوت', 'Voice') + '</h4>';
    if (vs.length) h += '<select data-a="svoice"><option value="">' + T('تلقائي — أفضل صوت متاح', 'Automatic — best available voice') + '</option>' + vs.map(function (v) { return '<option value="' + v.name.replace(/"/g, '') + '"' + (G.voice === v.name ? ' selected' : '') + '>' + v.name + '</option>'; }).join('') + '</select>';
    else h += '<div class="hint">' + T('لا يوجد صوت مثبت لهذه اللغة. على ويندوز: الإعدادات ← الوقت واللغة ← الكلام ← إضافة أصوات. على أندرويد: إعدادات الهاتف ← تحويل النص إلى كلام.', 'No voice is installed for this language. On Windows: Settings → Time & language → Speech → Add voices. On Android: Phone settings → Text-to-speech.') + '</div>';
    return h + panelN();
  }

  // ---------- guided reading ----------
  var GD = { on: false, i: 0, off: 0, timer: null, auto: false, voice: false }, mt = null, mb = null;
  function bandTop() { return Math.round(innerHeight * 0.26); }
  function lineH() { var el = units[GD.i] || D.body, cs = getComputedStyle(el), lh = parseFloat(cs.lineHeight); return lh > 0 ? lh : (parseFloat(cs.fontSize) || 16) * 1.7; }
  function bandH() { return Math.round(Math.max(1.5, G.band || 3) * lineH()); }
  function maskUp() {
    if (!mt) { mt = D.createElement('div'); mt.className = 'li-ui li-ms'; mb = D.createElement('div'); mb.className = 'li-ui li-ms'; D.body.appendChild(mt); D.body.appendChild(mb); mt.addEventListener('click', function () { gMove(-1); }); mb.addEventListener('click', function () { gMove(1); }); }
    var bt = bandTop(), bh = bandH(); mt.style.top = '0'; mt.style.height = bt + 'px'; mb.style.top = (bt + bh) + 'px'; mb.style.bottom = '0';
  }
  function gShow() {
    var el = units[GD.i]; if (!el) return; maskUp(); var r = el.getBoundingClientRect(), y = r.top + (window.scrollY || root.scrollTop || 0) + GD.off - bandTop();
    try { scrollTo({ top: Math.max(0, y), behavior: 'smooth' }); } catch (e) { scrollTo(0, Math.max(0, y)); }
    if (gtimer) { clearTimeout(gtimer); gtimer = null; } if (GD.auto && !(GD.voice && S.on)) gSchedule();
  }
  var gtimer = null;
  function gSchedule() {
    var el = units[GD.i]; if (!el) return; var h = el.getBoundingClientRect().height || 1, w = nwords(ctext(el)), part = Math.min(1, bandH() / h), ms = Math.max(900, w * part / (G.wpm || 180) * 60000);
    gtimer = setTimeout(function () { if (GD.on && GD.auto) gMove(1); }, ms);
  }
  function gMove(dir) {
    var el = units[GD.i]; if (!el) return; var h = el.getBoundingClientRect().height, bh = bandH(); GD.off += dir * bh * 0.9;
    if (GD.off >= h - 4) { if (GD.i + 1 >= units.length) { stopGuide(); return; } GD.i++; GD.off = 0; } else if (GD.off < 0) { if (GD.i === 0) GD.off = 0; else { GD.i--; var pr = units[GD.i].getBoundingClientRect().height; GD.off = Math.max(0, pr - bh); } }
    gShow();
  }
  function startGuide() { if (S.on) endSpeak(); GD.voice = false; if (PG.on) exitPaged(); collect(); if (!units.length) return; GD.on = true; GD.i = firstVisible(); GD.off = 0; gShow(); render(); wake(); }
  function stopGuide() { if (GD.voice && S.on) endSpeak(); GD.on = false; GD.auto = false; GD.voice = false; clearTimeout(gtimer); [mt, mb].forEach(function (x) { if (x) x.remove(); }); mt = mb = null; render(); }
  function panelG() {
    var h = '<h4>' + T('القراءة الموجهة', 'Guided reading') + '</h4>';
    if (!GD.on) return h + '<div class="hint">' + T('يضيء شريطًا صغيرًا على النص ويعتم الباقي لتركّز على سطرين أو ثلاثة فقط، ثم تنتقل بالأزرار أو بلمس المنطقة المعتمة، أو يتحرك الشريط وحده بسرعة تختارها.', 'Highlights a small band of text and dims the rest so you focus on two or three lines. Move with the buttons or by tapping the dimmed area, or let it advance on its own at your speed.') + '</div><div class="row c" style="margin-top:10px">' + chip('gstart', '1', T('ابدأ القراءة الموجهة', 'Start guided reading'), false) + '</div>';
    h += '<div class="row c">' + btn(ICON.up, 'sm', '').replace('<button', '<button data-a="gprev" aria-label="' + T('السابق', 'Previous') + '"') + btn(GD.auto ? ICON.pause : ICON.play, 'big', '').replace('<button', '<button data-a="gauto" aria-label="' + T('تلقائي', 'Auto') + '"') + btn(ICON.down, 'sm', '').replace('<button', '<button data-a="gnext" aria-label="' + T('التالي', 'Next') + '"') + btn(ICON.stop, 'sm', '').replace('<button', '<button data-a="gstop" aria-label="' + T('خروج', 'Exit') + '"') + '</div>';
    h += '<div class="row c" style="margin-top:8px">' + chip('gvoice', '1', (GD.voice ? '✓ ' : '') + T('قراءة صوتية مع الشريط', 'Read aloud with the band'), GD.voice) + '</div>';
    h += '<h4>' + T('سرعة التحرك التلقائي', 'Auto speed') + ': ' + (G.wpm || 180) + ' ' + T('كلمة/دقيقة', 'wpm') + '</h4><input type="range" min="80" max="450" step="10" value="' + (G.wpm || 180) + '" data-a="gwpm">';
    if (GD.voice) h += volRow();
    h += '<h4>' + T('حجم الشريط', 'Band size') + '</h4><div class="row">' + [2, 3, 4, 5].map(function (n) { return chip('gband', n, n + ' ' + T('أسطر', 'lines'), (G.band || 3) === n); }).join('') + '</div>';
    return h;
  }

  // ---------- book (paged) mode ----------
  var PG = { on: false, step: 0, pages: 1, page: 0, anim: false };
  PG.rtl = function () { return isRtl(); };
  PG.cw = function () { return D.body.clientWidth || innerWidth; };
  var pgcss = D.createElement('style'); pgcss.id = 'li-pg-css'; D.head.appendChild(pgcss);
  PG.layout = function () {
    root.classList.add('li-paged'); pgcss.textContent = 'html.li-paged body{padding:0!important;column-width:auto!important}';
    var cw = PG.cw(), pad = G.fit === 'width' ? Math.max(8, Math.round(cw * 0.02)) : Math.max(14, Math.round(cw * 0.05)), cols = (G.spread === '1' || cw < 640) ? 1 : (G.spread === '2' ? 2 : (cw >= 1000 ? 2 : 1)), gap = pad * 2, colW = Math.floor((cw - 2 * pad - (cols - 1) * gap) / cols);
    pgcss.textContent = 'html.li-paged body{padding:' + pad + 'px ' + pad + 'px 74px!important;column-width:' + colW + 'px!important;column-gap:' + gap + 'px!important;column-rule:' + (cols === 2 ? '1px solid var(--li-line,rgba(120,100,70,.28))' : '0') + '!important}';
    PG.step = PG.cw(); PG.pages = Math.max(1, Math.ceil((D.body.scrollWidth - 2) / PG.step));
  };
  PG.pos = function () { var l = Math.abs(D.body.scrollLeft); return Math.min(PG.pages - 1, Math.max(0, Math.round(l / (PG.step || 1)))); };
  PG.pct = function () { return PG.pages > 1 ? PG.pos() / (PG.pages - 1) * 100 : 0; };
  PG.CFG = { gentle: { o: 120, i: 180, a: 26, op: .55, ty: 10, ease: 'cubic-bezier(.3,.7,.3,1)' }, fluid: { o: 160, i: 220, a: 52, op: .65, tx: 34, ease: 'cubic-bezier(.25,.8,.25,1)' }, dynamic: { o: 190, i: 290, a: 88, op: 1, sc: .94, ease: 'cubic-bezier(.3,1.25,.5,1)' } };
  PG.mode = function () { return root.getAttribute('data-li-motion') || 'gentle'; };
  PG.fxEl = function (cls, css) { var e = D.querySelector('.' + cls); if (!e) { e = D.createElement('div'); e.className = cls; e.style.cssText = 'position:fixed;top:0;bottom:0;pointer-events:none;z-index:2147482990;display:none;' + css; D.documentElement.appendChild(e); } return e; };
  PG.done = function () {
    PG.busy = false; root.removeAttribute('data-li-turn'); var sh = D.querySelector('.li-shd'); if (sh) sh.style.display = 'none'; var lf = D.querySelector('.li-leaf'); if (lf) lf.style.display = 'none';
    try { D.body.getAnimations().forEach(function (x) { x.cancel(); }); } catch (e) {}
    if (PG.tgt != null && PG.tgt !== PG.page && PG.on) { var t = PG.tgt; PG.tgt = null; PG.go(t, true); } else PG.tgt = null;
  };
  // Real page turn for the reflowed book: the outgoing page lifts away around the spine, the content is swapped while it is edge-on,
  // then the incoming page settles. In two-page mode a paper leaf turns over the gutter. Transform/opacity only (GPU composited).
  PG.flip = function (n, prev) {
    var m = PG.mode(), c = PG.CFG[m]; if (!c || !D.body.animate) return false;
    var rtl = PG.rtl(), dir = n > prev ? 1 : -1, d = (rtl ? -1 : 1) * dir, two = (parseFloat(getComputedStyle(D.body).columnWidth) || 9999) < PG.cw() * 0.6, tot = c.o + c.i;
    PG.busy = true; PG.tgt = n; root.setAttribute('data-li-turn', m);
    PG.lastFx = { mode: m, dur: tot, dir: d, two: two, t: Date.now() }; PG.ph = 'out';
    var swap = function () { PG.page = n; D.body.scrollTo({ left: (rtl ? -1 : 1) * n * PG.step, behavior: 'auto' }); PG.status(); PG.ph = 'in'; };
    var guard = setTimeout(function () { if (PG.busy) { swap(); PG.done(); } }, tot + 250);
    var fin = function () { clearTimeout(guard); PG.done(); };
    if (two) {
      var paper = (getComputedStyle(D.body).backgroundColor || '').replace(/rgba\(0, 0, 0, 0\)|transparent/, '') || getComputedStyle(D.documentElement).backgroundColor || '#fff';
      if (!paper || /rgba\(0, 0, 0, 0\)/.test(paper)) paper = '#fbf7ec';
      var lf = PG.fxEl('li-leaf', 'width:50%;transform-style:preserve-3d;backface-visibility:visible;box-shadow:0 0 30px rgba(0,0,0,.25)'); lf.style.background = 'linear-gradient(' + (d > 0 ? '90deg' : '270deg') + ',rgba(0,0,0,.14),rgba(0,0,0,0) 14%),repeating-linear-gradient(0deg,rgba(0,0,0,.05) 0 1px,transparent 1px 26px),' + paper;
      lf.style.display = 'block'; lf.style.left = d > 0 ? '50%' : '0'; lf.style.transformOrigin = d > 0 ? 'left center' : 'right center';
      var ang = (m === 'gentle' ? 120 : m === 'fluid' ? 150 : 180) * (d > 0 ? -1 : 1);
      var an = lf.animate([{ opacity: 0, transform: 'perspective(1800px) rotateY(0deg)' }, { opacity: 1, offset: .12, transform: 'perspective(1800px) rotateY(' + (ang * .08) + 'deg)' }, { opacity: 1, transform: 'perspective(1800px) rotateY(' + ang + 'deg)' }], { duration: tot, easing: c.ease, fill: 'forwards' });
      setTimeout(swap, tot * 0.5); an.onfinish = fin; an.oncancel = fin; PG.lastAnim = an; return true;
    }
    var org = d > 0 ? 'left center' : 'right center', ang1 = -d * c.a, tf = function (ang, k) { return 'perspective(1500px) rotateY(' + ang + 'deg)' + (c.tx ? ' translateX(' + (d * c.tx * k) + 'px)' : '') + (c.ty ? ' translateY(' + (c.ty * k) + 'px)' : '') + (c.sc ? ' scale(' + (1 - (1 - c.sc) * k) + ')' : ''); };
    var sh = PG.fxEl('li-shd', 'left:0;right:0'); sh.style.display = 'block'; sh.style.background = 'linear-gradient(' + (d > 0 ? '90deg' : '270deg') + ',rgba(0,0,0,' + (m === 'dynamic' ? .34 : .18) + '),rgba(0,0,0,0) 55%)';
    sh.animate([{ opacity: 0 }, { opacity: 1, offset: c.o / tot }, { opacity: 0 }], { duration: tot, easing: 'linear' });
    var o = D.body.animate([{ transform: 'none', opacity: 1, transformOrigin: org }, { transform: tf(ang1, 1), opacity: c.op, transformOrigin: org }], { duration: c.o, easing: 'cubic-bezier(.4,0,.8,.6)', fill: 'forwards' });
    PG.lastAnim = o;
    o.onfinish = function () { swap(); var i = D.body.animate([{ transform: tf(ang1, 1), opacity: c.op, transformOrigin: org }, { transform: 'none', opacity: 1, transformOrigin: org }], { duration: c.i, easing: c.ease }); try { o.cancel(); } catch (e) {} PG.lastAnim = i; i.onfinish = fin; i.oncancel = fin; };
    o.oncancel = function () { if (PG.busy && PG.ph === 'out') { swap(); fin(); } };
    return true;
  };
  PG.go = function (n, instant) {
    n = Math.max(0, Math.min(PG.pages - 1, n));
    if (PG.busy) { PG.tgt = n; return; }
    var prev = PG.page;
    if (!instant && PG.on && n !== prev && PG.mode() !== 'reduced' && PG.flip(n, prev)) return;
    PG.page = n; D.body.scrollTo({ left: (PG.rtl() ? -1 : 1) * n * PG.step, behavior: 'auto' }); PG.status();
  };
  PG.goPct = function (p) { PG.go(Math.round(p / 100 * (PG.pages - 1)), true); };
  PG.status = function () { var el = D.querySelector('.li-pg'); if (!el) { el = D.createElement('div'); el.className = 'li-ui li-pg'; el.setAttribute('dir', 'ltr'); D.body.appendChild(el); } el.textContent = (PG.page + 1) + ' / ' + PG.pages; P({ type: 'progress', pct: Math.round(PG.pct()), exact: PG.pct() }); };
  PG.toEl = function (el) { if (!PG.on) return; var r = el.getBoundingClientRect(), cx = r.left + r.width / 2, d = Math.floor(cx / PG.step); PG.go(PG.pos() + (PG.rtl() ? -d : d), true); };
  function enterPaged() {
    if (PG.on) return; if (S.on) { /* keep listening */ } if (GD.on) stopGuide();
    var vis = units.length ? units[firstVisible()] : null;
    PG.on = true; window.__liPg = PG; PG.layout(); PG.go(0);
    if (vis) PG.toEl(vis); PG.status(); render();
  }
  function exitPaged() {
    if (!PG.on) return; var vis = null; collect(); for (var i = 0; i < units.length; i++) { var r = units[i].getBoundingClientRect(); if (r.left >= -2 && r.left < innerWidth) { vis = units[i]; break; } }
    PG.on = false; window.__liPg = null; root.classList.remove('li-paged'); pgcss.textContent = ''; var pg = D.querySelector('.li-pg'); if (pg) pg.remove(); D.body.scrollLeft = 0;
    if (vis) { try { vis.scrollIntoView({ block: 'start' }); } catch (e) {} } render();
  }
  PG.turn = function (dir) { if (!PG.on) return; var n = (PG.busy && PG.tgt != null ? PG.tgt : PG.pos()) + dir; if (n < 0 || n > PG.pages - 1) return; PG.go(n); };
  try { parent.postMessage({ liBook: true, type: 'themeReq' }, '*'); } catch (e) {}
  var tx = 0, ty = 0, tt = 0;
  addEventListener('touchstart', function (e) { if (!PG.on || e.touches.length !== 1) return; tx = e.touches[0].clientX; ty = e.touches[0].clientY; tt = Date.now(); }, { passive: true });
  addEventListener('touchend', function (e) {
    if (!PG.on || !e.changedTouches.length) return; var dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4 && Date.now() - tt < 700) PG.turn(PG.rtl() ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1));
  }, { passive: true });
  addEventListener('click', function (e) {
    if (!PG.on || e.target.closest('a,button,input,select,.li-ui,mark')) return; var s = getSelection(); if (s && !s.isCollapsed) return;
    var x = e.clientX / innerWidth; if (x < 0.22) PG.turn(PG.rtl() ? 1 : -1); else if (x > 0.78) PG.turn(PG.rtl() ? -1 : 1);
  });
  addEventListener('wheel', function (e) { if (!PG.on) return; e.preventDefault(); if (PG.anim) return; PG.anim = true; setTimeout(function () { PG.anim = false; }, 260); PG.turn(e.deltaY > 0 || e.deltaX > 0 ? 1 : -1); }, { passive: false });
  addEventListener('keydown', function (e) {
    if (/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
    if (PG.on) { var k = e.key; if (k === 'ArrowRight') { PG.turn(PG.rtl() ? -1 : 1); e.preventDefault(); } else if (k === 'ArrowLeft') { PG.turn(PG.rtl() ? 1 : -1); e.preventDefault(); } else if (k === 'PageDown' || k === ' ' || k === 'ArrowDown') { PG.turn(1); e.preventDefault(); } else if (k === 'PageUp' || k === 'ArrowUp') { PG.turn(-1); e.preventDefault(); } }
    else if (GD.on) { var k2 = e.key; if (k2 === 'ArrowDown' || k2 === ' ' || k2 === 'PageDown') { gMove(1); e.preventDefault(); } else if (k2 === 'ArrowUp' || k2 === 'PageUp') { gMove(-1); e.preventDefault(); } else if (k2 === 'Escape') stopGuide(); }
  }, true);
  addEventListener('resize', function () { if (PG.on) { var p = PG.pct(); PG.layout(); PG.goPct(p); } if (GD.on) gShow(); });
  function chNav(d) {
    var hs = [].filter.call(D.body.querySelectorAll('.epub-ch,h1,h2'), function (e) { return !e.closest('.li-ui,.bk-nav'); }); if (!hs.length) return;
    var pos = hs.map(function (e) { var r = e.getBoundingClientRect(); return PG.on ? PG.pos() + (PG.rtl() ? -1 : 1) * Math.floor((r.left + r.width / 2) / PG.step) : r.top; });
    var here = PG.on ? PG.pos() : 8, t = null, i;
    if (d > 0) { for (i = 0; i < hs.length; i++) if (pos[i] > here + (PG.on ? 0 : 8)) { t = hs[i]; break; } }
    else { for (i = hs.length - 1; i >= 0; i--) if (pos[i] < here - (PG.on ? 0 : 8)) { t = hs[i]; break; } if (!t) t = hs[0]; }
    if (!t) return;
    if (PG.on) PG.toEl(t); else { try { t.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {} }
  }
  function panelB() {
    var h = '<h4>' + T('وضع الكتاب', 'Book mode') + '</h4><div class="hint">' + T('يعرض الكتاب صفحاتٍ تقلبها بالسحب أو بلمس الحافة أو بالأسهم، بدل التمرير الطويل. على الشاشات العريضة تظهر صفحتان معًا.', 'Shows the book as pages you turn by swiping, tapping the edge or with the arrow keys instead of long scrolling. Wide screens show two pages side by side.') + '</div><div class="row c" style="margin-top:10px">' + chip('bmode', PG.on ? 'scroll' : 'book', PG.on ? T('العودة إلى التمرير', 'Back to scrolling') : T('تفعيل وضع الكتاب', 'Turn on book mode'), false) + '</div>';
    if (PG.on) h += '<div class="row c" style="margin-top:10px">' + chip('bprev', '1', T('الصفحة السابقة', 'Previous page'), false) + chip('bnext', '1', T('الصفحة التالية', 'Next page'), false) + '</div><div class="hint" style="text-align:center">' + (PG.page + 1) + ' / ' + PG.pages + '</div>';
    var wide = PG.cw() >= 640, sp = G.spread || 'auto';
    h += '<h4>' + T('عرض الصفحات', 'Page layout') + '</h4><div class="row">' + chip('bmode', 'book', T('صفحة واحدة', 'Single page'), PG.on && (sp === '1' || (sp === 'auto' && PG.cw() < 1000 && wide) || !wide)) + (wide ? chip('bmode2', '2', T('صفحتان', 'Two-page spread'), PG.on && (sp === '2' || (sp === 'auto' && PG.cw() >= 1000))) : '') + chip('bmode', 'scroll', T('تمرير مستمر', 'Continuous scroll'), !PG.on) + '</div>';
    h += '<h4>' + T('الملاءمة والتكبير', 'Fit and zoom') + '</h4><div class="row">' + chip('bfit', 'width', T('ملاءمة العرض', 'Fit width'), G.fit === 'width') + chip('bfit', 'page', T('ملاءمة الصفحة', 'Fit page'), G.fit !== 'width') + chip('bzm', '-10', '−', false) + chip('bzm', '10', '+', false) + '</div>';
    h += '<h4>' + T('التنقل', 'Navigate') + '</h4><div class="row">' + chip('bch', '-1', T('الفصل السابق', 'Previous chapter'), false) + chip('bch', '1', T('الفصل التالي', 'Next chapter'), false) + '</div>';
    if (PG.on) h += '<div class="row" style="margin-top:8px"><span>' + T('اذهب إلى الصفحة', 'Go to page') + '</span><input type="number" min="1" max="' + PG.pages + '" value="' + (PG.page + 1) + '" data-a="bgoto" style="width:76px;padding:6px;border:1px solid var(--li-line,#d9cdb0);border-radius:10px;background:var(--li-btn,#fff);color:inherit"></div>';
    h += '<div class="hint">' + T('الصفحات هنا مُعاد تدفقها بحسب حجم الشاشة وليست أرقام صفحات الـPDF الأصلي.', 'Pages here are reflowed to your screen; they are not the original PDF page numbers.') + '</div>';
    return h;
  }

  // ---------- typography ----------
  // Two modes that never fight: until the reader chooses anything in the new panel the legacy look below is used exactly as before (same keys); after that the shared presentation layer (reading-style.js) decides.
  var FF = { def: '', amiri: '"LiAmiri",Amiri,"Traditional Arabic",serif', garamond: '"LiGaramond","EB Garamond",Georgia,serif', serif: 'Georgia,"Times New Roman",serif', sans: '"Segoe UI",system-ui,Roboto,Arial,sans-serif' };
  var fcss = D.createElement('style'); fcss.id = 'li-font-css'; D.head.appendChild(fcss);
  var fontBase = ''; try { fontBase = new URL('fonts/', parent.location.href).href; } catch (e) {}
  var RSL = window.LiRS || null, FU = {};                                   // FU: 'id:r' / 'id:b' -> blob URL of a font that was asked for (only the selected fonts are ever loaded)
  var BK = null; try { var bk0 = JSON.parse(bget('li-rs') || 'null'); if (bk0 && typeof bk0 === 'object') BK = bk0; } catch (e) {}      // this book's own settings {use:'b'|'g', s:{...}}, kept under the book's own storage
  function curRS() { return RSL && (G.rs || (BK && BK.use === 'b')) ? RSL.effective(G.rs, BK) : null; }
  function loadFonts(ids, done) {
    var want = []; ids.forEach(function (id) { ['r', 'b'].forEach(function (w) { if (RSL.BY[id] && !FU[id + ':' + w]) want.push([id, w]); }); }); if (!want.length) return done(false);
    var n = want.length, got = false; want.forEach(function (x) {
      var fin = function () { if (--n === 0) done(got); };
      if (typeof window.__liFont === 'function') window.__liFont(x[0], x[1], function (buf) { if (buf) { try { FU[x[0] + ':' + x[1]] = URL.createObjectURL(new Blob([buf], { type: 'font/woff2' })); got = true; } catch (e) {} } fin(); });
      else { if (fontBase) { FU[x[0] + ':' + x[1]] = fontBase + 'rd/' + RSL.BY[x[0]][x[1]]; got = true; } fin(); }
    });
  }
  // the reading position survives any change of look: the first visible paragraph keeps its place on screen (scroll mode); page mode keeps the percentage
  function anchorSave() { if (PG.on) return null; collect(); var el = units[firstVisible()]; return el ? { el: el, top: el.getBoundingClientRect().top } : null; }
  function anchorRestore(a) { if (!a || !a.el.isConnected) return; var dy = a.el.getBoundingClientRect().top - a.top; if (Math.abs(dy) > 1) scrollBy(0, dy); }
  function afterLook(a, p) { if (PG.on) { PG.layout(); PG.goPct(p); } else anchorRestore(a); if (GD.on) { try { gShow(); } catch (e) {} } }
  function applyType() {
    var a = anchorSave(), p = PG.on ? PG.pct() : 0, rs = curRS();
    if (rs) {
      var ids = RSL.needs(rs), put = function () { fcss.textContent = RSL.faces(ids, FU) + RSL.css(rs, { paged: PG.on }); };
      put(); afterLook(a, p);
      loadFonts(ids, function (got) { if (!got) return; var a2 = anchorSave(), p2 = PG.on ? PG.pct() : 0; put(); setTimeout(function () { afterLook(a2, p2); }, 60); });
      return;
    }
    var r = '';
    if (fontBase) r += '@font-face{font-family:LiAmiri;src:url("' + fontBase + 'Amiri-Regular.ttf")}@font-face{font-family:LiAmiri;font-weight:700;src:url("' + fontBase + 'Amiri-Bold.ttf")}@font-face{font-family:LiGaramond;src:url("' + fontBase + 'EBGaramond12-Regular.otf")}@font-face{font-family:LiGaramond;font-weight:700;src:url("' + fontBase + 'EBGaramond12-Bold.otf")}';
    var ff = FF[G.ff || 'def'];
    if (ff) r += 'html body,html body :is(p,li,blockquote,div,span,td):not(.li-ui):not(.li-ui *):not(#li-tr-ui):not(#li-tr-ui *){font-family:' + ff + '!important}';  /* book text only: never the dock, the panels or the translate button */
    if (G.lh) r += 'html body :is(p,li,blockquote,dd):not(.li-ui):not(.li-ui *):not(#li-tr-ui):not(#li-tr-ui *){line-height:' + G.lh + '!important}';
    if (G.just) r += 'html body :is(p,li,blockquote):not(.li-ui):not(.li-ui *):not(#li-tr-ui):not(#li-tr-ui *){text-align:justify!important;hyphens:auto}';
    if (G.w && !PG.on) r += 'html body{max-width:' + ({ n: '34em', m: '44em', w: '58em' }[G.w] || 'none') + '!important;margin-left:auto!important;margin-right:auto!important}';
    fcss.textContent = r; if (PG.on) { var q = PG.pct(); PG.layout(); PG.goPct(q); } else anchorRestore(a); if (GD.on) { try { gShow(); } catch (e) {} }
  }
  // ----- editing (scope: all books, or this book only) -----
  var FT = 'fonts', FSC = BK && BK.use === 'b' ? 'b' : 'g', FPV = { ar: '', la: '' };
  function legacyImport() { var o = {}; if (G.ff === 'amiri') o.ar = 'amiri'; if (G.ff === 'garamond') o.la = 'eb-garamond'; if (G.ff === 'serif') o.la = 'noto-serif'; if (G.ff === 'sans') o.la = 'noto-sans'; if (G.lh) o.lh = +G.lh; if (G.w) o.tw = G.w; if (G.just) o.al = 'j'; return RSL.norm(o); }
  function rsBase() { return FSC === 'b' ? (BK && BK.s ? BK.s : (G.rs || legacyImport())) : (G.rs || legacyImport()); }
  function rsEdit(patch, noRender) {
    if (!RSL) return; var n = RSL.norm(Object.assign({}, rsBase(), { prof: 'custom' }, patch));
    if (FSC === 'b') { BK = { use: 'b', s: n }; bset('li-rs', JSON.stringify(BK)); } else { G.rs = n; saveG(); }
    applyType(); if (!noRender) render();
  }
  function rsProfile(id, scope) { var n = RSL.fromProfile(id); FSC = scope; if (scope === 'b') { BK = { use: 'b', s: n }; bset('li-rs', JSON.stringify(BK)); } else { G.rs = n; saveG(); } applyType(); render(); }
  var rsT = null; function rsLater(patch) { var pend = rsLater.p = Object.assign(rsLater.p || {}, patch); clearTimeout(rsT); rsT = setTimeout(function () { var q = rsLater.p; rsLater.p = null; rsEdit(q, true); }, 140); }
  var SAMPLE_AR = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ — الحمد لله رب العالمين ١٢٣٤٥٦٧٨٩٠ (أمثلة، «اقتباس»، فاصلة، ؟)', SAMPLE_LA = 'The quick brown fox jumps over the lazy dog. 1234567890 (“quote”, semicolon; colon: dash –)';
  function fontList(script, sel, prev) {
    return '<div class="li-fl" role="listbox">' + RSL.FONTS.filter(function (f) { return f.script === script; }).map(function (f) { return '<button class="fo' + (f.id === prev ? ' pv' : '') + (f.id === sel ? ' on' : '') + '" role="option" aria-selected="' + (f.id === sel) + '" data-a="fprev" data-v="' + script + ':' + f.id + '">' + f.name + (f.id === sel ? ' ✓' : '') + '</button>'; }).join('') + '</div>';
  }
  function preview(script, id) {
    var f = id && RSL.BY[id]; if (!f) return '';
    var fam = 'LiRS ' + f.name; if (!FU[id + ':r']) loadFonts([id], function (got) { if (got && cur === 'F') { applyPreviewFaces(); render(); } });
    return '<div class="li-pv" dir="' + (script === 'arabic' ? 'rtl' : 'ltr') + '" style="font-family:\'' + fam + '\',serif">' + (script === 'arabic' ? SAMPLE_AR : SAMPLE_LA) + '</div><div class="row c">' + chip('fuse', script + ':' + id, T('اعتماد هذا الخط', 'Use this font'), false) + '</div><div class="hint" style="text-align:center">' + f.name + ' · SIL OFL 1.1</div>';
  }
  function applyPreviewFaces() { var ids = []; ['ar', 'la'].forEach(function (k) { if (FPV[k]) ids.push(FPV[k]); }); var rs = curRS(); if (rs) ids = ids.concat(RSL.needs(rs)); pvcss.textContent = RSL.faces(ids, FU); }
  var pvcss = D.createElement('style'); pvcss.id = 'li-pv-css'; D.head.appendChild(pvcss);
  var rng = function (lbl, key, min, max, step, val, unit) { return '<h4>' + lbl + ': <span id="rsl-' + key + '">' + (val === '' ? T('الأصلي', 'Original') : val + (unit || '')) + '</span></h4><input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + (val === '' ? min : val) + '" data-a="rs-' + key + '" aria-label="' + lbl + '">'; };
  function panelF() {
    if (!RSL) return panelFLegacy();
    var s = RSL.norm(rsBase()), fs = (RD().getFs ? RD().getFs() : 100), on = function (k, v) { return s[k] === v; };
    var h = '<div class="row c">' + chip('fsc', 'g', T('كل الكتب', 'All books'), FSC === 'g') + chip('fsc', 'b', T('هذا الكتاب فقط', 'This book only'), FSC === 'b') + '</div>';
    if (BK && BK.use === 'b' && FSC === 'g') h += '<div class="hint">' + T('لهذا الكتاب إعدادات خاصة تتقدم على العامة.', 'This book has its own settings, which take precedence.') + ' ' + chip('fuseglobal', '1', T('استخدام العامة', 'Use the global ones'), false) + '</div>';
    if (FSC === 'b' && BK && BK.use === 'g') h += '<div class="hint">' + T('الإعدادات الخاصة معطلة لهذا الكتاب؛ أي تعديل الآن يفعّلها.', 'This book\'s own settings are off; any change turns them on.') + '</div>';
    h += '<div class="row c" style="margin-top:8px">' + [['fonts', T('الخطوط', 'Fonts')], ['layout', T('التخطيط', 'Layout')], ['color', T('الألوان', 'Colors')], ['prof', T('الأنماط', 'Profiles')]].map(function (t) { return chip('ftab', t[0], t[1], FT === t[0]); }).join('') + '</div>';
    if (FT === 'fonts') {
      h += '<h4>' + T('الخط العربي', 'Arabic font') + (s.ar ? ': ' + RSL.BY[s.ar].name : ': ' + T('الأصلي', 'Original')) + '</h4>' + chip('fclr', 'arabic', T('الأصلي', 'Original'), !s.ar) + fontList('arabic', s.ar, FPV.ar) + preview('arabic', FPV.ar);
      h += '<h4>' + T('الخط اللاتيني', 'Latin font') + (s.la ? ': ' + RSL.BY[s.la].name : ': ' + T('الأصلي', 'Original')) + '</h4>' + chip('fclr', 'latin', T('الأصلي', 'Original'), !s.la) + fontList('latin', s.la, FPV.la) + preview('latin', FPV.la);
      h += '<h4>' + T('النص المختلط', 'Mixed text') + '</h4><div class="row">' + chip('one', '', T('خط لكل لغة', 'One font per script'), !s.one) + chip('one', 'ar', T('العربي للكل', 'Arabic for all'), s.one === 'ar') + chip('one', 'la', T('اللاتيني للكل', 'Latin for all'), s.one === 'la') + '</div>';
      h += '<h4>' + T('الوزن', 'Weight') + '</h4><div class="row">' + chip('wt', 'n', T('عادي', 'Regular'), on('wt', 'n')) + chip('wt', 'b', T('عريض', 'Bold'), on('wt', 'b')) + '</div>';
      h += '<div class="hint">' + T('يقتصر التغيير على نص الكتاب؛ خط واجهة التطبيق لا يتغير.', 'Only the book text changes; the app interface font stays.') + '</div>';
    } else if (FT === 'layout') {
      h += '<h4>' + T('حجم الخط', 'Text size') + ': ' + fs + '%</h4><div class="row c">' + chip('fsm', '1', 'A−', false) + chip('fsp', '1', 'A+', false) + '</div>';
      h += rng(T('ارتفاع السطر', 'Line height'), 'lh', 1.2, 2.6, 0.05, s.lh || '', '') + rng(T('المسافة بين الفقرات', 'Paragraph spacing'), 'ps', 0, 2, 0.1, s.ps < 0 ? '' : s.ps, 'em') + rng(T('المسافة بين الكلمات', 'Word spacing'), 'ws', -0.05, 0.4, 0.05, s.ws, 'em') + rng(T('المسافة بين الحروف (غير العربية)', 'Letter spacing (not Arabic)'), 'ls', 0, 0.12, 0.01, s.ls, 'em') + rng(T('الهوامش', 'Margins'), 'mg', 0, 20, 1, s.mg < 0 ? '' : s.mg, '%');
      h += '<h4>' + T('عرض السطر', 'Line width') + '</h4><div class="row">' + chip('tw', 'o', T('الأصلي', 'Original'), !s.tw) + chip('tw', 'n', T('ضيق', 'Narrow'), on('tw', 'n')) + chip('tw', 'm', T('متوسط', 'Medium'), on('tw', 'm')) + chip('tw', 'w', T('واسع', 'Wide'), on('tw', 'w')) + '</div>';
      h += '<h4>' + T('المحاذاة', 'Alignment') + '</h4><div class="row">' + chip('al', 'o', T('الأصلية', 'Original'), on('al', 'o')) + chip('al', 'j', T('ضبط الجانبين', 'Justified'), on('al', 'j')) + chip('al', 's', T('بداية السطر', 'Start'), on('al', 's')) + '</div>';
      h += '<h4>' + T('اتجاه النص', 'Text direction') + '</h4><div class="row">' + chip('dir', 'a', T('تلقائي', 'Auto'), on('dir', 'a')) + chip('dir', 'r', 'RTL', on('dir', 'r')) + chip('dir', 'l', 'LTR', on('dir', 'l')) + '</div>';
    } else if (FT === 'color') {
      h += '<h4>' + T('ألوان القراءة', 'Reading colors') + '</h4><div class="row">' + Object.keys(RSL.THEMES).map(function (k) { var t = RSL.THEMES[k]; return '<button class="ch' + (s.th === k ? ' on' : '') + '" data-a="th" data-v="' + k + '"' + (t.bg ? ' style="background:' + t.bg + ';color:' + t.fg + '"' : '') + '>' + t.n[(LI.ui || 'ar') === 'ar' ? 0 : 1] + '</button>'; }).join('') + '</div>';
      h += '<h4>' + T('التباين', 'Contrast') + '</h4><div class="row">' + chip('hc', s.hc ? '0' : '1', (s.hc ? '✓ ' : '') + T('تباين مرتفع', 'High contrast'), !!s.hc) + '</div>';
      h += '<div class="row c" style="margin-top:12px">' + chip('rsreset', '1', T('استعادة الافتراضي', 'Restore defaults'), false) + '</div>';
    } else {
      h += '<h4>' + T('أنماط القراءة', 'Reading profiles') + '</h4>';
      Object.keys(RSL.PROFILES).forEach(function (k) { var p = RSL.PROFILES[k], nm = p.n[(LI.ui || 'ar') === 'ar' ? 0 : 1]; h += '<div class="row" style="margin-bottom:6px"><span style="flex:1;min-width:120px">' + nm + (s.prof === k ? ' ✓' : '') + '</span>' + chip('profb', k, T('لهذا الكتاب', 'This book'), false) + chip('profg', k, T('لكل الكتب', 'All books'), false) + '</div>'; });
    }
    h += '<div class="row c" style="margin-top:12px">' + chip('full', '1', T('ملء الشاشة', 'Full screen'), false) + chip('treset', '1', T('إعادة الضبط', 'Reset'), false) + '</div>';
    return h;
  }
  function panelFLegacy() {
    var fs = (RD().getFs ? RD().getFs() : 100);
    var h = '<h4>' + T('حجم الخط', 'Text size') + ': ' + fs + '%</h4><div class="row c">' + chip('fsm', '1', 'A−', false) + chip('fsp', '1', 'A+', false) + '</div>';
    return h + '<div class="row c" style="margin-top:12px">' + chip('full', '1', T('ملء الشاشة', 'Full screen'), false) + '</div>';
  }

  // ---------- actions ----------
  function act(a, v) {
    if (a === 'splay' && S.on && S.neural) { if (S.paused) { S.paused = false; NV.pl && NV.pl.resume(); } else { S.paused = true; NV.pl && NV.pl.pause(); } render(); return; }
    if (a === 'nvtog') { G.neural = !G.neural; saveG(); if (G.neural) { collect(); loadNT().then(function (N) { if (!N.simd()) { G.neural = false; saveG(); NV.msg = T('الصوت العصبي غير متاح على هذا الجهاز: مكوّن WebView قديم ولا يدعم WebAssembly SIMD. حدّث «Android System WebView» من المتجر. يبقى صوت المتصفح.', 'Neural voices are not available on this device: its WebView is too old (no WebAssembly SIMD). Update Android System WebView in the store. The browser voice stays on.'); render(); return; } N.glue.warm(bookLang()); }, function () {}); } if (!G.neural && S.neural) { var at = S.i; endSpeak(); } render(); return; }
    if (a === 'xpwav') { XPW = !XPW; render(); return; }
    if (a === 'xpgo') { var Wd = null; try { Wd = parent.liDesk && parent.liDesk.exBegin ? parent : null; } catch (x) {} if (Wd) { P({ type: 'open-export' }); return; } exportBook(); return; }
    if (a === 'xpcancel') { if (XP.ctl) XP.ctl.abort(); return; }
    if (a === 'nvdl') { nvDownload(v); return; }
    if (a === 'nvcancel') { var dd = NV.dl[v]; if (dd && dd.ctl) dd.ctl.abort(); return; }
    if (a === 'nvdel') { nvDelete(v); return; }
    if (a === 'nvvoice') { if (!v || !NV.N) return; NV.N.glue.setSel(bookLang(), v); if (S.neural && NV.pl) startNeural(NV.pl.pos().i); else render(); return; }
    if (a === 'nvprev') { nvPreview(); return; }
    if (a === 'splay') { if (!S.on) { var u = selUnit(); startSpeak(u >= 0 ? u : firstVisible()); } else if (S.paused) { S.paused = false; S.tok++; cancelSpeech(); speakUnit(S.i, S.k); } else { S.paused = true; S.tok++; cancelSpeech(); } render(); return; }
    if (a === 'sstop') { endSpeak(); return; }
    if (a === 'snext' || a === 'sprev') { collect(); var n = (S.on ? S.i : firstVisible()) + (a === 'snext' ? 1 : -1); n = Math.max(0, Math.min(units.length - 1, n)); startSpeak(n); return; }
    if (a === 'sresume') { startSpeak(Math.min(units.length - 1, parseInt(bget('li-spk') || '0', 10) || 0)); return; }
    if (a === 'sfromsel') { var u2 = selUnit(); startSpeak(u2 >= 0 ? u2 : firstVisible()); return; }
    if (a === 'srate') { G.rate = +v; saveG(); if (S.neural) { NV.pl && NV.pl.setSpeed(G.rate); render(); return; } if (S.on && !S.paused) { S.tok++; cancelSpeech(); speakUnit(S.i, S.k); } render(); return; }
    if (a === 'sscope') { G.scope = v; saveG(); render(); return; }
    if (a === 'svoice') { G.voice = v || ''; saveG(); if (S.on && !S.paused && !S.neural) { S.tok++; cancelSpeech(); speakUnit(S.i, S.k); } return; }
    if (a === 'gstart') { startGuide(); return; }
    if (a === 'gnext') { gMove(1); return; } if (a === 'gprev') { gMove(-1); return; } if (a === 'gstop') { stopGuide(); return; }
    if (a === 'gauto') { GD.auto = !GD.auto; clearTimeout(gtimer); if (GD.auto) gSchedule(); render(); return; }
    if (a === 'gwpm') { G.wpm = +v; saveG(); var h4 = pn.querySelector('h4:nth-of-type(2)'); if (h4) h4.textContent = T('سرعة التحرك التلقائي', 'Auto speed') + ': ' + G.wpm + ' ' + T('كلمة/دقيقة', 'wpm'); return; }
    if (a === 'gvoice') { if (GD.voice) { GD.voice = false; endSpeak(); } else { GD.voice = true; GD.auto = false; clearTimeout(gtimer); startSpeak(GD.i); } render(); return; }
    if (a === 'gband') { G.band = +v; saveG(); if (GD.on) gShow(); render(); return; }
    if (a === 'bmode') { if (v === 'book') G.spread = '1'; G.mode = v; saveG(); if (v === 'book') { if (PG.on) { var p1 = PG.pct(); PG.layout(); PG.goPct(p1); } else enterPaged(); } else exitPaged(); applyType(); render(); return; }
    if (a === 'bmode2') { G.spread = '2'; G.mode = 'book'; saveG(); if (PG.on) { var pp = PG.pct(); PG.layout(); PG.goPct(pp); } else enterPaged(); render(); return; }
    if (a === 'bfit') { G.fit = v; saveG(); if (PG.on) { var pf = PG.pct(); PG.layout(); PG.goPct(pf); } else root.style.setProperty('--li-fitw', v === 'width' ? '1' : ''); render(); return; }
    if (a === 'bzm') { var cz = RD(); if (cz.setFs) { var nf = Math.max(70, Math.min(240, (cz.getFs() || 100) + (+v))); cz.setFs(nf); if (PG.on) setTimeout(function () { var pz = PG.pct(); PG.layout(); PG.goPct(pz); }, 60); } return; }
    if (a === 'bgoto') { var gn = parseInt(v, 10); if (gn >= 1 && PG.on) PG.go(gn - 1, true); return; }
    if (a === 'bch') { chNav(+v); return; }
    if (a === 'bnext') { PG.turn(1); render(); return; } if (a === 'bprev') { PG.turn(-1); render(); return; }
    if (a === 'fsm' || a === 'fsp') { var cur2 = RD().getFs ? RD().getFs() : 100, nf = Math.max(70, Math.min(240, cur2 + (a === 'fsp' ? 10 : -10))); if (RD().setFs) RD().setFs(nf); if (PG.on) { var p = PG.pct(); PG.layout(); PG.goPct(p); } render(); return; }
    if (a === 'fsc') { FSC = v === 'b' ? 'b' : 'g'; render(); return; }
    if (a === 'ftab') { FT = v; render(); return; }
    if (a === 'fprev') { var pr = String(v).split(':'); FPV[pr[0] === 'arabic' ? 'ar' : 'la'] = pr[1]; applyPreviewFaces(); render(); return; }
    if (a === 'fuse') { var pu = String(v).split(':'), o1 = {}; o1[pu[0] === 'arabic' ? 'ar' : 'la'] = pu[1]; rsEdit(o1); return; }
    if (a === 'fclr') { var o2 = {}; o2[v === 'arabic' ? 'ar' : 'la'] = ''; FPV[v === 'arabic' ? 'ar' : 'la'] = ''; rsEdit(o2); return; }
    if (a === 'one' || a === 'wt' || a === 'al' || a === 'dir') { var o3 = {}; o3[a] = v; rsEdit(o3); return; }
    if (a === 'tw') { rsEdit({ tw: v === 'o' ? '' : v }); return; }
    if (a === 'th') { rsEdit({ th: v }); return; }
    if (a === 'hc') { rsEdit({ hc: +v }); return; }
    if (a.indexOf('rs-') === 0) { var rk = a.slice(3), rv = +v, lb = D.getElementById('rsl-' + rk); if (lb) lb.textContent = rv + (rk === 'lh' ? '' : (rk === 'mg' ? '%' : 'em')); var o4 = {}; o4[rk] = rv; rsLater(o4); return; }
    if (a === 'profb') { rsProfile(v, 'b'); return; } if (a === 'profg') { rsProfile(v, 'g'); return; }
    if (a === 'fuseglobal') { if (BK) { BK = { use: 'g', s: BK.s }; bset('li-rs', JSON.stringify(BK)); } FSC = 'g'; applyType(); render(); return; }
    if (a === 'rsreset' || a === 'treset') { if (FSC === 'b') { BK = null; bset('li-rs', ''); } else { delete G.rs; G.ff = ''; G.lh = ''; G.w = ''; G.just = 0; saveG(); } applyType(); render(); return; }
    if (a === 'vol') { G.vol = Math.max(0, Math.min(1, (+v) / 100)); if (G.vol > 0) G.mute = 0; saveG(); volApply(true); return; }
    if (a === 'volup' || a === 'voldn') { G.vol = Math.max(0, Math.min(1, Math.round((effBase() + (a === 'volup' ? 0.1 : -0.1)) * 10) / 10)); if (G.vol > 0) G.mute = 0; saveG(); volApply(false); render(); return; }
    if (a === 'vmute') { G.mute = G.mute ? 0 : 1; saveG(); volApply(false); render(); return; }
  }

  // book frame scroll in paged mode: keep progress in sync if something jumped the view (TOC, search, notes)
  var snapT = null;
  function bodyScrolled() { if (!PG.on) return; clearTimeout(snapT); snapT = setTimeout(function () { var n = PG.pos(); if (Math.abs(Math.abs(D.body.scrollLeft) - n * PG.step) > 2) PG.go(n); else PG.status(); }, 160); }
  addEventListener('message', function (e) { var d = e.data; if (d && d.liCmd === 'theme' && d.vars) { var v = d.vars, st = root.style; st.setProperty('--li-card', v['--card'] || ''); st.setProperty('--li-surf', v['--surf'] || v['--card'] || ''); st.setProperty('--li-ink', v['--text'] || ''); st.setProperty('--li-line', v['--line'] || ''); st.setProperty('--li-btn', v['--btn-bg'] || v['--bg'] || ''); st.setProperty('--li-acc', v['--accent'] || v['--text'] || ''); st.setProperty('--li-onacc', v['--card'] || '#fff'); st.setProperty('--li-shade', v['--shade'] || ''); root.setAttribute('data-li-motion', d.motion || 'gentle'); }
    if (d && d.liCmd === 'dockopen' && /^[LGBF]$/.test(d.panel)) { try { cur = ''; open(d.panel); } catch (x) {} }
    if (d && d.liCmd === 'spkstop') { try { endSpeak(); } catch (x) {} }
    if (d && d.liCmd === 'spkpp' && S.on) { try { act('splay'); } catch (x) {} }
    if (d && d.liCmd === 'xchap') { try { var cl = chapterList(); P({ type: 'xchap-r', kind: cl.kind, chapters: cl.chapters, lang: bookLang() }); } catch (x) { P({ type: 'xchap-r', error: String(x && x.message || x) }); } }
    if (d && d.liCmd === 'spkq') { P({ type: 'spk-info', info: { on: !!S.on, paused: !!S.paused, cur: (S.i | 0) + 1, total: units.length } }); } });
  function init() {
    mount(); applyType(); wake(); D.body.addEventListener('scroll', bodyScrolled, { passive: true });
    try { if (SSf() && SSf().onvoiceschanged !== undefined) SSf().onvoiceschanged = function () { if (cur === 'L') render(); }; } catch (e) {}
    if (G.mode === 'book') { collect(); setTimeout(function () { enterPaged(); var ip = window.__liInitPct; if (ip > 0 && ip < 99) PG.goPct(ip); applyType(); }, 350); }
    window.__liDock = { lookahead: function () { return LOOK; }, act: act, open: open, state: function () { return { speaking: S.on, paused: S.paused, guide: GD.on, paged: PG.on, page: PG.page, pages: PG.pages, i: S.i, gi: GD.i }; }, PG: PG };
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', init); else init();
  addEventListener('beforeunload', function () { cancelSpeech(); if (spkLast) { spkLast = false; P({ type: 'speak-state', on: false }); } });
})();
