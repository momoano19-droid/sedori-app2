'use strict';
(() => {
  const core = window.sedoriSheetsSync, $ = id => document.getElementById(id);
  const sheetEntry=document.documentElement.classList.contains('sheet-entry');
  const scope = 'https://www.googleapis.com/auth/spreadsheets';
  const defaultClient = '169027086365-hhpk0974oolvrc0eef4bjocnn0ukd38k.apps.googleusercontent.com';
  const setupKey = 'sedori_sheets_connection_v1';
  let api, workbook, timer, templateChecked=false, tabs=[], products=[], visibleRows=[], busy=false, authorizing=false;

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  }
  const settings = load(setupKey,{});
  $('book').value = settings.book || '';
  $('client').value = settings.client || defaultClient;
  $('connectionSettings').open = !$('book').value;
  const checkpointKey = () => setupKey + '_' + workbook;
  const report = (id,message) => { $(id).textContent=message; };
  function showConnection(connected) {
    for (const id of ['syncPanel','disconnect']) $(id).hidden = !connected;
    $('pairPanel').hidden = !connected || sheetEntry;
    $('connect').hidden = connected;
    $('client').disabled = $('book').disabled = connected;
  }
  function disconnect() {
    window.sedoriSheetsSession.clear();
    api = null;
    templateChecked=false;
    window.clearTimeout(timer);
    showConnection(false);
    $('auto').checked = false;
    $('addListed').checked = false;
  }
  async function run(id,task) {
    if (busy) return;
    busy=true;
    for (const item of ['connect','disconnect','sync','prepareMonths','importHistory','link','tab','prepareId','copyId','saveListingIds','product','mercariIds','yahooIds','rakumaIds']) $(item).disabled=true;
    try { await task(); }
    catch (error) {
      if (error.status===401) disconnect();
      report(error.status===401?'status':id,error.message || '処理に失敗しました。');
    } finally {
      busy=false;
      for (const item of ['connect','disconnect','sync','prepareMonths','importHistory','link','tab','prepareId','copyId','saveListingIds','product','mercariIds','yahooIds','rakumaIds']) $(item).disabled=false;
    }
  }
  function options(select,rows) {
    const old=select.value;
    select.replaceChildren(new Option('選択してください',''),...rows.map(([key,label])=>new Option(label,key)));
    if (rows.some(([key])=>String(key)===old)) select.value=old;
  }
  function productOptions() {
    const selected=$('product').value;
    const query=core.normalize($('query').value).toLowerCase();
    const found=products.filter(p=>core.normalize(p.name).toLowerCase().includes(query)).slice(0,100);
    options($('product'),found.map(p=>[p.id,p.name+' / '+(p.date||'仕入日未入力')+' / '+(p.cost == null ? '仕入値未入力' : p.cost.toLocaleString('ja-JP')+'円')+' / '+p.status]));
    if ($('product').value!==selected) showListingIds();
  }
  async function readTab() {
    visibleRows=[];
    options($('row'),[]);
    const tab=tabs.find(t=>String(t.sheetId)===$('tab').value);
    if (!tab) return;
    const grid=await api.ranges(tab);
    const layout=core.sheetLayout(grid[0] || []);
    if (!layout) throw Error('この月シートの見出しが管理表の形式と一致しません。');
    visibleRows=grid.slice(1).flatMap((row,index)=>{
      const name=row[layout.columns[4]];
      return typeof name==='string' && name.trim() ? [{row:index+4,label:name}] : [];
    });
    options($('row'),visibleRows.map(row=>[row.row,row.row+'行目　'+row.label]));
  }
  $('query').oninput=productOptions;
  const listingFields = [['メルカリ','mercariIds'],['ヤフオク','yahooIds'],['ラクマ','rakumaIds']];
  function showListingIds() {
    const product=products.find(product=>product.id===$('product').value);
    report('listingStatus','');
    $('productId').value=product?.id || '';
    for (const [market,id] of listingFields) $(id).value=(product?.listingIds?.[market] || []).join('\n');
  }
  $('product').onchange=showListingIds;
  $('saveListingIds').onclick=()=>run('listingStatus',async()=>{
    const id=$('product').value;
    if (!id) throw Error('アプリの商品を選んでください。');
    const inputs=Object.fromEntries(listingFields.map(([market,field])=>[market,$(field).value]));
    const updated=await core.saveListingIds(id,inputs);
    products=products.map(product=>product.id===id ? updated : product);
    showListingIds();
    report('listingStatus','販売先別の出品IDを保存しました。');
  });
  $('copyId').onclick=()=>run('listingStatus',async()=>{
    if (!$('productId').value) throw Error('アプリの商品を選んでください。');
    if (!navigator.clipboard) throw Error('ID欄を長押ししてコピーしてください。');
    await navigator.clipboard.writeText($('productId').value);
    report('listingStatus','ツールIDをコピーしました。');
  });
  $('prepareId').onclick=()=>run('pair',async()=>{
    const tab=(await api.tabs()).find(tab=>String(tab.sheetId)===$('tab').value);
    if (!tab) throw Error('対象の月シートを選んでください。');
    const layout=(await api.layout([tab])).get(tab.sheetId);
    if (!layout) throw Error('管理表の見出しを確認してください。');
    if (layout.idColumn!==null && core.marketSlots.every(field=>layout.listing.some(found=>found.slot===field.slot))) { report('pair',tab.title+'に必要なID欄があります。');return; }
    if (!confirm(tab.title+'の右端に不足しているID欄を追加しますか？')) return;
    await api.prepareIdColumns(tab,layout);
    report('pair',tab.title+'にID欄を用意しました。');
  });
  $('tab').onchange=()=>run('pair',readTab);
  $('disconnect').onclick=()=>{disconnect();report('status','接続を終了しました。');};
  $('connect').onclick=()=>{
    if (busy || authorizing || api) return;
    const client=$('client').value.trim() || defaultClient, url=$('book').value.trim();
    const book=/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/.exec(url)?.[1] || url;
    const validClient=/^[\w-]+\.apps\.googleusercontent\.com$/.test(client);
    if (!/^[\w-]{20,}$/.test(book)) {
      $('connectionSettings').open=true;
      $('book').focus();
      report('status','ご自身の仕入れ管理表のURLを入力してください。'); return;
    }
    if (!validClient) {
      $('connectionSettings').open=true;
      $('oauthSettings').open=true;
      $('client').focus();
      report('status','独自のOAuthクライアントIDを確認してください。標準設定を使う場合は、この欄を空にしてください。'); return;
    }
    const oauth=window.google?.accounts?.oauth2;
    if (!oauth) {report('status','Google接続を読み込み中です。少し待ってから押してください。');return;}
    authorizing=true;
    const reset=()=>{authorizing=false;};
    try {
      oauth.initTokenClient({client_id:client,scope,
        error_callback:()=>{reset();report('status','Google接続が中断されました。');},
        callback:response=>{
          reset();
          if (response.error || !response.access_token || !oauth.hasGrantedAllScopes(response,scope)) {
            report('status','スプレッドシートへのアクセスを許可してください。');return;
          }
          run('status',async()=>{
            const connection=core.createApi(book,response.access_token);
            const sheetTabs=await connection.tabs();
            if (!sheetTabs.length) throw Error('月別の仕入れシートが見つかりません。');
            const saved=load(setupKey,{});
            const auto=Boolean(saved.book===book && saved.auto);
            const addListed=Boolean(saved.book===book && saved.addListed);
            localStorage.setItem(setupKey,JSON.stringify({client,book,auto,addListed}));
            window.sedoriSheetsSession.save(book,client,response);
            api=connection;workbook=book;tabs=sheetTabs;templateChecked=false;
            options($('tab'),tabs.slice().reverse().map(t=>[t.sheetId,t.title]));
            $('tab').value='';
            visibleRows=[];
            options($('row'),[]);
            report('pair','');
            $('issues').replaceChildren();
            $('connectionSettings').open=false;
            showConnection(true);
            report('status','Googleに接続しました。');
            report('last',load(checkpointKey(),{}).at ? '前回の同期　'+new Date(load(checkpointKey(),{}).at).toLocaleString('ja-JP') : '');
            $('auto').checked=!sheetEntry && auto;
            $('addListed').checked=!sheetEntry && addListed;
            if ($('auto').checked) timer=window.setTimeout(autoSync,0);
          });
        }
      }).requestAccessToken({prompt:''});
    } catch {reset();report('status','Google接続を開始できませんでした。');}
  };

  $('link').onclick=()=>run('pair',async()=>{
    const tab=tabs.find(t=>String(t.sheetId)===$('tab').value);
    const row=visibleRows.find(r=>String(r.row)===$('row').value);
    const product=(await core.readProducts()).find(p=>p.id===$('product').value);
    if (!tab || !row || !product) throw Error('商品、月シート、行を選んでください。');
    const grid=await api.ranges(tab);
    const layout=core.sheetLayout(grid[0] || []);
    if (!layout || grid[row.row-3]?.[layout.columns[4]]!==row.label) {
      throw Error('シートが変更されました。月シートを選び直してください。');
    }
    if ((await api.linkRows()).some(link=>link.metadataValue===product.id ||
        (link.location?.dimensionRange?.sheetId===tab.sheetId && link.location.dimensionRange.startIndex===row.row-1))) {
      throw Error('この商品または行にはすでに紐付けがあります。');
    }
    if (core.titleKey(product.name)!==core.titleKey(row.label)) throw Error('商品名が一致しません。シートとアプリの商品名を確認してください。');
    if (!confirm(tab.title+'の'+row.row+'行目に「'+product.name+'」を紐付けますか？')) return;
    await api.linkMany([{sheetId:tab.sheetId,row:row.row,id:product.id}]);
    report('pair','紐付けました。');
  });

  async function addListedRows(books,layouts,links,products,issues,eligible,listedRows) {
    const linkedIds=new Set(links.map(link=>link.metadataValue));
    const waiting=products.filter(product=>product.status==='出品中' && !linkedIds.has(product.id) && eligible(product));
    if (!waiting.length) return 0;
    const months=new Set(waiting.map(product=>core.normalize(product.listedDate).slice(0,7).replace('/','-')));
    const sheets=await api.listingSheets(books,layouts,months,links);
    const plan=core.newListingRows(products,links,sheets,undefined,eligible);
    issues.push(...plan.issues);
    let added=0;
    for (const group of plan.groups) {
      try {
        await api.addListingRows(group);
        added+=group.entries.length;
        for(const entry of group.entries){
          const product=products.find(item=>item.id===entry.productId);
          listedRows.push({id:product.id,name:core.normalize(core.sheetProductTitle(product.name)),listedDate:product.listedDate,
            metadataId:core.listingMetadataId(product.id),sheetId:group.tab.sheetId});
        }
      } catch (error) {
        if (error.status===401) throw error;
        issues.push(group.tab.title+'／'+error.message);
      }
    }
    if (added && $('tab').value) await readTab();
    return added;
  }

  async function updateTemplate() {
    if (templateChecked) return;
    await window.sedoriTemplateUpdate.apply(api,core);
    templateChecked=true;
  }

  async function sync() {
    await updateTemplate();
    const addListed=!sheetEntry && $('addListed').checked;
    const state=load(checkpointKey(),{}), history=new Map(state.rows || []);
    let [books, initialLinks, local]=await Promise.all([api.tabs(),api.linkRows(),core.readProducts()]);
    const layouts=await api.layout(books);
    const readyTabs=books.filter(tab=>{const layout=layouts.get(tab.sheetId);return layout && (layout.idColumn!==null || layout.listing.length>0);});
    let typed=await api.readIds(readyTabs,layouts);
    const lifecycle=await window.sedoriListingRemovals.reconcile({
      api,core,workbook,previous:state.listedRows || [],local,links:initialLinks,typed,layouts
    });
    if(lifecycle.dropped.length){
      [books,initialLinks]=await Promise.all([api.tabs(),api.linkRows()]);
      typed=await api.readIds(books.filter(tab=>readyTabs.some(ready=>ready.sheetId===tab.sheetId)),layouts);
    }
    if(lifecycle.resetIds.length) local=await core.readProducts();
    const listingIds=core.listingIndex(local);
    const marketplaceIds=core.listingIndex(local,true);
    const planned=core.newLinks(books,typed,initialLinks,local,listingIds,marketplaceIds);
    const checked=await api.checkNewLinks(planned.links,readyTabs,layouts,local);
    for (let start=0;start<checked.checks.length;start+=100) await api.linkMany(checked.checks.slice(start,start+100));
    const linked=checked.checks.length ? await api.linkRows() : initialLinks;
    const ids=linked.map(meta=>meta.metadataId);
    const [values,formulas]=await Promise.all([api.lookup(ids,'UNFORMATTED_VALUE'),api.lookup(ids,'FORMULA')]);
    const byId=new Map(local.map(p=>[p.id,p]));
    const seenProducts=new Set(), seenRows=new Map(), conflicts=new Set();
    for (const meta of linked) {
      const row=meta.location?.dimensionRange;
      const key=row?.sheetId+':'+row?.startIndex;
      if (seenProducts.has(meta.metadataValue)) conflicts.add(meta.metadataValue);
      if (seenRows.has(key)) {
        conflicts.add(meta.metadataValue);
        conflicts.add(seenRows.get(key));
      }
      seenProducts.add(meta.metadataValue);
      seenRows.set(key,meta.metadataValue);
    }
    const issues=[...lifecycle.issues,...planned.issues,...checked.issues], writes=[], sales=[], listedRows=[];
    for (const meta of linked) {
      const id=meta.metadataId, product=byId.get(meta.metadataValue), sheetRow=values.get(id), sheetFormula=formulas.get(id);
      const range=meta.location?.dimensionRange, layout=layouts.get(range?.sheetId);
      if(lifecycle.held.has(meta.metadataValue)) continue;
      if (!product || !sheetRow || !sheetFormula || !layout || conflicts.has(meta.metadataValue) ||
          planned.blocked.has(core.rowKey(range.sheetId,range.startIndex))) {
        issues.push((product?.name || '商品未確認')+'／紐付け先を確認してください。'); continue;
      }
      const row=core.sheetRecord(sheetRow,layout), formula=core.sheetRecord(sheetFormula,layout);
      if(product.status==='出品中' && !product.sale && layout.idColumn!==null &&
          row[core.productIdSlot]===product.id && core.titleKey(row[4])===core.titleKey(product.name) &&
          window.sedoriListingRemovals.unsold(row) && range.endIndex===range.startIndex+1) {
        listedRows.push({id:product.id,name:core.normalize(row[4]),listedDate:product.listedDate,
          metadataId:id,sheetId:range.sheetId});
      }
      const before=history.get(id);
      const idSlot=layout.idColumn===null ? null : core.productIdSlot;
      const listingSlots=layout.listing.map(field=>field.slot);
      const marketFields=core.marketSlots.filter(field=>listingSlots.includes(field.slot));
      const key=core.rowKey(range.sheetId,range.startIndex);
      const idOnOtherRow=id=>{
        const rows=planned.sheetIdRows.get(id);
        return Boolean(rows && (rows.size>1 || !rows.has(key)));
      };
      const identity=idSlot===null && !listingSlots.length ? null :
        core.identityPlan(product,row,formula,idSlot,before,listingIds,marketplaceIds,marketFields,idOnOtherRow);
      if (identity?.held.length) issues.push(product.name+'／'+identity.held.join(' '));
      if (identity?.blocked) continue;
      const matchedRow=identity?.effectiveRow || row;
      const result=core.plan(product,matchedRow,formula,before);
      if (result.held.length) issues.push(product.name+'／'+result.held.join(' '));
      if (core.titleKey(product.name)!==core.titleKey(matchedRow[4]) && before?.sheetName!==matchedRow[4]) continue;
      const checkpoint={...before,sheetName:matchedRow[4]};
      if (row[6]===product.cost) checkpoint.lastCost=product.cost;
      if (identity?.shop && core.normalize(row[10])===core.normalize(identity.shop)) checkpoint.lastShop=row[10];
      if (row[5]===product.sale?.price && product.sale) checkpoint.lastPrice=row[5];
      if (result.sheetSale && !result.sale && product.sale) checkpoint.sheetSale=result.sheetSale;
      history.set(id,checkpoint);
      const changes=identity?.changes.slice() || [];
      if (result.cost!==undefined) changes.push({column:6,value:result.cost});
      const outbound=core.sheetSalePlan(product,matchedRow,formula,before,undefined,core.columnName(layout.columns[5]));
      if (outbound.held.length) issues.push(product.name+'／'+outbound.held.join(' '));
      changes.push(...outbound.changes);
      const imports=identity?.imports;
      const saleSlots=[1,2,5,7,8];
      if (changes.length || result.sale || Object.keys(imports || {}).length) writes.push({
        id,productId:product.id,sheetId:range.sheetId,rowIndex:range.startIndex,
        productName:product.name,imports,
        saleUpdate:result.sale && {id,before:product,sale:result.sale,sheetSale:result.sheetSale},
        saleValues:result.sale && saleSlots.map(slot=>[core.physicalColumn(layout,slot),row[slot]??'']),
        changes:changes.map(({column,value})=>({column:core.physicalColumn(layout,column),slot:column,value})),
        checks:[...new Set([4,idSlot,...listingSlots,...(outbound.changes.length || result.sale ? saleSlots : []),...changes.map(change=>change.column)])]
          .filter(slot=>slot!==null).map(slot=>[core.physicalColumn(layout,slot),formula[slot]??''])
      });
    }
    let written=0, exportedSales=0, exportedIds=0, importedIds=0;
    for (let start=0;start<writes.length;start+=100) {
      const batch=writes.slice(start,start+100);
      const saleIds=batch.filter(row=>row.saleUpdate).map(row=>row.id);
      const [checks, liveLinks, liveSaleValues] = await Promise.all([
        api.lookup(batch.map(row=>row.id),'FORMULA'), api.linkRows(),
        api.lookup(saleIds,'UNFORMATTED_VALUE')
      ]);
      const currentLinks = new Map(liveLinks.map(link=>[link.metadataId,link]));
      const safe=batch.filter(row=>{
        const current=checks.get(row.id), link=currentLinks.get(row.id);
        const location=link?.location?.dimensionRange;
        return current && link?.metadataValue===row.productId && location?.sheetId===row.sheetId &&
          location.startIndex===row.rowIndex && location.endIndex===row.rowIndex+1 &&
          row.checks.every(([column,value])=>(current[column]??'')===value) &&
          (!row.saleUpdate || (liveSaleValues.has(row.id) &&
            row.saleValues.every(([column,value])=>(liveSaleValues.get(row.id)[column]??'')===value)));
      });
      if (safe.length!==batch.length) issues.push('同期中に変わったシート行があります。次回の同期で再確認します。');
      if (!safe.length) continue;
      const result=await api.writeCells(safe);
      if (result.totalUpdatedCells!==safe.reduce((sum,row)=>sum+row.changes.length,0)) {
        issues.push('反映したセル数が一致しません。シートを確認してください。');
        continue;
      }
      for (const row of safe) for (const change of row.changes) {
        if (change.slot===6) { history.get(row.id).lastCost=change.value; written++; }
        if (change.slot===5) { history.get(row.id).lastPrice=change.value; exportedSales++; }
        if (change.slot===10) history.get(row.id).lastShop=change.value;
        if (core.marketSlots.some(field=>field.slot===change.slot)) exportedIds++;
      }
      const imports=safe.filter(row=>Object.keys(row.imports || {}).length);
      sales.push(...safe.filter(row=>row.saleUpdate).map(row=>row.saleUpdate));
      const appliedIds=await core.applyListingImports(imports);
      for (const [index,updated] of appliedIds.entries()) {
        if (!updated) {
          issues.push(imports[index].productName+'／出品IDが変更されたか、別の商品に登録されています。');
          continue;
        }
        importedIds+=Object.keys(imports[index].imports).length;
        const previous=products.find(product=>product.id===updated.id);
        if ($('product').value===updated.id) {
          for (const [market,field] of listingFields) {
            if ($(field).value===(previous?.listingIds?.[market] || []).join('\n')) {
              $(field).value=(updated.listingIds?.[market] || []).join('\n');
            }
          }
        }
        products=products.map(product=>product.id===updated.id ? updated : product);
      }
    }
    const applied=await core.applySales(sales);
    for (const [index, update] of sales.entries()) {
      if (applied[index]) {
        const checkpoint=history.get(update.id);
        checkpoint.sheetSale=update.sheetSale;
        if (update.sheetSale.price===update.sale.price) checkpoint.lastPrice=update.sale.price;
      } else issues.push(update.before.name+'／同期中に販売記録が変わりました。');
    }
    let added=0;
    if (!sheetEntry) {
      try {
        added=await addListedRows(books,layouts,linked,await core.readProducts(),issues,
          product=>addListed || product.relistSheetWorkbook===workbook,listedRows);
      } catch (error) {
        if (error.status===401) throw error;
        issues.push(error.message || '出品商品の行追加を確認してください。');
      }
    }
    const incoming = await window.sedoriHistoricalSales.read(api,core,workbook,true);
    const intake = await incoming.save();
    issues.push(...incoming.issues,...intake.issues);
    const at=new Date().toISOString();
    localStorage.setItem(checkpointKey(),JSON.stringify({at,rows:[...history],listedRows}));
    report('last',new Date(at).toLocaleString('ja-JP')+'　管理表からの商品追加 '+intake.added+'件 ／ 更新 '+intake.updated+'件 ／ 販売日修正 '+(intake.correctedDates || 0)+'件 ／ 出品行の追加 '+added+'件 ／ 未出品に戻した商品 '+lifecycle.resetIds.length+'件 ／ 管理表の削除処理 '+lifecycle.dropped.length+'件 ／ 仕入 '+written+'件 ／ 販売（シートへ） '+exportedSales+'件 ／ 販売（アプリへ） '+applied.filter(Boolean).length+'件 ／ 出品ID（シートへ） '+exportedIds+'欄 ／ 出品ID（アプリへ） '+importedIds+'欄 ／ 新規紐付け '+checked.checks.length+'件 ／ 要確認 '+issues.length+'件');
    $('issues').replaceChildren(...issues.map(issue=>{const item=document.createElement('li');item.textContent=issue;return item;}));
  }

  async function autoSync() {
    if (!api || !$('auto').checked) return;
    if (!document.hidden) await run('last',sync);
    if (api && $('auto').checked) timer=window.setTimeout(autoSync,60000);
  }
  $('auto').onchange=()=>{
    localStorage.setItem(setupKey,JSON.stringify({...load(setupKey,{}),auto:$('auto').checked}));
    window.clearTimeout(timer);
    if ($('auto').checked) autoSync();
  };
  $('addListed').onchange=()=>{
    localStorage.setItem(setupKey,JSON.stringify({...load(setupKey,{}),addListed:$('addListed').checked}));
  };
  $('importHistory').onclick=()=>run('last',async()=>{
    if (!api || sheetEntry) return;
    const pending=await window.sedoriHistoricalSales.read(api,core,workbook);
    if (pending.records.length && !confirm('管理表の販売明細 '+pending.records.length+' 件を確認しました。販売日を基準にアプリへ取り込みますか？')) return;
    const result=await pending.save();
    const issues=[...pending.issues,...result.issues];
    report('last','過去売上の取り込み '+result.added+'件 ／ 更新 '+result.updated+'件 ／ 登録済み '+result.skipped+'件 ／ 要確認 '+issues.length+'件');
    $('issues').replaceChildren(...issues.map(issue=>{
      const item=document.createElement('li');
      item.textContent=issue;
      return item;
    }));
    products=await core.readProducts();
    productOptions();
  });

  $('prepareMonths').onclick=()=>run('last',async()=>{
    if (!api || sheetEntry) return;
    if (!confirm('接続中の配布用管理表にセラーブック取込商品を追加し、不足している月タブを作成しますか？')) return;
    await updateTemplate();
    const result=await window.sedoriSheetMonths.importProducts(api,await core.readProducts(),core);
    if (result.months.length) {
      tabs=await api.tabs();
      options($('tab'),tabs.slice().reverse().map(tab=>[tab.sheetId,tab.title]));
    }
    report('last','追加 '+result.written+'件 ／ 登録済み '+result.skipped+'件 ／ 新しい月タブ '+result.months.length+'件 ／ 要確認 '+result.issues.length+'件');
    $('issues').replaceChildren(...result.issues.map(issue=>{
      const item=document.createElement('li');
      item.textContent=issue;
      return item;
    }));
  });
  $('sync').onclick=()=>run('last',async()=>{
    $('sync').textContent='同期中…';
    try { await sync(); }
    finally { $('sync').textContent='今すぐ同期'; }
  });
  if (!sheetEntry) run('listingStatus',async()=>{
    products=await core.readProducts();
    productOptions();
    if (!products.length) report('listingStatus','このブラウザに登録された商品がありません。');
  });
})();
