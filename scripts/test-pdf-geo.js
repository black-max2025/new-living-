/* Synthetic-fixture test of the PDF line builder (web-src/pdfgeo.js, JS path): Arabic order, split words, stray marks, mixed text, columns, Latin.
   All items below are SYNTHETIC (hand-made text items), no user files. */
var fs = require('fs'), vm = require('vm');
var store = { 'li-doc-pdf': 'js' };
var win = { localStorage: { getItem: function (k) { return store[k] || null; } }, __liDocOff: { pdf: true } };
win.window = win; var ctx = vm.createContext(Object.assign(win, { localStorage: win.localStorage, console: console }));
vm.runInContext(fs.readFileSync(__dirname + '/../web-src/pdfgeo.js', 'utf8'), ctx);
var G = win.__PDFGEO, bad = 0;
function ok(c, m) { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); }
function it(s, x, y, w, fs) { return { str: s, transform: [fs || 12, 0, 0, fs || 12, x, y], width: w, height: fs || 12 }; }
function text(items) { return G.pageLines(items, 600, 800).map(function (s) { return s.txt; }).join('\n'); }

// 1. an Arabic line cut into several items (right to left) keeps logical order
ok(text([it('الجزء', 500, 700, 40), it('الأول', 450, 700, 36), it('من', 420, 700, 20)]) === 'الجزء الأول من', 'split Arabic items: logical order');
// 2. mark-only items go back into their word
var m = text([it('إنه', 500, 700, 24), it('\u0651', 510, 712, 4, 6), it('قال', 460, 700, 24)]);
ok(!/\s\u0651/.test(m) && /\u0651/.test(m), 'shadda drawn as own item is attached, not left after a space: ' + JSON.stringify(m));
ok(m.replace(/\u0651/g, '') === 'إنه قال', 'marks do not change the letters/order');
// 3. mixed Arabic + Latin + digits
var mx = text([it('في', 560, 700, 16), it('عام', 530, 700, 24), it('2024', 494, 700, 30), it('PDF', 460, 700, 24)]);
ok(/^في عام 2024 PDF$/.test(mx), 'mixed AR/digits/Latin line unchanged order: ' + JSON.stringify(mx));
// 4. Latin unchanged
var la = text([it('Hello', 50, 700, 30), it('world', 85, 700, 30), it('Second', 50, 680, 36), it('line', 90, 680, 20)]);
ok(la === 'Hello world\nSecond line', 'Latin text unchanged: ' + JSON.stringify(la));
// 5. already-logical text is never reversed
var one = text([it('الحمد لله رب العالمين', 300, 700, 120)]);
ok(one === 'الحمد لله رب العالمين', 'pre-ordered single item is not reversed');
// 6. two-column Arabic page: right column first
var items = [];
for (var i = 0; i < 12; i++) { items.push(it('يمين' + i + ' نص', 330, 700 - i * 14, 200)); items.push(it('يسار' + i + ' نص', 40, 700 - i * 14, 200)); }
var segs6 = G.pageLines(items, 600, 800), ord = G.readingOrder(segs6, 600); var ls = [].concat.apply([], ord.cols).map(function (s) { return s.txt; });
ok(ord.twoCol, 'two columns detected');
var firstL = ls.findIndex(function (s) { return /يسار0/.test(s); }), lastR = ls.findIndex(function (s) { return /يمين11/.test(s); });
ok(firstL > lastR && lastR >= 0, 'Arabic two columns: right column read fully before left');
process.exit(bad ? 1 : 0);
