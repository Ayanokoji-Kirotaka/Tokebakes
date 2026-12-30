/* ================== admin-tour.js ==================
   Hands-on guided tour of the admin panel (admin-panel.html only, loaded
   deferred after admin.js). All wording lives in admin-tour-copy.js.

   PRACTICE MODE: while a lesson runs nothing may be saved.
     1. admin-auth-core.js refuses every write (secureRequest and the raw
        fetch writers in admin.js call assertWriteAllowed).
     2. Here, window.fetch is wrapped for the lesson and refuses any request
        the same allow-list does not pass (catches write paths added later).
     3. Save buttons run the form's real checks (a missing price or
        category shows the usual message). Only a valid form reaches the
        write layer, which refuses it; the tour then celebrates
        ("Practice: nothing was saved") and admin.js runAdminAction shows
        no error.
   Ending a lesson (finish, skip, Esc, Exit practice, sign-out, an error)
   always runs teardown(): practice data is cleared and the forms restored
   FIRST, then practice mode is turned off in a finally block. If clearing
   fails the page reloads at once, so no practice data stays in a form that
   could really save. Every tour listener, timer and observer goes through
   guard(), which sends any error to the same teardown.

   Before a lesson starts, real unsaved work (or a save in progress) stops
   it: she is shown the unsaved form instead, and nothing is reset.

   localStorage key (new; nothing else renamed or removed):
     toke_bakes_admin_tour   {"v":1,"offered":bool,"done":{"basics":true,…}}
   ========================================================== */
