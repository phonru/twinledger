/* Fictional records. No originals are bundled. */
(function(root){
  'use strict';
  const header='HB.import_ref,HB.name,HB.quantity,HB.parent_import_ref,HB.location,HB.archived,HB.asset_id,HB.field.颜色,HB.field.颜色';
  const source=[
    header,
    '001,手冲杯组,3,BX-07,餐厅 / 边柜,false,014,赤陶,月白',
    'BX-07,咖啡用具箱,1,,餐厅 / 边柜,false,009,灰蓝,',
    'LT-14,黄铜台灯,1,,书房,false,042,金色,',
    'SQ-08,方形坐垫,2,,客厅,false,025,云灰,云灰',
    'BK-11,旅行手账,1,,书房,false,046,墨绿,杏黄',
    '009,玻璃滤壶,1,BX-07,餐厅 / 边柜,false,015,,',
    'GM-24,折叠椅,2,,储藏间,false,083,松绿,',
    '118,复古相机,1,,书房,false,118,黑色,',
    ',铜制书签,1,,书房,false,132,,'
  ].join('\r\n');
  const target=[
    header,
    'BK-11,旅行手账,1,,书房,false,046,杏黄,墨绿',
    'BX-07,咖啡用具箱,1,,餐厅 / 边柜,false,009,灰蓝,',
    '118,复古相机,1,,书房,false,118,黑色,',
    '001,手冲杯组,2,BX-09,餐厅 / 边柜,false,014,,月白',
    'SQ-08,方形坐垫,2,,客厅,false,025,,云灰',
    'LT-14,黄铜台灯,1,,书房,true,042,金色,',
    '009,玻璃滤壶,1.00,BX-07,餐厅 / 边柜,false,015,,',
    'LT-15,黄铜台灯,1,,书房,false,042,金色,',
    '118,相机皮套,1,,书房,false,119,棕色,'
  ].join('\n');
  const api={source,target};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.LedgerSample=api;
})(globalThis);
