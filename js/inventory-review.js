'use strict';

window.sedoriInventoryReview = (() => {
  const cutoffKey = 'sedori_inventory_review_month_v1';
  const isMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

  function month(product) {
    const tab = String(product.sheetSaleSource?.tab || '').normalize('NFKC').trim();
    const match = /^(?:(\d{4})[-年]|R(\d+)\s*\.\s*)(\d{1,2})(?:月(?:仕入れ)?)?$/i.exec(tab);
    if (match) {
      const value = (match[1] || 2018 + Number(match[2])) + '-' + match[3].padStart(2, '0');
      if (isMonth(value)) return value;
    }
    for (const date of [product.date, product.listedDate]) {
      const value = String(date || '').slice(0, 7);
      if (isMonth(value)) return value;
    }
    return '';
  }

  function cutoff() {
    try {
      const value = localStorage.getItem(cutoffKey);
      return isMonth(value) ? value : '';
    } catch {
      return '';
    }
  }

  function setCutoff(value) {
    if (!value) localStorage.removeItem(cutoffKey);
    else if (isMonth(value)) localStorage.setItem(cutoffKey, value);
    else throw new Error('対象月を確認してください。');
  }

  function isExcluded(product) {
    return product.inventoryExcluded === true && !product.sale && product.status !== '販売済';
  }

  function needsReview(product, throughMonth) {
    if (!throughMonth || !product.sheetSaleSource || product.sale || product.status === '販売済' ||
        isExcluded(product) || product.inventoryConfirmed || product.method || product.purchaseId || product.sellerbookImport) return false;
    const sourceMonth = month(product);
    return Boolean(sourceMonth && sourceMonth <= throughMonth);
  }

  return {cutoff, setCutoff, needsReview, isExcluded};
})();
