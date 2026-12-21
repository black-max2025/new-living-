// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Ports crates/waraqa/src/order.rs (all non-test code): Box2D helpers, median_sorted, order_lines and helpers.
//
// Box = { x0, y0, x1, y1 } holding f32 values. Every Rust f32 operation is wrapped in Math.fround.

const F = Math.fround;

// f32 literals used by the Rust code (the literal is first rounded to f32).
const C_1_1 = F(1.1);
const C_0_6 = F(0.6);
const C_0_04 = F(0.04);
const C_0_35 = F(0.35);
const C_0_65 = F(0.65);
const C_0_01 = F(0.01);
const C_0_4 = F(0.4);
const C_0_5 = F(0.5);
const C_0_58 = F(0.58);
const C_0_2 = F(0.2);
const C_1_2 = F(1.2);
const C_1E6 = F(1e-6);
const C_0_25 = F(0.25);
const C_100 = F(100.0);

// Rust f32::max / f32::min ignore a NaN operand.
function fmax(a, b) {
  if (a !== a) return b;
  if (b !== b) return a;
  return a > b ? a : b;
}
function fmin(a, b) {
  if (a !== a) return b;
  if (b !== b) return a;
  return a < b ? a : b;
}

// f32::total_cmp for values already holding f32 numbers (positive NaN sorts last, -0 < +0).
function totalCmp(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  if (a === b) {
    if (a === 0) {
      const na = Object.is(a, -0);
      const nb = Object.is(b, -0);
      if (na && !nb) return -1;
      if (!na && nb) return 1;
    }
    return 0;
  }
  const an = a !== a;
  const bn = b !== b;
  if (an && bn) return 0;
  return an ? 1 : -1;
}

// f32::midpoint (std computes it in f64 and rounds once to f32).
function midpoint(a, b) {
  return F((a + b) / 2);
}

// Rust `f32 as usize` (saturating, NaN -> 0).
function toUsize(x) {
  if (x !== x || x <= 0) return 0;
  return Math.trunc(x);
}

export function boxWidth(b) {
  return fmax(F(b.x1 - b.x0), 0.0);
}
export function boxHeight(b) {
  return fmax(F(b.y1 - b.y0), 0.0);
}
export function boxCx(b) {
  return midpoint(b.x0, b.x1);
}
export function boxCy(b) {
  return midpoint(b.y0, b.y1);
}
export function boxAspectRatio(b) {
  return F(boxWidth(b) / fmax(boxHeight(b), 1.0));
}

/** Box2D::from_points: `points` is any iterable of [x, y]; returns null when empty. */
export function boxFromPoints(points) {
  const it = points[Symbol.iterator]();
  const first = it.next();
  if (first.done) return null;
  const [x, y] = first.value;
  let x0 = x;
  let y0 = y;
  let x1 = x;
  let y1 = y;
  for (let n = it.next(); !n.done; n = it.next()) {
    const [px, py] = n.value;
    x0 = fmin(x0, px);
    y0 = fmin(y0, py);
    x1 = fmax(x1, px);
    y1 = fmax(y1, py);
  }
  return { x0, y0, x1, y1 };
}

/** Box2D::union_all over an array of boxes; null when empty. */
export function boxUnionAll(boxes) {
  if (boxes.length === 0) return null;
  const f = boxes[0];
  const acc = { x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 };
  for (let k = 1; k < boxes.length; k++) {
    const b = boxes[k];
    acc.x0 = fmin(acc.x0, b.x0);
    acc.y0 = fmin(acc.y0, b.y0);
    acc.x1 = fmax(acc.x1, b.x1);
    acc.y1 = fmax(acc.y1, b.y1);
  }
  return acc;
}

/** median_sorted: `sorted` must already be ascending; returns null when empty. */
export function medianSorted(sorted) {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) return midpoint(sorted[mid - 1], sorted[mid]);
  return sorted[mid];
}

export function medianLineHeight(boxes) {
  const hs = boxes.map((b) => boxHeight(b));
  hs.sort(totalCmp);
  const med = medianSorted(hs);
  return fmax(med === null || med === undefined ? 1.0 : med, 1.0);
}

