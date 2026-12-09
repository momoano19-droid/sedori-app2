'use strict';

window.createPurchaseEntry = function createPurchaseEntry(root, onProfitChange = () => {}, defaultShipping = 0) {
  const entries = [];
  let pending = 0;
  const progress = document.createElement('small');
  const list = document.createElement('div');
  root.append(progress, list);
  const fields = [
    ['name','商品名'], ['maker','メーカー'], ['model','型番'],
    ['cost','仕入値','number'], ['price','販売予定価格','number'],
    ['fee','予定手数料（10%を初期値に使用）','number'], ['shipping','予定送料','number'],
    ['platform','販売予定先',['未定','メルカリ','ヤフオク','ラクマ','Amazon','その他']],
    ['condition','商品状態',['未設定','新品','未使用','中古','ジャンク']],
    ['payment','支払い方法',['未設定','現金','クレジットカード','電子決済','その他']],
    ['status','在庫状況',['未出品','出品中']], ['listedDate','出品日','date'], ['memo','メモ','textarea']
  ];

  function add(index) {
    const panel = document.createElement('details');
    const title = document.createElement('summary');
    const category = document.createElement('p');
    const output = document.createElement('p');
    const inputs = {};
    const entry = { panel, category, inputs, photos: [] };
    panel.append(title, category);
    for (const [key, label, kind] of fields) {
      const wrapper = document.createElement('label');
      wrapper.style.display = 'block';
      wrapper.textContent = label;
      const field = document.createElement(Array.isArray(kind)?'select':kind==='textarea'?'textarea':'input');
      if (Array.isArray(kind)) {
        for (const value of kind) field.append(new Option(value,value));
      } else if (kind!=='textarea') field.type = kind || 'text';
      if (kind==='number') {
        field.min='0';
        field.step='1';
        field.inputMode='numeric';
      }
      if (key==='shipping') field.defaultValue=field.value=String(defaultShipping);
      field.className='qtyManualInput';
      wrapper.append(field);
      panel.append(wrapper);
      inputs[key]=field;
    }

    const photoLabel = document.createElement('label');
    const photoInput = document.createElement('input');
    const photos = document.createElement('div');
    photoLabel.textContent='商品写真（最大2枚）';
    photoInput.type='file';
    photoInput.accept='image/*';
    photoInput.multiple=true;
    photoLabel.append(photoInput);
    panel.append(photoLabel, photos, output);
    function renderPhotos() {
      photos.replaceChildren();
      entry.photos.forEach((url,i)=>{
        const image=document.createElement('img');
        image.src=url;
        image.alt='商品写真 '+(i+1);
        image.style.maxWidth='80px';
        const remove=document.createElement('button');
        remove.type='button';
        remove.textContent='写真'+(i+1)+'を削除';
        remove.onclick=()=>{entry.photos.splice(i,1);renderPhotos();};
        photos.append(image,remove);
      });
    }
    photoInput.onchange=async()=>{
      const files=Array.from(photoInput.files);
      photoInput.value='';
      if (!files.length) return;
      if (files.length+entry.photos.length>2) { alert('写真は最大2枚です。'); return; }
      pending++;
      photoInput.disabled=true;
      try { entry.photos.push(...await Promise.all(files.map(window.compressProductPhoto)));renderPhotos(); }
      catch { alert('写真を読み込めませんでした。'); }
      finally { pending--;photoInput.disabled=false; }
    };

    function update() {
      const name=inputs.name.value.trim();
      title.textContent=name?'商品 '+(index+1)+'：'+name:(index+1)+'点目を登録';
      const data=read(entry);
      output.textContent=data.profit===null?'仕入値と販売予定価格を入力すると計算します。':'見込み利益：'+data.profit.toLocaleString('ja-JP')+'円';
      onProfitChange();
    }
    inputs.price.addEventListener('input',()=>{
      if (!entry.manualFee) inputs.fee.value=inputs.price.value===''?'':Math.floor(Number(inputs.price.value)/10);
    });
    inputs.fee.addEventListener('input',()=>{entry.manualFee=inputs.fee.value!=='';});
    panel.addEventListener('input',update);
    const clear=document.createElement('button');
    clear.type='button';
    clear.textContent='この商品の詳細をクリア';
    clear.onclick=()=>{
      if (pending || !confirm('この商品の詳細入力をクリアしますか？')) return;
      for (const field of Object.values(inputs)) {
        if (field.tagName==='SELECT') field.selectedIndex=0;
        else field.value='';
      }
      inputs.shipping.value=inputs.shipping.defaultValue;
      entry.photos.length=0;
      entry.manualFee=false;
      renderPhotos();
      update();
    };
    panel.append(clear);
    list.append(panel);
    return entry;
  }

  function read(entry) {
    const data=Object.fromEntries(Object.entries(entry.inputs).map(([key,field])=>[
      key,field.type==='number'?(field.value===''?null:Number(field.value)):field.value.trim()
    ]));
    data.fee=data.fee??(data.price===null?null:Math.floor(data.price/10));
    data.shipping=data.shipping??0;
    data.profit=data.cost===null||data.price===null?null:data.price-data.cost-data.fee-data.shipping;
    data.feeMode=entry.manualFee?'手動':'自動';
    return data;
  }

  function render(qty, map) {
    const categories=Object.entries(map).flatMap(([label,count])=>Array(Math.min(qty,Math.max(0,Math.trunc(Number(count)||0)))).fill(label)).slice(0,qty);
    if (root.open || entries.length) {
      for (let i=entries.length;i<qty;i++) entries.push(add(i));
      entries.forEach(({panel,category},i)=>{
        panel.hidden=i>=qty;
        category.textContent=categories[i]||'カテゴリ未割り当て';
      });
    }
    progress.textContent=qty+'点の商品詳細を入力できます';
    onProfitChange();
    return categories;
  }

  function collect(qty,map) {
    const categories=render(qty,map);
    if (pending) throw Error('写真の読み込みが終わるまでお待ちください。');
    const hasDetails=entry=>{
      const d=read(entry);
      return Boolean(d.name||d.maker||d.model||d.memo||d.cost!==null||d.price!==null||entry.manualFee||
        entry.inputs.shipping.value!==entry.inputs.shipping.defaultValue||d.platform!=='未定'||d.condition!=='未設定'||d.payment!=='未設定'||
        d.status!=='未出品'||d.listedDate||entry.photos.length);
    };
    if (entries.slice(qty).some(hasDetails)) throw Error('個数を戻し、対象外の商品の詳細をクリアしてください。');
    return categories.map((category,i)=>{
      const entry=entries[i];
      const data=entry && hasDetails(entry)?read(entry):null;
      if (data && (!data.name || data.cost===null || !Object.values(entry.inputs).every(input=>input.checkValidity()) ||
          ['cost','price','fee','shipping'].some(key=>data[key]!==null&&!Number.isSafeInteger(data[key])))) {
        throw Error((i+1)+'点目の商品名と仕入値、入力内容を確認してください。');
      }
      return {id:crypto.randomUUID(),category,data,photos:data?[...entry.photos]:[]};
    });
  }

  function totalProfit(qty) {
    let total = null;
    for (const entry of entries.slice(0, qty)) {
      const profit = read(entry).profit;
      if (Number.isSafeInteger(profit)) total = (total ?? 0) + profit;
    }
    return Number.isSafeInteger(total) ? total : null;
  }

  function setDefaultShipping(amount) {
    defaultShipping = amount;
    for (const {inputs} of entries) {
      const field = inputs.shipping;
      const previous = field.value;
      const replace = previous === field.defaultValue;
      field.defaultValue = String(amount);
      field.value = replace ? field.defaultValue : previous;
      if (replace) field.dispatchEvent(new Event('input', {bubbles:true}));
    }
  }

  return {render,collect,totalProfit,setDefaultShipping};
};

window.savePurchaseInventory = async function savePurchaseInventory(items, store, date, visitId) {
  if (!items.some(item=>item.data)) return;
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('sedori_products_v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('products',{keyPath:'id'});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(Error('在庫を開けません。'));
  });
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('products','readwrite');
      tx.oncomplete=resolve;
      tx.onabort=tx.onerror=()=>reject(tx.error);
      const products=tx.objectStore('products');
      for (const item of items) {
        if (!item.data) continue;
        const {profit,...data}=item.data;
        const id='purchase:'+item.id;
        products.add({...data,id,purchaseId:item.id,category:item.category,date,method:'店舗',storeId:String(store.id),
          storeName:store.name,visitId,listedDate:data.status==='出品中'?(data.listedDate||date):'',
          photo:item.photos[0]||null,photo2:item.photos[1]||null,updatedAt:new Date().toISOString()});
      }
    });
  } finally { db.close(); }
};
