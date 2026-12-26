import JSZip from 'jszip';
import iconv from 'iconv-lite';
import crypto from 'node:crypto';
import { L, esc } from './lib/samples.mjs';
import { swatch } from './lib/png.mjs';
const K = (id, n) => `qx${id.replace(/\W/g, '').slice(0, 6)}${n}`;
const D = new Date(0);

// ---------------- HTML ----------------
export function html(id, lang, opts = {}) {
  const T = L[lang], k = (n) => K(id, n);
  const head = `<meta charset="utf-8"><title>${esc(T.title)} ${id}</title><style>body{font-family:Georgia,serif;max-width:40em;margin:2em auto;background:#fffdf5}h1{color:#124}.pubmark{color:#a00;font-size:1.2em}table{border-collapse:collapse}td,th{border:1px solid #444;padding:3px 8px}</style>`;
  const hostile = opts.hostile ? `<script>document.title='pwned';window.__ran=1</script><p onclick="window.__clicked=1">click ${k('CLK')}</p><img src="https://example.invalid/r.png" alt=""><iframe src="https://example.invalid/f"></iframe><form action="https://example.invalid/p"><input name="x"></form><meta http-equiv="refresh" content="5;url=https://example.invalid/"><a href="javascript:void(0)">js</a><link rel="stylesheet" href="https://example.invalid/s.css">` : '';
  const body = `<h1>${T.h1} ${k('H1')}</h1><p class="pubmark">${T.p(k('P1'))}</p><h2>${T.h2} ${k('H2')}</h2><p>${T.p(k('P2'))} <a href="#t1">internal</a> <a href="https://example.org/">external</a></p><ul><li>${T.li(k('L1'))}</li><li>${T.li(k('L2'))}</li></ul><blockquote>${T.quote(k('Q1'))}</blockquote><table><tr><th colspan="2">${T.h3}</th></tr><tr><td>${k('T1')}</td><td>${k('T2')}</td></tr></table><p id="t1">${T.p(k('P3'))}</p>${hostile}`;
  const exp = { phrases: ['H1', 'P1', 'H2', 'P2', 'L1', 'L2', 'Q1', 'T1', 'T2', 'P3'].concat(opts.hostile ? ['CLK'] : []).map(k), headings: 3, listItems: 2, blockquotes: 1, tables: 1, intLinks: 1, extLinks: 1, publisherCss: 'pubmark', rtl: T.dir === 'rtl', hostile: !!opts.hostile, byteIdentical: true };
  const full = `<!DOCTYPE html><html lang="${T.lang}" dir="${T.dir}"><head>${head}</head><body>${body}</body></html>`;
  return { buf: Buffer.from(full, 'utf8'), exp };
}
// app-template-like page (marker used by the app's own trusted pages)
export function htmlTemplate() {
  const full = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Template qxtpl0</title></head><body><nav><ul id="toc-list"><li><a href="#a">A</a></li></ul></nav><script type="application/json" id="li-orig-data">{"a":1}</script><main id="a"><h1>Template qxtpl1</h1><p>Body qxtpl2</p></main><script>window.__tplRan=1</script></body></html>`;
  return { buf: Buffer.from(full), exp: { phrases: ['qxtpl1', 'qxtpl2'], template: true, byteIdentical: true } };
}

// ---------------- TXT ----------------
export function txt(id, lang, enc) {
  const T = L[lang], k = (n) => K(id, n);
  const text = [`# ${T.title} ${k('TITLE')}`, '', `${T.h1} ${k('H1')}`, '', T.p(k('P1')), T.p(k('P1b')), '', '- ' + T.li(k('L1')), '- ' + T.li(k('L2')), '', '> ' + T.quote(k('Q1')), '', T.poem1(k('V')), T.poem2(k('V')), '', `${T.h2} ${k('H2')}`, '', T.p(k('P2'))].join(enc === 'crlf' ? '\r\n' : '\n');
  let buf;
  if (enc === 'win1256') buf = iconv.encode(text, 'win1256');
  else if (enc === 'latin1') buf = iconv.encode(text, 'latin1');
  else if (enc === 'bom') buf = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(text, 'utf8')]);
  else buf = Buffer.from(text, 'utf8');
  return { buf, exp: { phrases: ['TITLE', 'H1', 'P1', 'P1b', 'L1', 'L2', 'Q1', 'V', 'H2', 'P2'].map(k), headings: 3, listItems: 2, blockquotes: 1, poemLines: 2, chapters: 2, encoding: enc || 'utf8', rtl: T.dir === 'rtl', structure: 'one-line-per-paragraph with blank-line separated blocks; poem lines must stay separate lines' } };
}
export function txtOneLinePerPara(id) {
  const T = L.en, k = (n) => K(id, n);
  return { buf: Buffer.from(Array.from({ length: 30 }, (_, i) => T.p(k('P' + i))).join('\n') + '\n', 'utf8'), exp: { phrases: Array.from({ length: 30 }, (_, i) => k('P' + i)), paragraphs: 30 } };
}
export function txtMultiLang(id) {
  const k = (n) => K(id, n), out = [];
  for (const l of ['fr', 'es', 'it', 'id', 'ar']) out.push(L[l].h1 + ' ' + k('H' + l), '', L[l].p(k('P' + l)), '');
  return { buf: Buffer.from(out.join('\n'), 'utf8'), exp: { phrases: ['fr', 'es', 'it', 'id', 'ar'].flatMap((l) => [k('H' + l), k('P' + l)]), headings: 5 } };
}