function percentileSorted(sorted, p) {
  if (sorted.length === 0) return 0.0;
  const idx = F(F(p / 100.0) * F(sorted.length - 1));
  const lo = toUsize(Math.floor(idx));
  const hi = toUsize(Math.ceil(idx));
  const frac = F(idx - F(lo));
  return F(F(sorted[lo] * F(1.0 - frac)) + F(sorted[hi] * frac));
}

function splitSpread(boxes, width, height) {
  if (width < F(C_1_1 * height) || boxes.length < 6) return null;
  const wInt = toUsize(width) + 1;
  const cover = new Array(wInt).fill(0);
  const cys = boxes.map((b) => boxCy(b));
  cys.sort(totalCmp);
  const yLo = percentileSorted(cys, 5.0);
  const yHi = percentileSorted(cys, 95.0);
  const limit06 = F(C_0_6 * width);

  for (const b of boxes) {
    const c = boxCy(b);
    if (boxWidth(b) < limit06 && c >= yLo && c <= yHi) {
      const s = Math.min(toUsize(fmax(b.x0, 0.0)), Math.max(wInt - 1, 0));
      const e = Math.min(toUsize(fmax(b.x1, 0.0)) + 1, wInt);
      for (let k = s; k < e; k++) cover[k] += 1;
    }
  }

  const allowed = Math.max(toUsize(Math.floor(F(C_0_04 * F(boxes.length)))), 1);
  const xStart = toUsize(F(C_0_35 * width));
  const xEnd = Math.min(toUsize(F(C_0_65 * width)), wInt);
  let bestRun = 0;
  let gutter = null;
  let run = 0;
  for (let x = xStart; x < xEnd; x++) {
    if (cover[x] <= allowed) run += 1;
    else run = 0;
    if (run > bestRun) {
      bestRun = run;
      gutter = x - Math.floor(run / 2);
    }
  }
  if (gutter === null) return null;
  if (F(bestRun) < F(C_0_01 * width)) return null;
  const g = F(gutter);
  let leftOnly = 0;
  let rightOnly = 0;
  let bodyCrossing = 0;
  let totalCrossing = 0;
  for (const b of boxes) {
    const crosses = b.x0 < g && b.x1 > g;
    if (crosses) {
      totalCrossing += 1;
      const c = boxCy(b);
      if (c >= yLo && c <= yHi) bodyCrossing += 1;
    } else if (boxWidth(b) < limit06) {
      if (b.x1 <= g) leftOnly += 1;
      else if (b.x0 >= g) rightOnly += 1;
    }
  }
  if (leftOnly < 2 || rightOnly < 2 || bodyCrossing > allowed || totalCrossing * 4 >= boxes.length) {
    return null;
  }
  const right = [];
  const left = [];
  for (let i = 0; i < boxes.length; i++) {
    if (boxCx(boxes[i]) >= g) right.push(i);
  }
  for (let i = 0; i < boxes.length; i++) {
    if (boxCx(boxes[i]) < g) left.push(i);
  }
  return [right, left];
}

function columns(ids, boxes, hm) {
  const sorted = ids.slice();
  sorted.sort((a, b) => totalCmp(boxes[a].x0, boxes[b].x0));
  const groups = [];
  const k04 = F(C_0_4 * hm);
  for (const i of sorted) {
    const b = boxes[i];
    const last = groups.length > 0 ? groups[groups.length - 1] : null;
    if (last !== null && b.x0 <= F(last.x1 - k04)) {
      last.ids.push(i);
      last.x1 = fmax(last.x1, b.x1);
    } else {
      groups.push({ x1: b.x1, ids: [i] });
    }
  }
  groups.sort((a, b) => totalCmp(b.x1, a.x1));
  return groups.map((g) => g.ids);
}

export function orderLines(boxes, width, height) {
  if (boxes.length === 0) return [];
  const hm = medianLineHeight(boxes);
  const spread = splitSpread(boxes, width, height);
  if (spread !== null) {
    const [right, left] = spread;
    const out = orderPagePart(right, boxes, hm);
    for (const v of orderPagePart(left, boxes, hm)) out.push(v);
    return out;
  }
  const all = boxes.map((_, i) => i);
  return orderPagePart(all, boxes, hm);
}

function emitBand(band, boxes, hm) {
  const out = [];
  for (const col of columns(band, boxes, hm)) {
    col.sort((a, b) => {
      const c = totalCmp(boxes[a].y0, boxes[b].y0);
      return c !== 0 ? c : totalCmp(boxes[b].x1, boxes[a].x1);
    });
    for (const v of col) out.push(v);
  }
  return out;
}

