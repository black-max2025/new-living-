// Bundled reading fonts: 20 Arabic + 20 Latin, every file present and a valid WOFF2, licence text OFL/Apache/MIT only, no GPL-family text, reading-style rules never touch the UI.
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..', 'web-src'); const LiRS = require(R + '/reading-style.js'); const fail = [];
const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, x || ''); if (!c) fail.push(n); };
const cat = JSON.parse(fs.readFileSync(R + '/fonts/catalog.json', 'utf8')); const fam = Array.isArray(cat) ? cat : cat.families;
ck('40 families in the catalog', fam.length === 40, fam.length);
ck('20 Arabic + 20 Latin', fam.filter((f) => f.script === 'arabic').length === 20 && fam.filter((f) => f.script === 'latin').length === 20);
let bytes = 0, missing = [], bad = [], lic = [], gpl = [];
fam.forEach((f) => { ['400', '700'].forEach((w) => { const fn = f.id + '-' + f.script + '-' + w + '.woff2', p = R + '/fonts/rd/' + fn; if (!fs.existsSync(p)) return missing.push(fn); const b = fs.readFileSync(p); bytes += b.length; if (b.slice(0, 4).toString() !== 'wOF2') bad.push(fn); });
  const lp = R + '/fonts/licenses/' + f.id + '.txt'; if (!fs.existsSync(lp)) lic.push(f.id); else { const t = fs.readFileSync(lp, 'utf8'); if (!/SIL OPEN FONT LICENSE|Apache License|MIT License/i.test(t)) lic.push(f.id); if (/GNU (Lesser |Affero )?General Public License/i.test(t)) gpl.push(f.id); } });
ck('every regular and bold file exists', !missing.length, missing.join(','));
ck('every file is WOFF2', !bad.length, bad.join(','));
ck('every family has an OFL/Apache/MIT licence text', !lic.length, lic.join(','));
ck('no GPL/LGPL/AGPL text', !gpl.length, gpl.join(','));
ck('total size reasonable (< 4 MB)', bytes < 4e6, bytes);
const css = LiRS.css(LiRS.norm({ ar: 'amiri', la: 'lora', th: 'dark' }), { paged: false });
ck('rules exclude the reader interface', /:not\(\.li-ui\)/.test(css));
ck('invalid font ids are dropped', !LiRS.norm({ ar: 'nope; } body{display:none', la: '<x>' }).ar);
ck('per-book settings win only when selected', LiRS.effective({ th: 'dark' }, { use: 'b', s: { th: 'sepia' } }).th === 'sepia' && LiRS.effective({ th: 'dark' }, { use: 'g', s: { th: 'sepia' } }).th === 'dark');
console.log(fail.length ? 'FAIL: ' + fail.join(', ') : 'ALL OK'); process.exit(fail.length ? 1 : 0);
