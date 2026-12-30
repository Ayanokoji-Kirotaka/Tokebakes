/* ================== admin-orders.js ==================
   The admin "Orders" tab: requests from the order form, paid orders, what's
   due, and the WhatsApp updates to customers. admin-panel.html only, loaded
   (deferred) after admin.js, which calls in through TBAdminOrders:
     loadTab(force)   when the tab opens (admin.js loadAdminTabData)
     onAdminReady()   after sign-in / restored session (badge + privacy
                      clean-up: purge_old_requests, purge_old_orders)
     loadStats(days)  the order cards in the Stats tab (get_order_stats)
     loadMessages()   the "Customer messages" box in the Content tab

   Tables / RPCs: supabase/supabase-orders-1-requests.sql and
   supabase-orders-2-orders.sql. Until they have run, the tab says so and
   nothing else changes. Reads are plain GETs on admin-only tables; every
   write is a secureRequest POST/PATCH, so the tour's practice mode refuses
   it (admin-auth-core.js assertWriteAllowed + admin-tour.js fetch guard).

   Customer updates go by WhatsApp only: after a payment or a stage change a
   small "Let <name> know?" box offers the ready message (wa.me link to the
   customer's number). Moving an order BACK a stage never offers it.

   DOM: createElement + textContent only (customer text is never HTML).
   No new storage keys.
   ====================================================== */
