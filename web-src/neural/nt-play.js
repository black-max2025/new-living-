/* Neural playback: queued synthesis (next piece is made while the current one plays), WebAudio scheduling, highlight driven by the audio clock.
   Highlight: CSS Custom Highlight API when the browser has it (word when the model gives phoneme timing, sentence otherwise); nothing is guessed. */
(function (root) {
  'use strict';
  var NT = root.NT = root.NT || {};

  // ---------- text pieces: sentences, long ones cut at a comma / space; offsets refer to the unit text ----------
  NT.chunks = function (text, max) {
    max = max || 200; var out = [], re = /[^.!?؟۔…\n]+(?:[.!?؟۔…]+["'»”)\]]*)?\s*/g, m;
    while ((m = re.exec(text))) {
      var s = m.index, e = m.index + m[0].replace(/\s+$/, '').length; if (e <= s) continue;
      while (e - s > max) { var cut = -1, seg = text.slice(s, s + max); var c = Math.max(seg.lastIndexOf('، '), seg.lastIndexOf(', '), seg.lastIndexOf('; '), seg.lastIndexOf(': ')); cut = c > 60 ? c + 2 : seg.lastIndexOf(' '); if (cut < 40) cut = max; out.push({ s: s, e: s + cut }); s += cut; while (s < e && /\s/.test(text[s])) s++; }
      if (e > s) { var p = out[out.length - 1]; if (p && p.e <= s && (e - s) < 8 && (s - p.e) < 3 && (p.e - p.s) + (e - s) < max) p.e = e; else out.push({ s: s, e: e }); }
    }
    return out;
  };

  // ---------- highlight ----------
  var HL = NT.hl = {
    ok: function (win) { try { return !!(win.CSS && win.CSS.highlights && win.Highlight); } catch (e) { return false; } },
    // position table of the unit text as the dock reads it (whitespace collapsed, trimmed): collapsed index -> [text node, offset]
    table: function (el) {
      if (el.__ntT && el.__ntT.len === el.textContent.length) return el.__ntT.pos;
      var pos = [], w = el.ownerDocument.createTreeWalker(el, 4), n, last = ' ', any = false;
      while ((n = w.nextNode())) { var d = n.data; for (var i = 0; i < d.length; i++) { var sp = /\s/.test(d[i]); if (sp) { if (last === ' ') continue; last = ' '; pos.push([n, i]); } else { last = d[i]; pos.push([n, i]); } } }
      while (pos.length && /\s/.test(pos[pos.length - 1][0].data[pos[pos.length - 1][1]])) pos.pop();
      el.__ntT = { len: el.textContent.length, pos: pos }; return pos;
    },
    range: function (el, s, e) {
      var pos = HL.table(el); if (!pos.length || s >= pos.length) return null; e = Math.min(e, pos.length); if (e <= s) return null;
      var r = el.ownerDocument.createRange(), a = pos[s], b = pos[e - 1]; try { r.setStart(a[0], a[1]); r.setEnd(b[0], b[1] + 1); } catch (x) { return null; } return r;
    },
    set: function (win, name, r) { try { if (r) win.CSS.highlights.set(name, new win.Highlight(r)); else win.CSS.highlights.delete(name); } catch (e) {} },
    clear: function (win) { try { win.CSS.highlights.delete('li-word'); win.CSS.highlights.delete('li-sent'); } catch (e) {} }
  };

  // ---------- player ----------
  // opt: ctx (AudioContext made inside a user gesture), engine (loaded), voice, speed, count, text(i) -> unit text, hooks {unit(i), chunk(i,s,e), word(i,s,e)|null, done(i), end(), error(err,i)}
  NT.player = function (opt) {
    var ctx = opt.ctx, H = opt.hooks || {}, tok = 0, Q = [], ni = 0, nk = 0, endT = 0, first = true, stopAt = opt.stopAt == null ? Infinity : opt.stopAt, ch = {}, cur = null, timer = 0, speed = opt.speed || 1, voice = opt.voice, running = false, finished = false;
    var LEAD = 9;
    function pieces(i) { return ch[i] || (ch[i] = NT.chunks(opt.text(i))); }
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function stopSrc() { Q.forEach(function (q) { try { q.src.onended = null; q.src.stop(); } catch (e) {} }); Q = []; }
    function produce(my) {
      return (function loop() {
        if (my !== tok) return;
        while (ni < opt.count && ni <= stopAt && nk >= pieces(ni).length) { ni++; nk = 0; }
        if (ni >= opt.count || ni > stopAt) { finished = true; return; }
        if (endT - ctx.currentTime > LEAD) return sleep(150).then(loop);
        var i = ni, k = nk, p = pieces(i)[k], wasFirst = first, full = opt.text(i);
        // the very first piece is kept short so the sound starts sooner; the rest of that sentence becomes the next piece
        if (wasFirst && p.e - p.s > 110) { var seg = full.slice(p.s, p.s + 90), ct = Math.max(seg.lastIndexOf(', '), seg.lastIndexOf('، '), seg.lastIndexOf('; '), seg.lastIndexOf(': '), seg.lastIndexOf(' ')); if (ct > 35) { var ne = p.s + ct + 1, rs = ne; while (rs < p.e && /\s/.test(full[rs])) rs++; ch[i].splice(k, 1, { s: p.s, e: ne }, { s: rs, e: p.e }); p = ch[i][k]; } }
        var text = full.slice(p.s, p.e); nk++; first = false;
        function mk(t) { return Promise.resolve().then(function () { return opt.engine.synth(text, { voice: voice, speed: speed, first: wasFirst }); }).catch(function (e) { if (t < 1 && my === tok) return mk(t + 1); throw e; }); }
        return mk(0).then(function (r) {
          if (my !== tok) return;
          if (!r || !r.pcm) throw new Error('no audio returned');
          if (!r.pcm.length) { if (r.empty || !/[\p{L}\p{N}]/u.test(text)) return loop(); throw new Error('empty audio for: ' + text.slice(0, 40)); } // text without anything speakable (punctuation, symbols, other script) is skipped
          var buf = ctx.createBuffer(1, r.pcm.length, r.sr); buf.copyToChannel(r.pcm, 0);
          var src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
          var at = Math.max(ctx.currentTime + 0.04, endT), dur = buf.duration, lastP = k === pieces(i).length - 1;
          src.start(at); endT = at + dur + (lastP ? 0.28 : 0.14);
          Q.push({ i: i, k: k, off: p.s, e: p.e, t0: at, dur: dur, words: r.timing === 'phoneme' ? r.words : null, last: lastP, src: src });
          return loop();
        });
      })();
    }
    function tick() {
      if (!running) return; var t = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0), q = null, n = 0;
      for (n = 0; n < Q.length; n++) { if (Q[n].t0 <= t) q = Q[n]; else break; }
      if (q && t < q.t0 + q.dur + 0.3) {
        if (q !== cur) {
          if (cur && cur.last && (!q || q.i !== cur.i) && H.done) H.done(cur.i);
          var newUnit = !cur || cur.i !== q.i; cur = q; if (newUnit && H.unit) H.unit(q.i); if (H.chunk) H.chunk(q.i, q.off, q.e); cur.w = -1;
        }
        if (q.words && H.word) {
          var rel = t - q.t0, w = -1; for (var j = 0; j < q.words.length; j++) { if (q.words[j].t0 <= rel) w = j; else break; }
          if (w >= 0 && w !== q.w) { q.w = w; H.word(q.i, q.off + q.words[w].s, q.off + q.words[w].e); }
        }
      }
      while (Q.length > 2 && Q[1].t0 + Q[1].dur < t - 1) Q.shift();
      if (finished && endT <= ctx.currentTime + 0.05) { var li = cur && cur.last ? cur.i : -1; running = false; clearInterval(timer); if (li >= 0 && H.done) H.done(li); if (H.end) H.end(); }
    }
    var P = {
      start: function (i, k) {
        tok++; stopSrc(); ni = i; nk = k || 0; endT = ctx.currentTime; first = true; finished = false; cur = null; running = true; var my = tok;
        clearInterval(timer); timer = setInterval(tick, 60);
        return ctx.resume().then(function () { endT = ctx.currentTime; return produce(my); }).catch(function (e) { if (my === tok) { P.stop(); H.error && H.error(e, ni); } });
      },
      pause: function () { return ctx.suspend(); },
      resume: function () { return ctx.resume(); },
      stop: function () { tok++; running = false; clearInterval(timer); stopSrc(); cur = null; try { ctx.suspend(); } catch (e) {} },
      pos: function () { return cur ? { i: cur.i, k: cur.k } : { i: ni, k: nk }; },
      setSpeed: function (v) { speed = v; if (running) { var p = P.pos(); P.start(p.i, p.k); } },
      setVoice: function (v) { voice = v; if (running) { var p = P.pos(); P.start(p.i, p.k); } },
      ordered: function () { return Q.map(function (q) { return q.i + ':' + q.k; }); }
    };
    return P;
  };

  // ---------- utterance queue (used by the PDF reader and anything that speaks piece by piece) ----------
  // speak(text, {start, end, error}) like a speech utterance; pieces are made ahead while the current one plays; cancel() drops everything at once.
  NT.speaker = function (opt) {
    var ctx = opt.ctx, eng = opt.engine, voice = opt.voice, speed = opt.speed || 1, vol = opt.vol == null ? 1 : opt.vol, items = [], tok = 0, endT = 0, busy = false, timer = 0, LEAD = 9, dead = false;
    var gain = ctx.createGain(); gain.gain.value = vol; gain.connect(ctx.destination);
    function pump(my) {
      if (busy || my !== tok) return; busy = true;
      (function loop() {
        if (my !== tok) { busy = false; return; }
        var it = null; for (var i = 0; i < items.length; i++) if (items[i].st === 0) { it = items[i]; break; }
        if (!it) { busy = false; return; }
        if (endT - ctx.currentTime > LEAD) { busy = false; setTimeout(function () { pump(tok); }, 200); return; }
        it.st = 1;
        Promise.resolve().then(function () { return eng.synth(it.text, { voice: voice, speed: speed, first: false }); }).then(function (r) {
          if (my !== tok) return;
          if (!r || !r.pcm || !r.pcm.length) { it.st = 3; return; }
          var buf = ctx.createBuffer(1, r.pcm.length, r.sr); buf.copyToChannel(r.pcm, 0);
          var src = ctx.createBufferSource(); src.buffer = buf; src.connect(gain); var at = Math.max(ctx.currentTime + 0.04, endT); src.start(at); endT = at + buf.duration + 0.18;
          it.t0 = at; it.dur = buf.duration; it.src = src; it.st = 2;
        }, function (e) { if (my !== tok) return; it.st = 4; it.err = e; }).then(loop);
      })();
    }
    function tick() {
      var t = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
      while (items.length) {
        var it = items[0];
        if (it.st === 3) { items.shift(); try { it.cb.start && it.cb.start(); it.cb.end && it.cb.end(); } catch (e) {} continue; }
        if (it.st === 4) { items.shift(); try { it.cb.error && it.cb.error(it.err); } catch (e) {} continue; }
        if (it.st === 2) { if (!it.on && t >= it.t0) { it.on = true; try { it.cb.start && it.cb.start(); } catch (e) {} } if (t >= it.t0 + it.dur) { items.shift(); try { it.cb.end && it.cb.end(); } catch (e) {} continue; } }
        break;
      }
      pump(tok);
    }
    timer = setInterval(tick, 70);
    return {
      speak: function (text, cb) { if (dead) return; items.push({ text: text, cb: cb || {}, st: 0 }); pump(tok); },
      cancel: function () { tok++; items.forEach(function (i) { try { i.src && i.src.stop(); } catch (e) {} }); items = []; endT = ctx.currentTime; busy = false; },
      pause: function () { return ctx.suspend(); }, resume: function () { return ctx.resume(); },
      setVolume: function (v) { vol = v; gain.gain.value = v; }, close: function () { dead = true; this.cancel(); clearInterval(timer); try { gain.disconnect(); } catch (e) {} },
      pending: function () { return items.length; }
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
