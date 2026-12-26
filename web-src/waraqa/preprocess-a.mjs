// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Ports crates/waraqa/src/preprocess.rs lines 1-840 (constants .. resize_area_gray), non-test code,
// plus the #[cfg(test)] helpers normalize_contrast / normalize_pair / estimate_paper (used by the unit tests).
//
// Gray image = { w, h, data: Uint8Array } (== Rust GrayImage). Rust f32 arithmetic is reproduced with Math.fround.
// OWNERSHIP: the `*Owned` functions and the `*InPlace` functions take ownership of / mutate `base.data`
// exactly like their Rust `mut base: GrayImage` counterparts. Clone first (`cloneGray`) if you still need the input.

import { resize, roundHalfAway } from './imageops.mjs';

const f = Math.fround;

export const MIN_LINE_WIDTH = 8;
export const MAX_IMAGE_SIDE = 65536;
export const MAX_IMAGE_PIXELS = 64000000;
export const MAX_PADDED_CROP_PIXELS = 4000000;
export const MAX_RESIZE_TMP_PIXELS = 4000000;

const LOW_CONTRAST = 25.0;
const UNEVEN = 40.0;
export const INK_LEVEL = 0.5;
export const GROW = f(0.35);
export const GAP = f(0.18);
const FAINT = 100.0;
export const FINDER_INK = f(0.6);
export const MIN_INK_RATIO = f(0.003);

export const MAX_EXACT_ELLIPSE_RADIUS = 64;

/** Rust `Error::InvalidInput(msg)` analogue. */
export class WaraqaInvalidInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WaraqaInvalidInputError';
    this.kind = 'InvalidInput';
  }
}

export function cloneGray(g) {
  return { w: g.w, h: g.h, data: g.data.slice() };
}

export function grayNew(w, h) {
  return { w, h, data: new Uint8Array(w * h) };
}

export function grayFromPixel(w, h, v) {
  const data = new Uint8Array(w * h);
  data.fill(v);
  return { w, h, data };
}

/** Rust `value as u8` for an f32-valued number (saturating, NaN -> 0). */
function satU8(x) {
  if (!(x > 0)) return 0; // NaN, negatives, zero
  if (x >= 255) return 255;
  return Math.trunc(x);
}