(function initTbAdminOrders(global) {
  if (!global || global.TBAdminOrders) return;
  const doc = global.document;

  const ENDPOINTS = {
    requests: "/rest/v1/order_requests",
    orders: "/rest/v1/orders",
    settings: "/rest/v1/order_settings",
    convert: "/rest/v1/rpc/admin_convert_request",
    create: "/rest/v1/rpc/admin_create_order",
    stage: "/rest/v1/rpc/admin_set_order_stage",
    balance: "/rest/v1/rpc/admin_record_balance_paid",
    close: "/rest/v1/rpc/admin_close_request",
    purgeRequests: "/rest/v1/rpc/purge_old_requests",
    purgeOrders: "/rest/v1/rpc/purge_old_orders",
    stats: "/rest/v1/rpc/get_order_stats",
    bookedDays: "/rest/v1/booked_days",
    setBooked: "/rest/v1/rpc/admin_set_booked_day",
  };
  const BOOKED_MISSING_MESSAGE =
    "The calendar needs a database update first: run supabase/supabase-orders-4-booked-days.sql in Supabase, then reload this page.";
  const MISSING_SQL_MESSAGE =
    "Orders need a database update first: run supabase/supabase-orders-1-requests.sql and then supabase-orders-2-orders.sql in Supabase, then reload this page.";
  const LAGOS_OFFSET_MS = 60 * 60 * 1000;
  const BADGE_REFRESH_MS = 2 * 60 * 1000;
  const LIMITS = { name: 60, phone: 24, address: 160, area: 80, cake: 80, notes: 300, owner: 500, item: 80 };

  const STAGE_LABELS = {
    paid: "Paid",
    baking: "Baking",
    ready_for_pickup: "Ready for pickup",
    out_for_delivery: "Out for delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  // Template key per stage (the Content tab edits these).
  const STAGE_TEMPLATE = {
    paid: "paid",
    baking: "baking",
    ready_for_pickup: "ready",
    out_for_delivery: "out",
    delivered: "delivered",
    cancelled: "cancelled",
  };
  const DEFAULT_TEMPLATES = {
    paid: "Payment received, thank you! 🎉 Follow your cake here: {link}",
    baking: "Hi {name}! Your order {order} is in the oven now 🧁 Follow along here: {link}",
    ready: "Hi {name}! Your order {order} is ready for pickup 🎂 {balance} See the details: {link}",
    out: "Hi {name}! Your order {order} is on its way to you 🛵 {balance} Follow it here: {link}",
    delivered: "🎉 Delivered! We hope you love it. Would you tell us how it was? It takes 30 seconds: {link}",
    cancelled: "Hi {name}, your order {order} has been cancelled. Message us here if you have any questions.",
  };
  const TEMPLATE_FIELDS = [
    { key: "paid", label: "Payment received" },
    { key: "baking", label: "Baking" },
    { key: "ready", label: "Ready for pickup" },
    { key: "out", label: "Out for delivery" },
    { key: "delivered", label: "Delivered (asks for a review)" },
    { key: "cancelled", label: "Cancelled" },
  ];
  const TEMPLATE_MAX = 600;
  const VIEWS = [
    { key: "requests", label: "Requests" },
    { key: "orders", label: "Orders" },
    { key: "done", label: "Done" },
    { key: "due", label: "What's due" },
    { key: "calendar", label: "Calendar" },
  ];

  const state = {
    supported: null, // null = not checked, false = SQL not run
    loading: false,
    requests: [],
    orders: [],
    templates: null, // null = defaults
    maxPerDay: null,
    view: "requests",
    search: "",
    openRequest: "",
    openOrder: "",
    adding: false,
    root: null,
    badgeTimer: 0,
    readyDone: false,
    extraViews: {}, // key -> { render(container, api) }
    calMonth: "", // "YYYY-MM" shown in the calendar
    booked: null, // Set of "YYYY-MM-DD", null = not loaded, false = SQL not run
  };

  // ---------- helpers ----------
  const str = (value) => (value === null || value === undefined ? "" : String(value));
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function icon(name) {
    const i = el("i", `fas fa-${name}`);
    i.setAttribute("aria-hidden", "true");
    return i;
  }
  function button(label, className, iconName) {
    const b = el("button", className);
    b.type = "button";
    if (iconName) b.appendChild(icon(iconName));
    b.appendChild(doc.createTextNode(iconName ? ` ${label}` : label));
    return b;
  }
  const money = (value) => (typeof global.toMoney === "function" ? global.toMoney(value, 0) : Number(value) || 0);
  const naira = (value) =>
    `₦${typeof global.formatPrice === "function" ? global.formatPrice(money(value)) : Math.round(money(value)).toLocaleString("en-NG")}`;
  const add = (a, b) => (typeof global.addMoney === "function" ? global.addMoney(a, b) : money(a) + money(b));
  const notify = (message, type = "success") => {
    if (typeof global.showNotification === "function") global.showNotification(message, type);
  };
  const lagosToday = () => new Date(Date.now() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
  function addDays(key, days) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }
  function formatDay(key, withYear = false) {
    const [y, m, d] = str(key).split("-").map(Number);
    if (!y || !m || !d) return "No date";
    try {
      return new Intl.DateTimeFormat("en-NG", {
        weekday: "short",
        day: "numeric",
        month: "short",
        ...(withYear ? { year: "numeric" } : {}),
        timeZone: "UTC",
      }).format(new Date(Date.UTC(y, m - 1, d)));
    } catch {
      return key;
    }
  }
  function dayLabel(key) {
    if (!key) return "No date";
    const today = lagosToday();
    if (key === today) return "Today";
    if (key === addDays(today, 1)) return "Tomorrow";
    if (key < today) return `${formatDay(key)} (passed)`;
    return formatDay(key);
  }
  function formatWhen(iso) {
    if (!iso) return "";
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("en-NG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Africa/Lagos",
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
    }
  }
  const firstName = (name) => str(name).trim().split(/\s+/)[0] || "";
  const orderTotal = (o) => add(o.final_price, o.delivery_fee);
  const balanceDue = (o) => Math.max(0, money(orderTotal(o)) - money(o.amount_paid));
  // "+234 803 123 4567" / "0803..." -> "2348031234567" for wa.me.
  function waDigits(phone) {
    let digits = str(phone).replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("00")) digits = digits.slice(2);
    if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
    if (/^[789]\d{9}$/.test(digits)) digits = `234${digits}`;
    return digits.length >= 8 ? digits : "";
  }
  function trackingLink(order, review = false) {
    if (!order?.tracking_token) return "";
    const base = `${global.location.origin}/track.html?t=${encodeURIComponent(order.tracking_token)}`;
    return review ? `${base}#review` : base;
  }
  function isMissingSql(error) {
    const status = Number(error?.status) || 0;
    const body = str(error?.responseBody || error?.message);
    return status === 404 || /PGRST20[25]|42P01|42883|does not exist|Could not find/.test(body);
  }
  function errorText(error, fallback) {
    const body = str(error?.responseBody);
    try {
      const parsed = JSON.parse(body);
      if (parsed?.message) return parsed.message;
    } catch {}
    return str(error?.message) || fallback;
  }
  function isPractice() {
    try {
      return Boolean(global.TBAdminAuthCore?.isPracticeMode?.() || global.getAdminAuthCore?.()?.isPracticeMode?.());
    } catch {
      return false;
    }
  }
  async function request(endpoint, method = "GET", data = null, extra = {}) {
    if (typeof global.secureRequest !== "function") throw new Error("Admin is not ready");
    return global.secureRequest(endpoint, method, data, {
      authRequired: true,
      suppressNotifications: true,
      retries: method === "GET" ? 3 : 1,
      ...extra,
    });
  }
  async function act(actionKey, controls, progressTitle, task) {
    if (typeof global.runAdminAction !== "function") {
      try {
        return { ok: true, value: await task() };
      } catch (error) {
        return { ok: false, error };
      }
    }
    return global.runAdminAction({ actionKey, controls, progressTitle, progressText: "Saving...", task });
  }
  async function confirmBox(title, message, confirmText = "Yes") {
    if (typeof global.showPopup === "function") {
      return Boolean(
        await global.showPopup({ title, message, type: "warning", showCancel: true, confirmText, cancelText: "No" }),
      );
    }
    return global.confirm(`${title}\n\n${message}`);
  }

  // ---------- messages ----------
  function templates() {
    return { ...DEFAULT_TEMPLATES, ...(state.templates || {}) };
  }
  function buildStageMessage(order, stage = order.stage) {
    const key = STAGE_TEMPLATE[stage];
    if (!key) return "";
    const balance = balanceDue(order);
    const balanceText =
      balance > 0 && (stage === "ready_for_pickup" || stage === "out_for_delivery")
        ? `Balance due: ${naira(balance)}.`
        : "";
    const text = str(templates()[key])
      .replace(/\{name\}/g, firstName(order.customer_name) || "there")
      .replace(/\{order\}/g, str(order.order_number))
      .replace(/\{balance\}/g, balanceText)
      .replace(/\{link\}/g, trackingLink(order, stage === "delivered"));
    return text.replace(/[ \t]{2,}/g, " ").replace(/ +([.,!?])/g, "$1").trim();
  }
  function waLink(phone, text) {
    const digits = waDigits(phone);
    return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : "";
  }

  // The "Let <name> know?" box: the ready message as the main button.
  function showNotifyPrompt(order, stage = order.stage) {
    const message = buildStageMessage(order, stage);
    if (!message) return;
    doc.getElementById("orders-notify")?.remove();
    const overlay = el("div", "orders-notify-overlay");
    overlay.id = "orders-notify";
    const box = el("div", "orders-notify");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "orders-notify-title");
    const head = el("div", "orders-notify-head");
    const mascotSlot = el("span", "orders-notify-mascot");
    mascotSlot.setAttribute("aria-hidden", "true");
    if (global.TBMascot) mascotSlot.appendChild(global.TBMascot.draw(stage === "cancelled" ? "think" : "cheer"));
    const title = el("h3", "orders-notify-title", `Let ${firstName(order.customer_name) || "them"} know?`);
    title.id = "orders-notify-title";
    head.append(mascotSlot, title);
    const sub = el("p", "orders-notify-sub", `${order.order_number} is now ${STAGE_LABELS[stage] || stage}. This message is ready to send:`);
    const preview = el("p", "orders-notify-preview", message);
    const actions = el("div", "orders-notify-actions");
    const link = waLink(order.phone, message);
    // Focus goes back where it was; if a re-render replaced that button,
    // to the first control on this order's card.
    const opener = doc.activeElement;
    const close = () => {
      overlay.remove();
      doc.removeEventListener("keydown", onKey);
      let target = opener && opener !== doc.body && opener.isConnected ? opener : null;
      if (!target) {
        const card = doc.querySelector(`[data-order-id="${String(order.id).replace(/"/g, "")}"]`);
        target = card?.querySelector("button, a[href], [tabindex]") || null;
      }
      if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
    };
    const onKey = (event) => {
      if (event.key === "Escape") close();
    };
    let main;
    if (link) {
      main = el("a", "btn btn-admin orders-notify-send");
      main.href = link;
      main.target = "_blank";
      main.rel = "noopener noreferrer";
      main.appendChild(icon("paper-plane"));
      main.appendChild(doc.createTextNode(" Send on WhatsApp"));
      main.addEventListener("click", () => setTimeout(close, 150));
    } else {
      main = button("Copy message", "btn btn-admin", "copy");
      main.addEventListener("click", () => copyText(message, "Message copied. There is no phone number on this order."));
      sub.textContent = `${order.order_number} has no phone number saved, so copy the message instead.`;
    }
    const later = button("Not now", "btn btn-secondary");
    later.addEventListener("click", close);
    actions.append(main, later);
    box.append(head, sub, preview, actions);
    overlay.appendChild(box);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close();
    });
    doc.addEventListener("keydown", onKey);
    doc.body.appendChild(overlay);
    main.focus();
  }

  async function copyText(text, done = "Copied.") {
    try {
      await global.navigator.clipboard.writeText(text);
      notify(done, "success");
    } catch {
      // Older browsers: a temporary field.
      const field = el("textarea");
      field.value = text;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      doc.body.appendChild(field);
      field.select();
      let ok = false;
      try {
        ok = doc.execCommand("copy");
      } catch {}
      field.remove();
      notify(ok ? done : "Couldn't copy. Long-press the text to copy it.", ok ? "success" : "warning");
    }
  }

  // ---------- data ----------
  async function loadData() {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const [requests, orders, settings] = await Promise.all([
      request(`${ENDPOINTS.requests}?select=*&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=300`),
      request(`${ENDPOINTS.orders}?select=*&order=created_at.desc&limit=500`),
      request(`${ENDPOINTS.settings}?id=eq.1&select=message_templates,max_paid_per_day`).catch(() => []),
    ]);
    state.requests = Array.isArray(requests) ? requests : [];
    state.orders = Array.isArray(orders) ? orders : [];
    const row = Array.isArray(settings) ? settings[0] : null;
    state.templates = row?.message_templates && typeof row.message_templates === "object" ? row.message_templates : null;
    state.maxPerDay = Number.isFinite(Number(row?.max_paid_per_day)) && row?.max_paid_per_day !== null ? Number(row.max_paid_per_day) : null;
    state.supported = true;
  }

  function newRequests() {
    return state.requests.filter((r) => r.status === "new");
  }
  function activeOrders() {
    return state.orders
      .filter((o) => o.stage !== "delivered" && o.stage !== "cancelled")
      .sort((a, b) => str(a.date_needed || "9999").localeCompare(str(b.date_needed || "9999")) || str(a.created_at).localeCompare(str(b.created_at)));
  }
  function doneOrders() {
    return state.orders
      .filter((o) => o.stage === "delivered" || o.stage === "cancelled")
      .sort((a, b) => str(b.delivered_at || b.cancelled_at).localeCompare(str(a.delivered_at || a.cancelled_at)));
  }

  function updateBadge() {
    const badge = doc.getElementById("orders-tab-badge");
    if (!badge) return;
    const count = state.supported ? newRequests().length : 0;
    badge.textContent = count ? String(count) : "";
    badge.hidden = !count;
    const tab = badge.closest(".admin-tab");
    if (tab) tab.setAttribute("aria-label", count ? `Orders, ${count} new ${count === 1 ? "request" : "requests"}` : "Orders");
  }

  async function refreshBadge() {
    if (doc.visibilityState === "hidden" || !state.readyDone) return;
    try {
      const rows = await request(`${ENDPOINTS.requests}?select=id&status=eq.new&order=created_at.desc&limit=200`, "GET", null, { retries: 1 });
      if (!Array.isArray(rows)) return;
      state.supported = true;
      const known = newRequests().map((r) => r.id).sort().join(",");
      const fresh = rows.map((r) => r.id).sort().join(",");
      // Something changed while the Orders tab is open: show it.
      if (known !== fresh && isTabActive() && getRoot()?.firstChild) {
        await reload();
        return;
      }
      const badge = doc.getElementById("orders-tab-badge");
      if (badge) {
        badge.textContent = rows.length ? String(rows.length) : "";
        badge.hidden = !rows.length;
      }
    } catch (error) {
      if (isMissingSql(error)) state.supported = false;
    }
  }

  const isTabActive = () => doc.getElementById("orders-tab")?.classList.contains("active");

  // ---------- rendering ----------
  function getRoot() {
    if (!state.root || !state.root.isConnected) state.root = doc.getElementById("orders-root");
    return state.root;
  }

  // A live update (a change anywhere on the site arrives over Realtime)
  // reloads this tab. Keep what the owner was typing: fields she changed
  // (marked by her own input events) are put back, then focus and caret.
  function watchDrafts(root) {
    if (root.dataset.draftWatch) return;
    root.dataset.draftWatch = "1";
    const mark = (event) => {
      if (event.isTrusted && event.target && event.target.id) event.target.dataset.draft = "1";
    };
    root.addEventListener("input", mark);
    root.addEventListener("change", mark);
  }
  function snapshotDrafts(root) {
    const drafts = new Map();
    root.querySelectorAll("input[id][data-draft], textarea[id][data-draft], select[id][data-draft]").forEach((c) => {
      if (c.type === "file") return;
      drafts.set(c.id, c.type === "checkbox" || c.type === "radio" ? { checked: c.checked } : { value: c.value });
    });
    const active = doc.activeElement;
    let focus = null;
    if (active && active.id && root.contains(active)) {
      focus = { id: active.id, start: null, end: null };
      try {
        focus.start = active.selectionStart;
        focus.end = active.selectionEnd;
      } catch {}
    }
    return { drafts, focus };
  }
  function restoreDrafts(root, snap) {
    snap.drafts.forEach((draft, id) => {
      const c = doc.getElementById(id);
      if (!c || !root.contains(c)) return;
      if ("checked" in draft) c.checked = draft.checked;
      else c.value = draft.value;
      c.dataset.draft = "1";
      // Totals, balances and previews follow the field.
      c.dispatchEvent(new Event(c.tagName === "SELECT" || "checked" in draft ? "change" : "input", { bubbles: true }));
    });
    const c = snap.focus && doc.getElementById(snap.focus.id);
    if (c && root.contains(c)) {
      c.focus({ preventScroll: true });
      try {
        if (snap.focus.start !== null) c.setSelectionRange(snap.focus.start, snap.focus.end);
      } catch {}
    }
  }

  function render() {
    const root = getRoot();
    if (!root) return;
    watchDrafts(root);
    const snap = snapshotDrafts(root);
    updateBadge();
    if (state.supported === false) {
      root.replaceChildren(el("p", "orders-missing", MISSING_SQL_MESSAGE));
      return;
    }
    const wrap = el("div", "orders-panel");
    wrap.append(renderToolbar());
    if (state.adding) wrap.appendChild(renderAddForm());
    const body = el("div", "orders-view");
    body.id = "orders-view";
    body.setAttribute("role", "tabpanel");
    body.setAttribute("aria-labelledby", `orders-view-tab-${state.view}`);
    if (state.view === "requests") renderRequests(body);
    else if (state.view === "orders") renderOrderList(body, activeOrders(), "No active orders. Paid orders show here until they're delivered.");
    else if (state.view === "done") renderOrderList(body, doneOrders().slice(0, 80), "Delivered and cancelled orders show here.");
    else if (state.view === "due") renderDue(body);
    else if (state.extraViews[state.view]) state.extraViews[state.view].render(body, api);
    else body.appendChild(el("p", "orders-empty", "Coming soon."));
    wrap.appendChild(body);
    root.replaceChildren(wrap);
    restoreDrafts(root, snap);
  }

  function renderToolbar() {
    const bar = el("div", "orders-toolbar");
    const tabs = el("div", "orders-subtabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Orders views");
    const counts = {
      requests: newRequests().length,
      orders: activeOrders().length,
    };
    VIEWS.forEach((view) => {
      if (view.key === "calendar" && !state.extraViews.calendar) return;
      const tab = el("button", `orders-subtab${state.view === view.key ? " is-active" : ""}`);
      tab.type = "button";
      tab.id = `orders-view-tab-${view.key}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", state.view === view.key ? "true" : "false");
      tab.setAttribute("aria-controls", "orders-view");
      tab.dataset.view = view.key;
      tab.appendChild(doc.createTextNode(view.label));
      if (counts[view.key]) {
        const badge = el("span", `orders-count${view.key === "requests" ? " orders-count--new" : ""}`, String(counts[view.key]));
        badge.setAttribute("aria-label", `${counts[view.key]} ${view.key === "requests" ? "new" : "active"}`);
        tab.append(" ", badge);
      }
      tab.addEventListener("click", () => {
        state.view = view.key;
        render();
        doc.getElementById(`orders-view-tab-${view.key}`)?.focus();
      });
      tabs.appendChild(tab);
    });
    const tools = el("div", "orders-tools");
    const addBtn = button(state.adding ? "Close the form" : "Add order", "btn btn-admin orders-add-btn", state.adding ? "times" : "plus");
    addBtn.setAttribute("aria-expanded", state.adding ? "true" : "false");
    addBtn.addEventListener("click", () => {
      state.adding = !state.adding;
      render();
      if (state.adding) doc.getElementById("orders-add-name")?.focus();
    });
    const refresh = button("Refresh", "btn btn-secondary orders-refresh-btn", "sync");
    refresh.addEventListener("click", () => reload());
    tools.append(addBtn, refresh);
    bar.append(tabs, tools);
    return bar;
  }

  // ----- requests -----
  function renderRequests(body) {
    const searchWrap = el("div", "orders-search");
    const label = el("label", "orders-search-label", "Find a request");
    label.htmlFor = "orders-search-input";
    const input = el("input", "orders-search-input");
    input.type = "search";
    input.id = "orders-search-input";
    input.placeholder = "Code (R-4K7P) or name";
    input.autocomplete = "off";
    input.value = state.search;
    input.addEventListener("input", () => {
      state.search = input.value;
      const list = doc.getElementById("orders-request-list");
      if (list) fillRequestList(list);
    });
    searchWrap.append(label, input);
    const list = el("div", "orders-list");
    list.id = "orders-request-list";
    body.append(searchWrap, list);
    fillRequestList(list);
  }

  function fillRequestList(list) {
    const q = state.search.trim().toUpperCase();
    const match = (r) =>
      !q ||
      str(r.code).toUpperCase().startsWith(q.startsWith("R-") ? q : `R-${q}`) ||
      str(r.code).toUpperCase().includes(q) ||
      str(r.customer_name).toUpperCase().includes(q);
    const open = newRequests().filter(match);
    const closed = state.requests.filter((r) => r.status !== "new").filter(match).slice(0, 30);
    list.replaceChildren();
    if (!open.length) {
      list.appendChild(
        el(
          "p",
          "orders-empty",
          q ? "No open request matches. Try the code from their WhatsApp message." : "No new requests. When a customer sends an order from the website, it shows here.",
        ),
      );
    }
    open.forEach((r) => list.appendChild(renderRequestCard(r)));
    if (closed.length) {
      const details = el("details", "orders-closed");
      details.appendChild(el("summary", null, `Closed recently (${closed.length})`));
      closed.forEach((r) => details.appendChild(renderRequestCard(r)));
      list.appendChild(details);
    }
  }

  function infoRow(dl, term, value) {
    if (value === null || value === undefined || value === "") return;
    const row = el("div", "orders-info-row");
    row.append(el("dt", null, term), el("dd", null, str(value)));
    dl.appendChild(row);
  }

  function renderItems(items) {
    const list = el("ul", "orders-items");
    (Array.isArray(items) ? items : []).forEach((item) => {
      const li = el("li", "orders-item");
      const qty = Number(item?.qty) || 1;
      const price = item?.price !== undefined && item?.price !== null ? ` · ${naira(item.price)}${qty > 1 ? " each" : ""}` : "";
      li.appendChild(el("span", "orders-item-name", `${qty} × ${str(item?.name) || "Item"}${price}`));
      (Array.isArray(item?.options) ? item.options : []).forEach((line) => li.appendChild(el("span", "orders-item-option", str(line))));
      if (item?.message) li.appendChild(el("span", "orders-item-option", `Message: ${str(item.message)}`));
      list.appendChild(li);
    });
    return list;
  }

  function renderRequestCard(r) {
    const isOpen = state.openRequest === r.id;
    const card = el("article", `orders-card orders-card--request${r.status !== "new" ? " is-closed" : ""}${isOpen ? " is-open" : ""}`);
    const head = el("button", "orders-card-head");
    head.type = "button";
    head.setAttribute("aria-expanded", isOpen ? "true" : "false");
    const code = el("span", "orders-code", r.code);
    const who = el("span", "orders-who", str(r.customer_name) || (r.status === "converted" ? "Made into an order" : "—"));
    const meta = el(
      "span",
      "orders-meta",
      [dayLabel(r.date_needed), r.method === "delivery" ? `Delivery${r.area ? ` · ${r.area}` : ""}` : "Pickup", naira(r.total_shown)].join(" · "),
    );
    const status = el(
      "span",
      `orders-chip orders-chip--${r.status}`,
      r.status === "new" ? "New" : r.status === "converted" ? "Order made" : "Not going ahead",
    );
    head.append(code, status, who, meta, el("span", "orders-when", `Sent ${formatWhen(r.created_at)}`));
    head.addEventListener("click", () => {
      state.openRequest = isOpen ? "" : r.id;
      render();
    });
    card.appendChild(head);
    if (!isOpen) return card;

    const detail = el("div", "orders-card-body");
    detail.appendChild(renderItems(r.items));
    detail.appendChild(el("p", "orders-total-shown", `Total shown on the website: ${naira(r.total_shown)}`));
    const dl = el("dl", "orders-info");
    infoRow(dl, "Name", r.customer_name);
    infoRow(dl, "Phone", r.phone);
    infoRow(dl, "How", r.method === "delivery" ? "Delivery" : r.method === "pickup" ? "Pickup" : "");
    infoRow(dl, "Address", r.address);
    infoRow(dl, "Area / landmark", r.area);
    infoRow(dl, "Date needed", r.date_needed ? formatDay(r.date_needed, true) : "");
    infoRow(dl, "Preferred time", r.preferred_time);
    infoRow(dl, "Message on the cake", r.cake_message);
    infoRow(dl, "Notes", r.notes);
    detail.appendChild(dl);
    if (r.phone) {
      const chat = el("a", "orders-link");
      chat.href = waLink(r.phone, `Hi ${firstName(r.customer_name)}! About your request ${r.code}:`);
      chat.target = "_blank";
      chat.rel = "noopener noreferrer";
      chat.append(icon("comment"), " Chat with them on WhatsApp");
      detail.appendChild(chat);
    }
    if (r.status === "new") detail.appendChild(renderConvertForm(r));
    card.appendChild(detail);
    return card;
  }

  function moneyField(id, labelText, value, help) {
    const wrap = el("div", "form-group orders-field");
    const label = el("label", null, labelText);
    label.htmlFor = id;
    const input = el("input");
    input.type = "number";
    input.id = id;
    input.min = "0";
    input.step = "1";
    input.inputMode = "numeric";
    if (value !== undefined && value !== null && value !== "") input.value = String(money(value));
    wrap.append(label, input);
    if (help) {
      const small = el("small", "form-help", help);
      small.id = `${id}-help`;
      input.setAttribute("aria-describedby", small.id);
      wrap.appendChild(small);
    }
    return { wrap, input };
  }

  function textField(id, labelText, { value = "", max = 120, textarea = false, type = "text", help = "", required = false, attrs = {} } = {}) {
    const wrap = el("div", "form-group orders-field");
    const label = el("label", null, labelText);
    label.htmlFor = id;
    if (!required) label.appendChild(el("span", "orders-optional", " (optional)"));
    const input = el(textarea ? "textarea" : "input");
    if (!textarea) input.type = type;
    else input.rows = 3;
    input.id = id;
    if (max) input.maxLength = max;
    input.value = value;
    if (required) input.required = true;
    Object.entries(attrs).forEach(([k, v]) => input.setAttribute(k, v));
    wrap.append(label, input);
    if (help) {
      const small = el("small", "form-help", help);
      small.id = `${id}-help`;
      input.setAttribute("aria-describedby", small.id);
      wrap.appendChild(small);
    }
    return { wrap, input };
  }

  // Price, fee, notes + Paid / Deposit / Not going ahead.
  function renderConvertForm(r) {
    const box = el("div", "orders-convert");
    box.appendChild(el("h4", "orders-convert-title", "Confirmed on WhatsApp? Make it an order"));
    const grid = el("div", "orders-grid");
    const price = moneyField(`conv-price-${r.id}`, "Final price (₦)", r.total_shown);
    const fee = moneyField(`conv-fee-${r.id}`, "Delivery fee (₦)", r.method === "delivery" ? "" : 0, r.method === "delivery" ? "" : "Pickup: usually 0.");
    const notes = textField(`conv-notes-${r.id}`, "Your notes", { max: LIMITS.owner, textarea: true, help: "Only you see these." });
    grid.append(price.wrap, fee.wrap);
    box.append(grid, notes.wrap);
    const totalLine = el("p", "orders-total-line");
    totalLine.setAttribute("aria-live", "polite");
    const depositRow = el("div", "orders-deposit-row");
    const deposit = moneyField(`conv-deposit-${r.id}`, "Deposit received (₦)", "");
    const balanceLine = el("p", "orders-balance-line");
    balanceLine.setAttribute("aria-live", "polite");
    depositRow.append(deposit.wrap, balanceLine);
    const update = () => {
      const total = add(price.input.value || 0, fee.input.value || 0);
      totalLine.textContent = `Total: ${naira(total)}`;
      const dep = money(deposit.input.value || 0);
      balanceLine.textContent = dep > 0 ? `Balance due later: ${naira(Math.max(0, total - dep))}` : "Enter the deposit to see the balance.";
    };
    [price.input, fee.input, deposit.input].forEach((input) => input.addEventListener("input", update));
    update();
    box.append(totalLine);

    const actions = el("div", "orders-actions");
    const paid = button("Paid → make it an order", "btn btn-admin orders-big-btn", "check");
    const depositBtn = button("Deposit paid → make it an order", "btn btn-secondary orders-big-btn", "hand-holding-usd");
    const closeBtn = button("Not going ahead", "btn btn-danger orders-small-btn", "times");
    const status = el("p", "orders-form-status");
    status.setAttribute("role", "status");
    const read = (type) => {
      const finalPrice = money(price.input.value);
      const feeValue = money(fee.input.value || 0);
      if (!price.input.value || finalPrice <= 0) return { error: "Enter the final price first.", focus: price.input };
      if (feeValue < 0) return { error: "The delivery fee can't be negative.", focus: fee.input };
      const payload = {
        p_code: r.code,
        p_final_price: finalPrice,
        p_delivery_fee: feeValue,
        p_payment_type: type,
        p_deposit: null,
        p_owner_notes: notes.input.value.trim() || null,
      };
      if (type === "deposit") {
        const dep = money(deposit.input.value);
        if (!deposit.input.value || dep <= 0) return { error: "Enter the deposit they paid.", focus: deposit.input };
        if (dep >= add(finalPrice, feeValue)) return { error: "A deposit must be less than the total. If they paid it all, use Paid.", focus: deposit.input };
        payload.p_deposit = dep;
      }
      return { payload };
    };
    const convert = async (type) => {
      const result = read(type);
      if (result.error) {
        status.textContent = result.error;
        result.focus?.focus();
        return;
      }
      status.textContent = "";
      const out = await act(`order-convert-${r.id}`, [paid, depositBtn, closeBtn], "Making the order", () =>
        request(ENDPOINTS.convert, "POST", result.payload),
      );
      if (out.practice || out.skipped) return;
      if (!out.ok) {
        status.textContent = errorText(out.error, "Couldn't make the order. Please try again.");
        return;
      }
      const order = Array.isArray(out.value) ? out.value[0] : out.value;
      notify(`${order?.order_number || "Order"} made.`, "success");
      state.openRequest = "";
      state.view = "orders";
      state.openOrder = order?.id || "";
      await reload();
      if (order) showNotifyPrompt(order, "paid");
    };
    paid.addEventListener("click", () => convert("full"));
    depositBtn.addEventListener("click", () => convert("deposit"));
    closeBtn.addEventListener("click", async () => {
      if (!(await confirmBox("Not going ahead?", `Close request ${r.code}? It will be deleted 7 days after it was sent.`, "Close it"))) return;
      const out = await act(`order-close-${r.id}`, [paid, depositBtn, closeBtn], "Closing the request", () =>
        request(ENDPOINTS.close, "POST", { p_code: r.code }),
      );
      if (out.practice || out.skipped) return;
      if (!out.ok) {
        status.textContent = errorText(out.error, "Couldn't close it. Please try again.");
        return;
      }
      notify(`${r.code} closed.`, "success");
      state.openRequest = "";
      await reload();
    });
    actions.append(paid, depositRow, depositBtn, closeBtn);
    box.append(actions, status);
    return box;
  }

  // ----- orders -----
  function nextStage(o) {
    if (o.stage === "paid") return "baking";
    if (o.stage === "baking") return o.method === "delivery" ? "out_for_delivery" : "ready_for_pickup";
    if (o.stage === "ready_for_pickup" || o.stage === "out_for_delivery") return "delivered";
    return "";
  }
  function previousStage(o) {
    if (o.stage === "baking") return "paid";
    if (o.stage === "ready_for_pickup" || o.stage === "out_for_delivery") return "baking";
    if (o.stage === "delivered") return o.method === "delivery" ? "out_for_delivery" : "ready_for_pickup";
    if (o.stage === "cancelled") return o.stage_before_cancel || "";
    return "";
  }

  function renderOrderList(body, orders, emptyText) {
    const list = el("div", "orders-list");
    if (!orders.length) list.appendChild(el("p", "orders-empty", emptyText));
    orders.forEach((o) => list.appendChild(renderOrderCard(o)));
    body.appendChild(list);
  }

  function renderOrderCard(o) {
    const isOpen = state.openOrder === o.id;
    const card = el("article", `orders-card orders-card--order orders-stage--${o.stage}${isOpen ? " is-open" : ""}`);
    card.dataset.orderId = o.id;
    const head = el("button", "orders-card-head");
    head.type = "button";
    head.setAttribute("aria-expanded", isOpen ? "true" : "false");
    const due = balanceDue(o);
    head.append(
      el("span", "orders-code", o.order_number),
      el("span", `orders-chip orders-chip--${o.stage}`, STAGE_LABELS[o.stage] || o.stage),
      el("span", "orders-who", str(o.customer_name) || "Name removed (privacy)"),
      el(
        "span",
        "orders-meta",
        [dayLabel(o.date_needed), o.method === "delivery" ? `Delivery${o.area ? ` · ${o.area}` : ""}` : "Pickup", naira(orderTotal(o))].join(" · "),
      ),
      el("span", `orders-when${due > 0 && o.stage !== "cancelled" ? " orders-when--due" : ""}`, due > 0 && o.stage !== "cancelled" ? `Balance due ${naira(due)}` : o.payment_type === "deposit" ? "Deposit + balance paid" : "Paid in full"),
    );
    head.addEventListener("click", () => {
      state.openOrder = isOpen ? "" : o.id;
      render();
    });
    card.appendChild(head);
    if (!isOpen) return card;

    const detail = el("div", "orders-card-body");
    detail.appendChild(renderStageButtons(o));
    detail.appendChild(renderTimeline(o));
    detail.appendChild(renderItems(o.items));
    const dl = el("dl", "orders-info");
    infoRow(dl, "Name", o.customer_name);
    infoRow(dl, "Phone", o.phone);
    infoRow(dl, "How", o.method === "delivery" ? "Delivery" : "Pickup");
    infoRow(dl, "Address", o.address);
    infoRow(dl, "Area / landmark", o.area);
    infoRow(dl, "Date needed", o.date_needed ? formatDay(o.date_needed, true) : "");
    infoRow(dl, "Preferred time", o.preferred_time);
    infoRow(dl, "Message on the cake", o.cake_message);
    infoRow(dl, "Customer notes", o.notes);
    infoRow(dl, "Your notes", o.owner_notes);
    infoRow(dl, "Request", o.request_code);
    infoRow(dl, "Final price", naira(o.final_price));
    infoRow(dl, "Delivery fee", money(o.delivery_fee) ? naira(o.delivery_fee) : "");
    infoRow(dl, "Total", naira(orderTotal(o)));
    infoRow(dl, "Paid so far", naira(o.amount_paid));
    if (due > 0) infoRow(dl, "Balance due", naira(due));
    detail.appendChild(dl);
    if (o.personal_cleared_at) detail.appendChild(el("p", "form-help", "Personal details were erased 90 days after this order finished (privacy)."));
    card.appendChild(detail);
    return card;
  }

  function renderTimeline(o) {
    const list = el("ol", "orders-timeline");
    const steps = [
      ["paid", "paid_at"],
      ["baking", "baking_at"],
      [o.method === "delivery" ? "out_for_delivery" : "ready_for_pickup", o.method === "delivery" ? "out_at" : "ready_at"],
      ["delivered", "delivered_at"],
    ];
    steps.forEach(([stage, field]) => {
      const li = el("li", `orders-timeline-step${o[field] ? " is-done" : ""}${o.stage === stage ? " is-current" : ""}`);
      li.append(el("span", "orders-timeline-label", STAGE_LABELS[stage]), el("span", "orders-timeline-time", o[field] ? formatWhen(o[field]) : "—"));
      list.appendChild(li);
    });
    if (o.stage === "cancelled") {
      const li = el("li", "orders-timeline-step is-current is-cancelled");
      li.append(el("span", "orders-timeline-label", "Cancelled"), el("span", "orders-timeline-time", formatWhen(o.cancelled_at)));
      list.appendChild(li);
    }
    return list;
  }

  function renderStageButtons(o) {
    const box = el("div", "orders-stage-box");
    const status = el("p", "orders-form-status");
    status.setAttribute("role", "status");
    const controls = [];
    const next = nextStage(o);
    const prev = previousStage(o);
    const row = el("div", "orders-actions");

    const changeStage = async (stage, { back = false } = {}) => {
      const out = await act(`order-stage-${o.id}`, controls, "Updating the order", () =>
        request(ENDPOINTS.stage, "POST", { p_order_id: o.id, p_stage: stage }),
      );
      if (out.practice || out.skipped) return;
      if (!out.ok) {
        status.textContent = errorText(out.error, "Couldn't change the stage. Please refresh and try again.");
        return;
      }
      const updated = Array.isArray(out.value) ? out.value[0] : out.value;
      notify(`${o.order_number}: ${STAGE_LABELS[stage] || stage}.`, "success");
      if (stage === "delivered" || stage === "cancelled") state.view = state.view === "orders" ? "orders" : state.view;
      await reload();
      // Undoing a mistaken tap never messages the customer.
      if (!back && updated) showNotifyPrompt(updated, stage);
    };

    if (next) {
      const go = button(`${STAGE_LABELS[next]}`, "btn btn-admin orders-big-btn orders-next-btn", next === "delivered" ? "check-double" : next === "baking" ? "fire" : next === "out_for_delivery" ? "truck" : "box");
      go.setAttribute("aria-label", `Move ${o.order_number} to ${STAGE_LABELS[next]}`);
      go.addEventListener("click", () => changeStage(next));
      controls.push(go);
      row.appendChild(go);
    }
    if (o.payment_type === "deposit" && balanceDue(o) > 0 && o.stage !== "cancelled") {
      const bal = button(`Balance paid (${naira(balanceDue(o))})`, "btn btn-secondary orders-big-btn", "money-bill-wave");
      bal.addEventListener("click", async () => {
        if (!(await confirmBox("Balance paid?", `Record that ${firstName(o.customer_name) || "the customer"} paid the balance of ${naira(balanceDue(o))}?`, "Yes, paid"))) return;
        const out = await act(`order-balance-${o.id}`, controls, "Recording the payment", () => request(ENDPOINTS.balance, "POST", { p_order_id: o.id }));
        if (out.practice || out.skipped) return;
        if (!out.ok) {
          status.textContent = errorText(out.error, "Couldn't record it. Please try again.");
          return;
        }
        notify("Balance recorded.", "success");
        await reload();
      });
      controls.push(bal);
      row.appendChild(bal);
    }
    box.appendChild(row);

    const small = el("div", "orders-actions orders-actions--small");
    if (o.tracking_token) {
      const copy = button("Copy tracking link", "btn btn-secondary orders-small-btn", "link");
      copy.addEventListener("click", () => copyText(trackingLink(o), "Tracking link copied."));
      small.appendChild(copy);
      if (o.phone && o.stage !== "cancelled") {
        const again = button("Send the update again", "btn btn-secondary orders-small-btn", "comment");
        again.addEventListener("click", () => showNotifyPrompt(o, o.stage));
        small.appendChild(again);
      }
    }
    if (prev) {
      const label = o.stage === "cancelled" ? `Undo cancel → ${STAGE_LABELS[prev]}` : `Move back to ${STAGE_LABELS[prev]}`;
      const back = button(label, "btn btn-secondary orders-small-btn orders-back-btn", "undo");
      back.addEventListener("click", async () => {
        const question = o.stage === "cancelled" ? `Undo the cancel and put ${o.order_number} back to ${STAGE_LABELS[prev]}?` : `Move ${o.order_number} back to ${STAGE_LABELS[prev]}?`;
        if (!(await confirmBox(o.stage === "cancelled" ? "Undo cancel?" : `Move back to ${STAGE_LABELS[prev]}?`, question, "Yes, move it"))) return;
        changeStage(prev, { back: true });
      });
      controls.push(back);
      small.appendChild(back);
    }
    if (o.stage !== "cancelled" && o.stage !== "delivered") {
      const cancel = button("Cancel order", "btn btn-danger orders-small-btn", "ban");
      cancel.addEventListener("click", async () => {
        if (!(await confirmBox("Cancel this order?", `Cancel ${o.order_number} for ${str(o.customer_name) || "this customer"}? You can undo it afterwards.`, "Cancel order"))) return;
        changeStage("cancelled");
      });
      controls.push(cancel);
      small.appendChild(cancel);
    }
    box.append(small, status);
    return box;
  }

  // ----- what's due -----
  function renderDue(body) {
    const today = lagosToday();
    const tomorrow = addDays(today, 1);
    const weekEnd = addDays(today, 7);
    const active = activeOrders();
    const groups = [
      { title: "Overdue", list: active.filter((o) => o.date_needed && o.date_needed < today), tone: "late" },
      { title: "Today", list: active.filter((o) => o.date_needed === today) },
      { title: "Tomorrow", list: active.filter((o) => o.date_needed === tomorrow) },
      { title: "This week", list: active.filter((o) => o.date_needed > tomorrow && o.date_needed <= weekEnd) },
      { title: "No date", list: active.filter((o) => !o.date_needed) },
    ];
    let any = false;
    groups.forEach((group) => {
      if (!group.list.length && group.title !== "Today" && group.title !== "Tomorrow") return;
      any = any || group.list.length > 0;
      const section = el("section", `orders-due-group${group.tone ? ` orders-due-group--${group.tone}` : ""}`);
      section.appendChild(el("h3", "orders-due-title", `${group.title} (${group.list.length})`));
      if (!group.list.length) {
        section.appendChild(el("p", "orders-empty", "Nothing due."));
      } else {
        const ul = el("ul", "orders-due-list");
        group.list.forEach((o) => {
          const li = el("li", "orders-due-row");
          const open = el("button", "orders-due-open");
          open.type = "button";
          open.append(
            el("span", "orders-code", o.order_number),
            el("span", "orders-who", firstName(o.customer_name) || "—"),
            el("span", `orders-chip orders-chip--${o.stage}`, STAGE_LABELS[o.stage]),
            el("span", "orders-meta", `${group.title === "This week" || group.title === "Overdue" ? `${formatDay(o.date_needed)} · ` : ""}${o.preferred_time ? `${o.preferred_time} · ` : ""}${o.method === "delivery" ? `Delivery${o.area ? ` · ${o.area}` : ""}` : "Pickup"}`),
          );
          open.addEventListener("click", () => {
            state.view = "orders";
            state.openOrder = o.id;
            render();
            doc.querySelector(`[data-order-id="${o.id}"]`)?.scrollIntoView({ block: "start" });
          });
          li.appendChild(open);
          ul.appendChild(li);
        });
        section.appendChild(ul);
      }
      body.appendChild(section);
    });
    if (!any) body.appendChild(el("p", "orders-empty", "No active orders due this week."));
  }

  // ----- add order by hand -----
  function parseItems(text) {
    return str(text)
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 30)
      .map((line) => {
        const match = line.match(/^(\d{1,2})\s*[x×*]\s*(.+)$/i);
        return match
          ? { name: match[2].trim().slice(0, LIMITS.item), qty: Math.min(99, Math.max(1, Number(match[1]))) }
          : { name: line.slice(0, LIMITS.item), qty: 1 };
      });
  }

  function renderAddForm() {
    const form = el("form", "orders-add-form");
    form.noValidate = true;
    form.setAttribute("aria-labelledby", "orders-add-title");
    const title = el("h3", "orders-add-title", "Add an order by hand");
    title.id = "orders-add-title";
    form.appendChild(title);
    form.appendChild(el("p", "form-help", "For customers who only messaged or called, or whose request didn't arrive. If they have a request code, add it so the request closes too."));
    const f = {
      name: textField("orders-add-name", "Customer's name", { max: LIMITS.name, required: true, attrs: { autocomplete: "off" } }),
      phone: textField("orders-add-phone", "Phone (for WhatsApp updates)", { max: LIMITS.phone, type: "tel", attrs: { inputmode: "tel", autocomplete: "off" } }),
      code: textField("orders-add-code", "Request code", { max: 10, help: "Like R-4K7P, from their WhatsApp message.", attrs: { autocomplete: "off", autocapitalize: "characters" } }),
      items: textField("orders-add-items", "What they ordered", { max: 2000, textarea: true, required: true, help: "One item per line. \"2 x Cupcakes\" sets the quantity." }),
      date: textField("orders-add-date", "Date needed", { type: "date", max: 0 }),
      address: textField("orders-add-address", "Delivery address", { max: LIMITS.address }),
      area: textField("orders-add-area", "Area / landmark", { max: LIMITS.area }),
      cake: textField("orders-add-cake", "Message on the cake", { max: LIMITS.cake }),
      notes: textField("orders-add-notes", "Customer notes", { max: LIMITS.notes, textarea: true }),
      owner: textField("orders-add-owner", "Your notes", { max: LIMITS.owner, textarea: true, help: "Only you see these." }),
    };
    const method = el("fieldset", "orders-radio-group");
    method.appendChild(el("legend", null, "Pickup or delivery"));
    const methodInputs = ["pickup", "delivery"].map((value, i) => {
      const label = el("label", "orders-radio");
      const input = el("input");
      input.type = "radio";
      input.name = "orders-add-method";
      input.value = value;
      if (i === 0) input.checked = true;
      label.append(input, doc.createTextNode(` ${value === "pickup" ? "Pickup" : "Delivery"}`));
      method.appendChild(label);
      return input;
    });
    const time = el("div", "form-group orders-field");
    const timeLabel = el("label", null, "Preferred time");
    timeLabel.htmlFor = "orders-add-time";
    const timeSelect = el("select");
    timeSelect.id = "orders-add-time";
    [["", "Any time"], ["Morning", "Morning"], ["Afternoon", "Afternoon"], ["Evening", "Evening"]].forEach(([v, t]) => {
      const opt = el("option", null, t);
      opt.value = v;
      timeSelect.appendChild(opt);
    });
    time.append(timeLabel, timeSelect);
    const price = moneyField("orders-add-price", "Final price (₦)", "");
    const fee = moneyField("orders-add-fee", "Delivery fee (₦)", 0);
    const pay = el("fieldset", "orders-radio-group");
    pay.appendChild(el("legend", null, "Payment"));
    const payInputs = ["full", "deposit"].map((value, i) => {
      const label = el("label", "orders-radio");
      const input = el("input");
      input.type = "radio";
      input.name = "orders-add-pay";
      input.value = value;
      if (i === 0) input.checked = true;
      label.append(input, doc.createTextNode(` ${value === "full" ? "Paid in full" : "Deposit paid"}`));
      pay.appendChild(label);
      return input;
    });
    const deposit = moneyField("orders-add-deposit", "Deposit received (₦)", "");
    const deliveryBits = el("div", "orders-grid");
    deliveryBits.append(f.address.wrap, f.area.wrap);
    const syncMethod = () => {
      const isDelivery = methodInputs[1].checked;
      deliveryBits.hidden = !isDelivery;
      fee.wrap.hidden = !isDelivery;
    };
    const syncPay = () => {
      deposit.wrap.hidden = !payInputs[1].checked;
    };
    methodInputs.forEach((i) => i.addEventListener("change", syncMethod));
    payInputs.forEach((i) => i.addEventListener("change", syncPay));
    syncMethod();
    syncPay();

    const grid1 = el("div", "orders-grid");
    grid1.append(f.name.wrap, f.phone.wrap);
    const grid2 = el("div", "orders-grid");
    grid2.append(f.date.wrap, time);
    const grid3 = el("div", "orders-grid");
    grid3.append(price.wrap, fee.wrap, deposit.wrap);
    const status = el("p", "orders-form-status");
    status.setAttribute("role", "status");
    const save = button("Paid → save the order", "btn btn-admin orders-big-btn", "check");
    save.type = "submit";
    form.append(grid1, f.code.wrap, f.items.wrap, method, deliveryBits, grid2, f.cake.wrap, f.notes.wrap, pay, grid3, f.owner.wrap, save, status);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const items = parseItems(f.items.input.value);
      const isDelivery = methodInputs[1].checked;
      const isDeposit = payInputs[1].checked;
      const code = f.code.input.value.trim().toUpperCase();
      const finalPrice = money(price.input.value);
      const feeValue = isDelivery ? money(fee.input.value || 0) : 0;
      const dep = money(deposit.input.value);
      const problem =
        (f.name.input.value.trim().length < 2 && [f.name.input, "Add the customer's name."]) ||
        (!items.length && [f.items.input, "Add what they ordered (one item per line)."]) ||
        (code && !/^R-[A-HJKMNP-Z2-9]{4}(-\d{1,2})?$/.test(code) && [f.code.input, "A request code looks like R-4K7P. Leave it empty if there isn't one."]) ||
        ((!price.input.value || finalPrice <= 0) && [price.input, "Enter the final price."]) ||
        (isDeposit && (!deposit.input.value || dep <= 0) && [deposit.input, "Enter the deposit they paid."]) ||
        (isDeposit && dep >= add(finalPrice, feeValue) && [deposit.input, "A deposit must be less than the total. If they paid it all, choose Paid in full."]) ||
        null;
      if (problem) {
        status.textContent = problem[1];
        problem[0].focus();
        return;
      }
      status.textContent = "";
      const payload = {
        p_request_code: code || null,
        p_items: items,
        p_name: f.name.input.value.trim(),
        p_phone: f.phone.input.value.trim() || null,
        p_method: isDelivery ? "delivery" : "pickup",
        p_address: isDelivery ? f.address.input.value.trim() || null : null,
        p_area: isDelivery ? f.area.input.value.trim() || null : null,
        p_date: f.date.input.value || null,
        p_time: timeSelect.value || null,
        p_cake: f.cake.input.value.trim() || null,
        p_notes: f.notes.input.value.trim() || null,
        p_final_price: finalPrice,
        p_delivery_fee: feeValue,
        p_payment_type: isDeposit ? "deposit" : "full",
        p_deposit: isDeposit ? dep : null,
        p_owner_notes: f.owner.input.value.trim() || null,
      };
      const out = await act("order-create", [save], "Saving the order", () => request(ENDPOINTS.create, "POST", payload));
      if (out.practice || out.skipped) return;
      if (!out.ok) {
        status.textContent = errorText(out.error, "Couldn't save the order. Please try again.");
        return;
      }
      const order = Array.isArray(out.value) ? out.value[0] : out.value;
      notify(`${order?.order_number || "Order"} saved.`, "success");
      state.adding = false;
      state.view = "orders";
      state.openOrder = order?.id || "";
      await reload();
      if (order) showNotifyPrompt(order, "paid");
    });
    return form;
  }

  // ---------- loading ----------
  async function reload() {
    if (state.loading) return;
    state.loading = true;
    const root = getRoot();
    if (root && !root.firstChild) root.replaceChildren(el("p", "orders-empty", "Loading orders…"));
    try {
      await loadData();
      // The calendar reads booked days again when it's next shown.
      if (state.booked !== false) state.booked = null;
    } catch (error) {
      if (isMissingSql(error)) state.supported = false;
      else if (root) {
        state.loading = false;
        root.replaceChildren(el("p", "orders-missing", "Couldn't load orders. Check the connection and tap Refresh."));
        const retry = button("Refresh", "btn btn-secondary", "sync");
        retry.addEventListener("click", () => reload());
        root.appendChild(retry);
        return;
      }
    } finally {
      state.loading = false;
    }
    render();
  }

  async function loadTab(force = false) {
    if (!force && state.supported && state.root?.isConnected && state.root.firstChild) {
      render();
      // Fresh data in the background each visit.
      reload();
      return true;
    }
    await reload();
    return state.supported !== false;
  }

  // Privacy clean-up (also scheduled by supabase-orders-cron.sql) + badge.
  // Signed in = onAdminReady ran and stop() hasn't since. A new sign-in
  // starts a new session number, so a slow purge from the last one can't
  // start a timer after logout.
  let readySession = 0;
  function onBadgeVisible() {
    if (doc.visibilityState === "visible") refreshBadge();
  }
  async function onAdminReady() {
    if (!state.readyDone) {
      state.readyDone = true;
      const session = ++readySession;
      if (!isPractice()) {
        for (const endpoint of [ENDPOINTS.purgeRequests, ENDPOINTS.purgeOrders]) {
          try {
            await request(endpoint, "POST", {}, { retries: 1, timeout: 15000 });
          } catch {}
          if (session !== readySession) return; // signed out meanwhile
        }
      }
      doc.addEventListener("visibilitychange", onBadgeVisible);
      global.clearInterval(state.badgeTimer);
      state.badgeTimer = global.setInterval(refreshBadge, BADGE_REFRESH_MS);
    }
    await refreshBadge();
  }

  // Logout (admin.js logoutAdmin): no more badge checks until the next
  // sign-in, so a signed-out page makes no requests that can only fail.
  function stop() {
    readySession += 1;
    state.readyDone = false;
    global.clearInterval(state.badgeTimer);
    state.badgeTimer = 0;
    doc.removeEventListener("visibilitychange", onBadgeVisible);
    const badge = doc.getElementById("orders-tab-badge");
    if (badge) {
      badge.textContent = "";
      badge.hidden = true;
    }
  }

  // ---------- Stats tab ----------
  async function loadStats(days) {
    const ids = ["stat-requests", "stat-paid-orders", "stat-conversion", "stat-paid-revenue", "stat-deposits"];
    const set = (id, text) => {
      const node = doc.getElementById(id);
      if (node) node.textContent = text;
    };
    const note = doc.getElementById("stat-deposits-note");
    try {
      const out = await request(`${ENDPOINTS.stats}`, "POST", { p_days: days }, { retries: 2 });
      const s = Array.isArray(out) ? out[0] : out;
      if (!s || typeof s !== "object") throw new Error("empty");
      set("stat-requests", String(Number(s.requests) || 0));
      set("stat-paid-orders", String(Number(s.paid_orders) || 0));
      set("stat-conversion", s.conversion === null || s.conversion === undefined ? "–" : `${Number(s.conversion).toLocaleString("en-NG", { maximumFractionDigits: 1 })}%`);
      set("stat-paid-revenue", naira(s.paid_revenue));
      set("stat-deposits", String(Number(s.deposits_open) || 0));
      if (note) {
        note.textContent =
          Number(s.deposits_open) > 0
            ? `Orders with a deposit still waiting for the balance: ${naira(s.balance_due)} to collect. ${Number(s.deposits_taken) || 0} deposit ${Number(s.deposits_taken) === 1 ? "order" : "orders"} in this period.`
            : `No balances waiting. ${Number(s.deposits_taken) || 0} deposit ${Number(s.deposits_taken) === 1 ? "order" : "orders"} in this period.`;
      }
    } catch (error) {
      ids.forEach((id) => set(id, "–"));
      if (note) note.textContent = isMissingSql(error) ? "Shows once supabase-orders-2-orders.sql has run." : "Couldn't load. Tap Refresh Stats.";
    }
  }

  // ---------- Content tab: customer message templates ----------
  async function loadMessages() {
    const root = doc.getElementById("order-messages-root");
    if (!root) return false;
    root.replaceChildren(el("p", "form-help", "Loading messages…"));
    let row = null;
    try {
      const rows = await request(`${ENDPOINTS.settings}?id=eq.1&select=message_templates`);
      row = Array.isArray(rows) ? rows[0] : null;
      state.supported = state.supported === false ? false : true;
    } catch (error) {
      root.replaceChildren(el("p", "form-help", isMissingSql(error) ? "Customer messages can be edited once supabase-orders-2-orders.sql has run. Until then the default messages are used." : "Couldn't load the messages. Reload the page to try again."));
      return false;
    }
    const saved = row?.message_templates && typeof row.message_templates === "object" ? row.message_templates : {};
    const form = el("form", "order-messages-form");
    form.noValidate = true;
    form.appendChild(
      el(
        "p",
        "form-help",
        "Sent from the \"Let them know?\" box after you mark an order paid or move it on. {name} = their first name, {order} = order number, {link} = their tracking link, {balance} = \"Balance due: ₦…\" when a deposit is still open (empty otherwise). Leave a box empty to use the default.",
      ),
    );
    const inputs = {};
    TEMPLATE_FIELDS.forEach(({ key, label }) => {
      const field = textField(`order-msg-${key}`, label, { max: TEMPLATE_MAX, textarea: true, value: str(saved[key]) });
      field.input.placeholder = DEFAULT_TEMPLATES[key];
      inputs[key] = field.input;
      form.appendChild(field.wrap);
    });
    const status = el("p", "orders-form-status");
    status.setAttribute("role", "status");
    const save = button("Save messages", "btn btn-admin", "save");
    save.type = "submit";
    form.append(save, status);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const next = {};
      for (const { key, label } of TEMPLATE_FIELDS) {
        const value = inputs[key].value.trim();
        if (!value) continue;
        if (key !== "cancelled" && !value.includes("{link}")) {
          status.textContent = `"${label}" needs {link} so the customer can follow the order.`;
          inputs[key].focus();
          return;
        }
        next[key] = value.slice(0, TEMPLATE_MAX);
      }
      const out = await act("order-messages-save", [save], "Saving messages", () =>
        request(`${ENDPOINTS.settings}?id=eq.1`, "PATCH", {
          message_templates: Object.keys(next).length ? next : null,
          updated_at: new Date().toISOString(),
        }),
      );
      if (out.practice || out.skipped) return;
      if (!out.ok) {
        status.textContent = errorText(out.error, "Couldn't save. Please try again.");
        return;
      }
      state.templates = Object.keys(next).length ? next : null;
      status.textContent = "Saved.";
      notify("Customer messages saved.", "success");
    });
    root.replaceChildren(form);
    return true;
  }


  // ---------- calendar (fully booked days) ----------
  // Tap a day to close it on the website's order form (booked_days); tap
  // again to open it. "Max paid orders per day" closes busy days by itself.
  // Only PAID orders count (unpaid requests never do).
  const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  async function loadBooked() {
    try {
      const rows = await request(`${ENDPOINTS.bookedDays}?select=day&order=day.asc&limit=1000`);
      state.booked = new Set((Array.isArray(rows) ? rows : []).map((r) => str(r.day).slice(0, 10)));
    } catch (error) {
      state.booked = isMissingSql(error) ? false : new Set();
    }
  }

  function paidCountByDay() {
    const counts = new Map();
    state.orders.forEach((o) => {
      if (o.stage === "cancelled" || !o.paid_at || !o.date_needed) return;
      counts.set(o.date_needed, (counts.get(o.date_needed) || 0) + 1);
    });
    return counts;
  }

  function renderCalendar(body) {
    if (state.booked === null) {
      body.appendChild(el("p", "form-help", "Loading the calendar…"));
      loadBooked().then(() => {
        if (state.view === "calendar") render();
      });
      return;
    }
    if (state.booked === false) {
      body.appendChild(el("p", "orders-missing", BOOKED_MISSING_MESSAGE));
      return;
    }
    const today = lagosToday();
    const lastDay = addDays(today, 365);
    if (!state.calMonth) state.calMonth = today.slice(0, 7);
    const [year, month] = state.calMonth.split("-").map(Number);
    const counts = paidCountByDay();
    const max = state.maxPerDay;

    body.appendChild(
      el(
        "p",
        "form-help",
        "Tap a day to mark it fully booked: the website's order form won't accept it. Tap again to open it. Only paid orders are counted.",
      ),
    );

    // Month switcher
    const nav = el("div", "orders-cal-nav");
    const monthName = (() => {
      try {
        return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
      } catch {
        return state.calMonth;
      }
    })();
    const shift = (delta) => {
      const d = new Date(Date.UTC(year, month - 1 + delta, 1));
      state.calMonth = d.toISOString().slice(0, 7);
      render();
      doc.querySelector(`.orders-cal-nav [data-step="${delta}"]`)?.focus();
    };
    const prev = button("", "btn btn-secondary btn-small orders-cal-step", "arrow-left");
    prev.dataset.step = "-1";
    prev.setAttribute("aria-label", "Previous month");
    prev.disabled = state.calMonth <= today.slice(0, 7);
    prev.addEventListener("click", () => shift(-1));
    const next = button("", "btn btn-secondary btn-small orders-cal-step", "arrow-right");
    next.dataset.step = "1";
    next.setAttribute("aria-label", "Next month");
    next.disabled = state.calMonth >= lastDay.slice(0, 7);
    next.addEventListener("click", () => shift(1));
    const title = el("h3", "orders-cal-title", monthName);
    title.id = "orders-cal-title";
    title.setAttribute("aria-live", "polite");
    nav.append(prev, title, next);
    body.appendChild(nav);

    const grid = el("div", "orders-cal-grid");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-labelledby", title.id);
    WEEKDAYS.forEach((w) => {
      const head = el("span", "orders-cal-weekday", w);
      head.setAttribute("aria-hidden", "true");
      grid.appendChild(head);
    });
    const first = new Date(Date.UTC(year, month - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Monday first
    for (let i = 0; i < lead; i += 1) grid.appendChild(el("span", "orders-cal-blank"));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = `${state.calMonth}-${String(d).padStart(2, "0")}`;
      const count = counts.get(key) || 0;
      const marked = state.booked.has(key);
      const full = Boolean(max) && count >= max;
      const past = key < today || key > lastDay;
      const cell = el("button", `orders-cal-day${marked ? " is-booked" : ""}${full ? " is-full" : ""}${key === today ? " is-today" : ""}`);
      cell.type = "button";
      cell.dataset.day = key;
      cell.disabled = past;
      cell.setAttribute("aria-pressed", marked ? "true" : "false");
      cell.appendChild(el("span", "orders-cal-num", String(d)));
      if (count) cell.appendChild(el("span", "orders-cal-count", `${count} paid`));
      if (marked) cell.appendChild(el("span", "orders-cal-flag", "Booked"));
      else if (full) cell.appendChild(el("span", "orders-cal-flag", `Full (${count} paid)`));
      const parts = [formatDay(key), count ? `${count} paid ${count === 1 ? "order" : "orders"}` : "no paid orders"];
      if (marked) parts.push("marked fully booked");
      else if (full) parts.push("full (daily limit)");
      cell.setAttribute("aria-label", parts.join(", "));
      cell.addEventListener("click", () => toggleBooked(key, !marked, cell));
      grid.appendChild(cell);
    }
    body.appendChild(grid);
    body.appendChild(renderMaxPerDay());
  }

  async function toggleBooked(day, booked, cell) {
    const out = await act(`booked-${day}`, [cell], booked ? "Marking the day booked" : "Opening the day", () =>
      request(ENDPOINTS.setBooked, "POST", { p_day: day, p_booked: booked }),
    );
    if (out.practice || out.skipped) return;
    if (!out.ok) {
      notify(errorText(out.error, "Couldn't change that day. Please try again."), "error");
      return;
    }
    if (booked) state.booked.add(day);
    else state.booked.delete(day);
    notify(booked ? `${formatDay(day)} is fully booked on the website.` : `${formatDay(day)} is open again.`, "success");
    render();
    doc.querySelector(`.orders-cal-day[data-day="${day}"]`)?.focus();
  }

  function renderMaxPerDay() {
    const box = el("form", "orders-cal-max");
    box.noValidate = true;
    const field = textField("orders-max-per-day", "Max paid orders per day", {
      type: "number",
      max: 0,
      value: state.maxPerDay ? String(state.maxPerDay) : "",
      help: "Days with this many paid orders close on the order form by themselves. Leave empty for no limit.",
      attrs: { min: "1", max: "100", step: "1", inputmode: "numeric" },
    });
    const status = el("p", "orders-form-status");
    status.setAttribute("role", "status");
    const save = button("Save limit", "btn btn-admin", "save");
    save.type = "submit";
    box.append(field.wrap, save, status);
    box.addEventListener("submit", async (event) => {
      event.preventDefault();
      const raw = field.input.value.trim();
      const value = raw === "" ? null : Number(raw);
      if (value !== null && (!Number.isInteger(value) || value < 1 || value > 100)) {
        status.textContent = "Use a whole number from 1 to 100, or leave it empty.";
        field.input.focus();
        return;
      }
      const out = await act("orders-max-per-day", [save], "Saving the limit", () =>
        request(`${ENDPOINTS.settings}?id=eq.1`, "PATCH", { max_paid_per_day: value, updated_at: new Date().toISOString() }),
      );
      if (out.practice || out.skipped) return;
      if (!out.ok) {
        status.textContent = errorText(out.error, "Couldn't save. Please try again.");
        return;
      }
      state.maxPerDay = value;
      notify(value ? `Days close at ${value} paid ${value === 1 ? "order" : "orders"}.` : "No daily limit.", "success");
      render();
    });
    return box;
  }
  state.extraViews.calendar = { render: renderCalendar };

  const api = {
    loadTab,
    onAdminReady,
    loadStats,
    loadMessages,
    reload,
    render,
    // Part 4 (calendar) and the tour plug in here.
    registerView(key, view) {
      state.extraViews[key] = view;
      if (state.root?.isConnected) render();
    },
    getState: () => state,
    stop,
    request,
    act,
    notify,
    el,
    button,
    icon,
    lagosToday,
    addDays,
    formatDay,
    isMissingSql,
    errorText,
    buildStageMessage,
    showNotifyPrompt,
    _test: { waDigits, parseItems, trackingLink, DEFAULT_TEMPLATES },
  };
  global.TBAdminOrders = Object.freeze(api);
})(typeof window !== "undefined" ? window : null);
