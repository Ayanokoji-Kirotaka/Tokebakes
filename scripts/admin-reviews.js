/* ================== admin-reviews.js ==================
   The admin "Reviews" tab. admin-panel.html only, deferred after admin.js,
   which calls in through TBAdminReviews:
     loadTab(force)  when the tab opens (admin.js loadAdminTabData)
     onAdminReady()  after sign-in (the "waiting" badge on the tab)

   Table: public.reviews (supabase/supabase-orders-3-reviews.sql). Until it
   has run, the tab says so. Customers' reviews arrive from the tracking
   page as "waiting" (verified, with their consent). The owner approves,
   hides, edits, deletes and orders them, and can add one by hand (e.g. from
   a WhatsApp chat) with an optional photo; a hand-added review is never
   "verified". Only approved reviews with consent are on the website.

   Reads are GETs; every write is a secureRequest POST/PATCH/DELETE or a
   storage upload, so the tour's practice mode refuses all of them
   (admin-auth-core.js assertWriteAllowed + admin-tour.js fetch guard).
   Note cards are drawn by scripts/reviews-wall.js (TBReviews.buildCard),
   the same code as the website, so the preview is exact.

   DOM: createElement + textContent only. No new storage keys.
   ====================================================== */
(function initTbAdminReviews(global) {
  if (!global || global.TBAdminReviews) return;
  const doc = global.document;

  const ENDPOINT = "/rest/v1/reviews";
  const COLUMNS =
    "id,order_id,verified,customer_name,area,quote,rating,menu_item_id,photo,source,received_on,consent,status,sort_order,created_at";
  const MISSING_SQL_MESSAGE =
    "Reviews need a database update first: run supabase/supabase-orders-3-reviews.sql in Supabase (after the two orders files), then reload this page.";
  const LIMITS = { name: 30, area: 40, quote: 400 };
  const SOURCES = ["WhatsApp", "Instagram", "In person", "Order", "Other"];
  const PHOTO_BUCKET = "menu-items";
  const PHOTO_FOLDER = "reviews";
  const PHOTO_MAX_WIDTH = 900;
  const CONSENT_TEXT = "They said yes: Toke Bakes can show their first name, area and review on the website";
  const ASSETS = [
    { tag: "link", url: "styles/reviews.css" },
    { tag: "script", url: "scripts/reviews-wall.js", ready: () => Boolean(global.TBReviews) },
  ];

  const state = {
    supported: null,
    loading: false,
    reviews: [],
    products: [],
    editing: null, // review being edited, or {} for a new one, or null
    root: null,
    readyDone: false,
  };

  // ---------- helpers ----------
  const str = (v) => (v === null || v === undefined ? "" : String(v));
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
  const notify = (message, type = "success") => {
    if (typeof global.showNotification === "function") global.showNotification(message, type);
  };
  const lagosToday = () => new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
  const charCount = (value) => Array.from(str(value)).length;
  function isMissingSql(error) {
    const status = Number(error?.status) || 0;
    const body = str(error?.responseBody || error?.message);
    return status === 404 || /PGRST20[25]|42P01|does not exist|Could not find/.test(body);
  }
  function errorText(error, fallback) {
    try {
      const parsed = JSON.parse(str(error?.responseBody));
      if (parsed?.message) return parsed.message;
    } catch {}
    return str(error?.message) || fallback;
  }
  function request(endpoint, method = "GET", data = null, extra = {}) {
    if (typeof global.secureRequest !== "function") throw new Error("Admin is not ready");
    return global.secureRequest(endpoint, method, data, {
      authRequired: true,
      suppressNotifications: true,
      retries: method === "GET" ? 3 : 1,
      ...extra,
    });
  }
  function act(actionKey, controls, progressTitle, task) {
    if (typeof global.runAdminAction !== "function") {
      return task().then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, error }),
      );
    }
    return global.runAdminAction({ actionKey, controls, progressTitle, progressText: "Saving...", task });
  }
  async function confirmBox(title, message, confirmText = "Yes") {
    if (typeof global.showPopup === "function") {
      return Boolean(await global.showPopup({ title, message, type: "warning", showCancel: true, confirmText, cancelText: "No" }));
    }
    return global.confirm(`${title}\n\n${message}`);
  }

  // The card code (reviews-wall.js + reviews.css), loaded once.
  let assetsPromise = null;
  function loadCardAssets() {
    if (global.TBReviews) return Promise.resolve();
    if (assetsPromise) return assetsPromise;
    assetsPromise = Promise.all(
      ASSETS.map(
        ({ tag, url }) =>
          new Promise((resolve, reject) => {
            const node = doc.createElement(tag);
            if (tag === "link") {
              node.rel = "stylesheet";
              node.href = url;
              doc.head.appendChild(node);
            } else {
              node.src = url;
              node.async = false;
              doc.body.appendChild(node);
            }
            node.addEventListener("load", () => resolve(), { once: true });
            node.addEventListener("error", () => reject(new Error(`Failed to load ${url}`)), { once: true });
          }),
      ),
    ).catch((error) => {
      assetsPromise = null;
      throw error;
    });
    return assetsPromise;
  }

  const productTitle = (id) => state.products.find((p) => p.id === id)?.title || "";
  function card(review, preview = false) {
    if (!global.TBReviews) return el("p", "form-help", str(review.quote));
    const title = productTitle(review.menu_item_id);
    return global.TBReviews.buildCard(review, { productTitle: title, preview: true, productHref: "" });
  }

  // ---------- data ----------
  async function loadData() {
    const [reviews, products] = await Promise.all([
      request(`${ENDPOINT}?select=${COLUMNS}&order=sort_order.asc,received_on.desc,created_at.desc`),
      request("/rest/v1/menu_items?select=id,title&order=title.asc").catch(() => []),
    ]);
    state.reviews = Array.isArray(reviews) ? reviews : [];
    state.products = Array.isArray(products) ? products : [];
  }

  const byStatus = (status) => state.reviews.filter((r) => r.status === status);
  function updateBadge() {
    const badge = doc.getElementById("reviews-tab-badge");
    if (!badge) return;
    const waiting = byStatus("pending").length;
    badge.textContent = String(waiting);
    badge.hidden = waiting === 0;
    badge.setAttribute("aria-label", `${waiting} waiting`);
  }

  async function reload() {
    try {
      await loadData();
      state.supported = true;
    } catch (error) {
      if (isMissingSql(error)) state.supported = false;
      else throw error;
    }
    render();
  }

  // ---------- actions ----------
  async function patch(review, fields, label, controls = []) {
    const out = await act(`review-${review.id}`, controls, label, () =>
      request(`${ENDPOINT}?id=eq.${encodeURIComponent(review.id)}`, "PATCH", fields, { headers: { Prefer: "return=minimal" } }),
    );
    if (out.practice || out.skipped) return false;
    if (!out.ok) {
      notify(errorText(out.error, "Couldn't save. Please try again."), "error");
      return false;
    }
    await reload();
    return true;
  }

  const nextSortOrder = () => byStatus("published").reduce((max, r) => Math.max(max, Number(r.sort_order) || 0), 0) + 1;

  async function approve(review, controls) {
    if (!review.consent) {
      notify("This review can't go on the site without their consent. Edit it and tick the consent box once they've said yes.", "warning");
      return;
    }
    if (await patch(review, { status: "published", sort_order: nextSortOrder() }, "Putting it on the site", controls)) {
      notify("Review is on the website.", "success");
    }
  }

  async function hide(review, controls) {
    if (await patch(review, { status: "hidden" }, "Hiding the review", controls)) notify("Review hidden.", "success");
  }

  async function remove(review, controls) {
    const ok = await confirmBox("Delete this review?", `Delete ${str(review.customer_name)}'s review for good? This can't be undone.`, "Delete");
    if (!ok) return;
    const out = await act(`review-${review.id}`, controls, "Deleting the review", async () => {
      await request(`${ENDPOINT}?id=eq.${encodeURIComponent(review.id)}`, "DELETE");
      // Its photo goes too (best effort).
      const path = deletablePhotoPath(review.photo);
      if (path && typeof global.deleteFromStorage === "function") await global.deleteFromStorage(PHOTO_BUCKET, path).catch(() => {});
    });
    if (out.practice || out.skipped) return;
    if (!out.ok) {
      notify(errorText(out.error, "Couldn't delete. Please try again."), "error");
      return;
    }
    notify("Review deleted.", "success");
    await reload();
  }

  // ↑ / ↓ on the website order: renumber the published list 1..n.
  async function move(review, step, controls) {
    const list = byStatus("published");
    const index = list.findIndex((r) => r.id === review.id);
    const target = index + step;
    if (index < 0 || target < 0 || target >= list.length) return;
    const [moved] = list.splice(index, 1);
    list.splice(target, 0, moved);
    const changes = list
      .map((r, i) => ({ r, order: i + 1 }))
      .filter(({ r, order }) => Number(r.sort_order) !== order);
    const out = await act("reviews-order", controls, "Saving the order", async () => {
      for (const { r, order } of changes) {
        await request(`${ENDPOINT}?id=eq.${encodeURIComponent(r.id)}`, "PATCH", { sort_order: order }, { headers: { Prefer: "return=minimal" } });
      }
    });
    if (out.practice || out.skipped) return;
    if (!out.ok) notify(errorText(out.error, "Couldn't save the order. Please try again."), "error");
    await reload();
    doc.querySelector(`[data-review-id="${review.id}"] .reviews-move[data-step="${step}"]:not(:disabled)`)?.focus();
  }

  // Only photos this tab uploaded (menu-items/reviews/...) are ever deleted.
  function deletablePhotoPath(url) {
    if (!url || typeof global.extractStoragePath !== "function") return "";
    const path = str(global.extractStoragePath(url, PHOTO_BUCKET));
    return path.startsWith(`${PHOTO_FOLDER}/`) ? path : "";
  }

  async function uploadPhoto(file) {
    if (typeof global.prepareImageForUpload !== "function" || typeof global.uploadToStorage !== "function") {
      throw new Error("Photo upload isn't available");
    }
    const prepared = await global.prepareImageForUpload(file, "menu");
    let blob = prepared.blob;
    if (typeof global.makeImageThumbBlob === "function") {
      try {
        blob = await global.makeImageThumbBlob(prepared.blob, PHOTO_MAX_WIDTH);
      } catch {}
    }
    const ext = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/png" ? "png" : "webp";
    const id = global.crypto?.randomUUID ? global.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return global.uploadToStorage(PHOTO_BUCKET, `${PHOTO_FOLDER}/${id}.${ext}`, blob);
  }

  // ---------- the add / edit form ----------
  function field(id, labelText, input, { help = "", optional = false } = {}) {
    const wrap = el("div", "form-group reviews-field");
    const label = el("label", null, labelText);
    label.htmlFor = id;
    if (optional) label.appendChild(el("span", "orders-optional", " (optional)"));
    input.id = id;
    wrap.append(label, input);
    if (help) {
      const small = el("small", "form-help", help);
      small.id = `${id}-help`;
      input.setAttribute("aria-describedby", small.id);
      wrap.appendChild(small);
    }
    return wrap;
  }

  function renderForm(review) {
    const isNew = !review.id;
    const form = el("form", "reviews-form");
    form.noValidate = true;
    const title = el("h3", "reviews-form-title", isNew ? "Add a review" : `Edit ${str(review.customer_name)}'s review`);
    title.tabIndex = -1;
    form.appendChild(title);
    if (!isNew && review.verified) {
      form.appendChild(el("p", "form-help", "This review came from the customer's tracking page (verified order). Fix typos only: keep their words."));
    }

    const layout = el("div", "reviews-form-layout");
    const fields = el("div", "reviews-form-fields");
    const previewWrap = el("div", "reviews-preview");
    previewWrap.appendChild(el("p", "reviews-preview-label", "Preview"));
    const previewSlot = el("div", "reviews-preview-slot");
    previewSlot.setAttribute("aria-live", "off");
    previewWrap.appendChild(previewSlot);

    const name = el("input");
    name.type = "text";
    name.maxLength = LIMITS.name;
    name.required = true;
    name.value = str(review.customer_name);
    name.placeholder = "e.g. Tolu";
    const area = el("input");
    area.type = "text";
    area.maxLength = LIMITS.area;
    area.value = str(review.area);
    area.placeholder = "e.g. Yaba";
    const grid = el("div", "orders-grid");
    grid.append(
      field("review-form-name", "First name", name, { help: "First name and area only, no surnames or phone numbers." }),
      field("review-form-area", "Area", area, { optional: true }),
    );
    fields.appendChild(grid);

    const quote = el("textarea");
    quote.rows = 5;
    quote.maxLength = LIMITS.quote;
    quote.required = true;
    quote.value = str(review.quote);
    const quoteField = field("review-form-quote", "Their words", quote, { help: "Paste their words as they wrote them." });
    const counter = el("small", "reviews-counter", `${charCount(quote.value)} / ${LIMITS.quote}`);
    quoteField.appendChild(counter);
    fields.appendChild(quoteField);

    const product = el("select");
    product.appendChild(Object.assign(el("option", null, "No product"), { value: "" }));
    state.products.forEach((p) => {
      const option = el("option", null, str(p.title));
      option.value = p.id;
      if (p.id === review.menu_item_id) option.selected = true;
      product.appendChild(option);
    });
    const rating = el("select");
    [["", "No hearts"], ["5", "♥♥♥♥♥ 5"], ["4", "♥♥♥♥ 4"], ["3", "♥♥♥ 3"], ["2", "♥♥ 2"], ["1", "♥ 1"]].forEach(([value, label]) => {
      const option = el("option", null, label);
      option.value = value;
      if (String(review.rating || "") === value) option.selected = true;
      rating.appendChild(option);
    });
    const grid2 = el("div", "orders-grid");
    grid2.append(field("review-form-product", "What they had", product, { optional: true }), field("review-form-rating", "Hearts", rating, { optional: true }));
    fields.appendChild(grid2);

    const source = el("select");
    SOURCES.forEach((value) => {
      const option = el("option", null, value);
      option.value = value;
      if ((review.source || "WhatsApp") === value) option.selected = true;
      source.appendChild(option);
    });
    const received = el("input");
    received.type = "date";
    received.value = str(review.received_on) || lagosToday();
    received.max = lagosToday();
    const grid3 = el("div", "orders-grid");
    grid3.append(field("review-form-source", "Where they said it", source), field("review-form-date", "When", received));
    fields.appendChild(grid3);

    // Photo (optional): menu-items bucket, reviews/ folder.
    const photoInput = el("input");
    photoInput.type = "file";
    photoInput.accept = "image/jpeg,image/png,image/webp";
    const photoField = field("review-form-photo", "Photo of the cake", photoInput, { optional: true, help: "Only with their permission. It's resized before upload." });
    let photoFile = null;
    let photoUrl = str(review.photo);
    let previewUrl = "";
    const removePhoto = button("Remove photo", "btn btn-secondary btn-small reviews-photo-remove", "times");
    removePhoto.hidden = !photoUrl;
    removePhoto.addEventListener("click", () => {
      photoFile = null;
      photoUrl = "";
      photoInput.value = "";
      removePhoto.hidden = true;
      paint();
    });
    photoInput.addEventListener("change", () => {
      photoFile = photoInput.files && photoInput.files[0] ? photoInput.files[0] : null;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = photoFile ? URL.createObjectURL(photoFile) : "";
      removePhoto.hidden = !photoFile && !photoUrl;
      paint();
    });
    photoField.appendChild(removePhoto);
    fields.appendChild(photoField);

    const consentWrap = el("label", "reviews-check");
    const consent = el("input");
    consent.type = "checkbox";
    consent.id = "review-form-consent";
    consent.checked = isNew ? false : Boolean(review.consent);
    consentWrap.append(consent, el("span", null, CONSENT_TEXT));
    fields.appendChild(consentWrap);

    const publishWrap = el("label", "reviews-check");
    const publish = el("input");
    publish.type = "checkbox";
    publish.id = "review-form-publish";
    publish.checked = isNew ? true : review.status === "published";
    publishWrap.append(publish, el("span", null, "Show it on the website now"));
    fields.appendChild(publishWrap);

    const status = el("p", "orders-form-status");
    status.setAttribute("role", "status");
    const actions = el("div", "orders-actions");
    const save = button(isNew ? "Save review" : "Save changes", "btn btn-admin", "save");
    save.type = "submit";
    const cancel = button("Cancel", "btn btn-secondary", "times");
    cancel.addEventListener("click", () => {
      state.editing = null;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      render();
      doc.getElementById("reviews-add-btn")?.focus();
    });
    actions.append(save, cancel);
    fields.append(actions, status);

    layout.append(fields, previewWrap);
    form.appendChild(layout);

    function current() {
      return {
        ...review,
        customer_name: name.value.trim() || "Their name",
        area: area.value.trim(),
        quote: quote.value.trim() || "Their words appear here.",
        rating: rating.value ? Number(rating.value) : null,
        menu_item_id: product.value || null,
        photo: previewUrl ? "https://preview.invalid/" : photoUrl || null,
        source: source.value,
        received_on: received.value || lagosToday(),
        verified: Boolean(review.verified),
      };
    }
    function paint() {
      counter.textContent = `${charCount(quote.value)} / ${LIMITS.quote}`;
      const node = card(current(), true);
      // The local photo is shown from the file itself (not uploaded yet).
      const img = node.querySelector?.(".rv-photo");
      if (img && previewUrl) img.src = previewUrl;
      previewSlot.replaceChildren(node);
      if (!global.TBReviews) return;
      // In the page already: measure now (layout is forced). First draw:
      // once the form is in the page.
      if (previewSlot.isConnected) global.TBReviews.syncReadMore(previewSlot);
      else global.requestAnimationFrame(() => global.TBReviews.syncReadMore(previewSlot));
    }
    [name, area, quote, product, rating, source, received].forEach((input) => {
      input.addEventListener("input", paint);
      input.addEventListener("change", paint);
    });
    paint();

    const fail = (message, focus) => {
      status.textContent = message;
      if (focus) focus.focus();
    };
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      status.textContent = "";
      const nameValue = name.value.trim();
      const quoteValue = quote.value.trim();
      if (!nameValue) return fail("Add their first name.", name);
      if (/\d{6,}/.test(nameValue.replace(/\s/g, ""))) return fail("No phone numbers in the name, please.", name);
      if (!quoteValue) return fail("Paste their words.", quote);
      if (charCount(quoteValue) > LIMITS.quote) return fail(`Keep it to ${LIMITS.quote} characters.`, quote);
      if (publish.checked && !consent.checked) return fail("Tick the consent box (they said yes) before it goes on the website.", consent);
      if (isNew && !consent.checked) return fail("Tick the consent box once they've said yes. Without it the review can't be added.", consent);
      const fieldsOut = {
        customer_name: nameValue,
        area: area.value.trim() || null,
        quote: quoteValue,
        rating: rating.value ? Number(rating.value) : null,
        menu_item_id: product.value || null,
        source: source.value,
        received_on: received.value || lagosToday(),
        consent: consent.checked,
        status: publish.checked ? "published" : review.status === "published" ? "hidden" : review.status || "pending",
      };
      const wasPublished = review.status === "published";
      if (publish.checked && !wasPublished) fieldsOut.sort_order = nextSortOrder();
      const oldPhotoPath = deletablePhotoPath(review.photo);
      const out = await act(isNew ? "review-add" : `review-${review.id}`, [save, cancel], isNew ? "Saving the review" : "Saving changes", async () => {
        let uploaded = "";
        if (photoFile) uploaded = await uploadPhoto(photoFile);
        fieldsOut.photo = uploaded || photoUrl || null;
        try {
          if (isNew) await request(ENDPOINT, "POST", fieldsOut, { headers: { Prefer: "return=minimal" } });
          else await request(`${ENDPOINT}?id=eq.${encodeURIComponent(review.id)}`, "PATCH", fieldsOut, { headers: { Prefer: "return=minimal" } });
        } catch (error) {
          // Don't leave an orphan photo behind.
          const path = deletablePhotoPath(uploaded);
          if (path && typeof global.deleteFromStorage === "function") await global.deleteFromStorage(PHOTO_BUCKET, path).catch(() => {});
          throw error;
        }
        // Replaced / removed photo: delete the old file (best effort).
        if (oldPhotoPath && oldPhotoPath !== deletablePhotoPath(fieldsOut.photo) && typeof global.deleteFromStorage === "function") {
          await global.deleteFromStorage(PHOTO_BUCKET, oldPhotoPath).catch(() => {});
        }
      });
      if (out.practice || out.skipped) return;
      if (!out.ok) return fail(errorText(out.error, "Couldn't save. Please try again."));
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      state.editing = null;
      notify(isNew ? "Review added." : "Review saved.", "success");
      await reload();
    });
    return form;
  }

  // ---------- list ----------
  function renderItem(review, list, index) {
    const li = el("li", `reviews-item reviews-item--${review.status}`);
    li.dataset.reviewId = review.id;
    li.appendChild(card(review));
    const meta = el("p", "reviews-meta");
    const bits = [];
    bits.push(review.verified ? "From their tracking page (verified order)" : "Added by you");
    if (!review.consent) bits.push("No consent yet: can't be shown");
    meta.textContent = bits.join(" · ");
    li.appendChild(meta);

    const actions = el("div", "orders-actions reviews-actions");
    const controls = [];
    const add = (b) => {
      controls.push(b);
      actions.appendChild(b);
      return b;
    };
    if (review.status !== "published") {
      const approveBtn = add(button(review.status === "hidden" ? "Show again" : "Approve", "btn btn-admin", "check"));
      approveBtn.setAttribute("aria-label", `${review.status === "hidden" ? "Show again" : "Approve"}: ${review.customer_name}'s review`);
      approveBtn.addEventListener("click", () => approve(review, controls));
    }
    if (review.status !== "hidden") {
      const hideBtn = add(button("Hide", "btn btn-secondary", "eye-slash"));
      hideBtn.setAttribute("aria-label", `Hide ${review.customer_name}'s review`);
      hideBtn.addEventListener("click", () => hide(review, controls));
    }
    const editBtn = add(button("Edit", "btn btn-secondary", "pen"));
    editBtn.setAttribute("aria-label", `Edit ${review.customer_name}'s review`);
    editBtn.addEventListener("click", () => {
      state.editing = review;
      render();
      doc.querySelector(".reviews-form-title")?.focus();
    });
    const delBtn = add(button("Delete", "btn btn-danger", "trash"));
    delBtn.setAttribute("aria-label", `Delete ${review.customer_name}'s review`);
    delBtn.addEventListener("click", () => remove(review, controls));
    if (review.status === "published") {
      [
        [-1, "arrow-up", "up"],
        [1, "arrow-down", "down"],
      ].forEach(([step, iconName, word]) => {
        const b = el("button", "btn btn-secondary btn-small reviews-move");
        b.type = "button";
        b.dataset.step = String(step);
        b.appendChild(icon(iconName));
        b.setAttribute("aria-label", `Move ${review.customer_name}'s review ${word}`);
        b.disabled = index + step < 0 || index + step >= list.length;
        b.addEventListener("click", () => move(review, step, controls));
        controls.push(b);
        actions.appendChild(b);
      });
    }
    li.appendChild(actions);
    return li;
  }

  function renderSection(titleText, status, emptyText, help = "") {
    const list = byStatus(status);
    const section = el("section", `reviews-section reviews-section--${status}`);
    const h3 = el("h3", "reviews-section-title", `${titleText} (${list.length})`);
    h3.id = `reviews-section-${status}`;
    section.setAttribute("aria-labelledby", h3.id);
    section.appendChild(h3);
    if (help) section.appendChild(el("p", "form-help", help));
    if (!list.length) {
      section.appendChild(el("p", "orders-empty", emptyText));
      return section;
    }
    const ul = el("ul", "reviews-list");
    list.forEach((review, index) => ul.appendChild(renderItem(review, list, index)));
    section.appendChild(ul);
    return section;
  }

  function render() {
    const root = state.root || doc.getElementById("reviews-root");
    if (!root) return;
    state.root = root;
    updateBadge();
    if (state.supported === false) {
      root.replaceChildren(el("p", "orders-missing", MISSING_SQL_MESSAGE));
      return;
    }
    const frag = doc.createDocumentFragment();
    const bar = el("div", "reviews-bar");
    const addBtn = button(state.editing && !state.editing.id ? "Close the form" : "Add a review", "btn btn-admin", state.editing && !state.editing.id ? "times" : "plus");
    addBtn.id = "reviews-add-btn";
    addBtn.addEventListener("click", () => {
      state.editing = state.editing && !state.editing.id ? null : {};
      render();
      if (state.editing) doc.querySelector(".reviews-form-title")?.focus();
      else doc.getElementById("reviews-add-btn")?.focus();
    });
    bar.appendChild(addBtn);
    frag.appendChild(bar);
    // The open form is built once per opening and kept across re-renders
    // (a live update reloads this tab while she types): text, the chosen
    // photo and the preview all stay.
    let focus = null;
    if (state.editing) {
      if (!state.formNode || state.formFor !== state.editing) {
        state.formNode = renderForm(state.editing);
        state.formFor = state.editing;
      } else {
        const active = doc.activeElement;
        if (active && state.formNode.contains(active)) {
          focus = { node: active, start: null, end: null };
          try {
            focus.start = active.selectionStart;
            focus.end = active.selectionEnd;
          } catch {}
        }
      }
      frag.appendChild(state.formNode);
    } else {
      state.formNode = null;
      state.formFor = null;
    }
    frag.appendChild(renderSection("Waiting", "pending", "No new reviews waiting.", "From customers' tracking pages. Read it, then Approve to put it on the website."));
    frag.appendChild(renderSection("On the site", "published", "Nothing on the website yet. The home page section stays hidden until there's one.", "In this order on the home page (up to 12) and on each product's page (up to 3)."));
    frag.appendChild(renderSection("Hidden", "hidden", "Nothing hidden."));
    root.replaceChildren(frag);
    if (focus) {
      focus.node.focus({ preventScroll: true });
      try {
        if (focus.start !== null) focus.node.setSelectionRange(focus.start, focus.end);
      } catch {}
    }
    if (global.TBReviews) global.requestAnimationFrame(() => global.TBReviews.syncReadMore(root));
  }

  // ---------- entry points ----------
  async function loadTab() {
    const root = doc.getElementById("reviews-root");
    if (!root) return;
    state.root = root;
    if (state.loading) return;
    state.loading = true;
    if (!state.reviews.length) root.replaceChildren(el("p", "form-help", "Loading reviews…"));
    try {
      await loadCardAssets().catch(() => {});
      await reload();
    } catch (error) {
      root.replaceChildren(el("p", "orders-missing", "Couldn't load the reviews. Check your connection and open the tab again."));
    } finally {
      state.loading = false;
    }
  }

  // Badge only: how many are waiting (a HEAD-sized GET of ids).
  async function onAdminReady() {
    try {
      const rows = await request(`${ENDPOINT}?select=id&status=eq.pending`, "GET", null, { retries: 1 });
      const waiting = Array.isArray(rows) ? rows.length : 0;
      const badge = doc.getElementById("reviews-tab-badge");
      if (badge) {
        badge.textContent = String(waiting);
        badge.hidden = waiting === 0;
        badge.setAttribute("aria-label", `${waiting} waiting`);
      }
    } catch {}
  }

  // The admin tour closes a practice form when a lesson ends (Cancel also
  // frees the photo preview).
  function closeForm() {
    if (!state.editing) return;
    const cancel = doc.querySelector(".reviews-form .orders-actions .btn-secondary");
    if (cancel) cancel.click();
    else {
      state.editing = null;
      render();
    }
  }

  // Logout: clear the "waiting" badge (it was the signed-in count).
  function stop() {
    const badge = doc.getElementById("reviews-tab-badge");
    if (badge) {
      badge.textContent = "";
      badge.hidden = true;
    }
  }

  global.TBAdminReviews = { loadTab, onAdminReady, closeForm, stop };
})(typeof window !== "undefined" ? window : null);
