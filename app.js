(function(){
  'use strict';
  const S=LedgerSheet,C=LedgerCompare,R=LedgerReview,V=LedgerDisplay;
  const {el,block,span,button,showText}=V;
  const $=id=>document.getElementById(id);
  const pageSize=10;
  const labels={all:'全部分组',changed:'值有变化',left:'仅源表',right:'仅目标',attention:'待辨认',same:'共列相同',
    ready:'引用唯一',bad:'无效引用',duplicate:'重复引用'};
  const uncertain=new Set(['duplicate','bad','incompatible','limited']);
  const fixed=['previous','next','memo','escaped','filter','search','share','clear','schemaButton','reset'];
  let data=null, pair=null, originals=[null,null],marks=new Map(), dirty=false;
  let selected=null, category='all', matches=[], start=0, more=false;
  let ticket=0, draft=[], busy=false, importing=false;
  const small=()=>matchMedia('(max-width:900px)').matches;
  function setText(id,value){$(id).textContent=value;}
  function statusLine(){
    const total=marks.size;
    let seen=0,follow=0;
    for(const v of marks.values()){if(v.state==='seen')seen++;if(v.state==='follow')follow++;}
    const noted=total-seen-follow;
    setText('progress',total?'已看过 '+seen+' 组，需跟进 '+follow+' 组'+(noted?'，仅备注 '+noted+' 组':'')+
      (dirty?' · 修改尚未确认保存':''):'意见只在本页保存，离开前请导出进度。');
  }
  function categoryCounts(){
    const x=data.counts;
    return {...x,all:data.groups.length,attention:x.bad+x.duplicate+x.incompatible+x.limited};
  }
  function stats(){
    const counts=categoryCounts();
    const keys=data.right?['all','changed','left','right','attention','same']:['all','ready','bad','duplicate'];
    $('stats').replaceChildren();
    for(const key of keys){
      const b=button('','stat '+key,()=>{
        category=key;pickFilter();stats();
        $('stats').querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
      });
      b.dataset.filter=key;
      b.setAttribute('aria-pressed',String(category===key));
      b.append(span('',labels[key]),el('b','',counts[key]));
      $('stats').append(b);
    }
  }
  function meta(sample){
    const r=data,dual=!!r.right;
    $('demo').hidden=!sample;
    setText('heading',dual?'库存迁移复核':'源表引用预检');
    setText('overview',dual?'按引用号配对 '+r.paired+' 组，核对 '+r.common.length+' 个共同字段。仅核对表内数据。':
      '检查空号、重号和父级关系。再次选择文件，加入目标表即可比对。');
    setText('sourceName',originals[0].file.name);setText('sourceRows',r.left.entries.length+' 行');
    setText('targetName',originals[1]?.file.name||'');setText('targetRows',dual?r.right.entries.length+' 行':'');
    $('second').hidden=$('direction').hidden=!dual;
    const changes=r.fields.filter(f=>f.changedSchema);
    const missing=r.fields.filter(f=>f.content&&!f.common);
    setText('schemaButton','核对范围'+(changes.length?' ('+changes.length+')':'')+' ↗');
    const messages=[];
    if(!r.groups.length)messages.push('所选文件只有表头，没有数据行。');
    else if(dual&&!r.paired)messages.push('没有可配对的唯一引用。只显示各表记录，不判定缺失或新增。请核实是否沿用了同一套引用号。');
    else if(dual&&!r.common.length)messages.push('没有共同内容字段，只能核对引用。');
    if(dual&&missing.length)messages.push(missing.length+' 个内容字段只在一侧有列，不能对比。请查看核对范围。');
    if(dual&&originals[0].hash===originals[1].hash)messages.push('两个输入内容完全相同，请确认没有重复选择同一文件。');
    if(!dual&&r.counts.bad)messages.push('存在无效引用。请先备份，在源端核对引用或补号后重新导出。');
    if(!dual&&r.counts.duplicate)messages.push('有 '+r.counts.duplicate+' 个重复引用，请保留原始记录，逐项核实。');
    if(!dual&&r.flagged)messages.push('有提醒的分组共 '+r.flagged+' 个，可在列表选择「有提醒」。');
    setText('alert',messages.join('　'));$('alert').hidden=!messages.length;
    stats();
  }
  function statusFits(g){
    const tag=$('filter').value;
    return tag==='risk'?g.risk:tag==='all'||(marks.get(g.id)?.state||'todo')===tag;
  }
  function visible(g){
    const q=$('search').value.trim().toLowerCase();
    if(category==='attention'?!uncertain.has(g.status):category!=='all'&&g.status!==category)return false;
    if(!statusFits(g))return false;
    const contains=s=>(s||'').toLowerCase().includes(q);
    function has(rows,table){
      const col=table?.sheet.columns.get('HB.notes')?.[0];
      return rows.some(e=>contains(e.name)||(col!==undefined&&contains(e.cells[col])));
    }
    return !q||contains(g.ref)||contains(marks.get(g.id)?.note)||has(g.a,data.left)||has(g.b,data.right);
  }
  function pickFilter(){
    matches=data?data.groups.filter(visible):[];
    selected=matches[0]||null;more=false;start=0;
    list();detail();
  }
  function reset(){
    category='all';$('search').value='';$('filter').value='all';$('escaped').checked=false;
    if(data)stats();
    pickFilter();
  }
  function change(g,scroll=true){
    if(!g)return;
    const i=matches.indexOf(g);if(i<0)return;
    selected=g;start=Math.floor(i/pageSize)*pageSize;more=false;
    list();detail();
    if(scroll&&small()){
      $('detail').focus({preventScroll:true});
      $('detail').scrollIntoView({block:'start'});
    }else if(!scroll||!small()){
      $('rows').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
    }
    if(!small()&&document.activeElement===document.body){
      $('rows').querySelector('[aria-current=true]')?.focus({preventScroll:true});
    }
  }
  function list(){
    const rows=$('rows');rows.replaceChildren();
    setText('shown',matches.length+' 组'+(category==='all'?'':' · '+labels[category]));
    $('pager').hidden=matches.length<=pageSize;
    if(!matches.length){
      rows.append(block('empty',data?'没有匹配项。':'请先选择文件。'));
      return;
    }
    setText('page',(Math.floor(start/pageSize)+1)+' / '+Math.ceil(matches.length/pageSize));
    $('prevPage').disabled=start===0;
    $('nextPage').disabled=start+pageSize>=matches.length;
    for(const g of matches.slice(start,start+pageSize)){
      const mark=marks.get(g.id), tag=mark?.state;
      const b=button('','record',()=>change(g,true));
      b.dataset.id=g.id;b.setAttribute('aria-current',String(g===selected));
      const left=block('grow'), head=block('name',showText(g.name||'未提供名称'));
      const caption=block('ref',g.ref?'# '+showText(g.ref):'未填引用号');
      if(g.risk&&!uncertain.has(g.status))caption.append(span('flag','有提醒'));
      if(tag&&tag!=='todo')caption.append(span('flag',R.states[tag]));
      else if(mark?.note)caption.append(span('flag','有备注'));
      left.append(head,caption);
      const badge=span('badge '+g.status,C.names[g.status]);
      b.append(left,badge);
      rows.append(b);
    }
  }
  function redrawFields(){
    const g=selected;
    if(!g)return;
    const escape=$('escaped').checked;
    const grouped=g.status==='duplicate'||g.status==='incompatible';
    if(grouped){
      $('more').hidden=true;
      setText('fieldCount','原始记录 · '+(g.a.length+g.b.length)+' 条');
      $('diff').replaceChildren(V.expandGroup(data,g,escape));
    }else{
      const out=V.compareFields(data,g,more,escape);
      $('diff').replaceChildren(out.view);
      $('more').hidden=!more&&!out.hidden;
      setText('more',more?'收起相同列':'全部列 ('+out.total+')');
      setText('fieldCount',g.changes?'变化字段 · '+g.changes+' 项':(g.a.length&&g.b.length?'字段对照':'记录原文'));
    }
  }
  function detail(){
    const g=selected;
    for(const id of ['notes','diff'])$(id).replaceChildren();
    $('memo').setCustomValidity('');
    for(const node of document.querySelectorAll('#detail > :not(#blank)'))node.hidden=!g;
    $('blank').hidden=!!g;
    if(!g){
      $('memo').value='';
      for(const id of ['title','subtitle','badge','position','fieldCount','progress'])setText(id,'');
      setText('blank',data?'当前范围内没有匹配的分组。':'选择源表进行预检，或选择两份表进行对照。');
      return;
    }
    const i=matches.indexOf(g);
    setText('title',showText(g.name||'未提供名称'));
    setText('badge',C.names[g.status]);$('badge').className='badge '+g.status;
    const info=['引用 '+(g.ref?showText(g.ref):'未填写')];
    for(const [side,records] of [['源表',g.a],['目标表',g.b]])if(records.length){
      info.push(side+(records.length===1?'起始行 '+records[0].line:' '+records.length+' 条'));
    }
    setText('subtitle',info.join('　·　'));
    setText('position',(i+1)+' / '+matches.length);
    $('previous').disabled=i<=0;$('next').disabled=i>=matches.length-1;
    $('notes').append(V.notices(data,g));
    redrawFields();
    $('memo').value=marks.get(g.id)?.note||'';
    reflect();
  }
  function reflect(){
    const state=marks.get(selected.id)?.state||'todo';
    for(const b of document.querySelectorAll('[data-mark]'))b.setAttribute('aria-pressed',String(b.dataset.mark===state));
    statusLine();
  }
  function edit(state){
    if(!selected)return;
    const memo=$('memo');
    if(!R.valid(memo.value)){
      memo.value=marks.get(selected.id)?.note||'';
      memo.setCustomValidity('备注含无法保存的控制字符，已保留原有意见');
      memo.reportValidity();return;
    }
    memo.setCustomValidity('');
    R.edit(marks,selected.id,state,memo.value,data.groups.length);dirty=true;
    // Keep edits attached to the current row when they would remove it from a filter.
    if(!statusFits(selected))$('filter').value='all';
    if(!visible(selected))$('search').value='';
    matches=data.groups.filter(visible);
    start=Math.floor(matches.indexOf(selected)/pageSize)*pageSize;
    list();reflect();
    setText('position',(matches.indexOf(selected)+1)+' / '+matches.length);
    $('previous').disabled=matches[0]===selected;$('next').disabled=matches.at(-1)===selected;
  }
  function schema(){
    const parts=['行号为记录起始行，列号从 1 开始。同名字段按非空值及出现次数比较。'];
    for(const [role,table] of [['源表',data.left],['目标表',data.right]])if(table){
      const kinds={item:0,location:0,unknown:0};
      for(const e of table.entries)kinds[e.kind]++;
      parts.push(role+'为 '+(table.sheet.delimiter===','?'CSV':'TSV')+'，物品 '+kinds.item+' 行，位置 '+kinds.location+' 行，类型未识别 '+kinds.unknown+' 行。');
    }
    if(data.right)parts.push('有底色的行表示列数或表头不同。只有一侧存在的字段不判断值变化。');
    setText('schemaIntro',parts.join(' '));
    $('schema').replaceChildren(V.scope(data));
    $('schemaBox').showModal();
  }
  function on(id,fn){$(id).addEventListener('click',fn);}
  on('guide',()=>$('guideBox').showModal());on('schemaButton',schema);
  on('previous',()=>change(matches[matches.indexOf(selected)-1]));
  on('next',()=>change(matches[matches.indexOf(selected)+1]));
  on('prevPage',()=>change(matches[start-pageSize],false));
  on('nextPage',()=>change(matches[start+pageSize],false));
  on('toList',()=>$('list').scrollIntoView({block:'start'}));
  $('search').addEventListener('input',pickFilter);$('filter').addEventListener('change',pickFilter);
  on('reset',reset);on('more',()=>{more=!more;redrawFields();});
  $('escaped').addEventListener('change',redrawFields);
  $('memo').addEventListener('input',()=>edit(marks.get(selected?.id)?.state||'todo'));
  for(const b of document.querySelectorAll('[data-mark]'))b.addEventListener('click',()=>edit(b.dataset.mark));
  // Invalidate reads before dialog.close(). Its native close event runs on a later task.
  function dismiss(box){
    if(!box.open)return;
    if(box===$('loadBox')){
      ++ticket;draft=[];$('slots').replaceChildren();setText('loadError','');loading(false);
    }else if(box===$('shareBox')){
      ++ticket;toggleImport(false);$('restoreFile').value='';$('savedHere').hidden=true;
    }
    box.close();
  }
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>dismiss(b.closest('dialog')));
  for(const box of document.querySelectorAll('dialog'))box.addEventListener('cancel',e=>{
    e.preventDefault();dismiss(box);
  });
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  function enabled(yes){
    for(const id of fixed)$(id).disabled=!yes;
  }
  function fake(){
    return ['source','target'].map((key,i)=>({
      file:new File([LedgerSample[key]],i?'迁移后.csv':'迁移前.csv',{type:'text/csv'}),choice:'auto'
    }));
  }
  function renderSlots(){
    const wrap=$('slots');wrap.replaceChildren();
    draft.forEach((item,i)=>{
      const name=i?'目标表（可选）':'源表（必选）';
      const shell=block('slot'),top=block('slotHeader'),desc=el('strong','',(i?'B　':'A　')+name);
      const choose=el('select');choose.id='delimiter'+i;choose.setAttribute('aria-label',name+'分隔符');
      for(const [key,caption] of [['auto','自动识别'],[',','逗号 CSV'],['\t','制表符 TSV']]){
        const o=el('option','',caption);o.value=key;choose.append(o);
      }
      choose.value=item.choice;
      choose.addEventListener('change',()=>{item.choice=choose.value;setText('loadError','');});
      top.append(desc,choose);shell.append(top);
      const row=block('row'),input=el('input'),summary=el('p');
      input.type='file';input.accept='.csv,.tsv,.txt';input.id='file'+i;input.setAttribute('aria-label',name);
      const remove=button('移除','text',()=>{item.file=null;input.value='';refresh();});
      function refresh(){
        summary.textContent=item.file?'已选用 '+showText(item.file.name):'';
        summary.hidden=remove.hidden=!item.file;
        $('swap').disabled=!draft[0].file||!draft[1].file;
        setText('loadError','');
      }
      input.addEventListener('change',()=>{
        if(input.files[0])item.file=input.files[0];
        refresh();
      });
      row.append(input,remove);shell.append(row,summary);wrap.append(shell);
      refresh();
    });
  }
  function open(){
    draft=originals.map(f=>f&&$('demo').hidden?{file:f.file,choice:f.choice}:{file:null,choice:'auto'});
    $('replaceWarning').hidden=!dirty&&!marks.size;
    $('discard').checked=false;
    renderSlots();
    $('loadBox').showModal();
  }
  function loading(active){
    busy=active;
    for(const b of $('loadBox').querySelectorAll('input,select,button:not([data-close]):not(#swap)'))b.disabled=active;
    $('swap').disabled=active||!draft[0]?.file||!draft[1]?.file;
    $('open').disabled=active;
    setText('apply',active?'读取中…':'开始核对');
  }
  async function read(item,side){
    if(!item.file)return null;
    try{
      if(item.file.size>8*1024*1024)throw Error('文件超过 8 MiB');
      const text=S.decode(await item.file.arrayBuffer());
      const sheet=S.parse(text,item.choice);
      const hash=await R.fingerprint(text,sheet.delimiter);
      return {...item,sheet,hash};
    }catch(err){throw Error(side+' · '+err.message);}
  }
  async function load(sample,initial=false){
    if(busy)return;
    if(!initial&&!$('replaceWarning').hidden&&!$('discard').checked){
      setText('loadError','请先导出需要保留的进度，再勾选同意替换。');return;
    }
    const requested=sample?fake():draft;
    if(!requested[0].file){setText('loadError','请先选择一份源表。');return;}
    const id=++ticket;
    loading(true);setText('loadError','');
    try{
      const a=await read(requested[0],'源表');
      if(id!==ticket||(!initial&&!$('loadBox').open))return;
      const b=await read(requested[1],'目标表');
      if(id!==ticket||(!initial&&!$('loadBox').open))return;
      const result=C.compare(a.sheet,b?.sheet);
      originals=[a,b];
      data=result;pair={source:a.hash,target:b?.hash??null,size:result.groups.length};
      marks=new Map();dirty=false;
      enabled(true);
      prune();
      meta(sample);reset();
      if($('loadBox').open)dismiss($('loadBox'));
    }catch(err){
      if(id!==ticket)return;
      if(initial){
        enabled(false);reset();$('alert').hidden=false;
        setText('alert','示例无法打开。'+err.message);
      }else setText('loadError',err.message+'。保留当前工作。');
    }finally{if(id===ticket)loading(false);}
  }
  function prune(){
    $('schema').replaceChildren();setText('schemaIntro','');
    setText('shareStatus','');setText('coverage','');
    $('restoreFile').value='';$('memo').setCustomValidity('');
  }
  function clear(){
    ++ticket;data=pair=null;originals=[null,null];marks=new Map();dirty=false;
    prune();enabled(false);reset();
    $('demo').hidden=$('alert').hidden=$('second').hidden=$('direction').hidden=true;
    setText('heading','库存迁移复核');setText('overview','本页已清空。重新选择文件或载入示例即可开始。');
    for(const id of ['sourceRows','targetRows','targetName','alert'])setText(id,'');
    setText('sourceName','未选择源表');setText('schemaButton','核对范围');
    $('stats').replaceChildren();$('confirmBox').close();
    $('open').focus();
  }
  on('open',open);
  on('swap',()=>{draft.reverse();renderSlots();});
  on('sample',()=>load(true));on('apply',()=>load(false));
  on('clear',()=>$('confirmBox').showModal());on('erase',clear);
  function download(body,type,name){
    const url=URL.createObjectURL(new Blob([body],{type}));
    const link=el('a');link.href=url;link.download=name;
    try{document.body.append(link);link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  }
  function shareStatus(message,bad=false){
    $('shareStatus').classList.toggle('error',bad);setText('shareStatus',message);
  }
  function coverage(){
    const n=data.left.entries.length+(data.right?.entries.length||0);
    setText('coverage','清单覆盖全部 '+data.groups.length+' 组、'+n+' 条记录，含 '+marks.size+' 组人工意见，不受筛选影响。');
  }
  function exportNow(isProgress){
    if(!data||importing)return;
    try{
      if(isProgress){
        download(R.write(pair,marks),'application/json','双册-复核进度.json');
        $('savedHere').hidden=!dirty;
      }else download(R.exportCSV(data,marks),'text/csv;charset=utf-8','双册-逐行清单.csv');
      shareStatus('已发起下载，请核实文件已保存。');
    }catch(err){shareStatus(err.message,true);}
  }
  function toggleImport(active){
    importing=active;
    for(const name of ['csv','save','restore'])$(name).disabled=active;
  }
  async function importNow(){
    const file=$('restoreFile').files[0];$('restoreFile').value='';
    if(!file||!data||importing)return;
    const id=++ticket;
    toggleImport(true);
    $('savedHere').hidden=true;
    try{
      if(file.size>R.LIMIT)throw Error('进度单超过 32 MiB');
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      if(id!==ticket||!$('shareBox').open)return;
      const updated=R.merge(raw,pair,marks);
      const added=updated.size-marks.size;
      if(added){
        marks=updated;dirty=true;reset();coverage();
      }
      shareStatus('已合并 '+added+' 组新意见，未覆盖已有内容。');
    }catch(err){if(id===ticket)shareStatus(err.message,true);}
    finally{if(id===ticket)toggleImport(false);}
  }
  on('share',()=>{coverage();shareStatus('');$('shareBox').showModal();});
  on('savedHere',()=>{
    dirty=false;statusLine();$('savedHere').hidden=true;
    shareStatus('已确认保存。后续修改仍会提醒。');
  });
  on('csv',()=>exportNow(false));on('save',()=>exportNow(true));
  on('restore',()=>$('restoreFile').click());
  $('restoreFile').addEventListener('change',importNow);
  enabled(false);load(true,true);
})();
