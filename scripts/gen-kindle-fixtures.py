#!/usr/bin/env python3
"""SYNTHETIC Kindle-format fixtures written from the public PalmDB/MOBI layout (no user files, no DRM, no third-party converter).
MOBI6 (uncompressed and PalmDOC-compressed), the same container saved as .prc and .azw, and a DRM-flagged copy.
Output: /tmp/kf/*.  Real KF8/AZW3 needs Calibre/kindlegen (not available here): see gen_kf8 below for the hand-written minimal KF8."""
import struct, os, sys
OUT = '/tmp/kf'; os.makedirs(OUT, exist_ok=True)
PNG = bytes.fromhex('89504e470d0a1a0a0000000d49484452000000020000000208060000007300b0bd0000001249444154789c63fccfc0f0dfc0c8c0c0c0000009e6012f4d42ad4e0000000049454e44ae426082') if False else None
import base64
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP8z8Dwn4GBgYEBAAkGAQEJvLhkAAAAAElFTkSuQmCC')

def palmdoc_compress(data):
    out = bytearray(); i = 0
    while i < len(data):
        c = data[i]
        if 0x09 <= c <= 0x7f or c == 0: out.append(c); i += 1
        else:
            j = i; chunk = bytearray()
            while j < len(data) and len(chunk) < 8 and not (0x09 <= data[j] <= 0x7f or data[j] == 0): chunk.append(data[j]); j += 1
            out.append(len(chunk)); out += chunk; i = j
    return bytes(out)

def records_of(text, size=4096):
    recs = []; i = 0
    while i < len(text):
        j = min(len(text), i + size)
        while j < len(text) and (text[j] & 0xC0) == 0x80: j -= 1   # never split a UTF-8 character
        recs.append(text[i:j]); i = j
    return recs

def build(path, ptype=b'BOOK', compress=False, encrypt=0, title='Synthetic Kindle Book', author='Test Author', lang=b'ar'):
    ch1 = '<h1>الفصل الأول</h1><p>نص عربي مُشكَّل: بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ مع كلمات English مختلطة.</p><p><img recindex="00001" alt="pic"/></p><p><a filepos=@@@@@@@@@@>اذهب إلى الفصل الثاني</a></p>'
    ch2 = '<h1>الفصل الثاني</h1><p>فقرة في الفصل الثاني. Second chapter marker CH2.</p>'
    ch3 = '<h1>Chapter Three</h1><p>Latin text in the last chapter. Marker CH3.</p>'
    head = '<html><head><guide></guide></head><body>'
    pre = head + ch1; sep = '<mbp:pagebreak/>'
    pos2 = len((pre + sep).encode('utf-8'))
    text = (pre + sep + ch2 + sep + ch3 + '</body></html>').replace('@@@@@@@@@@', '%010d' % pos2).encode('utf-8')
    assert text[pos2:pos2 + 4] == b'<h1>'
    trs = records_of(text); data = [palmdoc_compress(r) if compress else r for r in trs]
    exth_items = [(100, author.encode()), (503, title.encode()), (524, lang)]
    exth = b''.join(struct.pack('>II', t, 8 + len(v)) + v for t, v in exth_items); exth = b'EXTH' + struct.pack('>II', 12 + len(exth), len(exth_items)) + exth
    while len(exth) % 4: exth += b'\0'
    tbytes = title.encode()
    n_text = len(data); first_img = n_text + 1
    mobi = bytearray(232)
    mobi[0:4] = b'MOBI'; struct.pack_into('>I', mobi, 4, 232); struct.pack_into('>I', mobi, 8, 2); struct.pack_into('>I', mobi, 12, 65001); struct.pack_into('>I', mobi, 16, 1234)
    struct.pack_into('>I', mobi, 20, 6)
    for off in range(24, 64, 4): struct.pack_into('>I', mobi, off, 0xffffffff)
    struct.pack_into('>I', mobi, 64, n_text + 1)                    # first non-book record
    title_off = 16 + 232 + len(exth); struct.pack_into('>II', mobi, 68, title_off, len(tbytes))
    mobi[78] = 0; mobi[79] = 1                                      # locale language (0x0d = Arabic is not required by the reader)
    struct.pack_into('>I', mobi, 92, first_img)                     # resource start (offset 108 of record 0)
    struct.pack_into('>I', mobi, 96, 0xffffffff); struct.pack_into('>I', mobi, 100, 0)
    struct.pack_into('>I', mobi, 112, 0x40)                         # EXTH flag (offset 128)
    struct.pack_into('>I', mobi, 224, 0)                            # trailing flags (offset 240)
    struct.pack_into('>I', mobi, 228, 0xffffffff)                   # INDX (offset 244)
    pd = struct.pack('>HHIHHHH', 2 if compress else 1, 0, len(text), n_text, 4096, encrypt, 0)
    rec0 = pd + bytes(mobi) + exth + tbytes + b'\0' * 8
    recs = [rec0] + data + [PNG]
    name = title.encode()[:31].ljust(32, b'\0')
    hdr = name + struct.pack('>HHIIIIII4s4sIIH', 0, 0, 0, 0, 0, 0, 0, 0, ptype, b'MOBI', 0, 0, len(recs))
    hdr = name + struct.pack('>HH', 0, 0) + struct.pack('>III', 0, 0, 0) + struct.pack('>III', 0, 0, 0) + ptype + b'MOBI' + struct.pack('>IIH', 2 * len(recs) + 1, 0, len(recs))
    assert len(hdr) == 78, len(hdr)
    off = 78 + 8 * len(recs) + 2; table = b''
    for i, r in enumerate(recs): table += struct.pack('>I', off) + bytes([0]) + struct.pack('>I', 2 * i)[1:]; off += len(r)
    open(path, 'wb').write(hdr + table + b'\0\0' + b''.join(recs))


