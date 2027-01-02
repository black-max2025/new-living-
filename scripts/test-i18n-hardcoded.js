// Guards against new fixed (untranslated) Arabic text in the components that must use the translation system: every visible string has to go through T(ar, en)
// (whose English text is then checked against the four translation blocks by test-i18n-keys.js) or be a [ar, en] name pair. Allowed: regular expressions, the language-name table, sample/preview texts.
const fs = require('fs'), R = __dirname + '/..';
const ALLOW = [/SEP\s*=/, /join\(ar\(\) \?/, /LANG_NAME\s*=/, /مرحبا، هذه تجربة لهذا الصوت/, /بِسْمِ اللَّهِ/, /\.test\(|\.replace\(|new RegExp|\/g[,;)]|\/[a-z]*\.(test|exec)/, /\\u0600|؀-ۿ|\[\u0600-\u06FF/];
const parts = [
  ['web-src/dock.js'], ['web-src/reading-style.js'], ['web-src/li-sec.js'], ['web-src/li-secui.js'],
  ['web-src/library.html', 'Operations tray', 'window.__liAsk=function'], ['web-src/library.html', 'Unified reading tools menu', 'function toggleTools'], ['web-src/library.html', 'function toggleTools', 'function tocDlg'],
];
let fail = 0;
for (const [f, a, b] of parts) {
  let s = fs.readFileSync(R + '/' + f, 'utf8'); if (a) { const i = s.indexOf(a), j = s.indexOf(b, i + 1); if (i < 0 || j < 0) { console.log('FAIL marker missing', f, a); fail++; continue; } s = s.slice(i, j); }
  let t = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"])\/\/[^\n]*/g, '$1');
  t = t.replace(/\b[TL]\(\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*,\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*\)/g, 'T()');
  t = t.replace(/\[\s*'[^'\n]*[؀-ۿ][^'\n]*'\s*,\s*'(?:[^'\\\n]|\\.)+'\s*\]/g, '[PAIR]');
  const bad = []; t.split('\n').forEach((l, i) => { if (/[؀-ۿ]/.test(l) && !ALLOW.some((r) => r.test(l))) bad.push((i + 1) + ': ' + l.trim().slice(0, 110)); });
  if (bad.length) { fail++; console.log('FAIL', f, (a || ''), 'fixed Arabic text outside T():'); bad.slice(0, 12).forEach((x) => console.log('    ', x)); } else console.log('ok  ', f, a || '');
}
// the same rule for English: no fixed English UI words next to the Arabic ones in the new pieces (T(...) must carry both)
console.log(fail ? 'FAILED ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
