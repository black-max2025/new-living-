// Client of the native Waraqa reader: the official waraqa-rs crate (Rust) running in its own process
// (li-ocr-sidecar) with ONNX Runtime 1.31. It never shares a process with onnxruntime-node.
// Images go through a temporary file (no large data over the pipe). Any failure is reported to the caller,
// which then uses the JavaScript reader (temporary rollback path).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_PIXELS = 64 * 1024 * 1024; // 256 MB of RGBA at most

export function makeNativeWaraqa({ exe, ort, models, threads = 2, readTimeoutMs = 120000 }) {
  let child = null, buf = '', waiting = null, seq = 0, tmpN = 0, loaded = false;
  const stop = () => { const c = child; child = null; loaded = false; buf = ''; if (c) { try { c.kill(); } catch (e) { /* already gone */ } } if (waiting) { const w = waiting; waiting = null; w.no(new Error('OCR sidecar stopped')); } };
  const ensure = () => {
    if (child) return;
    const c = spawn(exe, ['--ort', ort], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child = c; buf = '';
    c.stdin.on('error', () => {});
    c.on('error', () => { if (child === c) stop(); });
    c.on('exit', () => { if (child === c) stop(); });
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      buf += d; if (buf.length > 16 * 1024 * 1024) return stop();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const w = waiting; waiting = null; if (!w) continue;
        try { const r = JSON.parse(line); r.error ? w.no(new Error(r.error)) : w.ok(r); } catch (e) { w.no(e); }
      }
    });
  };
  // one request at a time (the reader itself is single-threaded per page)
  let chain = Promise.resolve();
  const ask = (req, ms) => (chain = chain.catch(() => {}).then(() => new Promise((ok, no) => {
    try { ensure(); } catch (e) { return no(e); }
    const timer = setTimeout(() => { stop(); }, ms);
    waiting = { ok: (r) => { clearTimeout(timer); ok(r); }, no: (e) => { clearTimeout(timer); no(e); } };
    child.stdin.write(JSON.stringify(Object.assign({ v: 1, id: ++seq }, req)) + '\n');
  })));
  return {
    async page(img) {
      if (!img || !img.data || img.w * img.h > MAX_PIXELS || img.data.length !== img.w * img.h * 4) throw new Error('native Waraqa: unsupported image');
      if (!loaded) { await ask({ op: 'load', models, threads }, 120000); loaded = true; }
      const file = path.join(os.tmpdir(), 'li-ocr-' + process.pid + '-' + (++tmpN) + '.rgba');
      await fs.promises.writeFile(file, img.data);
      try {
        const r = await ask({ op: 'read', fmt: 'rgba', file, w: img.w, h: img.h }, readTimeoutMs);
        return r.page;
      } finally { fs.promises.unlink(file).catch(() => {}); }
    },
    close: () => ask({ op: 'close' }, 10000).then(() => { loaded = false; }).catch(() => stop()),
    stop,
  };
}
