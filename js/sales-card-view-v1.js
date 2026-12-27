'use strict';
const $=id=>document.getElementById(id), today=()=>new Date(Date.now()+32400000).toISOString().slice(0,10), yen=n=>n==null?'未入力':Number(n).toLocaleString('ja-JP')+'円';
const el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e;};
const saleParams = new URLSearchParams(location.search);
const embeddedSale = window.parent !== window && saleParams.get('embedded') === 'inventory';
if (embeddedSale) document.body.classList.add('saleEmbedded');

function embeddedSaleMessage(type, saved = false) {
  window.parent.postMessage({type,saved}, location.origin);
}
function reportSale(message) {
  const notice = $(embeddedSale ? 'embeddedSaleNotice' : 'notice');
  notice.hidden = !message;
  notice.textContent = message;
}
const specs=[['date','販売日','date'],['platform','販売先',['メルカリ','ヤフオク','ラクマ','Amazon','その他']],['price','販売価格（円）','number'],['feeMode','手数料計算',['自動','手動']],['fee','手数料（円）','number'],['shipping','送料（円）','number'],['packing','梱包費（円）','number'],['status','取引状況',['発送待ち','発送済み','取引完了']]];
let db,products=[],editing=null,busy=false,photoPending=false,editorReturn;
let photoDraft=[];

function showPhotoDraft() {
  const previews=$('salePhotoPreviews');
  previews.replaceChildren();
  for (const [index,src] of photoDraft.entries()) {
    if (!src) continue;
    const box=el('div'), img=el('img'), remove=el('button','写真'+(index+1)+'を削除');
    img.src=src;
    img.alt='商品写真'+(index+1);
    remove.type='button';
    remove.onclick=()=>{
      if (busy || photoPending) return;
      photoDraft[index]=null;
      showPhotoDraft();
    };
    box.append(img,remove);
    previews.append(box);
  }
  $('salePhotoInput').disabled=photoPending;
}

$('salePhotoInput').onchange=async()=>{
  const input=$('salePhotoInput'), files=Array.from(input.files);
  input.value='';
  if (!files.length || busy || photoPending || editing===null) return;
  const slots=[0,1].filter(i=>!photoDraft[i]);
  if (files.length>slots.length) {
    $('salePhotoNotice').textContent='最大2枚です。差し替える写真を先に削除してください。';
    return;
  }
  photoPending=true;
  showPhotoDraft();
  $('salePhotoNotice').textContent='写真を読み込んでいます。';
  try {
    const images=[];
    for (const file of files) images.push(await window.compressProductPhoto(file));
    for (const [i,src] of images.entries()) photoDraft[slots[i]]=src;
    $('salePhotoNotice').textContent='';
  } catch {
    $('salePhotoNotice').textContent='写真を読み込めませんでした。';
  } finally {
    photoPending=false;
    showPhotoDraft();
  }
};

function closeSalesEditor() {
  const position=editorReturn;
  editorReturn=null;
  $('editor').hidden=true;
  if (!position) return;
  const card=Array.from($('list').children).find(item=>item.dataset.productId===position.id);
  card?.querySelector('[data-edit-sale]')?.focus({preventScroll:true});
  const top=card ? window.scrollY+card.getBoundingClientRect().top-position.top : position.scrollY;
  window.scrollTo({top,behavior:'instant'});
}
for(const [k,label,type] of specs){const l=el('label',label),f=el(Array.isArray(type)?'select':'input');f.id='f_'+k;f.required=!['fee','shipping','packing'].includes(k);if(Array.isArray(type)){for(const v of type)f.append(el('option',v));}else{f.type=type;if(type==='number'){f.min='0';f.max='999999999';f.step='1';f.inputMode='numeric';}}l.append(f);if(k==='packing')l.hidden=true;$('fields').append(l);}
function tx(mode,fn){return new Promise((resolve,reject)=>{const t=db.transaction('products',mode),r=fn(t.objectStore('products'));t.oncomplete=()=>resolve(r.result);t.onabort=t.onerror=()=>reject(t.error);});}
const eligible=p=>['メルカリ','ヤフオク','ラクマ'].includes(p);
const profit=(p,s)=>p.cost==null||s.fee==null ? null : s.price-p.cost-s.fee-(s.shipping??0)-(s.packing??0);
function saleValidation(product, sale, editingId, currentDate=today()){
  if(!product) return '商品を選択してください。';
  if(!editingId&&product.sale) return 'この商品には販売記録があります。';
  if(!sale.date) return '販売日を入力してください。';
  if(sale.date>currentDate) return '販売日は今日以前の日付を入力してください。';
  if(product.date&&sale.date<product.date){
    return '販売日が登録済みの仕入日（'+product.date.replaceAll('-','/')+'）より前です。仕入日と販売日を確認してください。';
  }
  if(!['price','fee','shipping','packing'].every(key=>(key!=='price'&&sale[key]===null)||(Number.isSafeInteger(sale[key])&&sale[key]>=0))){
    return '販売価格・手数料・送料・梱包費の金額を確認してください。';
  }
  return '';
}

