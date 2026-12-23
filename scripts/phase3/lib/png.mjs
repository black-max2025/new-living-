import { PNG } from 'pngjs';
// Small deterministic PNG. fn(x, y) returns [r, g, b].
export function png(w, h, fn) {
  const p = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = fn(x, y), i = (y * w + x) * 4; p.data[i] = r; p.data[i + 1] = g; p.data[i + 2] = b; p.data[i + 3] = 255; }
  return PNG.sync.write(p);
}
export const swatch = (n, w = 160, h = 100) => png(w, h, (x, y) => [(n * 37) % 256, (x * 255 / w) | 0, (y * 255 / h) | 0]);