# ---- minimal KF8 (AZW3): skeleton/fragment indexes, NCX, FDST, image resource. Uncompressed text, no DRM, no fonts.
def vl(v):
    g = []
    while True:
        g.insert(0, v & 0x7f); v >>= 7
        if not v: break
    g[-1] |= 0x80
    return bytes(g)
def tagx(tags):
    body = b''.join(bytes(t) for t in tags)
    return b'TAGX' + struct.pack('>II', 12 + len(body), 1) + body
def indx_pair(entries, tagx_bytes, ncncx=0):
    """entries: list of (name, ctrl_byte, values_bytes). Returns [header_record, data_record]."""
    data = b'INDX' + struct.pack('>I', 0xC0) + struct.pack('>I', 1) + b'\0' * (0xC0 - 12)
    body = b''; offs = []
    for name, ctrl, vals in entries:
        offs.append(0xC0 + len(body)); nb = name.encode(); body += bytes([len(nb)]) + nb + bytes([ctrl]) + vals
    idxt_off = 0xC0 + len(body); pad = (-idxt_off) % 4; body += b'\0' * pad; idxt_off += pad
    idxt = b'IDXT' + b''.join(struct.pack('>H', o) for o in offs)
    rec = bytearray(data + body + idxt); struct.pack_into('>I', rec, 20, idxt_off); struct.pack_into('>I', rec, 24, len(entries)); struct.pack_into('>I', rec, 28, 65001)
    hdr = bytearray(b'INDX' + struct.pack('>I', 0xC0) + b'\0' * (0xC0 - 8)); struct.pack_into('>I', hdr, 24, 1); struct.pack_into('>I', hdr, 28, 65001); struct.pack_into('>I', hdr, 36, len(entries)); struct.pack_into('>I', hdr, 52, ncncx)
    return [bytes(hdr) + tagx_bytes, bytes(rec)]
def cncx(strings):
    out = b''; keys = []
    for t in strings: keys.append(len(out)); b = t.encode(); out += vl(len(b)) + b
    return out, keys

