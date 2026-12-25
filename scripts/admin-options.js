/* ================== admin-options.js ==================
   Product options (option sets round). admin-panel.html only, loaded
   (deferred) before admin.js, which calls in through TBAdminOptions.

   - The product form's "Options" section: Flavour, Size, Colour and any
     other option, each with its own list of choices or a saved set.
   - The "Options" tab: saved option sets (e.g. "Cake sizes"), edited in
     one place and used by many products.

   Tables (supabase/supabase-option-sets.sql): option_sets,
   option_set_values, plus kind / sort_order / option_set_id on
   product_option_groups and sort_order / swatch / is_custom_text on
   product_option_values. Until that SQL has run, both places say so and
   change nothing.

   Uses admin.js helpers at call time (secureRequest, runAdminAction,
   showNotification, showPopup, ...). DOM built with createElement only.
   ====================================================== */
(function initTbAdminOptions(global) {
  if (!global || global.TBAdminOptions) return;

  const ENDPOINTS = {
    sets: "/rest/v1/option_sets",
    setValues: "/rest/v1/option_set_values",
    groups:
      global.API_ENDPOINTS?.MENU_OPTION_GROUPS || "/rest/v1/product_option_groups",
    values:
      global.API_ENDPOINTS?.MENU_OPTION_VALUES || "/rest/v1/product_option_values",
  };
  const KINDS = ["flavour", "size", "colour", "custom"];
  const KIND_LABELS = {
    flavour: "Flavour",
    size: "Size",
    colour: "Colour",
    custom: "Other option",
  };
  const KIND_PLACEHOLDERS = {
    flavour: "e.g. Chocolate",
    size: 'e.g. 8 inch',
    colour: "e.g. Pink",
    custom: "e.g. Extra candles",
  };
  const OTHER_COLOUR_NAME = "Other colour";
  const NAME_MAX = 120;
  const OPTION_NAME_MAX = 80;
  const PRICE_LIMIT = 10000000;
  const SWATCH_PATTERN = /^#[0-9a-fA-F]{6}$/;
  const MISSING_SQL_MESSAGE =
    "Options need a database update first: run supabase/supabase-option-sets.sql in Supabase, then reload this page.";
  const VALUE_COLUMNS = "id,name,price_adjustment,sort_order,swatch,is_custom_text";

  const state = {
    supported: null, // null = not checked yet
    sets: [], // [{ id, name, kind, required, values: [...] }]
    usage: new Map(), // set id -> Set of product ids
    setsLoaded: false,
    // product form
    productId: "",
    loadedOk: false,
    loadedGroups: [], // as loaded, to diff against
    blocks: [],
    nextKey: 1,
    // options tab
    editingSet: null,
  };

  // ---------- small helpers ----------
  const str = (value) => (value === null || value === undefined ? "" : String(value));
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const money = (value) => global.toMoney(value, 0);
  const priceLabel = (value) => {
    const amount = money(value);
    if (!amount) return "";
    return `${amount > 0 ? "+" : "-"}₦${global.formatPrice(Math.abs(amount))}`;
  };
  const request = (endpoint, method = "GET", data = null, options = {}) =>
    global.secureRequest(endpoint, method, data, { authRequired: true, ...options });
  const created = (result) => str(Array.isArray(result) ? result[0]?.id : result?.id).trim();
  const enc = encodeURIComponent;

  function normalizeValue(raw = {}) {
    const swatch = str(raw.swatch).trim();
    return {
      id: str(raw.id).trim(),
      name: str(raw.name).trim(),
      price_adjustment: money(raw.price_adjustment),
      sort_order: Number(raw.sort_order) || 0,
      swatch: SWATCH_PATTERN.test(swatch) ? swatch.toLowerCase() : "",
      is_custom_text: raw.is_custom_text === true,
    };
  }

  const sortValues = (values) =>
    [...values].sort((a, b) => a.sort_order - b.sort_order);

  function normalizeKind(value) {
    const kind = str(value).toLowerCase();
    return KINDS.includes(kind) ? kind : "custom";
  }

  // Has supabase-option-sets.sql run? A plain read with the public key
  // (the sets are publicly readable): no retries, nothing logged.
  // 404/400 = not yet; anything else (offline) is asked again next time.
  async function detectSupport() {
    if (state.supported === true) return true;
    const config = global.SUPABASE_CONFIG || {};
    const response = await fetch(`${config.URL}${ENDPOINTS.sets}?select=id&limit=1`, {
      headers: { apikey: config.ANON_KEY, Authorization: `Bearer ${config.ANON_KEY}` },
    });
    if (response.ok) {
      state.supported = true;
    } else if (response.status === 404 || response.status === 400) {
      state.supported = false;
    } else {
      state.supported = null;
      throw new Error(`HTTP ${response.status}`);
    }
    return state.supported;
  }

  async function loadSets(force = false) {
    if (state.setsLoaded && !force) return state.sets;
    const [sets, links] = await Promise.all([
      request(
        `${ENDPOINTS.sets}?select=id,name,kind,required,option_set_values(${VALUE_COLUMNS})&order=name.asc&option_set_values.order=sort_order.asc,created_at.asc`,
      ),
      request(
        `${ENDPOINTS.groups}?select=product_id,option_set_id&option_set_id=not.is.null`,
      ),
    ]);
    state.sets = global.toArray(sets).map((set) => ({
      id: str(set.id),
      name: str(set.name),
      kind: normalizeKind(set.kind),
      required: set.required !== false,
      values: sortValues(global.toArray(set.option_set_values).map(normalizeValue)),
    }));
    state.usage = new Map();
    global.toArray(links).forEach((link) => {
      const setId = str(link.option_set_id);
      if (!state.usage.has(setId)) state.usage.set(setId, new Set());
      state.usage.get(setId).add(str(link.product_id));
    });
    state.setsLoaded = true;
    return state.sets;
  }

  const findSet = (id) => state.sets.find((set) => set.id === id) || null;

  function invalidatePublicOptionCaches() {
    try {
      global.invalidateEndpointCache(ENDPOINTS.groups);
      global.invalidateEndpointCache(ENDPOINTS.values);
      global.invalidateEndpointCache(ENDPOINTS.sets);
      global.markPublicContentCacheDirty();
    } catch {}
  }

  // Diff a list of choices against what is stored. parentKey/parentId:
  // group_id (a product's own list) or set_id (a saved set).
  async function syncValues(endpoint, parentKey, parentId, oldValues, newValues) {
    const oldById = new Map(oldValues.filter((v) => v.id).map((v) => [v.id, v]));
    const keep = new Set();
    for (let index = 0; index < newValues.length; index += 1) {
      const value = newValues[index];
      const payload = {
        [parentKey]: parentId,
        name: value.name,
        price_adjustment: money(value.price_adjustment),
        sort_order: index,
        swatch: value.swatch || null,
        is_custom_text: value.is_custom_text === true,
      };
      const before = value.id ? oldById.get(value.id) : null;
      if (before) {
        keep.add(value.id);
        const same =
          before.name === payload.name &&
          money(before.price_adjustment) === payload.price_adjustment &&
          before.sort_order === index &&
          (before.swatch || null) === payload.swatch &&
          before.is_custom_text === payload.is_custom_text;
        if (!same) {
          await request(`${endpoint}?id=eq.${enc(value.id)}`, "PATCH", payload);
        }
      } else {
        await request(endpoint, "POST", payload, {
          headers: { Prefer: "return=representation" },
        });
      }
    }
    for (const id of oldById.keys()) {
      if (!keep.has(id)) {
        await request(`${endpoint}?id=eq.${enc(id)}`, "DELETE");
      }
    }
  }

  // ---------- the list of choices (shared by products and sets) ----------
  // Returns { root, read() -> { values } | { error, focus } }.
  function createChoiceEditor({ kind, values = [], idPrefix }) {
    const isColour = kind === "colour";
    const root = el("div", "opt-choices");
    const list = el("ol", "opt-choice-list");
    const otherValue = values.find((value) => value.is_custom_text) || null;
    const regular = values.filter((value) => !value.is_custom_text);

    const head = el("div", "opt-choice-head");
    head.setAttribute("aria-hidden", "true");
    head.append(el("span", "", "Choice"), el("span", "", "Extra price (₦)"));
    if (isColour) head.appendChild(el("span", "", "Colour dot"));
    root.append(head, list);

    let rowCounter = 0;
    function syncMoves() {
      const rows = Array.from(list.children);
      rows.forEach((row, index) => {
        row.querySelector('[data-move="up"]').disabled = index === 0;
        row.querySelector('[data-move="down"]').disabled = index === rows.length - 1;
        row.querySelector('[data-remove="true"]').disabled = rows.length === 1;
      });
    }

    function addRow(value = {}, focus = false) {
      rowCounter += 1;
      const rowId = `${idPrefix}-choice-${rowCounter}`;
      const row = el("li", "opt-choice-row");
      if (value.id) row.dataset.valueId = value.id;

      const name = el("input", "opt-choice-name");
      name.type = "text";
      name.id = `${rowId}-name`;
      name.maxLength = NAME_MAX;
      name.placeholder = KIND_PLACEHOLDERS[kind] || "";
      name.value = value.name || "";
      name.setAttribute("aria-label", "Choice name");

      const priceWrap = el("label", "opt-choice-price");
      priceWrap.appendChild(el("span", "opt-choice-price-sign", "+₦"));
      const price = el("input");
      price.type = "number";
      price.inputMode = "numeric";
      price.step = "50";
      price.min = String(-PRICE_LIMIT);
      price.max = String(PRICE_LIMIT);
      price.placeholder = "0";
      price.value = value.price_adjustment ? String(money(value.price_adjustment)) : "";
      price.setAttribute("aria-label", "Extra price in naira (leave empty for none)");
      priceWrap.appendChild(price);
      row.append(name, priceWrap);

      if (isColour) {
        const swatchWrap = el("div", "opt-choice-swatch");
        const toggleLabel = el("label", "opt-choice-swatch-toggle");
        const toggle = el("input");
        toggle.type = "checkbox";
        toggle.checked = Boolean(value.swatch);
        toggleLabel.append(toggle, document.createTextNode(" Dot"));
        const color = el("input");
        color.type = "color";
        color.value = value.swatch || "#e8a0b4";
        color.disabled = !toggle.checked;
        color.setAttribute("aria-label", "Colour of the dot");
        toggle.addEventListener("change", () => {
          color.disabled = !toggle.checked;
        });
        swatchWrap.append(toggleLabel, color);
        row.appendChild(swatchWrap);
      }

      const actions = el("div", "opt-choice-actions");
      const up = global.makeAdminIconButton(
        "fa-arrow-up",
        "Move choice up",
        "btn btn-secondary btn-small home-section-move",
      );
      up.dataset.move = "up";
      const down = global.makeAdminIconButton(
        "fa-arrow-down",
        "Move choice down",
        "btn btn-secondary btn-small home-section-move",
      );
      down.dataset.move = "down";
      const remove = global.makeAdminIconButton(
        "fa-trash",
        "Remove choice",
        "btn btn-secondary btn-small home-section-move opt-remove",
      );
      remove.dataset.remove = "true";
      up.addEventListener("click", () => {
        if (row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
        syncMoves();
        (up.disabled ? down : up).focus();
      });
      down.addEventListener("click", () => {
        if (row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
        syncMoves();
        (down.disabled ? up : down).focus();
      });
      remove.addEventListener("click", () => {
        const next = row.nextElementSibling || row.previousElementSibling;
        row.remove();
        syncMoves();
        next?.querySelector(".opt-choice-name")?.focus();
      });
      actions.append(up, down, remove);
      row.appendChild(actions);
      list.appendChild(row);
      syncMoves();
      if (focus) name.focus();
    }

    (regular.length ? regular : [{}]).forEach((value) => addRow(value));

    const add = global.makeAdminTextButton("Add a choice", "fa-plus", "btn btn-secondary btn-small opt-add-choice");
    add.addEventListener("click", () => addRow({}, true));
    root.appendChild(add);

    let otherToggle = null;
    if (isColour) {
      const otherLabel = el("label", "opt-check");
      otherToggle = el("input");
      otherToggle.type = "checkbox";
      otherToggle.checked = Boolean(otherValue);
      otherLabel.append(
        otherToggle,
        document.createTextNode(` Offer "${OTHER_COLOUR_NAME} (tell us)": the customer types the colour`),
      );
      root.appendChild(otherLabel);
    }

    // lenient: the rows as typed, no checks (kept across a re-render).
    function read({ lenient = false } = {}) {
      const out = [];
      const seen = new Set();
      for (const row of Array.from(list.children)) {
        const nameInput = row.querySelector(".opt-choice-name");
        const priceInput = row.querySelector(".opt-choice-price input");
        const name = str(nameInput.value).trim().replace(/\s+/g, " ");
        const rawPrice = str(priceInput.value).trim();
        if (lenient) {
          const toggle = row.querySelector(".opt-choice-swatch-toggle input");
          const color = row.querySelector('.opt-choice-swatch input[type="color"]');
          out.push({
            id: row.dataset.valueId || "",
            name,
            price_adjustment: Number.isFinite(Number(rawPrice)) ? money(rawPrice || 0) : 0,
            swatch: toggle?.checked ? str(color?.value).toLowerCase() : "",
            is_custom_text: false,
          });
          continue;
        }
        if (!name) {
          if (!rawPrice && list.children.length > 1) continue; // empty spare row
          return { error: "Each choice needs a name.", focus: nameInput };
        }
        const key = name.toLowerCase();
        if (seen.has(key)) {
          return { error: `"${name}" is in the list twice.`, focus: nameInput };
        }
        seen.add(key);
        const price = rawPrice === "" ? 0 : Number(rawPrice);
        if (!Number.isFinite(price) || Math.abs(price) > PRICE_LIMIT) {
          return { error: `The extra price for "${name}" is not a valid amount.`, focus: priceInput };
        }
        let swatch = "";
        if (isColour) {
          const toggle = row.querySelector(".opt-choice-swatch-toggle input");
          const color = row.querySelector('.opt-choice-swatch input[type="color"]');
          if (toggle?.checked && SWATCH_PATTERN.test(str(color?.value))) {
            swatch = color.value.toLowerCase();
          }
        }
        out.push({
          id: row.dataset.valueId || "",
          name,
          price_adjustment: money(price),
          swatch,
          is_custom_text: false,
        });
      }
      if (!out.length && !lenient) {
        return { error: "Add at least one choice.", focus: list.querySelector(".opt-choice-name") };
      }
      if (otherToggle?.checked) {
        out.push({
          id: otherValue?.id || "",
          name: otherValue?.name || OTHER_COLOUR_NAME,
          price_adjustment: money(otherValue?.price_adjustment || 0),
          swatch: "",
          is_custom_text: true,
        });
      }
      return { values: out };
    }

    return { root, read };
  }

  function choiceSummary(values) {
    return values
      .map((value) => {
        const label = value.is_custom_text ? `${value.name} (customer types it)` : value.name;
        const price = priceLabel(value.price_adjustment);
        return price ? `${label} ${price}` : label;
      })
      .join(" · ");
  }

  // ---------- product form: Options section ----------
  const getSection = () => document.getElementById("menu-options-editor");

  function newBlock(kind, from = {}) {
    const block = {
      key: state.nextKey++,
      id: from.id || "",
      kind,
      name: from.name || (kind === "custom" ? "" : KIND_LABELS[kind]),
      required: from.required !== undefined ? from.required !== false : true,
      multiple: from.type === "multiple",
      max: from.max_selections ? String(from.max_selections) : "",
      setId: from.option_set_id || "",
      values: from.values || [],
      editor: null,
    };
    return block;
  }

  function setSectionMessage(message, isError = false) {
    const section = getSection();
    if (!section) return;
    const note = el("p", isError ? "form-help opt-note opt-note--error" : "form-help opt-note", message);
    section.replaceChildren(note);
  }

  function renderSection() {
    const section = getSection();
    if (!section) return;
    if (state.supported === false) {
      setSectionMessage(MISSING_SQL_MESSAGE, true);
      return;
    }
    if (!state.loadedOk) return;

    const intro = el(
      "p",
      "form-help",
      "Choices the customer makes on this product, such as flavour or size. Turn on the ones it has; leave them all off if there are none.",
    );
    const toggles = el("div", "opt-toggles");
    toggles.setAttribute("role", "group");
    toggles.setAttribute("aria-label", "Options this product has");
    ["flavour", "size", "colour"].forEach((kind) => {
      const on = state.blocks.some((block) => block.kind === kind);
      const button = el("button", `btn btn-small opt-toggle${on ? " is-on" : ""}`);
      button.type = "button";
      button.setAttribute("aria-pressed", on ? "true" : "false");
      const icon = el("i", `fas ${on ? "fa-check" : "fa-plus"}`);
      icon.setAttribute("aria-hidden", "true");
      button.append(icon, document.createTextNode(` ${KIND_LABELS[kind]}`));
      button.addEventListener("click", () => {
        captureBlocks();
        if (on) {
          state.blocks = state.blocks.filter((block) => block.kind !== kind);
        } else {
          state.blocks.push(newBlock(kind));
        }
        renderSection();
        const target = on
          ? getSection()?.querySelector(`.opt-toggle[data-kind="${kind}"]`)
          : getSection()?.querySelector(`.opt-block[data-kind="${kind}"] select, .opt-block[data-kind="${kind}"] input`);
        target?.focus();
      });
      button.dataset.kind = kind;
      toggles.appendChild(button);
    });
    const addOther = global.makeAdminTextButton("Add another option", "fa-plus", "btn btn-secondary btn-small");
    addOther.addEventListener("click", () => {
      captureBlocks();
      state.blocks.push(newBlock("custom"));
      renderSection();
      const blocks = getSection()?.querySelectorAll(".opt-block");
      blocks?.[blocks.length - 1]?.querySelector(".opt-block-name")?.focus();
    });
    toggles.appendChild(addOther);

    const list = el("div", "opt-blocks");
    state.blocks.forEach((block, index) => list.appendChild(renderBlock(block, index)));
    section.replaceChildren(intro, toggles, list);
  }

  function renderBlock(block, index) {
    const card = el("fieldset", "opt-block");
    card.dataset.kind = block.kind;
    card.dataset.key = String(block.key);
    const idPrefix = `opt-b${block.key}`;

    const legend = el("legend", "opt-block-legend", block.kind === "custom" ? "Other option" : KIND_LABELS[block.kind]);
    card.appendChild(legend);

    const top = el("div", "opt-block-top");
    const nameField = el("div", "home-section-field");
    const nameLabel = el("label", "", "Name customers see");
    nameLabel.htmlFor = `${idPrefix}-name`;
    const nameInput = el("input", "opt-block-name");
    nameInput.type = "text";
    nameInput.id = `${idPrefix}-name`;
    nameInput.maxLength = OPTION_NAME_MAX;
    nameInput.value = block.name;
    nameInput.placeholder = block.kind === "custom" ? "e.g. Candles" : KIND_LABELS[block.kind];
    nameField.append(nameLabel, nameInput);

    const sourceField = el("div", "home-section-field");
    const sourceLabel = el("label", "", "Choices");
    sourceLabel.htmlFor = `${idPrefix}-source`;
    const source = el("select", "opt-block-source");
    source.id = `${idPrefix}-source`;
    const own = el("option", "", "Just for this product");
    own.value = "";
    source.appendChild(own);
    const sameKind = state.sets.filter((set) => set.kind === block.kind);
    const otherKind = state.sets.filter((set) => set.kind !== block.kind);
    const addSetOptions = (sets, parent) =>
      sets.forEach((set) => {
        const option = el("option", "", `Saved set: ${set.name} (${set.values.length} choices)`);
        option.value = set.id;
        parent.appendChild(option);
      });
    addSetOptions(sameKind, source);
    if (otherKind.length) {
      const group = el("optgroup");
      group.label = "Other saved sets";
      addSetOptions(otherKind, group);
      source.appendChild(group);
    }
    if (block.setId && !findSet(block.setId)) {
      const missing = el("option", "", "Saved set (not found)");
      missing.value = block.setId;
      source.appendChild(missing);
    }
    source.value = block.setId;
    sourceField.append(sourceLabel, source);

    const moves = el("div", "home-section-moves opt-block-moves");
    const up = global.makeAdminIconButton("fa-arrow-up", `Move ${block.name || "option"} up`, "btn btn-secondary btn-small home-section-move");
    const down = global.makeAdminIconButton("fa-arrow-down", `Move ${block.name || "option"} down`, "btn btn-secondary btn-small home-section-move");
    const remove = global.makeAdminIconButton("fa-trash", `Remove ${block.name || "option"}`, "btn btn-secondary btn-small home-section-move opt-remove");
    up.disabled = index === 0;
    down.disabled = index === state.blocks.length - 1;
    const move = (delta) => {
      captureBlocks();
      const from = state.blocks.indexOf(block);
      const to = from + delta;
      if (to < 0 || to >= state.blocks.length) return;
      state.blocks.splice(from, 1);
      state.blocks.splice(to, 0, block);
      renderSection();
      getSection()?.querySelector(`.opt-block[data-key="${block.key}"] .home-section-move:not(:disabled)`)?.focus();
    };
    up.addEventListener("click", () => move(-1));
    down.addEventListener("click", () => move(1));
    remove.addEventListener("click", () => {
      captureBlocks();
      state.blocks = state.blocks.filter((item) => item !== block);
      renderSection();
    });
    moves.append(up, down, remove);
    top.append(nameField, sourceField, moves);
    card.appendChild(top);

    const body = el("div", "opt-block-body");
    card.appendChild(body);
    const drawBody = () => {
      body.replaceChildren();
      block.editor = null;
      const set = findSet(source.value);
      if (source.value) {
        const summary = el("p", "opt-set-summary", set ? choiceSummary(set.values) : "This saved set was not found.");
        const hint = el("small", "form-help", "Change these choices in the Options tab; every product using the set follows.");
        body.append(summary, hint);
        return;
      }
      block.editor = createChoiceEditor({
        kind: block.kind,
        values: block.setId ? [] : block.values,
        idPrefix,
      });
      body.appendChild(block.editor.root);
    };
    source.addEventListener("change", () => {
      const set = findSet(source.value);
      if (set && !block.id) requiredInput.checked = set.required;
      drawBody();
    });

    const flags = el("div", "opt-flags");
    const requiredLabel = el("label", "opt-check");
    const requiredInput = el("input", "opt-block-required");
    requiredInput.type = "checkbox";
    requiredInput.checked = block.required;
    requiredLabel.append(requiredInput, document.createTextNode(" Customers must choose"));
    flags.appendChild(requiredLabel);
    if (block.kind === "custom") {
      const multiLabel = el("label", "opt-check");
      const multiInput = el("input", "opt-block-multiple");
      multiInput.type = "checkbox";
      multiInput.checked = block.multiple;
      multiLabel.append(multiInput, document.createTextNode(" Customers can pick more than one"));
      const maxLabel = el("label", "opt-max");
      maxLabel.appendChild(document.createTextNode("Up to "));
      const maxInput = el("input", "opt-block-max");
      maxInput.type = "number";
      maxInput.min = "1";
      maxInput.max = "50";
      maxInput.placeholder = "any";
      maxInput.value = block.max;
      maxInput.setAttribute("aria-label", "Most choices a customer can pick (empty for any)");
      maxLabel.appendChild(maxInput);
      maxLabel.hidden = !multiInput.checked;
      multiInput.addEventListener("change", () => {
        maxLabel.hidden = !multiInput.checked;
      });
      flags.append(multiLabel, maxLabel);
    }
    card.appendChild(flags);
    drawBody();
    return card;
  }

  // Reads the inputs back into state.blocks (before a re-render).
  function captureBlocks() {
    const section = getSection();
    if (!section) return;
    state.blocks.forEach((block) => {
      const card = section.querySelector(`.opt-block[data-key="${block.key}"]`);
      if (!card) return;
      block.name = str(card.querySelector(".opt-block-name")?.value);
      block.setId = str(card.querySelector(".opt-block-source")?.value);
      block.required = Boolean(card.querySelector(".opt-block-required")?.checked);
      const multi = card.querySelector(".opt-block-multiple");
      if (multi) block.multiple = multi.checked;
      const max = card.querySelector(".opt-block-max");
      if (max) block.max = str(max.value);
      if (block.editor) block.values = block.editor.read({ lenient: true }).values;
    });
  }

  async function loadForProduct(productId) {
    state.productId = str(productId).trim();
    state.loadedOk = false;
    state.loadedGroups = [];
    state.blocks = [];
    const section = getSection();
    if (!section) return;
    setSectionMessage("Loading options...");
    try {
      if (!(await detectSupport())) {
        renderSection();
        return;
      }
      await loadSets(true);
      let groups = [];
      if (state.productId) {
        groups = await request(
          `${ENDPOINTS.groups}?select=id,name,type,required,max_selections,kind,sort_order,option_set_id,product_option_values(${VALUE_COLUMNS})&product_id=eq.${enc(state.productId)}&order=sort_order.asc,created_at.asc&product_option_values.order=sort_order.asc,created_at.asc`,
        );
      }
      state.loadedGroups = global.toArray(groups).map((group) => ({
        id: str(group.id),
        name: str(group.name),
        type: group.type === "multiple" ? "multiple" : "single",
        required: group.required === true,
        max_selections: group.max_selections || null,
        kind: normalizeKind(group.kind),
        option_set_id: str(group.option_set_id),
        values: sortValues(global.toArray(group.product_option_values).map(normalizeValue)),
      }));
      state.blocks = state.loadedGroups.map((group) => newBlock(group.kind, group));
      state.loadedOk = true;
      renderSection();
    } catch (error) {
      console.error("Could not load product options:", error);
      setSectionMessage(
        "Options could not be loaded, so they are left as they are. Close the form and open it again to retry.",
        true,
      );
    }
  }

  // Before saving the product: everything valid? Never throws.
  // { enabled: false } = leave the stored options alone.
  function collect() {
    if (!state.loadedOk || state.supported !== true) return { enabled: false };
    captureBlocks();
    const groups = [];
    const names = new Set();
    for (let index = 0; index < state.blocks.length; index += 1) {
      const block = state.blocks[index];
      const card = getSection()?.querySelector(`.opt-block[data-key="${block.key}"]`);
      const nameInput = card?.querySelector(".opt-block-name");
      const name = block.name.trim().replace(/\s+/g, " ");
      if (!name) {
        return { error: "Give each option a name, e.g. Candles.", focus: nameInput };
      }
      if (names.has(name.toLowerCase())) {
        return { error: `Two options are called "${name}".`, focus: nameInput };
      }
      names.add(name.toLowerCase());
      let values = [];
      if (!block.setId) {
        const read = block.editor ? block.editor.read() : { values: block.values };
        if (read.error) return { error: `${name}: ${read.error}`, focus: read.focus };
        values = read.values;
        if (!values.length) return { error: `${name}: add at least one choice.`, focus: nameInput };
      }
      const multiple = block.kind === "custom" && block.multiple;
      let max = null;
      if (multiple && block.max.trim()) {
        max = Number(block.max);
        if (!Number.isInteger(max) || max < 1 || max > 50) {
          return {
            error: `${name}: "up to" must be a whole number from 1 to 50, or empty.`,
            focus: card?.querySelector(".opt-block-max"),
          };
        }
      }
      groups.push({
        id: block.id,
        name,
        kind: block.kind,
        type: multiple ? "multiple" : "single",
        required: block.required,
        max_selections: max,
        option_set_id: block.setId || null,
        values,
      });
    }
    return { enabled: true, groups };
  }

  // After the product row is saved. Throws with an owner-readable message.
  async function saveForProduct(productId, plan) {
    if (!plan || !plan.enabled) return false;
    const id = str(productId).trim();
    if (!id) return false;
    let changed = false;
    try {
      // A product saved as new has no loaded groups.
      const loaded = state.productId === id ? state.loadedGroups : [];
      const loadedById = new Map(loaded.map((group) => [group.id, group]));
      const kept = new Set();
      for (let index = 0; index < plan.groups.length; index += 1) {
        const group = plan.groups[index];
        const payload = {
          product_id: id,
          name: group.name,
          type: group.type,
          required: group.required,
          max_selections: group.max_selections,
          kind: group.kind,
          sort_order: index,
          option_set_id: group.option_set_id,
        };
        const before = group.id ? loadedById.get(group.id) : null;
        let groupId = before ? group.id : "";
        if (before) {
          kept.add(groupId);
          const same =
            before.name === payload.name &&
            before.type === payload.type &&
            before.required === payload.required &&
            (before.max_selections || null) === payload.max_selections &&
            before.kind === payload.kind &&
            (before.option_set_id || null) === payload.option_set_id &&
            loaded.indexOf(before) === index;
          if (!same) {
            await request(`${ENDPOINTS.groups}?id=eq.${enc(groupId)}`, "PATCH", payload);
            changed = true;
          }
        } else {
          groupId = created(
            await request(ENDPOINTS.groups, "POST", payload, {
              headers: { Prefer: "return=representation" },
            }),
          );
          if (!groupId) throw new Error("the option was not created");
          changed = true;
        }
        const oldValues = before ? before.values : [];
        // A saved set brings its own choices: the product keeps none.
        const newValues = group.option_set_id ? [] : group.values;
        const valuesBefore = JSON.stringify(oldValues.map((v) => [v.id, v.name, money(v.price_adjustment), v.swatch, v.is_custom_text]));
        const valuesAfter = JSON.stringify(newValues.map((v) => [v.id, v.name, money(v.price_adjustment), v.swatch, v.is_custom_text]));
        if (valuesBefore !== valuesAfter) {
          await syncValues(ENDPOINTS.values, "group_id", groupId, oldValues, newValues);
          changed = true;
        }
      }
      for (const group of loaded) {
        if (kept.has(group.id)) continue;
        await request(`${ENDPOINTS.values}?group_id=eq.${enc(group.id)}`, "DELETE");
        await request(`${ENDPOINTS.groups}?id=eq.${enc(group.id)}`, "DELETE");
        changed = true;
      }
    } catch (error) {
      throw new Error(
        `The product was saved, but its options could not be saved (${error?.message || "request failed"}). Open the product again to check them.`,
      );
    } finally {
      if (changed) invalidatePublicOptionCaches();
    }
    if (changed) {
      state.setsLoaded = false; // "used by" counts may have changed
    }
    return changed;
  }

  function reset() {
    state.productId = "";
    state.loadedGroups = [];
    state.blocks = [];
    state.loadedOk = false;
    const section = getSection();
    if (section) section.replaceChildren();
  }

  // A new product: an empty section, ready to use.
  async function startNew() {
    await loadForProduct("");
  }

  // ---------- Options tab: saved sets ----------
  const tabEls = () => ({
    status: document.getElementById("option-sets-status"),
    listView: document.getElementById("option-sets-list-view"),
    list: document.getElementById("option-sets-list"),
    detail: document.getElementById("option-set-detail"),
    create: document.getElementById("option-set-create"),
  });

  function setTabStatus(message) {
    const { status } = tabEls();
    if (status) status.textContent = message || "";
  }

  async function loadTab(force = false) {
    const els = tabEls();
    if (!els.list) return false;
    let supported = false;
    try {
      supported = await detectSupport();
    } catch {
      setTabStatus("Saved sets could not be loaded. Open the tab again to retry.");
      return false;
    }
    if (!supported) {
      setTabStatus(MISSING_SQL_MESSAGE);
      if (els.create) els.create.hidden = true;
      return false;
    }
    if (els.create && !els.create.dataset.bound) {
      els.create.dataset.bound = "true";
      els.create.addEventListener("click", () => openSetEditor(null));
    }
    if (els.create) els.create.hidden = false;
    setTabStatus("Loading saved sets...");
    try {
      await loadSets(true);
      setTabStatus("");
      renderSetList();
      return true;
    } catch (error) {
      console.error("Could not load option sets:", error);
      setTabStatus("Saved sets could not be loaded. Open the tab again to retry.");
      return false;
    }
  }

  function usedBy(setId) {
    return state.usage.get(setId)?.size || 0;
  }

  function renderSetList() {
    const els = tabEls();
    if (!els.list) return;
    els.list.replaceChildren();
    if (!state.sets.length) {
      els.list.appendChild(
        el(
          "li",
          "category-empty",
          'No saved sets yet. Make one (e.g. "Cake sizes") and pick it on any product.',
        ),
      );
      return;
    }
    state.sets.forEach((set) => {
      const row = el("li", "category-row opt-set-row");
      const badge = el("span", "home-section-order opt-set-kind", KIND_LABELS[set.kind].charAt(0));
      badge.title = KIND_LABELS[set.kind];
      badge.setAttribute("aria-hidden", "true");
      const name = el("div", "home-section-name");
      const count = usedBy(set.id);
      name.append(
        el("strong", "", set.name),
        el(
          "small",
          "",
          `${KIND_LABELS[set.kind]} · ${set.values.length} choice${set.values.length === 1 ? "" : "s"} · Used by ${count} product${count === 1 ? "" : "s"}`,
        ),
        el("small", "opt-set-row-values", choiceSummary(set.values)),
      );
      const actions = el("div", "category-row-actions");
      const edit = global.makeAdminTextButton("Edit", "fa-pen", "btn btn-secondary btn-small");
      edit.addEventListener("click", () => openSetEditor(set));
      const remove = global.makeAdminIconButton("fa-trash", `Delete ${set.name}`, "btn btn-secondary btn-small home-section-move opt-remove");
      remove.addEventListener("click", () => deleteSet(set));
      actions.append(edit, remove);
      row.append(badge, name, actions);
      els.list.appendChild(row);
    });
  }

  function productNames(setId) {
    const ids = Array.from(state.usage.get(setId) || []);
    return ids.map((id) => {
      const item = global.getCachedItemForType?.("menu", id);
      return item?.title ? str(item.title) : "a product";
    });
  }

  async function deleteSet(set) {
    const count = usedBy(set.id);
    if (count > 0) {
      const names = productNames(set.id);
      await global.showPopup({
        title: "This set is in use",
        message: `"${set.name}" is used by ${count} product${count === 1 ? "" : "s"}${names.length ? ` (${names.slice(0, 5).join(", ")}${names.length > 5 ? ", ..." : ""})` : ""}. Remove it from those products first (Products tab > Edit > Options).`,
        type: "info",
        confirmText: "OK",
      });
      return;
    }
    const confirmed = await global.showPopup({
      title: "Delete saved set",
      message: `Delete "${set.name}" and its ${set.values.length} choices?`,
      type: "warning",
      showCancel: true,
      cancelText: "Cancel",
      confirmText: "Delete",
    });
    if (!confirmed) return;
    const result = await global.runAdminAction({
      actionKey: `option-set-delete-${set.id}`,
      progressTitle: "Deleting saved set",
      progressText: "Removing...",
      task: async (progress) => {
        const baseline = (await global.fetchServerUpdateSignal()).contentVersion;
        await request(`${ENDPOINTS.sets}?id=eq.${enc(set.id)}`, "DELETE");
        invalidatePublicOptionCaches();
        const contentVersion = await global.ensureContentVersionAfterWrite(baseline, "menu");
        dataSync.notifyDataChanged("delete", "menu", { contentVersion });
        await loadSets(true);
        renderSetList();
        progress.complete("Saved set deleted");
        global.showNotification("Saved set deleted.", "success");
      },
    });
    if (!result.ok && !result.skipped) {
      global.showNotification(
        "The set could not be deleted. If a product uses it, remove it there first.",
        "error",
      );
      await loadTab(true);
    }
  }

  function openSetEditor(set) {
    const els = tabEls();
    if (!els.detail) return;
    state.editingSet = set;
    els.listView.hidden = true;
    els.detail.hidden = false;
    els.detail.replaceChildren();

    const form = el("form", "admin-form opt-set-form");
    form.noValidate = true;
    const heading = el("h3", "", set ? `Edit "${set.name}"` : "New saved set");
    const row = el("div", "opt-block-top");

    const nameField = el("div", "home-section-field");
    const nameLabel = el("label", "", "Set name (only you see it)");
    nameLabel.htmlFor = "option-set-name";
    const nameInput = el("input");
    nameInput.type = "text";
    nameInput.id = "option-set-name";
    nameInput.maxLength = OPTION_NAME_MAX;
    nameInput.placeholder = "e.g. Cake sizes";
    nameInput.value = set ? set.name : "";
    nameField.append(nameLabel, nameInput);

    const kindField = el("div", "home-section-field");
    const kindLabel = el("label", "", "Kind");
    kindLabel.htmlFor = "option-set-kind";
    const kindSelect = el("select");
    kindSelect.id = "option-set-kind";
    KINDS.forEach((kind) => {
      const option = el("option", "", kind === "custom" ? "Other" : KIND_LABELS[kind]);
      option.value = kind;
      kindSelect.appendChild(option);
    });
    kindSelect.value = set ? set.kind : "size";
    kindField.append(kindLabel, kindSelect);
    row.append(nameField, kindField);

    const requiredLabel = el("label", "opt-check");
    const requiredInput = el("input");
    requiredInput.type = "checkbox";
    requiredInput.checked = set ? set.required : true;
    requiredLabel.append(
      requiredInput,
      document.createTextNode(" Customers must choose (the starting setting when you add this set to a product)"),
    );

    const editorWrap = el("div", "opt-block-body");
    let editor = null;
    const drawEditor = (values) => {
      editor = createChoiceEditor({ kind: kindSelect.value, values, idPrefix: "opt-set" });
      editorWrap.replaceChildren(editor.root);
    };
    drawEditor(set ? set.values : []);
    kindSelect.addEventListener("change", () => {
      drawEditor(editor.read({ lenient: true }).values);
    });

    const used = set ? usedBy(set.id) : 0;
    const note = el(
      "small",
      "form-help",
      used ? `Used by ${used} product${used === 1 ? "" : "s"}: saving changes them all.` : "",
    );

    const actions = el("div", "form-actions");
    const save = el("button", "btn btn-admin");
    save.type = "submit";
    const saveIcon = el("i", "fas fa-save");
    saveIcon.setAttribute("aria-hidden", "true");
    save.append(saveIcon, document.createTextNode(" Save set"));
    const cancel = global.makeAdminTextButton("Cancel", "fa-times", "btn btn-secondary");
    cancel.addEventListener("click", closeSetEditor);
    actions.append(save, cancel);

    form.append(heading, row, requiredLabel, editorWrap, note, actions);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = str(nameInput.value).trim().replace(/\s+/g, " ");
      if (!name) {
        global.showNotification("Give the set a name.", "error");
        nameInput.focus();
        return;
      }
      if (state.sets.some((other) => other !== set && other.name.toLowerCase() === name.toLowerCase())) {
        global.showNotification(`There is already a set called "${name}".`, "error");
        nameInput.focus();
        return;
      }
      const read = editor.read();
      if (read.error) {
        global.showNotification(read.error, "error");
        read.focus?.focus();
        return;
      }
      await saveSet(set, {
        name,
        kind: kindSelect.value,
        required: requiredInput.checked,
        values: read.values,
      }, save);
    });
    els.detail.appendChild(form);
    nameInput.focus();
  }

  function closeSetEditor() {
    const els = tabEls();
    state.editingSet = null;
    if (els.detail) {
      els.detail.hidden = true;
      els.detail.replaceChildren();
    }
    if (els.listView) els.listView.hidden = false;
  }

  async function saveSet(set, data, button) {
    const result = await global.runAdminAction({
      actionKey: set ? `option-set-update-${set.id}` : "option-set-create",
      controls: [button],
      progressTitle: set ? "Saving set" : "Creating set",
      progressText: "Saving choices...",
      task: async (progress) => {
        const baseline = (await global.fetchServerUpdateSignal()).contentVersion;
        const payload = { name: data.name, kind: normalizeKind(data.kind), required: data.required };
        let setId = set ? set.id : "";
        if (set) {
          if (set.name !== payload.name || set.kind !== payload.kind || set.required !== payload.required) {
            await request(`${ENDPOINTS.sets}?id=eq.${enc(setId)}`, "PATCH", payload);
          }
        } else {
          setId = created(
            await request(ENDPOINTS.sets, "POST", payload, {
              headers: { Prefer: "return=representation" },
            }),
          );
          if (!setId) throw new Error("The set was not created.");
        }
        await syncValues(ENDPOINTS.setValues, "set_id", setId, set ? set.values : [], data.values);
        invalidatePublicOptionCaches();
        const contentVersion = await global.ensureContentVersionAfterWrite(baseline, "menu");
        dataSync.notifyDataChanged(set ? "update" : "create", "menu", { contentVersion });
        await loadSets(true);
        closeSetEditor();
        renderSetList();
        progress.complete("Set saved");
        global.showNotification("Saved set saved.", "success");
      },
    });
    if (!result.ok && !result.skipped) {
      console.error("Option set save failed:", result.error);
      global.showNotification(result.error?.message || "The set could not be saved.", "error");
    }
  }

  global.TBAdminOptions = {
    loadForProduct,
    startNew,
    collect,
    saveForProduct,
    reset,
    loadTab,
    isSupported: () => state.supported === true,
  };
})(window);
