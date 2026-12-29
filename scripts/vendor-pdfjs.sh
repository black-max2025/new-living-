#!/bin/sh
# Re-creates web-src/pdfjs from the official npm package (Apache-2.0). Usage: scripts/vendor-pdfjs.sh [version]
# (the export object is copied to a plain object so the app can wrap getDocument; esbuild exports are read-only getters)
# The legacy ESM build is bundled to CLASSIC scripts (iife) and lowered to Chrome 70 syntax with esbuild (MIT), so the viewer needs neither
# import() nor module workers: the sandboxed PDF frame (opaque origin) hands the worker its code as a data: URL.
set -e
V=${1:-6.5.438}; T=$(mktemp -d); cd "$T"; npm pack pdfjs-dist@$V >/dev/null; tar xzf pdfjs-dist-$V.tgz
npm i esbuild@0.24.0 --silent >/dev/null 2>&1
OUT="$OLDPWD/web-src/pdfjs"; rm -rf "$OUT"; mkdir -p "$OUT"
L=package/legacy/build
npx esbuild $L/pdf.min.mjs --format=iife --global-name=pdfjsLib --target=chrome70 --minify --legal-comments=inline --footer:js="pdfjsLib=Object.assign({},pdfjsLib);window['pdfjs-dist/build/pdf']=pdfjsLib;" --log-level=error --outfile="$OUT/pdf.min.js"
npx esbuild $L/pdf.worker.min.mjs --format=iife --target=chrome70 --minify --legal-comments=inline --log-level=error --outfile="$OUT/pdf.worker.min.js"
cp -r package/cmaps package/standard_fonts package/wasm package/iccs "$OUT/"; cp package/LICENSE "$OUT/LICENSE"
echo "$V" > "$OUT/VERSION"; ls -l "$OUT"
