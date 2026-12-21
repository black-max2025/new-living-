// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Ports crates/waraqa/src/preprocess.rs from `line_crop` (line 840) to the end of non-test code:
// line_crop, bound_padding, pad_to_paper, crop_gray, pad_constant, BitMask, PreparedLine,
// prepare_line_crops(_owned), finish_single, for_each_split_crop, crop_bands, crop_band, gray_histogram,
// median_3x3_*, threshold_mask, otsu_from_hist, joined_components_threshold, text_bands, ink_in_boxes,
// finder_rows (+ the #[cfg(test)] helpers prepare_line_crops / finish_split).
import { percentileFromHist, percentileU8, normalizePairOwned } from './preprocess-a.mjs';

const f32 = Math.fround;

// Constants of preprocess.rs (f32 constants are stored already rounded to f32).
const MAX_IMAGE_SIDE = 65536;
const MAX_PADDED_CROP_PIXELS = 4000000;
const LOW_CONTRAST = f32(25.0);
const INK_LEVEL = f32(0.5);
const GROW = f32(0.35);
const GAP = f32(0.18);
const FINDER_INK = f32(0.6);
const MIN_INK_RATIO = f32(0.003);

// ---- Rust numeric helpers -------------------------------------------------------------------
const I64_MAX = 9223372036854775807; // rounds to 2^63 as a double, like `as f64`
/** Rust f32::round (half away from zero) on an f32-valued number. */
const roundF = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
/** Rust `f32 as isize` (saturating, NaN -> 0). */
function toIsize(x) {
  if (x !== x) return 0;
  const t = Math.trunc(x);
  return t > I64_MAX ? I64_MAX : t < -I64_MAX ? -I64_MAX : t;
}
/** Rust `f32 as usize` (saturating, NaN -> 0, negative -> 0). */
function toUsize(x) {
  if (x !== x || x <= 0) return 0;
  const t = Math.trunc(x);
  return t > 18446744073709551615 ? 18446744073709551615 : t;
}
/** Rust f32::min / f32::max: NaN operands are ignored. */
const fmin = (a, b) => (a !== a ? b : b !== b ? a : a < b ? a : b);
const fmax = (a, b) => (a !== a ? b : b !== b ? a : a > b ? a : b);
/** Rust f32::midpoint. */
const midpointF = (a, b) => f32((a + b) / 2);
/** Rust `Ord::clamp` for integers (panics when min > max). */
function clampInt(v, lo, hi) {
  if (lo > hi) throw new Error('clamp: min > max');
  return v < lo ? lo : v > hi ? hi : v;
}
const satSub = (a, b) => (a > b ? a - b : 0);

// Box2D helpers (f32 semantics). Boxes are read through f32 rounding.
const bHeight = (b) => fmax(f32(b.y1 - b.y0), 0.0);
const bCy = (b) => midpointF(b.y0, b.y1);

function grayFromRaw(w, h, data) {
  return { w, h, data };
}

// ---- line_crop ------------------------------------------------------------------------------
const F_012 = f32(0.12);
const F_014 = f32(0.14);
const F_018 = f32(0.18);
const F_025 = f32(0.25);
const F_035 = f32(0.35);

