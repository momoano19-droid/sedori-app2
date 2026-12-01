'use strict';
(() => {
  const core = window.sedoriSheetsSync, $ = id => document.getElementById(id);
  const scope = 'https://www.googleapis.com/auth/spreadsheets';
  const setupKey = 'sedori_sheets_connection_v1';
  let api, workbook, timer, tabs=[], products=[], visibleRows=[], busy=false, authorizing=false;

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  }
  const settings = load(setupKey,{});
  $('client').value = settings.client || '';
  $('book').value = settings.book || '';
  const checkpointKey = () => setupKey + '_' + workbook;
  const report = (id,message) => { $(id).textContent=message; };
  function disconnect() {
    api = null;
    window.clearTimeout(timer);
    $('workspace').hidden = true;
    $('disconnect').hidden = true;
    $('client').disabled = $('book').disabled = false;
    $('auto').checked = false;
  }
  async function run(id,task) {
    if (busy) return;
    busy=true;
    for (const item of ['connect','disconnect','sync','link','tab','prepareId','copyId','saveListingIds','product','mercariIds','yahooIds','rakumaIds']) $(item).disabled=true;
    try { await task(); }
    catch (error) {
      if (error.status===401) disconnect();
      report(api?id:'status',error.message || '連携に失敗しました。');
    } finally {
      busy=false;
      for (const item of ['connect','disconnect','sync','link','tab','prepareId','copyId','saveListingIds','product','mercariIds','yahooIds','rakumaIds']) $(item).disabled=false;
    }
  }
  function options(select,rows) {
    const old=select.value;
    select.replaceChildren(new Option('選択してください',''),...rows.map(([key,label])=>new Option(label,key)));
    if (rows.some(([key])=>String(key)===old)) select.value=old;
  }
  function productOptions() {
    const query=core.normalize($('query').value).toLowerCase();
    const found=products.filter(p=>core.normalize(p.name).toLowerCase().includes(query)).slice(0,100);
    options($('product'),found.map(p=>[p.id,p.name+' / '+(p.date||'仕入日未入力')+' / '+p.cost.toLocaleString('ja-JP')+'円 / '+p.status]));
    showListingIds();
  }
  async function readTab() {
    visibleRows=[];
    options($('row'),[]);
    const tab=tabs.find(t=>String(t.sheetId)===$('tab').value);
    if (!tab) return;
    const grid=await api.ranges(tab);
    if (!core.headings.every((value,index)=>grid[0]?.[index]===value)) throw Error('この月シートの見出しが管理表の形式と一致しません。');
    visibleRows=grid.slice(1).flatMap((row,index)=>typeof row[4]==='string' && row[4].trim() ? [{row:index+4,label:row[4]}] : []);
    options($('row'),visibleRows.map(row=>[row.row,row.row+'行目　'+row.label]));
  }
  $('query').oninput=productOptions;
  const listingFields = [['メルカリ','mercariIds'],['ヤフオク','yahooIds'],['ラクマ','rakumaIds']];
  function showListingIds() {
    const product=products.find(product=>product.id===$('product').value);
    $('productId').value=product?.id || '';
    for (const [market,id] of listingFields) $(id).value=(product?.listingIds?.[market] || []).join('\n');
  }
  $('product').onchange=showListingIds;
  $('saveListingIds').onclick=()=>run('pair',async()=>{
    const id=$('product').value;
    if (!id) throw Error('アプリの商品を選んでください。');
    const inputs=Object.fromEntries(listingFields.map(([market,field])=>[market,$(field).value]));
    const updated=await core.saveListingIds(id,inputs);
    products=products.map(product=>product.id===id ? updated : product);
    showListingIds();
    report('pair','販売先別の出品IDを保存しました。');
  });
  $('copyId').onclick=()=>run('pair',async()=>{
    if (!$('productId').value) throw Error('アプリの商品を選んでください。');
    if (!navigator.clipboard) throw Error('ID欄を長押ししてコピーしてください。');
    await navigator.clipboard.writeText($('productId').value);
    report('pair','商品IDをコピーしました。');
  });
  $('prepareId').onclick=()=>run('pair',async()=>{
    const tab=(await api.tabs()).find(tab=>String(tab.sheetId)===$('tab').value);
    if (!tab) throw Error('対象の月シートを選んでください。');
    const layout=(await api.layout([tab])).get(tab.sheetId);
    if (!layout) throw Error('管理表の見出しを確認してください。');
    if (layout.idColumn!==null) { report('pair',tab.title+'に「商品ID」欄があります。');return; }
    if (!confirm(tab.title+'の右端に「商品ID」欄を追加しますか？')) return;
    await api.prepareIdColumn(tab);
    report('pair',tab.title+'の右端に「商品ID」欄を追加しました。');
  });
  $('tab').onchange=()=>run('pair',readTab);
  $('disconnect').onclick=()=>{disconnect();report('status','接続を終了しました。');};
  $('connect').onclick=()=>{
    if (busy || authorizing || api) return;
    const client=$('client').value.trim(), url=$('book').value.trim();
    const book=/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/.exec(url)?.[1] || url;
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(client) || !/^[\w-]{20,}$/.test(book)) {
      report('status','OAuthクライアントIDと管理表のURLを入力してください。'); return;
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
            products=await core.readProducts();
            const saved=load(setupKey,{});
            localStorage.setItem(setupKey,JSON.stringify({client,book}));
            api=connection;workbook=book;tabs=sheetTabs;
            $('client').disabled=$('book').disabled=true;
            options($('tab'),tabs.slice().reverse().map(t=>[t.sheetId,t.title]));
            productOptions();
            $('workspace').hidden=$('disconnect').hidden=false;
            report('status','Googleに接続しました。');
            report('last',load(checkpointKey(),{}).at ? '前回の同期　'+new Date(load(checkpointKey(),{}).at).toLocaleString('ja-JP') : '');
            $('auto').checked=Boolean(saved.book===book && saved.auto);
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
    if (!core.headings.every((value,index)=>grid[0]?.[index]===value) || grid[row.row-3]?.[4]!==row.label) {
      throw Error('シートが変更されました。月シートを選び直してください。');
    }
    if ((await api.linkRows()).some(link=>link.metadataValue===product.id ||
        (link.location?.dimensionRange?.sheetId===tab.sheetId && link.location.dimensionRange.startIndex===row.row-1))) {
      throw Error('この商品または行にはすでに紐付けがあります。');
    }
    if (core.normalize(product.name)!==core.normalize(row.label)) throw Error('商品名が一致しません。シートとアプリの商品名を確認してください。');
    if (!confirm(tab.title+'の'+row.row+'行目に「'+product.name+'」を紐付けますか？')) return;
    await api.linkMany([{sheetId:tab.sheetId,row:row.row,id:product.id}]);
    report('pair','紐付けました。');
  });

  async function sync() {
    const state=load(checkpointKey(),{}), history=new Map(state.rows || []);
    const [books, initialLinks, local]=await Promise.all([api.tabs(),api.linkRows(),core.readProducts()]);
    const layouts=await api.layout(books);
    const readyTabs=books.filter(tab=>layouts.get(tab.sheetId)?.idColumn!=null);
    const typed=await api.readIds(readyTabs,layouts);
    const listingIds=core.listingIndex(local);
    const planned=core.newLinks(books,typed,initialLinks,local,listingIds);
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
    const issues=[...planned.issues,...checked.issues], writes=[], sales=[];
    for (const meta of linked) {
      const id=meta.metadataId, product=byId.get(meta.metadataValue), row=values.get(id), formula=formulas.get(id);
      const range=meta.location?.dimensionRange, layout=layouts.get(range?.sheetId);
      if (!product || !row || !formula || !layout || conflicts.has(meta.metadataValue) ||
          planned.blocked.has(core.rowKey(range.sheetId,range.startIndex))) {
        issues.push((product?.name || '商品未確認')+'／紐付け先を確認してください。'); continue;
      }
      const before=history.get(id);
      const identity=layout.idColumn===null ? null : core.identityPlan(product,row,formula,layout.idColumn,before,listingIds);
      if (identity?.held.length) issues.push(product.name+'／'+identity.held.join(' '));
      if (identity?.blocked) continue;
      const matchedRow=identity?.effectiveRow || row;
      const result=core.plan(product,matchedRow,formula,before);
      if (result.held.length) issues.push(product.name+'／'+result.held.join(' '));
      if (core.normalize(product.name)!==core.normalize(matchedRow[4]) && before?.sheetName!==matchedRow[4]) continue;
      const checkpoint={...before,sheetName:matchedRow[4]};
      if (row[6]===product.cost) checkpoint.lastCost=product.cost;
      if (identity?.shop && core.normalize(row[10])===core.normalize(identity.shop)) checkpoint.lastShop=row[10];
      if (row[5]===product.sale?.price && product.sale) checkpoint.lastPrice=row[5];
      history.set(id,checkpoint);
      const changes=identity?.changes.slice() || [];
      if (result.cost!==undefined) changes.push({column:6,value:result.cost});
      const outbound=core.sheetSalePlan(product,matchedRow,formula,before);
      if (outbound.held.length) issues.push(product.name+'／'+outbound.held.join(' '));
      changes.push(...outbound.changes);
      if (changes.length) writes.push({
        id,changes,productId:product.id,sheetId:range.sheetId,rowIndex:range.startIndex,
        checks:[...new Set([4,layout.idColumn,...(outbound.changes.length ? [1,2,5,7,8] : []),...changes.map(change=>change.column)])]
          .filter(column=>column!==null).map(column=>[column,formula[column]??''])
      });
      if (result.sale) sales.push({id,before:product,sale:result.sale});
    }
    let written=0, exportedSales=0;
    for (let start=0;start<writes.length;start+=100) {
      const batch=writes.slice(start,start+100);
      const [checks, liveLinks] = await Promise.all([
        api.lookup(batch.map(row=>row.id),'FORMULA'), api.linkRows()
      ]);
      const currentLinks = new Map(liveLinks.map(link=>[link.metadataId,link]));
      const safe=batch.filter(row=>{
        const current=checks.get(row.id), link=currentLinks.get(row.id);
        const location=link?.location?.dimensionRange;
        return current && link?.metadataValue===row.productId && location?.sheetId===row.sheetId &&
          location.startIndex===row.rowIndex && location.endIndex===row.rowIndex+1 &&
          row.checks.every(([column,value])=>(current[column]??'')===value);
      });
      if (safe.length!==batch.length) issues.push('同期中に変わったシート行があります。次回の同期で再確認します。');
      if (!safe.length) continue;
      const result=await api.writeCells(safe);
      if (result.totalUpdatedCells!==safe.reduce((sum,row)=>sum+row.changes.length,0)) {
        issues.push('反映したセル数が一致しません。シートを確認してください。');
        continue;
      }
      for (const row of safe) for (const change of row.changes) {
        if (change.column===6) { history.get(row.id).lastCost=change.value; written++; }
        if (change.column===5) { history.get(row.id).lastPrice=change.value; exportedSales++; }
        if (change.column===10) history.get(row.id).lastShop=change.value;
      }
    }
    const applied=await core.applySales(sales);
    for (const [index, update] of sales.entries()) {
      if (applied[index]) history.get(update.id).lastPrice=update.sale.price;
      else issues.push(update.before.name+'／同期中に販売記録が変わりました。');
    }
    const at=new Date().toISOString();
    localStorage.setItem(checkpointKey(),JSON.stringify({at,rows:[...history]}));
    report('last',new Date(at).toLocaleString('ja-JP')+'　仕入 '+written+'件 ／ 販売（シートへ） '+exportedSales+'件 ／ 販売（アプリへ） '+applied.filter(Boolean).length+'件 ／ 新規紐付け '+checked.checks.length+'件 ／ 要確認 '+issues.length+'件');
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
  $('sync').onclick=()=>run('last',sync);
})();
