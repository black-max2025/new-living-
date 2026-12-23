// Turns baseline results.json + fixtures.json into a compact markdown table (observed numbers only).
import fs from 'fs'; const B = process.argv[2] || 'build/phase3/baseline', F = process.argv[3] || 'build/phase3/fixtures';
const R = JSON.parse(fs.readFileSync(B + '/results.json', 'utf8')), fx = Object.fromEntries(JSON.parse(fs.readFileSync(F + '/fixtures.json', 'utf8')).fixtures.map(f => [f.id, f]));
const o = ['| Fixture | Label | Result | ms | heap MB | phrases | chapters (exp) | headings (exp) | tables (exp) | list items (exp) | int. links broken/total (exp) | TOC links (exp) | deterministic |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
for (const r of R.results) {
  const e = fx[r.id].exp || {}, m = r.metrics, ph = (e.phrases || []).length;
  if (!m) { o.push(`| ${r.id}${r.askOcr ? ' (ocr-ask)' : ''} | ${r.label} | no book: ${(r.toasts || []).join('; ').slice(0, 60)} | | | | | | | | | | |`); continue }
  const x = v => v == null ? '–' : v;
  o.push(`| ${r.id}${r.askOcr ? ' (ocr-ask)' : ''} | ${r.label} | imported | ${Math.round(r.ms)} | ${x(r.heapPeakMB)} | ${r.phrasesFound ?? '–'}/${ph} | ${m.chapters} (${x(e.chapters)}) | ${m.headings.total} (${x(e.headings)}) | ${m.table} (${x(e.tables)}) | ${m.li} (${x(e.listItems)}) | ${m.links.internalBroken}/${m.links.internal} (${x(e.intLinks)}) | ${m.toc.tocLinks} (${x(e.tocEntries)}) | ${x(r.deterministic)} |`);
}
fs.writeFileSync(B + '/summary.md', o.join('\n') + '\n'); console.log(o.length - 2, 'rows');
