// C7 regression check: current baseline run vs the committed reference. node compare-baseline.mjs <newDir> <refDir>
import fs from 'fs'; const [N, Rf] = [process.argv[2], process.argv[3]]; const rd = d => JSON.parse(fs.readFileSync(d + '/results.json', 'utf8')).results;
const nf = JSON.parse(fs.readFileSync(N + '/../fixtures/fixtures.json', 'utf8')).fixtures, rf = JSON.parse(fs.readFileSync(Rf + '/../fixtures.json', 'utf8')).fixtures;
const sameIn = Object.fromEntries(nf.map(f => [f.id, (rf.find(x => x.id === f.id) || {}).sha256 === f.sha256]));
const key = r => r.id + (r.askOcr ? '.ocr' : ''), ref = Object.fromEntries(rd(Rf).map(r => [key(r), r])); let bad = 0;
for (const r of rd(N)) {
  const o = ref[key(r)]; if (!o) { console.log('NEW', key(r)); continue }
  const diffs = [], m = r.metrics, om = o.metrics;
  if (!!m !== !!om) diffs.push('import outcome changed');
  if (m && om) { if (r.phrasesFound !== o.phrasesFound) diffs.push(`phrases ${o.phrasesFound}->${r.phrasesFound}`); for (const k of ['chapters', 'table', 'li', 'img', 'p']) if (m[k] !== om[k]) diffs.push(`${k} ${om[k]}->${m[k]}`); if (m.headings.total !== om.headings.total) diffs.push('headings'); if (m.links.internalBroken !== om.links.internalBroken) diffs.push('broken links');
    if (sameIn[r.id] && r.htmlSha !== o.htmlSha) diffs.push('stored HTML hash changed for identical input') }
  if (r.deterministic === false) diffs.push('not deterministic');
  if (diffs.length) { bad++; console.log('DIFF', key(r), diffs.join(', ')) }
}
console.log(bad ? bad + ' fixture(s) differ from the committed baseline' : 'baseline unchanged'); process.exit(bad ? 1 : 0);
