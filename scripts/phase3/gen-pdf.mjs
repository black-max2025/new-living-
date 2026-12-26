import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { L, esc } from './lib/samples.mjs';
import { swatch } from './lib/png.mjs';
const require = createRequire(import.meta.url);
const K = (id, n) => `qx${id.replace(/\W/g, '').slice(0, 6)}${n}`;
const CSS = `@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font-family:"DejaVu Serif","Noto Naskh Arabic","Noto Sans Arabic",serif;font-size:11pt;line-height:1.5}.pg{width:210mm;height:297mm;padding:22mm 16mm;position:relative;page-break-after:always;overflow:hidden}.hd,.ft{position:fixed;left:0;right:0;text-align:center;font-size:8pt;color:#555}.hd{top:8mm}.ft{bottom:8mm}h1{font-size:20pt;margin:0 0 6mm}h2{font-size:14pt}p{margin:0 0 3mm;text-align:justify}table{border-collapse:collapse}td,th{border:1px solid #333;padding:2mm 3mm}.fn{position:absolute;left:16mm;right:16mm;bottom:20mm;font-size:8pt;border-top:1px solid #333;padding-top:2mm}.cols2{column-count:2;column-gap:10mm}.cols3{column-count:3;column-gap:8mm}`;
const wrap = (lang, dir, body, id) => `<!DOCTYPE html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><style>${CSS}</style></head><body><div class="hd">${K(id, 'HDR')} running head</div><div class="ft">${K(id, 'FTR')} running foot</div>${body}</body></html>`;
const dataUri = (b) => 'data:image/png;base64,' + b.toString('base64');

