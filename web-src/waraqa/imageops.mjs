// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Ports the parts of the `image` crate 0.25.10 that waraqa's preprocess.rs uses:
// imageops::resize (FilterType::Triangle / CatmullRom, Luma<u8>), rotate90, rotate270, rotate180_in_place.
// Source: image-0.25.10/src/imageops/{sample.rs,affine.rs}. Gray image = { w, h, data: Uint8Array }.

const f = Math.fround;

/** Rust `f32::round` (half away from zero) for an f32-valued JS number. */
export function roundHalfAway(x) {
  return x < 0 ? -Math.floor(-x + 0.5) : Math.floor(x + 0.5);
}

// ---- kernels (image::imageops::sample), every operation rounded to f32 ----

// bc_cubic_spline(x, b, c)
function bcCubicSpline(x, b, c) {
  const a = f(Math.abs(x));
  let k;
  if (a < 1.0) {
    const a2 = f(a * a);
    const a3 = f(a * a2); // powi(3) == a * (a * a)
    const c3 = f(f(12.0 - f(9.0 * b)) - f(6.0 * c));
    const c2 = f(f(-18.0 + f(12.0 * b)) + f(6.0 * c));
    const c0 = f(6.0 - f(2.0 * b));
    k = f(f(f(c3 * a3) + f(c2 * a2)) + c0);
  } else if (a < 2.0) {
    const a2 = f(a * a);
    const a3 = f(a * a2);
    const d3 = f(f(-b) - f(6.0 * c));
    const d2 = f(f(6.0 * b) + f(30.0 * c));
    const d1 = f(f(-12.0 * b) - f(48.0 * c));
    const d0 = f(f(8.0 * b) + f(24.0 * c));
    k = f(f(f(f(d3 * a3) + f(d2 * a2)) + f(d1 * a)) + d0);
  } else {
    k = 0.0;
  }
  return f(k / 6.0);
}

function catmullromKernel(x) {
  return bcCubicSpline(x, 0.0, 0.5);
}

function triangleKernel(x) {
  const a = Math.abs(x);
  return a < 1.0 ? f(1.0 - a) : 0.0;
}

function filterFor(name) {
  switch (name) {
    case 'Triangle':
      return { kernel: triangleKernel, support: 1.0 };
    case 'CatmullRom':
      return { kernel: catmullromKernel, support: 2.0 };
    default:
      // Nearest/Gaussian/Lanczos3 are not used by waraqa (they need libm sinf/expf bit-exactness).
      throw new Error(`imageops.resize: filter ${name} is not used by waraqa and is not ported`);
  }
}

// Builds, for each output index, the clamped [left, right) source span and the normalised f32 weights.
// Mirrors the weight loop shared by vertical_sample / horizontal_sample.
function buildWeights(srcLen, dstLen, filter) {
  const ratio = f(srcLen / dstLen);
  const sratio = ratio < 1.0 ? 1.0 : ratio;
  const srcSupport = f(filter.support * sratio);
  const lefts = new Int32Array(dstLen);
  const rights = new Int32Array(dstLen);
  const offs = new Int32Array(dstLen + 1);
  const all = [];
  for (let out = 0; out < dstLen; out++) {
    let input = f(f(out + 0.5) * ratio);
    let left = Math.floor(f(input - srcSupport));
    left = left < 0 ? 0 : left > srcLen - 1 ? srcLen - 1 : left;
    let right = Math.ceil(f(input + srcSupport));
    right = right < left + 1 ? left + 1 : right > srcLen ? srcLen : right;
    input = f(input - 0.5);
    const start = all.length;
    let sum = 0.0;
    for (let i = left; i < right; i++) {
      const w = filter.kernel(f(f(i - input) / sratio));
      all.push(w);
      sum = f(sum + w);
    }
    for (let i = start; i < all.length; i++) all[i] = f(all[i] / sum);
    lefts[out] = left;
    rights[out] = right;
    offs[out] = start;
  }
  offs[dstLen] = all.length;
  return { lefts, rights, offs, ws: Float32Array.from(all) };
}