/** Rust `x.round().clamp(0.0, 255.0) as u8`. */
function roundClampU8(x) {
  if (x !== x) return 0;
  const r = roundHalfAway(x);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

export function validateImageDimensions(width, height) {
  const w = width;
  const h = height;
  if (w > MAX_IMAGE_SIDE || h > MAX_IMAGE_SIDE) {
    throw new WaraqaInvalidInputError(
      `image dimensions ${width}x${height} exceed maximum supported side length ${MAX_IMAGE_SIDE}`,
    );
  }
  const pixels = w * h; // both <= 65536 here, product < 2^53: no overflow possible in JS
  if (pixels > MAX_IMAGE_PIXELS) {
    throw new WaraqaInvalidInputError(
      `image pixel count ${pixels} (${width}x${height}) exceeds maximum ${MAX_IMAGE_PIXELS}`,
    );
  }
}

const C_R = f(0.299);
const C_G = f(0.587);
const C_B = f(0.114);

export function bt601Luma(red, green, blue) {
  return roundClampU8(f(f(f(C_R * red) + f(C_G * green)) + f(C_B * blue)));
}

export function u16ToU8(sample) {
  return Math.floor((sample + 128) / 257);
}

export function f32ToU8(sample) {
  // NaN and >= 1.0 map to 1.0, < 0.0 maps to 0.0; scale to [0,255] with `.round()`.
  const clamped = sample < 1.0 ? (sample > 0.0 ? sample : 0.0) : 1.0;
  return satU8(roundHalfAway(f(clamped * 255.0)));
}

export function compositeAlphaU8(channel, alpha) {
  const a = f(alpha / 255.0);
  return f(f(channel * a) + f(255.0 * f(1.0 - a)));
}

export function rgbaU8ToGray(r, g, b, a) {
  return bt601Luma(compositeAlphaU8(r, a), compositeAlphaU8(g, a), compositeAlphaU8(b, a));
}

/**
 * Convert to the 8-bit gray used by Waraqa (Rust `to_gray`).
 * Accepted inputs:
 *  - gray image `{ w, h, data: Uint8Array }` (Luma8; data longer than w*h is trimmed, result is a copy);
 *  - browser/Node `ImageData`-like `{ width, height, data: Uint8ClampedArray|Uint8Array }` with RGBA8 pixels
 *    (the Rust `Rgba8` branch: alpha composited onto white, then BT.601);
 *  - any `{ width|w, height|h, data, format }` with format one of
 *    'luma8','lumaa8','rgb8','rgba8','luma16','lumaa16','rgb16','rgba16' (Uint16Array data for 16-bit),
 *    'rgb32f','rgba32f' (Float32Array data).
 */
export function toGray(image) {
  const fmt = image.format;
  if (fmt === undefined && image.w !== undefined && image.h !== undefined && image.width === undefined) {
    const expected = image.w * image.h;
    return { w: image.w, h: image.h, data: image.data.slice(0, expected) };
  }
  const width = image.width !== undefined ? image.width : image.w;
  const height = image.height !== undefined ? image.height : image.h;
  const d = image.data;
  const n = width * height;
  const out = new Uint8Array(n);
  switch (fmt === undefined ? 'rgba8' : fmt) {
    case 'luma8':
      for (let i = 0; i < n; i++) out[i] = d[i];
      break;
    case 'luma16':
      for (let i = 0; i < n; i++) out[i] = u16ToU8(d[i]);
      break;
    case 'lumaa8':
      for (let i = 0; i < n; i++) out[i] = roundClampU8(compositeAlphaU8(d[2 * i], d[2 * i + 1]));
      break;
    case 'lumaa16':
      for (let i = 0; i < n; i++) {
        out[i] = roundClampU8(compositeAlphaU8(u16ToU8(d[2 * i]), u16ToU8(d[2 * i + 1])));
      }
      break;
    case 'rgb8':
      for (let i = 0; i < n; i++) out[i] = bt601Luma(d[3 * i], d[3 * i + 1], d[3 * i + 2]);
      break;
    case 'rgba8':
      for (let i = 0; i < n; i++) {
        out[i] = rgbaU8ToGray(d[4 * i], d[4 * i + 1], d[4 * i + 2], d[4 * i + 3]);
      }
      break;
    case 'rgb16':
      for (let i = 0; i < n; i++) {
        out[i] = bt601Luma(u16ToU8(d[3 * i]), u16ToU8(d[3 * i + 1]), u16ToU8(d[3 * i + 2]));
      }
      break;
    case 'rgba16':
      for (let i = 0; i < n; i++) {
        out[i] = rgbaU8ToGray(
          u16ToU8(d[4 * i]), u16ToU8(d[4 * i + 1]), u16ToU8(d[4 * i + 2]), u16ToU8(d[4 * i + 3]));
      }
      break;
    case 'rgb32f':
      for (let i = 0; i < n; i++) {
        out[i] = bt601Luma(f32ToU8(d[3 * i]), f32ToU8(d[3 * i + 1]), f32ToU8(d[3 * i + 2]));
      }
      break;
    case 'rgba32f':
      for (let i = 0; i < n; i++) {
        out[i] = rgbaU8ToGray(
          f32ToU8(d[4 * i]), f32ToU8(d[4 * i + 1]), f32ToU8(d[4 * i + 2]), f32ToU8(d[4 * i + 3]));
      }
      break;
    default:
      throw new Error(`toGray: unsupported format ${fmt}`);
  }
  return { w: width, h: height, data: out };
}

/** Rust `into_grayscale` for an already-gray image (no copy when the buffer is exact-sized). */
export function intoGrayscale(image) {
  if (image.format === undefined && image.w !== undefined && image.width === undefined) {
    const expected = image.w * image.h;
    if (image.data.length === expected) return image;
    return { w: image.w, h: image.h, data: image.data.slice(0, expected) };
  }
  return toGray(image);
}

/** Rust `to_gray_cow`: borrow (return same object) for exact-sized gray, else convert. */
export function toGrayCow(image) {
  if (image.format === undefined && image.w !== undefined && image.width === undefined &&
      image.data.length === image.w * image.h) {
    return image;
  }
  return toGray(image);
}

// ---- percentiles ----

export function percentileFromHist(hist, len, pct) {
  if (len === 0) return 0.0;
  const pos = f(f(pct / 100.0) * f(len - 1));
  const loIdx = Math.floor(pos);
  const hiIdx = Math.ceil(pos);
  const frac = f(pos - f(loIdx));
  const loVal = histNth(hist, loIdx);
  const hiVal = histNth(hist, hiIdx);
  return f(f(loVal * f(1.0 - frac)) + f(hiVal * frac));
}

export function percentileU8(pixels, pct) {
  if (pixels.length === 0) return 0.0;
  const hist = new Float64Array(256);
  for (let i = 0; i < pixels.length; i++) hist[pixels[i]]++;
  return percentileFromHist(hist, pixels.length, pct);
}

function histNth(hist, target) {
  for (let v = 0; v < 256; v++) {
    const count = hist[v];
    if (target < count) return v;
    target -= count;
  }
  return 255;
}

// ---- normalisation ----

export function normalizeContrast(gray) {
  return normalizeContrastOwned(cloneGray(gray));
}

export function normalizeContrastOwned(base) {
  const { w, h } = base;
  if (Math.min(w, h) < 4) return base;
  invertIfDarkInPlace(base);
  if (Math.min(w, h) >= 8) {
    const paper = estimatePaperCompact(base);
    const [pLo, pHi] = paperPercentiles595(paper);
    if (f(pHi - pLo) > UNEVEN) flattenInPlacePaper(base, paper);
  }
  stretchGentle(base);
  return base;
}

/** Returns `[strong, gentle]` normalized grayscale images while computing illumination once. */
export function normalizePairOwned(base) {
  const { w, h } = base;
  if (Math.min(w, h) < 4) {
    const copy = cloneGray(base);
    return [base, copy];
  }
  invertIfDarkInPlace(base);

  let strong;
  let gentle;
  if (Math.min(w, h) >= 8) {
    const paper = estimatePaperCompact(base);
    const [pLo, pHi] = paperPercentiles595(paper);
    if (f(pHi - pLo) > UNEVEN) {
      flattenInPlacePaper(base, paper);
      gentle = cloneGray(base);
      strong = base;
    } else {
      const flattened = cloneGray(base);
      flattenInPlacePaper(flattened, paper);
      strong = flattened;
      gentle = base;
    }
  } else {
    const copy = cloneGray(base);
    strong = copy;
    gentle = base;
  }

  const sLo = percentileU8(strong.data, 1.0);
  const sHi = percentileU8(strong.data, 99.0);
  stretchInPlace(strong, sLo, sHi);
  stretchGentle(gentle);
  return [strong, gentle];
}

export function normalizePair(gray) {
  return normalizePairOwned(cloneGray(gray));
}

function invertIfDarkInPlace(base) {
  if (isDark(base)) {
    const d = base.data;
    for (let i = 0; i < d.length; i++) d[i] = 255 - d[i];
  }
}

function flattenInPlacePaper(img, paper) {
  const d = img.data;
  if (paper.kind === 'full') {
    const bgd = paper.img.data;
    for (let i = 0; i < d.length; i++) {
      const bg = bgd[i];
      const denom = bg > 1 ? bg : 1;
      d[i] = satU8(clamp255(f(f(d[i] / denom) * 255.0)));
    }
  } else {
    const { small, width, height } = paper;
    const xMap = buildBilinearXMap(small.w, width);
    const rowBg = new Uint8Array(width);
    for (let y = 0; y < height; y++) {
      sampleBilinearRow(small, height, y, xMap, rowBg);
      const o = y * width;
      for (let x = 0; x < width; x++) {
        const bg = rowBg[x];
        const denom = bg > 1 ? bg : 1;
        d[o + x] = satU8(clamp255(f(f(d[o + x] / denom) * 255.0)));
      }
    }
  }
}

function clamp255(x) {
  return x < 0 ? 0 : x > 255 ? 255 : x;
}

function stretchGentle(gray) {
  const lo = percentileU8(gray.data, 1.0);
  const hi = percentileU8(gray.data, 99.0);
  if (f(hi - lo) < FAINT) stretchInPlace(gray, lo, hi);
}

function isDark(gray) {
  const d = gray.data;
  const lo = percentileU8(d, 1.0);
  const hi = percentileU8(d, 99.0);
  if (f(hi - lo) < LOW_CONTRAST) return false;
  const mid = f(f(lo + hi) / 2.0);
  let bright = 0;
  for (let i = 0; i < d.length; i++) if (d[i] > mid) bright++;
  return f(f(bright) / f(Math.max(d.length, 1))) < 0.5;
}

function stretchInPlace(gray, lo, hi) {
  if (f(hi - lo) < LOW_CONTRAST) return;
  const scale = f(255.0 / f(hi - lo));
  const d = gray.data;
  for (let i = 0; i < d.length; i++) {
    d[i] = satU8(clamp255(f(f(d[i] - lo) * scale)));
  }
}

// ---- morphology ----

export const MorphOp = Object.freeze({ Dilate: 0, Erode: 1 });

export function morphCombine(op, a, b) {
  return op === MorphOp.Dilate ? (a > b ? a : b) : a < b ? a : b;
}

export function morphIdentity(op) {
  return op === MorphOp.Dilate ? 0 : 255;
}

export function buildBilinearXMap(srcW, dstW) {
  const maxX = f(Math.max(srcW - 1, 0));
  const scale = f(f(srcW) / f(Math.max(dstW, 1)));
  const x0s = new Int32Array(dstW);
  const x1s = new Int32Array(dstW);
  const wxs = new Float32Array(dstW);
  for (let dx = 0; dx < dstW; dx++) {
    let fx = f(f(f(f(dx) + 0.5) * scale) - 0.5);
    fx = fx < 0 ? 0 : fx > maxX ? maxX : fx;
    const x0 = Math.floor(fx);
    x0s[dx] = x0;
    x1s[dx] = Math.min(x0 + 1, Math.max(srcW - 1, 0));
    wxs[dx] = f(fx - f(x0));
  }
  return { x0s, x1s, wxs };
}

export function sampleBilinearRow(small, dstH, y, xMap, out) {
  const sw = small.w;
  const sh = small.h;
  const raw = small.data;
  let fy = f(f(f(f(f(y) + 0.5) * f(sh)) / f(Math.max(dstH, 1))) - 0.5);
  const maxY = f(Math.max(sh - 1, 0));
  fy = fy < 0 ? 0 : fy > maxY ? maxY : fy;
  const y0 = Math.floor(fy);
  const y1 = Math.min(y0 + 1, Math.max(sh - 1, 0));
  const wy = f(fy - f(y0));
  const rowW0 = f(1.0 - wy);
  const r0 = y0 * sw;
  const r1 = y1 * sw;
  const { x0s, x1s, wxs } = xMap;
  const n = Math.min(out.length, x0s.length);
  for (let i = 0; i < n; i++) {
    const x0 = x0s[i];
    const x1 = x1s[i];
    const wx = wxs[i];
    const colW0 = f(1.0 - wx);
    const top = f(f(colW0 * raw[r0 + x0]) + f(wx * raw[r0 + x1]));
    const bot = f(f(colW0 * raw[r1 + x0]) + f(wx * raw[r1 + x1]));
    out[i] = roundClampU8(f(f(rowW0 * top) + f(wy * bot)));
  }
}

export const PaperEstimate = Object.freeze({
  full: (img) => ({ kind: 'full', img }),
  downsampled: (small, width, height) => ({ kind: 'down', small, width, height }),
});

export function paperPercentiles595(paper) {
  if (paper.kind === 'full') {
    return [percentileU8(paper.img.data, 5.0), percentileU8(paper.img.data, 95.0)];
  }
  const { small, width, height } = paper;
  const xMap = buildBilinearXMap(small.w, width);
  const rowBuf = new Uint8Array(width);
  const hist = new Float64Array(256);
  for (let y = 0; y < height; y++) {
    sampleBilinearRow(small, height, y, xMap, rowBuf);
    for (let i = 0; i < width; i++) hist[rowBuf[i]]++;
  }
  const total = width * height;
  return [percentileFromHist(hist, total, 5.0), percentileFromHist(hist, total, 95.0)];
}

export function paperMaterialize(paper) {
  if (paper.kind === 'full') return cloneGray(paper.img);
  const { small, width, height } = paper;
  const xMap = buildBilinearXMap(small.w, width);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    sampleBilinearRow(small, height, y, xMap, out.subarray(y * width, (y + 1) * width));
  }
  return { w: width, h: height, data: out };
}

