/* ================== my-orders.js ==================
   "My orders": the requests and orders THIS device sent or opened, kept in
   ONE localStorage key on the device (nothing about it is stored online):

     toke_bakes_my_orders_v1  {v:1, entries:[...], checkedAt}

   request entry: {kind:"request", code, clientId, items:[{name,qty,price,
     options[]}], total, date, method, createdAt, status:"waiting"|"closed",
     cart:[cart entries, only for "Put these back in my cart" while
     waiting], toastPending, sig, seen}
   order entry: {kind:"order", token, orderNumber, items, total, date,
     method, stage, hasReview, deliveredAt, cancelledAt, savedAt, sig, seen}
   No name, phone, address, area, notes or first name is ever kept here.
   clientId is the private random id the order form made for that request
   (order-form.js buildRequest): with the code it is the only way to ask
   about the request (get_my_request_status, supabase/supabase-my-orders.sql).

   sig = what the entry says now, seen = what the customer last saw. Any
   entry with sig !== seen puts the dot on the header button
   (boot-header.js draws it at first paint, script.js after SPA swaps).

   Loaded only when needed (never on a plain first visit):
   - with the order form (script.js ORDER_FORM_ASSETS), so a send can save;
   - by script.js on idle when the device has waiting requests, active
     orders or a pending "sent" toast (one batch check for the dot);
   - by my-orders.html and track.html (a tracking link saves its order).

   Checks: get_my_request_status (one batch call: requests by code +
   client id, orders by tracking token), at most once per 2 min for the
   header dot; on the My orders page on open, focus and every 60 s while
   visible. get_order_tracking fills an order's details once, when it
   first appears. Publishable key in apikey only (supabaseHeaders()).

   createElement + textContent only.
   API (window.TBMyOrders): addRequest, putBack, showSentToast,
   saveFromTracking, checkUpdates, mount, syncHeader, read, KEY
   ============================================== */
