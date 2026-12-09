'use strict';
const $=id=>document.getElementById(id), yen=n=>n==null?'未入力':Number(n).toLocaleString('ja-JP')+'円';
const specs=[['name','商品名','text',null,true],['maker','メーカー','text'],['model','型番','text'],['category','カテゴリ','text'],['date','仕入日','date',null,true],['method','仕入方法','select',['店舗','電脳']],['storeId','登録店舗','select',[]],['source','仕入先（自由入力）','text'],['cost','仕入値（円）','number',null,true],['price','販売予定価格（円）','number'],['platform','販売予定先','select',['未定','メルカリ','ヤフオク','ラクマ','Amazon','その他']],['feeMode','手数料計算','select',['自動','手動']],['fee','予定手数料（円）','number'],['shipping','予定送料（円）','number'],['payment','支払い方法','select',['未設定','現金','クレジットカード','電子決済','その他']],['condition','商品状態','select',['未設定','新品','未使用','中古','ジャンク']],['status','在庫状況','select',['未出品','出品中']],['listedDate','出品日','date'],['memo','メモ','textarea']];
let editorReturn;
let db, products=[], editing=null, linkedDraft=null, photo=null, photo2=null, busy=false, photoPending=false;
function el(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function stores(){for(const k of ['stores','sedori_stores_v2','sedori_stores_v1','sedori_stores_v3','sedori_stores']){try{const a=JSON.parse(localStorage.getItem(k));if(Array.isArray(a))return a;}catch{}}return [];}
const storeList=stores();
for(const [key,label,type,options,required] of specs){const l=el('label',label), f=el(type==='select'?'select':type==='textarea'?'textarea':'input');f.id='f_'+key;if(type==='select'){const opts=key==='storeId'?[['','選択しない'],...storeList.map(s=>[String(s.id),String(s.name)])]:options.map(x=>[x,x]);for(const [v,t] of opts){const o=el('option',t);o.value=v;f.append(o);}}else if(type!=='textarea'){f.type=type;if(type==='number'){f.min='0';f.max='999999999';f.step='1';f.inputMode='numeric';}}f.required=!!required;if(['name','memo','source'].includes(key))l.className='invwide';l.append(f);$('fields').append(l);}
const visitLabel=el('label','訪問記録（任意）'),visitSelect=el('select'),visitNote=el('small','商品登録は店舗の「個数＋」を加算しません。既存の店舗実績とは別集計です。');visitLabel.className='invwide';visitLabel.append(visitSelect,visitNote);$('f_storeId').parentElement.after(visitLabel);
function readLocal(k,fallback){try{return JSON.parse(localStorage.getItem(k))??fallback;}catch{return fallback;}}
function visitOptions(preferred,auto){const sid=$('f_storeId').value,date=$('f_date').value,active=readLocal('active_store_dwell_v1',null),history=readLocal('store_dwell_history_v1',[]),now=Date.now();const day=t=>Number.isFinite(Date.parse(t))?new Date(Date.parse(t)+32400000).toISOString().slice(0,10):'';const valid=x=>x&&x.id&&String(x.storeId)===sid&&day(x.enteredAt)<=date&&date<=day(x.exitedAt||new Date().toISOString())&&Number.isFinite(Date.parse(x.enteredAt));const rows=$('f_method').value==='店舗'&&sid?[...(valid(active)?[active]:[]),...(Array.isArray(history)?history.filter(valid):[])]:[];visitSelect.replaceChildren();const empty=el('option','紐付けなし');empty.value='';visitSelect.append(empty);for(const x of rows){const o=el('option',new Date(x.enteredAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+(x.exitedAt?' 退店済':' 入店中'));o.value=String(x.id);visitSelect.append(o);}const match=rows.find(x=>String(x.id)===preferred);if(match)visitSelect.value=preferred;else if(auto){const x=rows.find(x=>!x.exitedAt&&Date.parse(x.enteredAt)<=now)||rows.filter(x=>x.exitedAt&&now-Date.parse(x.exitedAt)>=0&&now-Date.parse(x.exitedAt)<=900000).sort((a,b)=>Date.parse(b.exitedAt)-Date.parse(a.exitedAt))[0];if(x)visitSelect.value=String(x.id);}}
for(const k of ['storeId','date','method'])$('f_'+k).addEventListener('change',()=>visitOptions('',true));
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('sedori_products_v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('products',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function transaction(mode,fn){return new Promise((resolve,reject)=>{const t=db.transaction('products',mode),r=fn(t.objectStore('products'));t.oncomplete=()=>resolve(r.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);});}
const defaultFee=price=>price==null?null:Math.floor(price/10);
const profit=p=>p.cost==null||p.price==null?null:p.price-p.cost-(p.fee??defaultFee(p.price))-(p.shipping??0);
function read(){const p={};for(const [k,,type] of specs){const v=$('f_'+k).value;p[k]=type==='number'?(v===''?null:Number(v)):v.trim();}return p;}
function estimate(){const p=read(),v=profit(p);$('estimate').textContent=v===null?'見込み利益：仕入値と販売予定価格を入力すると計算':`見込み利益：${yen(v)} ／ 利益率：${p.price>0?(v/p.price*100).toFixed(1)+'%':'—'}`;}
const todayJST=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
function age(p){const t=Date.parse(p.date+'T00:00:00Z');return Number.isFinite(t)?Math.max(0,Math.floor((Date.parse(todayJST()+'T00:00:00Z')-t)/86400000)):null;}
const margin=p=>profit(p)!==null&&p.price>0?profit(p)/p.price*100:null;
function optionsFor(id,key){const f=$(id),old=f.value;f.replaceChildren();const all=el('option','すべて');all.value='';f.append(all);for(const v of [...new Set(products.map(p=>p[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja'))){const o=el('option',v);o.value=v;f.append(o);}f.value=Array.from(f.options).some(o=>o.value===old)?old:'';}
const productList = window.createProductList($('items'), $('moreProducts'), render);
function resetProductList() { productList.reset(); render(); }
const inventoryReview = window.sedoriInventoryReview;
$('reviewMonth').value = inventoryReview.cutoff();
$('applyReviewMonth').onclick = () => {
  try {
    inventoryReview.setCutoff($('reviewMonth').value);
    $('filter').value = 'in-stock';
    resetProductList();
  } catch (error) {
    notice(error.message || '設定を保存できませんでした。');
  }
};

function render(){renderPurchaseLinks();
const reviewMonth = inventoryReview.cutoff();
const reviewIds = new Set(products.filter(product => inventoryReview.needsReview(product, reviewMonth)).map(product => product.id));
$('reviewStatus').textContent = reviewMonth ? `要確認 ${reviewIds.size}件` : '対象月は未設定です。';
const active=products.filter(p=>p.status!=='販売済'&&!inventoryReview.isExcluded(p)&&!reviewIds.has(p.id)), sum=k=>active.reduce((a,p)=>a+(p[k]??0),0), known=active.filter(p=>profit(p)!==null);$('stats').replaceChildren();for(const [k,v] of [['在庫商品数',active.length+'点'],['在庫仕入総額',yen(sum('cost'))],['販売予定総額',yen(sum('price'))],['見込み利益（計算済）',yen(known.reduce((a,p)=>a+profit(p),0))+' / '+known.length+'点'],['未出品 / 出品中',active.filter(p=>p.status==='未出品').length+' / '+active.filter(p=>p.status==='出品中').length+'点'],['長期在庫（30日以上）',active.filter(p=>age(p)>=30).length+'点']]){const d=el('div');d.append(el('small',k),el('h3',v));$('stats').append(d);}
optionsFor('categoryFilter','category');optionsFor('platformFilter','platform');const q=$('search').value.trim().toLowerCase(), filter=$('filter').value, cat=$('categoryFilter').value, platform=$('platformFilter').value, method=$('methodFilter').value, minAge=Number($('ageFilter').value), compact=$('layout').value==='compact';const matchesStatus = p => {
  if (inventoryReview.isExcluded(p)) return filter === 'excluded';
  if (reviewIds.has(p.id)) return filter === 'needs-review' || !filter;
  if (filter === 'in-stock') return p.status !== '販売済';
  return !filter || p.status === filter;
};
const list=products.filter(p=>matchesStatus(p)&&(!cat||p.category===cat)&&(!platform||p.platform===platform)&&(!method||p.method===method)&&(!minAge||(p.status!=='販売済'&&age(p)>=minAge))&&[p.name,p.maker,p.model,p.category,p.storeName,p.source].join(' ').toLowerCase().includes(q));const sort=$('sort').value;list.sort((a,b)=>{if(sort==='old')return (age(b)??-1)-(age(a)??-1);if(sort==='profit'||sort==='margin'){const fn=sort==='profit'?profit:margin;const x=fn(a),y=fn(b);return x===null?(y===null?0:1):y===null?-1:y-x;}return String(b.date||'').localeCompare(String(a.date||''));});$('count').textContent=`${list.length} / ${products.length}点 表示`;const visible = productList.rows(list);$('items').replaceChildren();if(!list.length)$('items').append(el('p','該当する商品はありません。'));for(const p of visible){const row=el('article');row.className='invitem'+(compact?' compact':'');row.dataset.productId=p.id;if(p.photo||p.photo2){const pics=el('div');pics.style.cssText='flex:0 0 auto;display:flex;flex-direction:column;gap:4px';for(const src of [p.photo,p.photo2].filter(Boolean)){const img=el('img');img.src=src;img.alt='商品写真';img.loading='lazy';pics.append(img);}row.append(pics);}const d=el('div');d.append(el('strong',p.name));const tags=el('div'),status=el('span',p.status);status.className='invtag'+(p.status==='出品中'?' listed':'');tags.append(status);if(inventoryReview.isExcluded(p)){status.textContent='在庫から除外済み';}else if(reviewIds.has(p.id)){status.textContent='要確認';}const days=age(p);if(p.status!=='販売済'&&days!==null){const t=el('span',`在庫 ${days}日`);t.className='invtag'+(days>=90?' veryold':days>=30?' old':'');tags.append(t);}d.append(tags);
const metrics=el('div');metrics.className='invCardMetrics';
const expectedProfit=profit(p);
for(const [label,value,tone] of [
  ['仕入値',yen(p.cost)],
  ['販売予定',p.price==null?'未設定':yen(p.price)],
  ['見込み利益',expectedProfit===null?'未計算':yen(expectedProfit),
    expectedProfit===null?'':expectedProfit<0?'invnegative':'invpositive']
]){
  const metric=el('div'), amount=el('strong',value);
  if(tone)amount.className=tone;
  metric.append(el('small',label),amount);metrics.append(metric);
}
d.append(metrics);if(!compact){d.append(el('p',`${p.date ? p.date.replaceAll("-","/") : "仕入日未入力"} ｜ ${p.category||'未分類'}`));const m=margin(p);if(m!==null)d.append(el('p','見込み利益率 '+m.toFixed(1)+'%'));const source=el('p',`仕入先：${[p.storeName,p.source].filter(Boolean).join(' / ')||'未設定'}`);source.className='invsmall';d.append(source);if(p.visitId)d.append(el('small','訪問記録に紐付け済み'));d.append(el('p',[p.maker,p.model].filter(Boolean).join(' ')||'メーカー・型番未設定'),el('p',`販売予定先：${p.platform||'未定'} ｜ 出品日：${p.listedDate||'未設定'}`),el('p',`予定手数料：${p.fee==null?'未設定':yen(p.fee)} ／ 送料：${p.shipping==null?'未設定':yen(p.shipping)}`),el('p',`支払い：${p.payment||'未設定'} ｜ 状態：${p.condition||'未設定'}`));if(p.memo)d.append(el('p',p.memo));}if(p.status==='販売済'){const sale=el('button','販売詳細');sale.className='invActionSale';sale.onclick=()=>location.href='./sales.html?id='+encodeURIComponent(p.id);d.append(sale);if(p.sellerbookImport&&p.sale)d.append(purchaseDateEditor(p));row.append(d);$('items').append(row);continue;}const quick=el('button',p.status==='出品中'?'未出品に戻す':'出品済にする');if(p.status!=='出品中')quick.className='invActionListed';quick.onclick=async()=>{if(busy)return;busy=true;try{await transaction('readwrite',s=>s.put({...p,status:p.status==='出品中'?'未出品':'出品中',listedDate:p.status==='出品中'?'':p.listedDate||todayJST()}));await refresh();}catch{notice('更新に失敗しました。');}finally{busy=false;}};const sale=el('button','販売登録');sale.className='invActionSale';sale.onclick=()=>openInventorySale(p,sale);const b=el('button','編集');b.dataset.editProduct='';b.onclick=()=>edit(p,row);const del=el('button','削除');del.onclick=async()=>{if(busy||!confirm(p.status==='出品中' ? 'この商品を削除しますか？ 連携済みの管理表の商品行は次回の同期で削除されます。' : 'この商品を削除しますか？'))return;busy=true;try{window.sedoriListingRemovals.stage(p);await transaction('readwrite',s=>s.delete(p.id));await refresh();}catch(e){notice('削除または再読込に失敗しました。');}finally{busy=false;}};del.className='invActionDelete';
const more = el('button','その他');
more.type = 'button';
more.className = 'invCardMore';
more.setAttribute('aria-expanded','false');
const menu = el('div');
menu.className = 'invCardMenu';
menu.id = 'inventory-more-' + encodeURIComponent(p.id);
menu.hidden = true;
more.setAttribute('aria-controls', menu.id);
more.onclick = () => {
  menu.hidden = !menu.hidden;
  more.setAttribute('aria-expanded', String(!menu.hidden));
};
const exclude = el('button','在庫から外す（販売日不明）');
exclude.type = 'button';
exclude.onclick = () => {
  if (confirm(`「${p.name}」を在庫一覧と在庫集計から外しますか？`)) {
    setInventoryExclusion(p.id, true);
  }
};
menu.append(exclude,del);
const actions=el('div');actions.className='invCardActions';
if (inventoryReview.isExcluded(p)) {
  const restore = el('button','除外を解除');
  restore.type = 'button';
  restore.onclick = () => setInventoryExclusion(p.id, false);
  actions.append(restore,sale,b);
} else if (reviewIds.has(p.id)) {
  const confirmStock = el('button','在庫ありと確認');
  confirmStock.className = 'invActionListed';
  confirmStock.onclick = () => confirmInventoryProduct(p.id);
  actions.append(confirmStock,sale,b,more,menu);
} else {
  actions.append(quick,sale,b,more,menu);
}
row.append(d,actions);$('items').append(row);}}
try{const saved=localStorage.getItem('sedori_inventory_layout_v1');if(['compact','detail'].includes(saved))$('layout').value=saved;}catch{}
for(const id of ['sort','categoryFilter','platformFilter','methodFilter','ageFilter'])$(id).onchange=resetProductList;
$('layout').onchange=()=>{try{localStorage.setItem('sedori_inventory_layout_v1',$('layout').value);}catch{}resetProductList();};
$('f_status').onchange=()=>{if($('f_status').value==='出品中'&&!$('f_listedDate').value)$('f_listedDate').value=todayJST();};
function purchaseDateEditor(product) {
  const details = el('details');
  const summary = el('summary', product.date ? '仕入日を編集' : '仕入日を入力');
  const label = el('label', '仕入日');
  const input = el('input');
  input.type = 'date';
  input.value = product.date;
  input.max = product.sale.date;
  input.required = true;
  label.append(input);
  const save = el('button', '仕入日を保存');
  save.type = 'button';
  const feedback = el('p');
  feedback.setAttribute('role', 'status');
  const clear = el('button', '仕入日を未入力に戻す');
  clear.type = 'button';
  details.append(summary, label, save);
  if (product.date) details.append(clear);
  details.append(feedback);

  async function saveDate(date) {
    if (busy || !db) return;
    busy = true;
    save.disabled = clear.disabled = true;
    try {
      let saved = false;
      await transaction('readwrite', store => {
        const request = store.get(product.id);
        request.onsuccess = () => {
          const current = request.result;
          if (!current?.sale || !current.sellerbookImport || current.date !== product.date ||
              (date && date > current.sale.date)) return;
          const record = { ...current, date, updatedAt: new Date().toISOString() };
          if (!date) {
            record.sellerbookImport = { ...current.sellerbookImport, purchaseDateMissing: true };
            record.visitId = '';
          }
          store.put(record);
          saved = true;
        };
        return request;
      });
      if (!saved) {
        feedback.textContent = '商品情報が変更されました。画面を開き直して確認してください。';
        return;
      }
      await refresh();
      notice(date ? '仕入日を保存しました。' : '仕入日を未入力に戻しました。');
    } catch {
      feedback.textContent = '仕入日の保存または再読み込みに失敗しました。';
    } finally {
      busy = false;
      save.disabled = clear.disabled = false;
    }
  }
  save.onclick = () => { if (input.reportValidity()) return saveDate(input.value); };
  clear.onclick = () => saveDate('');
  return details;
}

function notice(t){$('notice').textContent=t;}
async function refresh(){products=await transaction('readonly',s=>s.getAll());render();}
function confirmInventoryProduct(id) {
  return updateInventoryProduct(id, product =>
    inventoryReview.needsReview(product, inventoryReview.cutoff()) ? {...product, inventoryConfirmed:true} : null,
    '確認した商品を在庫一覧に表示しました。');
}
function setInventoryExclusion(id, excluded) {
  return updateInventoryProduct(id, product => {
    if (product.sale || product.status === '販売済') return null;
    return {...product, inventoryExcluded:excluded};
  }, excluded ? '在庫一覧と在庫集計から外しました。' : '在庫からの除外を解除しました。');
}
function captureInventoryPosition(id) {
  const cards = Array.from($('items').children);
  const index = cards.findIndex(card => card.dataset.productId === id);
  const card = cards[index];
  const previous = cards[index - 1];
  return {
    id,
    next: card ? cards[index + 1]?.dataset.productId : null,
    previous: previous?.dataset.productId,
    cardTop: card?.getBoundingClientRect().top,
    previousTop: previous?.getBoundingClientRect().top,
    scrollY: window.scrollY
  };
}

function restoreInventoryPosition(position) {
  const rows = new Map(Array.from($('items').children).map(row => [row.dataset.productId, row]));
  const same = rows.get(position.id);
  const next = rows.get(position.next);
  const previous = rows.get(position.previous);
  const anchor = same || next || previous;
  const offset = same ? position.cardTop : next ? Math.max(0, position.cardTop) : position.previousTop;
  const top = anchor && Number.isFinite(offset) ? window.scrollY + anchor.getBoundingClientRect().top - offset : position.scrollY;
  window.scrollTo({top, behavior:'instant'});
  return anchor;
}

const inventorySaleDialog = $('inventorySaleDialog');
const inventorySaleFrame = $('inventorySaleFrame');
let inventorySaleSession = null;

function openInventorySale(product, trigger) {
  if (busy || photoPending || inventorySaleDialog.open) return;
  const position = captureInventoryPosition(product.id);
  inventorySaleSession = {position, trigger, ready:false, saved:false};
  const url = new URL('./sales.html', location.href);
  url.search = new URLSearchParams({id:product.id, embedded:'inventory', v:'inline-sale'});
  inventorySaleFrame.src = url.href;
  inventorySaleDialog.showModal();
}

function requestInventorySaleClose() {
  if (!inventorySaleSession?.ready) inventorySaleDialog.close();
  else inventorySaleFrame.contentWindow.postMessage({type:'sedori-inventory-sale-close'}, location.origin);
}

$('inventorySaleClose').onclick = requestInventorySaleClose;
inventorySaleDialog.addEventListener('cancel', event => {
  event.preventDefault();
  requestInventorySaleClose();
});
window.addEventListener('message', event => {
  if (!inventorySaleDialog.open || !inventorySaleSession ||
      event.origin !== location.origin || event.source !== inventorySaleFrame.contentWindow) return;
  if (event.data?.type === 'sedori-inventory-sale-ready') inventorySaleSession.ready = true;
  if (event.data?.type === 'sedori-inventory-sale-result') {
    inventorySaleSession.saved = event.data.saved === true;
    inventorySaleDialog.close();
  }
});
inventorySaleDialog.addEventListener('close', async () => {
  const session = inventorySaleSession;
  inventorySaleSession = null;
  inventorySaleFrame.src = 'about:blank';
  if (!session) return;
  if (!session.saved) {
    session.trigger.focus({preventScroll:true});
    window.scrollTo({top:session.position.scrollY,behavior:'instant'});
    return;
  }
  busy = true;
  try {
    notice('販売を登録しました。');
    await refresh();
    const anchor = restoreInventoryPosition(session.position);
    anchor?.querySelector('[data-edit-product]')?.focus({preventScroll:true});
  } catch {
    notice('販売は登録済みです。一覧を再読み込みしてください。');
  } finally {
    busy = false;
  }
});

async function updateInventoryProduct(id, change, message) {
  if (busy || !db) return;
  busy = true;
  try {
    const updated = await new Promise((resolve, reject) => {
      const tx = db.transaction('products','readwrite');
      const store = tx.objectStore('products');
      const read = store.get(id);
      let next;
      read.onsuccess = () => {
        if (read.result) next = change(read.result);
        if (next) store.put(next);
      };
      tx.oncomplete = () => resolve(Boolean(next));
      tx.onabort = () => reject(tx.error);
    });
    const position = captureInventoryPosition(id);
    notice(updated ? message : '商品の状態が変わりました。一覧を確認してください。');
    await refresh();
    restoreInventoryPosition(position);
  } catch {
    notice('在庫の表示設定を保存できませんでした。');
  } finally {
    busy = false;
  }
}
function preview(){ $('photoCount').textContent=`${Number(!!photo)+Number(!!photo2)} / 2枚`;$('photoSlot1').hidden=!photo;$('photoSlot2').hidden=!photo2;$('photo').disabled=photoPending||!!(photo&&photo2); $('preview').hidden=!photo;if(photo)$('preview').src=photo;else $('preview').removeAttribute('src');$('preview2').hidden=!photo2;if(photo2)$('preview2').src=photo2;else $('preview2').removeAttribute('src');}
function closeInventoryEditor() {
  const position=editorReturn;
  editorReturn=null;
  $('editor').hidden=true;
  if (!position) return;
  const card=Array.from($('items').children).find(item=>item.dataset.productId===position.id);
  card?.querySelector('[data-edit-product]')?.focus({preventScroll:true});
  const top=card ? window.scrollY+card.getBoundingClientRect().top-position.top : position.scrollY;
  window.scrollTo({top,behavior:'instant'});
}

function edit(p,card){if(busy||photoPending)return;
editorReturn=card ? {id:p.id,top:card.getBoundingClientRect().top,scrollY:window.scrollY} : null;
linkedDraft=null;cancelDraft.hidden=true;editing=p;for(const key of ['date','cost']) $('f_'+key).required=!p?.sheetSaleSource;photo=p?.photo||null;photo2=p?.photo2||null;$('form').reset();window.renderProductEditIds($('editorProductIds'),p);for(const [k] of specs){if(p&&p[k]!=null){const f=$('f_'+k);if(k==='storeId'&&p[k]&&!Array.from(f.options).some(o=>o.value===p[k])){const o=el('option',p.storeName||'過去の店舗');o.value=p[k];f.append(o);}f.value=p[k];}}if(!p){$('f_date').value=new Date(Date.now()+9*3600000).toISOString().slice(0,10);}$('f_shipping').value=p?.shipping??0;$('f_feeMode').value=p?.fee!=null&&(p.feeMode==='手動'||p.fee!==defaultFee(p.price))?'手動':'自動';if(!p){const active=readLocal('active_store_dwell_v1',null);const sid=new URLSearchParams(location.search).get('storeId')||String(active?.storeId||'');if(storeList.some(s=>String(s.id)===sid))$('f_storeId').value=sid;}visitOptions(p?.visitId||'',!p);syncFee();$('editor').hidden=false;preview();estimate();$('editor').scrollIntoView({block:'start'});}
$('add').onclick=()=>edit(null);$('cancel').onclick=()=>{if(!busy&&!photoPending)closeInventoryEditor();};$('removePhoto').onclick=()=>{if(photoPending||busy)return;photo=null;$('photo').value='';preview();};$('removePhoto2').onclick=()=>{if(photoPending||busy)return;photo2=null;$('photo').value='';preview();};$('search').oninput=resetProductList;$('filter').onchange=resetProductList;$('form').oninput=estimate;
function syncFee(){
  const p=read();
  if(p.feeMode==='自動'||p.fee===null) $('f_fee').value=defaultFee(p.price)??'';
  if(p.shipping===null) $('f_shipping').value=0;
  estimate();
}
$('f_fee').oninput=()=>{$('f_feeMode').value='手動';estimate();};
$('f_feeMode').onchange=syncFee;
$('f_price').oninput=syncFee;
$('photo').onchange=async()=>{const files=Array.from($('photo').files);$('photo').value='';if(!files.length||photoPending||busy)return;const free=2-Number(!!photo)-Number(!!photo2);if(files.length>free){alert(`写真は最大2枚です。あと${free}枚まで追加できます。`);return;}photoPending=true;preview();try{const images=[];for(const file of files)images.push(await window.compressProductPhoto(file));for(const data of images){if(!photo)photo=data;else if(!photo2)photo2=data;}}catch{alert('写真を読み込めませんでした。JPEGまたはPNGをお試しください。');}finally{photoPending=false;preview();}};
$('form').onsubmit=async e=>{e.preventDefault();if(busy||photoPending||!db)return;syncFee();const p=read();if(!p.name||(p.cost===null&&!editing?.sheetSaleSource))return alert('商品名と仕入値を入力してください。');busy=true;try{const id=editing?.id||linkedDraft?.id||crypto.randomUUID();const record={...editing,...p,id,photo,photo2,purchaseId:linkedDraft?.purchaseId||editing?.purchaseId||'',visitId:p.method==='店舗'?visitSelect.value:'',storeName:storeList.find(s=>String(s.id)===p.storeId)?.name|| (editing?.storeId===p.storeId?editing.storeName:'')||'',updatedAt:new Date().toISOString()};await transaction('readwrite',s=>linkedDraft?s.add(record):s.put(record));linkedDraft=null;await refresh();closeInventoryEditor();notice('商品を保存しました。');}catch{alert('保存または再読込に失敗しました。商品一覧を確認してください。');}finally{busy=false;}};
// 単品の店舗仕入れ記録から在庫へ引き継ぐ。店舗ログは変更しない。
const purchaseLinks=el('details');purchaseLinks.className='invwide';purchaseLinks.style.cssText='margin:12px 0;padding:12px;border:1px solid #ccd5e5;border-radius:12px';
const purchaseSummary=el('summary','店舗仕入れから商品登録');const purchaseBody=el('div');purchaseLinks.append(purchaseSummary,purchaseBody);$('items').before(purchaseLinks);
function pendingPurchaseLinks(){return window.sedoriPendingPurchaseLinks(products);}
function openPurchasePhotos() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sedori_purchase_photos_v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos', {keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function purchasePhotos(mode, operation) {
  const database = await openPurchasePhotos();
  try {
    return await new Promise((resolve, reject) => {
      const tx = database.transaction('photos', mode);
      const result = operation(tx.objectStore('photos'));
      tx.oncomplete = () => resolve(result?.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
}
async function readPurchasePhotos(id) {
  const record = await purchasePhotos('readonly', store => store.get(id));
  return record?.images || [];
}
async function cancelPendingPurchase(id) {
  if (busy || photoPending || !db) return;
  busy = true;
  try {
    const currentProducts = await transaction('readonly', store => store.getAll());
    const cancellation = window.preparePurchaseCancellation(id, currentProducts);
    if (!confirm(`${cancellation.date} ｜ ${cancellation.storeName}\n仕入れ${cancellation.qty}点・利益${yen(cancellation.profit)}の記録を取り消します。\n店舗の仕入れ実績と登録待ちから消えます。この操作は元に戻せません。`)) return;
    cancellation.save();
    if (linkedDraft && cancellation.ids.includes(linkedDraft.purchaseId)) {
      linkedDraft = null;
      closeInventoryEditor();
    }
    renderPurchaseLinks();
    try {
      await purchasePhotos('readwrite', store => {
        for (const photoId of cancellation.ids) store.delete(photoId);
      });
      notice('仕入れ記録を取り消しました。');
    } catch {
      notice('仕入れ記録は取り消しました。保存済み写真の削除に失敗しました。');
    }
  } catch (error) {
    alert(error.message || '仕入れ記録を取り消せませんでした。');
  } finally {
    busy = false;
  }
}
const cancelDraft = el('button', '仕入れ記録を取り消す');
cancelDraft.type = 'button';
cancelDraft.className = 'invActionDelete';
cancelDraft.hidden = true;
cancelDraft.onclick = () => {
  if (linkedDraft) cancelPendingPurchase(linkedDraft.purchaseId);
};
$('cancel').after(cancelDraft);
function renderPurchaseLinks(){const rows=pendingPurchaseLinks();purchaseSummary.textContent=`店舗仕入れから商品登録（${rows.length}件）`;purchaseBody.replaceChildren(el('p','単品・まとめ仕入れの商品を1点ずつ引き継ぎます。店舗実績は再加算しません。旧形式の複数点記録は対象外です。'));for(const l of rows){const e=l.purchaseEstimate,store=storeList.find(s=>String(s.id)===String(l.storeId));const b=el('button');b.type='button';b.style.cssText='display:block;width:100%;max-width:100%;min-width:0;box-sizing:border-box;margin:8px 0;white-space:normal;overflow-wrap:anywhere;text-align:left;height:auto';const top=el('span',`${l.date} ｜ ${Object.keys(e.categoryMap||{})[0]||'未分類'}・1点`);top.style.cssText='display:block;font-size:.85em;font-weight:normal';const name=el('span',store?.name||'過去の店舗');name.style.display='block';const bottom=el('span',`${yen(e.cost)}${e.photoCount?` ｜ 写真${e.photoCount}枚`:""} → 商品登録`);bottom.style.display='block';b.append(top,name,bottom);b.onclick=async()=>{if(busy||photoPending)return;let images=[]; {busy=true;try{images=await readPurchasePhotos(e.purchaseId);if(e.photoCount && images.length!==Number(e.photoCount))throw Error('missing');}catch{alert('仕入れ写真を読み込めませんでした。');return;}finally{busy=false;}}edit(null);photo=images[0]||null;photo2=images[1]||null;preview();linkedDraft={id:'purchase:'+e.purchaseId,purchaseId:e.purchaseId};cancelDraft.hidden=false;$('f_date').value=l.date;$('f_method').value='店舗';if(store)$('f_storeId').value=String(store.id);else {$('f_storeId').value='';$('f_source').value='過去の店舗 '+String(l.storeId);}$('f_category').value=Object.keys(e.categoryMap||{})[0]||'';$('f_name').value=e.name||'';$('f_cost').value=e.cost??'';$('f_price').value=e.price??'';$('f_feeMode').value=e.fee==null?'自動':'手動';$('f_fee').value=e.fee??'';$('f_shipping').value=e.shipping??0;if(e.productDraft){for(const key of ['maker','model','platform','condition','payment','status','listedDate','memo','feeMode'])if(e.productDraft[key]!=null)$('f_'+key).value=e.productDraft[key];}visitOptions(e.visitId||'',false);syncFee();};const remove = el('button', '仕入れ記録を取り消す');remove.type = 'button';remove.className = 'invActionDelete';remove.onclick = () => cancelPendingPurchase(e.purchaseId);purchaseBody.append(b, remove);readPurchasePhotos(e.purchaseId).then(images=>{if(images.length)bottom.textContent=`${yen(e.cost)} ｜ 写真${images.length}枚 → 商品登録`;else if(e.photoCount)bottom.textContent=`${yen(e.cost)} ｜ 写真読み込み不可 → 商品登録`;}).catch(()=>{bottom.textContent=`${yen(e.cost)} ｜ 写真確認不可 → 商品登録`;});}}
$('add').disabled=true;openDB().then(async d=>{db=d;await refresh();$('add').disabled=false;if(new URLSearchParams(location.search).get('pending')==='1'){purchaseLinks.open=true;requestAnimationFrame(()=>purchaseLinks.scrollIntoView({block:'start'}));history.replaceState(null,'',location.pathname);}else if(new URLSearchParams(location.search).has('storeId')){edit(null);history.replaceState(null,'',location.pathname);}window.startSedoriSaleImport(refresh, () => Boolean(db) && !busy && !inventorySaleDialog.open && $('editor').hidden);}).catch(()=>notice('商品データを開けません。ブラウザの保存設定を確認してください。'));

