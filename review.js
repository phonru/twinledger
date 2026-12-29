/* Offline review decisions refer to ordered, exact input files. */
(function(root){
  'use strict';
  const C=typeof module==='object'&&module.exports?require('./compare.js'):root.LedgerCompare;
  const states=Object.freeze({todo:'待核对',follow:'需跟进',seen:'已看过'});
  const FORMAT='twinledger-review-1';
  const LIMIT=32*1024*1024;
  const encoder=new TextEncoder();
  function check(ok,note){if(!ok)throw Error(note);}
  function valid(value){
    return typeof value==='string'&&value.length<=400&&!/[\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
  }
  async function fingerprint(text,delimiter){
    check(typeof text==='string'&&(delimiter===','||delimiter==='\t'),'无法识别输入文件');
    check(!!root.crypto?.subtle,'此浏览器不能核对原文件，请换用近期 Edge 或 Chrome');
    const bytes=encoder.encode(delimiter+text);
    const hash=await root.crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  }
  function validate(id,state,note,size){
    check(Number.isSafeInteger(id)&&id>=0&&id<size,'进度单引用了不存在的分组');
    check(typeof state==='string'&&Object.hasOwn(states,state),'进度单含未知复核状态');
    check(valid(note),'备注限 400 个字符单位，不能含无效文本');
  }
  function edit(marks,id,state,note,size){
    validate(id,state,note,size);
    if(state==='todo'&&!note)marks.delete(id);
    else marks.set(id,{state,note});
  }
  function ensurePair(pair){
    const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
    check(digest(pair.source)&&(pair.target===null||digest(pair.target)),'原文件校验值无效');
    check(Number.isSafeInteger(pair.size)&&pair.size>=0&&pair.size<=20000,'分组数量异常');
  }
  function write(pair,marks){
    ensurePair(pair);
    const data=[];
    for(const [id,{state,note}] of marks){validate(id,state,note,pair.size);data.push([id,state,note]);}
    data.sort((a,b)=>a[0]-b[0]);
    const result=JSON.stringify([FORMAT,pair.source,pair.target,pair.size,data]);
    check(encoder.encode(result).length<=LIMIT,'进度单过大，请缩短备注');
    return result;
  }
  function merge(raw,pair,marks){
    ensurePair(pair);
    check(typeof raw==='string'&&raw.length<=LIMIT&&encoder.encode(raw).length<=LIMIT,'进度单不得超过 32 MiB');
    let data;
    try{data=JSON.parse(raw.replace(/^\uFEFF/,''));}catch{throw Error('进度单不是有效的 JSON');}
    check(Array.isArray(data)&&data.length===5&&data[0]===FORMAT,'无法识别进度单格式');
    check(data[1]===pair.source&&data[2]===pair.target&&data[3]===pair.size,'原文件内容、顺序或分隔符不符，未写入任何意见');
    const list=data[4], seen=new Set(),out=new Map(marks);
    check(Array.isArray(list)&&list.length<=pair.size,'进度单记录数异常');
    for(const entry of list){
      check(Array.isArray(entry)&&entry.length===3,'进度单记录格式异常');
      const [id,state,note]=entry;
      validate(id,state,note,pair.size);
      check(!seen.has(id),'进度单中有重复分组');seen.add(id);
      check(state!=='todo'||note!=='','进度单含空记录');
      const old=out.get(id);
      check(!old||(old.state===state&&old.note===note),'第 '+(id+1)+' 组与当前意见冲突，整份进度单未合并');
      out.set(id,{state,note});
    }
    return out;
  }
  function quoted(value){
    const text=String(value??'');
    // Escape a leading apostrophe too, so "'=x" and "=x" cannot collapse.
    const danger=/^[\s\p{C}]*['=+@\-\uFF1D\uFF0B\uFF0D\uFF20]/u.test(text)||/^[\t\r\n]/.test(text);
    return '"'+(danger?"'":'')+text.replace(/"/g,'""')+'"';
  }
  function exportCSV(result,marks){
    const parts=[];
    let bytes=0;
    function append(cells){
      const line=cells.map(quoted).join(',')+'\r\n';
      bytes+=encoder.encode(line).length;
      check(bytes+3<=LIMIT,'清单超过 32 MiB，请先按完整引用组拆分输入');
      parts.push(line);
    }
    append(['分组','结果','来源','记录起始行','引用号','名称','行类型提示','数量原文','父级引用','归档原文',
      '变化字段数','数量差额（目标减源）','本行提醒','核对状态','备注','比对范围','有值但对侧缺列的字段数']);
    const hasTarget=!!result.right;
    const scope=hasTarget?(result.paired===0?'没有可配对的唯一引用':('共同内容列 '+result.common.length+
      '，仅一侧有的内容列 '+result.fields.filter(x=>x.content&&!x.common).length)):'单表预检';
    for(const group of result.groups){
      const record=marks.get(group.id);
      let change='';
      if(['changed','same'].includes(group.status)){
        const a=result.left.sheet.columns.get(C.QTY),b=result.right.sheet.columns.get(C.QTY);
        if(a&&b)change=C.delta(group.a[0].cells[a[0]],group.b[0].cells[b[0]])??'无法计算';
      }
      for(const [rows,table,side] of [[group.a,result.left,'源表'],[group.b,result.right,'目标表']]){
        for(const row of rows){
          const get=key=>table.sheet.columns.has(key)?row.cells[table.sheet.columns.get(key)[0]]:'（无此列）';
          append([group.id+1,C.names[group.status],side,row.line,row.ref,get('HB.name'),C.kindName[row.kind],
            get(C.QTY),get(C.PARENT),get('HB.archived'),['same','changed'].includes(group.status)?group.changes:'',
            change,row.issues.map(i=>i.note).join(' / '),states[record?.state??'todo'],record?.note??'',scope,
            ['same','changed','limited'].includes(group.status)?group.unverified:'']);
        }
      }
    }
    return '\uFEFF'+parts.join('');
  }
  const api={states,fingerprint,valid,edit,write,merge,exportCSV,LIMIT};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.LedgerReview=api;
})(globalThis);
