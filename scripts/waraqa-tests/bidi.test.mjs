// Differential test: JS port of waraqa bidi.rs vs Rust oracle fixtures (bidi-fixtures.json).
import fs from 'node:fs';
import { logicalFromVisual } from '../../web-src/waraqa/bidi.mjs';
import * as B from '../../web-src/waraqa/bidi.mjs';
const fx = JSON.parse(fs.readFileSync(new URL('./bidi-fixtures.json', import.meta.url), 'utf8'));
let bad = 0;
for (const [visual, logical] of fx.cases) {
  const got = logicalFromVisual(visual);
  if (got !== logical) { if (bad++ < 8) console.log('MISMATCH', JSON.stringify(visual), 'want', JSON.stringify(logical), 'got', JSON.stringify(got)); }
}
console.log(`bidi: ${fx.cases.length} cases, ${bad} mismatches; exports: ${Object.keys(B).join(',')}`);
process.exit(bad ? 1 : 0);
