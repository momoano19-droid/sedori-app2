'use strict';

window.sedoriHistoricalSales = (() => {
  const blank = value => value === '' || value == null;
  const fields = {
    date:['販売日','売上日','成約日'], name:['商品名','品名'], price:['販売金額','販売価格','売上金額'],
    cost:['仕入金額','仕入値','仕入価格','原価'], fee:['手数料','販売手数料'], shipping:['送料','発送料'],
    platform:['販売先','販売サイト'], purchased:['仕入日','仕入れ日'], listed:['掲載日','出品日'],
    source:['購入ショップ','仕入先','仕入れ先'], packing:['取込梱包費','梱包費'], toolId:['ツールID','商品ID'],
    note:['メモ','備考'], state:['取引状況'], category:['カテゴリ','カテゴリー']
  };
  const markets = ['メルカリ','ヤフオク','ラクマ','Amazon','その他'];

  function parseTab(tab, grid, core, links, today) {
    const header = (grid[0] || []).map(core.normalize);
    const column = Object.fromEntries(Object.entries(fields).map(([key,labels])=>
      [key,header.findIndex(label=>labels.includes(label))]));
    if (['date','name','price','cost'].some(key=>column[key]<0)) return {valid:false,records:[],issues:[]};
    const records=[], issues=[];
    for (const [offset,row] of grid.slice(1).entries()) {
      const get=key=>row[column[key]];
      const name=core.normalize(get('name'));
      if (!name || /^(合計|小計|総計|月計|年間合計)$/.test(name) ||
          (blank(get('date')) && blank(get('price')))) continue;
      const rawDate=get('date');
      const date=core.parseSheetDate(typeof rawDate==='number'?Math.floor(rawDate):rawDate);
      const purchase=core.parseSheetDate(get('purchased'));
      const price=get('price'), cost=get('cost'), fee=get('fee');
      const shipping=blank(get('shipping')) ? 0 : get('shipping');
      const packing=blank(get('packing')) ? 0 : get('packing');
      const rowIndex=offset+3;
      if (!date || date>today || (purchase && purchase>date) || !core.money(price) || price===0 ||
          ![cost,fee,shipping,packing].every(core.money)) {
        issues.push(tab.title+' '+(rowIndex+1)+'行／'+name+'（販売日・売上・仕入値・手数料・経費を確認）');
        continue;
      }
      const linked=links.get(core.rowKey(tab.sheetId,rowIndex)) || [];
      const sheetId=core.normalize(get('toolId'));
      if (linked.length>1 || (linked.length===1 && sheetId && linked[0]!==sheetId)) {
        issues.push(tab.title+' '+(rowIndex+1)+'行／'+name+'（ツールIDの不一致）');
        continue;
      }
      const platform=core.normalize(get('platform'));
      const status=core.normalize(get('state'));
      records.push({
        externalId:linked[0] || sheetId, sheet:tab.title, name,cost,date:purchase,
        listedDate:core.parseSheetDate(get('listed')),source:core.normalize(get('source')),
        category:core.normalize(get('category')),
        memo:[core.normalize(get('note')),platform && !markets.includes(platform) ? '管理表の販売先：'+platform : ''].filter(Boolean).join('\n'),
        sale:{date,price,fee,shipping,packing,platform:markets.includes(platform)?platform:'その他',
          status:['発送待ち','発送済み','取引完了'].includes(status)?status:'取引完了',feeMode:'手動'}
      });
    }
    return {valid:true,records,issues};
  }

  async function read(api, core, workbook) {
    const [tabs, metadata]=await Promise.all([api.tabs(),api.linkRows()]);
    const links=new Map();
    for (const link of metadata) {
      const range=link.location?.dimensionRange;
      if (!range || range.endIndex!==range.startIndex+1) continue;
      const key=core.rowKey(range.sheetId,range.startIndex);
      if (!links.has(key)) links.set(key,[]);
      links.get(key).push(link.metadataValue);
    }
    const today=new Date(Date.now()+32400000).toISOString().slice(0,10);
    const records=[],issues=[];
    let validTabs=0;
    for(let start=0;start<tabs.length;start+=10) {
      const group=tabs.slice(start,start+10);
      const grids=await api.historyRanges(group);
      for(const [index,tab] of group.entries()) {
        const result=parseTab(tab,grids[index] || [],core,links,today);
        if (!result.valid) {
          issues.push(tab.title+'／販売明細の見出しが見つかりません。');
          continue;
        }
        validTabs++;
        records.push(...result.records);
        issues.push(...result.issues);
      }
    }
    if (!validTabs) throw Error('販売明細を含む月シートが見つかりません。');
    return {records,issues,save:()=>core.saveHistoricalSales(records,workbook)};
  }

  return {read,parseTab};
})();
