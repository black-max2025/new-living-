// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Ports crates/waraqa/src/inference.rs (page flow, auto-orientation probe, width-sorted batching, CTC decode)
// 1:1. The two ONNX calls are injected, so the same file runs in Node (Windows app) and in a browser WASM worker (Android):
//   runReader(x: Float32Array, dims: [bsz,1,h,width], widths: number[]) -> Promise<{ logprobs: Float32Array, steps, classes, lengths: number[] }>
//   runDb(data: Float32Array, dims: [1,3,rh,rw]) -> Promise<{ data: Float32Array, dims: number[] }>
// Model metadata (alphabet, line_height, max_width, width_stride) comes from the ONNX file itself (see onnx-meta.mjs).

import { logicalFromVisual } from './bidi.mjs';
import { detectLines } from './text-lines.mjs';
import { boxAspectRatio, boxHeight, boxWidth, medianSorted, orderLines } from './order.mjs';
import { MIN_LINE_WIDTH, normalizeContrastOwned, scaleToHeight, toGrayCow, validateImageDimensions, WaraqaInvalidInputError } from './preprocess-a.mjs';
import { lineCrop } from './preprocess-b.mjs';
import { rotate180InPlace, rotate270 } from './imageops.mjs';

const f = Math.fround;

const DEFAULT_LINE_HEIGHT = 64;
const MAX_LINE_HEIGHT = 1024;
const DEFAULT_WIDTH_STRIDE = 4;
const MAX_WIDTH_STRIDE = 64;
const DEFAULT_MAX_WIDTH = 512 * DEFAULT_WIDTH_STRIDE;
const MAX_READER_WIDTH = 16384;
const MAX_SINGLE_LINE_ELEMENTS = 4 * 1024 * 1024;
const MAX_BATCH_LINES = 16;
const MAX_BATCH_ELEMENTS = 512 * 1024;
const MAX_STAGED_LINES = 64;
const MAX_STAGED_ELEMENTS = 4 * MAX_BATCH_ELEMENTS;
const PAD_RIGHT = 16;

// Rust str::trim removes Unicode White_Space only (JS trim also removes U+FEFF).
const RUST_WS = '\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
const TRIM_RE = new RegExp(`^[${RUST_WS}]+|[${RUST_WS}]+$`, 'g');
const rustTrim = (s) => s.replace(TRIM_RE, '');

function parseMetaUsize(raw, key, min, max) {
  if (raw === undefined || raw === null) return undefined;
  if (!/^\+?\d+$/.test(String(raw))) throw new Error(`invalid '${key}' metadata: ${JSON.stringify(raw)}`);
  const parsed = Number(raw);
  if (parsed < min || parsed > max) throw new Error(`metadata '${key}' must be between ${min} and ${max}, got ${parsed}`);
  return parsed;
}

export function paddedBatchElements(batchLen, maxWidth, lineHeight, widthStride) {
  if (widthStride === 0) return null;
  const padded = Math.ceil((maxWidth + PAD_RIGHT) / widthStride) * widthStride;
  return batchLen * padded * lineHeight;
}

export function parseReaderDimensions(lineHeightRaw, maxWidthRaw, widthStrideRaw) {
  const orDefault = (v, d) => (v === undefined || v === null ? d : v); // (no `??`: old Android WebViews)
  const lineHeight = orDefault(parseMetaUsize(lineHeightRaw, 'line_height', 1, MAX_LINE_HEIGHT), DEFAULT_LINE_HEIGHT);
  const maxWidth = orDefault(parseMetaUsize(maxWidthRaw, 'max_width', MIN_LINE_WIDTH, MAX_READER_WIDTH), DEFAULT_MAX_WIDTH);
  const widthStride = orDefault(parseMetaUsize(widthStrideRaw, 'width_stride', 1, MAX_WIDTH_STRIDE), DEFAULT_WIDTH_STRIDE);
  const single = paddedBatchElements(1, maxWidth, lineHeight, widthStride);
  if (single > MAX_SINGLE_LINE_ELEMENTS) {
    throw new Error(`reader metadata single-line tensor size ${single} (${lineHeight}x${maxWidth}) exceeds maximum ${MAX_SINGLE_LINE_ELEMENTS}`);
  }
  return { lineHeight, maxWidth, widthStride };
}

export function planBatches(widths, lineHeight, widthStride) {
  if (widths.length === 0) return [];
  const order = widths.map((_, i) => i).sort((a, b) => widths[a] - widths[b]); // stable, like sort_by_key
  const batches = [];
  let start = 0;
  while (start < order.length) {
    let end = start + 1;
    while (end < order.length && end - start < MAX_BATCH_LINES) {
      const nextLen = end - start + 1;
      const nextMaxW = widths[order[end]];
      const elements = paddedBatchElements(nextLen, nextMaxW, lineHeight, widthStride);
      if (elements !== null && elements <= MAX_BATCH_ELEMENTS) end++;
      else break;
    }
    batches.push(order.slice(start, end));
    start = end;
  }
  return batches;
}

