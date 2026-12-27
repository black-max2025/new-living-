#!/usr/bin/env node
// Phase 7 dependency registry: one inventory of the Rust crates (cargo metadata) and the npm packages (package-lock.json) with licence, and a policy check
// (no GPL / AGPL / LGPL / MPL / SSPL in what ships). Writes docs/v4/sbom.json (CycloneDX-style, no network). Vulnerability scanning is separate and needs the advisory databases.
const cp = require('child_process'), fs = require('fs'), path = require('path'); const W = path.join(__dirname, '..');
const BAD = /\b(A?GPL|LGPL|MPL|SSPL|EUPL|CPAL|OSL)\b/i, rows = [], bad = [];
const meta = JSON.parse(cp.execSync('cargo metadata --format-version 1 --locked', { cwd: path.join(W, 'rust'), maxBuffer: 1 << 28, env: Object.assign({}, process.env, { RUSTUP_TOOLCHAIN: process.env.RUSTUP_TOOLCHAIN || 'stable' }) }).toString());
const local = new Set(meta.workspace_members);
meta.packages.filter(p => !local.has(p.id)).forEach(p => { rows.push({ type: 'library', eco: 'cargo', name: p.name, version: p.version, license: p.license || 'UNKNOWN' }) });
// npm: no lockfile is committed, so the production tree is resolved from what is installed (dependencies of package.json, transitively)
{ const seen = new Set(), walk = (name, from) => { let dir = from, pj = null; while (dir && dir.length > 1) { const f = path.join(dir, 'node_modules', name, 'package.json'); if (fs.existsSync(f)) { pj = f; break } dir = path.dirname(dir) } if (!pj || seen.has(pj)) return; seen.add(pj); const j = JSON.parse(fs.readFileSync(pj, 'utf8')); const lic = typeof j.license === 'string' ? j.license : (j.license && j.license.type) || (j.licenses && j.licenses.map(x => x.type || x).join(' OR ')) || 'UNKNOWN'; rows.push({ type: 'library', eco: 'npm', name: j.name, version: j.version, license: lic }); Object.keys(j.dependencies || {}).concat(Object.keys(j.optionalDependencies || {})).forEach(d => walk(d, path.dirname(pj))) };
  [path.join(W, 'package.json'), path.join(W, 'windows/package.json')].forEach(f => { if (fs.existsSync(f)) Object.keys(JSON.parse(fs.readFileSync(f, 'utf8')).dependencies || {}).forEach(d => walk(d, path.dirname(f))) }); }
// an "A OR B" licence is acceptable when at least one alternative is allowed
rows.forEach(r => { const alts = String(r.license).split(/\s+OR\s+/i).map(a => a.replace(/[()]/g, '').trim()); r.ok = alts.some(a => !BAD.test(a)) && r.license !== 'UNKNOWN'; if (!r.ok) bad.push(r) });
const doc = { bomFormat: 'CycloneDX', specVersion: '1.5', metadata: { component: { name: 'living-ideas', type: 'application' } }, components: rows.map(r => ({ type: r.type, name: r.name, version: r.version, licenses: [{ expression: r.license }], purl: `pkg:${r.eco}/${r.name}@${r.version}` })) };
fs.writeFileSync(path.join(W, 'docs/v4/sbom.json'), JSON.stringify(doc));
const by = {}; rows.forEach(r => { by[r.license] = (by[r.license] || 0) + 1 });
console.log(`components: ${rows.length} (cargo ${rows.filter(r => r.eco === 'cargo').length}, npm ${rows.filter(r => r.eco === 'npm').length})`); console.log('licences:', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12).map(e => e.join('=')).join(', '));
console.log(bad.length ? 'REVIEW NEEDED (unknown or restricted licence): ' + bad.map(b => `${b.eco}:${b.name}@${b.version}[${b.license}]`).join(', ') : 'policy: no GPL/AGPL/LGPL/MPL/unknown licences among shipped dependencies'); process.exit(bad.length ? 1 : 0);
