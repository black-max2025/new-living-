// Port of waraqa-rs (https://github.com/ieasybooks/waraqa-rs), Apache-2.0. See THIRD_PARTY.
// Reads `metadata_props` (ModelProto field 14: key/value strings) straight from the ONNX protobuf bytes.
// waraqa-rs reads `alphabet`, `version`, `line_height`, `max_width`, `width_stride` through the ONNX Runtime
// Rust API; ONNX Runtime Web does not expose model metadata, so the same keys are read from the file itself.
// Only top-level fields are walked; the (large) graph field is skipped by length, never decoded.

function readVarint(b, pos) {
  let result = 0;
  let shift = 0;
  for (;;) {
    if (pos >= b.length) throw new Error('onnx-meta: truncated varint');
    const byte = b[pos++];
    result += (byte & 0x7f) * 2 ** shift;
    if (!(byte & 0x80)) return [result, pos];
    shift += 7;
    if (shift > 63) throw new Error('onnx-meta: varint too long');
  }
}

/** @param {Uint8Array} bytes ONNX model file @returns {Record<string,string>} */
export function readOnnxMetadata(bytes) {
  const out = {};
  const dec = new TextDecoder('utf-8', { fatal: true });
  let pos = 0;
  while (pos < bytes.length) {
    let tag;
    [tag, pos] = readVarint(bytes, pos);
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (wire === 0) {
      [, pos] = readVarint(bytes, pos);
    } else if (wire === 1) {
      pos += 8;
    } else if (wire === 5) {
      pos += 4;
    } else if (wire === 2) {
      let len;
      [len, pos] = readVarint(bytes, pos);
      if (pos + len > bytes.length) throw new Error('onnx-meta: truncated field');
      if (field === 14) {
        // StringStringEntryProto { key = 1; value = 2 }
        let p = pos;
        const end = pos + len;
        let key = '';
        let value = '';
        while (p < end) {
          let t;
          [t, p] = readVarint(bytes, p);
          const w = t & 7;
          if (w !== 2) throw new Error('onnx-meta: unexpected wire type in metadata entry');
          let l;
          [l, p] = readVarint(bytes, p);
          const s = dec.decode(bytes.subarray(p, p + l));
          if (Math.floor(t / 8) === 1) key = s;
          else if (Math.floor(t / 8) === 2) value = s;
          p += l;
        }
        out[key] = value;
      }
      pos += len;
    } else {
      throw new Error(`onnx-meta: unsupported wire type ${wire}`);
    }
  }
  return out;
}

/** The reader settings waraqa-rs takes from the model: parsed alphabet + raw dimension strings. */
export function readerSettings(bytes) {
  const m = readOnnxMetadata(bytes);
  if (m.alphabet === undefined) throw new Error("reader model metadata lacks 'alphabet'");
  let alphabet;
  try { alphabet = JSON.parse(m.alphabet); } catch (e) { throw new Error(`invalid 'alphabet' metadata: ${e.message}`); }
  if (!Array.isArray(alphabet) || !alphabet.every((x) => typeof x === 'string')) throw new Error("invalid 'alphabet' metadata: expected a string array");
  return { alphabet, version: m.version, lineHeight: m.line_height, maxWidth: m.max_width, widthStride: m.width_stride };
}
