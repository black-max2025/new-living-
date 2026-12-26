// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Ports crates/waraqa/src/bidi.rs (all non-test functions: mirror, closingBracket, isClosingBracket, isArabicPunct,
// logicalFromVisual, visualLabel, normalizedClass, strong, asStrong, runs, bracketPairs, bidiLevels, visualOrder, hasRtl,
// reverseRuns, openBrackets, islands). Bidi_Class data: ./bidi-class-table.mjs (unicode-bidi 0.3.18 tables).
//
// Rust `char` == one Unicode code point; text is handled as arrays of code points, never UTF-16 units.

import { bidiClass as rawBidiClass } from './bidi-class-table.mjs';

const BRACKET_PAIRS = [['(', ')'], ['[', ']'], ['{', '}']];
const MIRROR_PAIRS = [['(', ')'], ['[', ']'], ['{', '}'], ['<', '>'], ['«', '»'], ['‹', '›']];

const toChars = (s) => Array.from(s, (c) => c.codePointAt(0));
const fromChars = (cs) => {
  let out = '';
  for (let i = 0; i < cs.length; i += 8192) out += String.fromCodePoint(...cs.slice(i, i + 8192));
  return out;
};
const cp = (s) => s.codePointAt(0);

const BRACKETS = BRACKET_PAIRS.map(([o, c]) => [cp(o), cp(c)]);
const MIRRORS = MIRROR_PAIRS.map(([o, c]) => [cp(o), cp(c)]);
const ARABIC_PUNCT = new Set(['،', '؛', '؟', '«', '»'].map(cp));

function mirror(c) {
  for (const [open, close] of MIRRORS) {
    if (c === open) return close;
    if (c === close) return open;
  }
  return c;
}

/** Returns the closing char or null (Rust Option<char>). */
function closingBracket(c) {
  for (const [open, close] of BRACKETS) if (open === c) return close;
  return null;
}

function isClosingBracket(c) {
  for (const [, close] of BRACKETS) if (close === c) return true;
  return false;
}

function isArabicPunct(c) {
  return ARABIC_PUNCT.has(c);
}

// BidiClass names are plain strings: 'L','R','AL','EN','AN','ES','ET','CS','NSM','BN','B','S','WS','ON', ...
export function logicalFromVisual(visual) {
  if (!hasRtl(visual)) return visual;
  const candidates = [
    islands(visual, true),
    reverseRuns(visual),
    islands(visual, false),
  ];
  for (const base of [1, 0]) {
    for (const candidate of candidates) {
      if (visualLabel(candidate, base) === visual) return candidate;
    }
  }
  return candidates[0];
}

export function visualLabel(text, base) {
  const chars = toChars(text);
  const levels = bidiLevels(chars, base);
  const order = visualOrder(levels);
  const out = new Array(order.length);
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    out[k] = levels[i] % 2 === 1 ? mirror(chars[i]) : chars[i];
  }
  return fromChars(out);
}

function normalizedClass(c) {
  const cls = rawBidiClass(c);
  switch (cls) {
    case 'L': case 'R': case 'AL': case 'EN': case 'AN': case 'ES': case 'ET': case 'CS':
    case 'NSM': case 'BN': case 'B': case 'S': case 'WS':
      return cls;
    default:
      return 'ON';
  }
}

/** Rust Option<BidiClass>: 'R' | 'L' | null. */
function strong(k) {
  switch (k) {
    case 'R': case 'EN': case 'AN': return 'R';
    case 'L': return 'L';
    default: return null;
  }
}

function asStrong(k) {
  switch (k) {
    case 'R': case 'EN': case 'AN': return 'R';
    default: return k;
  }
}

/** Maximal runs [start, end) of consecutive items satisfying pred. */
function runs(items, pred) {
  const out = [];
  let start = -1;
  for (let k = 0; k < items.length; k++) {
    if (pred(items[k])) {
      if (start < 0) start = k;
    } else if (start >= 0) {
      out.push([start, k]);
      start = -1;
    }
  }
  if (start >= 0) out.push([start, items.length]);
  return out;
}