export function packBatchTensor(batch, inputs, lineHeight, widthStride) {
  if (batch.length === 0 || lineHeight === 0 || widthStride === 0) throw new Error('invalid empty batch or zero reader dimensions');
  let maxW = MIN_LINE_WIDTH;
  let first = true;
  for (const idx of batch) {
    if (idx >= inputs.length) throw new Error(`batch index ${idx} out of bounds`);
    const w = inputs[idx][0];
    maxW = first ? w : Math.max(maxW, w);
    first = false;
  }
  const width = Math.ceil((maxW + PAD_RIGHT) / widthStride) * widthStride;
  const rowStride = lineHeight * width;
  const total = batch.length * rowStride;
  const maxTotal = Math.max(MAX_BATCH_ELEMENTS, MAX_SINGLE_LINE_ELEMENTS);
  if (total > maxTotal) throw new Error(`batch tensor element count ${total} exceeds limit ${maxTotal}`);
  const x = new Float32Array(total);
  const widths = [];
  batch.forEach((idx, row) => {
    const [w, ink] = inputs[idx];
    if (w > width || ink.length !== lineHeight * w) {
      throw new Error(`preprocessed line length ${ink.length} does not match ${lineHeight}x${w} (padded width ${width})`);
    }
    widths.push(w);
    const rowOffset = row * rowStride;
    for (let y = 0; y < lineHeight; y++) {
      x.set(ink.subarray(y * w, y * w + w), rowOffset + y * width);
    }
  });
  return { width, x, widths };
}

export function ctcDecode(alphabet, logprobs, offset, len, classes) {
  let out = '';
  const confs = [];
  let prev = 0;
  for (let t = 0; t < len; t++) {
    const base = offset + t * classes;
    let bestK = 0;
    let bestV = logprobs[base];
    for (let k = 1; k < classes; k++) {
      const v = logprobs[base + k];
      if (v > bestV) { bestV = v; bestK = k; }
    }
    const prob = f(Math.exp(bestV));
    if (bestK !== 0 && bestK !== prev) {
      const ch = alphabet[bestK - 1];
      if (ch !== undefined) { out += ch; confs.push(prob); }
    } else if (bestK !== 0 && confs.length > 0) {
      confs[confs.length - 1] = Math.max(confs[confs.length - 1], prob);
    }
    prev = bestK;
  }
  return [out, confs];
}

const codePoints = (s) => { let n = 0; for (const _ of s) n++; return n; };

/**
 * @param {{ runReader, runDb, alphabet: string[], lineHeight?, maxWidth?, widthStride?, autoOrient?: boolean, onProgress?: Function }} o
 */
