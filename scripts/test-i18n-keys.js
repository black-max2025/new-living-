// Every English UI string passed to T(ar,en) must exist in all four translation blocks (fr, it, es, id).
const fs=require('fs'),R=__dirname+'/..';
const files=['web-src/library.html','web-src/dock.js','web-src/reader.js','web-src/quotestudio.js','web-src/covergen.js','web-src/player.html','web-src/pdfviewer.html','web-src/brand.js'];
const x=fs.readFileSync(R+'/web-src/i18n-x.js','utf8');
const blocks={};{const re=/^"(fr|it|es|id)": \{/mg;let m,idx=[];while((m=re.exec(x)))idx.push([m[1],m.index]);idx.forEach((a,i)=>{blocks[a[0]]=x.slice(a[1],i+1<idx.length?idx[i+1][1]:x.length)})}
const un=s=>s.replace(/\\'/g,"'").replace(/\\"/g,'"').replace(/\\n/g,'\n').replace(/\\u([0-9a-f]{4})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)));
const keys=new Set();
for(const f of files){let s;try{s=fs.readFileSync(R+'/'+f,'utf8')}catch(e){continue}
 const re=/\bT\(\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`)\s*,\s*'((?:[^'\\]|\\.)*)'/g;let m;while((m=re.exec(s)))keys.add(un(m[1]))}
const has=(lang,k)=>blocks[lang].includes(JSON.stringify(k))||blocks[lang].includes('"'+k.replace(/"/g,'\\"')+'"');
let fail=0;const rep={};
for(const l of ['fr','it','es','id']){const miss=[...keys].filter(k=>k.trim()&&/[A-Za-z]{3}/.test(k)&&!has(l,k));rep[l]=miss;}
console.log('English UI keys:',keys.size);
for(const l in rep){console.log(l,'missing',rep[l].length);if(process.env.SHOW)rep[l].forEach(k=>console.log('   ',JSON.stringify(k)))}
const total=Object.values(rep).reduce((a,b)=>a+b.length,0);
console.log(total?'MISSING KEYS: '+total:'i18n keys: all present in fr, it, es, id');process.exit(total?1:0);
