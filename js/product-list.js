'use strict';

window.createProductList = (container, more, render) => {
  const batchSize = 50;
  let limit = batchSize;
  let visibleCount = 0;

  more.addEventListener('click', () => {
    limit += batchSize;
    render();
  });

  return {
    reset() {
      limit = batchSize;
      visibleCount = 0;
    },
    rows(products) {
      const focused = document.activeElement;
      const keepFocus = more === focused;
      const oldHeight = container.getBoundingClientRect().height;
      const oldBottom = container.getBoundingClientRect().bottom;
      const rows = products.slice(0, limit);
      const previousCount = visibleCount;
      visibleCount = rows.length;
      const remaining = products.length - rows.length;
      more.hidden = remaining === 0;
      more.textContent = remaining ? 'さらに ' + Math.min(batchSize, remaining) + ' 件表示' : '';
      if (keepFocus && visibleCount > previousCount && oldHeight > 0) {
        requestAnimationFrame(() => {
          const first = container.children[previousCount];
          if (!first) return;
          first.tabIndex = -1;
          first.focus({preventScroll: true});
          window.scrollBy({top: first.getBoundingClientRect().top - oldBottom, behavior: 'instant'});
        });
      }
      return rows;
    }
  };
};
