// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Ports crates/waraqa/src/text_lines.rs (DBNet text-line detector, PP-OCRv5 mobile `lines.onnx`) 1:1.
// The only difference: the ONNX call is injected as `runDb(data, dims)` so the module has no runtime dependency.
// All f32 arithmetic of the Rust code is reproduced with Math.fround at every operation.

import { MAX_IMAGE_PIXELS, resizeGrayBounded, validateImageDimensions, WaraqaInvalidInputError } from './preprocess-a.mjs';
import { roundHalfAway } from './imageops.mjs';

const f = Math.fround;

const MEAN = [f(0.485), f(0.456), f(0.406)];
const STD = [f(0.229), f(0.224), f(0.225)];
const SMALL = 160;
const MAX_ZOOM = 4.0;
const MARGIN = 8;
const MAX_SMALL_ZOOM_PIXELS = 4000000;

const LONG_SIDE = 960;
const THRESHOLD = f(0.3);
const BOX_THRESHOLD = f(0.6);
const UNCLIP_RATIO = f(1.5);
const MAX_CANDIDATES = 1000;
const MIN_SIZE = f(3.0);
const EPS_1E6 = f(1e-6);
const EPS_1E3 = f(1e-3);

const clampF = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
// Rust `f32 as isize` (saturating, NaN -> 0) for the small ranges used here.
const asIsize = (x) => (x !== x ? 0 : Math.trunc(x));

/** f64::round_ties_even */
function roundTiesEven(x) {
  const r = Math.round(x);
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2);
  return r;
}

/**
 * Detect text lines on a gray page. `runDb(data: Float32Array, dims: [1,3,rh,rw])` must resolve to
 * `{ data: Float32Array, dims: [1,1,ph,pw] }` (first output of lines.onnx).
 * Returns Box2D-like `{x0,y0,x1,y1}` objects in the input image pixel space.
 */
export async function detectLines(gray, runDb) {
  validateImageDimensions(gray.w, gray.h);
  const width = gray.w;
  const height = gray.h;
  if (width < 2 || height < 2) return [];
  if (height >= SMALL) return detectSingle(gray, runDb);

  const [big, scaleX, scaleY] = prepareSmallImage(gray);
  const detected = await detectSingle(big, runDb);
  return unscaleSmallBoxes(detected, scaleX, scaleY, width, height);
}

async function detectSingle(gray, runDb) {
  const width = gray.w;
  const height = gray.h;
  const [rh, rw, data] = preprocessDb(gray);
  const out = await runDb(data, [1, 3, rh, rw]);
  if (!out || !out.dims) throw new Error('DBNet session returned no outputs');
  const shape = out.dims;
  if (shape.length !== 4 || shape[0] !== 1 || shape[1] !== 1 || shape[2] <= 0 || shape[3] <= 0) {
    throw new Error(`unexpected DBNet output shape: ${JSON.stringify(shape)}`);
  }
  const ph = shape[2];
  const pw = shape[3];
  if (ph * pw !== out.data.length) throw new Error('DBNet output tensor length mismatch');
  return boxesFromProbMap(out.data, pw, ph, width, height);
}

function prepareSmallImage(gray) {
  const padded = padReplicate(gray, MARGIN);
  const scale = clampF(f(SMALL / padded.h), 1.0, MAX_ZOOM);
  if (scale > 1.0) {
    const bw = Math.max(roundHalfAway(f(padded.w * scale)), 1);
    const bh = Math.max(roundHalfAway(f(padded.h * scale)), 1);
    const fits = bw * bh <= MAX_SMALL_ZOOM_PIXELS && padded.w * bh <= MAX_SMALL_ZOOM_PIXELS;
    if (!fits) return [padded, 1.0, 1.0];
    const sx = f(bw / padded.w);
    const sy = f(bh / padded.h);
    return [resizeGrayBounded(padded, bw, bh, 'CatmullRom'), sx, sy];
  }
  return [padded, 1.0, 1.0];
}

function unscaleSmallBoxes(detected, scaleX, scaleY, width, height) {
  const boxes = [];
  for (const b of detected) {
    const x0 = Math.max(f(f(b.x0 / scaleX) - MARGIN), 0.0);
    const y0 = Math.max(f(f(b.y0 / scaleY) - MARGIN), 0.0);
    const x1 = Math.min(f(f(b.x1 / scaleX) - MARGIN), width);
    const y1 = Math.min(f(f(b.y1 / scaleY) - MARGIN), height);
    if (f(x1 - x0) >= 2.0 && f(y1 - y0) >= 2.0) boxes.push({ x0, y0, x1, y1 });
  }
  return boxes;
}