export function estimatePaperCompact(gray) {
  const w = gray.w;
  const h = gray.h;
  const k = Math.max((Math.floor(Math.min(w, h) / 3) | 1), 3);
  const radius = Math.floor(k / 2);
  if (radius <= MAX_EXACT_ELLIPSE_RADIUS) {
    const dilated = morphEllipse(gray, radius, MorphOp.Dilate);
    const closed = morphEllipse(dilated, radius, MorphOp.Erode);
    return PaperEstimate.full(boxBlur(closed, radius));
  }
  // Very large pages: estimate the paper at reduced resolution, stream bilinear rows when flattening.
  const divisor = Math.ceil(radius / MAX_EXACT_ELLIPSE_RADIUS);
  const sw = Math.max(Math.floor(w / divisor), 8);
  const sh = Math.max(Math.floor(h / divisor), 8);
  const small = resizeAreaGray(gray, sw, sh);
  const sk = Math.max((Math.floor(Math.min(sw, sh) / 3) | 1), 3);
  const sr = Math.floor(sk / 2);
  const dilated = morphEllipse(small, sr, MorphOp.Dilate);
  const closed = morphEllipse(dilated, sr, MorphOp.Erode);
  const blurred = boxBlur(closed, sr);
  return PaperEstimate.downsampled(blurred, w, h);
}

