// Builds the Rust core. Usage: node scripts/build-rust.mjs android | windows
//   android: needs cargo-ndk and the Android NDK; writes android/app/src/main/jniLibs/<abi>/libli_android.so
//   windows: run on Windows; writes windows/native/rust/ (Node module, OCR sidecar, ONNX Runtime 1.31.1)
// Android: without this step the app still builds and the Rust core reports "not available". Windows: the installer expects windows/native/rust/ (run this first).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), rust = path.join(root, 'rust');
const run = (cmd, args, cwd = rust) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
export const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'];
const ORT_VERSION = '1.31.1';
const ORT_ZIP = `onnxruntime-win-x64-${ORT_VERSION}.zip`;
const ORT_SHA256 = ''; // pinned after the first verified download; empty = check against the digest GitHub publishes

async function windowsOrt(out) {
  const zip = path.join(rust, 'target', ORT_ZIP), dir = path.join(rust, 'target', ORT_ZIP.replace('.zip', ''));
  let want = ORT_SHA256;
  if (!want) {
    const headers = process.env.GH_TOKEN ? { authorization: 'Bearer ' + process.env.GH_TOKEN } : {};
    const rel = await (await fetch(`https://api.github.com/repos/microsoft/onnxruntime/releases/tags/v${ORT_VERSION}`, { headers })).json();
    want = String((rel.assets || []).find((a) => a.name === ORT_ZIP)?.digest || '').replace('sha256:', '');
    if (!want) throw new Error('no published digest for ' + ORT_ZIP);
  }
  if (!fs.existsSync(zip)) {
    const r = await fetch(`https://github.com/microsoft/onnxruntime/releases/download/v${ORT_VERSION}/${ORT_ZIP}`);
    if (!r.ok) throw new Error('download failed: HTTP ' + r.status);
    fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
  }
  const got = createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  console.log(`${ORT_ZIP} sha256 ${got}`);
  if (got !== want) { fs.rmSync(zip); throw new Error('SHA-256 mismatch, expected ' + want); }
  fs.rmSync(dir, { recursive: true, force: true });
  // Windows' own tar (bsdtar) reads zip; the GNU tar that Git puts on PATH does not
  run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', ORT_ZIP], path.join(rust, 'target'));
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(path.join(dir, 'lib', 'onnxruntime.dll'), path.join(out, 'onnxruntime.dll'));
  for (const f of ['LICENSE', 'ThirdPartyNotices.txt']) fs.copyFileSync(path.join(dir, f), path.join(out, f));
}

const what = process.argv[2];
if (what === 'android') {
  const out = path.join(root, 'android', 'app', 'src', 'main', 'jniLibs');
  fs.rmSync(out, { recursive: true, force: true });
  run('cargo', ['ndk', '--platform', '24', ...ABIS.flatMap((a) => ['-t', a]), '-o', out, 'build', '--release', '--locked', '-p', 'li-android']);
} else if (what === 'windows') {
  const out = path.join(root, 'windows', 'native', 'rust'), bin = path.join(rust, 'target', 'release');
  run('cargo', ['build', '--release', '--locked', '-p', 'li-node', '-p', 'li-ocr-sidecar']);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(path.join(bin, 'li_node.dll'), path.join(out, 'li_core.node'));
  fs.copyFileSync(path.join(bin, 'li-ocr-sidecar.exe'), path.join(out, 'li-ocr-sidecar.exe'));
  await windowsOrt(path.join(out, 'ort'));
} else {
  console.error('usage: node scripts/build-rust.mjs android|windows'); process.exit(2);
}
