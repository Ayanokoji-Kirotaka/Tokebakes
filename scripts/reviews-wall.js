/* ================== reviews-wall.js ==================
   Customer reviews on the website ("note cards").
   - Home: "Sweet words from sweet people" above the pre-footer
     (index.html [data-reviews-home]); heading and on/off from the Home page
     tab (site_settings.home_sections, key "reviews"). Hidden when nothing
     is published. The last card is Sprinkle inviting a review on WhatsApp.
   - Product page: up to 3 reviews of that product ([data-reviews-product]).
   - Admin: TBReviews.buildCard draws the live preview in the Reviews tab.

   Loaded on demand by script.js (when the section comes within 800px), so
   first paint never waits for it. Reads public.reviews with the anon key:
   RLS returns only approved reviews the customer agreed to show, and the
   column grant allows only REVIEW_PUBLIC_COLUMNS. select=* is refused for
   visitors, so every query lists its columns. No averages anywhere.

   createElement + textContent only. No storage keys.
   ==================================================== */
(function initTbReviews(global) {
  if (!global || global.TBReviews) return;
  const doc = global.document;

  // Exactly the columns anon may read (supabase-orders-3-reviews.sql).
  // Never order_id, consent or status; never select=*.
  const REVIEW_PUBLIC_COLUMNS =
    "id,verified,customer_name,area,quote,rating,menu_item_id,photo,source,received_on,sort_order,created_at";
  const ORDER_BY = "sort_order.asc,received_on.desc,created_at.desc";
  const HOME_LIMIT = 12;
  const PRODUCT_LIMIT = 3;
  const DEFAULT_HOME_TITLE = "Sweet words from sweet people";
  // The shop's number: config.js (TB_CONTACT), loaded on every page.
  const FALLBACK_WA = (global.TB_CONTACT && global.TB_CONTACT.WHATSAPP) || "";
  const AVATAR_TONES = 4;
  let cardCounter = 0;

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  const str = (v) => (v === null || v === undefined ? "" : String(v));

  function waNumber() {
    try {
      // eslint-disable-next-line no-undef
      if (typeof BUSINESS_PHONE_WAME === "string" && BUSINESS_PHONE_WAME) return BUSINESS_PHONE_WAME;
    } catch {}
    return FALLBACK_WA;
  }

  async function fetchJson(path) {
    const cfg = global.SUPABASE_CONFIG;
    if (!cfg?.URL || !cfg?.PUBLISHABLE_KEY) return [];
    try {
      const response = await fetch(`${cfg.URL}${path}`, {
        headers: supabaseHeaders(),
      });
      // 404: the reviews SQL hasn't run yet. Anything else: show nothing.
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  // The home section is mounted again on every tb:home-layout event (3x on
  // one load): the same request within a few seconds reuses the answer.
  // A content sync (refresh) clears this first, so it always asks again.
  const REVIEWS_REUSE_MS = 5000;
  const reviewsCache = new Map(); // url -> { at, promise }
  function fetchReviews({ menuItemId = "", limit = HOME_LIMIT } = {}) {
    const filter = menuItemId ? `&menu_item_id=eq.${encodeURIComponent(menuItemId)}` : "";
    const url = `/rest/v1/reviews?select=${REVIEW_PUBLIC_COLUMNS}${filter}&order=${ORDER_BY}&limit=${limit}`;
    const hit = reviewsCache.get(url);
    if (hit && Date.now() - hit.at < REVIEWS_REUSE_MS) return hit.promise;
    const promise = fetchJson(url);
    reviewsCache.set(url, { at: Date.now(), promise });
    promise.catch(() => reviewsCache.delete(url));
    return promise;
  }

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  async function fetchProductTitles(ids) {
    const list = Array.from(new Set(ids.filter((id) => UUID.test(str(id)))));
    if (!list.length) return new Map();
    const rows = await fetchJson(`/rest/v1/menu_items?select=id,title&id=in.(${list.join(",")})`);
    return new Map(rows.map((row) => [row.id, str(row.title)]));
  }

  // ---------- the note card ----------
  function avatarTone(name) {
    let hash = 0;
    for (const ch of str(name).toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return hash % AVATAR_TONES;
  }

  function monthLabel(day) {
    const [y, m] = str(day).split("-").map(Number);
    if (!y || !m) return "";
    try {
      return new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
    } catch {
      return `${m}/${y}`;
    }
  }

  function sourceTag(review) {
    const month = monthLabel(review.received_on);
    const source = str(review.source);
    const via = source === "WhatsApp" || source === "Instagram" ? `via ${source}` : source === "In person" ? "in person" : "";
    return [via, month].filter(Boolean).join(" · ");
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  // A few sprinkles in the card corner (decoration, theme colours via CSS).
  function sprinkles() {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "rv-sprinkles");
    svg.setAttribute("viewBox", "0 0 60 40");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    [
      [8, 8, 30, 1],
      [24, 4, -20, 2],
      [40, 12, 55, 3],
      [16, 24, -45, 2],
      [34, 28, 15, 1],
      [50, 26, -60, 3],
    ].forEach(([x, y, angle, tone]) => {
      const rect = doc.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(x));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", "9");
      rect.setAttribute("height", "3");
      rect.setAttribute("rx", "1.5");
      rect.setAttribute("transform", `rotate(${angle} ${x + 4.5} ${y + 1.5})`);
      rect.setAttribute("class", `rv-sprinkle rv-sprinkle--${tone}`);
      svg.appendChild(rect);
    });
    return svg;
  }

  function hearts(rating) {
    const n = Math.round(Number(rating));
    if (!Number.isFinite(n) || n < 1 || n > 5) return null;
    const wrap = el("p", "rv-hearts");
    const shown = el("span", "rv-hearts-glyphs", `${"♥".repeat(n)}${"♡".repeat(5 - n)}`);
    shown.setAttribute("aria-hidden", "true");
    wrap.append(shown, el("span", "rv-sr", `${n} out of 5 hearts`));
    return wrap;
  }

  // opts: { productTitle, productHref, preview }
  function buildCard(review, opts = {}) {
    cardCounter += 1;
    const name = str(review.customer_name).trim() || "A customer";
    const card = el("article", "rv-card");
    if (opts.preview) card.classList.add("rv-card--preview");
    card.appendChild(sprinkles());
    const mark = el("span", "rv-mark", "“");
    mark.setAttribute("aria-hidden", "true");
    card.appendChild(mark);

    const quoteId = `rv-quote-${cardCounter}`;
    const quote = el("blockquote", "rv-quote");
    const text = el("p", "rv-quote-text", str(review.quote));
    text.id = quoteId;
    quote.appendChild(text);
    card.appendChild(quote);

    // "Read more" only when the quote is longer than its 6 lines.
    const more = el("button", "rv-more", "Read more");
    more.type = "button";
    more.hidden = true;
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-controls", quoteId);
    more.addEventListener("click", () => {
      const open = card.classList.toggle("is-expanded");
      more.setAttribute("aria-expanded", open ? "true" : "false");
      more.textContent = open ? "Show less" : "Read more";
    });
    card.appendChild(more);

    const rated = hearts(review.rating);
    if (rated) card.appendChild(rated);

    if (review.photo && /^https:\/\//.test(str(review.photo))) {
      const img = el("img", "rv-photo");
      img.src = str(review.photo);
      img.alt = `Photo of ${name}'s order`;
      img.loading = "lazy";
      img.decoding = "async";
      img.width = 320;
      img.height = 240;
      card.appendChild(img);
    }

    const foot = el("footer", "rv-foot");
    const avatar = el("span", `rv-avatar rv-avatar--${avatarTone(name)}`, (Array.from(name)[0] || "?").toUpperCase());
    avatar.setAttribute("aria-hidden", "true");
    const who = el("div", "rv-who");
    const area = str(review.area).trim();
    who.appendChild(el("p", "rv-name", area ? `${name} · ${area}` : name));
    if (opts.productTitle) {
      const had = el("p", "rv-had");
      had.append("Had the ");
      if (opts.productHref) {
        const link = el("a", "rv-had-link", opts.productTitle);
        link.href = opts.productHref;
        had.appendChild(link);
      } else {
        had.appendChild(el("span", "rv-had-name", opts.productTitle));
      }
      who.appendChild(had);
    }
    foot.append(avatar, who);
    card.appendChild(foot);

    const tags = el("p", "rv-tags");
    if (review.verified) tags.appendChild(el("span", "rv-tag rv-tag--verified", "✓ Verified order"));
    const via = sourceTag(review);
    if (via) tags.appendChild(el("span", "rv-tag", via));
    if (tags.childNodes.length) card.appendChild(tags);
    return card;
  }

  // After the cards are in the page: show "Read more" where text is cut.
  function syncReadMore(scope) {
    scope.querySelectorAll(".rv-card").forEach((card) => {
      if (card.classList.contains("is-expanded")) return;
      const text = card.querySelector(".rv-quote-text");
      const more = card.querySelector(".rv-more");
      if (!text || !more) return;
      // Newer engines keep the clamped lines out of scrollHeight: compare
      // the clamped height with the full height (clamp lifted for a moment,
      // same frame, so nothing is painted).
      const clamped = text.getBoundingClientRect().height;
      card.classList.add("rv-measure");
      const full = text.getBoundingClientRect().height;
      card.classList.remove("rv-measure");
      more.hidden = !(full > clamped + 2);
    });
  }

  function inviteCard() {
    const card = el("article", "rv-card rv-card--invite");
    const slot = el("span", "rv-invite-mascot");
    slot.setAttribute("aria-hidden", "true");
    if (global.TBMascot) slot.appendChild(global.TBMascot.draw("wave"));
    const link = el("a", "rv-invite-link");
    link.href = `https://wa.me/${waNumber()}?text=${encodeURIComponent("Hi Toke Bakes! I'd love to tell you about my order: ")}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Loved your order? Tell us on WhatsApp 💛";
    card.append(slot, link);
    return card;
  }

  const productHref = (id) => `product.html?id=${encodeURIComponent(id)}`;

  // ---------- home ----------
  function homeSettings() {
    const layout = global.TBHomeLayout?.get?.();
    const saved = Array.isArray(layout?.sections) ? layout.sections.find((s) => s && s.key === "reviews") : null;
    return {
      visible: saved ? saved.visible !== false : true,
      title: (saved && str(saved.title).trim()) || DEFAULT_HOME_TITLE,
    };
  }

  let homeToken = 0;
  async function mountHome(section) {
    if (!section || !section.isConnected) return;
    const token = ++homeToken;
    const settings = homeSettings();
    if (!settings.visible) {
      section.hidden = true;
      return;
    }
    const reviews = await fetchReviews({ limit: HOME_LIMIT });
    if (token !== homeToken || !section.isConnected) return;
    if (!reviews.length) {
      section.hidden = true;
      section.replaceChildren();
      return;
    }
    const signature = JSON.stringify([settings.title, reviews]);
    if (section.dataset.reviewsSignature === signature && section.querySelector(".rv-card")) {
      section.hidden = false;
      return;
    }
    const titles = await fetchProductTitles(reviews.map((r) => r.menu_item_id));
    if (token !== homeToken || !section.isConnected) return;
    section.dataset.reviewsSignature = signature;

    // Same row markup as the product rows: desktop arrows (enhanceProductRow)
    // and the phone slider come with it.
    section.classList.add("product-row", "reviews-row");
    const head = el("div", "product-row-head");
    const h2 = el("h2", "product-row-title", settings.title);
    h2.id = "reviews-home-heading";
    head.appendChild(h2);
    section.setAttribute("aria-labelledby", h2.id);
    const track = el("div", "product-row-track reviews-track");
    track.id = "reviews-home-track";
    reviews.forEach((review) => {
      const title = titles.get(review.menu_item_id) || "";
      track.appendChild(buildCard(review, { productTitle: title, productHref: title ? productHref(review.menu_item_id) : "" }));
    });
    track.appendChild(inviteCard());
    section.replaceChildren(head, track);
    section.hidden = false;
    if (typeof global.enhanceProductRow === "function") global.enhanceProductRow(section);
    syncReadMore(section);
  }

  // ---------- product page ----------
  async function mountProduct(slot) {
    if (!slot || !slot.isConnected) return;
    const id = str(slot.dataset.reviewsProduct);
    if (!UUID.test(id)) {
      slot.hidden = true;
      return;
    }
    const token = String(Date.now() + Math.random());
    slot.dataset.reviewsToken = token;
    const reviews = await fetchReviews({ menuItemId: id, limit: PRODUCT_LIMIT });
    if (slot.dataset.reviewsToken !== token || !slot.isConnected) return;
    if (!reviews.length) {
      slot.hidden = true;
      slot.replaceChildren();
      return;
    }
    const signature = JSON.stringify(reviews);
    if (slot.dataset.reviewsSignature === signature && slot.querySelector(".rv-card")) {
      slot.hidden = false;
      return;
    }
    slot.dataset.reviewsSignature = signature;
    const h2 = el("h2", "pdp-reviews-title", "What customers say");
    h2.id = `pdp-reviews-title-${id.slice(0, 8)}`;
    slot.setAttribute("aria-labelledby", h2.id);
    const list = el("div", "pdp-reviews-list");
    reviews.forEach((review) => list.appendChild(buildCard(review)));
    slot.replaceChildren(h2, list);
    slot.hidden = false;
    syncReadMore(slot);
  }

  function mount(target) {
    if (!target) return Promise.resolve();
    if (target.hasAttribute("data-reviews-home")) return mountHome(target);
    if (target.hasAttribute("data-reviews-product")) return mountProduct(target);
    return Promise.resolve();
  }

  // Content sync (a review approved / hidden) and home layout changes.
  function refresh() {
    reviewsCache.clear();
    const jobs = [];
    doc.querySelectorAll("[data-reviews-home][data-reviews-mounted], [data-reviews-product][data-reviews-mounted]").forEach((target) => {
      jobs.push(mount(target));
    });
    return Promise.all(jobs).catch(() => {});
  }
  global.addEventListener("tb:home-layout", () => {
    const home = doc.querySelector("[data-reviews-home][data-reviews-mounted]");
    if (home) mountHome(home);
  });
  let resizeTimer = 0;
  global.addEventListener("resize", () => {
    global.clearTimeout(resizeTimer);
    resizeTimer = global.setTimeout(() => syncReadMore(doc), 200);
  });

  global.TBReviews = {
    REVIEW_PUBLIC_COLUMNS,
    buildCard,
    syncReadMore,
    mount,
    refresh,
  };
})(typeof window !== "undefined" ? window : null);
