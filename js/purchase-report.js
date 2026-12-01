'use strict';

let reportPurchaseRequest = 0;
let reportPurchaseDb;

function refreshReportPurchases() {
  if (!reportPurchaseDb) return;
  const requestId = ++reportPurchaseRequest;
  const transaction = reportPurchaseDb.transaction('products', 'readonly');
  const request = transaction.objectStore('products').getAll();
  transaction.oncomplete = () => {
    if (requestId !== reportPurchaseRequest) return;
    reportPurchaseProducts = request.result;
    const month = selectedMonth || currentMonthStr();
    const bundle = getMonthBundle(loadStores(), loadLogs(), month);
    renderMonthPicker(loadLogs());
    renderCalendar(month, bundle.daily);
  };
  transaction.onabort = () => {
    if (requestId === reportPurchaseRequest) showReportPurchaseError();
  };
}

function showReportPurchaseError() {
  reportPurchaseProducts = null;
  document.getElementById('reportPurchaseDetail').textContent = '仕入れ実績を読み込めませんでした。';
}

const reportPurchaseOpen = indexedDB.open('sedori_products_v1', 1);
reportPurchaseOpen.onupgradeneeded = () => reportPurchaseOpen.result.createObjectStore('products', { keyPath: 'id' });
reportPurchaseOpen.onerror = showReportPurchaseError;
reportPurchaseOpen.onsuccess = () => {
  reportPurchaseDb = reportPurchaseOpen.result;
  refreshReportPurchases();
};
window.addEventListener('pageshow', refreshReportPurchases);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshReportPurchases();
});
window.addEventListener('storage', refreshReportPurchases);
