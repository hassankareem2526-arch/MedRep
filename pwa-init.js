// === MedRep PWA Init — كل شي هنا ===

// 1. إضافة manifest ديناميكياً (بدون تعديل HTML)
(function () {
  if (!document.querySelector('link[rel="manifest"]')) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = './manifest.json';
    document.head.appendChild(link);
  }
})();

// 2. تسجيل Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then((r) => console.log('SW ok:', r.scope))
      .catch((e) => console.warn('SW fail:', e));
  });
}

// 3. مؤشر حالة الاتصال
(function () {
  const badge = document.createElement('div');
  badge.id = 'netBadge';
  badge.style.cssText = `
    position: fixed; top: calc(env(safe-area-inset-top, 0px) + 8px);
    left: 50%; transform: translateX(-50%);
    padding: 6px 14px; border-radius: 99px;
    font-size: 12px; font-weight: 700; z-index: 9999;
    box-shadow: 0 2px 10px rgba(0,0,0,.2);
    transition: opacity .3s; pointer-events: none;
    font-family: system-ui, sans-serif;
  `;
  document.body.appendChild(badge);

  function update() {
    if (navigator.onLine) {
      badge.style.background = '#15803d';
      badge.style.color = '#fff';
      badge.style.opacity = '0';
      badge.textContent = 'متصل';
    } else {
      badge.style.background = '#b45309';
      badge.style.color = '#fff';
      badge.style.opacity = '1';
      badge.textContent = '📴 غير متصل';
    }
  }
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
})();
