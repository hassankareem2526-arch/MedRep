/* MedRep v0.28 - دورة حياة المهام + الخطة عبر دوال القاعدة */
(function () {
  "use strict";
  var VER = "v0.28";
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  var vs = document.querySelector("h1 .mu"); if (vs) vs.textContent = VER;
  var am = $("acctBox") && $("acctBox").querySelector(".mu"); if (am) am.textContent = "MedRep " + VER;

  var css = el("style");
  css.textContent = ".pri-high{color:var(--er);font-weight:700}.pri-low{color:var(--ok)}" +
    ".fl{display:flex;gap:6px;margin-bottom:10px}.fl button{flex:1;margin:0;padding:8px}.fl button.sel{background:var(--pr);color:var(--pt)}" +
    "details{margin:6px 0}summary{cursor:pointer;color:var(--pr);font-size:13px;font-weight:600;padding:4px 0}" +
    ".ev{font-size:12px;color:var(--mu);padding:2px 0}.lbl{font-size:12px;color:var(--mu);margin:2px 0}.late{color:var(--er);font-weight:700}";
  document.head.append(css);

  var ST = { pending: "قيد الانتظار", in_progress: "قيد التنفيذ", completed: "مكتملة", cancelled: "ملغاة" };
  var SC = { pending: "s-new", in_progress: "s-preparing", completed: "s-delivered", cancelled: "s-cancelled" };
  var PRI = { high: "عاجلة", normal: "عادية", low: "منخفضة" };
  var PO = { high: 0, normal: 1, low: 2 };
  var KIND = { visit: "زيارة", order: "طلبية", followup: "متابعة", materials: "مواد علمية", other: "أخرى" };
  var EV = { created: "أُنشئت", started: "بدأ التنفيذ", completed: "أُنجزت", ext_requested: "طلب تمديد", ext_approved: "تمت الموافقة على التمديد",
    ext_rejected: "رُفض التمديد", cancelled: "أُلغيت", reopened: "أُعيدت للتنفيذ", reassigned: "نُقلت لشخص آخر", edited: "تعديل" };
  var isOpen = function (t) { return t.status === "pending" || t.status === "in_progress"; };
  var tomorrow = function () { return new Date(Date.now() + 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Baghdad" }); };

  state.tf = "open"; state.assignees = [];

  // ---------- نموذج إنشاء المهمة (يُبنى مرة واحدة) ----------
  function sel(id, items) { var s = el("select"); s.id = id; items.forEach(function (x) { var o = el("option", null, x[1]); o.value = x[0]; s.append(o); }); return s; }
  function ensureForm() {
    if ($("taskPri")) return;
    var a = $("addTaskBtn"), p = a.parentNode;
    var add = function (n) { p.insertBefore(n, a); };
    add(sel("taskKind", Object.keys(KIND).map(function (k) { return [k, "النوع: " + KIND[k]]; })));
    add(sel("taskPri", [["normal", "الأولوية: عادية"], ["high", "الأولوية: عاجلة"], ["low", "الأولوية: منخفضة"]]));
    add(el("div", "lbl", "الموعد النهائي (اختياري)"));
    var d = el("input"); d.type = "date"; d.id = "taskDue"; add(d);
    add(sel("taskCust", [["", "— بدون عميل —"]]));
    var cs = $("taskCust");
    state.customers.forEach(function (c) { var o = el("option", null, c.name + " (" + (KINDS[c.kind] || c.kind) + ")"); o.value = c.id; cs.append(o); });
    var f = el("div", "fl"); f.id = "taskFilter";
    [["open", "الحالية"], ["closed", "المنتهية"]].forEach(function (x) {
      var b = el("button", "ghost", x[1]); b.dataset.f = x[0];
      b.onclick = function () { state.tf = x[0]; loadTasks(true); }; f.append(b);
    });
    var list = $("taskList"); list.parentNode.insertBefore(f, list);
    var sm = el("div", "mu"); sm.id = "taskSummary"; sm.style.marginBottom = "8px"; list.parentNode.insertBefore(sm, list);
  }

  function run(btn, err, p, done) {
    btn.disabled = true; err.textContent = "";
    return p.then(function (r) {
      if (r.error) { btn.disabled = false; err.textContent = "خطأ: " + r.error.message; return; }
      (done || loadTasks)(true);
    });
  }

  function fieldRow(label, node) { var w = el("div"); w.append(el("div", "lbl", label), node); return w; }

  // ---------- بطاقة مهمة ----------
  function card(t, mine, isMgr) {
    var c = el("div", "oc" + (isOpen(t) ? "" : " task-done"));
    var head = el("div", "row"); head.append(el("b", null, t.title), el("span", "st " + (SC[t.status] || "s-new"), ST[t.status] || t.status)); c.append(head);

    var late = isOpen(t) && t.due_date && t.due_date < todayIQ();
    var chips = el("div", "chips");
    chips.append(el("span", "chip pri-" + t.priority, PRI[t.priority] || t.priority), el("span", "chip", KIND[t.kind] || t.kind));
    var cust = t.customer_id && state.customers.find(function (x) { return x.id === t.customer_id; });
    if (cust) chips.append(el("span", "chip", cust.name));
    if (t.due_date) chips.append(el("span", "chip" + (late ? " late" : ""), (late ? "⚠ متأخرة · " : "الموعد: ") + t.due_date));
    c.append(chips);

    var info = el("div", "mu"); info.style.marginTop = "6px";
    info.textContent = (!mine ? "المسؤول: " + (state.names[t.assigned_to] || "—") + " · " : "") + "أُسندت: " + fmtDT(t.created_at);
    c.append(info);
    if (t.description) c.append(el("div", "oi", t.description));
    if (t.completion_notes) { var n = el("div", "oi", "ملاحظة الإنجاز: " + t.completion_notes); n.style.color = "var(--pr)"; c.append(n); }
    if (t.ext_state === "requested") c.append(el("div", "oi warn", "طلب تمديد إلى " + t.ext_date + ": " + (t.ext_reason || "")));
    if (t.ext_state === "approved" && isOpen(t)) c.append(el("div", "oi on", "تمت الموافقة على التمديد"));
    if (t.ext_state === "rejected" && isOpen(t)) c.append(el("div", "oi err", "رُفض طلب التمديد"));

    var err = el("div", "err");

    if (mine && isOpen(t)) {
      if (t.status === "pending") {
        var sb = actionBtn("▶ بدء المهمة", "", function () { run(sb, err, db.rpc("start_task", { p_task: t.id })); });
        c.append(sb);
      }
      var note = el("input"); note.placeholder = "ملاحظة الإنجاز (اختياري)…";
      var cb = actionBtn("✓ إنهاء المهمة", "", function () { run(cb, err, db.rpc("complete_task", { p_task: t.id, p_note: note.value.trim() || null })); });
      c.append(note, cb);
      if (t.ext_state !== "requested") {
        var dt = el("details"); dt.append(el("summary", null, "⏰ طلب تمديد الموعد"));
        var ed = el("input"); ed.type = "date"; ed.min = tomorrow();
        var er = el("input"); er.placeholder = "سبب التمديد";
        var eb = actionBtn("إرسال الطلب", "sm", function () {
          if (!ed.value) { err.textContent = "اختر التاريخ الجديد."; return; }
          run(eb, err, db.rpc("request_extension", { p_task: t.id, p_date: ed.value, p_reason: er.value.trim() }));
        });
        dt.append(fieldRow("الموعد الجديد", ed), er, eb); c.append(dt);
      }
    }

    if (!mine && isMgr) {
      if (isOpen(t) && t.ext_state === "requested") {
        var row = el("div", "fl");
        var ap = actionBtn("✓ موافقة على التمديد", "", function () { run(ap, err, db.rpc("decide_extension", { p_task: t.id, p_approve: true })); });
        var rj = actionBtn("✕ رفض", "ghost", function () { if (confirm("رفض طلب التمديد؟")) run(rj, err, db.rpc("decide_extension", { p_task: t.id, p_approve: false })); });
        row.append(ap, rj); c.append(row);
      }
      if (t.status === "completed") {
        var ro = actionBtn("↩ إعادة للتنفيذ", "ghost", function () { if (confirm("إعادة المهمة للمندوب؟")) run(ro, err, db.rpc("reopen_task", { p_task: t.id })); });
        c.append(ro);
      }
      if (isOpen(t)) {
        var dm = el("details"); dm.append(el("summary", null, "⚙ تعديل / نقل / إلغاء"));
        var pr = sel("", [["normal", "عادية"], ["high", "عاجلة"], ["low", "منخفضة"]]); pr.value = t.priority;
        var du = el("input"); du.type = "date"; du.value = t.due_date || "";
        var sv = actionBtn("حفظ التعديل", "sm", function () { run(sv, err, db.rpc("edit_task", { p_task: t.id, p_priority: pr.value, p_due: du.value || null })); });
        dm.append(fieldRow("الأولوية", pr), fieldRow("الموعد", du), sv);
        var others = state.assignees.filter(function (u) { return u.id !== t.assigned_to; });
        if (others.length) {
          var ns = sel("", others.map(function (u) { return [u.id, u.full_name]; }));
          var mv = actionBtn("نقل المهمة", "sm ghost", function () { if (confirm("نقل المهمة وإعادتها لحالة الانتظار؟")) run(mv, err, db.rpc("reassign_task", { p_task: t.id, p_new: ns.value })); });
          dm.append(fieldRow("نقل إلى", ns), mv);
        }
        var cn = actionBtn("إلغاء المهمة", "danger sm", function () { if (confirm("إلغاء هذه المهمة؟")) run(cn, err, db.rpc("cancel_task", { p_task: t.id })); });
        dm.append(cn); c.append(dm);
      }
      var lg = el("details"); lg.append(el("summary", null, "🕘 السجل")); var lbox = el("div"); lg.append(lbox); var loaded = false;
      lg.ontoggle = async function () {
        if (!lg.open || loaded) return; loaded = true; lbox.textContent = "جارٍ التحميل…";
        var r = await db.from("task_events").select("action, note, at, actor_id").eq("task_id", t.id).order("at");
        if (r.error) { lbox.textContent = "خطأ: " + r.error.message; loaded = false; return; }
        lbox.textContent = "";
        r.data.forEach(function (e) {
          lbox.append(el("div", "ev", fmtDT(e.at) + " · " + (state.names[e.actor_id] || "—") + " · " + (EV[e.action] || e.action) + (e.note ? " (" + e.note + ")" : "")));
        });
      };
      c.append(lg);
    }
    c.append(err);
    return c;
  }

  // ---------- تحميل المهام ----------
  window.loadTasks = async function (force) {
    var box = $("taskList"), isMgr = MANAGER_ROLES.includes(state.role);
    ensureForm();
    // لا نعيد الرسم أثناء الكتابة أو فتح قسم، حتى لا تضيع بيانات المستخدم
    var act = document.activeElement;
    if (force !== true && box.dataset.ready && ((box.contains(act) && /INPUT|TEXTAREA|SELECT/.test(act.tagName)) || box.querySelector("details[open]"))) return;

    $("taskForm").classList.toggle("hide", !isMgr);
    $("taskFilter").querySelectorAll("button").forEach(function (b) { b.classList.toggle("sel", b.dataset.f === state.tf); });

    if (isMgr) {
      var u = await db.from("profiles").select("id, full_name, role").eq("is_active", true).neq("id", state.user.id).in("role", ["supervisor", "team_leader", "rep"]).order("full_name");
      state.assignees = u.data || [];
      var s = $("taskRep"), sig = JSON.stringify(state.assignees.map(function (x) { return x.id; }));
      if (s.dataset.sig !== sig) {
        s.dataset.sig = sig; var keep = s.value; s.textContent = "";
        if (state.assignees.length) state.assignees.forEach(function (x) { var o = el("option", null, x.full_name + " (" + (ROLES[x.role] || x.role) + ")"); o.value = x.id; s.append(o); });
        else { var o2 = el("option", null, "لا يوجد موظفون تحت إمرتك"); o2.value = ""; s.append(o2); }
        if (keep) s.value = keep;
      }
      await loadNames();
    }

    var r = await db.from("tasks").select("id, title, description, status, priority, kind, due_date, customer_id, assigned_to, created_at, completion_notes, ext_state, ext_date, ext_reason")
      .order("created_at", { ascending: false }).limit(150);
    if (r.error) { box.textContent = "خطأ في المهام: " + r.error.message; return; }

    var all = r.data, me = state.user.id;
    var mgrTasks = all.filter(function (t) { return t.assigned_to !== me; });
    $("taskSummary").textContent = isMgr
      ? "مفتوحة: " + mgrTasks.filter(isOpen).length + " · متأخرة: " + mgrTasks.filter(function (t) { return isOpen(t) && t.due_date && t.due_date < todayIQ(); }).length +
        " · طلبات تمديد: " + mgrTasks.filter(function (t) { return isOpen(t) && t.ext_state === "requested"; }).length
      : "مفتوحة: " + all.filter(isOpen).length + " · متأخرة: " + all.filter(function (t) { return isOpen(t) && t.due_date && t.due_date < todayIQ(); }).length;

    var shown = all.filter(function (t) { return state.tf === "open" ? isOpen(t) : !isOpen(t); });
    shown.sort(function (a, b) {
      if (state.tf === "open") {
        var d = (PO[a.priority] - PO[b.priority]); if (d) return d;
        var x = a.due_date || "9999", y = b.due_date || "9999"; if (x !== y) return x < y ? -1 : 1;
      }
      return a.created_at < b.created_at ? 1 : -1;
    });

    box.textContent = ""; box.dataset.ready = "1";
    if (!shown.length) { box.textContent = state.tf === "open" ? "لا توجد مهام حالية." : "لا توجد مهام منتهية."; return; }
    shown.forEach(function (t) { box.append(card(t, t.assigned_to === me, isMgr)); });
  };

  $("addTaskBtn").onclick = async function () {
    var rep = $("taskRep").value, title = $("taskTitle").value.trim(), m = $("taskMsg");
    m.className = "err";
    if (!rep || !title) { m.textContent = "اختر الشخص واكتب عنوان المهمة."; return; }
    $("addTaskBtn").disabled = true; m.textContent = "جارٍ الحفظ…";
    var r = await db.rpc("create_task", {
      p_assignee: rep, p_title: title, p_description: $("taskDesc").value.trim() || null,
      p_customer: $("taskCust").value || null, p_due: $("taskDue").value || null,
      p_priority: $("taskPri").value, p_kind: $("taskKind").value
    });
    $("addTaskBtn").disabled = false;
    if (r.error) { m.textContent = "خطأ: " + r.error.message; return; }
    m.className = "on"; m.textContent = "تمت إضافة المهمة ✓";
    $("taskTitle").value = ""; $("taskDesc").value = ""; $("taskDue").value = "";
    loadTasks(true);
  };

  // ---------- الخطة (عبر portfolio_set) ----------
  window.loadPortfolio = async function () {
    if (state.role !== "rep") return;
    var repId = state.user.id;
    var start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
    var end = new Date(start); end.setMonth(end.getMonth() + 1);
    var res = await Promise.all([
      db.from("rep_customers").select("customer_id, category, target_visits, customers(name, kind)").eq("rep_id", repId),
      db.from("visits").select("customer_id").eq("rep_id", repId).not("check_out", "is", null).gte("check_in", start.toISOString()).lt("check_in", end.toISOString()),
      db.from("rep_territories").select("territory_id").eq("rep_id", repId)
    ]);
    if (res[0].error) { $("portfolioList").textContent = "خطأ: " + res[0].error.message; return; }
    if (res[2].data) state.myTerr = new Set(res[2].data.map(function (x) { return x.territory_id; }));
    var vm = {}; (res[1].data || []).forEach(function (v) { vm[v.customer_id] = (vm[v.customer_id] || 0) + 1; });
    state.portfolio = res[0].data.map(function (p) { return Object.assign({}, p, { visits_made: vm[p.customer_id] || 0 }); });
    renderPortfolio();
  };

  window.renderPortfolio = function () {
    var box = $("portfolioList"); box.textContent = ""; var docs = 0, pharms = 0;
    if (!state.portfolio.length) box.textContent = "لم تقم بإضافة أي عميل لخطتك بعد.";
    state.portfolio.forEach(function (p) {
      if (p.customers.kind !== "pharmacy") docs++; else pharms++;
      var c = el("div", "oc"), head = el("div", "row");
      head.append(el("b", null, p.customers.name + " (" + p.category + ")"), el("span", "tag", KINDS[p.customers.kind] || p.customers.kind)); c.append(head);
      var pt = el("div", "mu", "الزيارات المكتملة: " + p.visits_made + " من أصل " + p.target_visits); pt.style.marginTop = "6px"; c.append(pt);
      var bar = el("div", "progress-bar"), fill = el("div", "progress-fill");
      fill.style.width = Math.min(100, p.visits_made / p.target_visits * 100) + "%";
      if (p.visits_made >= p.target_visits) fill.style.background = "var(--ok)";
      bar.append(fill); c.append(bar);
      var err = el("div", "err"), del = el("button", "sm danger", "إزالة من الخطة"); del.style.marginTop = "8px";
      del.onclick = async function () {
        if (!confirm("هل تريد إزالة هذا العميل من خطتك؟")) return;
        del.disabled = true; err.textContent = "";
        var r = await db.rpc("portfolio_set", { p_customer: p.customer_id, p_action: "remove" });
        if (r.error) { del.disabled = false; err.textContent = "خطأ: " + r.error.message; return; }
        loadPortfolio();
      };
      c.append(del, err); box.append(c);
    });
    $("docLeft").textContent = Math.max(0, state.limits.doc - docs);
    $("pharmLeft").textContent = Math.max(0, state.limits.pharm - pharms);
    var s = $("portCustSelect"); s.textContent = "";
    var inPort = new Set(state.portfolio.map(function (p) { return p.customer_id; }));
    state.customers.filter(function (c) { return !inPort.has(c.id) && state.myTerr.has(c.territory_id); }).forEach(function (c) {
      var o = el("option", null, c.name + " (" + (KINDS[c.kind] || c.kind) + ")"); o.value = c.id; s.append(o);
    });
    $("savePortBtn").disabled = (docs >= state.limits.doc && pharms >= state.limits.pharm);
  };

  $("savePortBtn").onclick = async function () {
    var cid = $("portCustSelect").value;
    if (!cid) { $("portMsg").textContent = "لا يوجد عميل متاح للإضافة في مناطقك."; return; }
    $("savePortBtn").disabled = true; $("portMsg").textContent = "جارٍ الإضافة…";
    var r = await db.rpc("portfolio_set", { p_customer: cid, p_action: "add", p_category: $("portCategory").value });
    $("savePortBtn").disabled = false;
    if (r.error) { $("portMsg").textContent = "خطأ: " + r.error.message; return; }
    $("portMsg").textContent = ""; $("addPortForm").classList.add("hide");
    loadPortfolio();
  };

  if (state.user) { loadTasks(true); loadPortfolio(); }
})();
