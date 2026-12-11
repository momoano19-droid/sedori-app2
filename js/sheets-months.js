'use strict';

window.sedoriSheetMonths = (() => {
  const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
  const summaryHeaders = ['販売月','売上','販売分の仕入値','販売手数料','送料','取込梱包費','商品利益','追加の月別経費','経費控除後利益'];
  const detailHeaders = ['仕入日','仕入方法','カテゴリ','取引状況','メモ','取込梱包費','商品利益'];
  const day = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? value : '';
  };
  const serial = value => Date.parse(value + 'T00:00:00Z') / 86400000 + 25569;
  const month = product => day(product.sale ? product.sale.date : product.date).slice(0,7);
  const quote = title => "'" + title.replaceAll("'", "''") + "'";
  const field = value => value === null || value === undefined ? {} : {userEnteredValue:
    typeof value === 'number' ? {numberValue:value} : value.startsWith('=') ? {formulaValue:value} : {stringValue:value}};
  const rows = matrix => matrix.map(values => ({values:values.map(field)}));

  function aggregate(titles, label, row, layouts, core) {
    return '=SUM(' + titles.map(title => {
      const tab = quote(title) + '!';
      const columns=layouts.get(title);
      const ref=label=>{const c=core.columnName(columns.indexOf(label));return tab+'$'+c+':$'+c;};
      return 'SUMIFS('+ref(label)+','+ref('販売日')+',">="&$A'+row+','+
        ref('販売日')+',"<"&EDATE($A'+row+',1),'+ref('販売金額')+',"<>"'+')';
    }).join(',') + ')';
  }

  async function prepare(api, products, core, refreshSummary = false) {
    const all = await api.allTabs();
    const summary = all.find(tab => tab.title === '月次集計');
    const unknown = all.find(tab => tab.title === '仕入日不明');
    if (!summary || !unknown) throw Error('配布用ひな形の「月次集計」「仕入日不明」を確認してください。');
    const [header, summaryRows] = await Promise.all([
      api.tabValues(unknown.title,'A3:'+core.columnName(unknown.gridProperties.columnCount-1)+'3'),
      api.tabValues(summary.title,'A7:I'+summary.gridProperties.rowCount)
    ]);
    if (!core.sheetLayout(header[0] || []) ||
        !detailHeaders.every(label => header[0].includes(label) && header[0].indexOf(label) === header[0].lastIndexOf(label)) ||
        !summaryHeaders.every((label,index) => summaryRows[0]?.[index] === label)) {
      throw Error('配布用ひな形の見出しを確認してください。');
    }
    const existing = all.filter(tab => monthPattern.test(tab.title));
    const present = new Set(existing.map(tab => tab.title));
    const missing = [...new Set(products.map(month).filter(Boolean))].filter(value => !present.has(value)).sort();
    if (!missing.length && !refreshSummary) return [];

    const datedTabs = [...present,...missing].sort();
    const sources = [...datedTabs,unknown.title];
    const existingHeaders = await api.tabHeaders(existing);
    const layouts = new Map(existing.map((tab,index)=>[tab.title,existingHeaders[index]]));
    for (const title of [...missing,unknown.title]) layouts.set(title,header[0]);
    for (const title of sources) {
      const labels=layouts.get(title);
      if (!core.sheetLayout(labels || []) || !detailHeaders.every(label=>labels.indexOf(label)===labels.lastIndexOf(label)&&labels.includes(label))) {
        throw Error(title+'の見出しを確認してください。');
      }
    }
    const col=label=>core.columnName(header[0].indexOf(label));
    const c=(label,row)=>col(label)+row;
    const line=(label)=>header[0].indexOf(label);
    const expenses = new Map();
    let totalFound = false;
    for (const row of summaryRows.slice(1)) {
      if (row[0] === '年間合計' || row[0] === '全期間合計') { totalFound = true; continue; }
      if (!row.length || row.every(value => value === '' || value == null)) continue;
      if (totalFound || typeof row[0] !== 'number') throw Error('月次集計の表の下に別のデータがあります。');
      if (row[7] !== '' && row[7] != null) expenses.set(row[0],row[7]);
    }
    if (!totalFound) throw Error('月次集計の合計行を確認してください。');

    const occupied = new Set(all.map(tab => tab.sheetId));
    let nextId = 1;
    const requests = [];
    for (const title of missing) {
      while (occupied.has(nextId)) nextId++;
      const sheetId = nextId++;
      requests.push({duplicateSheet:{sourceSheetId:unknown.sheetId,newSheetId:sheetId,newSheetName:title}},
        ...header[0].flatMap((label,index) => ['合計仕入値','商品利益','合計購入金額','利益','合計利益'].includes(label) ? [] :
          [{updateCells:{range:{sheetId,startRowIndex:3,endRowIndex:unknown.gridProperties.rowCount,
            startColumnIndex:index,endColumnIndex:index+1},rows:[],fields:'userEnteredValue'}}]),
        {updateCells:{start:{sheetId,rowIndex:1,columnIndex:1},rows:rows([[title+'　仕入れ・販売明細']]),fields:'userEnteredValue'}},
        {repeatCell:{range:{sheetId,startRowIndex:3,endRowIndex:103,startColumnIndex:line('合計仕入値'),endColumnIndex:line('合計仕入値')+1},
          cell:field('=IF('+c('商品名',4)+'="","",SUM('+['仕入金額','手数料','送料','取込梱包費'].map(label=>c(label,4)).join(',')+'))'),fields:'userEnteredValue'}},
        {repeatCell:{range:{sheetId,startRowIndex:3,endRowIndex:103,startColumnIndex:line('商品利益'),endColumnIndex:line('商品利益')+1},
          cell:field('=IF(OR('+c('販売日',4)+'="",'+c('販売金額',4)+'=""),"",'+c('販売金額',4)+'-'+c('合計仕入値',4)+')'),fields:'userEnteredValue'}});
    }
    const matrix = datedTabs.map((title,index) => {
      const row = index + 8, key = serial(title+'-01');
      return [key,...['販売金額','仕入金額','手数料','送料','取込梱包費','商品利益'].map(label=>aggregate(sources,label,row,layouts,core)),expenses.get(key)??null,'=G'+row+'-H'+row];
    });
    const end = matrix.length + 7;
    matrix.push(['全期間合計',...Array.from('BCDEFGHI',column=>'=SUM('+column+'8:'+column+end+')')]);
    if (end+1 > summary.gridProperties.rowCount) throw Error('月次集計に空き行がありません。');
    requests.push({updateCells:{start:{sheetId:summary.sheetId,rowIndex:7,columnIndex:0},
      rows:rows(matrix),fields:'userEnteredValue'}},
      {repeatCell:{range:{sheetId:summary.sheetId,startRowIndex:7,endRowIndex:end,startColumnIndex:0,endColumnIndex:1},
        cell:{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'yyyy-mm'}}},fields:'userEnteredFormat.numberFormat'}},
      {repeatCell:{range:{sheetId:summary.sheetId,startRowIndex:7,endRowIndex:end+1,startColumnIndex:1,endColumnIndex:9},
        cell:{userEnteredFormat:{numberFormat:{type:'NUMBER',pattern:'#,##0;[Red](#,##0);0'}}},fields:'userEnteredFormat.numberFormat'}},
      {updateCells:{start:{sheetId:summary.sheetId,rowIndex:5,columnIndex:0},
        rows:rows([['仕入日が不明な未販売商品は「仕入日不明」へ。']]),fields:'userEnteredValue'}});
    await api.batchMonths(requests);
    return missing;
  }

  async function importProducts(api, products, core) {
    const imported = products.filter(product => product.sellerbookImport);
    if (!imported.length) return {months:[],written:0,skipped:0,issues:[]};
    const months = await prepare(api,imported,core,true);
    const [tabs,links] = await Promise.all([api.allTabs(),api.linkRows()]);
    const targetTabs = tabs.filter(tab => monthPattern.test(tab.title) || tab.title === '仕入日不明');
    const layouts = await api.layout(targetTabs);
    const expectedHeaders = [...core.headings,'ツールID','メルカリID','ヤフオクID','ラクマID',...detailHeaders];
    const headers = await api.tabHeaders(targetTabs);
    for (const [index,tab] of targetTabs.entries()) {
      const header = headers[index];
      if (!expectedHeaders.every(label=>header?.includes(label)&&header.indexOf(label)===header.lastIndexOf(label))) {
        throw Error(tab.title+'の見出しが配布用ひな形と異なります。');
      }
    }
    const positions=new Map(targetTabs.map((tab,index)=>[tab.title,headers[index]]));
    const sheets = await api.listingSheets(targetTabs,layouts,new Set(),links);
    const seen = new Set(links.map(link=>link.metadataValue));
    for (const sheet of sheets) for (const row of sheet.rows) {
      const id = row[core.productIdSlot];
      if (id) seen.add(String(id));
    }
    const issues = [], groups = new Map();
    let skipped = 0;
    for (const product of imported) {
      if (seen.has(product.id)) { skipped++; continue; }
      const purchaseDay = day(product.date), sale = product.sale;
      const saleDay = day(sale?.date);
      if (!product.id || !product.name?.trim() || (sale && !saleDay)) {
        issues.push((product.name || '商品名未入力')+'／商品ID・商品名・販売日を確認してください。');
        continue;
      }
      const title = month(product) || '仕入日不明';
      const cells = [day(product.listedDate) ? serial(product.listedDate) : null,
        saleDay ? serial(saleDay) : null,sale?.platform,product.condition,core.sheetProductTitle(product.name),
        sale?.price,product.cost,sale?.fee,sale?.shipping,null,product.storeName || product.source,
        product.id,...['メルカリ','ヤフオク','ラクマ'].map(market=>(product.listingIds?.[market] || []).join('\n')),
        purchaseDay ? serial(purchaseDay) : null,product.method,product.category,sale?.status || product.status,
        product.memo,sale?.packing,null];
      if (!groups.has(title)) groups.set(title,[]);
      groups.get(title).push({id:product.id,cells});
      seen.add(product.id);
    }
    let written = 0;
    for (const [title, entries] of groups) {
      const sheet = sheets.find(candidate=>candidate.tab.title===title);
      if (!sheet?.layout) throw Error(title+'の月タブを確認してください。');
      for (let offset=0;offset<entries.length;offset+=50) {
        const batch=entries.slice(offset,offset+50);
        await api.importProductRows(sheet.tab.sheetId,sheet.appendRowIndex+offset,batch,sheet.tab.gridProperties.rowCount+offset,positions.get(title),expectedHeaders);
        written+=batch.length;
      }
    }
    const border = {style:'SOLID',colorStyle:{rgbColor:{red:0.22,green:0.25,blue:0.30}}};
    const borderRequests = [];
    for (const {tab,layout,appendRowIndex} of sheets) {
      const endRowIndex = appendRowIndex + (groups.get(tab.title)?.length ?? 0);
      if (!layout || endRowIndex <= 3) continue;
      borderRequests.push({updateBorders:{
        range:{sheetId:tab.sheetId,startRowIndex:3,endRowIndex,
          startColumnIndex:0,endColumnIndex:positions.get(tab.title).length},
        top:border,bottom:border,left:border,right:border,innerHorizontal:border,innerVertical:border
      }});
    }
    if (borderRequests.length) await api.batchMonths(borderRequests);
    return {months,written,skipped,issues};
  }

  return {prepare,month,importProducts};
})();