export function estimatePaper(gray) {
  return paperMaterialize(estimatePaperCompact(gray));
}

function roundTiesEven(x) {
  const fl = Math.floor(x);
  const diff = x - fl;
  if (diff < 0.5) return fl;
  if (diff > 0.5) return fl + 1;
  return fl % 2 === 0 ? fl : fl + 1;
}

/** Half-widths for each |dy| in 0..=radius (cv2 MORPH_ELLIPSE), f64 like Rust. */
export function ellipseHalfWidths(radius) {
  const rf = radius;
  const r2 = rf * rf;
  const invR2 = radius > 0 ? 1.0 / r2 : 0.0;
  const out = new Array(radius + 1);
  for (let absDy = 0; absDy <= radius; absDy++) {
    const dy = absDy;
    out[absDy] = roundTiesEven(rf * Math.sqrt(Math.max(r2 - dy * dy, 0.0) * invR2));
  }
  return out;
}

function foldRow(dst, dOff, src, op) {
  const n = src.length;
  if (op === MorphOp.Dilate) {
    for (let i = 0; i < n; i++) {
      const s = src[i];
      if (s > dst[dOff + i]) dst[dOff + i] = s;
    }
  } else {
    for (let i = 0; i < n; i++) {
      const s = src[i];
      if (s < dst[dOff + i]) dst[dOff + i] = s;
    }
  }
}

