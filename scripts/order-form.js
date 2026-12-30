/* ================== order-form.js ==================
   The friendly order form inside the order sheet (script.js initBottomSheet).
   Loaded on demand by script.js loadOrderFormAssets() when the sheet opens
   (or warmed up when a customer points at an order button), never on first
   paint, so the home page doesn't pay for it.

   PRIVACY: what the customer types goes into the wa.me message they send,
   and, when they tap send, into a REQUEST saved in the background by
   script.js (submitOrderRequestInBackground -> submit_order_request RPC,
   admin-only table, deleted after 7 days unless it becomes an order; see
   privacy.html). If they tick "Remember my details", name, phone and
   address also go into ONE localStorage key on their own device:
     toke_bakes_order_details_v1  {"v":1,"name","phone","address","area"}
   Nothing here calls Supabase itself, apart from reading the fully booked
   dates (ctx.loadUnavailableDates). script.js keeps logging
   order_submitted exactly as before (order_key from the item-only message).

   REQUEST CODE: prepareSend makes a short code on the device, at once
   (R-4K7P: 4 characters, no 0/O/1/I/L), puts "Request R-4K7P" in the
   message and returns the request payload. Sending the same details again
   reuses the code and client id, so the database stores it once.

   Built with createElement + textContent only (no innerHTML).

   API (window.TBOrderForm):
     mount(panel, prepared, ctx)  build the form in panel's .order-form-slot,
                                  or reuse it (typed values survive a close)
     prepareSend() -> {ok:false} after showing errors, or
                      {ok:true, url, request}  (request = RPC payload)
     celebrate(fromEl)            sprinkle burst + cheering mascot
   ctx: { noticeDays, formatPrice, itemMessageLines, itemOptionLines,
          waPhone, requestSend, loadUnavailableDates }
   loadUnavailableDates() -> Promise<["YYYY-MM-DD", ...]>: fully booked days
   (get_unavailable_dates). Checked when the date changes and on send; if
   it fails, no day is blocked.
   ==================================================== */