(function initTbAdminTour(global) {
  if (!global || global.TBAdminTour) return;
  const doc = global.document;
  const COPY = global.TB_TOUR_COPY || { ui: {}, chapters: {} };
  const UI = COPY.ui || {};
  const STORAGE_KEY = "toke_bakes_admin_tour";
  const STALL_MS = 15000;
  const TARGET_WAIT_MS = 4000;
  const SAMPLE_PHOTO = "images/hero/cupcakes-mobile.webp";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const SMALL_SCREEN = 600;
  // Seconds a step takes, for the honest time beside each lesson.
  const SECONDS_READ = 10;
  const SECONDS_DO = 20;

  const S = {
    session: null, // the running lesson
    layer: null, // overlay + card on screen (lesson, notice or offer)
    menu: null, // the Help & tour popover
  };

  // ---------- small helpers ----------
  const text = (value) => (value === null || value === undefined ? "" : String(value));
  const $ = (selector, root = doc) => {
    try {
      return root.querySelector(selector);
    } catch {
      return null;
    }
  };
  const reducedMotion = () => {
    try {
      return global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  };
  const isSmall = () => doc.documentElement.clientWidth <= SMALL_SCREEN;
  function el(tag, className, content) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = text(content);
    return node;
  }
  function isShown(node) {
    if (!node || !node.isConnected) return false;
    if (node.closest("[hidden]")) return false;
    const rect = node.getBoundingClientRect();
    if (rect.width < 1 && rect.height < 1) return false;
    return global.getComputedStyle(node).visibility !== "hidden";
  }
  function copyFor(chapterKey, stepKey) {
    const chapter = (COPY.chapters || {})[chapterKey] || {};
    return stepKey ? (chapter.steps || {})[stepKey] || {} : chapter;
  }
  function adminFn(name) {
    const fn = global[name];
    return typeof fn === "function" ? fn : null;
  }
  function authCore() {
    return global.TBAdminAuthCore || null;
  }
  function notify(message, type = "info") {
    const fn = adminFn("showNotification");
    if (fn) fn(message, type);
  }
  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  // ---------- progress ----------
  function readProgress() {
    try {
      const raw = JSON.parse(global.localStorage.getItem(STORAGE_KEY) || "null");
      if (raw && raw.v === 1) {
        return {
          v: 1,
          offered: raw.offered === true,
          done: raw.done && typeof raw.done === "object" ? raw.done : {},
        };
      }
    } catch {}
    return { v: 1, offered: false, done: {} };
  }
  function writeProgress(progress) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {}
  }

  // ---------- errors: everything the tour schedules goes through guard ----------
  function guard(fn) {
    return function guarded(...args) {
      try {
        return fn.apply(this, args);
      } catch (error) {
        abort(error);
        return undefined;
      }
    };
  }
  function abort(error) {
    console.error("[admin-tour] stopped after an error:", error);
    if (S.session) {
      teardown("error");
    } else {
      closeLayer();
    }
  }
  function sessionListen(session, target, type, fn, options) {
    const wrapped = guard(fn);
    target.addEventListener(type, wrapped, options);
    session.cleanups.push(() => target.removeEventListener(type, wrapped, options));
  }
  function sessionLater(session, fn, ms) {
    const id = global.setTimeout(guard(fn), ms);
    session.timers.add(id);
    return id;
  }

  // ---------- tabs ----------
  const tabButton = (id) => $(`.admin-tab[data-tab="${id}"]`);
  const tabActive = (id) => Boolean($(`#${id}-tab`)?.classList.contains("active"));
  const activeTabId = () => $(".admin-tab.active")?.dataset.tab || "";
  // Switches tab WITHOUT the tab's click handler, which resets open forms.
  function showTabSilently(id) {
    if (!id || !tabButton(id)) return;
    doc.querySelectorAll(".admin-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.tab === id);
    });
    doc.querySelectorAll(".tab-pane").forEach((pane) => {
      pane.classList.toggle("active", pane.id === `${id}-tab`);
    });
    const load = adminFn("loadAdminTabData");
    if (load) Promise.resolve(load(id)).catch(() => {});
  }
  // Inside a lesson: a real tab click (forms are practice data by then).
  function openTab(id) {
    if (!tabActive(id)) tabButton(id)?.click();
  }

  // ---------- unsaved work (checked before a lesson starts) ----------
  // Forms that open and close: unsaved = open AND she typed or picked
  // something in it since it opened.
  const TOUCH_AREAS = [
    { key: "product", tab: "menu", root: "#menu-form-container", focus: "#menu-title", clicks: ".opt-toggles, .opt-blocks" },
    { key: "carousel", tab: "carousel", root: "#carousel-form-container", focus: "#carousel-title" },
    { key: "categoryDetail", tab: "categories", root: "#category-detail-view" },
    { key: "optionSet", tab: "options", root: "#option-set-detail", focus: "#option-set-name", clicks: ".opt-choices" },
  ];
  // Always-open editors: unsaved = different from how admin.js last
  // loaded or saved them (markClean).
  const PRINT_AREAS = {
    content: { tab: "content", root: "#site-settings-form", focus: "#site-flash-text" },
    navmenu: { tab: "navmenu", root: "#nav-menu-list" },
    home: { tab: "home", root: "#home-sections-list" },
  };
  const touched = new Set();
  const cleanPrints = new Map();
  const cleanData = new Map(); // what to put back after a lesson

  function areaOpen(root) {
    return Boolean(root && root.isConnected && !root.hidden && root.style.display !== "none");
  }
  function printArea(root) {
    if (!root) return "";
    const parts = [];
    root.querySelectorAll("input, select, textarea").forEach((control) => {
      if (control.type === "checkbox" || control.type === "radio") {
        parts.push(control.checked ? "1" : "0");
      } else if (control.type !== "file") {
        parts.push(control.value);
      }
    });
    Array.from(root.children).forEach((child) => {
      parts.push(child.dataset?.key || text(child.textContent).trim().slice(0, 80));
    });
    return parts.join("\u0001");
  }
  function formValues(root) {
    const values = {};
    root?.querySelectorAll("input, select, textarea").forEach((control) => {
      if (control.id && control.type !== "file") values[control.id] = control.value;
    });
    return values;
  }
  // admin.js calls this after loading or saving an editor: that state is
  // "saved", and it is what a lesson puts back.
  function markClean(area) {
    const def = PRINT_AREAS[area];
    if (!def) return;
    cleanPrints.set(area, printArea($(def.root)));
    try {
      if (area === "content") cleanData.set(area, formValues($(def.root)));
      // admin.js top-level state (shared global scope of classic scripts)
      if (area === "navmenu" && typeof navMenuRows !== "undefined") cleanData.set(area, clone(navMenuRows));
      if (area === "home" && typeof homeSectionsRows !== "undefined") cleanData.set(area, clone(homeSectionsRows));
    } catch {}
  }
  const changedSinceClean = (area) =>
    cleanPrints.has(area) && printArea($(PRINT_AREAS[area].root)) !== cleanPrints.get(area);
  function watchUnsavedWork() {
    const onEdit = (event) => {
      if (!event.isTrusted || S.session) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      TOUCH_AREAS.forEach((area) => {
        if (!target.closest(area.root)) return;
        if (event.type === "click") {
          if (!area.clicks || !target.closest("button") || !target.closest(area.clicks)) return;
        }
        touched.add(area.key);
      });
    };
    ["input", "change", "click"].forEach((type) =>
      doc.addEventListener(type, (event) => {
        try {
          onEdit(event);
        } catch {}
      }, true),
    );
    // A form that closes (saved or cancelled) is no longer unsaved work.
    const observer = new MutationObserver(() => {
      TOUCH_AREAS.forEach((area) => {
        if (!areaOpen($(area.root))) touched.delete(area.key);
      });
    });
    TOUCH_AREAS.forEach((area) => {
      const root = $(area.root);
      if (root) observer.observe(root, { attributes: true, attributeFilter: ["style", "hidden"] });
    });
  }
  function openHeaderMenu() {
    global.TBAdminHeaderMenu?.open();
  }
  function closeHeaderMenu() {
    global.TBAdminHeaderMenu?.close();
  }
  function findUnsavedWork() {
    for (const area of TOUCH_AREAS) {
      const root = $(area.root);
      if (touched.has(area.key) && areaOpen(root)) {
        return { tab: area.tab, node: $(area.focus || "") || root };
      }
    }
    const createForm = $("#category-create-form");
    const createName = $("#category-create-name");
    const createSlug = $("#category-create-slug");
    if (
      createForm &&
      !createForm.hidden &&
      (text(createName?.value).trim() || text(createSlug?.value).trim())
    ) {
      return { tab: "categories", node: createName || createForm };
    }
    for (const [key, def] of Object.entries(PRINT_AREAS)) {
      if (changedSinceClean(key)) return { tab: def.tab, node: $(def.focus || "") || $(def.root) };
    }
    return null;
  }
  function isBusy() {
    try {
      // adminActionLocks: admin.js, a save / upload / delete is running.
      return typeof adminActionLocks !== "undefined" && adminActionLocks.size > 0;
    } catch {
      return false;
    }
  }

  // ---------- field helpers ----------
  function typeInto(input, value) {
    if (!input) return;
    input.focus({ preventScroll: true });
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function chooseValue(select, value) {
    if (!select) return;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function useSamplePhoto(input) {
    if (!input) return;
    const response = await fetch(SAMPLE_PHOTO, { cache: "force-cache" });
    const blob = await response.blob();
    const file = new File([blob], "practice-cupcakes.webp", { type: blob.type || "image/webp" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  // Quiet switch (no tab click): a tab click resets the forms once its data
  // has loaded, which would close the form opened just after it.
  function ensureMenuFormOpen() {
    if (!tabActive("menu")) showTabSilently("menu");
    if (!areaOpen($("#menu-form-container"))) $("#add-menu-btn")?.click();
  }
  // The product form needs a name and a price before Save submits.
  function fillRequiredProductFields() {
    const step = copyFor("product", "name");
    const price = copyFor("product", "price");
    const title = $("#menu-title");
    const amount = $("#menu-price");
    if (title && !text(title.value).trim()) typeInto(title, step.sample || "Practice cake");
    if (amount && !(Number(amount.value) > 0)) typeInto(amount, price.sample || "5000");
    const multi = $("#menu-categories-multi");
    if (isShown(multi)) {
      if (!multi.querySelector("input[type='checkbox']:checked")) {
        multi.querySelector("input[type='checkbox']")?.click();
      }
    } else {
      const select = $("#menu-category");
      const option = Array.from(select?.options || []).find((o) => o.value && o.value !== "__new__");
      if (select && (!select.value || select.value === "__new__") && option) chooseValue(select, option.value);
    }
  }
  function submitForm(form) {
    if (!form) return;
    if (typeof form.requestSubmit === "function") form.requestSubmit();
    else form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }
  const firstShown = (...nodes) => nodes.find((node) => isShown(node)) || null;

  // ---------- the lessons ----------
  // kind "read": look and tap Next. kind "do": the tour waits until she
  // does it (done), with Show me doing it for her. interactive: a read step
  // whose target can still be used (optional fields).
  function ensureReviewForm() {
    openTab("reviews");
    if (!$(".reviews-form")) $("#reviews-add-btn")?.click();
  }
  const tabStep = (key, tab) => ({
    key,
    kind: "do",
    target: () => tabButton(tab),
    done: () => tabActive(tab),
    showMe: (session, target) => target.click(),
  });
  const CHAPTERS = {
    basics: () => [
      { key: "hello", kind: "read", mascot: "wave" },
      {
        key: "tabs",
        kind: "do",
        target: () => $(".admin-tabs"),
        done: (session) => Boolean(session.flags.tabClicked),
        showMe: () => tabButton("stats")?.click(),
      },
      // Phones keep these three in the header menu (admin.js): open it.
      { key: "site", kind: "read", prepare: openHeaderMenu, target: () => $('.admin-navbar a[href="index.html"]') },
      { key: "sync", kind: "read", prepare: openHeaderMenu, target: () => $("#admin-sync-badge") },
      { key: "logout", kind: "read", prepare: openHeaderMenu, target: () => $("#logout-btn") },
      { key: "autologout", kind: "read", mascot: "think", prepare: closeHeaderMenu },
      { key: "password", kind: "read", target: () => tabButton("settings") },
      { key: "share", kind: "read", mascot: "cheer" },
    ],

    product: () => [
      {
        key: "open",
        kind: "do",
        prepare: () => {
          openTab("menu");
          if (areaOpen($("#menu-form-container"))) adminFn("resetMenuForm")?.();
        },
        target: () => $("#add-menu-btn"),
        done: () => areaOpen($("#menu-form-container")),
        showMe: (session, target) => target.click(),
      },
      {
        key: "name",
        kind: "do",
        prepare: ensureMenuFormOpen,
        target: () => $("#menu-title"),
        done: () => text($("#menu-title")?.value).trim().length >= 2,
        showMe: (session, target) => typeInto(target, copyFor("product", "name").sample),
      },
      {
        key: "price",
        kind: "do",
        prepare: ensureMenuFormOpen,
        target: () => $("#menu-price"),
        done: () => Number($("#menu-price")?.value) > 0,
        showMe: (session, target) => typeInto(target, copyFor("product", "price").sample),
      },
      {
        key: "oldprice",
        kind: "read",
        interactive: true,
        prepare: ensureMenuFormOpen,
        target: () => $("#menu-original-price")?.closest(".form-group"),
        showMe: () => typeInto($("#menu-original-price"), copyFor("product", "oldprice").sample),
      },
      {
        key: "category",
        kind: "do",
        prepare: ensureMenuFormOpen,
        target: () => {
          const multi = $("#menu-categories-multi");
          if (isShown(multi)) return multi.querySelector("input[type='checkbox']") ? multi : null;
          const select = $("#menu-category");
          const usable = select && Array.from(select.options).some((o) => o.value && o.value !== "__new__");
          return usable ? $("#menu-category-single") : null;
        },
        done: () => {
          const multi = $("#menu-categories-multi");
          if (isShown(multi)) return Boolean(multi.querySelector("input[type='checkbox']:checked"));
          const value = text($("#menu-category")?.value);
          return Boolean(value) && value !== "__new__";
        },
        showMe: () => {
          const multi = $("#menu-categories-multi");
          if (isShown(multi)) {
            multi.querySelector("input[type='checkbox']:not(:checked)")?.click();
            return;
          }
          const select = $("#menu-category");
          const option = Array.from(select?.options || []).find((o) => o.value && o.value !== "__new__");
          if (option) chooseValue(select, option.value);
        },
      },
      {
        key: "photo",
        kind: "do",
        prepare: ensureMenuFormOpen,
        // On phones just the file button: the group's empty preview box
        // makes it too tall to share the screen with the card.
        target: () => (isSmall() ? $("#menu-image") : $("#menu-image")?.closest(".form-group")),
        done: () => ($("#menu-image")?.files?.length || 0) > 0,
        showMe: () => useSamplePhoto($("#menu-image")),
      },
      {
        key: "options",
        kind: "read",
        prepare: ensureMenuFormOpen,
        target: () => $(".menu-options-section"),
      },
      {
        key: "save",
        kind: "do",
        prepare: ensureMenuFormOpen,
        target: () => $('#menu-form button[type="submit"]'),
        done: (session) => Boolean(session.flags.practiceSaved),
        showMe: () => {
          fillRequiredProductFields();
          submitForm($("#menu-form"));
        },
        // As if saved: the form closes and the list shows.
        after: () => adminFn("resetMenuForm")?.(),
      },
      {
        key: "list",
        kind: "read",
        mascot: "cheer",
        prepare: () => openTab("menu"),
        // The first product's Edit/Delete row (a whole card is too tall
        // to share a phone screen with the tour card).
        target: () =>
          firstShown(
            $("#menu-items-list .item-card-actions"),
            $("#menu-items-list")?.firstElementChild,
            $("#menu-tab .admin-section-header"),
          ),
      },
    ],

    categories: () => [
      tabStep("tab", "categories"),
      {
        key: "name",
        kind: "do",
        prepare: () => openTab("categories"),
        target: () => $("#category-create-name"),
        done: () => text($("#category-create-name")?.value).trim().length >= 2,
        showMe: (session, target) => typeInto(target, copyFor("categories", "name").sample),
      },
      {
        key: "add",
        kind: "do",
        prepare: () => openTab("categories"),
        target: () => $("#category-create-save"),
        done: (session) => Boolean(session.flags.practiceSaved),
        showMe: () => {
          const name = $("#category-create-name");
          if (name && !text(name.value).trim()) typeInto(name, copyFor("categories", "name").sample);
          submitForm($("#category-create-form"));
        },
      },
      {
        key: "list",
        kind: "read",
        prepare: () => openTab("categories"),
        target: () => $("#categories-list > li"),
      },
      tabStep("menutab", "navmenu"),
      {
        key: "menulist",
        kind: "read",
        prepare: () => openTab("navmenu"),
        target: () => $("#nav-menu-list > li"),
      },
      {
        key: "menusave",
        kind: "do",
        prepare: () => openTab("navmenu"),
        target: () => {
          const button = $("#nav-menu-save");
          return button && !button.disabled ? button : null;
        },
        done: (session) => Boolean(session.flags.practiceSaved),
        showMe: (session, target) => target.click(),
      },
    ],

    options: () => [
      tabStep("tab", "options"),
      {
        key: "sets",
        kind: "read",
        prepare: () => openTab("options"),
        target: () => firstShown($("#option-sets-list"), $("#options-tab .admin-section-header")),
      },
      {
        key: "toggle",
        kind: "do",
        prepare: () => {
          ensureMenuFormOpen();
          fillRequiredProductFields();
        },
        target: () => $('#menu-options-editor .opt-toggle[data-kind="flavour"]'),
        done: () => Boolean($("#menu-options-editor .opt-block")),
        showMe: (session, target) => target.click(),
      },
      {
        key: "choice",
        kind: "do",
        prepare: ensureMenuFormOpen,
        target: () => $("#menu-options-editor .opt-block .opt-choice-name"),
        done: () => Boolean(text($("#menu-options-editor .opt-block .opt-choice-name")?.value).trim()),
        showMe: (session, target) => typeInto(target, copyFor("options", "choice").sample),
      },
      {
        key: "price",
        kind: "read",
        interactive: true,
        prepare: ensureMenuFormOpen,
        target: () => $("#menu-options-editor .opt-block .opt-choice-price"),
        showMe: (session, target) =>
          typeInto(target.querySelector("input"), copyFor("options", "price").sample),
      },
      {
        key: "source",
        kind: "read",
        prepare: ensureMenuFormOpen,
        target: () => $("#menu-options-editor .opt-block .opt-block-source"),
      },
      {
        key: "save",
        kind: "do",
        prepare: ensureMenuFormOpen,
        target: () => $('#menu-form button[type="submit"]'),
        done: (session) => Boolean(session.flags.practiceSaved),
        showMe: () => {
          fillRequiredProductFields();
          submitForm($("#menu-form"));
        },
        after: () => adminFn("resetMenuForm")?.(),
      },
    ],

    home: () => [
      tabStep("tab", "carousel"),
      {
        key: "add",
        kind: "do",
        prepare: () => openTab("carousel"),
        target: () => $("#add-carousel-btn"),
        done: () => areaOpen($("#carousel-form-container")),
        showMe: (session, target) => target.click(),
      },
      {
        key: "fields",
        kind: "read",
        prepare: () => {
          openTab("carousel");
          if (!areaOpen($("#carousel-form-container"))) $("#add-carousel-btn")?.click();
        },
        target: () => $("#carousel-title")?.closest(".form-group"),
      },
      tabStep("hometab", "home"),
      {
        key: "sections",
        kind: "read",
        prepare: () => openTab("home"),
        target: () => $("#home-sections-list > li"),
      },
      tabStep("contenttab", "content"),
      {
        key: "flash",
        kind: "do",
        prepare: () => openTab("content"),
        target: () => $("#site-flash-enabled"),
        done: () => $("#site-flash-enabled")?.value === "true",
        showMe: (session, target) => chooseValue(target, "true"),
      },
      {
        key: "flashtext",
        kind: "do",
        prepare: () => openTab("content"),
        target: () => $("#site-flash-text"),
        done: () => text($("#site-flash-text")?.value).trim().length >= 3,
        showMe: (session, target) => typeInto(target, copyFor("home", "flashtext").sample),
      },
      {
        key: "prefooter",
        kind: "read",
        prepare: () => openTab("content"),
        target: () => $("#prefooter-card h3") || $("#prefooter-card"),
      },
      {
        key: "save",
        kind: "do",
        prepare: () => openTab("content"),
        target: () => $("#site-settings-save"),
        done: (session) => Boolean(session.flags.practiceSaved),
        showMe: () => submitForm($("#site-settings-form")),
      },
    ],

    // Orders + Reviews (admin-orders.js / admin-reviews.js): looking only.
    // A tap on a stage, Paid, Approve or a calendar day is a write, so
    // practice mode refuses it ("Practice: nothing was saved").
    orders: () => [
      tabStep("tab", "orders"),
      {
        key: "views",
        kind: "read",
        prepare: () => openTab("orders"),
        target: () => $(".orders-subtabs"),
      },
      {
        key: "request",
        kind: "read",
        interactive: true,
        prepare: () => {
          openTab("orders");
          const tab = $("#orders-view-tab-requests");
          if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
        },
        target: () => $(".orders-card--request") || $("#orders-view"),
      },
      // Looking only: what customers see on their side (My orders).
      {
        key: "myOrders",
        kind: "read",
        prepare: () => openTab("orders"),
        target: () => $("#orders-view"),
      },
      {
        key: "calendar",
        kind: "do",
        prepare: () => openTab("orders"),
        target: () => $("#orders-view-tab-calendar"),
        done: () => $("#orders-view-tab-calendar")?.getAttribute("aria-selected") === "true",
        showMe: (session, target) => target.click(),
      },
      {
        key: "booked",
        kind: "read",
        interactive: true,
        mascot: "cheer",
        target: () => $(".orders-cal-grid") || $("#orders-view"),
      },
    ],

    reviews: () => [
      tabStep("tab", "reviews"),
      {
        key: "waiting",
        kind: "read",
        prepare: () => openTab("reviews"),
        target: () => $(".reviews-section--pending") || $("#reviews-root"),
      },
      {
        key: "add",
        kind: "do",
        prepare: () => openTab("reviews"),
        target: () => $("#reviews-add-btn"),
        done: () => Boolean($(".reviews-form")),
        showMe: (session, target) => target.click(),
      },
      {
        key: "consent",
        kind: "read",
        prepare: ensureReviewForm,
        target: () => $("#review-form-consent")?.closest("label"),
      },
      {
        key: "preview",
        kind: "read",
        mascot: "cheer",
        prepare: ensureReviewForm,
        target: () => $(".reviews-preview"),
      },
    ],

    stats: () => [
      tabStep("tab", "stats"),
      {
        key: "range",
        kind: "do",
        prepare: (session) => {
          openTab("stats");
          session.flags.startDays = $("#stats-days")?.value;
        },
        target: () => $("#stats-days"),
        done: (session) => $("#stats-days")?.value !== session.flags.startDays,
        showMe: (session, target) => chooseValue(target, target.value === "7" ? "30" : "7"),
      },
      {
        key: "totals",
        kind: "read",
        prepare: () => openTab("stats"),
        target: () => (isSmall() ? $(".stats-kpis .stats-card") : $(".stats-kpis")),
      },
      { key: "storage", kind: "read", mascot: "cheer", target: () => $(".storage-status") },
    ],
  };
  const CHAPTER_ORDER = Object.keys(CHAPTERS);

  function chapterMinutes(key) {
    const steps = CHAPTERS[key] ? CHAPTERS[key]() : [];
    const seconds = steps.reduce((sum, step) => sum + (step.kind === "do" ? SECONDS_DO : SECONDS_READ), 0);
    return Math.max(1, Math.ceil(seconds / 60));
  }

  // ---------- mascot: Sprinkle (shared, scripts/mascot.js) ----------
  function drawMascot(expression = "point") {
    if (global.TBMascot) return global.TBMascot.draw(expression);
    const blank = doc.createElementNS(SVG_NS, "svg");
    blank.setAttribute("aria-hidden", "true");
    return blank;
  }

  // ---------- overlay + card ----------
  function createLayer({ practice = false } = {}) {
    closeLayer();
    const root = el("div", "tour-root");
    root.dataset.practice = practice ? "true" : "false";
    const shades = ["top", "right", "bottom", "left"].map((side) => {
      const shade = el("div", `tour-shade tour-shade--${side}`);
      shade.setAttribute("aria-hidden", "true");
      root.appendChild(shade);
      return shade;
    });
    const ring = el("div", "tour-ring");
    ring.setAttribute("aria-hidden", "true");
    const card = el("div", "tour-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "false");
    card.setAttribute("aria-labelledby", "tour-card-title");
    card.setAttribute("aria-describedby", "tour-card-text");
    const mascot = el("div", "tour-card__mascot");
    const body = el("div", "tour-card__body");
    const count = el("p", "tour-card__count");
    const title = el("h2", "tour-card__title");
    title.id = "tour-card-title";
    title.tabIndex = -1;
    const para = el("p", "tour-card__text");
    para.id = "tour-card-text";
    const hint = el("p", "tour-card__hint");
    hint.hidden = true;
    const actions = el("div", "tour-card__actions");
    body.append(count, title, para, hint, actions);
    card.append(mascot, body);
    const live = el("div", "tour-live");
    live.setAttribute("aria-live", "polite");
    live.setAttribute("aria-atomic", "true");
    root.append(ring, card, live);

    let badge = null;
    if (practice) {
      badge = el("div", "tour-badge");
      badge.setAttribute("role", "status");
      const label = el("span", "tour-badge__label", UI.practiceBadge);
      const exit = el("button", "tour-badge__exit", UI.exitPractice);
      exit.type = "button";
      exit.addEventListener("click", guard(() => teardown("exit")));
      badge.append(label, exit);
      root.appendChild(badge);
    }
    doc.body.appendChild(root);
    S.layer = { root, shades, ring, card, mascot, count, title, para, hint, actions, live, badge, target: null, raf: 0, expression: "" };
    return S.layer;
  }
  function closeLayer() {
    const layer = S.layer;
    S.layer = null;
    if (!layer) return;
    if (layer.raf) global.cancelAnimationFrame(layer.raf);
    if (layer.onKey) doc.removeEventListener("keydown", layer.onKey, true);
    if (layer.onResize) global.removeEventListener("resize", layer.onResize);
    layer.root.remove();
  }
  function setMascot(layer, expression) {
    if (!layer || layer.expression === expression) return;
    layer.expression = expression;
    layer.mascot.replaceChildren(drawMascot(expression));
  }
  function button(label, className, onClick) {
    const node = el("button", `btn btn-small ${className}`, label);
    node.type = "button";
    node.addEventListener("click", guard(onClick));
    return node;
  }
  function blockTarget(layer, block) {
    layer.ring.classList.toggle("is-blocking", block);
  }

  // The card keeps clear of the practice badge (top, or bottom when the
  // badge has moved off the target).
  function safeTop(layer) {
    if (!layer.badge || layer.badge.classList.contains("is-bottom")) return 8;
    return layer.badge.getBoundingClientRect().bottom + 8;
  }
  function safeBottom(layer, vh) {
    if (!layer.badge || !layer.badge.classList.contains("is-bottom")) return vh - 8;
    return layer.badge.getBoundingClientRect().top - 8;
  }
  // The badge sits at the top unless it would cover the target.
  function placeBadge(layer, hole, vw) {
    if (!layer.badge) return;
    const w = layer.badge.offsetWidth;
    const h = layer.badge.offsetHeight;
    const atTop = { left: (vw - w) / 2, right: (vw + w) / 2, top: 8, bottom: 8 + h };
    layer.badge.classList.toggle("is-bottom", Boolean(hole && intersects(atTop, hole)));
  }
  function stickyHeaderBottom() {
    const header = $(".admin-header");
    if (!header) return 0;
    const position = global.getComputedStyle(header).position;
    return position === "sticky" || position === "fixed" ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
  }
  function intersects(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }
  function overlapArea(a, b) {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 0 && h > 0 ? w * h : 0;
  }

  function layout() {
    const layer = S.layer;
    if (!layer) return;
    const vw = doc.documentElement.clientWidth;
    const vh = global.innerHeight;
    const target = layer.target && layer.target.isConnected ? layer.target : null;
    const [top, right, bottom, left] = layer.shades;
    const place = (node, x, y, w, h) => {
      node.style.left = `${Math.round(x)}px`;
      node.style.top = `${Math.round(y)}px`;
      node.style.width = `${Math.max(0, Math.round(w))}px`;
      node.style.height = `${Math.max(0, Math.round(h))}px`;
    };
    let hole = null;
    if (target) {
      const r = target.getBoundingClientRect();
      const pad = 6;
      hole = {
        left: Math.max(0, r.left - pad),
        top: Math.max(0, r.top - pad),
        right: Math.min(vw, r.right + pad),
        bottom: Math.min(vh, r.bottom + pad),
      };
      if (hole.right <= hole.left || hole.bottom <= hole.top) hole = null;
    }
    if (!hole) {
      place(top, 0, 0, vw, vh);
      [right, bottom, left].forEach((node) => place(node, 0, 0, 0, 0));
      layer.ring.hidden = true;
    } else {
      place(top, 0, 0, vw, hole.top);
      place(bottom, 0, hole.bottom, vw, vh - hole.bottom);
      place(left, 0, hole.top, hole.left, hole.bottom - hole.top);
      place(right, hole.right, hole.top, vw - hole.right, hole.bottom - hole.top);
      layer.ring.hidden = false;
      place(layer.ring, hole.left, hole.top, hole.right - hole.left, hole.bottom - hole.top);
    }
    placeBadge(layer, hole, vw);
    placeCard(layer, hole, vw, vh);
  }

  function placeCard(layer, hole, vw, vh) {
    const card = layer.card;
    const minTop = safeTop(layer);
    const maxBottom = safeBottom(layer, vh);
    const small = vw <= SMALL_SCREEN;
    card.classList.toggle("is-docked", small && Boolean(hole));
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let x;
    let y;
    if (!hole) {
      x = (vw - cw) / 2;
      y = Math.max(minTop, (vh - ch) / 2);
    } else if (small) {
      x = (vw - cw) / 2;
      const atBottom = { left: x, right: x + cw, top: maxBottom - ch, bottom: maxBottom };
      const atTop = { left: x, right: x + cw, top: minTop, bottom: minTop + ch };
      // 8px of clear space round the target (the card's bounce moves it a little).
      const room = { left: hole.left, right: hole.right, top: hole.top - 8, bottom: hole.bottom + 8 };
      const bottomHit = overlapArea(atBottom, room);
      const topHit = overlapArea(atTop, room);
      y = bottomHit <= topHit ? atBottom.top : atTop.top;
      card.dataset.dock = bottomHit <= topHit ? "bottom" : "top";
    } else {
      const gap = 16;
      const clampX = (value) => Math.min(Math.max(8, value), vw - cw - 8);
      const clampY = (value) => Math.min(Math.max(minTop, value), maxBottom - ch);
      const midY = (hole.top + hole.bottom) / 2 - ch / 2;
      const midX = (hole.left + hole.right) / 2 - cw / 2;
      const options = [
        { x: hole.right + gap, y: clampY(midY), side: "right" },
        { x: hole.left - gap - cw, y: clampY(midY), side: "left" },
        { x: clampX(midX), y: hole.bottom + gap, side: "below" },
        { x: clampX(midX), y: hole.top - gap - ch, side: "above" },
      ];
      let best = null;
      for (const option of options) {
        const fits = option.x >= 8 && option.x + cw <= vw - 8 && option.y >= minTop && option.y + ch <= maxBottom;
        const rect = { left: option.x, right: option.x + cw, top: option.y, bottom: option.y + ch };
        const hit = overlapArea(rect, hole);
        if (fits && !hit) {
          best = option;
          break;
        }
        const score = hit + (fits ? 0 : 1e7);
        if (!best || score < best.score) best = { ...option, score };
      }
      x = clampX(best.x);
      y = clampY(best.y);
      card.dataset.side = best.side;
    }
    card.style.left = `${Math.round(x)}px`;
    card.style.top = `${Math.round(y)}px`;
  }

  function startLayoutLoop(layer) {
    const frame = guard(() => {
      if (S.layer !== layer) return;
      layout();
      layer.raf = global.requestAnimationFrame(frame);
    });
    layer.raf = global.requestAnimationFrame(frame);
    layer.onResize = guard(() => layout());
    global.addEventListener("resize", layer.onResize);
  }

  // Brings the target into the part of the screen the card leaves free.
  function scrollToTarget(layer, target) {
    if (!target) return;
    const small = isSmall();
    const cardH = layer.card.offsetHeight;
    const topRoom = Math.max(stickyHeaderBottom(), safeTop(layer)) + 12;
    const previous = { top: target.style.scrollMarginTop, bottom: target.style.scrollMarginBottom };
    target.style.scrollMarginTop = `${topRoom}px`;
    target.style.scrollMarginBottom = `${small ? cardH + 24 : 24}px`;
    try {
      target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    } catch {
      target.scrollIntoView();
    }
    target.style.scrollMarginTop = previous.top;
    target.style.scrollMarginBottom = previous.bottom;
  }

  function focusables(layer) {
    const inCard = Array.from(layer.card.querySelectorAll("button:not([disabled])")).filter((node) => !node.hidden);
    const badge = layer.badge ? Array.from(layer.badge.querySelectorAll("button")) : [];
    return [...inCard, ...badge];
  }
  function bindKeys(layer, onEscape) {
    layer.onKey = guard((event) => {
      if (S.layer !== layer) return;
      // Leave keys alone while an admin dialog or the idle warning is open.
      if (event.target instanceof Element && event.target.closest(".tb-idle-warning, [role='alertdialog']")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onEscape();
        return;
      }
      if (event.key !== "Tab") return;
      const list = focusables(layer);
      const target = layer.target;
      const inTarget = target && target.contains(doc.activeElement);
      const inCard = layer.root.contains(doc.activeElement);
      if (!inCard && !inTarget) return;
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (inTarget) {
        // From the step's field back into the card.
        if (!event.shiftKey) {
          const fields = Array.from(target.querySelectorAll("input, select, textarea, button"));
          const isLastField = !fields.length || fields[fields.length - 1] === doc.activeElement || target === doc.activeElement;
          if (isLastField) {
            event.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (event.shiftKey && doc.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && doc.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    doc.addEventListener("keydown", layer.onKey, true);
  }

  function renderCard(layer, { count = "", title = "", body = "", hint = "", expression = "point", buttons = [] }) {
    setMascot(layer, expression);
    layer.count.textContent = count;
    layer.count.hidden = !count;
    layer.title.textContent = title;
    layer.para.textContent = body;
    layer.hint.textContent = hint;
    layer.hint.hidden = true;
    layer.actions.replaceChildren(...buttons);
    layer.card.classList.remove("is-done", "is-bouncing");
    if (!reducedMotion()) {
      void layer.card.offsetWidth;
      layer.card.classList.add("is-bouncing");
    }
    layer.live.textContent = [count, title, body]
      .filter(Boolean)
      .map((part) => (/[.!?…]$/.test(part) ? part : `${part}.`))
      .join(" ");
  }

  // ---------- notices (no practice): unsaved work, busy, offer ----------
  function showNotice({ title, body, target = null, expression = "think", buttons = null }) {
    if (S.session) return;
    const returnFocus = doc.activeElement;
    const layer = createLayer();
    const close = () => {
      if (S.layer !== layer) return;
      closeLayer();
      if (returnFocus && returnFocus.isConnected && !target) returnFocus.focus?.();
    };
    layer.close = close;
    const okay = button(UI.okay, "btn-admin", close);
    renderCard(layer, { title, body, expression, buttons: buttons ? buttons(close) : [okay] });
    blockTarget(layer, false);
    layer.target = target;
    bindKeys(layer, close);
    startLayoutLoop(layer);
    layout();
    if (target) scrollToTarget(layer, target);
    layer.title.focus({ preventScroll: true });
    return layer;
  }
  function takeToUnsaved(found) {
    if (found.tab && !tabActive(found.tab)) showTabSilently(found.tab);
    global.setTimeout(() => {
      const node = found.node && found.node.isConnected ? found.node : null;
      const layer = showNotice({ title: UI.unsavedTitle, body: UI.unsaved, target: node, expression: "think" });
      if (layer && node) {
        // Okay leaves her in the unsaved field.
        const okay = layer.actions.querySelector("button");
        okay?.addEventListener("click", () => node.focus?.({ preventScroll: true }));
      }
    }, 60);
  }

  // ---------- practice mode ----------
  function practiceError() {
    const error = new Error(authCore()?.PRACTICE_MESSAGE || "Practice: nothing was saved");
    error.name = "PracticeBlockedError";
    error.practice = true;
    return error;
  }
  function wrapFetch(session) {
    const nativeFetch = global.fetch;
    const practiceFetch = function tourPracticeFetch(input, init) {
      const core = authCore();
      let method = "GET";
      let url = "";
      try {
        method = (init && init.method) || (input instanceof Request ? input.method : "GET");
        url = input instanceof Request ? input.url : String(input);
      } catch {}
      // Only while practice is on; inert if left in place by mistake.
      if (!core || core.isPracticeMode()) {
        const allowed = core ? core.isPracticeAllowed(method, url) : /^(GET|HEAD|OPTIONS)$/i.test(method);
        if (!allowed) {
          practiceBlocked(session);
          return Promise.reject(practiceError());
        }
      }
      return nativeFetch.apply(this, arguments);
    };
    global.fetch = practiceFetch;
    session.unwrapFetch = () => {
      if (global.fetch === practiceFetch) global.fetch = nativeFetch;
    };
  }
  // A save got past the form's own checks and the write layer refused it:
  // that is the practice "save".
  function practiceBlocked(session) {
    if (S.session !== session) return;
    session.flags.practiceSaved = true;
    notify(UI.practiceSaved, "info");
    scheduleCheck(session);
  }
  function snapshotForms(session) {
    session.snapshot = { statsDays: $("#stats-days")?.value };
  }

  function enterPractice(session) {
    // Flag first: from here on every write path refuses.
    const core = authCore();
    if (!core || typeof core.setPracticeMode !== "function") {
      throw new Error("admin-tour: the write guard is missing, so no practice.");
    }
    core.setPracticeMode(true, { onBlocked: guard(() => practiceBlocked(session)) });
    wrapFetch(session);
    snapshotForms(session);
    const onClick = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest(".admin-tab")) session.flags.tabClicked = true;
      scheduleCheck(session);
    };
    sessionListen(session, doc, "click", onClick, true);
    sessionListen(session, doc, "input", () => scheduleCheck(session), true);
    sessionListen(session, doc, "change", () => scheduleCheck(session), true);
    // Errors from tour code that escaped guard (e.g. a rejected promise).
    const fromTour = (value) => /admin-tour/.test(text(value?.stack || value?.filename || value));
    sessionListen(session, global, "error", (event) => {
      if (fromTour(event.error) || fromTour(event)) abort(event.error || new Error(event.message));
    });
    sessionListen(session, global, "unhandledrejection", (event) => {
      if (fromTour(event.reason)) abort(event.reason);
    });
    const layer = createLayer({ practice: true });
    session.layer = layer;
    bindKeys(layer, () => teardown("escape"));
    startLayoutLoop(layer);
  }

  // Clears practice data and restores the forms. Returns false if any part
  // failed (then the page reloads). signedOut: no tab reloads, no waiting.
  function clearPracticeData(session, signedOut) {
    let ok = true;
    const attempt = (label, fn) => {
      try {
        fn();
      } catch (error) {
        ok = false;
        console.error(`[admin-tour] could not clear ${label}:`, error);
      }
    };
    const snap = session.snapshot || {};
    attempt("product form", () => {
      const reset = adminFn("resetMenuForm");
      if (reset) reset();
      else throw new Error("resetMenuForm missing");
    });
    attempt("slide form", () => {
      const reset = adminFn("resetCarouselForm");
      if (reset) reset();
      else throw new Error("resetCarouselForm missing");
    });
    attempt("review form", () => global.TBAdminReviews?.closeForm?.());
    attempt("new category", () => {
      const form = $("#category-create-form");
      if (!form) return;
      form.reset();
      const slug = $("#category-create-slug");
      if (slug) delete slug.dataset.touched;
      adminFn("syncCategoryCreateSlug")?.();
    });
    // The always-open editors go back to their last saved state (a lesson
    // only starts when they had no unsaved changes).
    attempt("announcement", () => {
      if (!changedSinceClean("content") || !cleanData.has("content")) return;
      Object.entries(cleanData.get("content")).forEach(([id, value]) => {
        const control = doc.getElementById(id);
        if (control) control.value = value;
      });
      adminFn("updateSiteFlashTextCount")?.();
    });
    attempt("header menu", () => {
      if (!changedSinceClean("navmenu") || !cleanData.has("navmenu")) return;
      navMenuRows = clone(cleanData.get("navmenu"));
      adminFn("renderNavMenuEditor")?.();
    });
    attempt("home sections", () => {
      if (!changedSinceClean("home") || !cleanData.has("home")) return;
      homeSectionsRows = clone(cleanData.get("home"));
      adminFn("renderHomeSectionsEditor")?.();
    });
    attempt("stats range", () => {
      const select = $("#stats-days");
      if (!select || snap.statsDays === undefined || select.value === snap.statsDays) return;
      select.value = snap.statsDays;
      if (!signedOut) {
        // A read only: back to the range she had.
        const load = adminFn("loadStatsPanel");
        if (typeof loadedAdminTabs !== "undefined") loadedAdminTabs.delete("stats");
        if (load) Promise.resolve(load(true)).catch(() => {});
      }
    });
    if (!signedOut && session.returnTab) {
      attempt("tab", () => showTabSilently(session.returnTab));
    }
    return ok;
  }

  function leavePractice(session) {
    const steps = [
      () => authCore()?.setPracticeMode(false),
      () => session.unwrapFetch?.(),
      () => session.timers.forEach((id) => global.clearTimeout(id)),
      () => session.cleanups.splice(0).forEach((fn) => {
        try {
          fn();
        } catch {}
      }),
      () => {
        if (S.layer === session.layer) closeLayer();
        else session.layer?.root.remove();
      },
    ];
    steps.forEach((fn) => {
      try {
        fn();
      } catch (error) {
        console.error("[admin-tour] cleanup step failed:", error);
      }
    });
  }

  // The one way a lesson ends. Synchronous: on sign-out it is done before
  // admin.js goes on.
  function teardown(reason) {
    const session = S.session;
    if (!session) return;
    S.session = null;
    closeHeaderMenu();
    const signedOut = reason === "signed-out";
    let cleared = false;
    try {
      cleared = clearPracticeData(session, signedOut);
    } catch (error) {
      cleared = false;
      console.error("[admin-tour] clearing failed:", error);
    } finally {
      leavePractice(session);
    }
    if (!cleared) {
      // Practice data may be left in a form that can really save: reload.
      // After a sign-out, give the logout request a moment to leave first.
      if (signedOut) global.setTimeout(() => global.location.reload(), 1500);
      else global.location.reload();
      session.resolve(reason);
      return;
    }
    if (!signedOut) {
      const back = session.returnFocus;
      if (back && back.isConnected) back.focus?.({ preventScroll: true });
      if (reason === "error") {
        showNotice({ title: UI.trippedTitle, body: UI.tripped, expression: "think" });
      }
    }
    session.resolve(reason);
  }

  // ---------- running a lesson ----------
  // A check only counts for the step it was queued in (the click on Next
  // must not complete the step it opens).
  function scheduleCheck(session) {
    if (S.session !== session) return;
    const token = session.token;
    sessionLater(session, () => {
      if (session.token === token) checkStep(session);
    }, 0);
  }
  function checkStep(session) {
    if (S.session !== session || session.completing || session.readyAtArrival) return;
    const step = session.steps[session.index];
    if (!step || step.kind !== "do" || !step.done) return;
    if (!step.done(session, session.layer.target)) return;
    session.completing = true;
    const layer = session.layer;
    setMascot(layer, "cheer");
    layer.card.classList.add("is-done");
    if (step.after) step.after(session);
    const index = session.index;
    sessionLater(session, () => {
      if (session.index === index) goTo(session, index + 1, 1);
    }, reducedMotion() ? 250 : 650);
  }

  // Polls for the step's target. prepare() is safe to repeat, so it runs
  // again now and then (a late tab reset can close a form it opened).
  function waitForTarget(session, step, token) {
    return new Promise((resolve) => {
      const started = Date.now();
      let lastPrepare = started;
      const look = () => {
        if (S.session !== session || session.token !== token) return resolve(null);
        const node = step.target();
        if (node && isShown(node)) return resolve(node);
        const now = Date.now();
        if (now - started >= TARGET_WAIT_MS) return resolve(null);
        if (step.prepare && now - lastPrepare >= 700) {
          lastPrepare = now;
          step.prepare(session);
        }
        sessionLater(session, look, 120);
      };
      look();
    });
  }

  // goTo is called from buttons and timers: its errors go to abort().
  function goTo(session, index, direction = 1) {
    return goToStep(session, index, direction).catch((error) => abort(error));
  }

  async function goToStep(session, index, direction = 1) {
    if (S.session !== session) return;
    if (index < 0) index = 0;
    if (index >= session.steps.length) {
      finishChapter(session);
      return;
    }
    const step = session.steps[index];
    const token = {};
    session.token = token;
    session.index = index;
    session.completing = false;
    session.readyAtArrival = false;
    session.flags = {};
    if (session.stallTimer) global.clearTimeout(session.stallTimer);

    // While the next step gets ready, the card can't be clicked.
    const layer = session.layer;
    layer.card.classList.add("is-waiting");
    layer.actions.querySelectorAll("button").forEach((node) => {
      node.disabled = true;
    });
    if (step.prepare) await step.prepare(session);
    if (S.session !== session || session.token !== token) return;
    let target = null;
    if (step.target) {
      target = await waitForTarget(session, step, token);
      if (S.session !== session || session.token !== token) return;
      if (!target) {
        // Markup changed or nothing to show: skip it, don't break.
        console.debug(`[admin-tour] skipped ${session.key}/${step.key}: target not found`);
        session.skipped.add(step.key);
        const next = direction < 0 && index > 0 ? index - 1 : index + 1;
        if (direction < 0 && index === 0) return goTo(session, 1, 1);
        return goTo(session, next, direction);
      }
    }
    session.shown.add(step.key);
    renderStep(session, step, target);
  }

  function renderStep(session, step, target) {
    const layer = session.layer;
    const words = copyFor(session.key, step.key);
    // A step with nothing to show is only found when reached; counting it
    // out then made "of 9" turn into "of 8". Keep the total fixed: a skipped
    // step just moves the number on (3 -> 5).
    const total = session.steps.length;
    const position = session.index + 1;
    const isLast = session.index === session.steps.length - 1;
    const isDo = step.kind === "do";
    // Already done when it appears (e.g. the announcement is already on):
    // it waits for Next like a read step.
    const ready = isDo && step.done ? Boolean(step.done(session, target)) : false;
    session.readyAtArrival = ready;

    const buttons = [];
    // Back only when an earlier step was actually shown.
    if (session.steps.slice(0, session.index).some((s) => !session.skipped.has(s.key))) {
      buttons.push(button(UI.back, "btn-secondary tour-back", () => goTo(session, session.index - 1, -1)));
    }
    if (step.showMe && !ready) {
      buttons.push(button(UI.showMe, "btn-secondary tour-showme", async () => {
        if (S.session !== session) return;
        try {
          await step.showMe(session, target);
        } catch (error) {
          abort(error);
          return;
        }
        if (isDo) scheduleCheck(session);
      }));
    }
    if (!isDo || ready) {
      buttons.push(button(isLast ? UI.finish : UI.next, "btn-admin tour-next", () => goTo(session, session.index + 1, 1)));
    }
    buttons.push(button(UI.skip, "tour-skip", () => teardown("skipped")));

    renderCard(layer, {
      count: UI.stepOf ? UI.stepOf(position, total) : `${position} / ${total}`,
      title: words.title || "",
      body: words.text || "",
      hint: words.hint || "",
      expression: step.mascot || (target ? "point" : "wave"),
      buttons,
    });
    layer.card.classList.remove("is-waiting");
    layer.card.dataset.kind = step.kind;
    layer.card.dataset.step = `${session.key}/${step.key}`;
    layer.target = target;
    blockTarget(layer, !isDo && !step.interactive);
    layout();
    scrollToTarget(layer, target);

    // Focus: a field she should type in, otherwise the card's title.
    const field = target && target.matches("input, select, textarea") ? target : null;
    if (isDo && field && !ready) field.focus({ preventScroll: true });
    else layer.title.focus({ preventScroll: true });

    if (isDo && !ready && words.hint) {
      const token = session.token;
      session.stallTimer = sessionLater(session, () => {
        if (S.session !== session || session.token !== token) return;
        layer.hint.hidden = false;
        layer.live.textContent = words.hint;
        setMascot(layer, "think");
        layer.ring.classList.add("is-pulsing");
      }, STALL_MS);
      layer.ring.classList.remove("is-pulsing");
    } else {
      layer.ring.classList.remove("is-pulsing");
    }
  }

  function finishChapter(session) {
    const layer = session.layer;
    const chapter = copyFor(session.key);
    if (!session.shown.size) {
      teardown("unavailable");
      showNotice({ title: chapter.title || "", body: UI.unavailable || "", expression: "think" });
      return;
    }
    const progress = readProgress();
    progress.done[session.key] = true;
    writeProgress(progress);
    const nextKey = CHAPTER_ORDER[CHAPTER_ORDER.indexOf(session.key) + 1];
    const buttons = [button(UI.done, "btn-admin tour-next", () => teardown("finished"))];
    if (nextKey && !progress.done[nextKey]) {
      buttons.unshift(button(UI.nextLesson, "btn-secondary tour-nextlesson", () => {
        teardown("finished");
        startChapter(nextKey);
      }));
    }
    renderCard(layer, {
      count: "",
      title: UI.chapterDoneTitle || "",
      body: chapter.celebrate || "",
      expression: "cheer",
      buttons,
    });
    layer.card.classList.remove("is-waiting");
    layer.card.dataset.kind = "done";
    layer.card.dataset.step = `${session.key}/done`;
    layer.target = null;
    blockTarget(layer, false);
    layout();
    layer.title.focus({ preventScroll: true });
    confetti(layer);
  }

  function confetti(layer) {
    if (reducedMotion() || !layer) return;
    const burst = el("div", "tour-confetti");
    burst.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 22; i += 1) {
      const bit = el("i", `tour-confetti__bit tour-confetti__bit--${i % 4}`);
      const angle = (Math.PI * 2 * i) / 22;
      const distance = 70 + (i % 5) * 18;
      bit.style.setProperty("--dx", `${Math.round(Math.cos(angle) * distance)}px`);
      bit.style.setProperty("--dy", `${Math.round(Math.sin(angle) * distance - 30)}px`);
      bit.style.setProperty("--spin", `${(i * 47) % 360}deg`);
      burst.appendChild(bit);
    }
    const rect = layer.card.getBoundingClientRect();
    burst.style.left = `${Math.round(rect.left + rect.width / 2)}px`;
    burst.style.top = `${Math.round(rect.top + 30)}px`;
    layer.root.appendChild(burst);
    global.setTimeout(() => burst.remove(), 1600);
  }

  async function startChapter(key) {
    if (!CHAPTERS[key]) return false;
    const dashboard = $("#admin-dashboard");
    if (!dashboard || dashboard.style.display === "none") return false;
    if (S.session) teardown("restart");
    closeMenu();
    closeLayer();
    if (isBusy()) {
      showNotice({ title: UI.busyTitle, body: UI.busy, expression: "think" });
      return false;
    }
    const unsaved = findUnsavedWork();
    if (unsaved) {
      takeToUnsaved(unsaved);
      return false;
    }
    let resolve;
    const done = new Promise((ok) => {
      resolve = ok;
    });
    const session = {
      key,
      steps: CHAPTERS[key](),
      index: -1,
      token: null,
      flags: {},
      skipped: new Set(),
      shown: new Set(),
      timers: new Set(),
      cleanups: [],
      returnFocus: doc.activeElement,
      returnTab: activeTabId(),
      resolve,
    };
    S.session = session;
    // The lesson's whole life is inside this try: it only finishes when
    // teardown resolves `done`, and the finally makes sure practice ends.
    try {
      enterPractice(session);
      await goTo(session, 0, 1);
      await done;
    } catch (error) {
      console.error("[admin-tour] lesson failed:", error);
      if (S.session === session) teardown("error");
    } finally {
      if (S.session === session) teardown("error");
      // Whatever happened above, practice is never left on.
      try {
        if (!S.session) authCore()?.setPracticeMode(false);
      } catch {}
    }
    return true;
  }

  // ---------- Help & tour menu ----------
  function closeMenu() {
    const menu = S.menu;
    S.menu = null;
    if (!menu) return;
    doc.removeEventListener("keydown", menu.onKey, true);
    doc.removeEventListener("pointerdown", menu.onOutside, true);
    menu.root.remove();
    const helpButton = $("#tour-help-btn");
    helpButton?.setAttribute("aria-expanded", "false");
    if (menu.returnFocus) helpButton?.focus({ preventScroll: true });
  }
  function openMenu() {
    if (S.menu) {
      closeMenu();
      return;
    }
    const helpButton = $("#tour-help-btn");
    const progress = readProgress();
    const root = el("div", "tour-menu");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-labelledby", "tour-menu-title");
    const head = el("div", "tour-menu__head");
    const mascot = el("div", "tour-menu__mascot");
    mascot.appendChild(drawMascot("wave"));
    const headText = el("div");
    const title = el("h2", "tour-menu__title", UI.menuTitle);
    title.id = "tour-menu-title";
    headText.append(title, el("p", "tour-menu__intro", UI.menuIntro));
    head.append(mascot, headText);
    const list = el("ol", "tour-menu__list");
    CHAPTER_ORDER.forEach((key, index) => {
      const chapter = copyFor(key);
      const done = progress.done[key] === true;
      const item = el("li");
      const pick = el("button", `tour-menu__item${done ? " is-done" : ""}`);
      pick.type = "button";
      const tick = el("span", "tour-menu__tick", done ? "✓" : String(index + 1));
      tick.setAttribute("aria-hidden", "true");
      const words = el("span", "tour-menu__words");
      const name = el("span", "tour-menu__name", chapter.title || key);
      const meta = el("span", "tour-menu__meta", `${chapter.blurb || ""} · ${UI.minutes ? UI.minutes(chapterMinutes(key)) : ""}`);
      words.append(name, meta);
      pick.append(tick, words);
      if (done) pick.setAttribute("aria-label", `${chapter.title || key}, ${UI.finishedLabel || "finished"}`);
      pick.addEventListener("click", () => {
        closeMenu();
        startChapter(key);
      });
      item.appendChild(pick);
      list.appendChild(item);
    });
    const foot = el("div", "tour-menu__foot");
    const reset = el("button", "btn btn-small btn-secondary", UI.menuReset);
    reset.type = "button";
    reset.addEventListener("click", () => {
      const next = readProgress();
      next.done = {};
      writeProgress(next);
      closeMenu();
      notify(UI.menuResetDone, "info");
    });
    const close = el("button", "btn btn-small btn-admin", UI.menuDone);
    close.type = "button";
    close.addEventListener("click", () => closeMenu());
    foot.append(reset, close);
    root.append(head, list, foot);
    doc.body.appendChild(root);

    // Under the Help button (or docked to the bottom on phones).
    const rect = helpButton ? helpButton.getBoundingClientRect() : { bottom: 60, right: 300 };
    const vw = doc.documentElement.clientWidth;
    if (vw > SMALL_SCREEN) {
      root.style.top = `${Math.round(rect.bottom + 8)}px`;
      root.style.left = `${Math.round(Math.min(Math.max(8, rect.right - root.offsetWidth), vw - root.offsetWidth - 8))}px`;
    } else {
      root.classList.add("is-docked");
    }
    const menu = {
      root,
      returnFocus: true,
      onKey: (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeMenu();
        } else if (event.key === "Tab") {
          const items = Array.from(root.querySelectorAll("button"));
          const first = items[0];
          const last = items[items.length - 1];
          if (event.shiftKey && doc.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && doc.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      },
      onOutside: (event) => {
        if (root.contains(event.target) || helpButton?.contains(event.target)) return;
        menu.returnFocus = false;
        closeMenu();
      },
    };
    S.menu = menu;
    doc.addEventListener("keydown", menu.onKey, true);
    doc.addEventListener("pointerdown", menu.onOutside, true);
    helpButton?.setAttribute("aria-expanded", "true");
    list.querySelector("button")?.focus({ preventScroll: true });
  }

  // ---------- first sign-in offer ----------
  // Waits for a quiet moment: the owner may already be tapping around, and
  // the offer takes focus. Marked as offered only once it is shown.
  const OFFER_DELAY_MS = 1400;
  const OFFER_IDLE_MS = 2000;
  const OFFER_GIVE_UP_MS = 60000;
  function offerOnce() {
    if (readProgress().offered) return;
    const startedAt = Date.now();
    let lastInput = 0;
    const onInput = () => {
      lastInput = Date.now();
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    events.forEach((name) => doc.addEventListener(name, onInput, { capture: true, passive: true }));
    const stopListening = () =>
      events.forEach((name) => doc.removeEventListener(name, onInput, { capture: true }));
    const attempt = () => {
      const dashboard = $("#admin-dashboard");
      if (!dashboard || dashboard.style.display === "none" || S.session || S.layer) {
        stopListening();
        return;
      }
      const quietFor = Date.now() - lastInput;
      if (quietFor < OFFER_IDLE_MS) {
        if (Date.now() - startedAt > OFFER_GIVE_UP_MS) {
          stopListening(); // busy owner: offer again next sign-in
          return;
        }
        global.setTimeout(attempt, OFFER_IDLE_MS - quietFor + 50);
        return;
      }
      stopListening();
      const progress = readProgress();
      if (progress.offered) return;
      progress.offered = true;
      writeProgress(progress);
      showNotice({
        title: UI.offerTitle,
        body: UI.offerText,
        expression: "wave",
        buttons: (close) => [
          button(UI.offerYes, "btn-admin tour-next", () => {
            close();
            startChapter("basics");
          }),
          button(UI.offerLater, "btn-secondary tour-later", () => {
            close();
            notify(UI.offerLaterNote, "info");
          }),
        ],
      });
    };
    global.setTimeout(attempt, OFFER_DELAY_MS);
  }

  // ---------- wiring ----------
  function init() {
    watchUnsavedWork();
    const helpButton = $("#tour-help-btn");
    if (helpButton) {
      const label = helpButton.querySelector(".tour-help-btn__label");
      if (label && UI.helpButton) label.textContent = UI.helpButton;
      if (UI.helpButtonLabel) helpButton.setAttribute("aria-label", UI.helpButtonLabel);
      helpButton.setAttribute("aria-expanded", "false");
      helpButton.addEventListener("click", (event) => {
        event.preventDefault();
        openMenu();
      });
    }
  }

  global.TBAdminTour = {
    start: (key) => startChapter(key),
    close(reason = "closed") {
      closeMenu();
      if (S.session) teardown(reason);
      else closeLayer();
    },
    offerOnce,
    markClean,
    isActive: () => Boolean(S.session),
    // Open form with changes, or a save in progress (used before a reload).
    hasUnsavedWork: () => Boolean(findUnsavedWork()) || isBusy(),
    // The tab that holds an open form with changes, or null (admin.js asks
    // before a tab switch closes that form).
    unsavedTab: () => findUnsavedWork()?.tab || null,
    chapters: () => CHAPTER_ORDER.map((key) => ({ key, steps: CHAPTERS[key]().length, minutes: chapterMinutes(key) })),
  };

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
  else init();
})(window);
