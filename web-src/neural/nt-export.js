/* Save a book as one real audio file.
   PCM (from a neural engine, or from the system speech engine) -> AAC (WebCodecs) -> M4A written piece by piece to a sink; if this device has no AAC encoder the
   file is a 16-bit WAV instead (said plainly in the result). Nothing is kept in memory except the small frame table, so long books do not use the memory up. */
(function (root) {
  'use strict';
  var NT = root.NT = root.NT || {}, X = NT.exporter = {};
  function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
  function u16(n) { return [(n >>> 8) & 255, n & 255]; }
  function str(s) { return Array.prototype.map.call(s, function (c) { return c.charCodeAt(0); }); }
  function cat(parts) { var n = 0, i; parts.forEach(function (p) { n += p.length; }); var o = new Uint8Array(n), k = 0; parts.forEach(function (p) { o.set(p, k); k += p.length; }); return o; }
  function box(type, parts) { var body = cat(parts.map(function (p) { return p instanceof Uint8Array ? p : new Uint8Array(p); })); return cat([new Uint8Array(u32(body.length + 8).concat(str(type))), body]); }
  var Z = function (n) { return new Uint8Array(n); };

  // ---- M4A muxer (one AAC track; mdat first with a 64-bit size patched at the end, moov last) ----
  function M4A(sink, sr, asc) {
    var m = { sink: sink, sr: sr, sizes: [], chunks: [], off: 0, cur: [], curBytes: 0, FPC: 20 };
    var ftyp = box('ftyp', [str('M4A '), u32(0), str('M4A '), str('mp42'), str('isom')]);
    m.begin = function () { var hdr = new Uint8Array(u32(1).concat(str('mdat'), u32(0), u32(0))); m.mdatPos = ftyp.length; m.off = ftyp.length + 16; return sink.write(ftyp).then(function () { return sink.write(hdr); }); };
    m.flushChunk = function () { if (!m.cur.length) return Promise.resolve(); var d = cat(m.cur); m.chunks.push({ off: m.off, n: m.cur.length }); m.off += d.length; m.cur = []; return sink.write(d); };
    m.frame = function (u8) { m.sizes.push(u8.length); m.cur.push(u8); if (m.cur.length >= m.FPC) return m.flushChunk(); return Promise.resolve(); };
    m.finish = function () {
      return m.flushChunk().then(function () {
        var n = m.sizes.length, dur = n * 1024, ms = Math.round(dur / sr * 1000), mdatSize = m.off - m.mdatPos;
        var mvhd = box('mvhd', [Z(4), u32(0), u32(0), u32(1000), u32(ms), u32(0x10000), u16(0x100), Z(10), new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0, 0, 0]), Z(24), u32(2)]);
        var tkhd = box('tkhd', [u32(3), u32(0), u32(0), u32(1), u32(0), u32(ms), Z(8), u16(0), u16(0), u16(0x100), u16(0), new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0, 0, 0]), u32(0), u32(0)]);
        var mdhd = box('mdhd', [u32(0), u32(0), u32(0), u32(sr), u32(dur), u16(0x55c4), u16(0)]);
        var hdlr = box('hdlr', [u32(0), u32(0), str('soun'), Z(12), new Uint8Array(str('SoundHandler').concat([0]))]);
        var smhd = box('smhd', [u32(0), u16(0), u16(0)]);
        var dinf = box('dinf', [box('dref', [u32(0), u32(1), box('url ', [u32(1)])])]);
        var dsi = Array.prototype.slice.call(new Uint8Array(asc));
        var dec = [0x40, 0x15].concat([0, 0, 0], u32(0), u32(0), [0x05, dsi.length], dsi);   // object type, stream type, buffer size, max / avg bitrate, decoder specific info
        var esd = [0x03, 3 + 2 + dec.length + 3, 0, 0, 0, 0x04, dec.length].concat(dec, [0x06, 1, 2]);
        var esds = box('esds', [u32(0), new Uint8Array(esd)]);
        var mp4a = box('mp4a', [Z(6), u16(1), Z(8), u16(1), u16(16), u16(0), u16(0), u32(sr * 65536 >>> 0 > 0xFFFFFFFF ? 0 : (sr << 16) >>> 0), esds]);
        var stsd = box('stsd', [u32(0), u32(1), mp4a]);
        var stts = box('stts', [u32(0), u32(1), u32(n), u32(1024)]);
        var sc = [], prev = -1; m.chunks.forEach(function (c, i) { if (c.n !== prev) { sc.push(u32(i + 1), u32(c.n), u32(1)); prev = c.n; } });
        var stsc = box('stsc', [u32(0), u32(sc.length / 3), cat(sc)]);
        var szs = new Uint8Array(n * 4); m.sizes.forEach(function (z, i) { szs.set(u32(z), i * 4); });
        var stsz = box('stsz', [u32(0), u32(0), u32(n), szs]);
        var co = new Uint8Array(m.chunks.length * 4); m.chunks.forEach(function (c, i) { co.set(u32(c.off), i * 4); });
        var stco = box('stco', [u32(0), u32(m.chunks.length), co]);
        var stbl = box('stbl', [stsd, stts, stsc, stsz, stco]), minf = box('minf', [smhd, dinf, stbl]), mdia = box('mdia', [mdhd, hdlr, minf]), trak = box('trak', [tkhd, mdia]);
        var moov = box('moov', [mvhd, trak]);
        return sink.write(moov).then(function () { return sink.patch ? sink.patch(m.mdatPos + 8, new Uint8Array(u32(0).concat(u32(mdatSize)))) : null; });
      });
    };
    return m;
  }

  // ---- WAV fallback ----
  function wavHeader(sr, bytes) { return new Uint8Array(str('RIFF').concat(u32le(36 + bytes), str('WAVEfmt '), u32le(16), [1, 0, 1, 0], u32le(sr), u32le(sr * 2), [2, 0, 16, 0], str('data'), u32le(bytes))); }
  function u32le(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
  function pcm16(f) { var o = new Uint8Array(f.length * 2), v = new DataView(o.buffer); for (var i = 0; i < f.length; i++) v.setInt16(i * 2, Math.max(-1, Math.min(1, f[i])) * 32767, true); return o; }

  // read a PCM wave file (what the system speech engine writes) -> {pcm: Float32Array, sr}
  X.wavToPcm = function (u8) {
    var v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), p = 12, sr = 22050, ch = 1, bits = 16, data = null;
    while (p + 8 <= u8.length) { var id = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]), n = v.getUint32(p + 4, true); if (id === 'fmt ') { ch = v.getUint16(p + 10, true); sr = v.getUint32(p + 12, true); bits = v.getUint16(p + 22, true); } else if (id === 'data') { data = [p + 8, Math.min(n, u8.length - p - 8)]; break; } p += 8 + n + (n & 1); }
    if (!data || bits !== 16) throw new Error('unsupported wave data'); var cnt = Math.floor(data[1] / (2 * ch)), out = new Float32Array(cnt);
    for (var i = 0; i < cnt; i++) { var s = 0; for (var c = 0; c < ch; c++) s += v.getInt16(data[0] + (i * ch + c) * 2, true); out[i] = s / ch / 32768; } return { pcm: out, sr: sr };
  };
  function resample(f, a, b) { if (a === b) return f; var n = Math.floor(f.length * b / a), o = new Float32Array(n), r = a / b; for (var i = 0; i < n; i++) { var x = i * r, k = x | 0, t = x - k; o[i] = f[k] * (1 - t) + (f[Math.min(k + 1, f.length - 1)] * t); } return o; }

  // which compressed format this device can really make: asked of the encoder itself, never assumed
  function canEnc(codec, cand, bitrate) {
    if (!root.AudioEncoder || !root.AudioData) return Promise.resolve(0);
    var i = 0;
    return (function next() { if (i >= cand.length) return 0; var r = cand[i++]; return root.AudioEncoder.isConfigSupported({ codec: codec, sampleRate: r, numberOfChannels: 1, bitrate: bitrate }).then(function (x) { return x && x.supported ? r : next(); }, next); })();
  }
  X.BR = { aac: 48000, aacHigh: 64000, opus: 24000 };
  // want: 'wav' only when the user asked for it; otherwise AAC (M4A) first, then Opus (Ogg); null = no compressor here
  X.pickFormat = function (sr, want, high) {
    if (want === 'wav') return Promise.resolve({ fmt: 'wav', rate: sr });
    var br = high ? X.BR.aacHigh : X.BR.aac;
    return canEnc('mp4a.40.2', [sr, 48000, 44100], br).then(function (r) {
      if (r) return { fmt: 'm4a', rate: r, bitrate: br };
      return canEnc('opus', [48000, 24000, 16000], X.BR.opus).then(function (q) { return q ? { fmt: 'ogg', rate: q, bitrate: X.BR.opus } : null; });
    });
  };
  X.canAac = function (sr) { return canEnc('mp4a.40.2', [sr, 48000, 44100], X.BR.aac); };

  // Ogg container for Opus (RFC 3533 / RFC 7845): header pages, then data pages of up to 30 packets, last page flagged end of stream
  var CRC = (function () { var t = new Uint32Array(256); for (var i = 0; i < 256; i++) { var r = i << 24; for (var k = 0; k < 8; k++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1); t[i] = r >>> 0; } return t; })();
  function Ogg(sink, inRate) {
    var serial = 0x4c495631, seq = 0, gran = 0, pk = [];
    function le(n, b) { var a = []; for (var i = 0; i < b; i++) a.push((n >>> (8 * i)) & 255); return a; }
    function ascii(t) { var a = []; for (var i = 0; i < t.length; i++) a.push(t.charCodeAt(i)); return a; }
    function page(packets, granule, flags) {
      var segs = [], len = 0; packets.forEach(function (u) { var n = Math.floor(u.length / 255); for (var i = 0; i < n; i++) segs.push(255); segs.push(u.length % 255); len += u.length; });
      var out = new Uint8Array(27 + segs.length + len), v = new DataView(out.buffer);
      out.set(ascii('OggS'), 0); out[4] = 0; out[5] = flags;
      v.setUint32(6, granule >>> 0, true); v.setUint32(10, Math.floor(granule / 4294967296), true);
      v.setUint32(14, serial, true); v.setUint32(18, seq++, true); v.setUint32(22, 0, true); out[26] = segs.length;
      out.set(segs, 27); var pos = 27 + segs.length; packets.forEach(function (u) { out.set(u, pos); pos += u.length; });
      var c = 0; for (var i = 0; i < out.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ out[i]) & 255]) >>> 0;
      v.setUint32(22, c, true); return out;
    }
    function flush(last) { var a = pk; pk = []; return sink.write(page(a, gran, last ? 4 : 0)); }
    return {
      begin: function () {
        var head = new Uint8Array([].concat(ascii('OpusHead'), [1, 1], le(312, 2), le(inRate, 4), le(0, 2), [0]));
        var v = ascii('Living Ideas'), tags = new Uint8Array([].concat(ascii('OpusTags'), le(v.length, 4), v, le(0, 4)));
        return sink.write(page([head], 0, 2)).then(function () { return sink.write(page([tags], 0, 0)); });
      },
      frame: function (u, dUs) { gran += dUs ? Math.round(dUs * 0.048) : 960; pk.push(u); return pk.length >= 30 ? flush(false) : Promise.resolve(); },
      finish: function () { return flush(true); }
    };
  }

  // a private engine for background jobs, so a background job never shares a running model session with the reader's voice
  var OWN = {};
  function ownPrepare(lang) {
    return NT.glue.refresh().then(function () {
      if (!(NT.langPacks[lang] || []).length) throw { code: 'nolang' };
      var o = NT.glue.pick(lang); if (!o) throw { code: 'nopack' };
      if (!OWN[o.pack]) { var e = NT.makeEngine(o.pack); OWN[o.pack] = e.load().then(function () { return e; }, function (x) { delete OWN[o.pack]; throw x; }); }
      return OWN[o.pack].then(function (eng) { return { eng: eng, pack: o.pack, voice: o.voice, opt: o }; });
    });
  }
  X.freeOwn = function () { OWN = {}; };
  // where the sound comes from: the neural voice the user chose, or the normal voice where the system can hand over real audio data
  X.source = function (lang, G) {
    G = G || {};
    if (G.neural) return (G.own ? ownPrepare(lang) : NT.glue.prepare(lang)).then(function (x) { return { sr: x.eng.sr || 24000, kind: 'neural', label: x.pack + ' · ' + x.voice, synth: function (t) { return x.eng.synth(t, { voice: x.voice, speed: G.rate || 1, first: false }); } }; });
    var D = root.liDesk && root.liDesk.sapiSynth ? root.liDesk : null;
    if (D) return Promise.resolve({ sr: 22050, kind: 'system', synth: function (t) { return D.sapiSynth(t, G.voice || '', G.rate || 1, lang).then(function (u8) { return X.wavToPcm(new Uint8Array(u8)); }); } });
    if (root.liNativeSynth && root.liNativeAvail && root.liNativeAvail()) return Promise.resolve({ sr: 22050, kind: 'system', synth: function (t) { return root.liNativeSynth(t, G.voice || '', G.rate || 1, lang).then(function (u8) { return X.wavToPcm(u8); }); } });
    return Promise.reject({ code: 'nosource' });
  };
  // build one finished file from frame files kept by a background job: parts = [{ job, name }] in book order
  // frame file: [u32 headerLength][json {fmt,rate,asc}] then repeated [u32 length][u32 durationMicroseconds][bytes]
  X.assemble = function (sink, parts, onPart) {
    var D = root.liDesk, mux = null, meta = null, p = Promise.resolve(), n = 0, frames = 0;
    parts.forEach(function (pt, pi) {
      p = p.then(function () {
        var pos = 0, buf = new Uint8Array(0), hdr = false;
        function need(k) { return (function more() { if (buf.length >= k) return Promise.resolve(true); return D.exRead(pt.job, pt.name, pos, 262144).then(function (c) { if (!c.length) return false; pos += c.length; var m = new Uint8Array(buf.length + c.length); m.set(buf); m.set(c, buf.length); buf = m; return more(); }); })(); }
        function take(k) { var o = buf.subarray(0, k); buf = buf.subarray(k); return o; }
        // header first, then frames in batches of one read (not one promise per frame, so a long book does not pile up memory)
        function step() {
          return D.exRead(pt.job, pt.name, pos, 262144).then(function (c) {
            if (!c.length) { if (!hdr) throw Object.assign(new Error('empty part'), { code: 'invalid' }); if (buf.length) throw Object.assign(new Error('truncated part'), { code: 'invalid' }); return; }
            pos += c.length; var m = new Uint8Array(buf.length + c.length); m.set(buf); m.set(c, buf.length); buf = m;
            var ws = [], go = Promise.resolve();
            if (!hdr && buf.length >= 4) { var hl = new DataView(buf.buffer, buf.byteOffset, 4).getUint32(0, true); if (buf.length >= 4 + hl) { var hm = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + hl))); buf = buf.subarray(4 + hl); hdr = true;
              if (!meta) { meta = hm; mux = hm.fmt === 'm4a' ? M4A(sink, hm.rate, new Uint8Array(hm.asc).buffer) : Ogg(sink, hm.rate); go = mux.begin(); } else if (hm.fmt !== meta.fmt || hm.rate !== meta.rate) throw Object.assign(new Error('parts use different formats'), { code: 'invalid' }); } }
            return go.then(function () {
              while (hdr && buf.length >= 8) { var v = new DataView(buf.buffer, buf.byteOffset, 8), len = v.getUint32(0, true), d = v.getUint32(4, true); if (buf.length < 8 + len) break; ws.push(mux.frame(buf.slice(8, 8 + len), d)); buf = buf.subarray(8 + len); frames++; }
              return Promise.all(ws);
            }).then(step);
          });
        }
        return step().then(function () { onPart && onPart(pi + 1, parts.length); });
      });
    });
    return p.then(function () { if (!mux) throw Object.assign(new Error('nothing to save'), { code: 'empty' }); return mux.finish(); }).then(function () { return { format: meta.fmt, frames: frames }; });
  };
  // where the file goes: the user picks name and place (save dialog on Windows, the system document picker on Android)
  X.sink = function (name, ext) {
    var D = root.liDesk && root.liDesk.expOpen ? root.liDesk : null;
    if (D) return D.expOpen(name, ext).then(function (h) { if (!h) return null; return { path: h.path, write: function (u8) { return D.expWrite(h.id, u8); }, patch: function (pos, u8) { return D.expPatch(h.id, pos, u8); }, close: function (ok) { return D.expClose(h.id, ok); } }; });
    if (root.liNativeSink && root.liNativeAvail && root.liNativeAvail()) return root.liNativeSink(name, ext);
    return Promise.reject({ code: 'nosink' });
  };

  // background jobs keep the encoded frames (not a finished file): chapter files are assembled from them later
  function rawMux(raw, fmt, rate, asc) { return { begin: function () { return raw.start({ fmt: fmt, rate: rate, asc: asc ? Array.prototype.slice.call(new Uint8Array(asc)) : null }); }, frame: function (u, d) { return raw.frame(u, d || 0); }, finish: function () { return raw.end(); } }; }
  // run({ sink, sr, synth(text) -> {pcm, sr}, next() -> Promise<{text}|null>, total, onProgress(done, total), signal, gap, unitGap })
  // o.want = 'wav' only when the user chose it; o.pick = result of pickFormat (or it is asked here)
  // result: { format:'m4a'|'ogg'|'wav', seconds, pieces, partial?:true, error? }
  X.run = function (o) {
    var done = 0, bytes = 0, aborted = false, firstSr = 0, enc = null, mux = null, outSr = 0, fmt = 'wav', pend = [], encErr = null, ts = 0, secs = 0, failErr = null;
    function check() { if (o.signal && o.signal.aborted) { aborted = true; throw Object.assign(new Error('cancelled'), { code: 'abort' }); } }
    function silence(sec) { return new Float32Array(Math.round(sec * (outSr || firstSr || 24000))); }
    function pushPcm(f) {
      secs += f.length / (firstSr || 24000);
      if (fmt !== 'wav') {
        var g = resample(f, firstSr, outSr), p = Promise.resolve(), step = outSr * 2;
        for (var i = 0; i < g.length; i += step) (function (part) { p = p.then(function () { return waitQ().then(function () { enc.encode(new root.AudioData({ format: 'f32', sampleRate: outSr, numberOfFrames: part.length, numberOfChannels: 1, timestamp: Math.round(ts / outSr * 1e6), data: part })); ts += part.length; return drain(); }); }); })(g.subarray(i, Math.min(g.length, i + step)));
        return p;
      }
      var b = pcm16(f); bytes += b.length; return o.sink.write(b);
    }
    function waitQ() { return new Promise(function (ok) { (function w() { if (encErr || enc.encodeQueueSize < 8) ok(); else setTimeout(w, 15); })(); }); }
    function drain() { if (encErr) return Promise.reject(encErr); var a = pend; pend = []; return a.reduce(function (p, x) { return p.then(function () { return mux.frame(x.u, x.d); }); }, Promise.resolve()); }
    function begin(sr) {
      firstSr = sr; return (o.pick ? Promise.resolve(o.pick) : X.pickFormat(sr, o.want)).then(function (r) {
        if (!r) throw Object.assign(new Error('no audio compressor on this device'), { code: 'nocodec' });
        if (r.fmt === 'wav') { fmt = 'wav'; outSr = sr; return o.sink.write(wavHeader(sr, 0)); }
        fmt = r.fmt; outSr = r.rate; var asc = null, isAac = fmt === 'm4a';
        return new Promise(function (ok, no) {
          enc = new root.AudioEncoder({ output: function (ch, meta) {
            var u = new Uint8Array(ch.byteLength); ch.copyTo(u);
            if (isAac && meta && meta.decoderConfig && meta.decoderConfig.description && !asc) { asc = meta.decoderConfig.description; mux = o.raw ? rawMux(o.raw, 'm4a', outSr, asc) : M4A(o.sink, outSr, asc); mux.begin().then(function () { pend.push({ u: u, d: ch.duration }); ok(); }, no); }
            else pend.push({ u: u, d: ch.duration });
          }, error: function (e) { encErr = e; no(e); } });
          enc.configure({ codec: isAac ? 'mp4a.40.2' : 'opus', sampleRate: outSr, numberOfChannels: 1, bitrate: r.bitrate || (isAac ? X.BR.aac : X.BR.opus) });
          if (!isAac) { mux = o.raw ? rawMux(o.raw, 'ogg', outSr, null) : Ogg(o.sink, outSr); mux.begin().then(ok, no); return; }
          // AAC: the first encoded frame carries the decoder config; feed a short silence to get it, then continue normally
          var z = new Float32Array(outSr / 5); enc.encode(new root.AudioData({ format: 'f32', sampleRate: outSr, numberOfFrames: z.length, numberOfChannels: 1, timestamp: 0, data: z })); ts += z.length; enc.flush().catch(no);
        }).then(function () { return drain(); });
      });
    }
    function piece(text) {
      var parts = NT.chunks(text, 220), p = Promise.resolve();
      parts.forEach(function (c) {
        p = p.then(function () {
          check(); var t = text.slice(c.s, c.e);
          var pace = o.pace ? o.pace() : null;
          function go(k) { return Promise.resolve().then(function () { return o.synth(t); }).catch(function (e) { if (k < 1) return go(k + 1); throw e; }); }
          return Promise.resolve(pace).then(function () { return go(0); }).then(function (r) {
            if (!r || !r.pcm || !r.pcm.length) { if (r && (r.empty || !/[\p{L}\p{N}]/u.test(t))) return; throw new Error('empty audio'); }
            var go2 = firstSr ? Promise.resolve() : begin(r.sr); return go2.then(function () { return pushPcm(r.pcm); }).then(function () { return pushPcm(silence(o.gap || 0.16)); });
          });
        });
      }); return p;
    }
    function loop() {
      check(); return o.next().then(function (u) {
        if (!u) return; return piece(u.text).then(function () { done++; o.onProgress && o.onProgress(done, o.total || 0); return pushPcm(silence(o.unitGap || 0.45)); }).then(loop);
      });
    }
    function finish() {
      if (!firstSr) return Promise.reject(Object.assign(new Error('nothing was spoken'), { code: 'empty' }));
      var p = fmt !== 'wav' ? enc.flush().then(function () { return drain(); }).then(function () { return mux.finish(); }) : (o.sink.patch ? o.sink.patch(0, wavHeader(firstSr, bytes)) : Promise.resolve());
      return p.then(function () { try { enc && enc.close(); } catch (e) {} return { format: fmt, seconds: Math.round(secs), pieces: done }; });
    }
    return loop().then(finish, function (e) {
      if (e && e.code === 'abort') throw e;
      failErr = e; // keep what was already made: close the file as a valid, shorter file and report where it stopped
      if (!firstSr) throw e;
      return finish().then(function (r) { r.partial = true; r.error = String(e && e.message || e).slice(0, 160); r.at = done; return r; });
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