def gen_kf8(path, encrypt=0):
    chapters = [('الفصل الأول', '<h1>الفصل الأول</h1><p>نص عربي مُشكَّل: بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ مع كلمات English مختلطة.</p><p><img src="kindle:embed:0001?mime=image/png" alt="pic"/></p><p><a href="kindle:pos:fid:0001:off:0000000000">اذهب إلى الفصل الثاني</a></p>'),
                ('الفصل الثاني', '<h1>الفصل الثاني</h1><p>فقرة في الفصل الثاني. Second chapter marker CH2.</p>'),
                ('Chapter Three', '<h1>Chapter Three</h1><p>Latin text in the last chapter. Marker CH3.</p>')]
    raw = b''; skels = []; frags = []
    for i, (t, body) in enumerate(chapters):
        head = ('<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>%s</title></head><body>' % t).encode()
        skel = head + b'</body></html>'; fr = body.encode('utf-8')
        skels.append((len(raw), len(skel), len(head))); frags.append((len(fr))); raw += skel + fr
    textrecs = records_of(raw); T = len(textrecs)
    tsk = tagx([(1, 1, 1, 0), (6, 2, 2, 0), (0, 0, 0, 1)])
    skel_entries = [('SKEL%07d' % i, 3, vl(1) + vl(o) + vl(l)) for i, (o, l, h) in enumerate(skels)]
    tfr = tagx([(2, 1, 1, 0), (4, 1, 2, 0), (6, 2, 4, 0), (0, 0, 0, 1)])
    cn_frag, kf = cncx(["P-//*[@aid='%04d']" % i for i in range(3)])
    frag_entries = [('%010d' % (o + h), 7, vl(kf[i]) + vl(i) + vl(0) + vl(frags[i])) for i, (o, l, h) in enumerate(skels)]
    tnc = tagx([(1, 1, 1, 0), (2, 1, 2, 0), (3, 1, 4, 0), (4, 1, 8, 0), (6, 2, 16, 0), (0, 0, 0, 1)])
    cn_ncx, kn = cncx([t for t, _ in chapters])
    ncx_entries = [('%03d' % i, 0x1F, vl(skels[i][0]) + vl(skels[i][1]) + vl(kn[i]) + vl(0) + vl(i) + vl(0)) for i in range(3)]
    fdst = b'FDST' + struct.pack('>II', 12, 1) + struct.pack('>II', 0, len(raw))
    recs = [None] + textrecs
    fdst_i = len(recs); recs.append(fdst)
    skel_i = len(recs); recs += indx_pair(skel_entries, tsk)
    frag_i = len(recs); recs += indx_pair(frag_entries, tfr, 1); recs.append(cn_frag)
    ncx_i = len(recs); recs += indx_pair(ncx_entries, tnc, 1); recs.append(cn_ncx)
    res_i = len(recs); recs.append(PNG)
    title = 'Synthetic KF8 Book'; author = 'Test Author'
    exth_items = [(100, author.encode()), (503, title.encode()), (524, b'ar')]
    exth = b''.join(struct.pack('>II', t, 8 + len(v)) + v for t, v in exth_items); exth = b'EXTH' + struct.pack('>II', 12 + len(exth), len(exth_items)) + exth
    while len(exth) % 4: exth += b'\0'
    mobi = bytearray(264); mobi[0:4] = b'MOBI'; struct.pack_into('>I', mobi, 4, 264); struct.pack_into('>I', mobi, 8, 2); struct.pack_into('>I', mobi, 12, 65001); struct.pack_into('>I', mobi, 20, 8)
    for off in range(24, 64, 4): struct.pack_into('>I', mobi, off, 0xffffffff)
    struct.pack_into('>I', mobi, 64, T + 1); tb = title.encode(); struct.pack_into('>II', mobi, 68, 16 + 264 + len(exth), len(tb)); mobi[79] = 1
    struct.pack_into('>I', mobi, 92, res_i); struct.pack_into('>I', mobi, 112, 0x40)
    struct.pack_into('>I', mobi, 176, fdst_i); struct.pack_into('>I', mobi, 180, 1)          # fdst (abs 192), numFdst (196)
    struct.pack_into('>I', mobi, 224, 0); struct.pack_into('>I', mobi, 228, ncx_i)           # trailing flags (240), NCX INDX (244)
    struct.pack_into('>I', mobi, 232, frag_i); struct.pack_into('>I', mobi, 236, skel_i); struct.pack_into('>I', mobi, 244, 0xffffffff)   # frag (248), skel (252), guide (260)
    pd = struct.pack('>HHIHHHH', 1, 0, len(raw), T, 4096, encrypt, 0)
    recs[0] = pd + bytes(mobi) + exth + tb + b'\0' * 8
    name = title.encode()[:31].ljust(32, b'\0')
    hdr = name + struct.pack('>HH', 0, 0) + struct.pack('>III', 0, 0, 0) + struct.pack('>III', 0, 0, 0) + b'BOOK' + b'MOBI' + struct.pack('>IIH', 2 * len(recs) + 1, 0, len(recs))
    off = 78 + 8 * len(recs) + 2; table = b''
    for i, r in enumerate(recs): table += struct.pack('>I', off) + bytes([0]) + struct.pack('>I', 2 * i)[1:]; off += len(r)
    open(path, 'wb').write(hdr + table + b'\0\0' + b''.join(recs))
gen_kf8(OUT + '/kf8.azw3')

build(OUT + '/mobi6.mobi'); build(OUT + '/mobi6-compressed.mobi', compress=True)
build(OUT + '/book.prc'); build(OUT + '/book.azw', compress=True)
build(OUT + '/drm.azw', encrypt=2)
print('written', sorted(os.listdir(OUT)))