/** Neighbor-safe line crop with training-matched margins (`analyze.py:line_crop`). */
export function lineCrop(gray, box, neighbors) {
  const width = gray.w, height = gray.h;
  const b = { x0: f32(box.x0), y0: f32(box.y0), x1: f32(box.x1), y1: f32(box.y1) };
  const h = fmax(bHeight(b), 4.0);
  const cyB = bCy(b);

  let topLimit = 0.0;
  let botLimit = f32(height);
  for (const nbIn of neighbors) {
    const nb = { x0: f32(nbIn.x0), y0: f32(nbIn.y0), x1: f32(nbIn.x1), y1: f32(nbIn.y1) };
    if (
      (nb.x0 === b.x0 && nb.y0 === b.y0 && nb.x1 === b.x1 && nb.y1 === b.y1) ||
      f32(fmin(nb.x1, b.x1) - fmax(nb.x0, b.x0)) <= 0.0
    ) continue;
    const cyN = bCy(nb);
    if (cyN < cyB) {
      topLimit = fmax(topLimit, fmin(midpointF(nb.y1, b.y0), f32(b.y0 + f32(F_012 * h))));
    } else if (cyN > cyB) {
      botLimit = fmin(botLimit, fmax(midpointF(b.y1, nb.y0), f32(b.y1 - f32(F_012 * h))));
    }
  }

  let sx0 = clampInt(toIsize(roundF(f32(b.x0 - f32(F_025 * h)))), 0, width);
  let sx1 = clampInt(toIsize(roundF(f32(b.x1 + f32(F_025 * h)))), 0, width);
  let sy0 = clampInt(toIsize(roundF(fmax(topLimit, f32(b.y0 - f32(F_014 * h))))), 0, height);
  let sy1 = clampInt(toIsize(roundF(fmin(botLimit, f32(b.y1 + f32(F_014 * h))))), 0, height);

  if (sy1 <= sy0) {
    sy0 = clampInt(toIsize(roundF(b.y0)), 0, satSub(height, 1));
    sy1 = clampInt(toIsize(roundF(b.y1)), sy0 + 1, height);
  }
  if (sx1 <= sx0) {
    sx0 = clampInt(toIsize(roundF(b.x0)), 0, satSub(width, 1));
    sx1 = clampInt(toIsize(roundF(b.x1)), sx0 + 1, width);
  }

  const crop = cropGray(gray, sx0, sy0, sx1, sy1);
  const padT = Math.max(sy0 - toIsize(roundF(f32(b.y0 - f32(F_018 * h)))), 0);
  const padB = Math.max(toIsize(roundF(f32(b.y1 + f32(F_018 * h)))) - sy1, 0);
  const padL = Math.max(sx0 - toIsize(roundF(f32(b.x0 - f32(F_035 * h)))), 0);
  const padR = Math.max(toIsize(roundF(f32(b.x1 + f32(F_035 * h)))) - sx1, 0);
  return padToPaper(crop, padT, padB, padL, padR);
}

/**
 * Proportionally shrink padding margins when extreme aspect ratios would otherwise
 * cause quadratic memory growth or exceed safe side/pixel limits. Returns [pt, pb, pl, pr].
 */
export function boundPadding(width, height, padT, padB, padL, padR) {
  const fits = (pt, pb, pl, pr) => {
    const nw = width + pl + pr;
    const nh = height + pt + pb;
    if (!(nw <= 18446744073709551615) || !(nh <= 18446744073709551615)) return false;
    return nw <= MAX_IMAGE_SIDE && nh <= MAX_IMAGE_SIDE && nw * nh <= MAX_PADDED_CROP_PIXELS;
  };
  if (fits(padT, padB, padL, padR)) return [padT, padB, padL, padR];
  if (!fits(0, 0, 0, 0)) return [0, 0, 0, 0];

  const pv = padT + padB;
  const ph = padL + padR;
  const wf = width;
  const hf = height;
  const budget = MAX_PADDED_CROP_PIXELS;

  let scale = 1.0;
  if (ph > 0.0) scale = Math.min(scale, (MAX_IMAGE_SIDE - width) / ph);
  if (pv > 0.0) scale = Math.min(scale, (MAX_IMAGE_SIDE - height) / pv);
  const quadA = ph * pv;
  const quadB = wf * pv + hf * ph;
  const quadC = wf * hf - budget;
  if (quadC < 0.0) {
    let sArea;
    if (quadA > 0.0) {
      const disc = Math.sqrt(Math.max(quadB * quadB - 4.0 * quadA * quadC, 0.0));
      sArea = (-quadB + disc) / (2.0 * quadA);
    } else if (quadB > 0.0) {
      sArea = -quadC / quadB;
    } else {
      sArea = 1.0;
    }
    scale = Math.min(scale, sArea);
  } else {
    scale = 0.0;
  }
  scale = scale !== scale ? scale : Math.min(Math.max(scale, 0.0), 1.0);

  const pt = toUsize(Math.floor(padT * scale));
  const pb = toUsize(Math.floor(padB * scale));
  const pl = toUsize(Math.floor(padL * scale));
  const pr = toUsize(Math.floor(padR * scale));
  return fits(pt, pb, pl, pr) ? [pt, pb, pl, pr] : [0, 0, 0, 0];
}

