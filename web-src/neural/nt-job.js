/* Audiobook jobs (Windows shell). A job turns a whole book into audio in the background, independent of the reader:
   - the book is opened once in a hidden page only to read its text and its real chapter structure;
   - every chapter is spoken by a private engine (never the reader's running session), encoded, and kept on disk as a frame file;
   - a finished chapter can be saved at once; the whole book can be saved only when every chapter is complete, so a fragment is never shown as the book;
   - frame files stay on disk, so a stopped job resumes with the finished chapters untouched. */
(function (root) {
  'use strict';
  var NT = root.NT = root.NT || {}, J = NT.job = {}, X = NT.exporter, KEY = 'li-expjobs';
  var T = function (a, e) { return typeof root.T === 'function' ? root.T(a, e) : e; };
  // text with numbers: the translated sentence keeps {n}-style marks that are filled in afterwards
  var TV = function (a, e, v) { var t = T(a, e); Object.keys(v || {}).forEach(function (k) { t = t.split('{' + k + '}').join(v[k]); }); return t; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var jobs = {}, R = null, ov = null, pill = null, shownId = '', repT = 0, ioBusy = '';
  try { jobs = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { jobs = {}; }
  Object.keys(jobs).forEach(function (k) { if (jobs[k].state === 'running') jobs[k].state = 'interrupted'; });
  function save() { try { localStorage.setItem(KEY, JSON.stringify(jobs)); } catch (e) {} }
  function jid(b) { return 'j-' + String(b.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 40); }
  function pad(i) { return ('000' + i).slice(-4); }
  function fname(i) { return 'ch' + pad(i) + '.fr'; }
  function u32le(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
  function active() { try { return !!(root.__liReadActive && root.__liReadActive()); } catch (e) { return false; } }
  function fmtT(ms) {
    if (!isFinite(ms) || ms < 0) return '';
    var m = Math.round(ms / 60000); if (ms < 90000) return T('أقل من دقيقتين', 'under 2 minutes');
    if (m < 90) return TV('نحو {n} دقيقة', 'about {n} minutes', { n: m });
    var h = Math.floor(m / 60), r = m % 60; return TV('نحو {h} ساعة و{m} دقيقة', 'about {h} h {m} min', { h: h, m: r });
  }
  function fmtFmt(f) { return !f ? '' : f.fmt === 'm4a' ? 'M4A · AAC-LC · ' + Math.round(f.bitrate / 1000) + ' kbps' : 'Ogg · Opus · ' + Math.round(f.bitrate / 1000) + ' kbps'; }
  function ext(f) { return f && f.fmt === 'ogg' ? 'ogg' : 'm4a'; }

  // ---- the hidden page that only supplies the text and the chapter structure ----
  function openSource(b) {
    return new Promise(function (ok, no) {
      var el = document.createElement('iframe'); el.setAttribute('aria-hidden', 'true'); el.setAttribute('sandbox', 'allow-scripts allow-same-origin');
      el.style.cssText = 'position:fixed;left:-9999px;top:0;width:900px;height:1100px;border:0;opacity:0;pointer-events:none'; var waits = {};
      function on(e) { var d = e.data; if (e.source !== el.contentWindow || !d || !d.liBook) return;
        if (d.type === 'ready' && b.format === 'pdf') { try { el.contentWindow.postMessage({ liCmd: 'init', annots: [], pct: 0, prefs: { fs: 100, theme: 'original' }, pdf: b.pdf }, '*'); } catch (x) {} }
        var w = waits[d.type]; if (w && (w.n == null || w.n === d.n)) w.f(d); }
      window.addEventListener('message', on); document.body.appendChild(el);
      var src = {
        close: function () { window.removeEventListener('message', on); try { el.src = 'about:blank'; el.remove(); } catch (x) {} },
        ask: function (cmd, type, extra, ms) {
          return new Promise(function (res, rej) {
            var t0 = Date.now(), iv = 0; waits[type] = { n: extra && extra.n != null ? extra.n : null, f: function (d) { clearInterval(iv); delete waits[type]; res(d); } };
            function send() { if (Date.now() - t0 > ms) { clearInterval(iv); delete waits[type]; return rej(Object.assign(new Error('the book page did not answer'), { code: 'source' })); } try { el.contentWindow.postMessage(Object.assign({ liCmd: cmd }, extra || {}), '*'); } catch (x) {} }
            send(); iv = setInterval(send, 1500);
          });
        } };
      Promise.resolve(root.api.frameSrc(b)).then(function (x) { if (x.srcdoc != null) el.srcdoc = x.srcdoc; else el.src = x.src; ok(src); }, no);
    });
  }

  // ---- frame files ----
  function rawWriter(jobId, name) {
    var D = root.liDesk, buf = [], n = 0, chain = D.exBegin(jobId, name);
    function flush() { if (!n) return chain; var all = new Uint8Array(n), k = 0; buf.forEach(function (p) { all.set(p, k); k += p.length; }); buf = []; n = 0; chain = chain.then(function () { return D.exAppend(jobId, name, all); }); return chain; }
    function put(u8) { buf.push(u8); n += u8.length; return n >= 262144 ? flush() : chain; }
    return {
      start: function (m) { var j = new TextEncoder().encode(JSON.stringify(m)); return put(new Uint8Array(u32le(j.length).concat(Array.prototype.slice.call(j)))); },
      frame: function (u, d) { var h = new Uint8Array(u32le(u.length).concat(u32le(d | 0))); return put(h).then(function () { return put(u); }); },
      end: function () { return flush(); }
    };
  }

  // ---- estimates from real speed: characters spoken per second so far, against the characters still to speak ----
  function est() {
    if (!R) return null; var j = R.job, st = R.stat, ms = Date.now() - R.t0;
    if (st.chars < 800 || ms < 8000) return { ready: false };
    var rate = st.chars / ms, avgPage = R.pages ? st.chars / R.pages : 0, rem = 0, curRem = 0, unknown = false;
    j.chapters.forEach(function (c, i) {
      if (c.done) return; var total = c.chars || (c.pages && avgPage ? c.pages * avgPage : 0);
      if (!total) { unknown = true; return; }
      var left = (R.cur && R.cur.i === i) ? Math.max(0, total - R.cur.chars) : total; rem += left; if (R.cur && R.cur.i === i) curRem = left;
    });
    if (unknown) return { ready: false };
    return { ready: true, next: curRem / rate, all: rem / rate };
  }

  // ---- running a job ----
  function start(b, job) {
    if (R) return;
    var X0 = NT.exporter, D = root.liDesk, G = {}; try { G = JSON.parse(localStorage.getItem('li-dock') || '{}') || {}; } catch (e) {}
    R = { job: job, ctl: new AbortController(), stat: { chars: 0 }, pages: 0, cur: null, t0: Date.now(), texts: null, src: null };
    job.state = 'running'; job.err = ''; save(); ui(); note(T('بدأ إنشاء الكتاب الصوتي', 'Audiobook creation started'), job.title, true);
    var src0 = null, texts = null, isPdf = b.format === 'pdf';
    openSource(b).then(function (s) { R.src = s; return s.ask('xchap', 'xchap-r', {}, 120000); }).then(function (r) {
      if (r.error || !r.chapters || !r.chapters.length) throw Object.assign(new Error(r.error || 'no readable text'), { code: 'nochapters' });
      job.lang = (r.lang || 'en').slice(0, 2); texts = isPdf ? null : r.chapters.map(function (c) { return c.texts; });
      var meta = r.chapters.map(function (c, i) { var ch = { title: c.title || '', kind: c.kind || 'chapter', done: false }; if (isPdf) { ch.from = c.from; ch.to = c.to; ch.pages = c.to - c.from + 1; ch.chars = 0; } else { ch.units = c.texts.length; ch.chars = c.texts.reduce(function (n, t) { return n + t.length; }, 0); } return ch; });
      var same = job.chapters && job.chapters.length === meta.length && job.chapters.every(function (c, i) { return c.title === meta[i].title && c.units === meta[i].units && c.from === meta[i].from; });
      if (!same) { if (job.chapters && job.chapters.length) { return D.exRm(job.id).then(function () { job.chapters = meta; job.fmt = null; }); } job.chapters = meta; }
    }).then(function () {
      job.noun = isPdf ? (job.chapters[0] && job.chapters[0].kind === 'pages' ? 'pages' : 'chapters') : (job.chapters[0] && job.chapters[0].kind === 'section' ? 'sections' : 'chapters'); save();
      return X0.source(job.lang, { neural: !!G.neural, voice: G.voice, rate: G.rate, own: true });
    }).then(function (src) {
      src0 = src; job.voiceLabel = src.kind === 'neural' ? src.label : (G.voice || T('صوت النظام', 'System voice'));
      return job.fmt ? { fmt: job.fmt.fmt, rate: job.fmt.rate, bitrate: job.fmt.bitrate } : X0.pickFormat(src.sr, '');
    }).then(function (pk) {
      if (!pk) throw Object.assign(new Error('no audio compressor'), { code: 'nocodec' });
      job.fmt = pk; save(); ui();
      var i = 0, total = job.chapters.length;
      function chapter() {
        while (i < total && job.chapters[i].done) i++;
        if (i >= total) return;
        var c = job.chapters[i], k = 0, pg = c.from, idx = i, units = isPdf ? c.pages : c.units; R.cur = { i: idx, chars: 0, done: 0, total: units }; ui();
        var w = rawWriter(job.id, fname(idx));
        function next() {
          if (isPdf) { if (pg > c.to) return Promise.resolve(null); var n = pg++; return R.src.ask('xpage', 'xpage-r', { n: n }, 90000).then(function (d) { R.pages++; var t = d.text || ''; return { text: t }; }); }
          return Promise.resolve(k < texts[idx].length ? { text: texts[idx][k++] } : null);
        }
        var lastLen = 0, nx = next; next = function () { return nx().then(function (u) { lastLen = u ? u.text.length : 0; return u; }); };
        return X0.run({ raw: w, pick: job.fmt, synth: src0.synth, signal: R.ctl.signal, total: units, next: next,
          pace: function () { return active() ? new Promise(function (r) { setTimeout(r, 350); }) : null; },
          onProgress: function (d) { R.cur.done = d; R.cur.chars += lastLen; R.stat.chars += lastLen; if (isPdf) c.chars = c.chars || 0; uiSoon(); } })
        .then(function (res) {
          if (res.partial) throw Object.assign(new Error(res.error || 'the chapter stopped'), { code: 'run' });
          return root.liDesk.exCommit(job.id, fname(idx));
        }).then(function () {
          c.done = true; c.secs = 0; if (isPdf) c.chars = R.cur.chars; save(); R.cur = null;
          var left = job.chapters.filter(function (x) { return !x.done; }).length;
          if (left) note(TV('الجزء {n} جاهز للحفظ', 'Part {n} is ready to save', { n: idx + 1 }), chTitle(job, idx), false);
          ui(); return chapter();
        });
      }
      return chapter();
    }).then(function () {
      job.state = 'done'; save(); finish(); note(T('الكتاب الصوتي جاهز', 'The audiobook is ready'), job.title, true);
    }).catch(function (e) {
      var ab = e && e.code === 'abort'; job.state = ab ? 'cancelled' : 'error'; job.err = ab ? '' : errText(e); save(); finish();
      if (!ab) note(T('توقف إنشاء الكتاب الصوتي', 'Audiobook creation stopped'), job.title + ' — ' + job.err, true);
    });
  }
  function finish() { try { R && R.src && R.src.close(); } catch (e) {} try { NT.exporter.freeOwn(); } catch (e) {} R = null; ui(); }
  function errText(e) {
    var c = e && e.code, m = String(e && e.message || e || '').slice(0, 140);
    return c === 'nocodec' ? T('هذا الجهاز لا يملك ضاغط صوت (AAC أو Opus). لم يُنشأ شيء.', 'This device has no audio compressor (AAC or Opus). Nothing was made.') : c === 'nolang' || c === 'nopack' ? T('لا يوجد صوت عصبي منزّل للغة هذا الكتاب.', 'No neural voice is downloaded for this book language.') : c === 'nosource' ? T('لا يمكن توليد صوت هذا الكتاب على هذا الجهاز.', 'This device cannot make audio for this book.') : c === 'nochapters' || c === 'source' ? T('تعذّر قراءة نص الكتاب.', 'The text of the book could not be read.') + ' ' + m : T('توقف التوليد:', 'Generation stopped:') + ' ' + m;
  }
  function chTitle(j, i) { var c = j.chapters[i]; if (c.title) return c.title; return c.kind === 'pages' ? TV('الصفحات {a}–{b}', 'Pages {a}–{b}', { a: c.from, b: c.to }) : c.kind === 'front' ? T('البداية', 'Beginning') : c.kind === 'section' ? TV('القسم {n}', 'Section {n}', { n: i + 1 }) : TV('الجزء {n}', 'Part {n}', { n: i + 1 }); }
  function note(t, b, sys) { try { root.toast && root.toast(t + ' — ' + b); } catch (e) {} if (sys) try { root.liDesk.exNotify(t, b); } catch (e) {} }

  // ---- saving ----
  function safe(s) { return String(s || 'book').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 70) || 'book'; }
  function saveParts(j, idxs, label) {
    if (ioBusy) return; var ok = idxs.every(function (i) { return j.chapters[i] && j.chapters[i].done; });
    if (!ok) { root.toast && root.toast(T('لا يمكن الحفظ قبل اكتمال الأجزاء كلها.', 'Cannot save before every part is complete.')); return; }
    ioBusy = label; ui(); var sk = null;
    X.sink(safe(j.title) + (idxs.length === 1 ? ' - ' + (idxs[0] + 1) + ' ' + safe(chTitle(j, idxs[0])) : ''), ext(j.fmt)).then(function (s) {
      if (!s) { ioBusy = ''; ui(); return; } sk = s;
      return X.assemble(s, idxs.map(function (i) { return { job: j.id, name: fname(i) }; }), function (n, t) { ioBusy = TV('جارٍ الحفظ {n} / {t}', 'Saving {n} / {t}', { n: n, t: t }); uiSoon(); }).then(function () { return s.close(true); }).then(function () { ioBusy = ''; note(T('تم الحفظ', 'Saved'), (s.path || ''), true); ui(); });
    }).catch(function (e) { ioBusy = ''; if (sk) { try { sk.close(false); } catch (x) {} } root.toast && root.toast(T('تعذّر الحفظ: ', 'Saving failed: ') + String(e && e.message || e).slice(0, 120)); ui(); });
  }

  // ---- screen ----
  var uit = 0; function uiSoon() { if (uit) return; uit = setTimeout(function () { uit = 0; ui(); }, 500); }
  function ui() {
    var j = jobs[shownId] || null;
    if (!pill) { pill = document.createElement('button'); pill.id = 'exppill'; pill.style.cssText = 'position:fixed;inset-inline-start:12px;bottom:72px;z-index:61;display:none;padding:8px 12px;border-radius:18px;border:1px solid var(--line,#444);background:var(--side,#222);color:var(--text,#fff);cursor:pointer;font:inherit;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.3)'; pill.onclick = function () { J.show(); }; document.body.appendChild(pill); }
    if (R) { var j2 = R.job, d = j2.chapters.filter(function (c) { return c.done; }).length; pill.style.display = ov && ov.style.display !== 'none' ? 'none' : 'block'; pill.textContent = TV('كتاب صوتي: {n} / {t}', 'Audiobook: {n} / {t}', { n: d, t: j2.chapters.length }); } else pill.style.display = 'none';
    if (!ov || ov.style.display === 'none' || !j) return;
    var running = !!R && R.job === j, done = j.chapters.filter(function (c) { return c.done; }).length, n = j.chapters.length, all = n && done === n;
    var pct = n ? Math.round(100 * (done + (running && R.cur && R.cur.total ? R.cur.done / R.cur.total : 0)) / n) : 0, e = running ? est() : null;
    var noun = j.noun === 'pages' ? T('مقاطع الصفحات', 'page ranges') : j.noun === 'sections' ? T('أقسام', 'sections') : T('فصول', 'chapters');
    var h = '<div class="xh"><b>' + esc(j.title) + '</b><button data-x="close" aria-label="' + T('إغلاق', 'Close') + '">✕</button></div>';
    h += '<div class="xm">' + T('اللغة', 'Language') + ': ' + esc((root.langName ? root.langName(j.lang) : j.lang) || '') + (j.voiceLabel ? ' · ' + T('الصوت', 'Voice') + ': ' + esc(j.voiceLabel) : '') + (j.fmt ? ' · ' + esc(fmtFmt(j.fmt)) : '') + '</div>';
    if (j.noun === 'sections') h += '<div class="xm">' + T('لم يُعثر على عناوين فصول في هذا الكتاب، فقُسّم إلى أقسام متقاربة الطول. هذه ليست فصولًا حقيقية.', 'No chapter headings were found, so the book is split into sections of similar length. These are not real chapters.') + '</div>';
    if (j.noun === 'pages') h += '<div class="xm">' + T('لا يملك هذا الملف فهرس فصول موثوقًا، فقُسّم إلى مقاطع من عشر صفحات.', 'This file has no reliable chapter outline, so it is split into ranges of ten pages.') + '</div>';
    h += '<div class="xs" role="status">' + (running ? T('جارٍ التوليد في الخلفية. يمكنك متابعة القراءة وتصفح المكتبة.', 'Generating in the background. You can keep reading and browsing the library.') : j.state === 'done' ? T('اكتمل. الكتاب الصوتي جاهز للحفظ كاملًا.', 'Finished. The complete audiobook is ready to save.') : j.state === 'error' ? '<span style="color:#e5736b">' + esc(j.err) + '</span> ' + T('الأجزاء المكتملة محفوظة، ويمكنك المتابعة.', 'Finished parts are kept; you can resume.') : j.state === 'cancelled' ? T('أُلغي. الأجزاء المكتملة محفوظة ويمكن حفظها أو المتابعة.', 'Cancelled. Finished parts are kept; save them or resume.') : j.state === 'interrupted' ? T('انقطع العمل. الأجزاء المكتملة محفوظة ويمكن المتابعة.', 'The work was interrupted. Finished parts are kept; you can resume.') : T('لم يبدأ بعد.', 'Not started yet.')) + '</div>';
    if (n) h += '<div class="xp"><i style="width:' + pct + '%"></i></div><div class="xm">' + done + ' / ' + n + ' ' + noun + ' · ' + pct + '%' + (n - done ? ' · ' + TV('المتبقي {n}', '{n} remaining', { n: n - done }) : '') + '</div>';
    if (running) {
      h += '<div class="xm">' + (e && e.ready ? (R.cur && done + 1 < n ? TV('الجزء التالي خلال {t}', 'Next part in {t}', { t: fmtT(e.next) }) + ' · ' : '') + TV('الكتاب كاملًا خلال {t}', 'Whole book in {t}', { t: fmtT(e.all) }) : T('جارٍ حساب الوقت المتبقي…', 'Calculating the time left…')) + '</div>';
      if (active()) h += '<div class="xm">' + T('القراءة العادية تعمل الآن، فيتباطأ التوليد قليلًا ليبقى صوتها سلسًا.', 'Normal reading is playing, so generation slows a little to keep it smooth.') + '</div>';
    }
    h += '<div class="xl">' + j.chapters.map(function (c, i) {
      var st = c.done ? T('جاهز', 'Ready') : running && R.cur && R.cur.i === i ? (R.cur.total ? TV('قيد التوليد {n}٪', 'Generating {n}%', { n: Math.round(100 * R.cur.done / R.cur.total) }) : T('قيد التوليد', 'Generating')) : T('بالانتظار', 'Waiting');
      return '<div class="xr"><span class="xt">' + (i + 1) + '. ' + esc(chTitle(j, i)) + '</span><span class="xz">' + st + '</span>' + (c.done ? '<button data-x="sv" data-i="' + i + '"' + (ioBusy ? ' disabled' : '') + '>' + T('حفظ', 'Save') + '</button>' : '') + '</div>';
    }).join('') + '</div>';
    h += '<div class="xa">' + (running ? '<button data-x="cancel">' + T('إلغاء المهمة', 'Cancel job') + '</button>' : (all ? '' : '<button class="pr" data-x="go">' + (done ? T('متابعة', 'Resume') : T('إنشاء كتاب صوتي للكتاب كاملًا', 'Create audiobook for the entire book')) + '</button>')) +
      (all && !running ? '<button class="pr" data-x="svall"' + (ioBusy ? ' disabled' : '') + '>' + T('حفظ الكتاب الصوتي كاملًا', 'Save the complete audiobook') + '</button>' : '') +
      (!running && j.chapters.length ? '<button data-x="del">' + T('حذف الملفات المؤقتة', 'Delete temporary files') + '</button>' : '') + '</div>';
    if (ioBusy) h += '<div class="xm">' + esc(ioBusy) + '</div>';
    h += '<div class="xm">' + T('الحفظ الكامل لا يُتاح إلا عند اكتمال كل الأجزاء، حتى لا يُحفظ جزء ناقص على أنه الكتاب.', 'Saving the whole book is offered only when every part is complete, so a fragment is never saved as the book.') + '</div>';
    ov.querySelector('.xc').innerHTML = h;
  }
  function build() {
    if (ov) return; ov = document.createElement('div'); ov.id = 'expov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    var st = document.createElement('style'); st.textContent = '#expov{position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center}#expov .xc{width:min(640px,94vw);max-height:88vh;overflow:auto;background:var(--side,#222);color:var(--text,#fff);border:1px solid var(--line,#444);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:8px}#expov .xh{display:flex;justify-content:space-between;align-items:center;gap:8px}#expov .xm{font-size:12.5px;opacity:.8}#expov .xs{font-size:14px}#expov .xp{height:6px;border-radius:3px;background:var(--line,#555);overflow:hidden}#expov .xp i{display:block;height:100%;background:var(--acc,#4a90e2)}#expov .xl{display:flex;flex-direction:column;gap:4px;max-height:36vh;overflow:auto}#expov .xr{display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:8px;background:rgba(127,127,127,.1)}#expov .xt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#expov .xz{font-size:12px;opacity:.8}#expov button{padding:6px 12px;border-radius:8px;border:1px solid var(--line,#555);background:transparent;color:inherit;cursor:pointer;font:inherit}#expov button.pr{background:var(--acc,#4a90e2);border-color:transparent;color:#fff}#expov button:disabled{opacity:.5}#expov .xa{display:flex;gap:8px;flex-wrap:wrap}';
    document.head.appendChild(st); ov.innerHTML = '<div class="xc"></div>'; document.body.appendChild(ov);
    ov.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (e.target === ov) { J.hide(); return; } if (!b) return; var a = b.getAttribute('data-x'), j = jobs[shownId]; if (!j) return;
      if (a === 'close') J.hide();
      else if (a === 'go') { var bk = root.bookById && root.bookById(j.bookId); if (bk) start(bk, j); }
      else if (a === 'cancel') { R && R.ctl.abort(); }
      else if (a === 'sv') saveParts(j, [+b.getAttribute('data-i')], 'one');
      else if (a === 'svall') saveParts(j, j.chapters.map(function (c, i) { return i; }), 'all');
      else if (a === 'del') { if (confirm(T('حذف الأجزاء المولَّدة لهذا الكتاب؟', 'Delete the generated parts of this book?'))) root.liDesk.exRm(j.id).then(function () { j.chapters = []; j.fmt = null; j.state = 'idle'; save(); ui(); }); }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ov.style.display !== 'none') J.hide(); });
  }
  J.hide = function () { if (ov) ov.style.display = 'none'; ui(); };
  J.show = function () { build(); ov.style.display = 'flex'; ui(); };
  J.open = function (bookId) {
    var b = root.bookById && root.bookById(bookId); if (!b) return;
    if (!root.liDesk || !root.liDesk.exBegin) { root.toast && root.toast(T('هذه الميزة متاحة في تطبيق ويندوز.', 'This feature is available in the Windows app.')); return; }
    if (b.format !== 'html' && b.format !== 'epub' && b.format !== 'pdf') { root.toast && root.toast(T('هذا النوع من الكتب لا يحتوي نصًا يمكن قراءته.', 'This kind of book has no text to read aloud.')); return; }
    if (R && R.job.bookId !== bookId) { root.toast && root.toast(T('يوجد كتاب صوتي آخر قيد الإنشاء. انتظر اكتماله أو ألغه.', 'Another audiobook is being made. Wait for it or cancel it.')); return; }
    var id = jid(b); shownId = id;
    if (!jobs[id]) { jobs[id] = { id: id, bookId: bookId, title: (root.dt ? root.dt(b) : b.title) || 'book', lang: '', fmt: null, chapters: [], state: 'idle', created: Date.now() }; save(); }
    jobs[id].title = (root.dt ? root.dt(b) : jobs[id].title);
    // which parts are really on disk decides what is "done" (the stored flags alone are not trusted)
    root.liDesk.exList(id).then(function (fs) { var have = {}; fs.forEach(function (f) { have[f.name] = f.size; }); if (!(R && R.job === jobs[id])) jobs[id].chapters.forEach(function (c, i) { c.done = !!(c.done && have[fname(i)] > 0); }); save(); J.show(); });
  };
  J.state = function () { return { running: !!R, jobs: jobs }; };
})(window);
