/* ============================================================
   MedRep Application Logic — v0.32
   100% compatible with live Supabase schema & RPC contract.
   ============================================================ */
(function () {
  "use strict";

  const SUPABASE_URL = "https://zpinhwxuwfacfjilkmbc.supabase.co";
  const SUPABASE_KEY = "sb_publishable_Yq7HDbzmQAho626JlO9TQQ_gCVE6RvX";

  if (typeof supabase === "undefined") {
    const err = document.getElementById("loginErr");
    if (err) err.textContent = "تعذر تحميل مكتبة الاتصال بالخادم. تحقق من اتصال الإنترنت وأعد المحاولة.";
    return;
  }

  const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  // ===== Constants =====
  const ROLES = {
    admin: "مدير المكتب",
    supervisor: "مشرف",
    team_leader: "قائد فريق",
    rep: "مندوب",
    office: "موظف مكتب",
    warehouse: "موظف مذخر"
  };
  const KINDS = { pharmacy: "صيدلية", doctor: "طبيب", clinic: "عيادة", hospital: "مستشفى" };
  const STATUS = { new: "جديدة", preparing: "قيد التجهيز", released: "تم التخريج", delivered: "مسلّمة", cancelled: "ملغاة" };
  const T_STATUS = { pending: "قيد الانتظار", in_progress: "قيد التنفيذ", completed: "مكتملة", cancelled: "ملغاة" };
  const EVT = { new: "طلبية جديدة", preparing: "بدأ التجهيز", released: "تم التخريج", delivered: "تم التسليم", cancelled: "أُلغيت" };
  const MANAGER_ROLES = ["admin", "office", "supervisor", "team_leader"];
  const ROLE_ORDER = { supervisor: 0, team_leader: 1, rep: 2 };
  const PARENT_ROLES = {
    rep: ["team_leader", "supervisor", "admin"],
    team_leader: ["supervisor", "admin"],
    supervisor: ["admin"]
  };
  const TARGET_MIN = { doctor: 10 };
  const PING_EVERY_MS = 20000;
  const STALE_MS = 2 * 60 * 1000;
  const POLL_MS = 15000;
  const ORDER_SEL = "id, order_no, status, total, notes, created_at, rep_id, warehouse_id, customers(name), order_items(qty, bonus_qty, discount_pct, unit_price, products(name))";
  const ALL_BOXES = [
    "heroCard", "targetBox", "taskBox", "portfolioBox", "limitsBox", "adminBox",
    "repBox", "custBox", "orderBox", "myOrdersBox", "myStockBox", "whBox",
    "stockBox", "teamBox", "mapBox", "offBox", "monthBox", "orgBox",
    "reportBox", "libraryBox", "alertBox", "acctBox", "repView"
  ];
  const THEME_KEY = "medrep_theme";

  // ===== Helpers =====
  const $ = (id) => document.getElementById(id);
  const show = (id, on) => {
    const node = $(id);
    if (node) node.classList.toggle("hide", !on);
  };
  const el = (tag, cls, txt) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (txt != null) node.textContent = txt;
    return node;
  };
  const ainp = (ph, type, val) => {
    const i = el("input");
    i.placeholder = ph;
    if (type) i.type = type;
    if (val != null) i.value = val;
    return i;
  };
  const asel = (items, value) => {
    const s = el("select");
    items.forEach(([v, label]) => {
      const o = el("option", null, label);
      o.value = v;
      s.append(o);
    });
    if (value != null) s.value = value;
    return s;
  };
  const actionBtn = (label, cls, fn) => {
    const b = el("button", cls, label);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString("ar-IQ", { hour: "2-digit", minute: "2-digit" });
  const todayIQ = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Baghdad" });
  const fmtDT = (iso) => new Date(iso).toLocaleDateString("ar-IQ", { day: "numeric", month: "numeric" }) + " " + fmtTime(iso);
  const dOnly = (iso) => new Date(iso).toLocaleDateString("ar-IQ", { day: "numeric", month: "numeric" });
  const minsBetween = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
  const hmFmt = (m) => Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0");
  const fmtMS = (sec) => String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  const fmtMoney = (n) => Number(n || 0).toLocaleString("en-US") + " د.ع";
  const monthLabel = (m) => new Date(m + "-01T00:00:00Z").toLocaleDateString("ar-IQ", { month: "long", year: "numeric", timeZone: "UTC" });
  const daysLeft = (d) => Math.round((new Date(d) - new Date(todayIQ())) / 86400000);
  const agoText = (iso) => {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    return m < 1 ? "الآن" : "منذ " + m + " دقيقة";
  };
  const uuid = () => (
    crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
          const r = Math.random() * 16 | 0;
          return (ch === "x" ? r : (r & 3 | 8)).toString(16);
        })
  );
  const friendlyErr = (m) => {
    m = m || "";
    if (m.includes("duplicate key")) return "القيمة مكررة وموجودة مسبقاً.";
    if (m.includes("violates foreign key")) return "هذا العنصر مرتبط ببيانات أخرى.";
    if (m.includes("row-level security")) return "لا تملك الصلاحية لتنفيذ هذا الإجراء.";
    if (m.includes("Failed to fetch")) return "تعذر الاتصال بالخادم. تحقق من الإنترنت.";
    return m || "حدث خطأ غير متوقع.";
  };
  const getInitials = (name) => {
    const parts = (name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "م";
    if (parts.length === 1) return parts[0].slice(0, 2);
    return parts[0][0] + parts[parts.length - 1][0];
  };
  const renderEmpty = (box, text) => {
    box.textContent = "";
    box.append(el("div", "empty-state", text));
  };
  const renderSkeleton = (box, rows = 3) => {
    box.textContent = "";
    for (let i = 0; i < rows; i++) {
      const s = el("div", "skeleton");
      s.style.height = i === 0 ? "18px" : "44px";
      if (i === 0) s.style.width = "45%";
      box.append(s);
    }
  };
  const fillSel = (id, items, labelFn) => {
    const sel = $(id);
    if (!sel) return;
    const keep = sel.value;
    sel.textContent = "";
    items.forEach((x) => {
      const o = el("option", null, labelFn(x));
      o.value = x.id;
      sel.append(o);
    });
    if (keep && items.some((x) => String(x.id) === String(keep))) sel.value = keep;
  };
  const openExternal = (url) => {
    window.open(url, "_blank", "noopener,noreferrer");
  };

  // ===== Toast & Confirm Modal =====
  function showToast(message, type = "info") {
    const container = $("toastContainer");
    if (!container || !message) return;
    const t = el("div", "toast" + (type === "ok" ? " is-ok" : type === "err" ? " is-err" : type === "warn" ? " is-warn" : ""), message);
    container.append(t);
    setTimeout(() => {
      t.style.opacity = "0";
      t.style.transform = "translateY(-6px)";
      t.style.transition = "opacity 0.2s, transform 0.2s";
      setTimeout(() => t.remove(), 220);
    }, 3200);
  }

  let confirmResolver = null;
  function confirmDialog(message, opts = {}) {
    const modal = $("confirmModal");
    if (!modal) return Promise.resolve(window.confirm(message));
    $("confirmTitle").textContent = opts.title || "تأكيد الإجراء";
    $("confirmMessage").textContent = message;
    const okBtn = $("confirmOkBtn");
    okBtn.textContent = opts.confirmText || "تأكيد";
    okBtn.className = opts.danger ? "danger" : "";
    $("confirmCancelBtn").textContent = opts.cancelText || "إلغاء";
    modal.classList.remove("hide");
    okBtn.focus({ preventScroll: true });
    return new Promise((resolve) => {
      confirmResolver = resolve;
    });
  }
  function closeConfirm(result) {
    $("confirmModal").classList.add("hide");
    const r = confirmResolver;
    confirmResolver = null;
    if (r) r(result);
  }
  $("confirmOkBtn").onclick = () => closeConfirm(true);
  $("confirmCancelBtn").onclick = () => closeConfirm(false);
  $("confirmModal").onclick = (e) => { if (e.target === $("confirmModal")) closeConfirm(false); };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("confirmModal").classList.contains("hide")) closeConfirm(false);
  });

  // ===== Theme Management =====
  function applyTheme(mode) {
    const root = document.documentElement;
    if (mode === "light" || mode === "dark") root.setAttribute("data-theme", mode);
    else root.removeAttribute("data-theme");
    try { localStorage.setItem(THEME_KEY, mode); } catch {}
    if ($("themeSelect")) $("themeSelect").value = mode;
  }
  (function initTheme() {
    let saved = "system";
    try { saved = localStorage.getItem(THEME_KEY) || "system"; } catch {}
    applyTheme(saved);
  })();
  $("themeSelect").onchange = (e) => applyTheme(e.target.value);

  // ===== State =====
  const createInitialState = () => ({
    user: null,
    orgId: null,
    fullName: "",
    role: null,
    myLoc: null,
    shift: null,
    watchId: null,
    lastPing: 0,
    pings: 0,
    wake: null,
    timer: null,
    customers: [],
    custQuery: "",
    custKind: "all",
    visits: [],
    visit: null,
    report: null,
    _sid: undefined,
    tab: null,
    tabs: [],
    repMode: false,
    alerts: [],
    unseen: 0,
    newOrders: 0,
    prevSeen: 0,
    mapFitted: false,
    portfolio: [],
    limits: { doc: 6, pharm: 15 },
    targetHasData: false,
    cart: [],
    clientId: null,
    cartWh: null,
    names: {},
    availRows: [],
    whNames: {},
    products: [],
    month: todayIQ().slice(0, 7),
    team: [],
    rd: null,
    repId: null,
    rtab: "orders",
    rmonth: null,
    taskFilter: "all",
    tasksCache: []
  });

  let state = createInitialState();
  const AD = { sec: "products", d: {}, edit: null, orgId: null, q: "", kind: "all" };
  const taskNoteDrafts = new Map();
  let taskLoadSequence = 0;
  let lastTaskRenderKey = null;
  let lastTaskRepOptionsKey = null;
  let pollId = null;
  let isRefreshing = false;

  // Map variables
  let map = null;
  let trail = null;
  let selected = null;
  let fitted = false;
  const markers = {};

  function destroyMap() {
    if (trail && map) { try { map.removeLayer(trail); } catch {} }
    trail = null;
    selected = null;
    fitted = false;
    Object.keys(markers).forEach((id) => {
      if (map) { try { map.removeLayer(markers[id]); } catch {} }
      delete markers[id];
    });
    if (map) {
      try { map.remove(); } catch {}
      map = null;
    }
  }

  function resetAppState() {
    stopTracking();
    stopPolling();
    destroyMap();
    taskNoteDrafts.clear();
    taskLoadSequence++;
    lastTaskRenderKey = null;
    lastTaskRepOptionsKey = null;
    AD.sec = "products";
    AD.d = {};
    AD.edit = null;
    AD.orgId = null;
    AD.q = "";
    AD.kind = "all";
    state = createInitialState();

    // Clear stale DOM contents so next user never flashes previous data
    [
      "customers", "visitList", "ordCart", "myStock", "myOrders", "whOrders",
      "teamStats", "orgTree", "teamList", "offOrders", "stockList", "monthRows",
      "taskList", "portfolioList", "libList", "alertList", "adminPane",
      "repContent", "repTiles", "targetInfo", "taskRep", "ordCust", "ordProd",
      "ordWh", "portCustSelect"
    ].forEach((id) => {
      const n = $(id);
      if (n) n.textContent = "";
    });
    [
      "taskTitle", "taskDesc", "visitNotes", "ordNotes", "ordQty", "ordBonus",
      "ordDisc", "repSales", "repMarket", "repComp", "rcBatch", "rcQty",
      "custSearch", "appErr", "shiftMsg", "visitMsg", "ordMsg", "whMsg",
      "stockMsg", "taskMsg", "portMsg", "limitsMsg", "adminMsg", "orgMsg",
      "teamMsg", "repMsg", "reportMsg"
    ].forEach((id) => {
      const n = $(id);
      if (!n) return;
      if ("value" in n && n.tagName !== "DIV") n.value = "";
      else n.textContent = "";
    });
    const ordWh = $("ordWh");
    if (ordWh) delete ordWh.dataset.sig;
    show("tabbar", false);
    show("topbar", false);
  }

  // ===== Auth & Init =====
  $("togglePwBtn").onclick = () => {
    const pw = $("password");
    const isPw = pw.type === "password";
    pw.type = isPw ? "text" : "password";
    $("togglePwBtn").setAttribute("aria-label", isPw ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
  };

  $("loginForm").onsubmit = async (e) => {
    e.preventDefault();
    $("loginErr").textContent = "";
    const email = $("email").value.trim();
    const password = $("password").value;
    if (!email || !password) {
      $("loginErr").textContent = "أدخل البريد الإلكتروني وكلمة المرور.";
      return;
    }
    const btn = $("loginBtn");
    btn.disabled = true;
    btn.textContent = "جارٍ تسجيل الدخول…";
    try {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) {
        $("loginErr").textContent = "تعذر الدخول: " + friendlyErr(error.message);
        return;
      }
      await showApp();
    } catch (ex) {
      $("loginErr").textContent = "تعذر الدخول: " + friendlyErr(ex && ex.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "تسجيل الدخول";
    }
  };

  $("logoutBtn").onclick = async () => {
    const ok = await confirmDialog("هل تريد تسجيل الخروج من حسابك؟", {
      title: "تسجيل الخروج",
      confirmText: "خروج",
      danger: true
    });
    if (!ok) return;
    try {
      await db.auth.signOut();
    } catch {}
    resetAppState();
    showLogin();
    showToast("تم تسجيل الخروج بنجاح.", "ok");
  };

  function showLogin() {
    $("appBox").classList.add("hide");
    $("topbar").classList.add("hide");
    $("loginBox").classList.remove("hide");
  }

  async function showApp() {
    $("loginBox").classList.add("hide");
    $("appBox").classList.remove("hide");
    $("topbar").classList.remove("hide");
    $("appErr").textContent = "";

    const { data: { user }, error: userErr } = await db.auth.getUser();
    if (userErr || !user) {
      resetAppState();
      showLogin();
      $("loginErr").textContent = "انتهت الجلسة. سجّل الدخول مرة أخرى.";
      return;
    }

    state.user = user;
    const me = await db
      .from("profiles")
      .select("full_name, role, location_id, org_id, organizations(name)")
      .eq("id", user.id)
      .single();

    if (me.error && me.error.code === "PGRST116") {
      await db.auth.signOut();
      resetAppState();
      showLogin();
      $("loginErr").textContent = "الحساب غير مفعّل. تواصل مع الإدارة.";
      return;
    }
    if (me.error) {
      $("appErr").textContent = "خطأ في تحميل الحساب: " + friendlyErr(me.error.message);
      return;
    }

    state.role = me.data.role;
    state.myLoc = me.data.location_id;
    state.orgId = me.data.org_id;
    state.fullName = me.data.full_name || "مستخدم";
    AD.orgId = me.data.org_id;

    const orgInfo = await db
      .from("organizations")
      .select("doctor_limit, pharmacy_limit")
      .eq("id", me.data.org_id)
      .single();
    if (!orgInfo.error && orgInfo.data) {
      state.limits.doc = orgInfo.data.doctor_limit || 6;
      state.limits.pharm = orgInfo.data.pharmacy_limit || 15;
    }
    $("setDocLimit").value = state.limits.doc;
    $("setPharmLimit").value = state.limits.pharm;

    $("who").textContent = state.fullName;
    $("roleBadge").textContent = ROLES[state.role] || state.role;
    $("orgName").textContent = me.data.organizations ? me.data.organizations.name : "";
    $("topbarSub").textContent = me.data.organizations ? me.data.organizations.name : (ROLES[state.role] || "");
    $("avatarChip").textContent = getInitials(state.fullName);

    if (state.role === "rep") {
      await Promise.all([loadOpenShift(), loadReport()]);
    }
    await loadCustomers();
    await setupRole();
  }

  // ===== Customers (Rep Home + Orders) =====
  async function loadCustomers() {
    const cs = await db
      .from("customers")
      .select("id, name, kind, territory_id, territories(name, provinces(name))")
      .eq("is_active", true)
      .order("name");
    if (cs.error) {
      $("appErr").textContent = "خطأ في العملاء: " + friendlyErr(cs.error.message);
      return;
    }
    state.customers = cs.data || [];
    fillOrderCustomers();
    renderCustomers();
  }

  function renderCustomers() {
    const box = $("customers");
    if (!box) return;
    box.textContent = "";
    const q = state.custQuery.trim().toLowerCase();
    const kind = state.custKind;
    const order = { doctor: 0, clinic: 1, hospital: 2, pharmacy: 3 };

    const filtered = state.customers
      .filter((c) => {
        if (kind !== "all" && c.kind !== kind) return false;
        if (!q) return true;
        const t = c.territories;
        const loc = t ? (t.provinces ? t.provinces.name + " " : "") + t.name : "";
        return (c.name || "").toLowerCase().includes(q) || loc.toLowerCase().includes(q);
      })
      .sort((x, y) => (order[x.kind] ?? 9) - (order[y.kind] ?? 9) || (x.name || "").localeCompare(y.name || ""));

    if ($("custCountBadge")) $("custCountBadge").textContent = filtered.length + " عميل";
    if (!filtered.length) {
      renderEmpty(box, state.customers.length ? "لا توجد نتائج مطابقة للبحث." : "لا يوجد عملاء نشطون.");
      return;
    }

    const canVisit = state.role === "rep" && state.shift && !state.visit;
    filtered.forEach((c) => {
      const row = el("div", "row");
      const info = el("div", "row-stack");
      const titleLine = el("div");
      titleLine.style.display = "flex";
      titleLine.style.alignItems = "center";
      titleLine.style.gap = "6px";
      titleLine.style.flexWrap = "wrap";
      titleLine.append(el("strong", null, c.name), el("span", "tag", KINDS[c.kind] || c.kind));
      info.append(titleLine);

      const t = c.territories;
      const locText = t ? (t.provinces ? t.provinces.name + " – " : "") + t.name : "";
      if (locText) info.append(el("span", "mu", locText));
      row.append(info);

      if (canVisit) {
        const btn = actionBtn("تسجيل دخول", "sm", () => checkIn(c, btn));
        row.append(btn);
      }
      box.append(row);
    });
  }

  $("custSearch").oninput = (e) => {
    state.custQuery = e.target.value;
    renderCustomers();
  };
  $("custKindFilters").onclick = (e) => {
    const btn = e.target.closest("button[data-ck]");
    if (!btn) return;
    state.custKind = btn.dataset.ck;
    $("custKindFilters").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    renderCustomers();
  };

  // ===== Shift / Location =====
  function setMsg(t) { $("shiftMsg").textContent = t || ""; }
  function getPos() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("المتصفح لا يدعم تحديد الموقع."));
      navigator.geolocation.getCurrentPosition(
        resolve,
        () => {
          navigator.geolocation.getCurrentPosition(
            resolve,
            () => reject(new Error("تعذر تحديد الموقع. تأكد من تفعيل GPS ومنح الإذن للمتصفح.")),
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
          );
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
      );
    });
  }

  async function loadOpenShift() {
    const r = await db
      .from("shifts")
      .select("id, started_at")
      .eq("rep_id", state.user.id)
      .is("ended_at", null)
      .maybeSingle();
    if (r.error) { setMsg("خطأ: " + friendlyErr(r.error.message)); return; }
    state.shift = r.data;
    if (state.shift) startTracking();
    renderShift();
  }

  $("startBtn").onclick = async () => {
    const btn = $("startBtn");
    btn.disabled = true;
    setMsg("جارٍ تحديد موقعك…");
    let pos;
    try {
      pos = await getPos();
    } catch (e) {
      btn.disabled = false;
      setMsg(e.message);
      return;
    }
    const r = await db
      .from("shifts")
      .insert({ rep_id: state.user.id, start_lat: pos.coords.latitude, start_lng: pos.coords.longitude })
      .select("id, started_at")
      .single();
    btn.disabled = false;
    if (r.error) { setMsg("تعذر بدء الدوام: " + friendlyErr(r.error.message)); return; }
    state.shift = r.data;
    state.pings = 0;
    await sendPing(pos);
    startTracking();
    setMsg("");
    renderShift();
    showToast("تم بدء الدوام بنجاح ✓", "ok");
  };

  $("endBtn").onclick = async () => {
    if (state.visit) {
      setMsg("أنهِ الزيارة الحالية أولاً.");
      showToast("أنهِ الزيارة الحالية قبل إنهاء الدوام.", "warn");
      return;
    }
    const ok = await confirmDialog("هل تريد إنهاء الدوام الآن؟", {
      title: "إنهاء الدوام",
      confirmText: "إنهاء الدوام",
      danger: true
    });
    if (!ok) return;
    const btn = $("endBtn");
    btn.disabled = true;
    let lat = null;
    let lng = null;
    try {
      const p = await getPos();
      lat = p.coords.latitude;
      lng = p.coords.longitude;
    } catch {}
    const r = await db
      .from("shifts")
      .update({ ended_at: new Date().toISOString(), end_lat: lat, end_lng: lng })
      .eq("id", state.shift.id);
    btn.disabled = false;
    if (r.error) { setMsg("تعذر الإنهاء: " + friendlyErr(r.error.message)); return; }
    stopTracking();
    state.shift = null;
    setMsg("");
    renderShift();
    showToast("تم إنهاء الدوام.", "ok");
  };

  async function sendPing(pos) {
    if (!state.shift) return;
    const r = await db.from("location_pings").insert({
      shift_id: state.shift.id,
      rep_id: state.user.id,
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy_m: pos.coords.accuracy
    });
    if (r.error) { setMsg("تعذر إرسال الموقع: " + friendlyErr(r.error.message)); return; }
    state.pings++;
    state.lastPing = Date.now();
    setMsg("");
    renderShift();
  }

  function startTracking() {
    if (state.watchId !== null) return;
    if (navigator.geolocation) {
      state.watchId = navigator.geolocation.watchPosition(
        (p) => { if (Date.now() - state.lastPing >= PING_EVERY_MS) sendPing(p); },
        (e) => setMsg("انقطع الموقع: " + e.message),
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 }
      );
    }
    keepAwake();
    state.timer = setInterval(() => { renderShift(); renderVisit(); }, 30000);
  }

  function stopTracking() {
    if (state.watchId !== null) {
      try { navigator.geolocation.clearWatch(state.watchId); } catch {}
      state.watchId = null;
    }
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    if (state.wake) { try { state.wake.release(); } catch {} state.wake = null; }
  }

  async function keepAwake() {
    try {
      if (navigator.wakeLock) state.wake = await navigator.wakeLock.request("screen");
    } catch {}
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (state.shift) keepAwake();
      if (state.user) refreshRole(true);
    }
  });

  function renderShift() {
    const sid = state.shift ? state.shift.id : null;
    if (sid !== state._sid) { state._sid = sid; loadVisits(); }
    const s = state.shift;
    $("startBtn").classList.toggle("hide", !!s);
    $("endBtn").classList.toggle("hide", !s);
    $("shiftStatusBox").classList.toggle("is-active", !!s);
    if (!s) {
      $("shiftStatus").className = "mu";
      $("shiftStatus").textContent = "لم تبدأ الدوام بعد.";
      $("shiftInfo").textContent = "";
      return;
    }
    const mins = Math.max(0, Math.round((Date.now() - new Date(s.started_at)) / 60000));
    $("shiftStatus").className = "on";
    $("shiftStatus").textContent = "● الدوام جارٍ (منذ " + mins + " دقيقة)";
    $("shiftInfo").textContent = "نقاط الموقع: " + state.pings + (state.lastPing ? " · آخر إرسال " + fmtTime(new Date(state.lastPing).toISOString()) : "");
  }

  // ===== Visits =====
  function setVMsg(t) { $("visitMsg").textContent = t || ""; }
  async function loadVisits() {
    if (!state.shift) {
      state.visit = null;
      state.visits = [];
      renderVisit();
      return;
    }
    const r = await db
      .from("visits")
      .select("id, check_in, check_out, outcome, notes, customers(name, kind)")
      .eq("shift_id", state.shift.id)
      .order("check_in", { ascending: false });
    if (r.error) { setVMsg("خطأ: " + friendlyErr(r.error.message)); return; }
    state.visits = r.data || [];
    state.visit = state.visits.find((v) => !v.check_out) || null;
    renderVisit();
  }

  async function checkIn(c, btn) {
    if (!state.shift) { setVMsg("ابدأ الدوام أولاً."); return; }
    if (btn) btn.disabled = true;
    setVMsg("جارٍ تحديد موقعك…");
    let pos;
    try {
      pos = await getPos();
    } catch (e) {
      if (btn) btn.disabled = false;
      setVMsg(e.message);
      return;
    }
    const r = await db.from("visits").insert({
      shift_id: state.shift.id,
      rep_id: state.user.id,
      customer_id: c.id,
      check_in_lat: pos.coords.latitude,
      check_in_lng: pos.coords.longitude
    });
    if (btn) btn.disabled = false;
    if (r.error) { setVMsg("تعذر الدخول: " + friendlyErr(r.error.message)); return; }
    setVMsg("");
    showToast("تم تسجيل الدخول لدى " + c.name, "ok");
    await loadVisits();
  }

  $("visitOutBtn").onclick = async () => {
    if (!state.visit) return;
    const btn = $("visitOutBtn");
    btn.disabled = true;
    const r = await db
      .from("visits")
      .update({
        check_out: new Date().toISOString(),
        outcome: $("visitOutcome").value,
        notes: $("visitNotes").value.trim() || null
      })
      .eq("id", state.visit.id);
    btn.disabled = false;
    if (r.error) { setVMsg("تعذر الخروج: " + friendlyErr(r.error.message)); return; }
    $("visitNotes").value = "";
    setVMsg("");
    showToast("تم تسجيل الخروج من الزيارة ✓", "ok");
    await loadVisits();
  };

  function tickVisit() {
    const v = state.visit;
    if (!v || !v.customers) return;
    const elapsed = Math.max(0, Math.floor((Date.now() - new Date(v.check_in)) / 1000));
    const target = TARGET_MIN[v.customers.kind];
    const t = $("visitTimer");
    const bar = $("visitProgress");
    if (target) {
      const total = target * 60;
      const left = total - elapsed;
      const pct = Math.min(100, (elapsed / total) * 100);
      if (bar) {
        bar.style.width = pct + "%";
        bar.style.background = left < 0 ? "var(--er)" : left <= 60 ? "var(--warn)" : "var(--pr)";
      }
      if (left >= 0) {
        t.textContent = "⏳ المتبقي " + fmtMS(left);
        t.className = (left <= 60 ? "warn" : "on") + " num";
      } else {
        t.textContent = "⚠ تجاوزت الوقت بـ " + fmtMS(-left);
        t.className = "err num";
      }
    } else {
      t.textContent = "⏱ المدة " + fmtMS(elapsed);
      t.className = "on num";
      if (bar) { bar.style.width = "100%"; bar.style.background = "var(--pr)"; }
    }
  }
  setInterval(tickVisit, 1000);

  function renderVisit() {
    const v = state.visit;
    $("visitBox").classList.toggle("hide", !state.shift);
    $("visitCur").classList.toggle("hide", !v);
    if (v && v.customers) {
      $("visitTitle").textContent = (KINDS[v.customers.kind] || "") + ": " + v.customers.name;
      tickVisit();
    }
    const list = $("visitList");
    list.textContent = "";
    const doneVisits = state.visits.filter((x) => x.check_out && x.customers);
    if (!doneVisits.length) {
      renderEmpty(list, "لا توجد زيارات مكتملة في هذا الدوام بعد.");
    } else {
      doneVisits.forEach((x) => {
        const row = el("div", "row");
        const m = Math.max(1, Math.round((new Date(x.check_out) - new Date(x.check_in)) / 60000));
        row.append(
          el("span", null, x.customers.name + " – " + (x.outcome || "")),
          el("span", "mu num", fmtTime(x.check_in) + " · " + m + " د")
        );
        list.append(row);
      });
    }
    renderCustomers();
  }

  // ===== Daily Report =====
  async function loadReport() {
    const r = await db
      .from("daily_reports")
      .select("id, sales_summary, market_notes, competitor_notes")
      .eq("rep_id", state.user.id)
      .eq("report_date", todayIQ())
      .maybeSingle();
    if (r.error) { $("reportMsg").textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    state.report = r.data;
    if (r.data) {
      $("repSales").value = r.data.sales_summary || "";
      $("repMarket").value = r.data.market_notes || "";
      $("repComp").value = r.data.competitor_notes || "";
      $("reportMsg").className = "on";
      $("reportMsg").textContent = "تم إرسال تقرير اليوم ✓ (يمكنك تعديله وإعادة الإرسال)";
    } else {
      $("reportMsg").className = "mu";
      $("reportMsg").textContent = "";
    }
  }

  $("reportBtn").onclick = async () => {
    const body = {
      sales_summary: $("repSales").value.trim(),
      market_notes: $("repMarket").value.trim(),
      competitor_notes: $("repComp").value.trim()
    };
    const btn = $("reportBtn");
    btn.disabled = true;
    const r = state.report
      ? await db.from("daily_reports").update(body).eq("id", state.report.id)
      : await db.from("daily_reports").insert({ rep_id: state.user.id, ...body });
    btn.disabled = false;
    if (r.error) {
      $("reportMsg").className = "err";
      $("reportMsg").textContent = "خطأ: " + friendlyErr(r.error.message);
      return;
    }
    await loadReport();
    showToast("تم حفظ التقرير اليومي ✓", "ok");
  };

  // ===== Portfolio & Limits =====
  $("saveLimitsBtn").onclick = async () => {
    const doc = parseInt($("setDocLimit").value, 10);
    const pharm = parseInt($("setPharmLimit").value, 10);
    if (!doc || !pharm || doc < 1 || pharm < 1) {
      $("limitsMsg").className = "err";
      $("limitsMsg").textContent = "أدخل أرقاماً صحيحة أكبر من صفر.";
      return;
    }
    const btn = $("saveLimitsBtn");
    btn.disabled = true;
    $("limitsMsg").className = "mu";
    $("limitsMsg").textContent = "جارٍ الحفظ…";
    const r = await db.rpc("set_portfolio_limits", { p_doc: doc, p_pharm: pharm });
    btn.disabled = false;
    if (r.error) {
      $("limitsMsg").className = "err";
      $("limitsMsg").textContent = "خطأ: " + friendlyErr(r.error.message);
      return;
    }
    $("limitsMsg").className = "on";
    $("limitsMsg").textContent = "تم حفظ الحدود ✓";
    state.limits = { doc, pharm };
    showToast("تم تحديث حدود خطة الزيارات ✓", "ok");
    if (state.role === "rep") loadPortfolio();
  };

  async function loadPortfolio() {
    if (state.role !== "rep" || !state.user) return;
    const repId = state.user.id;
    const start = new Date();
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    const [port, vis] = await Promise.all([
      db.from("rep_customers").select("customer_id, category, target_visits, customers(name, kind)").eq("rep_id", repId),
      db.from("visits").select("customer_id").eq("rep_id", repId).not("check_out", "is", null).gte("check_in", start.toISOString()).lt("check_in", end.toISOString())
    ]);
    if (port.error) { $("portfolioList").textContent = "خطأ: " + friendlyErr(port.error.message); return; }
    const visitsMap = {};
    (vis.data || []).forEach((v) => { visitsMap[v.customer_id] = (visitsMap[v.customer_id] || 0) + 1; });
    state.portfolio = (port.data || [])
      .filter((p) => p.customers)
      .map((p) => ({ ...p, visits_made: visitsMap[p.customer_id] || 0 }));
    renderPortfolio();
  }

  function renderPortfolio() {
    const box = $("portfolioList");
    box.textContent = "";
    let docs = 0;
    let pharms = 0;
    if (!state.portfolio.length) {
      renderEmpty(box, "لم تقم بإضافة أي عميل لخطتك الشهرية بعد.");
    } else {
      state.portfolio.forEach((p) => {
        if (!p.customers) return;
        const isDoc = p.customers.kind !== "pharmacy";
        if (isDoc) docs++;
        else pharms++;

        const c = el("div", "oc");
        const head = el("div", "row");
        head.append(el("strong", null, p.customers.name + " (" + p.category + ")"), el("span", "tag", KINDS[p.customers.kind] || p.customers.kind));
        c.append(head);

        const target = Math.max(1, Number(p.target_visits) || 1);
        const pct = Math.min(100, (p.visits_made / target) * 100);
        c.append(el("div", "mu num", "الزيارات المكتملة: " + p.visits_made + " من أصل " + target));
        const bar = el("div", "progress-bar");
        const fill = el("div", "progress-fill");
        fill.style.width = pct + "%";
        if (p.visits_made >= target) fill.style.background = "var(--ok)";
        bar.append(fill);
        c.append(bar);

        const actions = el("div", "oc-actions");
        const delBtn = actionBtn("إزالة من الخطة", "sm soft-danger", async () => {
          const ok = await confirmDialog("هل تريد إزالة " + p.customers.name + " من خطتك؟", {
            title: "إزالة عميل",
            confirmText: "إزالة",
            danger: true
          });
          if (!ok) return;
          delBtn.disabled = true;
          const res = await db.from("rep_customers").delete().eq("rep_id", state.user.id).eq("customer_id", p.customer_id);
          if (res.error) {
            delBtn.disabled = false;
            showToast("تعذر الإزالة: " + friendlyErr(res.error.message), "err");
            return;
          }
          showToast("تمت إزالة العميل من الخطة.", "ok");
          loadPortfolio();
        });
        actions.append(delBtn);
        c.append(actions);
        box.append(c);
      });
    }

    $("docLeft").textContent = Math.max(0, state.limits.doc - docs);
    $("pharmLeft").textContent = Math.max(0, state.limits.pharm - pharms);
    const sel = $("portCustSelect");
    const keep = sel.value;
    sel.textContent = "";
    const inPort = new Set(state.portfolio.map((p) => p.customer_id));
    const available = state.customers.filter((c) => !inPort.has(c.id));
    if (!available.length) {
      const o = el("option", null, "لا يوجد عملاء متاحون للإضافة");
      o.value = "";
      sel.append(o);
    } else {
      available.forEach((c) => {
        const o = el("option", null, c.name + " (" + (KINDS[c.kind] || c.kind) + ")");
        o.value = c.id;
        sel.append(o);
      });
      if (keep && available.some((c) => c.id === keep)) sel.value = keep;
    }
    $("savePortBtn").disabled = !available.length || (docs >= state.limits.doc && pharms >= state.limits.pharm);
  }

  $("addPortCustBtn").onclick = () => $("addPortForm").classList.toggle("hide");
  $("cancelPortBtn").onclick = () => { $("addPortForm").classList.add("hide"); $("portMsg").textContent = ""; };
  $("savePortBtn").onclick = async () => {
    const cid = $("portCustSelect").value;
    const cat = $("portCategory").value;
    if (!cid) return;
    const cust = state.customers.find((c) => c.id === cid);
    if (!cust) { $("portMsg").textContent = "تعذر العثور على العميل المحدد."; return; }
    const isDoc = cust.kind !== "pharmacy";
    const docCount = state.portfolio.filter((p) => p.customers && p.customers.kind !== "pharmacy").length;
    if (isDoc && docCount >= state.limits.doc) {
      $("portMsg").textContent = "وصلت للحد الأقصى للأطباء (" + state.limits.doc + ").";
      return;
    }
    if (!isDoc && (state.portfolio.length - docCount) >= state.limits.pharm) {
      $("portMsg").textContent = "وصلت للحد الأقصى للصيدليات (" + state.limits.pharm + ").";
      return;
    }
    let target = 2;
    if (cat === "A") target = 4;
    if (cat === "C") target = 1;
    let orgId = state.orgId;
    if (!orgId) {
      const pRes = await db.from("profiles").select("org_id").eq("id", state.user.id).single();
      if (pRes.error || !pRes.data) { $("portMsg").textContent = "تعذر تحديد بيانات المؤسسة."; return; }
      orgId = pRes.data.org_id;
      state.orgId = orgId;
    }
    const btn = $("savePortBtn");
    btn.disabled = true;
    $("portMsg").textContent = "جارٍ الإضافة…";
    const r = await db.from("rep_customers").insert({
      org_id: orgId,
      rep_id: state.user.id,
      customer_id: cid,
      category: cat,
      target_visits: target
    });
    btn.disabled = false;
    if (r.error) { $("portMsg").textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    $("portMsg").textContent = "";
    $("addPortForm").classList.add("hide");
    showToast("تمت إضافة " + cust.name + " للخطة ✓", "ok");
    loadPortfolio();
  };

  // ===== Sales Targets =====
  async function loadTarget() {
    if (state.role !== "rep" || !state.user) return;
    const month = todayIQ().slice(0, 7) + "-01";
    const [tgt, sales] = await Promise.all([
      db.from("sales_targets").select("target_amount").eq("rep_id", state.user.id).eq("month", month).maybeSingle(),
      db.from("orders").select("total").eq("rep_id", state.user.id).neq("status", "cancelled").gte("created_at", month + "T00:00:00+03:00")
    ]);
    const box = $("targetBox");
    if (tgt.error || sales.error || !tgt.data || !Number(tgt.data.target_amount)) {
      state.targetHasData = false;
      box.classList.add("hide");
      return;
    }
    state.targetHasData = true;
    const showHere = state.role === "rep" && !state.repMode && state.tab === "home";
    box.classList.toggle("hide", !showHere);

    const target = Number(tgt.data.target_amount);
    const achieved = (sales.data || []).reduce((a, o) => a + Number(o.total || 0), 0);
    const pct = Math.min(100, Math.round((achieved / target) * 100));

    const info = $("targetInfo");
    info.textContent = "";
    const r1 = el("div", "row");
    r1.append(el("span", "mu", "الهدف الشهري"), el("strong", "num", fmtMoney(target)));
    const r2 = el("div", "row");
    r2.append(el("span", "mu", "المُنجز"), el("strong", (achieved >= target ? "on " : "") + "num", fmtMoney(achieved)));
    info.append(r1, r2);

    $("targetFill").style.width = pct + "%";
    $("targetFill").style.background = achieved >= target ? "var(--ok)" : "var(--pr)";
    $("targetPct").textContent = pct + "%";
    $("targetPct").className = "st num " + (achieved >= target ? "s-delivered" : "s-released");
  }

  // ===== Orders =====
  function orderCard(o, title, sub) {
    const c = el("div", "oc");
    const head = el("div", "row");
    head.append(el("strong", null, title), el("span", "st s-" + o.status, STATUS[o.status] || o.status));
    c.append(head);
    const meta = (sub ? sub + " · " : "") + (state.whNames[o.warehouse_id] ? "المذخر: " + state.whNames[o.warehouse_id] + " · " : "") + fmtDT(o.created_at);
    c.append(el("div", "mu", meta));
    (o.order_items || []).forEach((i) => {
      const line = (i.products ? i.products.name : "منتج") + " ×" + i.qty +
        (i.bonus_qty > 0 ? " + بونص " + i.bonus_qty : "") +
        (Number(i.discount_pct) > 0 ? " · خصم " + Number(i.discount_pct) + "%" : " · بدون خصم");
      c.append(el("div", "oi", line));
    });
    const tot = el("div", "num", "الإجمالي: " + fmtMoney(o.total));
    tot.style.fontWeight = "700";
    tot.style.marginTop = "6px";
    c.append(tot);
    if (o.notes) c.append(el("div", "mu", "ملاحظات: " + o.notes));
    return c;
  }

  const setOMsg = (t, ok) => {
    $("ordMsg").className = ok ? "on" : "err";
    $("ordMsg").textContent = t || "";
  };
  const availOf = (wh, prod) => {
    const r = state.availRows.find((x) => x.warehouse_id === wh && x.product_id === prod);
    return r ? r.available : 0;
  };
  const lineTotal = (i) => i.price * i.qty * (1 - i.disc / 100);

  async function loadOrderForm() {
    const p = await db.from("products").select("id, name, unit_price").eq("is_active", true).order("name");
    if (p.error) { setOMsg("خطأ: " + friendlyErr(p.error.message)); return; }
    state.products = p.data || [];
    fillSel("ordProd", state.products, (x) => x.name + " – " + fmtMoney(x.unit_price));
    await refreshAvail();
    renderCart();
  }

  async function refreshAvail() {
    const a = await db.rpc("warehouse_availability");
    if (a.error) {
      $("ordAvail").className = "err";
      $("ordAvail").textContent = "خطأ: " + friendlyErr(a.error.message);
      return;
    }
    state.availRows = a.data || [];
    state.whNames = {};
    state.availRows.forEach((r) => { state.whNames[r.warehouse_id] = r.warehouse_name; });
    fillWarehouses();
    renderAvailCard();
    showAvail();
  }

  function fillWarehouses() {
    const sel = $("ordWh");
    const pid = $("ordProd").value;
    const ids = Object.keys(state.whNames).sort((a, b) => state.whNames[a].localeCompare(state.whNames[b]));
    const sig = JSON.stringify(ids.map((id) => [id, availOf(id, pid)]));
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    const keep = sel.value;
    sel.textContent = "";
    if (!ids.length) {
      const o = el("option", null, "لا توجد مذاخر متاحة");
      o.value = "";
      sel.append(o);
      return;
    }
    ids.forEach((id) => {
      const o = el("option", null, state.whNames[id] + " – المتوفر " + availOf(id, pid));
      o.value = id;
      sel.append(o);
    });
    if (keep && ids.includes(keep)) sel.value = keep;
  }

  function renderAvailCard() {
    const box = $("myStock");
    if (!box) return;
    box.textContent = "";
    if (!state.availRows.length) { renderEmpty(box, "لا توجد مذاخر متاحة."); return; }
    state.products.forEach((p) => {
      const t = el("div", null, p.name);
      t.style.fontWeight = "700";
      t.style.margin = "10px 0 4px";
      box.append(t);
      Object.keys(state.whNames).sort((a, b) => state.whNames[a].localeCompare(state.whNames[b])).forEach((id) => {
        const n = availOf(id, p.id);
        const row = el("div", "row");
        row.append(el("span", "mu", state.whNames[id]), el("strong", (n <= 0 ? "err " : "") + "num", String(n)));
        box.append(row);
      });
    });
  }

  function showAvail() {
    const wh = $("ordWh").value;
    const e = $("ordAvail");
    if (!wh) { e.textContent = ""; return; }
    const n = availOf(wh, $("ordProd").value);
    e.className = (n > 0 ? "mu" : "err") + " num";
    e.textContent = "المتوفر في المذخر: " + n;
  }

  $("ordProd").onchange = () => { fillWarehouses(); showAvail(); };
  $("ordWh").onchange = async () => {
    const v = $("ordWh").value;
    if (state.cart.length && state.cartWh && v !== state.cartWh) {
      const ok = await confirmDialog("تغيير المذخر سيؤدي إلى تفريغ السلة الحالية. متابعة؟", {
        title: "تغيير المذخر",
        confirmText: "تفريغ ومتابعة",
        danger: true
      });
      if (!ok) { $("ordWh").value = state.cartWh; return; }
      state.cart = [];
      state.clientId = null;
      state.cartWh = null;
      renderCart();
    }
    showAvail();
  };

  function fillOrderCustomers() {
    if (state.role !== "rep") return;
    const sel = $("ordCust");
    const keep = sel.value;
    sel.textContent = "";
    const pharms = state.customers.filter((c) => c.kind === "pharmacy");
    if (!pharms.length) {
      const o = el("option", null, "لا توجد صيدليات نشطة");
      o.value = "";
      sel.append(o);
      return;
    }
    pharms.forEach((c) => {
      const o = el("option", null, c.name);
      o.value = c.id;
      sel.append(o);
    });
    if (keep && pharms.some((c) => c.id === keep)) sel.value = keep;
  }

  $("ordAdd").onclick = () => {
    const id = $("ordProd").value;
    const wh = $("ordWh").value;
    const p = state.products.find((x) => x.id === id);
    const qty = parseInt($("ordQty").value, 10);
    const bonus = parseInt($("ordBonus").value, 10) || 0;
    const disc = parseFloat($("ordDisc").value) || 0;
    if (!wh) { setOMsg("اختر المذخر."); return; }
    if (!p || !(qty >= 1)) { setOMsg("اكتب كمية صحيحة (1 فأكثر)."); return; }
    if (bonus < 0 || disc < 0 || disc > 100) { setOMsg("قيمة البونص أو الخصم غير صحيحة."); return; }
    if (state.cart.length && state.cartWh !== wh) { setOMsg("السلة مرتبطة بمذخر آخر."); return; }
    const inCart = state.cart.filter((i) => i.product_id === id).reduce((a, i) => a + i.qty + i.bonus, 0);
    const av = availOf(wh, id);
    if (inCart + qty + bonus > av) { setOMsg("الكمية المطلوبة تتجاوز المتوفر (" + av + ")."); return; }
    state.cart.push({ product_id: id, name: p.name, price: Number(p.unit_price), qty, bonus, disc });
    state.cartWh = wh;
    state.clientId = null;
    $("ordQty").value = "";
    $("ordBonus").value = "";
    $("ordDisc").value = "";
    setOMsg("");
    renderCart();
  };

  function renderCart() {
    const box = $("ordCart");
    box.textContent = "";
    if (!state.cart.length) {
      show("ordSend", false);
      return;
    }
    const wrap = el("div", "status-box");
    wrap.append(el("div", "mu", "ستُرسل إلى: " + (state.whNames[state.cartWh] || "المذخر")));
    state.cart.forEach((i, k) => {
      const row = el("div", "row");
      const label = i.name + " ×" + i.qty + (i.bonus ? " + " + i.bonus : "") + (i.disc ? " · خصم " + i.disc + "%" : "");
      const right = el("div");
      right.style.display = "flex";
      right.style.alignItems = "center";
      right.style.gap = "8px";
      right.append(el("span", "mu num", fmtMoney(lineTotal(i))));
      right.append(actionBtn("✕", "sm ghost", () => {
        state.cart.splice(k, 1);
        state.clientId = null;
        if (!state.cart.length) state.cartWh = null;
        renderCart();
      }));
      row.append(el("span", null, label), right);
      wrap.append(row);
    });
    const total = state.cart.reduce((a, i) => a + lineTotal(i), 0);
    const tot = el("div", "num", "الإجمالي: " + fmtMoney(total));
    tot.style.fontWeight = "700";
    tot.style.marginTop = "8px";
    wrap.append(tot);
    box.append(wrap);
    show("ordSend", true);
  }

  $("ordSend").onclick = async () => {
    if (!state.cart.length) return;
    if (!$("ordCust").value) { setOMsg("اختر الصيدلية."); return; }
    if (!state.clientId) state.clientId = uuid();
    const btn = $("ordSend");
    btn.disabled = true;
    setOMsg("جارٍ إرسال الطلبية…");
    const r = await db.rpc("create_order", {
      p_client: state.clientId,
      p_customer: $("ordCust").value,
      p_warehouse: state.cartWh,
      p_items: state.cart.map((i) => ({ product_id: i.product_id, qty: i.qty, bonus: i.bonus, discount: i.disc })),
      p_notes: $("ordNotes").value.trim() || null
    });
    btn.disabled = false;
    if (r.error) { setOMsg("خطأ: " + friendlyErr(r.error.message)); return; }
    state.cart = [];
    state.clientId = null;
    state.cartWh = null;
    $("ordNotes").value = "";
    renderCart();
    setOMsg("تم إرسال الطلبية بنجاح ✓", true);
    showToast("تم إرسال الطلبية إلى المذخر ✓", "ok");
    await Promise.all([refreshAvail(), loadMyOrders(), loadTarget()]);
  };

  async function loadMyOrders() {
    const r = await db.from("orders").select(ORDER_SEL).eq("rep_id", state.user.id).order("created_at", { ascending: false }).limit(20);
    if (r.error) { $("myOrders").textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    const box = $("myOrders");
    box.textContent = "";
    if (!r.data || !r.data.length) { renderEmpty(box, "لا توجد طلبيات بعد."); return; }
    r.data.forEach((o) => box.append(orderCard(o, "طلبية #" + o.order_no + " – " + (o.customers ? o.customers.name : ""))));
  }

  async function loadNames() {
    const r = await db.from("profiles").select("id, full_name");
    if (!r.error && r.data) {
      state.names = {};
      r.data.forEach((p) => { state.names[p.id] = p.full_name; });
    }
  }

  async function setStatus(id, status, btn) {
    $("whMsg").textContent = "";
    if (btn) btn.disabled = true;
    const r = await db.rpc("set_order_status", { p_order: id, p_status: status });
    if (btn) btn.disabled = false;
    if (r.error) {
      $("whMsg").textContent = "خطأ: " + friendlyErr(r.error.message);
      return;
    }
    showToast("تم تحديث حالة الطلبية إلى: " + (STATUS[status] || status), "ok");
    await loadWhOrders();
  }

  async function loadWhOrders() {
    await loadNames();
    const r = await db.from("orders").select(ORDER_SEL).in("status", ["new", "preparing", "released"]).order("created_at", { ascending: true });
    if (r.error) { $("whOrders").textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    const box = $("whOrders");
    box.textContent = "";
    const rows = r.data || [];
    state.newOrders = rows.filter((o) => o.status === "new").length;
    updateBadges();
    if (!rows.length) {
      renderEmpty(box, state.myLoc ? "لا توجد طلبيات بانتظار التجهيز." : "حسابك غير مرتبط بمذخر بعد.");
      return;
    }
    rows.forEach((o) => {
      const c = orderCard(o, "طلبية #" + o.order_no + " – " + (o.customers ? o.customers.name : ""), "المندوب: " + (state.names[o.rep_id] || "—"));
      const actions = el("div", "oc-actions");
      if (o.status === "new") {
        const accept = actionBtn("قبول وتجهيز", "sm grow", () => setStatus(o.id, "preparing", accept));
        const reject = actionBtn("رفض", "sm ghost", async () => {
          if (await confirmDialog("هل تريد إلغاء هذه الطلبية؟", { title: "إلغاء الطلبية", confirmText: "إلغاء الطلبية", danger: true })) {
            setStatus(o.id, "cancelled", reject);
          }
        });
        actions.append(accept, reject);
      } else if (o.status === "preparing") {
        const rel = actionBtn("تخريج", "sm grow", () => setStatus(o.id, "released", rel));
        const cancel = actionBtn("إلغاء", "sm ghost", async () => {
          if (await confirmDialog("هل تريد إلغاء هذه الطلبية؟", { title: "إلغاء الطلبية", confirmText: "إلغاء الطلبية", danger: true })) {
            setStatus(o.id, "cancelled", cancel);
          }
        });
        actions.append(rel, cancel);
      } else if (o.status === "released") {
        const deliv = actionBtn("تأكيد التسليم", "sm grow", () => setStatus(o.id, "delivered", deliv));
        actions.append(deliv);
      }
      if (actions.children.length) c.append(actions);
      box.append(c);
    });
  }

  async function loadOffOrders() {
    await loadNames();
    const r = await db.from("orders").select(ORDER_SEL).order("created_at", { ascending: false }).limit(30);
    if (r.error) { $("offOrders").textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    const box = $("offOrders");
    box.textContent = "";
    if (!r.data || !r.data.length) { renderEmpty(box, "لا توجد طلبيات بعد."); return; }
    r.data.forEach((o) => box.append(orderCard(o, "المندوب " + (state.names[o.rep_id] || "—") + " · #" + o.order_no, o.customers ? o.customers.name : "")));
  }

  // ===== Monthly Sales Report =====
  function shiftMonth(d) {
    const [y, m] = state.month.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1 + d, 1));
    state.month = t.getUTCFullYear() + "-" + String(t.getUTCMonth() + 1).padStart(2, "0");
    loadMonth();
  }
  $("mPrev").onclick = () => shiftMonth(-1);
  $("mNext").onclick = () => shiftMonth(1);

  async function loadMonth() {
    $("mLabel").textContent = monthLabel(state.month);
    const r = await db.from("v_sales_by_rep").select("rep_id, full_name, orders, sales").eq("month", state.month + "-01");
    if (r.error) { $("monthRows").textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    const box = $("monthRows");
    box.textContent = "";
    const rows = r.data || [];
    if (!rows.length) { renderEmpty(box, "لا توجد طلبيات في هذا الشهر."); return; }
    let n = 0;
    let sum = 0;
    rows.sort((a, b) => Number(b.sales) - Number(a.sales)).forEach((x) => {
      n += Number(x.orders || 0);
      sum += Number(x.sales || 0);
      const row = el("div", "row");
      row.append(el("span", null, x.full_name), el("span", "num", x.orders + " طلبية · " + fmtMoney(x.sales)));
      box.append(row);
    });
    const tot = el("div", "row");
    tot.style.fontWeight = "700";
    tot.style.borderTop = "2px solid var(--bd-strong)";
    tot.append(el("span", null, "المجموع"), el("span", "num", n + " طلبية · " + fmtMoney(sum)));
    box.append(tot);
  }

  // ===== Tasks (with PR #1 Draft & Focus Preservation + Filters) =====
  function showTaskLoadError(box, message) {
    let err = box.querySelector(".task-load-error");
    if (!err) {
      if (box.querySelector(".skeleton") || box.textContent === "جارٍ التحميل...") box.textContent = "";
      err = el("div", "err task-load-error");
      box.prepend(err);
    }
    err.textContent = message;
  }
  function showTaskActionError(card, message) {
    let err = card.querySelector(".task-action-error");
    if (!err) {
      err = el("div", "err task-action-error");
      card.append(err);
    }
    err.textContent = message;
  }

  $("taskFilters").onclick = (e) => {
    const btn = e.target.closest("button[data-tf]");
    if (!btn) return;
    state.taskFilter = btn.dataset.tf;
    $("taskFilters").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    lastTaskRenderKey = null;
    renderTaskList(state.tasksCache, MANAGER_ROLES.includes(state.role));
  };

  function renderTaskList(data, isMgr) {
    const box = $("taskList");
    const filter = state.taskFilter;
    const shown = data.filter((t) => {
      if (filter === "open") return t.status === "pending" || t.status === "in_progress";
      if (filter === "completed") return t.status === "completed";
      return true;
    });

    const openCount = data.filter((t) => t.status === "pending" || t.status === "in_progress").length;
    if ($("taskCountBadge")) $("taskCountBadge").textContent = openCount + " مفتوحة";

    const renderKey = JSON.stringify([
      state.user && state.user.id,
      state.role,
      filter,
      shown.map((t) => [t.id, t.title, t.description, t.status, t.created_at, t.assigned_to, t.completion_notes, t.profiles && t.profiles.full_name])
    ]);
    const oldError = box.querySelector(".task-load-error");
    if (oldError) oldError.remove();
    if (renderKey === lastTaskRenderKey) return;

    const active = document.activeElement;
    const activeNoteId = box.contains(active) && active.dataset.taskNoteId ? active.dataset.taskNoteId : null;
    const noteSelection = activeNoteId ? [active.selectionStart, active.selectionEnd] : null;

    box.textContent = "";
    lastTaskRenderKey = renderKey;
    if (!shown.length) {
      renderEmpty(box, filter === "open" ? "لا توجد مهام حالية." : filter === "completed" ? "لا توجد مهام مكتملة بعد." : "لا توجد مهام حالياً.");
      return;
    }

    shown.forEach((t) => {
      const isDone = t.status === "completed";
      const isProgress = t.status === "in_progress";
      const c = el("div", "oc" + (isDone ? " task-done" : ""));
      const head = el("div", "row");
      head.append(
        el("strong", null, t.title),
        el("span", "st " + (isDone ? "s-delivered" : isProgress ? "s-preparing" : t.status === "cancelled" ? "s-cancelled" : "s-new"), T_STATUS[t.status] || t.status)
      );
      c.append(head);

      const meta = isMgr
        ? "للموظف: " + (t.profiles ? t.profiles.full_name : "—") + " · " + fmtDT(t.created_at)
        : "أُسندت في: " + fmtDT(t.created_at);
      c.append(el("div", "mu", meta));

      if (t.description) c.append(el("div", "oi", t.description));
      if (t.completion_notes) {
        const n = el("div", "oi", "ملاحظة الإنجاز: " + t.completion_notes);
        n.style.color = "var(--pr)";
        c.append(n);
      }

      if (!isMgr) {
        if (t.status === "pending") {
          const btn = actionBtn("▶ بدء المهمة", "sm", async () => {
            btn.disabled = true;
            const result = await db.from("tasks").update({ status: "in_progress" }).eq("id", t.id).select("id").maybeSingle();
            if (result.error || !result.data) {
              btn.disabled = false;
              showTaskActionError(c, "تعذر بدء المهمة: " + (result.error ? friendlyErr(result.error.message) : "لم يتم العثور على المهمة."));
              return;
            }
            showToast("بدأ تنفيذ المهمة ✓", "ok");
            await loadTasks();
          });
          const actions = el("div", "oc-actions");
          actions.append(btn);
          c.append(actions);
        } else if (t.status === "in_progress") {
          const noteInp = ainp("اكتب ملاحظة الإنجاز (اختياري)…");
          noteInp.id = "note-" + t.id;
          noteInp.dataset.taskNoteId = t.id;
          noteInp.value = taskNoteDrafts.get(t.id) || "";
          noteInp.oninput = () => taskNoteDrafts.set(t.id, noteInp.value);
          noteInp.style.marginTop = "8px";
          const btn = actionBtn("✓ إنهاء المهمة", "sm", async () => {
            btn.disabled = true;
            const notes = noteInp.value.trim() || null;
            const result = await db.from("tasks").update({ status: "completed", completion_notes: notes }).eq("id", t.id).select("id").maybeSingle();
            if (result.error || !result.data) {
              btn.disabled = false;
              showTaskActionError(c, "تعذر إنهاء المهمة: " + (result.error ? friendlyErr(result.error.message) : "لم يتم العثور على المهمة."));
              return;
            }
            taskNoteDrafts.delete(t.id);
            showToast("تم إنهاء المهمة بنجاح ✓", "ok");
            await loadTasks();
          });
          c.append(noteInp, btn);
        }
      }
      box.append(c);
    });

    if (activeNoteId) {
      const restored = Array.from(box.querySelectorAll("[data-task-note-id]")).find((input) => input.dataset.taskNoteId === activeNoteId);
      if (restored) {
        restored.focus({ preventScroll: true });
        if (noteSelection) restored.setSelectionRange(noteSelection[0], noteSelection[1]);
      }
    }
  }

  async function loadTasks() {
    if (!state.user) return;
    const loadId = ++taskLoadSequence;
    const box = $("taskList");
    if (!box.childNodes.length) renderSkeleton(box, 2);
    const isMgr = MANAGER_ROLES.includes(state.role);
    let reps = [];

    if (isMgr) {
      $("taskForm").classList.remove("hide");
      let uq = db.from("profiles").select("id, full_name, role").eq("is_active", true).neq("id", state.user.id).order("full_name");
      if (state.role === "admin" || state.role === "office") uq = uq.eq("role", "supervisor");
      else if (state.role === "supervisor") uq = uq.eq("role", "rep");
      else uq = uq.in("role", ["rep", "team_leader"]);
      const users = await uq;
      if (loadId !== taskLoadSequence) return;
      if (users.error) {
        showTaskLoadError(box, "خطأ في تحميل الموظفين: " + friendlyErr(users.error.message));
        return;
      }
      reps = users.data || [];
    } else {
      $("taskForm").classList.add("hide");
    }

    const q = db
      .from("tasks")
      .select("id, title, description, status, created_at, assigned_to, assigned_by, completion_notes, profiles!tasks_assigned_to_fkey(full_name)")
      .order("created_at", { ascending: false });
    if (!isMgr) q.eq("assigned_to", state.user.id);
    const r = await q;
    if (loadId !== taskLoadSequence) return;
    if (r.error) {
      showTaskLoadError(box, "خطأ في المهام: " + friendlyErr(r.error.message));
      return;
    }

    const data = r.data || [];
    state.tasksCache = data;
    const activeTaskIds = new Set(data.filter((t) => t.status === "in_progress").map((t) => t.id));
    for (const id of taskNoteDrafts.keys()) {
      if (!activeTaskIds.has(id)) taskNoteDrafts.delete(id);
    }

    if (isMgr) {
      const sel = $("taskRep");
      const keep = sel.value;
      const wasFocused = document.activeElement === sel;
      const options = reps.map((u) => [u.id, u.full_name + " (" + (ROLES[u.role] || u.role) + ")"]);
      const optionsKey = JSON.stringify(options);
      if (optionsKey !== lastTaskRepOptionsKey) {
        sel.textContent = "";
        const empty = el("option", null, options.length ? "— اختر الموظف —" : "لا يوجد موظفون تحت إمرتك");
        empty.value = "";
        sel.append(empty);
        options.forEach(([id, label]) => {
          const o = el("option", null, label);
          o.value = id;
          sel.append(o);
        });
        sel.value = options.some(([id]) => id === keep) ? keep : "";
        lastTaskRepOptionsKey = optionsKey;
        if (wasFocused) sel.focus({ preventScroll: true });
      }
    }

    renderTaskList(data, isMgr);
  }

  $("addTaskBtn").onclick = async () => {
    const repId = $("taskRep").value;
    const title = $("taskTitle").value.trim();
    const desc = $("taskDesc").value.trim();
    if (!repId || !title) {
      $("taskMsg").className = "err";
      $("taskMsg").textContent = "اختر الموظف واكتب عنوان المهمة.";
      return;
    }
    const btn = $("addTaskBtn");
    btn.disabled = true;
    $("taskMsg").className = "mu";
    $("taskMsg").textContent = "جارٍ الحفظ…";
    const r = await db.from("tasks").insert({
      assigned_to: repId,
      assigned_by: state.user.id,
      title,
      description: desc || null
    });
    btn.disabled = false;
    if (r.error) {
      $("taskMsg").className = "err";
      $("taskMsg").textContent = "خطأ: " + friendlyErr(r.error.message);
      return;
    }
    $("taskMsg").className = "on";
    $("taskMsg").textContent = "تمت إضافة المهمة ✓";
    $("taskTitle").value = "";
    $("taskDesc").value = "";
    showToast("تم إسناد المهمة بنجاح ✓", "ok");
    loadTasks();
  };

  // ===== Role & Polling =====
  async function setupRole() {
    const R = state.role;
    const mgr = MANAGER_ROLES.includes(R);
    show("rcForm", ["warehouse", "admin"].includes(R));
    show("limitsBox", ["admin", "office", "supervisor"].includes(R));
    if (mgr) initMap();
    buildTabs();
    if (R === "rep") await loadOrderForm();
    stopPolling();
    await loadWhNames();
    await refreshRole();
    if (mgr) await loadOrgTree();
    pollId = setInterval(() => {
      if (document.visibilityState === "visible" && state.user) refreshRole();
    }, POLL_MS);
  }

  function stopPolling() {
    if (pollId) { clearInterval(pollId); pollId = null; }
  }

  async function refreshRole(manual = false) {
    if (!state.user || isRefreshing) return;
    isRefreshing = true;
    const rBtn = $("refreshAllBtn");
    if (manual && rBtn) rBtn.classList.add("is-spinning");
    try {
      await refreshRole0();
      await Promise.all([loadAlerts(), loadTasks()]);
      if (state.role === "rep") {
        await Promise.all([loadPortfolio(), loadTarget()]);
      }
    } finally {
      isRefreshing = false;
      if (rBtn) rBtn.classList.remove("is-spinning");
    }
  }

  async function refreshRole0() {
    if (state.role === "rep") {
      await Promise.all([loadMyOrders(), refreshAvail()]);
    } else if (state.role === "warehouse") {
      await Promise.all([loadWhOrders(), loadStock()]);
    } else if (MANAGER_ROLES.includes(state.role)) {
      const jobs = [loadOffOrders(), loadMonth(), loadTeam()];
      if (["admin", "office"].includes(state.role)) jobs.push(loadStock());
      await Promise.all(jobs);
    }
  }

  $("refreshAllBtn").onclick = () => refreshRole(true);

  // ===== Live Map =====
  function initMap() {
    if (typeof L === "undefined") {
      $("teamMsg").textContent = "تعذر تحميل مكتبة الخريطة.";
      return;
    }
    if (map) { setTimeout(() => map.invalidateSize(), 150); return; }
    map = L.map("map").setView([33.2, 44.3], 6);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    setTimeout(() => map.invalidateSize(), 250);
  }

  async function loadTeam() {
    const r = await db.from("v_team").select("*");
    if (r.error) { $("teamMsg").textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    $("teamMsg").textContent = "";
    state.team = r.data || [];
    renderTeam();
    loadTeamStats();
    if (selected) drawTrail(selected);
  }

  function isLive(t) {
    return t.on_shift && t.last_seen && (Date.now() - new Date(t.last_seen)) < STALE_MS;
  }

  function renderTeam() {
    const list = $("teamList");
    list.textContent = "";
    const keep = new Set();
    if (!state.team.length) { renderEmpty(list, "لا يوجد مندوبون في الفريق."); return; }

    state.team.forEach((t) => {
      const live = isLive(t);
      if (map && t.lat != null && t.lng != null) {
        keep.add(t.rep_id);
        let m = markers[t.rep_id];
        if (!m) {
          m = L.circleMarker([t.lat, t.lng], { radius: 9, color: "#fff", weight: 2, fillOpacity: 1 }).addTo(map);
          m.bindTooltip(t.full_name, { permanent: true, direction: "top", offset: [0, -8] });
          m.on("click", () => selectRep(t.rep_id));
          markers[t.rep_id] = m;
        }
        m.setLatLng([t.lat, t.lng]).setStyle({ fillColor: live ? "#15803d" : "#6b7280" });
      }
      const row = el("div", "row");
      row.style.cursor = "pointer";
      row.style.flexWrap = "wrap";
      row.append(
        el("strong", null, t.full_name + (t.provinces ? " · " + t.provinces : "")),
        el("span", live ? "on" : "mu", live ? "● متصل · " + agoText(t.last_seen) : t.on_shift ? "◌ انقطع · " + (t.last_seen ? agoText(t.last_seen) : "") : "خارج الدوام")
      );
      const c = el("div", "mu", "زيارات: " + t.visits_today + " · طلبيات: " + t.orders_today + (t.is_mock ? " · ⚠ موقع مشتبه" : ""));
      c.style.flexBasis = "100%";
      row.append(c);
      row.onclick = () => selectRep(t.rep_id);
      list.append(row);
    });

    Object.keys(markers).forEach((id) => {
      if (!keep.has(id)) {
        if (map) map.removeLayer(markers[id]);
        delete markers[id];
      }
    });
    if (!fitted && keep.size && map) { fitAll(); fitted = true; }
  }

  function fitAll() {
    const ms = Object.values(markers);
    if (!map || !ms.length) return;
    if (ms.length === 1) { map.setView(ms[0].getLatLng(), 14); return; }
    map.fitBounds(L.featureGroup(ms).getBounds().pad(0.2));
  }

  $("fitBtn").onclick = () => {
    selected = null;
    if (trail && map) { map.removeLayer(trail); trail = null; }
    fitAll();
  };

  async function selectRep(id) {
    selected = id;
    const m = markers[id];
    if (map && m) map.setView(m.getLatLng(), 15);
    await drawTrail(id);
  }

  async function drawTrail(id) {
    if (!map) return;
    const t = state.team.find((x) => x.rep_id === id);
    if (trail) { map.removeLayer(trail); trail = null; }
    if (!t || !t.started_at) return;
    const r = await db.from("location_pings").select("lat, lng, at").eq("rep_id", id).gte("at", t.started_at).order("at", { ascending: true }).limit(1000);
    if (r.error || !r.data || !r.data.length) return;
    trail = L.polyline(r.data.map((p) => [p.lat, p.lng]), { color: "#0f766e", weight: 4, opacity: 0.85, dashArray: "6 6" }).addTo(map);
  }

  // ===== Stock =====
  const stMsg = (t, ok) => {
    $("stockMsg").className = ok ? "on" : "err";
    $("stockMsg").textContent = t || "";
  };
  async function loadWhNames() {
    const r = await db.from("locations").select("id, name").eq("kind", "warehouse");
    if (!r.error && r.data) {
      state.whNames = {};
      r.data.forEach((x) => { state.whNames[x.id] = x.name; });
    }
  }

  async function loadStock() {
    const [bal, bat, prod, loc] = await Promise.all([
      db.from("stock_balance").select("location_id, batch_id, qty"),
      db.from("batches").select("id, product_id, batch_no, expiry_date"),
      db.from("products").select("id, name, is_active").order("name"),
      db.from("locations").select("id, name").eq("kind", "warehouse").order("name")
    ]);
    const bad = [bal, bat, prod, loc].find((x) => x.error);
    if (bad) { stMsg("خطأ في المخزون: " + friendlyErr(bad.error.message)); return; }
    const whs = (loc.data || []).filter((x) => state.role !== "warehouse" || x.id === state.myLoc);
    const B = Object.fromEntries((bat.data || []).map((x) => [x.id, x]));
    const P = Object.fromEntries((prod.data || []).map((x) => [x.id, x.name]));
    const activeProds = (prod.data || []).filter((x) => x.is_active !== false);

    fillSel("stWh", whs, (x) => x.name);
    fillSel("rcProd", activeProds, (x) => x.name);

    const byWh = {};
    (bal.data || []).filter((r) => r.qty > 0 && B[r.batch_id]).forEach((r) => {
      const b = B[r.batch_id];
      const w = (byWh[r.location_id] = byWh[r.location_id] || {});
      (w[b.product_id] = w[b.product_id] || []).push({ b, qty: r.qty });
    });

    const box = $("stockList");
    box.textContent = "";
    if (!whs.length) {
      renderEmpty(box, state.role === "warehouse" ? "حسابك غير مرتبط بمذخر بعد." : "لا توجد مذاخر.");
      return;
    }

    whs.forEach((w) => {
      const t = el("div", null, "مخزون " + w.name);
      t.style.fontWeight = "700";
      t.style.margin = "10px 0 4px";
      box.append(t);
      const stock = byWh[w.id] || {};
      const pids = Object.keys(stock);
      if (!pids.length) { box.append(el("div", "mu", "لا توجد كميات متوفرة.")); return; }
      pids.sort((a, b) => (P[a] || "").localeCompare(P[b] || "")).forEach((pid) => {
        const items = stock[pid].sort((a, b) => new Date(a.b.expiry_date) - new Date(b.b.expiry_date));
        const valid = items.filter((i) => daysLeft(i.b.expiry_date) > 0).reduce((a, i) => a + i.qty, 0);
        const row = el("div", "row");
        row.append(el("span", null, P[pid] || "منتج غير معروف"), el("strong", "num", valid + " صالح"));
        box.append(row);
        items.forEach((i) => {
          const d = daysLeft(i.b.expiry_date);
          const x = el("div", d <= 0 ? "err" : d <= 90 ? "warn" : "mu",
            "تشغيلة " + i.b.batch_no + ": " + i.qty + " · ينتهي " + i.b.expiry_date + (d <= 0 ? " (منتهية)" : d <= 90 ? " (قريبة الانتهاء)" : "")
          );
          x.style.fontSize = "12.5px";
          x.style.paddingRight = "10px";
          box.append(x);
        });
      });
    });
  }

  $("rcBtn").onclick = async () => {
    const qty = parseInt($("rcQty").value, 10);
    const batch = $("rcBatch").value.trim();
    const exp = $("rcExp").value;
    if (!$("stWh").value || !$("rcProd").value || !batch || !exp || !(qty >= 1)) {
      stMsg("أدخل جميع بيانات الاستلام بشكل صحيح.");
      return;
    }
    if (daysLeft(exp) <= 0) {
      const ok = await confirmDialog("تاريخ الانتهاء المدخل قديم أو منتهٍ. هل تريد المتابعة؟", {
        title: "تنبيه تاريخ الانتهاء",
        confirmText: "متابعة",
        danger: true
      });
      if (!ok) return;
    }
    const btn = $("rcBtn");
    btn.disabled = true;
    const r = await db.rpc("receive_stock", {
      p_location: $("stWh").value,
      p_product: $("rcProd").value,
      p_batch_no: batch,
      p_expiry: exp,
      p_qty: qty
    });
    btn.disabled = false;
    if (r.error) { stMsg("تعذر الاستلام: " + friendlyErr(r.error.message)); return; }
    $("rcBatch").value = "";
    $("rcQty").value = "";
    stMsg("تم تسجيل الاستلام ✓", true);
    showToast("تمت إضافة البضاعة للمخزون ✓", "ok");
    await loadStock();
  };

  // ===== Rep Details (Management) =====
  const monthRange = (m) => {
    const [y, mo] = m.split("-").map(Number);
    const n = new Date(Date.UTC(y, mo, 1));
    const nm = n.getUTCFullYear() + "-" + String(n.getUTCMonth() + 1).padStart(2, "0");
    return {
      s: new Date(m + "-01T00:00:00+03:00").toISOString(),
      e: new Date(nm + "-01T00:00:00+03:00").toISOString(),
      d1: m + "-01",
      d2: nm + "-01"
    };
  };
  function makeTable(headers) {
    const wrap = el("div", "table-wrap");
    const t = el("table", "tbl");
    const tr = el("tr");
    headers.forEach((h) => tr.append(el("th", null, h)));
    t.append(tr);
    wrap.append(t);
    return { wrap, t };
  }
  function addRow(t, cells, cls) {
    const r = el("tr", cls);
    cells.forEach((c) => r.append(el("td", null, String(c))));
    t.append(r);
  }

  async function loadTeamStats() {
    const cm = todayIQ().slice(0, 7) + "-01";
    const r = await db.from("v_sales_by_rep").select("rep_id, orders, sales").eq("month", cm);
    const M = r.error ? {} : Object.fromEntries((r.data || []).map((x) => [x.rep_id, x]));
    const box = $("teamStats");
    box.textContent = "";
    const liveCount = state.team.filter(isLive).length;
    if ($("teamSummaryBadge")) $("teamSummaryBadge").textContent = liveCount + " متصل / " + state.team.length;
    if (!state.team.length) { renderEmpty(box, "لا يوجد مندوبون."); return; }

    state.team.forEach((t) => {
      const m = M[t.rep_id] || { orders: 0, sales: 0 };
      const live = isLive(t);
      const c = el("div", "oc is-clickable");
      const head = el("div", "row");
      head.append(
        el("strong", null, t.full_name),
        el("span", "st " + (live ? "s-delivered" : t.on_shift ? "s-new" : "s-cancelled"), live ? "متصل" : t.on_shift ? "منقطع" : "خارج الدوام")
      );
      c.append(head);
      const par = t.supervisor_id && state.names[t.supervisor_id] ? " · يتبع: " + state.names[t.supervisor_id] : "";
      if (t.provinces || par) c.append(el("div", "mu", (t.provinces || "") + par));
      const chips = el("div", "chips");
      ["زيارات: " + t.visits_today, "طلبيات: " + t.orders_today, "مبيعات: " + fmtMoney(m.sales)].forEach((txt) => {
        chips.append(el("span", "chip num", txt));
      });
      c.append(chips);
      c.onclick = () => openRep(t.rep_id);
      box.append(c);
    });
  }

  async function openRep(id) {
    state.repId = id;
    state.rtab = "orders";
    state.rmonth = state.month || todayIQ().slice(0, 7);
    state.repMode = true;
    applyTab();
    await loadRepDetail();
  }
  function closeRep() {
    state.repId = null;
    state.repMode = false;
    applyTab();
  }
  $("repBack").onclick = closeRep;
  $("repRefresh").onclick = () => loadRepDetail();
  $("tabUnv").onclick = () => setRepTab("unvisited");
  $("tabRep").onclick = () => setRepTab("reports");
  $("rmPrev").onclick = () => shiftRepMonth(-1);
  $("rmNext").onclick = () => shiftRepMonth(1);

  function shiftRepMonth(d) {
    const [y, m] = state.rmonth.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1 + d, 1));
    state.rmonth = t.getUTCFullYear() + "-" + String(t.getUTCMonth() + 1).padStart(2, "0");
    loadRepDetail();
  }
  function setRepTab(tab) {
    state.rtab = tab;
    $("tabUnv").classList.toggle("active", tab === "unvisited");
    $("tabRep").classList.toggle("active", tab === "reports");
    renderRepTiles();
    renderRepContent();
  }

  async function loadRepDetail() {
    const id = state.repId;
    if (!id) return;
    const t = state.team.find((x) => x.rep_id === id);
    const R = monthRange(state.rmonth);
    $("repName").textContent = t ? t.full_name : "";
    $("repStatus").textContent = t ? (t.provinces || "") + (t.supervisor_id && state.names[t.supervisor_id] ? " · يتبع: " + state.names[t.supervisor_id] : "") : "";
    $("rmLabel").textContent = monthLabel(state.rmonth);
    $("repMsg").textContent = "";
    renderSkeleton($("repContent"), 3);

    const since14 = new Date(Date.now() - 14 * 86400000).toISOString();
    const [o, v, s2, rp, rt, cu, v14] = await Promise.all([
      db.from("orders").select("id, order_no, status, created_at, warehouse_id, customers(name), order_items(qty, bonus_qty, discount_pct, line_total, products(name))").eq("rep_id", id).neq("status", "cancelled").gte("created_at", R.s).lt("created_at", R.e).order("created_at"),
      db.from("visits").select("id, check_in, check_out, outcome, notes, customers(name, kind)").eq("rep_id", id).gte("check_in", R.s).lt("check_in", R.e).order("check_in"),
      db.from("shifts").select("id, started_at, ended_at").eq("rep_id", id).gte("started_at", R.s).lt("started_at", R.e).order("started_at"),
      db.from("daily_reports").select("report_date, sales_summary, market_notes, competitor_notes").eq("rep_id", id).gte("report_date", R.d1).lt("report_date", R.d2).order("report_date"),
      db.from("rep_territories").select("territory_id").eq("rep_id", id),
      db.from("customers").select("id, name, territory_id").eq("kind", "pharmacy").eq("is_active", true),
      db.from("visits").select("customer_id").eq("rep_id", id).gte("check_in", since14)
    ]);
    const bad = [o, v, s2, rp, rt, cu, v14].find((x) => x.error);
    if (bad) {
      $("repContent").textContent = "";
      $("repMsg").textContent = "خطأ: " + friendlyErr(bad.error.message);
      return;
    }
    const terr = new Set((rt.data || []).map((x) => x.territory_id));
    const seen = new Set((v14.data || []).map((x) => x.customer_id));
    state.rd = {
      orders: o.data || [],
      visits: v.data || [],
      shifts: s2.data || [],
      reports: rp.data || [],
      unvisited: (cu.data || []).filter((c) => terr.has(c.territory_id) && !seen.has(c.id))
    };
    renderRepTiles();
    renderRepContent();
  }

  function renderRepTiles() {
    const d = state.rd;
    const box = $("repTiles");
    box.textContent = "";
    if (!d) return;
    const sales = d.orders.reduce((a, o) => a + (o.order_items || []).reduce((x, i) => x + Number(i.line_total || 0), 0), 0);
    const t = state.team.find((x) => x.rep_id === state.repId);
    const status = t ? (isLive(t) ? "متصل الآن" : t.on_shift ? "منقطع" : "خارج الدوام") : "—";
    [["orders", d.orders.length, "طلبيات"], ["orders", fmtMoney(sales), "المبيعات"], ["visits", d.visits.length, "زيارات"], ["attendance", status, "الحالة"]].forEach(([tab, val, label]) => {
      const tile = el("div", "tile" + (state.rtab === tab ? " sel" : ""));
      tile.append(el("b", null, String(val)), el("span", null, label));
      tile.onclick = () => setRepTab(tab);
      box.append(tile);
    });
  }

  function renderRepContent() {
    const d = state.rd;
    const box = $("repContent");
    box.textContent = "";
    if (!d) return;

    if (state.rtab === "orders") {
      box.append(el("h3", null, "ملخص الطلبيات"));
      if (!d.orders.length) { renderEmpty(box, "لا توجد طلبيات في هذا الشهر."); return; }
      const by = {};
      d.orders.forEach((o) => {
        const n = o.customers ? o.customers.name : "—";
        (by[n] = by[n] || []).push(o);
      });
      const { wrap, t } = makeTable(["الصيدلية", "التاريخ", "المنتج", "الكمية", "المذخر", "المبلغ"]);
      let gq = 0, gb = 0, gs = 0;
      Object.keys(by).sort((a, b) => a.localeCompare(b)).forEach((name) => {
        let q = 0, bn = 0, sm = 0, first = true;
        by[name].forEach((o) => (o.order_items || []).forEach((i) => {
          q += i.qty;
          bn += i.bonus_qty;
          sm += Number(i.line_total || 0);
          addRow(t, [first ? name : "", dOnly(o.created_at), i.products ? i.products.name : "", i.qty + (i.bonus_qty ? " + " + i.bonus_qty : ""), state.whNames[o.warehouse_id] || "—", fmtMoney(i.line_total)]);
          first = false;
        }));
        addRow(t, ["مجموع " + name, "", "", q + (bn ? " + " + bn : ""), "", fmtMoney(sm)], "sub");
        gq += q; gb += bn; gs += sm;
      });
      addRow(t, ["المجموع الكلي", "", "", gq + (gb ? " + " + gb : ""), "", fmtMoney(gs)], "tot");
      box.append(wrap);
    } else if (state.rtab === "visits") {
      box.append(el("h3", null, "الزيارات"));
      if (!d.visits.length) { renderEmpty(box, "لا توجد زيارات."); return; }
      const { wrap, t } = makeTable(["التاريخ", "العميل", "المدة", "النتيجة", "ملاحظات"]);
      d.visits.forEach((x) => addRow(t, [
        dOnly(x.check_in) + " " + fmtTime(x.check_in),
        x.customers ? x.customers.name : "",
        x.check_out ? minsBetween(x.check_in, x.check_out) + " د" : "مفتوحة",
        x.outcome || "",
        x.notes || ""
      ]));
      box.append(wrap);
    } else if (state.rtab === "attendance") {
      box.append(el("h3", null, "سجل الدوام"));
      if (!d.shifts.length) { renderEmpty(box, "لا يوجد سجل دوام."); return; }
      const { wrap, t } = makeTable(["التاريخ", "بدأ", "انتهى", "المدة"]);
      let total = 0;
      d.shifts.forEach((x) => {
        const m = minsBetween(x.started_at, x.ended_at || new Date().toISOString());
        total += m;
        addRow(t, [dOnly(x.started_at), fmtTime(x.started_at), x.ended_at ? fmtTime(x.ended_at) : "مفتوح", hmFmt(m) + " س"]);
      });
      addRow(t, ["المجموع", "", "", hmFmt(total) + " س"], "tot");
      box.append(wrap);
    } else if (state.rtab === "unvisited") {
      box.append(el("h3", null, "صيدليات غير مزارة (آخر 14 يوماً)"));
      if (!d.unvisited.length) { renderEmpty(box, "تمت زيارة جميع الصيدليات."); return; }
      d.unvisited.forEach((c) => box.append(el("div", "row", c.name)));
    } else if (state.rtab === "reports") {
      box.append(el("h3", null, "التقارير اليومية"));
      if (!d.reports.length) { renderEmpty(box, "لا توجد تقارير في هذا الشهر."); return; }
      d.reports.forEach((x) => {
        const c = el("div", "oc");
        c.append(el("strong", null, x.report_date));
        [["المبيعات", x.sales_summary], ["السوق", x.market_notes], ["المنافسون", x.competitor_notes]].forEach(([k, v]) => {
          c.append(el("div", "oi", k + ": " + (v || "—")));
        });
        box.append(c);
      });
    }
  }

  // ===== Org Tree =====
  const orgMsg = (t, ok) => {
    $("orgMsg").className = ok ? "on" : "err";
    $("orgMsg").textContent = t || "";
  };
  async function loadOrgTree() {
    const r = await db.from("profiles").select("id, full_name, role, supervisor_id, is_active").in("role", ["admin", "supervisor", "team_leader", "rep"]);
    const box = $("orgTree");
    if (r.error) { box.textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    const all = (r.data || []).filter((x) => x.is_active);
    const byId = Object.fromEntries(all.map((x) => [x.id, x]));
    const P = all.filter((x) => x.role !== "admin");
    const ids = new Set(P.map((x) => x.id));
    const kids = {};
    P.forEach((x) => {
      const k = ids.has(x.supervisor_id) ? x.supervisor_id : "root";
      (kids[k] = kids[k] || []).push(x);
    });
    const reps = (id) => (kids[id] || []).reduce((a, c) => a + (c.role === "rep" ? 1 : reps(c.id)), 0);
    const below = (id) => {
      const out = new Set();
      const go = (i) => (kids[i] || []).forEach((c) => { out.add(c.id); go(c.id); });
      go(id);
      return out;
    };
    const canEdit = state.role === "admin";
    box.textContent = "";

    const walk = (id, depth) => (kids[id] || [])
      .sort((a, b) => ((ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9)) || (a.full_name || "").localeCompare(b.full_name || ""))
      .forEach((x) => {
        const row = el("div", "row");
        row.style.paddingRight = (depth * 16) + "px";
        row.style.flexWrap = "wrap";
        row.append(
          el("span", null, (depth ? "└ " : "") + x.full_name),
          el("span", "mu", (ROLES[x.role] || x.role) + (x.role !== "rep" ? " · " + reps(x.id) + " مندوب" : ""))
        );
        if (canEdit && PARENT_ROLES[x.role]) {
          const banned = below(x.id);
          const opts = all.filter((c) => PARENT_ROLES[x.role].includes(c.role) && c.id !== x.id && !banned.has(c.id));
          const line = el("div");
          line.style.cssText = "display:flex;gap:8px;flex-basis:100%;margin-top:6px";
          const sel = asel([["", "— بدون مسؤول —"]].concat(opts.map((c) => [c.id, c.full_name + " (" + (ROLES[c.role] || c.role) + ")"])), x.supervisor_id && byId[x.supervisor_id] ? x.supervisor_id : "");
          sel.style.cssText = "margin:0;flex:1";
          const btn = actionBtn("حفظ", "sm", async () => {
            btn.disabled = true;
            orgMsg("");
            const u = await db.from("profiles").update({ supervisor_id: sel.value || null }).eq("id", x.id).select("id");
            btn.disabled = false;
            if (u.error) {
              const m = u.error.message || "";
              orgMsg(m.includes("must be a supervisor of the same office") ? "قاعدة البيانات تعمل بالقواعد القديمة." : m.includes("invalid reporting line") ? "هذا التعيين غير مسموح." : "تعذر الحفظ: " + friendlyErr(m));
              return;
            }
            if (!u.data || !u.data.length) { orgMsg("لم يُحفظ التغيير (لا تملك الصلاحية)."); return; }
            orgMsg("تم تحديث مسؤول " + x.full_name + " ✓", true);
            showToast("تم تحديث الهيكل الإداري ✓", "ok");
            await loadOrgTree();
            await loadTeam();
          });
          line.append(sel, btn);
          row.append(line);
        }
        box.append(row);
        walk(x.id, depth + 1);
      });

    walk("root", 0);
    if (!box.children.length) renderEmpty(box, "لا يوجد هيكل إداري بعد.");
  }

  // ===== Admin Data Management =====
  const aMsg = (t, ok) => {
    $("adminMsg").className = ok ? "on" : "err";
    $("adminMsg").textContent = t || "";
  };
  const aProv = (id) => {
    const p = (AD.d.provinces || []).find((x) => x.id === id);
    return p ? p.name : "";
  };
  const aTerr = (id) => {
    const t = (AD.d.territories || []).find((x) => x.id === id);
    return t ? (aProv(t.province_id) ? aProv(t.province_id) + " – " : "") + t.name : "—";
  };

  async function aWrite(promise, okMsg) {
    const r = await promise;
    if (r.error) {
      aMsg("تعذر الحفظ: " + friendlyErr(r.error.message), false);
      return false;
    }
    aMsg(okMsg, true);
    showToast(okMsg, "ok");
    AD.edit = null;
    await loadAdminData();
    return true;
  }

  async function loadAdminData() {
    if (!AD.orgId) {
      if (state.orgId) AD.orgId = state.orgId;
      else {
        const p = await db.from("profiles").select("org_id").eq("id", state.user.id).single();
        if (p.error) { aMsg("خطأ: " + friendlyErr(p.error.message), false); return; }
        AD.orgId = p.data.org_id;
      }
    }
    const r = await Promise.all([
      db.from("products").select("id, code, name, form, unit_price, is_active").order("name"),
      db.from("customers").select("id, kind, name, phone, address, territory_id, lat, lng, is_active").order("name").limit(1000),
      db.from("territories").select("id, name, province_id").order("name"),
      db.from("provinces").select("id, name").order("id"),
      db.from("locations").select("id, name, province_id").eq("kind", "warehouse").order("name"),
      db.from("profiles").select("id, full_name, role, location_id, is_active").in("role", ["rep", "warehouse"]).order("full_name"),
      db.from("rep_territories").select("rep_id, territory_id")
    ]);
    const bad = r.find((x) => x.error);
    if (bad) { aMsg("خطأ في التحميل: " + friendlyErr(bad.error.message), false); return; }
    AD.d = {
      products: r[0].data || [],
      customers: r[1].data || [],
      territories: r[2].data || [],
      provinces: r[3].data || [],
      warehouses: r[4].data || [],
      people: r[5].data || [],
      links: r[6].data || []
    };
    renderAdmin();
  }

  $("adminTabs").onclick = (e) => {
    const btn = e.target.closest("button[data-sec]");
    if (!btn) return;
    AD.sec = btn.dataset.sec;
    AD.edit = null;
    aMsg("");
    $("adminTabs").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    renderAdmin();
  };

  function renderAdmin() {
    const pane = $("adminPane");
    pane.textContent = "";
    if (!["admin", "office"].includes(state.role)) {
      renderEmpty(pane, "هذه الشاشة للإدارة فقط.");
      return;
    }
    if (AD.sec === "products") renderAdminProducts(pane);
    else if (AD.sec === "customers") renderAdminCustomers(pane);
    else if (AD.sec === "areas") renderAdminAreas(pane);
    else if (AD.sec === "whs") renderAdminWhs(pane);
    else if (AD.sec === "targets") renderAdminTargets(pane);
    else if (AD.sec === "library") renderAdminLibrary(pane);
  }

  function renderAdminProducts(pane) {
    const isAdmin = state.role === "admin";
    if (isAdmin) {
      const code = ainp("رمز المنتج");
      const name = ainp("اسم المنتج");
      const fm = ainp("الشكل الصيدلاني");
      const price = ainp("السعر", "number");
      const add = actionBtn("+ إضافة منتج", "sm", async () => {
        if (!code.value.trim() || !name.value.trim() || price.value === "" || Number(price.value) < 0) {
          aMsg("اكتب الرمز والاسم والسعر.", false);
          return;
        }
        add.disabled = true;
        const ok = await aWrite(
          db.from("products").insert({ org_id: AD.orgId, code: code.value.trim(), name: name.value.trim(), form: fm.value.trim() || null, unit_price: Number(price.value) }).select("id"),
          "تمت إضافة المنتج ✓"
        );
        add.disabled = false;
        if (ok) [code, name, fm, price].forEach((i) => { i.value = ""; });
      });
      pane.append(el("div", "section-sub", "إضافة منتج جديد"), code, name, fm, price, add, el("hr", "divider"));
    }
    const list = el("div");
    pane.append(list);
    if (!(AD.d.products || []).length) { renderEmpty(list, "لا توجد منتجات."); return; }

    AD.d.products.forEach((p) => {
      const c = el("div", "oc" + (p.is_active ? "" : " task-done"));
      const h = el("div", "row");
      h.append(el("strong", null, p.name), el("span", "tag", p.code));
      c.append(h);
      c.append(el("div", "mu num", (p.form ? p.form + " · " : "") + fmtMoney(p.unit_price) + (p.is_active ? "" : " · موقوف")));
      if (isAdmin) {
        if (AD.edit === "p:" + p.id) {
          const n = ainp("الاسم", null, p.name);
          const f = ainp("الشكل", null, p.form || "");
          const pr = ainp("السعر", "number", p.unit_price);
          const actions = el("div", "oc-actions");
          actions.append(
            actionBtn("حفظ", "sm", () => {
              if (!n.value.trim() || pr.value === "" || Number(pr.value) < 0) { aMsg("الاسم والسعر مطلوبان.", false); return; }
              aWrite(db.from("products").update({ name: n.value.trim(), form: f.value.trim() || null, unit_price: Number(pr.value) }).eq("id", p.id).select("id"), "تم تعديل المنتج ✓");
            }),
            actionBtn("إلغاء", "sm ghost", () => { AD.edit = null; renderAdmin(); })
          );
          c.append(n, f, pr, actions);
        } else {
          const actions = el("div", "oc-actions");
          actions.append(
            actionBtn("تعديل", "sm ghost", () => { AD.edit = "p:" + p.id; renderAdmin(); }),
            actionBtn(p.is_active ? "إيقاف" : "تفعيل", "sm ghost", () => aWrite(db.from("products").update({ is_active: !p.is_active }).eq("id", p.id).select("id"), p.is_active ? "تم الإيقاف." : "تم التفعيل ✓"))
          );
          c.append(actions);
        }
      }
      list.append(c);
    });
  }

  function renderAdminCustomers(pane) {
    const canC = state.role === "admin" || state.role === "office";
    const tools = el("div");
    const q = ainp("بحث بالاسم…", "search");
    q.value = AD.q;
    const kf = asel([["all", "كل الأنواع"], ["doctor", "أطباء"], ["pharmacy", "صيدليات"], ["clinic", "عيادات"], ["hospital", "مستشفيات"]], AD.kind);
    const list = el("div");

    function renderList() {
      list.textContent = "";
      const allCusts = AD.d.customers || [];
      if (allCusts.length >= 1000) {
        list.append(el("div", "mu warn", "تنبيه: تم عرض أول 1000 عميل من قاعدة البيانات فقط."));
      }
      const query = AD.q.trim().toLowerCase();
      const items = allCusts.filter((c) => (AD.kind === "all" || c.kind === AD.kind) && (!query || (c.name || "").toLowerCase().includes(query)));
      list.append(el("div", "mu", items.length + " عميل"));
      if (!items.length) { renderEmpty(list, "لا يوجد عملاء مطابقون."); return; }

      items.slice(0, 60).forEach((c) => {
        const card = el("div", "oc" + (c.is_active ? "" : " task-done"));
        const h = el("div", "row");
        h.append(el("strong", null, c.name), el("span", "tag", KINDS[c.kind] || c.kind));
        card.append(h);
        card.append(el("div", "mu", aTerr(c.territory_id) + (c.phone ? " · " + c.phone : "") + (c.lat != null ? " · 📍" : " · بلا موقع") + (c.is_active ? "" : " · موقوف")));
        if (canC) {
          if (AD.edit === "c:" + c.id) {
            const ek = asel([["pharmacy", "صيدلية"], ["doctor", "طبيب"], ["clinic", "عيادة"], ["hospital", "مستشفى"]], c.kind);
            const en = ainp("اسم العميل", null, c.name);
            const ep = ainp("الهاتف", null, c.phone || "");
            const ea = ainp("العنوان", null, c.address || "");
            const et = asel([["", "— المنطقة —"]].concat((AD.d.territories || []).map((t) => [t.id, aTerr(t.id)])), c.territory_id || "");
            const ela = ainp("خط العرض", "number", c.lat != null ? c.lat : "");
            const elo = ainp("خط الطول", "number", c.lng != null ? c.lng : "");
            ela.step = elo.step = "any";
            const coordRow = el("div", "r2");
            coordRow.append(ela, elo);
            const actions = el("div", "oc-actions");
            actions.append(
              actionBtn("حفظ", "sm", async () => {
                if (!en.value.trim() || !et.value) { aMsg("الاسم والمنطقة مطلوبان.", false); return; }
                const la = ela.value === "" ? null : Number(ela.value);
                const lo = elo.value === "" ? null : Number(elo.value);
                if ((la === null) !== (lo === null)) { aMsg("أدخل خطي العرض والطول معاً.", false); return; }
                const ok = await aWrite(
                  db.from("customers").update({
                    kind: ek.value,
                    name: en.value.trim(),
                    phone: ep.value.trim() || null,
                    address: ea.value.trim() || null,
                    territory_id: et.value,
                    lat: la,
                    lng: lo
                  }).eq("id", c.id).select("id"),
                  "تم تعديل بيانات العميل ✓"
                );
                if (ok) loadCustomers();
              }),
              actionBtn("إلغاء", "sm ghost", () => { AD.edit = null; renderList(); })
            );
            card.append(ek, en, ep, ea, et, coordRow, actions);
          } else {
            const actions = el("div", "oc-actions");
            actions.append(
              actionBtn("تعديل", "sm ghost", () => { AD.edit = "c:" + c.id; renderList(); }),
              actionBtn(c.is_active ? "إيقاف" : "تفعيل", "sm ghost", () =>
                aWrite(
                  db.from("customers").update({ is_active: !c.is_active }).eq("id", c.id).select("id"),
                  c.is_active ? "تم إيقاف العميل." : "تم تفعيل العميل ✓"
                ).then((ok) => { if (ok) loadCustomers(); })
              )
            );
            card.append(actions);
          }
        }
        list.append(card);
      });
      if (items.length > 60) list.append(el("div", "mu", "يُعرض أول 60 فقط. استخدم البحث للتضييق."));
    }

    // تحديث قائمة العملاء فقط حتى يبقى حقل البحث مركّزاً ولا تضيع مدخلات النموذج
    q.oninput = () => { AD.q = q.value; renderList(); };
    kf.onchange = () => { AD.kind = kf.value; renderList(); };
    tools.append(q, kf);
    pane.append(tools);

    if (canC) {
      const kind = asel([["pharmacy", "صيدلية"], ["doctor", "طبيب"], ["clinic", "عيادة"], ["hospital", "مستشفى"]]);
      const name = ainp("اسم العميل");
      const phone = ainp("الهاتف (اختياري)");
      const addr = ainp("العنوان (اختياري)");
      const terr = asel([["", "— المنطقة —"]].concat((AD.d.territories || []).map((t) => [t.id, aTerr(t.id)])));
      const lat = ainp("خط العرض", "number");
      const lng = ainp("خط الطول", "number");
      lat.step = lng.step = "any";
      const coordRow = el("div", "r2");
      coordRow.append(lat, lng);
      const add = actionBtn("+ إضافة عميل", "sm", async () => {
        if (!name.value.trim() || !terr.value) { aMsg("اكتب الاسم واختر المنطقة.", false); return; }
        const la = lat.value === "" ? null : Number(lat.value);
        const lo = lng.value === "" ? null : Number(lng.value);
        if ((la === null) !== (lo === null)) { aMsg("أدخل خطي العرض والطول معاً.", false); return; }
        add.disabled = true;
        const ok = await aWrite(
          db.from("customers").insert({ org_id: AD.orgId, kind: kind.value, name: name.value.trim(), phone: phone.value.trim() || null, address: addr.value.trim() || null, territory_id: terr.value, lat: la, lng: lo }).select("id"),
          "تمت إضافة العميل ✓"
        );
        add.disabled = false;
        if (ok) {
          [name, phone, addr, lat, lng].forEach((i) => { i.value = ""; });
          loadCustomers();
        }
      });
      pane.append(el("div", "section-sub", "إضافة عميل جديد"), kind, name, phone, addr, terr, coordRow, add, el("hr", "divider"));
    }

    pane.append(list);
    renderList();
  }

  function renderAdminAreas(pane) {
    const isAdmin = state.role === "admin";
    if (isAdmin) {
      const prov = asel((AD.d.provinces || []).map((p) => [p.id, p.name]));
      const tname = ainp("اسم المنطقة");
      const addBtn = actionBtn("+ إضافة منطقة", "sm", async () => {
        if (!tname.value.trim() || !prov.value) { aMsg("اختر المحافظة واكتب اسم المنطقة.", false); return; }
        addBtn.disabled = true;
        const ok = await aWrite(db.from("territories").insert({ org_id: AD.orgId, province_id: Number(prov.value), name: tname.value.trim() }).select("id"), "تمت إضافة المنطقة ✓");
        addBtn.disabled = false;
        if (ok) tname.value = "";
      });
      pane.append(el("div", "section-sub", "إضافة منطقة جديدة"), prov, tname, addBtn, el("hr", "divider"));
    }
    const list = el("div");
    list.append(el("h3", null, "المناطق"));
    if (!(AD.d.territories || []).length) renderEmpty(list, "لا توجد مناطق بعد.");
    (AD.d.territories || []).forEach((t) => {
      const reps = (AD.d.links || [])
        .filter((l) => l.territory_id === t.id)
        .map((l) => {
          const p = (AD.d.people || []).find((x) => x.id === l.rep_id);
          return p ? p.full_name : "—";
        });
      const row = el("div", "row");
      row.append(el("span", null, aTerr(t.id)), el("span", "mu", reps.length ? reps.join("، ") : "بلا مندوب"));
      list.append(row);
    });
    pane.append(list, el("hr", "divider"));

    const links = el("div");
    links.append(el("h3", null, "ربط المندوبين بالمناطق"));
    (AD.d.people || []).filter((p) => p.role === "rep" && p.is_active).forEach((p) => {
      const c = el("div", "oc");
      c.append(el("strong", null, p.full_name));
      const mine = (AD.d.links || []).filter((l) => l.rep_id === p.id);
      const chips = el("div", "chips");
      if (!mine.length) chips.append(el("span", "mu", "غير مرتبط بأي منطقة"));
      mine.forEach((l) => {
        const b = actionBtn(aTerr(l.territory_id) + "  ✕", "pill-btn", async () => {
          const ok = await confirmDialog("فصل " + p.full_name + " عن هذه المنطقة؟", { title: "فصل منطقة", confirmText: "فصل", danger: true });
          if (ok) aWrite(db.from("rep_territories").delete().eq("rep_id", p.id).eq("territory_id", l.territory_id).select("rep_id"), "تم الفصل ✓");
        });
        chips.append(b);
      });
      c.append(chips);
      const free = (AD.d.territories || []).filter((t) => !mine.some((l) => l.territory_id === t.id));
      if (free.length) {
        const s = asel(free.map((t) => [t.id, aTerr(t.id)]));
        s.style.marginTop = "8px";
        c.append(s, actionBtn("ربط بالمنطقة", "sm ghost", () => aWrite(db.from("rep_territories").insert({ org_id: AD.orgId, rep_id: p.id, territory_id: s.value }).select("rep_id"), "تم الربط ✓")));
      }
      links.append(c);
    });
    pane.append(links);
  }

  function renderAdminWhs(pane) {
    const isAdmin = state.role === "admin";
    if (isAdmin) {
      const name = ainp("اسم المذخر");
      const prov = asel([["", "— المحافظة (اختياري) —"]].concat((AD.d.provinces || []).map((p) => [p.id, p.name])));
      const addBtn = actionBtn("+ إضافة مذخر", "sm", async () => {
        if (!name.value.trim()) { aMsg("اكتب اسم المذخر.", false); return; }
        addBtn.disabled = true;
        const ok = await aWrite(db.from("locations").insert({ org_id: AD.orgId, kind: "warehouse", name: name.value.trim(), province_id: prov.value ? Number(prov.value) : null }).select("id"), "تمت إضافة المذخر ✓");
        addBtn.disabled = false;
        if (ok) { name.value = ""; loadWhNames(); }
      });
      pane.append(el("div", "section-sub", "إضافة مذخر جديد"), name, prov, addBtn, el("hr", "divider"));
    }
    const list = el("div");
    list.append(el("h3", null, "المذاخر"));
    (AD.d.warehouses || []).forEach((w) => {
      const n = (AD.d.people || []).filter((p) => p.role === "warehouse" && p.location_id === w.id);
      const row = el("div", "row");
      row.append(el("span", null, w.name + (w.province_id ? " – " + aProv(w.province_id) : "")), el("span", "mu", n.length + " موظف"));
      list.append(row);
    });
    if (!(AD.d.warehouses || []).length) renderEmpty(list, "لا توجد مذاخر.");
    pane.append(list, el("hr", "divider"));

    const staff = el("div");
    staff.append(el("h3", null, "ربط موظفي المذاخر"));
    (AD.d.people || []).filter((p) => p.role === "warehouse" && p.is_active).forEach((p) => {
      const c = el("div", "oc");
      c.append(el("strong", null, p.full_name));
      if (isAdmin) {
        const s = asel([["", "— بلا مذخر —"]].concat((AD.d.warehouses || []).map((w) => [w.id, w.name])), p.location_id || "");
        s.style.marginTop = "6px";
        c.append(s, actionBtn("حفظ", "sm", () => aWrite(db.from("profiles").update({ location_id: s.value || null }).eq("id", p.id).select("id"), "تم الربط ✓")));
      } else {
        const w = (AD.d.warehouses || []).find((x) => x.id === p.location_id);
        c.append(el("div", "mu", w ? "مذخر: " + w.name : "غير مرتبط"));
      }
      staff.append(c);
    });
    pane.append(staff);
  }

  function renderAdminTargets(pane) {
    const reps = (AD.d.people || []).filter((p) => p.role === "rep" && p.is_active);
    if (!reps.length) { renderEmpty(pane, "لا يوجد مندوبون نشطون."); return; }
    const repSel = asel(reps.map((r) => [r.id, r.full_name]));
    const monthInput = el("input");
    monthInput.type = "month";
    monthInput.value = todayIQ().slice(0, 7);
    const amtInput = ainp("المبلغ بالدينار", "number");
    const msg = el("div", "err");
    const listBox = el("div");
    listBox.style.marginTop = "12px";

    async function refreshList() {
      listBox.textContent = "";
      listBox.append(el("h3", null, "الأهداف الحالية"));
      const rs = await db.from("sales_targets").select("rep_id, month, target_amount").order("month", { ascending: false }).limit(50);
      if (rs.error) { listBox.append(el("div", "err", "خطأ: " + friendlyErr(rs.error.message))); return; }
      if (!(rs.data || []).length) { renderEmpty(listBox, "لا توجد أهداف مسجلة بعد."); return; }
      rs.data.forEach((t) => {
        const rr = (AD.d.people || []).find((x) => x.id === t.rep_id);
        if (!rr) return;
        const row = el("div", "row");
        row.append(el("span", null, rr.full_name), el("span", "mu num", t.month.slice(0, 7) + " → " + fmtMoney(t.target_amount)));
        listBox.append(row);
      });
    }

    const saveBtn = actionBtn("حفظ الهدف", "sm", async () => {
      if (!amtInput.value || Number(amtInput.value) < 0) {
        msg.className = "err";
        msg.textContent = "أدخل مبلغ الهدف بشكل صحيح.";
        return;
      }
      saveBtn.disabled = true;
      msg.className = "mu";
      msg.textContent = "جارٍ الحفظ…";
      const r = await db.rpc("set_rep_target", { p_rep: repSel.value, p_month: monthInput.value + "-01", p_amount: Number(amtInput.value) });
      saveBtn.disabled = false;
      if (r.error) {
        msg.className = "err";
        msg.textContent = "خطأ: " + friendlyErr(r.error.message);
        return;
      }
      msg.className = "on";
      msg.textContent = "تم حفظ الهدف ✓";
      showToast("تم حفظ الهدف الشهري ✓", "ok");
      amtInput.value = "";
      await refreshList();
    });

    pane.append(el("div", "section-sub", "تحديد هدف شهري لمندوب"), repSel, monthInput, amtInput, saveBtn, msg, listBox);
    refreshList();
  }

  // ===== Scientific Library =====
  async function loadLibraryProducts() {
    const box = $("libList");
    if (!box) return;
    renderSkeleton(box, 2);
    const r = await db
      .from("product_documents")
      .select("id, title, description, file_path, product_id, uploaded_at, products(name)")
      .eq("is_active", true)
      .order("uploaded_at", { ascending: false });
    if (r.error) { box.textContent = "خطأ: " + friendlyErr(r.error.message); return; }
    box.textContent = "";
    if (!r.data || !r.data.length) { renderEmpty(box, "لا توجد نشرات علمية بعد."); return; }

    const byProd = {};
    r.data.forEach((d) => {
      const pname = d.products ? d.products.name : "عام";
      (byProd[pname] = byProd[pname] || []).push(d);
    });
    Object.keys(byProd).sort().forEach((pname) => {
      const h = el("h3", null, pname);
      h.style.marginTop = "12px";
      box.append(h);
      byProd[pname].forEach((d) => {
        const c = el("div", "oc");
        c.append(el("strong", null, d.title));
        if (d.description) c.append(el("div", "mu", d.description));
        const actions = el("div", "oc-actions");
        const btn = actionBtn("📄 فتح النشرة PDF", "sm", async () => {
          btn.disabled = true;
          const { data, error } = await db.storage.from("product-docs").createSignedUrl(d.file_path, 3600);
          btn.disabled = false;
          if (error || !data) {
            showToast("تعذر فتح الملف: " + friendlyErr(error && error.message), "err");
            return;
          }
          openExternal(data.signedUrl);
        });
        actions.append(btn);
        c.append(actions);
        box.append(c);
      });
    });
  }

  async function renderAdminLibrary(pane) {
    pane.textContent = "";
    if (!["admin", "office"].includes(state.role)) { renderEmpty(pane, "هذه الشاشة للإدارة فقط."); return; }
    const orgId = state.orgId || AD.orgId;
    const r = await db.from("products").select("id, name").eq("is_active", true).order("name");
    const prodMap = {};
    (r.data || []).forEach((p) => { prodMap[p.id] = p.name; });
    const prodSel = asel((r.data || []).map((p) => [p.id, p.name]));
    const titleInp = ainp("عنوان النشرة (مثلاً: آلية عمل Lodiva Plus)");
    const descInp = ainp("وصف قصير (اختياري)");
    const fileInp = el("input");
    fileInp.type = "file";
    fileInp.accept = "application/pdf";
    const uploadMsg = el("div", "err");

    const uploadBtn = actionBtn("📤 رفع النشرة", "sm", async () => {
      if (!orgId) { uploadMsg.textContent = "تعذر تحديد المؤسسة."; return; }
      if (!prodSel.value) { uploadMsg.textContent = "اختر منتجاً."; return; }
      if (!titleInp.value.trim()) { uploadMsg.textContent = "اكتب عنواناً للنشرة."; return; }
      if (!fileInp.files || !fileInp.files.length) { uploadMsg.textContent = "اختر ملف PDF."; return; }
      const file = fileInp.files[0];
      if (!file.name.toLowerCase().endsWith(".pdf")) { uploadMsg.textContent = "الملف يجب أن يكون بصيغة PDF."; return; }
      if (file.size > 10 * 1024 * 1024) { uploadMsg.textContent = "حجم الملف أكبر من 10MB."; return; }

      uploadBtn.disabled = true;
      uploadMsg.className = "mu";
      uploadMsg.textContent = "جارٍ الرفع…";
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const fileName = `${orgId}/${prodSel.value}/${Date.now()}-${safeName}`;
      const up = await db.storage.from("product-docs").upload(fileName, file);
      if (up.error) {
        uploadMsg.className = "err";
        uploadMsg.textContent = "خطأ في الرفع: " + friendlyErr(up.error.message);
        uploadBtn.disabled = false;
        return;
      }
      const ins = await db.from("product_documents").insert({
        org_id: orgId,
        product_id: prodSel.value,
        title: titleInp.value.trim(),
        description: descInp.value.trim() || null,
        file_path: fileName,
        file_size: file.size,
        uploaded_by: state.user.id
      }).select("id");
      uploadBtn.disabled = false;
      if (ins.error) {
        await db.storage.from("product-docs").remove([fileName]);
        uploadMsg.className = "err";
        uploadMsg.textContent = "خطأ في الحفظ: " + friendlyErr(ins.error.message);
        return;
      }
      showToast("تم رفع النشرة العلمية ✓", "ok");
      renderAdminLibrary(pane);
    });

    pane.append(el("div", "section-sub", "رفع نشرة جديدة"), prodSel, titleInp, descInp, fileInp, uploadBtn, uploadMsg, el("hr", "divider"));
    const listBox = el("div");
    listBox.append(el("h3", null, "النشرات المرفوعة"));
    pane.append(listBox);

    const docsRes = await db.from("product_documents").select("id, title, description, file_path, product_id, uploaded_at").eq("is_active", true).order("uploaded_at", { ascending: false });
    if (docsRes.error) { listBox.append(el("div", "err", "خطأ: " + friendlyErr(docsRes.error.message))); return; }
    if (!(docsRes.data || []).length) { renderEmpty(listBox, "لا توجد نشرات بعد."); return; }

    docsRes.data.forEach((d) => {
      const c = el("div", "oc");
      const h = el("div", "row");
      h.append(el("strong", null, d.title), el("span", "tag", prodMap[d.product_id] || "—"));
      c.append(h);
      if (d.description) c.append(el("div", "mu", d.description));
      const actions = el("div", "oc-actions");
      actions.append(actionBtn("📄 فتح", "sm ghost", async () => {
        const { data, error } = await db.storage.from("product-docs").createSignedUrl(d.file_path, 3600);
        if (error || !data) { showToast("تعذر فتح الملف: " + friendlyErr(error && error.message), "err"); return; }
        openExternal(data.signedUrl);
      }));
      actions.append(actionBtn("🗑 حذف", "sm soft-danger", async () => {
        const ok = await confirmDialog("هل تريد حذف نشرة \"" + d.title + "\" نهائياً؟", { title: "حذف النشرة", confirmText: "حذف", danger: true });
        if (!ok) return;
        const dbDel = await db.from("product_documents").delete().eq("id", d.id);
        if (dbDel.error) { showToast("تعذر حذف السجل: " + friendlyErr(dbDel.error.message), "err"); return; }
        const stDel = await db.storage.from("product-docs").remove([d.file_path]);
        if (stDel.error) showToast("تم حذف السجل لكن تعذر حذف الملف من التخزين.", "warn");
        else showToast("تم حذف النشرة.", "ok");
        renderAdminLibrary(pane);
      }));
      c.append(actions);
      listBox.append(c);
    });
  }

  // ===== Navigation & SVG Icons (safe DOM creation, zero innerHTML) =====
  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICON_SHAPES = {
    home: [["path", { d: "M3 11l9-8 9 8" }], ["path", { d: "M5 10v10h14V10" }]],
    bell: [["path", { d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" }], ["path", { d: "M10 21a2 2 0 0 0 4 0" }]],
    clipboard: [["rect", { x: "6", y: "4", width: "12", height: "17", rx: "2" }], ["path", { d: "M9 4h6v3H9z" }], ["path", { d: "M9 12h6M9 16h6" }]],
    box: [["path", { d: "M3 7l9-4 9 4-9 4-9-4z" }], ["path", { d: "M3 7v10l9 4 9-4V7" }], ["path", { d: "M12 11v10" }]],
    pin: [["path", { d: "M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" }], ["circle", { cx: "12", cy: "9", r: "2.5" }]],
    users: [["circle", { cx: "9", cy: "8", r: "3" }], ["path", { d: "M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" }], ["circle", { cx: "17", cy: "9", r: "2.5" }], ["path", { d: "M16 14.2c3 .3 5 2.5 5 5.8" }]],
    user: [["circle", { cx: "12", cy: "8", r: "4" }], ["path", { d: "M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" }]],
    menu: [["path", { d: "M4 7h16M4 12h16M4 17h16" }]],
    target: [["circle", { cx: "12", cy: "12", r: "10" }], ["circle", { cx: "12", cy: "12", r: "6" }], ["circle", { cx: "12", cy: "12", r: "2" }]],
    book: [["path", { d: "M4 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V4z" }], ["path", { d: "M8 8h8M8 12h8" }]]
  };

  function makeIcon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "22");
    svg.setAttribute("height", "22");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    (ICON_SHAPES[name] || []).forEach(([tag, attrs]) => {
      const node = document.createElementNS(SVG_NS, tag);
      Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
      svg.append(node);
    });
    return svg;
  }

  function tabsFor(R) {
    const alerts = { id: "alerts", label: "التنبيهات", icon: "bell", boxes: ["alertBox"] };
    const tasks = { id: "tasks", label: "المهام", icon: "clipboard", boxes: ["taskBox"] };
    const port = { id: "port", label: "الخطة", icon: "target", boxes: ["portfolioBox"] };
    if (R === "rep") return [
      { id: "home", label: "الرئيسية", icon: "home", boxes: ["heroCard", "repBox", "custBox"] },
      port,
      tasks,
      { id: "library", label: "المكتبة", icon: "book", boxes: ["libraryBox"] },
      { id: "orders", label: "الطلبيات", icon: "clipboard", boxes: ["orderBox", "myOrdersBox", "myStockBox"] },
      alerts,
      { id: "me", label: "حسابي", icon: "user", boxes: ["heroCard", "reportBox", "acctBox"] }
    ];
    if (R === "warehouse") return [
      { id: "orders", label: "الطلبيات", icon: "clipboard", boxes: ["heroCard", "whBox"] },
      { id: "stock", label: "المخزون", icon: "box", boxes: ["stockBox"] },
      alerts,
      { id: "me", label: "حسابي", icon: "user", boxes: ["heroCard", "acctBox"] }
    ];
    const tabs = [
      { id: "team", label: "الفريق", icon: "users", boxes: ["heroCard", "teamBox"] },
      tasks,
      { id: "map", label: "الخريطة", icon: "pin", boxes: ["mapBox"] },
      { id: "orders", label: "الطلبيات", icon: "clipboard", boxes: ["offBox", "monthBox"] }
    ];
    if (["admin", "office"].includes(R)) tabs.push({ id: "stock", label: "المخزون", icon: "box", boxes: ["stockBox"] });
    const moreBoxes = ["admin", "office"].includes(R)
      ? ["heroCard", "orgBox", "limitsBox", "adminBox", "acctBox"]
      : ["heroCard", "orgBox", "limitsBox", "custBox", "acctBox"];
    tabs.push(alerts, { id: "more", label: "المزيد", icon: "menu", boxes: moreBoxes });
    return tabs;
  }

  function buildTabs() {
    state.tabs = tabsFor(state.role);
    const nav = $("tabbar");
    nav.textContent = "";
    state.tabs.forEach((t) => {
      const b = el("button", "tabbtn");
      b.type = "button";
      b.dataset.id = t.id;
      const bd = el("span", "badge hide");
      bd.id = "bd-" + t.id;
      b.append(makeIcon(t.icon), el("span", null, t.label), bd);
      b.onclick = () => { state.repMode = false; state.tab = t.id; applyTab(); };
      nav.append(b);
    });
    show("tabbar", true);
    if (!state.tabs.some((t) => t.id === state.tab)) state.tab = state.tabs[0].id;
    if (!getSeen()) setSeen(Date.now());
    state.prevSeen = getSeen();
    applyTab();
    updateBadges();
  }

  $("avatarChip").onclick = () => {
    const meTab = state.tabs.find((t) => t.id === "me" || t.id === "more");
    if (!meTab) return;
    state.repMode = false;
    state.tab = meTab.id;
    applyTab();
  };

  function applyTab() {
    const tab = state.tabs.find((t) => t.id === state.tab) || state.tabs[0];
    if (!tab) return;
    ALL_BOXES.forEach((b) => show(b, state.repMode ? b === "repView" : tab.boxes.includes(b)));
    const targetVisible = state.role === "rep" && !state.repMode && tab.id === "home" && !!state.targetHasData;
    show("targetBox", targetVisible);
    document.querySelectorAll(".tabbtn").forEach((b) => b.classList.toggle("on", !state.repMode && b.dataset.id === tab.id));
    if (!state.repMode && tab.id === "alerts") markAlertsSeen();
    if (!state.repMode && tab.boxes.includes("adminBox")) loadAdminData();
    if (state.role === "rep" && !state.repMode && tab.id === "home") loadTarget();
    if (state.role === "rep" && !state.repMode && tab.id === "library") loadLibraryProducts();
    if (map && tab.boxes.includes("mapBox") && !state.repMode) {
      setTimeout(() => {
        map.invalidateSize();
        if (!state.mapFitted) { fitAll(); state.mapFitted = true; }
      }, 120);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function updateBadges() {
    const set = (id, n) => {
      const e = $("bd-" + id);
      if (!e) return;
      e.textContent = n > 9 ? "9+" : String(n);
      e.classList.toggle("hide", !(n > 0));
    };
    set("alerts", state.unseen);
    set("orders", state.role === "warehouse" ? state.newOrders : 0);
  }

  // ===== Alerts =====
  const seenKey = () => "medrep_seen_" + (state.user ? state.user.id : "");
  const getSeen = () => { try { return Number(localStorage.getItem(seenKey()) || 0); } catch { return 0; } };
  const setSeen = (v) => { try { localStorage.setItem(seenKey(), String(v)); } catch {} };

  async function loadAlerts() {
    const r = await db
      .from("order_events")
      .select("id, status, at, actor_id, orders(order_no, rep_id, warehouse_id, customers(name))")
      .order("at", { ascending: false })
      .limit(40);
    if (r.error) { $("alertList").textContent = "خطأ في التنبيهات: " + friendlyErr(r.error.message); return; }
    state.alerts = (r.data || []).filter((e) => e.orders);
    const seen = getSeen();
    const onTab = state.tab === "alerts" && !state.repMode;
    state.unseen = onTab ? 0 : state.alerts.filter((e) => e.actor_id !== state.user.id && new Date(e.at).getTime() > seen).length;
    if (onTab) setSeen(Date.now());
    renderAlerts();
    updateBadges();
  }

  function markAlertsSeen() {
    state.prevSeen = getSeen();
    setSeen(Date.now());
    state.unseen = 0;
    updateBadges();
    renderAlerts();
  }
  $("markAlertsBtn").onclick = () => {
    setSeen(Date.now());
    state.prevSeen = Date.now();
    state.unseen = 0;
    updateBadges();
    renderAlerts();
    showToast("تم تحديد جميع التنبيهات كمقروءة.", "ok");
  };

  function alertText(e) {
    const o = e.orders;
    const cust = o.customers ? o.customers.name : "";
    const n = "#" + o.order_no;
    const rep = state.names[o.rep_id] || "المندوب";
    if (state.role === "rep") return "طلبيتك " + n + " (" + cust + "): " + (EVT[e.status] || e.status);
    if (state.role === "warehouse") {
      return e.status === "new"
        ? "طلبية جديدة " + n + " من " + rep + " إلى " + cust
        : "الطلبية " + n + " (" + cust + "): " + (EVT[e.status] || e.status);
    }
    return rep + " – طلبية " + n + " إلى " + cust + ": " + (EVT[e.status] || e.status);
  }

  function renderAlerts() {
    const box = $("alertList");
    box.textContent = "";
    if (!state.alerts.length) { renderEmpty(box, "لا توجد تنبيهات حالياً."); return; }
    state.alerts.forEach((e) => {
      const fresh = e.actor_id !== state.user.id && new Date(e.at).getTime() > state.prevSeen;
      const row = el("div", "row alert-item" + (fresh ? " is-fresh" : ""));
      const a = el("span");
      if (fresh) a.append(el("span", "alert-dot"));
      a.append(document.createTextNode(alertText(e)));
      row.append(a, el("span", "mu num", fmtDT(e.at)));
      box.append(row);
    });
  }

  // ===== Boot =====
  db.auth.getSession().then(({ data }) => {
    if (data && data.session) showApp();
  }).catch(() => {});
})();