export function createWaraqa(o) {
  const alphabet = o.alphabet;
  if (!alphabet || alphabet.length === 0) throw new Error('reader model alphabet is empty');
  const dims = parseReaderDimensions(o.lineHeight, o.maxWidth, o.widthStride);
  const { lineHeight, maxWidth, widthStride } = dims;
  const autoOrient = o.autoOrient !== false;
  const { runReader, runDb } = o;

  async function runBatch(batch, inputs, results) {
    const bsz = batch.length;
    const { width, x, widths } = packBatchTensor(batch, inputs, lineHeight, widthStride);
    const out = await runReader(x, [bsz, 1, lineHeight, width], widths);
    const { logprobs, steps, classes, lengths } = out;
    if (lengths.length !== bsz) throw new Error(`unexpected reader lengths count ${lengths.length}; expected ${bsz}`);
    if (bsz * steps * classes !== logprobs.length) throw new Error('reader logprobs tensor length mismatch');
    if (classes !== alphabet.length + 1) throw new Error(`reader class count ${classes} does not match alphabet size ${alphabet.length + 1}`);
    batch.forEach((idx, row) => {
      const len = Math.min(Math.max(Number(lengths[row]), 0), steps);
      const [visualRaw, confs] = ctcDecode(alphabet, logprobs, row * steps * classes, len, classes);
      const visual = rustTrim(visualRaw);
      const text = rustTrim(logicalFromVisual(visual));
      let confidence = 0.0;
      if (confs.length > 0) {
        let s = 0.0;
        for (const c of confs) s = f(s + c);
        confidence = f(s / confs.length);
      }
      results[idx] = { text, visual, confidence };
    });
  }

  async function recognizePreprocessed(inputs) {
    const results = inputs.map(() => ({ text: '', visual: '', confidence: 0.0 }));
    if (inputs.length === 0) return results;
    const widths = inputs.map((i) => i[0]);
    for (const batch of planBatches(widths, lineHeight, widthStride)) await runBatch(batch, inputs, results);
    return results;
  }

  async function recognizeBoxesChunked(img, allBoxes, indices) {
    const out = [];
    let staged = [];
    let stagedElements = 0;
    for (const idx of indices) {
      const crop = lineCrop(img, allBoxes[idx], allBoxes);
      const norm = normalizeContrastOwned(crop);
      const scaled = scaleToHeight(norm, lineHeight, maxWidth);
      stagedElements += scaled[1].length;
      staged.push(scaled);
      if (staged.length >= MAX_STAGED_LINES || stagedElements >= MAX_STAGED_ELEMENTS) {
        out.push(...(await recognizePreprocessed(staged)));
        staged = [];
        stagedElements = 0;
      }
    }
    if (staged.length > 0) out.push(...(await recognizePreprocessed(staged)));
    return out;
  }

  async function probeOrientation(img, boxes) {
    let horiz = [];
    boxes.forEach((b, i) => { if (boxAspectRatio(b) >= 1.2) horiz.push(i); });
    if (horiz.length === 0) return 0.0;
    horiz.sort((a, b) => boxWidth(boxes[b]) - boxWidth(boxes[a])); // stable, descending by width
    horiz = horiz.slice(0, 5);
    const reads = await recognizeBoxesChunked(img, boxes, horiz);
    let s = 0.0;
    for (const r of reads) s = f(s + f(codePoints(rustTrim(r.text)) * r.confidence));
    return s;
  }

  const detect = (gray) => detectLines(gray, runDb);

  async function autoOrientPage(gray) {
    const boxes = await detect(gray);
    const ratios = boxes.map((b) => boxAspectRatio(b));
    const tallVertical = boxes.some((b) => boxHeight(b) >= 120.0 && boxAspectRatio(b) < 0.25);
    ratios.sort((a, b) => a - b);
    const medianRatio = medianSorted(ratios);
    let ink = 0;
    const raw = gray.data;
    for (let i = 0; i < raw.length; i++) if (raw[i] < 200) ink++;
    const inkShare = f(ink / Math.max(raw.length, 1));
    const suspicious = tallVertical || (medianRatio !== null && medianRatio < 0.85) || (boxes.length <= 2 && inkShare > f(0.015));
    if (!suspicious) return [gray, boxes, 0];

    const baseScore = await probeOrientation(gray, boxes);
    let bestBoxes = boxes;
    let bestAngle = 0;
    let bestScore = baseScore;

    const rot = rotate270(gray);
    const rb90 = await detect(rot);
    const sc90 = await probeOrientation(rot, rb90);
    if (sc90 >= 6.0 && sc90 > bestScore && (baseScore === 0.0 || sc90 > f(1.5 * baseScore))) {
      bestBoxes = rb90;
      bestAngle = 90;
      bestScore = sc90;
    }

    rotate180InPlace(rot);
    const rb270 = await detect(rot);
    const sc270 = await probeOrientation(rot, rb270);
    if (sc270 >= 6.0 && sc270 > bestScore && (baseScore === 0.0 || sc270 > f(1.5 * baseScore))) {
      return [rot, rb270, 270];
    }
    if (bestAngle === 90) {
      rotate180InPlace(rot);
      return [rot, bestBoxes, 90];
    }
    return [gray, bestBoxes, 0];
  }

  /** `image`: gray `{w,h,data}` or RGBA ImageData-like; returns { width, height, rotation, lines:[{bounds,text,visual,confidence}], text } */
  async function recognizePage(image) {
    const iw = image.width !== undefined ? image.width : image.w;
    const ih = image.height !== undefined ? image.height : image.h;
    validateImageDimensions(iw, ih);
    const gray = toGrayCow(image);
    let oriented, boxes, rotation;
    if (autoOrient) {
      [oriented, boxes, rotation] = await autoOrientPage(gray);
    } else {
      boxes = await detect(gray);
      oriented = gray;
      rotation = 0;
    }
    const w = oriented.w;
    const h = oriented.h;
    if (boxes.length === 0) return pageResult(w, h, rotation, []);
    const order = orderLines(boxes, w, h);
    const reads = await recognizeBoxesChunked(oriented, boxes, order);
    const lines = order.map((idx, i) => ({ bounds: boxes[idx], text: reads[i].text, visual: reads[i].visual, confidence: reads[i].confidence }));
    return pageResult(w, h, rotation, lines);
  }

  return { recognizePage, lineHeight, maxWidth, widthStride, alphabet };
}

function pageResult(width, height, rotation, lines) {
  return {
    width, height, rotation, lines,
    text: lines.map((l) => rustTrim(l.text)).filter((t) => t.length > 0).join('\n'),
  };
}

export { WaraqaInvalidInputError };
