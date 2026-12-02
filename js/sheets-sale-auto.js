'use strict';

window.sedoriSheetsSession = (() => {
  const key = 'sedori_sheets_session_v1';
  function clear() {
    try { sessionStorage.removeItem(key); } catch {}
  }

  function save(book, client, response) {
    const expiresAt = Date.now() + Number(response.expires_in) * 1000;
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return;
    try {
      sessionStorage.setItem(key, JSON.stringify({book, client, token: response.access_token, expiresAt}));
    } catch {}
  }

  function load(settings) {
    const session = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (!session || session.book !== settings.book || session.client !== settings.client) return null;
    if (session.expiresAt <= Date.now() + 10000) {
      clear();
      return null;
    }
    return session.token;
  }

  return {save, load, clear};
})();

window.startSedoriSaleImport = (refresh, idle) => {
  const core = window.sedoriSheetsSync;
  const session = window.sedoriSheetsSession;
  const settingsKey = 'sedori_sheets_connection_v1';
  const status = document.getElementById('autoSaleStatus');
  let running = false;

  function report(message, reconnect = false) {
    status.textContent = message;
    if (reconnect) {
      const link = document.createElement('a');
      link.href = './sheets-sync.html';
      link.textContent = 'Googleに再接続';
      status.append(' ', link);
    }
  }

  async function pull() {
    if (running || document.hidden || !idle()) return;
    running = true;
    try {
      const settings = JSON.parse(localStorage.getItem(settingsKey) || '{}');
      if (!settings.auto || !settings.book) return;
      const token = session.load(settings);
      if (!token) {
        report('販売の自動取込にはGoogle接続が必要です。', true);
        return;
      }
      const api = core.createApi(settings.book, token);
      const [products, links] = await Promise.all([core.readProducts(), api.linkRows()]);
      const listed = new Map(products.filter(p => p.status === '出品中' && !p.sale).map(p => [p.id, p]));
      const counts = new Map();
      const positions = new Map();
      for (const link of links) {
        const range = link.location?.dimensionRange;
        const position = core.rowKey(range?.sheetId, range?.startIndex);
        counts.set(link.metadataValue, (counts.get(link.metadataValue) || 0) + 1);
        positions.set(position, (positions.get(position) || 0) + 1);
      }
      const candidates = links.filter(link => {
        const range = link.location?.dimensionRange;
        return listed.has(link.metadataValue) && counts.get(link.metadataValue) === 1 &&
          range?.startIndex >= 3 && range.endIndex === range.startIndex + 1 &&
          positions.get(core.rowKey(range.sheetId, range.startIndex)) === 1;
      });
      if (!candidates.length) return;

      const sheetIds = new Set(candidates.map(link => link.location.dimensionRange.sheetId));
      const [layouts, values] = await Promise.all([
        api.tabs().then(tabs => api.layout(tabs.filter(tab => sheetIds.has(tab.sheetId)))),
        api.lookup(candidates.map(link => link.metadataId), 'UNFORMATTED_VALUE')
      ]);
      const checkpoint = JSON.parse(localStorage.getItem(settingsKey + '_' + settings.book) || '{}');
      const history = new Map(checkpoint.rows || []);
      const updates = [];
      for (const link of candidates) {
        const layout = layouts.get(link.location.dimensionRange.sheetId);
        const valuesRow = values.get(link.metadataId);
        if (!layout || !valuesRow) continue;

        const product = listed.get(link.metadataValue);
        const row = core.sheetRecord(valuesRow, layout);
        const rowProductId = row[core.productIdSlot];
        if (rowProductId && rowProductId !== product.id) continue;
        const {sale} = core.plan(product, row, row, history.get(link.metadataId));
        if (sale) updates.push({before: product, sale, automatic: true});
      }
      if (!idle() || session.load(settings) !== token) return;
      const applied = (await core.applySales(updates)).filter(Boolean).length;
      if (applied) {
        await refresh();
        report('仕入れ管理表から販売情報を ' + applied + ' 件取り込みました。');
      } else if (status.querySelector('a')) {
        report('');
      }
    } catch (error) {
      if (error.status === 401) {
        session.clear();
        report('Google接続の有効期限が切れました。', true);
      } else {
        report('販売情報を取得できませんでした。次回の確認時に再試行します。');
      }
    } finally {
      running = false;
    }
  }

  window.addEventListener('pageshow', pull);
  document.addEventListener('visibilitychange', pull);
  window.setInterval(pull, 60000);
  void pull();
};
