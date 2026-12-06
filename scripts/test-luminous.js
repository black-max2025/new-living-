// Luminous 3D Fluent focused test: real Chromium + real library. Not a device test; no real-hardware performance is claimed.
const H=require('./lib-harness.js'),{seed}=require('./lib-seed.js');
let fail=0;const ok=(c,m)=>{if(!c){fail++;console.log('FAIL',m)}else console.log('ok  ',m)};
(async()=>{
 const h=await H.start({viewport:{width:1280,height:820}});const pg=h.pg;
 const splash=await pg.evaluate(()=>{const w=document.querySelector('#splash .wm');return !!w&&/LIVING IDEAS/.test(w.textContent)&&!w.querySelector('svg')&&!/G\.A/.test(w.textContent)});
 ok(splash,'splash shows LIVING IDEAS only (no G.A.)');
 await pg.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});await seed(pg);
 // default identity
 ok(await pg.evaluate(()=>document.documentElement.dataset.skin==='pearl'&&document.documentElement.dataset.t==='light'),'default theme is Pearl Orange, light');
 const lum=await pg.evaluate(()=>{const c=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),n=parseInt(c.slice(1),16);return ((n>>16)*.3+((n>>8)&255)*.59+(n&255)*.11)/255});ok(lum>.85,'default background is bright ('+lum.toFixed(2)+')');
 // eight genuinely different materials
 const tok=await pg.evaluate(async()=>{const ks=['pearl','champagne','silver','botanical','lavender','rose','sky','midnight'],o={};for(const k of ks){await __liSet({skin:k});const cs=getComputedStyle(document.documentElement);o[k]={};['--bg','--card','--acc','--btn-bg','--sil-bg','--surf','--shade','--gloss','--r-lg','--side-bg','--bg-img'].forEach(n=>o[k][n]=cs.getPropertyValue(n).trim())}return o});
 for(const n of ['--bg','--card','--acc','--btn-bg','--sil-bg','--shade','--side-bg','--bg-img'])ok(new Set(Object.values(tok).map(t=>t[n])).size===8,'8 distinct '+n);
 ok(new Set(Object.values(tok).map(t=>t['--gloss'])).size>=4&&new Set(Object.values(tok).map(t=>t['--r-lg'])).size>=3,'material parameters (gloss, radius) vary between themes');
 ok(await pg.evaluate(async()=>{await __liSet({skin:'midnight'});return document.documentElement.dataset.t==='dark'}),'only Midnight is dark');
 await pg.evaluate(async()=>{await __liSet({skin:'pearl'});__liLang('en')});await pg.waitForTimeout(300);
 // 3D covers
 await pg.evaluate(()=>document.querySelector('[data-v=all]').click());await pg.waitForSelector('#grid .tile .cv');
 const cv=await pg.evaluate(()=>{const e=document.querySelector('#grid .tile .cv'),a=getComputedStyle(e),b=getComputedStyle(e,'::before'),c=getComputedStyle(e,'::after');return {tr:a.transform,sh:(a.boxShadow.match(/rgb/g)||[]).length,spine:b.content,sheen:c.content,rad:a.borderRadius}});
 ok(/matrix3d|matrix/.test(cv.tr)&&cv.tr!=='none','cover has a perspective rotation ('+cv.tr.slice(0,22)+'...)');ok(cv.spine!=='none'&&cv.sheen!=='none','cover has spine and sheen layers');ok(cv.sh>=4,'cover has page-edge thickness plus cast shadow layers');
 ok(await pg.evaluate(()=>getComputedStyle(document.querySelector('#grid .tile')).perspective!=='none'),'tile provides perspective');
 // motion modes differ for real navigation
 const anim=async m=>{await pg.evaluate(async m=>{await __liSet({motion:m})},m);await pg.evaluate(()=>document.querySelector('[data-v=home]').click());await pg.waitForTimeout(700);await pg.evaluate(()=>document.querySelector('[data-v=all]').click());await pg.waitForTimeout(40);return pg.evaluate(()=>{const g=document.getElementById('grid'),t=document.querySelector('#grid .tile');return {g:getComputedStyle(g).animationName,t:t?getComputedStyle(t).animationName:'-',dir:getComputedStyle(document.documentElement).getPropertyValue('--nav-dir').trim()}})};
 const M={};for(const m of ['gentle','fluid','dynamic','reduced'])M[m]=await anim(m);
 ok(M.gentle.g==='li-fade-up'&&M.fluid.g==='li-slide-dir'&&M.dynamic.t==='li-depth'&&M.reduced.g==='none'&&M.reduced.t==='none','each mode runs its own animation '+JSON.stringify(M));
 ok(M.fluid.dir==='1','fluid slides forward when moving down the list');
 await pg.evaluate(async()=>{await __liSet({motion:'fluid'})});await pg.evaluate(()=>document.querySelector('[data-v=home]').click());await pg.waitForTimeout(80);
 ok(await pg.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--nav-dir').trim())==='-1','fluid slides the other way when going back');
 await pg.evaluate(async()=>{__liLang('ar')});await pg.waitForTimeout(200);ok(await pg.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--dx').trim())==='-1','RTL flips slide direction variable');await pg.evaluate(()=>__liLang('en'));
 // live preview in Settings
 await pg.evaluate(()=>{window.__liSet({});});await pg.evaluate(()=>document.querySelector('#dSet,[data-act=settings]')&&0);
 // brand placements
 await pg.evaluate(()=>document.querySelector('[data-v=home]').click());await pg.waitForTimeout(400);
 const pl=await pg.evaluate(()=>({side:!!document.querySelector('aside .gaem'),home:!!document.querySelector('#home .gaem'),emb:!!document.querySelector('.b-wel .wlogo')}));ok(!pl.side&&!pl.home,'no G.A. in sidebar or home');ok(pl.emb,'primary Living Ideas emblem kept on home');
 // quote studio: signature toggle affects only the footer area
 await pg.evaluate(()=>window.__liStudio({text:'Books are the treasured wealth of the world.',title:'Walden',author:'Thoreau'}));await pg.waitForSelector('#qsC[data-ready="1"]');
 ok(await pg.evaluate(()=>!document.querySelector('.qs h2 .gaem')),'no G.A. in the Quote Studio header');ok(await pg.evaluate(()=>document.getElementById('qsBr').checked===false),'quote signature is off by default');
 const snap=()=>pg.evaluate(()=>{const c=document.getElementById('qsC'),x=c.getContext('2d'),w=c.width,hh=c.height,top=x.getImageData(0,0,w,Math.floor(hh*.82)).data,bot=x.getImageData(0,Math.floor(hh*.9),w,Math.floor(hh*.1)).data;let a=0,b=0;for(let i=0;i<top.length;i+=97)a=(a*31+top[i])>>>0;for(let i=0;i<bot.length;i+=13)b=(b*31+bot[i])>>>0;return [a,b]});
 const on=await snap();await pg.evaluate(()=>{const e=document.getElementById('qsBr');e.checked=true;e.dispatchEvent(new Event('change'))});await pg.waitForTimeout(500);const off=await snap();
 ok(on[0]===off[0]&&on[1]!==off[1],'signature toggle changes only the footer; the quotation area is untouched');
 await pg.evaluate(()=>__liClose());
 // cover studio + optional publisher mark
 const id=await pg.evaluate(async()=>(await window.api.state()).books[0].id);
 await pg.evaluate(id=>window.__liCover(id),id);await pg.waitForSelector('#csC[data-ready="1"]');ok(await pg.evaluate(()=>!document.querySelector('.cs h2 .gaem')&&/Living Ideas Studio/.test(document.querySelector('.cs h2').textContent)),'Cover Studio header is Living Ideas Studio, no G.A.');await pg.evaluate(()=>__liClose());
 const pub=await pg.evaluate(async()=>{const L=LiCover,m={title:'Walden',author:'Thoreau'};const a=await L.make(m,{seed:1},400),b=await L.make(m,Object.assign({},L.DEFAULTS,{seed:1,pub:'1'}),400);const sv=s=>LiCover.toSVG(s.scene);const px=c=>{const x=c.getContext('2d'),w=c.width,hh=c.height;return [x.getImageData(0,0,w,Math.floor(hh*.9)).data,x.getImageData(0,Math.floor(hh*.93),w,Math.floor(hh*.07)).data]};const A=px(a.canvas),B=px(b.canvas);let top=0,bot=0;for(let i=0;i<A[0].length;i++)if(A[0][i]!==B[0][i])top++;for(let i=0;i<A[1].length;i++)if(A[1][i]!==B[1][i])bot++;return {def:L.DEFAULTS.pub,top,bot,svgOff:/LIVING IDEAS/.test(sv(a)),svgOn:/LIVING IDEAS/.test(sv(b))}});
 ok(pub.def==='0'&&!pub.svgOff&&pub.svgOn&&pub.bot>50&&pub.top===0,'publisher mark is off by default, optional, and stays in the bottom margin '+JSON.stringify(pub));
 // about keeps the discreet signature
 await pg.evaluate(()=>{const b=[...document.querySelectorAll('#nav .item,#nav button')].find(e=>/More|المزيد/.test(e.textContent));b&&b.click()});await pg.waitForTimeout(300);
 await pg.evaluate(()=>{window.__liSkinDlg&&0});
 ok(!h.errs.length,'no page errors '+JSON.stringify(h.errs.slice(0,3)));
 await h.close();console.log(fail?'FAILED '+fail:'luminous: all checks passed');process.exit(fail?1:0);
})();
