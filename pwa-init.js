// === MedRep PWA Init: Service Worker, Connection Status, Updates & Install Prompt ===
(function () {
  "use strict";

  let deferredPrompt = null;
  let updateWorker = null;
  let onlineHideTimer = null;

  // 1. مؤشر حالة الاتصال (يظهر عند الانقطاع ويعرض ومضة تأكيد عند العودة)
  const netBanner = document.createElement("div");
  netBanner.id = "netBanner";
  netBanner.className = "net-banner hide";
  netBanner.setAttribute("role", "status");
  netBanner.setAttribute("aria-live", "polite");
  document.body.appendChild(netBanner);

  let wasOffline = !navigator.onLine;
  function updateConnectionUI() {
    clearTimeout(onlineHideTimer);
    if (navigator.onLine) {
      if (wasOffline) {
        netBanner.className = "net-banner is-online";
        netBanner.textContent = "تمت استعادة الاتصال بالإنترنت ✓";
        onlineHideTimer = setTimeout(() => {
          netBanner.className = "net-banner hide";
        }, 3000);
      } else {
        netBanner.className = "net-banner hide";
      }
      wasOffline = false;
    } else {
      wasOffline = true;
      netBanner.className = "net-banner is-offline";
      netBanner.textContent = "أنت غير متصل — وضع التصفح المؤقت";
    }
  }
  window.addEventListener("online", updateConnectionUI);
  window.addEventListener("offline", updateConnectionUI);
  updateConnectionUI();

  // 2. شريط إشعار التحديث عند توفر نسخة جديدة من التطبيق
  function showUpdateBanner(worker) {
    updateWorker = worker;
    if (document.getElementById("swUpdateBanner")) return;
    const bar = document.createElement("div");
    bar.id = "swUpdateBanner";
    bar.className = "update-banner";
    const text = document.createElement("span");
    text.textContent = "تحديث جديد متاح للتطبيق";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sm";
    btn.textContent = "تحديث الآن";
    btn.onclick = () => {
      if (updateWorker) updateWorker.postMessage({ type: "SKIP_WAITING" });
    };
    bar.append(text, btn);
    document.body.appendChild(bar);
  }

  // 3. تسجيل Service Worker
  if ("serviceWorker" in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js")
        .then((reg) => {
          if (reg.waiting) showUpdateBanner(reg.waiting);
          reg.addEventListener("updatefound", () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                showUpdateBanner(newWorker);
              }
            });
          });
        })
        .catch((err) => console.warn("SW registration failed:", err));
    });
  }

  // 4. دعم تثبيت التطبيق (Install Prompt)
  function syncInstallButton() {
    const btn = document.getElementById("installAppBtn");
    if (!btn) return;
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
    btn.classList.toggle("hide", !deferredPrompt || isStandalone);
    btn.onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try {
        await deferredPrompt.userChoice;
      } finally {
        deferredPrompt = null;
        btn.classList.add("hide");
      }
    };
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    syncInstallButton();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    syncInstallButton();
  });

  document.addEventListener("DOMContentLoaded", syncInstallButton);
})();
