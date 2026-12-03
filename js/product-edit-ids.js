'use strict';

window.renderProductEditIds = (panel, product) => {
  panel.hidden = !product;
  panel.replaceChildren();
  if (!product) return;

  const heading = document.createElement('h3');
  heading.textContent = 'ツールID・フリマ出品ID';
  const fields = document.createElement('dl');
  fields.style.overflowWrap = 'anywhere';
  const ids = [
    ['ツールID', [product.id]],
    ...['メルカリ', 'ヤフオク', 'ラクマ'].map(market => [
      market + 'ID', product.listingIds?.[market] || []
    ])
  ];
  for (const [label, values] of ids) {
    const term = document.createElement('dt');
    term.textContent = label;
    const detail = document.createElement('dd');
    detail.style.margin = '0 0 .6em';
    detail.style.whiteSpace = 'pre-wrap';
    detail.textContent = values.filter(Boolean).join('\n') || '未登録';
    fields.append(term, detail);
  }
  panel.append(heading, fields);
};
