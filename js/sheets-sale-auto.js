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
  let lastCheck = 0;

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
    if (running || document.hidden || !idle() || Date.now()-lastCheck<60000) return;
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
      lastCheck = Date.now();
      const pending = await window.sedoriHistoricalSales.read(api, core, settings.book, true);
      if (document.hidden || !idle() || session.load(settings) !== token) return;
      const result = await pending.save();
      if (result.added || result.updated) await refresh();
      const held = pending.issues.length + result.issues.length;
      if (result.added || result.updated || held) {
        report('管理表から追加 ' + result.added + '件 ／ 更新 ' + result.updated + '件 ／ 販売日修正 ' + (result.correctedDates || 0) + '件 ／ 要確認 ' + held + '件');
      } else if (status.querySelector('a')) report('');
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