export function padToPaper(crop, padT, padB, padL, padR) {
  const w = crop.w, h = crop.h;
  if (w === 0 || h === 0 || (padT === 0 && padB === 0 && padL === 0 && padR === 0)) return crop;
  [padT, padB, padL, padR] = boundPadding(w, h, padT, padB, padL, padR);
  if (padT === 0 && padB === 0 && padL === 0 && padR === 0) return crop;
  const p = percentileU8(crop.data, 90.0);
  const paper = Math.min(toUsize(p), 255); // `as u8` saturating
  return padConstant(crop, padT, padB, padL, padR, paper);
}

export function cropGray(gray, x0, y0, x1, y1) {
  const w = satSub(x1, x0);
  const h = satSub(y1, y0);
  const stride = gray.w;
  const raw = gray.data;
  const out = new Uint8Array(w * h);
  for (let row = 0; row < h; row++) {
    const s = (y0 + row) * stride + x0;
    out.set(raw.subarray(s, s + w), row * w);
  }
  return grayFromRaw(w, h, out);
}

export function padConstant(src, top, bottom, left, right, fill) {
  const w = src.w, h = src.h;
  const nw = w + left + right;
  const nh = h + top + bottom;
  const len = nw * nh;
  if (!(nw <= 18446744073709551615) || !(nh <= 18446744073709551615) || !(len <= 18446744073709551615)) return src;
  if (nw > 0xffffffff || nh > 0xffffffff) return src;
  const out = new Uint8Array(len);
  out.fill(fill);
  const raw = src.data;
  for (let y = 0; y < h; y++) {
    out.set(raw.subarray(y * w, (y + 1) * w), (top + y) * nw + left);
  }
  return grayFromRaw(nw, nh, out);
}

// ---- BitMask --------------------------------------------------------------------------------
export class BitMask {
  constructor(len) {
    this.bits = new Uint32Array(Math.ceil(len / 32));
  }
  get(idx) {
    return ((this.bits[idx >>> 5] >>> (idx & 31)) & 1) !== 0;
  }
  set(idx) {
    this.bits[idx >>> 5] |= 1 << (idx & 31);
  }
  countOnes() {
    const bits = this.bits;
    let n = 0;
    for (let i = 0; i < bits.length; i++) {
      let v = bits[i];
      v = v - ((v >>> 1) & 0x55555555);
      v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
      n += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
    }
    return n;
  }
  clone() {
    const m = new BitMask(0);
    m.bits = this.bits.slice();
    return m;
  }
}

// ---- PreparedLine ---------------------------------------------------------------------------
/**
 * Rust enum PreparedLine. `kind` is 'passthrough' (field `read`) or 'masked'
 * (fields strong|null, read, width, height, ink, soft, bands).
 */
export class PreparedLine {
  constructor(fields) {
    Object.assign(this, fields);
  }

  /** `strong` image or null (Rust Option). */
  detectionImage() {
    return this.kind === 'passthrough' ? null : this.strong;
  }

  /** Returns an array of gray images. */
  finishSingle() {
    if (this.kind === 'passthrough') return [this.read];
    let best = null;
    for (const band of this.bands) {
      if (best === null || satSub(band[1], band[0]) > satSub(best[1], best[0])) best = band;
    }
    if (best === null) return [this.read];
    return cropBands(this.read, this.ink, this.soft, this.height, [best]);
  }