function ilog2(x) {
  return 31 - Math.clz32(x);
}

/** Exact 2D dilation/erosion with an OpenCV MORPH_ELLIPSE kernel (per-row sparse table). */
export function morphEllipse(src, radius, op) {
  const w = src.w;
  const h = src.h;
  if (w === 0 || h === 0 || radius === 0) return cloneGray(src);
  const halfWidths = ellipseHalfWidths(radius);
  const maxWin = Math.max(Math.min(w, 2 * radius + 1), 1);
  const levels = 32 - Math.clz32(maxWin);
  const dilate = op === MorphOp.Dilate;

  const raw = src.data;
  const st = new Uint8Array(levels * w);
  const hval = new Uint8Array(w);
  const dst = new Uint8Array(w * h);
  dst.fill(morphIdentity(op));

  for (let sy = 0; sy < h; sy++) {
    st.set(raw.subarray(sy * w, (sy + 1) * w), 0);
    for (let lvl = 1; lvl < levels; lvl++) {
      const step = 1 << (lvl - 1);
      const span = step << 1;
      const prevOff = (lvl - 1) * w;
      const currOff = lvl * w;
      const limit = w + 1 - span;
      for (let x = 0; x < limit; x++) {
        const a = st[prevOff + x];
        const b = st[prevOff + x + step];
        st[currOff + x] = dilate ? (a > b ? a : b) : a < b ? a : b;
      }
    }

    for (let absDy = 0; absDy < halfWidths.length; absDy++) {
      const dx = halfWidths[absDy];
      const hasUp = sy >= absDy;
      const hasDown = absDy > 0 && sy + absDy < h;
      if (!hasUp && !hasDown) continue;
      let horiz;
      if (dx === 0) {
        horiz = st.subarray(0, w);
      } else {
        const leftEnd = Math.min(dx, w);
        const rightStart = Math.max(w > dx ? w - dx : 0, leftEnd);
        for (let x = 0; x < leftEnd; x++) {
          const x1 = Math.min(x + dx, w - 1);
          const win = x1 + 1;
          const lvl = ilog2(win);
          const shift = win - (1 << lvl);
          const base = lvl * w;
          hval[x] = morphCombine(op, st[base], st[base + shift]);
        }
        if (leftEnd < rightStart) {
          const win = 2 * dx + 1;
          const lvl = ilog2(win);
          const shift = win - (1 << lvl);
          const rowOff = lvl * w;
          for (let i = 0; i < rightStart - leftEnd; i++) {
            hval[leftEnd + i] = morphCombine(op, st[rowOff + i], st[rowOff + shift + i]);
          }
        }
        for (let x = rightStart; x < w; x++) {
          const x0 = x - dx;
          const win = w - x0;
          const lvl = ilog2(win);
          const shift = win - (1 << lvl);
          const base = lvl * w;
          hval[x] = morphCombine(op, st[base + x0], st[base + x0 + shift]);
        }
        horiz = hval;
      }
      if (hasUp) foldRow(dst, (sy - absDy) * w, horiz, op);
      if (hasDown) foldRow(dst, (sy + absDy) * w, horiz, op);
    }
  }
  return { w, h, data: dst };
}

