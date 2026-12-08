'use strict';

window.preparePurchaseCancellation = function (purchaseId, products) {
  const read = keys => {
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      try {
        const value = JSON.parse(raw);
        if (Array.isArray(value)) return value;
      } catch {}
    }
    return [];
  };
  const logs = read(['logs', 'sedori_logs_v2', 'sedori_logs_v1', 'sedori_logs_v3', 'sedori_logs']);
  const stores = read(['stores', 'sedori_stores_v2', 'sedori_stores_v1', 'sedori_stores_v3', 'sedori_stores']);
  const selected = logs.find(log => log?.purchaseEstimate?.purchaseId === purchaseId);
  if (!selected) throw Error('仕入れ記録が見つかりません。');
  const estimate = selected.purchaseEstimate;
  const batchId = estimate.batchId || purchaseId;
  const items = logs.filter(log => (log?.purchaseEstimate?.batchId || log?.purchaseEstimate?.purchaseId) === batchId);
  const ids = items.map(log => log.purchaseEstimate.purchaseId);
  if (products.some(product => ids.includes(product.purchaseId) || ids.some(id => product.id === 'purchase:' + id))) {
    throw Error('この仕入れには在庫や売上に登録済みの商品が含まれています。');
  }

  const fail = () => { throw Error('個数や利益の元記録を特定できませんでした。記録を確認してください。'); };
  const first = logs.indexOf(items[0]);
  const last = logs.indexOf(items.at(-1));
  const start = first - 1;
  const success = logs[start];
  const qty = items.reduce((sum, log) => sum + Number(log.delta), 0);
  const categories = new Map();
  for (const log of items) {
    for (const [category, count] of Object.entries(log.purchaseEstimate.categoryMap || {})) {
      categories.set(category, (categories.get(category) || 0) + Number(count));
    }
  }
  const storeId = String(selected.storeId);
  const timestamp = Date.parse(success?.createdAt);
  const samePurchase = log => log && String(log.storeId) === storeId &&
    log.date === selected.date && Number.isFinite(timestamp) &&
    Math.abs(Date.parse(log.createdAt) - timestamp) <= 100;
  if (success?.type !== 'success' || Number(success.delta) !== 1 || !samePurchase(success) ||
      last - first + 1 !== items.length ||
      items.some(log => log.type !== 'items' || !samePurchase(log) || Number(log.delta) !== Number(log.purchaseEstimate.qty)) ||
      !Number.isSafeInteger(qty) || qty < 1 ||
      [...categories.values()].some(n => !Number.isSafeInteger(n) || n < 1) ||
      [...categories.values()].reduce((a, b) => a + b, 0) !== qty) fail();

  let end = last + 1;
  const unmatched = new Map(categories);
  for (let i = 0; i < categories.size; i++) {
    const log = logs[end++];
    if (!samePurchase(log) || log.type !== 'category' || unmatched.get(log.category) !== Number(log.delta)) fail();
    unmatched.delete(log.category);
  }
  const profitLog = logs[end];
  const profit = samePurchase(profitLog) && profitLog.type === 'profit' ? Number(profitLog.delta) : 0;
  if (!Number.isSafeInteger(profit) || profit < 0) fail();
  if (profit) end++;

  const activeKey = 'active_store_dwell_v1';
  const historyKey = 'store_dwell_history_v1';
  const active = JSON.parse(localStorage.getItem(activeKey) || 'null');
  const history = read([historyKey]);
  const updates = new Map();
  for (const visit of [active, ...history]) {
    if (!visit || String(visit.storeId) !== storeId || !Array.isArray(visit.purchases)) continue;
    const purchase = visit.purchases.find(row => row?.id === batchId);
    if (!purchase) continue;
    if (Number(purchase.qty) !== qty || Number(purchase.profit) !== profit) fail();
    visit.purchases = visit.purchases.filter(row => row?.id !== batchId);
    updates.set(visit === active ? activeKey : historyKey, visit === active ? active : history);
  }

  const store = stores.find(row => String(row?.id) === storeId);
  if (store) {
    const deduct = (value, amount) => {
      const current = Number(value ?? 0);
      if (!Number.isFinite(current) || current < amount) fail();
      return current - amount;
    };
    store.items = deduct(store.items, qty);
    store.buyDays = deduct(store.buyDays, 1);
    store.profit = deduct(store.profit, profit);
    for (const [name, count] of categories) {
      const remaining = deduct(store.categoryCounts?.[name], count);
      if (remaining) store.categoryCounts[name] = remaining;
      else delete store.categoryCounts[name];
    }
    if (store.defaultCategory && !(store.categoryCounts?.[store.defaultCategory] > 0)) {
      store.defaultCategory = Object.keys(store.categoryCounts || {})[0] || '';
    }
    updates.set('stores', stores);
  }
  const nextLogs = [...logs.slice(0, start), ...logs.slice(end)];
  if (store?.lastVisitDate === selected.date &&
      !nextLogs.some(log => String(log?.storeId) === storeId && log.date === selected.date &&
        (log.type === 'visit' || log.type === 'success') && Number(log.delta) > 0)) {
    store.lastVisitDate = nextLogs.filter(log => String(log?.storeId) === storeId &&
      (log.type === 'visit' || log.type === 'success') && Number(log.delta) > 0)
      .map(log => log.date).sort().at(-1) || '';
  }
  updates.set('logs', nextLogs);

  return {
    ids, qty, profit, date: selected.date, storeName: store?.name || '過去の店舗',
    save() {
      const changes = [...updates].map(([key, value]) => [key, JSON.stringify(value), localStorage.getItem(key)]);
      const written = [];
      try {
        for (const [key, value, previous] of changes) {
          localStorage.setItem(key, value);
          written.push([key, previous]);
        }
      } catch (error) {
        for (const [key, previous] of written.reverse()) {
          if (previous === null) localStorage.removeItem(key);
          else localStorage.setItem(key, previous);
        }
        throw error;
      }
    }
  };
};