export function padReplicate(src, margin) {
  const w = src.w;
  const h = src.h;
  const pad = margin * 2;
  const nw = w + pad;
  const nh = h + pad;
  const total = nw * nh;
  if (total > MAX_IMAGE_PIXELS) {
    throw new WaraqaInvalidInputError(`padded image size ${nw}x${nh} (${total} pixels) exceeds maximum ${MAX_IMAGE_PIXELS}`);
  }
  const raw = src.data;
  const out = new Uint8Array(total);
  for (let ny = 0; ny < nh; ny++) {
    const sy = Math.min(Math.max(ny - margin, 0), h - 1);
    for (let nx = 0; nx < nw; nx++) {
      const sx = Math.min(Math.max(nx - margin, 0), w - 1);
      out[ny * nw + nx] = raw[sy * w + sx];
    }
  }
  return { w: nw, h: nh, data: out };
}

export function dbTargetSize(w, h) {
  const maxSide = Math.max(w, h);
  const ratio = maxSide > LONG_SIDE ? LONG_SIDE / maxSide : 1.0;
  const rh = Math.max(roundTiesEven(Math.floor(h * ratio) / 32.0) * 32, 32);
  const rw = Math.max(roundTiesEven(Math.floor(w * ratio) / 32.0) * 32, 32);
  return [rh, rw];
}

/** returns [rh, rw, Float32Array(3*rh*rw)] (NCHW planes, ImageNet mean/std on the replicated gray channel) */
export function preprocessDb(gray) {
  const [rh, rw] = dbTargetSize(gray.w, gray.h);
  const resized = rh === gray.h && rw === gray.w ? gray : resizeGrayBounded(gray, rw, rh, 'Triangle');
  const plane = rh * rw;
  const out = new Float32Array(3 * plane);
  const raw = resized.data;
  for (let i = 0; i < plane; i++) {
    const v = f(raw[i] / 255.0);
    out[i] = f(f(v - MEAN[0]) / STD[0]);
    out[plane + i] = f(f(v - MEAN[1]) / STD[1]);
    out[2 * plane + i] = f(f(v - MEAN[2]) / STD[2]);
  }
  return [rh, rw, out];
}

// ---- oriented rectangles ----

const rectShortSide = (r) => Math.min(f(2.0 * r.halfU), f(2.0 * r.halfV));

function rectExpand(r, ratio) {
  const w = f(2.0 * r.halfU);
  const h = f(2.0 * r.halfV);
  const perimeter = f(2.0 * f(w + h));
  const dist = perimeter > EPS_1E6 ? f(f(f(w * h) * ratio) / perimeter) : 0.0;
  return { cx: r.cx, cy: r.cy, ux: r.ux, uy: r.uy, halfU: f(r.halfU + dist), halfV: f(r.halfV + dist) };
}

function rectCorners(r) {
  const u0 = f(r.ux * r.halfU);
  const u1 = f(r.uy * r.halfU);
  const v0 = f(f(-r.uy) * r.halfV);
  const v1 = f(r.ux * r.halfV);
  return [
    [f(f(r.cx - u0) - v0), f(f(r.cy - u1) - v1)],
    [f(f(r.cx + u0) - v0), f(f(r.cy + u1) - v1)],
    [f(f(r.cx + u0) + v0), f(f(r.cy + u1) + v1)],
    [f(f(r.cx - u0) + v0), f(f(r.cy - u1) + v1)],
  ];
}

function rectContains(r, x, y) {
  const dx = f(x - r.cx);
  const dy = f(y - r.cy);
  const projU = Math.abs(f(f(dx * r.ux) + f(dy * r.uy)));
  const projV = Math.abs(f(f(f(-dx) * r.uy) + f(dy * r.ux)));
  return projU <= f(r.halfU + EPS_1E3) && projV <= f(r.halfV + EPS_1E3);
}

function boxFromCorners(pts) {
  let [x0, y0] = pts[0];
  let x1 = x0;
  let y1 = y0;
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i];
    x0 = Math.min(x0, px);
    y0 = Math.min(y0, py);
    x1 = Math.max(x1, px);
    y1 = Math.max(y1, py);
  }
  return { x0, y0, x1, y1 };
}

