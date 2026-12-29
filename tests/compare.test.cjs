'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../compare.js');
const {REF:R,PARENT:P,QTY:Q,URL:U}=C, F='HB.field.Color', N='HB.name';
function fixture(headers,values){
  const columns=new Map();
  headers.forEach((h,i)=>{if(!columns.has(h))columns.set(h,[]);columns.get(h).push(i);});
  return {headers,columns,rows:values.map((cells,i)=>{
    assert.equal(cells.length,headers.length);return {line:i+2,cells};
  })};
}
function compare(headers,a,b){return C.compare(fixture(headers,a),fixture(headers,b));}
function at(result,ref){return result.groups.find(g=>g.ref===ref);}
test('equal totals conceal missing refs, a new ref, and duplicate-field losses',()=>{
  const r=compare([R,P,Q,F,F],
    [['p','','1','',''],['001','p','3','red','blue'],['b','','1','',''],['x','','1','red','red'],['y','','1','red','blue']],
    [['y','','1','blue','red'],['x','','1','','red'],['d','','1','',''],['001','z','2','','blue'],['p','','1','','']]);
  assert.deepEqual(r.groups.map(g=>[g.ref,g.status,g.changes]),[
    ['p','same',0],['001','changed',3],['b','left',0],['x','changed',1],['y','same',0],['d','right',0]]);
  assert.equal(r.paired,4);assert.equal(r.flagged,1);
  const g=at(r,'001');assert.match(g.b[0].issues[0].note,/找不到父级/);
  const d=C.details(r,g);
  assert.equal(d.find(x=>x.key===Q).delta,'-1');
  assert.deepEqual(d.find(x=>x.key===F).target,[{value:'',column:4,line:5},{value:'blue',column:5,line:5}]);
});
test('same asset ID 42 is not a replacement for the import ref',()=>{
  const r=compare([R,'HB.asset_id',N,'HB.archived'],[['A','42','灯','false']],
    [['A','42','灯','true'],['B','42','灯','false']]);
  assert.equal(r.counts.changed,1);assert.equal(r.counts.left,0);assert.equal(r.counts.right,1);
  assert.equal(C.details(r,at(r,'A')).filter(f=>f.changed)[0].key,'HB.archived');
});
test('no fallback matching, common content needed for value comparison',()=>{
  const r=compare([R,N],[['1','茶杯']],[['01','茶杯']]);
  assert.equal(r.paired,0);assert.equal(r.groups.length,2);
  const t=C.compare(fixture([R,N],[['a','同名']]),fixture([R,Q],[['a','1']]));
  assert.equal(t.counts.limited,1);assert.equal(t.fields.filter(f=>f.changedSchema).length,2);
  assert.equal(C.details(t,t.groups[0]).find(f=>f.key===N).target.length,0);
});
test('duplicate references quarantine every occurrence on both sides',()=>{
  const r=compare([R,N],[['a','单'],['b','双1'],['b','双2']],[['a','甲'],['a','乙'],['b','丙']]);
  assert.equal(r.paired,0);assert.equal(r.counts.duplicate,2);
  assert.equal(at(r,'a').b.length,2);assert.equal(at(r,'b').a.length,2);
  assert.deepEqual(C.details(r,r.groups[0]),[]);
});
test('do not coalesce empty, padded, overlong or invisible references',()=>{
  const invalid=['',' ','A ','A\u200B','a\tb','a\nb','\uFEFFx','a'.repeat(101)];
  const r=compare([R],invalid.map(x=>[x]),invalid.map(x=>[x]));
  assert.equal(r.counts.bad,2*invalid.length);assert.ok(r.groups.every(g=>g.a.length+g.b.length===1));
  assert.equal(C.refIssue('😀'.repeat(100)),'');
});
test('single side checks self references, loops and unresolved/duplicate parents',()=>{
  const r=C.compare(fixture([R,P],[['start','x'],['x','y'],['y','z'],['z','x'],['t','t'],
    ['u','outside'],['v','q'],['q',''],['q',''],['a',' p']]));
  assert.equal(r.right,null);assert.equal(r.counts.ready,8);assert.equal(r.counts.duplicate,1);
  assert.deepEqual(r.left.entries.map(e=>e.issues.some(issue=>issue.note.includes('成环'))),
    [false,true,true,true,false,false,false,false,false,false]);
  for(const [id,expect] of [['t',/自身/],['u',/找不到/],['v',/多个/],['a',/格式/]]){
    assert.match(at(r,id).a[0].issues[0].note,expect);
  }
});
test('URL is only a hint for entity type, instance and random IDs can differ',()=>{
  const a='https://one.invalid/item/77602076-8c75-46a6-8de3-473c38fcb45d';
  const b='/location/07602076-8c75-46a6-8de3-473c38fcb45d';
  assert.equal(C.kind(a+'?x='+b),'unknown');
  assert.equal(C.kind('https:/'+b),'unknown');
  assert.equal(C.kind('/'+b),'unknown');
  assert.equal(C.kind('https://new.invalid/base'+b),'location');
  assert.equal(C.kind('file:///drive'+b),'unknown');
  const r=compare([R,U,N,P],[['a',a,'test',''],['b',a,'test',''],['c',b,'A',''],['d','','test','c']],
   [['a',b.replace('location','item'),'test',''],['b',b,'test',''],['c',b,'A',''],['d','','test','c']]);
  assert.equal(at(r,'a').status,'same');assert.equal(at(r,'b').status,'incompatible');
  assert.equal(at(r,'d').risk,true);assert.equal(r.paired,3);
});
test('decimal math preserves long precision and never assumes unknown is zero',()=>{
  for(const [a,b,n] of [['0.10','0.3','+0.2'],['-0.10','0.001','+0.101'],['5.000','00005','0'],
    ['9007199254740992','9007199254740993','+1'],['0','-0','0'],['3','2','-1'],
    ['0.000000000000000001','0','-0.000000000000000001'],['','0',null],['1e2','100',null],
    ['Infinity','0',null],['2.','2',null],['9'.repeat(401),'0',null]])assert.equal(C.delta(a,b),n);
  const r=compare([R,Q],[['a','1.0'],['b',''],['c','unknown']],[['a','1'],['b','0'],['c','unknown']]);
  assert.equal(at(r,'a').status,'same');assert.equal(at(r,'b').status,'changed');assert.equal(r.flagged,2);
});
test('a parent type warning must not hide a reference loop',()=>{
  const r=C.compare(fixture([R,P,U],[['A','B','/location/07602076-8c75-46a6-8de3-473c38fcb45d'],
    ['B','A','/item/07602076-8c75-46a6-8de3-473c38fcb45d']]));
  for(const e of r.left.entries)assert.ok(e.issues.some(x=>x.note.includes('成环')));
  assert.equal(r.left.entries[1].issues.length,2);
});
test('exact text is preserved with special object keys and non-equivalent visible refs',()=>{
  const refs=['__proto__','constructor','001','1','a','A','é','e\u0301',"'=X",'=X'];
  const left=refs.map(k=>[k,'灯','x']),right=refs.map(k=>[k,'灯','y']).reverse();
  const r=compare([R,N,'HB.field.__proto__'],left,right);
  assert.equal(r.counts.changed,refs.length);
  assert.ok(r.groups.every(g=>g.changes===1));
});
test('column reordering, extra empty custom headers and absent keys remain distinct',()=>{
  const r=C.compare(fixture([R,F,F,N], [['a','红','蓝','书'],['b','','','书']]),
    fixture([N,F,R,F,F,'HB.description'],[['书','','a','蓝','红',''],['书',' ','b','','','']]));
  assert.equal(r.counts.same,1);assert.equal(r.counts.changed,1);
  assert.deepEqual(r.fields.filter(f=>f.changedSchema).map(f=>f.key),[F,'HB.description']);
  const a=C.details(r,at(r,'a')).find(f=>f.key===F);
  assert.deepEqual(a.source.map(c=>c.column),[2,3]);assert.deepEqual(a.target.map(c=>c.column),[2,4,5]);
});
test('multiple occurrences agree with a sorted-list oracle over 1,000 generated pairs',()=>{
  let seed=9001;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>16;};
  const list=()=>Array.from({length:random()%8},()=>['','r','g','r',' ','é','e\u0301'][random()%7]);
  for(let i=0;i<1000;i++){
    const a=list(),b=i%3===0?[...a].reverse().concat(''):list();
    const sorted=v=>JSON.stringify(v.filter(Boolean).sort());
    assert.equal(C.sameBag(a,b),sorted(a)===sorted(b));
  }
});
test('cycle detection agrees with walking from each node back to itself',()=>{
  let seed=1;
  function random(n){seed=(Math.imul(seed,1103515245)+12345)>>>0;return (seed>>>8)%n;}
  for(let round=0;round<250;round++){
    const n=5+random(28),parents=Array.from({length:n},()=>random(n+2));
    const data=parents.map((p,i)=>[String(i),p<n?String(p):'']);
    const ledger=C.compare(fixture([R,P],data));
    for(let i=0;i<n;i++){
      let j=parents[i],cycle=false;
      for(let k=0;k<n&&j<n;k++,j=parents[j])if(i===j){cycle=true;break;}
      assert.equal(ledger.left.entries[i].issues.some(e=>/自身|成环/.test(e.note)),cycle);
    }
  }
});
test('10,000 records with a long shared tail process without recursive descent',()=>{
  const data=Array.from({length:10000},(_,i)=>[String(i),i===9999?'':String(i+1),'0.55']);
  const r=compare([R,P,Q],data,[...data].reverse());
  assert.equal(r.paired,10000);assert.equal(r.counts.same,10000);assert.equal(r.flagged,0);
  assert.deepEqual(data[0],['0','1','0.55']);
});
