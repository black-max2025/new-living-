// Test helper: the viewer template used on a plain same-origin test page (no isolated frame). The production template asks for the file and the pdf.js resources through the frame bridge
// (see PDFISO in platform/platform-android.js); on a test page they are plain files. The isolated path itself is tested in test-pdf-isolation.js.
module.exports = function (html, file) {
  const inj = "var lib=window['pdfjs-dist/build/pdf'];lib.GlobalWorkerOptions.workerPort=new Worker('/pdfjs/pdf.worker.min.js');var __og=lib.getDocument;lib.getDocument=function(o){return __og.call(lib,Object.assign({url:" + JSON.stringify('/' + file) + ",cMapUrl:'/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/pdfjs/standard_fonts/',wasmUrl:'/pdfjs/wasm/'},o))};";
  return html.replace("var lib=window['pdfjs-dist/build/pdf'];", () => inj);
};
