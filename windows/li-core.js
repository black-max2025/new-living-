// Rust core (API v1) for Electron's main process. The Node-API module never loads ONNX Runtime;
// ONNX Runtime 1.31 runs in a separate sidecar process so it never meets the app's onnxruntime-node.
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');

const dir = [path.join(process.resourcesPath || '', 'rust'), path.join(__dirname, 'native', 'rust')].find((d) => fs.existsSync(path.join(d, 'li_core.node')));
let native = null, loadError = '';
if (dir) { try { native = require(path.join(dir, 'li_core.node')); } catch (e) { loadError = String((e && e.message) || e); } }
const need = () => { if (!native) throw new Error('Rust core not available' + (loadError ? ': ' + loadError : '')); return native; };

const running = new Set(); // live sidecars, ended on quit

function ortProbe(timeoutMs = 20000) {
  return new Promise((ok, no) => {
    if (!dir) return no(new Error('Rust core not available'));
    const exe = path.join(dir, process.platform === 'win32' ? 'li-ocr-sidecar.exe' : 'li-ocr-sidecar');
    const lib = path.join(dir, 'ort', process.platform === 'win32' ? 'onnxruntime.dll' : 'libonnxruntime.so.1');
    let child, out = '', done = false;
    const finish = (err, value) => {
      if (done) return; done = true; clearTimeout(timer);
      if (child) { running.delete(child); child.kill(); }
      err ? no(err) : ok(value);
    };
    const timer = setTimeout(() => finish(new Error('OCR sidecar timed out')), timeoutMs);
    try { child = spawn(exe, ['--ort', lib], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (e) { return finish(e); }
    running.add(child);
    child.on('error', finish);
    child.on('exit', (code) => finish(new Error('OCR sidecar stopped (' + code + ')')));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      out += d; if (out.length > 65536) return finish(new Error('OCR sidecar reply too large'));
      const i = out.indexOf('\n'); if (i < 0) return;
      try { const r = JSON.parse(out.slice(0, i)); r.ort ? finish(null, r.ort) : finish(new Error(r.error || 'bad reply')); } catch (e) { finish(e); }
    });
    child.stdin.write(JSON.stringify({ v: 1, id: 1, op: 'probe' }) + '\n');
  });
}

function selfTest(arg, send) {
  const n = need(), id = String(arg.id), steps = Math.min(Math.max(arg.steps | 0, 0), 1000), stepMs = Math.min(Math.max(arg.stepMs | 0, 0), 1000);
  return new Promise((ok, no) => {
    try { n.selfTest(id, steps, stepMs, (step, total, state) => { send({ id, step, total, state }); if (state !== 'running') ok({ state }); }); } catch (e) { no(e); }
  });
}

module.exports = {
  info: () => JSON.parse(need().info()),
  documentProcess: (json) => need().documentProcess(String(json)),
  ortProbe,
  selfTest,
  cancel: (id) => ({ cancelled: need().cancel(String(id)) }),
  activeJobs: () => ({ count: need().activeJobs() }),
  shutdown: () => { if (native) native.cancelAll(); for (const c of running) c.kill(); running.clear(); },
};