  /** Lazy generator version of for_each_split_crop (same crops, same order). */
  *splitCrops(detectedBoxes) {
    if (this.kind === 'passthrough') {
      yield this.read;
      return;
    }
    const { read, width, height, ink, soft } = this;
    let bands = this.bands;
    if (detectedBoxes !== null && detectedBoxes !== undefined) {
      const rows = finderRows(detectedBoxes, ink, width, height);
      if (rows.length > bands.length && inkInBoxes(detectedBoxes, ink, width, height) >= FINDER_INK) {
        bands = rows;
      }
    }
    if (bands.length === 0) {
      yield read;
      return;
    }
    yield* bandCrops(read, ink, soft, height, bands);
  }

  /** Rust for_each_split_crop: `visit` may throw to abort (Rust `Err`). */
  forEachSplitCrop(detectedBoxes, visit) {
    for (const crop of this.splitCrops(detectedBoxes)) visit(crop);
  }

  /** Rust `#[cfg(test)] finish_split`. */
  finishSplit(detectedBoxes) {
    return Array.from(this.splitCrops(detectedBoxes));
  }
}

/** Rust `#[cfg(test)] prepare_line_crops`. */
export function prepareLineCrops(gray) {
  return prepareLineCropsOwned({ w: gray.w, h: gray.h, data: gray.data.slice() }, true);
}

/**
 * Owned auto-crop preparation consuming `gray` in place and dropping `strong` immediately
 * when no line-detector pass is needed.
 */
