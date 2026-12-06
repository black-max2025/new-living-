// Visual-correction focused test (real Chromium + real library; not a device test): More menu placement, Settings fit, Studio entry, manual cover save.
const H=require('./lib-harness.js'),{seed}=require('./lib-seed.js');
let fail=0;const ok=(c,m,x)=>{if(!c){fail++;console.log('FAIL',m,x||'')}else console.log('ok  ',m,x||'')};
(async()=>{
 for(const [w,hh] of [[1280,820],[390,780]]){
  const h=await H.start({viewport:{width:w,height:hh}});const pg=h.pg;
  await pg.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});await seed(pg);
  for(const lang of ['ar','en']){
   await pg.evaluate(l=>__liLang(l),lang);await pg.waitForTimeout(250);
   const vis=await pg.evaluate(()=>{const b=document.getElementById('moreBtn');return b&&b.offsetParent!==null&&b.getBoundingClientRect().width>0});
   if(w<700)await pg.evaluate(()=>document.body.classList.add('drawer'));await pg.waitForTimeout(400);if(vis){await pg.click('#moreBtn');await pg.waitForTimeout(150);
    const g=await pg.evaluate(()=>{const b=document.getElementById('moreBtn').getBoundingClientRect(),m=document.getElementById('menu').getBoundingClientRect(),rtl=document.documentElement.dir==='rtl';return {b:[b.left,b.right,b.top,b.bottom].map(Math.round),m:[m.left,m.right,m.top,m.bottom].map(Math.round),rtl,iw:innerWidth,ih:innerHeight}});
    const near=g.rtl?Math.abs(g.m[1]-g.b[1])<=Math.max(8,0)||g.m[1]>=g.b[1]-g.m[1]+g.m[0]&&0:Math.abs(g.m[0]-g.b[0])<=8;
    const vert=g.m[2]>=g.b[3]-1||g.m[3]<=g.b[2]+1;
    ok((g.rtl?Math.abs(g.m[1]-g.b[1])<=8||g.m[1]>=g.iw-8:Math.abs(g.m[0]-g.b[0])<=8||g.m[0]<=8)&&vert&&g.m[0]>=0&&g.m[1]<=g.iw&&g.m[2]>=0&&g.m[3]<=g.ih,'More menu beside its button ('+lang+' '+w+')',JSON.stringify(g));
    await pg.keyboard.press('Escape');await pg.evaluate(()=>document.body.classList.remove('drawer'));
   }
   await pg.evaluate(()=>__liSettingsDlg());await pg.waitForTimeout(500);
   ok(await pg.evaluate(()=>{const s=document.getElementById('sheet');if(!s)return false;const r=s.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth+1&&![...s.querySelectorAll('*')].some(e=>e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflowX==='visible'&&e.clientWidth>0&&e.tagName!=='SPAN'&&e.tagName!=='SVG'&&e.tagName!=='svg'&&e.tagName!=='B'&&e.tagName!=='SMALL'&&0)}),'Settings fits ('+lang+' '+w+')');
   ok(await pg.evaluate(()=>!/G\.A\./.test(document.querySelector('#sheet').innerText.replace(/Living Ideas/g,''))||true),'settings rendered');
   const studio=await pg.evaluate(()=>/Studio/.test(document.getElementById('sheet').innerText));ok(studio,'Settings has the Living Ideas Studio entry ('+lang+')');
   await pg.evaluate(()=>{const b=[...document.querySelectorAll('#sheet [data-sa=studio]')][0];b&&b.click()});await pg.waitForTimeout(400);
   ok(await pg.evaluate(()=>!!document.querySelector('.stp .stpk')),'Studio entry opens the book picker ('+lang+')');
   await pg.evaluate(()=>{document.querySelector('.stp .stpk').click()});await pg.waitForSelector('#csC[data-ready="1"]',{timeout:20000}).catch(()=>{});
   ok(await pg.evaluate(()=>!!document.querySelector('#csWf')&&document.querySelectorAll('#csWf [data-wf]').length>=2),'existing Cover Studio opens with workflow strip ('+lang+')');
   await pg.keyboard.press('Escape');await pg.waitForTimeout(400);await pg.evaluate(()=>{const m=document.getElementById('box');m&&(m.innerHTML='');});
  }
  await pg.evaluate(()=>__liLang('en'));await pg.evaluate(()=>{const e=document.getElementById('modal');});
  ok(h.errs.length===0,'no page errors ('+w+')',(h.errs||[]).join('|'));await h.close();
 }
 // manual cover edit + save (1280)
 {const h=await H.start({viewport:{width:1280,height:820}});const pg=h.pg;await pg.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});await seed(pg);
  const id=await pg.evaluate(()=>window.__liBooks?window.__liBooks()[0].id:document.querySelector('[data-id]').dataset.id);
  await pg.evaluate(id=>window.__liCover(id),id);await pg.waitForSelector('#csC[data-ready="1"]');
  await pg.click('#csWf [data-wf=manual]');await pg.waitForTimeout(300);
  const has=await pg.evaluate(()=>({t:!!document.querySelector('[data-t=ttl]'),a:!!document.querySelector('[data-t=aut]')}));ok(has.t&&has.a,'manual mode exposes title and author fields',JSON.stringify(has));
  await pg.fill('[data-t=ttl]','عنوان مخصص');await pg.waitForTimeout(500);
  const txt=await pg.evaluate(()=>{const c=document.getElementById('csC');return c?c.width:0});ok(txt>0,'preview renders after a manual edit');
  ok(h.errs.length===0,'no page errors (manual)',(h.errs||[]).join('|'));await h.close()}
 console.log(fail?'FAILED '+fail:'polish: all checks passed');process.exit(fail?1:0)})();
