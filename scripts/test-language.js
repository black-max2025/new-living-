// UI language consistency on the REAL rendered, completely empty library (and a seeded one), all six languages. Chromium; not a device test.
const H=require('./lib-harness.js'),{seed}=require('./lib-seed.js'),{arabicIn}=require('./lang-audit-lib.js');
let fail=0;const ok=(c,m,x)=>{if(!c){fail++;console.log('FAIL',m,x||'')}else console.log('ok  ',m,x||'')};
const QUOTE=/أعزُّ مكانٍ|عبث الأقدار/; // daily quote and classics titles are book content, not interface text
const LANGS=['ar','en','fr','es','it','id'];
let BOOKTXT=[];const clean=a=>a.filter(t=>!QUOTE.test(t)&&t!=='العربية'&&!BOOKTXT.some(b=>b&&t.includes(b)));
async function sweep(pg,l,tag){const found=new Set();const add=async w=>{clean(await arabicIn(pg)).forEach(t=>found.add(w+' → '+t))};
 const n=await pg.evaluate(()=>document.querySelectorAll('#nav .item').length);
 for(let i=0;i<n;i++){await pg.evaluate(i=>document.querySelectorAll('#nav .item')[i].click(),i);await pg.waitForTimeout(250);await add('nav'+i)}
 await pg.evaluate(()=>document.querySelector('#nav .item').click());
 for(const [w,fn] of [['settings',()=>__liSettingsDlg()],['themes',()=>__liSkinDlg()]]){await pg.evaluate(fn);await pg.waitForTimeout(350);await add(w);await pg.keyboard.press('Escape');await pg.evaluate(()=>{const x=document.querySelector('.modal.on');x&&x.classList.remove('on')});await pg.waitForTimeout(350)}
 const cl=async()=>{await pg.keyboard.press('Escape');await pg.evaluate(()=>{const x=document.querySelector('.modal.on');x&&x.classList.remove('on');const m=document.getElementById('menu');m&&m.classList.remove('on');m&&(m.innerHTML='')});await pg.waitForTimeout(250)};
 for(const btn of ['#moreBtn','#addBtn2','#addBtn']){if(!await pg.evaluate(s=>!!document.querySelector(s)&&document.querySelector(s).offsetParent!==null,btn))continue;
  await pg.click(btn).catch(()=>{});await pg.waitForTimeout(250);await add(btn);
  const k=await pg.evaluate(()=>document.querySelectorAll('#menu button,#menu .mi').length);
  for(let i=0;i<k;i++){await pg.click(btn).catch(()=>{});await pg.waitForTimeout(150);await pg.evaluate(i=>{const b=document.querySelectorAll('#menu button,#menu .mi')[i];b&&b.click()},i);await pg.waitForTimeout(400);await add(btn+'#'+i);await cl()}await cl()}
 ok(found.size===0,tag+' '+l+': no Arabic interface text',[...found].slice(0,6).join(' | '));}
(async()=>{
 const h=await H.start({viewport:{width:1280,height:820}});const pg=h.pg;pg.on('pageerror',e=>console.log('ERRSTACK',String(e.stack).split('\n').slice(0,3).join(' | ').slice(0,300)));await pg.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});
 ok(await pg.evaluate(async()=>(await window.api.state()).books.length)===0,'library is completely empty');
 for(const l of LANGS){await pg.evaluate(l=>__liLang(l),l);await pg.waitForTimeout(350);
  const d=await pg.evaluate(()=>({lang:document.documentElement.lang,dir:document.documentElement.dir,t:document.documentElement.dataset.skin,et:document.getElementById('et')&&document.getElementById('et').innerText,ep:document.getElementById('ep')&&document.getElementById('ep').innerText}));
  ok(d.lang===l&&d.dir===(l==='ar'?'rtl':'ltr'),l+': language and direction follow the selected language',JSON.stringify([d.lang,d.dir]));
  if(l!=='ar'){ok(!/[؀-ۿ]/.test((d.et||'')+(d.ep||'')),l+': empty-library message has no Arabic',(d.et||'')+' / '+(d.ep||'').slice(0,50))}
  if(l!=='ar')await sweep(pg,l,'empty');}
 // independence: language x theme
 for(const [l,sk] of [['en','pearl'],['ar','pearl'],['en','midnight'],['ar','midnight']]){await pg.evaluate(l=>__liLang(l),l);await pg.evaluate(k=>__liSet({skin:k}),sk);await pg.waitForTimeout(250);
  const r=await pg.evaluate(()=>({dir:document.documentElement.dir,skin:document.documentElement.dataset.skin,t:document.documentElement.dataset.t}));
  ok(r.dir===(l==='ar'?'rtl':'ltr')&&r.skin===sk&&r.t===(sk==='midnight'?'dark':'light'),l+' + '+sk+': direction and colours are independent',JSON.stringify(r))}
 await pg.evaluate(()=>__liSet({skin:'pearl'}));
 // persistence across restart
 await pg.evaluate(()=>__liLang('fr'));await pg.waitForTimeout(300);
 const stored=await pg.evaluate(()=>JSON.stringify({ls:Object.keys(localStorage).filter(k=>/lang/i.test(k)).map(k=>k+'='+localStorage.getItem(k)),s:window.S&&S.settings&&S.settings.lang}));
 await pg.reload();await pg.waitForTimeout(1200);
 const after=await pg.evaluate(()=>({lang:document.documentElement.lang,dir:document.documentElement.dir}));
 ok(after.lang==='fr'&&after.dir==='ltr','language persists after restart',stored+' -> '+JSON.stringify(after));
 ok(h.errs.length===0,'no page errors (empty)',h.errs.join('|'));await h.close();
 // seeded library: dialogs that need books
 const h2=await H.start({viewport:{width:1280,height:820}});const p2=h2.pg;await p2.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});await seed(p2);BOOKTXT=await p2.evaluate(async()=>{const o=[];(await window.api.state()).books.forEach(b=>{o.push(b.title,b.author,b.titleAr,b.authorAr)});return o.filter(Boolean)});
 for(const l of ['en','fr','es','it','id']){await p2.evaluate(l=>__liLang(l),l);await p2.waitForTimeout(300);
  const found=new Set();const add=async w=>{clean(await arabicIn(p2)).forEach(t=>found.add(w+' → '+t))};
  await p2.evaluate(()=>{const b=document.querySelector('.tile [data-more],.tile .more,.tile .mb');b&&b.click()});await p2.waitForTimeout(300);await add('tile-menu');await p2.keyboard.press('Escape');
  for(const [w,fn] of [['studio',()=>window.__liStudioPick&&__liStudioPick()],['cover',()=>{const b=S&&S.books&&S.books[0];window.__liCover&&b&&__liCover(b.id)}],['settings',()=>__liSettingsDlg()]]){await p2.evaluate(fn).catch(()=>{});await p2.waitForTimeout(700);await add(w);await p2.keyboard.press('Escape');await p2.evaluate(()=>{const x=document.querySelector('.modal.on');x&&x.classList.remove('on')});await p2.waitForTimeout(300)}
  await sweep(p2,l,'seeded');}
 ok(h2.errs.length===0,'no page errors (seeded)',h2.errs.join('|'));await h2.close();
 console.log(fail?'FAILED '+fail:'language: all checks passed');process.exit(fail?1:0)})();