export function prepareLineCropsOwned(gray, keepStrong) {
  const [strong, read] = normalizePairOwned(gray);
  const width = strong.w, height = strong.h;
  const sraw = strong.data;
  let minV = 255, maxV = 0;
  if (sraw.length === 0) { minV = 0; maxV = 0; }
  for (let i = 0; i < sraw.length; i++) {
    const v = sraw[i];
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  if (Math.min(width, height) < 4 || satSub(maxV, minV) < LOW_CONTRAST) {
    return new PreparedLine({ kind: 'passthrough', read });
  }

  const useMedian = Math.min(width, height) >= 36;
  const hist = useMedian ? median3x3Histogram(strong) : grayHistogram(sraw);
  const total = width * height;
  const otsu = otsuFromHist(hist, total);
  let loI = 0;
  for (let i = 0; i < 256; i++) if (hist[i] > 0) { loI = i; break; }
  const lo = loI;
  const hi = percentileFromHist(hist, total, 99.0);
  const strict = fmin(otsu, f32(lo + f32(INK_LEVEL * f32(hi - lo))));
  const loose = fmin(otsu, f32(lo + f32(f32(0.8) * f32(hi - lo))));

  const seeds = useMedian ? median3x3Mask(strong, strict) : thresholdMask(sraw, strict);
  const ink = joinedComponentsThreshold(sraw, strict, seeds, width, height);
  const soft = joinedComponentsThreshold(sraw, loose, ink, width, height);
  const bands = textBands(ink, width, height);

  return new PreparedLine({
    kind: 'masked',
    strong: keepStrong ? strong : null,
    read, width, height, ink, soft, bands,
  });
}

function cropBands(read, ink, soft, height, bands) {
  return Array.from(bandCrops(read, ink, soft, height, bands));
}

function* bandCrops(read, ink, soft, height, bands) {
  let emitted = false;
  for (let i = 0; i < bands.length; i++) {
    const top = bands[i][0], bottom = bands[i][1];
    const up = i > 0 ? Math.floor((bands[i - 1][1] + top) / 2) : 0;
    const down = i + 1 < bands.length ? Math.floor((bottom + bands[i + 1][0]) / 2) : height;
    const crop = cropBand(read, ink, soft, [top, bottom], [up, down], i === 0, i + 1 === bands.length);
    if (crop !== null) {
      emitted = true;
      yield crop;
    }
  }
  if (!emitted) yield read;
}

export function cropBand(read, ink, soft, band, limits, isFirst, isLast) {
  const width = read.w;
  const [top, bottom] = band;
  const [up, down] = limits;
  // first/last column holding ink within rows top..bottom
  let firstCol = -1;
  let lastCol = 0;
  if (bottom > top) {
    const has = new Uint8Array(width);
    for (let y = top; y < bottom; y++) {
      const off = y * width;
      for (let x = 0; x < width; x++) if (ink.get(off + x)) has[x] = 1;
    }
    for (let x = 0; x < width; x++) {
      if (has[x]) {
        if (firstCol < 0) firstCol = x;
        lastCol = x;
      }
    }
  }
  if (firstCol < 0) return null;
  const c0 = firstCol;
  const c1 = lastCol + 1;
  const th = f32(bottom - top);
  const grow = toUsize(fmax(roundF(f32(GROW * th)), 1.0));
  let left = c0;
  let right = c1;
  const need = fmax(f32(MIN_INK_RATIO * (right - left)), 1.0);
  let t = top;
  let b = bottom;
  const minT = Math.max(up, satSub(top, grow));
  const maxB = Math.min(down, bottom + grow);

  while (t > minT) {
    let cnt = 0;
    const off = (t - 1) * width;
    for (let x = left; x < right; x++) if (soft.get(off + x)) cnt++;
    if (!(f32(cnt) >= need)) break;
    t--;
  }
  while (b < maxB) {
    let cnt = 0;
    const off = b * width;
    for (let x = left; x < right; x++) if (soft.get(off + x)) cnt++;
    if (!(f32(cnt) >= need)) break;
    b++;
  }
  const minL = satSub(c0, grow);
  const maxR = Math.min(width, c1 + grow);
  while (left > minL) {
    let any = false;
    for (let y = t; y < b; y++) if (soft.get(y * width + (left - 1))) { any = true; break; }
    if (!any) break;
    left--;
  }
  while (right < maxR) {
    let any = false;
    for (let y = t; y < b; y++) if (soft.get(y * width + right)) { any = true; break; }
    if (!any) break;
    right++;
  }

  const thFinal = f32(b - t);
  const pv = toIsize(fmax(roundF(f32(f32(0.2) * thFinal)), 2.0));
  const ph = toIsize(fmax(roundF(f32(f32(0.4) * thFinal)), 2.0));
  const y0Want = t - pv;
  const y1Want = b + pv;
  const x0Want = left - ph;
  const x1Want = right + ph;
  const y0 = Math.max(y0Want, up);
  const y1 = Math.min(y1Want, down);
  const x0 = Math.max(x0Want, 0);
  const x1 = Math.min(x1Want, width);

  const crop = cropGray(read, x0, y0, x1, y1);
  const padT = isFirst ? Math.max(y0 - y0Want, 0) : 0;
  const padB = isLast ? Math.max(y1Want - y1, 0) : 0;
  const padL = Math.max(x0 - x0Want, 0);
  const padR = Math.max(x1Want - x1, 0);
  return padToPaper(crop, padT, padB, padL, padR);
}

// ---- histograms, median, otsu ---------------------------------------------------------------
/** Returns a 256-entry count array (Rust [usize; 256]). */
export function grayHistogram(raw) {
  const hist = new Float64Array(256);
  for (let i = 0; i < raw.length; i++) hist[raw[i]]++;
  return hist;
}

/** Median of the 3x3 clamped-border window (value identical to select_nth_unstable(4)). */
export function median3x3Pixel(raw, w, h, x, y) {
  const ym1 = y > 0 ? y - 1 : 0;
  const yp1 = Math.min(y + 1, h - 1);
  const xm1 = x > 0 ? x - 1 : 0;
  const xp1 = Math.min(x + 1, w - 1);
  return median9(
    raw[ym1 * w + xm1], raw[ym1 * w + x], raw[ym1 * w + xp1],
    raw[y * w + xm1], raw[y * w + x], raw[y * w + xp1],
    raw[yp1 * w + xm1], raw[yp1 * w + x], raw[yp1 * w + xp1],
  );
}

/** Exact median of 9 values (19-exchange sorting network; the value is order independent). */
function median9(p0, p1, p2, p3, p4, p5, p6, p7, p8) {
  let t;
  if (p1 > p2) { t = p1; p1 = p2; p2 = t; }
  if (p4 > p5) { t = p4; p4 = p5; p5 = t; }
  if (p7 > p8) { t = p7; p7 = p8; p8 = t; }
  if (p0 > p1) { t = p0; p0 = p1; p1 = t; }
  if (p3 > p4) { t = p3; p3 = p4; p4 = t; }
  if (p6 > p7) { t = p6; p6 = p7; p7 = t; }
  if (p1 > p2) { t = p1; p1 = p2; p2 = t; }
  if (p4 > p5) { t = p4; p4 = p5; p5 = t; }
  if (p7 > p8) { t = p7; p7 = p8; p8 = t; }
  if (p0 > p3) { t = p0; p0 = p3; p3 = t; }
  if (p5 > p8) { t = p5; p5 = p8; p8 = t; }
  if (p4 > p7) { t = p4; p4 = p7; p7 = t; }
  if (p3 > p6) { t = p3; p3 = p6; p6 = t; }
  if (p1 > p4) { t = p1; p1 = p4; p4 = t; }
  if (p2 > p5) { t = p2; p2 = p5; p5 = t; }
  if (p4 > p7) { t = p4; p4 = p7; p7 = t; }
  if (p4 > p2) { t = p4; p4 = p2; p2 = t; }
  if (p6 > p4) { t = p6; p6 = p4; p4 = t; }
  if (p4 > p2) { t = p4; p4 = p2; p2 = t; }
  return p4;
}

export function median3x3Histogram(src) {
  const w = src.w, h = src.h;
  const raw = src.data;
  const hist = new Float64Array(256);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) hist[median3x3Pixel(raw, w, h, x, y)]++;
  }
  return hist;
}