function bracketPairs(chars, types) {
  const stack = []; // [closeChar, index]
  const pairs = [];
  for (let k = 0; k < chars.length; k++) {
    const ch = chars[k];
    if (types[k] !== 'ON') continue;
    const close = closingBracket(ch);
    if (close !== null) {
      if (stack.length < 63) stack.push([close, k]);
    } else if (isClosingBracket(ch)) {
      for (let depth = stack.length - 1; depth >= 0; depth--) {
        if (stack[depth][0] === ch) {
          pairs.push([stack[depth][1], k]);
          stack.length = depth; // truncate(depth)
          break;
        }
      }
    }
  }
  pairs.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  return pairs;
}

function bidiLevels(chars, base) {
  const n = chars.length;
  const types = chars.map(normalizedClass);
  const real = [];
  for (let i = 0; i < n; i++) if (types[i] !== 'BN') real.push(i);
  const t = real.map((i) => types[i]);
  const sos = base % 2 === 1 ? 'R' : 'L';
  const embedding = sos;

  // W1
  for (let k = 0; k < t.length; k++) {
    if (t[k] === 'NSM') t[k] = k > 0 ? t[k - 1] : sos;
  }
  // W2
  let last = sos;
  for (let k = 0; k < t.length; k++) {
    const x = t[k];
    if (x === 'R' || x === 'L' || x === 'AL') last = x;
    else if (x === 'EN' && last === 'AL') t[k] = 'AN';
  }
  // W3
  for (let k = 0; k < t.length; k++) if (t[k] === 'AL') t[k] = 'R';
  // W4
  if (t.length >= 3) {
    for (let k = 1; k < t.length - 1; k++) {
      if (t[k] === 'ES' && t[k - 1] === 'EN' && t[k + 1] === 'EN') {
        t[k] = 'EN';
      } else if (t[k] === 'CS' && t[k - 1] === t[k + 1] && (t[k - 1] === 'EN' || t[k - 1] === 'AN')) {
        t[k] = t[k - 1];
      }
    }
  }
  // W5
  for (const [start, end] of runs(t, (x) => x === 'ET')) {
    if ((start > 0 && t[start - 1] === 'EN') || (end < t.length && t[end] === 'EN')) {
      t.fill('EN', start, end);
    }
  }
  // W6
  for (let k = 0; k < t.length; k++) {
    const x = t[k];
    if (x === 'ES' || x === 'ET' || x === 'CS') t[k] = 'ON';
  }
  // W7
  last = sos;
  for (let k = 0; k < t.length; k++) {
    const x = t[k];
    if (x === 'R' || x === 'L') last = x;
    else if (x === 'EN' && last === 'L') t[k] = 'L';
  }
  // N0
  const realChars = real.map((i) => chars[i]);
  for (const [open, close] of bracketPairs(realChars, t)) {
    let hasL = false;
    let hasR = false;
    for (let q = open + 1; q < close; q++) {
      const s = strong(t[q]);
      if (s === 'L') hasL = true;
      else if (s === 'R') hasR = true;
    }
    if (!hasL && !hasR) continue;
    const embIn = (embedding === 'L' && hasL) || (embedding === 'R' && hasR);
    let direction;
    if (embIn) {
      direction = embedding;
    } else {
      direction = sos;
      for (let q = open - 1; q >= 0; q--) {
        const s = strong(t[q]);
        if (s !== null) { direction = s; break; }
      }
    }
    t[open] = direction;
    t[close] = direction;
  }
  // N1, N2
  for (const [start, end] of runs(t, (x) => x === 'B' || x === 'S' || x === 'WS' || x === 'ON')) {
    const before = start > 0 ? asStrong(t[start - 1]) : sos;
    const after = end < t.length ? asStrong(t[end]) : sos;
    const fill = before === after ? before : embedding;
    t.fill(fill, start, end);
  }
  // I1, I2
  const levels = new Array(n).fill(base);
  for (let k = 0; k < real.length; k++) {
    const i = real[k];
    const x = t[k];
    if (base % 2 === 0) {
      levels[i] = base + (x === 'R' ? 1 : (x === 'AN' || x === 'EN') ? 2 : 0);
    } else {
      levels[i] = base + (x === 'L' || x === 'EN' || x === 'AN' ? 1 : 0);
    }
  }
  for (let i = 0; i < n; i++) {
    if (types[i] === 'BN') {
      levels[i] = i > 0 ? levels[i - 1] : (i + 1 < n ? levels[i + 1] : base);
    }
  }
  // L1: trailing whitespace resets to base level
  let i = n;
  while (i > 0 && (types[i - 1] === 'WS' || types[i - 1] === 'BN')) {
    i -= 1;
    levels[i] = base;
  }
  return levels;
}