export function boxBlur(src, radius) {
  const w = src.w;
  const h = src.h;
  const k = 2 * radius + 1;
  const raw = src.data;
  const tmp = new Float64Array(w * h); // u32 sums in Rust; doubles hold them exactly (also for huge radii)

  for (let y = 0; y < h; y++) {
    const ro = y * w;
    let sum = raw[ro] * (radius + 1);
    for (let dx = 1; dx <= radius; dx++) sum += raw[ro + Math.min(dx, w - 1)];
    tmp[ro] = sum;
    for (let x = 1; x < w; x++) {
      const addX = Math.min(x + radius, w - 1);
      const subX = x > radius + 1 ? x - (radius + 1) : 0;
      sum = sum + raw[ro + addX] - raw[ro + subX];
      tmp[ro + x] = sum;
    }
  }

  const area = k * k; // <= (2*65536+1)^2 < 2^53
  const half = Math.floor(area / 2);
  const dst = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let sum = tmp[x] * (radius + 1);
    for (let dy = 1; dy <= radius; dy++) sum += tmp[Math.min(dy, h - 1) * w + x];
    let v = Math.floor((sum + half) / area);
    dst[x] = v > 255 ? 255 : v;
    for (let y = 1; y < h; y++) {
      const addY = Math.min(y + radius, h - 1);
      const subY = y > radius + 1 ? y - (radius + 1) : 0;
      sum = sum + tmp[addY * w + x] - tmp[subY * w + x];
      v = Math.floor((sum + half) / area);
      dst[y * w + x] = v > 255 ? 255 : v;
    }
  }
  return { w, h, data: dst };
}

/**
 * Resize without letting imageops.resize allocate an unbounded `srcW * dstH` staging buffer.
 * `filter` is 'Triangle' | 'CatmullRom' (the FilterType values waraqa uses).
 */
export function resizeGrayBounded(src, dstW, dstH, filter) {
  const srcW = src.w;
  const srcH = src.h;
  if (srcW === dstW && srcH === dstH) return cloneGray(src);
  if (srcW === 0 || srcH === 0 || dstW === 0 || dstH === 0) {
    if (dstW > 0xffffffff || dstH > 0xffffffff) return cloneGray(src);
    return grayFromPixel(dstW, dstH, 255);
  }
  if (srcW * dstH <= MAX_RESIZE_TMP_PIXELS && dstW <= 0xffffffff && dstH <= 0xffffffff) {
    return resize(src, dstW, dstH, filter);
  }
  if (dstW <= srcW && dstH <= srcH) return resizeAreaGray(src, dstW, dstH);
  if (dstW < srcW && dstW * srcH <= MAX_IMAGE_PIXELS) {
    const mid = resizeAreaGray(src, dstW, srcH);
    if (dstW * dstH <= MAX_RESIZE_TMP_PIXELS && dstW <= 0xffffffff && dstH <= 0xffffffff) {
      return resize(mid, dstW, dstH, filter);
    }
    return resizeAreaGray(mid, dstW, dstH);
  }
  return resizeAreaGray(src, dstW, dstH);
}