export function median3x3Mask(src, threshold) {
  const w = src.w, h = src.h;
  const raw = src.data;
  const mask = new BitMask(w * h);
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      if (median3x3Pixel(raw, w, h, x, y) <= threshold) mask.set(rowOff + x);
    }
  }
  return mask;
}

export function thresholdMask(raw, threshold) {
  const mask = new BitMask(raw.length);
  for (let idx = 0; idx < raw.length; idx++) if (raw[idx] <= threshold) mask.set(idx);
  return mask;
}

export function otsuFromHist(hist, len) {
  const total = len;
  let sumAll = 0.0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let bgWeight = 0.0;
  let sumBg = 0.0;
  let bestVar = -1.0;
  let bestT = 0;
  for (let t = 0; t < 256; t++) {
    const count = hist[t];
    bgWeight += count;
    if (bgWeight === 0.0) continue;
    const fgWeight = total - bgWeight;
    if (fgWeight === 0.0) break;
    sumBg += t * count;
    const bgMean = sumBg / bgWeight;
    const fgMean = (sumAll - sumBg) / fgWeight;
    const diff = bgMean - fgMean;
    const v = bgWeight * fgWeight * diff * diff;
    if (v > bestVar) {
      bestVar = v;
      bestT = t;
    }
  }
  return bestT;
}

/**
 * Connected-component flood fill over `strongRaw[i] <= threshold` seeded from `seeds`
 * (8-connected), bit-packed output mask.
 */