/** Connected components (8-neighbour) of prob > THRESHOLD -> oriented rect -> unclip -> axis-aligned boxes. */
export function boxesFromProbMap(prob, pw, ph, origW, origH) {
  const visited = new Uint8Array(pw * ph);
  const qx = new Int32Array(pw * ph);
  const qy = new Int32Array(pw * ph);
  const sx = f(origW / pw);
  const sy = f(origH / ph);
  const out = [];
  let candidates = 0;

  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const start = y * pw + x;
      if (visited[start] || prob[start] <= THRESHOLD) continue;
      if (candidates >= MAX_CANDIDATES) return out;
      candidates++;

      visited[start] = 1;
      let head = 0;
      let tail = 0;
      qx[tail] = x;
      qy[tail] = y;
      tail++;
      const bx = [];
      const by = [];
      let count = 0;
      while (head < tail) {
        const cx = qx[head];
        const cy = qy[head];
        head++;
        count++;
        let isBorder = cx === 0 || cy === 0 || cx + 1 === pw || cy + 1 === ph;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= ph) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= pw) continue;
            const nidx = ny * pw + nx;
            if (prob[nidx] <= THRESHOLD) {
              isBorder = true;
            } else if (!visited[nidx]) {
              visited[nidx] = 1;
              qx[tail] = nx;
              qy[tail] = ny;
              tail++;
            }
          }
        }
        if (isBorder) {
          bx.push(cx);
          by.push(cy);
        }
      }
      if (count < 4 || bx.length < 3) continue;
      const rect = minAreaRect(bx, by);
      if (rectShortSide(rect) < MIN_SIZE) continue;
      if (rectMeanScore(prob, pw, ph, rect) < BOX_THRESHOLD) continue;
      const expanded = rectExpand(rect, UNCLIP_RATIO);
      if (rectShortSide(expanded) < f(MIN_SIZE + 2.0)) continue;
      const pts = rectCorners(expanded).map(([px, py]) => [
        clampF(roundHalfAway(f(px * sx)), 0.0, origW),
        clampF(roundHalfAway(f(py * sy)), 0.0, origH),
      ]);
      const boxed = boxFromCorners(pts);
      if (boxed.x1 > boxed.x0 && boxed.y1 > boxed.y0) out.push(boxed);
    }
  }
  return out;
}

function rectMeanScore(prob, pw, ph, rect) {
  const bounds = boxFromCorners(rectCorners(rect));
  const x0 = Math.min(Math.max(asIsize(Math.floor(bounds.x0)), 0), pw - 1);
  const x1 = Math.min(Math.max(asIsize(Math.ceil(bounds.x1)), 0), pw - 1);
  const y0 = Math.min(Math.max(asIsize(Math.floor(bounds.y0)), 0), ph - 1);
  const y1 = Math.min(Math.max(asIsize(Math.ceil(bounds.y1)), 0), ph - 1);
  let sum = 0.0;
  let n = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (rectContains(rect, x, y)) {
        sum = f(sum + prob[y * pw + x]);
        n++;
      }
    }
  }
  return n > 0 ? f(sum / n) : 0.0;
}

// f32::midpoint is computed in f64 and rounded once.
const midpoint = (a, b) => f((a + b) / 2.0);

function minAreaRect(xs, ys) {
  const hull = convexHull(xs, ys);
  if (hull.length <= 2) {
    let x0 = xs[0], y0 = ys[0], x1 = xs[0], y1 = ys[0];
    for (let i = 1; i < xs.length; i++) {
      x0 = Math.min(x0, xs[i]); y0 = Math.min(y0, ys[i]);
      x1 = Math.max(x1, xs[i]); y1 = Math.max(y1, ys[i]);
    }
    const bw = Math.max(f(x1 - x0), 0.0);
    const bh = Math.max(f(y1 - y0), 0.0);
    return { cx: midpoint(x0, x1), cy: midpoint(y0, y1), ux: 1.0, uy: 0.0, halfU: f(0.5 * bw), halfV: f(0.5 * bh) };
  }
  let bestArea = Infinity;
  let best = { cx: 0.0, cy: 0.0, ux: 1.0, uy: 0.0, halfU: 0.0, halfV: 0.0 };
  const m = hull.length;
  for (let i = 0; i < m; i++) {
    const p0 = hull[i];
    const p1 = hull[(i + 1) % m];
    const ex = p1[0] - p0[0];
    const ey = p1[1] - p0[1];
    const len = f(Math.sqrt(ex * ex + ey * ey)); // f32::hypot of integer-valued inputs
    if (len < EPS_1E6) continue;
    const ux = f(ex / len);
    const uy = f(ey / len);
    const vx = f(-uy);
    const vy = ux;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [hx, hy] of hull) {
      const pu = f(f(hx * ux) + f(hy * uy));
      const pv = f(f(hx * vx) + f(hy * vy));
      minU = Math.min(minU, pu);
      maxU = Math.max(maxU, pu);
      minV = Math.min(minV, pv);
      maxV = Math.max(maxV, pv);
    }
    const area = f(f(maxU - minU) * f(maxV - minV));
    if (area < bestArea) {
      bestArea = area;
      const centerU = midpoint(minU, maxU);
      const centerV = midpoint(minV, maxV);
      best = {
        cx: f(f(centerU * ux) + f(centerV * vx)),
        cy: f(f(centerU * uy) + f(centerV * vy)),
        ux, uy,
        halfU: f(0.5 * f(maxU - minU)),
        halfV: f(0.5 * f(maxV - minV)),
      };
    }
  }
  return best;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); // |values| < 2^31 each: exact in doubles

function convexHull(xs, ys) {
  let pts = xs.map((x, i) => [x, ys[i]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  pts = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  if (pts.length <= 2) return pts;
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}