function visualOrder(levels) {
  const order = levels.map((_, i) => i);
  let minOdd = -1;
  let maxLevel = 0;
  for (const l of levels) {
    if (l % 2 === 1 && (minOdd < 0 || l < minOdd)) minOdd = l;
    if (l > maxLevel) maxLevel = l;
  }
  if (minOdd < 0) return order;
  for (let level = maxLevel; level >= minOdd; level--) {
    for (const [start, end] of runs(order, (i) => levels[i] >= level)) {
      // order[start..end].reverse()
      for (let a = start, b = end - 1; a < b; a++, b--) {
        const tmp = order[a]; order[a] = order[b]; order[b] = tmp;
      }
    }
  }
  return order;
}

function hasRtl(s) {
  const chars = toChars(s);
  if (chars.some((c) => { const k = rawBidiClass(c); return k === 'R' || k === 'AL'; })) return true;
  if (chars.some((c) => rawBidiClass(c) === 'L')) return false;
  return chars.some((c) => rawBidiClass(c) === 'AN' || isArabicPunct(c));
}

function reverseRuns(visual) {
  const reversed = toChars(visual).reverse().map(mirror);
  const levels = bidiLevels(reversed, 1);
  const out = [];
  let cursor = 0;
  for (const [start, end] of runs(levels, (l) => l % 2 === 0)) {
    for (let k = cursor; k < start; k++) out.push(reversed[k]);
    for (let k = end - 1; k >= start; k--) out.push(mirror(reversed[k]));
    cursor = end;
  }
  for (let k = cursor; k < reversed.length; k++) out.push(reversed[k]);
  return fromChars(out);
}

const LTR = 0, RTL = 1, DIGIT = 2, NEUTRAL = 3;

/** chars[from..=to] */
function openBrackets(chars, from, to) {
  let balance = 0;
  for (let k = from; k <= to; k++) {
    const c = chars[k];
    if (closingBracket(c) !== null) balance += 1;
    else if (isClosingBracket(c)) balance -= 1;
  }
  return balance;
}

function islands(visual, digitsJoin) {
  const chars = toChars(visual);
  const kinds = chars.map((c) => {
    const k = rawBidiClass(c);
    if (k === 'L') return LTR;
    if ((k === 'EN' || k === 'AN') && digitsJoin) return LTR;
    if (k === 'R' || k === 'AL') return RTL;
    if (k === 'EN' || k === 'AN') return DIGIT;
    return NEUTRAL;
  });

  const tokens = [];
  let i = 0;
  while (i < chars.length) {
    if (kinds[i] === LTR || kinds[i] === DIGIT) {
      const k = kinds[i];
      let j = i;
      let last = i;
      while (
        j < chars.length &&
        kinds[j] !== RTL &&
        !((kinds[j] === LTR || kinds[j] === DIGIT) && kinds[j] !== k)
      ) {
        if (kinds[j] === k) last = j;
        j += 1;
      }
      while (
        last + 1 < chars.length &&
        isClosingBracket(chars[last + 1]) &&
        openBrackets(chars, i, last) > 0
      ) {
        last += 1;
      }
      tokens.push(fromChars(chars.slice(i, last + 1)));
      i = last + 1;
    } else {
      tokens.push(String.fromCodePoint(mirror(chars[i])));
      i += 1;
    }
  }
  return tokens.reverse().join('');
}