function read(){const s={};for(const [k,,type] of specs){const v=$('f_'+k).value;s[k]=type==='number'?(v===''?null:Number(v)):v;}return s;}
function calc(){const p=products.find(p=>String(p.id)===$('product').value);const auto=eligible($('f_platform').value)&&$('f_feeMode').value==='自動';$('f_fee').readOnly=auto;if(auto)$('f_fee').value=$('f_price').value===''?'':Math.floor(Number($('f_price').value)/10);const s=read();$('cost').textContent=p?'仕入値：'+yen(p.cost)+' ／ 仕入日：'+(p.date||'未入力'):'';if(!p||s.price===null||s.fee===null||p.cost==null){$('estimate').textContent='金額を入力すると実利益を計算します。';return;}const v=profit(p,s);$('estimate').textContent=`実利益：${yen(v)} ／ ${s.price&&v!==null?(v/s.price*100).toFixed(1)+'%':'—'}`;}
function fill(p){window.renderProductEditIds($('editorProductIds'),editing===null?null:p);const s=p?.sale||{date:today(),platform:p?.platform==='未定'?'メルカリ':p?.platform||'メルカリ',price:p?.price??'',feeMode:eligible(p?.platform)?'自動':'手動',fee:p?.fee??'',shipping:p?.shipping??'',packing:0,status:'発送待ち'};for(const [k] of specs)$('f_'+k).value=s[k]??'';if(!eligible($('f_platform').value))$('f_feeMode').value='手動';calc();}
function edit(p,card){if(busy||photoPending)return;
editorReturn=card ? {id:p.id,top:card.getBoundingClientRect().top,scrollY:window.scrollY} : null;
editing=p?.sale?p.id:null;
$('salePhotos').hidden=editing===null;
photoDraft=[p?.photo??null,p?.photo2??null];
$('salePhotoNotice').textContent='';
$('salePhotoInput').value='';
showPhotoDraft();$('product').replaceChildren();const candidates=editing!==null||embeddedSale?[p]:products.filter(x=>x.status!=='販売済'&&!x.sale);for(const x of candidates){const o=el('option',x.name+' ／ '+yen(x.cost));o.value=x.id;$('product').append(o);}if(!candidates.length){$('notice').textContent='販売登録できる在庫商品がありません。';return;}$('product').disabled=editing!==null||embeddedSale;if(p)$('product').value=p.id;fill(products.find(x=>String(x.id)===$('product').value));$('editor').hidden=false;$('editor').scrollIntoView({block:'start'});}
$('product').onchange=()=>fill(products.find(x=>String(x.id)===$('product').value));$('form').oninput=calc;$('f_platform').onchange=()=>{$('f_feeMode').value=eligible($('f_platform').value)?'自動':'手動';if(!eligible($('f_platform').value))$('f_fee').value='';calc();};$('f_feeMode').onchange=()=>{if(!eligible($('f_platform').value))$('f_feeMode').value='手動';calc();};
const productList = window.createProductList($('list'), $('moreProducts'), render);
function resetProductList() { productList.reset(); render(); }
const monthlyExpenses=window.sedoriMonthlyExpenses;
const monthlyExpenseInputs=[$('monthlyPacking'),$('monthlyOther'),$('monthlyShipping')];
let expenseFormMonth;

function renderMonthlyExpenses(month, sold, purchaseCost) {
  const notice=$('monthlyExpenseNotice');
  function addMetric(label,value) {
    const card=el('div');
    card.append(el('small',label),el('strong',value));
    $('stats').append(card);
  }
  try {
    const {amounts,total}=monthlyExpenses.summary(month);
    if (expenseFormMonth!==month) {
      for (const [index,input] of monthlyExpenseInputs.entries()) input.value=amounts[index];
      notice.textContent='';
      expenseFormMonth=month;
    }
    $('monthlyExpensePeriod').textContent=month.replace('-','年')+'月';
    $('saveMonthlyExpenses').disabled=!month;
    addMetric('月別経費の合計',yen(total));
    const {net,revenue}=monthlyExpenses.profit(month,sold,purchaseCost);
    addMetric('純利益',yen(net));
    addMetric('純利益率',revenue?(net/revenue*100).toFixed(1)+'%':'—');
  } catch (error) {
    $('saveMonthlyExpenses').disabled=true;
    notice.textContent=error.message;
    addMetric('純利益','算出不可');
  }
}

