const STORE_KEYS = [
  "stores",
  "sedori_stores_v2",
  "sedori_stores_v1",
  "sedori_stores_v3",
  "sedori_stores"
];

const LOG_KEYS = [
  "logs",
  "sedori_logs_v2",
  "sedori_logs_v1",
  "sedori_logs_v3",
  "sedori_logs"
];

let selectedMonth = null;
let selectedDay = null;
let reportPurchaseProducts = null;
let selectedRangeMode = "month"; // month | 3m | 6m | 12m | total
let selectedPrefName = "";
let selectedPrefStoreSort = "expected"; // expected | rate | profit

/* =========================
   軽量化キャッシュ
========================= */
let cachedStores = null;
let cachedLogs = null;
let cachedMonthData = new Map();
let cachedTotalData = null;

/* =========================
   カレンダー記録追加 1画面モーダル用
========================= */
let reportRecordModalState = null;
let reportRecordAvailableCategories = [];

/* =========================
   共通
========================= */
function readFirstAvailable(keys) {
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      return JSON.parse(raw);
    } catch (e) {
      console.error("read error:", key, e);
    }
  }
  return null;
}

function saveLogs(logs) {
  const json = JSON.stringify(Array.isArray(logs) ? logs : []);
  LOG_KEYS.forEach(key => {
    try {
      localStorage.setItem(key, json);
    } catch (e) {
      console.error("save error:", key, e);
    }
  });
}

function saveStores(stores) {
  const json = JSON.stringify(Array.isArray(stores) ? stores : []);
  STORE_KEYS.forEach(key => {
    try {
      localStorage.setItem(key, json);
    } catch (e) {
      console.error("save store error:", key, e);
    }
  });
}

function saveReportData(stores, logs) {
  saveStores(stores);
  saveLogs(logs);
  invalidateReportCache();
}

function loadStores() {
  if (cachedStores) return cachedStores;
  const parsed = readFirstAvailable(STORE_KEYS);
  cachedStores = Array.isArray(parsed) ? parsed : [];
  return cachedStores;
}

function loadLogs() {
  if (cachedLogs) return cachedLogs;
  const parsed = readFirstAvailable(LOG_KEYS);
  cachedLogs = Array.isArray(parsed) ? parsed : [];
  return cachedLogs;
}

function invalidateReportCache() {
  cachedStores = null;
  cachedLogs = null;
  cachedMonthData.clear();
  cachedTotalData = null;
}

window.addEventListener("storage", () => {
  invalidateReportCache();
  bootReport();
});

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeJsString(str) {
  return String(str || "")
    .replaceAll("\\", "\\\\")
    .replaceAll("'", "\\'")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "");
}

function yen(n) {
  return `${Number(n || 0).toLocaleString()}円`;
}

function shortMoney(amount) {
  if (Math.abs(amount) >= 1000000) {
    return new Intl.NumberFormat("ja-JP", {
      notation: "compact", maximumFractionDigits: 1
    }).format(amount) + "円";
  }
  return yen(amount);
}

function safeDivide(a, b) {
  const x = Number(a || 0);
  const y = Number(b || 0);
  return y > 0 ? x / y : 0;
}

function ym(dateStr) {
  return String(dateStr || "").slice(0, 7);
}

function ymd(dateStr) {
  return String(dateStr || "").slice(0, 10);
}

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function currentMonthStr() {
  return todayStr().slice(0, 7);
}

