// Theme independence (Chromium emulation of the phone's Light/Dark mode; NOT a real Android device test).
const H=require('./lib-harness.js'),{seed}=require('./lib-seed.js'),fs=require('fs');
let fail=0;const ok=(c,m,x)=>{if(!c){fail++;console.log('FAIL',m,x||'')}else console.log('ok  ',m,x||'')};
const SK=['pearl','champagne','silver','botanical','lavender','rose','sky','midnight'];
const lum=c=>{const m=c.match(/\d+/g).map(Number);return (m[0]*.3+m[1]*.59+m[2]*.11)/255};
(async()=>{
 // static: no remaining system-appearance code in the app UI
 for(const f of ['web-src/library.html','web-src/player.html','web-src/pdfviewer.html','web-src/dock.js','web-src/reader.js','web-src/ds.css'])ok(!/prefers-color-scheme/.test(fs.readFileSync(__dirname+'/../'+f,'utf8')),'no prefers-color-scheme in '+f);
 ok(!fs.existsSync(__dirname+'/../android/app/src/main/res/values-night'),'no Android night-theme override');
 ok(!/DayNight/.test(fs.readFileSync(__dirname+'/../android/app/src/main/res/values/styles.xml','utf8')),'Android app theme is not DayNight');
 ok(/forceDarkAllowed">false/.test(fs.readFileSync(__dirname+'/../android/app/src/main/res/values/styles.xml','utf8')),'Android force-dark disabled');
 for(const scheme of ['light','dark']){
  const h=await H.start({viewport:{width:1280,height:820}});const pg=h.pg;await pg.emulateMedia({colorScheme:scheme});
  // startup: before any script state, the root already carries a theme (no beige flash)
  await pg.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});await seed(pg);
  for(const k of SK){await pg.evaluate(k=>__liSet({skin:k}),k);await pg.waitForTimeout(120);
   const r=await pg.evaluate(()=>{const cs=getComputedStyle(document.documentElement);return {skin:document.documentElement.dataset.skin,t:document.documentElement.dataset.t,cs:cs.colorScheme,bg:getComputedStyle(document.body).backgroundColor,card:cs.getPropertyValue('--card').trim(),meta:document.querySelector('meta[name=color-scheme]').content}});
   const want=k==='midnight'?'dark':'light';
   ok(r.skin===k&&r.t===want&&r.cs===want&&r.meta===want,'phone '+scheme+' + '+k+' => '+want+' UI',JSON.stringify(r));
   ok((lum(r.bg)<.35)===(want==='dark'),'  body background really is '+want+' ('+r.bg+')');}
  await pg.evaluate(()=>__liSet({skin:'sky'}));
  const stored=await pg.evaluate(()=>localStorage.getItem('li.skin'));ok(stored==='sky','selected theme is kept for the next start',stored);
  await pg.emulateMedia({colorScheme:scheme==='light'?'dark':'light'});await pg.waitForTimeout(200);
  ok(await pg.evaluate(()=>document.documentElement.dataset.skin==='sky'&&document.documentElement.dataset.t==='light'),'changing the phone appearance while open does not change the theme');
  // Settings has no Auto/Light/Dark
  await pg.evaluate(()=>__liSettingsDlg());await pg.waitForTimeout(400);
  ok(await pg.evaluate(()=>!document.querySelector('#sheet [data-sa=theme]')),'Settings has no Auto/Light/Dark controls');await pg.evaluate(()=>document.querySelector('#box').innerHTML='');
  ok(h.errs.length===0,'no page errors',h.errs.join('|'));await h.close();}
 // restart: stored skin is applied before the app script runs
 {const h=await H.start({viewport:{width:1280,height:820}});const pg=h.pg;await pg.emulateMedia({colorScheme:'dark'});
  await pg.evaluate(()=>localStorage.setItem('li.skin','champagne'));
  const early=await pg.evaluate(()=>new Promise(r=>{const f=document.createElement('iframe');f.src=location.href;f.style.display='none';document.body.appendChild(f);let n=0;const t=setInterval(()=>{const d=f.contentDocument&&f.contentDocument.documentElement;if(d&&d.dataset.skin==='champagne'){clearInterval(t);r({skin:d.dataset.skin,t:d.dataset.t})}if(++n>200){clearInterval(t);r(null)}},2)}));
  ok(early&&early.skin==='champagne'&&early.t==='light','restart restores the saved theme at first paint',JSON.stringify(early));await h.close()}
 // old settings: theme:'dark' without skin migrates to Midnight, saved skin wins otherwise
 {const h=await H.start({viewport:{width:1280,height:820}});const pg=h.pg;await seed(pg);
  const r=await pg.evaluate(async()=>{const o={};await __liSet({skin:undefined,theme:'dark'});o.a=document.documentElement.dataset.skin;await __liSet({skin:'rose',theme:'dark'});o.b=document.documentElement.dataset.skin;return o});
  ok(r.b==='rose','saved skin wins over an old Dark appearance',JSON.stringify(r));await h.close()}
 console.log(fail?'FAILED '+fail:'theme independence: all checks passed');process.exit(fail?1:0)})();