export function joinedComponentsThreshold(strongRaw, threshold, seeds, w, h) {
  const len = w * h;
  const out = seeds.clone();
  let stack = new Uint32Array(1024);
  let sp = 0;
  for (let start = 0; start < len; start++) {
    if (!seeds.get(start) || strongRaw[start] > threshold) continue;
    if (sp === stack.length) { const n = new Uint32Array(sp * 2); n.set(stack); stack = n; }
    stack[sp++] = start;
    while (sp > 0) {
      const idx = stack[--sp];
      const y = (idx / w) | 0;
      const x = idx - y * w;
      const yLo = y > 0 ? y - 1 : 0;
      const yHi = Math.min(y + 1, h - 1);
      const xLo = x > 0 ? x - 1 : 0;
      const xHi = Math.min(x + 1, w - 1);
      for (let ny = yLo; ny <= yHi; ny++) {
        const rowOff = ny * w;
        for (let nx = xLo; nx <= xHi; nx++) {
          const nidx = rowOff + nx;
          if (!out.get(nidx) && strongRaw[nidx] <= threshold) {
            out.set(nidx);
            if (sp === stack.length) { const n = new Uint32Array(sp * 2); n.set(stack); stack = n; }
            stack[sp++] = nidx;
          }
        }
      }
    }
  }
  const outSum = out.countOnes();
  const seedSum = Math.max(seeds.countOnes(), 1);
  if (f32(f32(outSum) / f32(Math.max(len, 1))) > f32(0.3) && outSum > 3 * seedSum) {
    return seeds.clone();
  }
  return out;
}

// ---- bands ----------------------------------------------------------------------------------
const cmpTuple = (p, q) => (p[0] - q[0]) || (p[1] - q[1]);

/** Returns an array of [top, bottom] pairs. */
export function textBands(ink, w, h) {
  const thresh = fmax(f32(MIN_INK_RATIO * w), 1.0);
  const runs = [];
  let start = -1;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let count = 0;
    for (let x = 0; x < w; x++) if (ink.get(rowOff + x)) count++;
    if (f32(count) > thresh) {
      if (start < 0) start = y;
    } else if (start >= 0) {
      runs.push([start, y]);
      start = -1;
    }
  }
  if (start >= 0) runs.push([start, h]);
  if (runs.length === 0) return [];
  let tallest = 1;
  for (const r of runs) tallest = Math.max(tallest === 1 && r === runs[0] ? 0 : tallest, r[1] - r[0]);
  tallest = f32(tallest);
  const gapLimit = fmax(f32(GAP * tallest), 1.0);
  const joined = [[runs[0][0], runs[0][1]]];
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i][0], b = runs[i][1];
    const last = joined[joined.length - 1];
    if (f32(satSub(a, last[1])) <= gapLimit) last[1] = b;
    else joined.push([a, b]);
  }
  let tallest2 = 0;
  for (const j of joined) tallest2 = Math.max(tallest2, j[1] - j[0]);
  tallest2 = f32(tallest2);
  const lim = f32(f32(0.4) * tallest2);
  const bands = joined.filter(([a, b]) => f32(b - a) >= lim).map(([a, b]) => [a, b]);
  const small = joined.filter(([a, b]) => f32(b - a) < lim);
  small.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0])); // stable, Reverse(len)
  const extra = [];
  for (const [a, b] of small) {
    let near = null;
    let bestKey = 0;
    for (const cand of bands) {
      const key = Math.max(a - cand[1], cand[0] - b);
      if (near === null || key < bestKey) { near = cand; bestKey = key; }
    }
    if (near !== null) {
      const dist = Math.max(a - near[1], near[0] - b);
      if (f32(dist) <= f32(f32(0.55) * f32(near[1] - near[0]))) {
        near[0] = Math.min(near[0], a);
        near[1] = Math.max(near[1], b);
      } else if (f32(b - a) >= f32(f32(0.25) * tallest2)) {
        extra.push([a, b]);
      }
    }
  }
  for (const e of extra) bands.push(e);
  bands.sort(cmpTuple);
  const lim75 = f32(f32(0.75) * tallest2);
  const full = bands.filter(([a, b]) => !((a === 0 || b === h) && f32(b - a) < lim75));
  return full.length === 0 ? bands : full;
}

