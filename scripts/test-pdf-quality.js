// Page-text validity (web-src/pdf-quality.js) against the real Arabic word list. All samples are SYNTHETIC strings written for this test
// (the damaged ones follow the pattern seen in a user's screenshots: lam ligatures swapped, marks standing alone); no real book is used.
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const Q = require('../web-src/pdf-quality.js');
global.window = global; require('../web-src/ar-fix.js');
const words = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '../web-src/ar-words.txt.gz'))).toString().split('\n');
const ar = global.liArFixMake(new Set(words));
let bad = 0; const ck = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  ' + JSON.stringify(x))); if (!c) bad++; };
const clean = 'ذهب الولد إلى المدرسة في الصباح الباكر وقرأ الكتاب الجديد الذي اشتراه أبوه من المكتبة الكبيرة في المدينة، ثم عاد إلى البيت مع أصدقائه.';
const swapped = 'ذهب الولد إىل املدرسة يف الصباح الباكر وقرأ الكتاب اجلديد الذي اشتراه أبوه من املكتبة الكبيرة يف املدينة، ثم عاد إىل البيت مع أصدقائه.';
let a = Q.assess(clean, ar); ck('clean Arabic page is valid', a.cls === 'valid' && a.checked, a);
a = Q.assess(swapped, ar); ck('lam-swapped page (more than 15 chars) is corrupt', a.cls === 'corrupt' && a.why === 'swap', a);
a = Q.assess('الجزء الأول من مذكرات آدم', ar); ck('clean heading valid', a.cls === 'valid', a);
a = Q.assess('اجلزء األول من مذكرات آدم', ar); ck('swapped heading corrupt', a.cls === 'corrupt', a);
a = Q.assess('إن ّه دائم الحركة وإن ّني أكره ذلك', ar); ck('stray marks corrupt', a.cls === 'corrupt' && a.why === 'stray-marks', a);
a = Q.assess('قال \uFFFD\uFFFD\uE001 كلاما', ar); ck('garbage characters corrupt', a.cls === 'corrupt' && a.why === 'garbage', a);
a = Q.assess('12', ar); ck('page number only: none', a.cls === 'none', a);
a = Q.assess('', ar); ck('empty: none', a.cls === 'none', a);
a = Q.assess('زقطسب شبصثق ضظغفع نمكلب يسءؤر ثقفغع هخحجد ذضصث', ar); ck('unknown nonsense words corrupt (hidden/garbled layer with many characters)', a.cls === 'corrupt' && a.why === 'unknown', a);
a = Q.assess('The quick brown fox jumps over the lazy dog near the river bank.', ar); ck('Latin page stays valid (no change in behaviour)', a.cls === 'valid', a);
a = Q.assess(clean + ' This line has English words and numbers 123, 45.6 (ok)!', ar); ck('mixed Arabic + Latin + digits + punctuation valid', a.cls === 'valid', a);
a = Q.assess(swapped, null); ck('without a word list: swaps cannot be seen (checked=false, not claimed valid-by-dictionary)', a.checked === false, a);
ck('repair fixes lam swaps that the list confirms', Q.repair(swapped, ar) === clean, Q.repair(swapped, ar));
ck('repair leaves clean text untouched', Q.repair(clean, ar) === clean, Q.repair(clean, ar));
ck('repair leaves unknown words untouched', Q.repair('زقطسب', ar) === 'زقطسب');
ck('repair of a Latin line is a no-op', Q.repair('Hello world', ar) === 'Hello world');
console.log(bad ? 'FAILED ' + bad : 'ALL OK'); process.exit(bad ? 1 : 0);
