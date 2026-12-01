'use strict';
window.sedoriPurchaseDaily = (() => {
  const storeKeys = ['stores', 'sedori_stores_v2', 'sedori_stores_v1', 'sedori_stores_v3', 'sedori_stores'];
  const logKeys = ['logs', 'sedori_logs_v2', 'sedori_logs_v1', 'sedori_logs_v3', 'sedori_logs'];
  const isDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const yen = amount => amount.toLocaleString('ja-JP') + '円';

  function readRows(keys) {
    for (const key of keys) {
      try {
        const rows = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(rows)) return rows;
      } catch {
        continue;
      }
    }
    return [];
  }

  function build(products) {
    const stores = new Map(readRows(storeKeys).filter(Boolean).map(store => [String(store.id), store.name]));
    const dayRows = new Map();
    const unlinkedDays = new Set();
    const recognizedIds = new Set(products.map(product => product.purchaseId).filter(Boolean));
    const pending = window.sedoriPendingPurchaseLinks(products);

    function add(date, method, source, cost) {
      if (!isDate(date)) return;
      if (!dayRows.has(date)) dayRows.set(date, []);
      dayRows.get(date).push({ method, source, cost: Number.isFinite(cost) && cost >= 0 ? cost : null });
    }

    for (const product of products) {
      const method = product.method || '仕入方法未設定';
      const source = method === '店舗'
        ? stores.get(String(product.storeId)) || product.storeName || product.source || '店舗名未設定'
        : product.source || (method === '電脳' ? '仕入先未設定' : '仕入先なし');
      add(product.date, method, source, product.cost);
    }
    for (const log of pending) {
      recognizedIds.add(log.purchaseEstimate.purchaseId);
      add(log.date, '店舗', stores.get(String(log.storeId)) || '過去の店舗', log.purchaseEstimate.cost);
    }
    for (const log of readRows(logKeys)) {
      if (log?.type === 'items' && Number(log.delta) > 0 && !recognizedIds.has(log.purchaseEstimate?.purchaseId)) {
        const date = String(log.date).slice(0, 10);
        if (isDate(date)) unlinkedDays.add(date);
      }
    }

    function summarize(rows) {
      let amount = 0;
      let known = 0;
      for (const row of rows) {
        if (row.cost === null) continue;
        amount += row.cost;
        known++;
      }
      return { amount, known, count: rows.length };
    }

    function day(date) {
      const rows = dayRows.get(date) || [];
      const groups = new Map();
      for (const row of rows) {
        const label = row.method + ' / ' + row.source;
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(row);
      }
      return {
        ...summarize(rows),
        unlinked: unlinkedDays.has(date),
        groups: [...groups].map(([label, entries]) => ({ label, ...summarize(entries) }))
          .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'ja'))
      };
    }

    function month(month, throughDate = null) {
      const rows = [];
      for (const [date, entries] of dayRows) {
        if (date.slice(0, 7) === month && (throughDate === null || date <= throughDate)) for (const entry of entries) rows.push(entry);
      }
      const { amount, count } = summarize(rows);
      return { amount, count };
    }

    return { day, month };
  }

  function label(info) {
    if (!info.count && !info.unlinked) return '仕入れ記録なし';
    if (!info.known) return '金額未集計';
    return yen(info.amount) + (info.known < info.count || info.unlinked ? '（集計できた分）' : '');
  }

  function renderDetail(root, date, info) {
    const summary = document.createElement('p');
    summary.textContent = date + ' の仕入れ　' + label(info) + (info.count ? ' / ' + info.count + '点' : '');
    const list = document.createElement('ul');
    for (const group of info.groups) {
      const item = document.createElement('li');
      item.textContent = group.label + '　' + label(group) + ' / ' + group.count + '点';
      list.append(item);
    }
    root.replaceChildren(summary);
    if (info.groups.length) root.append(list);
    if (info.unlinked) {
      const note = document.createElement('p');
      note.textContent = '金額の記録がない仕入れや、商品と紐付けられない旧形式の仕入れがあります。';
      root.append(note);
    }
  }

  return { build, label, renderDetail };
})();