/**
 * image::imageops::resize for a GrayImage. Vertical pass into an f32 staging buffer (no rounding),
 * then horizontal pass with FloatNearest rounding (`f32::round`, clamp 0..255).
 */
export function resize(gray, nw, nh, filterName) {
  const { w, h, data } = gray;
  if (w === 0 || h === 0) return { w: nw, h: nh, data: new Uint8Array(nw * nh) };
  if (nw === w && nh === h) return { w, h, data: data.slice(0, w * h) };
  if (nw === 0 || nh === 0) return { w: nw, h: nh, data: new Uint8Array(0) };
  const filter = filterFor(filterName);

  // vertical_sample: width stays w, height -> nh; tmp is f32 (channel 0 only is observable for Luma).
  const vy = buildWeights(h, nh, filter);
  const tmp = new Float32Array(w * nh);
  for (let oy = 0; oy < nh; oy++) {
    const left = vy.lefts[oy];
    const n = vy.rights[oy] - left;
    const o = vy.offs[oy];
    const row = oy * w;
    for (let x = 0; x < w; x++) {
      let t = 0.0;
      for (let i = 0; i < n; i++) {
        t = f(t + f(data[(left + i) * w + x] * vy.ws[o + i]));
      }
      tmp[row + x] = t;
    }
  }

  // horizontal_sample: height stays nh, width -> nw.
  const hx = buildWeights(w, nw, filter);
  const out = new Uint8Array(nw * nh);
  for (let ox = 0; ox < nw; ox++) {
    const left = hx.lefts[ox];
    const n = hx.rights[ox] - left;
    const o = hx.offs[ox];
    for (let y = 0; y < nh; y++) {
      let t = 0.0;
      const base = y * w + left;
      for (let i = 0; i < n; i++) {
        t = f(t + f(tmp[base + i] * hx.ws[o + i]));
      }
      // clamp (NaN stays NaN and would make `to_u8().unwrap()` panic in Rust)
      if (t !== t) throw new Error('imageops.resize: NaN sample (Rust would panic)');
      const c = t < 0 ? 0 : t > 255 ? 255 : t;
      out[y * nw + ox] = roundHalfAway(c);
    }
  }
  return { w: nw, h: nh, data: out };
}

/** imageops::rotate90 (clockwise): out(h0-y-1, x) = in(x, y); out is h x w. */
export function rotate90(gray) {
  const { w: w0, h: h0, data } = gray;
  const out = new Uint8Array(w0 * h0);
  for (let y = 0; y < h0; y++) {
    for (let x = 0; x < w0; x++) out[x * h0 + (h0 - y - 1)] = data[y * w0 + x];
  }
  return { w: h0, h: w0, data: out };
}

/** imageops::rotate270 (clockwise 270 == 90 CCW): out(y, w0-x-1) = in(x, y). */
export function rotate270(gray) {
  const { w: w0, h: h0, data } = gray;
  const out = new Uint8Array(w0 * h0);
  for (let y = 0; y < h0; y++) {
    for (let x = 0; x < w0; x++) out[(w0 - x - 1) * h0 + y] = data[y * w0 + x];
  }
  return { w: h0, h: w0, data: out };
}

/** imageops::rotate180_in_place (mutates and returns `gray`). */
export function rotate180InPlace(gray) {
  const { w, h, data } = gray;
  for (let y = 0; y < Math.floor(h / 2); y++) {
    for (let x = 0; x < w; x++) {
      const a = y * w + x;
      const b = (h - y - 1) * w + (w - x - 1);
      const p = data[a];
      data[a] = data[b];
      data[b] = p;
    }
  }
  if (h % 2 !== 0) {
    const middle = Math.floor(h / 2);
    for (let x = 0; x < Math.floor(w / 2); x++) {
      const a = middle * w + x;
      const b = middle * w + (w - x - 1);
      const p = data[a];
      data[a] = data[b];
      data[b] = p;
    }
  }
  return gray;
}