$('monthlyExpenseForm').onsubmit=event=>{
  event.preventDefault();
  const month=$('month').value;
  if (month!==expenseFormMonth) return;
  try {
    monthlyExpenses.save(month,monthlyExpenseInputs.map(input=>Number(input.value)));
    expenseFormMonth=null;
    render();
    $('monthlyExpenseNotice').textContent='月別経費を保存しました。';
  } catch (error) {
    $('monthlyExpenseNotice').textContent=error.message || '月別経費を保存できませんでした。';
  }
};
window.addEventListener('storage',event=>{
  if (event.key!==monthlyExpenses.key && event.key!==null) return;
  expenseFormMonth=null;
  render();
});

const saleLayoutKey='sedori_sales_layout_v1';
try {
  const savedLayout = localStorage.getItem(saleLayoutKey);
  if (savedLayout === 'compact' || savedLayout === 'detail') $('salesLayout').value = savedLayout;
} catch {}
$('salesLayout').onchange=()=>{
  try {localStorage.setItem(saleLayoutKey,$('salesLayout').value);} catch {}
  resetProductList();
};

const photoViewer = $('salePhotoViewer');
let viewerPhotos = [], viewerIndex = 0, photoTrigger = null, swipeStart = null;

function showViewerPhoto(index) {
  viewerIndex = (index + viewerPhotos.length) % viewerPhotos.length;
  $('saleViewerImage').src = viewerPhotos[viewerIndex];
  $('saleViewerImage').alt = '商品写真 ' + (viewerIndex + 1);
  $('saleViewerCount').textContent = (viewerIndex + 1) + ' / ' + viewerPhotos.length;
}

$('saleViewerPrev').onclick = () => showViewerPhoto(viewerIndex - 1);
$('saleViewerNext').onclick = () => showViewerPhoto(viewerIndex + 1);
$('saleViewerClose').onclick = () => photoViewer.close();
photoViewer.addEventListener('close', () => {
  $('saleViewerImage').removeAttribute('src');
  photoTrigger?.focus({preventScroll:true});
  photoTrigger = null;
  swipeStart = null;
});
photoViewer.addEventListener('keydown', event => {
  if (viewerPhotos.length < 2) return;
  if (event.key === 'ArrowLeft') showViewerPhoto(viewerIndex - 1);
  if (event.key === 'ArrowRight') showViewerPhoto(viewerIndex + 1);
});
$('saleViewerImage').addEventListener('touchstart', event => {
  swipeStart = event.touches.length === 1 ? event.touches[0] : null;
}, {passive:true});
$('saleViewerImage').addEventListener('touchend', event => {
  const end = event.changedTouches[0];
  if (swipeStart && end && viewerPhotos.length > 1) {
    const dx = end.clientX - swipeStart.clientX;
    const dy = end.clientY - swipeStart.clientY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) showViewerPhoto(viewerIndex + (dx < 0 ? 1 : -1));
  }
  swipeStart = null;
}, {passive:true});
$('saleViewerImage').addEventListener('touchcancel', () => { swipeStart = null; });

function saleThumbnail(product) {
  const photos = [product.photo, product.photo2].filter(Boolean);
  if (!photos.length) return null;

  const button = el('button');
  button.type = 'button';
  button.className = 'saleCardPhoto';
  button.setAttribute('aria-label', product.name + 'の写真を拡大（' + photos.length + '枚）');
  const image = el('img');
  image.src = photos[0];
  image.alt = '';
  image.loading = 'lazy';
  button.append(image);
  if (photos.length > 1) button.append(el('span','1 / ' + photos.length));
  button.onclick = () => {
    photoTrigger = button;
    viewerPhotos = photos;
    $('saleViewerNav').hidden = photos.length < 2;
    showViewerPhoto(0);
    photoViewer.showModal();
  };
  return button;
}

function saleDetailFields(fields) {
  const list = el('dl');
  list.className = 'saleDetailFields';
  for (const [label, value] of fields) {
    const group = el('div');
    group.append(el('dt',label),el('dd',value));
    list.append(group);
  }
  return list;
}

