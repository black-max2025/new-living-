// Living Ideas Collection focused test (real Chromium + real library UI; network download is STUBBED via api.fetchCatalog). Not a device test; downloads are NOT tested.
const H=require('./lib-harness.js'),{seed}=require('./lib-seed.js');
let fail=0;const ok=(c,m)=>{if(!c){fail++;console.log('FAIL',m)}else console.log('ok  ',m)};
(async()=>{
 const h=await H.start({viewport:{width:1200,height:900}});const pg=h.pg;
 await pg.evaluate(()=>{const s=document.getElementById('splash');if(s)s.remove()});await seed(pg);
 const cat=await pg.evaluate(()=>fetch('catalog/classics-100.json').then(r=>r.json()));
 ok(cat.length===100&&new Set(cat.map(r=>r.id)).size===100,'offline catalog has 100 unique records');
 ok(cat.filter(r=>r.direct_download_url).length===44&&cat.filter(r=>!r.direct_download_url).length===56,'44 direct / 56 page-only records');
 const nav=await pg.evaluate(()=>{const e=document.querySelector('[data-v="cls"]');if(e)e.click();return !!e});ok(nav,'collection entry exists in navigation');
 await pg.waitForSelector('.clc',{timeout:8000});
 ok(await pg.evaluate(()=>document.querySelectorAll('#clGrid .clc').length)===100,'grid shows all 100 books');
 ok(await pg.evaluate(()=>document.querySelectorAll('.clfeat .clc').length)>0,'featured selection shown');
 // search + filters
 await pg.fill('#clq','Dostoevsky');await pg.waitForTimeout(400);const n1=await pg.evaluate(()=>document.querySelectorAll('#clGrid .clc').length);ok(n1>0&&n1<100,'author search narrows results ('+n1+')');
 await pg.fill('#clq','');await pg.waitForTimeout(400);
 await pg.selectOption('#clD','p');await pg.waitForTimeout(200);ok(await pg.evaluate(()=>document.querySelectorAll('#clGrid .clc').length)===56,'page-only filter = 56');
 await pg.selectOption('#clD','d');await pg.waitForTimeout(200);ok(await pg.evaluate(()=>document.querySelectorAll('#clGrid .clc').length)===44,'direct filter = 44');
 await pg.selectOption('#clD','');
 // details: page-only record
 const pi=cat.findIndex(r=>!r.direct_download_url),di=cat.findIndex(r=>r.direct_download_url);
 await pg.evaluate(()=>{window.__op=[];window.api.openUrl=u=>{window.__op.push(u);return Promise.resolve()}});
 await pg.click('#clGrid .clc[data-ci="'+pi+'"]');await pg.waitForSelector('#clPage');ok(!(await pg.$('#clGet')),'page-only record has no download button');
 await pg.click('#clPage');ok((await pg.evaluate(()=>window.__op))[0]===cat[pi].source_page_url,'official page opened through api.openUrl');
 await pg.click('#clX');
 // details + stubbed import for direct record
 await pg.evaluate(()=>{window.api.fetchCatalog=(u,p)=>{p&&p(500,1000);const html='<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body><h1>Chapter</h1>'+'<p>text text text text text text text text.</p>'.repeat(80)+'</body></html>';return Promise.resolve(new Blob([html],{type:'text/html'}))}});
 const before=await pg.evaluate(async()=>(await window.api.state()).books.length);
 await pg.click('#clGrid .clc[data-ci="'+di+'"]');await pg.waitForSelector('#clGet');await pg.click('#clGet');
 await pg.waitForSelector('#clOpen',{timeout:15000});
 const st=await pg.evaluate(async()=>{const s=await window.api.state();return {n:s.books.length,imp:s.settings.clsImp,books:s.books}});
 ok(st.n===before+1,'one book added to the existing library (no second library)');
 const bid=st.imp[cat[di].id];const bk=st.books.find(b=>b.id===bid);ok(!!bk&&bk.title===cat[di].title,'imported book titled from catalog and mapped in settings');
 await pg.click('#clX');
 ok(await pg.evaluate(()=>document.querySelector('#clGrid .clb.in')!==null),'card shows "in library" state');
 // failure path: no book added
 const dj=cat.findIndex((r,i)=>r.direct_download_url&&i!==di);
 await pg.evaluate(()=>{window.api.fetchCatalog=()=>Promise.reject(new Error('net'))});
 await pg.click('#clGrid .clc[data-ci="'+dj+'"]');await pg.waitForSelector('#clGet');await pg.click('#clGet');await pg.waitForSelector('.clerr',{timeout:8000});
 ok(await pg.evaluate(async()=>(await window.api.state()).books.length)===before+1,'failed download adds nothing and shows an error');
 await pg.click('#clX');
 // themes and languages
 for(const th of ['light','dark','sepia']){await pg.evaluate(t=>{document.documentElement.setAttribute('data-theme',t)},th);}
 for(const l of ['ar','en','fr','es','it','id']){await pg.evaluate(async l=>{await window.api.settings({lang:l})},l);await pg.waitForTimeout(250);}
 for(const l of ['en','fr','es','it','id']){await pg.evaluate(async l=>{await window.api.settings({lang:l})},l);await pg.waitForTimeout(300);const ar=await pg.evaluate(()=>[...document.querySelectorAll('#nav .item')].map(e=>e.textContent).filter(t=>/[\u0600-\u06FF]/.test(t)));ok(!ar.length,'no Arabic in sidebar for '+l+' '+ar.join('|'))}
 ok(await pg.evaluate(()=>document.querySelectorAll('#clGrid .clc').length)>0,'collection renders after theme/language switches');
 ok(!h.errs.length,'no page errors '+JSON.stringify(h.errs.slice(0,3)));
 await h.close();console.log(fail?'FAILED '+fail:'collection: all checks passed');process.exit(fail?1:0);
})();
