// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Module worker (Android WebView): runs the whole Waraqa pipeline (page preprocessing in JS + ONNX Runtime Web WASM) off the UI thread.
// Messages in:  { id, op: 'page', img: { w, h, gray | data }, variant }   |   { id, op: 'release' }
// Messages out: { id, ok: true, result }  |  { id, ok: false, error }
import * as ort from '../ort/ort.wasm.min.mjs';
import { makeWaraqaEngine } from './waraqa-engine.mjs';

ort.env.wasm.wasmPaths = new URL('../ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false; // already inside a worker

const hex = (bytes) => crypto.subtle.digest('SHA-256', bytes).then((h) => Array.prototype.map.call(new Uint8Array(h), (b) => ('0' + b.toString(16)).slice(-2)).join(''));
let engine = null;
function make(variant) {
  return makeWaraqaEngine({
    Tensor: ort.Tensor, variant,
    createSession: (bytes) => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }),
    loadBytes: (name) => fetch(new URL('models/' + name, import.meta.url).href).then((r) => { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)),
    sha256: hex,
  });
}
self.onmessage = (e) => {
  const m = e.data;
  const done = (p) => p.then((result) => self.postMessage({ id: m.id, ok: true, result }), (err) => self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err).slice(0, 300) }));
  if (m.op === 'release') { const x = engine; engine = null; done(x ? x.release().then(() => true) : Promise.resolve(true)); return; }
  if (!engine) engine = make(m.variant);
  done(engine.page(m.img));
};
