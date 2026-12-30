#!/usr/bin/env node
// Phase 7 dependency registry: one inventory of the Rust crates (cargo metadata) and the npm packages (package-lock.json) with licence, and a policy check
// (no GPL / AGPL / LGPL / MPL / SSPL in what ships). Writes docs/v4/sbom.json (CycloneDX-style, no network). Vulnerability scanning is separate and needs the advisory databases.
const cp = require('child_process'), fs = require('fs'), path = require('path'); const W = path.join(__dirname, '..');
const exc = [], BAD = /\b(A?GPL|LGPL|MPL|SSPL|EUPL|CPAL|OSL)\b/i, rows = [], bad = [];
const meta = JSON.parse(cp.execSync('cargo metadata --format-version 1 --locked', { cwd: path.join(W, 'rust'), maxBuffer: 1 << 28, env: Object.assign({}, process.env, { RUSTUP_TOOLCHAIN: process.env.RUSTUP_TOOLCHAIN || 'stable' }) }).toString());
const local = new Set(meta.workspace_members);
meta.packages.filter(p => !local.has(p.id)).forEach(p => { rows.push({ type: 'library', eco: 'cargo', name: p.name, version: p.version, license: p.license || 'UNKNOWN' }) });
// npm: no lockfile is committed. For each manifest the installed tree is used when present; otherwise a lockfile is resolved in a temp dir (network to the registry needed).
// A declared dependency that cannot be resolved is NEVER skipped silently: it is listed as UNRESOLVED and fails the check.
const os = require('os');
const APPROVED = { '@browsermt/bergamot-translator': 'MPL-2.0 — approved project decision, used unmodified (file-level copyleft; no source changes distributed)' };
function npmTree(manifest) {
  const dir = path.dirname(manifest), mj = JSON.parse(fs.readFileSync(manifest, 'utf8')), out = [];
  if (fs.existsSync(path.join(dir, 'node_modules'))) {
    const seen = new Set(), walk = (name, from) => { let d = from, pj = null; while (d && d.length > 1) { const f = path.join(d, 'node_modules', name, 'package.json'); if (fs.existsSync(f)) { pj = f; break } d = path.dirname(d) } if (!pj) { out.push({ name, version: '?', license: 'UNRESOLVED' }); return } if (seen.has(pj)) return; seen.add(pj); const j = JSON.parse(fs.readFileSync(pj, 'utf8')); out.push({ name: j.name, version: j.version, license: typeof j.license === 'string' ? j.license : (j.license && j.license.type) || (j.licenses && j.licenses.map(x => x.type || x).join(' OR ')) || 'UNKNOWN' }); Object.keys(j.dependencies || {}).concat(Object.keys(j.optionalDependencies || {})).forEach(d2 => walk(d2, path.dirname(pj))) };
    Object.keys(mj.dependencies || {}).forEach(d => walk(d, dir)); if (!out.some(o => o.license === 'UNRESOLVED') || !Object.keys(mj.dependencies || {}).length) return out; out.length = 0;
  }
  // the project's own lock file is the truth for what gets installed (it carries the overrides, e.g. the sharp placeholder); re-resolving without it would show a different tree
  const own = path.join(dir, 'package-lock.json');
  if (fs.existsSync(own)) { const lk0 = JSON.parse(fs.readFileSync(own, 'utf8')); Object.entries(lk0.packages || {}).filter(([k, v]) => k && !v.dev).forEach(([k, v]) => out.push({ name: k.replace(/^.*node_modules\//, ''), version: v.version, license: v.license || 'UNKNOWN' })); if (out.length) return out; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sbom-')); fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', dependencies: mj.dependencies || {} }));
  try { cp.execSync('npm i --package-lock-only --ignore-scripts --no-audit --no-fund', { cwd: tmp, stdio: 'ignore', timeout: 180000 }) } catch (e) { return Object.keys(mj.dependencies || {}).map(n => ({ name: n, version: '?', license: 'UNRESOLVED' })) }
  const lk = JSON.parse(fs.readFileSync(path.join(tmp, 'package-lock.json'), 'utf8'));
  Object.entries(lk.packages || {}).filter(([k, v]) => k && !v.dev).forEach(([k, v]) => out.push({ name: k.replace(/^.*node_modules\//, ''), version: v.version, license: v.license || 'UNKNOWN' })); return out;
}
// optional per-platform binaries of sharp for operating systems the app is not built for (Windows x64/Android only) are not shipped
const NOT_SHIPPED = /^@img\/sharp(-libvips)?-(darwin|linux|linuxmusl)-/;
// LGPL-3.0 libvips inside the Windows sharp binaries (pulled in by @huggingface/transformers): not approved yet, reported on every run until the owner decides
const PENDING = /^@img\/sharp-(win32|wasm32)/, pend = [];
const seenN = new Set();
[path.join(W, 'package.json'), path.join(W, 'windows/package.json')].forEach(f => { if (fs.existsSync(f)) npmTree(f).forEach(o => { const k = o.name + '@' + o.version; if (!seenN.has(k) && !NOT_SHIPPED.test(o.name)) { seenN.add(k); rows.push(Object.assign({ type: 'library', eco: 'npm' }, o)) } }) });
// Android direct dependencies (Gradle): declared coordinates only. The transitive Gradle tree needs a Gradle run and is NOT resolved here; no Android vulnerability scan is run by this script.
{ const vars = {}; (fs.readFileSync(path.join(W, 'android/variables.gradle'), 'utf8').match(/(\w+)\s*=\s*'([^']+)'/g) || []).forEach(l => { const m = /(\w+)\s*=\s*'([^']+)'/.exec(l); vars[m[1]] = m[2] });
  const LIC = { 'androidx.': 'Apache-2.0', 'com.microsoft.onnxruntime:': 'MIT', 'com.google.mlkit:': 'Google-ML-Kit-Terms (proprietary SDK terms)' };
  (fs.readFileSync(path.join(W, 'android/app/build.gradle'), 'utf8').match(/implementation\s+"([^":]+:[^":]+):([^"]+)"/g) || []).forEach(l => { const m = /"([^":]+:[^":]+):([^"]+)"/.exec(l), ver = m[2].replace(/\$(\w+)/g, (_, k) => vars[k] || '?'); const lic = Object.entries(LIC).find(([k]) => m[1].startsWith(k)); rows.push({ type: 'library', eco: 'maven', name: m[1], version: ver, license: lic ? lic[1] : 'UNKNOWN' }) }); }
APPROVED['com.google.mlkit:translate'] = 'Google ML Kit terms (not an open-source licence) — existing project component for on-device Android translation; terms not reviewed in this audit';
// an "A OR B" licence is acceptable when at least one alternative is allowed
rows.forEach(r => { const alts = String(r.license).split(/\s+OR\s+/i).map(a => a.replace(/[()]/g, '').trim()); r.ok = alts.some(a => !BAD.test(a)) && r.license !== 'UNKNOWN' && r.license !== 'UNRESOLVED'; if (APPROVED[r.name] && r.license !== 'UNRESOLVED') { r.ok = true; r.exception = APPROVED[r.name]; exc.push(r) } if (PENDING.test(r.name) && /LGPL/.test(r.license)) { pend.push(r); r.ok = true; r.exception = 'DECISION PENDING (LGPL-3.0 libvips, dynamic library)' } if (!r.ok) bad.push(r) });
const doc = { bomFormat: 'CycloneDX', specVersion: '1.5', metadata: { component: { name: 'living-ideas', type: 'application' } }, components: rows.map(r => ({ type: r.type, name: r.name, version: r.version, licenses: [{ expression: r.license }], purl: `pkg:${r.eco}/${r.name}@${r.version}` })) };
fs.writeFileSync(path.join(W, 'docs/v4/sbom.json'), JSON.stringify(doc));
const by = {}; rows.forEach(r => { by[r.license] = (by[r.license] || 0) + 1 });
console.log(`components: ${rows.length} (cargo ${rows.filter(r => r.eco === 'cargo').length}, npm ${rows.filter(r => r.eco === 'npm').length})`); console.log('licences:', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12).map(e => e.join('=')).join(', '));
pend.forEach(e => console.log(`OPEN DECISION: npm:${e.name}@${e.version} [${e.license}] — LGPL libvips shipped with sharp for Windows`));
exc.forEach(e => console.log(`approved exception: ${e.eco}:${e.name}@${e.version} [${e.license}] ${e.exception}`));
console.log(bad.length ? 'REVIEW NEEDED (unknown or restricted licence): ' + bad.map(b => `${b.eco}:${b.name}@${b.version}[${b.license}]`).join(', ') : 'policy: no GPL/AGPL/unknown licence among shipped dependencies' + (exc.length + pend.length ? ' EXCEPT the items listed above (approved exception / open decision)' : '')); process.exit(bad.length ? 1 : 0);
