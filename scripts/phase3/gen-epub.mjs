import JSZip from 'jszip';
import { L, esc } from './lib/samples.mjs';
import { swatch } from './lib/png.mjs';
const D = new Date(0);
const zipOf = async (files) => { const z = new JSZip(); for (const [n, c, o] of files) z.file(n, c, { date: D, ...(o || {}) }); return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/epub+zip' }); };
const CSS = `.pubmark{color:#a00;font-size:1.2em;font-family:Georgia,serif}p{text-indent:1em;margin:0 0 .4em}.poem p{text-indent:0;margin:0;font-style:italic}.sc{font-variant:small-caps}table{border-collapse:collapse}td,th{border:1px solid #444;padding:2px 6px}`;
const xhtml = (lang, dir, title, body, extra = '') => `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}" dir="${dir}"><head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/>${extra}</head><body>${body}</body></html>`;

// id: fixture id, lang: main language, v: 2|3, opts.fixed, opts.second: language of chapter 3 (different lang/dir section)
export async function epub(id, lang, v, opts = {}) {
  const T = L[lang], O = L[opts.second || 'en'], k = (n) => `qx${id.replace(/\W/g, '').slice(0, 6)}${n}`;
  const files = [['mimetype', 'application/epub+zip', { compression: 'STORE' }],
    ['META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`]];
  const img = swatch(3);
  files.push(['OEBPS/style.css', CSS], ['OEBPS/images/fig1.png', img], ['OEBPS/images/cover.png', swatch(9, 300, 450)]);
  const ch1 = `<h1 id="c1">${T.h1} ${k('H1')}</h1><p class="pubmark">${T.p(k('P1'))}<a epub:type="noteref" href="notes.xhtml#n1" id="r1"><sup>1</sup></a></p><p>${T.p(k('P2'))} <a href="ch2.xhtml#sec2">${T.h2}</a> <a href="https://example.org/">example.org</a></p><figure><img src="images/fig1.png" alt="fig"/><figcaption>${T.cap(k('CAP'))}</figcaption></figure><ul><li>${T.li(k('L1'))}</li><li>${T.li(k('L2'))}</li></ul><blockquote><p>${T.quote(k('Q1'))}</p></blockquote>`;
  const ch2 = `<h1 id="c2">${T.h2} ${k('H2')}</h1><h2 id="sec2">${T.h3} ${k('H3')}</h2><p>${T.p(k('P3'))}</p><table><tr><th colspan="2">${T.h3}</th></tr><tr><td>${k('T1')}</td><td>${k('T2')}</td></tr></table><div class="poem"><p>${T.poem1(k('V'))}</p><p>${T.poem2(k('V'))}</p></div><ol><li>${T.li(k('O1'))}</li><li>${T.li(k('O2'))}</li></ol><p><a href="ch1.xhtml#r1">back</a></p>`;
  const ch3 = `<h1 id="c3">${O.h1} ${k('H4')}</h1><p>${O.p(k('P4'))}</p>`;
  const notes = `<h1>Notes</h1><aside epub:type="footnote" id="n1"><p>${T.note(k('N1'))} <a href="ch1.xhtml#r1">↩</a></p></aside>`;
  const items = [['c1', 'ch1.xhtml', ch1, T], ['c2', 'ch2.xhtml', ch2, T], ['c3', 'ch3.xhtml', ch3, O], ['notes', 'notes.xhtml', notes, T]];
  if (opts.fixed) {
    const pages = [1, 2].map((n) => `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="${T.lang}" dir="${T.dir}"><head><meta charset="utf-8"/><title>p${n}</title><meta name="viewport" content="width=800, height=1200"/><style>body{margin:0;width:800px;height:1200px;position:relative}.t{position:absolute;left:${n * 40}px;top:${n * 60}px;width:600px;font-size:28px}</style></head><body><div class="t">${T.p(k('FX' + n))}</div><img style="position:absolute;left:100px;top:600px" src="images/fig1.png" alt=""/></body></html>`);
    files.push(['OEBPS/page1.xhtml', pages[0]], ['OEBPS/page2.xhtml', pages[1]]);
  } else for (const [, f, body, lg] of items) files.push(['OEBPS/' + f, xhtml(lg.lang, lg.dir, f, body)]);
  const man = (opts.fixed ? [['p1', 'page1.xhtml'], ['p2', 'page2.xhtml']] : items.map((x) => [x[0], x[1]])).map(([i, f]) => `<item id="${i}" href="${f}" media-type="application/xhtml+xml"/>`).join('');
  const spine = (opts.fixed ? ['p1', 'p2'] : ['c1', 'c2', 'c3', 'notes']).map((i) => `<itemref idref="${i}"/>`).join('');
  const navDoc = `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>nav</title></head><body><nav epub:type="toc" id="toc"><ol><li><a href="ch1.xhtml">${T.h1} TOC-A</a></li><li><a href="ch2.xhtml">${T.h2} TOC-B</a><ol><li><a href="ch2.xhtml#sec2">${T.h3} TOC-C</a></li></ol></li><li><a href="ch3.xhtml">${O.h1} TOC-D</a></li></ol></nav></body></html>`;
  const ncx = `<?xml version="1.0" encoding="utf-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:uuid:${id}"/></head><docTitle><text>${esc(T.title)}</text></docTitle><navMap><navPoint id="n1" playOrder="1"><navLabel><text>${T.h1} TOC-A</text></navLabel><content src="ch1.xhtml"/></navPoint><navPoint id="n2" playOrder="2"><navLabel><text>${T.h2} TOC-B</text></navLabel><content src="ch2.xhtml"/><navPoint id="n3" playOrder="3"><navLabel><text>${T.h3} TOC-C</text></navLabel><content src="ch2.xhtml#sec2"/></navPoint></navPoint></navMap></ncx>`;
  if (v === 3 && !opts.fixed) files.push(['OEBPS/nav.xhtml', navDoc]);
  if (v === 2) files.push(['OEBPS/toc.ncx', ncx]);
  const fixedMeta = opts.fixed ? `<meta property="rendition:layout">pre-paginated</meta><meta property="rendition:spread">none</meta>` : '';
  const opf = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid" version="${v}.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:${id}</dc:identifier><dc:title>${esc(T.title)} ${id}</dc:title><dc:creator>Synthetic Author</dc:creator><dc:language>${T.lang}</dc:language><meta name="cover" content="cover-img"/>${fixedMeta}</metadata><manifest><item id="css" href="style.css" media-type="text/css"/><item id="fig" href="images/fig1.png" media-type="image/png"/><item id="cover-img" href="images/cover.png" media-type="image/png" properties="cover-image"/>${v === 3 && !opts.fixed ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ''}${v === 2 ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : ''}${man}</manifest><spine${v === 2 ? ' toc="ncx"' : ''}${T.dir === 'rtl' ? ' page-progression-direction="rtl"' : ''}>${spine}</spine></package>`;
  files.push(['OEBPS/content.opf', opf]);
  const ph = (n) => k(n);
  const exp = opts.fixed ? { phrases: [ph('FX1'), ph('FX2')], images: 2, chapters: 2, fixedLayout: true, rtl: T.dir === 'rtl' } :
    { phrases: ['H1', 'P1', 'P2', 'CAP', 'L1', 'L2', 'Q1', 'H2', 'H3', 'P3', 'T1', 'T2', 'V', 'O1', 'O2', 'H4', 'P4', 'N1'].map(ph), headings: 5, images: 1, extLinks: 1, intLinks: 4, notes: 1, tables: 1, listItems: 4, blockquotes: 1, poemLines: 2, tocEntries: 4, chapters: 4, publisherCss: 'pubmark', perSectionLang: [T.lang, T.lang, O.lang, T.lang], rtl: T.dir === 'rtl' };
  return { buf: await zipOf(files), exp };
}

export async function epubHostile() {
  const body = `<h1>Hostile ${'qxhost1'}</h1><p onclick="alert(1)" onmouseover="alert(2)">Text qxhost2 <a href="javascript:alert(3)">js link</a> <a href="https://example.invalid/x">ext</a></p><script>document.title='pwned'</script><iframe src="https://example.invalid/frame"></iframe><object data="https://example.invalid/o"></object><form action="https://example.invalid/post"><input name="a"/></form><img src="https://example.invalid/remote.png" alt="remote"/><svg xmlns="http://www.w3.org/2000/svg"><script>alert(4)</script><rect width="10" height="10" onload="alert(5)"/></svg><p style="position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:99999;background:red">cover qxhost3</p>`;
  const css = `@import url(https://example.invalid/a.css);body{position:fixed;background:url(https://example.invalid/bg.png)}*{display:none !important}`;
  const files = [['mimetype', 'application/epub+zip', { compression: 'STORE' }], ['META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`],
    ['OEBPS/style.css', css], ['OEBPS/ch1.xhtml', xhtml('en', 'ltr', 'h', body)],
    ['OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="u" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="u">x</dc:identifier><dc:title>Hostile</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/></manifest><spine><itemref idref="c1"/></spine></package>`]];
  return { buf: await zipOf(files), exp: { phrases: ['qxhost1', 'qxhost2', 'qxhost3'], hostile: true } };
}
// Archive abuse: path traversal names, and a highly compressible entry. Kept moderate so a baseline run cannot exhaust CI memory.
export async function epubZipSlip() {
  const base = await epub('zipslip', 'en', 3);
  const z = await JSZip.loadAsync(base.buf);
  z.file('../../evil.txt', 'evil', { date: D }); z.file('OEBPS/../../../evil2.txt', 'evil2', { date: D });
  return { buf: await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), exp: { ...base.exp, archiveAbuse: 'path-traversal-names' } };
}
export async function epubBomb(mb = 64) {
  const base = await epub('bomb', 'en', 3);
  const z = await JSZip.loadAsync(base.buf);
  z.file('OEBPS/ch3.xhtml', Buffer.alloc(mb * 1024 * 1024, 0x20), { date: D });
  return { buf: await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }), exp: { archiveAbuse: `${mb}MB-expanding-entry`, phrases: [] } };
}