export function pdfSpecs(rawPageFile) {
  const en = L.en, ar = L.ar, scan = fs.readFileSync(rawPageFile);
  const paras = (T, id, n, pre) => Array.from({ length: n }, (_, i) => `<p>${T.p(K(id, pre + i))}</p>`).join('');
  const seq = (id, pre, n) => Array.from({ length: n }, (_, i) => K(id, pre + i));
  const S = [];
  { const id = 'pdf1col'; S.push({ id, html: wrap('en', 'ltr', `<div class="pg"><h1>${en.h1} ${K(id, 'H1')}</h1>${paras(en, id, 6, 'A')}<h2>${en.h2} ${K(id, 'H2')}</h2>${paras(en, id, 3, 'B')}</div><div class="pg">${paras(en, id, 8, 'C')}</div>`, id), exp: { kind: 'digital', columns: 1, phrases: [...seq(id, 'A', 6), K(id, 'H2'), ...seq(id, 'B', 3), ...seq(id, 'C', 8)], ordered: [...seq(id, 'A', 6), ...seq(id, 'B', 3), ...seq(id, 'C', 8)], headings: 2, headerFooter: [K(id, 'HDR'), K(id, 'FTR')] } }); }
  { const id = 'pdf2col'; S.push({ id, html: wrap('en', 'ltr', `<div class="pg"><h1>${en.h1} ${K(id, 'H1')}</h1><div class="cols2">${paras(en, id, 16, 'A')}</div></div>`, id), exp: { kind: 'digital', columns: 2, phrases: seq(id, 'A', 16), ordered: seq(id, 'A', 16), headerFooter: [K(id, 'HDR'), K(id, 'FTR')] } }); }
  { const id = 'pdf3colar'; S.push({ id, html: wrap('ar', 'rtl', `<div class="pg"><h1>${ar.h1} ${K(id, 'H1')}</h1><div class="cols3">${paras(ar, id, 24, 'A')}</div></div>`, id), exp: { kind: 'digital', columns: 3, rtl: true, phrases: seq(id, 'A', 24), ordered: seq(id, 'A', 24), headerFooter: [K(id, 'HDR'), K(id, 'FTR')] } }); }
  { const id = 'pdftblfn'; S.push({ id, html: wrap('en', 'ltr', `<div class="pg"><h1>${en.h1} ${K(id, 'H1')}</h1><p>${en.p(K(id, 'P1'))}<sup>1</sup></p><table><tr><th colspan="2">${en.h3} ${K(id, 'TH')}</th></tr><tr><td>${K(id, 'T1')}</td><td>${K(id, 'T2')}</td></tr><tr><td>${K(id, 'T3')}</td><td>${K(id, 'T4')}</td></tr></table><figure><img src="${dataUri(swatch(6, 300, 160))}" width="300" height="160"><figcaption>${en.cap(K(id, 'CAP'))}</figcaption></figure><p>${en.p(K(id, 'P2'))}</p><div class="fn"><sup>1</sup> ${en.note(K(id, 'FN'))}</div></div>`, id), exp: { kind: 'digital', columns: 1, phrases: ['H1', 'P1', 'TH', 'T1', 'T2', 'T3', 'T4', 'CAP', 'P2', 'FN'].map((n) => K(id, n)), ordered: ['H1', 'P1', 'TH', 'T1', 'T2', 'T3', 'T4', 'CAP', 'P2', 'FN'].map((n) => K(id, n)), tables: 1, images: 1, footnotes: 1, headerFooter: [K(id, 'HDR'), K(id, 'FTR')] } }); }
  { const id = 'pdfrot'; S.push({ id, html: wrap('en', 'ltr', `<div class="pg"><h1>${en.h1} ${K(id, 'H1')}</h1>${paras(en, id, 4, 'A')}<div style="position:absolute;right:6mm;top:110mm;transform:rotate(90deg);transform-origin:right top;white-space:nowrap;font-size:12pt">${K(id, 'ROT')} rotated margin text</div></div>`, id), exp: { kind: 'digital', columns: 1, phrases: [K(id, 'H1'), ...seq(id, 'A', 4), K(id, 'ROT')], ordered: [K(id, 'H1'), ...seq(id, 'A', 4)], rotated: [K(id, 'ROT')], headerFooter: [K(id, 'HDR'), K(id, 'FTR')] } }); }
  { const id = 'pdfmixlang'; S.push({ id, html: wrap('ar', 'rtl', `<div class="pg"><h1>${ar.h1} ${K(id, 'H1')}</h1><p>${ar.p(K(id, 'A1'))} <span dir="ltr">English words inside Arabic ${K(id, 'EN1')}</span> ${ar.p(K(id, 'A2'))}</p><p dir="ltr">${en.p(K(id, 'E1'))} <span dir="rtl">${ar.p(K(id, 'AR1'))}</span></p></div>`, id), exp: { kind: 'digital', columns: 1, phrases: ['H1', 'A1', 'EN1', 'A2', 'E1', 'AR1'].map((n) => K(id, n)), ordered: ['H1', 'A1', 'EN1', 'A2', 'E1', 'AR1'].map((n) => K(id, n)), mixedDirection: true, headerFooter: [K(id, 'HDR'), K(id, 'FTR')] } }); }
  { const id = 'pdfscan'; S.push({ id, html: `<!DOCTYPE html><html><head><style>@page{size:A4;margin:0}body{margin:0}img{display:block;width:210mm;height:297mm;object-fit:contain;page-break-after:always}</style></head><body><img src="${dataUri(scan)}"><img src="${dataUri(scan)}"></body></html>`, exp: { kind: 'scanned', phrases: [], pages: 2, source: 'scripts/ocr-eval/pages/raw/classical_clean.png (S, Phase 2 page)' } }); }
  { const id = 'pdfmixed'; S.push({ id, html: wrap('en', 'ltr', `<div class="pg"><h1>${en.h1} ${K(id, 'H1')}</h1>${paras(en, id, 5, 'A')}</div><div class="pg" style="padding:0"><img src="${dataUri(scan)}" style="width:210mm;height:297mm;object-fit:contain"></div><div class="pg">${paras(en, id, 3, 'B')}<img src="${dataUri(scan)}" style="width:150mm;margin-top:8mm"></div>`, id), exp: { kind: 'mixed', pages: 3, phrases: [K(id, 'H1'), ...seq(id, 'A', 5), ...seq(id, 'B', 3)], ordered: [...seq(id, 'A', 5), ...seq(id, 'B', 3)], scannedPages: [2], regionImagePages: [3], headerFooter: [K(id, 'HDR'), K(id, 'FTR')] } }); }
  return S;
}
export async function renderPdfs(specs, outDir, chromePath) {
  const { chromium } = require('playwright-core');
  const br = await chromium.launch({ executablePath: chromePath }), res = [];
  for (const s of specs) { const pg = await br.newPage(); await pg.setContent(s.html, { waitUntil: 'load' }); const buf = await pg.pdf({ preferCSSPageSize: true, printBackground: true }); await pg.close(); res.push({ id: s.id, buf, exp: s.exp }); }
  await br.close(); return res;
}
