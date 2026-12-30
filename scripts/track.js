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

   Reviews (supabase-orders-3-reviews.sql): once the order is delivered the
   page shows "How was it?" (submit_review(token, ...)): saved as pending
   for the owner to approve, one per order. track.html?t=...#review scrolls
   to it. If a review exists (has_review) the page thanks them instead.

   createElement + textContent only. No storage keys.
   ============================================== */
(function initTbTrack(global) {
  if (!global || global.TBTrack) return;
  const doc = global.document;

  const RPC = "/rest/v1/rpc/get_order_tracking";
  const REVIEW_RPC = "/rest/v1/rpc/submit_review";
  const REVIEW_LIMITS = { name: 30, area: 40, quote: 400 };
  const REVIEW_CONSENT = "Toke Bakes can show my first name, area and review on the website";
  const POLL_MS = 30000;
  const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
  // The shop's number: config.js (TB_CONTACT), loaded on every page.
  const FALLBACK_WA = (global.TB_CONTACT && global.TB_CONTACT.WHATSAPP) || "";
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
    extensions: [], // sections added with api.addSection
    reviewDone: false, // sent from this page (before the next poll says so)
    reviewScrolled: false, // #review handled once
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

  function postRpc(path, body) {
    const cfg = global.SUPABASE_CONFIG;
    if (!cfg?.URL || !cfg?.PUBLISHABLE_KEY) return Promise.reject(new Error("config"));
    return fetch(`${cfg.URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...supabaseHeaders(),
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  }

  async function fetchTracking() {
    const response = await postRpc(RPC, { p_token: state.token });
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


  // ---------- review ("How was it?") ----------
  function reviewThanks() {
    const card = el("section", "track-card track-review track-review--thanks");
    card.id = "review";
    card.dataset.reviewState = "thanks";
    card.setAttribute("aria-labelledby", "track-review-title");
    const head = el("div", "track-hero");
    head.appendChild(mascot("love"));
    const text = el("div", "track-hero-text");
    const h2 = el("h2", "track-h2", "Thank you for your review! 💛");
    h2.id = "track-review-title";
    h2.tabIndex = -1;
    text.append(h2, el("p", "track-line", "It means the world to us. We read every one before it goes on the website."));
    head.appendChild(text);
    card.appendChild(head);
    return card;
  }

  function reviewField(id, label, input, hint) {
    const wrap = el("div", "track-field");
    const lab = el("label", "track-label", label);
    lab.htmlFor = id;
    input.id = id;
    wrap.append(lab, input);
    if (hint) {
      const help = el("p", "track-hint", hint);
      help.id = `${id}-hint`;
      input.setAttribute("aria-describedby", help.id);
      wrap.appendChild(help);
    }
    return wrap;
  }

  const charCount = (value) => Array.from(str(value)).length;

  function reviewForm(data) {
    const card = el("section", "track-card track-review");
    card.id = "review";
    card.dataset.reviewState = "form";
    card.setAttribute("aria-labelledby", "track-review-title");
    const h2 = el("h2", "track-h2", "How was it? 🍰");
    h2.id = "track-review-title";
    h2.tabIndex = -1;
    card.append(h2, el("p", "track-review-intro", "Tell us in your own words. It takes 30 seconds."));

    const form = el("form", "track-review-form");
    form.noValidate = true;

    const name = el("input", "track-input");
    name.type = "text";
    name.maxLength = REVIEW_LIMITS.name;
    name.autocomplete = "given-name";
    name.value = str(data.first_name).slice(0, REVIEW_LIMITS.name);
    name.required = true;
    const area = el("input", "track-input");
    area.type = "text";
    area.maxLength = REVIEW_LIMITS.area;
    area.value = str(data.area).slice(0, REVIEW_LIMITS.area);
    area.placeholder = "e.g. Yaba";
    const row = el("div", "track-field-row");
    row.append(
      reviewField("track-review-name", "First name", name),
      reviewField("track-review-area", "Area (optional)", area),
    );
    form.appendChild(row);

    // The product, preselected: the first item that is still on the menu.
    const products = (Array.isArray(data.items) ? data.items : []).filter((item) => item && item.name);
    const select = el("select", "track-input");
    let preselected = false;
    products.forEach((item) => {
      const option = el("option", null, str(item.name));
      option.value = str(item.menu_item_id);
      if (!preselected && item.menu_item_id) {
        option.selected = true;
        preselected = true;
      }
      select.appendChild(option);
    });
    const other = el("option", null, "Something else");
    other.value = "";
    select.appendChild(other);
    if (products.length) form.appendChild(reviewField("track-review-item", "What did you have?", select));

    const quote = el("textarea", "track-input track-textarea");
    quote.rows = 4;
    quote.maxLength = REVIEW_LIMITS.quote;
    quote.required = true;
    quote.placeholder = "What did you love?";
    const quoteField = reviewField("track-review-quote", "Your review", quote);
    const counter = el("p", "track-counter", `0 / ${REVIEW_LIMITS.quote}`);
    counter.setAttribute("aria-live", "polite");
    counter.id = "track-review-count";
    quote.setAttribute("aria-describedby", counter.id);
    quote.addEventListener("input", () => {
      counter.textContent = `${charCount(quote.value)} / ${REVIEW_LIMITS.quote}`;
    });
    quoteField.appendChild(counter);
    form.appendChild(quoteField);

    // Hearts: optional, real radio buttons (keyboard + screen readers).
    const hearts = el("fieldset", "track-hearts");
    hearts.appendChild(el("legend", "track-label", "Hearts (optional)"));
    const heartRow = el("div", "track-heart-row");
    for (let n = 1; n <= 5; n += 1) {
      const label = el("label", "track-heart");
      const radio = el("input");
      radio.type = "radio";
      radio.name = "track-review-rating";
      radio.value = String(n);
      const glyph = el("span", "track-heart-glyph", "♥");
      glyph.setAttribute("aria-hidden", "true");
      label.append(radio, glyph, el("span", "track-sr", `${n} heart${n > 1 ? "s" : ""}`));
      heartRow.appendChild(label);
    }
    const clear = el("button", "track-heart-clear", "No hearts");
    clear.type = "button";
    clear.addEventListener("click", () => {
      heartRow.querySelectorAll("input").forEach((r) => {
        r.checked = false;
      });
      paintHearts();
    });
    const paintHearts = () => {
      const value = Number(heartRow.querySelector("input:checked")?.value) || 0;
      heartRow.querySelectorAll(".track-heart").forEach((label, index) => label.classList.toggle("is-on", index < value));
    };
    heartRow.addEventListener("change", paintHearts);
    hearts.append(heartRow, clear);
    form.appendChild(hearts);

    const consentWrap = el("label", "track-consent");
    const consent = el("input");
    consent.type = "checkbox";
    consent.required = true;
    consent.id = "track-review-consent";
    consentWrap.append(consent, el("span", null, REVIEW_CONSENT));
    form.appendChild(consentWrap);

    // Honeypot (bots fill every field; people never see it).
    const trap = el("input", "track-trap");
    trap.type = "text";
    trap.name = "website";
    trap.tabIndex = -1;
    trap.autocomplete = "off";
    trap.setAttribute("aria-hidden", "true");
    form.appendChild(trap);

    const status = el("p", "track-form-status");
    status.setAttribute("role", "status");
    const send = el("button", "btn track-send", "Send my review");
    send.type = "submit";
    form.append(send, status);

    const fail = (message, field) => {
      status.textContent = message;
      status.classList.add("is-error");
      if (field) field.focus();
    };

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      status.classList.remove("is-error");
      status.textContent = "";
      const nameValue = name.value.trim();
      const quoteValue = quote.value.trim();
      if (!nameValue) return fail("Please add your first name.", name);
      if (!quoteValue) return fail("Please write a few words about your order.", quote);
      if (charCount(quoteValue) > REVIEW_LIMITS.quote) return fail(`Please keep it under ${REVIEW_LIMITS.quote} characters.`, quote);
      if (!consent.checked) return fail("Please tick the box so we can show your review.", consent);
      send.disabled = true;
      status.textContent = "Sending…";
      let result = null;
      try {
        const response = await postRpc(REVIEW_RPC, {
          p_token: state.token,
          p_name: nameValue,
          p_area: area.value.trim() || null,
          p_menu_item_id: products.length ? select.value || null : null,
          p_quote: quoteValue,
          p_rating: Number(heartRow.querySelector("input:checked")?.value) || null,
          p_consent: true,
          p_website: trap.value || null,
        });
        if (response.status === 404) result = { ok: false, error: "closed" };
        else if (!response.ok) throw new Error(`HTTP ${response.status}`);
        else result = await response.json();
      } catch {
        send.disabled = false;
        return fail("We couldn't send it. Please check your connection and try again.");
      }
      send.disabled = false;
      if (result && result.ok) {
        state.reviewDone = true;
        const thanks = reviewThanks();
        thanks.dataset.trackKeep = "review";
        card.replaceWith(thanks);
        thanks.querySelector("h2")?.focus();
        return;
      }
      const messages = {
        consent: "Please tick the box so we can show your review.",
        name: "Please add your first name.",
        quote: "Please write a few words about your order.",
        busy: "Lots of reviews are arriving right now. Please try again in a few minutes.",
        not_delivered: "You can leave a review once your order has arrived.",
        not_found: "We couldn't find this order. Message us and we'll help.",
        closed: "Reviews aren't open just yet. Please message us on WhatsApp instead 💛",
      };
      fail(messages[result?.error] || "Something went wrong. Please try again.");
    });

    card.appendChild(form);
    return card;
  }

  function reviewSection(data, kept) {
    if (!data || data.stage !== "delivered") return null;
    const wantThanks = Boolean(data.has_review) || state.reviewDone;
    if (kept && kept.dataset.reviewState === (wantThanks ? "thanks" : "form")) return kept;
    return wantThanks ? reviewThanks() : reviewForm(data);
  }
  reviewSection.key = "review";
  state.extensions.push(reviewSection);

  // track.html?t=...#review (the "Delivered" message): open at the form.
  function scrollToReviewOnce() {
    if (state.reviewScrolled) return;
    if (global.location.hash !== "#review") return;
    const card = doc.getElementById("review");
    if (!card) return;
    state.reviewScrolled = true;
    const reduce = global.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    const target = card.querySelector("textarea") || card.querySelector("h2");
    try {
      target?.focus({ preventScroll: true });
    } catch {
      target?.focus();
    }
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
    // Moving a kept section blurs it: note the focus (and caret) now,
    // before the sections move, and give them back after.
    const active = doc.activeElement;
    const keepFocus = active && active !== doc.body && root.contains(active) && active.closest("[data-track-keep]") ? active : null;
    const caret = keepFocus && typeof keepFocus.selectionStart === "number" ? [keepFocus.selectionStart, keepFocus.selectionEnd] : null;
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
    if (keepFocus && keepFocus.isConnected) {
      try {
        keepFocus.focus({ preventScroll: true });
        if (caret) keepFocus.setSelectionRange(caret[0], caret[1]);
      } catch {}
    }
    // Announce a stage change (not the first load).
    const live = doc.getElementById("track-live");
    if (live && data && state.data && state.data.stage !== data.stage) {
      live.textContent = `Update: ${STAGES[data.stage]?.label || data.stage}.`;
    }
    state.data = data;
    if (data) scrollToReviewOnce();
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
