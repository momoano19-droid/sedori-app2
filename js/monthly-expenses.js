'use strict';

window.sedoriMonthlyExpenses = (() => {
  const key = 'sedori_other_expenses_v1';
  const categories = ['梱包資材費（未計上分）', 'その他', '送料（未計上分）'];
  const idFor = (month, index) => 'sedori-month-expense:' + month + ':' + index;

  function read() {
    const entries = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(entries) || entries.some(entry =>
      typeof entry?.id !== 'string' || typeof entry.date !== 'string' ||
      typeof entry.category !== 'string' || !Number.isSafeInteger(entry.amount) || entry.amount < 1)) {
      throw Error('経費データを読み込めません。');
    }
    return entries;
  }

  function summary(month) {
    const entries = read();
    const amounts = categories.map((_, index) => entries.find(entry => entry.id === idFor(month,index))?.amount ?? '');
    const total = entries.filter(entry => entry.date.slice(0,7) === month).reduce((sum, entry) => sum+entry.amount, 0);
    return {amounts,total};
  }

  function save(month, amounts) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || amounts.length !== categories.length ||
        amounts.some(value => !Number.isSafeInteger(value) || value < 0 || value > 999999999)) {
      throw Error('対象月と経費の金額を確認してください。');
    }
    const ids = categories.map((_,index) => idFor(month,index));
    const entries = read().filter(entry => !ids.includes(entry.id));
    for (const [index,amount] of amounts.entries()) {
      if (amount === 0) continue;
      entries.push({id:ids[index],date:month+'-01',amount,category:categories[index],
        payment:'未設定',memo:'売上画面の月別入力'});
    }
    localStorage.setItem(key,JSON.stringify(entries));
  }

  function profit(month, sales, purchaseCost) {
    const sumSale = key => sales.reduce((sum, sale) => sum + (sale[key] ?? 0), 0);
    const revenue = sumSale('price');
    const fees = sumSale('fee');
    const shippingAndPacking = sumSale('shipping') + sumSale('packing');
    const expenses = summary(month).total;
    const totalCosts = purchaseCost + fees + shippingAndPacking + expenses;
    return {revenue, fees, shippingAndPacking, expenses, totalCosts, net:revenue-totalCosts};
  }

  return {key,summary,save,profit};
})();