(function initTbMyOrders(global) {
  if (!global || global.TBMyOrders) return;
  const doc = global.document;

  const KEY = "toke_bakes_my_orders_v1";
  const STATUS_RPC = "/rest/v1/rpc/get_my_request_status";
  const TRACK_RPC = "/rest/v1/rpc/get_order_tracking";
  const DAY = 24 * 60 * 60 * 1000;
  const MAX_ENTRIES = 20;
  const POLL_MS = 60 * 1000;
  const HEADER_CHECK_MS = 2 * 60 * 1000;
  const RATE_BACKOFF_MS = 5 * 60 * 1000;
  const TOAST_PENDING_MS = 15 * 60 * 1000;
  // The server deletes a request that didn't become an order after 7 days,
  // and can't tell "never arrived" from "deleted": until then an unknown
  // request still reads "Waiting" (the bakery may be on it in WhatsApp).
  const WAIT_GRACE_MS = 7 * DAY;
  // Never heard back at all (offline for weeks): close it anyway.
  const WAIT_GIVE_UP_MS = 14 * DAY;
  const DELIVERED_KEEP_MS = 30 * DAY;
  const REVIEWED_KEEP_MS = 7 * DAY;
  const CANCELLED_KEEP_MS = 7 * DAY;
  const CODE_RE = /^R-[A-HJKMNP-Z2-9]{4}$/;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const TOKEN_RE = /^[0-9a-f]{64}$/;
  const STAGES = {
    paid: "Paid",
    baking: "Baking",
    ready_for_pickup: "Ready for pickup",
    out_for_delivery: "Out for delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  const FINAL = new Set(["delivered", "cancelled"]);
  const CLOSED_LINE = "This request was closed. Message us on WhatsApp if that's a mistake.";

  const state = {
    root: null,
    timer: 0,
    listening: false,
    inFlight: null,
    unsupported: false, // the RPC isn't there yet (SQL not run): stop asking
    rateUntil: 0,
    shownClosed: new Set(), // closed entries shown during this visit
    announce: "",
  };

  // ---------- small helpers ----------
  const str = (v) => (v === null || v === undefined ? "" : String(v));
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function num(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
  function money(v) {
    if (typeof global.formatPrice === "function") return `₦${global.formatPrice(v)}`;
    return `₦${Math.round(num(v)).toLocaleString("en-NG")}`;
  }
  function clip(v, max) {
    return Array.from(str(v).replace(/[\u0000-\u001F\u007F]/g, " ").trim()).slice(0, max).join("");
  }
  function waNumber() {
    try {
      // eslint-disable-next-line no-undef
      if (typeof BUSINESS_PHONE_WAME === "string" && BUSINESS_PHONE_WAME) return BUSINESS_PHONE_WAME;
    } catch {}
    return (global.TB_CONTACT && global.TB_CONTACT.WHATSAPP) || "";
  }
  function waLink(text) {
    return `https://wa.me/${waNumber()}?text=${encodeURIComponent(text)}`;
  }
  function formatDay(key) {
    const [y, m, d] = str(key).split("-").map(Number);
    if (!y || !m || !d) return "";
    try {
      return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
    } catch {
      return str(key);
    }
  }
  function sigOf(entry) {
    if (entry.kind === "order") return `o:${entry.stage || "paid"}`;
    return `r:${entry.status || "waiting"}`;
  }
  function keyOf(entry) {
    return entry.kind === "order" ? `o:${entry.token}` : `r:${entry.code}:${entry.clientId}`;
  }
  function timeOf(entry) {
    return num(entry.kind === "order" ? entry.savedAt || entry.createdAt : entry.createdAt);
  }
  function cleanItems(items) {
    return (Array.isArray(items) ? items : []).slice(0, 30).map((item) => ({
      name: clip(item?.name, 80) || "Item",
      qty: Math.max(1, Math.min(99, Math.floor(num(item?.qty, 1)))),
      price: Math.max(0, num(item?.price)),
      options: (Array.isArray(item?.options) ? item.options : [])
        .slice(0, 10)
        .map((line) => clip(line, 120))
        .filter(Boolean),
    }));
  }

  // ---------- storage ----------
  // {ok:false} when the browser refuses storage (private modes, blocked
  // site data): the page explains, nothing throws.
  function read() {
    let raw;
    try {
      raw = global.localStorage.getItem(KEY);
    } catch {
      return { ok: false, data: { v: 1, entries: [], checkedAt: 0 } };
    }
    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }
    if (!data || typeof data !== "object" || !Array.isArray(data.entries)) {
      data = { v: 1, entries: [], checkedAt: 0 };
    }
    data.entries = data.entries.filter(
      (e) =>
        e &&
        typeof e === "object" &&
        ((e.kind === "request" && CODE_RE.test(str(e.code)) && UUID_RE.test(str(e.clientId))) ||
          (e.kind === "order" && TOKEN_RE.test(str(e.token)))),
    );
    return { ok: true, data };
  }

  function write(data) {
    data.v = 1;
    data.entries.forEach((e) => {
      e.sig = sigOf(e);
      if (typeof e.seen !== "string") e.seen = e.sig;
    });
    // Newest first, at most MAX_ENTRIES: closed requests and finished
    // orders go first when it's full.
    data.entries.sort((a, b) => timeOf(b) - timeOf(a));
    while (data.entries.length > MAX_ENTRIES) {
      let drop = -1;
      for (let i = data.entries.length - 1; i >= 0; i--) {
        const e = data.entries[i];
        if ((e.kind === "request" && e.status === "closed") || (e.kind === "order" && FINAL.has(e.stage))) {
          drop = i;
          break;
        }
      }
      data.entries.splice(drop === -1 ? data.entries.length - 1 : drop, 1);
    }
    try {
      global.localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  // Read, change, write in one step (another tab may have written since).
  function update(fn) {
    const { ok, data } = read();
    if (!ok) return false;
    const changed = fn(data);
    if (changed === false) return true;
    const saved = write(data);
    syncHeader(data);
    return saved;
  }

  // Delivered: 30 days, or 7 days after the review was first seen.
  // Cancelled: 7 days. Requests never heard of for 14 days: closed.
  function tidy(data, now = Date.now()) {
    let changed = false;
    data.entries = data.entries.filter((e) => {
      if (e.kind === "order") {
        if (e.stage === "delivered") {
          const at = Date.parse(e.deliveredAt) || num(e.savedAt);
          if (at && now - at > DELIVERED_KEEP_MS) return (changed = true) && false;
          if (e.reviewSeenAt && now - num(e.reviewSeenAt) > REVIEWED_KEEP_MS) return (changed = true) && false;
        }
        if (e.stage === "cancelled") {
          const at = Date.parse(e.cancelledAt) || num(e.savedAt);
          if (at && now - at > CANCELLED_KEEP_MS) return (changed = true) && false;
        }
        if (e.hasReview && !e.reviewSeenAt) {
          e.reviewSeenAt = now;
          changed = true;
        }
        return true;
      }
      if (e.status === "waiting" && now - num(e.createdAt) > WAIT_GIVE_UP_MS) {
        e.status = "closed";
        e.cart = null;
        changed = true;
      }
      return true;
    });
    return changed;
  }

  // ---------- header button ----------
  function syncHeader(data) {
    const d = data || read().data;
    const has = d.entries.length > 0;
    const unseen = d.entries.some((e) => e.seen !== sigOf(e));
    doc.querySelectorAll("[data-my-orders-link]").forEach((link) => {
      link.hidden = !has;
      link.toggleAttribute("data-unseen", unseen);
      link.setAttribute("aria-label", unseen ? "My orders, new update" : "My orders");
    });
  }

  // ---------- network ----------
  function postRpc(path, body) {
    const cfg = global.SUPABASE_CONFIG;
    if (!cfg?.URL || !cfg?.PUBLISHABLE_KEY || typeof global.supabaseHeaders !== "function") {
      return Promise.reject(new Error("config"));
    }
    return fetch(`${cfg.URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...global.supabaseHeaders() },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  }

  function toCheck(data) {
    return data.entries.filter(
      (e) => (e.kind === "request" && e.status === "waiting") || (e.kind === "order" && !FINAL.has(e.stage)),
    );
  }

  // One batch call. force: the My orders page (no 2-minute throttle).
  // Resolves true when something changed.
  function checkUpdates({ force = false } = {}) {
    if (state.inFlight) return state.inFlight;
    const { ok, data } = read();
    if (!ok || state.unsupported || Date.now() < state.rateUntil) return Promise.resolve(false);
    if (tidy(data)) {
      write(data);
      syncHeader(data);
    }
    const list = toCheck(data).slice(0, MAX_ENTRIES);
    if (!list.length) return Promise.resolve(false);
    if (!force && Date.now() - num(data.checkedAt) < HEADER_CHECK_MS) return Promise.resolve(false);
    const items = list.map((e) => (e.kind === "order" ? { token: e.token } : { code: e.code, client_id: e.clientId }));
    const keys = list.map(keyOf);
    state.inFlight = postRpc(STATUS_RPC, { p_items: items })
      .then(async (response) => {
        if (response.status === 404) {
          state.unsupported = true;
          return false;
        }
        if (!response.ok) return false;
        const out = await response.json();
        if (out && !Array.isArray(out)) {
          if (out.error === "rate") state.rateUntil = Date.now() + RATE_BACKOFF_MS;
          return false;
        }
        return applyResults(keys, Array.isArray(out) ? out : []);
      })
      .catch(() => false)
      .finally(() => {
        state.inFlight = null;
      });
    return state.inFlight;
  }

  function applyResults(keys, results) {
    let changed = false;
    const fill = [];
    update((data) => {
      data.checkedAt = Date.now();
      const byKey = new Map(data.entries.map((e) => [keyOf(e), e]));
      results.forEach((res) => {
        const key = keys[num(res?.i, -1)];
        const entry = key && byKey.get(key);
        if (!entry || !res) return;
        if (entry.kind === "request") {
          const age = Date.now() - num(entry.createdAt);
          if (res.status === "converted" && TOKEN_RE.test(str(res.tracking_token))) {
            const idx = data.entries.indexOf(entry);
            const existing = data.entries.find((e) => e.kind === "order" && e.token === res.tracking_token);
            if (existing) {
              // The tracking link was opened first: keep that one.
              data.entries.splice(idx, 1);
            } else {
              data.entries[idx] = {
                kind: "order",
                token: res.tracking_token,
                orderNumber: clip(res.order_number, 12),
                items: entry.items,
                total: entry.total,
                date: entry.date,
                method: entry.method,
                stage: STAGES[res.stage] ? res.stage : "paid",
                hasReview: false,
                savedAt: entry.createdAt,
                fromCode: entry.code,
                seen: entry.seen, // "Waiting" was the last thing they saw
                needsDetails: true,
              };
              fill.push(res.tracking_token);
            }
            changed = true;
          } else if (res.status === "not_going_ahead" || ((res.status === "expired" || res.status === "closed") && age > WAIT_GRACE_MS)) {
            if (entry.status !== "closed") {
              entry.status = "closed";
              entry.cart = null;
              changed = true;
            }
          }
        } else if (res.status === "order") {
          const stage = STAGES[res.stage] ? res.stage : entry.stage;
          const hasReview = Boolean(res.has_review);
          if (stage !== entry.stage || hasReview !== Boolean(entry.hasReview)) changed = true;
          entry.stage = stage;
          entry.hasReview = hasReview;
          entry.deliveredAt = res.delivered_at || null;
          entry.cancelledAt = res.cancelled_at || null;
          if (res.order_number) entry.orderNumber = clip(res.order_number, 12);
        } else if (res.status === "closed") {
          // The tracking link no longer works (90-day clean-up).
          data.entries.splice(data.entries.indexOf(entry), 1);
          changed = true;
        }
      });
      tidy(data);
    });
    fillDetails(fill);
    return changed;
  }

  // An order's details (number, items, totals, date) from the tracking
  // RPC, once, when it first shows up from a request.
  function fillDetails(tokens) {
    tokens.slice(0, 5).forEach((token) => {
      postRpc(TRACK_RPC, { p_token: token })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && data.order_number) {
            saveFromTracking(token, data, { markSeen: false });
            if (state.root?.isConnected) render();
          }
        })
        .catch(() => {});
    });
  }

  // ---------- requests ----------
  // Called by script.js inside the send click (before WhatsApp opens).
  // cart: the cart entries that were sent (null for "Order now").
  function addRequest({ code, clientId, items, total, date, method, cart }) {
    if (!CODE_RE.test(str(code)) || !UUID_RE.test(str(clientId))) return null;
    const entry = {
      kind: "request",
      code,
      clientId: str(clientId).toLowerCase(),
      items: cleanItems(items),
      total: Math.max(0, num(total)),
      date: /^\d{4}-\d{2}-\d{2}$/.test(str(date)) ? str(date) : "",
      method: method === "delivery" ? "delivery" : "pickup",
      createdAt: Date.now(),
      status: "waiting",
      cart: Array.isArray(cart) && cart.length ? cart : null,
      toastPending: true,
    };
    entry.seen = sigOf(entry);
    const saved = update((data) => {
      data.entries = data.entries.filter((e) => keyOf(e) !== keyOf(entry));
      data.entries.unshift(entry);
    });
    if (!saved) return null;
    // Back from WhatsApp with the page still alive: the toast is on screen,
    // so it needn't show again on a later load.
    const onBack = () => {
      if (doc.visibilityState !== "visible") return;
      doc.removeEventListener("visibilitychange", onBack);
      clearToastPending(entry.code, entry.clientId);
    };
    doc.addEventListener("visibilitychange", onBack);
    return entry;
  }

  function clearToastPending(code, clientId) {
    update((data) => {
      const e = data.entries.find((x) => x.kind === "request" && x.code === code && x.clientId === clientId);
      if (!e || !e.toastPending) return false;
      e.toastPending = false;
    });
  }

  // "Put these back in my cart": the sent cart lines go back (ahead of
  // anything added since) and the request leaves the list.
  function putBack(code, clientId) {
    const { ok, data } = read();
    if (!ok) return false;
    const entry = data.entries.find(
      (e) => e.kind === "request" && e.code === code && (!clientId || e.clientId === clientId),
    );
    if (!entry || entry.status !== "waiting" || !Array.isArray(entry.cart) || !entry.cart.length) return false;
    if (typeof global.readCart !== "function" || typeof global.saveCart !== "function") return false;
    try {
      global.saveCart(entry.cart.concat(global.readCart()));
    } catch {
      return false;
    }
    update((d) => {
      d.entries = d.entries.filter((e) => keyOf(e) !== keyOf(entry));
    });
    if (typeof global.renderCartOnOrderPage === "function" && doc.getElementById("cart-container")) {
      Promise.resolve(global.renderCartOnOrderPage(false)).catch(() => {});
    }
    if (state.root?.isConnected) render();
    return true;
  }

  function showSentToast(entry) {
    if (!entry || typeof global.showNotification !== "function") return;
    const canUndo = entry.status === "waiting" && Array.isArray(entry.cart) && entry.cart.length > 0;
    const options = {
      icon: "receipt",
      link: { href: "my-orders.html", label: "My orders" },
      onDismiss: () => clearToastPending(entry.code, entry.clientId),
    };
    if (canUndo) {
      options.actionLabel = "Put these back in my cart";
      options.onAction = () => {
        if (putBack(entry.code, entry.clientId)) {
          global.showNotification("Your treats are back in your cart.", "success");
        } else {
          global.showNotification("Those treats couldn't go back in. Please add them again.", "warning");
        }
      };
    } else {
      options.duration = 6000;
    }
    global.showNotification(`Request ${entry.code} sent. Find it in`, "success", options);
  }

  // A page loaded again (not restored) soon after a send: show the card
  // once more, then never again.
  function showPendingToast() {
    const { ok, data } = read();
    if (!ok) return;
    const entry = data.entries.find(
      (e) => e.kind === "request" && e.toastPending && Date.now() - num(e.createdAt) < TOAST_PENDING_MS,
    );
    const stale = data.entries.some((e) => e.toastPending && e !== entry);
    if (stale || entry) {
      update((d) => {
        d.entries.forEach((e) => {
          e.toastPending = false;
        });
      });
    }
    if (entry && !doc.getElementById("my-orders-root")) showSentToast(entry);
  }

  // ---------- orders from a tracking page ----------
  // data: get_order_tracking's answer. first_name is never kept.
  function saveFromTracking(token, data, { markSeen = true } = {}) {
    if (!TOKEN_RE.test(str(token)) || !data || !data.order_number) return false;
    return update((d) => {
      let entry = d.entries.find((e) => e.kind === "order" && e.token === token);
      if (!entry) {
        entry = { kind: "order", token, savedAt: Date.now() };
        d.entries.unshift(entry);
      }
      entry.orderNumber = clip(data.order_number, 12);
      entry.items = cleanItems(data.items);
      entry.total = Math.max(0, num(data.total, entry.total));
      entry.date = /^\d{4}-\d{2}-\d{2}/.test(str(data.date_needed)) ? str(data.date_needed).slice(0, 10) : entry.date || "";
      entry.method = data.method === "delivery" ? "delivery" : "pickup";
      entry.stage = STAGES[data.stage] ? data.stage : entry.stage || "paid";
      entry.hasReview = Boolean(data.has_review);
      entry.deliveredAt = data.delivered_at || null;
      entry.cancelledAt = data.cancelled_at || null;
      delete entry.needsDetails;
      if (markSeen || typeof entry.seen !== "string") entry.seen = sigOf(entry);
      tidy(d);
    });
  }

  function watchTrackingPage() {
    const root = doc.getElementById("track-root");
    if (!root || root.__tbMyOrdersWatch) return;
    root.__tbMyOrdersWatch = true;
    const save = (data) => {
      const token = global.TBTrack?.getToken?.();
      if (token && data && doc.visibilityState !== "hidden") saveFromTracking(token, data);
      else if (token && data) saveFromTracking(token, data, { markSeen: false });
    };
    root.addEventListener("track:rendered", (event) => save(event.detail));
    const now = global.TBTrack?.getData?.();
    if (now) save(now);
  }

  // ---------- the My orders page ----------
  function ensureAsset(tag, url) {
    if (doc.querySelector(`${tag === "link" ? "link" : "script"}[${tag === "link" ? "href" : "src"}="${url}"]`)) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const node = doc.createElement(tag);
      if (tag === "link") {
        node.rel = "stylesheet";
        node.href = url;
      } else {
        node.src = url;
        node.async = true;
      }
      node.addEventListener("load", () => resolve(), { once: true });
      node.addEventListener("error", () => resolve(), { once: true });
      (tag === "link" ? doc.head : doc.body).appendChild(node);
    });
  }

  function mascot(expression) {
    const slot = el("span", "myo-mascot");
    slot.setAttribute("aria-hidden", "true");
    if (global.TBMascot) slot.appendChild(global.TBMascot.draw(expression));
    return slot;
  }

  function itemsSummary(items) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return "";
    const parts = list.slice(0, 2).map((i) => `${num(i.qty, 1)}× ${str(i.name)}`);
    return list.length > 2 ? `${parts.join(", ")} +${list.length - 2} more` : parts.join(", ");
  }

  function metaLine(entry) {
    const bits = [];
    if (entry.date) bits.push(`Needed ${formatDay(entry.date)}`);
    bits.push(entry.method === "delivery" ? "Delivery" : "Pickup");
    return bits.join(" · ");
  }

  function pill(text, tone) {
    const node = el("span", `myo-pill myo-pill--${tone}`, text);
    return node;
  }

  function cardBody(entry, title, pillNode) {
    const head = el("div", "myo-card-head");
    head.append(el("span", "myo-card-title", title), pillNode);
    const body = el("div", "myo-card-body");
    body.appendChild(head);
    const summary = itemsSummary(entry.items);
    if (summary) body.appendChild(el("p", "myo-items", summary));
    const foot = el("p", "myo-meta");
    foot.append(el("span", null, metaLine(entry)), el("strong", "myo-total", money(entry.total)));
    body.appendChild(foot);
    return body;
  }

  function requestCard(entry) {
    const card = el("li", "myo-card myo-card--request");
    if (entry.status === "closed") {
      card.classList.add("is-closed");
      card.appendChild(cardBody(entry, `Request ${entry.code}`, pill("Closed", "closed")));
      const note = el("p", "myo-note");
      note.textContent = CLOSED_LINE;
      const chat = el("a", "myo-chat", "Message us on WhatsApp");
      chat.href = waLink(`Hi Toke Bakes! About my request ${entry.code}…`);
      chat.target = "_blank";
      chat.rel = "noopener noreferrer";
      card.append(note, chat);
      return card;
    }
    card.appendChild(cardBody(entry, `Request ${entry.code}`, pill("Waiting for confirmation", "waiting")));
    const wait = el("div", "myo-wait");
    wait.append(mascot("think"), el("p", null, "We'll confirm it on WhatsApp. It turns into your order here as soon as it's paid."));
    card.appendChild(wait);
    if (Array.isArray(entry.cart) && entry.cart.length) {
      const back = el("button", "myo-putback", "Put these back in my cart");
      back.type = "button";
      back.addEventListener("click", () => {
        back.disabled = true;
        if (putBack(entry.code, entry.clientId)) {
          if (typeof global.showNotification === "function") {
            global.showNotification("Your treats are back in your cart.", "success");
          }
        } else {
          back.disabled = false;
        }
      });
      card.appendChild(back);
    }
    return card;
  }

  function orderCard(entry) {
    const stage = entry.stage || "paid";
    const card = el("li", `myo-card myo-card--order myo-card--${stage}`);
    const link = el("a", "myo-card-link");
    link.href = `track.html?t=${encodeURIComponent(entry.token)}`;
    link.dataset.spa = "off";
    const title = entry.orderNumber ? `Order ${entry.orderNumber}` : "Your order";
    const tone = stage === "cancelled" ? "closed" : stage === "delivered" ? "done" : "active";
    link.appendChild(cardBody(entry, title, pill(STAGES[stage] || "Paid", tone)));
    link.appendChild(el("span", "myo-open", "See tracking"));
    card.appendChild(link);
    if (stage === "delivered" && !entry.hasReview) {
      const review = el("a", "myo-review", "How was it?");
      review.href = `track.html?t=${encodeURIComponent(entry.token)}#review`;
      review.dataset.spa = "off";
      card.appendChild(review);
    }
    return card;
  }

  function render() {
    const root = state.root;
    if (!root || !root.isConnected) return;
    const list = root.querySelector("[data-myo-list]");
    if (!list) return;
    const { ok, data } = read();
    root.removeAttribute("aria-busy");
    if (!ok) {
      const card = el("div", "myo-empty");
      card.append(
        mascot("sad"),
        el("p", "myo-empty-title", "This browser can't remember orders"),
        el("p", null, "It isn't letting us save anything on this device. Use the tracking link we sent you on WhatsApp to follow your order."),
      );
      list.replaceChildren(card);
      return;
    }
    if (!data.entries.length) {
      const card = el("div", "myo-empty");
      const shop = el("a", "btn myo-shop", "See what's popular");
      shop.href = "index.html";
      card.append(
        mascot("wave"),
        el("p", "myo-empty-title", "No orders yet"),
        el("p", null, "When you send an order on WhatsApp, it shows up here so you can follow it."),
        shop,
      );
      list.replaceChildren(card);
      return;
    }
    const ul = el("ul", "myo-list");
    data.entries.forEach((entry) => {
      ul.appendChild(entry.kind === "order" ? orderCard(entry) : requestCard(entry));
    });
    list.replaceChildren(ul);
    // Seen now: the dot goes, closed ones are shown this once.
    if (doc.visibilityState !== "hidden") markSeen();
  }

  function markSeen() {
    update((data) => {
      let changed = false;
      data.entries.forEach((e) => {
        const sig = sigOf(e);
        if (e.seen !== sig) {
          e.seen = sig;
          changed = true;
        }
        if (e.kind === "request" && e.status === "closed" && !e.closedShownAt) {
          e.closedShownAt = Date.now();
          state.shownClosed.add(keyOf(e));
          changed = true;
        }
      });
      return changed;
    });
  }

  function describeChange(before, after) {
    const old = new Map(before.map((e) => [keyOf(e), e]));
    for (const e of after) {
      if (e.kind === "order") {
        const prev = old.get(keyOf(e));
        if (!prev && e.fromCode) return `Request ${e.fromCode} is now order ${e.orderNumber}: ${STAGES[e.stage] || "Paid"}.`;
        if (prev && prev.stage !== e.stage) return `Order ${e.orderNumber}: ${STAGES[e.stage] || e.stage}.`;
      } else if (e.status === "closed" && old.get(keyOf(e))?.status === "waiting") {
        return `Request ${e.code} was closed.`;
      }
    }
    return "";
  }

  async function refresh() {
    if (!state.root?.isConnected) {
      stop();
      return;
    }
    if (doc.visibilityState === "hidden") return;
    const before = read().data.entries;
    const changed = await checkUpdates({ force: true });
    if (changed && state.root?.isConnected) {
      const live = doc.getElementById("myo-live");
      const line = describeChange(before, read().data.entries);
      render();
      if (live && line) live.textContent = `Update: ${line}`;
    }
    schedule();
  }

  function schedule() {
    global.clearTimeout(state.timer);
    state.timer = 0;
    if (!state.root?.isConnected || doc.visibilityState === "hidden") return;
    state.timer = global.setTimeout(refresh, POLL_MS);
  }

  function onVisible() {
    if (!state.root?.isConnected) {
      stop();
      return;
    }
    if (doc.visibilityState === "hidden") {
      global.clearTimeout(state.timer);
      state.timer = 0;
      return;
    }
    render();
    refresh();
  }

  function stop() {
    global.clearTimeout(state.timer);
    state.timer = 0;
    if (state.listening) {
      doc.removeEventListener("visibilitychange", onVisible);
      global.removeEventListener("focus", onVisible);
      global.removeEventListener("online", onVisible);
      state.listening = false;
    }
  }

  function mount() {
    const root = doc.getElementById("my-orders-root");
    if (!root) return false;
    if (state.root === root && state.listening) {
      render();
      return true;
    }
    stop();
    state.root = root;
    state.shownClosed = new Set();
    // Closed requests shown on an earlier visit leave the list now.
    update((data) => {
      const before = data.entries.length;
      data.entries = data.entries.filter((e) => !(e.kind === "request" && e.status === "closed" && e.closedShownAt));
      const tidied = tidy(data);
      return data.entries.length !== before || tidied;
    });
    if (!doc.getElementById("myo-live")) {
      const live = el("p", "myo-sr");
      live.id = "myo-live";
      live.setAttribute("aria-live", "polite");
      root.appendChild(live);
    }
    render();
    // An SPA visit may arrive without the page's styles or Sprinkle.
    Promise.all([
      ensureAsset("link", "styles/my-orders.css"),
      ensureAsset("link", "styles/mascot.css"),
      global.TBMascot ? Promise.resolve() : ensureAsset("script", "scripts/mascot.js"),
    ]).then(() => {
      if (state.root === root) render();
    });
    doc.addEventListener("visibilitychange", onVisible);
    global.addEventListener("focus", onVisible);
    global.addEventListener("online", onVisible);
    state.listening = true;
    refresh();
    return true;
  }

  global.TBMyOrders = Object.freeze({
    KEY,
    read,
    addRequest,
    putBack,
    showSentToast,
    saveFromTracking,
    checkUpdates,
    mount,
    syncHeader,
  });

  // ---------- start ----------
  function start() {
    syncHeader();
    if (doc.getElementById("my-orders-root")) {
      mount();
      return;
    }
    watchTrackingPage();
    showPendingToast();
    checkUpdates();
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})(typeof window !== "undefined" ? window : null);