function groupRows(ids, boxes, hm) {
  const sorted = ids.slice();
  sorted.sort((a, b) => totalCmp(boxCy(boxes[a]), boxCy(boxes[b])));
  const out = []; // [rowCy, members]
  const k05 = F(C_0_5 * hm);
  for (const i of sorted) {
    const cy = boxCy(boxes[i]);
    const last = out.length > 0 ? out[out.length - 1] : null;
    if (last !== null && Math.abs(F(cy - last[0])) < k05) {
      last[1].push(i);
    } else {
      out.push([cy, [i]]);
    }
  }
  return out.map((r) => r[1]);
}

function detectColumns(candidates, boxes, hm) {
  let cols = columns(candidates, boxes, hm).filter((c) => c.length >= 2);
  if (cols.length >= 3) {
    // Drop stacks of vertically isolated gutter headings that never share a y-band
    // with any line in another column.
    const filtered = cols.filter((col, idx) =>
      col.some((i) => {
        const bi = boxes[i];
        return cols.some(
          (other, otherIdx) =>
            otherIdx !== idx && other.some((j) => bi.y0 < boxes[j].y1 && bi.y1 > boxes[j].y0),
        );
      }),
    );
    if (filtered.length >= 2) cols = filtered;
  }
  if (cols.length < 2) return [];
  const bounds = [];
  for (const c of cols) {
    const u = boxUnionAll(c.map((i) => boxes[i]));
    if (u !== null) bounds.push(u);
  }
  let hasSideBySide = false;
  for (let idx = 0; idx < bounds.length && !hasSideBySide; idx++) {
    const a = bounds[idx];
    for (let k = idx + 1; k < bounds.length; k++) {
      const b = bounds[k];
      if (fmax(a.y0, b.y0) < fmin(a.y1, b.y1)) {
        hasSideBySide = true;
        break;
      }
    }
  }
  return hasSideBySide ? bounds : [];
}

/** Stage 3 fallback for staggered two-column layouts with narrow bridging lines. */
function detectGutterValleyColumns(narrow, boxes, partBounds, hm) {
  if (narrow.length < 4) return [];
  const spanW = fmax(boxWidth(partBounds), 1.0);
  const lo = F(partBounds.x0 + F(C_0_25 * spanW));
  const hi = F(partBounds.x1 - F(C_0_25 * spanW));
  if (hi <= lo) return [];

  const stops = [lo, hi];
  for (const i of narrow) {
    const b = boxes[i];
    if (b.x0 > lo && b.x0 < hi) stops.push(b.x0);
    if (b.x1 > lo && b.x1 < hi) stops.push(b.x1);
  }
  stops.sort(totalCmp);

  const runs = []; // [a, b, count]
  for (let k = 0; k + 1 < stops.length; k++) {
    const a = stops[k];
    const b = stops[k + 1];
    if (F(b - a) <= C_1E6) continue;
    const mid = midpoint(a, b);
    let count = 0;
    for (const i of narrow) {
      if (boxes[i].x0 < mid && mid < boxes[i].x1) count++;
    }
    const last = runs.length > 0 ? runs[runs.length - 1] : null;
    if (last !== null && last[2] === count) {
      last[1] = b;
    } else {
      runs.push([a, b, count]);
    }
  }
  if (runs.length === 0) return [];
  let minCross = runs[0][2];
  for (const r of runs) if (r[2] < minCross) minCross = r[2];
  // Iterator::max_by returns the last of several equal maxima.
  let best = null;
  for (const r of runs) {
    if (r[2] !== minCross) continue;
    if (best === null || !(totalCmp(F(best[1] - best[0]), F(r[1] - r[0])) > 0)) best = r;
  }
  if (best === null) return [];
  const gx = midpoint(best[0], best[1]);

  const k02 = F(C_0_2 * hm);
  const leftSide = [];
  const rightSide = [];
  let crossers = 0;
  for (const i of narrow) {
    const b = boxes[i];
    const fitsLeft = b.x1 <= F(gx + k02);
    const fitsRight = b.x0 >= F(gx - k02);
    if (fitsLeft && !fitsRight) leftSide.push(i);
    else if (fitsRight && !fitsLeft) rightSide.push(i);
    else crossers += 1;
  }
  if (leftSide.length < 2 || rightSide.length < 2 || crossers >= Math.min(leftSide.length, rightSide.length)) {
    return [];
  }
  const leftBounds = boxUnionAll(leftSide.map((i) => boxes[i]));
  if (leftBounds === null) return [];
  const rightBounds = boxUnionAll(rightSide.map((i) => boxes[i]));
  if (rightBounds === null) return [];
  const separated = leftBounds.x1 < F(rightBounds.x0 - F(C_0_4 * hm));
  const overlapsVertically = fmax(leftBounds.y0, rightBounds.y0) < fmin(leftBounds.y1, rightBounds.y1);
  if (separated && overlapsVertically) return [rightBounds, leftBounds];
  return [];
}

