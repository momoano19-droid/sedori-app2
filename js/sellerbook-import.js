'use strict';

(() => {
  const api = window.sedoriSellerbookCsv;
  const $ = id => document.getElementById(id);
  const yen = value => value.toLocaleString('ja-JP') + '円';
  const pageSize = 40;
  let db, csv, filename, preview, page = 0, busy = false;
  const mappingInputs = new Map();

  function el(tag, label) {
    const node = document.createElement(tag);
    if (label !== undefined) node.textContent = label;
    return node;
  }

  function readStores() {
    for (const key of ['stores', 'sedori_stores_v2', 'sedori_stores_v1', 'sedori_stores_v3', 'sedori_stores']) {
      try {
        const raw = JSON.parse(localStorage.getItem(key));
        if (!Array.isArray(raw)) continue;
        const map = new Map();
        for (const store of raw) {
          if (!store?.name || store.id == null) continue;
          const name = String(store.name).normalize('NFKC').trim().toLowerCase();
          map.set(name, map.has(name) ? null : store);
        }
        return map;
      } catch {
        continue;
      }
    }
    return new Map();
  }

  // Check and write within one IndexedDB transaction, including on concurrent tabs.
  function productsTransaction(mode, callback) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('products', mode);
      const store = transaction.objectStore('products');
      const request = store.getAll();
      let result, failure;
      request.onsuccess = () => {
        try { result = callback(request.result, store); }
        catch (error) { failure = error; transaction.abort(); }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure || transaction.error || Error('処理が中断されました。'));
    });
  }

  function controls() {
    $('csvFile').disabled = !db || busy;
    $('preview').disabled = !csv || busy;
    $('emptyCosts').disabled = busy;
    $('backupAck').disabled = !preview?.add.length || busy;
    $('importRows').disabled = !preview?.add.length || !$('backupAck').checked || busy;
    for (const [, input] of mappingInputs) input.disabled = busy;
    for (const button of $('history').querySelectorAll('button[data-undo]')) button.disabled = busy;
  }

  async function run(status, task) {
    if (busy) return;
    busy = true;
    controls();
    $(status).className = '';
    $(status).textContent = '';
    try { await task(); }
    catch (error) {
      $(status).className = 'csvError';
      $(status).textContent = error.message || '処理に失敗しました。';
    } finally {
      busy = false;
      controls();
    }
  }

  function clearPreview() {
    preview = null;
    $('previewCard').hidden = true;
    $('backupAck').checked = false;
    controls();
  }

  function renderMapping() {
    const defaults = api.defaultMapping(csv.headers);
    mappingInputs.clear();
    const labels = api.fields.map(([key, label]) => {
      const wrapper = el('label', label);
      const select = el('select');
      const empty = el('option', '指定しない');
      empty.value = '-1';
      select.append(empty);
      csv.headers.forEach((header, index) => {
        const choice = el('option', (index + 1) + '列　' + (header || '見出しなし'));
        choice.value = String(index);
        select.append(choice);
      });
      select.value = String(defaults[key]);
      select.onchange = clearPreview;
      mappingInputs.set(key, select);
      wrapper.append(select);
      return wrapper;
    });
    $('mapping').replaceChildren(...labels);
  }

  $('csvFile').onchange = () => run('status', async () => {
    csv = null;
    clearPreview();
    $('mappingCard').hidden = true;
    const file = $('csvFile').files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) throw Error('5MB以下のCSVに分けてください。');
    csv = api.parse(api.decode(await file.arrayBuffer()));
    filename = file.name;
    $('emptyCosts').checked = false;
    renderMapping();
    $('mappingCard').hidden = false;
    $('status').textContent = filename + ' / ' + csv.rows.length.toLocaleString('ja-JP') + '行を読み込みました。';
  });

  $('emptyCosts').onchange = clearPreview;
  $('backupAck').onchange = controls;

  function classify(products, mapping, emptyCosts) {
    return api.classify(csv, mapping, { emptyCosts, today: api.today(), stores: readStores() },
      products, window.sedoriPendingPurchaseLinks(products));
  }

  function renderRows() {
    const filter = $('filter').value;
    const list = preview.rows.filter(row => !filter || row.kind === filter);
    const offset = page * pageSize;
    $('rows').replaceChildren(...list.slice(offset, offset + pageSize).map(row => {
      const kind = { add: '追加', duplicate: '重複候補', invalid: '要確認' }[row.kind];
      const details = row.kind === 'add'
        ? (row.product.date || '仕入日未入力') + '　仕入 ' + yen(row.product.cost)
           + (row.product.sale ? ' / ' + row.product.sale.date + '　販売 ' + yen(row.product.sale.price) : ' / ' + row.product.status)
        : row.reason;
      const item = el('li', row.line + '行目　' + kind + '　' + (row.name || '商品名なし'));
      item.append(el('span', details));
      return item;
    }));
    $('prev').disabled = page === 0;
    $('next').disabled = offset + pageSize >= list.length;
    $('pageStatus').textContent = list.length
      ? (offset + 1) + '〜' + Math.min(offset + pageSize, list.length) + ' / ' + list.length + '行'
      : '該当する行はありません。';
  }

  $('filter').onchange = () => { page = 0; renderRows(); };
  $('prev').onclick = () => { page--; renderRows(); };
  $('next').onclick = () => { page++; renderRows(); };

  $('preview').onclick = () => run('status', async () => {
    clearPreview();
    const mapping = Object.fromEntries([...mappingInputs].map(([key, input]) => [key, Number(input.value)]));
    if (['name', 'date', 'cost'].some(key => mapping[key] < 0)) throw Error('商品名・仕入日・仕入価格の列を指定してください。仕入日のセルが空欄でも、販売済みの商品は確認できます。');
    const assigned = Object.values(mapping).filter(index => index >= 0);
    if (new Set(assigned).size !== assigned.length) throw Error('同じCSV列が複数の項目に指定されています。');
    const emptyCosts = $('emptyCosts').checked;
    const rows = await productsTransaction('readonly', products => classify(products, mapping, emptyCosts));
    const add = rows.filter(row => row.kind === 'add');
    preview = { rows, add, mapping, emptyCosts };
    $('counts').replaceChildren(
      el('strong', '追加 ' + add.length + '件'),
      el('strong', '重複候補 ' + rows.filter(row => row.kind === 'duplicate').length + '件'),
      el('strong', '要確認 ' + rows.filter(row => row.kind === 'invalid').length + '件'));
    $('totals').textContent = '追加分の合計　仕入 ' + yen(add.reduce((sum, row) => sum + row.product.cost, 0))
      + ' / 販売 ' + yen(add.reduce((sum, row) => sum + (row.product.sale?.price || 0), 0));
    const undated = add.filter(row => !row.product.date).length;
    if (undated) $('totals').textContent += '（仕入日未入力 ' + undated + '件を含む。日別・月別の仕入集計には日付入力後に反映）';
    page = 0;
    $('filter').value = '';
    renderRows();
    $('saveStatus').textContent = '';
    $('importRows').textContent = add.length ? add.length + '件を追加する' : '追加できる行がありません';
    $('previewCard').hidden = false;
    $('previewCard').scrollIntoView({ block: 'start' });
  });

  function signature(rows) {
    return JSON.stringify(rows.map(({ line, product, externalId }) => [line, product, externalId]));
  }

  $('importRows').onclick = () => {
    if (!preview?.add.length || !$('backupAck').checked || !confirm(preview.add.length + '件を追加しますか？')) return;
    run('saveStatus', async () => {
      const current = preview;
      const batch = crypto.randomUUID(), at = new Date().toISOString();
      const added = await productsTransaction('readwrite', (products, store) => {
        const rows = classify(products, current.mapping, current.emptyCosts).filter(row => row.kind === 'add');
        if (signature(rows) !== signature(current.add)) throw Error('確認後にデータが変わりました。もう一度「取り込み前に確認」を押してください。');
        for (const row of rows) store.add(api.addRecord(row, batch, filename, at, crypto.randomUUID()));
        return rows.length;
      });
      preview = { ...current, add: [] };
      $('backupAck').checked = false;
      $('importRows').textContent = '取り込み済み';
      $('saveStatus').textContent = added + '件を取り込みました。';
      await refreshHistory();
    });
  };

  async function refreshHistory() {
    const products = await productsTransaction('readonly', rows => rows);
    const batches = new Map();
    for (const item of products) {
      const meta = item.sellerbookImport;
      if (!meta?.batch) continue;
      if (!batches.has(meta.batch)) batches.set(meta.batch, []);
      batches.get(meta.batch).push(item);
    }
    const summaries = [...batches].sort(([, a], [, b]) => b[0].sellerbookImport.at.localeCompare(a[0].sellerbookImport.at));
    $('history').replaceChildren(...summaries.map(([batch, items]) => {
      const meta = items[0].sellerbookImport;
      const entry = el('li', meta.filename + '　' + items.length + '件');
      entry.append(el('span', new Date(meta.at).toLocaleString('ja-JP')));
      if (items.every(api.canUndo)) {
        const button = el('button', 'この回の取り込みを取り消す');
        button.type = 'button';
        button.className = 'csvButton';
        button.dataset.undo = '';
        button.onclick = () => {
          if (!confirm('この回に取り込んだ' + items.length + '件を削除しますか？')) return;
          run('status', async () => {
            await productsTransaction('readwrite', (products, store) => {
              const matching = products.filter(item => item.sellerbookImport?.batch === batch);
              if (matching.length !== items.length || !matching.every(api.canUndo)) throw Error('取り込み後に商品が変更され、取り消せません。');
              for (const item of matching) store.delete(item.id);
            });
            clearPreview();
            $('status').textContent = '取り込みを取り消しました。';
            await refreshHistory();
          });
        };
        entry.append(button);
      } else entry.append(el('span', '編集済みの商品を含むため取り消せません。'));
      return entry;
    }));
    if (!summaries.length) $('history').append(el('li', '取り込んだ商品はありません。'));
  }

  controls();
  const open = indexedDB.open('sedori_products_v1', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('products', { keyPath: 'id' });
  open.onerror = () => { $('status').textContent = '商品データを開けませんでした。'; };
  open.onsuccess = () => { db = open.result; run('status', refreshHistory); };
})();