function saleCardDetails(product, sale, net) {
  const section = el('div');
  section.className = 'saleCardDetail';
  const days = (Date.parse(sale.date) - Date.parse(product.date)) / 86400000;
  const purchaseFields = [
    ['仕入日', product.date ? product.date.replaceAll('-','/') : '未入力'],
    ['仕入先', product.storeName || product.source || '未入力'],
    ['カテゴリ', product.category || '未入力'],
    ['販売まで', Number.isFinite(days) && days >= 0 ? days+'日' : '—']
  ];
  section.append(el('h3','仕入れ情報'),saleDetailFields(purchaseFields));

  const costFields = [
    ['販売手数料',yen(sale.fee)],['送料',yen(sale.shipping)],['梱包費',yen(sale.packing)]
  ];
  if ([product.price,product.cost,product.fee,product.shipping].every(Number.isFinite)) {
    const expected = product.price - product.cost - product.fee - product.shipping;
    costFields.push(['見込み利益',yen(expected)]);
    if (net !== null) {
      const difference = net - expected;
      costFields.push(['見込みとの差',(difference > 0 ? '+' : '') + yen(difference)]);
    }
  }
  section.append(el('h3','利益の内訳'),saleDetailFields(costFields));
  const missing = [];
  if (product.cost == null) missing.push('仕入値');
  if (sale.fee == null) missing.push('販売手数料');
  if (missing.length) section.append(el('p',missing.join('・')+'が未入力のため、純利益を計算できません。'));
  else if (sale.shipping == null || sale.packing == null) section.append(el('p','未入力の送料・梱包費は、純利益の計算上は0円として扱います。'));

  const listingFields = [];
  for (const platform of ['メルカリ','ヤフオク','ラクマ']) {
    const ids = product.listingIds?.[platform];
    if (Array.isArray(ids) && ids.length) listingFields.push([platform+'ID',ids.join('、')]);
  }
  if (product.memo) listingFields.push(['メモ',product.memo]);
  if (listingFields.length) {
    const extra = el('details');
    extra.className = 'saleDetailExtra';
    extra.append(el('summary','商品情報を開く'),saleDetailFields(listingFields));
    section.append(extra);
  }
  return section;
}