function shiftMonth(monthStr, offset) {
  const [y, m] = String(monthStr || currentMonthStr()).split("-").map(Number);
  const d = new Date(y, (m - 1) + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function getMonthsInRange(endMonth, count) {
  const months = [];
  for (let i = count - 1; i >= 0; i--) {
    months.push(shiftMonth(endMonth, -i));
  }
  return months;
}

function getStoreMap(stores) {
  const map = {};
  stores.forEach(s => {
    map[String(s.id || "")] = s;
  });
  return map;
}

function getAvailableMonths(logs) {
  const purchaseDates = (reportPurchaseProducts || []).map(product => product.date)
    .filter(date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date));
  const months = [...new Set([...logs.map(l => l.date), ...purchaseDates].map(ym).filter(Boolean))]
    .sort()
    .reverse();

  if (!months.length) return [currentMonthStr()];
  if (!months.includes(currentMonthStr())) months.unshift(currentMonthStr());

  return [...new Set(months)];
}

function ensureLogId() {
  return `log_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function normalizeLog(log) {
  return {
    ...(log?.purchaseEstimate && typeof log.purchaseEstimate === "object" ? {purchaseEstimate: log.purchaseEstimate} : {}),
    id: String(log?.id || ensureLogId()),
    storeId: String(log?.storeId || ""),
    type: String(log?.type || ""),
    delta: Number(log?.delta || 0),
    date: String(log?.date || ""),
    category: String(log?.category || ""),
    note: String(log?.note || "")
  };
}

function maxDateStr(a, b) {
  const aa = String(a || "").slice(0, 10);
  const bb = String(b || "").slice(0, 10);

  if (!aa) return bb;
  if (!bb) return aa;

  return aa >= bb ? aa : bb;
}

function reportToNonNegInt(value) {
  const n = parseInt(String(value ?? "").replaceAll(",", "").trim(), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function sumReportCategoryMap(map) {
  return Object.values(map || {}).reduce((sum, v) => sum + Number(v || 0), 0);
}

/* =========================
   カレンダー記録追加 1画面モーダル
========================= */
function getReportRecordStore() {
  const stores = loadStores();
  return stores.find(s => String(s.id || "") === String(reportRecordModalState?.storeId || ""));
}

function getReportRecordCategoryHistory(storeId = "") {
  const stores = loadStores();
  const logs = loadLogs();
  const set = new Set();

  const addCat = value => {
    const cat = String(value || "").trim();
    if (cat) set.add(cat);
  };

  const selectedStore = stores.find(s => String(s.id || "") === String(storeId || ""));
  if (selectedStore) {
    addCat(selectedStore.defaultCategory);
    Object.keys(selectedStore.categoryCounts || {}).forEach(addCat);
  }

  stores.forEach(store => {
    addCat(store.defaultCategory);
    Object.keys(store.categoryCounts || {}).forEach(addCat);
  });

  logs.forEach(log => {
    if (log.type === "category") addCat(log.category);
  });

  const list = [...set];
  list.sort((a, b) => String(a).localeCompare(String(b), "ja"));

  return list.slice(0, 40);
}

function refreshReportRecordAvailableCategories() {
  if (!reportRecordModalState) return;

  const storeId = reportRecordModalState.storeId || "";
  reportRecordAvailableCategories = getReportRecordCategoryHistory(storeId);

  // デフォルトではカテゴリを自動選択しない
  // 店舗を選んだ後も、ユーザーがカテゴリをタップするまで未選択のままにする
}

function ensureReportRecordModal() {
  if (document.getElementById("reportRecordModal")) return;

  const modal = document.createElement("div");
  modal.id = "reportRecordModal";
  modal.className = "qtyCategoryModal";
  modal.innerHTML = `
    <div class="qtyCategoryCard reportRecordCard">
      <div id="reportRecordTitle" class="qtyCategoryTitle">記録追加</div>
      <div class="qtyCategorySub">
        店舗を選んで、訪問・成功・個数・カテゴリ・利益をまとめて入力できます
      </div>

      <div class="qtyCategorySectionTitle">店舗を選択</div>

      <input
        id="reportRecordStoreSearch"
        class="categoryTextInput"
        type="text"
        placeholder="店舗名 / 都道府県 / 住所で検索"
        oninput="renderReportRecordStoreSelectOptions()"
      >

      <div class="mt12">
        <select id="reportRecordStoreSelect" onchange="handleReportRecordStoreChange()"></select>
      </div>

      <div class="qtyCategorySectionTitle">記録内容</div>
      <div class="row2">
        <button
          id="reportRecordVisitBtn"
          type="button"
          class="primaryBtn"
          onclick="toggleReportRecordVisit()"
        >訪問 +1</button>

        <button
          id="reportRecordSuccessBtn"
          type="button"
          class="primaryBtn"
          onclick="toggleReportRecordSuccess()"
        >成功 +1</button>
      </div>

      <div class="qtyCategorySectionTitle">合計個数を選択</div>
      <div id="reportInlineQtyQuickWrap" class="qtyQuickButtons"></div>

      <div class="qtyManualRow">
        <input
          id="reportQtyManualInput"
          class="qtyManualInput"
          type="number"
          min="1"
          step="1"
          placeholder="5以上はここに入力"
        >
        <button type="button" class="qtyManualBtn" onclick="applyReportInlineManualQty()">
          手入力反映
        </button>
      </div>

      <div class="qtySelectedBox">
        合計個数: <span id="reportInlineQtySelectedValue">1</span>個
      </div>

      <div class="qtyCategorySectionTitle">履歴カテゴリ</div>
      <div id="reportInlineCategoryChipWrap" class="categoryChipWrap"></div>

      <div class="qtyCategorySectionTitle">新しいカテゴリを追加</div>
      <div class="categoryAddRow">
        <input
          id="reportQtyNewCategoryInput"
          class="categoryTextInput"
          type="text"
          placeholder="新しいカテゴリ名を入力"
        >
        <button type="button" class="categoryAddBtn" onclick="addReportInlineNewCategory()">
          追加
        </button>
      </div>

      <div class="qtyCategorySectionTitle">カテゴリごとの個数</div>
      <div id="reportInlineCategoryCountEditor" class="qtyCategoryCountEditor"></div>

      <div class="qtyRemainPanel" id="reportInlineRemainPanel">
        <div class="qtyRemainLabel">残り</div>
        <div class="qtyRemainValue" id="reportInlineRemainValue">1</div>
        <div class="qtyRemainUnit">個</div>
      </div>

      <div class="qtySelectedBox qtyCategoryTotalCheck" id="reportInlineCategoryTotalCheck">
        入力合計: <span id="reportInlineAssignedTotal">0</span> /
        <span id="reportInlineAssignedTarget">1</span>個
      </div>

      <div class="qtyCategorySectionTitle">利益入力</div>

      <div id="reportInlineProfitQuickWrap" class="qtyQuickButtons"></div>

      <div class="qtyManualRow">
        <input
          id="reportQtyProfitInput"
          class="qtyManualInput"
          type="number"
          min="0"
          step="100"
          value="0"
          placeholder="利益を入力"
          oninput="syncReportInlineProfitInput()"
        >
        <button type="button" class="qtyManualBtn" onclick="applyReportInlineProfitInput()">
          利益反映
        </button>
      </div>

      <div class="qtySelectedBox">
        利益: <span id="reportInlineProfitValue">0</span>円
      </div>

      <div class="categoryPickerActions">
        <button type="button" class="ghostBtn" onclick="closeReportRecordModal()">キャンセル</button>
        <button type="button" class="primaryBtn" onclick="saveReportRecordWithItems()">保存</button>
      </div>

      <div class="mt8">
        <button
          type="button"
          class="ghostBtn"
          style="width:100%;"
          onclick="saveReportRecordVisitOnly()"
        >
          仕入れなしで訪問のみ保存
        </button>
      </div>
    </div>
  `;

  modal.addEventListener("click", e => {
    if (e.target === modal) closeReportRecordModal();
  });

  document.body.appendChild(modal);
}

function openAddDayRecord(dayStr) {
  openReportRecordModal(dayStr);
}

function openReportRecordModal(dayStr) {
  const stores = loadStores();

  if (!stores.length) {
    alert("店舗が登録されていません。");
    return;
  }

  ensureReportRecordModal();

  reportRecordModalState = {
    day: String(dayStr || todayStr()),
    storeId: "",
    visit: true,
    success: true,
    qty: 1,
    categoryMap: {},
    profit: 0
  };

  reportRecordAvailableCategories = getReportRecordCategoryHistory("");

  const title = document.getElementById("reportRecordTitle");
  if (title) {
    title.textContent = `${reportRecordModalState.day} に記録追加`;
  }

  const searchEl = document.getElementById("reportRecordStoreSearch");
  const manualQtyEl = document.getElementById("reportQtyManualInput");
  const newCatEl = document.getElementById("reportQtyNewCategoryInput");
  const profitEl = document.getElementById("reportQtyProfitInput");

  if (searchEl) searchEl.value = "";
  if (manualQtyEl) manualQtyEl.value = "";
  if (newCatEl) newCatEl.value = "";
  if (profitEl) profitEl.value = "0";

  renderReportRecordStoreSelectOptions();
  renderReportRecordMainButtons();
  renderReportInlineAll();

  const modal = document.getElementById("reportRecordModal");
  if (modal) modal.classList.add("show");
}

function closeReportRecordModal() {
  const modal = document.getElementById("reportRecordModal");
  if (modal) modal.classList.remove("show");

  reportRecordModalState = null;
  reportRecordAvailableCategories = [];
}

function getFilteredReportRecordStores() {
  const stores = loadStores();
  const keyword = String(
    document.getElementById("reportRecordStoreSearch")?.value || ""
  ).trim().toLowerCase();

  const filtered = stores.filter(store => {
    if (!keyword) return true;

    const name = String(store.name || "").toLowerCase();
    const pref = String(store.pref || "").toLowerCase();
    const address = String(store.address || "").toLowerCase();

    return (
      name.includes(keyword) ||
      pref.includes(keyword) ||
      address.includes(keyword)
    );
  });

  return filtered.sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "ja")
  );
}

function renderReportRecordStoreSelectOptions() {
  if (!reportRecordModalState) return;

  const select = document.getElementById("reportRecordStoreSelect");
  if (!select) return;

  const filtered = getFilteredReportRecordStores();

  if (!filtered.length) {
    select.innerHTML = `<option value="">該当する店舗がありません</option>`;
    reportRecordModalState.storeId = "";
    reportRecordModalState.categoryMap = {};
    reportRecordAvailableCategories = getReportRecordCategoryHistory("");
    renderReportRecordStoreInfo();
    renderReportInlineAll();
    return;
  }

  const currentId = String(reportRecordModalState.storeId || "");
  const hasCurrent = filtered.some(s => String(s.id || "") === currentId);

  if (currentId && !hasCurrent) {
    reportRecordModalState.storeId = "";
    reportRecordModalState.categoryMap = {};
  }

  select.innerHTML =
    `<option value="">店舗を選択してください</option>` +
    filtered.map(store => {
      const name = String(store.name || "店舗名なし");
      const pref = String(store.pref || "");
      return `<option value="${escapeHtml(String(store.id || ""))}">${escapeHtml(name)}${pref ? `（${escapeHtml(pref)}）` : ""}</option>`;
    }).join("");

  select.value = String(reportRecordModalState.storeId || "");

  refreshReportRecordAvailableCategories();
  renderReportRecordStoreInfo();
  renderReportInlineAll();
}

function handleReportRecordStoreChange() {
  if (!reportRecordModalState) return;

  const select = document.getElementById("reportRecordStoreSelect");
  if (!select) return;

  reportRecordModalState.storeId = String(select.value || "");
  reportRecordModalState.categoryMap = {};

  refreshReportRecordAvailableCategories();
  renderReportRecordStoreInfo();
  renderReportInlineAll();
}

function renderReportRecordStoreInfo() {
  // 店舗選択欄の下に表示していた「店舗名・住所プレビュー」は非表示にしています。
}

function renderReportRecordMainButtons() {
  if (!reportRecordModalState) return;

  const visitBtn = document.getElementById("reportRecordVisitBtn");
  const successBtn = document.getElementById("reportRecordSuccessBtn");

  if (visitBtn) {
    visitBtn.className = reportRecordModalState.visit ? "primaryBtn" : "ghostBtn";
    visitBtn.textContent = reportRecordModalState.visit ? "訪問 +1" : "訪問なし";
  }

  if (successBtn) {
    successBtn.className = reportRecordModalState.success ? "primaryBtn" : "ghostBtn";
    successBtn.textContent = reportRecordModalState.success ? "成功 +1" : "成功なし";
  }
}

function toggleReportRecordVisit() {
  if (!reportRecordModalState) return;

  reportRecordModalState.visit = !reportRecordModalState.visit;

  if (!reportRecordModalState.visit && reportRecordModalState.success) {
    reportRecordModalState.success = false;
  }

  renderReportRecordMainButtons();
}

function toggleReportRecordSuccess() {
  if (!reportRecordModalState) return;

  reportRecordModalState.success = !reportRecordModalState.success;

  if (reportRecordModalState.success) {
    reportRecordModalState.visit = true;
  }

  renderReportRecordMainButtons();
}

/* =========================
   1画面内：個数・カテゴリ・利益入力
========================= */
function renderReportInlineAll() {
  renderReportInlineQtyQuickButtons();
  renderReportInlineQtyValues();
  renderReportInlineCategoryChips();
  renderReportInlineCategoryCountEditor();
  renderReportInlineAssignedSummary();
  renderReportInlineProfitQuickButtons();
  renderReportInlineProfitValue();
}

function renderReportInlineQtyQuickButtons() {
  const wrap = document.getElementById("reportInlineQtyQuickWrap");
  if (!wrap || !reportRecordModalState) return;

  const currentQty = Number(reportRecordModalState.qty || 1);

  wrap.innerHTML = [1, 2, 3, 4, 5].map(n => `
    <button
      type="button"
      class="qtyQuickBtn ${currentQty === n ? "active" : ""}"
      onclick="setReportInlineQty(${n})"
    >${n}</button>
  `).join("");
}

function renderReportInlineQtyValues() {
  if (!reportRecordModalState) return;

  const qty = Number(reportRecordModalState.qty || 1);

  const selectedEl = document.getElementById("reportInlineQtySelectedValue");
  const targetEl = document.getElementById("reportInlineAssignedTarget");

  if (selectedEl) selectedEl.textContent = String(qty);
  if (targetEl) targetEl.textContent = String(qty);
}

function setReportInlineQty(n) {
  if (!reportRecordModalState) return;

  const nextQty = Math.max(1, reportToNonNegInt(n || 1));
  reportRecordModalState.qty = nextQty;

  const keys = Object.keys(reportRecordModalState.categoryMap || {});
  if (keys.length === 1) {
    reportRecordModalState.categoryMap[keys[0]] = nextQty;
  }

  renderReportInlineAll();
}

function applyReportInlineManualQty() {
  const input = document.getElementById("reportQtyManualInput");
  if (!input || !reportRecordModalState) return;

  const qty = reportToNonNegInt(input.value);
  if (qty < 1) {
    alert("1以上の個数を入力してください。");
    return;
  }

  setReportInlineQty(qty);
}

function renderReportInlineCategoryChips() {
  const wrap = document.getElementById("reportInlineCategoryChipWrap");
  if (!wrap || !reportRecordModalState) return;

  if (!reportRecordAvailableCategories.length) {
    wrap.innerHTML = `<div class="qtyCategoryEmpty">カテゴリ履歴がありません。新しいカテゴリを追加してください。</div>`;
    return;
  }

  wrap.innerHTML = reportRecordAvailableCategories.map(cat => `
    <button
      type="button"
      class="categoryChip ${reportRecordModalState.categoryMap[cat] ? "active" : ""}"
      data-cat="${escapeHtml(cat)}"
      onclick="toggleReportInlineCategoryFromElement(this)"
    >
      ${escapeHtml(cat)}
    </button>
  `).join("");
}

function toggleReportInlineCategoryFromElement(el) {
  if (!reportRecordModalState || !el) return;

  const cat = String(el.getAttribute("data-cat") || "").trim();
  if (!cat) return;

  if (reportRecordModalState.categoryMap[cat]) {
    delete reportRecordModalState.categoryMap[cat];
  } else {
    const currentAssigned = sumReportCategoryMap(reportRecordModalState.categoryMap);
    const remain = Math.max(1, Number(reportRecordModalState.qty || 1) - currentAssigned);
    reportRecordModalState.categoryMap[cat] = remain;
  }

  renderReportInlineAll();
}

function addReportInlineNewCategory() {
  if (!reportRecordModalState) return;

  const input = document.getElementById("reportQtyNewCategoryInput");
  if (!input) return;

  const cat = String(input.value || "").trim();
  if (!cat) return;

  if (!reportRecordAvailableCategories.includes(cat)) {
    reportRecordAvailableCategories.unshift(cat);
  }

  if (!reportRecordModalState.categoryMap[cat]) {
    const currentAssigned = sumReportCategoryMap(reportRecordModalState.categoryMap);
    const remain = Math.max(1, Number(reportRecordModalState.qty || 1) - currentAssigned);
    reportRecordModalState.categoryMap[cat] = remain;
  }

  input.value = "";
  renderReportInlineAll();
}

function renderReportInlineCategoryCountEditor() {
  const wrap = document.getElementById("reportInlineCategoryCountEditor");
  if (!wrap || !reportRecordModalState) return;

  const keys = Object.keys(reportRecordModalState.categoryMap || {});
  if (!keys.length) {
    wrap.innerHTML = `<div class="qtyCategoryEmpty">カテゴリを選択してください</div>`;
    return;
  }

  wrap.innerHTML = keys.map(cat => {
    const qty = Math.max(0, Number(reportRecordModalState.categoryMap[cat] || 0));
    return `
      <div class="qtyCategoryCountRow">
        <div class="qtyCategoryCountName">${escapeHtml(cat)}</div>
        <div class="qtyStepper">
          <button
            type="button"
            class="qtyStepBtn minus"
            data-cat="${escapeHtml(cat)}"
            onclick="changeReportInlineCategoryCountFromElement(this, -1)"
          >−</button>
          <div class="qtyStepValue">${qty}</div>
          <button
            type="button"
            class="qtyStepBtn plus"
            data-cat="${escapeHtml(cat)}"
            onclick="changeReportInlineCategoryCountFromElement(this, 1)"
          >＋</button>
        </div>
      </div>
    `;
  }).join("");
}

function changeReportInlineCategoryCountFromElement(el, delta) {
  if (!reportRecordModalState || !el) return;

  const cat = String(el.getAttribute("data-cat") || "").trim();
  if (!cat) return;

  const current = Math.max(0, Number(reportRecordModalState.categoryMap[cat] || 0));
  const next = Math.max(0, current + Number(delta || 0));

  if (next <= 0) {
    delete reportRecordModalState.categoryMap[cat];
  } else {
    reportRecordModalState.categoryMap[cat] = next;
  }

  renderReportInlineAll();
}

function renderReportInlineAssignedSummary() {
  if (!reportRecordModalState) return;

  const qty = Number(reportRecordModalState.qty || 1);
  const total = sumReportCategoryMap(reportRecordModalState.categoryMap);
  const remain = qty - total;

  const remainPanel = document.getElementById("reportInlineRemainPanel");
  const remainValue = document.getElementById("reportInlineRemainValue");
  const totalEl = document.getElementById("reportInlineAssignedTotal");
  const totalCheck = document.getElementById("reportInlineCategoryTotalCheck");

  if (remainValue) remainValue.textContent = String(remain);
  if (totalEl) totalEl.textContent = String(total);

  if (remainPanel) {
    remainPanel.classList.remove("is-ok", "is-over", "is-under");
    if (remain === 0) remainPanel.classList.add("is-ok");
    else if (remain < 0) remainPanel.classList.add("is-over");
    else remainPanel.classList.add("is-under");
  }

  if (totalCheck) {
    totalCheck.classList.remove("is-ok", "is-over", "is-under");
    if (remain === 0) totalCheck.classList.add("is-ok");
    else if (remain < 0) totalCheck.classList.add("is-over");
    else totalCheck.classList.add("is-under");
  }
}

function renderReportInlineProfitQuickButtons() {
  const wrap = document.getElementById("reportInlineProfitQuickWrap");
  if (!wrap || !reportRecordModalState) return;

  wrap.innerHTML = [1000, 3000, 5000, 10000].map(amount => `
    <button
      type="button"
      class="qtyQuickBtn profitQuickBtn"
      onclick="addReportInlineQuickProfit(${amount})"
    >${amount}</button>
  `).join("");
}

function addReportInlineQuickProfit(amount) {
  if (!reportRecordModalState) return;

  reportRecordModalState.profit =
    Number(reportRecordModalState.profit || 0) + reportToNonNegInt(amount || 0);

  const input = document.getElementById("reportQtyProfitInput");
  if (input) input.value = String(reportRecordModalState.profit);

  renderReportInlineProfitValue();
}

function syncReportInlineProfitInput() {
  if (!reportRecordModalState) return;

  const input = document.getElementById("reportQtyProfitInput");
  if (!input) return;

  reportRecordModalState.profit = reportToNonNegInt(input.value);
  renderReportInlineProfitValue();
}

function applyReportInlineProfitInput() {
  if (!reportRecordModalState) return;

  const input = document.getElementById("reportQtyProfitInput");
  if (!input) return;

  reportRecordModalState.profit = reportToNonNegInt(input.value);
  input.value = String(reportRecordModalState.profit);
  renderReportInlineProfitValue();
}

function renderReportInlineProfitValue() {
  const valueEl = document.getElementById("reportInlineProfitValue");
  if (valueEl) {
    valueEl.textContent = Number(reportRecordModalState?.profit || 0).toLocaleString();
  }
}

/* =========================
   カレンダーから記録追加・削除
========================= */
function buildReportRecordItemPayload() {
  if (!reportRecordModalState) {
    throw new Error("記録データがありません。");
  }

  const qty = Math.max(1, reportToNonNegInt(reportRecordModalState.qty || 1));
  const profit = reportToNonNegInt(reportRecordModalState.profit || 0);

  const categoryMap = {};
  Object.entries(reportRecordModalState.categoryMap || {}).forEach(([cat, rawQty]) => {
    const name = String(cat || "").trim();
    const n = reportToNonNegInt(rawQty || 0);
    if (name && n > 0) {
      categoryMap[name] = n;
    }
  });

  if (!Object.keys(categoryMap).length) {
    throw new Error("カテゴリを選択してください。");
  }

  const total = sumReportCategoryMap(categoryMap);
  if (total !== qty) {
    throw new Error(`カテゴリ個数の合計(${total})と合計個数(${qty})を一致させてください。`);
  }

  return { qty, profit, categoryMap };
}

function saveReportRecordWithItems() {
  if (!reportRecordModalState) return;

  const store = getReportRecordStore();
  if (!store) {
    alert("店舗を選択してください。");
    return;
  }

  let payload;
  try {
    payload = buildReportRecordItemPayload();
  } catch (e) {
    alert(e?.message || "入力内容を確認してください。");
    return;
  }

  const categoryText = Object.entries(payload.categoryMap)
    .map(([cat, qty]) => `${cat}:${qty}`)
    .join(" / ");

  const ok = confirm(
    [
      `${reportRecordModalState.day} に記録を追加します。`,
      "",
      `店舗：${store.name || "店舗名なし"}`,
      `訪問：${reportRecordModalState.visit ? "+1" : "なし"}`,
      `成功：${reportRecordModalState.success ? "+1" : "なし"}`,
      `個数：${payload.qty}個`,
      `カテゴリ：${categoryText}`,
      `利益：${yen(payload.profit)}`,
      "",
      "この内容で保存しますか？"
    ].join("\n")
  );

  if (!ok) return;

  const saved = addCalendarRecordToStoreAndLogs(reportRecordModalState.day, {
    storeId: store.id,
    visit: reportRecordModalState.visit || reportRecordModalState.success,
    success: reportRecordModalState.success,
    items: payload.qty,
    profit: payload.profit,
    categoryMap: payload.categoryMap
  });

  if (!saved) return;

  const dayStr = reportRecordModalState.day;

  closeReportRecordModal();

  alert("記録を追加しました。店舗カードにも反映されます。");

  bootReport();
  showDayDetail(dayStr);
}

function saveReportRecordVisitOnly() {
  if (!reportRecordModalState) return;

  const store = getReportRecordStore();
  if (!store) {
    alert("店舗を選択してください。");
    return;
  }

  const ok = confirm(
    [
      `${reportRecordModalState.day} に訪問記録を追加します。`,
      "",
      `店舗：${store.name || "店舗名なし"}`,
      `訪問：+1`,
      `成功：なし`,
      `個数：0個`,
      `利益：0円`,
      "",
      "この内容で保存しますか？"
    ].join("\n")
  );

  if (!ok) return;

  const saved = addCalendarRecordToStoreAndLogs(reportRecordModalState.day, {
    storeId: store.id,
    visit: true,
    success: false,
    items: 0,
    profit: 0,
    categoryMap: {}
  });

  if (!saved) return;

  const dayStr = reportRecordModalState.day;

  closeReportRecordModal();

  alert("訪問記録を追加しました。店舗カードにも反映されます。");

  bootReport();
  showDayDetail(dayStr);
}

function addCalendarRecordToStoreAndLogs(dayStr, payload) {
  const stores = loadStores();
  const logs = loadLogs();

  const storeId = String(payload.storeId || "");
  const store = stores.find(s => String(s.id || "") === storeId);

  if (!store) {
    alert("店舗が見つかりませんでした。");
    return false;
  }

  const visit = !!payload.visit;
  const success = !!payload.success;
  const items = Math.max(0, Number(payload.items || 0));
  const profit = Math.max(0, Number(payload.profit || 0));
  const categoryMap = payload.categoryMap || {};
  const note = "カレンダーから追加";

  if (visit) {
    logs.push(normalizeLog({
      id: ensureLogId(),
      storeId,
      type: "visit",
      delta: 1,
      date: dayStr,
      note
    }));

    store.visits = Number(store.visits || 0) + 1;
  }

  if (success) {
    logs.push(normalizeLog({
      id: ensureLogId(),
      storeId,
      type: "success",
      delta: 1,
      date: dayStr,
      note
    }));

    store.buyDays = Number(store.buyDays || 0) + 1;

    if (Number(store.buyDays || 0) > Number(store.visits || 0)) {
      store.visits = Number(store.buyDays || 0);
    }
  }

  if (items > 0) {
    logs.push(normalizeLog({
      id: ensureLogId(),
      storeId,
      type: "items",
      delta: items,
      date: dayStr,
      note
    }));

    store.items = Number(store.items || 0) + items;

    if (!store.categoryCounts || typeof store.categoryCounts !== "object") {
      store.categoryCounts = {};
    }

    Object.entries(categoryMap).forEach(([cat, qty]) => {
      const name = String(cat || "").trim();
      const n = Number(qty || 0);
      if (!name || n <= 0) return;

      logs.push(normalizeLog({
        id: ensureLogId(),
        storeId,
        type: "category",
        delta: n,
        date: dayStr,
        category: name,
        note
      }));

      store.categoryCounts[name] = Number(store.categoryCounts[name] || 0) + n;
    });

    const firstCategory = Object.keys(categoryMap)[0];
    if (firstCategory) {
      store.defaultCategory = firstCategory;
    }
  }

  if (profit > 0) {
    logs.push(normalizeLog({
      id: ensureLogId(),
      storeId,
      type: "profit",
      delta: profit,
      date: dayStr,
      note
    }));

    store.profit = Number(store.profit || 0) + profit;
  }

  if (visit || success || items > 0 || profit > 0) {
    store.lastVisitDate = maxDateStr(store.lastVisitDate, dayStr);
  }

  saveReportData(stores, logs);
  return true;
}

function recalcStoreLastVisitDate(store) {
  if (!store?.id) return;

  const logs = loadLogs();
  const storeId = String(store.id || "");

  const visitDates = logs
    .filter(log => String(log.storeId || "") === storeId)
    .filter(log => log.type === "visit" || log.type === "success" || log.type === "items")
    .map(log => ymd(log.date))
    .filter(Boolean)
    .sort();

  store.lastVisitDate = visitDates.length ? visitDates[visitDates.length - 1] : "";
}

function subtractStoreValuesFromLogs(store, targetLogs) {
  if (!store || !Array.isArray(targetLogs)) return;

  targetLogs.forEach(log => {
    const delta = Number(log.delta || 0);

    if (log.type === "visit") {
      store.visits = Math.max(0, Number(store.visits || 0) - delta);
    }

    if (log.type === "success") {
      store.buyDays = Math.max(0, Number(store.buyDays || 0) - delta);
    }

    if (log.type === "items") {
      store.items = Math.max(0, Number(store.items || 0) - delta);
    }

    if (log.type === "profit" || log.type === "profit_adjust") {
      store.profit = Math.max(0, Number(store.profit || 0) - delta);
    }

    if (log.type === "category" && log.category) {
      const cat = String(log.category || "").trim();
      if (!cat) return;

      if (!store.categoryCounts || typeof store.categoryCounts !== "object") {
        store.categoryCounts = {};
      }

      const current = Number(store.categoryCounts[cat] || 0);
      const next = Math.max(0, current - delta);

      if (next <= 0) {
        delete store.categoryCounts[cat];
      } else {
        store.categoryCounts[cat] = next;
      }
    }
  });

  if (Number(store.buyDays || 0) > Number(store.visits || 0)) {
    store.visits = Number(store.buyDays || 0);
  }
}

function deleteStoreDayRecords(dayStr, storeId) {
  const stores = loadStores();
  const logs = loadLogs();

  const targetStoreId = String(storeId || "");
  const store = stores.find(s => String(s.id || "") === targetStoreId);

  if (!store) {
    alert("店舗が見つかりませんでした。");
    return;
  }

  const removableTypes = ["visit", "success", "items", "category", "profit", "profit_adjust"];

  const targetLogs = logs.filter(log =>
    ymd(log.date) === dayStr &&
    String(log.storeId || "") === targetStoreId &&
    removableTypes.includes(log.type)
  );

  if (!targetLogs.length) {
    alert("削除できる記録がありません。");
    return;
  }

  const summary = targetLogs.reduce((acc, log) => {
    const delta = Number(log.delta || 0);

    if (log.type === "visit") acc.visits += delta;
    if (log.type === "success") acc.success += delta;
    if (log.type === "items") acc.items += delta;
    if (log.type === "profit" || log.type === "profit_adjust") acc.profit += delta;

    if (log.type === "category" && log.category) {
      const cat = String(log.category || "").trim();
      if (cat) {
        acc.categories[cat] = (acc.categories[cat] || 0) + delta;
      }
    }

    return acc;
  }, {
    visits: 0,
    success: 0,
    items: 0,
    profit: 0,
    categories: {}
  });

  const categoryText = Object.entries(summary.categories)
    .filter(([, qty]) => Number(qty) > 0)
    .map(([cat, qty]) => `${cat}:${qty}`)
    .join(" / ") || "なし";

  const ok = confirm(
    [
      `${dayStr} の記録を削除します。`,
      "",
      `店舗：${store.name || "店舗名なし"}`,
      `訪問：${summary.visits}回`,
      `成功：${summary.success}回`,
      `個数：${summary.items}個`,
      `カテゴリ：${categoryText}`,
      `利益：${yen(summary.profit)}`,
      "",
      "この日のこの店舗の記録をまとめて削除します。",
      "店舗カードの数字にも反映されます。",
      "",
      "よろしいですか？"
    ].join("\n")
  );

  if (!ok) return;

  const targetLogIds = new Set(targetLogs.map(log => String(log.id || "")));

  const nextLogs = logs.filter(log => {
    const id = String(log.id || "");

    if (id && targetLogIds.has(id)) {
      return false;
    }

    return !(
      ymd(log.date) === dayStr &&
      String(log.storeId || "") === targetStoreId &&
      removableTypes.includes(log.type)
    );
  });

  subtractStoreValuesFromLogs(store, targetLogs);
  saveLogs(nextLogs);
  invalidateReportCache();
  recalcStoreLastVisitDate(store);
  saveReportData(stores, nextLogs);

  alert("この日の記録を削除しました。店舗カードにも反映されます。");

  bootReport();
  showDayDetail(dayStr);
}

/* =========================
   月・期間選択
========================= */
function renderMonthPicker(logs) {
  const selectEl = document.getElementById("monthPicker");
  const rangeWrap = document.getElementById("reportRangeButtons");
  const currentMonthBtn = document.getElementById("goCurrentMonthBtn");
  if (!selectEl) return;

  const months = getAvailableMonths(logs);
  if (!selectedMonth) selectedMonth = months[0] || currentMonthStr();

  selectEl.innerHTML = months
    .map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
    .join("");

  selectEl.value = selectedMonth;

  if (currentMonthBtn) {
    const isCurrentMonth = selectedMonth === currentMonthStr() && selectedRangeMode === "month";
    currentMonthBtn.className = isCurrentMonth ? "primaryBtn" : "ghostBtn";
  }

  if (rangeWrap) {
    rangeWrap.innerHTML = `
      <button class="${selectedRangeMode === "3m" ? "primaryBtn" : "ghostBtn"}" onclick="changeReportRange('3m')">3か月</button>
      <button class="${selectedRangeMode === "6m" ? "primaryBtn" : "ghostBtn"}" onclick="changeReportRange('6m')">半年</button>
      <button class="${selectedRangeMode === "12m" ? "primaryBtn" : "ghostBtn"}" onclick="changeReportRange('12m')">1年</button>
      <button class="${selectedRangeMode === "total" ? "primaryBtn" : "ghostBtn"}" onclick="changeReportRange('total')">トータル</button>
    `;
  }
}

function changeReportMonth(month) {
  selectedMonth = month;
  selectedDay = null;
  selectedRangeMode = "month";
  bootReport();
}

function goCurrentMonth() {
  selectedMonth = currentMonthStr();
  selectedDay = null;
  selectedRangeMode = "month";
  bootReport();
}

function changeReportRange(mode) {
  const allowed = ["month", "3m", "6m", "12m", "total"];
  selectedRangeMode = allowed.includes(mode) ? mode : "month";
  selectedDay = null;
  bootReport();
}

function getRangeLabel(mode, baseMonth) {
  if (mode === "3m") return `直近3か月（〜${baseMonth}）`;
  if (mode === "6m") return `直近6か月（〜${baseMonth}）`;
  if (mode === "12m") return `直近1年（〜${baseMonth}）`;
  if (mode === "total") return "トータル";
  return baseMonth;
}

/* =========================
   利益修正ログ
========================= */
function getBaseStoreDayProfit(dayStr, storeId, logs) {
  return (logs || []).reduce((sum, log) => {
    if (ymd(log.date) !== dayStr) return sum;
    if (String(log.storeId || "") !== String(storeId)) return sum;
    if (log.type !== "profit") return sum;
    return sum + Number(log.delta || 0);
  }, 0);
}

function getAdjustStoreDayProfit(dayStr, storeId, logs) {
  return (logs || []).reduce((sum, log) => {
    if (ymd(log.date) !== dayStr) return sum;
    if (String(log.storeId || "") !== String(storeId)) return sum;
    if (log.type !== "profit_adjust") return sum;
    return sum + Number(log.delta || 0);
  }, 0);
}

function saveStoreDayProfitCorrection(dayStr, storeId, nextProfit) {
  const stores = loadStores();
  const logs = loadLogs();
  const baseProfit = getBaseStoreDayProfit(dayStr, storeId, logs);
  const adjustProfit = getAdjustStoreDayProfit(dayStr, storeId, logs);
  const currentShown = baseProfit + adjustProfit;

  const nextValue = Number(nextProfit || 0);
  if (!Number.isFinite(nextValue) || nextValue < 0) {
    alert("0以上の数値を入力してください。");
    return false;
  }

  const diff = nextValue - currentShown;
  if (diff === 0) return false;

  logs.push(normalizeLog({
    id: ensureLogId(),
    storeId,
    type: "profit_adjust",
    delta: diff,
    date: dayStr,
    note: "日次利益修正"
  }));

  const store = stores.find(s => String(s.id || "") === String(storeId || ""));
  if (store) {
    store.profit = Math.max(0, Number(store.profit || 0) + diff);
  }

  saveReportData(stores, logs);
  return true;
}

function editStoreDayProfit(dayStr, storeId) {
  const stores = loadStores();
  const logs = loadLogs();
  const storeMap = getStoreMap(stores);
  const storeName = storeMap[String(storeId)]?.name || "不明な店舗";

  const baseProfit = getBaseStoreDayProfit(dayStr, storeId, logs);
  const adjustProfit = getAdjustStoreDayProfit(dayStr, storeId, logs);
  const currentShown = baseProfit + adjustProfit;

  const input = prompt(
    `${dayStr}\n${storeName}\n現在の利益: ${yen(currentShown)}\n修正後の利益を入力してください`,
    String(currentShown)
  );

  if (input === null) return;

  const nextValue = Number(String(input).replaceAll(",", "").trim());
  if (!Number.isFinite(nextValue) || nextValue < 0) {
    alert("0以上の数値を入力してください。");
    return;
  }

  const changed = saveStoreDayProfitCorrection(dayStr, storeId, nextValue);
  if (!changed) return;

  bootReport();
  showDayDetail(dayStr);
}

function buildDayStoreProfitRows(dayStr, logs, storeMap) {
  const grouped = {};

  (logs || []).forEach(log => {
    if (ymd(log.date) !== dayStr) return;
    const id = String(log.storeId || "");
    if (!id) return;
    if (log.type !== "profit" && log.type !== "profit_adjust") return;

    if (!grouped[id]) {
      grouped[id] = {
        id,
        name: storeMap[id]?.name || "不明な店舗",
        baseProfit: 0,
        adjustProfit: 0,
        profit: 0
      };
    }

    const delta = Number(log.delta || 0);

    if (log.type === "profit") {
      grouped[id].baseProfit += delta;
    } else if (log.type === "profit_adjust") {
      grouped[id].adjustProfit += delta;
    }

    grouped[id].profit = grouped[id].baseProfit + grouped[id].adjustProfit;
  });

  return Object.values(grouped).sort((a, b) => Number(b.profit || 0) - Number(a.profit || 0));
}

/* =========================
   カテゴリ集計
========================= */
function sortCategoryEntries(obj) {
  return Object.entries(obj)
    .filter(([, qty]) => Number(qty) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || String(a[0]).localeCompare(String(b[0]), "ja"));
}

function buildCategorySummaryFromLogs(logs) {
  const map = {};

  logs.forEach(log => {
    if (log.type !== "category") return;
    const cat = String(log.category || "").trim();
    if (!cat) return;
    map[cat] = (map[cat] || 0) + Number(log.delta || 0);
  });

  Object.keys(map).forEach(cat => {
    if (map[cat] <= 0) delete map[cat];
  });

  return sortCategoryEntries(map);
}

function buildCurrentStoreCategorySummary(stores) {
  const map = {};

  stores.forEach(store => {
    const cc = store.categoryCounts || {};
    let used = false;

    Object.entries(cc).forEach(([name, qty]) => {
      const key = String(name || "").trim();
      const n = Number(qty || 0);
      if (!key || n <= 0) return;
      used = true;
      map[key] = (map[key] || 0) + n;
    });

    const fallback = String(store.defaultCategory || "").trim();
    const items = Number(store.items || 0);
    if (!used && fallback && items > 0) {
      map[fallback] = (map[fallback] || 0) + items;
    }
  });

  return sortCategoryEntries(map);
}

function mergeCategorySummaries(primaryList, fallbackList) {
  const out = {};
  primaryList.forEach(([name, qty]) => {
    out[name] = Number(qty || 0);
  });
  fallbackList.forEach(([name, qty]) => {
    if (!(name in out)) out[name] = Number(qty || 0);
  });
  return sortCategoryEntries(out);
}

/* =========================
   データ構築
========================= */
function buildBundle(stores, logs, label) {
  const targetLogs = Array.isArray(logs) ? logs : [];
  const storeMap = getStoreMap(stores);

  let profit = 0;
  let visits = 0;
  let success = 0;
  let items = 0;

  const targetStoreIds = new Set();

  const daily = {};
  const perStore = {};

  targetLogs.forEach(log => {
    const date = ymd(log.date);
    const storeId = String(log.storeId || "").trim();
    const type = String(log.type || "");
    const delta = Number(log.delta || 0);

    const isMainActivityLog = [
      "profit",
      "profit_adjust",
      "visit",
      "success",
      "items"
    ].includes(type);

    if (storeId && isMainActivityLog) {
      targetStoreIds.add(storeId);
    }

    if (date && !daily[date]) {
      daily[date] = {
        profit: 0,
        visits: 0,
        success: 0,
        items: 0,
        categories: {},
        storeIds: new Set()
      };
    }

    if (storeId && !perStore[storeId]) {
      perStore[storeId] = {
        id: storeId,
        name: storeMap[storeId]?.name || "不明な店舗",
        pref: String(storeMap[storeId]?.pref || "").trim(),
        profit: 0,
        visits: 0,
        success: 0,
        items: 0,
        categories: {}
      };
    }

    if (type === "profit" || type === "profit_adjust") {
      profit += delta;
      if (daily[date]) daily[date].profit += delta;
      if (perStore[storeId]) perStore[storeId].profit += delta;
    }

    if (type === "visit") {
      visits += delta;
      if (daily[date]) daily[date].visits += delta;
      if (perStore[storeId]) perStore[storeId].visits += delta;
    }

    if (type === "success") {
      success += delta;
      if (daily[date]) daily[date].success += delta;
      if (perStore[storeId]) perStore[storeId].success += delta;
    }

    if (type === "items") {
      items += delta;
      if (daily[date]) daily[date].items += delta;
      if (perStore[storeId]) perStore[storeId].items += delta;
    }

    if (daily[date] && storeId && isMainActivityLog) {
      daily[date].storeIds.add(storeId);
    }

    if (type === "category" && log.category) {
      const cat = String(log.category).trim();
      if (cat) {
        if (daily[date]) {
          daily[date].categories[cat] = (daily[date].categories[cat] || 0) + delta;
        }
        if (perStore[storeId]) {
          perStore[storeId].categories[cat] = (perStore[storeId].categories[cat] || 0) + delta;
        }
      }
    }
  });

  Object.keys(daily).forEach(date => {
    const day = daily[date];

    day.profit = Number(day.profit || 0);
    day.visits = Math.max(0, Number(day.visits || 0));
    day.success = Math.max(0, Number(day.success || 0));
    day.items = Math.max(0, Number(day.items || 0));

    Object.keys(day.categories || {}).forEach(cat => {
      if (Number(day.categories[cat] || 0) <= 0) {
        delete day.categories[cat];
      }
    });
  });

  const activeDayCount = Object.values(daily).filter(day => {
    const profit = Number(day.profit || 0);
    const visits = Number(day.visits || 0);
    const success = Number(day.success || 0);
    const items = Number(day.items || 0);

    return (
      profit !== 0 ||
      visits > 0 ||
      success > 0 ||
      items > 0
    );
  }).length;

  const categoriesFromLogs = buildCategorySummaryFromLogs(targetLogs);
  const storeCurrentCategories = buildCurrentStoreCategorySummary(stores);
  const mergedCategories =
    label === "トータル"
      ? mergeCategorySummaries(categoriesFromLogs, storeCurrentCategories)
      : categoriesFromLogs;

  const summary = {
    label,
    registeredStoreCount: stores.length,
    activeStoreCount: targetStoreIds.size,
    activeDayCount,
    profit,
    visits: Math.max(0, visits),
    success: Math.max(0, success),
    items: Math.max(0, items),
    rate: visits > 0 ? (success / visits) * 100 : 0,
    categories: mergedCategories,
    profitPerStore: safeDivide(profit, targetStoreIds.size),
    profitPerVisit: safeDivide(profit, visits),
    profitPerSuccess: safeDivide(profit, success),
    profitPerDay: safeDivide(profit, activeDayCount)
  };

  const topLists = buildTopListsFromStoreStats(Object.values(perStore));
  const prefStats = buildPrefStats(stores, perStore);

  return {
    logs: targetLogs,
    summary,
    daily,
    perStore,
    topLists,
    categories: mergedCategories,
    prefStats
  };
}

function getMonthBundle(stores, logs, targetMonth) {
  const key = targetMonth;
  if (cachedMonthData.has(key)) return cachedMonthData.get(key);

  const monthLogs = logs.filter(l => ym(l.date) === targetMonth);
  const bundle = buildBundle(stores, monthLogs, targetMonth);
  cachedMonthData.set(key, bundle);
  return bundle;
}

function getTotalBundle(stores, logs) {
  if (cachedTotalData) return cachedTotalData;
  cachedTotalData = buildBundle(stores, logs, "トータル");
  return cachedTotalData;
}

function getRangeBundle(stores, logs, mode, baseMonth) {
  if (mode === "total") {
    return getTotalBundle(stores, logs);
  }

  if (mode === "month") {
    return getMonthBundle(stores, logs, baseMonth);
  }

  let count = 1;
  if (mode === "3m") count = 3;
  if (mode === "6m") count = 6;
  if (mode === "12m") count = 12;

  const months = getMonthsInRange(baseMonth, count);
  const filteredLogs = logs.filter(l => months.includes(ym(l.date)));
  return buildBundle(stores, filteredLogs, getRangeLabel(mode, baseMonth));
}

function buildTopListsFromStoreStats(storeStats) {
  const normalized = storeStats.map(stat => {
    const visits = Number(stat.visits || 0);
    const success = Number(stat.success || 0);
    const profit = Number(stat.profit || 0);

    return {
      ...stat,
      expected: visits > 0 ? profit / visits : 0,
      rate: visits > 0 ? (success / visits) * 100 : 0
    };
  });

  return {
    expected: [...normalized]
      .sort((a, b) => b.expected - a.expected)
      .slice(0, 5),
    rate: [...normalized]
      .filter(x => Number(x.visits || 0) > 0)
      .sort((a, b) => b.rate - a.rate || b.success - a.success)
      .slice(0, 5),
    profit: [...normalized]
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 5)
  };
}

/* =========================
   都道府県別集計
========================= */
function buildPrefStats(stores, perStore) {
  const prefMap = {};

  stores.forEach(store => {
    const pref = String(store.pref || "").trim();
    if (!pref) return;

    if (!prefMap[pref]) {
      prefMap[pref] = {
        pref,
        registeredStoreCount: 0,
        activeStoreCount: 0,
        profit: 0,
        visits: 0,
        success: 0,
        items: 0,
        rate: 0,
        expected: 0,
        stores: []
      };
    }
    prefMap[pref].registeredStoreCount += 1;
  });

  Object.values(perStore).forEach(stat => {
    const pref = String(stat.pref || "").trim();
    if (!pref) return;

    if (!prefMap[pref]) {
      prefMap[pref] = {
        pref,
        registeredStoreCount: 0,
        activeStoreCount: 0,
        profit: 0,
        visits: 0,
        success: 0,
        items: 0,
        rate: 0,
        expected: 0,
        stores: []
      };
    }

    prefMap[pref].activeStoreCount += 1;
    prefMap[pref].profit += Number(stat.profit || 0);
    prefMap[pref].visits += Number(stat.visits || 0);
    prefMap[pref].success += Number(stat.success || 0);
    prefMap[pref].items += Number(stat.items || 0);
    prefMap[pref].stores.push({
      id: stat.id,
      name: stat.name,
      profit: Number(stat.profit || 0),
      visits: Number(stat.visits || 0),
      success: Number(stat.success || 0),
      items: Number(stat.items || 0)
    });
  });

  return Object.values(prefMap)
    .map(x => {
      const visits = Number(x.visits || 0);
      const success = Number(x.success || 0);
      const profit = Number(x.profit || 0);
      return {
        ...x,
        rate: visits > 0 ? (success / visits) * 100 : 0,
        expected: visits > 0 ? profit / visits : 0,
        stores: [...x.stores].sort((a, b) => b.profit - a.profit)
      };
    })
    .filter(x => x.pref)
    .sort((a, b) => b.expected - a.expected || b.profit - a.profit);
}

function getCurrentPrefBundle() {
  const stores = loadStores();
  const logs = loadLogs();
  const baseMonth = selectedMonth || currentMonthStr();
  return getRangeBundle(stores, logs, selectedRangeMode, baseMonth);
}

function renderPrefAnalysis() {
  const el = document.getElementById("prefAnalysisWrap");
  if (!el) return;

  const bundle = getCurrentPrefBundle();
  const list = bundle.prefStats || [];
  const modeLabel = getRangeLabel(selectedRangeMode, selectedMonth || currentMonthStr());

  if (!list.length) {
    el.innerHTML = `
      <div class="mini" style="margin-bottom:10px;">表示対象：${escapeHtml(modeLabel)}</div>
      <div class="emptyText">都道府県データがありません。</div>
    `;
    return;
  }

  el.innerHTML = `
    <div class="mini" style="margin-bottom:10px;">表示対象：${escapeHtml(modeLabel)}</div>

    <div class="catList">
      ${list.map(item => `
        <div class="catItem" style="grid-template-columns:1fr; cursor:pointer;" onclick="showPrefDetail('${escapeJsString(item.pref)}')">
          <div class="catName">${escapeHtml(item.pref)}</div>
          <div class="detailText" style="margin-top:6px;">
            登録店舗 ${item.registeredStoreCount}件 / 対象店舗 ${item.activeStoreCount}件<br>
            利益 ${yen(item.profit)} / 訪問 ${item.visits}回 / 成功 ${item.success}回 / 個数 ${item.items}個<br>
            成功率 ${item.rate.toFixed(1)}% / 期待値 ${Math.round(item.expected).toLocaleString()}円
          </div>
        </div>
      `).join("")}
    </div>
  `;
}
function changePrefStoreSort(prefName, sortType) {
  const allowed = ["expected", "rate", "profit"];
  selectedPrefName = String(prefName || "");
  selectedPrefStoreSort = allowed.includes(sortType) ? sortType : "expected";

  showPrefDetail(selectedPrefName);
}

function showPrefDetail(prefName) {
  const bundle = getCurrentPrefBundle();
  const pref = bundle.prefStats.find(x => x.pref === prefName);

  const body = document.getElementById("detailBody");
  const title = document.getElementById("detailTitle");
  if (!body || !title) return;

  selectedPrefName = String(prefName || "");

  const modeLabel = getRangeLabel(
    selectedRangeMode,
    selectedMonth || currentMonthStr()
  );

  title.textContent = `${prefName} 詳細（${modeLabel}）`;

  if (!pref) {
    body.innerHTML = `<div class="emptyText">都道府県データがありません。</div>`;
    showDetailModal();
    return;
  }

  let html = `
    <div class="detailBlock">
      <div class="detailTitle">${escapeHtml(pref.pref)} サマリー</div>
      <div class="detailText">
        登録店舗：${pref.registeredStoreCount}件<br>
        対象店舗：${pref.activeStoreCount}件<br>
        利益：${yen(pref.profit)}<br>
        訪問：${pref.visits}回 / 成功：${pref.success}回 / 個数：${pref.items}個<br>
        成功率：${pref.rate.toFixed(1)}%<br>
        期待値：${Math.round(pref.expected).toLocaleString()}円
      </div>
    </div>
  `;

  if (!pref.stores.length) {
    html += `<div class="emptyText">この都道府県の対象店舗データはありません。</div>`;
    body.innerHTML = html;
    showDetailModal();
    return;
  }

  const storeRows = pref.stores.map(store => {
    const visits = Number(store.visits || 0);
    const success = Number(store.success || 0);
    const profit = Number(store.profit || 0);

    return {
      ...store,
      rate: visits > 0 ? (success / visits) * 100 : 0,
      expected: visits > 0 ? profit / visits : 0
    };
  });

  storeRows.sort((a, b) => {
    if (selectedPrefStoreSort === "rate") {
      return (
        b.rate - a.rate ||
        b.success - a.success ||
        b.expected - a.expected
      );
    }

    if (selectedPrefStoreSort === "profit") {
      return (
        b.profit - a.profit ||
        b.expected - a.expected
      );
    }

    return (
      b.expected - a.expected ||
      b.rate - a.rate ||
      b.profit - a.profit
    );
  });

  html += `
    <div class="detailBlock">
      <div class="detailTitle">店舗の並び替え</div>

      <div style="
        display:grid;
        grid-template-columns:repeat(3, 1fr);
        gap:8px;
        margin-top:10px;
      ">
        <button
          type="button"
          class="${selectedPrefStoreSort === "expected" ? "primaryBtn" : "ghostBtn"}"
          onclick="changePrefStoreSort('${escapeJsString(prefName)}', 'expected')"
        >
          期待値順
        </button>

        <button
          type="button"
          class="${selectedPrefStoreSort === "rate" ? "primaryBtn" : "ghostBtn"}"
          onclick="changePrefStoreSort('${escapeJsString(prefName)}', 'rate')"
        >
          成功率順
        </button>

        <button
          type="button"
          class="${selectedPrefStoreSort === "profit" ? "primaryBtn" : "ghostBtn"}"
          onclick="changePrefStoreSort('${escapeJsString(prefName)}', 'profit')"
        >
          利益順
        </button>
      </div>
    </div>
  `;

  html += storeRows.map((store, index) => {
    return `
      <div class="detailBlock">
        <div class="detailTitle">
          ${index + 1}. ${escapeHtml(store.name)}
        </div>

        <div class="detailText">
          利益：${yen(store.profit)}<br>
          訪問：${store.visits}回 / 成功：${store.success}回 / 個数：${store.items}個<br>
          成功率：${store.rate.toFixed(1)}%<br>
          期待値：${Math.round(store.expected).toLocaleString()}円
        </div>
      </div>
    `;
  }).join("");

  body.innerHTML = html;
  showDetailModal();
}

/* =========================
   円グラフ
========================= */
function getPieChartParts(categories) {
  const top = categories.slice(0, 7);
  const rest = categories.slice(7);
  const restSum = rest.reduce((sum, [, qty]) => sum + Number(qty || 0), 0);

  const parts = [...top];
  if (restSum > 0) {
    parts.push(["その他", restSum]);
  }
  return parts;
}

function getChartColors() {
  return [
    "#356AE6",
    "#16A34A",
    "#F59E0B",
    "#DC2626",
    "#0EA5E9",
    "#8B5CF6",
    "#D97706",
    "#64748B"
  ];
}

function drawCategoryPieChart(canvasId, categories, monthLabel = "") {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const ratio = window.devicePixelRatio || 1;
  const cssSize = Math.min(290, canvas.parentElement?.clientWidth || 290);

  canvas.width = cssSize * ratio;
  canvas.height = cssSize * ratio;
  canvas.style.width = `${cssSize}px`;
  canvas.style.height = `${cssSize}px`;

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, cssSize, cssSize);

  if (!categories.length) {
    ctx.fillStyle = "#9ca3af";
    ctx.font = "15px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("カテゴリデータなし", cssSize / 2, cssSize / 2);
    return;
  }

  const parts = getPieChartParts(categories);
  const total = parts.reduce((sum, [, qty]) => sum + Number(qty || 0), 0);
  const colors = getChartColors();

  const cx = cssSize / 2;
  const cy = cssSize / 2;
  const r = Math.min(cssSize * 0.35, 108);

  let start = -Math.PI / 2;

  parts.forEach(([, qty], idx) => {
    const value = Number(qty || 0);
    const angle = total > 0 ? (value / total) * Math.PI * 2 : 0;

    ctx.beginPath();
    ctx.arc(cx, cy, r, start, start + angle);
    ctx.strokeStyle = colors[idx % colors.length];
    ctx.lineWidth = Math.max(18, r * 0.34);
    ctx.lineCap = "butt";
    ctx.stroke();

    start += angle;
  });

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.fillStyle = "#6b7280";
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(monthLabel || "月間", cx, cy - 20);

  ctx.fillStyle = "#1f2340";
  ctx.font = "bold 12px sans-serif";
  ctx.fillText("合計", cx, cy - 2);

  ctx.fillStyle = "#356AE6";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText(`${total}個`, cx, cy + 22);
}

function buildCategoryLegendHtml(categories) {
  const parts = getPieChartParts(categories);
  const colors = getChartColors();
  const total = parts.reduce((sum, [, qty]) => sum + Number(qty || 0), 0);

  return parts.map(([name, qty], idx) => {
    const rate = total > 0 ? ((Number(qty || 0) / total) * 100).toFixed(1) : "0.0";
    return `
      <div class="legendItem">
        <div class="legendColor" style="background:${colors[idx % colors.length]};"></div>
        <div class="legendName">${escapeHtml(name)}</div>
        <div class="legendQty">${qty}個</div>
        <div class="legendRate">${rate}%</div>
      </div>
    `;
  }).join("");
}

/* =========================
   サマリー
========================= */
function renderMonthSummary(currentBundle, totalBundle) {
  const el = document.getElementById("monthSummaryCard");
  if (!el) return;

  const summary = currentBundle.summary;

  el.innerHTML = `
    <h2 class="sectionTitle" style="margin-bottom:16px;">📌 ${escapeHtml(summary.label)} サマリー</h2>

    <div class="chipRow" onclick="showMonthDetail('${escapeJsString(summary.label)}')" style="cursor:pointer;">
      <div class="chip">現在登録店舗 ${summary.registeredStoreCount}件</div>
      <div class="chip">対象店舗 ${summary.activeStoreCount}件</div>
      <div class="chip">利益 ${yen(summary.profit)}</div>
      <div class="chip">訪問 ${summary.visits}回</div>
      <div class="chip">成功 ${summary.success}回</div>
      <div class="chip">個数 ${summary.items}個</div>
      <div class="chip">成功率 ${summary.rate.toFixed(1)}%</div>
      <div class="chip">1店舗あたり利益 ${yen(Math.round(summary.profitPerStore))}</div>
      <div class="chip">1訪問あたり利益 ${yen(Math.round(summary.profitPerVisit))}</div>
      <div class="chip">成功単価 ${yen(Math.round(summary.profitPerSuccess))}</div>
      <div class="chip">稼働日数 ${summary.activeDayCount}日</div>
      <div class="chip">1日あたり利益 ${yen(Math.round(summary.profitPerDay))}</div>
    </div>

    <div class="summarySubTitle">カテゴリ集計</div>

    <div class="chartWrap">
      <div class="chartCanvasBox">
        <canvas id="categoryPieChart"></canvas>
      </div>
      <div class="chartLegend">
        ${buildCategoryLegendHtml(summary.categories)}
      </div>
    </div>
  `;

  drawCategoryPieChart("categoryPieChart", summary.categories, summary.label);
}

/* =========================
   カレンダー
========================= */
function renderSelectedDayBar(dayStr, info) {
  const bar = document.getElementById("selectedDayBar");
  if (!bar) return;

  if (!dayStr) {
    bar.innerHTML = `
      <div class="dayStickyLabel">日付をタップするとここに表示されます</div>
      <div class="dayStickyValue">その日の見込み利益 <strong>-</strong></div>
    `;
    return;
  }

  const profit = Number(info?.profit || 0);

  bar.innerHTML = `
    <div class="dayStickyLabel">${escapeHtml(dayStr)} の見込み利益</div>
    <div class="dayStickyValue"><strong>${escapeHtml(yen(profit))}</strong></div>
  `;
}

function renderCalendar(targetMonth, dailyStats) {
  const wrap = document.getElementById("calendarWrap");
  if (!wrap) return;

  const [year, month] = targetMonth.split("-").map(Number);
  const first = new Date(year, month - 1, 1);
  const lastDate = new Date(year, month, 0).getDate();
  const startDow = first.getDay();
  const dowNames = ["日", "月", "火", "水", "木", "金", "土"];
  const today = todayStr();

  if (!selectedDay || ym(selectedDay) !== targetMonth) {
    selectedDay = today.startsWith(targetMonth) ? today : `${targetMonth}-01`;
  }

  const ledger = reportPurchaseProducts && window.sedoriPurchaseDaily.build(reportPurchaseProducts);
  let html = `<div class="calendarGrid">`;

  dowNames.forEach(d => {
    html += `<div class="dow">${d}</div>`;
  });

  for (let i = 0; i < startDow; i++) {
    html += `<div class="dayCell empty"></div>`;
  }

  for (let day = 1; day <= lastDate; day++) {
    const ds = `${targetMonth}-${String(day).padStart(2, "0")}`;
    const info = dailyStats[ds] || {
      profit: 0,
      visits: 0,
      success: 0,
      items: 0
    };

    const profit = Number(info.profit || 0);
    const visits = Number(info.visits || 0);
    const success = Number(info.success || 0);
    const items = Number(info.items || 0);

    const isTrophy = profit >= 100000;
    const isParty = profit >= 50000 && profit < 100000;
    const hasProfit = profit > 0;
    const hasVisitOnly = !hasProfit && (visits > 0 || success > 0 || items > 0);
    const isToday = ds === today;
    const isSelected = ds === selectedDay;

    let cls = "dayCell";
    if (isTrophy) cls += " hasData bigSuccess";
    else if (hasProfit) cls += " hasData";
    else if (hasVisitOnly) cls += " visitOnly";
    if (isToday) cls += " today";
    if (isSelected) cls += " selected";

    let valueText = "-";
    if (hasProfit) valueText = shortMoney(profit);
    else if (hasVisitOnly) valueText = yen(0);

    const markHtml = isTrophy || isParty
      ? `<span class="reportCalendarMark" aria-hidden="true">${isTrophy ? "🏆" : "🎉"}</span>`
      : "";

    const purchase = ledger?.day(ds);
    const purchaseTag = purchase && (purchase.count || purchase.unlinked)
      ? '<span class="reportCalendarPurchase">仕入</span>'
      : "";
    html += `
      <div class="${cls}" onclick="handleDayTap('${ds}')">
        <div class="reportCalendarDayHead">
          <span class="dayNum">${day}</span>
          ${markHtml}
        </div>
        <div class="dayValue">${escapeHtml(valueText)}</div>
        ${purchaseTag}
      </div>
    `;
  }

  html += `</div>`;
  wrap.innerHTML = html;

  renderSelectedDayBar(selectedDay, dailyStats[selectedDay] || { profit: 0 });
  const detail = document.getElementById('reportPurchaseDetail');
  if (ledger && detail) window.sedoriPurchaseDaily.renderDetail(detail, selectedDay, ledger.day(selectedDay));
}

function handleDayTap(dayStr) {
  selectedDay = dayStr;
  const stores = loadStores();
  const logs = loadLogs();
  const bundle = getMonthBundle(stores, logs, ym(dayStr));
  renderCalendar(ym(dayStr), bundle.daily);
  showDayDetail(dayStr);
  renderAiSourcingSummary(dayStr);
  const card = document.getElementById(reportPurchaseProducts ? "reportPurchaseDetail" : "aiSourcingSummaryCard");
  if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* =========================
   上位店舗
========================= */
function renderOneTopList(title, list, type) {
  if (!list.length) {
    return `
      <div class="card" style="margin-bottom:12px;">
        <h2 class="sectionTitle">${escapeHtml(title)}</h2>
        <div class="emptyText">この期間のデータがありません。</div>
      </div>
    `;
  }

  const rows = list.map((item, idx) => {
    let valueHtml = "";
    if (type === "expected") {
      valueHtml = `期待値 ${Math.round(item.expected).toLocaleString()}円`;
    } else if (type === "rate") {
      valueHtml = `成功率 ${item.rate.toFixed(1)}%`;
    } else {
      valueHtml = `利益 ${yen(item.profit)}`;
    }

    return `
      <div class="rankItem">
        <div class="rankNo">${idx + 1}</div>
        <div>
          <div class="rankName">${escapeHtml(item.name)}</div>
          <div class="rankSub">${escapeHtml(item.pref)} / 利益 ${yen(item.profit)} / 訪問 ${item.visits}回 / 成功 ${item.success}回</div>
        </div>
        <div class="rankValue">${valueHtml}</div>
      </div>
    `;
  }).join("");

  return `
    <div class="card" style="margin-bottom:12px;">
      <h2 class="sectionTitle">${escapeHtml(title)}</h2>
      <div class="list">${rows}</div>
    </div>
  `;
}

function renderTopStores(topLists) {
  const el = document.getElementById("topStoresWrap");
  if (!el) return;

  el.innerHTML = `
    ${renderOneTopList("🏆 期待値TOP5", topLists.expected, "expected")}
    ${renderOneTopList("🎯 成功率TOP5", topLists.rate, "rate")}
    ${renderOneTopList("💰 利益TOP5", topLists.profit, "profit")}
  `;
}

/* =========================
   カテゴリ集計
========================= */
function renderCategorySummary(currentCategories, totalCategories) {
  const el = document.getElementById("categoryWrap");
  if (!el) return;

  if (!currentCategories.length && !totalCategories.length) {
    el.innerHTML = `<div class="emptyText">カテゴリデータがありません。</div>`;
    return;
  }

  const currentLabel = getRangeLabel(selectedRangeMode, selectedMonth || currentMonthStr());

  el.innerHTML = `
    <div class="summarySubTitle" style="margin-top:0;">${escapeHtml(currentLabel)} カテゴリ集計</div>
    ${
      currentCategories.length
        ? `<div class="catList">
            ${currentCategories.map(([name, qty]) => `
              <div class="catItem">
                <div class="catName">${escapeHtml(name)}</div>
                <div class="catQty">${qty}個</div>
              </div>
            `).join("")}
          </div>`
        : `<div class="emptyText">この期間のカテゴリデータがありません。</div>`
    }

    <div class="summarySubTitle">トータルカテゴリ集計</div>
    ${
      totalCategories.length
        ? `<div class="catList">
            ${totalCategories.map(([name, qty]) => `
              <div class="catItem">
                <div class="catName">${escapeHtml(name)}</div>
                <div class="catQty">${qty}個</div>
              </div>
            `).join("")}
          </div>`
        : `<div class="emptyText">トータルカテゴリデータがありません。</div>`
    }
  `;
}

/* =========================
   詳細モーダル
========================= */
function buildDetailSummaryFromStoreStats(storeStats) {
  let profit = 0;
  let visits = 0;
  let success = 0;
  let items = 0;
  let storeCount = 0;

  Object.values(storeStats).forEach(x => {
    storeCount += 1;
    profit += Number(x.profit || 0);
    visits += Number(x.visits || 0);
    success += Number(x.success || 0);
    items += Number(x.items || 0);
  });

  return {
    storeCount,
    profit,
    visits,
    success,
    items,
    rate: visits > 0 ? (success / visits) * 100 : 0
  };
}

function showMonthDetail(targetLabel) {
  const stores = loadStores();
  const logs = loadLogs();
  const baseMonth = selectedMonth || currentMonthStr();
  const bundle = getRangeBundle(stores, logs, selectedRangeMode, baseMonth);
  const grouped = bundle.perStore;
  const summary = buildDetailSummaryFromStoreStats(grouped);

  const body = document.getElementById("detailBody");
  const title = document.getElementById("detailTitle");
  if (!body || !title) return;

  title.textContent = `${targetLabel} 詳細`;

  const rows = Object.values(grouped).sort((a, b) => {
    return Number(b.profit || 0) - Number(a.profit || 0);
  });

  let html = `
    <div class="detailBlock">
      <div class="detailTitle">期間サマリー</div>
      <div class="detailText">
        対象店舗：${summary.storeCount}件<br>
        利益：${yen(summary.profit)}<br>
        訪問：${summary.visits}回 / 成功：${summary.success}回 / 個数：${summary.items}個<br>
        成功率：${summary.rate.toFixed(1)}%
      </div>
    </div>
  `;

  if (!rows.length) {
    html += `<div class="emptyText">この期間のデータはありません。</div>`;
    body.innerHTML = html;
    showDetailModal();
    return;
  }

  html += rows.map(x => {
    const cats = Object.entries(x.categories || {})
      .filter(([, qty]) => Number(qty) > 0)
      .map(([cat, qty]) => `${escapeHtml(cat)}:${qty}`)
      .join(" / ");

    const rate = Number(x.visits || 0) > 0 ? (Number(x.success || 0) / Number(x.visits || 0)) * 100 : 0;
    const expected = Number(x.visits || 0) > 0 ? Number(x.profit || 0) / Number(x.visits || 0) : 0;

    return `
      <div class="detailBlock">
        <div class="detailTitle">${escapeHtml(x.name)}</div>
        <div class="detailText">
          ${escapeHtml(x.pref || "都道府県なし")}<br>
          利益：${yen(x.profit)}<br>
          訪問：${x.visits}回 / 成功：${x.success}回 / 個数：${x.items}個<br>
          成功率：${rate.toFixed(1)}% / 期待値：${Math.round(expected).toLocaleString()}円<br>
          ${cats ? `カテゴリ：${cats}` : "カテゴリ：なし"}
        </div>
      </div>
    `;
  }).join("");

  body.innerHTML = html;
  showDetailModal();
}

function showDayDetail(dayStr) {
  const stores = loadStores();
  const logs = loadLogs();
  const storeMap = getStoreMap(stores);
  const dayLogs = logs.filter(l => ymd(l.date) === dayStr);

  const grouped = {};

  dayLogs.forEach(log => {
    const id = String(log.storeId || "");
    if (!id) return;

    if (!grouped[id]) {
      grouped[id] = {
        id,
        name: storeMap[id]?.name || "不明な店舗",
        profit: 0,
        visits: 0,
        success: 0,
        items: 0,
        categories: {}
      };
    }

    const delta = Number(log.delta || 0);

    if (log.type === "profit" || log.type === "profit_adjust") grouped[id].profit += delta;
    if (log.type === "visit") grouped[id].visits += delta;
    if (log.type === "success") grouped[id].success += delta;
    if (log.type === "items") grouped[id].items += delta;
    if (log.type === "category" && log.category) {
      const cat = String(log.category).trim();
      if (cat) grouped[id].categories[cat] = (grouped[id].categories[cat] || 0) + delta;
    }
  });

  const summary = buildDetailSummaryFromStoreStats(grouped);
  const profitRows = buildDayStoreProfitRows(dayStr, logs, storeMap);

  const body = document.getElementById("detailBody");
  const title = document.getElementById("detailTitle");
  if (!body || !title) return;

  title.textContent = `${dayStr} 詳細`;

  const rows = Object.values(grouped).sort((a, b) => {
    return Number(b.profit || 0) - Number(a.profit || 0);
  });

  let html = `
    <div class="detailBlock">
      <div class="detailTitle">日サマリー</div>
      <div class="detailText">
        回った店舗数：${summary.storeCount}件<br>
        利益：${yen(summary.profit)}<br>
        訪問：${summary.visits}回 / 成功：${summary.success}回 / 個数：${summary.items}個<br>
        成功率：${summary.rate.toFixed(1)}%
      </div>
    </div>

    <div class="detailBlock">
      <div class="detailTitle">この日に記録追加</div>
      <div class="detailText">
        店舗・訪問・成功・個数・カテゴリ・利益を1画面で入力できます。<br>
        追加した内容は店舗カードにも反映されます。
      </div>
      <div style="margin-top:10px;">
        <button class="primaryBtn" type="button" onclick="openAddDayRecord('${escapeHtml(dayStr)}')">
          この日に記録追加
        </button>
      </div>
    </div>
  `;

  if (!rows.length) {
    html += `<div class="emptyText">この日のデータはまだありません。</div>`;
    body.innerHTML = html;
    showDetailModal();
    return;
  }

  html += rows.map(x => {
    const cats = Object.entries(x.categories || {})
      .filter(([, qty]) => Number(qty) > 0)
      .map(([cat, qty]) => `${escapeHtml(cat)}:${qty}`)
      .join(" / ");

    const rate = Number(x.visits || 0) > 0
      ? (Number(x.success || 0) / Number(x.visits || 0)) * 100
      : 0;

    const pRow = profitRows.find(r => r.id === x.id);
    const baseProfit = Number(pRow?.baseProfit || 0);
    const adjustProfit = Number(pRow?.adjustProfit || 0);
    const shownProfit = Number(pRow?.profit || x.profit || 0);

    return `
      <div class="detailBlock">
        <div class="detailTitle">${escapeHtml(x.name)}</div>
        <div class="detailText">
          利益：${yen(shownProfit)}<br>
          元利益：${yen(baseProfit)} / 補正：${yen(adjustProfit)}<br>
          訪問：${x.visits}回 / 成功：${x.success}回 / 個数：${x.items}個<br>
          成功率：${rate.toFixed(1)}%<br>
          ${cats ? `カテゴリ：${cats}` : "カテゴリ：なし"}
        </div>
        <div class="row2" style="margin-top:8px;">
          <button class="ghostBtn" type="button" onclick="editStoreDayProfit('${escapeHtml(dayStr)}', '${escapeHtml(x.id)}')">
            利益を修正
          </button>
          <button class="dangerBtn" type="button" onclick="deleteStoreDayRecords('${escapeHtml(dayStr)}', '${escapeHtml(x.id)}')">
            記録削除
          </button>
        </div>
      </div>
    `;
  }).join("");

  body.innerHTML = html;
  showDetailModal();
}

function showDetailModal() {
  const el = document.getElementById("detailModal");
  if (el) {
    el.classList.add("show");
    el.setAttribute("aria-hidden", "false");
  }
}

function hideDetailModal() {
  const el = document.getElementById("detailModal");
  if (el) {
    el.classList.remove("show");
    el.setAttribute("aria-hidden", "true");
  }
}

function closeDetailModal(e) {
  if (e.target.id === "detailModal") hideDetailModal();
}

/* =========================
   起動
========================= */
function bootReport() {
  const stores = loadStores();
  const logs = loadLogs();

  renderMonthPicker(logs);

  const baseMonth = selectedMonth || currentMonthStr();
  const monthBundle = getMonthBundle(stores, logs, baseMonth);
  const currentBundle = getRangeBundle(stores, logs, selectedRangeMode, baseMonth);
  const totalBundle = getTotalBundle(stores, logs);

  renderCalendar(baseMonth, monthBundle.daily);
  renderMonthSummary(currentBundle, totalBundle);
  renderTopStores(currentBundle.topLists);
  renderStoreEfficiencySafely();
  renderCategorySummary(currentBundle.categories, totalBundle.categories);
  renderPrefAnalysis();
}

window.addEventListener("load", bootReport);

window.addEventListener("resize", () => {
  const stores = loadStores();
  const logs = loadLogs();
  const baseMonth = selectedMonth || currentMonthStr();
  const bundle = getRangeBundle(stores, logs, selectedRangeMode, baseMonth);
  drawCategoryPieChart("categoryPieChart", bundle.summary.categories || [], bundle.summary.label || "");
});

/* =========================
   今日の仕入れ総評：AI接続前の集計エンジン
========================= */
const REPORT_SOURCING_SESSIONS_KEY = "sourcing_sessions_v1";
const REPORT_ACTIVE_SOURCING_SESSION_KEY = "active_sourcing_session_v1";

function loadReportSourcingSessions() {
  try {
    const parsed = JSON.parse(localStorage.getItem(REPORT_SOURCING_SESSIONS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function loadReportActiveSourcingSession() {
  try {
    const parsed = JSON.parse(localStorage.getItem(REPORT_ACTIVE_SOURCING_SESSION_KEY) || "null");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch { return null; }
}

function reportSessionMinutes(session, nowMs = Date.now()) {
  if (!session?.startAt) return 0;
  if (Number(session.durationMinutes) >= 0 && session.endAt) return Math.max(0, Number(session.durationMinutes || 0));
  const start = new Date(session.startAt).getTime();
  const end = session.endAt ? new Date(session.endAt).getTime() : nowMs;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round((end - start) / 60000));
}

function formatReportActivityTime(minutes) {
  const m = Math.max(0, Math.round(Number(minutes || 0)));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return h ? `${h}時間${rest}分` : `${rest}分`;
}

// 金額入力済みの仕入れログのみを集計。旧記録は未記録として区別。
function dailyPurchaseAmounts(logs, day, storeId) {
  const result={cost:0,price:0,profit:0,known:0,missing:0};
  const seen=new Set();
  for(const l of logs){
    if(ymd(l.date)!==day || l.type!=="items" || Number(l.delta)<=0 || (storeId!==undefined && String(l.storeId)!==String(storeId))) continue;
    const e=l.purchaseEstimate;
    if(!e || ![e.cost,e.price,e.profit].every(v=>typeof v==='number' && Number.isFinite(v)) || e.cost<0 || e.price<0){result.missing+=Number(l.delta);continue;}
    if(e.purchaseId && seen.has(e.purchaseId))continue;
    if(e.purchaseId)seen.add(e.purchaseId);
    result.known+=Number(l.delta);result.cost+=e.cost;result.price+=e.price;result.profit+=e.profit;
  }
  return result;
}
function dailyPurchaseDisplay(a, key){
  if(!a.known || (key==='margin' && !a.price))return '未記録';
  return (key==='margin'?(a.profit/a.price*100).toFixed(1)+'%':yen(a[key]))+(a.missing?'（一部）':'');
}

function getDayActivityMetrics(dayStr, logs) {
  const bundle = buildBundle(loadStores(), (logs || []).filter(x => ymd(x.date) === dayStr), dayStr);
  const s = bundle.summary;
  return {
    profit: Number(s.profit || 0), visits: Number(s.visits || 0), success: Number(s.success || 0),
    items: Number(s.items || 0), rate: Number(s.rate || 0), storeCount: Number(s.activeStoreCount || 0)
  };
}

function buildRecentDayBenchmark(logs, targetDay) {
  const byDay = {};
  (logs || []).forEach(log => {
    const d = ymd(log.date);
    if (!d || d >= targetDay) return;
    const type = String(log.type || "");
    if (!["visit","success","items","profit","profit_adjust"].includes(type)) return;
    if (!byDay[d]) byDay[d] = {profit:0,visits:0,success:0,items:0};
    const n = Number(log.delta || 0);
    if (type === "visit") byDay[d].visits += n;
    if (type === "success") byDay[d].success += n;
    if (type === "items") byDay[d].items += n;
    if (type === "profit" || type === "profit_adjust") byDay[d].profit += n;
  });
  const days = Object.entries(byDay).filter(([,x]) => x.visits > 0 || x.success > 0 || x.items > 0 || x.profit !== 0).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,30).map(([,x])=>x);
  if (!days.length) return null;
  const avg = key => days.reduce((sum,x)=>sum+Number(x[key]||0),0)/days.length;
  const visits=avg("visits"), success=avg("success");
  return {days:days.length, profit:avg("profit"), visits, success, items:avg("items"), rate:visits>0?(success/visits)*100:0};
}

function buildSourcingAutoComment(m, benchmark, minutes, active) {
  if (m.visits <= 0 && m.items <= 0 && m.profit === 0) {
    return active ? "仕入れは開始されています。店舗の記録が増えると、ここに効率と傾向を表示します。" : "今日はまだ仕入れ記録がありません。最初の「訪問＋」から自動で集計されます。";
  }
  const parts=[];
  if (benchmark && benchmark.days >= 3) {
    const pd = m.profit - benchmark.profit;
    if (pd > Math.max(3000, Math.abs(benchmark.profit)*0.15)) parts.push(`利益は直近${benchmark.days}回の仕入れ日の平均より高いペースです。`);
    else if (pd < -Math.max(3000, Math.abs(benchmark.profit)*0.15)) parts.push(`利益は直近${benchmark.days}回の仕入れ日の平均を下回っています。`);
    else parts.push(`利益は直近${benchmark.days}回の仕入れ日の平均に近い水準です。`);
    if (m.rate >= benchmark.rate + 8) parts.push("成功率も普段より高く、店舗選びが効率よく当たっています。");
    else if (m.rate <= benchmark.rate - 8) parts.push("成功率は普段より低めなので、後半は期待値の高い店舗を優先すると改善しやすそうです。");
  } else {
    parts.push(m.rate >= 35 ? "成功率はまずまず高い水準です。" : "成功率はまだ低めなので、期待値の高い店舗を優先して回る余地があります。");
  }
  if (minutes >= 30) {
    const ph = m.profit / (minutes/60);
    if (ph >= 5000) parts.push("利益時給は5,000円を超えており、時間効率も良好です。");
    else if (ph > 0 && ph < 2500) parts.push("利益時給は低めなので、移動時間や空振り店舗を減らせると効率改善につながります。");
  }
  if (active) parts.push("現在も仕入れ中なので、終了後に最終結果へ更新されます。");
  return parts.join("");
}

function dailyTimeEfficiency(stats, minutes, dwell) {
  const recorded = dwell.recordedVisits > 0;
  const valid = minutes > 0 && recorded && dwell.recordedMinutes <= minutes;
  const linked = dwell.linkedVisits.filter(v => v.purchaseRecords > 0 && v.durationMinutes >= 3);
  const linkedMinutes = linked.reduce((n,v)=>n+v.durationMinutes,0);
  const linkedProfit = linked.reduce((n,v)=>n+v.profit,0);
  return {activityMinutes:minutes, recordedDwellMinutes:recorded?dwell.recordedMinutes:null,
    outsideRecordedDwellMinutes:valid?minutes-dwell.recordedMinutes:null,
    dwellPercent:valid?100*dwell.recordedMinutes/minutes:null,
    activityProfitPerHour:minutes>0?stats.profit*60/minutes:null,
    referenceProfitPerRecordedDwellHour:recorded&&dwell.recordedMinutes>0?stats.profit*60/dwell.recordedMinutes:null,
    averageRecordedVisitMinutes:dwell.overallAverageMinutes,
    profitPerVisit:stats.visits>0?stats.profit/stats.visits:null,
    recordedVisits:dwell.recordedVisits, loggedVisits:stats.visits,
    linkedProfitPerHour:linkedMinutes>0?linkedProfit*60/linkedMinutes:null,
    linkedMinutes, linkedProfit, linkedVisitCount:linked.length,
    note:"店舗滞在以外は移動・休憩・未記録等を含む差分で、移動時間とは断定しない。参考店舗時給は日全体の期待利益を記録済み滞在時間で割った値。訪問ID紐付け済み時給は3分以上の仕入れ紐付け訪問のみ。未紐付けは失敗と断定しない。"};
}
function renderDailyTimeEfficiency(metricsEl, stats, minutes, dwell) {
  let el=document.getElementById('dailyTimeEfficiency');
  if(!el){el=document.createElement('details');el.id='dailyTimeEfficiency';el.style.cssText='margin:12px 0;padding:14px;border:1px solid #dbe3f1;border-radius:14px;background:rgba(127,145,180,.06)';metricsEl.insertAdjacentElement('afterend',el);}
  const e=dailyTimeEfficiency(stats,minutes,dwell);
  const duration=n=>n==null?'未記録':formatReportActivityTime(n);
  const rate=n=>n==null?'—':yen(Math.round(n))+'/h';
  const pct=e.dwellPercent;
  const rows=[['活動利益時給',rate(e.activityProfitPerHour)],['店舗利益時給（参考）',rate(e.referenceProfitPerRecordedDwellHour)],['平均店舗滞在時間',duration(e.averageRecordedVisitMinutes)],['1訪問あたり期待利益',e.profitPerVisit==null?'—':yen(Math.round(e.profitPerVisit))],['紐付け済み訪問の利益時給',rate(e.linkedProfitPerHour)]];
  const bar=pct==null?'<p>時間配分を算出できる記録がありません。</p>':`<div style="display:flex;height:18px;border-radius:8px;overflow:hidden;background:#94a3b8"><div style="width:${pct}%;background:#3478df"></div></div><p>店舗滞在：${duration(e.recordedDwellMinutes)}（${pct.toFixed(1)}%）<br>店舗滞在以外：${duration(e.outsideRecordedDwellMinutes)}（${(100-pct).toFixed(1)}%）</p>`;
  el.innerHTML=`<summary style="font-weight:bold;cursor:pointer">⏱️ 活動時間・仕入れ効率分析</summary><p>総活動時間：<strong>${duration(minutes>0?minutes:null)}</strong></p>${bar}<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${rows.map(([k,v])=>`<div style="padding:9px;border:1px solid #dbe3f1;border-radius:10px;overflow-wrap:anywhere"><small>${escapeHtml(k)}</small><br><strong>${escapeHtml(v)}</strong></div>`).join('')}</div><p><strong>店舗別滞在時間</strong>（記録 ${e.recordedVisits}件／訪問 ${e.loggedVisits}回）</p>${dwell.byStore.map(x=>`<div style="margin:8px 0;overflow-wrap:anywhere">${escapeHtml(x.name)}：${duration(x.totalMinutes)}<div style="height:7px;background:#dbe3f1;border-radius:6px;overflow:hidden"><div style="height:100%;background:#3478df;width:${dwell.recordedMinutes>0?Math.min(100,100*x.totalMinutes/dwell.recordedMinutes):0}%"></div></div></div>`).join('')||'未記録'}<p style="font-size:12px">${escapeHtml(e.note)}</p>`;
}

function renderAiSourcingSummary(dayStr) {
  const metricsEl=document.getElementById("aiSourcingMetrics"), commentEl=document.getElementById("aiSourcingComment"), stateEl=document.getElementById("aiSourcingSummaryState");
  const titleEl=document.getElementById("aiSourcingSummaryTitle");
  if (!metricsEl || !commentEl) return;

  const targetDay=dayStr || selectedDay || todayStr();
  const today=todayStr();
  const isToday=targetDay===today;
  const logs=loadLogs();
  const m=getDayActivityMetrics(targetDay, logs);
  const sessions=loadReportSourcingSessions().filter(x=>String(x.date||"")===targetDay);
  const active=loadReportActiveSourcingSession();
  const activeForDay=!!(isToday && active && String(active.date||"")===targetDay);
  let minutes=sessions.reduce((sum,x)=>sum+reportSessionMinutes(x),0);
  if (activeForDay) minutes += reportSessionMinutes(active);

  const hours=minutes/60;
  const profitPerHour=hours>0?m.profit/hours:0, visitsPerHour=hours>0?m.visits/hours:0, itemsPerHour=hours>0?m.items/hours:0;
  const dwell = aiDwellSummary({fromDay:targetDay, throughDay:targetDay});
  const amounts=dailyPurchaseAmounts(logs,targetDay);
  const cards=[
    ["活動時間", minutes>0?formatReportActivityTime(minutes):"未記録"],
    ["店舗滞在時間", dwell.recordedVisits>0 ? formatReportActivityTime(dwell.recordedMinutes) : "未記録"], ["訪問",`${m.visits}回`], ["成功",`${m.success}回`],
    ["成功率",`${m.rate.toFixed(1)}%`], ["仕入れ個数",`${m.items}個`], ["利益",yen(m.profit)],
    ["利益時給",minutes>0?`${Math.round(profitPerHour).toLocaleString()}円/h`:"-"], ["訪問効率",minutes>0?`${visitsPerHour.toFixed(1)}店/h`:"-"], ["個数効率",minutes>0?`${itemsPerHour.toFixed(1)}個/h`:"-"]
  ];
  cards.push(["仕入れ金額",dailyPurchaseDisplay(amounts,"cost")],["販売予定総額",dailyPurchaseDisplay(amounts,"price")],["見込み利益率",dailyPurchaseDisplay(amounts,"margin")]);
  metricsEl.innerHTML=cards.map(([label,value],i)=>`<button type="button" class="aiSourcingMetric" data-daily-detail="${i}" style="text-align:left;font:inherit;color:inherit;cursor:pointer;min-width:0"><div class="aiSourcingMetricLabel">${escapeHtml(label)} <span aria-hidden="true" style="float:right">›</span></div><div class="aiSourcingMetricValue">${escapeHtml(value)}</div></button>`).join("");
  metricsEl.querySelectorAll("[data-daily-detail]").forEach(button=>button.addEventListener("click",()=>openDailyMetricDetail(Number(button.dataset.dailyDetail),{targetDay,logs,m,sessions:activeForDay?[...sessions,active]:sessions,minutes,dwell,cards})));

  renderDailyTimeEfficiency(metricsEl,m,minutes,dwell);
  const benchmark=buildRecentDayBenchmark(logs,targetDay);
  let comment=buildSourcingAutoComment(m,benchmark,minutes,activeForDay);
  if (!minutes && targetDay < today && (m.visits>0 || m.success>0 || m.items>0 || m.profit!==0)) {
    comment += " この日は仕入れ時間の記録がないため、利益時給・訪問効率・個数効率は表示していません。";
  }
  commentEl.innerHTML=`<div class="aiSourcingCommentTitle">自動分析</div>${escapeHtml(comment)}`;

  if (titleEl) titleEl.textContent=isToday?"🤖 今日の仕入れ総評":`🤖 ${targetDay} の仕入れ総評`;
  if (stateEl) stateEl.textContent=activeForDay?"🟢 仕入れ中":(isToday?"本日集計":"過去日集計");
}

// 既存のbootReportを壊さず、描画後に総評カードだけ更新する
const originalBootReportForAiSummary = bootReport;
bootReport = function() {
  originalBootReportForAiSummary();
  renderAiSourcingSummary(selectedDay || todayStr());
};

/* =========================
   AI分析用データ生成エンジン v1
   - AIには計算済みの数値だけを渡す
   - 選択日 / 直近30日 / 同曜日 / 店舗別 / 時間帯別 / 訪問間隔を生成
========================= */
const AI_ANALYSIS_PAYLOAD_KEY = "ai_analysis_payload_v1";

function aiSafeIsoMs(value) {
  const ms = new Date(value || "").getTime();
  return Number.isFinite(ms) ? ms : null;
}

function aiWeekdayLabel(dayStr) {
  const d = new Date(`${dayStr}T12:00:00+09:00`);
  return ["日","月","火","水","木","金","土"][d.getDay()] || "";
}

function aiDateDiffDays(fromDay, toDay) {
  const a = new Date(`${fromDay}T12:00:00+09:00`).getTime();
  const b = new Date(`${toDay}T12:00:00+09:00`).getTime();
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b-a)/86400000) : null;
}

function aiTimeBand(iso) {
  const ms = aiSafeIsoMs(iso);
  if (ms == null) return "unknown";
  const hour = Number(new Intl.DateTimeFormat("ja-JP", { timeZone:"Asia/Tokyo", hour:"2-digit", hour12:false }).format(new Date(ms)));
  if (hour < 10) return "before10";
  if (hour < 12) return "10-12";
  if (hour < 15) return "12-15";
  if (hour < 18) return "15-18";
  return "after18";
}

function aiDayRawStats(logs, dayStr) {
  const x = { date:dayStr, weekday:aiWeekdayLabel(dayStr), profit:0, visits:0, success:0, items:0 };
  (logs || []).forEach(log => {
    if (ymd(log.date) !== dayStr) return;
    const n = Number(log.delta || 0);
    if (log.type === "visit") x.visits += n;
    else if (log.type === "success") x.success += n;
    else if (log.type === "items") x.items += n;
    else if (log.type === "profit" || log.type === "profit_adjust") x.profit += n;
  });
  x.rate = x.visits > 0 ? (x.success / x.visits) * 100 : 0;
  x.profitPerVisit = x.visits > 0 ? x.profit / x.visits : 0;
  return x;
}

function aiSessionMinutesForDay(dayStr) {
  const sessions = loadReportSourcingSessions().filter(x => String(x.date || "") === dayStr);
  let minutes = sessions.reduce((sum,x) => sum + reportSessionMinutes(x), 0);
  const active = loadReportActiveSourcingSession();
  if (active && String(active.date || "") === dayStr) minutes += reportSessionMinutes(active);
  return minutes;
}

function aiEnrichDay(stats) {
  const minutes = aiSessionMinutesForDay(stats.date);
  const hours = minutes / 60;
  return {
    ...stats,
    activityMinutes: minutes,
    profitPerHour: hours > 0 ? stats.profit / hours : null,
    visitsPerHour: hours > 0 ? stats.visits / hours : null,
    itemsPerHour: hours > 0 ? stats.items / hours : null
  };
}

function aiAverageDays(days) {
  if (!days.length) return null;
  const avg = key => days.reduce((s,x)=>s+Number(x[key] || 0),0) / days.length;
  const withTime = days.filter(x => Number(x.activityMinutes || 0) > 0);
  const avgTimed = key => withTime.length ? withTime.reduce((s,x)=>s+Number(x[key] || 0),0)/withTime.length : null;
  return {
    sampleDays: days.length,
    timedSampleDays: withTime.length,
    profit: avg("profit"), visits: avg("visits"), success: avg("success"), items: avg("items"), rate: avg("rate"),
    activityMinutes: withTime.length ? avgTimed("activityMinutes") : null,
    profitPerHour: avgTimed("profitPerHour"), visitsPerHour: avgTimed("visitsPerHour"), itemsPerHour: avgTimed("itemsPerHour")
  };
}

function aiStoreAnalysis(logs, stores, targetDay) {
  const storeMap = new Map((stores || []).map(s => [String(s.id), s]));
  const grouped = new Map();
  (logs || []).forEach(log => {
    const d = ymd(log.date);
    if (!d || d > targetDay) return;
    const id = String(log.storeId || "");
    if (!id) return;
    if (!grouped.has(id)) grouped.set(id, { storeId:id, visits:0, success:0, items:0, profit:0, visitDates:[] });
    const g = grouped.get(id), n = Number(log.delta || 0);
    if (log.type === "visit") { g.visits += n; if (n > 0) g.visitDates.push(d); }
    else if (log.type === "success") g.success += n;
    else if (log.type === "items") g.items += n;
    else if (log.type === "profit" || log.type === "profit_adjust") g.profit += n;
  });
  return Array.from(grouped.values()).map(g => {
    const s = storeMap.get(g.storeId) || {};
    const dates = Array.from(new Set(g.visitDates)).sort();
    const last = dates.filter(d=>d<=targetDay).at(-1) || null;
    const prev = dates.filter(d=>d<targetDay).at(-1) || null;
    return {
      storeId:g.storeId, name:String(s.name || "不明店舗"), pref:String(s.pref || ""),
      visits:g.visits, success:g.success, successRate:g.visits>0?(g.success/g.visits)*100:0,
      items:g.items, profit:g.profit, profitPerVisit:g.visits>0?g.profit/g.visits:0,
      lastVisitDate:last, daysSincePreviousVisit: prev ? aiDateDiffDays(prev,targetDay) : null
    };
  }).filter(x=>x.visits>0 || x.success>0 || x.items>0 || x.profit!==0).sort((a,b)=>b.profit-a.profit);
}

function aiTimeBandAnalysis(logs, targetDay) {
  const result = {};
  ["before10","10-12","12-15","15-18","after18","unknown"].forEach(k => result[k] = { visits:0, success:0, items:0, profit:0 });
  (logs || []).forEach(log => {
    const d = ymd(log.date);
    if (!d || d > targetDay || !log.createdAt) return;
    const band = aiTimeBand(log.createdAt), n=Number(log.delta || 0), r=result[band];
    if (log.type === "visit") r.visits += n;
    else if (log.type === "success") r.success += n;
    else if (log.type === "items") r.items += n;
    else if (log.type === "profit" || log.type === "profit_adjust") r.profit += n;
  });
  Object.values(result).forEach(r => { r.successRate = r.visits>0 ? (r.success/r.visits)*100 : 0; r.profitPerVisit = r.visits>0 ? r.profit/r.visits : 0; });
  return result;
}

/* 店舗入退店履歴：AIに渡す実測値。記録がない店舗は推定のまま扱う。 */
function aiLoadStoreDwellHistory() {
  try {
    const rows = JSON.parse(localStorage.getItem("store_dwell_history_v1") || "[]");
    return Array.isArray(rows) ? rows : [];
  } catch (e) { console.warn("store dwell history read failed", e); return []; }
}
function aiDwellLocalDay(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function aiDwellSummary(options = {}) {
  const {fromDay = "", throughDay = "", storeIds = null} = options;
  const allowed = storeIds ? new Set(storeIds.map(String)) : null;
  const grouped = new Map();
  let totalMinutes = 0, count = 0;
  const linkedVisits = [];
  for (const x of aiLoadStoreDwellHistory()) {
    const id = String(x.storeId || "");
    const start = Date.parse(x.enteredAt), end = Date.parse(x.exitedAt);
    const day = aiDwellLocalDay(x.enteredAt);
    if (!id || !day || !Number.isFinite(start) || !Number.isFinite(end) || end < start ||
        (fromDay && day < fromDay) || (throughDay && day > throughDay) ||
        (allowed && !allowed.has(id))) continue;
    const minutes = (end-start)/60000;
    if (minutes > 24*60) continue; // 異常に長い滞在は平均に混ぜない
    const g = grouped.get(id) || {storeId:id, samples:0, totalMinutes:0};
    g.samples++; g.totalMinutes += minutes; grouped.set(id,g);
    const purchases = Array.isArray(x.purchases) ? x.purchases : [];
    const linkedItems = purchases.reduce((sum,p)=>sum + Math.max(0,Number(p.qty)||0),0);
    const linkedProfit = purchases.reduce((sum,p)=>sum + Math.max(0,Number(p.profit)||0),0);
    linkedVisits.push({visitId:String(x.id||""),storeId:id,enteredAt:x.enteredAt,
      exitedAt:x.exitedAt,durationMinutes:Math.round(minutes),
      purchaseRecords:purchases.length,items:linkedItems,profit:linkedProfit,
      linkageStatus:purchases.length ? "linked" : "no_linked_purchase"});
    count++; totalMinutes += minutes;
  }
  const names = new Map(loadStores().map(x => [String(x.id),String(x.name||"")]));
  const byStore = [...grouped.values()].map(x=>({
    storeId:x.storeId, name:names.get(x.storeId)||"登録外の店舗",
    samples:x.samples, averageMinutes:Math.round(x.totalMinutes/x.samples),
    totalMinutes:Math.round(x.totalMinutes),
    linkedVisits:linkedVisits.filter(v=>v.storeId===x.storeId && v.purchaseRecords>0).length,
    linkedItems:linkedVisits.filter(v=>v.storeId===x.storeId).reduce((n,v)=>n+v.items,0),
    linkedProfit:linkedVisits.filter(v=>v.storeId===x.storeId).reduce((n,v)=>n+v.profit,0),
    efficiencyQualifiedVisits:linkedVisits.filter(v=>v.storeId===x.storeId && v.purchaseRecords>0 && v.durationMinutes>=STORE_EFFICIENCY_MIN_MINUTES).length
  })).sort((a,b)=>b.samples-a.samples);
  return {recordedVisits:count, recordedMinutes:Math.round(totalMinutes),
    overallAverageMinutes:count ? Math.round(totalMinutes/count) : null,
    byStore, linkedVisits,
    linkedVisitCount:linkedVisits.filter(v=>v.purchaseRecords>0).length,
    note:"入退店ボタンで完了した訪問を集計。linkedVisitsのprofit/itemsはその訪問IDに紐付けた仕入れ記録のみ。紐付けがない訪問は利益0円と断定せず未確認として扱う。過去の記録は自動推定で結び付けない。"};
}

function buildAiAnalysisPayload(targetDay = selectedDay || todayStr()) {
  const logs = loadLogs(), stores = loadStores();
  const day = targetDay || todayStr();
  const target = aiEnrichDay(aiDayRawStats(logs, day));
  const activeDays = Array.from(new Set((logs || []).map(x=>ymd(x.date)).filter(d=>d && d<day))).sort().reverse();
  const recent30 = activeDays.slice(0,30).map(d=>aiEnrichDay(aiDayRawStats(logs,d))).filter(x=>x.visits>0 || x.success>0 || x.items>0 || x.profit!==0);
  const weekday = aiWeekdayLabel(day);
  const sameWeekday = activeDays.filter(d=>aiWeekdayLabel(d)===weekday).slice(0,12).map(d=>aiEnrichDay(aiDayRawStats(logs,d))).filter(x=>x.visits>0 || x.success>0 || x.items>0 || x.profit!==0);
  const storesAll = aiStoreAnalysis(logs, stores, day);
  const todayStoreIds = new Set((logs || []).filter(x=>ymd(x.date)===day && x.type==="visit" && Number(x.delta||0)>0).map(x=>String(x.storeId||"")));
  const payload = {
    schemaVersion:1,
    generatedAt:new Date().toISOString(),
    targetDate:day,
    targetWeekday:weekday,
    target,
    purchaseAmounts: dailyPurchaseAmounts(logs,day),
    comparisons:{ recent30:aiAverageDays(recent30), sameWeekday:aiAverageDays(sameWeekday) },
    targetDayStores:storesAll.filter(x=>todayStoreIds.has(x.storeId)),
    storeDwell:aiDwellSummary({throughDay:day}),
    targetDayDwell:aiDwellSummary({fromDay:day,throughDay:day}),
    timeEfficiency:dailyTimeEfficiency(target,target.activityMinutes,aiDwellSummary({fromDay:day,throughDay:day})),
    timeEfficiencyAnalysisFocus:"時間配分、活動時給と参考店舗時給の差、訪問ID紐付け済み利益、記録不足を評価し、次回の時間配分・優先店舗の改善案を示す。",
    topStoresByProfit:storesAll.slice(0,10),
    timeBands:aiTimeBandAnalysis(logs,day),
    dataQuality:{
      totalLogCount:(logs||[]).length,
      recentSampleDays:recent30.length,
      sameWeekdaySampleDays:sameWeekday.length,
      targetHasActivityTime:target.activityMinutes>0,
      logsWithTimestamp:(logs||[]).filter(x=>x.createdAt).length,
      note:"時間帯分析はcreatedAtを持つ新しい記録ほど精度が高く、導入前の過去ログは時間帯分析に含まれません。"
    }
  };
  try { localStorage.setItem(AI_ANALYSIS_PAYLOAD_KEY, JSON.stringify(payload)); } catch {}
  return payload;
}

window.buildAiAnalysisPayload = buildAiAnalysisPayload;

// レポート描画のたびに、選択日のAI分析用データも最新化する
const originalRenderAiSourcingSummaryForPayload = renderAiSourcingSummary;
renderAiSourcingSummary = function(dayStr) {
  originalRenderAiSourcingSummaryForPayload(dayStr);
  buildAiAnalysisPayload(dayStr || selectedDay || todayStr());
};


/* =========================
   OpenAI 詳細分析接続 v1
   Cloudflare Worker 経由。APIキーはブラウザに置かない。
========================= */
const AI_WORKER_URL = "https://sedori-gps-ai.momo-ano19.workers.dev";
const AI_DEEP_CACHE_KEY = "ai_deep_analysis_cache_v1";

function loadAiDeepCache() {
  try {
    const x = JSON.parse(localStorage.getItem(AI_DEEP_CACHE_KEY) || "{}");
    return x && typeof x === "object" && !Array.isArray(x) ? x : {};
  } catch { return {}; }
}

function saveAiDeepCache(cache) {
  try { localStorage.setItem(AI_DEEP_CACHE_KEY, JSON.stringify(cache || {})); } catch {}
}

function aiPayloadFingerprint(payload) {
  const copy = JSON.parse(JSON.stringify(payload || {}));
  delete copy.generatedAt;
  const text = JSON.stringify(copy);
  let h = 2166136261;
  for (let i=0;i<text.length;i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8,"0");
}

function formatAiDeepSavedAt(iso) {
  const d = new Date(iso || "");
  if (!Number.isFinite(d.getTime())) return "";
  return new Intl.DateTimeFormat("ja-JP", {timeZone:"Asia/Tokyo", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"}).format(d);
}

function aiDeepSectionKind(title) {
  const t = String(title || "");
  if (/総合評価|総評|結論|全体/.test(t)) return { cls:"overall", icon:"📊", label:"総合評価・今日の結論" };
  if (/良かった|強み|評価できる|プラス/.test(t)) return { cls:"good", icon:"👍", label:"良かった点" };
  if (/改善|課題|注意|弱み/.test(t)) return { cls:"improve", icon:"⚠️", label:"改善ポイント" };
  if (/店舗|時間帯|訪問間隔|傾向/.test(t)) return { cls:"store", icon:"🏪", label:"店舗・時間帯分析" };
  if (/次回|提案|アドバイス|行動|意識/.test(t)) return { cls:"next", icon:"🎯", label:"次回のアドバイス" };
  return { cls:"detail", icon:"🔎", label:t.replace(/^#+\s*|^\d+[\.．、)]\s*/g, "").trim() || "詳しい分析" };
}

function renderAiDeepAnalysisHtml(text) {
  const raw = String(text || "").replace(/\r/g, "").trim();
  if (!raw) return "";
  const lines = raw.split("\n");
  const sections = [];
  let current = { title:"", lines:[] };
  const isHeading = (line) => {
    const x = line.trim();
    if (!x) return false;
    if (/^#{1,4}\s+/.test(x)) return true;
    if (/^(?:\d+|[①-⑩])[\.．、):：]\s*/.test(x) && x.length < 80) return true;
    if (/^(?:【.+】|[■◆●]\s*.+)$/.test(x) && x.length < 80) return true;
    if (/^(?:総合評価|今日の結論|良かった点|改善(?:ポイント|点)|店舗・時間帯分析|店舗分析|時間帯分析|次回(?:の)?(?:提案|アドバイス|行動))\s*[：:]?/.test(x) && x.length < 100) return true;
    return false;
  };
  const push = () => {
    if (current.title || current.lines.some(x=>x.trim())) sections.push(current);
    current = { title:"", lines:[] };
  };
  for (const line of lines) {
    if (isHeading(line)) {
      push();
      current.title = line.trim().replace(/^#{1,4}\s*/, "").replace(/^【|】$/g, "");
    } else current.lines.push(line);
  }
  push();
  if (!sections.length) sections.push({title:"総合評価・今日の結論", lines:[raw]});

  return `<details class="aiDeepAccordion" open><summary class="aiDeepAccordionSummary"><span>🤖 AI仕入れ総評</span></summary><div class="aiDeepAccordionSub">タップで開閉できます｜蓄積データをもとにAIが分析した結果です</div><div class="aiDeepAnalysisCards">${sections.map((sec, idx)=>{
    const kind = aiDeepSectionKind(sec.title || (idx===0 ? "総合評価" : ""));
    const body = sec.lines.join("\n").trim();
    const displayTitle = sec.title ? sec.title.replace(/^\d+[\.．、):：]\s*/, "").trim() : kind.label;
    const safeBody = aiChatMarkdown(body);
    return `<section class="aiDeepCard aiDeepCard--${kind.cls}"><div class="aiDeepCardTitle"><span>${kind.icon}</span><span>${escapeHtml(displayTitle || kind.label)}</span></div><div class="aiDeepCardBody">${safeBody || "データ不足"}</div></section>`;
  }).join("")}</div></details>`;
}

function showAiDeepAnalysis(resultEl, analysis) {
  if (!resultEl) return;
  resultEl.hidden = false;
  resultEl.innerHTML = renderAiDeepAnalysisHtml(analysis);
}

function renderAiDeepAnalysisForDay(dayStr) {
  const resultEl = document.getElementById("aiDeepAnalysisResult");
  const metaEl = document.getElementById("aiDeepAnalysisMeta");
  const btn = document.getElementById("aiDeepAnalysisBtn");
  if (!resultEl || !btn) return;
  const day = dayStr || selectedDay || todayStr();
  const payload = buildAiAnalysisPayload(day);
  const fp = aiPayloadFingerprint(payload);
  const cached = loadAiDeepCache()[day];
  if (cached && cached.fingerprint === fp && cached.analysis) {
    showAiDeepAnalysis(resultEl, cached.analysis);
    btn.textContent = "🤖 AIで再分析";
    if (metaEl) metaEl.textContent = `保存済み分析：${formatAiDeepSavedAt(cached.createdAt)}（データが変わるまで再利用）`;
  } else {
    resultEl.hidden = true;
    resultEl.innerHTML = "";
    btn.textContent = "🤖 AIで詳しく分析";
    if (metaEl) metaEl.textContent = cached ? "記録が更新されています。AI分析を更新できます。" : "ボタンを押した時だけAPIを使用します。";
  }
}

async function requestAiDeepAnalysis() {
  const btn = document.getElementById("aiDeepAnalysisBtn");
  const resultEl = document.getElementById("aiDeepAnalysisResult");
  const metaEl = document.getElementById("aiDeepAnalysisMeta");
  if (!btn || !resultEl) return;
  const day = selectedDay || todayStr();
  const payload = buildAiAnalysisPayload(day);
  const fp = aiPayloadFingerprint(payload);
  const cache = loadAiDeepCache();
  const cached = cache[day];

  if (cached && cached.fingerprint === fp && cached.analysis) {
    showAiDeepAnalysis(resultEl, cached.analysis);
    if (metaEl) metaEl.textContent = `保存済み分析：${formatAiDeepSavedAt(cached.createdAt)}。再分析する場合はもう一度ボタンを押してください。`;
    // 2回目の明示クリックは再分析を許可
    if (btn.dataset.cacheShown !== "1") { btn.dataset.cacheShown = "1"; return; }
  }

  btn.disabled = true;
  btn.textContent = "AI分析中…";
  if (metaEl) metaEl.textContent = "仕入れデータをAIが分析しています。";
  resultEl.hidden = false;
  resultEl.innerHTML = `<div class="aiDeepAnalysisLoading">🤖 分析中です…</div>`;

  try {
    const res = await fetch(AI_WORKER_URL, {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({mode:"summary",analysisData:payload})
    });
    const data = await res.json().catch(()=>({}));
    if (!res.ok || !data.ok || !data.analysis) throw new Error(data.details || data.error || `HTTP ${res.status}`);

    cache[day] = { fingerprint:fp, analysis:String(data.analysis), createdAt:new Date().toISOString() };
    saveAiDeepCache(cache);
    showAiDeepAnalysis(resultEl, data.analysis);
    if (metaEl) metaEl.textContent = `分析結果を保存しました：${formatAiDeepSavedAt(cache[day].createdAt)}`;
    btn.dataset.cacheShown = "0";
  } catch (e) {
    resultEl.innerHTML = `<div class="aiDeepAnalysisError">AI分析に接続できませんでした。<br>${escapeHtml(String(e?.message || e))}</div>`;
    if (metaEl) metaEl.textContent = "Worker・APIキー・OpenAIの課金設定を確認してください。";
  } finally {
    btn.disabled = false;
    btn.textContent = "🤖 AIで再分析";
  }
}
window.requestAiDeepAnalysis = requestAiDeepAnalysis;

const originalRenderAiSourcingSummaryForDeepAi = renderAiSourcingSummary;
renderAiSourcingSummary = function(dayStr) {
  originalRenderAiSourcingSummaryForDeepAi(dayStr);
  const btn = document.getElementById("aiDeepAnalysisBtn");
  if (btn) btn.dataset.cacheShown = "0";
  renderAiDeepAnalysisForDay(dayStr || selectedDay || todayStr());
};


/* =========================
   月間AI総評 v1
   - 選択月の実績を月単位で集計
   - 日次AIとは別キャッシュ
========================= */
const AI_MONTHLY_CACHE_KEY = "ai_monthly_analysis_cache_v1";

function loadAiMonthlyCache() {
  try {
    const x = JSON.parse(localStorage.getItem(AI_MONTHLY_CACHE_KEY) || "{}");
    return x && typeof x === "object" && !Array.isArray(x) ? x : {};
  } catch { return {}; }
}
function saveAiMonthlyCache(cache) {
  try { localStorage.setItem(AI_MONTHLY_CACHE_KEY, JSON.stringify(cache || {})); } catch {}
}
function aiMonthDays(monthStr) {
  const logs = loadLogs();
  const set = new Set((logs || []).map(x=>ymd(x.date)).filter(d=>d && ym(d)===monthStr));
  return Array.from(set).sort().map(d=>aiEnrichDay(aiDayRawStats(logs,d))).filter(x=>x.visits>0 || x.success>0 || x.items>0 || x.profit!==0);
}
function aiMonthlyStoreAnalysis(logs, stores, monthStr) {
  const storeMap = new Map((stores || []).map(s=>[String(s.id),s]));
  const grouped = new Map();
  (logs || []).forEach(log=>{
    const d=ymd(log.date); if(!d || ym(d)!==monthStr) return;
    const id=String(log.storeId||""); if(!id) return;
    if(!grouped.has(id)) grouped.set(id,{storeId:id,visits:0,success:0,items:0,profit:0,visitDates:new Set()});
    const g=grouped.get(id), n=Number(log.delta||0);
    if(log.type==="visit"){g.visits+=n;if(n>0)g.visitDates.add(d);}
    else if(log.type==="success")g.success+=n;
    else if(log.type==="items")g.items+=n;
    else if(log.type==="profit"||log.type==="profit_adjust")g.profit+=n;
  });
  return Array.from(grouped.values()).map(g=>{
    const st=storeMap.get(g.storeId)||{};
    return {storeId:g.storeId,name:String(st.name||"不明店舗"),pref:String(st.pref||""),visits:g.visits,success:g.success,successRate:g.visits>0?g.success/g.visits*100:0,items:g.items,profit:g.profit,profitPerVisit:g.visits>0?g.profit/g.visits:0,visitDays:g.visitDates.size};
  }).filter(x=>x.visits>0||x.success>0||x.items>0||x.profit!==0).sort((a,b)=>b.profit-a.profit);
}
function buildAiMonthlyAnalysisPayload(monthStr = selectedMonth || currentMonthStr()) {
  const month=monthStr||currentMonthStr(), logs=loadLogs(), stores=loadStores();
  const days=aiMonthDays(month);
  const totals=days.reduce((a,x)=>{a.profit+=Number(x.profit||0);a.visits+=Number(x.visits||0);a.success+=Number(x.success||0);a.items+=Number(x.items||0);a.activityMinutes+=Number(x.activityMinutes||0);return a;},{profit:0,visits:0,success:0,items:0,activityMinutes:0});
  totals.successRate=totals.visits>0?totals.success/totals.visits*100:0;
  totals.profitPerVisit=totals.visits>0?totals.profit/totals.visits:0;
  totals.profitPerHour=totals.activityMinutes>0?totals.profit/(totals.activityMinutes/60):null;
  totals.visitsPerHour=totals.activityMinutes>0?totals.visits/(totals.activityMinutes/60):null;
  totals.itemsPerHour=totals.activityMinutes>0?totals.items/(totals.activityMinutes/60):null;
  totals.sourcingDays=days.length;
  const prevDate=new Date(`${month}-01T00:00:00`);prevDate.setMonth(prevDate.getMonth()-1);
  const prevMonth=`${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,"0")}`;
  const prevDays=aiMonthDays(prevMonth);
  const payload={schemaVersion:1,periodType:"month",generatedAt:new Date().toISOString(),targetMonth:month,totals,averagePerSourcingDay:aiAverageDays(days),dailyResults:days,storeDwell:aiDwellSummary({fromDay:`${month}-01`,throughDay:`${month}-31`}),topStores:aiMonthlyStoreAnalysis(logs,stores,month).slice(0,15),previousMonth:{month:prevMonth,averagePerSourcingDay:aiAverageDays(prevDays),sourcingDays:prevDays.length},dataQuality:{totalLogCount:(logs||[]).length,sourcingDays:days.length,timedSourcingDays:days.filter(x=>Number(x.activityMinutes||0)>0).length,logsWithTimestamp:(logs||[]).filter(x=>x.createdAt && ym(ymd(x.date))===month).length,note:"時間効率は仕入れセッション記録がある日のみ正確に評価できます。"}};
  return payload;
}
window.buildAiMonthlyAnalysisPayload=buildAiMonthlyAnalysisPayload;

function renderAiMonthlyAnalysisForMonth(monthStr) {
  const resultEl=document.getElementById("aiMonthlyAnalysisResult"),metaEl=document.getElementById("aiMonthlyAnalysisMeta"),btn=document.getElementById("aiMonthlyAnalysisBtn"),title=document.getElementById("aiMonthlySummaryTitle");
  if(!resultEl||!btn)return;
  const month=monthStr||selectedMonth||currentMonthStr();
  if(title)title.textContent=`📅 ${month} のAI月間総評`;
  const payload=buildAiMonthlyAnalysisPayload(month),fp=aiPayloadFingerprint(payload),cached=loadAiMonthlyCache()[month];
  btn.dataset.cacheShown="0";
  if(cached&&cached.fingerprint===fp&&cached.analysis){showAiDeepAnalysis(resultEl,cached.analysis);btn.textContent="📅 この月をAIで再分析";if(metaEl)metaEl.textContent=`保存済み月間総評：${formatAiDeepSavedAt(cached.createdAt)}（データが変わるまで再利用）`;}
  else{resultEl.hidden=true;resultEl.innerHTML="";btn.textContent="📅 この月をAIで総評";if(metaEl)metaEl.textContent=cached?"この月の記録が更新されています。月間総評を更新できます。":"ボタンを押した時だけAPIを使用します。";}
}

async function requestAiMonthlyAnalysis(){
  const btn=document.getElementById("aiMonthlyAnalysisBtn"),resultEl=document.getElementById("aiMonthlyAnalysisResult"),metaEl=document.getElementById("aiMonthlyAnalysisMeta");
  if(!btn||!resultEl)return;
  const month=selectedMonth||currentMonthStr(),payload=buildAiMonthlyAnalysisPayload(month),fp=aiPayloadFingerprint(payload),cache=loadAiMonthlyCache(),cached=cache[month];
  if(cached&&cached.fingerprint===fp&&cached.analysis){showAiDeepAnalysis(resultEl,cached.analysis);if(metaEl)metaEl.textContent=`保存済み月間総評：${formatAiDeepSavedAt(cached.createdAt)}。再分析する場合はもう一度押してください。`;if(btn.dataset.cacheShown!=="1"){btn.dataset.cacheShown="1";return;}}
  btn.disabled=true;btn.textContent="月間AI分析中…";resultEl.hidden=false;resultEl.innerHTML='<div class="aiDeepAnalysisLoading">🤖 1か月分を分析中です…</div>';if(metaEl)metaEl.textContent="選択月の仕入れデータをAIが分析しています。";
  try{
    const res=await fetch(AI_WORKER_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"monthly_summary",analysisData:payload})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.ok||!data.analysis)throw new Error(data.details||data.error||`HTTP ${res.status}`);
    cache[month]={fingerprint:fp,analysis:String(data.analysis),createdAt:new Date().toISOString()};saveAiMonthlyCache(cache);showAiDeepAnalysis(resultEl,data.analysis);if(metaEl)metaEl.textContent=`月間総評を保存しました：${formatAiDeepSavedAt(cache[month].createdAt)}`;btn.dataset.cacheShown="0";
  }catch(e){resultEl.innerHTML=`<div class="aiDeepAnalysisError">月間AI分析に接続できませんでした。<br>${escapeHtml(String(e?.message||e))}</div>`;if(metaEl)metaEl.textContent="Workerが月間分析対応版か確認してください。";}
  finally{btn.disabled=false;btn.textContent="📅 この月をAIで再分析";}
}
window.requestAiMonthlyAnalysis=requestAiMonthlyAnalysis;

const originalBootReportForMonthlyAi=bootReport;
bootReport=function(){originalBootReportForMonthlyAi();renderAiMonthlyAnalysisForMonth(selectedMonth||currentMonthStr());};

/* =========================
   AI次回仕入れプラン v1
========================= */
const AI_NEXT_PLAN_CACHE_KEY = "ai_next_plan_cache_v2_local_hours";

function aiPlanTomorrowStr() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Tokyo", year:"numeric", month:"2-digit", day:"2-digit"}).formatToParts(now);
  const y=Number(parts.find(x=>x.type==="year")?.value), m=Number(parts.find(x=>x.type==="month")?.value), d=Number(parts.find(x=>x.type==="day")?.value);
  const dt = new Date(Date.UTC(y,m-1,d+1,3));
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Tokyo", year:"numeric", month:"2-digit", day:"2-digit"}).format(dt);
}

function initAiNextPlanInputs() {
  // 入力欄は初期値を入れず、ユーザーが使う時に指定する。
}

function loadAiNextPlanCache() {
  try { const x=JSON.parse(localStorage.getItem(AI_NEXT_PLAN_CACHE_KEY)||"{}"); return x&&typeof x==="object"&&!Array.isArray(x)?x:{}; } catch { return {}; }
}
function saveAiNextPlanCache(x) { try { localStorage.setItem(AI_NEXT_PLAN_CACHE_KEY, JSON.stringify(x||{})); } catch {} }

function aiHasValidStoreCoords(lat,lng) {
  if (lat == null || lng == null || String(lat).trim()==="" || String(lng).trim()==="") return false;
  const a=Number(lat), b=Number(lng);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a)<=90 && Math.abs(b)<=180 && !(a===0 && b===0);
}

function buildAiNextPlanPayload() {
  const plannedDate=document.getElementById("aiPlanDate")?.value || "";
  const startTime=document.getElementById("aiPlanStartTime")?.value || "";
  const hoursRaw=document.getElementById("aiPlanHours")?.value || "";
  const targetRaw=document.getElementById("aiPlanTargetProfit")?.value || "";
  const hours=hoursRaw === "" ? null : Math.max(.5, Math.min(16, Number(hoursRaw)));
  const targetProfit=targetRaw === "" ? null : Math.max(0, Number(targetRaw));
  const cutoff = plannedDate > todayStr() ? todayStr() : plannedDate;
  const logs=loadLogs(), stores=loadStores();
  const history=aiStoreAnalysis(logs, stores, cutoff);
  const historyMap=new Map(history.map(x=>[String(x.storeId),x]));
  const dwellMap=new Map(aiDwellSummary({throughDay:cutoff}).byStore.map(x=>[x.storeId,x]));
  const candidates=(stores||[]).map(s=>{
    const h=historyMap.get(String(s.id)) || {visits:0,success:0,successRate:0,items:0,profit:0,profitPerVisit:0,lastVisitDate:null};
    const dwell=dwellMap.get(String(s.id));
    const daysSince=h.lastVisitDate ? aiDateDiffDays(h.lastVisitDate, todayStr()) : null;
    const daysAtPlan=h.lastVisitDate && plannedDate ? aiDateDiffDays(h.lastVisitDate, plannedDate) : null;
    return {
      storeId:String(s.id||""), name:String(s.name||""), pref:String(s.pref||""), address:String(s.address||""),
      visits:Number(h.visits||0), success:Number(h.success||0), successRate:Number(h.successRate||0), items:Number(h.items||0),
      totalProfit:Number(h.profit||0), expectedProfitPerVisit:Number(h.profitPerVisit||0), lastVisitDate:h.lastVisitDate||null,
      measuredDwellMinutes:dwell?.averageMinutes??null, measuredDwellSamples:dwell?.samples||0,
      daysSinceLastVisit:daysSince, daysSinceLastVisitAtPlan:daysAtPlan,
      hasCoordinates:aiHasValidStoreCoords(s.lat,s.lng),
      lat:aiHasValidStoreCoords(s.lat,s.lng)?Number(s.lat):null, lng:aiHasValidStoreCoords(s.lat,s.lng)?Number(s.lng):null
    };
  }).filter(x=>x.name).sort((a,b)=>aiRoutePriorityRate(b)-aiRoutePriorityRate(a) || b.successRate-a.successRate || b.expectedProfitPerVisit-a.expectedProfitPerVisit);

  const activeDays=Array.from(new Set((logs||[]).map(x=>ymd(x.date)).filter(d=>d && d<plannedDate))).sort().reverse();
  const recent30=activeDays.slice(0,30).map(d=>aiEnrichDay(aiDayRawStats(logs,d))).filter(x=>x.visits>0||x.success>0||x.items>0||x.profit!==0);
  const wd=aiWeekdayLabel(plannedDate);
  const sameWd=activeDays.filter(d=>aiWeekdayLabel(d)===wd).slice(0,12).map(d=>aiEnrichDay(aiDayRawStats(logs,d))).filter(x=>x.visits>0||x.success>0||x.items>0||x.profit!==0);
  return {
    schemaVersion:3, generatedAt:new Date().toISOString(), requestType:"next_sourcing_plan",
    conditions:{plannedDate, weekday:wd, startTime, plannedHours:hours, targetProfit,
      timeBudgetDefinition:"仕入れ予定時間は現地の店舗滞在・店舗間移動・休憩の合計。自宅から最初の店舗までの往路と最後の店舗から自宅までの復路は含めない。",
      startTimeDefinition:"開始予定時刻は最初の店舗で仕入れを開始する現地時刻。自宅の出発時刻ではない。",
      firstStoreTravelPolicy:"最初の店舗までの自宅からの距離・所要時間を現地仕入れ時間から差し引かない。初回移動の遠さだけを理由に遠征候補を除外しない。",
      betweenStoresTravelPolicy:"2店舗目以降は店舗間の移動時間を現地仕入れ時間に含め、地理的に近い店舗を優先。県境を越える候補も可。",
      returnTravelPolicy:"最後の店舗から自宅までの帰路は現地仕入れ時間に含めない。",
      priorityPolicy:"実績のある店舗の仕入れ成功率を最優先し、期待利益・補充周期・店舗間移動を補助評価する。未訪問店舗は成功率不明として扱う。",
      scheduleAccuracyPolicy:"営業時間や実際の道路移動時間が不明な場合は推定と明記し、確定値を捏造しない。"},
    benchmarks:{recent30:aiAverageDays(recent30), sameWeekday:aiAverageDays(sameWd)},
    timeBands:aiTimeBandAnalysis(logs, cutoff), storeDwell:aiDwellSummary({throughDay:cutoff}), candidates,
    dataQuality:{totalStores:(stores||[]).length, candidateStores:candidates.length, totalLogCount:(logs||[]).length, recentSampleDays:recent30.length, sameWeekdaySampleDays:sameWd.length, note:"訪問時刻の記録開始前は時間帯データが不足します。未訪問店舗は実績0として候補に含まれます。"}
  };
}

function aiPlanFingerprint(payload) { return aiPayloadFingerprint(payload); }

let currentAiNextPlanText = "";

function extractAiPlanStoreIds(planText) {
  const text=String(planText||"");
  const stores=loadStores();
  const hits=[];
  for (const s of stores) {
    const name=String(s?.name||"").trim();
    if (!name || !s?.id) continue;
    const pos=text.indexOf(name);
    if (pos>=0) hits.push({id:String(s.id),name,pos,len:name.length});
  }
  // 同じ位置で名称が重なる場合は長い店舗名を優先し、同一IDは1回だけにする
  hits.sort((a,b)=>a.pos-b.pos || b.len-a.len);
  const used=new Set(), out=[];
  for (const h of hits) {
    if (used.has(h.id)) continue;
    used.add(h.id); out.push(h);
  }
  return out;
}

function updateAiPlanRouteAction(planText) {
  currentAiNextPlanText=String(planText||"");
  const wrap=document.getElementById("aiNextPlanRouteActions");
  const meta=document.getElementById("aiApplyRouteMeta");
  const btn=document.getElementById("aiApplyRouteBtn");
  if (!wrap || !btn) return;
  const hits=extractAiPlanStoreIds(currentAiNextPlanText);
  wrap.hidden=false;
  btn.disabled=hits.length===0;
  if (meta) meta.textContent=hits.length
    ? `登録店舗と ${hits.length} 店舗一致しました。AIの提案順で「今日行く」に反映します。`
    : "AIプラン内の店舗名と登録店舗が一致しませんでした。ルートへの自動反映は行いません。";
}

function applyAiNextPlanToTodayRoute() {
  if (aiSelectedRoute && aiSelectedRoute.length) { aiSaveSelectedRoute(); return; }
  const hits=extractAiPlanStoreIds(currentAiNextPlanText);
  if (!hits.length) { alert("AIプラン内で登録店舗と一致する店舗が見つかりませんでした。"); return; }
  const stores=loadStores();
  const current=(stores||[]).filter(s=>s.today).length;
  const names=hits.map(x=>x.name);
  const preview=names.slice(0,8).map((n,i)=>`${i+1}. ${n}`).join("\n") + (names.length>8?`\n…ほか${names.length-8}店舗`:"");
  const msg=(current>0
    ? `現在の「今日行く」${current}店舗をAIプランに置き換えます。\n\n`
    : "AIプランを「今日のルート」に設定します。\n\n")
    + preview + "\n\nこの内容で反映しますか？";
  if (!confirm(msg)) return;

  const idSet=new Set(hits.map(x=>x.id));
  for (const s of stores) s.today=idSet.has(String(s.id));
  saveStores(stores);
  const order=hits.map(x=>x.id);
  try {
    localStorage.setItem("today_route_order", JSON.stringify(order));
    // 旧キーが残っている環境でも同じ順番になるよう同期
    ["sedori_today_route_order_v2","sedori_today_route_order_v1","sedori_today_route_order"].forEach(k=>localStorage.setItem(k,JSON.stringify(order)));
    localStorage.setItem("today_route_visited_ids", JSON.stringify([]));
  } catch(e) { console.error("AI route save error",e); }
  invalidateReportCache();
  const meta=document.getElementById("aiApplyRouteMeta");
  if (meta) meta.textContent=`✅ ${order.length}店舗をAI推奨順で今日のルートに設定しました。トップ画面で確認できます。`;
  alert(`AIプランの${order.length}店舗を「今日のルート」に設定しました。`);
}
window.applyAiNextPlanToTodayRoute=applyAiNextPlanToTodayRoute;

/* =========================
   AI × 移動効率 ルート最適化 v1
   - ブラウザ現在地を開始地点として使用
   - 道路距離ではなく座標間の直線距離
   - AIが選んだ店舗だけを対象に並べ替える
========================= */
function aiRouteHaversineKm(aLat,aLng,bLat,bLng) {
  const R=6371, rad=x=>Number(x)*Math.PI/180;
  const dLat=rad(bLat-aLat), dLng=rad(bLng-aLng);
  const q=Math.sin(dLat/2)**2 + Math.cos(rad(aLat))*Math.cos(rad(bLat))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(q));
}

function aiRouteCandidateMap() {
  try {
    const payload=buildAiNextPlanPayload();
    return new Map((payload.candidates||[]).map(x=>[String(x.storeId),x]));
  } catch { return new Map(); }
}

// 仕入れ成功確率を最優先。少数訪問の100%を過信しないよう平滑化する。
function aiRoutePriorityRate(c) {
  if (!c) return 0;
  const visits=Math.max(0,Number(c.visits)||0);
  const successes=Math.min(visits,Math.max(0,Number(c.success)||0));
  // 事前値30%、仮想訪問4回。未訪問店は既知の成功店舗より低く評価。
  return (successes+1.2)/(visits+4);
}

function aiRouteValueScore(c) {
  if (!c) return .35;
  const visits=Math.max(0,Number(c.visits)||0);
  const probability=aiRoutePriorityRate(c);
  const expected=Math.max(0,Number(c.expectedProfitPerVisit)||0);
  const days=c.daysSinceLastVisit==null?21:Math.max(0,Number(c.daysSinceLastVisit)||0);
  const profitBonus=Math.min(.18,Math.log1p(expected/1000)*.035);
  // 直近訪問を強く抑制。30日以上経過した優良店を積極的に再訪。
  const revisitFactor=c.daysSinceLastVisit==null?.82:days<=1?.08:days<=3?.18:days<=7?.34:days<=14?.60:days<=21?.82:days<=29?1:days<=44?1.23:days<=60?1.34:1.42;
  const sampleFactor=visits===0?.72:Math.min(1,.85+visits*.03);
  return Math.max(.04,(.2+probability*3.8)*(1+profitBonus)*revisitFactor*sampleFactor);
}

function optimizeAiRouteFromPoint(hits,startLat,startLng) {
  const stores=loadStores(), storeMap=new Map(stores.map(s=>[String(s.id),s]));
  const candidateMap=aiRouteCandidateMap();
  const selectedIds=new Set(hits.map(h=>String(h.id)));
  const plannedHours=Number(document.getElementById("aiPlanHours")?.value)||0;
  // 移動込みで1店舗45〜60分を暫定上限に。過去実績があればそちらを優先。
  const payload=buildAiNextPlanPayload();
  const historicalRate=Number(payload.benchmarks?.recent30?.visitsPerHour)||0;
  const perHour=historicalRate>0 ? Math.min(2.5,Math.max(.5,historicalRate)) : 1.1;
  const maxStops=plannedHours>0 ? Math.max(1,Math.min(25,Math.round(plannedHours*perHour))) : Math.max(1,hits.length);
  const pool=[];
  for (const s of stores) {
    if (!aiHasValidStoreCoords(s.lat,s.lng)) continue;
    const id=String(s.id), c=candidateMap.get(id);
    const fromStart=aiRouteHaversineKm(startLat,startLng,Number(s.lat),Number(s.lng));
    // 登録店舗全体を対象にしつつ、AI推薦店舗には優先ボーナスを付与。
    const value=aiRouteValueScore(c)*(selectedIds.has(id)?1.04:1);
    pool.push({id,name:String(s.name||id),lat:Number(s.lat),lng:Number(s.lng),c,fromStart,value,aiSelected:selectedIds.has(id)});
  }
  const ordered=[], remaining=pool;
  let lat=Number(startLat),lng=Number(startLng),totalKm=0;
  while (remaining.length && ordered.length<maxStops) {
    let bestI=-1,bestScore=-Infinity,bestDist=0;
    remaining.forEach((x,i)=>{
      const dist=aiRouteHaversineKm(lat,lng,x.lat,x.lng);
      // 現在地からの遠さも評価し、無駄な遠征・折り返しを抑える。
      const score=x.value/(Math.pow(dist+2,.55)*Math.pow(x.fromStart+4,.12));
      if(score>bestScore){bestScore=score;bestI=i;bestDist=dist;}
    });
    if(bestI<0)break;
    const [pick]=remaining.splice(bestI,1);
    totalKm+=bestDist;ordered.push({...pick,legKm:bestDist});lat=pick.lat;lng=pick.lng;
  }
  const noCoords=hits.filter(h=>!aiHasValidStoreCoords(storeMap.get(String(h.id))?.lat,storeMap.get(String(h.id))?.lng));
  return {ordered,optimizedCount:ordered.length,noCoordsCount:noCoords.length,straightKm:totalKm,maxStops,addedCount:ordered.filter(x=>!x.aiSelected).length,omittedCount:hits.filter(h=>!ordered.some(x=>x.id===String(h.id))).length};
}

function saveAiRouteOrder(hits) {
  const stores=loadStores(), idSet=new Set(hits.map(x=>String(x.id)));
  for (const s of stores) s.today=idSet.has(String(s.id));
  saveStores(stores);
  const order=hits.map(x=>String(x.id));
  try {
    localStorage.setItem("today_route_order",JSON.stringify(order));
    ["sedori_today_route_order_v2","sedori_today_route_order_v1","sedori_today_route_order"].forEach(k=>localStorage.setItem(k,JSON.stringify(order)));
    localStorage.setItem("today_route_visited_ids",JSON.stringify([]));
  } catch(e) { console.error("AI optimized route save error",e); }
  invalidateReportCache();
  return order;
}

function applyAiOptimizedPlanToTodayRoute() {
  const hits=extractAiPlanStoreIds(currentAiNextPlanText);
  if (!hits.length) { alert("AIプラン内で登録店舗と一致する店舗が見つかりませんでした。"); return; }
  if (!navigator.geolocation) { alert("この端末では現在地を取得できないため、AI提案順で反映します。"); applyAiNextPlanToTodayRoute(); return; }
  const btn=document.getElementById("aiOptimizeRouteBtn"),meta=document.getElementById("aiApplyRouteMeta");
  if (btn) { btn.disabled=true; btn.textContent="📍 現在地を取得中…"; }
  if (meta) meta.textContent="現在地を取得して、AI店舗評価と移動距離を組み合わせています…";
  navigator.geolocation.getCurrentPosition(pos=>{
    if (btn) { btn.disabled=false; btn.textContent="⚡ 現在地から移動効率も含めて最適化"; }
    const result=optimizeAiRouteFromPoint(hits,pos.coords.latitude,pos.coords.longitude);
    const preview=result.ordered.slice(0,8).map((x,i)=>`${i+1}. ${x.name}${Number.isFinite(x.legKm)?`（直線 約${x.legKm.toFixed(1)}km）`:"（座標未登録）"}`).join("\n");
    const current=loadStores().filter(s=>s.today).length;
    const warning=result.noCoordsCount?`\n\n※ AI提案中の座標未登録 ${result.noCoordsCount}店舗は距離を計算できないため対象外です。`:"";
    const msg=`${current?`現在の「今日行く」${current}店舗を置き換えます。\n\n`:""}現在地・店舗実績・移動効率から登録店舗全体を再選定しました（最大${result.maxStops}店舗）。\nAI提案外から追加：${result.addedCount}店舗／AI提案から除外：${result.omittedCount}店舗\n\n${preview}${result.ordered.length>8?`\n…ほか${result.ordered.length-8}店舗`:""}${warning}\n\n※距離は道路距離ではなく直線距離です。\nこの順番で反映しますか？`;
    if (!confirm(msg)) { if(meta) meta.textContent="最適化ルートの反映をキャンセルしました。"; return; }
    const order=saveAiRouteOrder(result.ordered);
    if (meta) meta.textContent=`✅ ${order.length}店舗を移動効率込みで設定しました。座標あり${result.optimizedCount}店舗（新規候補${result.addedCount}店舗）。`;
    alert(`AI×移動効率ルートを設定しました。\n${order.length}店舗を「今日のルート」に反映しました。`);
  },err=>{
    if (btn) { btn.disabled=false; btn.textContent="⚡ 現在地から移動効率も含めて最適化"; }
    if (meta) meta.textContent="現在地を取得できませんでした。位置情報を許可すると移動効率最適化を使えます。";
    alert("現在地を取得できませんでした。\nブラウザの位置情報を許可して再度お試しください。\n\nAI提案順の反映ボタンはそのまま使用できます。");
  },{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
}
window.applyAiOptimizedPlanToTodayRoute=applyAiOptimizedPlanToTodayRoute;
function aiPlanSectionKind(title) {
  const t=String(title||"");
  if (/おすすめプラン|プラン概要|結論/.test(t)) return {cls:"summary",icon:"🧭",label:"おすすめプラン"};
  if (/店舗順|優先店舗|回る順|スケジュール/.test(t)) return {cls:"route",icon:"🏪",label:"優先店舗・時間配分"};
  if (/理由|選定/.test(t)) return {cls:"reason",icon:"🔎",label:"選定理由"};
  if (/期待利益|目標|見込み/.test(t)) return {cls:"target",icon:"💰",label:"期待利益・目標"};
  if (/戦略|狙い|アドバイス/.test(t)) return {cls:"strategy",icon:"🎯",label:"AI戦略"};
  return {cls:"caution",icon:"💡",label:t||"補足"};
}
function renderAiNextPlanHtml(text) {
  const raw=String(text||"").replace(/\r/g,"").trim(); if(!raw)return "";
  const lines=raw.split("\n"), sections=[]; let cur={title:"",lines:[]};
  const isHead=line=>{const x=line.trim();return /^#{1,4}\s+/.test(x)||/^(?:\d+|[①-⑩])[\.．、):：]\s*/.test(x)&&x.length<90||/^【.+】$/.test(x)||/^(?:おすすめプラン|プラン概要|優先店舗|店舗順|回る順|スケジュール|選定理由|期待利益|目標|AI戦略|戦略|注意点)\s*[：:]?/.test(x)&&x.length<100;};
  const push=()=>{if(cur.title||cur.lines.some(x=>x.trim()))sections.push(cur);cur={title:"",lines:[]};};
  for(const line of lines){if(isHead(line)){push();cur.title=line.trim().replace(/^#{1,4}\s*/,"").replace(/^【|】$/g,"");}else cur.lines.push(line);} push();
  if(!sections.length)sections.push({title:"おすすめプラン",lines:[raw]});
  return `<div class="aiDeepAnalysisHeader"><div class="aiDeepAnalysisTitle">🧭 AI次回仕入れプラン</div><div class="aiDeepAnalysisSub">蓄積データと入力条件からAIが作成したプランです</div></div><div class="aiPlanCards">${sections.map((s,i)=>{const k=aiPlanSectionKind(s.title||(i===0?"おすすめプラン":""));const body=aiChatMarkdown(s.lines.join("\n").trim());return `<section class="aiPlanCard aiPlanCard--${k.cls}"><div class="aiPlanCardTitle"><span>${k.icon}</span><span>${escapeHtml(s.title||k.label)}</span></div><div class="aiPlanCardBody">${body||"データ不足"}</div></section>`;}).join("")}</div>`;
}

async function requestAiNextPlan() {
  const btn=document.getElementById("aiNextPlanBtn"), result=document.getElementById("aiNextPlanResult"), meta=document.getElementById("aiNextPlanMeta");
  if(!btn||!result)return;
  const plannedDate=document.getElementById("aiPlanDate")?.value || "";
  const startTime=document.getElementById("aiPlanStartTime")?.value || "";
  const hoursRaw=document.getElementById("aiPlanHours")?.value || "";
  if(!plannedDate || !startTime || !hoursRaw){
    result.hidden=false;
    result.innerHTML='<div class="aiDeepAnalysisError">予定日・開始予定・仕入れ予定時間を入力してください。<br>目標利益は未入力でも作成できます。</div>';
    if(meta)meta.textContent="条件を入力してからAIプランを作成してください。";
    return;
  }
  aiRouteLastWorkerText='';
  const payload=buildAiNextPlanPayload(), fp=aiPlanFingerprint(payload), cache=loadAiNextPlanCache(), cached=cache[fp];
  if(cached?.plan && btn.dataset.cacheShown!=="1") { result.hidden=false; await aiPrepareRouteChoices(); aiRouteLastWorkerText=String(cached.plan); result.innerHTML=aiRouteConsistentPlanHtml(cached.plan); updateAiPlanRouteAction(cached.plan); btn.dataset.cacheShown="1"; if(meta)meta.textContent=`保存済みプラン：${formatAiDeepSavedAt(cached.createdAt)}。条件が同じなら再利用します。`; return; }
  btn.disabled=true; btn.textContent="AIプラン作成中…"; result.hidden=false; result.innerHTML='<div class="aiDeepAnalysisLoading">🤖 店舗実績を分析してプランを作成しています…</div>'; if(meta)meta.textContent="現地の仕入れ・店舗間移動・休憩で時間を計算します（自宅からの往復は除外）。";
  try {
    // APIへ送る候補データはAI判断に必要な項目だけに絞る。
    // 住所・緯度経度は端末内のルート最適化では使うが、AI本文生成には送らない。
    const apiPayload={...payload,planningRules:payload.conditions,candidates:(payload.candidates||[]).slice(0,40).map(c=>({
      storeId:c.storeId,name:c.name,pref:c.pref,visits:c.visits,success:c.success,
      successRate:c.successRate,items:c.items,totalProfit:c.totalProfit,
      expectedProfitPerVisit:c.expectedProfitPerVisit,lastVisitDate:c.lastVisitDate,
      daysSinceLastVisit:c.daysSinceLastVisit, daysSinceLastVisitAtPlan:c.daysSinceLastVisitAtPlan
    }))};
    const res=await fetch(AI_WORKER_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"next_plan",analysisData:apiPayload,conditions:apiPayload.conditions})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.ok||!data.analysis){
      const detail=String(data.details||data.error||`HTTP ${res.status}`);
      const err=new Error(detail); err.httpStatus=res.status; throw err;
    }
    cache[fp]={plan:String(data.analysis),createdAt:new Date().toISOString(),conditions:payload.conditions}; saveAiNextPlanCache(cache);
    await aiPrepareRouteChoices(); aiRouteLastWorkerText=String(data.analysis); result.innerHTML=aiRouteConsistentPlanHtml(data.analysis); updateAiPlanRouteAction(data.analysis); btn.dataset.cacheShown="0"; if(meta)meta.textContent=`プランを保存しました：${formatAiDeepSavedAt(cache[fp].createdAt)}`;
  } catch(e) {
    const msg=String(e?.message||e||"");
    const isRateLimit=/rate limit|tokens per min|tpm|429/i.test(msg)||Number(e?.httpStatus)===429;
    if(isRateLimit){
      result.innerHTML='<div class="aiDeepAnalysisError"><strong>⚠️ AIの一時的な利用上限に達しました。</strong><br><br>少し時間を空けてから、もう一度お試しください。<br>仕入れデータやアプリ本体に問題はありません。</div>';
      if(meta)meta.textContent="OpenAI APIの利用上限による一時的な制限です。Workerの更新は不要です。";
    }else{
      result.innerHTML=`<div class="aiDeepAnalysisError">AIプランを作成できませんでした。<br>${escapeHtml(msg)}</div>`;
      if(meta)meta.textContent="通信状態を確認して、もう一度お試しください。";
    }
  }
  finally {btn.disabled=false;btn.textContent="🤖 次回の仕入れプランを作る";}
}
window.requestAiNextPlan=requestAiNextPlan;


/* =========================
   仕入れルート選択 v3
   - AI本文とは別に登録店舗全体から端末側で算出
   - 最初の店舗への往路・最後の店舗からの帰路は時間予算外
   - 道路距離API未使用のため直線距離ベースの推定
========================= */
let aiRouteOptions=[], aiSelectedRoute=[], aiRouteChoiceIndex=0, aiRouteExcludedIds=new Set(), aiRouteOrigin=null;
function aiRouteAllCandidates(){
  const payload=buildAiNextPlanPayload();
  return (payload.candidates||[]).filter(x=>x.hasCoordinates && x.storeId && x.name);
}
function aiRouteEstimateHours(km){return km*1.35/38;} // 道路時間ではなく概算
function aiRoutePace(){
  const payload=buildAiNextPlanPayload();
  const recent=payload.benchmarks?.recent30;
  const weekday=payload.benchmarks?.sameWeekday;
  // 実際の開始・終了記録がある日の訪問数÷活動時間。サンプル不足時は控えめに推定。
  const rate=Number(recent?.visitsPerHour)||Number(weekday?.visitsPerHour)||0;
  const timed=Number(recent?.timedSampleDays)||Number(weekday?.timedSampleDays)||0;
  const effective=rate>0&&timed>=2?rate:rate>0?Math.min(rate,2.2):2;
  return {rate:Math.max(.8,Math.min(5,effective)),timed,measured:rate>0};
}
function aiRouteDwellHours(store){
  if (store && Number(store.measuredDwellSamples)>=2 && Number.isFinite(Number(store.measuredDwellMinutes))) {
    return Math.max(.05, Math.min(3, Number(store.measuredDwellMinutes)/60));
  }
  // 訪問ペースには店舗間移動も含まれる。平均移動を別計上するため滞在をやや短く推定。
  return Math.max(.10,Math.min(.48,1/aiRoutePace().rate*.72));
}
// 時間予算内で「追加する価値」のある店舗を1店ずつ挿入する。
// 初回店舗への移動と帰路は時間予算外。店舗間移動のみを計上する。
function aiRouteOrderAround(anchor,candidates,hours,origin,strategy="balanced"){
  const pool=candidates.filter(x=>!aiRouteExcludedIds.has(String(x.storeId)));
  const mandatory=pool.find(x=>String(x.storeId)===String(anchor.storeId));
  if(!mandatory)return [];
  const dwellFor=x=>aiRouteDwellHours(x);
  if(dwellFor(mandatory)>hours)return [];
  // 市町村で区切らず、店舗間の距離を優先。離れた店舗は別ルートの軸として評価。
  // 直線距離ベースの概算で1区間30分、移動合計は予定時間の35%を上限とする。
  const maxLegHours=.5;
  const maxTravelHours=hours*.35;
  const cluster=pool.filter(x=>aiRouteHaversineKm(x.lat,x.lng,mandatory.lat,mandatory.lng)<=Math.max(30,Math.min(110,hours*15)));
  const selected=[mandatory],used=new Set([String(mandatory.storeId)]);
  let elapsed=dwellFor(mandatory);
  let travelHours=0;
  const leg=(a,b)=>aiRouteEstimateHours(aiRouteHaversineKm(a.lat,a.lng,b.lat,b.lng));
  // 過去利益・成功率・再訪間隔・実績数を加味した、追加訪問の相対価値。
  // 未訪問店は少しだけ探索余地を残すが、直近訪問や低期待値は優先しない。
  const value=x=>{
    const visits=Math.max(0,Number(x.visits)||0);
    const avg=Math.max(0,Number(x.expectedProfitPerVisit)||0);
    const rate=aiRoutePriorityRate(x);
    const days=x.daysSinceLastVisitAtPlan??x.daysSinceLastVisit;
    const revisit=days==null?.65:Number(days)<=3?.12:Number(days)<=7?.3:Number(days)<=14?.55:Number(days)<30?.85:1.12;
    const reliability=visits/(visits+5);
    return (avg*reliability+350*rate+(!visits?120:0))*revisit;
  };
  // 時間を使い切るための水増しはしない。優良店舗の寄り道価値を
  // ルート全体の追加利益/追加時間で判断する。
  const anchorValue=value(mandatory);
  const minimumHourlyValue=Math.max(350,Math.min(1750,anchorValue*.16));
  // 「平均利益が高いから1店舗だけ」という解を避け、追加にかかる時間と価値を比較。
  // 追加店舗が利益の小さい寄り道なら採用しない。
  while(selected.length<45){
    let best=null;
    for(const x of cluster){
      if(used.has(String(x.storeId)))continue;
      const v=value(x);
      if(v<180)continue;
      for(let pos=0;pos<=selected.length;pos++){
        const before=pos>0?selected[pos-1]:null;
        const after=pos<selected.length?selected[pos]:null;
        const beforeLeg=before?leg(before,x):0;
        const afterLeg=after?leg(x,after):0;
        if(beforeLeg>maxLegHours+1e-8||afterLeg>maxLegHours+1e-8)continue;
        const extraTravel=beforeLeg+afterLeg-(before&&after?leg(before,after):0);
        if(travelHours+extraTravel>maxTravelHours+1e-8)continue;
        const extra=dwellFor(x)+extraTravel;
        if(elapsed+extra>hours+1e-8)continue;
        // 移動時間の長い寄り道は、相応の利益が必要。
        const efficiency=v/(extra*60+10);
        if(efficiency*60<minimumHourlyValue)continue;
        if(extraTravel>0.75 && v<2500)continue;
        // 利益効率一辺倒だと短い高利益ルートで止まりやすい。
        // 複数の成長方針を試し、完成ルート全体で最終比較する。
        const extraMinutes=extra*60;
        const travelMinutes=Math.max(0,extraTravel*60);
        const priority=strategy==="total"
          ? v-10*travelMinutes
          : strategy==="near"
            ? v/(extraMinutes+10)-travelMinutes*.9
            : v/(extraMinutes+10)+v/2500-travelMinutes*.12;
        if(!best||priority>best.priority)best={x,pos,extra,efficiency,priority};
      }
    }
    if(!best)break;
    selected.splice(best.pos,0,best.x);
    used.add(String(best.x.storeId));elapsed+=best.extra;
    travelHours=selected.reduce((sum,x,i)=>sum+(i?leg(selected[i-1],x):0),0);
  }
  // 現在地は順路の参考情報だが、最初の店舗までの移動は予算に含めない。
  // 出発地点に近い端から巡回できるなら順路を反転する。
  if(origin&&selected.length>1){
    const first=aiRouteHaversineKm(origin.lat,origin.lng,selected[0].lat,selected[0].lng);
    const last=aiRouteHaversineKm(origin.lat,origin.lng,selected[selected.length-1].lat,selected[selected.length-1].lng);
    if(last<first)selected.reverse();
  }
  // 採用後、局所的な並べ替えで折り返しを減らす（先頭への往路は予算外）。
  for(let pass=0;pass<3;pass++){
    let improved=false;
    for(let i=0;i<selected.length-1;i++)for(let j=i+1;j<selected.length;j++){
      const before=i?selected[i-1]:null,after=j+1<selected.length?selected[j+1]:null;
      const old=(before?leg(before,selected[i]):0)+(after?leg(selected[j],after):0);
      const neu=(before?leg(before,selected[j]):0)+(after?leg(selected[i],after):0);
      if(neu+1e-6<old){
        const reversed=[...selected.slice(0,i),...selected.slice(i,j+1).reverse(),...selected.slice(j+1)];
        const legs=reversed.slice(1).map((x,k)=>leg(reversed[k],x));
        if(legs.every(h=>h<=maxLegHours+1e-8)&&legs.reduce((a,h)=>a+h,0)<=maxTravelHours+1e-8){
          selected.splice(0,selected.length,...reversed);improved=true;
        }
      }
    }
    if(!improved)break;
  }
  return selected.map((x,i)=>{
    const km=i?aiRouteHaversineKm(selected[i-1].lat,selected[i-1].lng,x.lat,x.lng):0;
    return {...x,legKm:km,legHours:i?aiRouteEstimateHours(km):0};
  });
}
// 利益実績を主軸に、標本数・成功実績・再訪時期・店舗間移動を評価する。
// 合計平均利益をそのまま予測利益として扱わず、極端な高額実績を緩和する。
function aiRouteMetrics(route){
  const visits=route.reduce((n,x)=>n+Math.max(0,Number(x.visits)||0),0);
  const success=route.reduce((n,x)=>n+Math.max(0,Number(x.success)||0),0);
  const profit=route.reduce((n,x)=>n+Math.max(0,Number(x.totalProfit)||0),0);
  const travelMin=route.reduce((n,x)=>n+Math.max(0,Number(x.legHours)||0)*60,0);
  const known=route.filter(x=>Number(x.visits)>0).length;
  const revisit=route.filter(x=>{const d=x.daysSinceLastVisitAtPlan??x.daysSinceLastVisit;return d!=null&&Number(d)>=30}).length;
  const avg=visits?profit/visits:0;
  const rate=visits?Math.min(1,success/visits):0;
  // 少数の高額利益だけで決まらないよう、実績の厚みを考慮。
  const reliability=visits/(visits+18);
  const adjustedProfit=avg*reliability;
  const durationMin=route.reduce((sum,x)=>sum+aiRouteDwellHours(x)*60,0)+travelMin;
  return {visits,success,profit,travelMin,known,revisit,avg,rate,adjustedProfit,durationMin};
}
function aiRoutePlannedHours(){
  const raw=document.getElementById('aiPlanHours')?.value;
  const n=Number(raw);
  return raw!=null && String(raw).trim()!=='' && Number.isFinite(n) && n>0
    ? Math.max(.5,Math.min(16,n)) : 8;
}
function aiRouteRank(route){
  if(!route.length)return -Infinity;
  const m=aiRouteMetrics(route);
  const plannedMinutes=aiRoutePlannedHours()*60;
  const usedMinutes=Math.max(1,m.durationMin);
  if(m.travelMin>plannedMinutes*.35+1e-6 ||
     route.some(x=>(Number(x.legHours)||0)>.5+1e-8) ||
     m.durationMin>plannedMinutes+1e-6)return -Infinity;
  // 1店舗だけの高額実績が短いルートを1位にしないよう、
  // 店舗ごとに実績数・再訪間隔で補正した利益機会を合計する。
  const opportunity=route.reduce((sum,x)=>{
    const visits=Math.max(0,Number(x.visits)||0);
    const avg=Math.max(0,Number(x.expectedProfitPerVisit)||0);
    const days=x.daysSinceLastVisitAtPlan??x.daysSinceLastVisit;
    const revisit=days==null?.65:Number(days)<=3?.12:Number(days)<=7?.3:Number(days)<=14?.55:Number(days)<30?.85:1.12;
    return sum+Math.min(avg,20000)*visits/(visits+5)*revisit;
  },0);
  const productiveMinutes=Math.max(1,usedMinutes-m.travelMin);
  const productiveShare=productiveMinutes/usedMinutes;
  const coverage=Math.min(1,usedMinutes/plannedMinutes);
  const successConfidence=m.rate*(m.visits/(m.visits+12));
  // 予定時間を使い切るだけでは加点しないが、長時間計画で
  // 少数店舗の短時間ルートが突出することも防ぐ。
  const totalScore=Math.log1p(opportunity/1000)*5.5;
  const utilizationScore=coverage*4.5;
  const productivityScore=Math.log1p(opportunity/Math.max(1,usedMinutes)*60/1000)*1.3;
  const travelPenalty=(m.travelMin/plannedMinutes)*3.5;
  return totalScore+utilizationScore+productivityScore
    +productiveShare*.7+successConfidence*1.5+(m.revisit/route.length)*.5-travelPenalty;
}
// 全登録店舗を軸候補として評価し、ルート全体の得点で順位を決める。
// 同じ店舗構成の重複を除き、近いエリアのほぼ同一ルートを上位3件で占めないようにする。
function aiRouteOverlap(a,b){
  const ids=new Set((a.route||[]).map(x=>String(x.storeId)));
  const other=new Set((b.route||[]).map(x=>String(x.storeId)));
  let common=0;for(const id of other)if(ids.has(id))common++;
  return common/Math.max(1,Math.min(ids.size,other.size));
}
function aiRouteFindChoices(origin){
  const candidates=aiRouteAllCandidates(),hours=aiRoutePlannedHours();
  if(!candidates.length)return [];
  const ranked=[];
  // 従来の上位90店舗制限や近場・単独高評価店舗の優先枠を廃止。
  for(const seed of candidates){
    // 同じ起点から「利益効率」「総利益」「近距離」の3通りで成長させる。
    // 早い段階の貪欲選択による局所解を減らす。
    let bestRoute=null,bestScore=-Infinity;
    for(const strategy of ['balanced','total','near']){
      const route=aiRouteOrderAround(seed,candidates,hours,origin,strategy);
      const score=aiRouteRank(route);
      if(Number.isFinite(score)&&score>bestScore){bestRoute=route;bestScore=score;}
    }
    if(bestRoute)ranked.push({seed,route:bestRoute,score:bestScore,kind:'other'});
  }
  ranked.sort((a,b)=>b.score-a.score || String(a.seed.storeId).localeCompare(String(b.seed.storeId)));
  const chosen=[];
  for(const item of ranked){
    if(chosen.some(x=>aiRouteOverlap(x,item)>=.70))continue;
    chosen.push({...item,kind:chosen.length===0?'best':'other'});
    if(chosen.length>=8)break;
  }
  // 候補が極端に少ない場合も同じルートを重複表示しない。
  return chosen;
}
function aiRouteFormatHours(h){return `${Math.round(h*60)}分`;}
let aiRouteLastWorkerText="";
function aiRouteYen(value){return Math.round(Number(value)||0).toLocaleString('ja-JP')+'円';}
function aiRouteStoreReason(x){
  const visits=Math.max(0,Number(x.visits)||0),success=Math.max(0,Number(x.success)||0);
  const rate=visits?Math.round(success/visits*100):null;
  const days=x.daysSinceLastVisitAtPlan ?? x.daysSinceLastVisit;
  const visitText=visits?`過去${visits}回訪問・${success}回成功（成功率${rate}%）`:'訪問実績なし（成功率は未確定）';
  const profitText=visits?`累計利益${aiRouteYen(x.totalProfit)}・1訪問あたり平均${aiRouteYen(x.expectedProfitPerVisit)}`:'利益実績なし';
  const revisit=days==null?'最終訪問日の記録なし':`仕入れ予定日時点で前回訪問から${Math.max(0,Number(days))}日`;
  const interpretation=days==null?'初回訪問候補':days<=3?'直近訪問のため再仕入れは慎重に':days>=30&&success>0?'再訪間隔が空いた仕入れ成功店':success>0?'過去の成功実績あり':'仕入れ成功実績はまだ少なめ';
  return `${visitText}／${profitText}／${revisit}。${interpretation}`;
}
function aiRouteDisplayChoices(){
  // aiRouteFindChoicesですでに全候補を同一基準で採点・重複排除済み。
  return aiRouteOptions.slice(0,3);
}
function aiRouteConsistentPlanHtml(workerText){
  if(!aiRouteOptions.length)return renderAiNextPlanHtml(workerText);
  const day=document.getElementById('aiPlanDate')?.value||'';
  const hours=aiRoutePlannedHours();
  const pace=aiRoutePace();
  const picks=aiRouteDisplayChoices();
  const cards=picks.map((option,i)=>{
    const idx=aiRouteOptions.indexOf(option),active=idx===aiRouteChoiceIndex;
    const route=option.route||[];
    const title=i===0?'🏆 最もおすすめするルート':`🗺️ 次のおすすめルート${i===1?'①':'②'}`;
    const sum=route.reduce((n,x)=>n+Math.max(0,Number(x.expectedProfitPerVisit)||0),0);
    const travel=route.reduce((n,x)=>n+(Number(x.legHours)||0),0);
    const visits=route.reduce((n,x)=>n+Math.max(0,Number(x.visits)||0),0);
    const success=route.reduce((n,x)=>n+Math.max(0,Number(x.success)||0),0);
    const profit=route.reduce((n,x)=>n+(Number(x.totalProfit)||0),0);
    const known=route.filter(x=>Number(x.visits)>0).length;
    const days=x=>x.daysSinceLastVisitAtPlan??x.daysSinceLastVisit;
    const revisit=route.filter(x=>days(x)!=null&&Number(days(x))>=30).length;
    const recent=route.filter(x=>days(x)!=null&&Number(days(x))<=3).length;
    const metrics=aiRouteMetrics(route);
    const peers=picks.filter(p=>p!==option).map(p=>({option:p,m:aiRouteMetrics(p.route||[])}));
    const strongest=peers.sort((a,b)=>aiRouteRank(b.option.route)-aiRouteRank(a.option.route))[0];
    let comparison='';
    if(strongest){
      const other=strongest.m;
      const label=strongest.option.seed.name+'周辺';
      const profitDiff=metrics.avg-other.avg;
      const profitText=profitDiff>=0?`1訪問あたりの過去利益が${label}より${aiRouteYen(profitDiff)}高い`:`1訪問あたりの過去利益は${label}より${aiRouteYen(-profitDiff)}低い`;
      const travelDiff=Math.round(other.travelMin-metrics.travelMin);
      const travelText=travelDiff>0?`店舗間移動の概算が${Math.abs(travelDiff)}分短い`:travelDiff<0?`店舗間移動の概算が${Math.abs(travelDiff)}分長い`:'店舗間移動の概算は同程度';
      comparison=`比較対象の${label}に対して、${profitText}一方、${travelText}です。`;
    }
    const unusedMin=Math.max(0,Math.round(hours*60-metrics.durationMin));
    const timeReason=unusedMin>=60?`予定時間のうち約${unusedMin}分が未使用です。追加店舗は1区間30分以内・店舗間移動合計35%以内の制約と利益実績・再訪間隔を比較し、採用条件を満たさなかったため見送っています。`:`予定時間内で利益と移動効率を考慮した店舗構成です。`;
    const reason=`${timeReason}過去${visits}回訪問・${success}回成功（記録上の成功割合${visits?Math.round(success/visits*100):0}%）、累計利益${aiRouteYen(profit)}、1訪問あたりの過去平均利益${aiRouteYen(metrics.avg)}。30日以上未訪問${revisit}店舗、店舗間移動概算${Math.round(travel*60)}分。${comparison}${i===0?'過去利益の効率を中心に、訪問記録の厚み・成功実績・再訪間隔・移動負担を同じ基準で比較した結果、このルートを第1候補に選びました。':'第1候補との違いを確認し、利益重視・成功実績重視など目的に応じて選べる代替案です。'} ※過去実績であり、次回の利益を保証するものではありません。`;
    const list=route.map(x=>`<li style="padding:7px 0;border-bottom:1px solid #e8edf1;line-height:1.55"><strong>${escapeHtml(x.name)}</strong><div style="font-size:.82em;color:#586578">${escapeHtml(aiRouteStoreReason(x))}</div></li>`).join('');
    return `<section class="aiPlanCard" style="margin:0 0 14px;border:${active?'2px solid #248d73':'1px solid #dfe5eb'};border-radius:15px;overflow:hidden;background:#fff">
      <div style="padding:15px;background:${active?'#f1faf6':'#f6f8fb'}">
        <div style="font-weight:800;font-size:1.05em">${title}</div>
        <div style="font-weight:700;margin-top:6px">${escapeHtml(option.seed.name)}周辺・${route.length}店舗</div>
        <div style="font-size:.85em;color:#586578;margin-top:5px">店舗間移動 約${Math.round(travel*60)}分 ／ 利益参考値 ${aiRouteYen(sum)}</div>
        <button type="button" onclick="aiChangeRouteChoice('${idx}')" style="margin-top:11px;border:0;border-radius:9px;padding:10px 14px;background:${active?'#207c65':'#315eb5'};color:white;font-weight:700;width:100%">${active?'✓ このルートを選択中':'このルートを選択する'}</button>
      </div>
      <details ${i===0||active?'open':''} style="padding:12px 15px"><summary style="cursor:pointer;font-weight:700">巡回する${route.length}店舗の順番と実績</summary><ol style="padding-left:23px;margin:12px 0 5px">${list}</ol></details>
      <div style="padding:0 15px 15px"><div style="font-weight:800;margin:8px 0 6px">💡 おすすめする理由</div><p style="margin:0;line-height:1.7;font-size:.9em">${escapeHtml(reason)}</p></div>
    </section>`;
  }).join('');
  return `<div class="aiDeepAnalysisHeader"><div class="aiDeepAnalysisTitle">🧭 AI次回仕入れプラン</div><div class="aiDeepAnalysisSub">全${aiRouteAllCandidates().length}店舗を軸に候補ルートを評価・上位${picks.length}ルートを比較</div></div>
    <div style="padding:8px 2px 13px;font-size:.9em;color:#586578">予定日：${escapeHtml(day)} ／ 現地仕入れ：${hours}時間 ／ 過去実績：約${pace.rate.toFixed(2)}店舗/時</div>
    <div class="aiPlanCards">${cards}</div>
    <p style="font-size:.82em;color:#667085">※利益参考値は各店舗の過去平均を単純合計したもので予測利益や保証額ではありません。再訪間隔は仕入れ予定日基準です。移動は直線距離からの概算で、自宅から最初の店舗・最後の店舗から自宅への移動は現地仕入れ時間に含みません。</p>
    <details style="margin:14px 0"><summary>🤖 AIの追加分析（参考・選択ルートと異なる店舗名を含む場合があります）</summary>${renderAiNextPlanHtml(workerText)}</details>`;
}
function aiRouteRefreshPlan(){
  const result=document.getElementById('aiNextPlanResult');
  if(result&&!result.hidden&&aiRouteLastWorkerText)result.innerHTML=aiRouteConsistentPlanHtml(aiRouteLastWorkerText);
}
function aiRenderRouteChoices(){
  const wrap=document.getElementById('aiRouteChoicePanel');if(!wrap)return;
  if(!aiRouteOptions.length){wrap.hidden=false;wrap.innerHTML='<div class="mini">座標が登録された候補店舗がありません。店舗の位置情報を確認してください。</div>';return;}
  const current=aiRouteOptions[Math.max(0,Math.min(aiRouteChoiceIndex,aiRouteOptions.length-1))];
  aiSelectedRoute=current.route.slice();
  aiRouteRefreshPlan();
  const hours=aiRoutePlannedHours();
  const travel=aiSelectedRoute.reduce((v,x)=>v+(x.legHours||0),0);
  const dwell=aiSelectedRoute.reduce((sum,x)=>sum+aiRouteDwellHours(x),0);
  const pace=aiRoutePace();
  wrap.hidden=false;
  wrap.innerHTML=`<div class="aiRouteChoiceTitle">🗺️ 全店舗ルート・遠征先を選択</div>
    <p class="mini">最初の店舗への往復移動は${escapeHtml(String(hours))}時間に含めません。店舗間移動は直線距離からの概算で、実際の道路時間ではありません。</p>
    <label class="aiRouteChoiceLabel">仕入れルート（候補を変更できます）<select id="aiRouteChoiceSelect" onchange="aiChangeRouteChoice(this.value)">${aiRouteOptions.map((x,i)=>`<option value="${i}" ${i===aiRouteChoiceIndex?'selected':''}>${x.kind==='best'?'🏆 最優先：':x.kind==='near'?'🚗 近場：':x.kind==='anchor'?'⭐ 高評価店舗：':'🗺️ 別エリア：'}${escapeHtml(x.seed.name)} を含む（${x.route.length}店舗）</option>`).join('')}</select></label>
    <div class="mini">過去実績：${pace.measured?`約${pace.rate.toFixed(2)}店舗/時（時間記録${pace.timed}日）`:`時間記録が不足のため暫定 ${pace.rate.toFixed(1)}店舗/時`} ／ 目標 約${Math.round(hours*pace.rate)}店舗。おすすめ軸店舗は途中に配置可能。訪問1〜3日以内の店舗は低評価。経過日数は今日時点。</div>
    <div class="aiRouteBudget">候補 ${aiSelectedRoute.length}店舗 ／ 店舗滞在 約${aiRouteFormatHours(dwell)} ／ 店舗間移動 約${aiRouteFormatHours(travel)} ／ 合計 約${aiRouteFormatHours(dwell+travel)}（上限 ${hours}時間）</div>
    ${hours*60-(dwell+travel)*60>=60?`<div class="mini" style="margin:10px 0;padding:10px;border-left:3px solid #7b8ca3;background:#f5f8fb">残り約${Math.round(hours*60-(dwell+travel)*60)}分。全登録候補から追加を検討しましたが、このルートでは1区間30分以内・移動合計35%以内の制約と利益実績・再訪間隔に基づく採用基準を満たす店舗がありませんでした。時間を埋めるだけの追加は行いません。</div>`:''}
    <div class="aiRouteStoreList">${aiSelectedRoute.map((x,i)=>`<label class="aiRouteStoreRow"><input type="checkbox" checked onchange="aiToggleRouteStore('${escapeHtml(String(x.storeId))}',this.checked)"><span><strong>${i+1}. ${escapeHtml(x.name)}</strong><small>${i===0?'最初の店舗（自宅からの移動は予算外）':`前店舗から直線 約${x.legKm.toFixed(1)}km／移動概算 ${aiRouteFormatHours(x.legHours)}`} · 成功 ${x.success}/${x.visits}回</small><small>${escapeHtml(aiRouteStoreReason(x))}</small></span></label>`).join('')}</div>
    <div class="mini">チェックを外すと除外してルートを再計算します。除外を戻すにはエリアを選び直してください。登録店舗の座標と実績から計算しています。</div>`;
  const actions=document.getElementById('aiNextPlanRouteActions');if(actions)actions.hidden=false;
  const btn=document.getElementById('aiApplyRouteBtn');if(btn){btn.disabled=false;btn.textContent='🗺️ 表示中の全店舗を今日のルートに設定';btn.onclick=aiSaveSelectedRoute;}
  const opt=document.getElementById('aiOptimizeRouteBtn');if(opt)opt.hidden=true;
  const meta=document.getElementById('aiApplyRouteMeta');if(meta)meta.textContent=`${aiSelectedRoute.length}店舗を表示中。エリア変更や店舗除外後に反映できます。`;
}
function aiChangeRouteChoice(index){aiRouteChoiceIndex=Math.max(0,Math.min(aiRouteOptions.length-1,Number(index)||0));aiRouteExcludedIds.clear();aiRenderRouteChoices();}
window.aiChangeRouteChoice=aiChangeRouteChoice;
function aiToggleRouteStore(id,checked){
  if(checked)aiRouteExcludedIds.delete(String(id));else aiRouteExcludedIds.add(String(id));
  const current=aiRouteOptions[aiRouteChoiceIndex];if(!current)return;
  const candidates=aiRouteAllCandidates();
  const seed=current.route.find(x=>!aiRouteExcludedIds.has(String(x.storeId))) || candidates.find(x=>!aiRouteExcludedIds.has(String(x.storeId))&&aiRouteHaversineKm(x.lat,x.lng,current.seed.lat,current.seed.lng)<35);
  if(!seed){alert('このエリアの店舗がすべて除外されました。');aiSelectedRoute=[];return;}
  const hours=aiRoutePlannedHours();
  current.route=aiRouteOrderAround(seed,candidates,hours,aiRouteOrigin);aiRenderRouteChoices();
}
window.aiToggleRouteStore=aiToggleRouteStore;
function aiSaveSelectedRoute(){
  if(!aiSelectedRoute.length){alert('選択された店舗がありません。');return;}
  const preview=aiSelectedRoute.map((x,i)=>`${i+1}. ${x.name}`).join('\n');
  if(!confirm(`表示中の${aiSelectedRoute.length}店舗を「今日行く」に反映します。\n\n${preview}\n\nこの順番で設定しますか？`))return;
  const order=saveAiRouteOrder(aiSelectedRoute);
  const meta=document.getElementById('aiApplyRouteMeta');if(meta)meta.textContent=`✅ ${order.length}店舗を今日のルートに設定しました。`;
  alert(`${order.length}店舗を今日のルートに反映しました。`);
}
async function aiPrepareRouteChoices(){
  const wrap=document.getElementById('aiRouteChoicePanel');if(!wrap)return;
  const result=document.getElementById('aiNextPlanResult');
  if(result && wrap.parentNode===result.parentNode && wrap.nextElementSibling!==result){result.parentNode.insertBefore(wrap,result);}
  wrap.hidden=false;wrap.innerHTML='<div class="mini">📍 登録店舗からルート候補を計算しています…</div>';
  let origin=null;
  if(navigator.geolocation){
    try{const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:false,timeout:6500,maximumAge:180000}));origin={lat:pos.coords.latitude,lng:pos.coords.longitude};}catch(e){console.info('位置情報なしで候補を作成',e);}
  }
  aiRouteOrigin=origin;aiRouteExcludedIds.clear();aiRouteOptions=aiRouteFindChoices(origin);aiRouteChoiceIndex=0;
  aiRenderRouteChoices();
}

// AI UI initialization must run independently because the original load listener
// was registered before later bootReport wrappers were assigned.
window.addEventListener("load", () => {
  try {
    renderAiSourcingSummary(selectedDay || todayStr());
    initAiNextPlanInputs();
  } catch (e) {
    console.error("AI UI init error", e);
  }
});

const originalBootReportForAiPlan=bootReport;
bootReport=function(){originalBootReportForAiPlan();initAiNextPlanInputs();};


/* =========================
   レポート 上下ジャンプ v1
========================= */
function scrollReportToTop(){
  window.scrollTo({top:0, behavior:"smooth"});
}
function scrollReportToBottom(){
  const bottom = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
  window.scrollTo({top:bottom, behavior:"smooth"});
}
window.scrollReportToTop = scrollReportToTop;
window.scrollReportToBottom = scrollReportToBottom;


/* =========================
   AI分析への追加質問 / 指定期間分析
   既存AI・店舗データには変更を加えない
========================= */
const AI_CHAT_STORE_KEY = "sedori_ai_chat_history_v1";
const AI_PERIOD_CACHE_KEY = "sedori_ai_period_cache_v1";
const aiChatContexts = {};
const aiChatBusy = new Set();
function aiChatLoadAll(){try{return JSON.parse(localStorage.getItem(AI_CHAT_STORE_KEY)||"{}")}catch{return {}}}
function aiChatSaveAll(data){try{localStorage.setItem(AI_CHAT_STORE_KEY,JSON.stringify(data))}catch(e){console.warn("AI chat history save failed",e)}}
function aiChatEscape(x){return escapeHtml(String(x||""))}
/* 外部ライブラリ不要・HTMLは先にエスケープしてからMarkdownの一部を装飾 */
function aiChatInlineMarkdown(text){
  return aiChatEscape(text)
    .replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g,'<strong>$1</strong>')
    .replace(/`([^`\n]+)`/g,'<code>$1</code>');
}
function aiChatMarkdown(text){
  const lines=String(text||'').replace(/\r/g,'').split('\n');
  let html='',listType='';
  const closeList=()=>{if(listType){html+=`</${listType}>`;listType='';}};
  const isTableLine=(line)=>/^\s*\|.*\|\s*$/.test(line);
  const cells=(line)=>line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim());
  const isSeparator=(line)=>{const a=cells(line);return a.length>1&&a.every(x=>/^:?-{3,}:?$/.test(x));};
  for(let i=0;i<lines.length;i++){
    const s=lines[i].trim();
    if(!s){closeList();html+='<div class="aiChatParagraphGap"></div>';continue;}
    // Markdown tables: render as scrollable HTML tables, never interpret table cells as HTML.
    if(isTableLine(s)&&i+1<lines.length&&isTableLine(lines[i+1])&&isSeparator(lines[i+1])&&cells(s).length===cells(lines[i+1]).length){
      closeList();const headers=cells(s),width=headers.length;
      html+='<div class="aiChatTableScroll"><table class="aiChatTable"><thead><tr>'+headers.map(x=>`<th scope="col">${aiChatInlineMarkdown(x)}</th>`).join('')+'</tr></thead><tbody>';
      i+=1;
      while(i+1<lines.length&&isTableLine(lines[i+1])&&!isSeparator(lines[i+1])){
        const row=cells(lines[++i]);
        html+='<tr>'+Array.from({length:width},(_,j)=>`<td>${aiChatInlineMarkdown(row[j]||'')}</td>`).join('')+'</tr>';
      }
      html+='</tbody></table></div>';continue;
    }
    const heading=s.match(/^#{1,4}\s+(.+)$/);
    if(heading){closeList();html+=`<div class="aiChatSubheading">${aiChatInlineMarkdown(heading[1])}</div>`;continue;}
    const numbered=s.match(/^(\d+)[.)．、]\s+(.+)$/);
    const bullet=s.match(/^[-*・•]\s+(.+)$/);
    if(numbered||bullet){const next=numbered?'ol':'ul';if(listType!==next){closeList();html+=`<${next}>`;listType=next;}html+=`<li>${aiChatInlineMarkdown((numbered||bullet)[numbered?2:1])}</li>`;continue;}
    closeList();html+=`<div class="aiChatLine">${aiChatInlineMarkdown(s)}</div>`;
  }
  closeList();return html;
}
function aiChatSetContext(kind, label, payload, analysis){
  const panel=document.getElementById("aiChatPanel-"+kind);
  if(!panel)return;
  if(!analysis||!payload){panel.hidden=true;delete aiChatContexts[kind];return;}
  const fingerprint=aiPayloadFingerprint(payload);
  const key=kind+":"+label+":"+fingerprint;
  aiChatContexts[kind]={key,label,payload,analysis:String(analysis)};
  panel.hidden=false;
  aiChatRender(kind);
}
function aiChatRender(kind){
  const ctx=aiChatContexts[kind],box=document.getElementById("aiChatHistory-"+kind);
  if(!box||!ctx)return;
  const messages=aiChatLoadAll()[ctx.key]||[];
  box.innerHTML=messages.map(m=>`<div class="aiChatBubble ${m.role==='user'?'aiChatBubbleUser':'aiChatBubbleAi'}"><strong>${m.role==='user'?'あなた':'🤖 AI'}</strong><div>${aiChatMarkdown(m.text)}</div></div>`).join('');
  box.scrollTop=box.scrollHeight;
}
/* 全期間の実績を質問時に添付する（閲覧対象期間とは区別する） */
/* 原記録は一切変更しない。成功イベント数が訪問数を超える店舗は成功率を未確定として扱う。 */
function aiLifetimeRate(visits,success){
  return visits>0 && success>=0 && success<=visits ? Math.round(success/visits*10000)/100 : null;
}
function buildAiChatLifetimeContext(){
  const logs=loadLogs()||[],stores=loadStores()||[];
  const registered=new Map(stores.map(x=>[String(x.id),{name:String(x.name||'不明店舗'),pref:String(x.pref||'')}]));
  const byStore=new Map();
  const totals={profit:0,visits:0,success:0,items:0};
  const byMonth=new Map(),sourcingDays=new Set(),months=new Set();
  for(const log of logs){
    const date=ymd(log.date),month=ym(date),id=String(log.storeId||'');
    const n=Number(log.delta||0);if(!Number.isFinite(n))continue;
    const field=log.type==='visit'?'visits':log.type==='success'?'success':log.type==='items'?'items':(log.type==='profit'||log.type==='profit_adjust')?'profit':null;
    if(!field)continue;
    totals[field]+=n;
    if(month){months.add(month);if(!byMonth.has(month))byMonth.set(month,{month,profit:0,visits:0,success:0,items:0});byMonth.get(month)[field]+=n;}
    if(date&&n>0&&log.type==='visit')sourcingDays.add(date);
    if(id){if(!byStore.has(id))byStore.set(id,{storeId:id,...(registered.get(id)||{name:'記録のみの店舗（登録なし）',pref:''}),profit:0,visits:0,success:0,items:0});byStore.get(id)[field]+=n;}
  }
  for(const [id,info] of registered){if(!byStore.has(id))byStore.set(id,{storeId:id,...info,profit:0,visits:0,success:0,items:0});}
  const allStores=[...byStore.values()].map(x=>({
    storeId:x.storeId,name:x.name,pref:x.pref,registered:registered.has(x.storeId),
    visits:x.visits,success:x.success,items:x.items,profit:x.profit,
    successRate:aiLifetimeRate(x.visits,x.success),
    successRateStatus:x.visits===0?'no_visits':x.success>x.visits?'success_exceeds_visits':x.success<0?'negative_success':'valid'
  })).sort((a,b)=>b.profit-a.profit);
  const anomalies=allStores.filter(x=>x.successRateStatus==='success_exceeds_visits'||x.successRateStatus==='negative_success');
  const monthList=[...months].sort();
  totals.successRate=aiLifetimeRate(totals.visits,totals.success);
  totals.profitPerVisit=totals.visits>0?totals.profit/totals.visits:null;
  totals.sourcingDays=sourcingDays.size;
  return {schemaVersion:3,scope:'all_recorded_history',firstMonth:monthList[0]||null,lastMonth:monthList.at(-1)||null,
    totals,storeDwell:aiDwellSummary(),monthlyTrend:[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(x=>({...x,successRate:aiLifetimeRate(x.visits,x.success)})),
    stores:allStores,storeCount:allStores.length,storesOmitted:0,
    registeredStoreCount:registered.size,unregisteredLogStoreCount:allStores.filter(x=>!x.registered).length,
    dataQuality:{logCount:logs.length,registeredStoreCount:registered.size,anomalousSuccessStoreCount:anomalies.length,
      anomalousStoreIds:anomalies.map(x=>x.storeId),
      note:'storeCountは登録店舗と登録外のログに残る店舗IDの和集合。registeredStoreCountが現在の登録店舗数。成功はイベント回数であり、訪問回数を超える店舗の成功率はnull（算出不可）。成功率ランキングから除外し、元の記録は変更していない。'}};
}
async function sendAiChat(kind){
  const ctx=aiChatContexts[kind],input=document.getElementById("aiChatInput-"+kind),btn=document.getElementById("aiChatSend-"+kind),status=document.getElementById("aiChatStatus-"+kind);
  if(!ctx||!input||aiChatBusy.has(kind))return;
  const question=input.value.trim();if(!question)return;
  if(question.length>1000){alert('質問は1000文字以内にしてください。');return;}
  const all=aiChatLoadAll(),history=all[ctx.key]||[];
  const lifetimeData=buildAiChatLifetimeContext();
  if(JSON.stringify(lifetimeData).length>90000){if(status)status.textContent='全店舗データが送信上限を超えました。データを省略せずに扱うため、管理者に相談してください。';return;}
  aiChatBusy.add(kind);btn.disabled=true;btn.textContent='回答中…';if(status)status.textContent='AIが回答を作成しています…';
  try{
    const res=await fetch(AI_WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'ai_chat',periodLabel:ctx.label,analysisData:ctx.payload,lifetimeData,analysis:ctx.analysis,question,history:history.slice(-8)})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.ok||!data.analysis)throw new Error(data.details||data.error||`HTTP ${res.status}`);
    all[ctx.key]=[...history,{role:'user',text:question},{role:'assistant',text:String(data.analysis)}].slice(-30);
    aiChatSaveAll(all);input.value='';aiChatRender(kind);
    if(status)status.textContent='回答を保存しました。続けて質問できます。';
  }catch(e){if(status)status.textContent='質問できませんでした：'+String(e?.message||e)}
  finally{aiChatBusy.delete(kind);btn.disabled=false;btn.textContent='送信';}
}
window.sendAiChat=sendAiChat;
function aiChatRestoreDaily(){
  const day=selectedDay||todayStr(),payload=buildAiAnalysisPayload(day),cached=loadAiDeepCache()[day];
  aiChatSetContext('daily',day,payload,cached?.fingerprint===aiPayloadFingerprint(payload)?cached.analysis:null);
}
function aiChatRestoreMonthly(){
  const month=selectedMonth||currentMonthStr(),payload=buildAiMonthlyAnalysisPayload(month),cached=loadAiMonthlyCache()[month];
  aiChatSetContext('monthly',month,payload,cached?.fingerprint===aiPayloadFingerprint(payload)?cached.analysis:null);
}
function aiChatRestorePlan(){
  const payload=buildAiNextPlanPayload(),fp=aiPlanFingerprint(payload),cached=loadAiNextPlanCache()[fp];
  aiChatSetContext('plan',String(payload.conditions?.plannedDate||'next_plan'),payload,cached?.plan||null);
}
function aiPeriodMonthKeys(){
  const end=selectedMonth||currentMonthStr(),mode=selectedRangeMode;
  if(mode==='month')return [end];
  const count=mode==='3m'?3:mode==='6m'?6:mode==='12m'?12:999;
  const available=new Set((loadLogs()||[]).map(x=>ym(ymd(x.date))).filter(Boolean));
  const keys=[];const [year,month]=end.split('-').map(Number);
  for(let i=0;i<count;i++){
    const d=new Date(Date.UTC(year,month-1-i,1));const k=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
    if(mode==='total'&&i>0&&!available.size)break;
    if(mode==='total'&&i>0&&keys.length&&k< [...available].sort()[0])break;
    keys.push(k);
  }
  return keys;
}
function buildAiPeriodPayload(){
  const months=aiPeriodMonthKeys(),monthSet=new Set(months),logs=loadLogs(),stores=loadStores();
  const filtered=logs.filter(x=>monthSet.has(ym(ymd(x.date))));
  const days=Array.from(new Set(filtered.map(x=>ymd(x.date)).filter(Boolean))).sort().map(d=>aiEnrichDay(aiDayRawStats(filtered,d))).filter(x=>x.visits>0||x.success>0||x.items>0||x.profit!==0);
  const totals=days.reduce((a,x)=>{for(const k of ['profit','visits','success','items','activityMinutes'])a[k]+=Number(x[k]||0);return a},{profit:0,visits:0,success:0,items:0,activityMinutes:0});
  totals.successRate=totals.visits?totals.success/totals.visits*100:0;
  totals.profitPerHour=totals.activityMinutes?totals.profit/(totals.activityMinutes/60):null;
  totals.profitPerVisit=totals.visits?totals.profit/totals.visits:null;
  totals.sourcingDays=days.length;
  const byStore=new Map();
  for(const m of months){for(const item of aiMonthlyStoreAnalysis(logs,stores,m)){
    const old=byStore.get(item.storeId)||{storeId:item.storeId,name:item.name,pref:item.pref,visits:0,success:0,items:0,profit:0};
    for(const k of ['visits','success','items','profit'])old[k]+=Number(item[k]||0);byStore.set(item.storeId,old);
  }}
  const topStores=[...byStore.values()].map(x=>({...x,successRate:x.visits?x.success/x.visits*100:0,profitPerVisit:x.visits?x.profit/x.visits:0})).sort((a,b)=>b.profit-a.profit).slice(0,20);
  return {schemaVersion:1,periodType:selectedRangeMode,periodLabel:getRangeLabel(selectedRangeMode,selectedMonth||currentMonthStr()),months:months.slice().reverse(),totals,averagePerSourcingDay:aiAverageDays(days),topStores,storeDwell:aiDwellSummary({fromDay:`${months[months.length-1]}-01`,throughDay:`${months[0]}-31`}),monthlyTotals:months.slice().reverse().map(m=>{const p=buildAiMonthlyAnalysisPayload(m);return {month:m,totals:p.totals}}),dataQuality:{sourcingDays:days.length,logCount:filtered.length}};
}
function aiPeriodRestore(){
  const card=document.getElementById('aiPeriodAnalysisCard');if(!card)return;
  const active=selectedRangeMode!=='month';card.hidden=!active;
  if(!active){aiChatSetContext('period','',null,null);return;}
  const payload=buildAiPeriodPayload(),label=payload.periodLabel,fp=aiPayloadFingerprint(payload),cached=aiPeriodLoad()[label];
  document.getElementById('aiPeriodLabel').textContent=label;
  const result=document.getElementById('aiPeriodAnalysisResult'),btn=document.getElementById('aiPeriodAnalysisBtn');
  if(cached?.fingerprint===fp&&cached.analysis){showAiDeepAnalysis(result,cached.analysis);btn.textContent='🤖 この期間をAIで再分析';aiChatSetContext('period',label,payload,cached.analysis)}
  else{result.hidden=true;result.innerHTML='';btn.textContent='🤖 この期間をAIで分析';aiChatSetContext('period','',null,null)}
}
function aiPeriodLoad(){try{return JSON.parse(localStorage.getItem(AI_PERIOD_CACHE_KEY)||'{}')}catch{return {}}}
async function requestAiPeriodAnalysis(){
  const payload=buildAiPeriodPayload(),label=payload.periodLabel,fp=aiPayloadFingerprint(payload),btn=document.getElementById('aiPeriodAnalysisBtn'),result=document.getElementById('aiPeriodAnalysisResult'),meta=document.getElementById('aiPeriodAnalysisMeta');
  btn.disabled=true;btn.textContent='分析中…';result.hidden=false;result.innerHTML='<div class="aiDeepAnalysisLoading">🤖 指定期間を分析中です…</div>';
  try{
    const res=await fetch(AI_WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'period_summary',analysisData:payload})});
    const data=await res.json().catch(()=>({}));if(!res.ok||!data.ok||!data.analysis)throw new Error(data.details||data.error||`HTTP ${res.status}`);
    const cache=aiPeriodLoad();cache[label]={fingerprint:fp,analysis:String(data.analysis),createdAt:new Date().toISOString()};localStorage.setItem(AI_PERIOD_CACHE_KEY,JSON.stringify(cache));
    showAiDeepAnalysis(result,data.analysis);aiChatSetContext('period',label,payload,data.analysis);if(meta)meta.textContent='分析結果を保存しました。';
  }catch(e){result.innerHTML=`<div class="aiDeepAnalysisError">${aiChatEscape(e?.message||e)}</div>`;if(meta)meta.textContent='Workerの更新を確認してください。'}
  finally{btn.disabled=false;btn.textContent='🤖 この期間をAIで再分析'}
}
window.requestAiPeriodAnalysis=requestAiPeriodAnalysis;
// Keep existing AI analysis display and caching paths untouched; hook only after render.
const aiChatOriginalShowDeep=showAiDeepAnalysis;
showAiDeepAnalysis=function(resultEl,analysis){
  aiChatOriginalShowDeep(resultEl,analysis);
  if(resultEl?.id==='aiDeepAnalysisResult')aiChatSetContext('daily',selectedDay||todayStr(),buildAiAnalysisPayload(selectedDay||todayStr()),analysis);
  if(resultEl?.id==='aiMonthlyAnalysisResult')aiChatSetContext('monthly',selectedMonth||currentMonthStr(),buildAiMonthlyAnalysisPayload(selectedMonth||currentMonthStr()),analysis);
};
const aiChatOriginalBoot=bootReport;
bootReport=function(){aiChatOriginalBoot();aiChatRestoreDaily();aiChatRestoreMonthly();aiPeriodRestore();};
/* ===== 店舗別時間効率：訪問IDと仕入れの紐付けがある記録のみ利益時給に使用 ===== */
const STORE_EFFICIENCY_MIN_MINUTES = 3;
const STORE_EFFICIENCY_MIN_LINKED_VISITS = 3;
function aiStoreEfficiencyData(options = {}) {
  const rows = aiLoadStoreDwellHistory();
  const names = new Map(loadStores().map(s => [String(s.id), String(s.name || "店舗名未設定")]));
  const byStore = new Map();
  for (const x of rows) {
    const id = String(x.storeId || "");
    const start = Date.parse(x.enteredAt), end = Date.parse(x.exitedAt);
    const day = aiDwellLocalDay(x.enteredAt);
    if (!id || !Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
        (options.fromDay && day < options.fromDay) || (options.throughDay && day > options.throughDay)) continue;
    const minutes = (end - start) / 60000;
    if (minutes > 1440) continue;
    const purchases = Array.isArray(x.purchases) ? x.purchases : [];
    const linked = purchases.length > 0;
    const eligible = minutes >= STORE_EFFICIENCY_MIN_MINUTES;
    const items = linked ? purchases.reduce((n,p) => n + Math.max(0, Number(p.qty) || 0), 0) : null;
    const profit = linked ? purchases.reduce((n,p) => n + (Number(p.profit) || 0), 0) : null;
    const g = byStore.get(id) || {storeId:id,name:names.get(id)||"登録外の店舗",visits:[],qualified:[],linkedCount:0,unknownCount:0,shortCount:0};
    const v = {id:String(x.id||""),enteredAt:x.enteredAt,exitedAt:x.exitedAt,minutes,items,profit,linked,eligible};
    g.visits.push(v);
    if (!eligible) g.shortCount++;
    else if (!linked) g.unknownCount++;
    else {g.qualified.push(v);g.linkedCount++;}
    byStore.set(id,g);
  }
  return [...byStore.values()].map(g => {
    const minutes = g.qualified.reduce((n,v)=>n+v.minutes,0);
    const profit = g.qualified.reduce((n,v)=>n+v.profit,0);
    const allMinutes = g.visits.reduce((n,v)=>n+v.minutes,0);
    return {...g,totalVisits:g.visits.length,averageMinutes:allMinutes/g.visits.length,
      qualifiedMinutes:minutes,qualifiedProfit:profit,
      profitPerHour:g.linkedCount >= STORE_EFFICIENCY_MIN_LINKED_VISITS && minutes>0 ? profit*60/minutes : null,
      qualifiedSuccessRate:g.linkedCount ? 100*g.qualified.filter(v=>v.items>0).length/g.linkedCount : null};
  }).sort((a,b)=>(b.profitPerHour??-Infinity)-(a.profitPerHour??-Infinity));
}
/* 過去ログは読み取り専用。利益時給の確定値とは混ぜない。 */
function aiStoreHistoricalProfitData() {
  const byStore = new Map();
  for (const log of loadLogs()) {
    const id = String(log.storeId || "");
    if (!id) continue;
    const g = byStore.get(id) || {items:0,profit:0};
    const n = Number(log.delta || 0);
    if (log.type === "items") g.items += n;
    if (log.type === "profit" || log.type === "profit_adjust") g.profit += n;
    byStore.set(id,g);
  }
  return byStore;
}
/* 自動照合候補：仕入れログの時刻が1訪問だけに一致した場合のみ。
   調整ログ、日時なし、既に紐付け済みの訪問、複数候補は除外する。 */
