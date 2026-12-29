/* Render untrusted cell data as text only. */
(function(root){
  'use strict';
  const {details,label,kindName,REF,URL,QTY,PARENT}=root.LedgerCompare;
  function el(tag,cls='',text){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!==undefined)node.textContent=text;
    return node;
  }
  const block=(cls,text)=>el('div',cls,text);
  const span=(cls,text)=>el('span',cls,text);
  function button(text,cls,run){
    const b=el('button',cls,text);b.type='button';b.addEventListener('click',run);return b;
  }
  function showText(text,escape=false){
    if(!text.length)return '（空值）';
    const safe=s=>s.replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\u2800\u2028\u2029]/gu,
      c=>!escape&&(c==='\n'||c==='\t')?c:'\\u{'+c.codePointAt(0).toString(16).toUpperCase()+'}');
    if(escape)return safe(JSON.stringify(text)).replace(/[\p{M}\p{Zs}]/gu,
      ch=>ch===' '?ch:'\\u{'+ch.codePointAt(0).toString(16).toUpperCase()+'}');
    if(text.trim()!==text||text==='（空值）')return safe(JSON.stringify(text));
    return safe(text);
  }
  function row(cls,values){
    const r=block('cells '+cls);
    for(const text of values)r.append(block('',text));
    return r;
  }
  function fieldTitle(f){
    const n=block('field',f.title);
    if(f.title!==f.key)n.append(el('code','',f.key));
    return n;
  }
  function excess(items,other){
    const counts=new Map();
    for(const {value} of items)if(value)counts.set(value,(counts.get(value)||0)+1);
    for(const {value} of other)if(counts.has(value))counts.set(value,counts.get(value)-1);
    return counts;
  }
  function addValues(items,escape,delta=null,against=null,side=''){
    const node=block('');
    const counts=against?excess(items,against):null;
    if(!items.length)node.append(span('unavailable','无此列'));
    for(const cell of items){
      const v=block('value',showText(cell.value,escape));
      if(delta!==null&&delta!=='0')v.append(span('delta','差额 '+delta));
      if(counts?.get(cell.value)>0){
        v.append(span('delta count',side+'多 '+counts.get(cell.value)+' 次'));
        counts.delete(cell.value);
      }
      v.append(span('origin','行 '+cell.line+' · 列 '+cell.column));
      node.append(v);
    }
    return node;
  }
  function compareFields(r,g,more,escape){
    const all=details(r,g);
    const both=g.a.length&&g.b.length;
    const risky=new Set([...g.a,...g.b].flatMap(e=>e.issues.map(i=>i.key)));
    let fields=both&&!more?all.filter(f=>f.changed||risky.has(f.key)||
      (f.content&&!f.common&&[...f.source,...f.target].some(x=>x.value!==''))):all;
    if(!fields.length)fields=all;
    const view=block('table');
    const heading=both?['核对字段','A　源表','B　目标表']:['原始字段',g.a.length?'A　源表':'B　目标表'];
    view.append(row('head'+(both?'':' single'),heading));
    const fragment=document.createDocumentFragment();
    for(const f of fields){
      const line=block('cells'+(both?'':' single')+(f.changed?' different':''));
      line.append(fieldTitle(f));
      const repeated=f.changed&&f.custom;
      if(g.a.length)line.append(addValues(f.source,escape,null,repeated?f.target:null,'源表'));
      if(g.b.length)line.append(addValues(f.target,escape,f.delta,repeated?f.source:null,'目标表'));
      fragment.append(line);
    }
    view.append(fragment);
    return {view,hidden:all.length-fields.length,count:fields.length,total:all.length};
  }
  function rawRow(side,entry,table,escape){
    const details=el('details'), summary=el('summary');
    const badge=span(side==='A'?'letter':'letter b',side);
    summary.append(badge,'　起始行 '+entry.line+'　'+showText(entry.name||'未提供名称')+'　·　'+kindName[entry.kind]);
    details.append(summary);
    details.addEventListener('toggle',()=>{
      if(!details.open||details.childElementCount!==1)return;
      const t=block('table');
      for(const [key,indices] of table.sheet.columns){
        const line=block('cells single');
        line.append(fieldTitle({key,title:label(key)}),
          addValues(indices.map(i=>({value:entry.cells[i],column:i+1,line:entry.line})),escape));
        t.append(line);
      }
      details.append(t);
    });
    return details;
  }
  function expandGroup(r,g,escape){
    const node=block(''),a=g.a.length,total=a+g.b.length;
    let start=0;
    function draw(){
      node.replaceChildren();
      for(let k=start;k<Math.min(total,start+20);k++){
        node.append(k<a?rawRow('A',g.a[k],r.left,escape):rawRow('B',g.b[k-a],r.right,escape));
      }
      if(total>20){
        const bar=block('pager'),prev=button('前 20 条','text',()=>{start-=20;draw();}),
          next=button('后 20 条','text',()=>{start+=20;draw();});
        prev.disabled=!start;next.disabled=start+20>=total;
        bar.append(prev,span('',(start+1)+'–'+Math.min(total,start+20)+' / '+total),next);
        node.append(bar);
      }
    }
    draw();return node;
  }
  function notices(r,g){
    const out=document.createDocumentFragment();
    const hints={
      duplicate:'引用号重复。下列记录不作自动配对，请逐条展开核实。',
      incompatible:'同一引用的地址分别指向物品与位置。已隔离，未比较字段。',
      bad:'引用号无效。请在源端核对并保留一套稳定的引用号。',
      left:'这个引用只在源表出现。请核对目标表筛选范围和引用号是否沿用。',
      right:'这个引用只在目标表出现。请核对是否换号，不能据此判定新增实物。',
      limited:'两侧只有引用可比，没有共同内容列。'
    };
    if(hints[g.status])out.append(block('info',hints[g.status]));
    if(g.unverified)out.append(block('warning',g.unverified+' 个字段有值，但另一侧没有该列。请核实导出范围，未计入变化字段。'));
    const notes=[];
    for(const [side,entries] of [['源表',g.a],['目标表',g.b]]){
      for(const entry of entries)for(const issue of entry.issues){
        if(issue.key===REF&&g.status==='duplicate')continue;
        notes.push(side+'第 '+entry.line+' 行 · '+(issue.key===PARENT?'父级 '+showText(entry.parent)+'　':'')+issue.note);
      }
    }
    if(notes.length){
      const box=block('warning');
      for(const n of notes.slice(0,5))box.append(block('',n));
      if(notes.length>5)box.append(block('','另有 '+(notes.length-5)+' 条提醒，可导出逐行清单查看。'));
      out.append(box);
    }
    if(g.status==='same'&&!g.risk)out.append(block('info','共同内容列未发现差异。已忽略网址变化、同名自定义值的排列和数量的书写格式。'));
    return out;
  }
  function scope(r){
    const node=block('table');
    node.append(row('head',['字段 / 规则','源表列号','目标列号']));
    function value(sheet,ids,key){
      if(!sheet)return '未选择';
      const indices=ids.map(i=>i+1).join('、');
      if(!indices)return '无此列';
      const name=sheet.headers[ids[0]];
      return indices+(name!==key?' · '+name:'');
    }
    for(const f of r.fields){
      const line=block('cells'+(f.changedSchema?' different':''));
      const heading=fieldTitle(f);
      const rule=f.key===REF?'原文匹配':f.key===URL?'仅提示类型':f.key===QTY?'十进制数':
        f.custom?'非空值与次数':'按原文';
      heading.append(block('muted',rule));
      line.append(heading,block('',value(r.left.sheet,f.l,f.key)),block('',value(r.right?.sheet,f.r,f.key)));
      node.append(line);
    }
    return node;
  }
  root.LedgerDisplay={el,block,span,button,showText,scope,notices,expandGroup,compareFields};
})(globalThis);