// ---------------- Markdown ----------------
export function md(id, lang, opts = {}) {
  const T = L[lang], k = (n) => K(id, n);
  const s = [opts.front ? `---\ntitle: ${T.title} ${k('FM')}\nauthor: Synthetic\ntags: [a, b]\n---\n` : '', `# ${T.title} ${k('H1')}`, `## ${T.h2} ${k('H2')}`, `### ${T.h3} ${k('H3')}`, '#### h4 ' + k('H4'), '##### h5 ' + k('H5'), '###### h6 ' + k('H6'), '',
    `${T.p(k('P1'))} **bold ${k('B')}** and *italic ${k('I')}* and ~~strike ${k('S')}~~ and \`code ${k('C')}\` and [link](https://example.org/) and ![img](pic.png "t")`, '',
    '1. ' + T.li(k('O1')), '2. ' + T.li(k('O2')), '   - nested ' + k('NB'), '   - nested2', '', '- ' + T.li(k('U1')), '- ' + T.li(k('U2')), '', '> ' + T.quote(k('Q1')), '> > nested quote ' + k('Q2'), '',
    '```js\nconst x = 1; // ' + k('CB') + '\n```', '', '| a | b |', '|---|---|', `| ${k('T1')} | ${k('T2')} |`, '', '---', '', 'Setext heading ' + k('SH'), '=====', '',
    opts.hostile ? `<script>alert(1)</script> <img src=x onerror="alert(2)"> <a href="javascript:alert(3)">js</a> <iframe src="https://example.invalid"></iframe> <b>safe html ${k('HB')}</b>` : `<b>raw html ${k('HB')}</b>`, ''].join('\n');
  return { buf: Buffer.from(s, 'utf8'), exp: { phrases: ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P1', 'B', 'I', 'S', 'C', 'O1', 'O2', 'NB', 'U1', 'U2', 'Q1', 'Q2', 'CB', 'T1', 'T2', 'SH', 'HB'].concat(opts.front ? ['FM'] : []).map(k), headings: 7, listItems: 6, blockquotes: 2, tables: 1, images: 1, extLinks: 1, bold: 1, italic: 1, strike: 1, inlineCode: 1, codeBlock: 1, hostile: !!opts.hostile, frontMatter: !!opts.front, rtl: T.dir === 'rtl' } };
}

// ---------------- FB2 ----------------
export function fb2(id, lang, opts = {}) {
  const T = L[lang], k = (n) => K(id, n), png = swatch(7).toString('base64'), cov = swatch(2, 200, 300).toString('base64');
  const s = `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><genre>prose</genre><author><first-name>Syn</first-name><last-name>Author</last-name></author><book-title>${esc(T.title)} ${id}</book-title><annotation><p>Annotation ${k('ANN')}</p></annotation><lang>${T.lang}</lang><coverpage><image l:href="#cover.png"/></coverpage></title-info><document-info><author><nickname>x</nickname></author><date>2020-01-01</date><id>${id}</id><version>1.0</version></document-info><publish-info><book-name>Pub</book-name><publisher>P</publisher><year>2020</year></publish-info></description>
<body><title><p>${T.title} ${k('T')}</p></title><epigraph><p>${T.quote(k('EP'))}</p><text-author>Author ${k('EPA')}</text-author></epigraph>
<section><title><p>${T.h1} ${k('H1')}</p></title><p>${T.p(k('P1'))}<a l:href="#n1" type="note">[1]</a> <a l:href="https://example.org/">ext</a> <a l:href="#s2">internal</a></p><p><strong>bold ${k('B')}</strong> <emphasis>em ${k('I')}</emphasis> <strikethrough>st</strikethrough> H<sub>2</sub>O x<sup>2</sup></p><image l:href="#pic.png"/>
<section id="s2"><title><p>${T.h2} ${k('H2')}</p></title><p>${T.p(k('P2'))}</p><poem><title><p>Poem ${k('PT')}</p></title><stanza><v>${T.poem1(k('V'))}</v><v>${T.poem2(k('V'))}</v></stanza><stanza><v>${k('V3')}</v><v>${k('V4')}</v></stanza><text-author>Poet</text-author></poem><cite><p>${T.quote(k('CITE'))}</p></cite><table><tr><th>H1</th><th>H2</th></tr><tr><td>${k('T1')}</td><td>${k('T2')}</td></tr></table></section></section></body>
<body name="notes"><section id="n1"><title><p>1</p></title><p>${T.note(k('N1'))}</p></section></body>
<binary id="cover.png" content-type="image/png">${cov}</binary><binary id="pic.png" content-type="image/png">${png}</binary></FictionBook>`;
  const exp = { phrases: ['ANN', 'T', 'EP', 'EPA', 'H1', 'P1', 'B', 'I', 'H2', 'P2', 'PT', 'V', 'V3', 'V4', 'CITE', 'T1', 'T2', 'N1'].map(k), headings: 3, images: 1, cover: true, notes: 1, tables: 1, poemLines: 4, blockquotes: 2, extLinks: 1, intLinks: 1, chapters: 1, rtl: T.dir === 'rtl' };
  return { buf: Buffer.from(opts.malformed ? s.slice(0, s.length - 200) : s, 'utf8'), exp: opts.malformed ? { malformed: true, phrases: [] } : exp };
}

// ---------------- CBZ ----------------
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export async function cbz(id, opts = {}) {
  const names = opts.names || ['p1.png', 'p2.png', 'p10.png', 'p3.png'], z = new JSZip(), shas = {};
  const n = opts.count || names.length;
  const mk = (i) => swatch(i * 11 + 1, 160, 240);
  const list = opts.count ? Array.from({ length: n }, (_, i) => `page${String(i + 1).padStart(3, '0')}.png`) : names;
  list.forEach((nm, i) => { const num = Number(/(\d+)/.exec(nm)[1]); const b = mk(num); shas[nm] = sha(b); z.file(nm, b, { date: D, compression: 'STORE' }); });
  if (opts.info) z.file('ComicInfo.xml', `<?xml version="1.0"?><ComicInfo><Title>${opts.info.title}</Title><Series>${opts.info.series}</Series><Number>${opts.info.number}</Number><Manga>${opts.info.manga}</Manga><Writer>W</Writer><Summary>S</Summary><PageCount>${list.length}</PageCount></ComicInfo>`, { date: D });
  z.file('__MACOSX/._junk', 'x', { date: D }); z.file('Thumbs.db', 'x', { date: D });
  const natural = [...list].sort(new Intl.Collator([], { numeric: true, sensitivity: 'base' }).compare);
  return { buf: await z.generateAsync({ type: 'nodebuffer' }), exp: { pages: natural.map((nm) => shas[nm]), pageCount: list.length, comicInfo: opts.info || null, direction: opts.info && /RightToLeft/.test(opts.info.manga) ? 'rtl' : 'ltr', phrases: [] } };
}

// ---------------- MOBI / AZW / PRC (MOBI 6, PalmDOC, no compression) ----------------
// Test-only writer: enough of the format for foliate's mobi.js. Not a general MOBI producer; KF8/AZW3 is not generated.
export function mobi6(id, lang, opts = {}) {
  const T = L[lang], k = (n) => K(id, n), img = swatch(4, 120, 80);
  const text = Buffer.from(`<html><head><guide></guide></head><body><h1>${T.h1} ${k('H1')}</h1><p>${T.p(k('P1'))}</p><p><b>bold ${k('B')}</b> <i>it ${k('I')}</i></p><img recindex="00001" alt="pic"/><ul><li>${T.li(k('L1'))}</li></ul><blockquote>${T.quote(k('Q1'))}</blockquote><mbp:pagebreak/><h1>${T.h2} ${k('H2')}</h1><p>${T.p(k('P2'))}</p><table><tr><td>${k('T1')}</td><td>${k('T2')}</td></tr></table></body></html>`, 'utf8');
  const RS = 4096, recs = []; for (let o = 0; o < text.length; o += RS) recs.push(text.subarray(o, o + RS));
  const title = Buffer.from(`${T.title} ${id}`, 'utf8'), exth = (() => { const items = [[100, Buffer.from('Synthetic Author')], [503, title], [524, Buffer.from(T.lang)]]; let len = 12 + items.reduce((a, [, d]) => a + 8 + d.length, 0); const pad = (4 - (len % 4)) % 4, b = Buffer.alloc(len + pad); b.write('EXTH', 0); b.writeUInt32BE(len + pad, 4); b.writeUInt32BE(items.length, 8); let o = 12; for (const [t, d] of items) { b.writeUInt32BE(t, o); b.writeUInt32BE(8 + d.length, o + 4); d.copy(b, o + 8); o += 8 + d.length; } return b; })();
  const hdrLen = 232, r0 = Buffer.alloc(16 + hdrLen + exth.length + title.length + 2);
  r0.writeUInt16BE(1, 0); r0.writeUInt32BE(text.length, 4); r0.writeUInt16BE(recs.length, 8); r0.writeUInt16BE(RS, 10); r0.writeUInt16BE(opts.drm ? 2 : 0, 12);
  r0.write('MOBI', 16); r0.writeUInt32BE(hdrLen, 20); r0.writeUInt32BE(2, 24); r0.writeUInt32BE(65001, 28); r0.writeUInt32BE(1234, 32); r0.writeUInt32BE(6, 36);
  for (let o = 40; o < 80; o += 4) r0.writeUInt32BE(0xFFFFFFFF, o); r0.writeUInt32BE(recs.length + 2, 80);
  r0.writeUInt32BE(16 + hdrLen + exth.length, 84); r0.writeUInt32BE(title.length, 88); r0.writeUInt32BE(0x09, 92); r0.writeUInt32BE(6, 104);
  r0.writeUInt32BE(recs.length + 1, 108); r0.writeUInt32BE(0x40, 128); r0.writeUInt32BE(0xFFFFFFFF, 168); r0.writeUInt16BE(1, 192); r0.writeUInt16BE(recs.length, 194);
  r0.writeUInt32BE(0xFFFFFFFF, 244); exth.copy(r0, 16 + hdrLen); title.copy(r0, 16 + hdrLen + exth.length);
  const all = [r0, ...recs, img], n = all.length, hdr = Buffer.alloc(78 + n * 8 + 2);
  hdr.write(`mobi_${id}`.slice(0, 31), 0); hdr.write('BOOK', 60); hdr.write('MOBI', 64); hdr.writeUInt32BE(2 * n - 1, 68); hdr.writeUInt16BE(n, 76);
  let off = hdr.length; all.forEach((b, i) => { hdr.writeUInt32BE(off, 78 + i * 8); hdr.writeUInt32BE(i * 2, 78 + i * 8 + 4); off += b.length; });
  return { buf: Buffer.concat([hdr, ...all]), exp: opts.drm ? { drm: true, phrases: [] } : { phrases: ['H1', 'P1', 'B', 'I', 'L1', 'Q1', 'H2', 'P2', 'T1', 'T2'].map(k), headings: 2, images: 1, listItems: 1, blockquotes: 1, tables: 1, chapters: 2, rtl: T.dir === 'rtl' } };
}