function aiStoreHistoricalMatchCandidates() {
  const visits = aiLoadStoreDwellHistory().filter(v =>
    v.storeId && Number.isFinite(Date.parse(v.enteredAt)) &&
    Number.isFinite(Date.parse(v.exitedAt)) && Date.parse(v.exitedAt)>Date.parse(v.enteredAt));
  const logs = loadLogs().filter(l => ["success","items","profit"].includes(l.type) &&
    Number(l.delta)>0 && Number.isFinite(Date.parse(l.createdAt)));
  const byStore = new Map();
  for (const l of logs) {
    const id = String(l.storeId || "");
    if (!byStore.has(id)) byStore.set(id,[]);
    byStore.get(id).push(l);
  }
  const result = new Map();
  for (const [id,entries] of byStore) {
    entries.sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
    const groups=[];
    for (const l of entries) {
      const t=Date.parse(l.createdAt);
      const last=groups[groups.length-1];
      if (!last || t-last.start>10000 || last.types.has(l.type)) {
        groups.push({start:t,types:new Set([l.type]),items:l.type==="items"?Number(l.delta):0,profit:l.type==="profit"?Number(l.delta):0});
      } else {
        last.types.add(l.type);
        if(l.type==="items")last.items+=Number(l.delta);
        if(l.type==="profit")last.profit+=Number(l.delta);
      }
    }
    for (const g of groups) {
      if (!g.types.has("success") || !g.types.has("items") || g.items<=0) continue;
      const matches=visits.filter(v=>String(v.storeId)===id &&
        !(Array.isArray(v.purchases)&&v.purchases.length) &&
        g.start>=Date.parse(v.enteredAt) &&
        g.start<=Date.parse(v.exitedAt)+15*60000);
      if (matches.length!==1) continue;
      const v=matches[0], key=String(v.id||"");
      if (!key || result.has(key)) { if(key)result.set(key,null); continue; }
      result.set(key,{items:g.items,profit:g.profit,recordedAt:new Date(g.start).toISOString()});
    }
  }
  return result;
}
function renderStoreEfficiency() {
  const el = document.getElementById("storeEfficiencyCard");
  if (!el) return;
  const months = selectedRangeMode === "month" ? [selectedMonth || currentMonthStr()] : aiPeriodMonthKeys();
  const fromDay = `${months.slice().sort()[0]}-01`;
  const throughDay = `${months.slice().sort().at(-1)}-31`;
  const rows = aiStoreEfficiencyData({fromDay,throughDay});
  const eligible = rows.filter(x=>x.profitPerHour !== null);
  const historical = aiStoreHistoricalProfitData();
  const matches = aiStoreHistoricalMatchCandidates();
  const money = n=>`${Math.round(n).toLocaleString()}円`;
  const dateTime = iso=>{const d=new Date(iso);return Number.isFinite(d.getTime())?`${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`:"--";};
  const duration = m=>`${Math.floor(m)}分${Math.round((m%1)*60)?`${Math.round((m%1)*60)}秒`:""}`;
  el.innerHTML = `<h2 class="sectionTitle">⏱️ 店舗別・仕入れ時間効率</h2>
    <p class="mini">${escapeHtml(getRangeLabel(selectedRangeMode,selectedMonth||currentMonthStr()))}の入退店記録から自動集計。AI通信なし。</p>
    <p class="mini">ランキング条件：滞在3分以上・仕入れ紐付け済み3訪問以上。未紐付けは利益0円として扱わず、3分未満の記録も効率計算から除外します。</p>
    ${eligible.length ? `<div class="storeEfficiencyRanking">${eligible.map((g,i)=>`<div class="storeEfficiencyRank"><span>${i+1}位　${escapeHtml(g.name)}</span><strong>${money(g.profitPerHour)}/時</strong><small>対象${g.linkedCount}訪問 ／ 見込み利益${money(g.qualifiedProfit)} ／ 滞在${duration(g.qualifiedMinutes)}</small></div>`).join("")}</div>` : `<p class="mini">ランキング対象の店舗はまだありません。訪問記録が増えると自動表示されます。</p>`}
    <p class="mini">過去の累計利益は既存の仕入れログから集計。訪問との紐付けが不明な分は利益時給に加算しません。日時による一致は「照合候補」として表示し、元データを変更しません。</p>
    <h3 class="sectionTitle" style="font-size:1rem;margin-top:16px">🏬 店舗別の訪問履歴</h3>
    ${rows.length ? rows.map(g=>`<details class="storeEfficiencyDetail"><summary><strong>${escapeHtml(g.name)}</strong>　${g.totalVisits}訪問 ／ 平均${duration(g.averageMinutes)}　${g.profitPerHour===null?"（ランキング集計待ち）":money(g.profitPerHour)+"/時"}</summary>
      <div class="mini" style="margin:8px 0">集計対象 ${g.linkedCount}訪問 ／ 未紐付け ${g.unknownCount}訪問 ／ 3分未満 ${g.shortCount}訪問</div>
      <div class="mini" style="margin:8px 0;padding:10px;border-radius:8px;background:#f3f6fb">過去ログの累計見込み利益：<strong>${money(historical.get(g.storeId)?.profit||0)}</strong> ／ 累計個数：${(historical.get(g.storeId)?.items||0).toLocaleString()}個<br>訪問に紐付け済み：${money(g.visits.filter(v=>v.linked).reduce((n,v)=>n+(v.profit||0),0))}<br>未紐付けの差額（参考）：${money((historical.get(g.storeId)?.profit||0)-g.visits.filter(v=>v.linked).reduce((n,v)=>n+(v.profit||0),0))} <span style="font-size:.85em">※修正・削除・記録期間の違いで差額が一致しない場合があります</span></div>
      <div class="storeEfficiencyScroll"><table class="storeEfficiencyTable"><thead><tr><th>入店</th><th>滞在</th><th>個数</th><th>見込み利益</th></tr></thead><tbody>
      ${g.visits.slice().sort((a,b)=>Date.parse(b.enteredAt)-Date.parse(a.enteredAt)).map(v=>`<tr><td>${dateTime(v.enteredAt)}</td><td>${duration(v.minutes)}${!v.eligible?' ※':''}</td><td>${v.linked?v.items:(matches.get(v.id)?`${matches.get(v.id).items}個（照合候補）`:'未確認')}</td><td>${v.linked?money(v.profit):(matches.get(v.id)?`${money(matches.get(v.id).profit)}（照合候補）`:'未確認')}</td></tr>`).join("")}</tbody></table></div>
      <div class="mini">※は3分未満の訪問。「照合候補」は時刻が一意に一致した過去ログで、未確定のため利益時給には含めません。</div>
    </details>`).join("") : `<p class="mini">この期間の入退店履歴はありません。</p>`}
    <h3 class="sectionTitle" style="font-size:1rem;margin-top:16px">📚 入退店履歴がない店舗の過去利益</h3>
    ${[...historical.entries()].filter(([id,g])=>!rows.some(r=>r.storeId===id) && (g.profit!==0||g.items!==0)).map(([id,g])=>({name:loadStores().find(s=>String(s.id)===id)?.name||"登録外の店舗",...g})).sort((a,b)=>b.profit-a.profit).slice(0,30).map(g=>`<div class="mini" style="padding:6px 0;border-bottom:1px solid #eee">${escapeHtml(g.name)}：累計利益 ${money(g.profit)} ／ ${g.items.toLocaleString()}個（滞在時間なし）</div>`).join("") || `<p class="mini">該当する店舗はありません。</p>`}
    <p class="mini" style="margin-top:12px">利益時給は仕入れ時の見込み利益を滞在時間で割った参考値です。移動時間・出品作業・販売までの時間は含みません。紐付けがある訪問のみの集計で、店舗全体の実績を保証するものではありません。</p>`;
}
function renderStoreEfficiencySafely() {
  const el = document.getElementById("storeEfficiencyCard");
  if (!el) return;
  try {
    renderStoreEfficiency();
  } catch (error) {
    console.error("店舗別仕入れ時間効率の表示に失敗しました", error);
    el.innerHTML = `<h2 class="sectionTitle">⏱️ 店舗別・仕入れ時間効率</h2><p class="mini">集計の表示中にエラーが発生しました。記録データは変更されていません。詳細はブラウザのコンソールで確認できます。</p>`;
  }
}

