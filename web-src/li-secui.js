/* Security & Privacy page of Settings. Everything shown comes from the real engine (LiSec / LiCore sec_* ops), from the quarantine store (LiQuar) and from the local
   state kept by platform-android.js (LiSecState: three settings, counters and a size-limited event log). No setting here can switch off the engine's own
   boundary checks or touch trust keys: the only switches are "scan imports", "no rule updates" and "monthly update check". Not an antivirus. */
(function () {
  'use strict';
  var BUSY = 0, openQ = {};
  function UI() { return window.__liUI; }
  function T(a, e) { return UI().T(a, e); }
  function modal(h) { UI().modal(h); }
  function closeModal() { UI().close(); }
  // confirm() text is not in the DOM (the page translator cannot reach it), so it goes through T(), which already translates by the same table
  function L(a, e) { return T(a, e); }
  function sp(t) { return '<span>' + t + '</span>'; }
  function st() { return window.LiSecState || null; }
  function loc() { return UI().locale(); }
  function esc2(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dt(ms) { return ms ? new Date(ms).toLocaleString(loc()) : null; }
  function num(n) { return '<bdi dir="ltr">' + esc2(n) + '</bdi>'; }
  function row(label, val) { return '<div class="secrow"><span class="secl">' + label + '</span><span class="secv">' + val + '</span></div>'; }
  function sw(id, on, label, note) { return '<label class="secsw"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span><b>' + label + '</b>' + (note ? '<small>' + note + '</small>' : '') + '</span></label>'; }
  var EV = function () { return {
    'scan-done': T('فُحص ملف: لا تطابق مع القواعد', 'File scanned: no match in the rules'), 'scan-threat': T('تهديد مؤكد (بصمة موثوقة)', 'Confirmed threat (trusted fingerprint)'),
    'scan-skipped': T('تعذّر فحص ملف (غير مفحوص)', 'A file could not be scanned (not scanned)'), 'scan-failed': T('فشل الفحص (غير مفحوص)', 'Scan failed (not scanned)'),
    'scan-off': T('استُورد ملف دون فحص (الفحص متوقف)', 'A file was imported without a scan (scanning is off)'), 'quarantined': T('نُقل ملف إلى الحجر', 'A file was moved to quarantine'),
    'restored': T('استُعيد ملف من الحجر', 'A file was restored from quarantine'), 'restore-cancelled': T('أُلغيت استعادة ملف', 'A restore was cancelled'), 'deleted': T('حُذف ملف من الحجر بطلبك', 'A file was deleted from quarantine at your request'),
    'rules-updated': T('تحديث القواعد نجح', 'Rules update succeeded'), 'rules-failed': T('فشل تحديث القواعد', 'Rules update failed'), 'rules-rejected': T('رُفضت حزمة قواعد غير موثوقة', 'An untrusted rules pack was rejected'),
    'rules-none': T('لا إصدار أحدث للقواعد', 'No newer rules version') }; };
  function statusOf(s, set, stat, nq) {
    if (!s) return { k: 'bad', t: T('المحرك غير متاح', 'Engine unavailable'), d: T('النواة الأصلية غير محمّلة في هذه النسخة، فلا يوجد فحص محلي. القراءة والاستيراد لا يتأثران.', 'The native core is not loaded in this build, so there is no local scan. Reading and importing are not affected.') };
    if (s.protection === 'attention' || nq > 0 && stat.threats > 0) return { k: 'warn', t: T('يتطلب انتباهاً', 'Attention required'), d: T('هناك عناصر في الحجر أو أحداث تستحق المراجعة أدناه.', 'There are quarantined items or events to review below.') };
    if (!set.scan) return { k: 'dim', t: T('الفحص متوقف', 'Scan is turned off'), d: T('الملفات المستوردة لا تُفحص ويُسجَّل أنها «غير مفحوصة». القراءة لا تتأثر.', 'Imported files are not scanned and are recorded as "not scanned". Reading is not affected.') };
    if (BUSY > 0 || (st() && st().busy() > 0)) return { k: 'ok', t: T('جارٍ الفحص', 'Scanning'), d: T('يُفحص ملف مستورد الآن.', 'An imported file is being scanned now.') };
    if (!stat.scanned && !stat.lastScanAt) return { k: 'ok', t: T('جاهز', 'Ready'), d: T('المحرك جاهز. لم يُفحص أي ملف بعد، ولا يعني ذلك أن ملفاتك آمنة أو غير آمنة.', 'The engine is ready. No file has been scanned yet; that says nothing about your files either way.') };
    return { k: 'ok', t: T('جاهز', 'Ready'), d: T('تُفحص الملفات المستوردة محلياً ببصمة SHA-256. هذا ليس مضاد فيروسات كاملاً.', 'Imported files are checked locally by SHA-256 fingerprint. This is not a full antivirus.') };
  }
  function rulesState(cfgOk, set) {
    if (set.noUpdate) return T('التحديث متوقف', 'Update disabled'); if (!cfgOk) return T('التحديثات غير مهيّأة', 'Updates not configured');
    return set.monthly ? T('شهرياً بموافقتك', 'Monthly, as you chose') : T('عند الطلب فقط', 'On request only');
  }
  function nextDue() { var l = 0; try { l = +localStorage.getItem('li-sec-lastcheck') || 0; } catch (e) { } return Math.max(Date.now(), (l || Date.now()) + 30 * 86400000 * (l ? 1 : 0)); }
  function attemptText(r) {
    var w = r.why || '';
    if (r.r === 'ok') return T('نجحت', 'Succeeded'); if (r.r === 'none') return T('لا إصدار أحدث', 'No newer version');
    if (r.r === 'failed') return w === 'offline' ? T('فشل التنزيل (لا اتصال أو المضيف لا يستجيب): القواعد الحالية باقية', 'Download failed (no connection or host not responding): current rules kept') : w === 'bad-download' ? T('فشل التنزيل: الملف المستلم ليس حزمة قواعد', 'Download failed: the file received is not a rules pack') : w === 'install-failed' ? T('فشل التثبيت: القواعد الحالية باقية', 'Install failed: current rules kept') : T('فشلت', 'Failed');
    if (r.r === 'rejected') return w === 'expired' ? T('رُفضت: الحزمة منتهية الصلاحية', 'Rejected: the pack has expired') : /sig|key|sha|hash|payload/.test(w) ? T('رُفض التحقق: التوقيع أو المفتاح غير موثوق', 'Verification failed: the signature or key is not trusted') : T('رُفضت: الحزمة غير موثوقة', 'Rejected: the pack is not trusted');
    return '';
  }
  var lastMsg = '';
  function build(a) {
    var s = a.s, set = a.set, stat = a.stat, q = a.q, log = a.log, cfgOk = a.cfgOk, S = st(), ev = EV();
    var stx = statusOf(s, set, stat, q.length), ver = s ? s.rules.version : null;
    var rsrc = s ? (s.rules.signed ? T('حزمة موقّعة', 'Signed pack') : T('مدمجة في التطبيق', 'Bundled with the app')) : '—';
    var h = '<div id="sheet" class="sx secx"><div class="sxh"><h3>' + T('الأمان والخصوصية', 'Security & Privacy') + '</h3></div>';
    h += '<div class="secst ' + stx.k + '"><b>' + stx.t + '</b><small>' + stx.d + '</small></div>';
    h += '<div class="sh">' + T('حالة الأمان', 'SECURITY STATUS') + '</div><div class="sgrp secg">'
      + row(T('محرك الفحص المحلي', 'Local scan engine'), s ? T('يعمل', 'Running') : T('غير متاح', 'Unavailable'))
      + row(T('إصدار القواعد', 'Rules version'), ver == null ? '—' : num(ver) + ' · ' + sp(rsrc))
      + row(T('تاريخ آخر تحديث للقواعد', 'Rules last updated'), (s && s.rules.updatedAt) ? esc2(dt(s.rules.updatedAt)) : T('لم يُحدَّث (القواعد المدمجة)', 'Never updated (bundled rules)'))
      + row(T('آخر فحص', 'Last scan'), stat.lastScanAt ? esc2(dt(stat.lastScanAt)) : T('لا يوجد', 'None yet'))
      + row(T('ملفات مفحوصة', 'Files scanned'), num(stat.scanned)) + row(T('تهديدات مؤكدة', 'Confirmed threats'), num(stat.threats))
      + row(T('ملفات غير مفحوصة', 'Files not scanned'), num(stat.notScanned)) + row(T('في الحجر', 'In quarantine'), num(q.length))
      + row(T('تحديث القواعد', 'Rules updates'), rulesState(cfgOk, set)) + '</div>';
    h += '<div class="sh">' + T('إعدادات الفحص', 'SCAN SETTINGS') + '</div><div class="sgrp secg">'
      + sw('secScan', set.scan, T('فحص الملفات عند الاستيراد', 'Scan files when importing'), T('يقارن الملف بالقواعد المحلية. فتح كتبك الموجودة لا ينتظر أي فحص، والفحص لا يعمل أثناء القراءة أو الاستماع.', 'Compares the file with the local rules. Opening books you already have never waits for a scan, and nothing is scanned while you read or listen.')) + '</div>';
    h += '<div class="sh">' + T('تحديث القواعد', 'RULES UPDATE') + '</div><div class="sgrp secg">'
      + row(T('الإصدار الحالي', 'Current version'), ver == null ? '—' : num(ver))
      + row(T('آخر تحديث ناجح', 'Last successful update'), (stat.lastRulesOk && stat.lastRulesOk.at) ? esc2(dt(stat.lastRulesOk.at)) : (s && s.rules.updatedAt ? esc2(dt(s.rules.updatedAt)) : T('لا يوجد بعد', 'None yet')))
      + (stat.lastRulesOk && stat.lastRulesOk.n ? row(T('عدد قواعد SHA-256 بعد التحديث', 'SHA-256 rules after the update'), num(stat.lastRulesOk.n)) : '')
      + (stat.lastRulesOk && stat.lastRulesOk.exp ? row(T('صلاحية الحزمة حتى', 'Pack valid until'), esc2(dt(stat.lastRulesOk.exp)) + (stat.lastRulesOk.exp < Date.now() ? ' · ' + sp(T('منتهية: الفحص قد لا يعكس أحدث التهديدات', 'Expired: scanning may not reflect the latest threats')) : '')) : '')
      + (cfgOk && !set.noUpdate ? row(T('الاستحقاق التالي للتحديث', 'Next update due'), set.monthly ? esc2(dt(nextDue())) : T('لا جدولة: عند الطلب فقط', 'No schedule: on request only')) : '')
      + row(T('آخر محاولة', 'Last attempt'), stat.lastRules ? esc2(dt(stat.lastRules.at)) + ' · ' + sp(attemptText(stat.lastRules)) : T('لا توجد', 'None yet'))
      + sw('secNoUpd', set.noUpdate, T('إيقاف تحديث القواعد نهائياً', 'Turn off rules updates'), T('يبقى التطبيق يعمل بالقواعد الحالية، ولا يمنع هذا فتح أي كتاب.', 'The app keeps working with the current rules. This never prevents opening a book.'));
    if (cfgOk && !set.noUpdate) h += sw('secMonthly', set.monthly, T('التحقق مرة شهرياً', 'Check once a month'), T('يتصل بمضيف التحديثات مرة كل شهر على الأكثر.', 'Contacts the update host at most once a month.')) + '<div class="secbtn"><button class="btn" id="secUpd">' + T('تحقق من وجود تحديث الآن', 'Check for an update now') + '</button></div>';
    else if (!cfgOk) h += '<div class="secnote">' + T('التحديثات غير مهيّأة في هذه النسخة: لا يوجد مفتاح موثوق أو عنوان حزم القواعد بعد، لذلك لا يوجد زر تحديث.', 'Updates are not configured in this build: there is no trusted key or rules-pack address yet, so there is no update button.') + '</div>';
    h += '<div class="secnote">' + T('مصدر القواعد: خط الأساس المدمج. حزم التحديث، حين ينشرها المشروع، تحوي بصمات SHA-256 فقط مشتقة من قائمة Aprensec للبرمجيات الخبيثة، وتُنزَّل من استضافة المشروع بعد التحقق من توقيعها. التطبيق لا يتصل بـ Aprensec مباشرة.', 'Rules source: the bundled baseline. Update packs, when the project publishes them, contain SHA-256 fingerprints only, derived from the Aprensec malware list, downloaded from the project hosting and signature-checked first. The app never contacts Aprensec directly.') + '</div>';
    if (lastMsg) h += '<div class="secnote" role="status">' + lastMsg + '</div>';
    h += '</div>';
    h += '<div class="sh">' + T('الحجر', 'QUARANTINE') + '</div><div class="sgrp secg">';
    if (!q.length) h += '<div class="secnote">' + T('لا ملفات في الحجر. لا يُحذف شيء تلقائياً.', 'Nothing in quarantine. Nothing is deleted automatically.') + '</div>';
    q.forEach(function (r) {
      var o = !!openQ[r.id];
      h += '<div class="secq"><div class="secqh"><b dir="auto">' + esc2(r.name) + '</b><small>' + esc2(dt(r.at)) + '</small></div><div>' + sp(T('السبب:', 'Reason:')) + ' ' + sp(r.why ? T('بصمة تهديد موثوقة', 'trusted threat fingerprint') : T('غير محدد', 'not specified')) + ' · ' + sp(T('الحالة: معزول، لم يُفتح', 'Status: isolated, never opened')) + '</div>';
      if (o) h += '<div class="secdet">' + row(T('نوع البصمة', 'Fingerprint type'), 'SHA-256') + row('SHA-256', '<bdi dir="ltr" class="sechash">' + esc2(r.sha256) + '</bdi>') + row(T('القاعدة', 'Rule'), r.rule ? '<bdi dir="ltr">' + esc2(r.rule) + '</bdi>' : '—') + row(T('الحجم', 'Size'), num(Math.round((r.size || 0) / 1024)) + ' KB') + '</div>';
      h += '<div class="secbtn"><button class="btn" data-qd="' + esc2(r.id) + '">' + (o ? T('إخفاء التفاصيل', 'Hide details') : T('التفاصيل', 'Details')) + '</button><button class="btn" data-qr="' + esc2(r.id) + '">' + T('استعادة…', 'Restore…') + '</button><button class="btn" data-qx="' + esc2(r.id) + '">' + T('حذف هذا الملف نهائياً', 'Delete this file permanently') + '</button></div></div>';
    });
    h += '</div>';
    h += '<div class="sh">' + T('سجل الأحداث الأمنية', 'SECURITY EVENT LOG') + '</div><div class="sgrp secg">';
    if (!log.length) h += '<div class="secnote">' + T('لا أحداث مسجّلة.', 'No events recorded.') + '</div>';
    log.slice(-30).reverse().forEach(function (e) { h += '<div class="secev"><small>' + esc2(dt(e.at)) + '</small><span>' + sp(ev[e.t] || esc2(e.t)) + (e.d ? ' · <bdi dir="auto">' + esc2(e.d) + '</bdi>' : '') + '</span></div>'; });
    h += '<div class="secnote">' + T('يُحفظ على هذا الجهاز فقط، وآخر 200 حدث فقط. لا يحوي محتوى كتبك ولا مساراتها.', 'Kept on this device only, the latest 200 entries. It contains no book content and no file paths.') + '</div>';
    if (log.length) h += '<div class="secbtn"><button class="btn" id="secClr">' + T('حذف السجل', 'Delete the log') + '</button></div>';
    h += '</div>';
    h += '<div class="sh">' + T('الخصوصية', 'PRIVACY') + '</div><div class="sgrp secg"><ul class="secpv">'
      + '<li>' + T('يجري الفحص بالكامل على جهازك.', 'Scanning happens entirely on your device.') + '</li>'
      + '<li>' + T('لا تُرفع ملفاتك ولا بصماتها إلى أي مكان، ولا تُستخدم خدمات بحث عن البصمات.', 'Your files and their fingerprints are never uploaded, and no hash-lookup service is used.') + '</li>'
      + '<li>' + T('تحديث القواعد اختياري وبموافقتك. عند الاتصال يرى مضيف التحديثات بيانات الشبكة العادية فقط (عنوان الاتصال ووقته).', 'Rules updates are optional and need your consent. When it connects, the update host sees only ordinary network metadata (the connection address and time).') + '</li>'
      + '<li>' + T('يعمل التطبيق دون إنترنت. إيقاف التحديثات لا يمنع فتح أي كتاب.', 'The app works offline. Turning updates off never prevents opening a book.') + '</li>'
      + '<li>' + T('فحص البصمة لا يكشف إلا ما تعرفه القواعد: عدم وجود تطابق لا يعني أن الملف آمن، و«غير مفحوص» لا يعني أنه آمن.', 'A fingerprint check only finds what the rules know: no match does not mean a file is safe, and "not scanned" does not mean safe either.') + '</li></ul></div>';
    h += '<div class="acts"><button class="btn" id="secBack">' + T('رجوع', 'Back') + '</button></div></div>';
    return h;
  }
  function gather() {
    var S = st(), LS = window.LiSec;
    return Promise.all([LS ? LS.status() : null, window.LiQuar ? window.LiQuar.list().catch(function () { return []; }) : [], LS && LS.cfgOk ? LS.cfgOk() : false]).then(function (r) {
      return { s: r[0], q: r[1] || [], cfgOk: !!r[2], set: S ? S.get() : { scan: true, monthly: false, noUpdate: false }, stat: S ? S.stat() : { scanned: 0, threats: 0, notScanned: 0, lastScanAt: 0, lastRules: null }, log: S ? S.log() : [] };
    });
  }
  function draw() {
    var m = document.getElementById('modal'), bx = document.getElementById('box');
    if (window.__secOpen && !(m && m.classList.contains('on') && (bx && (bx.querySelector('.secx') || !bx.innerHTML.trim() || window.__secFirst)))) window.__secOpen = false;
    if (!window.__secOpen) return;
    gather().then(function (a) {
      if (!window.__secOpen) return; window.__secFirst = false; modal(build(a)); wire(a); try { UI().loc(document.body); } catch (e) { }
    });
  }
  function wire(a) {
    var S = st(), box = document.getElementById('box'), $ = function (i) { return document.getElementById(i); };
    var back = $('secBack'); if (back) back.onclick = function () { window.__secOpen = false; lastMsg = ''; openQ = {}; window.__liSettingsDlg(); };
    var x = document.getElementById('mxClose'); if (x) x.onclick = function () { window.__secOpen = false; closeModal(); };
    if ($('secScan')) $('secScan').onchange = function () { S.set({ scan: this.checked }); draw(); };
    if ($('secNoUpd')) $('secNoUpd').onchange = function () { S.set({ noUpdate: this.checked }); draw(); };
    if ($('secMonthly')) $('secMonthly').onchange = function () { S.set({ monthly: this.checked }); draw(); };
    if ($('secClr')) $('secClr').onclick = function () { if (confirm(L('حذف سجل الأحداث الأمنية من هذا الجهاز؟', 'Delete the security event log from this device?'))) { S.clearLog(); draw(); } };
    if ($('secUpd')) $('secUpd').onclick = function () {
      var b = this; b.disabled = true; BUSY++; lastMsg = T('جارٍ التحقق…', 'Checking…'); draw();
      window.LiSec.updateRules(true).then(function (r) { BUSY--; lastMsg = ''; draw(); }, function () { BUSY--; lastMsg = ''; draw(); });
    };
    box.querySelectorAll('[data-qd]').forEach(function (b) { b.onclick = function () { var i = b.dataset.qd; openQ[i] = !openQ[i]; draw(); }; });
    box.querySelectorAll('[data-qr]').forEach(function (b) { b.onclick = function () {
      var id = b.dataset.qr, no = function () { S.log('restore-cancelled', ''); draw(); };
      if (!confirm(L('سيُعاد فحص الملف أولاً، ثم يُستورد فقط إذا وافقت. هل تريد استعادته؟', 'The file is re-scanned first and imported only if you approve. Restore it?'))) return no();
      window.LiQuar.recheck(id).then(function (v) {
        // the new scan still matches a trusted threat fingerprint: a second, explicit approval is needed
        if (v && v.verdict === 'threat-confirmed' && !confirm(L('الفحص الجديد ما زال يطابق بصمة تهديد موثوقة. الاستعادة ستستورد الملف رغم ذلك. هل تريد المتابعة؟', 'The new scan still matches a trusted threat fingerprint. Restoring will import the file anyway. Continue?'))) return no();
        return window.LiQuar.restore(id, true).then(function (r) {
          lastMsg = r && r.restored ? T('استُعيد الملف بعد إعادة الفحص.', 'The file was restored after a new scan.') : T('لم تتم الاستعادة: ما زال الملف في الحجر.', 'Not restored: the file is still in quarantine.');
          if (r && r.restored) S.log('restored', ''); draw();
        });
      }).catch(function () { lastMsg = T('تعذّرت الاستعادة؛ الملف ما زال في الحجر.', 'Restore failed; the file is still in quarantine.'); draw(); });
    }; });
    box.querySelectorAll('[data-qx]').forEach(function (b) { b.onclick = function () {
      if (!confirm(L('حذف هذا الملف نهائياً من الحجر؟ لا يمكن التراجع.', 'Delete this file from quarantine permanently? This cannot be undone.'))) return;
      window.LiQuar.remove(b.dataset.qx).then(function () { S.log('deleted', ''); draw(); });
    }; });
  }
  window.liSecurityDlg = function () { window.__secOpen = true; window.__secFirst = true; lastMsg = ''; openQ = {}; draw(); };
  window.__secDraw = draw;
})();
