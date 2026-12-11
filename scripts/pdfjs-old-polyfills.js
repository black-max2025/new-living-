/* Small polyfills prepended to the legacy pdf.js build, for Android System WebView older than Chrome 92 (the build is lowered to old syntax but does not add these library functions). */
(function (g) {
  'use strict';
  function def(o, n, f) { if (!o[n]) try { Object.defineProperty(o, n, { value: f, writable: true, configurable: true }); } catch (e) { /* ignore */ } }
  function at(i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return i < 0 || i >= this.length ? undefined : this[i]; }
  def(Array.prototype, 'at', at); def(String.prototype, 'at', at);
  [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array].forEach(function (T) { if (T) def(T.prototype, 'at', at); });
  def(Object, 'hasOwn', function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
  def(String.prototype, 'replaceAll', function (a, b) { if (a instanceof RegExp) { if (!a.global) throw new TypeError('replaceAll must be called with a global RegExp'); return this.replace(a, b); } return this.split(String(a)).join(typeof b === 'function' ? b(String(a)) : String(b)); });
  def(Array.prototype, 'findLast', function (f, t) { for (var i = this.length - 1; i >= 0; i--) if (f.call(t, this[i], i, this)) return this[i]; return undefined; });
  def(Array.prototype, 'findLastIndex', function (f, t) { for (var i = this.length - 1; i >= 0; i--) if (f.call(t, this[i], i, this)) return i; return -1; });
  if (!g.structuredClone) g.structuredClone = function (v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }; /* only used for plain data here */
})(typeof self !== 'undefined' ? self : this);
