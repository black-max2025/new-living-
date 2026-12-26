// Host adapter for the Waraqa core (waraqa-core.mjs): verifies the pinned model files, creates the two ONNX sessions
// (ONNX Runtime Web on Android, onnxruntime-node on Windows: same Tensor / session API) and exposes `page(img)`.
// host = {
//   Tensor,                                   // ort.Tensor
//   createSession(bytes: Uint8Array),         // -> Promise<InferenceSession>
//   loadBytes(fileName): Promise<Uint8Array>, // reads a bundled model file
//   sha256(bytes): Promise<string>,           // lower-case hex
//   variant?: 'v1-int8' | 'v1',
// }
import { createWaraqa } from './waraqa-core.mjs';
import { readerSettings } from './onnx-meta.mjs';
import { DEFAULT_VARIANT, WARAQA_MODELS } from './waraqa-models.mjs';

export class WaraqaUnavailable extends Error {
  constructor(message, cause) { super(message); this.name = 'WaraqaUnavailable'; this.cause = cause; }
}

async function verified(host, key) {
  const m = WARAQA_MODELS[key];
  let bytes;
  try { bytes = await host.loadBytes(m.file); } catch (e) { throw new WaraqaUnavailable(`model file not found: ${m.file}`, e); }
  if (!bytes || bytes.length !== m.bytes) throw new WaraqaUnavailable(`model file ${m.file} has the wrong size`);
  const hex = await host.sha256(bytes);
  if (hex !== m.sha256) throw new WaraqaUnavailable(`model file ${m.file} is damaged (SHA-256 differs)`);
  return bytes;
}

export function makeWaraqaEngine(host) {
  const variant = host.variant || DEFAULT_VARIANT;
  let ready = null;
  let sessions = [];

  async function init() {
    if (!WARAQA_MODELS[variant]) throw new WaraqaUnavailable(`unknown Waraqa variant ${variant}`);
    const [lineBytes, readerBytes] = [await verified(host, 'lines'), await verified(host, variant)];
    let settings;
    try { settings = readerSettings(readerBytes); } catch (e) { throw new WaraqaUnavailable('reader model metadata unreadable: ' + e.message, e); }
    let reader, det;
    try {
      reader = await host.createSession(readerBytes); sessions.push(reader);
      det = await host.createSession(lineBytes); sessions.push(det);
    } catch (e) { throw new WaraqaUnavailable('could not start the Waraqa models: ' + String((e && e.message) || e).slice(0, 160), e); }
    const { Tensor } = host;
    const free = (t) => { try { if (t && t.dispose) t.dispose(); } catch (e) { /* nothing to release */ } };
    return createWaraqa({
      alphabet: settings.alphabet, lineHeight: settings.lineHeight, maxWidth: settings.maxWidth, widthStride: settings.widthStride,
      async runReader(x, dims, widths) {
        const xin = new Tensor('float32', x, dims), win = new Tensor('int64', BigInt64Array.from(widths, (v) => BigInt(v)), [widths.length]);
        const o = await reader.run({ image: xin, widths: win });
        const lp = o[reader.outputNames[0]], ln = o[reader.outputNames[1]];
        const r = { logprobs: lp.data, steps: lp.dims[1], classes: lp.dims[2], lengths: Array.from(ln.data, Number) };
        free(xin); free(win);
        return r;
      },
      async runDb(data, dims) {
        const xin = new Tensor('float32', data, dims);
        const o = await det.run({ [det.inputNames[0]]: xin });
        const t = o[det.outputNames[0]];
        free(xin);
        return { data: t.data, dims: Array.from(t.dims) };
      },
    });
  }

  return {
    variant,
    // img: { w, h, gray: Uint8Array } | { w, h, data: RGBA } -> { width, height, rotation, lines:[{bounds,text,visual,confidence}], text }
    async page(img) {
      if (!ready) ready = init().catch((e) => { ready = null; throw e; });
      const w = await ready;
      // gray page: {w,h,data}; RGBA page: {width,height,data} (alpha composited on white, BT.601, like the Rust Rgba8 branch)
      const g = img.gray ? { w: img.w, h: img.h, data: img.gray } : { width: img.w, height: img.h, data: img.data };
      return w.recognizePage(g);
    },
    async release() {
      const ss = sessions; sessions = []; ready = null;
      for (const s of ss) { try { if (s && s.release) await s.release(); } catch (e) { /* already gone */ } }
    },
  };
}
