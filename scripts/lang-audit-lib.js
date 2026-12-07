// Collects visible Arabic text (text nodes + placeholder/title/aria-label/alt) from the real rendered UI.
exports.arabicIn = (pg) => pg.evaluate(() => {
  const AR = /[؀-ۿ]/, out = new Set();
  const vis = (e) => { for (let x = e; x && x.nodeType === 1; x = x.parentElement) { const c = getComputedStyle(x); if (c.display === 'none' || c.visibility === 'hidden') return false; } return true; };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { const t = n.nodeValue; if (AR.test(t) && n.parentElement && !/SCRIPT|STYLE/.test(n.parentElement.tagName) && vis(n.parentElement) && !n.parentElement.closest('[data-userbook],.tile .cv,.cv,[data-lang-name],.lang button,.langs,.lg')) out.add(t.trim().slice(0, 70)); }
  document.querySelectorAll('[placeholder],[title],[aria-label],[alt]').forEach((e) => { if (!vis(e)) return; ['placeholder', 'title', 'aria-label', 'alt'].forEach((a) => { const v = e.getAttribute(a); if (v && AR.test(v)) out.add('@' + a + ': ' + v.slice(0, 60)); }); });
  return [...out];
});
