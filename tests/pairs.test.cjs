'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {parse}=require('../sheet.js'), C=require('../compare.js'),D=require('../sample.js');
test('end-to-end sample has equal row counts but distinct actionable differences',()=>{
  const r=C.compare(parse(D.source),parse(D.target));
  a.equal(r.left.entries.length,9);a.equal(r.right.entries.length,9);
  a.deepEqual(r.counts,{bad:1,duplicate:1,incompatible:0,left:1,right:1,changed:3,same:3,limited:0,ready:0});
  a.equal(r.paired,6);a.equal(r.flagged,3);a.equal(r.groups.length,10);
  a.equal(r.groups[0].changes,3);
  a.equal(C.details(r,r.groups[0]).find(x=>x.key===C.QTY).delta,'-1');
  a.equal(r.groups.find(x=>x.ref==='SQ-08').changes,1);
  a.equal(r.groups.find(x=>x.ref==='BK-11').changes,0);
  a.equal(r.groups.find(x=>x.ref==='118').b.length,2);
  a.equal(r.groups.find(x=>x.ref==='009').changes,0);
});
test('compare CSV with TSV across aliases, reordered columns and physical lines',()=>{
  const l=parse('HB.import_ref,HB.labels,HB.field.Color,HB.field.Color,HB.quantity\r\n001,"a,\nb",red,red,0.1\r\n00x,,blue,,2');
  const t=parse('HB.tags\tHB.quantity\tHB.import_ref\tHB.field.Color\tHB.field.Color\n"a,\nb"\t0.100\t001\t\tred\n\t1\t00x\t\tblue');
  const r=C.compare(l,t);
  a.equal(r.paired,2);a.equal(r.counts.changed,2);
  a.deepEqual(r.groups.map(g=>C.details(r,g).filter(d=>d.changed).map(d=>d.key)),[['HB.field.Color'],['HB.quantity']]);
  a.equal(r.groups[1].a[0].line,4);a.equal(r.groups[1].b[0].line,4);
  a.equal(r.fields.find(f=>f.key==='HB.tags').changedSchema,true);
});
test('empty target differs from a missing target and both-empty remains unpaired',()=>{
  const empty=parse('HB.import_ref,HB.quantity');
  const one=parse('HB.import_ref,HB.quantity\n001,1');
  a.equal(C.compare(one,empty).counts.left,1);
  a.equal(C.compare(one).counts.ready,1);
  a.equal(C.compare(empty,empty).groups.length,0);
});
test('visually blank reference glyphs cannot pair, and duplicate parents are ambiguous',()=>{
  for(const ch of ['\u034f','\ufe0f','\u3164','\u115f','\ufe00','\u2800','\u{E0100}']){
    const t=parse('HB.import_ref,HB.name\n'+ch+',Lamp');
    a.equal(C.compare(t,t).counts.bad,2);
    a.throws(()=>parse('HB.import_ref,HB.field.'+ch),/控制字符/);
  }
  const r=C.compare(parse('HB.import_ref,HB.parent_import_ref\nx,x\nx,\ny,x'));
  a.match(r.groups[0].a[0].issues.find(x=>x.key===C.PARENT).note,/多个候选/);
});
test('a whole missing column is not an empty value, and only populated rows are flagged',()=>{
  const a1=parse('HB.import_ref,HB.name,HB.field.Size,HB.field.Size\n1,箱子,,M\n2,盖子,,');
  const a2=parse('HB.import_ref,HB.name\n1,箱子\n2,盖子');
  for(const pair of [[a1,a2],[a2,a1]]){
    const r=C.compare(...pair);
    a.equal(r.counts.same,2);a.equal(r.flagged,1);
    a.deepEqual(r.groups.map(g=>g.unverified),[1,0]);
    a.equal(C.details(r,r.groups[0]).find(f=>f.key==='HB.field.Size').changed,null);
  }
});
