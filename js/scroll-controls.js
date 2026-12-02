'use strict';

(() => {
  const controls = document.querySelector('.scrollControls');
  const holdDelay = 260;
  const speedSetting = document.getElementById('scrollSpeed');
  const speedKey = 'sedori_scroll_speed_v1';
  const speeds = new Map([['slow', 900], ['normal', 1800], ['fast', 3000]]);

  function restoreSpeed() {
    try {
      const saved = localStorage.getItem(speedKey);
      speedSetting.value = speeds.has(saved) ? saved : 'normal';
    } catch {}
  }

  if (speedSetting) {
    restoreSpeed();
    speedSetting.addEventListener('change', () => {
      try { localStorage.setItem(speedKey, speedSetting.value); } catch {}
    });
    window.addEventListener('pageshow', restoreSpeed);
    window.addEventListener('storage', event => {
      if (event.key === speedKey) restoreSpeed();
    });
  }
  let press;

  function stop() {
    if (!press) return;
    clearTimeout(press.timer);
    cancelAnimationFrame(press.frame);
    press = null;
  }

  function scrollToEdge(direction) {
    const root = document.scrollingElement;
    window.scrollTo({top: direction < 0 ? 0 : root.scrollHeight, behavior: 'instant'});
  }

  function startScrolling(active) {
    active.held = true;
    const pixelsPerSecond = speeds.get(speedSetting?.value) ?? 1800;
    let previous = performance.now();

    function advance(now) {
      if (press !== active) return;
      const distance = pixelsPerSecond * Math.min(32, Math.max(0, now - previous)) / 1000;
      previous = now;
      window.scrollBy({top: active.direction * distance, behavior: 'instant'});
      active.frame = requestAnimationFrame(advance);
    }

    active.frame = requestAnimationFrame(advance);
  }

  for (const button of controls.querySelectorAll('button')) {
    const direction = Number(button.dataset.direction);

    button.addEventListener('pointerdown', event => {
      if (press || !event.isPrimary || event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      const active = {id: event.pointerId, direction, held: false};
      press = active;
      active.timer = setTimeout(() => startScrolling(active), holdDelay);
    });

    button.addEventListener('pointerup', event => {
      if (press?.id !== event.pointerId) return;
      const tap = !press.held;
      stop();
      if (tap) scrollToEdge(direction);
    });

    for (const type of ['pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => {
        if (press?.id === event.pointerId) stop();
      });
    }

    button.addEventListener('click', event => {
      if (event.detail === 0 && !event.pointerType) scrollToEdge(direction);
    });
  }

  controls.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('blur', stop);
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
})();