function orderPagePart(ids, boxes, hm) {
  if (ids.length < 3) return emitBand(ids, boxes, hm);
  const partBounds = boxUnionAll(ids.map((i) => boxes[i]));
  if (partBounds === null) return [];
  const spanW = fmax(boxWidth(partBounds), 1.0);

  const narrowLimit = F(C_0_58 * spanW);
  const narrow = ids.filter((i) => boxWidth(boxes[i]) < narrowLimit);

  // Stage 1: direct clustering of narrow lines.
  let colBounds = detectColumns(narrow, boxes, hm);
  // Stage 2: paired-row fallback so standalone centered headings cannot bridge columns.
  if (colBounds.length === 0) {
    const paired = [];
    for (const row of groupRows(narrow, boxes, hm)) {
      if (row.length >= 2) for (const v of row) paired.push(v);
    }
    colBounds = detectColumns(paired, boxes, hm);
  }
  // Stage 3: gutter-valley fallback for staggered columns with narrow bridging lines.
  if (colBounds.length === 0) {
    colBounds = detectGutterValleyColumns(narrow, boxes, partBounds, hm);
  }
  if (colBounds.length < 2) return emitBand(ids, boxes, hm);

  const sortedCols = colBounds.slice();
  sortedCols.sort((a, b) => totalCmp(a.x0, b.x0));
  const gutters = [];
  for (let k = 0; k + 1 < sortedCols.length; k++) {
    if (sortedCols[k + 1].x0 > sortedCols[k].x1) gutters.push([sortedCols[k].x1, sortedCols[k + 1].x0]);
  }

  const k02 = F(C_0_2 * hm);
  const k05 = F(C_0_5 * hm);
  const k12 = F(C_1_2 * hm);
  let spanning = ids.filter((i) => {
    const eb = boxes[i];
    let overlaps = 0;
    for (const col of colBounds) {
      if (F(fmin(eb.x1, col.x1) - fmax(eb.x0, col.x0)) > k02) overlaps++;
    }
    if (overlaps >= 2) return true;
    const cx = boxCx(eb);
    const inGutter = gutters.some(([gx0, gx1]) => gx0 <= cx && cx <= gx1);
    if (!inGutter || boxWidth(eb) < k12) return false;
    return !ids.some((j) => {
      if (j === i) return false;
      const ob = boxes[j];
      return (
        fmax(ob.y0, eb.y0) < fmin(ob.y1, eb.y1) || Math.abs(F(boxCy(ob) - boxCy(eb))) < k05
      );
    });
  });

  if (spanning.length === 0) return emitBand(ids, boxes, hm);

  spanning.sort((a, b) => {
    const c = totalCmp(boxCy(boxes[a]), boxCy(boxes[b]));
    return c !== 0 ? c : totalCmp(boxes[b].x1, boxes[a].x1);
  });

  const spanSet = new Set(spanning);
  let remaining = ids.filter((i) => !spanSet.has(i));
  const flow = [];
  for (const s of spanning) {
    const sy = boxCy(boxes[s]);
    const before = [];
    const after = [];
    for (const i of remaining) {
      if (boxCy(boxes[i]) < sy) before.push(i);
      else after.push(i);
    }
    if (before.length > 0) for (const v of emitBand(before, boxes, hm)) flow.push(v);
    flow.push(s);
    remaining = after;
  }
  if (remaining.length > 0) for (const v of emitBand(remaining, boxes, hm)) flow.push(v);
  return flow;
}
