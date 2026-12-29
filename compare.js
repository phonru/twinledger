/* Compare exports, never the state or history of an upstream database. */
(function (root) {
  'use strict';
  const REF='HB.import_ref', PARENT='HB.parent_import_ref', QTY='HB.quantity', URL='HB.url';
  const labels=new Map([
    [REF,'引用号'],[PARENT,'父级引用'],[QTY,'数量'],[URL,'实例地址'],
    ['HB.location','位置'],['HB.name','名称'],['HB.asset_id','资产号'],['HB.archived','归档'],
    ['HB.tags','标签'],['HB.model_number','型号'],['HB.serial_number','序列号'],
    ['HB.notes','备注'],['HB.description','描述'],['HB.manufacturer','制造商'],
    ['HB.insured','投保'],['HB.purchase_date','购买日期'],['HB.purchase_price','购买价格'],
    ['HB.sold_date','售出日期'],['HB.purchase_from','购买渠道'],['HB.warranty_expires','保修截止']
  ]);
  const isField=key=>key.startsWith('HB.field.');
  const label=key=>isField(key)?key.slice(9):labels.get(key)||key;
  const kindName={item:'物品', location:'位置', unknown:'类型未识别'};
  const names={bad:'无效引用',duplicate:'重复引用',incompatible:'类型冲突',left:'仅源表',right:'仅目标',
    changed:'值有变化',same:'共列相同',limited:'范围不足',ready:'引用唯一'};
  const at=(sheet,row,key)=>row && sheet.columns.has(key)?row.cells[sheet.columns.get(key)[0]]:undefined;
  function refIssue(ref) {
    if (!ref || !ref.trim()) return '未填引用号';
    if (ref.trim()!==ref || /[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Cf}\p{Zl}\p{Zp}\u2800]/u.test(ref))
      return '引用号含首尾空白或不可见字符';
    if (ref.length>200 || [...ref].length>100) return '引用号超过 100 个字符';
    return '';
  }
  function kind(url) {
    if(typeof url!=='string'||/[?#\s\\\p{Cc}]/u.test(url))return 'unknown';
    const path=url.replace(/^(?:https?:)?\/\/[^/]+(?=\/)/i,'');
    if(!/^\/(?!\/)/.test(path)||/\/\.{1,2}\//.test(path))return 'unknown';
    const m=path.match(/\/(item|location)\/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\/?$/i);
    return m?m[1].toLowerCase():'unknown';
  }
  // No conversion through a JS double. Homebox writes decimals without exponents.
  function decimal(text) {
    if (typeof text!=='string' || text.length>400 || !/^[+-]?\d+(?:\.\d+)?$/.test(text)) return null;
    const [whole,frac='']=text.replace(/^[+-]/,'').split('.');
    return {n:BigInt((text[0]==='-'?'-':'')+whole+frac), places:frac.length};
  }
  function delta(a,b) {
    const left=decimal(a), right=decimal(b);
    if(!left||!right)return null;
    const places=Math.max(left.places,right.places);
    const scale=x=>x.n * 10n**BigInt(places-x.places);
    const value=scale(right)-scale(left);
    if(value===0n)return '0';
    const digits=(value<0n?-value:value).toString().padStart(places+1,'0');
    const fraction=places?digits.slice(-places).replace(/0+$/,''):'';
    return (value<0n?'-':'+')+(places?digits.slice(0,-places):digits)+(fraction?'.'+fraction:'');
  }
  function prepare(sheet) {
    const byRef=new Map(), entries=[];
    for(const row of sheet.rows){
      const get=key=>at(sheet,row,key);
      const ref=get(REF), problem=refIssue(ref), parent=get(PARENT)??'';
      const entry={...row,ref,problem,parent,kind:kind(get(URL)),name:get('HB.name')||'',issues:[]};
      if(problem)entry.issues.push({key:REF,note:problem});
      if(!problem){
        if(!byRef.has(ref))byRef.set(ref,[]);
        byRef.get(ref).push(entry);
      }
      const quantity=get(QTY);
      if(quantity!==undefined&&!decimal(quantity))entry.issues.push({key:QTY,note:'数量为空或不是可识别的小数'});
      entries.push(entry);
    }
    const next=new Map();
    for(const e of entries){
      if(!e.problem&&byRef.get(e.ref).length>1)e.issues.push({key:REF,note:'同表中有多条相同引用'});
      if(!e.parent)continue;
      const target=byRef.get(e.parent);
      let note='';
      if(refIssue(e.parent))note='父级引用格式异常';
      else if(!target)note='本表找不到父级，先确认导出范围';
      else if(target.length!==1)note='父级有多个候选';
      else if(e.ref===e.parent)note='父级指向自身';
      else {
        if(target[0].kind==='location')note='父级指向位置行，需核实类型';
        if(!e.problem&&byRef.get(e.ref).length===1)next.set(e,target[0]);
      }
      if(note)e.issues.push({key:PARENT,note});
    }
    // A long parent chain must not exhaust the call stack.
    const done=new Set();
    for(const start of next.keys()){
      if(done.has(start))continue;
      let item=start;
      const trace=[], path=new Map();
      while(item&&!done.has(item)&&!path.has(item)){
        path.set(item,trace.length); trace.push(item); item=next.get(item);
      }
      if(path.has(item)){
        for(let i=path.get(item);i<trace.length;i++)trace[i].issues.push({key:PARENT,note:'父级引用成环'});
      }
      for(const e of trace)done.add(e);
    }
    return {sheet,entries,byRef};
  }
  function columns(left,right) {
    const keys=new Set([...left.columns.keys(),...(right?right.columns.keys():[])]);
    const list=[];
    for(const key of keys){
      const l=left.columns.get(key)||[], r=right?.columns.get(key)||[];
      const common=!!right&&!!l.length&&!!r.length;
      const content=key!==REF&&key!==URL;
      list.push({key,l,r,common,content,custom:isField(key),title:label(key),
        changedSchema:!!right&&(l.length!==r.length||left.headers[l[0]]!==right.headers[r[0]])});
    }
    return list;
  }
  function sameBag(a,b){
    const counts=new Map();
    for(const text of a)if(text!=='')counts.set(text,(counts.get(text)||0)+1);
    for(const text of b){
      if(text==='')continue;
      const count=counts.get(text);
      if(!count)return false;
      if(count===1)counts.delete(text);else counts.set(text,count-1);
    }
    return counts.size===0;
  }
  function difference(field,l,r){
    if(!field.common||!field.content||!l||!r)return null;
    const a=l.cells[field.l[0]], b=r.cells[field.r[0]];
    if(field.custom){
      if(field.l.length===1&&field.r.length===1)return a!==b;
      return !sameBag(field.l.map(i=>l.cells[i]),field.r.map(i=>r.cells[i]));
    }
    if(field.key===QTY&&a!==b)return delta(a,b)!=='0';
    return a!==b;
  }
  function compare(source,target=null){
    const left=prepare(source),right=target?prepare(target):null,fields=columns(source,target);
    const common=fields.filter(f=>f.content&&f.common);
    const partial=right?fields.filter(f=>f.content&&!f.common):[];
    const groups=[],visited=new Set();
    const counts=Object.fromEntries(Object.keys(names).map(key=>[key,0]));
    let paired=0,flagged=0;
    function account(e,isLeft) {
      const ref=e.ref;
      if(!e.problem&&visited.has(ref))return;
      if(!e.problem)visited.add(ref);
      const a=e.problem?(isLeft?[e]:[]):left.byRef.get(ref)||[];
      const b=e.problem?(isLeft?[]:[e]):right?.byRef.get(ref)||[];
      const l=a[0],r=b[0];
      let status,changes=0,unverified=0;
      if(e.problem)status='bad';
      else if(a.length>1||b.length>1)status='duplicate';
      else if(!right)status='ready';
      else if(!r)status='left';
      else if(!l)status='right';
      else if(l.kind!=='unknown'&&r.kind!=='unknown'&&l.kind!==r.kind)status='incompatible';
      else {
        paired++;
        for(const f of common)if(difference(f,l,r))changes++;
        for(const f of partial){
          if(f.l.some(i=>l.cells[i]!=='')||f.r.some(i=>r.cells[i]!==''))unverified++;
        }
        status=changes?'changed':(common.length?'same':'limited');
      }
      const risk=unverified>0||status==='incompatible'||a.some(x=>x.issues.length)||b.some(x=>x.issues.length);
      if(risk)flagged++;
      counts[status]++;
      groups.push({id:groups.length,ref,a,b,status,changes,unverified,risk,name:l?.name||r?.name||''});
    }
    for(const entry of left.entries)account(entry,true);
    if(right)for(const entry of right.entries)account(entry,false);
    return {left,right,groups,counts,paired,flagged,fields,common};
  }
  function details(result,group){
    const l=group.a[0],r=group.b[0];
    if(group.a.length>1||group.b.length>1||group.status==='incompatible')return [];
    function cells(row,indices){
      return row?indices.map(i=>({value:row.cells[i],column:i+1,line:row.line})):[];
    }
    return result.fields.map(f=>{
      const changed=difference(f,l,r);
      return {...f,source:cells(l,f.l),target:cells(r,f.r),changed,
        delta:f.key===QTY&&l&&r&&f.common?delta(l.cells[f.l[0]],r.cells[f.r[0]]):null};
    });
  }
  const api={REF,PARENT,QTY,URL,kindName,names,label,refIssue,kind,delta,prepare,compare,details,sameBag};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.LedgerCompare=api;
})(globalThis);
