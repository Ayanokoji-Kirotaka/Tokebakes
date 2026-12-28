/* ================== track.js ==================
   The customer's order tracking page (track.html?t=<token>).

   Reads ONE thing: get_order_tracking(token), a SECURITY DEFINER RPC that
   returns only safe fields (order number, first name, items, date,
   pickup/delivery + area, totals, balance, stage + times). Never the phone,
   full address or notes. See supabase/supabase-orders-2-orders.sql.

   Live updates: polls that RPC every 30 s while the page is visible, and at
   once when it becomes visible again, gets focus or comes back online. Stops
   when hidden or when the page is left (SPA swap). The site's global
   content signal is not used, so shoppers' tabs never refresh for this.

   createElement + textContent only. No storage keys.
   ============================================== */
(function initTbTrack(global) {
  if (!global || global.TBTrack) return;
  const doc = global.document;

  const RPC = "/rest/v1/rpc/get_order_tracking";
  const POLL_MS = 30000;
  const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
  const FALLBACK_WA = "2347063466822";
  const STAGES = {
    paid: { label: "Paid", mascot: "cheer", line: "Payment received, thank you! Your order is in our queue 🎉" },
    baking: { label: "Baking", mascot: "bake", line: "Your treats are in the oven right now 🧁" },
    ready_for_pickup: { label: "Ready for pickup", mascot: "wave", line: "All ready! Come and collect it whenever suits you 🎂" },
    out_for_delivery: { label: "Out for delivery", mascot: "ride", line: "On its way to you! Keep your phone close 🛵" },
    delivered: { label: "Delivered", mascot: "love", line: "Delivered! We hope you love every bite 💛" },
    cancelled: { label: "Cancelled", mascot: "sad", line: "This order was cancelled. If that's a surprise, message us and we'll sort it out." },
  };

  const state = {
    token: "",
    data: null,
    signature: "",
    timer: 0,
    root: null,
    inFlight: false,
    listening: false,
    extensions: [], // Part 3 (reviews) adds a section here
  };

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  const str = (v) => (v === null || v === undefined ? "" : String(v));
  const money = (v) => (typeof global.toMoney === "function" ? global.toMoney(v, 0) : Number(v) || 0);
  const naira = (v) =>
    `₦${typeof global.formatPrice === "function" ? global.formatPrice(money(v)) : Math.round(money(v)).toLocaleString("en-NG")}`;
  function waNumber() {
    try {
      // script.js (loaded first) holds the shop's number.
      // eslint-disable-next-line no-undef
      if (typeof BUSINESS_PHONE_WAME === "string" && BUSINESS_PHONE_WAME) return BUSINESS_PHONE_WAME;
    } catch {}
    return FALLBACK_WA;
  }
  function waLink(text) {
    return `https://wa.me/${waNumber()}?text=${encodeURIComponent(text)}`;
  }
  function icon(name) {
    if (typeof global.tbIcon === "function") return global.tbIcon(name);
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "tb-icon");
    svg.setAttribute("aria-hidden", "true");
    const use = doc.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", `#tb-i-${name}`);
    svg.appendChild(use);
    return svg;
  }
  function mascot(expression) {
    const slot = el("span", "track-mascot");
    slot.setAttribute("aria-hidden", "true");
    if (global.TBMascot) slot.appendChild(global.TBMascot.draw(expression));
    return slot;
  }
  function formatDay(key) {
    const [y, m, d] = str(key).split("-").map(Number);
    if (!y || !m || !d) return "";
    try {
      return new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
        new Date(Date.UTC(y, m - 1, d)),
      );
    } catch {
      return key;
    }
  }
  function formatTime(iso) {
    const ms = Date.parse(str(iso));
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("en-NG", {
        weekday: "short",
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

  function readToken() {
    try {
      const token = str(new URL(global.location.href).searchParams.get("t")).trim().toLowerCase();
      return TOKEN_PATTERN.test(token) ? token : "";
    } catch {
      return "";
    }
  }

  async function fetchTracking() {
    const cfg = global.SUPABASE_CONFIG;
    if (!cfg?.URL || !cfg?.ANON_KEY) throw new Error("config");
    const response = await fetch(`${cfg.URL}${RPC}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.ANON_KEY,
        Authorization: `Bearer ${cfg.ANON_KEY}`,
      },
      body: JSON.stringify({ p_token: state.token }),
      cache: "no-store",
    });
    // The RPC doesn't exist yet (SQL not run) = the order can't be found.
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return data && typeof data === "object" && data.order_number ? data : null;
  }

  // ---------- views ----------
  function chatButton(text, label = "Chat with us on WhatsApp") {
    const a = el("a", "btn track-chat");
    a.href = waLink(text);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.append(icon("whatsapp"), el("span", null, label));
    return a;
  }

  function renderNotFound() {
    const wrap = el("div", "track-card track-missing");
    const head = el("div", "track-hero");
    head.appendChild(mascot("sad"));
    const text = el("div", "track-hero-text");
    text.append(
      el("h1", "track-title", "We couldn't find this order"),
      el(
        "p",
        "track-line",
        "The link may be incomplete, or it's an older order: tracking links stop working 90 days after an order is finished. Message us and we'll help straight away.",
      ),
    );
    head.appendChild(text);
    wrap.append(head, chatButton("Hi Toke Bakes! I'm trying to follow my order but the tracking link didn't work."));
    const home = el("a", "track-home-link", "Browse our cakes");
    home.href = "index.html";
    wrap.appendChild(home);
    return wrap;
  }

  function renderError() {
    const wrap = el("div", "track-card track-missing");
    const head = el("div", "track-hero");
    head.appendChild(mascot("think"));
    const text = el("div", "track-hero-text");
    text.append(el("h1", "track-title", "We couldn't load your order right now"), el("p", "track-line", "Please check your connection. We'll keep trying."));
    head.appendChild(text);
    const retry = el("button", "btn track-retry", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => refresh(true));
    wrap.append(head, retry, chatButton("Hi Toke Bakes! I'm trying to follow my order."));
    return wrap;
  }

  function timelineSteps(data) {
    const handoff = data.method === "delivery" ? "out_for_delivery" : "ready_for_pickup";
    return [
      { stage: "paid", at: data.paid_at },
      { stage: "baking", at: data.baking_at },
      { stage: handoff, at: data.method === "delivery" ? data.out_at : data.ready_at },
      { stage: "delivered", at: data.delivered_at, label: data.method === "delivery" ? "Delivered" : "Collected" },
    ];
  }

  function renderTimeline(data) {
    const list = el("ol", "track-timeline");
    list.setAttribute("aria-label", "Order progress");
    const steps = timelineSteps(data);
    const currentIndex = steps.findIndex((s) => s.stage === data.stage);
    steps.forEach((step, index) => {
      const done = data.stage !== "cancelled" && currentIndex >= 0 && index < currentIndex;
      const current = index === currentIndex;
      const li = el("li", `track-step${done ? " is-done" : ""}${current ? " is-current" : ""}`);
      if (current) li.setAttribute("aria-current", "step");
      const dot = el("span", "track-dot");
      dot.setAttribute("aria-hidden", "true");
      if (done) dot.textContent = "✓";
      const body = el("span", "track-step-body");
      body.appendChild(el("span", "track-step-label", step.label || STAGES[step.stage].label));
      const when = step.at && (done || current) ? formatTime(step.at) : current ? "" : "Coming up";
      if (when) body.appendChild(el("span", "track-step-time", when));
      if (done) body.appendChild(el("span", "track-sr", " (done)"));
      li.append(dot, body);
      list.appendChild(li);
    });
    return list;
  }

  function detailRow(dl, term, value, className = "") {
    if (value === null || value === undefined || value === "") return;
    const row = el("div", `track-row${className ? ` ${className}` : ""}`);
    row.append(el("dt", null, term), el("dd", null, str(value)));
    dl.appendChild(row);
  }

  function renderOrder(data) {
    const stage = STAGES[data.stage] || STAGES.paid;
    const frag = doc.createDocumentFragment();

    const hero = el("div", `track-card track-hero-card track-stage--${data.stage}`);
    const head = el("div", "track-hero");
    head.appendChild(mascot(stage.mascot));
    const text = el("div", "track-hero-text");
    text.append(
      el("p", "track-eyebrow", `Order ${data.order_number}`),
      el("h1", "track-title", data.first_name ? `Hi ${data.first_name}!` : "Hi there!"),
      el("p", "track-line", stage.line),
    );
    head.appendChild(text);
    hero.appendChild(head);
    if (data.stage === "cancelled") {
      hero.appendChild(el("p", "track-cancelled-note", data.cancelled_at ? `Cancelled ${formatTime(data.cancelled_at)}` : "Cancelled"));
    } else {
      hero.appendChild(renderTimeline(data));
    }
    frag.appendChild(hero);

    const details = el("section", "track-card track-details");
    details.setAttribute("aria-labelledby", "track-details-title");
    const h2 = el("h2", "track-h2", "Your order");
    h2.id = "track-details-title";
    details.appendChild(h2);
    const items = el("ul", "track-items");
    (Array.isArray(data.items) ? data.items : []).forEach((item) => {
      const li = el("li", "track-item");
      const qty = Number(item?.qty) || 1;
      li.appendChild(el("span", "track-item-name", `${qty} × ${str(item?.name) || "Item"}`));
      (Array.isArray(item?.options) ? item.options : []).forEach((line) => li.appendChild(el("span", "track-item-option", str(line))));
      items.appendChild(li);
    });
    details.appendChild(items);
    const dl = el("dl", "track-facts");
    detailRow(dl, data.method === "delivery" ? "Delivery day" : "Pickup day", data.date_needed ? formatDay(data.date_needed) : "");
    detailRow(dl, "Time", data.preferred_time);
    detailRow(dl, "How", data.method === "delivery" ? `Delivery${data.area ? ` to ${data.area}` : ""}` : "Pickup from us");
    detailRow(dl, "Price", naira(data.final_price));
    if (money(data.delivery_fee) > 0) detailRow(dl, "Delivery fee", naira(data.delivery_fee));
    detailRow(dl, "Total", naira(data.total), "track-row--total");
    detailRow(dl, "Paid", naira(data.amount_paid));
    if (money(data.balance_due) > 0 && data.stage !== "cancelled") {
      detailRow(dl, "Balance due", naira(data.balance_due), "track-row--due");
    }
    details.appendChild(dl);
    if (money(data.balance_due) > 0 && data.stage !== "cancelled" && data.stage !== "delivered") {
      details.appendChild(
        el(
          "p",
          "track-balance-note",
          data.method === "delivery"
            ? `Please have the balance of ${naira(data.balance_due)} ready for delivery, or pay it by transfer before.`
            : `Please pay the balance of ${naira(data.balance_due)} when you collect, or by transfer before.`,
        ),
      );
    }
    frag.appendChild(details);

    const help = el("section", "track-card track-help");
    help.append(
      el("p", "track-help-text", "Questions about your order? We're one message away."),
      chatButton(`Hi Toke Bakes! About my order ${data.order_number}:`),
    );
    frag.appendChild(help);
    return frag;
  }

  // Sections (the review form) survive re-renders so typing is never lost.
  function render(data) {
    const root = state.root;
    if (!root) return;
    root.removeAttribute("aria-busy");
    const signature = data ? JSON.stringify(data) : "none";
    if (signature === state.signature && root.firstChild && !root.querySelector(".track-loading")) return;
    state.signature = signature;
    const kept = new Map();
    root.querySelectorAll("[data-track-keep]").forEach((node) => kept.set(node.dataset.trackKeep, node));
    const main = el("div", "track-main");
    if (!data) {
      main.appendChild(renderNotFound());
      doc.title = "Order not found | Toke Bakes";
    } else {
      main.appendChild(renderOrder(data));
      doc.title = `Order ${data.order_number} | Toke Bakes`;
      state.extensions.forEach((ext) => {
        try {
          const node = ext(data, kept.get(ext.key) || null, api);
          if (node) {
            if (ext.key) node.dataset.trackKeep = ext.key;
            // Before the help card.
            const helpCard = main.querySelector(".track-help");
            main.insertBefore(node, helpCard);
          }
        } catch (error) {
          console.error("track extension failed:", error);
        }
      });
    }
    root.replaceChildren(main);
    // Announce a stage change (not the first load).
    const live = doc.getElementById("track-live");
    if (live && data && state.data && state.data.stage !== data.stage) {
      live.textContent = `Update: ${STAGES[data.stage]?.label || data.stage}.`;
    }
    state.data = data;
    root.dispatchEvent(new CustomEvent("track:rendered", { detail: data }));
  }

  async function refresh(force = false) {
    if (!state.root || !state.root.isConnected) {
      stop();
      return;
    }
    if (state.inFlight) return;
    if (!force && doc.visibilityState === "hidden") return;
    state.inFlight = true;
    try {
      const data = await fetchTracking();
      render(data);
    } catch {
      // Keep what's on screen; first load shows the error card.
      if (!state.data && state.root) {
        state.root.removeAttribute("aria-busy");
        state.signature = "";
        state.root.replaceChildren(renderError());
      }
    } finally {
      state.inFlight = false;
      schedule();
    }
  }

  function schedule() {
    global.clearTimeout(state.timer);
    state.timer = 0;
    if (!state.root?.isConnected || !state.token) return;
    if (doc.visibilityState === "hidden") return;
    state.timer = global.setTimeout(() => refresh(), POLL_MS);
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

  function onVisible() {
    if (!state.root?.isConnected) {
      stop();
      return;
    }
    if (doc.visibilityState === "hidden") {
      global.clearTimeout(state.timer);
      return;
    }
    refresh();
  }

  function start() {
    state.root = doc.getElementById("track-root");
    if (!state.root) return;
    if (!doc.getElementById("track-live")) {
      const live = el("p", "track-sr");
      live.id = "track-live";
      live.setAttribute("aria-live", "polite");
      state.root.parentNode.insertBefore(live, state.root.nextSibling);
    }
    state.token = readToken();
    if (!state.token) {
      render(null);
      return;
    }
    if (!state.listening) {
      doc.addEventListener("visibilitychange", onVisible);
      global.addEventListener("focus", onVisible);
      global.addEventListener("online", onVisible);
      state.listening = true;
    }
    refresh(true);
  }

  const api = {
    // ext(data, keptNode, api) -> node | null; ext.key keeps the node.
    addSection(ext) {
      state.extensions.push(ext);
      if (state.data) {
        state.signature = "";
        render(state.data);
      }
    },
    refresh,
    getToken: () => state.token,
    getData: () => state.data,
    el,
    icon,
    mascot,
    waLink,
    POLL_MS,
  };
  global.TBTrack = api;

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})(typeof window !== "undefined" ? window : null);
