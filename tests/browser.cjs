'use strict';
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {browserTest}=require('../tools/browser.cjs');
const {parse}=require('../sheet.js');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.studio','twinledger-qa');
fs.mkdirSync(dir,{recursive:true});
const artifact=process.argv[2]||path.join(root,'releases','twinledger-1.0.0.html');
const src=fs.readFileSync(artifact);
const asFile=(name,text)=>({name,mimeType:name.endsWith('.json')?'application/json':'text/plain',buffer:Buffer.from(text)});
browserTest(artifact,async page=>{
  const q=s=>page.locator(s),click=s=>q(s).click(),text=s=>q(s).innerText(),file=(s,name,raw)=>q(s).setInputFiles(asFile(name,raw));
  const close=id=>click('#'+id+' [data-close]');
  const dialog=async(id='loadBox')=>{await q('#'+id).waitFor({state:'hidden'});};
  const apply=async()=>{await click('#apply');await dialog();};
  const snap=async(name,fullPage=true)=>page.screenshot({path:path.join(dir,name+'.png'),fullPage});
  const width=async(w,h=930)=>{
    await page.setViewportSize({width:w,height:h});
    const sizes=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,...Array.from(document.querySelectorAll('dialog[open]'),d=>d.scrollWidth-d.clientWidth)]);
    a.ok(sizes[0]<=sizes[1]+1&&sizes.slice(2).every(n=>n<=1),'horizontal overflow '+sizes);
  };
  async function download(sel){
    const [d]=await Promise.all([page.waitForEvent('download',{timeout:6000}),click(sel)]);
    a.equal(await d.failure(),null);return fs.readFileSync(await d.path(),'utf8');
  }
  const counts=async()=>q('.stat b').allTextContents();
  await q('.record').first().waitFor();
  a.deepEqual(await counts(),['10','3','1','1','2','3']);
  a.equal(await text('#title'),'手冲杯组');
  a.match(await text('#diff'),/差额 -1/);a.match(await text('#diff'),/源表多 1 次/);
  a.match(await text('#notes'),/BX-09/);
  await width(1440,990);await snap('desktop');
  for(const w of [1140,900,390,320]){
    await width(w,840);
    if(w===390)await snap('phone');
  }
  await width(390,650);
  await click('.record[data-id="0"]');
  const top=()=>q('#detail').evaluate(d=>d.getBoundingClientRect().top);
  const initialTop=await top();await click('#next');
  a.ok(Math.abs(initialTop-await top())<3,'next group should keep the detail in view');
  await click('#previous');await click('#schemaButton');await width(320);a.match(await text('#schema'),/8、9/);
  await close('schemaBox');
  await click('#guide');await width(320);await page.keyboard.press('Escape');await dialog('guideBox');
  await width(1360);
  await click('.stat[data-filter="attention"]');a.equal(await q('.record').count(),2);
  a.equal(await q('#diff details').count(),3);
  await q('#diff summary').last().click();a.match(await text('#diff'),/相机皮套/);
  await q('#diff details[open] .value').first().waitFor();
  a.match(await text('#diff details[open] .table'),/119/);
  await snap('conflict');
  await click('#next');a.match(await text('#badge'),/无效引用/);
  await click('#reset');await click('#more');a.equal(await q('#diff .cells').count(),9);
  await click('#escaped');a.match(await text('#diff'),/"手冲杯组"/);
  await click('#reset');
  const note='复查 "BX-09"\n与 <span>原表</span> 对照';
  await q('#memo').fill(note);a.match(await text('#progress'),/仅备注 1/);
  await q('#search').fill('手冲');await q('#filter').selectOption('todo');
  await click('[data-mark="follow"]');
  a.equal(await q('#search').inputValue(),'手冲');a.equal(await q('#filter').inputValue(),'all');
  await q('#search').fill('复查');a.equal(await q('.record').count(),1);
  await click('#share');await width(390);
  const raw=await download('#save');
  a.match(await q('#progress').textContent(),/尚未确认保存/);
  await width(320);await click('#savedHere');a.doesNotMatch(await q('#progress').textContent(),/尚未确认保存/);
  const csv=await download('#csv');
  a.ok(!raw.includes('手冲杯组'));a.ok(raw.includes('复查'));
  const table=parse(csv.replace('"分组"','"HB.import_ref"'));
  a.equal(table.rows.length,18);a.equal(table.rows[0].cells[14],note);
  a.equal(table.rows.filter(r=>r.cells[4]==='118').length,3);
  await close('shareBox');await width(1360);
  await click('#open');await click('#sample');a.match(await text('#loadError'),/勾选/);
  await click('#discard');await click('#sample');await dialog();
  a.equal(await q('#memo').inputValue(),'');
  await click('#share');
  // Saved data resolved in the same task as close cannot leak into the current review.
  await page.evaluate(()=>{
    const original=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      const bytes=await original.call(this);
      if(this.name==='race.json')return new Promise(resolve=>{window.returnResult=()=>resolve(bytes);});
      return bytes;
    };
  });
  await file('#restoreFile','race.json',raw);
  await page.waitForFunction(()=>!!window.returnResult);
  await page.evaluate(()=>{
    document.querySelector('#shareBox [data-close]').click();
    window.returnResult();
  });
  await page.waitForTimeout(80);a.equal(await q('#memo').inputValue(),'');
  await click('#share');await file('#restoreFile','notes.json',raw);
  await q('#shareStatus').filter({hasText:'合并 1 组'}).waitFor();
  await close('shareBox');a.equal(await q('#memo').inputValue(),note);
  await q('#memo').fill('本地新意见');await click('#share');
  await file('#restoreFile','conflict.json',raw);await q('#shareStatus').filter({hasText:'冲突'}).waitFor();
  await close('shareBox');a.equal(await q('#memo').inputValue(),'本地新意见');

  // Invalid files must not replace the working pair or its comments.
  await click('#open');await click('#discard');
  await file('#file0','bad.csv','HB.import_ref,HB.tags,HB.labels\nr,a,b');
  await click('#apply');await q('#loadError').filter({hasText:'别名冲突'}).waitFor();
  await file('#file0','invalid.csv',Buffer.from([0xff,0xfe,0x00,0x00]));
  await click('#apply');await q('#loadError').filter({hasText:'UTF-8'}).waitFor();
  await width(320);await close('loadBox');a.equal(await q('#memo').inputValue(),'本地新意见');
  await width(1320);

  const h='HB.import_ref,HB.name,HB.parent_import_ref,HB.quantity,HB.field.颜色,HB.field.颜色';
  const attack='<img src=x onerror=alert(1)>';
  const A=h+'\r\n0001,"双行\r\n杯",p,0.10,黑,黑\r\np,'+attack+',,1,,\r\nx,托盘,,2,,\r\nu,灯,v,2,,\r\nv,伞,u,1,,';
  const B=h.replaceAll(',','\t')+'\n0001\t"双行\r\n杯"\tp\t0.3\t\t黑\np\t'+attack+'\t\t1\t\t\nx\t托盘\t\t2\t\t';
  await click('#open');await click('#discard');await file('#file0','柜 A.csv',A);
  await apply();a.match(await text('#heading'),/预检/);a.equal(await q('#demo').isVisible(),false);
  await q('#filter').selectOption('risk');a.equal(await q('.record').count(),2);a.match(await text('#notes'),/成环/);
  await click('#open');await file('#file1','柜 B.tsv',B);await apply();
  a.deepEqual(await counts(),['5','1','2','0','0','2']);
  a.match(await text('#diff'),/差额 \+0.2/);
  await q('#search').fill('onerror');a.equal(await text('#title'),attack);a.equal(await q('img').count(),0);
  a.match(await text('#subtitle'),/源表起始行 4/);
  await click('#open');await click('#swap');await apply();a.match(await text('#diff'),/差额 -0.2/);
  await click('#share');await file('#restoreFile','wrong.json',raw);await q('#shareStatus').filter({hasText:'顺序'}).waitFor();
  await close('shareBox');
  await click('#open');await file('#file1','other.csv','HB.import_ref,HB.name\ny,杯');await apply();
  a.match(await text('#alert'),/没有可配对/);a.match(await text('#alert'),/不能对比/);
  await click('#schemaButton');a.match(await text('#schema'),/无此列/);await close('schemaBox');

  // Deliver a late read after closing the dialog. A stale operation must not take over.
  await page.evaluate(()=>{
    const orig=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      if(this.name!=='slow.csv')return orig.call(this);
      return new Promise(resolve=>{window.finishOldRead=()=>resolve(orig.call(this));});
    };
  });
  const old=await text('#sourceName');
  await click('#open');await file('#file0','slow.csv',A);await click('#apply');
  await page.waitForFunction(()=>typeof window.finishOldRead==='function');
  await close('loadBox');await dialog();await page.evaluate(()=>window.finishOldRead());
  await page.waitForTimeout(80);a.equal(await text('#sourceName'),old);
  await page.evaluate(()=>{
    const press=sel=>document.querySelector(sel).click();
    press('#open');press('#loadBox [data-close]');press('#open');
  });
  await page.waitForTimeout(80);a.equal(await q('#slots .slot').count(),2);
  const unicode='HB.import_ref,HB.name,HB.notes\nA,a\u00a0b,Box45\nB,e\u0301,Box20';
  await file('#file0','源.csv',unicode);
  await file('#file1','目标.csv',unicode.replace('\u00a0',' ').replace('e\u0301','é'));
  await apply();a.equal(await text('[data-filter="changed"] b'),'2');
  await q('#search').fill('box45');a.equal(await q('.record').count(),1);
  await click('#escaped');a.match(await text('#diff'),/\\u\{A0\}/);
  await q('#search').fill('Box20');a.match(await text('#diff'),/\\u\{301\}/);
  await click('#clear');await click('#erase');a.equal(await q('.record').count(),0);
  a.ok(await q('#share').isDisabled());a.ok(!(await q('body').textContent()).includes('Box45'));
  await click('#open');await file('#file0','empty.csv',h);await apply();
  a.match(await text('#alert'),/只有表头/);a.ok(await q('#blank').isVisible());
  // Long names, CSV fields and a large paginated comparison.
  const large=['HB.import_ref,HB.name,HB.quantity',...Array.from({length:10000},(_,i)=>i+',茶杯'+i+',1')].join('\n');
  await click('#open');await file('#file0','a.csv',large);
  await file('#file1','b.tsv',large.replaceAll(',','\t').replace('茶杯9999\t1','茶杯9999\t0.5'));
  await apply();a.deepEqual(await counts(),['10000','1','0','0','0','9999']);
  await width(320);await click('#nextPage');a.equal(await text('#title'),'茶杯10');
  await click('.stat[data-filter="changed"]');a.equal(await text('#title'),'茶杯9999');
  a.match(await text('#diff'),/-0\.5/);await width(390);
  await click('#share');await width(320);
  const report=await download('#csv');a.equal(report.trim().split('\n').length,20001);
  await close('shareBox');
  a.deepEqual(fs.readFileSync(artifact),src);
  console.log('Paired sample, single preflight, duplicate fields, alias failure, 2-way progress, stale read, 10,000 pairs and 20,000 CSV rows passed.');
}).catch(e=>{console.error(e);process.exitCode=1;});