function salesForMonth(rows, month, currentDay=today()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  return rows.filter(p=>{
    const value=p.sale?.date;
    if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        value.slice(0,7)!==month || value>currentDay) return false;
    const instant=Date.parse(value);
    return Number.isFinite(instant) && new Date(instant).toISOString().slice(0,10)===value;
  }).sort((a,b)=>b.sale.date.localeCompare(a.sale.date));
}
function render(){const compact=$('salesLayout').value==='compact';
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test($('month').value)) $('month').value=today().slice(0,7);
const month=$('month').value;
const list=salesForMonth(products,month);
const sum=fn=>list.reduce((a,p)=>a+fn(p,p.sale),0);
const purchase=window.sedoriPurchaseDaily.build(products).month(month);
$('stats').replaceChildren();
for(const [k,v] of [['売上',yen(sum((p,s)=>s.price))],['販売数',list.length+'点'],['月間仕入金額',yen(purchase.amount)],['販売手数料',yen(sum((p,s)=>s.fee??0))],['送料・梱包費',yen(sum((p,s)=>(s.shipping??0)+(s.packing??0)))]]){
 const d=el('div');d.append(el('small',k),el('strong',v));$('stats').append(d);
}
renderMonthlyExpenses(month,list.map(p=>p.sale),purchase.amount);
const visible = productList.rows(list);$('list').replaceChildren();if(!list.length)$('list').append(el('p','販売記録はありません。'));for(const p of visible){const s=p.sale,v=profit(p,s),r=el('article'),d=el('div');r.dataset.productId=p.id;
if (compact) r.classList.add('saleCardCompact');
d.className='saleCardHeader';
const picture = saleThumbnail(p);
if (picture) d.append(picture);
const title = el('div');
title.className = 'saleCardTitle';
const meta = el('div');
meta.className = 'saleCardMeta';
const status = el('span',s.status || '販売済');
status.className = 'saleCardStatus';
const date = el('time',compact ? '販売日 '+s.date.slice(5).replace('-', '/') : '販売日 '+s.date.replaceAll('-', '/'));
date.dateTime = s.date;
date.title = s.date.replaceAll('-', '/');
meta.append(date);
if (s.platform) {
  const platform = el('span',s.platform);
  platform.className = 'saleCardPlatform';
  meta.append(platform);
}
meta.append(status);
title.append(el('strong',p.name),meta);
d.append(title);
const metrics=el('div');
metrics.className='saleCardMetrics';
for(const [label,value] of [['売価',s.price],['仕入値',p.cost],['純利益',v]]){
  const tile=el('div'), amount=el('strong',yen(value));
  if(label==='純利益' && v!==null) {
    tile.className = v<0?'saleMetricLoss':'saleMetricProfit';
    if (s.price > 0) tile.append(el('small',label),amount,el('small',(v/s.price*100).toFixed(1)+'%'));
    else tile.append(el('small',label),amount);
  } else tile.append(el('small',label),amount);
  metrics.append(tile);
}
const info = compact ? el('div') : saleCardDetails(p,s,v);
if (compact) {
  info.className = 'saleCardCosts';
  const costFields = [['手数料',s.fee],['送料',s.shipping]];
  if (s.packing) costFields.push(['梱包',s.packing]);
  for (const [label, value] of costFields) {
    const field = el('span');
    field.append(el('small',label),el('strong',yen(value)));
    info.append(field);
  }
}
const b=el('button','編集');b.dataset.editSale='';b.onclick=()=>edit(p,r);const c=el('button','販売取消');c.onclick=async()=>{if(busy||!confirm('販売を取り消し、在庫に戻しますか？'))return;busy=true;try{const q={...p,status:s.previousStatus==='出品中'?'出品中':'未出品'};delete q.sale;await tx('readwrite',o=>o.put(q));$('editor').hidden=true;await refresh();}catch{$('notice').textContent='取消に失敗しました。';}finally{busy=false;}};const more=el('details');
more.append(el('summary','その他'),c);
const actions=el('div');
actions.className='saleCardActions';
actions.append(b,more);r.append(d,metrics,info,actions);$('list').append(r);}}
async function refresh(){products=await tx('readonly',o=>o.getAll());render();}
$('month').value=today().slice(0,7);$('month').onchange=resetProductList;$('add').onclick=()=>edit(null);$('cancel').onclick=()=>{
  if (busy || photoPending) return;
  if (embeddedSale) embeddedSaleMessage('sedori-inventory-sale-result');
  else closeSalesEditor();
};
if (embeddedSale) {
  window.addEventListener('message', event => {
    if (event.origin === location.origin && event.source === window.parent &&
        event.data?.type === 'sedori-inventory-sale-close') $('cancel').onclick();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') $('cancel').onclick();
  });
}
$('form').onsubmit=async e=>{e.preventDefault();if(busy||photoPending)return;calc();const p=products.find(p=>String(p.id)===$('product').value),s=read();const validation=saleValidation(p,s,editing);if(validation)return alert(validation);busy=true;try{s.previousStatus=p.sale?.previousStatus||p.status;const photoChanges=editing===null ? {} : {photo:photoDraft[0],photo2:photoDraft[1]};
if (embeddedSale) {
  await saveEmbeddedSale(p.id, s);
  embeddedSaleMessage('sedori-inventory-sale-result', true);
  return;
}
await tx('readwrite',o=>o.put({...p,...photoChanges,status:'販売済',sale:s,updatedAt:new Date().toISOString()}));
$('month').value=s.date.slice(0,7);await refresh();closeSalesEditor();$('notice').textContent='販売を保存しました。';}catch(error){reportSale(embeddedSale && error.message ? error.message : '保存または再読込に失敗しました。');}finally{busy=false;}};
function saveEmbeddedSale(id, sale) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('products','readwrite');
    const store = transaction.objectStore('products');
    const request = store.get(id);
    let failure;
    request.onsuccess = () => {
      const current = request.result;
      failure = saleValidation(current,sale,null);
      if (!failure && current.status === '販売済') failure = 'この商品は販売済みです。';
      if (failure) {
        transaction.abort();
        return;
      }
      store.put({...current,status:'販売済',sale:{...sale,previousStatus:current.status},updatedAt:new Date().toISOString()});
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(Error(failure || '販売を保存できませんでした。'));
  });
}

$('add').disabled = true;
const req = indexedDB.open('sedori_products_v1',1);
req.onupgradeneeded = () => req.result.createObjectStore('products',{keyPath:'id'});
req.onerror = () => reportSale('商品データを開けません。');
req.onsuccess = async () => {
  db = req.result;
  try {
    const id = saleParams.get('id');
    if (embeddedSale) {
      const product = id ? await tx('readonly',store=>store.get(id)) : null;
      products = product ? [product] : [];
      if (!product || product.sale || product.status === '販売済') reportSale('販売登録できる在庫商品が見つかりません。');
      else edit(product);
      embeddedSaleMessage('sedori-inventory-sale-ready');
      return;
    }
    await refresh();
    $('add').disabled = false;
    const product = products.find(item=>String(item.id)===id);
    if (product) {
      if (product.sale) { $('month').value=product.sale.date.slice(0,7); render(); }
      edit(product);
    }
    window.startSedoriSaleImport(refresh, () => !busy && $('editor').hidden);
  } catch {
    reportSale('商品データの読み込みに失敗しました。');
  }
};
