/* Windows (Electron) glue, part 2 — runs after platform-android.js. */
(function () {
  var D = window.liDesk, api = window.api; if (!D || !api) return;
  api.platform = 'win32'; api.noFullscreen = false;
  api.fullscreen = function () { return D.fullscreen(); };
  api.openUrl = function (u) { if (/^(https?:|mailto:)/i.test(u)) D.openUrl(u); };
  api.reveal = function () { return Promise.resolve(); };
  // Waraqa failed on a page and Paddle Arabic read it instead: tell the person (the library shows a toast)
  if (D.onAiNotice) D.onAiNotice(function (t) { var d = {}; try { d = JSON.parse(t) || {}; } catch (e) {} window.dispatchEvent(new CustomEvent('li-ocr-notice', { detail: d })); });
})();
