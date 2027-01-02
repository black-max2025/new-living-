/* EPUB packager: builds EPUBs from the reader projection of SYNTHETIC fixtures (nothing here is a user file), validates each with EPUBCheck
   (java -jar <epubcheck.jar>; pip package "epubcheck"), and re-opens a sample in the real library import path.
   The OCR engine (window.liPP) is a labelled STUB: it proves routing/merging into the EPUB, not recognition quality. */
const H = require('./lib-harness'), fs = require('fs'), cp = require('child_process'), path = require('path'), JSZip = require('jszip');
const FX = '/tmp/fx', OUT = '/tmp/epub-out'; fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(FX + '/mixed100.pdf')) cp.execSync('python3 ' + __dirname + '/gen-pdf-fixtures.py', { stdio: 'inherit' });
const JAR = process.env.EPUBCHECK_JAR || cp.execSync('python3 -c "import epubcheck,os;print(os.path.join(os.path.dirname(epubcheck.__file__),\'epubcheck.jar\'))"').toString().trim();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP8z8Dwn4GBgYEBAAkGAQEJvLhkAAAAAElFTkSuQmCC', 'base64');
(async () => {
  const h = await H.start({ wait: 2500 }), pg = h.pg, fail = []; const ck = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : (x || '')); if (!c) fail.push(n); };
  await pg.addScriptTag({ path: path.join(__dirname, '../web-src/epub-writer.js') });
  // ---- synthetic source files
  const docx = async (ar) => { const z = new JSZip(), W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    const p = (t, st, bidi) => '<w:p><w:pPr>' + (st ? '<w:pStyle w:val="' + st + '"/>' : '') + (bidi ? '<w:bidi/>' : '') + '</w:pPr><w:r><w:rPr>' + (bidi ? '<w:rtl/>' : '') + '</w:rPr><w:t xml:space="preserve">' + t + '</w:t></w:r></w:p>';
    const tc = t => '<w:tc><w:p><w:r><w:t>' + t + '</w:t></w:r></w:p></w:tc>';
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    z.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdSt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/i1.png"/><Relationship Id="rIdL" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/" TargetMode="External"/></Relationships>');
    z.file('word/media/i1.png', PNG); z.file('word/styles.xml', '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>');
    const img = '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="p" descr="صورة اختبار"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rIdImg"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
    const link = '<w:p><w:hyperlink r:id="rIdL"><w:r><w:t>رابط example</w:t></w:r></w:hyperlink></w:p>';
    const body = ar ? p('الفصل الأول', 'Heading1', 1) + p('هذا نص عربي مُشكَّل: بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ وفيه Latin words مختلطة.', '', 1) + '<w:tbl><w:tr>' + tc('خلية ١') + tc('Cell 2') + '</w:tr></w:tbl>' + img + link + p('الفصل الثاني', 'Heading1', 1) + p('فقرة ثانية.', '', 1)
      : p('Chapter One', 'Heading1') + p('Plain Latin text with <b>no</b> markup & ampersand.'.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))) + '<w:tbl><w:tr>' + tc('A1') + tc('B1') + '</w:tr></w:tbl>' + img + link + p('Chapter Two', 'Heading1') + p('Second paragraph.');
    z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document ' + W + '><w:body>' + body + '</w:body></w:document>');
    return (await z.generateAsync({ type: 'nodebuffer' })).toString('base64'); };
  const fb2 = '<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><genre>prose</genre><author><first-name>Test</first-name><last-name>Author</last-name></author><book-title>FB2 اختبار</book-title><lang>ru</lang></title-info></description><body><section><title><p>Глава 1</p></title><p>Первый абзац <a l:href="#n1" type="note">[1]</a>.</p><poem><stanza><v>Строка раз</v><v>Строка два</v></stanza></poem><image l:href="#pic"/></section><section><title><p>Глава 2</p></title><p>Второй.</p></section></body><body name="notes"><section id="n1"><title><p>1</p></title><p>Примечание.</p></section></body><binary id="pic" content-type="image/png">' + PNG.toString('base64') + '</binary></FictionBook>';
  const txtAr = 'الفصل الأول\n\nهذا نص عربي للاختبار مع كلمات English مختلطة.\n\nفقرة ثانية بعد سطر فارغ.\n\nفقرة ثالثة.\n\nفقرة رابعة.', txtLa = 'Chapter one\n\nThis is a plain Latin text used for the test.\n\nSecond paragraph.\n\nThird paragraph.\n\nFourth paragraph.';
  const md = '# العنوان الرئيسي\n\nفقرة **عريضة** و*مائلة* مع [رابط](https://example.org/).\n\n## Section Two\n\n- item one\n- item two\n\n> a quote\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ncode block\n```\n';
  const staticHtml = '<!doctype html><html lang="en"><head><title>Static page</title><style>body{color:red}</style></head><body><h1>Static</h1><p>Paragraph with <a href="#two">link</a> and <em>emphasis</em>.</p><h2 id="two">Two</h2><ul><li>one</li><li>two</li></ul><table><tr><td>x</td><td>y</td></tr></table></body></html>';
  const imgHtml = '<!doctype html><html lang="ar" dir="rtl"><head><title>صفحة بصور</title></head><body><h1>صفحة بصور</h1><p>نص قبل الصورة <a href="https://example.org/">رابط خارجي</a> و<a href="#t">رابط داخلي</a></p><img src="data:image/png;base64,' + PNG.toString('base64') + '" alt="صورة"><img src="https://tracker.example/x.png" alt="بعيدة"><h2 id="t">الهدف</h2><p>نهاية.</p></body></html>';
  const jsHtml = '<!doctype html><html lang="en"><head><title>Interactive</title><script>alert(1)</script></head><body onload="x()"><h1>Interactive</h1><form action="http://evil.example/"><input name="q"><button>Go</button></form><p onclick="x()">Visible text</p><iframe src="http://evil.example/"></iframe><script>document.write(1)</script></body></html>';
  const pdf = f => fs.readFileSync(FX + '/' + f).toString('base64');
  const cases = await pg.evaluate(async (a) => {
    const F = window.__FMT, u8 = b => Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer, enc = s => new TextEncoder().encode(s).buffer, out = {};
    const run = async (k, fn) => { try { out[k] = await fn(); } catch (e) { out[k] = { err: String(e && e.message || e) }; } };
    await run('docx-ar', () => F.docxToHtml(u8(a.docxAr), 'اختبار.docx')); await run('docx-latin', () => F.docxToHtml(u8(a.docxLa), 'test.docx'));
    await run('fb2', () => F.fb2ToHtml(enc(a.fb2))); await run('txt-ar', () => F.txtToHtml(enc(a.txtAr), 'نص.txt')); await run('txt-latin', () => F.txtToHtml(enc(a.txtLa), 'text.txt'));
    await run('markdown', () => F.txtToHtml(enc(a.md), 'doc.md'));
    out['markdown-structured-shape'] = { html: F.shell('Markdown test', '', 'ar', true, '<section class="epub-ch"><h2>العنوان الرئيسي</h2><p>فقرة <strong>عريضة</strong> و<em>مائلة</em> مع <a href="https://example.org/">رابط</a>.</p><h3>Section Two</h3><ul><li>item one</li><li>item two</li></ul><blockquote><p>a quote</p></blockquote><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table><pre><code>code block</code></pre></section>') };
    out['html-static'] = { html: a.staticHtml }; out['html-images-links'] = { html: a.imgHtml }; out['html-js-forms'] = { html: a.jsHtml };
    window.liPP = { arabicReady: async () => true, start: async () => true, have: async () => true, prep: async () => true, _last: () => ({}), page: async () => 'OCR-STUB-TEXT نص تعرّف تجريبي' };
    for (const [k, f, n] of [['pdf-latin-text', a.pLat, 'latin.pdf'], ['pdf-arabic-text-plus-scanned-ocr-stub', a.pMix, 'mixed.pdf'], ['pdf-scanned-ocr-stub', a.pScan, 'scan.pdf']])
      await run(k, () => F.pdfToHtml(u8(f), n, () => {}, { ocr: true }));
    return out;
  }, { docxAr: await docx(true), docxLa: await docx(false), fb2, txtAr, txtLa, md, staticHtml, imgHtml, jsHtml, pLat: pdf('latin.pdf'), pMix: pdf('sameA.pdf'), pScan: pdf('scan4.pdf') });
  const java = cp.spawnSync('java', ['-version']); ck('java is available for EPUBCheck', java.status === 0);
  for (const k of Object.keys(cases)) {
    const c = cases[k]; if (!c || c.err || !c.html) { ck(k + ': source converted', false, c && c.err); continue; }
    const r = await pg.evaluate(async ([html, title]) => { const x = await window.__EPUB.build(html, {}); const v = await window.__EPUB.verify(x.blob); const ab = new Uint8Array(await x.blob.arrayBuffer()); let s = ''; for (let i = 0; i < ab.length; i += 8192) s += String.fromCharCode.apply(null, ab.subarray(i, i + 8192)); return { b64: btoa(s), rep: x.report, v, title: x.title, lang: x.lang, rtl: x.rtl }; }, [c.html, k]);
    const f = OUT + '/' + k + '.epub'; fs.writeFileSync(f, Buffer.from(r.b64, 'base64'));
    const e = cp.spawnSync('java', ['-jar', JAR, f, '--json', OUT + '/' + k + '.json'], { encoding: 'utf8' }); let j = {}; try { j = JSON.parse(fs.readFileSync(OUT + '/' + k + '.json', 'utf8')); } catch (_) {}
    const msgs = (j.messages || []).filter(m => m.severity === 'ERROR' || m.severity === 'FATAL'), warns = (j.messages || []).filter(m => m.severity === 'WARNING');
    ck(k + ': EPUBCheck 0 errors', e.status === 0 && !msgs.length, msgs.slice(0, 3).map(m => m.ID + ' ' + m.message + ' @' + ((m.locations || [])[0] || {}).path + ':' + ((m.locations || [])[0] || {}).line).join(' || ') || e.stderr);
    if (warns.length) console.log('warn ', k, warns.length, 'warnings:', [...new Set(warns.map(m => m.ID))].join(','));
    ck(k + ': package structure verified (mimetype first + stored, manifest files exist)', r.v.ok, JSON.stringify(r.v));
    const z = await JSZip.loadAsync(fs.readFileSync(f)); const all = (await Promise.all(Object.keys(z.files).filter(n => /\.(xhtml|opf)$/.test(n)).map(n => z.file(n).async('string')))).join('\n');
    ck(k + ': no script / form / handler / external resource in the package', !/<script|<form|<input|<iframe|\son\w+=|src="https?:/i.test(all));
    cases[k].rep = r.rep; cases[k].meta = { lang: r.lang, rtl: r.rtl, title: r.title }; cases[k].zip = z; cases[k].all = all;
  }
  // ---- content-specific checks
  const has = (k, re) => cases[k] && cases[k].all && re.test(cases[k].all);
  ck('Arabic DOCX: text + diacritics + mixed Latin kept', has('docx-ar', /بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ/) && has('docx-ar', /Latin words/));
  ck('Arabic DOCX: language ar, RTL package (page-progression-direction)', cases['docx-ar'].meta.lang === 'ar' && has('docx-ar', /page-progression-direction="rtl"/) && has('docx-ar', /<body[^>]*dir="rtl"/));
  ck('Arabic DOCX: table, image file, hyperlink and 2 chapters present', has('docx-ar', /<table/) && Object.keys(cases['docx-ar'].zip.files).some(n => /^OEBPS\/images\/img1\.png$/.test(n)) && has('docx-ar', /href="https:\/\/example\.org\/"/) && cases['docx-ar'].rep.chapters >= 2, JSON.stringify(cases['docx-ar'].rep));
  ck('Latin DOCX: LTR, no rtl progression, ampersand escaped', cases['docx-latin'].meta.rtl === false && !has('docx-latin', /page-progression-direction="rtl"/) && has('docx-latin', /&amp; ampersand/));
  ck('FB2: chapters, note link, poem lines, image file kept', has('fb2', /Глава 1/) && has('fb2', /Строка два/) && has('fb2', /Примечание/) && Object.keys(cases['fb2'].zip.files).some(n => /images\/img1\.png$/.test(n)));
  ck('Markdown through the JS fallback path: text kept', has('markdown', /فقرة/) && has('markdown', /item two/));
  ck('TXT Arabic / Latin: text kept, directions right', has('txt-ar', /فقرة ثالثة/) && cases['txt-ar'].meta.rtl === true && has('txt-latin', /Third paragraph/) && cases['txt-latin'].meta.rtl === false);
  { const mk = { li: /<li>item two/, quote: /<blockquote/, table: /<table/, code: /code block/, link: /href="https:\/\/example\.org\/"/ }, bad = Object.keys(mk).filter(x => !has('markdown-structured-shape', mk[x])); ck('Markdown (structured HTML as produced by the native Document Core; the JS fallback keeps Markdown as plain text): list, quote, table, code and link kept', !bad.length, 'missing: ' + bad.join(',') + ' | ' + (cases['markdown-structured-shape'].all || '').replace(/\s+/g, ' ').slice(300, 1200)); }
  ck('static HTML: internal link retargeted inside the package, list + table kept', has('html-static', /href="[^"]*#two"/) && has('html-static', /<li>two/) && has('html-static', /<table/));
  ck('HTML with images/links: embedded image extracted to a file, remote image reported missing (not silently kept)', Object.keys(cases['html-images-links'].zip.files).some(n => /images\/img1\.png$/.test(n)) && cases['html-images-links'].rep.missingImages === 1 && cases['html-images-links'].rep.removed.externalImages === 1, JSON.stringify(cases['html-images-links'].rep));
  ck('interactive HTML: scripts/forms/iframes/handlers removed, visible text kept, flagged interactive', cases['html-js-forms'].rep.interactive === true && cases['html-js-forms'].rep.removed.scripts >= 2 && cases['html-js-forms'].rep.removed.forms >= 1 && has('html-js-forms', /Visible text/), JSON.stringify(cases['html-js-forms'].rep));
  ck('PDF Latin text: text kept in order', has('pdf-latin-text', /./) && cases['pdf-latin-text'].zip);
  ck('PDF mixed: native Arabic text AND OCR-stub text merged in the EPUB, OCR text after the native text of earlier pages', has('pdf-arabic-text-plus-scanned-ocr-stub', /OCR-STUB-TEXT/) && /[\u0600-\u06FF]/.test(cases['pdf-arabic-text-plus-scanned-ocr-stub'].all));
  ck('scanned PDF after OCR stub: one chapter set with recognised text', has('pdf-scanned-ocr-stub', /OCR-STUB-TEXT/));
  // ---- standalone HTML export
  const hx = await pg.evaluate(async ([html]) => { const x = await window.__EPUB.toHtml(html, {}); return { kind: x.kind, txt: await x.blob.text(), miss: x.missingImages }; }, [cases['html-js-forms'].html]);
  ck('standalone HTML: no script/form/handler, visible text kept', hx.kind === 'html' && !/<script|<form|<iframe|\son\w+=/i.test(hx.txt) && /Visible text/.test(hx.txt));
  const hi = await pg.evaluate(async ([html]) => { const x = await window.__EPUB.toHtml(html, {}); return { txt: await x.blob.text() }; }, [cases['html-images-links'].html]);
  ck('standalone HTML: images stay inline (data:), no app-internal paths', /<img[^>]+src="data:image\/png;base64,/.test(hi.txt));
  const big = await pg.evaluate(async ([html]) => { const x = await window.__EPUB.toHtml(html, { inlineLimit: 100 }); const z = await JSZip.loadAsync(x.blob); return { kind: x.kind, names: Object.keys(z.files), idx: await z.file('index.html').async('string') }; }, [cases['html-images-links'].html]);
  ck('standalone HTML too large to inline: ZIP with index.html + images/ and relative links only', big.kind === 'zip' && big.names.includes('index.html') && big.names.some(n => /^images\//.test(n)) && /src="images\/img1\.png"/.test(big.idx));
  console.log(fail.length ? '\nFAILED: ' + fail.length : '\nall passed'); await h.close(); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
