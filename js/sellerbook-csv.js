'use strict';

window.sedoriSellerbookCsv = (() => {
  const fields = [
    ['name', '商品名', ['商品名', '品名', '商品タイトル']],
    ['date', '仕入日', ['仕入日', '仕入れ日', '仕入れ日時', '購入日']],
    ['cost', '仕入価格', ['仕入価格', '仕入れ価格', '仕入金額', '仕入れ金額', '仕入値', '原価', '購入価格']],
    ['source', '仕入先', ['仕入先', '仕入れ先', '購入先']],
    ['method', '仕入方法', ['仕入方法', '仕入れ方法']],
    ['category', 'カテゴリ', ['カテゴリ', 'カテゴリー', '商品カテゴリ', '商品カテゴリー']],
    ['status', 'ステータス', ['ステータス', '状態', '商品ステータス', '取引状況']],
    ['saleDate', '販売日', ['販売日', '売上日', '成約日', '取引完了日', '完了日']],
    ['salePrice', '販売価格', ['販売価格', '売上金額', '売上', '売値', '販売金額']],
    ['fee', '販売手数料', ['手数料', '販売手数料']],
    ['shipping', '送料', ['送料', '発送料', '配送料']],
    ['packing', '梱包費', ['梱包費', '梱包料', '梱包資材費']],
    ['profit', '利益（照合用）', ['利益', '実利益', '純利益']],
    ['platform', '販売先', ['販売先', '販売サイト', '販売プラットフォーム', 'プラットフォーム', '出品先']],
    ['externalId', '商品ID', ['商品id', '管理id', '管理番号', '商品番号']],
    ['note', 'メモ', ['メモ', '備考']]
  ];

  function parse(text) {
    const rows = [];
    let row = [], value = '', state = 'start', line = 1, rowLine = 1;
    const put = () => { row.push(value); value = ''; state = 'start'; };
    function endRow() {
      put();
      if (row.some(cell => cell.trim())) rows.push({ line: rowLine, cells: row });
      row = [];
      rowLine = line + 1;
    }
    const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (let index = 0; index < input.length; index++) {
      const char = input[index];
      if (state === 'quoted') {
        if (char === '"' && input[index + 1] === '"') { value += '"'; index++; }
        else if (char === '"') state = 'closed';
        else value += char;
      } else if (char === ',') put();
      else if (char === '\n') endRow();
      else if (char === '"' && state === 'start') state = 'quoted';
      else if (char === '"' || state === 'closed') throw Error(line + '行目の引用符を確認してください。');
      else { value += char; state = 'plain'; }
      if (char === '\n') line++;
    }
    if (state === 'quoted') throw Error(rowLine + '行目の引用符が閉じていません。');
    endRow();
    if (rows.length < 2) throw Error('見出しと商品データを含むCSVを選んでください。');
    const headers = rows.shift().cells.map(cell => cell.trim());
    if (headers.length < 2 || headers.length > 200) throw Error('カンマ区切りのCSVを選んでください。');
    if (rows.length > 10000) throw Error('10,000行以下のCSVに分けてください。');
    return { headers, rows };
  }

  function decode(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
    if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be', { fatal: true }).decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('shift_jis', { fatal: true }).decode(bytes); }
  }

  const normalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
  const headKey = value => normalize(value).replace(/\s/g, '').replace(/\((?:税込|税抜|円)(?:・(?:税込|税抜))?\)$/g, '');
  function defaultMapping(headers) {
    const keys = headers.map(headKey);
    return Object.fromEntries(fields.map(([key, , aliases]) => {
      const matches = keys.flatMap((header, index) => aliases.includes(header) ? [index] : []);
      return [key, matches.length === 1 ? matches[0] : -1];
    }));
  }

  function parseDate(value) {
    const match = /^(\d{4})([-/.年])(\d{1,2})([-/.月])(\d{1,2})日?(?:[T ]\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(normalize(value));
    if (!match || (match[2] === '年' ? match[4] !== '月' : match[2] !== match[4])) return '';
    const date = [match[1], match[3].padStart(2, '0'), match[5].padStart(2, '0')].join('-');
    const time = Date.parse(date);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? date : '';
  }

  function money(value, label, { allowNegative = false, emptyAsZero = false } = {}) {
    const input = normalize(value).replace(/^'/, '').replace(/^[¥￥]\s*/, '').replace(/\s*円$/, '');
    if (!input && emptyAsZero) return 0;
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(input)) throw Error(label + 'が空欄または不正です。');
    const amount = Number(input.replace(/,/g, ''));
    if (!Number.isSafeInteger(amount) || Math.abs(amount) > 999999999 || (!allowNegative && amount < 0)) throw Error(label + 'が範囲外です。');
    return amount;
  }

  const today = () => new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  function platform(value) {
    const key = normalize(value);
    if (['mercari', 'メルカリ'].includes(key)) return 'メルカリ';
    if (['yahoo!オークション', 'yahooオークション', 'ヤフーオークション', 'ヤフオク', 'ヤフオク!'].includes(key)) return 'ヤフオク';
    if (['ラクマ', '楽天ラクマ'].includes(key)) return 'ラクマ';
    return key === 'amazon' ? 'Amazon' : 'その他';
  }

  function toProduct(cells, mapping, options) {
    const read = key => (cells[mapping[key]] ?? '').trim();
    const name = read('name');
    if (!name) throw Error('商品名が空欄です。');
    const purchaseDateValue = read('date');
    const date = parseDate(purchaseDateValue);
    if (purchaseDateValue && (!date || date > options.today)) throw Error('仕入日を確認してください。');
    const cost = money(read('cost'), '仕入価格');
    const rawStatus = normalize(read('status'));
    const listed = /^(出品中|出品済み?)$/.test(rawStatus);
    const sold = /^(販売済み?|売却済み?|売却|売れた|発送待ち|発送済み?|発送済み?\s*\(?取引中\)?|取引中|取引完了|完了|取引終了|入金済み?)$/.test(rawStatus);
    if (/(取消|取り消|キャンセル|返品|返金)/.test(rawStatus)) throw Error('取消・返品の記録です。');
    const saleDateValue = read('saleDate');
    if (saleDateValue && /^(未出品|未販売|出品中|出品済み?|在庫)$/.test(rawStatus)) throw Error('販売日とステータスが一致しません。');
    if (!rawStatus && !saleDateValue && read('salePrice')) throw Error('販売日またはステータスを確認してください。');
    if (rawStatus && !listed && !sold && !/^(未出品|未販売|仕入済み?|仕入れ済み?|仕入れ?|購入済み?|在庫|保管中)$/.test(rawStatus)) {
      throw Error('未対応のステータスです（' + read('status') + '）。');
    }
    const source = read('source');
    const methodValue = normalize(read('method'));
    const store = source && options.stores.get(normalize(source));
    const isOnline = /^(電脳|ネット|ネット仕入れ?|オンライン)$/.test(methodValue);
    const linkedStore = !isOnline && store;
    const method = isOnline ? '電脳' : (linkedStore || /^(店舗|店舗仕入れ?|店頭)$/.test(methodValue)) ? '店舗' : '';
    const status = listed ? '出品中' : '未出品';
    const market = read('platform');
    const product = {
      name, date, cost, status, source, method,
      storeId: linkedStore ? String(linkedStore.id) : '',
      storeName: linkedStore ? linkedStore.name : '',
      category: read('category'), platform: market ? platform(market) : '未定',
      feeMode: '手動', price: null, fee: null, shipping: null,
      memo: [read('note'), market && platform(market) === 'その他' ? 'CSV販売先: ' + market : ''].filter(Boolean).join('\n')
    };
    if (!date && !sold && !saleDateValue) throw Error('販売記録がない商品の仕入日を入力してください。');
    if (sold || saleDateValue) {
      const saleDate = parseDate(saleDateValue);
      if (!saleDate || (date && saleDate < date) || saleDate > options.today) throw Error('販売日を確認してください。');
      const feeOptions = { emptyAsZero: options.emptyCosts };
      const price = money(read('salePrice'), '販売価格');
      const fee = money(read('fee'), '販売手数料', feeOptions);
      const shipping = money(read('shipping'), '送料', feeOptions);
      // The GPS app treats standalone packing costs as optional. Reconcile when a CSV profit is available.
      const packing = money(read('packing'), '梱包費', { emptyAsZero: mapping.packing < 0 || options.emptyCosts });
      const profit = price - cost - fee - shipping - packing;
      if (read('profit') && profit !== money(read('profit'), '利益', { allowNegative: true })) {
        throw Error('CSVの利益と、販売価格から仕入価格・手数料・送料・梱包費を引いた金額が一致しません。');
      }
      const saleStatus = /^(発送待ち|取引中)$/.test(rawStatus) ? '発送待ち'
        : /^発送済/.test(rawStatus) ? '発送済み' : '取引完了';
      product.status = '販売済';
      product.sale = { date: saleDate, platform: platform(market), price, feeMode: '手動', fee, shipping, packing, status: saleStatus, previousStatus: '未出品' };
    }
    return { product, externalId: read('externalId') };
  }

  const purchaseKey = product => JSON.stringify([normalize(product.name), product.date, product.cost]);
  const undatedKey = product => JSON.stringify([normalize(product.name), product.cost]);
  const saleKey = product => product.sale && JSON.stringify([normalize(product.name), product.sale.date, product.sale.price]);
  const pendingKey = (date, cost) => date + ':' + cost;

  function classify(csv, mapping, options, existing, pending) {
    const byPurchase = new Map(), bySale = new Map(), anyPurchaseDate = new Map(), unknownPurchaseDate = new Map(), ids = new Set();
    function remember(index, key, id) {
      if (!key) return;
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(id);
    }
    function matches(index, key, id) {
      const knownIds = index.get(key);
      return Boolean(knownIds && (!id || knownIds.has('') || knownIds.has(id)));
    }
    for (const item of existing) {
      const previous = item.sellerbookImport;
      const id = previous?.externalId || '';
      if (id) ids.add(id);
      remember(byPurchase, purchaseKey(item), id);
      remember(bySale, saleKey(item), id);
      const fallback = undatedKey(item);
      remember(anyPurchaseDate, fallback, id);
      if (!item.date) remember(unknownPurchaseDate, fallback, id);
      if (previous) {
        remember(byPurchase, previous.purchaseKey, id);
        remember(bySale, previous.saleKey, id);
      }
    }
    const pendingCosts = new Set(pending.map(log => pendingKey(log.date, log.purchaseEstimate.cost)));
    const seenIds = new Set(), seenKeys = new Map();
    return csv.rows.map(({ line, cells }) => {
      const name = cells[mapping.name] ?? '';
      try {
        if (cells.length !== csv.headers.length) throw Error('見出しと列数が一致しません。');
        const { product, externalId } = toProduct(cells, mapping, options);
        const result = { line, name, product, externalId };
        const key = purchaseKey(product), sale = saleKey(product);
        if (externalId && (ids.has(externalId) || seenIds.has(externalId))) return { ...result, kind: 'duplicate', reason: '同じCSV商品IDがあります。' };
        if (matches(byPurchase, key, externalId) || matches(bySale, sale, externalId)) return { ...result, kind: 'duplicate', reason: '同じ商品名と仕入れ・販売情報の登録があります。' };
        if (matches(product.date ? unknownPurchaseDate : anyPurchaseDate, undatedKey(product), externalId)) {
          return { ...result, kind: 'duplicate', reason: '仕入日が未入力の記録があり、同じ商品名・仕入価格の登録と区別できません。' };
        }
        if (product.date && product.method !== '電脳' && pendingCosts.has(pendingKey(product.date, product.cost))) {
          return { ...result, kind: 'duplicate', reason: '同じ日・価格に店舗の登録待ちがあります。詳細登録済みか確認してください。' };
        }
        const previous = seenKeys.get(key);
        if (previous !== undefined && (!previous || !externalId)) return { ...result, kind: 'duplicate', reason: 'CSV内に同じ商品情報があり、別商品か判定できません。' };
        if (externalId) seenIds.add(externalId);
        seenKeys.set(key, externalId);
        remember(anyPurchaseDate, undatedKey(product), externalId);
        if (!product.date) remember(unknownPurchaseDate, undatedKey(product), externalId);
        return { ...result, kind: 'add' };
      } catch (error) {
        return { line, name, kind: 'invalid', reason: error.message };
      }
    });
  }

  function addRecord(row, batch, filename, at, id) {
    const record = { ...row.product, id, createdAt: at, updatedAt: at };
    return {
      ...record,
      sellerbookImport: {
        batch, filename, at, externalId: row.externalId, purchaseDateMissing: !record.date,
        purchaseKey: purchaseKey(record), saleKey: saleKey(record),
        original: JSON.stringify(record)
      }
    };
  }

  function canUndo(item) {
    const { sellerbookImport, ...current } = item;
    return Boolean(sellerbookImport?.original && JSON.stringify(current) === sellerbookImport.original);
  }

  return { fields, parse, decode, defaultMapping, classify, today, addRecord, canUndo };
})();
