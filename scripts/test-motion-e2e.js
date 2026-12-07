// End-to-end motion + page turning inside the REAL library page and the REAL reader frame (Chromium; not a device test).
const H=require('./lib-harness.js'),{seed}=require('./lib-seed.js'),fs=require('fs');
let fail=0;const ok=(c,m,x)=>{if(!c){fail++;console.log('FAIL',m,x||'')}else console.log('ok  ',m,x||'')};
const R=__dirname+'/..';
(async()=>{
 const para=i=>'<p>هذه فقرة رقم '+i+' من الكتاب، وفيها كلمات كثيرة لتمتلئ الصفحة وتنتقل إلى ما بعدها بصورة طبيعية ومريحة للعين أثناء القراءة الطويلة.</p>';
 const body='<section class="epub-ch"><h2>الفصل 1</h2>'+Array.from({length:120},(_,i)=>para(i)).join('')+'</section>';
 const doc='<!doctype html><html lang="ar" dir="rtl"><body>'+body+'<script>window.__LI={ui:"ar",id:"b1"}<\/script><script>'+fs.readFileSync(R+'/web-src/tts-prep.js','utf8').replace(/<\/script/g,'<\\/script')+'<\/script><script>'+fs.readFileSync(R+'/web-src/reader.js','utf8').replace(/<\/script/g,'<\\/script')+'<\/script><script>'+fs.readFileSync(R+'/web-src/dock.js','utf8').replace(/<\/script/g,'<\\/script')+'<\/script></body></html>';
 for(const os of ['no-preference','reduce']){
  const h=await H.start({viewport:{width:1280,height:820}});const pg=h.pg;await pg.emulateMedia({reducedMotion:os});
  await pg.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});await seed(pg);
  await pg.evaluate(d=>{window.api.frameSrc=async()=>({srcdoc:d})},doc);
  const dlg=async m=>{await pg.evaluate(m=>__liSet({motion:m}),m);await pg.evaluate(()=>__liSettingsDlg());await pg.waitForTimeout(60);const r=await pg.evaluate(()=>{const b=document.querySelector('#box'),c=getComputedStyle(b);return c.animationName+'|'+c.animationDuration}) ;await pg.keyboard.press('Escape');await pg.waitForTimeout(700);return r};
  {const o={};for(const m of ['gentle','fluid','dynamic','reduced'])o[m]=await dlg(m);
   ok(new Set([o.gentle,o.fluid,o.dynamic]).size===3&&/^none|\|0(\.0+)?m?s$|0\.001s/.test(o.reduced),'Settings dialog animation differs per mode (OS '+os+')',JSON.stringify(o));}
  // OS "reduce motion" must not cancel a motion mode the user picked
  for(const m of ['gentle','fluid','dynamic','reduced']){
   await pg.evaluate(m=>__liSet({motion:m}),m);await pg.waitForTimeout(100);
   const info=await pg.evaluate(()=>{const t=document.querySelector('.tile');if(t){t.click()}return 1});
   await pg.waitForSelector('#reader.on',{timeout:8000}).catch(()=>{});
   const a=await pg.evaluate(()=>{const R=document.getElementById('reader'),cs=getComputedStyle(R);return {name:cs.animationName,dur:cs.animationDuration}});
   if(m==='reduced')ok(a.name==='none'||parseFloat(a.dur)<.01,'OS '+os+' / reduced: reader opens without animation',JSON.stringify(a));
   else ok(a.name!=='none'&&parseFloat(a.dur)>=.2,'OS '+os+' / '+m+': opening a book runs a real animation',JSON.stringify(a));
   const fr=pg.frames().find(f=>f!==pg.mainFrame());
   if(fr){await pg.waitForTimeout(700);
    const mo=await fr.evaluate(()=>document.documentElement.getAttribute('data-li-motion'));ok(mo===m,'motion mode reaches the reader frame ('+m+')',mo);
    if(m==='dynamic'){await fr.evaluate(()=>document.querySelector('#dkB')&&document.querySelector('#dkB').click());await pg.waitForTimeout(250);
     await fr.evaluate(()=>{const b=document.querySelector('[data-a=bmode][data-v=book]');b&&b.click()});await pg.waitForTimeout(400);
     const on=await fr.evaluate(()=>!!(window.__liPg&&window.__liPg.on));ok(on,'paged mode starts from the real reader UI');
     if(on){await pg.keyboard.press('Escape');
      const t0=await fr.evaluate(()=>{const b=document.body,s0=b.scrollLeft;window.__liPg.turn(1);return new Promise(r=>setTimeout(()=>r({tf:getComputedStyle(b).transform,same:b.scrollLeft===s0}),90))});
      ok(t0.tf!=='none'&&t0.same,'real reader: page turn animates the outgoing page first (OS '+os+')',JSON.stringify(t0));
      await pg.waitForTimeout(700);ok(await fr.evaluate(()=>window.__liPg.pos()===1&&!window.__liPg.busy),'page changed after the turn');
      await fr.evaluate(()=>window.__liPg.go(0,true));await pg.waitForTimeout(100);
      await pg.evaluate(()=>document.getElementById('frame').focus());await fr.evaluate(()=>window.focus());await pg.keyboard.press('ArrowLeft');await pg.waitForTimeout(700);
      ok(await fr.evaluate(()=>window.__liPg.pos()===1),'keyboard (RTL: ArrowLeft = next) turns the page');}
    }}
   await pg.evaluate(()=>{const b=document.getElementById('back');b&&b.click()});await pg.waitForTimeout(500);
  }
  ok(h.errs.length===0,'no page errors',h.errs.join('|'));await h.close();}
 console.log(fail?'FAILED '+fail:'motion e2e: all checks passed');process.exit(fail?1:0)})();