/** Fraction of ink pixels (f32) covered by the union of the boxes. */
export function inkInBoxes(boxes, ink, w, h) {
  const total = ink.countOnes();
  if (total === 0 || boxes.length === 0) return 0.0;
  const rects = [];
  for (const bb of boxes) {
    const y0 = Math.min(toUsize(fmax(f32(bb.y0), 0.0)), h);
    const y1 = Math.min(toUsize(fmax(Math.ceil(f32(bb.y1)), 0.0)), h);
    const x0 = Math.min(toUsize(fmax(f32(bb.x0), 0.0)), w);
    const x1 = Math.min(toUsize(fmax(Math.ceil(f32(bb.x1)), 0.0)), w);
    if (y0 < y1 && x0 < x1) rects.push([x0, y0, x1, y1]);
  }
  if (rects.length === 0) return 0.0;
  let hit = 0;
  const spans = [];
  for (let y = 0; y < h; y++) {
    spans.length = 0;
    for (const r of rects) if (y >= r[1] && y < r[3]) spans.push([r[0], r[2]]);
    if (spans.length === 0) continue;
    spans.sort(cmpTuple);
    let curX0 = spans[0][0];
    let curX1 = spans[0][1];
    const rowOff = y * w;
    for (let i = 1; i < spans.length; i++) {
      const x0 = spans[i][0], x1 = spans[i][1];
      if (x0 <= curX1) {
        curX1 = Math.max(curX1, x1);
      } else {
        for (let x = curX0; x < curX1; x++) if (ink.get(rowOff + x)) hit++;
        curX0 = x0;
        curX1 = x1;
      }
    }
    for (let x = curX0; x < curX1; x++) if (ink.get(rowOff + x)) hit++;
  }
  return f32(f32(hit) / f32(total));
}

export function finderRows(boxes, ink, w, h) {
  const sorted = boxes.map((b) => ({ x0: f32(b.x0), y0: f32(b.y0), x1: f32(b.x1), y1: f32(b.y1) }));
  sorted.sort((a, b) => {
    const ha = bHeight(a), hb = bHeight(b);
    return hb < ha ? -1 : hb > ha ? 1 : 0; // total_cmp of b.height vs a.height
  });
  let rows = [];
  for (const b of sorted) {
    let merged = false;
    const bh = bHeight(b);
    for (const r of rows) {
      const ov = f32(fmin(r[1], b.y1) - fmax(r[0], b.y0));
      if (ov >= f32(f32(0.5) * fmin(f32(r[1] - r[0]), bh))) {
        r[0] = fmin(r[0], b.y0);
        r[1] = fmax(r[1], b.y1);
        merged = true;
        break;
      }
    }
    if (!merged) rows.push([b.y0, b.y1]);
  }
  if (rows.length === 0) return [];
  let tallest = 0.0;
  for (const r of rows) tallest = fmax(tallest, f32(r[1] - r[0]));
  const lim4 = f32(f32(0.4) * tallest);
  rows = rows.filter(([a, b]) => f32(b - a) >= lim4);
  rows.sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : 0));
  const hm1 = f32(h === 0 ? 18446744073709551615 : h - 1);
  const lim75 = f32(f32(0.75) * tallest);
  const filtered = rows.filter(([a, b]) => !((a <= 1.0 || b >= hm1) && f32(b - a) < lim75));
  if (filtered.length > 0) rows = filtered;
  const cuts = [0];
  for (let i = 0; i + 1 < rows.length; i++) {
    cuts.push(toUsize(fmax(roundF(midpointF(rows[i][1], rows[i + 1][0])), 0.0)));
  }
  cuts.push(h);

  const out = [];
  for (let idx = 0; idx < rows.length; idx++) {
    const ra = rows[idx][0], rb = rows[idx][1];
    const margin = f32(f32(0.2) * f32(rb - ra));
    const top = Math.min(Math.max(cuts[idx], toUsize(fmax(f32(ra - margin), 0.0))), h);
    const bottom = Math.min(Math.min(cuts[idx + 1], toUsize(fmax(Math.ceil(f32(rb + margin)), 0.0))), h);
    let first = -1;
    let last = 0;
    for (let y = top; y < bottom; y++) {
      const rowOff = y * w;
      let any = false;
      for (let x = 0; x < w; x++) if (ink.get(rowOff + x)) { any = true; break; }
      if (any) {
        if (first < 0) first = y;
        last = y;
      }
    }
    if (first >= 0) out.push([first, last + 1]);
  }
  return out;
}