/**
 * Scales a line crop to `lineHeight`, ink -> 1.0, paper -> 0.0. Returns `[width, Float32Array]`.
 * Area averaging when downscaling (h >= lineHeight), CatmullRom when upscaling.
 */
export function scaleToHeight(gray, lineHeight, maxWidth) {
  const w = gray.w;
  const h = gray.h;
  maxWidth = Math.max(maxWidth, MIN_LINE_WIDTH);
  if (w === 0 || h === 0 || lineHeight === 0) {
    return [MIN_LINE_WIDTH, new Float32Array(lineHeight * MIN_LINE_WIDTH)];
  }
  // f64 arithmetic, `.round()` half away from zero, `as usize` then clamp
  const rounded = roundHalfAway((w * lineHeight) / h);
  const newW = Math.min(Math.max(rounded, MIN_LINE_WIDTH), maxWidth);
  const resized = h < lineHeight
    ? resizeGrayBounded(gray, newW, lineHeight, 'CatmullRom')
    : resizeAreaGray(gray, newW, lineHeight);
  const rd = resized.data;
  const ink = new Float32Array(rd.length);
  for (let i = 0; i < rd.length; i++) ink[i] = f(1.0 - f(rd[i] / 255.0));
  return [newW, ink];
}

/** Exact area-averaged downsampler (cv2.INTER_AREA-like), f32 semantics identical to Rust. */
export function resizeAreaGray(src, dstW, dstH) {
  const srcW = src.w;
  const srcH = src.h;
  if (srcW === 0 || srcH === 0) return grayFromPixel(dstW, dstH, 255);
  if (srcW === dstW && srcH === dstH) return cloneGray(src);
  const raw = src.data;
  const scaleX = f(f(srcW) / f(dstW));
  const scaleY = f(f(srcH) / f(dstH));
  const out = new Uint8Array(dstW * dstH);

  // Per-column spans and x weights depend only on dx: hoist them (pure functions of dx, same values).
  const ixs0 = new Int32Array(dstW);
  const ixs1 = new Int32Array(dstW);
  const wxOff = new Int32Array(dstW + 1);
  const wxList = [];
  for (let dx = 0; dx < dstW; dx++) {
    const sx0 = f(f(dx) * scaleX);
    const sx1 = f(f(dx + 1) * scaleX);
    const ix0 = Math.min(Math.floor(sx0), srcW - 1);
    const ix1 = Math.max(Math.min(Math.ceil(sx1), srcW), ix0 + 1);
    ixs0[dx] = ix0;
    ixs1[dx] = ix1;
    wxOff[dx] = wxList.length;
    for (let ix = ix0; ix < ix1; ix++) {
      wxList.push(Math.max(f(f(Math.min(f(ix + 1), sx1)) - f(Math.max(f(ix), sx0))), 0.0));
    }
  }
  wxOff[dstW] = wxList.length;
  const wxs = Float32Array.from(wxList);

  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = f(f(dy) * scaleY);
    const sy1 = f(f(dy + 1) * scaleY);
    const iy0 = Math.min(Math.floor(sy0), srcH - 1);
    const iy1 = Math.max(Math.min(Math.ceil(sy1), srcH), iy0 + 1);
    for (let dx = 0; dx < dstW; dx++) {
      const ix0 = ixs0[dx];
      const ix1 = ixs1[dx];
      const wo = wxOff[dx];
      let acc = 0.0;
      let weight = 0.0;
      for (let iy = iy0; iy < iy1; iy++) {
        const wy = Math.max(f(f(Math.min(f(iy + 1), sy1)) - f(Math.max(f(iy), sy0))), 0.0);
        const ro = iy * srcW;
        for (let ix = ix0; ix < ix1; ix++) {
          const wxy = f(wy * wxs[wo + ix - ix0]);
          acc = f(acc + f(raw[ro + ix] * wxy));
          weight = f(weight + wxy);
        }
      }
      const val = weight > 0.0 ? f(acc / weight) : 255.0;
      out[dy * dstW + dx] = roundClampU8(val);
    }
  }
  return { w: dstW, h: dstH, data: out };
}