(function initTbOrderForm(global) {
  if (!global || global.TBOrderForm) return;
  const doc = global.document;

  const REMEMBER_KEY = "toke_bakes_order_details_v1";
  const URL_BUDGET = 4000;
  const LAGOS_OFFSET_MS = 60 * 60 * 1000; // UTC+1, no daylight saving
  const LIMITS = { name: 60, phone: 24, address: 160, area: 80, cake: 80, notes: 300 };
  // Request codes: no 0/O, 1/I/L (easy to misread in a chat).
  const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const TIMES = [
    { value: "", label: "Any time" },
    { value: "Morning", label: "Morning" },
    { value: "Afternoon", label: "Afternoon" },
    { value: "Evening", label: "Evening" },
  ];

  const state = {
    panel: null,
    form: null,
    prepared: null,
    ctx: null,
    els: {},
    touched: new Set(),
    expression: "",
    minDate: "",
    maxDate: "",
    // Fully booked days (Lagos "YYYY-MM-DD"), from ctx.loadUnavailableDates.
    unavailable: new Set(),
    // The last request sent: same details again = same code + client id.
    lastSend: null,
  };

  // ---------- small helpers ----------
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  // Cut by whole characters (code points), never inside an emoji: half a
  // surrogate pair makes encodeURIComponent throw.
  // Array.from splits by code point; a lone surrogate comes out as its own
  // 1-unit item and is dropped. (No regex lookbehind: older iOS Safari
  // can't parse it.)
  function chars(text) {
    return Array.from(String(text ?? "")).filter((ch) => {
      const code = ch.charCodeAt(0);
      return !(ch.length === 1 && code >= 0xd800 && code <= 0xdfff);
    });
  }

  function sliceChars(text, max) {
    return chars(text).slice(0, Math.max(0, max)).join("");
  }

  function clean(value, max) {
    return sliceChars(
      String(value ?? "")
        .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
        .trim(),
      max,
    );
  }

  function oneLine(value, max) {
    return clean(value, max).replace(/\s+/g, " ");
  }

  function motionAllowed() {
    return !(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  // ---------- request code ----------
  function randomIndex(max) {
    const cryptoObj = global.crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
      // Rejection sampling keeps every character equally likely.
      const limit = 256 - (256 % max);
      const buf = new Uint8Array(1);
      for (let guard = 0; guard < 64; guard++) {
        cryptoObj.getRandomValues(buf);
        if (buf[0] < limit) return buf[0] % max;
      }
    }
    return Math.floor(Math.random() * max);
  }

  function makeRequestCode() {
    let code = "R-";
    for (let i = 0; i < 4; i++) code += CODE_ALPHABET[randomIndex(CODE_ALPHABET.length)];
    return code;
  }

  function makeClientId() {
    const cryptoObj = global.crypto;
    if (cryptoObj && typeof cryptoObj.randomUUID === "function") return cryptoObj.randomUUID();
    const hex = [];
    for (let i = 0; i < 16; i++) hex.push(randomIndex(256));
    hex[6] = (hex[6] & 0x0f) | 0x40;
    hex[8] = (hex[8] & 0x3f) | 0x80;
    const h = hex.map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  // ---------- phone ----------
  // Nigerian numbers in any common shape -> "+234 803 123 4567". Other
  // international numbers (+44…) are accepted as typed. null = not a number.
  function normalizePhone(raw) {
    let value = String(raw ?? "").trim().replace(/[\s\-().]/g, "");
    if (!value) return null;
    if (value.startsWith("00")) value = `+${value.slice(2)}`;
    let local = null;
    let match = value.match(/^\+?234(\d{10})$/);
    if (match) local = match[1];
    if (!local && (match = value.match(/^0(\d{10})$/))) local = match[1];
    if (!local && /^[789][01]\d{8}$/.test(value)) local = value;
    if (local) {
      if (!/^[789]\d{9}$/.test(local)) return null;
      return `+234 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
    }
    if (/^\+\d{8,15}$/.test(value) && !value.startsWith("+234")) {
      return oneLine(raw, LIMITS.phone);
    }
    return null;
  }

  // ---------- dates (Lagos calendar days as "YYYY-MM-DD") ----------
  function lagosToday() {
    return new Date(Date.now() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
  }

  function addDays(key, days) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }

  function formatDateKey(key) {
    const [y, m, d] = String(key).split("-").map(Number);
    if (!y || !m || !d) return String(key);
    try {
      return new Intl.DateTimeFormat("en-NG", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(y, m - 1, d)));
    } catch {
      return key;
    }
  }

  // ---------- remember me (this device only) ----------
  function readRemembered() {
    try {
      const parsed = JSON.parse(global.localStorage.getItem(REMEMBER_KEY));
      if (!parsed || typeof parsed !== "object") return null;
      const saved = {
        name: oneLine(parsed.name, LIMITS.name),
        phone: oneLine(parsed.phone, LIMITS.phone),
        address: oneLine(parsed.address, LIMITS.address),
        area: oneLine(parsed.area, LIMITS.area),
      };
      return saved.name || saved.phone || saved.address || saved.area ? saved : null;
    } catch {
      return null;
    }
  }

  function writeRemembered(details) {
    try {
      global.localStorage.setItem(REMEMBER_KEY, JSON.stringify({ v: 1, ...details }));
    } catch {}
  }

  function forgetRemembered() {
    try {
      global.localStorage.removeItem(REMEMBER_KEY);
    } catch {}
  }

  // ---------- building the form ----------
  function hintAndError(id, hintText) {
    const hint = el("small", "of-hint", hintText || "");
    hint.id = `${id}-hint`;
    if (!hintText) hint.hidden = true;
    const error = el("p", "of-error");
    error.id = `${id}-error`;
    error.hidden = true;
    return { hint, error };
  }

  function buildField({ key, id, label, hint, optional, type = "text", textarea, max, attrs = {} }) {
    const wrap = el("div", "of-field");
    wrap.dataset.field = key;
    const labelEl = el("label", "of-label", label);
    labelEl.htmlFor = id;
    if (optional) labelEl.appendChild(el("span", "of-optional", "optional"));
    const input = el(textarea ? "textarea" : "input", "of-input");
    input.id = id;
    input.name = key;
    if (!textarea) input.type = type;
    if (max) input.maxLength = max;
    Object.entries(attrs).forEach(([name, value]) => input.setAttribute(name, value));
    if (!optional) {
      input.required = true;
      input.setAttribute("aria-required", "true");
    }
    const { hint: hintEl, error } = hintAndError(id, hint);
    wrap.append(labelEl, input, hintEl, error);
    state.els[key] = { wrap, input, hint: hintEl, error, controls: [input] };
    describe(key);
    return wrap;
  }

  function buildChoiceGroup({ key, legend, name, options, cardStyle, optional, hint }) {
    const fieldset = el("fieldset", cardStyle ? "of-choice of-choice--cards" : "of-choice of-choice--chips");
    fieldset.dataset.field = key;
    const legendEl = el("legend", "of-label", legend);
    if (optional) legendEl.appendChild(el("span", "of-optional", "optional"));
    fieldset.appendChild(legendEl);
    const row = el("div", cardStyle ? "of-cards" : "of-chips");
    const controls = [];
    options.forEach((option, index) => {
      const label = el("label", cardStyle ? "of-card" : "of-chip");
      const input = el("input", "of-choice-input");
      input.type = "radio";
      input.name = name;
      input.value = option.value;
      input.id = `${name}-${index}`;
      if (!optional) input.setAttribute("aria-required", "true");
      if (option.checked) input.checked = true;
      const body = el("span", cardStyle ? "of-card-body" : "of-chip-body");
      if (cardStyle) {
        body.append(el("span", "of-card-title", option.label), el("span", "of-card-sub", option.sub));
      } else {
        body.textContent = option.label;
      }
      label.append(input, body);
      row.appendChild(label);
      controls.push(input);
    });
    fieldset.appendChild(row);
    const { hint: hintEl, error } = hintAndError(`of-${key}`, hint);
    fieldset.append(hintEl, error);
    state.els[key] = { wrap: fieldset, input: controls[0], hint: hintEl, error, controls };
    describe(key);
    return fieldset;
  }

  function describe(key) {
    const entry = state.els[key];
    if (!entry) return;
    const ids = [];
    if (!entry.hint.hidden && entry.hint.textContent) ids.push(entry.hint.id);
    if (!entry.error.hidden) ids.push(entry.error.id);
    entry.controls.forEach((control) => {
      if (ids.length) control.setAttribute("aria-describedby", ids.join(" "));
      else control.removeAttribute("aria-describedby");
    });
  }

  function buildForm() {
    state.els = {};
    const form = el("form", "of-form");
    form.noValidate = true;
    form.setAttribute("aria-label", "Your details");

    const saved = el("p", "of-saved");
    saved.hidden = true;
    saved.append(el("span", null, "Saved on this device. Not you? "));
    const clearBtn = el("button", "of-link-btn", "Clear");
    clearBtn.type = "button";
    saved.appendChild(clearBtn);
    state.els.saved = saved;
    state.els.clearBtn = clearBtn;

    const grid = el("div", "of-grid");
    grid.append(
      buildField({
        key: "name",
        id: "of-name",
        label: "Your name",
        hint: "So we know who the treats are for.",
        max: LIMITS.name,
        attrs: { autocomplete: "name", autocapitalize: "words", enterkeyhint: "next" },
      }),
      buildField({
        key: "phone",
        id: "of-phone",
        label: "Phone number",
        hint: "We'll message you here to confirm. 080…, +234… are fine.",
        type: "tel",
        max: LIMITS.phone,
        attrs: { autocomplete: "tel", inputmode: "tel", enterkeyhint: "next" },
      }),
    );

    const method = buildChoiceGroup({
      key: "method",
      legend: "How would you like it?",
      name: "of-method",
      cardStyle: true,
      options: [
        { value: "pickup", label: "Pickup", sub: "Collect it from us" },
        { value: "delivery", label: "Delivery", sub: "We bring it to you" },
      ],
    });

    const delivery = el("div", "of-delivery");
    delivery.hidden = true;
    delivery.append(
      buildField({
        key: "address",
        id: "of-address",
        label: "Delivery address",
        hint: "Street, house number and town.",
        max: LIMITS.address,
        attrs: { autocomplete: "street-address", enterkeyhint: "next" },
      }),
      buildField({
        key: "area",
        id: "of-area",
        label: "Area / landmark",
        hint: "Anything that helps our rider find you.",
        optional: true,
        max: LIMITS.area,
        attrs: { enterkeyhint: "next" },
      }),
      el("p", "of-fee-note", "Delivery fee is confirmed on WhatsApp."),
    );
    state.els.delivery = delivery;

    const whenGrid = el("div", "of-grid");
    whenGrid.append(
      buildField({
        key: "date",
        id: "of-date",
        label: "Date you need it",
        hint: "",
        type: "date",
      }),
      buildChoiceGroup({
        key: "time",
        legend: "Preferred time",
        name: "of-time",
        optional: true,
        options: TIMES.map((t, i) => ({ ...t, checked: i === 0 })),
      }),
    );

    const extras = el("div", "of-extras");
    extras.append(
      buildField({
        key: "cake",
        id: "of-cake",
        label: "Message on the cake",
        hint: "Short and sweet, like “Happy birthday Tolu!”",
        optional: true,
        max: LIMITS.cake,
        attrs: { enterkeyhint: "next" },
      }),
      buildField({
        key: "notes",
        id: "of-notes",
        label: "Allergies or notes",
        hint: "Anything we should know?",
        optional: true,
        textarea: true,
        max: LIMITS.notes,
        attrs: { rows: "3" },
      }),
    );

    const remember = el("label", "of-remember");
    const rememberBox = el("input", "of-remember-input");
    rememberBox.type = "checkbox";
    rememberBox.id = "of-remember";
    remember.append(
      rememberBox,
      el("span", null, "Remember my details on this device"),
    );
    state.els.remember = rememberBox;
    const rememberHint = el("small", "of-hint of-remember-hint", "Only your name, phone and address, kept on this device.");
    rememberHint.id = "of-remember-hint";
    rememberBox.setAttribute("aria-describedby", rememberHint.id);

    // Room for a later payment step (transfer details). Not built yet.
    const paymentSlot = el("div", "order-form-payment-slot");
    paymentSlot.hidden = true;

    const status = el("p", "of-status");
    status.id = "of-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    state.els.status = status;

    // Sprinkle's line, right above the send button: what happens next.
    const sendNote = el("div", "of-send-note");
    const sendMascot = el("span", "of-send-note-mascot");
    sendMascot.setAttribute("aria-hidden", "true");
    if (global.TBMascot) sendMascot.appendChild(global.TBMascot.draw("wave"));
    sendNote.append(
      sendMascot,
      el(
        "p",
        "of-send-note-text",
        "Tap send and your order goes to us on WhatsApp. We'll reply to confirm the details and price 💛",
      ),
    );

    // Honeypot: people never see or fill it; bots that fill every field
    // send it along and the database quietly stores nothing.
    const trapWrap = el("div", "of-trap");
    trapWrap.setAttribute("aria-hidden", "true");
    const trap = el("input");
    trap.type = "text";
    trap.name = "website";
    trap.tabIndex = -1;
    trap.autocomplete = "off";
    trapWrap.appendChild(trap);
    state.els.trap = trap;

    // An invisible submit so Enter in a field sends (handled in onSubmit).
    const hiddenSubmit = el("button", "of-hidden-submit");
    hiddenSubmit.type = "submit";
    hiddenSubmit.tabIndex = -1;
    hiddenSubmit.setAttribute("aria-hidden", "true");

    form.append(saved, grid, method, delivery, whenGrid, extras, remember, rememberHint, paymentSlot, status, sendNote, trapWrap, hiddenSubmit);
    wireForm(form);
    return form;
  }

  // ---------- reading + validating ----------
  function read() {
    const e = state.els;
    const method = e.method.controls.find((c) => c.checked)?.value || "";
    const time = e.time.controls.find((c) => c.checked)?.value || "";
    return {
      name: oneLine(e.name.input.value, LIMITS.name),
      phoneRaw: e.phone.input.value,
      method,
      address: oneLine(e.address.input.value, LIMITS.address),
      area: oneLine(e.area.input.value, LIMITS.area),
      date: String(e.date.input.value || "").trim(),
      time,
      cake: oneLine(e.cake.input.value, LIMITS.cake),
      notes: clean(e.notes.input.value, LIMITS.notes).replace(/\n{3,}/g, "\n\n"),
    };
  }

  function check(key, data) {
    switch (key) {
      case "name":
        if (!data.name) return "Please tell us your name so we know who it's for.";
        if (data.name.length < 2) return "Could you give us a little more of your name?";
        return "";
      case "phone":
        if (!String(data.phoneRaw).trim()) return "We'll need your phone number so we can confirm 😊";
        if (!normalizePhone(data.phoneRaw)) return "That number doesn't look quite right. Try 080… or +234…";
        return "";
      case "method":
        return data.method ? "" : "Pickup or delivery? Just pick one.";
      case "address":
        if (data.method !== "delivery") return "";
        if (!data.address) return "Where should we bring it? An address helps our rider find you.";
        if (data.address.length < 5) return "Could you add a bit more to the address?";
        return "";
      case "date": {
        if (!data.date) return "Which day should it be ready?";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return "Please choose a date from the calendar.";
        if (data.date < state.minDate) {
          return state.ctx?.noticeDays
            ? `We need about ${noticeText(state.ctx.noticeDays)}' notice, so the earliest is ${formatDateKey(state.minDate)}.`
            : "That day has already passed. Please pick today or later.";
        }
        if (data.date > state.maxDate) return "That's a long way off! Please pick a date within the next year.";
        if (state.unavailable.has(data.date)) return BOOKED_MESSAGE;
        return "";
      }
      default:
        return "";
    }
  }

  const CHECKED = ["name", "phone", "method", "address", "date"];
  const BOOKED_MESSAGE = "We're all booked up that day 🧁 Pick another, or message us for anything urgent.";
  const isBookedDate = () => state.unavailable.has(String(state.els.date?.input.value || "").trim());

  function noticeText(days) {
    return days === 1 ? "1 day" : `${days} days`;
  }

  function showError(key, message) {
    const entry = state.els[key];
    if (!entry) return;
    entry.error.textContent = message;
    entry.error.hidden = !message;
    entry.wrap.classList.toggle("has-error", Boolean(message));
    entry.controls.forEach((control) => {
      if (message) control.setAttribute("aria-invalid", "true");
      else control.removeAttribute("aria-invalid");
    });
    describe(key);
  }

  function validate({ keys = CHECKED, onlyTouched = false } = {}) {
    const data = read();
    const problems = [];
    keys.forEach((key) => {
      const message = check(key, data);
      if (message) problems.push(key);
      if (!onlyTouched || state.touched.has(key)) showError(key, message);
    });
    return { data, problems };
  }

  function isAllValid() {
    const data = read();
    return CHECKED.every((key) => !check(key, data));
  }

  // ---------- mascot ----------
  function setMascot(expression) {
    const slot = state.panel?.querySelector(".sheet-mascot");
    if (!slot || !global.TBMascot) return;
    if (state.expression === expression && slot.firstChild) return;
    state.expression = expression;
    slot.replaceChildren(global.TBMascot.draw(expression));
  }

  function refreshMascot() {
    setMascot(isAllValid() ? "cheer" : state.touched.size ? "point" : "wave");
  }

  // ---------- behaviour ----------
  function toggleDelivery() {
    const isDelivery = state.els.method.controls.some((c) => c.checked && c.value === "delivery");
    state.els.delivery.hidden = !isDelivery;
    if (!isDelivery) showError("address", "");
  }

  function applyRemembered(saved) {
    const e = state.els;
    if (!saved) {
      e.saved.hidden = true;
      return;
    }
    if (saved.name && !e.name.input.value) e.name.input.value = saved.name;
    if (saved.phone && !e.phone.input.value) e.phone.input.value = saved.phone;
    if (saved.address && !e.address.input.value) e.address.input.value = saved.address;
    if (saved.area && !e.area.input.value) e.area.input.value = saved.area;
    e.remember.checked = true;
    e.saved.hidden = false;
  }

  function wireForm(form) {
    const e = state.els;
    const fieldKeyOf = (target) => target?.closest?.("[data-field]")?.dataset.field || "";

    form.addEventListener("input", (event) => {
      const key = fieldKeyOf(event.target);
      if (key && state.touched.has(key)) validate({ keys: [key] });
      refreshMascot();
    });

    form.addEventListener("change", (event) => {
      const key = fieldKeyOf(event.target);
      if (key === "method") {
        state.touched.add("method");
        toggleDelivery();
        validate({ keys: ["method"] });
      }
      if (key === "date") {
        state.touched.add("date");
        validate({ keys: ["date"] });
      }
      refreshMascot();
      if (key === "date" && isBookedDate()) setMascot("think");
    });

    form.addEventListener("focusout", (event) => {
      const key = fieldKeyOf(event.target);
      if (!key || key === "method" || key === "time") return;
      // Tidy the phone into its display shape once they leave the field.
      if (key === "phone") {
        const formatted = normalizePhone(e.phone.input.value);
        if (formatted) e.phone.input.value = formatted;
      }
      if (event.target.value || state.touched.has(key)) {
        state.touched.add(key);
        validate({ keys: [key] });
      }
      refreshMascot();
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (typeof state.ctx?.requestSend === "function") state.ctx.requestSend();
    });

    e.clearBtn.addEventListener("click", () => {
      forgetRemembered();
      ["name", "phone", "address", "area"].forEach((key) => {
        e[key].input.value = "";
        state.touched.delete(key);
        showError(key, "");
      });
      e.remember.checked = false;
      e.saved.hidden = true;
      e.status.textContent = "Cleared. Nothing is saved on this device now.";
      refreshMascot();
      e.name.input.focus();
    });
  }

  function updateForOrder(prepared, ctx) {
    const e = state.els;
    const today = lagosToday();
    const notice = Number.isFinite(ctx?.noticeDays) && ctx.noticeDays > 0 ? Math.round(ctx.noticeDays) : 0;
    state.minDate = notice ? addDays(today, notice) : today;
    state.maxDate = addDays(today, 365);
    e.date.input.min = state.minDate;
    e.date.input.max = state.maxDate;
    e.date.hint.textContent = notice
      ? `We need about ${noticeText(notice)}' notice, so the earliest is ${formatDateKey(state.minDate)}.`
      : "Pick the day you'd like it ready.";
    e.date.hint.hidden = false;
    describe("date");

    const hasItemMessage = (prepared?.items || []).some((item) => item && item.custom_message);
    e.cake.hint.textContent = hasItemMessage
      ? "Already added on the product: you can leave this empty."
      : "Short and sweet, like “Happy birthday Tolu!”";
    describe("cake");
    if (state.touched.has("date")) validate({ keys: ["date"] });
    loadUnavailable(ctx);
  }

  // Booked days arrive after the form shows: re-check a date already chosen.
  function loadUnavailable(ctx) {
    if (typeof ctx?.loadUnavailableDates !== "function") return;
    let pending;
    try {
      pending = Promise.resolve(ctx.loadUnavailableDates());
    } catch {
      return;
    }
    pending
      .then((dates) => {
        state.unavailable = new Set((Array.isArray(dates) ? dates : []).map((d) => String(d).slice(0, 10)));
        if (!state.form || !state.els.date) return;
        if (state.touched.has("date") || isBookedDate()) {
          state.touched.add("date");
          validate({ keys: ["date"] });
          refreshMascot();
          if (isBookedDate()) setMascot("think");
        }
      })
      .catch(() => {});
  }

  // ---------- message ----------
  function buildMessage(prepared, data, phone, notes, cake, code) {
    const ctx = state.ctx;
    const money = (value) => `₦${ctx.formatPrice(value)}`;
    const lines = ["Hello Toke Bakes! 🎂"];
    if (code) lines.push(`Request ${code}`);
    lines.push("I'd love to place this order:");
    (prepared.items || []).forEach((item) => {
      lines.push("", ...ctx.itemMessageLines(item));
    });
    lines.push("", `Order total: ${money(prepared.orderTotal)}`, "");
    lines.push(`Name: ${data.name}`, `Phone: ${phone}`);
    if (data.method === "delivery") {
      lines.push(`Delivery: ${data.address}`);
      if (data.area) lines.push(`Area / landmark: ${data.area}`);
    } else {
      lines.push("Pickup: I'll collect it");
    }
    lines.push(`Date needed: ${formatDateKey(data.date)}`);
    if (data.time) lines.push(`Preferred time: ${data.time}`);
    if (cake) lines.push(`Message on the cake: ${cake}`);
    if (notes) lines.push(`Notes: ${notes}`);
    lines.push(
      "",
      data.method === "delivery"
        ? "Delivery fee to be confirmed. Please confirm availability and payment. Thank you!"
        : "Please confirm availability and payment. Thank you!",
    );
    return lines.join("\n");
  }

  function buildUrl(prepared, data, phone, code) {
    const toUrl = (text) => `https://wa.me/${state.ctx.waPhone}?text=${encodeURIComponent(text)}`;
    let notes = data.notes;
    let cake = data.cake;
    let url = toUrl(buildMessage(prepared, data, phone, notes, cake, code));
    // Over budget: shorten the notes first, then the cake message.
    const shorten = (text) => {
      const over = url.length - URL_BUDGET;
      // Each character costs up to ~9 encoded characters (emoji, ₦).
      const cut = Math.max(6, Math.ceil(over / 3));
      const kept = sliceChars(text, chars(text).length - 1 - cut).trimEnd();
      return kept ? `${kept}…` : "";
    };
    // A field cut away completely leaves a short line, so the bakery knows
    // to expect it (items, total and contact lines are never cut).
    const LATER = "(I'll send this in my next message)";
    for (let guard = 0; url.length > URL_BUDGET && notes && notes !== LATER && guard < 40; guard++) {
      notes = shorten(notes) || LATER;
      url = toUrl(buildMessage(prepared, data, phone, notes, cake, code));
    }
    for (let guard = 0; url.length > URL_BUDGET && cake && cake !== LATER && guard < 40; guard++) {
      cake = shorten(cake) || LATER;
      url = toUrl(buildMessage(prepared, data, phone, notes, cake, code));
    }
    return url;
  }

  // ---------- public ----------
  function mount(panel, prepared, ctx) {
    if (!panel) return false;
    const slot = panel.querySelector(".order-form-slot");
    if (!slot) return false;
    state.panel = panel;
    state.prepared = prepared;
    state.ctx = ctx || {};
    if (!state.form || !slot.contains(state.form)) {
      state.touched = new Set();
      state.expression = "";
      state.form = buildForm();
      slot.replaceChildren(state.form);
      applyRemembered(readRemembered());
    } else if (!readRemembered()) {
      state.els.saved.hidden = true;
    }
    state.els.status.textContent = "";
    updateForOrder(prepared, state.ctx);
    toggleDelivery();
    refreshMascot();
    if (!state.touched.size && !isAllValid()) setMascot("wave");
    return true;
  }

  function prepareSend() {
    if (!state.form || !state.prepared) return { ok: false };
    CHECKED.forEach((key) => state.touched.add(key));
    const formattedPhone = normalizePhone(state.els.phone.input.value);
    if (formattedPhone) state.els.phone.input.value = formattedPhone;
    const { data, problems } = validate();
    if (problems.length) {
      const names = {
        name: "your name",
        phone: "phone number",
        method: "pickup or delivery",
        address: "delivery address",
        date: "the date",
      };
      const list = problems.map((key) => names[key]).join(", ");
      state.els.status.textContent = `Almost there! Please check ${list}.`;
      const first = state.els[problems[0]];
      const target = first.controls.find((c) => c.checked) || first.controls[0];
      target.focus({ preventScroll: true });
      first.wrap.scrollIntoView({ block: "center", behavior: motionAllowed() ? "smooth" : "auto" });
      setMascot("think");
      return { ok: false };
    }

    const phone = formattedPhone;
    if (state.els.remember.checked) {
      writeRemembered({
        name: data.name,
        phone,
        address: data.address,
        area: data.area,
      });
      state.els.saved.hidden = false;
    } else {
      forgetRemembered();
      state.els.saved.hidden = true;
    }
    // No "opening WhatsApp" line: the customer is in WhatsApp by then.
    state.els.status.textContent = "";
    const request = buildRequest(state.prepared, data, phone);
    return { ok: true, url: buildUrl(state.prepared, data, phone, request.p_code), request };
  }

  // The payload for submit_order_request (script.js adds the session id,
  // whether this device is counted in the stats, and sends it).
  function buildRequest(prepared, data, phone) {
    const optionLines =
      typeof state.ctx?.itemOptionLines === "function" ? state.ctx.itemOptionLines : () => [];
    const items = (prepared.items || []).map((item) => ({
      name: oneLine(item?.name, 80) || "Item",
      qty: Math.max(1, Math.min(99, Math.floor(Number(item?.qty) || 1))),
      price: Math.max(0, Number(item?.price) || 0),
      options: optionLines(item)
        .filter((line) => !/^Custom message:/.test(line))
        .slice(0, 10)
        .map((line) => oneLine(line, 120)),
      message: oneLine(item?.custom_message, 160) || undefined,
    }));
    const fields = {
      p_items: items,
      p_total: Math.max(0, Number(prepared.orderTotal) || 0),
      p_name: data.name,
      p_phone: phone,
      p_method: data.method,
      p_address: data.method === "delivery" ? data.address : null,
      p_area: data.method === "delivery" ? data.area || null : null,
      p_date: data.date,
      p_time: data.time || null,
      p_cake: data.cake || null,
      p_notes: data.notes || null,
    };
    const signature = JSON.stringify(fields);
    if (!state.lastSend || state.lastSend.signature !== signature) {
      state.lastSend = { signature, code: makeRequestCode(), clientId: makeClientId() };
    }
    return {
      p_code: state.lastSend.code,
      p_client_id: state.lastSend.clientId,
      ...fields,
      p_website: oneLine(state.els.trap?.value, 100) || null,
    };
  }

  function celebrate(fromEl) {
    setMascot("cheer");
    const slot = state.panel?.querySelector(".sheet-mascot");
    if (!motionAllowed()) return;
    if (slot) {
      slot.classList.remove("is-bouncing");
      void slot.offsetWidth;
      slot.classList.add("is-bouncing");
    }
    const rect = fromEl?.getBoundingClientRect?.();
    if (!rect) return;
    const burst = el("div", "of-burst");
    burst.setAttribute("aria-hidden", "true");
    burst.style.left = `${rect.left + rect.width / 2}px`;
    burst.style.top = `${rect.top + rect.height / 2}px`;
    for (let i = 0; i < 14; i++) {
      const bit = el("span", `of-burst-bit of-burst-bit--${i % 4}`);
      const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
      const distance = 50 + Math.random() * 40;
      bit.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
      bit.style.setProperty("--dy", `${Math.sin(angle) * distance - 20}px`);
      bit.style.setProperty("--spin", `${Math.round(Math.random() * 540 - 270)}deg`);
      burst.appendChild(bit);
    }
    doc.body.appendChild(burst);
    global.setTimeout(() => burst.remove(), 900);
  }

  global.TBOrderForm = Object.freeze({ mount, prepareSend, celebrate, normalizePhone, makeRequestCode });
})(typeof window !== "undefined" ? window : null);