// Next-plan uses its own renderer, so observe result changes and reuse saved plan.
function aiChatInitPlanObserver(){
  const el=document.getElementById('aiNextPlanResult');if(!el)return;
  const observer=new MutationObserver(()=>{if(!el.hidden&&el.querySelector('.aiPlanCards'))aiChatRestorePlan();else if(!el.hidden)aiChatSetContext('plan','',null,null)});
  observer.observe(el,{childList:true});
  aiChatRestorePlan();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',aiChatInitPlanObserver);else aiChatInitPlanObserver();

window.addEventListener("load",()=>{try{aiChatRestoreDaily();aiChatRestoreMonthly();aiPeriodRestore();}catch(e){console.error("AI chat init",e)}});
/* 日別総評の内訳：読み取り専用 */
function openDailyMetricDetail(index, ctx) {
  const {targetDay,logs,m,sessions,minutes,dwell,cards}=ctx;
  const stores=loadStores(), names=new Map(stores.map(s=>[String(s.id),s.name]));
  const dayLogs=logs.filter(l=>ymd(l.date)===targetDay);
  const groups=Object.values(buildBundle(stores,dayLogs,targetDay).perStore);
  const rows=[]; const add=(a,b)=>rows.push([String(a),String(b)]);
  const time=v=>v && Number.isFinite(Date.parse(v))?new Date(v).toLocaleTimeString('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'未記録';
  const duration=formatReportActivityTime;
  const categories=g=>Object.entries(g.categories||{}).filter(([,n])=>n>0).map(([c,n])=>`${c} ${n}個`).join(' / ')||'カテゴリ未記録';
  let note='';
  switch(index){
    case 0:
      sessions.forEach((s,i)=>add(`活動 ${i+1}：${time(s.startAt)} ～ ${s.endAt?time(s.endAt):'活動中'}`,duration(reportSessionMinutes(s))));
      if(minutes>0 && dwell.recordedVisits>0 && minutes>=dwell.recordedMinutes) add('活動時間と記録済み店舗滞在時間の差',duration(minutes-dwell.recordedMinutes));
      note='差分には移動・休憩・未記録の滞在などが含まれます。';break;
    case 1:
      [...dwell.linkedVisits].sort((a,b)=>Date.parse(a.enteredAt)-Date.parse(b.enteredAt)).forEach(v=>add(`${names.get(v.storeId)||'登録外の店舗'}\n${time(v.enteredAt)} ～ ${time(v.exitedAt)}`,duration(v.durationMinutes)));
      note='退店済みの記録のみ。個別の丸めにより合計と差が出る場合があります。';break;
    case 2: groups.filter(g=>g.visits!==0).forEach(g=>add(g.name,`${g.visits}回`));break;
    case 3: groups.filter(g=>g.success!==0).forEach(g=>add(g.name,`成功 ${g.success}回 / 仕入れ ${g.items}個`));note='仕入れ個数は店舗の日別合計です。';break;
    case 4: groups.filter(g=>g.visits!==0||g.success!==0).forEach(g=>add(g.name,`成功 ${g.success} / 訪問 ${g.visits}回${g.visits>0?'（'+(g.success/g.visits*100).toFixed(1)+'%）':''}`));note='成功率＝成功回数 ÷ 訪問回数。';break;
    case 5:
      {const cats=new Map();groups.forEach(g=>Object.entries(g.categories||{}).forEach(([c,n])=>cats.set(c,(cats.get(c)||0)+n)));for(const [c,n] of cats)if(n>0)add(c,`${n}個`);groups.filter(g=>g.items!==0||Object.keys(g.categories).length).forEach(g=>add(g.name,`${g.items}個\n${categories(g)}`));note='カテゴリ記録がない仕入れも個数合計には含まれます。';}break;
    case 6:
      groups.filter(g=>g.profit!==0||g.items!==0).forEach(g=>add(g.name,yen(g.profit)));
      {const linked=new Map();for(const v of aiLoadStoreDwellHistory()){if(aiDwellLocalDay(v.enteredAt)!==targetDay)continue;for(const p of (Array.isArray(v.purchases)?v.purchases:[])){const c=String(p.category||'カテゴリ未記録');linked.set(c,(linked.get(c)||0)+(Number(p.profit)||0));}}for(const [c,n] of linked)add(`紐付け済みカテゴリ：${c}`,yen(n));}note='カテゴリ別利益は訪問に紐付いた記録のみ。調整額や未紐付け分を含む店舗別合計とは一致しない場合があります。';break;
    case 7:
      add('期待利益',yen(m.profit));add('活動時間',minutes>0?duration(minutes):'未記録');
      {const v=dwell.linkedVisits.filter(v=>v.purchaseRecords>0&&v.durationMinutes>=3);const mins=v.reduce((n,x)=>n+x.durationMinutes,0);if(mins>0){add('紐付け済み滞在時間（3分以上）',duration(mins));add('紐付け済み期待利益',yen(v.reduce((n,x)=>n+x.profit,0)));add('参考：店舗滞在基準の利益時給',yen(Math.round(v.reduce((n,x)=>n+x.profit,0)*60/mins))+'/h');}}note='通常の利益時給＝期待利益 ÷ 活動時間（時間単位）。参考値は紐付け済み訪問のみ。';break;
    case 8:add('訪問回数',`${m.visits}回`);add('活動時間',minutes>0?duration(minutes):'未記録');note='訪問効率＝訪問回数 ÷ 活動時間（時間単位）。';break;
    case 10: case 11: case 12: {
      const key=['cost','price','margin'][index-10];
      for(const id of new Set(dayLogs.filter(l=>l.type==='items').map(l=>String(l.storeId)))){
        const a=dailyPurchaseAmounts(dayLogs,targetDay,id);
        if(a.known||a.missing)add(names.get(id)||'登録外の店舗',dailyPurchaseDisplay(a,key));
      }
      const a=dailyPurchaseAmounts(dayLogs,targetDay);
      note=`金額記録済み ${a.known}個／未記録 ${a.missing}個。利益率は金額記録済みの仕入れ時見込み利益 ÷ 販売予定総額。商品在庫とは未統合です。後日の利益調整は含みません。`;break;
    }
    case 9:add('仕入れ個数',`${m.items}個`);add('活動時間',minutes>0?duration(minutes):'未記録');note='個数効率＝仕入れ個数 ÷ 活動時間（時間単位）。';break;
  }
  document.getElementById('dailyMetricDetailDialog')?.remove();
  const dialog=document.createElement('dialog');dialog.id='dailyMetricDetailDialog';dialog.style.cssText='width:min(92vw,480px);max-height:78vh;max-height:78dvh;box-sizing:border-box;border:1px solid #dbe3f1;border-radius:18px;padding:18px;background:#fff;color:#20243b;overflow:auto;box-shadow:0 12px 50px #0004';
  dialog.innerHTML=`<style>#dailyMetricDetailDialog::backdrop{background:rgba(15,23,42,.48)}</style><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><strong style="font-size:19px">${escapeHtml(cards[index][0])}の詳細</strong><button type="button" data-close style="padding:8px 14px;border:0;border-radius:10px;background:#edf1f8;color:#20243b">閉じる</button></div><p style="font-size:13px;color:#626b7b">${escapeHtml(targetDay)}</p><div style="font-size:23px;font-weight:bold;margin:12px 0">${escapeHtml(cards[index][1])}</div>${rows.length?rows.map(([a,b])=>`<div style="display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid #e4e8ef;white-space:pre-line;overflow-wrap:anywhere"><span style="flex:1">${escapeHtml(a)}</span><strong style="text-align:right;flex:1">${escapeHtml(b)}</strong></div>`).join(''):'<p>該当する詳細記録はありません。</p>'}${note?`<p style="font-size:13px;color:#626b7b">${escapeHtml(note)}</p>`:''}<button type="button" data-close style="width:100%;padding:13px;border:0;border-radius:12px;background:#3475e7;color:white;font-weight:bold">閉じる</button>`;
  document.body.appendChild(dialog);dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());dialog.addEventListener('close',()=>dialog.remove());dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});dialog.showModal();
}
