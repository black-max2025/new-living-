// Every English UI string passed to T(ar,en) must exist in all four translation blocks (fr, it, es, id).
const fs=require('fs'),R=__dirname+'/..';
const files=['web-src/li-sec.js','web-src/li-secui.js','web-src/reading-style.js','platform/platform-android.js','web-src/li-jobs.js','web-src/library.html','web-src/dock.js','web-src/reader.js','web-src/quotestudio.js','web-src/covergen.js','web-src/player.html','web-src/pdfviewer.html','web-src/brand.js'];
// Load the real dictionary the way the app does (all appended sections included) instead of grepping text.
const win={};new Function('window',fs.readFileSync(R+'/web-src/i18n-x.js','utf8'))(win);const X=win.__I18X;
const un=s=>s.replace(/\\'/g,"'").replace(/\\"/g,'"').replace(/\\n/g,'\n').replace(/\\u([0-9a-f]{4})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)));
const keys=new Set();
for(const f of files){let s;try{s=fs.readFileSync(R+'/'+f,'utf8')}catch(e){continue}
 const re=/\b[TL]\(\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`)\s*,\s*'((?:[^'\\]|\\.)*)'/g;let m;while((m=re.exec(s)))keys.add(un(m[1]))}
const norm=k=>k.replace(/\d+/g,'#');// name pairs like n: ['عربي', 'English'] used through T(n[0], n[1])
for(const f of files){let s2;try{s2=fs.readFileSync(R+'/'+f,'utf8')}catch(e){continue}const re2=/\[\s*'[^'\n]*[\u0600-\u06FF][^'\n]*'\s*,\s*'((?:[^'\\\n]|\\.)+)'\s*\]/g;let m2;while((m2=re2.exec(s2)))keys.add(un(m2[1]))}
// book sources file: descriptions are English keys too
try{const bs=JSON.parse(fs.readFileSync(R+'/web-src/book-sources.json','utf8'));bs.sources.forEach(x=>keys.add(x.desc.en));keys.add(bs.note)}catch(e){}
const has=(lang,k)=>X[lang]&&(X[lang][norm(k)]!=null||X[lang][k]!=null);
let fail=0;const rep={};
for(const l of ['fr','it','es','id']){const miss=[...keys].filter(k=>k.trim()&&/[A-Za-z]{3}/.test(k)&&!/[\u0600-\u06FF]/.test(k)&&!has(l,k));rep[l]=miss;}
console.log('English UI keys:',keys.size);
for(const l in rep){console.log(l,'missing',rep[l].length);if(process.env.SHOW)rep[l].forEach(k=>console.log('   ',JSON.stringify(k)))}
const total=Object.values(rep).reduce((a,b)=>a+b.length,0);
console.log(total?'MISSING KEYS: '+total:'i18n keys: all present in fr, it, es, id');process.exit(total?1:0);
