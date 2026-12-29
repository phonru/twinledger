'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const C=require('../compare.js'),S=require('../sheet.js'),D=require('../sample.js'),R=require('../review.js');
const {createHash}=require('node:crypto');
const sample=C.compare(S.parse(D.source),S.parse(D.target));
const pair=async()=>({source:await R.fingerprint(D.source,','),target:await R.fingerprint(D.target,','),size:sample.groups.length});
test('raw bytes and resolved delimiter identify ordered inputs',async()=>{
  const p=await pair();
  a.equal(p.source, createHash('sha256').update(','+D.source).digest('hex'));
  for (const hash of [await R.fingerprint(D.source,'\t'),await R.fingerprint(D.source.replace(/\r/g,''),','),
    await R.fingerprint('\uFEFF'+D.source,',')]) a.notEqual(p.source,hash);
  a.notEqual(p.source,p.target);
  await a.rejects(R.fingerprint(D.target,'auto'));
});
test('handback includes only opinions, permits exact re-import and isolates single tables',async()=>{
  const p=await pair(), marks=new Map();
  R.edit(marks,0,'follow','复查\n第三行',p.size);R.edit(marks,5,'seen','',p.size);
  const raw=R.write(p,marks);
  a.ok(!raw.includes('手冲杯组')&&!raw.includes('颜色')&&!raw.includes('001,手'));
  const m=R.merge(raw,p,new Map());
  a.deepEqual(m,marks);a.deepEqual(R.merge('\uFEFF'+raw,p,m),marks);
  const single={...p,target:null};
  a.throws(()=>R.merge(raw,single,marks));
  a.deepEqual(R.merge(R.write(single,marks),single,new Map()),marks);
  R.edit(marks,5,'todo','',p.size);a.equal(marks.size,1);
  R.edit(marks,5,'todo','仅记录',p.size);a.equal(marks.size,2);
});
test('mispaired or contradictory notes do not partially modify current opinions',async()=>{
  const p=await pair(), old=new Map([[2,{state:'seen',note:'checked'}]]);
  const raw=R.write(p,new Map([[1,{state:'follow',note:'additional'}],[2,{state:'seen',note:'other'}]]));
  a.throws(()=>R.merge(raw,p,old),/冲突/);
  a.throws(()=>R.merge(raw,{...p,source:p.target,target:p.source},old),/顺序/);
  a.throws(()=>R.merge(raw,{...p,size:p.size-1},old),/顺序/);
  a.equal(old.size,1);a.equal(old.get(2).note,'checked');
  a.equal(R.merge(R.write(p,new Map([[1,{state:'todo',note:'follow up'}]])),p,old).size,2);
});
test('reject malformed decision, invalid ID, duplicate ID, lone surrogate and excess note',async()=>{
  const p=await pair(), fresh=JSON.parse(R.write(p,new Map()));
  for(const record of [[10,'seen',''],[-1,'seen',''],[0.1,'seen',''],[0,'__proto__',''],[0,'seen',null],
    [0,'todo',''],[0,'seen','x'.repeat(401)],[0,'seen','\uD800'],[0,'seen','\0'],[0,'follow']]){
    fresh[4]=[record];
    a.throws(()=>R.merge(JSON.stringify(fresh),p,new Map()));
  }
  fresh[4]=[[1,'seen',''],[1,'seen','']];
  a.throws(()=>R.merge(JSON.stringify(fresh),p,new Map()),/重复/);
  a.throws(()=>R.merge('garbage',p,new Map()),/JSON/);
  a.throws(()=>R.merge('{}',p,new Map()),/格式/);
});
function readReport(csv){
  // Give the internal parser its required heading for a lossless table read.
  a.ok(csv.startsWith('\uFEFF'));
  return S.parse(csv.replace('"分组"','"HB.import_ref"'));
}
test('each input row occurs once, including empty refs and both sides of a duplicate group',()=>{
  const marks=new Map([[0,{state:'follow',note:'复查 "蓝"\r\n与红'}]]);
  const table=readReport(R.exportCSV(sample,marks));
  a.equal(table.rows.length,18);a.equal(table.rows.filter(r=>r.cells[4]==='118').length,3);
  for(const side of ['源表','目标表']){
    a.deepEqual(table.rows.filter(r=>r.cells[2]===side).map(r=>Number(r.cells[3])).sort((x,y)=>x-y),[2,3,4,5,6,7,8,9,10]);
  }
  a.deepEqual(table.rows[0].cells.slice(10,15),['3',"'-1",'','需跟进',marks.get(0).note]);
  a.equal(table.rows[1].cells[12],'本表找不到父级，先确认导出范围');
  a.equal(table.rows[1].cells[3],'5');
  a.equal(readReport(R.exportCSV(C.compare(S.parse(D.source)),marks)).rows.length,9);
});
test('spreadsheet-oriented CSV has distinguishable escaped leading characters',()=>{
  const values=['=1',"'=1",'  +1','@name','-2','＝1','\t@x','\u200B=1','normal'];
  const s=values.map((v,i)=>i+',"'+v+'"').join('\n');
  const one=C.compare(S.parse('HB.import_ref,HB.name\n'+s));
  const rows=readReport(R.exportCSV(one,new Map())).rows;
  a.deepEqual(rows.map(r=>r.cells[5]),values.map(v=>v==='normal'?v:"'"+v));
});
