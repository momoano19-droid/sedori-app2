'use strict';

window.sedoriSheetsSync = (() => {
  const idHeading = 'ツールID';
  const previousIdHeading = '商品ID';
  const markets = ['メルカリ','ヤフオク','ラクマ'];
  const listingHeading = 'フリマ出品ID';
  const nameKey = 'sedori_gps_product_id_v1';
  const firstListingRow = 3;
  const headings = ['掲載日','販売日','販売先','商品状態','商品名','販売金額','仕入金額','手数料','送料','合計仕入値','購入ショップ'];
  const money = value => Number.isSafeInteger(value) && value >= 0;
  const blank = value => value === '' || value == null;
  function sheetProductTitle(value) {
    const original = String(value ?? '').trim();
    const promo = /^(?:(?:極美品|超美品|美品|良品|新品未開封|新品未使用|新品|未使用に近い|未使用品|未使用|ほぼ新品|送料無料|送料込み|匿名配送|即購入(?:OK|可)|即発送|早い者勝ち|値下げ(?:しました)?|セール|大特価)(?:[!！★☆]+)?)(?=$|[\s【\[（(])/iu;
    let title = original;
    while (title) {
      const bracket = /^(?:【([^】]+)】|\[([^\]]+)\]|［([^］]+)］|（([^）]+)）|\(([^)]+)\))\s*/u.exec(title);
      if (bracket) {
        const label = bracket.slice(1).find(Boolean).normalize('NFKC').trim();
        if (label.replace(promo, '').trim()) break;
        title = title.slice(bracket[0].length).trimStart();
        continue;
      }
      const prefix = promo.exec(title);
      if (!prefix) break;
      title = title.slice(prefix[0].length).trimStart();
    }
    return title || original;
  }
  const titleKey = title => normalize(sheetProductTitle(title)).toLowerCase().replace(/\s+/g,' ');
  function columnName(index) {
    let name = '';
    for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) {
      name = String.fromCharCode(65 + (n - 1) % 26) + name;
    }
    return name;
  }
  // Canonical field order stays stable when the Sheet columns move.
  const productIdSlot = headings.length;
  const listingIdSlot = productIdSlot + 1;
  const marketSlots = markets.map((market,index)=>({market,label:market+'ID',slot:listingIdSlot+index+1}));
  function sheetLayout(header) {
    const columns = headings.map(label => header.indexOf(label));
    if (columns.some((index,slot) => index<0 || header.lastIndexOf(headings[slot])!==index)) return null;
    const toolMatches = header.flatMap((label,index)=>[idHeading,previousIdHeading].includes(label)?[index]:[]);
    const listing = [{slot:listingIdSlot,label:listingHeading},...marketSlots].map(field=>({...field,column:header.indexOf(field.label)}));
    if (toolMatches.length>1 || listing.some(field=>header.lastIndexOf(field.label)!==field.column)) return null;
    return {columns,quantityColumn:header.indexOf('購入数'),idColumn:toolMatches[0]??null,listing:listing.filter(field=>field.column>=0)};
  }
  function sheetRecord(row,layout) {
    const result = layout.columns.map(column=>row[column]);
    if (layout.idColumn!==null) result[productIdSlot]=row[layout.idColumn];
    for (const field of layout.listing) result[field.slot]=row[field.column];
    return result;
  }
  function physicalColumn(layout,slot) {
    if (slot===productIdSlot) return layout.idColumn;
    return slot<productIdSlot ? layout.columns[slot] : layout.listing.find(field=>field.slot===slot)?.column;
  }
  function listingKeys(row) {
    const keys=[];
    const legacy=normalize(row[listingIdSlot]);
    if (legacy) keys.push(legacy);
    for (const {market,slot} of marketSlots) {
      const ids=marketCellIds(row[slot],market);
      if (ids) keys.push(...ids.map(id=>market+':'+id));
    }
    return keys;
  }
  const rowKey = (sheetId, rowIndex) => sheetId + ':' + rowIndex;
  const formulaCell = value => typeof value === 'string' && value.startsWith('=');
  const dateSerial = value => Math.round((Date.parse(value)-Date.UTC(1899,11,30))/86400000);
  const purchaseShop = product => String(product.storeName || (product.method === '店舗' ? product.source : '') || '').trim();
  const quote = title => "'" + title.replaceAll("'", "''") + "'";
  const today = () => new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  const normalize = value => String(value ?? '').normalize('NFKC').trim();
  function date(value) {
    if (Number.isInteger(value) && value >= 36526 && value <= 100000) {
      return new Date(Date.UTC(1899, 11, 30) + value * 86400000).toISOString().slice(0, 10);
    }
    const parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(normalize(value));
    if (!parts) return '';
    const output = [parts[1], parts[2].padStart(2, '0'), parts[3].padStart(2, '0')].join('-');
    const time = Date.parse(output);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === output ? output : '';
  }

  const listingIdPattern = /^[A-Za-z0-9_-]{3,100}$/;

  const splitIds = value => normalize(value).split(/[\s,、]+/).filter(Boolean);
  function marketCellIds(value, market) {
    if (formulaCell(value)) return null;
    const ids=splitIds(value).map(id=>id.startsWith(market+':') ? id.slice(market.length+1) : id);
    return ids.length<=30 && ids.every(id=>listingIdPattern.test(id)) ? [...new Set(ids)] : null;
  }

  function listingIndex(products, marketplaceOnly = false) {
    const index = new Map();
    const add = (key, id) => {
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(id);
    };
    for (const product of products) {
      if (!marketplaceOnly) add(product.id,product.id);
      for (const market of markets) for (const value of product.listingIds?.[market] || []) {
        add(value,product.id);
        add(market+':'+value,product.id);
      }
    }
    return index;
  }

  function listingIdsFromText(inputs) {
    const output = {};
    for (const market of markets) {
      const ids = String(inputs[market] || '').split(/[　\s,、]+/).filter(Boolean);
      if (ids.some(value=>!listingIdPattern.test(value))) throw Error(market+'の出品IDを確認してください。URLの場合はID部分だけ入力してください。');
      if (ids.length>30) throw Error('1つの販売先に登録できる出品IDは30件までです。');
      output[market] = [...new Set(ids)];
    }
    return output;
  }

  async function saveListingIds(productId, inputs) {
    const listingIds = listingIdsFromText(inputs);
    return productsTransaction('readwrite',(request,store)=>{
      const products=request.result, target=products.find(product=>product.id===productId);
      if (!target) throw Error('商品が見つかりません。');
      for (const other of products) {
        if (other.id===productId) continue;
        for (const market of markets) {
          if (listingIds[market].some(id=>(other.listingIds?.[market] || []).includes(id))) {
            throw Error(market+'の同じ出品IDが別の商品に登録されています。');
          }
        }
      }
      const updated={...target,listingIds,updatedAt:new Date().toISOString()};
      store.put(updated);
      return updated;
    });
  }

  const resolves = (index,key,id) => index?.get(key)?.size===1 && index.get(key).has(id);

  function identityPlan(product, row, formulas, idColumn, history, listingIds, marketplaceIds, marketFields = [], idOnOtherRow = () => false) {
    const storedId = normalize(row[idColumn]);
    const identifiers = listingKeys(row);
    const matchesId = storedId === product.id || resolves(listingIds,storedId,product.id);
    const matchesListing = identifiers.some(id=>resolves(marketplaceIds,id,product.id));
    const legacy=normalize(row[listingIdSlot]);
    if ((legacy && !resolves(marketplaceIds,legacy,product.id)) || formulaCell(formulas[listingIdSlot]) ||
        identifiers.some(key=>marketplaceIds.has(key) && !resolves(marketplaceIds,key,product.id))) {
      return {changes:[],held:['フリマ出品IDが紐付けた商品と一致しません。'],blocked:true};
    }
    if ((!blank(storedId) && !matchesId) || formulaCell(formulas[idColumn])) {
      return { changes: [], held: ['商品IDが紐付けた商品と一致しません。'], blocked: true };
    }
    const name = typeof product.name === 'string' ? product.name.trim() : '';
    const sheetName = row[4];
    const fillName = blank(sheetName) && (matchesId || matchesListing) && !formulaCell(formulas[4]) && name;
    if (!fillName && (!name || blank(sheetName) ||
        (titleKey(name) !== titleKey(sheetName) && history?.sheetName !== sheetName))) {
      return { changes: [], held: ['シートの商品名と紐付けを確認してください。'], blocked: true };
    }
    const changes = [], held = [], imports = {};
    if (idColumn!==null && blank(storedId)) changes.push({column:idColumn,value:product.id});
    if (fillName) changes.push({column:4,value:sheetProductTitle(name)});
    for (const {market,slot} of marketFields) {
      const sheetIds=marketCellIds(formulas[slot],market);
      const appIds=product.listingIds?.[market] || [];
      const conflict=[...appIds,...(sheetIds || [])].some(id=>{
        const key=market+':'+id;
        return idOnOtherRow(key) || (marketplaceIds.has(key) && !resolves(marketplaceIds,key,product.id));
      });
      if (!sheetIds || conflict ||
          (sheetIds.length && appIds.length && !sameIds(sheetIds,appIds))) {
        held.push(market+'IDを確認してください。');
      } else if (appIds.length && blank(formulas[slot])) {
        changes.push({column:slot,value:appIds.join('\n')});
      } else if (sheetIds.length && !appIds.length) {
        imports[market]=sheetIds;
      }
    }
    const shop = purchaseShop(product);
    if (shop && normalize(shop) !== normalize(row[10])) {
      if (formulaCell(formulas[10]) || (!blank(row[10]) && row[10] !== history?.lastShop)) {
        held.push('購入ショップに既存の値があります。');
      } else changes.push({column:10,value:shop});
    }
    return { changes, held, imports, blocked:false, effectiveRow:fillName ? Object.assign([...row],{4:name}) : row, shop };
  }

  const sameIds = (left,right) => left.length===right.length && left.every(id=>right.includes(id));

  function newLinks(tabs, entered, existing, products, index = listingIndex(products), marketplaceIds = listingIndex(products,true)) {
    const occupied = new Map(), linkedProducts = new Map(), byId = new Map(products.map(p=>[p.id,p]));
    for (const meta of existing) {
      const range = meta.location.dimensionRange;
      occupied.set(rowKey(range.sheetId,range.startIndex),meta.metadataValue);
      linkedProducts.set(meta.metadataValue,rowKey(range.sheetId,range.startIndex));
    }
    const sheetIdRows = new Map();
    const resolved = entered.map(entry=>{
      const ids = [];
      const values=entry.values || [];
      const key=rowKey(entry.sheetId,entry.row-1);
      const keys=listingKeys(values);
      for (const id of keys) {
        if (!sheetIdRows.has(id)) sheetIdRows.set(id,new Set());
        sheetIdRows.get(id).add(key);
      }
      if (entry.id) ids.push(index.get(entry.id));
      const legacy=normalize(values[listingIdSlot]);
      for (const id of keys) if (id===legacy || marketplaceIds.has(id)) ids.push(marketplaceIds.get(id));
      const first=occupied.get(key) || (ids[0]?.size===1 ? [...ids[0]][0] : null);
      return {...entry,productId:first && ids.every(group=>group?.size===1 && group.has(first)) ? first : null};
    });
    const frequencies = new Map();
    for (const {productId} of resolved) if(productId) frequencies.set(productId,(frequencies.get(productId)||0)+1);
    const links=[], issues=[], blocked=new Set();
    for (const entry of resolved) {
      const {productId}=entry;
      const key=rowKey(entry.sheetId,entry.row-1);
      const product=byId.get(productId);
      if (frequencies.get(productId)>1 || (occupied.has(key) && occupied.get(key)!==productId) ||
          (linkedProducts.has(productId) && linkedProducts.get(productId)!==key) || !product) {
        const tab=tabs.find(t=>t.sheetId===entry.sheetId);
        issues.push((tab?.title || '月シート')+' '+entry.row+'行／入力したIDが未登録、重複、または別の商品を指しています。');
        blocked.add(key);
      } else if (!occupied.has(key)) links.push(entry);
    }
    return { links, issues, blocked, sheetIdRows };
  }

  function plan(product, row, formulas, history, currentDay = today()) {
    const held = [];
    let cost, sale;
    if (typeof row[4] !== 'string' || !row[4].trim()) return { held: ['行の商品名が空欄です。'] };
    if (titleKey(product.name) !== titleKey(row[4]) && history?.sheetName !== row[4]) {
      return { held: ['商品名が紐付け時と異なります。'] };
    }
    if (money(product.cost) && row[6] !== product.cost) {
      if (typeof formulas[6] === 'string' && formulas[6].startsWith('=')) held.push('仕入金額が数式のセルです。');
      else if (blank(row[6]) || (money(history?.lastCost) && row[6] === history.lastCost)) cost = product.cost;
      else held.push('シート側に異なる仕入金額があります。');
    }
    const price = row[5];
    if (blank(price) || price === product.sale?.price) return { cost, sale, held };
    if (!money(price) || price === 0) return { cost, sale, held: [...held, '販売金額を確認してください。'] };
    const saleDay = date(row[1]);
    if (!saleDay || saleDay > currentDay || (product.date && saleDay < product.date)) {
      return { cost, sale, held: [...held, '販売日が空欄、または年月日を確定できません。'] };
    }
    if (product.sale) {
      if (product.sale.date !== saleDay) held.push('アプリとシートで販売日が異なります。');
      else if (product.sale.price !== history?.lastPrice) held.push('アプリ側に異なる販売金額があります。');
      else if (!money(row[7]) || !money(row[8]) || row[8] !== product.sale.shipping) {
        held.push('手数料または送料を確認してください。');
      } else if (row[7] !== product.sale.fee && row[7] !== Math.floor(price / 10)) {
        held.push('手数料がアプリの販売記録と異なります。');
      } else sale = { ...product.sale, price, fee: row[7], feeMode: '手動' };
    } else if (money(history?.lastPrice) || product.sheetImportedSale?.date === saleDay) {
      held.push('以前の販売記録がアプリ側にありません。再登録する前に確認してください。');
    } else if (!money(row[7]) || !money(row[8]) || !['メルカリ','ヤフオク','ラクマ','Amazon','その他'].includes(row[2])) {
      held.push('販売先・手数料・送料を確認してください。');
    } else {
      sale = { date: saleDay, platform: row[2], price, feeMode: '手動', fee: row[7], shipping: row[8],
        packing: 0, status: '取引完了', previousStatus: product.status === '出品中' ? '出品中' : '未出品' };
    }
    return { cost, sale, held };
  }

  function sheetSalePlan(product,row,formulas,history,currentDay=today(),saleColumn="F") {
    const sale=product.sale;
    if (!sale) return {changes:[],held:[]};
    if (!blank(row[5])) {
      const matches = row[5]===sale.price && date(row[1])===sale.date && row[2]===sale.platform;
      return {changes:[],held:row[5]===sale.price && !matches ? ['シートとアプリの販売日または販売先が異なります。'] : []};
    }
    if (money(history?.lastPrice)) return {changes:[],held:['シートの販売金額が削除されています。再反映する前に確認してください。']};
    if (!date(sale.date) || sale.date>currentDay || (product.date && sale.date<product.date) ||
        !money(sale.price) || !sale.price || !money(sale.shipping) || !money(sale.fee) ||
        ![...markets,'Amazon','その他'].includes(sale.platform)) {
      return {changes:[],held:['アプリの販売日・販売先・金額を確認してください。']};
    }
    if (!blank(row[1]) && date(row[1])!==sale.date) return {changes:[],held:['シートの販売日が異なります。']};
    const preset = blank(row[1]) && row[2]==='メルカリ' && !formulaCell(formulas[2]);
    if (!blank(row[2]) && row[2]!==sale.platform && !preset) return {changes:[],held:['シートの販売先が異なります。']};
    if (!blank(row[8]) && row[8]!==sale.shipping) return {changes:[],held:['シートの送料が異なります。']};
    const feeFormula=formulaCell(formulas[7]);
    const tenPercent = new RegExp('^=IF\\('+saleColumn+'(\\d+)="","",'+saleColumn+'\\1\\*10%\\)$','i');
    const expectedFeeFormula = tenPercent.test(String(formulas[7] || '').replace(/\s/g,''));
    if ((feeFormula && (!expectedFeeFormula || sale.fee!==sale.price/10)) ||
        (!feeFormula && !blank(row[7]) && row[7]!==sale.fee)) {
      return {changes:[],held:['シートの手数料とアプリの手数料を確認してください。']};
    }
    const serial = dateSerial(sale.date);
    const changes=[{column:5,value:sale.price}];
    if (blank(row[1])) changes.push({column:1,value:serial});
    if (row[2]!==sale.platform) changes.push({column:2,value:sale.platform});
    if (!feeFormula && blank(row[7])) changes.push({column:7,value:sale.fee});
    if (blank(row[8])) changes.push({column:8,value:sale.shipping});
    if (changes.some(change=>formulaCell(formulas[change.column]))) {
      return {changes:[],held:['販売欄に数式があるため、上書きせず保留しました。']};
    }
    return {changes,held:[]};
  }

  function sheetMonth(title) {
    const value=normalize(title);
    const era=/^R(\d+)\s*\.\s*(\d+)月(?:仕入れ)?$/i.exec(value);
    const western=/^(\d{4})[-年](\d{1,2})月?$/.exec(value);
    if (!era && !western) return '';
    const year=era ? Number(era[1])+2018 : Number(western[1]);
    const month=Number((era || western)[2]);
    return month>=1 && month<=12 ? year+'-'+String(month).padStart(2,'0') : '';
  }

  function newListingRows(products, links, sheets, day=today(), eligible=()=>true) {
    const names=new Set(), sheetKeys=new Set(), linkedIds=new Set(links.map(link=>link.metadataValue));
    const localMarketIds=listingIndex(products,true);
    const issues=[], groups=new Map(), nameCounts=new Map();
    const candidates=products.filter(product=>product.status==='出品中' && !linkedIds.has(product.id) && eligible(product));
    for (const product of candidates) {
      const name=titleKey(product.name);
      nameCounts.set(name,(nameCounts.get(name) || 0)+1);
    }
    for (const {rows} of sheets) for (const row of rows) {
      const name=titleKey(row[4]);
      if (name) names.add(name);
      for (const id of [normalize(row[productIdSlot]),...listingKeys(row)]) if (id) sheetKeys.add(id);
    }
    for (const product of candidates) {
      const name=sheetProductTitle(product.name), listed=date(product.listedDate);
      const message=reason=>issues.push((name || '商品名未入力')+'／'+reason);
      if (!name || !listed || listed>day || (product.date && listed<product.date) || !money(product.cost)) {
        message('出品日・商品名・仕入価格を確認してください。'); continue;
      }
      const idKeys=Object.entries(product.listingIds || {}).flatMap(([market,ids])=>ids.flatMap(id=>[market+':'+id,id]));
      if (names.has(titleKey(name)) || nameCounts.get(titleKey(name))>1 || sheetKeys.has(product.id) ||
          idKeys.some(key=>sheetKeys.has(key) || localMarketIds.get(key)?.size>1)) {
        message('管理表に同名の商品や同じIDの候補があります。該当する行を確認してください。'); continue;
      }
      const matching=sheets.filter(sheet=>sheetMonth(sheet.tab.title)===listed.slice(0,7));
      if (matching.length!==1) {
        message('出品月（'+listed.slice(0,7)+'）の月シートを1つ確認してください。'); continue;
      }
      const sheet=matching[0];
      const {tab,layout,template}=sheet;
      if (!layout) {
        message(tab.title+'の見出しを確認してください。'); continue;
      }
      const marketsForSheet=marketSlots.filter(field=>layout.listing.some(column=>column.slot===field.slot));
      if (layout.idColumn===null || marketSlots.some(field=>
        (product.listingIds?.[field.market] || []).length && !marketsForSheet.includes(field)
      )) {
        message(tab.title+'のID欄を用意してください。'); continue;
      }
      if (!template) {
        message(tab.title+'に数式付きの空欄行が見つかりません。'); continue;
      }
      if (!groups.has(tab.sheetId)) groups.set(tab.sheetId,{...sheet,entries:[]});
      const cells=[[0,dateSerial(listed)],[4,name],[6,product.cost],[productIdSlot,product.id]];
      const shop=purchaseShop(product) || String(product.source || '').trim();
      if (shop) cells.push([10,shop]);
      for (const {market,slot} of marketsForSheet) {
        const ids=product.listingIds?.[market] || [];
        if (ids.length) cells.push([slot,ids.join('\n')]);
      }
      groups.get(tab.sheetId).entries.push({productId:product.id,cells});
    }
    return {groups:[...groups.values()],issues};
  }

  // Explicit IDs make simultaneous attempts for the same product fail as one batch.
  function listingMetadataId(productId) {
    let hash=2166136261;
    for (const char of 'sedori-listed-row:'+productId) hash=Math.imul(hash^char.charCodeAt(0),16777619);
    return (hash>>>0)%2147483647+1;
  }

  async function readProducts() {
    return productsTransaction('readonly', request => request.result);
  }

  async function productsTransaction(mode, process) {
    const db = await new Promise((resolve,reject) => {
      const request = indexedDB.open('sedori_products_v1',1);
      request.onupgradeneeded = () => request.result.createObjectStore('products',{keyPath:'id'});
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    try {
      return await new Promise((resolve,reject) => {
        const transaction = db.transaction('products',mode);
        const store = transaction.objectStore('products');
        const request = store.getAll();
        let result, failure;
        request.onsuccess = () => {
          try { result = process(request,store); }
          catch (error) { failure = error; transaction.abort(); }
        };
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () => reject(failure || transaction.error || Error('商品データの処理に失敗しました。'));
      });
    } finally { db.close(); }
  }

  function syncSheetFields(current, previous, incoming, keys) {
    const next = {...current};
    for (const key of keys) {
      const value = incoming[key];
      if (!blank(value) && (blank(current[key]) || current[key] === previous?.[key])) next[key] = value;
    }
    return next;
  }

  // A source-backed sale date may be corrected on the sheet. Only update
  // the same previously imported record: never infer dates from tab names,
  // overwrite a locally edited sale, or match different products by month.
  function canSyncImportedSaleDate(current, row, workbook, currentDay = today()) {
    const source = current?.sheetSaleSource, prior = source?.values?.sale;
    const before = current?.sale, incoming = row.sale;
    if (!before || !incoming || !prior || source.book !== workbook) return false;
    const explicitId = Boolean(row.externalId && row.externalId === current.id);
    const sameRow = source.row === row.rowKey && source.tab === row.sheet;
    return (explicitId || sameRow) &&
      titleKey(current.name) === titleKey(row.name) &&
      before.date === prior.date && before.price === prior.price &&
      before.price === incoming.price && before.date !== incoming.date &&
      (!before.platform || before.platform === incoming.platform) &&
      date(incoming.date) === incoming.date && incoming.date <= currentDay &&
      (!current.date || incoming.date >= current.date) &&
      (!row.date || incoming.date >= row.date);
  }

  async function saveHistoricalSales(rows, workbook, includeInventory = false) {
    const signature = p => p.sale ? JSON.stringify([titleKey(p.name),p.sale.date,p.sale.price]) : '';
    const nameKey = titleKey;
    const index = (map, key, value) => {
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(value);
    };
    const productFields = ['cost','date','listedDate','source','category','memo'];
    const saleFields = ['fee','shipping','packing','platform','status'];
    return productsTransaction('readwrite',(request,store)=>{
      const local = new Map(request.result.map(product=>[product.id,product]));
      const signatures = new Map(), sourceKeys = new Map(), sourceRows = new Map(), localNames = new Map();
      for (const product of local.values()) {
        index(signatures,signature(product),product.id);
        index(sourceKeys,product.sheetSaleSource?.key,product.id);
        if (product.sheetSaleSource?.book === workbook) index(sourceRows,product.sheetSaleSource.row,product.id);
        index(localNames,nameKey(product.name),product.id);
      }
      const ids = new Map(), sales = new Map(), names = new Map(), used = new Set();
      const staged = JSON.parse(localStorage.getItem('sedori_sheet_listing_deletions_v1_' + workbook) || '[]');
      const stagedIds = new Set(staged.map(item => item.id));
      for (const row of rows) {
        index(ids,row.externalId,row);
        index(sales,signature(row),row);
        index(names,nameKey(row.name),row);
      }
      let added = 0, updated = 0, skipped = 0, correctedDates = 0;
      const issues = [];
      for (const row of rows) {
        const {externalId,sheet,rowKey:position,costOnly,...data}=row;
        if (externalId && stagedIds.has(externalId)) { skipped++; continue; }
        const stamp=signature(row);
        const key=JSON.stringify([workbook,externalId || stamp || position]);
        const bySignature=signatures.get(stamp) || [];
        const bySource=sourceKeys.get(key) || [];
        const byPosition=sourceRows.get(position) || [];
        const byName=localNames.get(nameKey(data.name)) || [];
        const fallback=includeInventory && names.get(nameKey(data.name))?.length===1 && byName.length===1 &&
          !local.get(byName[0]).sale && !local.get(byName[0]).sheetSaleSource ? byName : [];
        const linkedId=externalId && local.has(externalId) ? externalId : null;
        // A date change also changes the historical sale signature. Prefer a
        // verified prior source row for this case rather than creating another
        // sale or attaching the row to a separately imported historical sale.
        const dateCandidates = includeInventory && !costOnly
          ? [...new Set([...(linkedId ? [linkedId] : []), ...bySource, ...byPosition])]
            .filter(id => canSyncImportedSaleDate(local.get(id), row, workbook))
          : [];
        if (dateCandidates.length > 1 ||
            (dateCandidates.length === 1 && (
              (linkedId && linkedId !== dateCandidates[0]) ||
              bySignature.some(id => id !== dateCandidates[0]) ||
              bySource.some(id => id !== dateCandidates[0]) ||
              byPosition.some(id => id !== dateCandidates[0])
            ))) {
          issues.push(sheet+'／'+data.name+'（販売日修正先に別の商品記録があります。重複防止のため要確認）');
          skipped++;
          continue;
        }
        const choices=dateCandidates.length ? dateCandidates :
          linkedId?[linkedId]:bySource.length?bySource:bySignature.length?bySignature:byPosition.length?byPosition:fallback;
        const current=choices.length===1?local.get(choices[0]):null;
        const ambiguousPosition=!linkedId && !bySource.length && !bySignature.length && byPosition.length &&
          names.get(nameKey(data.name)).length>1;
        if ((externalId && ids.get(externalId).length>1) ||
            (!linkedId && stamp && sales.get(stamp).length>1) || choices.length>1 || ambiguousPosition ||
            (current && (used.has(current.id) || nameKey(current.name)!==nameKey(data.name))) ||
            (!current && !externalId && !stamp && (names.get(nameKey(data.name)).length>1 || byName.length))) {
          issues.push(sheet+'／'+data.name+'（商品を一意に確認できません）');
          continue;
        }
        const prior=current?.sheetSaleSource?.values;
        const where = sheet+'／'+data.name;
        const dateCorrection = Boolean(current && dateCandidates.includes(current.id));
        const saleConflict = current?.date && data.sale && current.date>data.sale.date
          ? '販売日がアプリの仕入日より前'
          : current?.sale && data.sale && signature(current)!==stamp && !dateCorrection
            ? '登録済みの販売日または販売金額と異なります' : '';
        if (saleConflict) issues.push(where+'（'+saleConflict+'）');
        if (costOnly || saleConflict || (!includeInventory && current?.sale)) {
          const verifiedProduct = current && (linkedId || (!costOnly && !saleConflict && bySignature.includes(current.id)));
          if (verifiedProduct && money(data.cost) && current.cost !== data.cost) {
            if (blank(current.cost) || current.cost === prior?.cost) {
              const source = current.sheetSaleSource || {key,book:workbook,row:position,tab:sheet,values:{}};
              const next = {...current,cost:data.cost,updatedAt:new Date().toISOString(),
                sheetSaleSource:{...source,values:{...source.values,cost:data.cost}}};
              store.put(next);
              local.set(current.id,next);
              used.add(current.id);
              updated++;
              continue;
            }
            issues.push(where+'（アプリと管理表で仕入金額が異なります）');
          }
          skipped++;
          continue;
        }
        if (current && money(data.cost) && !blank(current.cost) && current.cost !== data.cost && current.cost !== prior?.cost) {
          issues.push(where+'（アプリと管理表で仕入金額が異なります）');
        }
        const id=current?.id || crypto.randomUUID();
        const initial=current || {id,name:data.name,cost:null,date:'',listedDate:'',source:'',category:'',memo:'',
          method:'',platform:data.sale?.platform || '未定',price:null,fee:null,shipping:null,photo:null,photo2:null,
          status:data.listedDate?'出品中':'未出品',createdAt:new Date().toISOString()};
        const next=syncSheetFields(initial,prior,data,data.sale?productFields:[...productFields,'price','fee','shipping']);
        if (data.sale && !current?.sale && prior?.sale) {
          issues.push(sheet+'／'+data.name+'（以前の販売記録がアプリ側にありません）');
          continue;
        }
        if (data.sale) {
          next.sale=current?.sale
            ? syncSheetFields(current.sale,prior?.sale,data.sale,saleFields)
            : {...data.sale,previousStatus:initial.status==='出品中'?'出品中':'未出品'};
          if (dateCorrection) {
            next.sale.date = data.sale.date;
            // Preserve the previous date for audit; retain the product ID,
            // user-entered fields, photos and the original sale amount.
            next.sheetSaleDateCorrection = {
              previousDate: current.sale.date, correctedDate: data.sale.date,
              correctedAt: new Date().toISOString()
            };
            if (current.sheetImportedSale?.date === current.sale.date) {
              next.sheetImportedSale = {...current.sheetImportedSale,date:data.sale.date};
            }
            correctedDates++;
          }
          next.status='販売済';
        }
        const values={...prior};
        for (const field of [...productFields,'price','fee','shipping']) {
          if (!blank(data[field]) && next[field]===data[field]) values[field]=data[field];
        }
        if (data.sale) {
          values.sale={...values.sale,date:data.sale.date,price:data.sale.price};
          for (const field of saleFields) {
            if (!blank(data.sale[field]) && next.sale[field]===data.sale[field]) values.sale[field]=data.sale[field];
          }
        }
        next.sheetSaleSource={key:current?.sheetSaleSource?.key || key,book:workbook,row:position,tab:sheet,values};
        used.add(id);
        if (current && JSON.stringify(current)===JSON.stringify(next)) { skipped++; continue; }
        next.updatedAt=new Date().toISOString();
        store.put(next);
        local.set(id,next);
        if (current) updated++; else added++;
      }
      return {added,updated,skipped,correctedDates,issues};
    });
  }

  async function applyListingImports(updates) {
    if (!updates.length) return [];
    return productsTransaction('readwrite', (request,store) => {
      const products=request.result;
      const byId=new Map(products.map(product=>[product.id,product]));
      const owners=listingIndex(products,true);
      return updates.map(({productId, productName, imports})=>{
        const current=byId.get(productId);
        if (!current || current.name!==productName || Object.entries(imports).some(([market,ids])=>
          (current.listingIds?.[market] || []).length || ids.some(id=>owners.has(market+':'+id))
        )) return null;
        const updated={...current,listingIds:{...current.listingIds,...imports},updatedAt:new Date().toISOString()};
        for (const [market,ids] of Object.entries(imports)) {
          for (const id of ids) owners.set(market+':'+id,new Set([productId]));
        }
        store.put(updated);
        byId.set(productId,updated);
        return updated;
      });
    });
  }

  const sameSale = (left,right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
  async function markRemovedListings(products,workbook) {
    if (!products.length) return [];
    const expected=new Map(products.map(product=>[product.id,product]));
    return productsTransaction('readwrite',(request,store)=>{
      const changed=[];
      for (const current of request.result) {
        const original=expected.get(current.id);
        if (!original || current.status!=='出品中' || current.sale ||
            current.listedDate!==original.listedDate || current.updatedAt!==original.updatedAt ||
            current.name!==original.name) continue;
        store.put({...current,status:'未出品',listedDate:'',
          relistSheetWorkbook:workbook,updatedAt:new Date().toISOString()});
        changed.push(current.id);
      }
      return changed;
    });
  }

  async function applySales(updates) {
    if (!updates.length) return [];
    return productsTransaction('readwrite', (request,store) => {
      const byId = new Map(request.result.map(product => [product.id,product]));
      return updates.map(({before, sale, automatic}) => {
        const current = byId.get(before.id);
        if (!current || current.date !== before.date || current.name !== before.name ||
            current.status !== before.status || !sameSale(current.sale,before.sale)) return false;
        const updated = { ...current, status:'販売済', sale, updatedAt:new Date().toISOString() };
        if (automatic) updated.sheetImportedSale = {date: sale.date};
        store.put(updated);
        return true;
      });
    });
  }

  function createApi(spreadsheetId, accessToken) {
    const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(spreadsheetId);
    async function request(path, body, operation) {
      const headers = { Authorization:'Bearer ' + accessToken };
      if (body) headers['Content-Type'] = 'application/json';
      const response = await fetch(base + path, { headers, method:body ? 'POST' : 'GET', body:body && JSON.stringify(body), cache:'no-store' });
      const data = await response.json().catch(() => null);
      if (response.status === 401) {
        const error = Error('Googleへの再接続が必要です。');
        error.status = 401;
        throw error;
      }
      if (!response.ok || !data) {
        const detail = data?.error?.message;
        const reason = data?.error?.details?.find(item =>
          typeof item?.reason === 'string' && /^[A-Z_]+$/.test(item.reason)
        )?.reason;
        const safeDetail = typeof detail === 'string'
          ? detail.split(accessToken).join('[非表示]').replace(/\bBearer\s+[^\s,;]+/gi,'[非表示]').slice(0,420)
          : '';
        const error = Error([
          operation + 'に失敗しました（HTTP ' + response.status + '）。',
          reason, safeDetail
        ].filter(Boolean).join(' '));
        error.status = response.status;
        throw error;
      }
      return data;
    }
    async function allTabs() {
      const data = await request('?fields=sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))',undefined,'月シート一覧の取得');
      return data.sheets.map(sheet=>sheet.properties);
    }
    async function tabs() {
      return (await allTabs()).filter(tab=>tab.title==='仕入日不明' || /^[RＲ]\d+\s*[.．]\s*\d+月(?:仕入れ)?$/i.test(tab.title.normalize('NFKC')) || /^\d{4}[-年]\d{1,2}月?$/.test(tab.title));
    }
    async function linkRows() {
      const data = await request('/developerMetadata:search',{dataFilters:[{developerMetadataLookup:{metadataKey:nameKey, locationType:'ROW'}}]},'紐付け情報の取得');
      return (data.matchedDeveloperMetadata || []).map(match=>match.developerMetadata);
    }
    async function ranges(tab) {
      const data = await request('/values/'+encodeURIComponent(quote(tab.title)+'!A3:'+columnName(tab.gridProperties.columnCount-1)+tab.gridProperties.rowCount)+'?valueRenderOption=UNFORMATTED_VALUE',undefined,'月シートの行の取得');
      return data.values || [];
    }
    async function historyRanges(tabs) {
      const params=new URLSearchParams({valueRenderOption:'UNFORMATTED_VALUE'});
      for(const tab of tabs) params.append('ranges',quote(tab.title)+'!A3:'+columnName(tab.gridProperties.columnCount-1)+tab.gridProperties.rowCount);
      const result=await request('/values:batchGet?'+params,undefined,'過去の販売明細の読み込み');
      if(result.valueRanges?.length!==tabs.length) throw Error('販売明細のシート数が一致しません。');
      return result.valueRanges.map(range=>range.values || []);
    }

    async function layout(tabs) {
      const layouts = new Map();
      for (let start=0; start<tabs.length; start+=35) {
        const group=tabs.slice(start,start+35);
        const params=new URLSearchParams({valueRenderOption:'FORMATTED_VALUE'});
        for (const tab of group) params.append('ranges',quote(tab.title)+'!A3:'+columnName(tab.gridProperties.columnCount-1)+'3');
        const result=await request('/values:batchGet?'+params,undefined,'月シートの見出しの確認');
        for (const [index, range] of (result.valueRanges || []).entries()) {
          const layout=sheetLayout(range.values?.[0] || []);
          if (layout && group[index]) layouts.set(group[index].sheetId,layout);
        }
      }
      return layouts;
    }

    async function listingSheets(tabs, layouts, months, links) {
      const sheets=[];
      const occupied=new Set(links.map(link=>rowKey(link.location.dimensionRange.sheetId,link.location.dimensionRange.startIndex)));
      const available=tabs.filter(tab=>layouts.has(tab.sheetId));
      for (let start=0;start<available.length;start+=10) {
        const group=available.slice(start,start+10);
        const params=new URLSearchParams({valueRenderOption:'UNFORMATTED_VALUE'});
        const formulaParams=new URLSearchParams({valueRenderOption:'FORMULA'});
        const targets=[];
        for (const tab of group) {
          const layout=layouts.get(tab.sheetId);
          params.append('ranges',quote(tab.title)+'!A4:'+columnName(Math.max(...layout.columns,layout.idColumn ?? 0,...layout.listing.map(field=>field.column)))+tab.gridProperties.rowCount);
          if (months.has(sheetMonth(tab.title))) {
            targets.push(tab);
            formulaParams.append('ranges',quote(tab.title)+'!A4:'+columnName(tab.gridProperties.columnCount-1)+tab.gridProperties.rowCount);
          }
        }
        const [data,formulas]=await Promise.all([
          request('/values:batchGet?'+params,undefined,'既存の商品行の確認'),
          targets.length ? request('/values:batchGet?'+formulaParams,undefined,'月シートの空欄行と数式の確認') : null
        ]);
        const targetRows=new Map(targets.map((tab,index)=>[tab.sheetId,formulas.valueRanges[index]?.values || []]));
        for (const [index,tab] of group.entries()) {
          const layout=layouts.get(tab.sheetId);
          const rows=(data.valueRanges[index]?.values || []).map(row=>sheetRecord(row,layout));
          const bar=targetRows.get(tab.sheetId) || [];
          let appendRowIndex=firstListingRow;
          const productRows=new Set();
          for (const [offset,row] of rows.entries()) {
            const name=normalize(row[4]);
            if (/^(合計|小計|総計|月計)$/.test(name)) continue;
            const hasPrice=[5,6].some(slot=>money(row[slot]) && row[slot]>0 &&
              !formulaCell(bar[offset]?.[layout.columns[slot]]));
            if (name || normalize(row[productIdSlot]) || listingKeys(row).length ||
                date(row[0]) || date(row[1]) || hasPrice) {
              appendRowIndex=firstListingRow+offset+1;
              productRows.add(firstListingRow+offset);
            }
          }
          for (const link of links) {
            const range=link.location.dimensionRange;
            if (range.sheetId===tab.sheetId && range.startIndex>=firstListingRow) {
              appendRowIndex=Math.max(appendRowIndex,range.startIndex+1);
              productRows.add(range.startIndex);
            }
          }
          const costFormulaColumns=[layout.columns[7],layout.columns[9]];
          const inputColumns=new Set([...layout.columns,layout.idColumn,...layout.listing.map(field=>field.column)]);
          const copyFormula=(column,cell)=>formulaCell(cell) &&
            (costFormulaColumns.includes(column) || !inputColumns.has(column));
          const reusable=bar.flatMap((row,offset)=>{
            const rowIndex=offset+firstListingRow;
            const isDefault=(cell,column)=>
              (column===layout.columns[2] && cell==='メルカリ') ||
              (column===layout.columns[3] && cell==='中古') ||
              (column===layout.columns[10] && cell==='オフハウス') ||
              (column===layout.quantityColumn && cell===1);
            if (occupied.has(rowKey(tab.sheetId,rowIndex)) ||
                !costFormulaColumns.some(column=>formulaCell(row[column])) ||
                !row.every((cell,column)=>blank(cell) || copyFormula(column,cell) || isDefault(cell,column))) return [];
            return [{rowIndex,row}];
          });
          const templateIndex=reusable.length?reusable[0].rowIndex-firstListingRow:-1;
          const template=templateIndex<0 ? null : {
            rowIndex:templateIndex+firstListingRow,
            formulaColumns:bar[templateIndex].flatMap((cell,column)=>copyFormula(column,cell) ? [column] : [])
          };
          let firstAvailableRow=firstListingRow;
          while (productRows.has(firstAvailableRow)) firstAvailableRow++;
          sheets.push({tab,layout,rows,template,reusable,appendRowIndex,firstAvailableRow});
        }
      }
      sheets.push(...tabs.filter(tab=>!layouts.has(tab.sheetId)).map(tab=>({tab,rows:[]})));
      return sheets;
    }

    async function addListingRows({tab,layout,template,entries,reusable=[],firstAvailableRow:start}) {
      const sheetId=tab.sheetId, count=entries.length, end=start+count;
      const chosen=reusable.filter(({rowIndex})=>rowIndex>=start && rowIndex<end);
      const reuse=chosen.length===count && chosen.every(({rowIndex},offset)=>rowIndex===start+offset);
      const requests=[];
      if (reuse) {
        const result=await request('/values/'+encodeURIComponent(quote(tab.title)+'!A4:'+columnName(tab.gridProperties.columnCount-1)+tab.gridProperties.rowCount)+
          '?valueRenderOption=FORMULA',undefined,'空欄行の再確認');
        const current=result.values || [];
        const links=await linkRows();
        const same=(a,b)=>JSON.stringify(a.map(value=>value??''))===JSON.stringify(b.map(value=>value??''));
        if (chosen.some(({rowIndex,row})=>!same(current[rowIndex-firstListingRow] || [],row) ||
            links.some(link=>link.location.dimensionRange.sheetId===sheetId &&
              link.location.dimensionRange.startIndex===rowIndex))) {
          throw Error('同期中に空欄行が変わりました。もう一度同期してください。');
        }
      } else {
        // Insert inside the data region, then move the new rows to its end.
        const empty=start===firstListingRow;
        const singleRow=start===firstListingRow+1;
        const insertAt=empty ? start+1 : singleRow ? start : start-1;
        const inserted={sheetId,dimension:'ROWS',startIndex:insertAt,endIndex:insertAt+count};
        const extra=inserted.endIndex-tab.gridProperties.rowCount;
        if (extra>0) requests.push({appendDimension:{sheetId,dimension:'ROWS',length:extra}});
        requests.push({insertDimension:{range:inserted,inheritFromBefore:!empty}});
        if (!singleRow) requests.push({moveDimension:{source:inserted,destinationIndex:empty ? start : end}});
        const templateRow=template.rowIndex+(template.rowIndex>=start ? count : 0);
        const source={sheetId,startRowIndex:templateRow,endRowIndex:templateRow+1,startColumnIndex:0,endColumnIndex:tab.gridProperties.columnCount};
        const destination={...source,startRowIndex:start,endRowIndex:end};
        for (const pasteType of ['PASTE_FORMAT','PASTE_DATA_VALIDATION']) requests.push({copyPaste:{source,destination,pasteType}});
        for (const startColumnIndex of template.formulaColumns) {
          const columns={startColumnIndex,endColumnIndex:startColumnIndex+1};
          requests.push({copyPaste:{source:{...source,...columns},destination:{...destination,...columns},pasteType:'PASTE_FORMULA'}});
        }
      }
      const shopColumn=layout.columns[10];
      const shopRows=[...new Set(entries.flatMap((entry,offset)=>entry.cells.some(([slot])=>slot===10)
        ? [reuse?chosen[offset].rowIndex:template.rowIndex] : []))];
      const shopRules=new Map();
      if (shopRows.length) {
        const params=new URLSearchParams({fields:'sheets(data(startRow,rowData(values(dataValidation))))'});
        // One cell per range keeps the validation read small even on large monthly tabs.
        for (const row of shopRows) params.append('ranges',quote(tab.title)+'!'+columnName(shopColumn)+(row+1));
        const data=await request('?'+params,undefined,'購入ショップ欄の入力規則を確認');
        for (const grid of data.sheets?.[0]?.data || []) {
          const rule=grid.rowData?.[0]?.values?.[0]?.dataValidation;
          if (rule) shopRules.set(grid.startRow,rule);
        }
      }
      for (const [offset,entry] of entries.entries()) {
        const rowIndex=reuse?chosen[offset].rowIndex:start+offset;
        for (const [slot,value] of entry.cells) {
          const columnIndex=physicalColumn(layout,slot);
          const cell={userEnteredValue:typeof value==='number' ? {numberValue:value} : {stringValue:value}};
          let fields='userEnteredValue';
          if (slot===10) {
            const rule=shopRules.get(reuse?rowIndex:template.rowIndex);
            const options=rule?.condition?.values;
            if (rule?.condition?.type==='ONE_OF_LIST' && options &&
                !options.some(option=>option.userEnteredValue===value)) {
              cell.dataValidation={...rule,condition:{...rule.condition,values:[...options,{userEnteredValue:value}]}};
              fields+=',dataValidation';
            }
          }
          if (slot===0) {
            cell.userEnteredFormat={numberFormat:{type:'DATE',pattern:'M/d'}};
            fields+=',userEnteredFormat.numberFormat';
          }
          requests.push({updateCells:{start:{sheetId,rowIndex,columnIndex},rows:[{values:[cell]}],fields}});
        }
        requests.push({createDeveloperMetadata:{developerMetadata:{
          metadataId:listingMetadataId(entry.productId),metadataKey:nameKey,metadataValue:entry.productId,visibility:'DOCUMENT',
          location:{dimensionRange:{sheetId,dimension:'ROWS',startIndex:rowIndex,endIndex:rowIndex+1}}
        }}});
      }
      return request(':batchUpdate',{requests},'出品商品の行追加');
    }

    function prepareIdColumns(tab, layout) {
      const sheetId=tab.sheetId, first=tab.gridProperties.columnCount;
      const labels=[layout.idColumn===null?idHeading:null,...marketSlots.filter(field=>!layout.listing.some(found=>found.slot===field.slot)).map(field=>field.label)].filter(Boolean);
      const end=first+labels.length;
      return request(':batchUpdate',{requests:[
        {appendDimension:{sheetId,dimension:'COLUMNS',length:labels.length}},
        {updateCells:{start:{sheetId,rowIndex:2,columnIndex:first},
          rows:[{values:labels.map(label=>({userEnteredValue:{stringValue:label},userEnteredFormat:{textFormat:{bold:true}}}))}],
          fields:'userEnteredValue,userEnteredFormat.textFormat.bold'}},
        {repeatCell:{range:{sheetId,startRowIndex:3,startColumnIndex:first,endColumnIndex:end},
          cell:{userEnteredFormat:{numberFormat:{type:'TEXT'}}},fields:'userEnteredFormat.numberFormat'}},
        {updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:first,endIndex:end},properties:{pixelSize:190},fields:'pixelSize'}}
      ]},'商品ID欄の追加');
    }

    async function readIds(tabs, layouts) {
      const rows=new Map(), columns=[];
      for (const tab of tabs) {
        const layout=layouts.get(tab.sheetId);
        if (layout.idColumn!==null) columns.push({tab,index:layout.idColumn,slot:productIdSlot});
        for (const field of layout.listing) columns.push({tab,index:field.column,slot:field.slot});
      }
      for (let start=0; start<columns.length; start+=35) {
        const group=columns.slice(start,start+35);
        const params=new URLSearchParams({valueRenderOption:'FORMULA',majorDimension:'COLUMNS'});
        for (const {tab,index} of group) {
          const column=columnName(index);
          params.append('ranges',quote(tab.title)+'!'+column+'4:'+column+tab.gridProperties.rowCount);
        }
        const result=await request('/values:batchGet?'+params,undefined,'商品ID欄の読み込み');
        for (const [index,range] of (result.valueRanges || []).entries()) {
          const {tab,slot}=group[index];
          for (const [offset,value] of (range.values?.[0] || []).entries()) {
            if (blank(value)) continue;
            const id=normalize(value);
            if (!id) continue;
            const key=rowKey(tab.sheetId,offset+3);
            const row=rows.get(key) || {sheetId:tab.sheetId,row:offset+4,values:[]};
            row.values[slot]=id;
            if (slot===productIdSlot) row.id=id;
            rows.set(key,row);
          }
        }
      }
      return [...rows.values()];
    }

    async function checkNewLinks(entries,tabs,layouts,products) {
      const checks = [], issues = [];
      const bySheet=new Map(tabs.map(tab=>[tab.sheetId,tab]));
      const byId=new Map(products.map(product=>[product.id,product]));
      for (let start=0; start<entries.length; start+=35) {
        const group=entries.slice(start,start+35);
        const params=new URLSearchParams({valueRenderOption:'FORMULA'});
        for (const entry of group) {
          const tab=bySheet.get(entry.sheetId), layout=layouts.get(entry.sheetId);
          const column=columnName(Math.max(layout.idColumn ?? -1,layout.columns[4],...layout.listing.map(field=>field.column)));
          params.append('ranges',quote(tab.title)+'!A'+entry.row+':'+column+entry.row);
        }
        const result=await request('/values:batchGet?'+params,undefined,'入力された商品IDの確認');
        for (const [index,entry] of group.entries()) {
          const row=result.valueRanges?.[index]?.values?.[0] || [];
          const fields=sheetRecord(row,layouts.get(entry.sheetId));
          const product=byId.get(entry.productId);
          if (normalize(fields[productIdSlot])===(entry.id || '') &&
              layouts.get(entry.sheetId).listing.every(({slot})=>normalize(fields[slot])===(entry.values[slot] || '')) &&
              (blank(fields[4]) || titleKey(fields[4])===titleKey(product.name))) checks.push(entry);
          else issues.push(bySheet.get(entry.sheetId).title+' '+entry.row+'行／商品名または商品IDを確認してください。');
        }
      }
      return {checks,issues};
    }

    function linkMany(entries) {
      return request(':batchUpdate',{requests:entries.map(entry=>({createDeveloperMetadata:{developerMetadata:{
        metadataId:listingMetadataId(entry.productId || entry.id),metadataKey:nameKey,metadataValue:entry.productId || entry.id,visibility:'DOCUMENT',
        location:{dimensionRange:{sheetId:entry.sheetId,dimension:'ROWS',startIndex:entry.row-1,endIndex:entry.row}}
      }}}))},'商品と行の紐付け');
    }
    const filter = id => ({developerMetadataLookup:{metadataId:id}});
    async function lookup(ids, valueRenderOption) {
      const rows = new Map();
      for (let start=0; start<ids.length; start+=200) {
        const result = await request('/values:batchGetByDataFilter',{dataFilters:ids.slice(start,start+200).map(filter),valueRenderOption},valueRenderOption==='FORMULA' ? '紐付け行の数式の読み込み' : '紐付け行の金額の読み込み');
        for (const match of result.valueRanges || []) for (const f of match.dataFilters) {
          rows.set(f.developerMetadataLookup.metadataId,match.valueRange.values?.[0] || []);
        }
      }
      return rows;
    }
    async function writeCells(rows) {
      const requests = [];
      const seen = new Set();
      for (const row of rows) {
        if (!Number.isInteger(row.sheetId) || row.sheetId < 0 ||
            !Number.isInteger(row.rowIndex) || row.rowIndex < 3) {
          throw Error('書き込み先のシート行を特定できません。');
        }
        for (const {column,value} of row.changes) {
          const key = row.sheetId + ':' + row.rowIndex + ':' + column;
          if (seen.has(key) || !Number.isInteger(column) || column < 0) {
            throw Error('同じセルへの更新が重複しているか、列を特定できません。');
          }
          seen.add(key);
          let userEnteredValue;
          if (typeof value === 'string') userEnteredValue = {stringValue:value};
          else if (Number.isFinite(value)) userEnteredValue = {numberValue:value};
          else throw Error('書き込む値を確認してください。');
          requests.push({updateCells:{
            start:{sheetId:row.sheetId,rowIndex:row.rowIndex,columnIndex:column},
            rows:[{values:[{userEnteredValue}]}],
            fields:'userEnteredValue'
          }});
        }
      }
      if (!requests.length) return {totalUpdatedCells:0};
      const result = await request(':batchUpdate',{requests},'管理表への書き込み');
      return {totalUpdatedCells:result.replies?.length ?? 0};
    }
    function importProductRows(sheetId, startRow, data, rowCount, header, canonical) {
      if (startRow < firstListingRow || !data.length) throw Error('商品行の追加位置を確認してください。');
      // Insert and write in the same batch so concurrent imports cannot overwrite an existing row.
      const requests = [];
      const extra = startRow + data.length - rowCount;
      if (extra > 0) requests.push({appendDimension:{sheetId,dimension:'ROWS',length:extra}});
      requests.push({insertDimension:{range:{sheetId,dimension:'ROWS',startIndex:startRow,
        endIndex:startRow+data.length},inheritFromBefore:false}});
      const amount = value => ({userEnteredValue:{numberValue:value}});
      const dates = new Set(['掲載日','販売日','仕入日']);
      const position=label=>header.indexOf(label);
      const cellRef=(label,row)=>columnName(position(label))+row;
      for (const [offset, entry] of data.entries()) {
        const rowIndex = startRow+offset, row = rowIndex+1;
        const values = header.map(label=>{
          const value=entry.cells[canonical.indexOf(label)];
          const cell = value == null || value === '' ? {} : typeof value === 'number' ? amount(value) :
            {userEnteredValue:{stringValue:value}};
          if (dates.has(label)) cell.userEnteredFormat={numberFormat:{type:'DATE',pattern:'M/d'}};
          return cell;
        });
        const ref=label=>cellRef(label,row);
        values[position('合計仕入値')]={userEnteredValue:{formulaValue:
          '=IF('+ref('商品名')+'="","",SUM('+['仕入金額','手数料','送料','取込梱包費'].map(ref).join(',')+'))'}};
        values[position('商品利益')]={userEnteredValue:{formulaValue:
          '=IF(OR('+ref('販売日')+'="",'+ref('販売金額')+'=""),"",'+ref('販売金額')+'-'+ref('合計仕入値')+')'}};
        if (['購入数','合計購入金額','利益','合計利益'].every(label=>position(label)>=0)) {
          const quantity=ref('購入数'), cost=ref('仕入金額'), price=ref('販売金額');
          const profit=ref('利益'), totalCost=ref('合計仕入値');
          const count='IF('+quantity+'="",1,'+quantity+')';
          values[position('合計購入金額')]={userEnteredValue:{formulaValue:
            '=IF('+cost+'="","",'+cost+'*'+count+')'}};
          values[position('利益')]={userEnteredValue:{formulaValue:
            '=IF('+price+'="","",'+price+'-'+totalCost+')'}};
          values[position('合計利益')]={userEnteredValue:{formulaValue:
            '=IF('+profit+'="","",'+profit+'*'+count+')'}};
        }
        requests.push({updateCells:{start:{sheetId,rowIndex,columnIndex:0},rows:[{values}],
          fields:'userEnteredValue,userEnteredFormat.numberFormat'}});
        requests.push({createDeveloperMetadata:{developerMetadata:{
          metadataId:listingMetadataId(entry.id),metadataKey:nameKey,metadataValue:entry.id,visibility:'DOCUMENT',
          location:{dimensionRange:{sheetId,dimension:'ROWS',startIndex:rowIndex,endIndex:rowIndex+1}}
        }}});
      }
      return request(':batchUpdate',{requests},'セラーブック商品の追加');
    }

    const tabValues = async (title,range) => (await request('/values/'+encodeURIComponent(quote(title)+'!'+range)+
      '?valueRenderOption=UNFORMATTED_VALUE',undefined,'配布用ひな形の確認')).values || [];
    async function tabHeaders(tabs) {
      const headers=[];
      for (let start=0;start<tabs.length;start+=35) {
        const params=new URLSearchParams();
        for (const tab of tabs.slice(start,start+35)) params.append('ranges',quote(tab.title)+'!A3:'+columnName(tab.gridProperties.columnCount-1)+'3');
        const result=await request('/values:batchGet?'+params,undefined,'配布用ひな形の見出し確認');
        headers.push(...result.valueRanges.map(range=>range.values?.[0] || []));
      }
      return headers;
    }
    async function templateVersions(metadataKey) {
      const data = await request('/developerMetadata:search',{
        dataFilters:[{developerMetadataLookup:{metadataKey,locationType:'SPREADSHEET'}}]
      },'配布用管理表の更新履歴の確認');
      return (data.matchedDeveloperMetadata || []).map(match=>match.developerMetadata);
    }
    const removeListedRow=(sheetId,rowIndex)=>request(':batchUpdate',{requests:[{deleteDimension:{
      range:{sheetId,dimension:'ROWS',startIndex:rowIndex,endIndex:rowIndex+1}
    }}]},'出品商品の行削除');
    const batchTemplateUpdate = requests => request(':batchUpdate',{requests},'配布用管理表の更新');
    const batchMonths = requests => request(':batchUpdate',{requests},'月タブと月次集計の更新');
    return { tabs, allTabs, tabValues, tabHeaders, templateVersions, batchTemplateUpdate, removeListedRow, batchMonths, importProductRows, linkRows, ranges, historyRanges, layout, prepareIdColumns, readIds, checkNewLinks, linkMany, lookup, writeCells, listingSheets, addListingRows };
  }

  return { sheetProductTitle, titleKey, parseSheetDate:date, saveHistoricalSales, listingMetadataId, plan, sheetSalePlan, sheetLayout, sheetRecord, physicalColumn, productIdSlot, marketSlots, columnName, identityPlan, newLinks, newListingRows, listingIndex, listingIdsFromText, saveListingIds, rowKey, money, normalize, headings, readProducts, applySales, applyListingImports, markRemovedListings, createApi };
})();
