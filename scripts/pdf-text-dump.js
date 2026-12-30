#!/usr/bin/env node
/* Diagnostic for the owner: shows what pdf.js extracts from a real PDF, per page, and how the quality check classifies it. Nothing leaves the machine.
   node scripts/pdf-text-dump.js <file.pdf> [firstPage=1] [lastPage=3]
   For a page that looks wrong in the converted book, compare "items" (the raw strings pdf.js returns, with code points) to the PDF's visible text: if the raw strings already have swapped letters
   (e.g. اجلزء for الجزء) the damage is in the PDF's own text map, not in the app's layout code. */
const H = require('./lib-harness'), fs = require('fs');
(async () => {
  const [f, a = 1, b = 3] = process.argv.slice(2); if (!f) { console.error('usage: pdf-text-dump.js <file.pdf> [first] [last]'); process.exit(2); }
  const h = await H.start({ wait: 2000 }), buf = fs.readFileSync(f).toString('base64');
  const out = await h.pg.evaluate(async ([b64, a, b]) => {
    await new Promise(r => { const s = document.createElement('script'); s.src = 'pdfjs/pdf.min.js'; s.onload = r; document.head.appendChild(s); });
    const L = window['pdfjs-dist/build/pdf']; L.GlobalWorkerOptions.workerPort = new Worker('pdfjs/pdf.worker.min.js');
    const d = await L.getDocument({ data: Uint8Array.from(atob(b64), c => c.charCodeAt(0)), isEvalSupported: false, cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/' }).promise;
    const ar = await window.liArFix.load(), res = { pages: d.numPages, dump: [] };
    for (let n = +a; n <= Math.min(+b, d.numPages); n++) { const t = (await (await d.getPage(n)).getTextContent()).items.filter(i => i.str); const txt = t.map(i => i.str).join(' ');
      res.dump.push({ page: n, quality: window.LiPdfQuality.assess(txt, ar), items: t.slice(0, 40).map(i => ({ s: i.str, cp: [...i.str].map(c => c.codePointAt(0).toString(16)).join(' '), x: Math.round(i.transform[4]), y: Math.round(i.transform[5]), w: Math.round(i.width) })) }); }
    return res; }, [buf, a, b]);
  console.log(JSON.stringify(out, null, 1)); await h.close();
})();
