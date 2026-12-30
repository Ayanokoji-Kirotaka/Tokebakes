/* ================== EMERGENCY PATCH - PREVENT ERRORS ================== */
// These functions were removed but might still be called
if (typeof initFooterTheme === "undefined") {
  window.initFooterTheme = function () {
    /* Function removed */
  };
}

if (typeof updateFooterTheme === "undefined") {
  window.updateFooterTheme = function () {
    /* Function removed */
  };
}

if (typeof initThemeToggle === "undefined") {
  window.initThemeToggle = function () {
    /* Function removed - handled by theme-manager.js */
  };
}

function syncAutoYearBadges() {
  const currentYear = String(new Date().getFullYear());
  document
    .querySelectorAll("#current-year, #admin-year, [data-auto-year]")
    .forEach((node) => {
      node.textContent = currentYear;
    });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncAutoYearBadges, {
      once: true,
    });
  } else {
    syncAutoYearBadges();
  }
}
/* ================== END PATCH ================== */
/* ================== script.js - TOKE BAKES WEBSITE ================== */

/* ================== ENHANCED AUTO-UPDATE SYSTEM ================== */
class WebsiteAutoUpdater {
  constructor() {
    this.syncBus = null;
    this.unsubscribeSync = null;
    this.lastAppliedVersion =
      Number(window.TokeUpdateSync?.getStatus?.().appliedVersion || 0) || 0;
    this.lastAppliedChangeType =
      localStorage.getItem("toke_bakes_last_change_type") || "all";
    this.lastForcedReloadVersion = (() => {
      try {
        return (
          Number(
            sessionStorage.getItem("toke_bakes_force_reload_version") || "0",
          ) || 0
        );
      } catch {
        return 0;
      }
    })();
    this.init();
  }

  init() {
    debugLog("Initializing WebsiteAutoUpdater (update-sync consumer)...");

    if (window.TokeUpdateSync) {
      this.syncBus = window.TokeUpdateSync;
    }

    if (
      this.syncBus &&
      typeof this.syncBus.registerRefreshHandler === "function"
    ) {
      this.unsubscribeSync = this.syncBus.registerRefreshHandler(
        async (payload) => {
          const nextType = this.normalizeChangeType(
            payload?.changeType || "all",
          );
          const incomingVersion = Number(payload?.contentVersion || 0) || 0;
          const previousVersion =
            Number(payload?.previousVersion ?? this.lastAppliedVersion) || 0;
          // Only a change made while this page was open (not the catch-up
          // from the version stored on a previous visit).
          const shouldNotifyUser =
            payload?.liveDuringVisit === true &&
            previousVersion > 0 &&
            incomingVersion > previousVersion &&
            (document.visibilityState || "visible") === "visible";

          await this.refreshAffectedContent(nextType, {
            ...(payload || {}),
            _notifyUser: shouldNotifyUser,
          });
          this.lastAppliedVersion = Math.max(
            this.lastAppliedVersion,
            incomingVersion,
          );
          this.lastAppliedChangeType = nextType;
          return true;
        },
        {
          id: "website-content-refresh",
          showIndicator: false,
          priority: 20,
          changeTypes: [
            "all",
            "featured",
            "menu",
            "specials",
            "carousel",
            "theme",
          ],
        },
      );
    }

    // No beforeunload clean-up: the page can survive it (see update-sync.js).
  }

  destroy() {
    if (this.unsubscribeSync) {
      try {
        this.unsubscribeSync();
      } catch {}
      this.unsubscribeSync = null;
    }
  }

  normalizeChangeType(raw) {
    const value = toSafeString(raw, "all").toLowerCase();
    if (
      value === "menu_options" ||
      value === "menu-options" ||
      value === "menuoptions" ||
      value === "options" ||
      value === "option"
    ) {
      return "menu";
    }
    if (
      value === "menu" ||
      value === "featured" ||
      value === "specials" ||
      value === "carousel" ||
      value === "theme"
    ) {
      return value;
    }
    return "all";
  }

  getPayloadVersion(payload = {}) {
    const parsed =
      Number(payload?.contentVersion ?? payload?.version ?? 0) || 0;
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.trunc(parsed);
  }

  setForcedReloadVersion(version) {
    const safe = this.getPayloadVersion({ contentVersion: version });
    if (!safe) return;
    this.lastForcedReloadVersion = Math.max(this.lastForcedReloadVersion, safe);
    try {
      sessionStorage.setItem(
        "toke_bakes_force_reload_version",
        String(this.lastForcedReloadVersion),
      );
    } catch {}
  }

  shouldForceHardReload(changeType = "all", payload = {}) {
    if (changeType !== "all") return 0;
    const version = this.getPayloadVersion(payload);
    if (!version) return 0;
    if (version <= this.lastForcedReloadVersion) return 0;
    return version;
  }

  triggerHardReload(version) {
    this.setForcedReloadVersion(version);
    clearContentCaches();
    requestDynamicCacheClearFromServiceWorker();
  }

  // Throws when any part could not be fetched, so update-sync keeps the version
  // unapplied and retries. The loaders report failures only on this silent
  // forced path (force + silent); normal page loads still show their fallback.
  // payload.changeTypes (a coalesced realtime burst, e.g. ["menu","carousel"])
  // refreshes each listed part once instead of everything.
  async refreshAffectedContent(changeType = "all", payload = {}) {
    let types = [this.normalizeChangeType(changeType)];
    if (Array.isArray(payload?.changeTypes) && payload.changeTypes.length > 1) {
      types = Array.from(
        new Set(payload.changeTypes.map((t) => this.normalizeChangeType(t))),
      );
    }
    if (types.includes("all")) types = ["all"];
    const has = (type) => types.includes("all") || types.includes(type);
    const isAll = types[0] === "all";
    const normalizedChangeType = isAll ? "all" : types.length === 1 ? types[0] : "all";

    const forceReloadVersion = isAll
      ? this.shouldForceHardReload("all", payload)
      : 0;
    if (forceReloadVersion > 0) {
      this.triggerHardReload(forceReloadVersion);
    }

    if (isAll) {
      clearContentCaches();
      requestDynamicCacheClearFromServiceWorker();
      if (typeof loadDynamicContent === "function") {
        await loadDynamicContent(true, true);
      }
      // site_settings changes arrive as 'all' (8c-2): the flash bar lives
      // outside the page loaders, so refresh it here.
      await refreshSiteSettings(true);
      // A review approved / hidden / reordered (reviews triggers send 'all').
      // Never awaited: a reviews hiccup must not make the sync retry.
      if (window.TBReviews) window.TBReviews.refresh();
    } else {
      types.forEach((type) => clearContentCachesForChange(type));
      requestDynamicCacheClearFromServiceWorker();
      // featured / specials: nothing public reads those tables any more
      // (home layout round, Phase 8b); the types stay valid for the signal.
      // carousel / theme: refreshed below by their own code, so the page's
      // products are not downloaded again for them.
      if (types.includes("menu") && typeof loadMenuItems === "function") {
        await loadMenuItems(true, true);
        if (window.TBProductPage) await window.TBProductPage.refresh("menu");
      }
    }

    if (
      has("theme") &&
      window.ThemeManager &&
      typeof window.ThemeManager.checkForThemeUpdates === "function"
    ) {
      await window.ThemeManager.checkForThemeUpdates(true, {
        reportErrors: true,
      });
    }

    if (has("carousel")) {
      if (window.heroCarousel) {
        if (typeof window.heroCarousel.refresh === "function") {
          const result = await window.heroCarousel.refresh(true, {
            showLoading: false,
          });
          if (result?.error) throw new Error("Hero slides refresh failed");
        } else if (typeof window.heroCarousel.init === "function") {
          await window.heroCarousel.init();
        }
      } else if (
        document.querySelector(".hero-carousel") &&
        typeof window.initializeCarousel === "function"
      ) {
        window.initializeCarousel();
      }
    }

    if (
      window.location.pathname.includes("order") &&
      typeof renderCartOnOrderPage === "function" &&
      (has("menu") || has("theme"))
    ) {
      // Cart validation swallows a failed menu fetch, so fetch it here first.
      if (readCart().length > 0) await getMenuItems(true);
      await renderCartOnOrderPage(true);
      debugLog("Cart refreshed after content sync", normalizedChangeType);
    }

    // Once per 10s per tab (R-1): two quick admin publishes (v+1, v+2) can
    // arrive back to back; the second refresh is silent.
    if (payload?._notifyUser && typeof showNotification === "function") {
      const now = Date.now();
      if (now - (this.lastLiveToastAt || 0) > 10000) {
        this.lastLiveToastAt = now;
        showNotification("Fresh updates just landed.", "info");
      }
    }
  }

  async forceRefetchAll() {
    return this.refreshAffectedContent("all");
  }

  getStatus() {
    const syncBusStatus =
      this.syncBus && typeof this.syncBus.getStatus === "function"
        ? this.syncBus.getStatus()
        : null;
    return {
      lastAppliedVersion: this.lastAppliedVersion || 0,
      lastAppliedChangeType: this.lastAppliedChangeType || "all",
      syncBus: syncBusStatus,
    };
  }
}

// Debug logger (disabled for production)
const DEBUG = false;
const debugLog = (...args) => {
  if (DEBUG) console.log(...args);
};
const debugWarn = (...args) => {
  if (DEBUG) console.warn(...args);
};

const TB_PERF_PROFILE_EVENT = "tb:perf-profile-changed";
const TB_RUNTIME_CONNECTION =
  typeof navigator !== "undefined"
    ? navigator.connection ||
      navigator.mozConnection ||
      navigator.webkitConnection
    : null;
let tbRuntimePerfProfile = null;
let tbRuntimePerfBound = false;

function computeRuntimePerfProfile() {
  const connection = TB_RUNTIME_CONNECTION;
  const effectiveType = toSafeString(connection?.effectiveType).toLowerCase();
  const saveData = Boolean(connection?.saveData);
  const downlink = Number(connection?.downlink || 0);
  const rtt = Number(connection?.rtt || 0);
  const prefersReducedMotion = Boolean(
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const memory = Number(navigator.deviceMemory || 0);
  const cores = Number(navigator.hardwareConcurrency || 0);
  const lowEndDevice =
    (Number.isFinite(memory) && memory > 0 && memory <= 2) ||
    (Number.isFinite(cores) && cores > 0 && cores <= 4);

  let networkTier = "fast";
  if (
    saveData ||
    effectiveType === "slow-2g" ||
    effectiveType === "2g" ||
    (Number.isFinite(downlink) && downlink > 0 && downlink < 0.9) ||
    (Number.isFinite(rtt) && rtt > 900)
  ) {
    networkTier = "slow";
  } else if (
    effectiveType === "3g" ||
    (Number.isFinite(downlink) && downlink > 0 && downlink < 1.8) ||
    (Number.isFinite(rtt) && rtt > 450)
  ) {
    networkTier = "standard";
  }

  const conservativeMode =
    prefersReducedMotion || lowEndDevice || saveData || networkTier === "slow";

  return {
    networkTier,
    effectiveType,
    saveData,
    downlink: Number.isFinite(downlink) ? downlink : 0,
    rtt: Number.isFinite(rtt) ? rtt : 0,
    lowEndDevice,
    prefersReducedMotion,
    conservativeMode,
  };
}

function getRuntimePerfProfile(force = false) {
  if (!tbRuntimePerfProfile || force) {
    tbRuntimePerfProfile = computeRuntimePerfProfile();
  }
  return tbRuntimePerfProfile;
}

function getAdaptiveFetchTimeoutMs(baseMs = SUPABASE_FETCH_TIMEOUT_MS) {
  const base = Math.max(4000, Number(baseMs) || SUPABASE_FETCH_TIMEOUT_MS);
  const profile = getRuntimePerfProfile();

  let multiplier = 1;
  if (profile.networkTier === "standard") {
    multiplier = 1.35;
  } else if (profile.networkTier === "slow") {
    multiplier = 2.1;
  }

  if (profile.lowEndDevice) multiplier += 0.15;
  if (profile.saveData) multiplier += 0.2;

  return Math.round(base * multiplier);
}

// Eager + high priority only for the first visible row. belowFold: the card
// sits under the hero/first row (catalogue, PDP rows), so it is
// always lazy/auto and never competes with the hero or the PDP image.
function getAdaptiveImageHints(index = 0, { belowFold = false } = {}) {
  if (belowFold) {
    return {
      loading: "lazy",
      fetchPriority: "auto",
    };
  }
  if (index === 0) {
    return {
      loading: "eager",
      fetchPriority: "high",
    };
  }

  const profile = getRuntimePerfProfile();
  let eagerCount = 4;

  if (profile.networkTier === "standard" || profile.lowEndDevice) {
    eagerCount = 2;
  }
  if (profile.networkTier === "slow" || profile.saveData) {
    eagerCount = 1;
  }

  const eager = index < eagerCount;
  return {
    loading: eager ? "eager" : "lazy",
    fetchPriority: eager ? "high" : "auto",
  };
}

function bindRuntimePerfSignals() {
  if (tbRuntimePerfBound) return;
  tbRuntimePerfBound = true;

  if (
    TB_RUNTIME_CONNECTION &&
    typeof TB_RUNTIME_CONNECTION.addEventListener === "function"
  ) {
    TB_RUNTIME_CONNECTION.addEventListener("change", () => {
      const profile = getRuntimePerfProfile(true);
      try {
        window.dispatchEvent(
          new CustomEvent(TB_PERF_PROFILE_EVENT, { detail: profile }),
        );
      } catch {}
    });
  }
}

bindRuntimePerfSignals();

// ================== ICONS ==================
// Inline SVG sprite icons (Phase 6c, replaces Font Awesome). The sprite
// (#tb-i-*) sits at the top of <body> on every public page, outside the SPA
// swap regions. Width classes match the old FA glyph widths.
const TB_ICON_WIDTH_CLASSES = {
  xmark: "tb-icon--w75",
  moon: "tb-icon--w75",
  instagram: "tb-icon--w875",
  tiktok: "tb-icon--w875",
  utensils: "tb-icon--w875",
  fire: "tb-icon--w875",
  whatsapp: "tb-icon--w875",
  cart: "tb-icon--w1125",
  link: "tb-icon--w125",
};

function tbIconClassName(name, extraClass = "") {
  return ["tb-icon", TB_ICON_WIDTH_CLASSES[name], extraClass]
    .filter(Boolean)
    .join(" ");
}

// name is always a literal from this file, never data.
function tbIcon(name, extraClass = "") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", tbIconClassName(name, extraClass));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", `#tb-i-${name}`);
  svg.appendChild(use);
  return svg;
}

// Quick-add glyph: a small cart with a "+" badge (24x24, inline so it needs
// no sprite symbol). Strokes and the badge use currentColor; the "+" uses
// the button's own background token (product-card.css), so every theme
// colours it.
// Font Awesome Free "cart-plus" (single path, inline: no icon font).
const CART_PLUS_ICON_PATH =
  "M0 72C0 58.7 10.7 48 24 48L69.3 48C96.4 48 119.6 67.4 124.4 94L124.8 96L537.5 96C557.5 96 572.6 114.2 568.9 133.9L537.8 299.8C532.1 330.1 505.7 352 474.9 352L171.3 352L176.4 380.3C178.5 391.7 188.4 400 200 400L456 400C469.3 400 480 410.7 480 424C480 437.3 469.3 448 456 448L200.1 448C165.3 448 135.5 423.1 129.3 388.9L77.2 102.6C76.5 98.8 73.2 96 69.3 96L24 96C10.7 96 0 85.3 0 72zM160 528C160 501.5 181.5 480 208 480C234.5 480 256 501.5 256 528C256 554.5 234.5 576 208 576C181.5 576 160 554.5 160 528zM384 528C384 501.5 405.5 480 432 480C458.5 480 480 501.5 480 528C480 554.5 458.5 576 432 576C405.5 576 384 554.5 384 528zM336 142.4C322.7 142.4 312 153.1 312 166.4L312 200L278.4 200C265.1 200 254.4 210.7 254.4 224C254.4 237.3 265.1 248 278.4 248L312 248L312 281.6C312 294.9 322.7 305.6 336 305.6C349.3 305.6 360 294.9 360 281.6L360 248L393.6 248C406.9 248 417.6 237.3 417.6 224C417.6 210.7 406.9 200 393.6 200L360 200L360 166.4C360 153.1 349.3 142.4 336 142.4z";

function cartPlusIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "tb-cart-plus");
  svg.setAttribute("viewBox", "0 0 640 640");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.appendChild(
    document.createComment(
      "!Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc."
    )
  );
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", CART_PLUS_ICON_PATH);
  svg.appendChild(path);
  return svg;
}

function tbIconMarkup(name, extraClass = "") {
  return `<svg class="${tbIconClassName(name, extraClass)}" aria-hidden="true" focusable="false"><use href="#tb-i-${name}"></use></svg>`;
}

// Small line icons for the toasts and the add-to-cart card badge (24x24,
// stroke in currentColor). Drawn inline because pages carry different
// sprites and none has these. kind is always a literal from this file.
const TB_BADGE_ICON_PATHS = {
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  trash: [
    "M4 7h16",
    "M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2",
    "M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12",
    "M10 11v6",
    "M14 11v6",
  ],
  info: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 11v5", "M12 8h.01"],
  warning: [
    "M10.3 4.3L2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z",
    "M12 9.5v4",
    "M12 17h.01",
  ],
  bag: ["M6 8h12l-1 12H7L6 8z", "M9 8V6a3 3 0 0 1 6 0v2"],
  // A receipt with a zigzag foot (My orders: "Request R-4K7P sent").
  receipt: ["M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z", "M9 8h6", "M9 12h6", "M9 16h3"],
};

function tbBadgeIcon(kind) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "tb-badge-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  (TB_BADGE_ICON_PATHS[kind] || TB_BADGE_ICON_PATHS.info).forEach((d) => {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  });
  return svg;
}

// ================== DATA LOADING FUNCTIONS ==================

// Cache for menu items to reduce API calls
let cachedMenuItems = null;
let cacheTimestamp = null;
const CACHE_DURATION = 60 * 1000; // 1 minute

// General cache for all data
const dataCache = new Map();
const inFlightSupabaseRequests = new Map();
const SUPABASE_FETCH_TIMEOUT_MS = 12000;
const CACHE_DURATION_GENERAL = 60 * 1000; // 1 minute
const MENU_CACHE_KEY = "toke_bakes_menu_cache_v2";
const SPECIALS_CACHE_KEY = "toke_bakes_specials_cache_v1";
const MENU_OPTIONS_CACHE_KEY = "toke_bakes_menu_options_cache_v1";
// Option sets round: colour dot format (same CHECK as the SQL) and the
// longest "Other colour (tell us)" answer.
const OPTION_SWATCH_PATTERN = /^#[0-9a-fA-F]{6}$/;
const OPTION_TEXT_MAX = 60;
const MENU_OPTIONS_CACHE_DURATION = 60 * 1000;
const CONTENT_CONTAINER_IDS = [
  "menu-container",
  "specials-container",
];
const CONTENT_CACHE_VERSION_KEY = "toke_bakes_content_cache_version";
const CONTENT_CACHE_VERSION = "5";
const CONTENT_LAST_UPDATE_KEY = "toke_bakes_last_update";
const CONTENT_LAST_PAYLOAD_KEY = "toke_bakes_last_update_payload";
const CONTENT_DB_LAST_UPDATED_KEY = "toke_bakes_db_last_updated";
const CONTENT_VERSION_STORAGE_KEY = "toke_bakes_content_version";
const CONTENT_ASSET_VERSION_PARAM = "cv";
let cachedMenuOptionMap = new Map();
let menuOptionsCacheTimestamp = 0;
let inFlightMenuOptionRequest = null;
let renderedMenuItemLookup = new Map();
const MAX_WARMED_IMAGE_ENTRIES = 120;
const warmedImageSources = new Set();
const renderedSignaturesByContext = new Map();

function warmImageInBackground(src, priority = "auto") {
  const normalizedSrc = toSafeString(src);
  if (!normalizedSrc || warmedImageSources.has(normalizedSrc)) return;
  if (warmedImageSources.size >= MAX_WARMED_IMAGE_ENTRIES) {
    warmedImageSources.clear();
  }
  warmedImageSources.add(normalizedSrc);

  try {
    const img = new Image();
    img.decoding = "async";
    if (priority === "high") {
      img.loading = "eager";
      img.fetchPriority = "high";
    } else {
      img.fetchPriority = "auto";
    }
    img.src = normalizedSrc;
    if (typeof img.decode === "function") {
      img.decode().catch(() => {});
    }
  } catch {}
}

function warmImagesFromItems(items = [], limit = 10) {
  const maxCount = Math.max(0, Math.trunc(limit));
  toArray(items)
    .slice(0, maxCount)
    .forEach((item) => {
      const src = toSafeString(item?.image || item?.image_url || item?.src);
      if (src) {
        warmImageInBackground(src);
      }
    });
}

function readCachedDatasetRows(cacheKey) {
  const key = toSafeString(cacheKey);
  if (!key) return [];

  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.data)) return parsed.data;
  } catch {}

  return [];
}

function warmCachedContentImages() {
  const warmed = new Set();
  const pushWarm = (src, priority = "auto") => {
    const normalizedSrc = toSafeString(src);
    if (!normalizedSrc || warmed.has(normalizedSrc)) return;
    warmed.add(normalizedSrc);
    warmImageInBackground(normalizedSrc, priority);
  };

  const warmFromRows = (rows, limit = 8, highPriorityCount = 1) => {
    toArray(rows)
      .slice(0, Math.max(0, Math.trunc(limit)))
      .forEach((row, index) => {
        const src = toSafeString(row?.image || row?.image_url || row?.src);
        if (!src) return;
        pushWarm(src, index < highPriorityCount ? "high" : "auto");
      });
  };

  warmFromRows(readCachedDatasetRows(MENU_CACHE_KEY), 14, 3);
  // Shipped hero art: phones show the -mobile crop (carousel.js <picture>),
  // so don't warm the desktop file there (R-1).
  const phoneArt =
    window.matchMedia && window.matchMedia("(max-width: 600px)").matches;
  warmFromRows(
    toArray(readCachedDatasetRows("hero_carousel_data")).map((row) => {
      const src = toSafeString(row?.image);
      return phoneArt && /(^|\/)images\/hero\/[a-z0-9-]+-desktop\.webp(\?|#|$)/i.test(src)
        ? { image: src.replace(/-desktop\.webp/i, "-mobile.webp") }
        : row;
    }),
    5,
    2,
  );
}

function prepareManagedImageElement(img, options = {}) {
  if (!(img instanceof HTMLImageElement)) return;

  const parent =
    options.parent instanceof Element
      ? options.parent
      : img.closest(".product-card-media");
  const readyClass = toSafeString(options.readyClass, "is-ready");
  const timeoutMs = Math.max(400, parseNumber(options.timeoutMs, 1800));
  let settled = false;
  let timeoutId = null;

  const cleanup = () => {
    img.removeEventListener("load", onLoad);
    img.removeEventListener("error", onError);
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  };

  const markReady = () => {
    if (settled) return;
    settled = true;
    cleanup();
    img.classList.add(readyClass);
    parent?.classList.add(readyClass);
  };

  const onLoad = () => {
    if (typeof img.decode === "function") {
      img
        .decode()
        .catch(() => {})
        .finally(() => {
          requestAnimationFrame(markReady);
        });
      return;
    }
    requestAnimationFrame(markReady);
  };

  const onError = () => {
    requestAnimationFrame(markReady);
  };

  img.classList.remove(readyClass);
  parent?.classList.remove(readyClass);

  if (img.complete && img.naturalWidth > 0) {
    onLoad();
    return;
  }

  img.addEventListener("load", onLoad, { once: true });
  img.addEventListener("error", onError, { once: true });
  timeoutId = setTimeout(markReady, timeoutMs);
}

function buildItemsRenderSignature(items = []) {
  return toArray(items)
    .map((item) => {
      const id = normalizeItemId(item?.id);
      const updated = toSafeString(item?.updated_at || item?.created_at || "");
      const image = toSafeString(item?.image || item?.image_url || "");
      const title = toSafeString(item?.title || "");
      const price = toMoney(item?.price, 0);
      const active = parseBoolean(item?.is_active ?? item?.is_available, true)
        ? 1
        : 0;
      const was = normalizeOriginalPrice(item?.original_price) ?? "";
      const lead = normalizeLeadTimeDays(item?.lead_time_days) ?? "";
      // A category rename or relink must redraw the card.
      const cats = `${toSafeString(item?.main_category_name)}:${toArray(item?.category_keys).join(",")}`;
      return `${id}|${updated}|${image}|${title}|${price}|${active}|${was}|${lead}|${cats}`;
    })
    .join("||");
}

function shouldSkipRenderForSignature(container, context, signature) {
  const key = `${context}:${container?.id || "container"}`;
  const previous = renderedSignaturesByContext.get(key) || "";
  if (previous === signature && container?.querySelector(".product-card")) {
    return true;
  }
  renderedSignaturesByContext.set(key, signature);
  return false;
}

async function fetchWithTimeout(
  url,
  options = {},
  timeoutMs = SUPABASE_FETCH_TIMEOUT_MS,
) {
  if (typeof AbortController === "undefined") {
    return fetch(url, options);
  }

  const adaptiveTimeoutMs = getAdaptiveFetchTimeoutMs(timeoutMs);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), adaptiveTimeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function toSafeString(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function normalizeAssetPath(value) {
  const raw = toSafeString(value);
  if (!raw) return "";
  return raw.replace(/\s+\.(?=[a-z0-9]+($|\?))/gi, ".");
}

const PUBLIC_IMAGE_PLACEHOLDERS = {
  menu: "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmZlNWNjIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzMzMyIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPk1lbnUgSXRlbTwvdGV4dD48L3N2Zz4=",
};

const KNOWN_PUBLIC_IMAGE_FILES = new Set([
  "favicon.webp",
  "logo.webp",
  "default-theme-preview.webp",
  "valatine-theme-preview.webp",
  "ramadan-theme-preview.webp",
  "christmas-logo.webp",
  "halloween-logo.webp",
  "independence-day-logo.webp",
  "independence-day-logo.jpg",
  "ramadan-logo.webp",
  "valantine-logo.webp",
  "icon-192-v3.png",
]);

function looksLikeImageSrc(value) {
  const raw = toSafeString(value).trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  if (lower.startsWith("data:image/")) return true;
  if (lower.startsWith("blob:")) return true;
  if (lower.startsWith("http://") || lower.startsWith("https://")) return true;
  if (lower.startsWith("//")) return true;
  if (lower.startsWith("images/") || lower.startsWith("/images/")) {
    const path = lower.replace(/^\/+/, "").split("?")[0].split("#")[0];
    const filename = path.split("/").pop();
    return KNOWN_PUBLIC_IMAGE_FILES.has(filename);
  }
  return false;
}

function getLatestContentUpdateToken() {
  let latestTimestamp = 0;
  let latestVersion = 0;
  try {
    latestTimestamp = Math.max(
      Number(localStorage.getItem(CONTENT_DB_LAST_UPDATED_KEY) || "0"),
      Number(localStorage.getItem(CONTENT_LAST_UPDATE_KEY) || "0"),
    );

    const payloadRaw = localStorage.getItem(CONTENT_LAST_PAYLOAD_KEY);
    if (payloadRaw) {
      const payload = JSON.parse(payloadRaw);
      latestTimestamp = Math.max(
        latestTimestamp,
        Number(payload?.timestamp) || 0,
      );
      latestVersion = Math.max(
        latestVersion,
        Number(payload?.contentVersion) || 0,
        Number(payload?.version) || 0,
      );
    }

    latestVersion = Math.max(
      latestVersion,
      Number(localStorage.getItem(CONTENT_VERSION_STORAGE_KEY) || "0"),
    );
  } catch {}

  if (latestTimestamp <= 0 && latestVersion <= 0) return "";
  return `${latestTimestamp > 0 ? latestTimestamp : 0}-${latestVersion > 0 ? latestVersion : 0}`;
}

function appendContentAssetVersion(src) {
  const raw = toSafeString(src);
  if (!raw) return "";

  const lower = raw.toLowerCase();
  if (lower.startsWith("data:") || lower.startsWith("blob:")) {
    return raw;
  }

  // Admin uploads get a unique name (<13-digit time>-<random>-name, also
  // under thumbs/), so their bytes never change at the same URL: no cv=,
  // which made every photo download again after any content change.
  if (/\/storage\/v1\/object\/public\/[^?#]*\/\d{13}-[a-z0-9]{1,8}-[^/?#]+$/i.test(raw.split(/[?#]/)[0])) {
    return raw.replace(/([?&])cv=[^&#]*&?/i, "$1").replace(/[?&]$/, "");
  }

  const version = getLatestContentUpdateToken();
  if (!version) return raw;

  try {
    const parsed = new URL(raw, window.location.origin);
    parsed.searchParams.set(CONTENT_ASSET_VERSION_PARAM, version);

    if (/^https?:\/\//i.test(raw) || raw.startsWith("//")) {
      return parsed.toString();
    }

    const relative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return relative || raw;
  } catch {
    const encodedVersion = encodeURIComponent(version);
    if (raw.includes(`${CONTENT_ASSET_VERSION_PARAM}=`)) {
      return raw.replace(
        /([?&])cv=[^&#]*/i,
        `$1${CONTENT_ASSET_VERSION_PARAM}=${encodedVersion}`,
      );
    }
    return `${raw}${raw.includes("?") ? "&" : "?"}${CONTENT_ASSET_VERSION_PARAM}=${encodedVersion}`;
  }
}

function resolveImageForDisplay(rawValue, placeholderDataUri) {
  const normalized = normalizeAssetPath(rawValue);
  if (!normalized) return placeholderDataUri;
  const lower = normalized.toLowerCase();
  if (lower.startsWith("placeholder-")) {
    return placeholderDataUri;
  }
  if (!looksLikeImageSrc(normalized)) return placeholderDataUri;
  return appendContentAssetVersion(normalized);
}

function parseNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toMoney(value, fallback = 0) {
  const normalized = parseNumber(value, fallback);
  if (!Number.isFinite(normalized)) return fallback;
  return Math.round((normalized + Number.EPSILON) * 100) / 100;
}

function moneyToCents(value) {
  return Math.round(toMoney(value, 0) * 100);
}

function centsToMoney(value) {
  return Math.round(parseNumber(value, 0)) / 100;
}

function addMoney(...values) {
  const cents = values.reduce((sum, value) => sum + moneyToCents(value), 0);
  return centsToMoney(cents);
}

function multiplyMoney(amount, quantity = 1) {
  const qty = parseNumber(quantity, 0);
  const totalCents = Math.round(moneyToCents(amount) * qty);
  return centsToMoney(totalCents);
}

const SITE_EVENT_LOG_ENDPOINT = "/rest/v1/rpc/log_site_event";
const SITE_EVENT_NAME_PATTERN = /^[a-z0-9_:-]{2,64}$/;
const SITE_EVENT_SESSION_KEY = "toke_bakes_stats_session_id";
// New keys (nothing renamed). Opt-out: "1" = never log this device (set by
// an admin sign-in, the Stats tab or ?stats=off); "0" = counted on purpose.
const SITE_EVENT_OPT_OUT_KEY = "toke_bakes_stats_opt_out";
// sessionStorage: set once the first page of this visit has been logged.
const SITE_EVENT_VISIT_KEY = "toke_bakes_stats_visit_logged";
let siteEventSessionId = null;
let lastTrackedPagePath = "";

// ?stats=off / ?stats=on: leave out (or count again) a device the owner uses
// without signing in to the admin. The parameter is removed from the address.
function applyStatsUrlFlag() {
  try {
    const url = new URL(window.location.href);
    const flag = toSafeString(url.searchParams.get("stats")).toLowerCase();
    if (flag !== "off" && flag !== "on") return;
    localStorage.setItem(SITE_EVENT_OPT_OUT_KEY, flag === "off" ? "1" : "0");
    url.searchParams.delete("stats");
    history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
    if (typeof showNotification === "function") {
      setTimeout(() => {
        showNotification(
          flag === "off"
            ? "This device is no longer counted in the stats."
            : "This device is counted in the stats again.",
          "info",
        );
      }, 600);
    }
  } catch {}
}
applyStatsUrlFlag();

// Test browsers and crawlers are not shoppers (Lighthouse runs once had to
// be cleaned out of site_events).
function isAutomatedBrowser() {
  try {
    if (navigator.webdriver) return true;
    return /HeadlessChrome|Lighthouse|PageSpeed|Chrome-Lighthouse|bot\b|crawler|spider|slurp|facebookexternalhit|WhatsApp\/|Instagram.*Preview/i.test(
      toSafeString(navigator.userAgent),
    );
  } catch {
    return false;
  }
}

function isSiteEventLoggingOff() {
  try {
    if (localStorage.getItem(SITE_EVENT_OPT_OUT_KEY) === "1") return true;
  } catch {}
  return isAutomatedBrowser();
}

function getSiteEventDevice() {
  try {
    const coarse = window.matchMedia?.("(pointer: coarse)").matches;
    const narrow = Math.min(window.screen?.width || 9999, window.innerWidth || 9999) < 900;
    return coarse || narrow ? "mobile" : "desktop";
  } catch {
    return "desktop";
  }
}

// First page of a visit: where the visitor came from and on what device.
// Only the referrer's host is kept (never the full address), and only when
// it is another website.
function buildLandingMetadata() {
  try {
    if (sessionStorage.getItem(SITE_EVENT_VISIT_KEY)) return null;
    sessionStorage.setItem(SITE_EVENT_VISIT_KEY, "1");
  } catch {
    return null;
  }
  let ref = "";
  try {
    if (document.referrer) {
      const host = new URL(document.referrer).hostname.toLowerCase();
      if (host && host !== window.location.hostname.toLowerCase()) ref = host;
    }
  } catch {}
  let utm = "";
  try {
    utm = toSafeString(new URL(window.location.href).searchParams.get("utm_source"))
      .toLowerCase()
      .slice(0, 40);
  } catch {}
  return {
    landing: true,
    ref: ref.slice(0, 100),
    utm,
    device: getSiteEventDevice(),
  };
}

// 8 hex characters identifying an order's content (FNV-1a over the WhatsApp
// message, which holds the items, options, notes and total), so the same
// order sent twice is counted once.
function computeStatsOrderKey(text) {
  const value = toSafeString(text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function createSiteEventSessionId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getSiteEventSessionId() {
  if (siteEventSessionId) return siteEventSessionId;

  try {
    const existing = localStorage.getItem(SITE_EVENT_SESSION_KEY);
    if (existing && existing.length <= 128) {
      siteEventSessionId = existing;
      return siteEventSessionId;
    }

    siteEventSessionId = createSiteEventSessionId();
    localStorage.setItem(SITE_EVENT_SESSION_KEY, siteEventSessionId);
    return siteEventSessionId;
  } catch {
    siteEventSessionId = createSiteEventSessionId();
    return siteEventSessionId;
  }
}

function trackSiteEvent(eventName, options = {}) {
  if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.PUBLISHABLE_KEY) return;
  if (isSiteEventLoggingOff()) return;

  const normalizedName = toSafeString(eventName).trim().toLowerCase();
  if (!SITE_EVENT_NAME_PATTERN.test(normalizedName)) return;

  const pagePath = toSafeString(
    options.pagePath || window.location.pathname,
  ).slice(0, 512);
  const source = toSafeString(options.source || "web").toLowerCase();
  const amount = Math.max(0, toMoney(options.amount, 0));
  const metadata =
    options.metadata && typeof options.metadata === "object"
      ? options.metadata
      : {};

  const payload = {
    p_event_name: normalizedName,
    p_page_path: pagePath || null,
    p_session_id: getSiteEventSessionId(),
    p_source: source || "web",
    p_amount: amount,
    p_metadata: metadata,
  };

  fetch(`${SUPABASE_CONFIG.URL}${SITE_EVENT_LOG_ENDPOINT}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...supabaseHeaders(),
    },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}

// Order requests: the order form's details, saved in the background when the
// customer taps "Send my order on WhatsApp" (submit_order_request, see
// supabase/supabase-orders-1-requests.sql). WhatsApp has already opened by
// then; nothing here can stop or delay it. keepalive lets the call outlive
// the page; one retry on a network error or a server error; any other
// failure is ignored (the owner can make the order by hand from the code in
// the message). Nothing is kept on the device for a later retry (privacy).
const ORDER_REQUEST_ENDPOINT = "/rest/v1/rpc/submit_order_request";
const ORDER_REQUEST_RETRY_MS = 1500;

function submitOrderRequestInBackground(request) {
  if (!request || typeof request !== "object") return;
  if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.PUBLISHABLE_KEY) return;
  let body;
  try {
    body = JSON.stringify({
      ...request,
      p_session_id: getSiteEventSessionId(),
      // Devices left out of the stats still save the request; they just
      // don't count in the daily numbers.
      p_counted: !isSiteEventLoggingOff(),
    });
  } catch {
    return;
  }
  const send = () =>
    fetch(`${SUPABASE_CONFIG.URL}${ORDER_REQUEST_ENDPOINT}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...supabaseHeaders(),
      },
      body,
      keepalive: true,
    });
  // One retry. A timer dies when the tab leaves for WhatsApp, so the page
  // also resends (keepalive survives the navigation) when it is hidden or
  // left before the first send was answered. The server stores the same
  // request once, even when two copies arrive together.
  let settled = false;
  let resent = false;
  const stopWatching = () => {
    window.removeEventListener("pagehide", resendOnLeave);
    document.removeEventListener("visibilitychange", onHidden);
  };
  const resendOnce = () => {
    if (settled || resent) return;
    resent = true;
    stopWatching();
    try {
      send().catch(() => {});
    } catch {}
  };
  function resendOnLeave() {
    resendOnce();
  }
  function onHidden() {
    if (document.visibilityState === "hidden") resendOnce();
  }
  window.addEventListener("pagehide", resendOnLeave);
  document.addEventListener("visibilitychange", onHidden);
  const retry = () => setTimeout(resendOnce, ORDER_REQUEST_RETRY_MS);
  try {
    send()
      .then((response) => {
        if (response.status >= 500) {
          retry();
          return;
        }
        // Saved, or refused for good (4xx): no resend.
        settled = true;
        stopWatching();
      })
      .catch(retry);
  } catch {
    retry();
  }
}

function trackCurrentPageView(force = false) {
  const path = toSafeString(window.location.pathname, "/") || "/";
  if (!force && lastTrackedPagePath === path) return;
  lastTrackedPagePath = path;

  const landing = isSiteEventLoggingOff() ? null : buildLandingMetadata();
  trackSiteEvent("page_view", {
    pagePath: path,
    metadata: landing ? { page: path, ...landing } : { page: path },
  });
  // menu_view is logged by TBStorefront when the catalogue first renders
  // (menu.html is now a redirect to the storefront).
}

function parseBoolean(value, fallback = true) {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  return fallback;
}

function sortByDisplayAndCreated(items) {
  return [...items].sort((a, b) => {
    const aOrder = parseNumber(a.display_order, 0);
    const bOrder = parseNumber(b.display_order, 0);
    if (aOrder !== bOrder) return aOrder - bOrder;

    const aCreated = Date.parse(a.created_at || "") || 0;
    const bCreated = Date.parse(b.created_at || "") || 0;
    return bCreated - aCreated;
  });
}

function normalizeOriginalPrice(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = parseNumber(value, null);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return toMoney(parsed, 0);
}

// menu_items.lead_time_days (Phase 8a): whole days of notice a product needs.
// Blank, zero or nonsense means "no notice shown".
function normalizeLeadTimeDays(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = parseNumber(value, null);
  if (!Number.isFinite(parsed)) return null;
  const days = Math.floor(parsed);
  return days >= 1 && days <= 365 ? days : null;
}

function formatLeadTimeLabel(value) {
  const days = normalizeLeadTimeDays(value);
  if (!days) return "";
  return days === 1 ? "Needs 1 day's notice" : `Needs ${days} days' notice`;
}

// ================== CATEGORIES (supabase-categories.sql) ==================
// public.categories + product_categories: a product can be in many
// categories, one of them its main (menu_items.main_category_id), shown on
// the card and in the breadcrumb. Fetched once with their product ids
// (categories?select=...,product_categories(menu_item_id)), cached in
// localStorage, and refreshed with the menu (getMenuItems) and on a content
// sync. A category's key is its folded slug, the ?category= value (the SQL
// backfill made slugs from today's folded category text, so old links keep
// working).
// mode "table": categories come from the table. "legacy": the table is not
// there (SQL not run yet): everything is derived from menu_items.category,
// exactly as before. "unknown": not loaded yet (treated as legacy).
// A change of the data fires "tb:categories" on window.
window.TBCategories = (function createCategoryStore() {
  // New key (nothing renamed): { data: rows | null, missing, timestamp }.
  const CACHE_KEY = "toke_bakes_categories_cache_v1";
  const QUERY =
    "?select=id,name,slug,sort_order,description,product_categories(menu_item_id)&order=sort_order.asc,name.asc";
  // A missing table is asked again after an hour, or on the next content
  // version (the SQL run itself bumps it, and clear() drops the cache).
  const MISSING_TTL_MS = 60 * 60 * 1000;
  const COMBINING = /[\u0300-\u036f]/g;
  const EMPTY = {
    mode: "unknown",
    list: [],
    byId: new Map(),
    byKey: new Map(),
    byItem: new Map(),
    signature: "",
  };
  let state = EMPTY;
  let fetchedAt = 0;
  let inFlight = null;
  // True once there is an answer to go by: the cache, or a finished first
  // load (even a failed one, which means "legacy" from then on). The header
  // waits for it on a first visit, so it never draws links that change.
  let settled = false;

  const endpoint = () =>
    window.API_ENDPOINTS?.CATEGORIES || "/rest/v1/categories";

  // Same folding as TBStorefront's fold(): lowercase, no accents, single spaces.
  function fold(value) {
    let text = toSafeString(value).toLowerCase();
    try {
      text = text.normalize("NFD").replace(COMBINING, "");
    } catch {}
    return text.replace(/\s+/g, " ").trim();
  }

  function build(rows, missing) {
    if (missing) {
      return { ...EMPTY, mode: "legacy", signature: "legacy" };
    }
    const list = [];
    const byId = new Map();
    const byKey = new Map();
    toArray(rows).forEach((row) => {
      const id = toSafeString(row?.id).trim();
      const key = fold(row?.slug);
      if (!id || !key || byId.has(id) || byKey.has(key)) return;
      const category = {
        id,
        key,
        name: toSafeString(row.name).trim().slice(0, 60) || formatCategoryLabel(key),
        description: toSafeString(row.description).trim().slice(0, 300),
        itemIds: toArray(row.product_categories)
          .map((link) => toSafeString(link?.menu_item_id).trim())
          .filter(Boolean),
      };
      list.push(category);
      byId.set(id, category);
      byKey.set(key, category);
    });
    const byItem = new Map();
    list.forEach((category) => {
      category.itemIds.forEach((itemId) => {
        const cats = byItem.get(itemId);
        if (cats) {
          if (!cats.includes(category)) cats.push(category);
        } else byItem.set(itemId, [category]);
      });
    });
    const signature = JSON.stringify(
      list.map((c) => [c.id, c.key, c.name, c.description, c.itemIds.join(",")]),
    );
    return { mode: "table", list, byId, byKey, byItem, signature };
  }

  function apply(next) {
    const changed = next.signature !== state.signature;
    state = next;
    if (changed) {
      setTimeout(() => {
        try {
          window.dispatchEvent(new CustomEvent("tb:categories"));
        } catch {}
      }, 0);
    }
  }

  // Start from the cache, so the first render already has the right mode.
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (cached && typeof cached === "object") {
      state = build(cached.data, cached.missing === true);
      fetchedAt = Number(cached.timestamp) || 0;
      settled = true;
    }
  } catch {}

  function isFresh() {
    if (state.mode === "unknown" || !fetchedAt) return false;
    const ttl = state.mode === "legacy" ? MISSING_TTL_MS : CACHE_DURATION_GENERAL;
    return Date.now() - fetchedAt < ttl;
  }

  // Resolves with the store either way; a network failure keeps what is
  // there (or the legacy behaviour when nothing is).
  async function load({ force = false } = {}) {
    if (!force && isFresh()) return state;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      let rows = null;
      let missing = false;
      try {
        rows = await loadFromSupabase(endpoint(), QUERY, { forceRefresh: force });
      } catch (error) {
        const message = toSafeString(error?.message);
        if (/\(404\)|PGRST205|PGRST200|42P01/.test(message)) {
          missing = true;
        } else {
          debugWarn("Categories fetch failed; keeping what we have:", message);
          return state;
        }
      }
      fetchedAt = Date.now();
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ data: missing ? null : rows, missing, timestamp: fetchedAt }),
        );
      } catch {}
      apply(build(rows, missing));
      return state;
    })();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
      if (!settled) {
        settled = true;
        // A failed first load changes no data: tell the waiting header.
        setTimeout(() => {
          try {
            window.dispatchEvent(new CustomEvent("tb:categories"));
          } catch {}
        }, 0);
      }
    }
  }

  // Content sync ('menu' or 'all'): drop the caches and ask again, so pages
  // without the menu (product, cart) also get renamed or relinked
  // categories. What is showing stays until the answer is in.
  function clear() {
    fetchedAt = 0;
    try {
      localStorage.removeItem(CACHE_KEY);
    } catch {}
    const prefix = endpoint();
    dataCache.forEach((_value, key) => {
      if (key.startsWith(prefix)) dataCache.delete(key);
    });
    setTimeout(() => {
      load().catch(() => {});
    }, 0);
  }

  // A product's categories: keys (main first), names, the main's key/name.
  function describe(item) {
    if (state.mode === "table") {
      const cats = state.byItem.get(toSafeString(item?.id)) || [];
      const main =
        state.byId.get(toSafeString(item?.main_category_id)) || cats[0] || null;
      const ordered = main ? [main, ...cats.filter((c) => c !== main)] : cats;
      return {
        keys: ordered.map((c) => c.key),
        names: ordered.map((c) => c.name),
        mainKey: main ? main.key : "",
        mainName: main ? main.name : "",
      };
    }
    const key = fold(item?.category);
    const name = formatCategoryLabel(item?.category);
    return { keys: key ? [key] : [], names: name ? [name] : [], mainKey: key, mainName: name };
  }

  return {
    load,
    clear,
    describe,
    fold,
    mode: () => (state.mode === "table" ? "table" : "legacy"),
    settled: () => settled,
    list: () => state.list,
    findByKey: (key) => state.byKey.get(fold(key)) || null,
    findById: (id) => state.byId.get(toSafeString(id)) || null,
    version: () => state.signature,
  };
})();

function normalizeMenuItem(rawItem = {}, index = 0) {
  const item = {
    id: rawItem.id ?? `menu-${index}`,
    title: toSafeString(rawItem.title || rawItem.name, "Menu Item"),
    description: toSafeString(
      rawItem.description || rawItem.details || rawItem.subtitle,
      "",
    ),
    price: toMoney(
      parseNumber(rawItem.price ?? rawItem.amount ?? rawItem.cost, 0),
      0,
    ),
    original_price: normalizeOriginalPrice(
      rawItem.original_price ?? rawItem.old_price ?? rawItem.previous_price,
    ),
    lead_time_days: normalizeLeadTimeDays(rawItem.lead_time_days),
    image: resolveImageForDisplay(
      rawItem.image || rawItem.image_url || rawItem.src,
      PUBLIC_IMAGE_PLACEHOLDERS.menu,
    ),
    // 480px copy for cards (R-1, supabase-menu-image-thumb.sql). Empty until
    // the admin makes one; cards then fall back to the full image.
    image_thumb: resolveImageForDisplay(rawItem.image_thumb, ""),
    is_available: parseBoolean(
      rawItem.is_available ?? rawItem.available ?? rawItem.is_active,
      true,
    ),
    display_order: parseNumber(rawItem.display_order, index),
    created_at: rawItem.created_at || rawItem.createdAt || null,
    category: toSafeString(rawItem.category || "pastries", "pastries"),
    // supabase-categories.sql (absent before it has run).
    main_category_id: rawItem.main_category_id ?? null,
    tags: Array.isArray(rawItem.tags)
      ? rawItem.tags
      : toSafeString(rawItem.tags)
        ? toSafeString(rawItem.tags)
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean)
        : [],
    calories:
      rawItem.calories === null || rawItem.calories === undefined
        ? null
        : parseNumber(rawItem.calories, null),
  };
  // Derived from the categories (TBCategories), never stored: every surface
  // reads these. Legacy mode: the folded category text, as before.
  const categories = window.TBCategories
    ? window.TBCategories.describe(item)
    : null;
  item.category_keys = categories ? categories.keys : [];
  item.category_names = categories ? categories.names : [];
  item.main_category_key = categories ? categories.mainKey : "";
  item.main_category_name = categories
    ? categories.mainName
    : formatCategoryLabel(item.category);
  return item;
}

function normalizeMenuItems(items) {
  const normalized = toArray(items).map((item, index) =>
    normalizeMenuItem(item, index),
  );
  return sortByDisplayAndCreated(normalized);
}

function normalizeOptionType(value) {
  const raw = toSafeString(value, "single").toLowerCase();
  return raw === "multiple" ? "multiple" : "single";
}

function normalizeProductOptionGroup(rawGroup = {}, index = 0) {
  const productId = normalizeItemId(rawGroup.product_id);
  if (!productId) return null;

  const type = normalizeOptionType(rawGroup.type);
  const maxSelectionsRaw = parseNumber(rawGroup.max_selections, null);
  const maxSelections =
    type === "multiple" &&
    Number.isFinite(maxSelectionsRaw) &&
    maxSelectionsRaw > 0
      ? Math.floor(maxSelectionsRaw)
      : null;

  return {
    id: normalizeItemId(rawGroup.id) || `group-${index}`,
    product_id: productId,
    name: toSafeString(rawGroup.name, "Options"),
    type,
    required: parseBoolean(rawGroup.required, false),
    max_selections: maxSelections,
    // Option sets round (supabase-option-sets.sql); defaults before it ran.
    kind: normalizeOptionKind(rawGroup.kind),
    sort_order: Math.floor(parseNumber(rawGroup.sort_order, 0)) || 0,
    created_at: rawGroup.created_at || rawGroup.createdAt || null,
  };
}

function normalizeOptionKind(value) {
  const raw = toSafeString(value).toLowerCase();
  return ["flavour", "size", "colour"].includes(raw) ? raw : "custom";
}


function normalizeProductOptionValue(rawValue = {}, index = 0) {
  const groupId = normalizeItemId(rawValue.group_id);
  if (!groupId) return null;

  const swatch = toSafeString(rawValue.swatch).trim();
  return {
    id: normalizeItemId(rawValue.id) || `value-${index}`,
    group_id: groupId,
    name: toSafeString(rawValue.name, "Option"),
    price_adjustment: parseNumber(rawValue.price_adjustment, 0),
    sort_order: Math.floor(parseNumber(rawValue.sort_order, 0)) || 0,
    swatch: OPTION_SWATCH_PATTERN.test(swatch) ? swatch : "",
    is_custom_text: parseBoolean(rawValue.is_custom_text, false),
    created_at: rawValue.created_at || rawValue.createdAt || null,
  };
}

function getMenuOptionGroupsEndpoint() {
  return (
    window.API_ENDPOINTS?.MENU_OPTION_GROUPS || "/rest/v1/product_option_groups"
  );
}

function getMenuOptionValuesEndpoint() {
  return (
    window.API_ENDPOINTS?.MENU_OPTION_VALUES || "/rest/v1/product_option_values"
  );
}

function buildMenuOptionMap(groups = [], values = []) {
  const valuesByGroup = new Map();
  values.forEach((value, index) => {
    const normalizedValue = normalizeProductOptionValue(value, index);
    if (!normalizedValue) return;
    const list = valuesByGroup.get(normalizedValue.group_id) || [];
    list.push(normalizedValue);
    valuesByGroup.set(normalizedValue.group_id, list);
  });

  const optionMap = new Map();
  groups.forEach((group, index) => {
    const normalizedGroup = normalizeProductOptionGroup(group, index);
    if (!normalizedGroup) return;

    const productKey = normalizeItemId(normalizedGroup.product_id);
    const currentGroups = optionMap.get(productKey) || [];
    // The owner's order (sort_order); before the option sets SQL every
    // sort_order is 0 and the old created_at order applies.
    const groupValues = (valuesByGroup.get(normalizedGroup.id) || []).sort(
      (a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        const aDate = Date.parse(a.created_at || "") || 0;
        const bDate = Date.parse(b.created_at || "") || 0;
        if (aDate !== bDate) return aDate - bDate;
        return a.name.localeCompare(b.name);
      },
    );

    currentGroups.push({
      ...normalizedGroup,
      values: groupValues,
    });
    optionMap.set(productKey, currentGroups);
  });

  optionMap.forEach((groupList, productKey) => {
    const sortedGroups = [...groupList].sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      const aDate = Date.parse(a.created_at || "") || 0;
      const bDate = Date.parse(b.created_at || "") || 0;
      if (aDate !== bDate) return aDate - bDate;
      return a.name.localeCompare(b.name);
    });
    optionMap.set(productKey, sortedGroups);
  });

  return optionMap;
}

function cacheMenuOptionsLocally(groups, values) {
  try {
    localStorage.setItem(
      MENU_OPTIONS_CACHE_KEY,
      JSON.stringify({
        timestamp: Date.now(),
        groups: toArray(groups),
        values: toArray(values),
      }),
    );
  } catch {}
}

function readMenuOptionsFromLocalCache() {
  try {
    const raw = localStorage.getItem(MENU_OPTIONS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Array.isArray(parsed.groups) ||
      !Array.isArray(parsed.values)
    ) {
      return null;
    }
    return {
      timestamp: Number(parsed.timestamp) || 0,
      map: buildMenuOptionMap(parsed.groups, parsed.values),
    };
  } catch {
    return null;
  }
}

// Option groups with their values embedded: one request instead of two
// (C-1; PostgREST follows product_option_values.group_id). Flattened back
// into the same two arrays, so buildMenuOptionMap (which sorts values within
// each group) and the local cache see what the two requests returned. If
// the embed is refused (400: relationship not found), the two plain
// requests run, for this page view and the rest of it.
let menuOptionEmbedUnsupported = false;
const MENU_OPTION_GROUP_COLUMNS =
  "id,product_id,name,type,required,max_selections,created_at,updated_at";
const MENU_OPTION_VALUE_COLUMNS =
  "id,group_id,name,price_adjustment,created_at,updated_at";
// Option sets round: the new columns, the product's own choices and the
// linked saved set's choices in one request. A group linked to a set takes
// the set's choices (their ids are the set values' ids). Refused with a 400
// until supabase-option-sets.sql has run: then the older requests below.
let menuOptionSetsUnsupported = false;
const MENU_OPTION_SET_VALUE_COLUMNS =
  "id,set_id,name,price_adjustment,sort_order,swatch,is_custom_text,created_at";
const MENU_OPTION_GROUP_COLUMNS_V2 = `${MENU_OPTION_GROUP_COLUMNS},kind,sort_order,option_set_id`;
const MENU_OPTION_VALUE_COLUMNS_V2 = `${MENU_OPTION_VALUE_COLUMNS},sort_order,swatch,is_custom_text`;

function flattenMenuOptionRowsV2(rows) {
  const groups = [];
  const values = [];
  toArray(rows).forEach((row) => {
    if (!row || typeof row !== "object") return;
    const {
      product_option_values: ownValues,
      option_sets: linkedSet,
      ...group
    } = row;
    groups.push(group);
    const fromSet =
      group.option_set_id && linkedSet && typeof linkedSet === "object";
    const source = fromSet ? toArray(linkedSet.option_set_values) : toArray(ownValues);
    source.forEach((value) => {
      if (!value || typeof value !== "object") return;
      const { set_id: _setId, ...rest } = value;
      values.push({ ...rest, group_id: group.id });
    });
  });
  return { groups, values };
}

async function fetchMenuOptionRows(forceRefresh) {
  const groupEndpoint = getMenuOptionGroupsEndpoint();
  if (!menuOptionSetsUnsupported) {
    try {
      const rows = await loadFromSupabase(
        groupEndpoint,
        `?select=${MENU_OPTION_GROUP_COLUMNS_V2},product_option_values(${MENU_OPTION_VALUE_COLUMNS_V2}),option_sets(id,name,option_set_values(${MENU_OPTION_SET_VALUE_COLUMNS}))&order=sort_order.asc,created_at.asc`,
        { forceRefresh },
      );
      return flattenMenuOptionRowsV2(rows);
    } catch (error) {
      if (!/\(400\)/.test(toSafeString(error?.message))) throw error;
      menuOptionSetsUnsupported = true;
    }
  }
  if (!menuOptionEmbedUnsupported) {
    try {
      const rows = toArray(
        await loadFromSupabase(
          groupEndpoint,
          `?select=${MENU_OPTION_GROUP_COLUMNS},product_option_values(${MENU_OPTION_VALUE_COLUMNS})&order=created_at.asc`,
          { forceRefresh },
        ),
      );
      const groups = [];
      const values = [];
      rows.forEach((row) => {
        if (!row || typeof row !== "object") return;
        const { product_option_values: nested, ...group } = row;
        groups.push(group);
        toArray(nested).forEach((value) => values.push(value));
      });
      return { groups, values };
    } catch (error) {
      if (!/\(400\)/.test(toSafeString(error?.message))) throw error;
      menuOptionEmbedUnsupported = true;
    }
  }
  const [groupsRaw, valuesRaw] = await Promise.all([
    loadFromSupabase(
      groupEndpoint,
      `?select=${MENU_OPTION_GROUP_COLUMNS}&order=created_at.asc`,
      { forceRefresh },
    ),
    loadFromSupabase(
      getMenuOptionValuesEndpoint(),
      `?select=${MENU_OPTION_VALUE_COLUMNS}&order=created_at.asc`,
      { forceRefresh },
    ),
  ]);
  return { groups: toArray(groupsRaw), values: toArray(valuesRaw) };
}

async function getMenuOptionMap(forceRefresh = false, reportErrors = false) {
  const now = Date.now();
  if (
    !forceRefresh &&
    menuOptionsCacheTimestamp &&
    now - menuOptionsCacheTimestamp < MENU_OPTIONS_CACHE_DURATION
  ) {
    return cachedMenuOptionMap;
  }

  if (!forceRefresh && inFlightMenuOptionRequest) {
    return inFlightMenuOptionRequest;
  }

  const requestPromise = (async () => {
    try {
      const { groups, values } = await fetchMenuOptionRows(forceRefresh);
      const optionMap = buildMenuOptionMap(groups, values);
      cachedMenuOptionMap = optionMap;
      menuOptionsCacheTimestamp = Date.now();
      cacheMenuOptionsLocally(groups, values);
      return optionMap;
    } catch (error) {
      debugWarn(
        "Product option fetch failed; using fallback if available:",
        error,
      );
      if (reportErrors) throw error;

      const localCache = readMenuOptionsFromLocalCache();
      if (localCache) {
        cachedMenuOptionMap = localCache.map;
        menuOptionsCacheTimestamp = localCache.timestamp || Date.now();
        return cachedMenuOptionMap;
      }

      if (cachedMenuOptionMap && menuOptionsCacheTimestamp) {
        return cachedMenuOptionMap;
      }

      cachedMenuOptionMap = new Map();
      menuOptionsCacheTimestamp = Date.now();
      return cachedMenuOptionMap;
    }
  })();

  if (!forceRefresh) {
    inFlightMenuOptionRequest = requestPromise;
  }

  try {
    const optionMap = await requestPromise;
    syncQuickAddButtons();
    return optionMap;
  } finally {
    if (!forceRefresh) {
      inFlightMenuOptionRequest = null;
    }
  }
}

function getOptionsForMenuItem(itemId) {
  const key = normalizeItemId(itemId);
  if (!key) return [];
  return cachedMenuOptionMap.get(key) || [];
}

// True only when the option map is loaded and the product has a required
// group. Before the map arrives this says false; the quick-add click
// re-checks after awaiting the map.
function menuItemNeedsOptions(itemId) {
  return getOptionsForMenuItem(itemId).some((group) => group?.required);
}

// Cards drawn before the option map arrived may carry "Add to cart" for a
// product that needs options. Once the map is known, take those buttons off
// (the card then goes to the product page, like any card with options).
function syncQuickAddButtons(root = document) {
  if (!root?.querySelectorAll) return;
  root.querySelectorAll(".product-card[data-quick-add-id]").forEach((card) => {
    if (!menuItemNeedsOptions(card.dataset.quickAddId)) return;
    card.querySelector("[data-quick-add='true']")?.remove();
    delete card.dataset.quickAddId;
    card.dataset.hasCta = "false";
  });
}

function normalizeQuery(query) {
  if (!query) {
    return "?select=*&order=created_at.desc";
  }
  return query.startsWith("?") ? query : `?${query}`;
}

function buildMenuQuery() {
  return `?select=*&order=display_order.asc,created_at.desc`;
}

// Load from Supabase with caching
async function loadFromSupabase(endpoint, query = "", options = {}) {
  const normalizedQuery = normalizeQuery(query);
  const cacheKey = `${endpoint}${normalizedQuery}`;
  const now = Date.now();
  const forceRefresh = Boolean(options.forceRefresh);

  // Check cache
  if (!forceRefresh && dataCache.has(cacheKey) && CACHE_DURATION_GENERAL > 0) {
    const { data, timestamp } = dataCache.get(cacheKey);
    if (now - timestamp < CACHE_DURATION_GENERAL) {
      debugLog(`Using cached data for ${endpoint}`);
      return data;
    } else {
      dataCache.delete(cacheKey);
    }
  }

  // Check if Supabase config is available
  if (
    !window.SUPABASE_CONFIG ||
    !window.SUPABASE_CONFIG.URL ||
    !window.SUPABASE_CONFIG.PUBLISHABLE_KEY
  ) {
    throw new Error("Supabase configuration not found");
  }

  if (!forceRefresh && inFlightSupabaseRequests.has(cacheKey)) {
    return inFlightSupabaseRequests.get(cacheKey);
  }

  const requestUrl = `${SUPABASE_CONFIG.URL}${endpoint}${normalizedQuery}`;

  const requestPromise = (async () => {
    const response = await fetchWithTimeout(
      requestUrl,
      {
        headers: {
          ...supabaseHeaders(),
          "Content-Type": "application/json",
          Pragma: "no-cache",
          "Cache-Control": "no-store",
        },
        cache: "no-store",
      },
      SUPABASE_FETCH_TIMEOUT_MS,
    );

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `Supabase request failed (${response.status})${
          errorText ? `: ${errorText.slice(0, 140)}` : ""
        }`,
      );
    }

    const data = await response.json();
    const result = Array.isArray(data) ? data : [];

    // Cache the result
    if (CACHE_DURATION_GENERAL > 0) {
      dataCache.set(cacheKey, { data: result, timestamp: now });
      debugLog(`Cached data for ${endpoint}`);
    }

    return result;
  })();

  if (!forceRefresh) {
    inFlightSupabaseRequests.set(cacheKey, requestPromise);
  }

  try {
    return await requestPromise;
  } finally {
    if (!forceRefresh) {
      inFlightSupabaseRequests.delete(cacheKey);
    }
  }
}

// Get menu items with caching
async function getMenuItems(forceRefresh = false) {
  const now = Date.now();

  if (
    !forceRefresh &&
    cachedMenuItems &&
    cacheTimestamp &&
    CACHE_DURATION > 0 &&
    now - cacheTimestamp < CACHE_DURATION
  ) {
    return cachedMenuItems;
  }

  try {
    // Categories with the menu, so the items are described with them.
    const [rows] = await Promise.all([
      loadFromSupabase(API_ENDPOINTS.MENU, buildMenuQuery(), {
        forceRefresh,
      }),
      window.TBCategories.load({ force: forceRefresh }),
    ]);
    const freshItems = normalizeMenuItems(rows);

    cachedMenuItems = freshItems;
    cacheTimestamp = now;
    // The header category links and open search suggestions come from the
    // menu (TBHeaderNav, TBSearchSuggest).
    if (window.TBHeaderNav) setTimeout(() => window.TBHeaderNav.refresh(), 0);
    if (window.TBSearchSuggest) {
      setTimeout(() => window.TBSearchSuggest.refresh(), 0);
    }
    return cachedMenuItems;
  } catch (error) {
    debugWarn("Menu fetch failed; using cached data if available:", error);

    let fallbackItems = null;
    let fallbackTs = null;

    // LocalStorage fallback
    try {
      const cached = localStorage.getItem(MENU_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.timestamp < CACHE_DURATION_GENERAL) {
          fallbackItems = normalizeMenuItems(parsed?.data);
          fallbackTs = parsed.timestamp || now;
        }
      }
    } catch {}

    // In-memory fallback
    if (fallbackItems === null && cachedMenuItems) {
      fallbackItems = cachedMenuItems;
      fallbackTs = cacheTimestamp || now;
    }

    if (fallbackItems !== null) {
      cachedMenuItems = fallbackItems;
      cacheTimestamp = fallbackTs || now;
    }

    throw error;
  }
}

// ================== SITE SETTINGS + FLASH BAR (Phase 8c-2) ==================
// public.site_settings is one row (id = 1), edited in the admin Content tab.
// flash_bar_ends_at only HIDES the bar. It never expires a discount: a
// discount stays until the owner clears that product's original_price. Never
// read this timestamp for discounts or the deals row.
// The bar sits above #site-header, outside the SPA-swapped regions, so one
// instance survives every SPA navigation.
const SITE_SETTINGS_CACHE_KEY = "toke_bakes_site_settings_data";
// Legacy dismissal: a hash of text + link only. Still read (migrated once
// into the v2 key below), never removed or rewritten.
const FLASH_BAR_DISMISSED_KEY = "toke_bakes_flash_bar_dismissed";
// Since R-1: a hash of text + link + the Lagos end date, so a dismissed bar
// comes back when the owner changes its text, link or end date.
const FLASH_BAR_DISMISSED_V2_KEY = "toke_bakes_flash_bar_dismissed_v2";
// R-1 follow-up: what the bar showed last, for the inline script before
// <header> on each page, which draws the bar before the first paint so it
// doesn't push the page down when this file runs. { text, link, endsAt,
// hash }; removed whenever the bar isn't shown.
const FLASH_BAR_EARLY_KEY = "toke_bakes_flash_bar_early";

function setFlashBarEarlySnapshot(settings, hash) {
  try {
    if (!settings) {
      localStorage.removeItem(FLASH_BAR_EARLY_KEY);
      return;
    }
    localStorage.setItem(
      FLASH_BAR_EARLY_KEY,
      JSON.stringify({
        text: settings.flashBarText,
        link: settings.flashBarLink || "",
        endsAt: settings.flashBarEndsAt,
        hash,
      }),
    );
  } catch {}
}
// Africa/Lagos is UTC+1 all year (no DST), so a fixed offset is exact.
const LAGOS_UTC_OFFSET_MS = 60 * 60 * 1000;
// Same rule as the DB CHECK and the admin: https://…, /path or page.html[?#…].
const FLASH_BAR_LINK_PATTERN =
  /^(https:\/\/[^\/\s][^\s]*|\/[^\/\s][^\s]*|[A-Za-z0-9_-]+\.html([?#][^\s]*)?)$/;
let flashBarHideTimer = 0;

// The end date means "through the END of that day in Lagos": the stored
// instant's Lagos calendar date, at 23:59:59.999 +01:00. The admin saves
// exactly that since R-1; older rows carried the time of saving (e.g.
// 09:05Z), which hid the bar on the morning of the end date.
function flashBarEndOfLagosDay(ms) {
  if (!Number.isFinite(ms)) return null;
  const lagos = new Date(ms + LAGOS_UTC_OFFSET_MS);
  return (
    Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate() + 1) -
    LAGOS_UTC_OFFSET_MS -
    1
  );
}

// ---- Home page sections (R-1) ----
// site_settings.home_sections (jsonb, admin "Home page" tab): the order,
// visibility, heading and item count of the home rows. Layout only: which
// products a row shows stays automatic (popularity / category / on sale),
// so no surface holds its own product list. null = today's default layout.
// Shape: { v: 1, sections: [{ key, visible, title, limit }] } where key is
// "most-loved", "deals", "reviews" or "category:<folded category>".
const HOME_SECTION_LIMIT_MIN = 4;
const HOME_SECTION_LIMIT_MAX = 12;
const HOME_SECTION_LIMIT_DEFAULT = 8;

function normalizeHomeSections(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.sections)) {
    return null;
  }
  const seen = new Set();
  const sections = [];
  raw.sections.slice(0, 100).forEach((section) => {
    if (!section || typeof section !== "object") return;
    const key = toSafeString(section.key).trim().slice(0, 120);
    // "reviews": the reviews section's heading and on/off. It always sits
    // above the pre-footer (reviews-wall.js), so renderHome skips it.
    const valid =
      key === "most-loved" ||
      key === "deals" ||
      key === "reviews" ||
      (key.startsWith("category:") && key.length > 9);
    if (!valid || seen.has(key)) return;
    seen.add(key);
    const limit = Math.round(Number(section.limit));
    sections.push({
      key,
      visible: section.visible !== false,
      title: toSafeString(section.title).trim().slice(0, 60),
      limit: Number.isFinite(limit)
        ? Math.min(HOME_SECTION_LIMIT_MAX, Math.max(HOME_SECTION_LIMIT_MIN, limit))
        : HOME_SECTION_LIMIT_DEFAULT,
    });
  });
  return sections.length ? { v: 1, sections } : null;
}

// The current home layout. set() fires "tb:home-layout" when it changes, so
// an open home page redraws its rows (content sync -> refreshSiteSettings).
// whenSettled() resolves once the first settings answer (cache, fetch or
// failure) is in, so the first draw of the rows can wait for it.
window.TBHomeLayout = (function createHomeLayoutStore() {
  let layout = null;
  let settled = false;
  let resolveSettled = null;
  const settledPromise = new Promise((resolve) => {
    resolveSettled = resolve;
  });
  function settle() {
    if (settled) return;
    settled = true;
    resolveSettled();
  }
  return {
    get: () => layout,
    set(next) {
      const before = JSON.stringify(layout);
      layout = next || null;
      settle();
      if (JSON.stringify(layout) !== before) {
        try {
          window.dispatchEvent(new CustomEvent("tb:home-layout"));
        } catch {}
      }
    },
    settle,
    isSettled: () => settled,
    whenSettled: () => settledPromise,
  };
})();

// "2026-12-26" for the Lagos day an end time falls on, or "".
function flashBarLagosDateKey(ms) {
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + LAGOS_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

// site_settings.nav_menu (admin Menu tab, supabase-categories.sql): the
// header / phone menu as one ordered list. Items: { type: "deals" },
// { type: "category", id }, { type: "link", label, href }, each with
// visible. Links stay on this site (same rule as the admin). null = the
// automatic menu (Deals + categories), as before.
const NAV_MENU_LINK_PATTERN =
  /^(\/(?!\/)[^\s]*|[A-Za-z0-9_-]+\.html([?#][^\s]*)?)$/;

function normalizeNavMenu(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return null;
  const items = [];
  raw.items.slice(0, 50).forEach((item) => {
    if (!item || typeof item !== "object") return;
    const visible = item.visible !== false;
    if (item.type === "deals") {
      items.push({ type: "deals", visible });
    } else if (item.type === "category") {
      const id = toSafeString(item.id).trim();
      if (id) items.push({ type: "category", id, visible });
    } else if (item.type === "link") {
      const label = toSafeString(item.label).trim().slice(0, 40);
      const href = toSafeString(item.href).trim();
      if (label && href.length <= 300 && NAV_MENU_LINK_PATTERN.test(href)) {
        items.push({ type: "link", label, href, visible });
      }
    }
  });
  return { items };
}

// ---- Pre-footer + social links (supabase-prefooter-socials.sql) ----
// site_settings.prefooter (jsonb, admin Content tab > Pre-footer): the
// "How ordering works" band above the footer on index.html. null (or the
// column missing before its SQL runs) = these defaults, shown. Same shape,
// caps and defaults as admin.js PREFOOTER_DEFAULTS (keep them in step).
const PREFOOTER_DEFAULTS = Object.freeze({
  enabled: true,
  steps: [
    {
      title: "Pick your treats",
      text: "Choose a flavour and size, then add it to your cart.",
    },
    {
      title: "Send it on WhatsApp",
      text: "Your order arrives ready-written. We reply to confirm the date and total.",
    },
    {
      title: "Pay, then enjoy",
      text: "We'll confirm your order and share how to pay. Pick it up or have it delivered.",
    },
  ],
  baked: "Baked fresh for every order",
  noticeDays: null,
  deliveryArea: "",
  panelTitle: "Questions before you order?",
  panelText: "Custom cakes, dates or allergies: just ask us.",
  waLabel: "Chat on WhatsApp",
  igLabel: "See our cakes on Instagram",
});
const PREFOOTER_WA_MESSAGE = "Hi Toke Bakes, I have a question";
// Same rules as the site_settings CHECKs and the admin.
const SOCIAL_URL_PATTERNS = {
  instagram: /^https:\/\/(www\.)?instagram\.com\/\S*$/,
  tiktok: /^https:\/\/(www\.)?tiktok\.com\/\S*$/,
};

function normalizeSocialUrl(raw, network) {
  const url = toSafeString(raw).trim();
  return url && url.length <= 300 && SOCIAL_URL_PATTERNS[network].test(url)
    ? url
    : "";
}

function normalizePrefooter(raw) {
  const d = PREFOOTER_DEFAULTS;
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  // A missing key keeps its default; an empty string is kept where empty
  // means "hidden" (the trust points), else it falls back to the default.
  const textOr = (value, fallback, max) => {
    const text = toSafeString(value).trim().slice(0, max);
    return text || fallback;
  };
  const optional = (value, fallback, max) =>
    value === undefined || value === null
      ? fallback
      : toSafeString(value).trim().slice(0, max);
  const rawSteps = Array.isArray(src.steps) ? src.steps : [];
  const days = Math.round(Number(src.notice_days));
  return {
    enabled: src.enabled !== false,
    steps: d.steps.map((step, i) => {
      const item = rawSteps[i] && typeof rawSteps[i] === "object" ? rawSteps[i] : {};
      return {
        title: textOr(item.title, step.title, 40),
        text: textOr(item.text, step.text, 140),
      };
    }),
    baked: optional(src.baked, d.baked, 60),
    noticeDays:
      src.notice_days !== null &&
      src.notice_days !== undefined &&
      src.notice_days !== "" &&
      Number.isFinite(days) &&
      days >= 1 &&
      days <= 60
        ? days
        : null,
    deliveryArea: optional(src.delivery_area, d.deliveryArea, 60),
    panelTitle: textOr(src.panel_title, d.panelTitle, 60),
    panelText: textOr(src.panel_text, d.panelText, 120),
    waLabel: textOr(src.wa_label, d.waLabel, 30),
    igLabel: textOr(src.ig_label, d.igLabel, 30),
  };
}

function normalizeSiteSettings(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = toSafeString(raw.flash_bar_text).trim().slice(0, 160);
  const link = toSafeString(raw.flash_bar_link).trim();
  const endsAtMs = raw.flash_bar_ends_at
    ? new Date(raw.flash_bar_ends_at).getTime()
    : NaN;
  return {
    flashBarEnabled: raw.flash_bar_enabled === true,
    flashBarText: text,
    flashBarLink:
      link && link.length <= 500 && FLASH_BAR_LINK_PATTERN.test(link)
        ? link
        : "",
    flashBarEndsAt: flashBarEndOfLagosDay(endsAtMs),
    flashBarEndDateKey: flashBarLagosDateKey(endsAtMs),
    dealsRowEnabled: raw.deals_row_enabled === true,
    homeSections: normalizeHomeSections(raw.home_sections),
    navMenu: normalizeNavMenu(raw.nav_menu),
    prefooter: normalizePrefooter(raw.prefooter),
    instagramUrl: normalizeSocialUrl(raw.instagram_url, "instagram"),
    tiktokUrl: normalizeSocialUrl(raw.tiktok_url, "tiktok"),
    factDelivery: toSafeString(raw.fact_delivery).trim().slice(0, 80),
    factNotice: toSafeString(raw.fact_notice).trim().slice(0, 80),
    factHowToOrder: toSafeString(raw.fact_how_to_order).trim().slice(0, 80),
  };
}

function readSiteSettingsCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SITE_SETTINGS_CACHE_KEY));
    if (!parsed || typeof parsed !== "object") return null;
    return {
      settings: normalizeSiteSettings(parsed.data),
      timestamp: Number(parsed.timestamp) || 0,
    };
  } catch {
    return null;
  }
}

// Returns { settings } on success, { missing: true } when the table or row
// isn't there (SQL not run yet), or { error } for network/server failures.
async function getSiteSettings({ forceRefresh = false } = {}) {
  // Resolved at call time with a fallback: config.js is precached
  // (stale-while-revalidate), so a returning visitor can run this script
  // against an older config.js before the new service worker activates.
  const endpoint =
    window.API_ENDPOINTS?.SITE_SETTINGS || "/rest/v1/site_settings";
  let rows;
  try {
    rows = await loadFromSupabase(
      endpoint,
      // select=* (R-1): a column added later (home_sections) can't turn
      // this into a 400 before its SQL has run.
      "?id=eq.1&select=*",
      { forceRefresh },
    );
  } catch (error) {
    const message = toSafeString(error?.message);
    // Only a missing table is "missing" (404 / PGRST205 / 42P01). Before
    // R-1 any 4xx (a 400, 401 or 403 from a bad moment) deleted the cache
    // and removed the bar until the next good response. Every other
    // failure keeps what is showing.
    if (/\(404\)|PGRST205|42P01/.test(message)) {
      try {
        localStorage.removeItem(SITE_SETTINGS_CACHE_KEY);
      } catch {}
      return { missing: true };
    }
    debugWarn("Site settings fetch failed:", message);
    return { error };
  }

  const row = Array.isArray(rows) ? rows[0] || null : null;
  if (!row) {
    try {
      localStorage.removeItem(SITE_SETTINGS_CACHE_KEY);
    } catch {}
    return { missing: true };
  }
  try {
    localStorage.setItem(
      SITE_SETTINGS_CACHE_KEY,
      JSON.stringify({ data: row, timestamp: Date.now() }),
    );
  } catch {}
  return { settings: normalizeSiteSettings(row) };
}

// FNV-1a, so the dismissal is keyed to this exact text + link (legacy key),
// plus the end date for the v2 key.
function getFlashBarHash(text, link, endDateKey) {
  const input =
    endDateKey === undefined
      ? `${text}\n${link}`
      : `${text}\n${link}\n${endDateKey}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function isFlashBarActive(settings, now = Date.now()) {
  if (!settings || !settings.flashBarEnabled || !settings.flashBarText) {
    return false;
  }
  if (settings.flashBarEndsAt !== null && settings.flashBarEndsAt <= now) {
    return false;
  }
  return !isFlashBarDismissed(settings);
}

function getFlashBarDismissHash(settings) {
  return getFlashBarHash(
    settings.flashBarText,
    settings.flashBarLink,
    settings.flashBarEndDateKey || "",
  );
}

function isFlashBarDismissed(settings) {
  const current = getFlashBarDismissHash(settings);
  try {
    const v2 = localStorage.getItem(FLASH_BAR_DISMISSED_V2_KEY);
    if (v2 !== null) return v2 === current;
    // No v2 value yet: a legacy dismissal of this text + link counts once,
    // for the end date showing now (copied into v2). A later end-date
    // change then brings the bar back.
    const legacy = localStorage.getItem(FLASH_BAR_DISMISSED_KEY) || "";
    if (
      legacy &&
      legacy === getFlashBarHash(settings.flashBarText, settings.flashBarLink)
    ) {
      localStorage.setItem(FLASH_BAR_DISMISSED_V2_KEY, current);
      return true;
    }
  } catch {}
  return false;
}

function renderFlashBar(settings) {
  if (flashBarHideTimer) {
    clearTimeout(flashBarHideTimer);
    flashBarHideTimer = 0;
  }
  const header = document.getElementById("site-header");
  const existing = document.getElementById("tb-flash-bar");
  if (!header || !isFlashBarActive(settings)) {
    if (existing) existing.remove();
    if (header) setFlashBarEarlySnapshot(null);
    return;
  }

  // A div, not <header>: style.css's bare `header {}` rule is sticky.
  const bar = document.createElement("div");
  bar.id = "tb-flash-bar";
  bar.className = "flash-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Announcement");

  const textEl = document.createElement("p");
  textEl.className = "flash-bar__text";
  if (settings.flashBarLink) {
    const link = document.createElement("a");
    link.className = "flash-bar__link";
    link.setAttribute("href", settings.flashBarLink);
    if (/^https:\/\//i.test(settings.flashBarLink)) {
      link.setAttribute("rel", "noopener");
    }
    // The text sits in its own span so small phones can clamp it to two
    // lines while the link keeps a 44px tap height (style.css).
    const label = document.createElement("span");
    label.className = "flash-bar__label";
    label.textContent = settings.flashBarText;
    link.appendChild(label);
    textEl.appendChild(link);
  } else {
    const label = document.createElement("span");
    label.className = "flash-bar__label";
    label.textContent = settings.flashBarText;
    textEl.appendChild(label);
  }
  bar.appendChild(textEl);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "flash-bar__close";
  close.setAttribute("aria-label", "Dismiss announcement");
  close.appendChild(tbIcon("xmark"));
  const hash = getFlashBarDismissHash(settings);
  close.addEventListener("click", () => {
    const hadFocus = document.activeElement === close;
    try {
      localStorage.setItem(FLASH_BAR_DISMISSED_V2_KEY, hash);
    } catch {}
    setFlashBarEarlySnapshot(null);
    if (flashBarHideTimer) {
      clearTimeout(flashBarHideTimer);
      flashBarHideTimer = 0;
    }
    bar.remove();
    if (hadFocus) {
      const home = document.querySelector("#site-header .brand-home");
      if (home) home.focus();
    }
  });
  bar.appendChild(close);

  // R-1 follow-up (layout shift): a bar that arrives after the first paint
  // (a first visit, before any snapshot) would push the whole page down.
  // It floats at the bottom-left instead, clear of the chat button, and
  // slides in; the next page load draws it in place at the top from the
  // snapshot. A replaced floating bar stays floating, without re-animating.
  const floating = existing
    ? existing.classList.contains("flash-bar--float")
    : performance
        .getEntriesByType("paint")
        .some((entry) => entry.name === "first-contentful-paint");
  if (floating) {
    bar.classList.add("flash-bar--float");
    if (existing) bar.classList.add("flash-bar--still");
  }

  if (existing) {
    existing.replaceWith(bar);
  } else {
    document.body.insertBefore(bar, header);
  }
  setFlashBarEarlySnapshot(settings, hash);

  // Hide on time on an already-open page (setTimeout caps at 2^31-1 ms).
  if (settings.flashBarEndsAt !== null) {
    const delay = Math.min(settings.flashBarEndsAt - Date.now() + 50, 2147483000);
    flashBarHideTimer = setTimeout(() => {
      flashBarHideTimer = 0;
      renderFlashBar(settings);
    }, Math.max(0, delay));
  }
}

// deals_row_enabled and the fact_* columns are read by normalizeSiteSettings
// but unused on the storefront: the deals row was never built (8c-3) and the
// fact row under the hero was removed (2026-12-23). The admin Content tab
// still edits them; the data is left alone.
// Fills index.html's static pre-footer (textContent only) and sets its
// hidden flags. No section on the page (product, cart, legal): nothing to do.
function renderPrefooter(settings) {
  const section = document.querySelector("[data-prefooter]");
  if (!section) return;
  const pf = settings ? settings.prefooter : normalizePrefooter(null);
  const setText = (el, value) => {
    if (el && el.textContent !== value) el.textContent = value;
  };
  section.hidden = !pf.enabled;
  pf.steps.forEach((step, i) => {
    setText(section.querySelector(`[data-prefooter-step-title="${i}"]`), step.title);
    setText(section.querySelector(`[data-prefooter-step-text="${i}"]`), step.text);
  });

  const trustTexts = {
    baked: pf.baked,
    notice:
      pf.noticeDays === null
        ? ""
        : `Order ${pf.noticeDays} ${pf.noticeDays === 1 ? "day" : "days"} ahead`,
    delivery: pf.deliveryArea ? `Delivery around ${pf.deliveryArea}` : "",
  };
  let shown = 0;
  section.querySelectorAll("[data-prefooter-trust-item]").forEach((item) => {
    const value = trustTexts[item.getAttribute("data-prefooter-trust-item")] || "";
    setText(item.querySelector("[data-prefooter-trust-text]"), value);
    item.hidden = !value;
    if (value) shown += 1;
  });
  section
    .querySelector("[data-prefooter-trust]")
    ?.toggleAttribute("data-empty", shown === 0);

  setText(section.querySelector("[data-prefooter-panel-title]"), pf.panelTitle);
  setText(section.querySelector("[data-prefooter-panel-text]"), pf.panelText);
  const wa = section.querySelector("[data-prefooter-wa]");
  if (wa) {
    setText(wa.querySelector("[data-prefooter-wa-label]") || wa, pf.waLabel);
    wa.href = `https://wa.me/${BUSINESS_PHONE_WAME}?text=${encodeURIComponent(
      PREFOOTER_WA_MESSAGE,
    )}`;
  }
  // The Instagram button exists only while there is a URL: an <a> without
  // href is "not crawlable" (PageSpeed SEO), even hidden.
  const igUrl = settings ? settings.instagramUrl : "";
  let ig = section.querySelector("[data-prefooter-ig]");
  if (!igUrl) {
    ig?.remove();
  } else {
    const actions = section.querySelector(".prefooter-actions");
    if (!ig && actions) {
      ig = document.createElement("a");
      ig.className = "prefooter-btn prefooter-btn--outline";
      ig.setAttribute("data-prefooter-ig", "");
      ig.target = "_blank";
      ig.rel = "noopener";
      actions.appendChild(ig);
    }
    if (ig) {
      if (ig.getAttribute("href") !== igUrl) ig.setAttribute("href", igUrl);
      setText(ig, pf.igLabel);
    }
  }
}

const FOOTER_SOCIALS = [
  { network: "instagram", label: "Instagram", icon: "#tb-i-instagram" },
  { network: "tiktok", label: "TikTok", icon: "#tb-i-tiktok" },
];

function createFooterSocialLink({ network, label, icon }) {
  const link = document.createElement("a");
  link.className = "social-icon";
  link.dataset.social = network;
  link.setAttribute("aria-label", label);
  link.target = "_blank";
  link.rel = "noopener";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "tb-icon tb-icon--w875");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", icon);
  svg.appendChild(use);
  link.appendChild(svg);
  return link;
}

// Footer Instagram / TikTok icons: shown with the owner's URL, hidden
// without one; "Follow Us" goes too when neither is set.
function renderFooterSocials(settings) {
  const urls = {
    instagram: settings ? settings.instagramUrl : "",
    tiktok: settings ? settings.tiktokUrl : "",
  };
  // Each icon <a> is created with its URL and removed when the URL is
  // cleared, so no <a> without href is left (PageSpeed SEO "Links are not
  // crawlable"). Instagram stays before TikTok.
  document.querySelectorAll("[data-social-links]").forEach((wrap) => {
    const icons = wrap.querySelector(".social-icons");
    let shown = 0;
    let previous = null;
    FOOTER_SOCIALS.forEach((social) => {
      const url = urls[social.network] || "";
      let link = wrap.querySelector(`a[data-social="${social.network}"]`);
      if (!url) {
        link?.remove();
        return;
      }
      if (!link && icons) {
        link = createFooterSocialLink(social);
        icons.insertBefore(link, previous ? previous.nextSibling : icons.firstChild);
      }
      if (!link) return;
      if (link.getAttribute("href") !== url) link.setAttribute("href", url);
      link.hidden = false;
      previous = link;
      shown += 1;
    });
    wrap.hidden = shown === 0;
  });
}

// What renderSiteSettingsSurfaces drew last (undefined = nothing yet): an
// SPA swap brings back the static main + footer, so they are drawn again.
let lastSiteSettingsSurfaces;

function renderSiteSettingsSurfaces(settings) {
  lastSiteSettingsSurfaces = settings || null;
  renderPrefooter(settings);
  renderFooterSocials(settings);
  renderFlashBar(settings);
  window.TBHomeLayout.set(settings ? settings.homeSections : null);
  window.TBHeaderNav?.setNavMenu(settings ? settings.navMenu : null);
}

async function refreshSiteSettings(forceRefresh = false) {
  if (!document.getElementById("site-header")) return;
  const cached = forceRefresh ? null : readSiteSettingsCache();
  if (cached && cached.settings) {
    renderSiteSettingsSurfaces(cached.settings);
    if (Date.now() - cached.timestamp < CACHE_DURATION_GENERAL) return;
  }
  const result = await getSiteSettings({ forceRefresh });
  if (result.settings) {
    renderSiteSettingsSurfaces(result.settings);
  } else if (result.missing) {
    renderSiteSettingsSurfaces(null);
  } else {
    // A failure keeps the current (or default) layout; don't hold rows back.
    window.TBHomeLayout.settle();
    window.TBHeaderNav?.settleNavMenu();
  }
  if (forceRefresh && result.error) {
    // Only a content sync forces: tell it to retry.
    throw result.error;
  }
  // On a network/server error, keep whatever is showing.
}

// ================== SKELETONS (Phase 6) ==================
// Placeholder cards while a section has nothing to show yet: the same box as a
// product card, built from theme tokens (product-card.css, "Skeletons").
// aria-hidden, so screen readers skip them. Cached data renders straight away
// and never shows them. index.html and product.html ship the same markup
// statically, so the first paint already has them.
const SECTION_LOAD_FAILSAFE_MS = 15000;

function buildSkeletonCards(count) {
  const cards = [];
  for (let i = 0; i < count; i += 1) {
    const card = document.createElement("div");
    card.className = "product-card-skeleton";
    card.setAttribute("aria-hidden", "true");
    card.setAttribute("data-tb-skeleton", "");
    ["tb-skel tb-skel--media", "tb-skel tb-skel--line", "tb-skel tb-skel--line tb-skel--short"].forEach(
      (className) => {
        const part = document.createElement("span");
        part.className = className;
        card.appendChild(part);
      },
    );
    cards.push(card);
  }
  return cards;
}

function showSkeletonCards(container, count) {
  if (!container) return;
  // No data-loading here: the old loading CSS hides every child of a
  // data-loading container, skeletons included.
  container.removeAttribute("data-loading");
  container.replaceChildren(...buildSkeletonCards(count));
}

// True while a container still shows a loading placeholder (the old spinner
// box or skeletons), i.e. it has not rendered data yet.
function isContainerPlaceholder(container) {
  return Boolean(
    container && container.querySelector(".loading-message, [data-tb-skeleton]"),
  );
}

// ================== PUBLIC EMPTY STATES ==================
// Customers see these. Never put admin or developer instructions here.

// The catalogue could not load and there is nothing cached to show.
function showMenuErrorState(container) {
  if (!container) return;
  const box = document.createElement("div");
  box.className = "empty-state error";
  const icon = tbIcon("warning");
  const title = document.createElement("p");
  title.textContent = "We couldn't load the menu.";
  const hint = document.createElement("p");
  hint.className = "small";
  hint.textContent = "Please check your connection and try again.";
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "btn btn-secondary";
  retry.textContent = "Try again";
  retry.addEventListener("click", () => {
    loadMenuItems(true).catch(() => {});
  });
  box.append(icon, title, hint, retry);
  container.removeAttribute("data-loading");
  container.replaceChildren(box);
  if (container.dataset.catalogue === "true" && window.TBStorefront) {
    window.TBStorefront.clear(container);
  }
}

function showMenuEmptyState(container) {
  if (!container) return;
  container.innerHTML = `
    <div class="empty-state">
      ${tbIconMarkup("utensils")}
      <p>Our menu is being prepared.</p>
      <p class="small">Delicious items coming soon!</p>
    </div>
  `;
  if (container.dataset.catalogue === "true" && window.TBStorefront) {
    window.TBStorefront.clear(container);
  }
}

// ================== LOAD MENU ITEMS - FIXED VERSION ==================
async function loadMenuItems(forceReload = false, silentRefresh = false) {
  const container = document.getElementById("menu-container");
  if (!container) return;
  const isSync = forceReload && silentRefresh;

  // Check if we already have content to prevent flash
  if (
    container.children.length > 0 &&
    !isContainerPlaceholder(container) &&
    !forceReload
  ) {
    debugLog("Menu items already loaded, skipping");
    return;
  }

  // Check cache first
  let cachedData = null;
  const now = Date.now();

  const allowCachedView = !forceReload || silentRefresh;
  if (allowCachedView) {
    if (
      cachedMenuItems &&
      cacheTimestamp &&
      now - cacheTimestamp < CACHE_DURATION
    ) {
      cachedData = cachedMenuItems;
      debugLog("Using cached menu items");
    }

    if (!cachedData) {
      try {
        const cached = localStorage.getItem(MENU_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Date.now() - parsed.timestamp < CACHE_DURATION_GENERAL) {
            cachedData = normalizeMenuItems(parsed.data);
            debugLog("Using localStorage cached menu items");
          }
        }
      } catch (err) {
        debugLog("Could not read menu cache");
      }
    }
  }

  if (cachedData !== null) {
    const cachedAvailable = cachedData.filter(isMenuItemAvailable);
    if (cachedAvailable.length > 0) {
      renderMenuItems(container, cachedAvailable);
      Promise.resolve(getMenuOptionMap(forceReload)).catch(() => {});
    } else {
      showMenuEmptyState(container);
    }
    setContainerLoading(container, false);
    if (!forceReload) return;
  }

  const shouldShowLoading = cachedData === null && !silentRefresh;

  let loadingTimeout = null;

  // Only show loading if no cache
  if (shouldShowLoading) {
    showSkeletonCards(container, 8);

    // Failsafe: a request that never settles ends in the error state with a
    // retry, not endless skeletons. A late success still replaces it.
    loadingTimeout = setTimeout(() => {
      if (isContainerPlaceholder(container)) {
        showMenuErrorState(container);
      }
    }, SECTION_LOAD_FAILSAFE_MS);
  }

  try {
    // Try to load fresh data
    const [menuItems] = await Promise.all([
      getMenuItems(forceReload),
      getMenuOptionMap(forceReload, isSync),
    ]);
    const allItems = normalizeMenuItems(menuItems);

    // Clear loading timeout since data arrived
    if (loadingTimeout) clearTimeout(loadingTimeout);

    // Update cache (even if empty) so stale content doesn't linger.
    cachedMenuItems = allItems;
    cacheTimestamp = Date.now();
    try {
      localStorage.setItem(
        MENU_CACHE_KEY,
        JSON.stringify({ data: allItems, timestamp: Date.now() }),
      );
    } catch {
      debugLog("Could not write menu cache");
    }

    const items = allItems.filter(isMenuItemAvailable);

    if (!items || items.length === 0) {
      showMenuEmptyState(container);
      setContainerLoading(container, false);
      return;
    }

    renderMenuItems(container, items);
    setContainerLoading(container, false);
  } catch (error) {
    // Clear loading timeout on error
    if (loadingTimeout) clearTimeout(loadingTimeout);

    console.error("Error loading menu items:", error);
    // A failed sync keeps the products on screen and reports it (retried).
    // Nothing on screen yet: fall through to the error state, then report.
    if (isSync && !isContainerPlaceholder(container)) throw error;

    const fallback =
      cachedData !== null
        ? cachedData
        : cachedMenuItems
          ? cachedMenuItems
          : null;

    // If error but we have cached data, keep showing it (including empty-state).
    if (fallback !== null) {
      const fallbackAvailable =
        normalizeMenuItems(fallback).filter(isMenuItemAvailable);
      if (fallbackAvailable.length > 0) {
        renderMenuItems(container, fallbackAvailable);
        Promise.resolve(getMenuOptionMap(false)).catch(() => {});
      } else {
        showMenuEmptyState(container);
      }
    } else {
      showMenuErrorState(container);
    }
    if (isSync) throw error;
  } finally {
    if (shouldShowLoading) {
      setContainerLoading(container, false);
    }
  }
}

// Storefront: the products (home rows and the list pages both come from
// them). A sync refresh (forceReload + silentRefresh) rethrows a failure.
async function loadStorefrontContent(forceReload = false, silentRefresh = false) {
  await loadMenuItems(forceReload, silentRefresh);
}

// ================== LOAD DYNAMIC CONTENT - FIXED VERSION ==================
async function loadDynamicContent(forceReload = false, silentRefresh = false) {
  const currentPage = window.location.pathname.split("/").pop() || "index.html";

  debugLog("Loading content for page:", currentPage);

  const showLoading = !silentRefresh;
  if (showLoading) {
    document.body.classList.add("cms-loading");
  }

  try {
    // Clear any existing loading states FIRST
    clearLoadingStates();

    if (forceReload && !silentRefresh) {
      clearContentCaches();
    }

    // Check if Supabase config exists
    if (!window.SUPABASE_CONFIG || !window.API_ENDPOINTS) {
      console.error("Supabase configuration not loaded");
      showConfigError();
      return;
    }

    const pageLoaders = [
      {
        matches: (page) => page.includes("product"),
        label: "product page",
        handler: (force, silent) =>
          window.TBProductPage
            ? window.TBProductPage.load(force, silent)
            : undefined,
      },
      {
        matches: (page) =>
          page.includes("index") ||
          page === "" ||
          page === "/" ||
          page === "index.html",
        label: "storefront (featured row + catalogue)",
        handler: loadStorefrontContent,
      },
      {
        matches: (page) => page.includes("menu"),
        label: "menu items",
        handler: loadMenuItems,
      },
    ];

    const activeLoader = pageLoaders.find(({ matches }) =>
      matches(currentPage),
    );
    if (activeLoader) {
      debugLog(`Loading ${activeLoader.label}`);
      await activeLoader.handler(forceReload, silentRefresh);
    }

    debugLog("Content loading complete for:", currentPage);
  } finally {
    if (showLoading) {
      document.body.classList.remove("cms-loading");
    }

    // Home-only UI enhancements run after content settles.
    schedulePostRenderEnhancements();
  }
}

// ================== HELPER FUNCTIONS ==================
function setContainerLoading(container, isLoading) {
  if (!container) return;
  if (isLoading) {
    container.setAttribute("data-loading", "true");
  } else {
    container.removeAttribute("data-loading");
  }
}

function clearLoadingStates() {
  debugLog("Clearing loading states");

  CONTENT_CONTAINER_IDS.forEach((containerId) => {
    const container = document.getElementById(containerId);
    if (container) {
      const placeholders = Array.from(container.children).filter((child) =>
        child.matches(".loading-message, [data-tb-skeleton]"),
      );

      // Still on its initial placeholder: leave it for the loader to replace.
      // Only the old spinner box is masked; skeletons stay visible.
      if (placeholders.length > 0 && placeholders.length === container.children.length) {
        if (placeholders.some((child) => child.matches(".loading-message"))) {
          container.setAttribute("data-loading", "true");
        }
        return;
      }

      container.removeAttribute("data-loading");
      placeholders.forEach((child) => child.remove());
    }
  });
}

// ================== SERVICE WORKER RETIRED (R-1) ==================
// The site has no service worker any more. service-worker.js is a
// retirement stub that deletes its caches, unregisters itself and reloads
// the pages it controlled once. This is the page-side belt and braces: if
// a worker is somehow still registered (or its caches linger), unregister
// it and delete the old "toke-bakes-*" caches. It never reloads.
// Content sync ("Fresh updates just landed.") uses the database signal and
// does not depend on any of this.
function tbCleanupRetiredServiceWorker() {
  try {
    if (
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      typeof navigator.serviceWorker.getRegistrations === "function"
    ) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) =>
          Promise.all(registrations.map((r) => r.unregister().catch(() => false))),
        )
        .catch(() => {});
    }
  } catch {}
  try {
    if (typeof caches !== "undefined" && typeof caches.keys === "function") {
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith("toke-bakes-"))
              .map((key) => caches.delete(key)),
          ),
        )
        .catch(() => {});
    }
  } catch {}
}

// Kept by name for its callers (content sync): with no service worker left
// it only clears leftover "toke-bakes-*" caches, if any.
function requestDynamicCacheClearFromServiceWorker() {
  tbCleanupRetiredServiceWorker();
}

function clearContentCaches() {
  cachedMenuItems = null;
  cacheTimestamp = null;
  cachedMenuOptionMap = new Map();
  menuOptionsCacheTimestamp = 0;
  inFlightMenuOptionRequest = null;
  renderedMenuItemLookup = new Map();

  if (dataCache && dataCache.clear) {
    dataCache.clear();
  }
  if (inFlightSupabaseRequests && inFlightSupabaseRequests.clear) {
    inFlightSupabaseRequests.clear();
  }

  try {
    localStorage.removeItem(MENU_CACHE_KEY);
    localStorage.removeItem(MENU_OPTIONS_CACHE_KEY);
    if (window.API_ENDPOINTS?.FEATURED) {
      localStorage.removeItem(`${window.API_ENDPOINTS.FEATURED}_data`);
    }
    const specialsEndpoint = window.API_ENDPOINTS?.SPECIALS;
    if (specialsEndpoint) {
      localStorage.removeItem(`${specialsEndpoint}_data`);
    }
    localStorage.removeItem(SPECIALS_CACHE_KEY);
    localStorage.removeItem("hero_carousel_data");
    localStorage.removeItem(SITE_SETTINGS_CACHE_KEY);
  } catch (e) {}
  window.TBCategories?.clear();
}

function clearContentCachesForChange(changeType = "all") {
  const rawType = toSafeString(changeType, "all").toLowerCase();
  const type = rawType;
  if (type === "all") {
    clearContentCaches();
    return;
  }

  if (type === "menu" || type === "featured") {
    cachedMenuItems = null;
    cacheTimestamp = null;
  }
  if (type === "menu") {
    cachedMenuOptionMap = new Map();
    menuOptionsCacheTimestamp = 0;
    inFlightMenuOptionRequest = null;
    renderedMenuItemLookup = new Map();
  }

  if (dataCache && dataCache.forEach) {
    const specialsEndpoint = API_ENDPOINTS.SPECIALS || "";
    dataCache.forEach((_value, key) => {
      if (
        type === "menu" &&
        (key.includes(API_ENDPOINTS.MENU) ||
          key.includes(getMenuOptionGroupsEndpoint()) ||
          key.includes(getMenuOptionValuesEndpoint()))
      ) {
        dataCache.delete(key);
      } else if (type === "featured" && key.includes(API_ENDPOINTS.FEATURED)) {
        dataCache.delete(key);
      } else if (
        type === "specials" &&
        specialsEndpoint &&
        key.includes(specialsEndpoint)
      ) {
        dataCache.delete(key);
      }
    });
  }

  try {
    if (type === "menu") {
      localStorage.removeItem(MENU_CACHE_KEY);
      localStorage.removeItem(MENU_OPTIONS_CACHE_KEY);
      window.TBCategories?.clear();
    }
    if (type === "featured" && window.API_ENDPOINTS?.FEATURED) {
      localStorage.removeItem(`${window.API_ENDPOINTS.FEATURED}_data`);
    }
    const specialsEndpoint = window.API_ENDPOINTS?.SPECIALS;
    if (type === "specials" && specialsEndpoint) {
      localStorage.removeItem(`${specialsEndpoint}_data`);
      localStorage.removeItem(SPECIALS_CACHE_KEY);
    }
    if (type === "carousel") {
      localStorage.removeItem("hero_carousel_data");
    }
  } catch {}
}

function ensureContentCacheVersion() {
  try {
    const stored = localStorage.getItem(CONTENT_CACHE_VERSION_KEY);
    if (stored !== CONTENT_CACHE_VERSION) {
      clearContentCaches();
      localStorage.setItem(CONTENT_CACHE_VERSION_KEY, CONTENT_CACHE_VERSION);
    }
  } catch {}
}

function showConfigError() {
  CONTENT_CONTAINER_IDS.forEach((containerId) => {
    const container = document.getElementById(containerId);
    if (container) {
      container.innerHTML = `
        <div class="empty-state error">
          ${tbIconMarkup("warning")}
          <p>We couldn't load this section.</p>
          <p class="small">Please refresh the page or try again later.</p>
        </div>
      `;
    }
  });
}

function formatNairaValue(value) {
  return `₦${formatPrice(Math.max(0, toMoney(value, 0)))}`;
}

function getComputedDiscount(originalPrice, price) {
  const baseOriginal = normalizeOriginalPrice(originalPrice);
  const basePrice = Math.max(0, toMoney(price, 0));
  if (!Number.isFinite(baseOriginal) || baseOriginal <= basePrice) {
    return null;
  }
  // Always round down (owner, Phase 8): never claim a larger saving than the
  // real one. Integer cents, so float error can't knock an exact percent
  // down a whole point (in floats, 29% can come out as 28.999... -> 28).
  const originalCents = moneyToCents(baseOriginal);
  const percent = Math.floor(
    ((originalCents - moneyToCents(basePrice)) * 100) / originalCents,
  );
  if (!Number.isFinite(percent) || percent <= 0) return null;
  return {
    originalPrice: baseOriginal,
    currentPrice: basePrice,
    percent,
  };
}

// Product detail page (product.html). Cards link there while this is on.
// Turning it off is the kill switch: menu cards go back to opening the
// configurator modal.
const TB_PDP_ENABLED = true;
const PRODUCT_PAGE_PATH = "product.html";
const PDP_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuidValue(value) {
  return PDP_UUID_PATTERN.test(toSafeString(value).trim());
}

function getProductPageHref(menuItemId) {
  const id = normalizeItemId(menuItemId);
  if (!TB_PDP_ENABLED || !id) return "";
  return `${PRODUCT_PAGE_PATH}?id=${encodeURIComponent(id)}`;
}

// Best menu list available right now, without a network request.
function readMenuItemsSnapshot() {
  if (Array.isArray(cachedMenuItems) && cachedMenuItems.length > 0) {
    return cachedMenuItems;
  }
  try {
    const parsed = JSON.parse(localStorage.getItem(MENU_CACHE_KEY) || "null");
    if (parsed && Array.isArray(parsed.data)) {
      return normalizeMenuItems(parsed.data);
    }
  } catch {}
  return [];
}

// "Most loved" menu item ids (home layout round): the visit's ranking from
// get_popular_items (TBPopular), no request. Used to put the most loved
// products first in suggestions and fallbacks. (Was the featured_items
// cache; the featured row is gone.)
function readFeaturedMenuIds() {
  return window.TBPopular ? window.TBPopular.getIds() : [];
}

const PRODUCT_CARD_MODIFIERS = {
  menu: "product-card--menu",
};

// "birthday-cakes" -> "Birthday Cakes". The storefront chips use it too.
function formatCategoryLabel(raw) {
  return toSafeString(raw)
    .trim()
    .replace(/[-_]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

// One card for every list (Visual Pass B, refined 2026-12-23): one tile
// with the square photo inset (discount chip top-left), then name,
// category, and a bottom row of price (left) and add button (right). No description, no lead time (both are on the
// product page). The card opens the product page. "menu" is the only
// context (the featured context went with the featured row, C-1). A
// discount (original_price above price, Phase 8a) draws now + struck was
// + the chip.
function renderProductCard(
  item,
  context = "menu",
  index = 0,
  { belowFold = false } = {},
) {
  const contextKey = PRODUCT_CARD_MODIFIERS[toSafeString(context).toLowerCase()]
    ? toSafeString(context).toLowerCase()
    : "menu";
  const href = getProductPageHref(item?.id);
  // Quick add (Phase 7): unless the item is known to need options (then the
  // card goes to the product page).
  const quickAddId = normalizeItemId(item?.id);
  const showQuickAdd = Boolean(quickAddId) && !menuItemNeedsOptions(quickAddId);
  const imageHints = getAdaptiveImageHints(index, { belowFold });
  const placeholder = PUBLIC_IMAGE_PLACEHOLDERS.menu;
  const discount = getComputedDiscount(item?.original_price, item?.price);
  const titleText = toSafeString(item?.title, "Product");
  const descriptionText = toSafeString(item?.description, "");
  // The main category's name (TBCategories); none for a product with no
  // category. Legacy mode: the label of the category text, as before.
  const categoryText =
    item?.main_category_name !== undefined
      ? toSafeString(item.main_category_name)
      : formatCategoryLabel(item?.category);
  const priceValue = Math.max(0, toMoney(item?.price, 0));
  const itemId = normalizeItemId(item?.id);
  const width = Number(item?.width) > 0 ? Number(item.width) : 800;
  const height = Number(item?.height) > 0 ? Number(item.height) : 800;

  const card = document.createElement("article");
  card.className = `product-card ${PRODUCT_CARD_MODIFIERS[contextKey]}`;
  card.style.setProperty("--tb-stagger-index", String(index % 8));
  card.dataset.context = contextKey;
  card.dataset.id = itemId;
  card.dataset.item = titleText;
  // Read by getMenuItemFromElement (configurator fallback); not displayed.
  card.dataset.description = descriptionText;
  card.dataset.price = String(priceValue);
  card.dataset.hasCta = showQuickAdd ? "true" : "false";
  card.dataset.hasPricing = "true";
  if (href) card.dataset.href = href;

  if (!href) {
    // Whole card opens the configurator modal (initMenuInteractions).
    card.dataset.menuItem = "true";
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-label", `Customize ${titleText}`);
  }

  const figure = document.createElement("div");
  figure.className = "product-card-figure";
  const media = document.createElement("div");
  media.className = "product-card-media";

  const image = document.createElement("img");
  const fullSrc = item?.image || placeholder;
  const thumbSrc = toSafeString(item?.image_thumb).trim();
  image.src = thumbSrc || fullSrc;
  if (thumbSrc && fullSrc !== placeholder) {
    // The 480px copy for normal screens; sharp screens can still take the
    // full photo (uploads are at most 1000px wide).
    image.srcset = `${thumbSrc} 480w, ${fullSrc} 1000w`;
  }
  image.alt = titleText;
  image.loading = imageHints.loading;
  image.decoding = "async";
  image.setAttribute("fetchpriority", imageHints.fetchPriority);
  image.width = width;
  image.height = height;
  image.sizes = "(max-width: 768px) 46vw, (max-width: 1280px) 25vw, 300px";
  image.addEventListener("error", () => {
    if (image.hasAttribute("srcset")) {
      // A missing thumbnail falls back to the full photo, then the placeholder.
      image.removeAttribute("srcset");
      image.src = fullSrc;
      return;
    }
    if (image.getAttribute("src") !== placeholder) image.src = placeholder;
  });
  media.appendChild(image);
  prepareManagedImageElement(image, { parent: media, timeoutMs: 2200 });

  if (href) {
    // Image link for mouse/touch (and SPA hover prefetch). Not focusable and
    // hidden from screen readers: the title link below is the real link.
    const mediaLink = document.createElement("a");
    mediaLink.className = "product-card-media-link";
    mediaLink.href = href;
    mediaLink.tabIndex = -1;
    mediaLink.setAttribute("aria-hidden", "true");
    mediaLink.appendChild(media);
    figure.appendChild(mediaLink);
  } else {
    figure.appendChild(media);
  }

  if (discount) {
    const discountChip = document.createElement("span");
    discountChip.className = "product-chip product-chip--discount";
    discountChip.textContent = `-${discount.percent}%`;
    figure.appendChild(discountChip);
  }

  card.appendChild(figure);

  const body = document.createElement("div");
  body.className = "product-card-body";

  const title = document.createElement("h3");
  title.className = "product-card-title";
  if (href) {
    const link = document.createElement("a");
    link.className = "product-card-link";
    link.href = href;
    link.textContent = titleText;
    title.appendChild(link);
  } else {
    title.textContent = titleText;
  }
  body.appendChild(title);

  if (categoryText) {
    const category = document.createElement("p");
    category.className = "product-card-category";
    category.textContent = categoryText;
    body.appendChild(category);
  }

  // Bottom row: price on the left, the add button on the right (outside
  // both links: a button inside <a> is invalid, and a click on it must not
  // open the page).
  const foot = document.createElement("div");
  foot.className = "product-card-foot";
  if (priceValue > 0) {
    const pricing = document.createElement("p");
    pricing.className = "product-card-price";
    const now = document.createElement("span");
    now.className = discount ? "product-card-now" : "product-card-current";
    now.textContent = formatNairaValue(
      discount ? discount.currentPrice : priceValue,
    );
    pricing.appendChild(now);
    if (discount) {
      const was = document.createElement("s");
      was.className = "product-card-was";
      const wasLabel = document.createElement("span");
      wasLabel.className = "storefront-sr-only";
      wasLabel.textContent = "Was ";
      was.append(wasLabel, formatNairaValue(discount.originalPrice));
      pricing.append(" ", was);
    }
    foot.appendChild(pricing);
  }
  if (showQuickAdd) {
    card.dataset.quickAddId = quickAddId;
    const add = document.createElement("button");
    add.type = "button";
    add.className = "product-card-add";
    add.dataset.quickAdd = "true";
    add.setAttribute("aria-label", `Add ${titleText} to cart`);
    add.appendChild(cartPlusIcon());
    foot.appendChild(add);
  }
  if (foot.childElementCount) body.appendChild(foot);

  card.appendChild(body);
  return card;
}

function renderProductCards(container, items, context, options = {}) {
  const fragment = document.createDocumentFragment();
  items.forEach((item, index) => {
    const card = renderProductCard(item, context, index, options);
    fragment.appendChild(card);
  });
  container.replaceChildren(fragment);
  schedulePostRenderEnhancements();
}

// ================== PRODUCT ROWS ==================
// One horizontal row of shared cards: the product page's related/suggested
// items (the storefront's Specials row was removed in Phase 8b). A row is
// merchandising: with no items it hides, with no message.
function createProductRow({ title, className, seeAll } = {}) {
  const section = document.createElement("section");
  section.className = `product-row${className ? ` ${className}` : ""}`;
  section.hidden = true;
  const head = document.createElement("div");
  head.className = "product-row-head";
  const heading = document.createElement("h2");
  heading.className = "product-row-title";
  heading.textContent = toSafeString(title, "");
  head.appendChild(heading);
  // "See all" on the right; its accessible name says what ("See all cakes").
  if (seeAll && seeAll.href) {
    const more = document.createElement("a");
    more.className = "product-row-more";
    more.href = seeAll.href;
    more.append("See all");
    const what = document.createElement("span");
    what.className = "storefront-sr-only";
    what.textContent = ` ${toSafeString(seeAll.label, "").toLocaleLowerCase()}`;
    more.appendChild(what);
    head.appendChild(more);
  }
  section.appendChild(head);
  const track = document.createElement("div");
  track.className = "product-row-track";
  track.dataset.catalogue = "true"; // compact card on phones (product-card.css)
  section.appendChild(track);
  return section;
}

function fillProductRow(section, items, context) {
  const track = section?.querySelector(".product-row-track");
  if (!track) return;
  const list = toArray(items);
  if (list.length === 0) {
    track.replaceChildren();
    section.dataset.rowSignature = "";
    section.hidden = true;
    return;
  }
  // Same items as last time: keep the cards (no flicker on live refresh).
  const signature = `${context}|${buildItemsRenderSignature(list)}`;
  if (section.dataset.rowSignature === signature && track.children.length) {
    section.hidden = false;
    return;
  }
  section.dataset.rowSignature = signature;
  // Rows sit below the first row on every page that has them.
  renderProductCards(track, list, context, { belowFold: true });
  section.hidden = false;
  enhanceProductRow(section);
}

let productRowNavCounter = 0;

// Prev/next buttons for a product row (Phase 7). CSS shows them at desktop
// widths only, where sideways scrolling is hard to discover; phones swipe.
// Safe to call repeatedly: each row (and each SPA-swapped copy) is set up once.
function enhanceProductRow(section) {
  const track = section?.querySelector(".product-row-track");
  const head = section?.querySelector(".product-row-head");
  if (!track || !head) {
    return;
  }
  if (track.dataset.rowNavReady === "true") {
    if (typeof track.__tbRowNavUpdate === "function") track.__tbRowNavUpdate();
    return;
  }
  track.dataset.rowNavReady = "true";
  if (!track.id) {
    productRowNavCounter += 1;
    track.id = `product-row-track-${productRowNavCounter}`;
  }

  const heading = toSafeString(
    head.querySelector(".product-row-title")?.textContent,
    "products",
  )
    .trim()
    .toLocaleLowerCase();
  const nav = document.createElement("div");
  nav.className = "product-row-nav";
  nav.hidden = true;
  const makeButton = (direction) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `product-row-nav-btn product-row-nav-btn--${direction}`;
    button.setAttribute("aria-controls", track.id);
    button.setAttribute(
      "aria-label",
      `Scroll ${heading} ${direction === "prev" ? "left" : "right"}`,
    );
    button.appendChild(tbIcon("chevron"));
    button.addEventListener("click", () => {
      const reduceMotion =
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      track.scrollBy({
        left: (direction === "prev" ? -1 : 1) * track.clientWidth * 0.9,
        behavior: reduceMotion ? "auto" : "smooth",
      });
      // An instant scroll is done now; a smooth one updates on scrollend.
      if (reduceMotion && track.__tbRowNavUpdate) track.__tbRowNavUpdate();
    });
    return button;
  };
  const prev = makeButton("prev");
  const next = makeButton("next");
  nav.append(prev, next);
  head.appendChild(nav);

  let frame = 0;
  const update = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const maxScroll = track.scrollWidth - track.clientWidth;
    nav.hidden = maxScroll <= 1;
    // Within the track's 4px inline padding counts as the end: scroll
    // snapping can settle a couple of pixels off after a layout change.
    prev.disabled = track.scrollLeft <= 4;
    next.disabled = track.scrollLeft >= maxScroll - 4;
  };
  // Scrolling is throttled to a frame; setup, resize and refills update now.
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  track.__tbRowNavUpdate = update;
  track.addEventListener("scroll", onScroll, { passive: true });
  track.addEventListener("scrollend", update, { passive: true });
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(update).observe(track);
  } else {
    window.addEventListener("resize", update, { passive: true });
  }
  section.dataset.rowNav = "true";
  update();
  tbRowSlider(section, track, heading);
}

// ---- Phone row slider (≤768px) ----
// Product rows (and the reviews row) on phones: two cards per page (one
// note card for reviews; style.css / reviews.css), a swipe snaps exactly one
// page, 44px ← → buttons at the row's edges.
// A row never moves by itself on load, when it scrolls into view or while
// the page scrolls. A sideways swipe or an arrow tap moves one page and then
// starts auto-advance for that row: one page every ROW_AUTO_ADVANCE_MS
// (counted from when the last move landed), back to the first pair after
// the last (a quick fade, not a rewind). Each move is a slow glide we draw
// ourselves (ROW_SLIDE_DURATION_MS, ease-in-out, requestAnimationFrame)
// with scroll-snap off on the row meanwhile (.is-gliding), so snapping
// can't fight the motion; it lands exactly on the next snap point and snap
// comes back on. A finger on the row cancels a glide at once. It stops (and stays stopped until
// the next swipe or arrow tap) when the row is touched, held or tapped, when
// focus moves into its cards, when it leaves the screen, when the tab is
// hidden and when the order sheet, the menu or search opens. Only one row
// runs at a time. With reduced motion it never runs (snapping and the
// buttons still work). Desktop is unchanged (head prev/next above).
const ROW_AUTO_ADVANCE_MS = 3000;
const ROW_SLIDE_DURATION_MS = 700;
const ROW_LOOP_FADE_OUT_MS = 180;
const ROW_LOOP_FADE_IN_MS = 220;
const ROW_SLIDER_PHONE_QUERY = "(max-width: 768px)";
const ROW_SWIPE_MIN_PX = 24;

// Live row sliders. One set of page-level listeners (tab visibility, phone
// and reduced-motion media changes) serves them all; a row re-rendered by a
// live sync or SPA navigation is pruned once it leaves the page, so nothing
// piles up over a long visit.
const tbRowSliders = new Set();
let tbRowSliderGlobalsBound = false;
// The one row that is auto-advancing now (its slider entry), or null.
let tbActiveRowSlider = null;
function forEachLiveRowSlider(fn) {
  tbRowSliders.forEach((slider) => {
    if (!slider.section.isConnected) {
      // Rows are built before they are inserted: only a row that has been
      // on the page and left it is gone for good.
      if (slider.wasConnected) {
        slider.stop();
        tbRowSliders.delete(slider);
      }
      return;
    }
    slider.wasConnected = true;
    fn(slider);
  });
}
function bindRowSliderGlobals() {
  if (tbRowSliderGlobalsBound) return;
  tbRowSliderGlobalsBound = true;
  const onMedia = () => forEachLiveRowSlider((slider) => slider.onChange());
  [ROW_SLIDER_PHONE_QUERY, "(prefers-reduced-motion: reduce)"].forEach((query) => {
    const mq = window.matchMedia ? window.matchMedia(query) : null;
    if (mq && mq.addEventListener) mq.addEventListener("change", onMedia);
  });
  document.addEventListener("visibilitychange", () =>
    forEachLiveRowSlider((slider) => slider.onVisibility()),
  );
}

function tbRowSlider(section, track, label = "products") {
  if (!section || !track || track.dataset.rowSlider === "true") return;
  track.dataset.rowSlider = "true";
  const phone = window.matchMedia ? window.matchMedia(ROW_SLIDER_PHONE_QUERY) : null;
  const reduce = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  // The edge buttons sit over the track: a plain wrapper gives them a box
  // (no size or position change for the track itself).
  const frame = document.createElement("div");
  frame.className = "row-slider";
  track.parentNode.insertBefore(frame, track);
  frame.appendChild(track);
  const makeEdge = (direction) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `row-slider-btn row-slider-btn--${direction}`;
    button.setAttribute("aria-controls", track.id);
    button.setAttribute(
      "aria-label",
      `${direction === "prev" ? "Previous" : "Next"} ${label}`,
    );
    button.appendChild(tbIcon("chevron"));
    button.addEventListener("click", () => {
      // Arm first (it stops any other row), then the next move waits
      // ROW_AUTO_ADVANCE_MS from when this one lands.
      arm({ wait: true });
      page(direction === "prev" ? -1 : 1, () => schedule());
    });
    frame.appendChild(button);
    return button;
  };
  const prevBtn = makeEdge("prev");
  const nextBtn = makeEdge("next");

  let armed = false;
  let visible = false;
  let timer = 0;
  let glideFrame = 0;
  let glideDone = null;
  let fadeTimer = 0;

  const maxScroll = () => track.scrollWidth - track.clientWidth;
  const atEnd = () => track.scrollLeft >= maxScroll() - 4;
  const reduced = () => Boolean(reduce && reduce.matches);
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // Where the row can rest: every card whose scroll-snap-align is "start"
  // (every other product card on phones, every review card), as scrollLeft
  // values, clamped to the scroll range.
  function snapPoints() {
    const max = maxScroll();
    const trackLeft = track.getBoundingClientRect().left;
    const pad = parseFloat(getComputedStyle(track).scrollPaddingLeft) || 0;
    const points = [];
    Array.from(track.children).forEach((child) => {
      if (getComputedStyle(child).scrollSnapAlign.split(" ").pop() !== "start") return;
      const left = track.scrollLeft + child.getBoundingClientRect().left - trackLeft - pad;
      const point = Math.max(0, Math.min(max, Math.round(left)));
      if (!points.some((p) => Math.abs(p - point) < 2)) points.push(point);
    });
    if (!points.length) points.push(0);
    return points.sort((a, b) => a - b);
  }

  function endGlide() {
    if (glideFrame) cancelAnimationFrame(glideFrame);
    glideFrame = 0;
    clearTimeout(fadeTimer);
    fadeTimer = 0;
    track.classList.remove("is-gliding", "is-fading");
    const done = glideDone;
    glideDone = null;
    return done;
  }
  // A finger, a mouse press or the wheel takes over mid-move.
  function cancelGlide() {
    endGlide();
  }

  // Draw the move: snap off, ease scrollLeft to target, set it exactly on
  // the last frame, snap back on the next one.
  function glideTo(target, onDone) {
    endGlide();
    const from = track.scrollLeft;
    const distance = target - from;
    if (reduced() || Math.abs(distance) < 1) {
      track.scrollLeft = target;
      if (onDone) onDone();
      return;
    }
    glideDone = onDone || null;
    track.classList.add("is-gliding");
    let start = 0;
    const step = (now) => {
      if (!start) start = now;
      const t = Math.min(1, (now - start) / ROW_SLIDE_DURATION_MS);
      track.scrollLeft = t < 1 ? from + distance * easeInOut(t) : target;
      if (t < 1) {
        glideFrame = requestAnimationFrame(step);
        return;
      }
      glideFrame = requestAnimationFrame(() => {
        glideFrame = 0;
        const done = endGlide();
        if (done) done();
      });
    };
    glideFrame = requestAnimationFrame(step);
  }

  // Back to the first pair: fade out, jump while invisible, fade in.
  function fadeToStart(onDone) {
    endGlide();
    if (reduced()) {
      track.scrollLeft = 0;
      if (onDone) onDone();
      return;
    }
    glideDone = onDone || null;
    track.classList.add("is-fading");
    fadeTimer = setTimeout(() => {
      track.classList.add("is-gliding");
      track.scrollLeft = 0;
      track.classList.remove("is-fading");
      fadeTimer = setTimeout(() => {
        fadeTimer = 0;
        const done = endGlide();
        if (done) done();
      }, ROW_LOOP_FADE_IN_MS);
    }, ROW_LOOP_FADE_OUT_MS);
  }

  // One page = the next (or previous) snap point from the nearest one.
  function page(step, onDone) {
    const points = snapPoints();
    const here = track.scrollLeft;
    let index = 0;
    points.forEach((p, i) => {
      if (Math.abs(p - here) < Math.abs(points[index] - here)) index = i;
    });
    const next = Math.max(0, Math.min(points.length - 1, index + step));
    glideTo(points[next], onDone);
  }
  function updateEdges() {
    const overflow = maxScroll() > 1;
    frame.classList.toggle("has-overflow", overflow);
    prevBtn.disabled = !overflow || track.scrollLeft <= 4;
    nextBtn.disabled = !overflow || atEnd();
  }
  function overlayOpen() {
    const body = document.body.classList;
    return (
      body.contains("tb-order-sheet-open") ||
      body.contains("tb-menu-open") ||
      body.contains("tb-search-open")
    );
  }
  // May this row run at all right now (phone, motion allowed, has pages)?
  function canRun() {
    return (
      section.isConnected &&
      document.visibilityState !== "hidden" &&
      !(reduce && reduce.matches) &&
      !(phone && !phone.matches) &&
      !overlayOpen() &&
      maxScroll() > 1
    );
  }
  function disarm() {
    armed = false;
    clearTimeout(timer);
    timer = 0;
    if (tbActiveRowSlider === sliderEntry) tbActiveRowSlider = null;
  }
  // wait: a move is under way; its landing schedules the next one.
  function arm({ wait = false } = {}) {
    if (!canRun()) {
      disarm();
      return;
    }
    if (tbActiveRowSlider && tbActiveRowSlider !== sliderEntry) {
      tbActiveRowSlider.disarm();
    }
    tbActiveRowSlider = sliderEntry;
    armed = true;
    if (wait) {
      clearTimeout(timer);
      timer = 0;
    } else {
      schedule();
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = armed ? setTimeout(tick, ROW_AUTO_ADVANCE_MS) : 0;
  }
  function tick() {
    timer = 0;
    if (!armed) return;
    // Off screen, an overlay open, no longer a phone: stop until the next
    // swipe or arrow tap.
    if (!canRun() || (observer && !visible)) {
      disarm();
      return;
    }
    // The next move is counted from when this one lands.
    if (atEnd()) fadeToStart(() => schedule());
    else page(1, () => schedule());
  }
  function stop() {
    disarm();
    endGlide();
    if (observer) observer.disconnect();
    if (resizeObserver) resizeObserver.disconnect();
  }

  // Touching or holding the row stops it; a sideways swipe starts it again
  // when the finger lifts. A tap (card, link, add button) stops it.
  let touchStartX = 0;
  let touchStartY = 0;
  let touchTracking = false;
  track.addEventListener(
    "touchstart",
    (event) => {
      cancelGlide();
      disarm();
      const touch = event.touches && event.touches[0];
      touchTracking = Boolean(touch) && event.touches.length === 1;
      if (touch) {
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
      }
    },
    { passive: true },
  );
  track.addEventListener(
    "touchend",
    (event) => {
      if (!touchTracking) return;
      touchTracking = false;
      const touch = event.changedTouches && event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchStartX;
      const dy = touch.clientY - touchStartY;
      if (Math.abs(dx) >= ROW_SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy)) arm();
    },
    { passive: true },
  );
  track.addEventListener(
    "touchcancel",
    () => {
      touchTracking = false;
    },
    { passive: true },
  );
  track.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType !== "touch") {
        cancelGlide();
        disarm();
      }
    },
    { passive: true },
  );
  track.addEventListener("click", disarm);
  track.addEventListener(
    "wheel",
    () => {
      cancelGlide();
      disarm();
    },
    { passive: true },
  );
  section.addEventListener("focusin", (event) => {
    const target = event.target;
    if (
      target &&
      target.closest &&
      target.closest(".row-slider-btn, .product-row-nav-btn")
    ) {
      return;
    }
    disarm();
  });

  let edgeFrame = 0;
  track.addEventListener(
    "scroll",
    () => {
      if (!edgeFrame) {
        edgeFrame = requestAnimationFrame(() => {
          edgeFrame = 0;
          updateEdges();
        });
      }
    },
    { passive: true },
  );
  track.addEventListener("scrollend", updateEdges, { passive: true });
  const resizeObserver =
    typeof ResizeObserver === "function" ? new ResizeObserver(updateEdges) : null;
  if (resizeObserver) resizeObserver.observe(track);

  // Leaving the screen (less than half the row showing) stops it.
  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            visible = entries.some((entry) => entry.isIntersecting);
            if (!visible) disarm();
          },
          { threshold: 0.5 },
        )
      : null;
  if (observer) observer.observe(track);
  const onChange = () => {
    updateEdges();
    if (armed && !canRun()) disarm();
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") disarm();
  };
  bindRowSliderGlobals();
  forEachLiveRowSlider(() => {}); // drop rows a re-render took away
  const sliderEntry = {
    section,
    onChange,
    onVisibility,
    stop,
    disarm,
    wasConnected: section.isConnected,
  };
  tbRowSliders.add(sliderEntry);
  // Built off-page and inserted in the same task: by the next frame it is in.
  requestAnimationFrame(() => {
    if (section.isConnected) sliderEntry.wasConnected = true;
  });
  track.__tbRowSlider = {
    page,
    snapPoints,
    isGliding: () => Boolean(glideFrame || fadeTimer),
    arm,
    disarm,
    isArmed: () => armed,
    updateEdges,
  };
  updateEdges();
}

function renderMenuItems(container, items) {
  const safeItems = normalizeMenuItems(items).filter(isMenuItemAvailable);
  const signature = buildItemsRenderSignature(safeItems);
  // The storefront catalogue filters and pages the list itself, so it keeps
  // its own signature check (a filtered view can legitimately hold no cards).
  const isStorefrontCatalogue =
    container?.dataset.catalogue === "true" && Boolean(window.TBStorefront);
  if (
    !isStorefrontCatalogue &&
    shouldSkipRenderForSignature(container, "menu", signature)
  ) {
    return;
  }
  renderedMenuItemLookup = new Map();
  safeItems.forEach((item) => {
    const itemId = normalizeItemId(item.id);
    if (itemId) {
      renderedMenuItemLookup.set(itemId, item);
    }
  });
  if (isStorefrontCatalogue) {
    window.TBStorefront.setItems(container, safeItems, signature);
    warmImagesFromItems(safeItems, 6);
    return;
  }
  renderProductCards(container, safeItems, "menu", { belowFold: true });
  warmImagesFromItems(safeItems, 14);
}

// Up to `limit` "Most loved" products from a list of available items: the
// visit's ranking (TBPopular), then products on sale, then the list's own
// (display) order. No duplicates. The home row and the cart page share it.
function pickMostLovedItems(items, limit = 8) {
  const list = toArray(items).filter(Boolean);
  const byId = new Map();
  list.forEach((item) => {
    const id = normalizeItemId(item.id);
    if (id && !byId.has(id)) byId.set(id, item);
  });
  const picked = [];
  const seen = new Set();
  const add = (item) => {
    if (!item || picked.length >= limit) return;
    const key = normalizeItemId(item.id) || item;
    if (seen.has(key)) return;
    seen.add(key);
    picked.push(item);
  };
  (window.TBPopular ? window.TBPopular.getIds() : []).forEach((id) =>
    add(byId.get(id)),
  );
  list
    .filter((item) => getComputedDiscount(item.original_price, item.price))
    .forEach(add);
  list.forEach(add);
  return picked;
}

// ================== MOST LOVED RANKING (home layout round) ==================
// public.get_popular_items() (supabase-popular-items.sql) ranks available
// products by order_now x3 + add_to_cart x1 over 30 days and returns ids and
// scores only. Fetched at most once per visit and kept in sessionStorage
// (toke_bakes_popular_v1). Until it exists, or when it fails, getIds() is
// empty and the "Most loved" row falls back to deals, then display order.
window.TBPopular = (function createPopular() {
  const CACHE_KEY = "toke_bakes_popular_v1";
  const ENDPOINT = "/rest/v1/rpc/get_popular_items";
  const LIMIT = 8;
  let ids = null; // null until known for this visit
  let pending = null;
  let failed = false; // no retry after a failure until the next full load
  const listeners = new Set();

  function readCache() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
      if (!parsed || !Array.isArray(parsed.ids)) return null;
      return parsed.ids.map(normalizeItemId).filter(Boolean).slice(0, LIMIT);
    } catch {
      return null;
    }
  }

  function getIds() {
    if (ids === null) ids = readCache();
    return ids || [];
  }

  function isSettled() {
    getIds();
    return ids !== null || failed;
  }

  async function fetchRanking() {
    const config = window.SUPABASE_CONFIG;
    if (!config?.URL || !config?.PUBLISHABLE_KEY) return null;
    const response = await fetch(`${config.URL}${ENDPOINT}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...supabaseHeaders(),
      },
      body: "{}",
    });
    if (!response.ok) return null; // e.g. the SQL hasn't run yet (404)
    const rows = await response.json();
    if (!Array.isArray(rows)) return null;
    return rows
      .map((row) => normalizeItemId(row?.item_id))
      .filter(Boolean)
      .slice(0, LIMIT);
  }

  function load() {
    if (isSettled()) return Promise.resolve(getIds());
    if (pending) return pending;
    pending = fetchRanking()
      .then((list) => {
        if (!list) {
          failed = true;
          return [];
        }
        ids = list;
        try {
          sessionStorage.setItem(
            CACHE_KEY,
            JSON.stringify({ ids: list, at: Date.now() }),
          );
        } catch {}
        listeners.forEach((fn) => {
          try {
            fn(list);
          } catch {}
        });
        return list;
      })
      .catch(() => {
        failed = true;
        return [];
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  }

  function onChange(fn) {
    if (typeof fn === "function") listeners.add(fn);
  }

  return { getIds, load, onChange, isSettled };
})();

// Home view on a fresh visit: ask for the ranking now, alongside the menu
// request, so "Most loved" can usually be drawn once in its final order
// (renderHome waits briefly for it, with the skeleton in its slot).
if (
  document.querySelector("[data-home-rows]") &&
  shopViewForUrl(window.location.href) === "home" &&
  !window.TBPopular.isSettled()
) {
  window.TBPopular.load();
}

// ================== SHOP VIEW (home layout round) ==================
// index.html is two views of the shop. "home": the hero, then the home rows.
// "list": a category (?category=), the deals (?view=specials), all products
// (?view=all) or a search (?q=), with a heading, a count and the full grid,
// no hero, so the header is the solid band. html[data-shop-view] drives the
// CSS; scripts/boot-theme.js (index.html's <head>) sets it before first paint
// with the same rule as shopViewForUrl (keep them in step).
function shopViewForUrl(href) {
  let params;
  try {
    params = new URL(href, window.location.href).searchParams;
  } catch {
    return "home";
  }
  const view = toSafeString(params.get("view")).trim().toLowerCase();
  const isList =
    toSafeString(params.get("q")).trim() !== "" ||
    toSafeString(params.get("category")).trim() !== "" ||
    view === "specials" ||
    view === "all";
  return isList ? "list" : "home";
}

// Returns true when the view changed. Pages without the shop sections drop
// the attribute and keep their own header state.
function setShopViewAttributes(view) {
  const root = document.documentElement;
  if (!document.querySelector("[data-home-rows]")) {
    root.removeAttribute("data-shop-view");
    return false;
  }
  const next = view === "list" ? "list" : "home";
  const previous = root.getAttribute("data-shop-view");
  root.setAttribute("data-shop-view", next);
  root.setAttribute("data-page-header", next === "list" ? "band" : "hero");
  if (previous !== next) {
    window.TBHomeHeader?.refresh();
    return true;
  }
  return false;
}

// SPA navigation into index.html: set the view in the same step as the swap
// (spa-manager dispatches spa:swapped right after replacing #main-content),
// so a category page never flashes the hero header.
window.addEventListener("spa:swapped", (event) => {
  setShopViewAttributes(
    shopViewForUrl(event.detail?.url || window.location.href),
  );
  // The swap restored the static pre-footer and footer icons.
  if (lastSiteSettingsSurfaces !== undefined) {
    renderPrefooter(lastSiteSettingsSurfaces);
    renderFooterSocials(lastSiteSettingsSurfaces);
  }
});

// Scroll the page (it scrolls inside <body>) instantly to y.
function setPageScrollInstant(y) {
  if (typeof SPAManager !== "undefined" && SPAManager.restorePageScroll) {
    SPAManager.restorePageScroll(y);
    return;
  }
  [document.documentElement, document.body].forEach((el) => {
    if (el) el.scrollTop = y;
  });
}

function getPageScrollTop() {
  return Math.max(
    document.body ? document.body.scrollTop : 0,
    document.documentElement.scrollTop || 0,
    window.scrollY || 0,
  );
}

// Back returns to where you were: the scroll position is kept in the
// history entry being left (history.state.tbScroll).
function rememberPageScroll() {
  try {
    const state =
      window.history.state && typeof window.history.state === "object"
        ? window.history.state
        : {};
    window.history.replaceState({ ...state, tbScroll: getPageScrollTop() }, "");
  } catch {}
}

// ================== STOREFRONT CATALOGUE ==================
// Category chips, search box and "Show more" for the catalogue grid on
// index.html (#menu-container[data-catalogue]). Everything filters the menu
// list already in memory: no request per keystroke.
// Event handlers are delegated from document and bound once, so they survive
// SPA navigation, which replaces #main-content.
window.TBStorefront = (function createStorefront() {
  const PAGE_SIZE = 24;
  const URL_DEBOUNCE_MS = 300;
  const ALL = "all";
  // The Deals view keeps the old URL value (?view=specials), so specials.html,
  // the hero button and links shared before Phase 8b still land on it.
  const VIEW_SPECIALS = "specials";
  // All products (?view=all): the full grid, from "Browse all products".
  const VIEW_ALL = "all";
  // Home rows show up to this many cards each.
  const HOME_ROW_LIMIT = 8;
  // "Most loved" is drawn once (no jump from the fallback order to the
  // ranking): until the visit's ranking settles, or this many ms pass,
  // the skeleton row keeps its slot and the other rows draw below it.
  const MOST_LOVED_WAIT_MS = 1500;
  let mostLovedWaitOver = false;
  let mostLovedWaitTimer = null;
  // Search rules (REFACTOR_PLAN "Search: matching"): every token must match;
  // word-prefix at any length, mid-word substring only from 4 characters.
  const SUBSTRING_MIN_LENGTH = 4;
  const SNIPPET_BEFORE = 40;
  const SNIPPET_AFTER = 60;
  const FALLBACK_LIMIT = 4;
  // search_no_results: logged once the query has settled, not per keystroke.
  const NO_RESULTS_SETTLE_MS = 1200;
  const NO_RESULTS_QUERY_MAX = 100;
  const COMBINING_MARKS = /[̀-ͯ]/g;

  const state = {
    container: null,
    signature: "",
    entries: [], // { item, order, title, categoryKey, categoryKeys, categoryTerms, tags, description }
    categories: [], // { key, label, count, id?, description? }, with products
    category: ALL,
    query: "",
    visibleCount: PAGE_SIZE,
    viewContainer: null, // grid whose page view was set up (URL, menu_view)
    scrolledForQuery: false,
    cards: new Map(), // card key -> card element, for the current data
    loggedNoResults: new Set(), // queries already logged in this page view
    // "Deals" view (?view=specials): the discounted menu items (Phase 8b).
    view: "", // "" (home or a category), VIEW_SPECIALS or VIEW_ALL
    revealPending: false, // fresh ?view=specials view: show the grid once
  };
  let urlTimer = null;
  let noResultsTimer = null;
  // index.html's own <title>, for the home view; list views use their
  // heading ("Cakes | Toke Bakes").
  let homeTitle = "";
  let noResultsPath = "";

  // Lowercase and strip accents, so "creme" finds "Crème".
  function fold(value) {
    let text = toSafeString(value).toLowerCase();
    try {
      text = text.normalize("NFD").replace(COMBINING_MARKS, "");
    } catch {}
    return text.replace(/\s+/g, " ").trim();
  }

  // Same folding, one character at a time, remembering where each folded
  // character came from. Used for descriptions, so a snippet can be cut from
  // the original text (accents intact) around a match found in folded text.
  function foldWithMap(value) {
    const source = toSafeString(value);
    let text = "";
    const map = [];
    let pendingSpace = false;
    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i];
      if (/\s/.test(ch)) {
        pendingSpace = text.length > 0;
        continue;
      }
      let piece = ch.toLowerCase();
      try {
        piece = piece.normalize("NFD").replace(COMBINING_MARKS, "");
      } catch {}
      if (!piece) continue;
      if (pendingSpace) {
        text += " ";
        map.push(i - 1);
        pendingSpace = false;
      }
      for (let k = 0; k < piece.length; k += 1) {
        text += piece[k];
        map.push(i);
      }
    }
    return { source, text, map };
  }

  function labelForCategory(raw) {
    return formatCategoryLabel(raw);
  }

  // A product's categories (TBCategories, via normalizeMenuItem): keys
  // (main first) for pages and rows, folded names + keys for search.
  // Legacy mode: the folded category text, as before.
  function entryCategoryKeys(item) {
    if (Array.isArray(item.category_keys)) return item.category_keys;
    const key = fold(item.category);
    return key ? [key] : [];
  }

  function buildEntries(items) {
    return items.map((item, order) => {
      const categoryKeys = entryCategoryKeys(item);
      const terms = new Set(categoryKeys);
      toArray(item.category_names).forEach((name) => {
        const folded = fold(name);
        if (folded) terms.add(folded);
      });
      return {
      item,
      order,
      title: fold(item.title),
      categoryKey: categoryKeys[0] || "",
      categoryKeys,
      categoryTerms: Array.from(terms),
      tags: Array.isArray(item.tags)
        ? item.tags.map(fold).filter(Boolean)
        : [],
      description: foldWithMap(item.description),
      };
    });
  }

  // Chip list comes from the data: the owner adds categories in the admin panel.
  // Categories table: its order, only categories with products here.
  function buildCategories(entries) {
    if (window.TBCategories.mode() === "table") {
      const counts = new Map();
      entries.forEach(({ categoryKeys }) => {
        categoryKeys.forEach((key) => counts.set(key, (counts.get(key) || 0) + 1));
      });
      return window.TBCategories
        .list()
        .filter((category) => counts.get(category.key))
        .map((category) => ({
          key: category.key,
          label: category.name,
          count: counts.get(category.key),
          id: category.id,
          description: category.description,
        }));
    }
    const byKey = new Map();
    entries.forEach(({ item, categoryKey }) => {
      if (!categoryKey) return;
      const existing = byKey.get(categoryKey);
      if (existing) {
        existing.count += 1;
      } else {
        byKey.set(categoryKey, {
          key: categoryKey,
          label: labelForCategory(item.category),
          count: 1,
        });
      }
    });
    // Biggest categories first; equal counts alphabetically.
    return Array.from(byKey.values()).sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label),
    );
  }

  // ---------- Matching and ranking ----------
  // A word starts at the start of a field or after anything that is not a
  // letter or digit. No \p{L}: older browsers cannot parse it.
  function isWordChar(ch) {
    if (!ch) return false;
    if ((ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9")) return true;
    return ch > "\u007f" && ch.toLowerCase() !== ch.toUpperCase();
  }

  // "prefix" if the token starts a word in the folded field, else
  // "substring" (4+ characters only), else null.
  function matchField(text, token) {
    if (!text) return null;
    let firstIndex = -1;
    let index = text.indexOf(token);
    while (index !== -1) {
      if (index === 0 || !isWordChar(text[index - 1])) {
        return { kind: "prefix", index };
      }
      if (firstIndex === -1) firstIndex = index;
      index = text.indexOf(token, index + 1);
    }
    if (firstIndex !== -1 && token.length >= SUBSTRING_MIN_LENGTH) {
      return { kind: "substring", index: firstIndex };
    }
    return null;
  }

  // Each token scores its best field: 1 title word-prefix, 2 title
  // substring, 3 tag or category, 4 description. Lower total ranks higher.
  // A token found only in the description earns the card a snippet.
  function matchEntry(entry, tokens) {
    let score = 0;
    let hit = null;
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      const inTitle = matchField(entry.title, token);
      if (inTitle) {
        score += inTitle.kind === "prefix" ? 1 : 2;
        continue;
      }
      if (
        entry.categoryTerms.some((term) => matchField(term, token)) ||
        entry.tags.some((tag) => matchField(tag, token))
      ) {
        score += 3;
        continue;
      }
      const inDescription = matchField(entry.description.text, token);
      if (!inDescription) return null; // every token must match
      score += 4;
      if (!hit) hit = { index: inDescription.index, length: token.length };
    }
    return { score, hit };
  }

  function getQueryTokens() {
    return fold(state.query).split(" ").filter(Boolean);
  }

  function isDealsView() {
    return state.view === VIEW_SPECIALS;
  }

  // A deal is a menu item with original_price above price: the same test
  // that draws the card's discount chip, so the filter and the chip agree.
  function isDealEntry(entry) {
    return Boolean(
      getComputedDiscount(entry.item.original_price, entry.item.price),
    );
  }

  function hasDeals() {
    return state.entries.some(isDealEntry);
  }

  // Entries the grid draws from: discounted items in the Deals view, else
  // the menu in the chosen category.
  function getPool() {
    if (isDealsView()) return state.entries.filter(isDealEntry);
    return state.entries.filter(
      (entry) =>
        state.category === ALL || entry.categoryKeys.includes(state.category),
    );
  }

  // Any category, products or not: the table's (with its name and
  // description), or in legacy mode the shop's. null = unknown.
  function lookupCategory(key) {
    if (!key || key === ALL) return null;
    if (window.TBCategories.mode() === "table") {
      const category = window.TBCategories.findByKey(key);
      return category
        ? {
            key: category.key,
            label: category.name,
            id: category.id,
            description: category.description,
          }
        : null;
    }
    return state.categories.find((category) => category.key === key) || null;
  }

  // The category to show for a URL / link value. Legacy mode: an unknown
  // one falls back to all products, as before. Categories table: kept, so
  // an unknown slug shows "category not found".
  function resolveCategoryKey(key) {
    if (!key || key === ALL) return ALL;
    if (window.TBCategories.mode() === "table") return key;
    return state.categories.some((category) => category.key === key) ? key : ALL;
  }

  function isUnknownCategory() {
    return (
      window.TBCategories.mode() === "table" &&
      state.category !== ALL &&
      !isDealsView() &&
      !lookupCategory(state.category)
    );
  }

  // Rows for the grid: { item, entry, hit }. Ties keep the owner's order.
  function getFiltered() {
    const tokens = getQueryTokens();
    const inCategory = getPool();
    if (tokens.length === 0) {
      return inCategory.map((entry) => ({ item: entry.item, entry, hit: null }));
    }
    const rows = [];
    inCategory.forEach((entry) => {
      const match = matchEntry(entry, tokens);
      if (match) {
        rows.push({ item: entry.item, entry, hit: match.hit, score: match.score });
      }
    });
    rows.sort((a, b) => a.score - b.score || a.entry.order - b.entry.order);
    return rows;
  }

  // ---------- Snippets (description matches only) ----------
  function buildSnippet(entry, hit) {
    const { source, map } = entry.description;
    const start = map[hit.index];
    let end = map[hit.index + hit.length - 1] + 1;
    // Keep accents that were separate combining marks with the hit.
    while (end < source.length && /[̀-ͯ]/.test(source[end])) end += 1;

    let from = Math.max(0, start - SNIPPET_BEFORE);
    if (from > 0) {
      const space = source.indexOf(" ", from);
      if (space !== -1 && space < start) from = space + 1;
    }
    let to = Math.min(source.length, end + SNIPPET_AFTER);
    if (to < source.length) {
      const space = source.lastIndexOf(" ", to);
      if (space > end) to = space;
    }

    const snippet = document.createElement("p");
    snippet.className = "product-card-snippet";
    snippet.dataset.snippetKey = `${hit.index}:${hit.length}`;
    const mark = document.createElement("mark");
    mark.textContent = source.slice(start, end);
    snippet.append(
      document.createTextNode(
        `${from > 0 ? "…" : ""}${source.slice(from, start)}`,
      ),
      mark,
      document.createTextNode(
        `${source.slice(end, to)}${to < source.length ? "…" : ""}`,
      ),
    );
    return snippet;
  }

  // Cards are reused across renders, so the snippet is set or removed on
  // every render to match the current query.
  function applySnippet(card, row) {
    const existing = card.querySelector(".product-card-snippet");
    if (!row.hit || !row.entry) {
      existing?.remove();
      return;
    }
    const key = `${row.hit.index}:${row.hit.length}`;
    if (existing && existing.dataset.snippetKey === key) return;
    const snippet = buildSnippet(row.entry, row.hit);
    if (existing) {
      existing.replaceWith(snippet);
      return;
    }
    const title = card.querySelector(".product-card-title");
    if (title) title.after(snippet);
  }

  function getSection() {
    return state.container?.closest(".storefront-catalogue") || null;
  }

  function renderChips() {
    const section = getSection();
    const chipBox = section?.querySelector("[data-storefront-chips]");
    if (!chipBox) return;
    // One category (or none) cannot filter anything; the Deals chip still
    // needs an "All" to go back to.
    const showCategories = state.categories.length >= 2;
    if (!showCategories && !hasDeals()) {
      chipBox.replaceChildren();
      chipBox.hidden = true;
      return;
    }
    const makeChip = (key, label) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "storefront-chip";
      chip.dataset.storefrontCategory = key;
      chip.textContent = label;
      return chip;
    };
    const fragment = document.createDocumentFragment();
    fragment.appendChild(makeChip(ALL, "All"));
    if (hasDeals()) {
      const deals = document.createElement("button");
      deals.type = "button";
      deals.className = "storefront-chip storefront-chip--specials";
      deals.dataset.storefrontView = VIEW_SPECIALS;
      deals.textContent = "Deals";
      fragment.appendChild(deals);
    }
    if (showCategories) {
      state.categories.forEach(({ key, label }) => {
        fragment.appendChild(makeChip(key, label));
      });
    }
    chipBox.replaceChildren(fragment);
    chipBox.hidden = false;
    syncChipPressedState();
  }

  // On phones the chip row scrolls sideways (style.css). data-overflow says
  // which edges hide more chips ("start", "end", both, or none), and
  // style.css fades those edges so a cut-off chip reads as "scrolls", not
  // "broken". Desktop wraps, so there is no overflow and no fade.
  function syncChipEdges(chipBox) {
    if (!chipBox || chipBox.hidden) return;
    const max = chipBox.scrollWidth - chipBox.clientWidth;
    const pos = chipBox.scrollLeft;
    const edges = [];
    if (max > 1) {
      if (pos > 1) edges.push("start");
      if (pos < max - 1) edges.push("end");
    }
    const value = edges.join(" ");
    if (value) {
      if (chipBox.getAttribute("data-overflow") !== value) {
        chipBox.setAttribute("data-overflow", value);
      }
    } else if (chipBox.hasAttribute("data-overflow")) {
      chipBox.removeAttribute("data-overflow");
    }
  }

  function syncAllChipEdges() {
    document
      .querySelectorAll("[data-storefront-chips]")
      .forEach((box) => syncChipEdges(box));
  }

  // Element scroll events don't bubble: passive capture on document.
  document.addEventListener(
    "scroll",
    (event) => {
      const t = event.target;
      if (t && t.matches && t.matches("[data-storefront-chips]")) {
        syncChipEdges(t);
      }
    },
    { passive: true, capture: true },
  );
  window.addEventListener("resize", syncAllChipEdges, { passive: true });
  // Web fonts change chip widths after the first render.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncAllChipEdges).catch(() => {});
  }

  function syncChipPressedState() {
    const section = getSection();
    if (!section) return;
    section
      .querySelectorAll("[data-storefront-chips] [data-storefront-category]")
      .forEach((chip) => {
        chip.setAttribute(
          "aria-pressed",
          String(
            !isDealsView() &&
              chip.dataset.storefrontCategory === state.category,
          ),
        );
      });
    section
      .querySelectorAll("[data-storefront-chips] [data-storefront-view]")
      .forEach((chip) => {
        chip.setAttribute(
          "aria-pressed",
          String(chip.dataset.storefrontView === state.view),
        );
      });
    // The pressed chip is bold, so the row's width can change.
    syncChipEdges(section.querySelector("[data-storefront-chips]"));
    // The section heading follows the view.
    const heading = section.querySelector("#catalogue-heading");
    if (heading) {
      // Replaces index.html's placeholder bar too (presetCatalogueHeading).
      heading.textContent = getListHeading();
      heading.removeAttribute("aria-busy");
      document.documentElement.removeAttribute("data-heading-pending");
      syncCategoryDescription(heading);
    }
  }

  // The menu could not be loaded: a placeholder bar left by index.html's
  // inline script gives way to a plain heading.
  function settlePendingHeading() {
    const heading = document.getElementById("catalogue-heading");
    if (!heading || heading.getAttribute("aria-busy") !== "true") return;
    let label = "";
    try {
      label = formatCategoryLabel(
        new URLSearchParams(window.location.search).get("category"),
      );
    } catch {}
    heading.textContent = label || "All products";
    heading.removeAttribute("aria-busy");
  }

  // A category page shows its description (admin Categories tab) under
  // the heading.
  function syncCategoryDescription(heading) {
    const category =
      getShopView() === "list" && !isDealsView() && !state.query.trim()
        ? lookupCategory(state.category)
        : null;
    const text = category ? toSafeString(category.description) : "";
    let note = heading.parentNode?.querySelector("[data-category-description]");
    if (!text) {
      if (note) note.hidden = true;
      return;
    }
    if (!note) {
      note = document.createElement("p");
      note.className = "storefront-category-description";
      note.setAttribute("data-category-description", "");
      heading.insertAdjacentElement("afterend", note);
    }
    note.textContent = text;
    note.hidden = false;
  }

  // ---------- Views: home rows or the list ----------
  function getShopView() {
    return state.query.trim() || state.category !== ALL || state.view
      ? "list"
      : "home";
  }

  function getListHeading() {
    if (isDealsView()) return "Deals";
    if (state.category !== ALL) {
      const category = lookupCategory(state.category);
      if (category) return category.label;
      if (isUnknownCategory()) return "Category not found";
    }
    // The results page (?q=): "Results for 'brownie'".
    if (state.query.trim()) return `Results for '${state.query.trim()}'`;
    return "All products";
  }

  function getHomeRoot() {
    return document.querySelector("[data-home-rows]");
  }

  // Up to 8: the visit's ranking (get_popular_items), then products on sale,
  // then the owner's display order. No duplicates, available products only
  // (the entries are the available menu).
  function getMostLovedEntries(limit = HOME_ROW_LIMIT) {
    const entryByItem = new Map(state.entries.map((entry) => [entry.item, entry]));
    return pickMostLovedItems(
      state.entries.map((entry) => entry.item),
      limit,
    ).map((item) => entryByItem.get(item));
  }

  // Home: "Most loved", one row per category (biggest first, as the header
  // links), then Deals when anything is on sale, then "Browse all products".
  // Rows are keyed and reused, so a content-sync refresh doesn't rebuild
  // what hasn't changed (fillProductRow skips identical rows).
  function renderHome() {
    const root = getHomeRoot();
    const list = root?.querySelector("[data-home-rows-list]");
    if (!root || !list) return;
    const waitForRanking =
      !mostLovedWaitOver &&
      (!window.TBPopular.isSettled() || !window.TBHomeLayout.isSettled());
    if (waitForRanking) startMostLovedWait();
    else root.querySelector("[data-home-skeleton]")?.remove();
    root.removeAttribute("data-home-state");
    const specs = [];
    // Default specs (no saved layout = exactly this): "Most loved", the
    // categories biggest first, then Deals. entriesFor(limit) picks the
    // products; the saved layout only reorders, hides, renames and sizes.
    const defaults = [];
    if (!waitForRanking) {
      defaults.push({
        key: "most-loved",
        title: "Most loved",
        entriesFor: (limit) => getMostLovedEntries(limit),
      });
    }
    // Categories table: rows keyed by id (renames and new link names keep
    // the saved layout); legacy: by folded name, as before.
    state.categories.forEach(({ key, label, id }) => {
      defaults.push({
        key: id ? `category:${id}` : `category:${key}`,
        title: label,
        entriesFor: (limit) =>
          state.entries
            .filter((entry) => entry.categoryKeys.includes(key))
            .slice(0, limit),
        seeAll: { href: `index.html?category=${encodeURIComponent(key)}`, label },
      });
    });
    if (hasDeals()) {
      defaults.push({
        key: "deals",
        title: "Deals",
        entriesFor: (limit) =>
          state.entries.filter(isDealEntry).slice(0, limit),
        seeAll: { href: "index.html?view=specials", label: "deals" },
      });
    }
    applyHomeLayout(defaults, window.TBHomeLayout.get()).forEach(
      ({ spec, title, limit }) => {
        specs.push({
          key: spec.key,
          title,
          entries: spec.entriesFor(limit),
          seeAll: spec.seeAll,
        });
      },
    );
    const existing = new Map();
    Array.from(list.children).forEach((node) => {
      if (node.dataset.homeRow) existing.set(node.dataset.homeRow, node);
    });
    const wanted = [];
    specs.forEach((spec) => {
      if (spec.entries.length === 0) return;
      let section = existing.get(spec.key);
      const title = section?.querySelector(".product-row-title")?.textContent;
      if (section && title !== spec.title) {
        section.remove();
        existing.delete(spec.key);
        section = null;
      }
      if (!section) {
        section = createProductRow({
          title: spec.title,
          className: "home-row",
          seeAll: spec.seeAll,
        });
        section.dataset.homeRow = spec.key;
      }
      fillProductRow(
        section,
        spec.entries.map((entry) => entry.item),
        "menu",
      );
      wanted.push(section);
    });
    const wantedSet = new Set(wanted);
    existing.forEach((node) => {
      if (!wantedSet.has(node)) node.remove();
    });
    // The skeleton row (index.html) is the list's first child until the
    // ranking wait is over: rows drawn meanwhile go after it.
    let cursor = list.firstElementChild;
    if (cursor && cursor.hasAttribute("data-home-skeleton")) {
      cursor = cursor.nextElementSibling;
    }
    wanted.forEach((node) => {
      if (node === cursor) {
        cursor = cursor.nextElementSibling;
        return;
      }
      list.insertBefore(node, cursor);
    });
    wanted.forEach((node) => enhanceProductRow(node));
    syncQuickAddButtons(list);
    const browse = root.querySelector("[data-home-browse]");
    if (browse) browse.hidden = state.entries.length === 0;
  }

  // Saved layout over the default specs: saved order first, then anything
  // not in it (a new category) at the end, shown, with defaults. Hidden
  // sections drop out. Keys the shop doesn't have (an emptied category,
  // no deals right now) are skipped. layout null = defaults unchanged.
  function applyHomeLayout(defaults, layout) {
    const toRow = (spec, saved) => ({
      spec,
      title: (saved && saved.title) || spec.title,
      limit: saved ? saved.limit : HOME_ROW_LIMIT,
    });
    if (!layout || !Array.isArray(layout.sections)) {
      return defaults.map((spec) => toRow(spec, null));
    }
    const byKey = new Map(defaults.map((spec) => [spec.key, spec]));
    const rows = [];
    const placed = new Set();
    layout.sections.forEach((saved) => {
      let key = saved.key;
      // A layout saved before the categories table: "category:<slug>".
      if (!byKey.has(key) && key.startsWith("category:")) {
        const category = window.TBCategories.findByKey(key.slice(9));
        if (category) key = `category:${category.id}`;
      }
      const spec = byKey.get(key);
      if (!spec || placed.has(key)) return;
      placed.add(key);
      if (saved.visible) rows.push(toRow(spec, saved));
    });
    defaults.forEach((spec) => {
      if (!placed.has(spec.key)) rows.push(toRow(spec, null));
    });
    return rows;
  }

  // A saved layout arrived or changed (content sync): redraw the rows.
  window.addEventListener("tb:home-layout", () => {
    if (hasData() && getShopView() === "home") renderHome();
  });

  // Ends the wait when the ranking settles (found, or failed: then the
  // fallback order) or after MOST_LOVED_WAIT_MS, and draws "Most loved".
  function startMostLovedWait() {
    if (mostLovedWaitOver || mostLovedWaitTimer) return;
    const finish = () => {
      if (mostLovedWaitOver) return;
      mostLovedWaitOver = true;
      clearTimeout(mostLovedWaitTimer);
      if (hasData() && getShopView() === "home") renderHome();
    };
    mostLovedWaitTimer = setTimeout(finish, MOST_LOVED_WAIT_MS);
    // The first draw also waits for the saved layout, so rows aren't drawn
    // in the default order and then moved.
    Promise.allSettled([
      window.TBPopular.load(),
      window.TBHomeLayout.whenSettled(),
    ]).then(finish, finish);
  }

  // The ranking arrived after the results page drew its "Most loved" row.
  // The home row is not redrawn here: it waited for the ranking, and if the
  // ranking came after the wait, the row keeps its order for this view
  // (the next render, e.g. coming back home, uses the cached ranking).
  window.TBPopular.onChange(() => {
    if (!hasData()) return;
    if (getShopView() !== "home" && state.query.trim()) render();
  });

  // ---------- Category not found (categories table only) ----------
  // ?category=<slug> that no category has (renamed link, deleted, typo):
  // a message and links to the menu's categories (all of them when the
  // menu has none), then "Browse all products".
  function buildCategoryNotFound() {
    const box = document.createElement("div");
    box.className = "empty-state storefront-empty storefront-not-found";
    const message = document.createElement("p");
    message.className = "storefront-empty-message";
    message.textContent = "We couldn't find that category.";
    const hint = document.createElement("p");
    hint.className = "storefront-empty-hint";
    hint.textContent = "It may have moved or been renamed. Try one of these:";
    box.append(tbIcon("search"), message, hint);
    const links = document.createElement("div");
    links.className = "storefront-chips storefront-browse";
    const menuLinks = window.TBHeaderNav?.categoryLinks?.() || [];
    const targets = menuLinks.length
      ? menuLinks
      : state.categories.map(({ key, label }) => ({
          label,
          href: `index.html?category=${encodeURIComponent(key)}`,
        }));
    targets.forEach(({ label, href }) => {
      const a = document.createElement("a");
      a.className = "storefront-chip";
      a.href = href;
      a.textContent = label;
      links.appendChild(a);
    });
    const all = document.createElement("a");
    all.className = "storefront-chip";
    all.href = "index.html?view=all";
    all.textContent = "Browse all products";
    links.appendChild(all);
    box.appendChild(links);
    return box;
  }

  // ---------- No results ----------
  // Message, then categories to browse, then a few products to fall back on,
  // then a WhatsApp link: a failed search at a bakery is often a custom order.
  function buildNoResults(query) {
    const box = document.createElement("div");
    box.className = "empty-state storefront-empty";
    const icon = tbIcon("search");
    const message = document.createElement("p");
    message.className = "storefront-empty-message";
    if (isDealsView()) {
      message.textContent = query
        ? `No deals match '${query}'.`
        : "No deals right now.";
    } else {
      message.textContent = query
        ? `No products match '${query}'.`
        : "No products in this category right now.";
    }
    box.append(icon, message);

    const canBrowseDeals = hasDeals() && !isDealsView();
    if (state.categories.length >= 2 || canBrowseDeals || isDealsView()) {
      // These chips start a fresh browse: they clear the search and pick the
      // category (keeping the query would usually give no results again).
      const label = document.createElement("p");
      label.className = "storefront-empty-label";
      label.textContent = "Browse a category";
      const chips = document.createElement("div");
      chips.className = "storefront-chips storefront-browse";
      chips.setAttribute("role", "group");
      chips.setAttribute("aria-label", "Browse a category");
      const makeChip = (key, text) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "storefront-chip";
        chip.dataset.storefrontBrowse = key;
        chip.textContent = text;
        return chip;
      };
      chips.appendChild(makeChip(ALL, "All products"));
      if (canBrowseDeals) {
        const deals = document.createElement("button");
        deals.type = "button";
        deals.className = "storefront-chip storefront-chip--specials";
        deals.dataset.storefrontBrowseView = VIEW_SPECIALS;
        deals.textContent = "Deals";
        chips.appendChild(deals);
      }
      if (state.categories.length >= 2) {
        state.categories.forEach(({ key, label: text }) => {
          chips.appendChild(makeChip(key, text));
        });
      }
      box.append(label, chips);
    } else {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "btn btn-secondary storefront-clear";
      clear.dataset.storefrontClear = "true";
      clear.textContent = "Show all products";
      box.appendChild(clear);
    }

    const suggestions = document.createElement("p");
    suggestions.className = "storefront-empty-label";
    suggestions.textContent = "You might like";
    box.appendChild(suggestions);
    return box;
  }

  // Results page with nothing found (search redesign): the message only; the
  // "Most loved" row follows it (getSearchEmptyRow).
  function buildSearchEmpty(query) {
    const box = document.createElement("div");
    box.className = "empty-state storefront-empty storefront-empty--search";
    const message = document.createElement("p");
    message.className = "storefront-empty-message";
    message.textContent = `No products match '${query}'.`;
    const hint = document.createElement("p");
    hint.className = "storefront-empty-hint";
    hint.textContent = "Try another word, or pick something loved by others.";
    box.append(tbIcon("search"), message, hint);
    return box;
  }

  // One "Most loved" row per grid, reused across renders so its cards don't
  // flicker when the results page redraws (content sync, Back).
  let searchEmptyRow = null;
  function getSearchEmptyRow() {
    if (!searchEmptyRow || searchEmptyRow.__tbGrid !== state.container) {
      searchEmptyRow = createProductRow({
        title: "Most loved",
        className: "search-empty-row",
      });
      searchEmptyRow.__tbGrid = state.container;
    }
    if (!window.TBPopular.isSettled()) window.TBPopular.load();
    fillProductRow(
      searchEmptyRow,
      getMostLovedEntries().map((entry) => entry.item),
      "menu",
    );
    return searchEmptyRow;
  }

  function buildCustomOrderPrompt(query) {
    const box = document.createElement("div");
    box.className = "storefront-custom-order";
    const text = document.createElement("p");
    text.textContent = "Can't find what you're looking for? We bake to order.";
    const link = document.createElement("a");
    link.className = "btn btn-secondary storefront-custom-order-link";
    const message = `Hi Toke Bakes, I'm looking for "${query}". Can you make it?`;
    link.href = `https://wa.me/${BUSINESS_PHONE_WAME}?text=${encodeURIComponent(
      message,
    )}`;
    const icon = tbIcon("whatsapp");
    const label = document.createElement("span");
    label.textContent = "Ask about a custom order";
    link.append(icon, label);
    box.append(text, link);
    return box;
  }

  // Featured items first, then the owner's order; from the active category
  // if there is one. In the Deals view: other deals.
  function getFallbackRows() {
    const pool = getPool();
    const byId = new Map();
    pool.forEach((entry) => {
      const id = normalizeItemId(entry.item.id);
      if (id) byId.set(id, entry);
    });
    const picked = [];
    const add = (entry) => {
      if (!entry || picked.length >= FALLBACK_LIMIT) return;
      if (picked.includes(entry)) return;
      picked.push(entry);
    };
    if (!isDealsView()) {
      readFeaturedMenuIds().forEach((id) => add(byId.get(id)));
    }
    pool.forEach(add);
    return picked.map((entry) => ({ item: entry.item, entry, hit: null }));
  }

  // ---------- Count, active filters, "Show more" ----------
  function updateFooter(filteredCount) {
    const section = getSection();
    if (!section) return;
    const more = section.querySelector("[data-storefront-more]");
    if (more) {
      const remaining = filteredCount - state.visibleCount;
      more.hidden = remaining <= 0;
      more.textContent =
        remaining > 0 ? `Show more (${remaining} more)` : "Show more";
    }
    const status = section.querySelector("[data-storefront-status]");
    if (status) {
      // A search says its query in the heading; the count is products.
      if (isDealsView() && !state.query.trim()) {
        const noun = filteredCount === 1 ? "deal" : "deals";
        status.textContent = `${filteredCount} ${noun}`;
      } else {
        const noun = filteredCount === 1 ? "product" : "products";
        status.textContent = `${filteredCount} ${noun}`;
      }
    }
  }

  // Removable pills for the query and the category. Search and category
  // combine, so each can be dropped on its own.
  function renderActiveFilters() {
    const box = getSection()?.querySelector("[data-storefront-active]");
    if (!box) return;
    const query = state.query.trim();
    const category =
      state.category === ALL || isDealsView()
        ? null
        : lookupCategory(state.category);
    const deals = isDealsView();
    // Category and deals pages are picked from the header links, and a plain
    // search names its query in the heading, so pills only appear for a
    // search inside a category or Deals (old ?q=&category= links), to widen
    // it.
    if (!query || (!category && !deals)) {
      box.replaceChildren();
      box.hidden = true;
      return;
    }
    const makePill = (kind, text, ariaLabel) => {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "storefront-active-pill";
      pill.dataset.storefrontRemove = kind;
      pill.setAttribute("aria-label", ariaLabel);
      const label = document.createElement("span");
      label.textContent = text;
      const cross = document.createElement("span");
      cross.className = "storefront-active-x";
      cross.setAttribute("aria-hidden", "true");
      cross.appendChild(tbIcon("xmark"));
      pill.append(label, cross);
      return pill;
    };
    const pills = [];
    if (query) {
      pills.push(makePill("query", `'${query}'`, `Remove search '${query}'`));
    }
    if (category) {
      pills.push(
        makePill("category", category.label, `Remove category ${category.label}`),
      );
    }
    if (deals) {
      pills.push(makePill("view", "Deals", "Remove Deals filter"));
    }
    if (query && (category || deals)) {
      const clearAll = document.createElement("button");
      clearAll.type = "button";
      clearAll.className = "storefront-active-clear";
      clearAll.dataset.storefrontClear = "true";
      clearAll.textContent = "Clear all";
      pills.push(clearAll);
    }
    box.replaceChildren(...pills);
    box.hidden = false;
  }

  // ---------- Keyed grid update ----------
  // Filtering must not churn the grid: a card that stays in the results keeps
  // its element (no re-creation, no replayed entry animation). Cards that
  // dropped out are removed, and only genuinely new ones are built. Built
  // cards are cached by product id until the data itself changes.
  function cardKeyFor(item, seen) {
    const base =
      normalizeItemId(item?.id) || `title:${toSafeString(item?.title)}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}#${count}`;
  }

  // rows: { item, entry, hit }. extras.before / extras.after are non-card
  // nodes placed around the cards (the no-results message and footer).
  function reconcileCards(container, rows, extras = {}) {
    const seen = new Map();
    // Deals are menu items: same card, same cache, in both views.
    const cache = state.cards;
    const cards = rows.map((row, index) => {
      const key = cardKeyFor(row.item, seen);
      let card = cache.get(key);
      if (!card) {
        // The catalogue sits below the hero and the featured row.
        card = renderProductCard(row.item, "menu", index, { belowFold: true });
        cache.set(key, card);
      }
      applySnippet(card, row);
      return card;
    });
    const wanted = [...(extras.before || []), ...cards, ...(extras.after || [])];
    const wantedSet = new Set(wanted);
    // Drop cards that left the results, plus any loading/empty state.
    Array.from(container.childNodes).forEach((node) => {
      if (!wantedSet.has(node)) node.remove();
    });
    // A card already on screen must not replay its entry animation if it has
    // to move (re-inserting a node restarts CSS animations). Cards coming
    // (back) into the results animate in as usual.
    cards.forEach((card) => {
      if (card.parentNode === container) card.dataset.tbSettled = "true";
      else delete card.dataset.tbSettled;
    });
    // Walk the wanted order; touch the DOM only where it differs. When the
    // kept cards are already in order (plain filtering) none of them moves.
    let cursor = container.firstElementChild;
    wanted.forEach((node) => {
      if (node === cursor) {
        cursor = cursor.nextElementSibling;
        return;
      }
      container.insertBefore(node, cursor);
    });
    // Cached cards built before the option map arrived.
    syncQuickAddButtons(container);
    schedulePostRenderEnhancements();
  }

  function render() {
    const container = state.container;
    if (!container || !container.isConnected) return;
    // ?view=specials with nothing discounted (the deals ended, or an old
    // link): fall back to all products, like an unknown category.
    if (isDealsView() && !hasDeals()) {
      state.view = VIEW_ALL;
      syncChipPressedState();
      writeUrl("replace");
    }
    const view = getShopView();
    setShopViewAttributes(view);
    if (homeTitle) {
      document.title =
        view === "home" ? homeTitle : `${getListHeading()} | Toke Bakes`;
    }
    syncChipPressedState();
    window.TBHeaderNav?.syncActive();
    if (view === "home") {
      renderHome();
      return;
    }
    if (isUnknownCategory()) {
      reconcileCards(container, [], { before: [buildCategoryNotFound()] });
      updateFooter(0);
      const status = getSection()?.querySelector("[data-storefront-status]");
      if (status) status.textContent = "";
      renderActiveFilters();
      return;
    }
    const filtered = getFiltered();
    const query = state.query.trim();
    if (filtered.length === 0 && query && !isDealsView() && state.category === ALL) {
      // Results page with no matches: a short message, then "Most loved".
      reconcileCards(container, [], {
        before: [buildSearchEmpty(query), getSearchEmptyRow()],
        after: [buildCustomOrderPrompt(query)],
      });
    } else if (filtered.length === 0) {
      reconcileCards(container, getFallbackRows(), {
        before: [buildNoResults(query)],
        after: query ? [buildCustomOrderPrompt(query)] : [],
      });
    } else {
      reconcileCards(container, filtered.slice(0, state.visibleCount));
    }
    updateFooter(filtered.length);
    renderActiveFilters();
    if (state.revealPending) {
      state.revealPending = false;
      if (isDealsView()) revealCatalogue();
    }
  }

  // ---------- search_no_results analytics ----------
  // What shoppers searched for and didn't find tells the owner what to add.
  // Logged once the query settles (or on submit), once per query per page
  // view. log_site_event stores metadata as-is, so the text is clamped here.
  function clampQueryForLog(query) {
    return toSafeString(query)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, NO_RESULTS_QUERY_MAX)
      .replace(/[\ud800-\udbff]$/, ""); // never send half a surrogate pair
  }

  function logNoResultsNow() {
    clearTimeout(noResultsTimer);
    noResultsTimer = null;
    if (state.entries.length === 0) return;
    const deals = isDealsView();
    const query = clampQueryForLog(state.query);
    if (query.length < 2) return;
    if (getFiltered().length > 0) return;
    const category = state.category === ALL || deals ? null : state.category;
    const view = deals ? VIEW_SPECIALS : null;
    const key = `${fold(query)}|${category || ""}|${view || ""}`;
    if (state.loggedNoResults.has(key)) return;
    state.loggedNoResults.add(key);
    if (typeof trackSiteEvent !== "function") return;
    trackSiteEvent("search_no_results", {
      pagePath: noResultsPath || window.location.pathname,
      metadata: {
        query,
        category,
        view,
      },
    });
  }

  function scheduleNoResultsLog() {
    clearTimeout(noResultsTimer);
    noResultsTimer = null;
    if (!state.query.trim()) return;
    noResultsPath = toSafeString(window.location.pathname, "/") || "/";
    noResultsTimer = setTimeout(logNoResultsNow, NO_RESULTS_SETTLE_MS);
  }

  function flushNoResultsLog() {
    if (noResultsTimer) logNoResultsNow();
  }

  function showMore() {
    const container = state.container;
    if (!container || !container.isConnected) return;
    const filtered = getFiltered();
    const start = state.visibleCount;
    state.visibleCount += PAGE_SIZE;
    reconcileCards(container, filtered.slice(0, state.visibleCount));
    const firstNew = container.children[start] || null;
    updateFooter(filtered.length);
    // Keep keyboard users in place: the button may have just been hidden.
    // The card itself can't take focus; its product link can.
    const target =
      firstNew?.querySelector?.(".product-card-link") ||
      firstNew?.querySelector?.("a[href], button") ||
      null;
    if (target && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
    }
  }

  function resetFilters() {
    state.category = ALL;
    state.view = "";
    state.query = "";
    state.visibleCount = PAGE_SIZE;
  }

  function setTools(visible) {
    const tools = getSection()?.querySelector("[data-storefront-tools]");
    if (tools) tools.hidden = !visible;
  }

  // ---------- Header search + URL state (?q=&category=) ----------
  // The search field lives in the header on every page. Typing shows
  // suggestions only (HEADER SEARCH SUGGESTIONS); Enter or "See all results"
  // opens the results page, index.html?q=..., with pushState (in place on the
  // storefront, through SPAManager elsewhere). Back/Forward between shop
  // pages is claimed via SPAManager's "spa:sameroute" event so the page is
  // not re-swapped.

  function isStorefrontPage() {
    return Boolean(
      document.querySelector('#menu-container[data-catalogue="true"]'),
    );
  }

  function hasData() {
    return isLive() && state.entries.length > 0;
  }

  function getHeaderInput() {
    return document.querySelector("[data-header-search-input]");
  }

  function syncClearButton(input) {
    const clearBtn = input
      ?.closest("[data-header-search]")
      ?.querySelector("[data-header-search-clear]");
    if (clearBtn) clearBtn.hidden = !input.value;
  }

  function readUrlState() {
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return { query: "", category: ALL, view: "" };
    }
    // Two views exist; anything else in ?view= is ignored (and dropped
    // from the URL on the next write).
    const rawView = fold(params.get("view"));
    const view =
      rawView === VIEW_SPECIALS || rawView === VIEW_ALL ? rawView : "";
    return {
      query: toSafeString(params.get("q")),
      category: view ? ALL : fold(params.get("category")) || ALL,
      view,
    };
  }

  function buildFilterUrl() {
    const url = new URL(window.location.href);
    const query = state.query.trim();
    if (query) url.searchParams.set("q", query);
    else url.searchParams.delete("q");
    if (state.category !== ALL && !isDealsView()) {
      url.searchParams.set("category", state.category);
    } else {
      url.searchParams.delete("category");
    }
    if (state.view === VIEW_SPECIALS || state.view === VIEW_ALL) {
      url.searchParams.set("view", state.view);
    } else {
      url.searchParams.delete("view");
    }
    url.hash = "";
    return `${url.pathname}${url.search}${url.hash}`;
  }

  function writeUrl(mode) {
    clearTimeout(urlTimer);
    urlTimer = null;
    const next = buildFilterUrl();
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next === current) return;
    try {
      if (mode === "push") window.history.pushState({}, "", next);
      else window.history.replaceState(window.history.state, "", next);
    } catch {
      return;
    }
    window.spaManager?.syncCurrentUrl?.();
  }

  function scheduleUrlReplace() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => writeUrl("replace"), URL_DEBOUNCE_MS);
  }

  // Bring the grid into view when a search starts, so results are not
  // filtered off-screen behind the hero. Once per search, not per keystroke.
  function revealCatalogue() {
    const section = getSection() || document.getElementById("catalogue");
    if (!section) return;
    const rect = section.getBoundingClientRect();
    const headerBottom =
      document.getElementById("site-header")?.getBoundingClientRect().bottom ||
      0;
    const alreadyInView =
      rect.top >= headerBottom - 1 && rect.top <= window.innerHeight * 0.5;
    if (alreadyInView) return;
    let reduceMotion = false;
    try {
      reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
    } catch {}
    section.scrollIntoView({
      block: "start",
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }

  function applyQuery(value) {
    const wasEmpty = !state.query.trim();
    // Clearing the field right after a failed search still counts it.
    if (!value.trim()) flushNoResultsLog();
    const viewBefore = getShopView();
    state.query = value;
    state.visibleCount = PAGE_SIZE;
    if (hasData()) render();
    // Home <-> results: the other view starts at its top.
    const switchedView = hasData() && getShopView() !== viewBefore;
    if (switchedView) setPageScrollInstant(0);
    if (!value.trim()) {
      state.scrolledForQuery = false;
    } else if (wasEmpty && !state.scrolledForQuery) {
      state.scrolledForQuery = true;
      if (!switchedView) revealCatalogue();
    }
    scheduleUrlReplace();
    scheduleNoResultsLog();
  }

  // Filters for a new storefront view (cold load or SPA navigation), from the
  // URL. Typing only shows suggestions (search redesign), so text typed while
  // the grid was loading stays in the field but doesn't change the page.
  function restoreFilters() {
    const fromUrl = readUrlState();
    const input = getHeaderInput();
    const typed = input ? input.value : "";
    state.query = fromUrl.query;
    state.category = fromUrl.category;
    state.view = fromUrl.view;
    // The list views have no hero above the grid, so nothing to reveal.
    state.revealPending = false;
    state.visibleCount = PAGE_SIZE;
    state.scrolledForQuery = Boolean(state.query.trim());
    if (input && !typed.trim()) input.value = fromUrl.query;
    syncClearButton(input);
  }

  function trackMenuView() {
    if (typeof trackSiteEvent !== "function") return;
    const path = toSafeString(window.location.pathname, "/") || "/";
    trackSiteEvent("menu_view", {
      pagePath: path,
      metadata: { page: path },
    });
  }

  function setItems(container, items, signature) {
    const isNewContainer = container !== state.container;
    const isFreshView = container !== state.viewContainer;
    if (!isNewContainer && !isFreshView && signature === state.signature) {
      // Same data (e.g. a silent refresh). Keep the shopper's filters and
      // scroll position untouched unless the grid was replaced meanwhile.
      if (
        container.querySelector(".product-card, .storefront-empty") !== null
      ) {
        return;
      }
    }
    if (isFreshView) {
      // Fresh page (cold load or SPA navigation to the storefront). A search
      // still waiting to be logged belongs to the previous view.
      flushNoResultsLog();
      state.loggedNoResults = new Set();
      state.viewContainer = container;
      homeTitle = document.title;
      restoreFilters();
    }
    if (isNewContainer || signature !== state.signature) {
      // New grid or changed data: cached cards would show stale content.
      state.cards = new Map();
    }
    state.container = container;
    state.signature = signature;
    state.entries = buildEntries(items);
    state.categories = buildCategories(state.entries);
    // The chosen category may not exist (old link, or the owner removed it).
    // Categories table: kept (empty category page, or "not found").
    if (
      state.category !== ALL &&
      resolveCategoryKey(state.category) === ALL
    ) {
      state.category = ALL;
      writeUrl("replace");
    }
    setTools(state.entries.length > 0);
    renderChips();
    render();
    // menu_view: once per storefront page view, never on silent refreshes.
    if (isFreshView) {
      trackMenuView();
      // A link like index.html?q=xyz is a search too.
      scheduleNoResultsLog();
    }
  }

  // Called when the loader replaces the grid with an empty or error state.
  function clear(container) {
    flushNoResultsLog();
    if (container && container !== state.container) {
      state.container = container;
    }
    state.signature = "";
    state.entries = [];
    state.categories = [];
    state.cards = new Map();
    setTools(false);
    settlePendingHeading();
    // Home view: no rows to draw; the catalogue's empty/error message is
    // shown in their place (style.css, .home-rows[data-home-state]).
    const homeRoot = getHomeRoot();
    if (homeRoot) {
      homeRoot.querySelector("[data-home-skeleton]")?.remove();
      homeRoot.querySelector("[data-home-rows-list]")?.replaceChildren();
      homeRoot.setAttribute("data-home-state", "empty");
      const browse = homeRoot.querySelector("[data-home-browse]");
      if (browse) browse.hidden = true;
    }
    const more = getSection()?.querySelector("[data-storefront-more]");
    if (more) more.hidden = true;
    const status = getSection()?.querySelector("[data-storefront-status]");
    if (status) status.textContent = "";
    const active = getSection()?.querySelector("[data-storefront-active]");
    if (active) {
      active.replaceChildren();
      active.hidden = true;
    }
  }

  function isLive() {
    return Boolean(state.container && state.container.isConnected);
  }

  // Typing shows suggestions only (HEADER SEARCH SUGGESTIONS); the page
  // changes when a search is submitted or a suggestion picked.
  document.addEventListener("input", (event) => {
    const input = event.target.closest?.("[data-header-search-input]");
    if (!input) return;
    syncClearButton(input);
  });

  // Open a shop URL: in place on the storefront once the menu is here,
  // otherwise through SPAManager (or a plain load).
  function openUrl(href) {
    let url;
    try {
      url = new URL(href, window.location.href);
    } catch {
      return;
    }
    const page = url.pathname.split("/").pop();
    const isShop = page === "" || page === "index.html" || page === "index";
    if (isShop && url.origin === window.location.origin && isStorefrontPage() && hasData()) {
      routeInPlace(url);
      return;
    }
    const target = `${url.pathname.split("/").pop() || "index.html"}${url.search}`;
    if (window.spaManager && typeof window.spaManager.navigateTo === "function") {
      window.spaManager.navigateTo(target);
    } else {
      window.location.href = target;
    }
  }

  // Enter / the keyboard's search key: the results page (?q=), its own URL.
  // The suggestions code (capture phase) handles Enter on a highlighted
  // suggestion and closes the phone view before this runs the search.
  function submitSearch(query) {
    const text = toSafeString(query).trim();
    if (!text) return;
    openUrl(`index.html?q=${encodeURIComponent(text)}`);
  }

  document.addEventListener("submit", (event) => {
    const form = event.target.closest?.("[data-header-search]");
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector("[data-header-search-input]");
    const query = input ? input.value.trim() : "";
    if (!query) return;
    // Drop the on-screen keyboard so the results are visible.
    if (input) input.blur();
    if (window.TBSearchSuggest) {
      window.TBSearchSuggest.closeThen(() => submitSearch(query));
    } else {
      submitSearch(query);
    }
  });

  document.addEventListener("click", (event) => {
    const clearBtn = event.target.closest?.("[data-header-search-clear]");
    if (clearBtn) {
      const input = clearBtn
        .closest("[data-header-search]")
        ?.querySelector("[data-header-search-input]");
      if (!input) return;
      // Clears the field only: the page (results included) stays.
      input.value = "";
      syncClearButton(input);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      return;
    }
    if (!hasData()) return;
    const chip = event.target.closest?.("[data-storefront-category]");
    if (chip) {
      flushNoResultsLog();
      state.category = chip.dataset.storefrontCategory || ALL;
      state.view = "";
      state.visibleCount = PAGE_SIZE;
      syncChipPressedState();
      render();
      writeUrl("push");
      scheduleNoResultsLog();
      return;
    }
    // Deals chip: the search (if any) carries over, the category doesn't.
    const viewChip = event.target.closest?.("button[data-storefront-view]");
    if (viewChip) {
      enterDealsView();
      return;
    }
    if (event.target.closest?.("[data-storefront-more]")) {
      showMore();
      return;
    }
    // No-results "Browse" Deals chip: a fresh browse, like the others.
    if (event.target.closest?.("[data-storefront-browse-view]")) {
      enterDealsView({ query: "" });
      return;
    }
    // No-results "Browse a category": a fresh browse, so the search goes.
    const browse = event.target.closest?.("[data-storefront-browse]");
    if (browse) {
      const key = browse.dataset.storefrontBrowse || ALL;
      flushNoResultsLog();
      resetFilters();
      state.scrolledForQuery = false;
      state.category = resolveCategoryKey(key);
      clearHeaderInput();
      syncChipPressedState();
      render();
      writeUrl("push");
      return;
    }
    // Active-filter pills: drop one filter, keep the other.
    const remove = event.target.closest?.("[data-storefront-remove]");
    if (remove) {
      if (remove.dataset.storefrontRemove === "view") {
        flushNoResultsLog();
        state.view = "";
        state.visibleCount = PAGE_SIZE;
        syncChipPressedState();
        render();
        writeUrl("push");
        scheduleNoResultsLog();
      } else if (remove.dataset.storefrontRemove === "category") {
        flushNoResultsLog();
        state.category = ALL;
        state.visibleCount = PAGE_SIZE;
        syncChipPressedState();
        render();
        writeUrl("push");
      } else {
        clearHeaderInput();
        applyQuery("");
        writeUrl("replace");
      }
      // The pill is gone; keep keyboard focus in the filter row if possible.
      getSection()?.querySelector("[data-storefront-active] button")?.focus();
      return;
    }
    if (event.target.closest?.("[data-storefront-clear]")) {
      flushNoResultsLog();
      resetFilters();
      state.scrolledForQuery = false;
      clearHeaderInput();
      syncChipPressedState();
      render();
      writeUrl("replace");
    }
  });

  // Switch the grid to the Deals view in place. options.query (when given)
  // replaces the search: "" for a fresh browse, or a link's own ?q=.
  function enterDealsView(options = {}) {
    flushNoResultsLog();
    state.view = VIEW_SPECIALS;
    state.category = ALL;
    state.visibleCount = PAGE_SIZE;
    if (typeof options.query === "string") {
      state.query = options.query;
      state.scrolledForQuery = Boolean(options.query.trim());
      const input = getHeaderInput();
      if (input) {
        input.value = options.query;
        syncClearButton(input);
      }
    }
    syncChipPressedState();
    render();
    writeUrl("push");
    scheduleNoResultsLog();
    if (options.reveal) revealCatalogue();
  }

  // ---------- In-place pages ----------
  // Any link to index.html (header categories, "See all", "Browse all
  // products", hero slide buttons, the logo) opens that page of the shop
  // in place once the menu is here: pushState, redraw, top of the page.
  // Capture phase, so SPAManager's link handler never re-swaps the page.
  // Back/Forward come through spa:sameroute below. Before the menu has
  // loaded, links navigate normally (SPAManager swaps the page).
  function routeInPlace(url) {
    // A newer deploy is live and this tab runs the old scripts: load the
    // page for real (as SPAManager does for other pages).
    if (window.TokeUpdateSync && window.TokeUpdateSync.deployChanged) {
      rememberPageScroll();
      window.location.href = url.href;
      return;
    }
    const params = url.searchParams;
    const rawView = fold(params.get("view"));
    const view =
      rawView === VIEW_SPECIALS || rawView === VIEW_ALL ? rawView : "";
    const category = view ? ALL : fold(params.get("category")) || ALL;
    const query = toSafeString(params.get("q"));
    flushNoResultsLog();
    rememberPageScroll();
    state.view = view;
    state.category = resolveCategoryKey(category);
    state.query = query;
    state.visibleCount = PAGE_SIZE;
    state.scrolledForQuery = Boolean(query.trim());
    const input = getHeaderInput();
    if (input) {
      input.value = query;
      syncClearButton(input);
    }
    writeUrl("push");
    render();
    setPageScrollInstant(0);
    scheduleNoResultsLog();
  }

  document.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest?.("a[href]");
      if (!link || !isStorefrontPage() || !hasData()) return;
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return; // new tab / window: let the browser handle it
      }
      if ((link.target && link.target !== "_self") || link.hasAttribute("download")) {
        return;
      }
      let url;
      try {
        url = new URL(link.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      const page = url.pathname.split("/").pop();
      if (page !== "" && page !== "index.html" && page !== "index") return;
      // An in-page anchor (the skip link) stays an anchor.
      if (link.getAttribute("href").startsWith("#")) return;
      event.preventDefault();
      event.stopPropagation();
      routeInPlace(url);
    },
    true,
  );

  function clearHeaderInput() {
    const input = getHeaderInput();
    if (input) {
      input.value = "";
      syncClearButton(input);
    }
  }

  // Closing or hiding the tab right after a failed search still logs it
  // (trackSiteEvent uses keepalive).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushNoResultsLog();
  });

  // Back/Forward between filter states of the storefront: re-filter in place.
  window.addEventListener("spa:sameroute", (event) => {
    if (!hasData() || !isStorefrontPage()) return;
    event.preventDefault();
    clearTimeout(urlTimer);
    urlTimer = null;
    const fromUrl = readUrlState();
    const viewBefore = getShopView();
    state.query = fromUrl.query;
    state.view = fromUrl.view;
    state.category = resolveCategoryKey(fromUrl.category);
    state.visibleCount = PAGE_SIZE;
    state.scrolledForQuery = Boolean(state.query.trim());
    const input = getHeaderInput();
    if (input) {
      input.value = fromUrl.query;
      syncClearButton(input);
    }
    syncChipPressedState();
    render();
    // Back returns to where you were on that page (saved when leaving it).
    const saved = Number(window.history.state?.tbScroll);
    if (Number.isFinite(saved)) {
      setPageScrollInstant(saved);
    } else if (getShopView() !== viewBefore) {
      setPageScrollInstant(0);
    }
    scheduleNoResultsLog();
  });

  // Categories in the order the home rows and the header links use.
  function categoriesFor(items) {
    return buildCategories(buildEntries(toArray(items)));
  }

  // Header suggestions (search redesign): the same matching and ranking as
  // the results page, over the menu already loaded (no request). Entries are
  // rebuilt only when the menu array changes (content sync swaps it).
  let suggestSource = null;
  let suggestVersion = "";
  let suggestEntries = [];
  let suggestCategories = [];
  function searchItems(items, query, limit) {
    const list = toArray(items);
    if (list !== suggestSource || suggestVersion !== window.TBCategories.version()) {
      suggestSource = list;
      suggestVersion = window.TBCategories.version();
      suggestEntries = buildEntries(list.filter(isMenuItemAvailable));
      suggestCategories = buildCategories(suggestEntries);
    }
    const tokens = fold(query).split(" ").filter(Boolean);
    if (tokens.length === 0) {
      return { products: [], total: 0, categories: [], allCategories: suggestCategories };
    }
    const rows = [];
    suggestEntries.forEach((entry) => {
      const match = matchEntry(entry, tokens);
      if (match) rows.push({ item: entry.item, entry, score: match.score });
    });
    rows.sort((a, b) => a.score - b.score || a.entry.order - b.entry.order);
    // Categories whose name matches every word ("cup" -> Cupcakes).
    const categories = suggestCategories.filter(({ key, label }) =>
      tokens.every((token) => matchField(fold(label), token) || matchField(key, token)),
    );
    return {
      products: rows.slice(0, limit > 0 ? limit : rows.length),
      total: rows.length,
      categories,
      allCategories: suggestCategories,
    };
  }

  // Categories arrived or changed (rename, relink) while the shop is open:
  // describe the menu again and redraw (renderMenuItems skips identical data).
  window.addEventListener("tb:categories", () => {
    if (Array.isArray(cachedMenuItems) && cachedMenuItems.length) {
      cachedMenuItems = normalizeMenuItems(cachedMenuItems);
    }
    const container = state.container;
    if (container && container.isConnected && Array.isArray(cachedMenuItems)) {
      const available = cachedMenuItems.filter(isMenuItemAvailable);
      if (available.length) renderMenuItems(container, available);
    }
  });

  return {
    setItems,
    clear,
    labelForCategory,
    foldKey: fold,
    categoriesFor,
    searchItems,
    openUrl,
  };
})();

// ================== HEADER CATEGORIES (home layout round) ==================
// Deals (when anything is on sale), then the shop's categories in the order
// of the home rows, built from the menu data (the cached menu on every page,
// fetched once if there's none). Each link opens that page of the shop;
// the current one is marked (aria-current="page").
// PC (769px and up): inline between the logo and the search. When they
// don't all fit with the search at FIT_MIN_SEARCH, html[data-header-cats]
// is "row" and CSS moves them to a slim second row inside the green band.
// The slim bar (after scrolling past the hero) shows them only if they fit
// there (html[data-header-cats-slim]). Phones: the menu button opens a
// panel with the same links (focus trapped; Escape, the close button, the
// backdrop or a link closes it, and focus returns to the menu button).
// The header is swapped on SPA navigation, so everything is delegated or
// re-applied on spa:navigated. No top-level names other than
// window.TBHeaderNav.
window.TBHeaderNav = (function createHeaderNav() {
  const FIT_MIN_SEARCH = 340; // px the inline search keeps on PC
  const LINK_GAP = 4; // px between links (style.css .header-cats-list gap)
  const root = document.documentElement;
  let fetchStarted = false;
  let naturalWidth = 0; // last measured width of the links on one line
  let brandWidth = 0; // last measured logo width (0 while the slim bar hides it)
  let menuReturnFocus = null;
  // The links as last drawn, plus the PC layout picked for them and the
  // window width it was picked at. New key (nothing renamed). The inline
  // script after each page's header draws them from here before this file
  // runs, so repeat visits have the links at first paint.
  const LINKS_CACHE_KEY = "toke_bakes_header_links_v1";
  // html[data-header-links="pending"] (set by that inline script when there
  // is no saved copy): the space is held and the links fade in once known.
  const PENDING_ATTR = "data-header-links";
  const PENDING_FALLBACK_MS = 6000;
  let lastLinks = null;
  let pendingTimer = 0;
  // site_settings.nav_menu (normalizeNavMenu), set by the site settings
  // loader; the cached copy until then.
  let settingsKnown = false;
  let navMenu = (() => {
    try {
      const cached = readSiteSettingsCache();
      settingsKnown = Boolean(cached);
      return cached?.settings?.navMenu || null;
    } catch {
      return null;
    }
  })();

  const foldKey = (value) =>
    window.TBStorefront?.foldKey
      ? window.TBStorefront.foldKey(value)
      : toSafeString(value).trim().toLowerCase();

  // The saved menu (admin Menu tab), in its order, visible items only. A
  // category with no available products and Deals with nothing on sale are
  // left out until they have something to show. Only with the categories
  // table: the items name categories by id.
  function getSavedMenuLinks(list) {
    const links = [];
    const hasDeal = list.some((item) =>
      getComputedDiscount(item.original_price, item.price),
    );
    navMenu.items.forEach((entry) => {
      if (!entry.visible) return;
      if (entry.type === "deals") {
        if (hasDeal) {
          links.push({ key: "view:specials", label: "Deals", href: "index.html?view=specials" });
        }
      } else if (entry.type === "category") {
        const category = window.TBCategories.findById(entry.id);
        if (!category) return;
        if (!list.some((item) => toArray(item.category_keys).includes(category.key))) return;
        links.push({
          key: `category:${category.key}`,
          label: category.name,
          href: `index.html?category=${encodeURIComponent(category.key)}`,
        });
      } else if (entry.type === "link") {
        links.push({ key: `link:${entry.href}`, label: entry.label, href: entry.href });
      }
    });
    return links;
  }

  function getLinks(items) {
    const list = toArray(items).filter(isMenuItemAvailable);
    if (navMenu && window.TBCategories.mode() === "table") {
      // Links still show before the menu loads; categories need products.
      return getSavedMenuLinks(list);
    }
    if (list.length === 0) return [];
    const links = [];
    if (list.some((item) => getComputedDiscount(item.original_price, item.price))) {
      links.push({ key: "view:specials", label: "Deals", href: "index.html?view=specials" });
    }
    const categories = window.TBStorefront?.categoriesFor
      ? window.TBStorefront.categoriesFor(list)
      : [];
    categories.forEach(({ key, label }) => {
      links.push({
        key: `category:${key}`,
        label,
        href: `index.html?category=${encodeURIComponent(key)}`,
      });
    });
    return links;
  }

  function currentKey() {
    const page = window.location.pathname.split("/").pop();
    if (page !== "" && page !== "index.html" && page !== "index") return "";
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return "";
    }
    if (foldKey(params.get("view")) === "specials") return "view:specials";
    if (params.get("view")) return "";
    const category = foldKey(params.get("category"));
    return category ? `category:${category}` : "";
  }

  // A menu link (type "link") is current when it points at this page.
  function isCurrentLink(navKey) {
    try {
      const url = new URL(navKey.slice(5), window.location.href);
      return (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      );
    } catch {
      return false;
    }
  }

  function syncActive() {
    const key = currentKey();
    document
      .querySelectorAll("#site-header [data-nav-key]")
      .forEach((link) => {
        const navKey = link.dataset.navKey;
        const active = navKey.startsWith("link:")
          ? isCurrentLink(navKey)
          : navKey === key;
        link.classList.toggle("is-active", active);
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
  }

  function fillList(list, links, className) {
    const fragment = document.createDocumentFragment();
    links.forEach((link) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.className = className;
      a.href = link.href;
      a.dataset.navKey = link.key;
      a.textContent = link.label; // database text: textContent only
      li.appendChild(a);
      fragment.appendChild(li);
    });
    list.replaceChildren(fragment);
  }

  function saveLinks() {
    if (!lastLinks) return;
    try {
      localStorage.setItem(
        LINKS_CACHE_KEY,
        JSON.stringify({
          links: lastLinks,
          layout: root.getAttribute("data-header-cats") || "",
          vw: window.innerWidth,
          natural: naturalWidth,
        }),
      );
    } catch {}
  }

  function render(links, signature) {
    const header = document.getElementById("site-header");
    if (!header) return;
    const wasPending = root.getAttribute(PENDING_ATTR) === "pending";
    root.removeAttribute(PENDING_ATTR);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = 0;
    }
    const barList = header.querySelector("[data-header-cats-list]");
    const menuList = header.querySelector("[data-header-menu-list]");
    if (barList && barList.dataset.navSignature !== signature) {
      fillList(barList, links, "header-cats-link");
      barList.dataset.navSignature = signature;
      naturalWidth = 0;
    }
    if (menuList && menuList.dataset.navSignature !== signature) {
      fillList(menuList, links, "header-menu-link");
      menuList.dataset.navSignature = signature;
    }
    const nav = header.querySelector("[data-header-cats]");
    if (nav) nav.hidden = links.length === 0;
    const toggle = header.querySelector("[data-header-menu-toggle]");
    if (toggle) toggle.hidden = links.length === 0;
    if (links.length === 0) closeMenu({ returnFocus: false });
    // First visit: the held space fills in softly (style.css; no motion
    // under prefers-reduced-motion).
    if (wasPending && links.length > 0) {
      [nav, toggle].forEach((node) => {
        if (!node) return;
        node.classList.add("is-arriving");
        setTimeout(() => node.classList.remove("is-arriving"), 600);
      });
    }
    syncActive();
    measure();
    lastLinks = links.map(({ key, label, href }) => ({ key, label, href }));
    saveLinks();
  }

  // Enough is known to draw links that won't change a moment later: the
  // menu, the categories (or their absence) and the saved menu order.
  function isReady(items) {
    return (
      items.length > 0 &&
      window.TBCategories.settled() &&
      settingsKnown
    );
  }

  function refresh() {
    const items = readMenuItemsSnapshot();
    // No cached menu (first visit, landing on a page that doesn't load it):
    // fetch it once, after the page's own loaders have had their turn (a
    // successful getMenuItems refreshes the links anyway).
    if (items.length === 0 && !fetchStarted && typeof getMenuItems === "function") {
      fetchStarted = true;
      setTimeout(() => {
        if (readMenuItemsSnapshot().length > 0) {
          refresh();
          return;
        }
        Promise.resolve(getMenuItems())
          .then(() => refresh())
          .catch(() => {});
      }, 2500);
    }
    if (!isReady(items)) {
      const header = document.getElementById("site-header");
      const shown = header?.querySelector("[data-header-cats-list] a");
      // Keep what is showing (the saved links) or the held space; give up
      // waiting after a while (a loader that never answers).
      if (shown || root.getAttribute(PENDING_ATTR) === "pending") {
        if (!shown && !pendingTimer) {
          pendingTimer = setTimeout(() => {
            pendingTimer = 0;
            settingsKnown = true;
            const later = readMenuItemsSnapshot();
            const fallback = getLinks(later);
            render(fallback, fallback.map((l) => `${l.key}=${l.label}`).join("|"));
          }, PENDING_FALLBACK_MS);
        }
        return;
      }
    }
    const links = getLinks(items);
    const signature = links.map((link) => `${link.key}=${link.label}`).join("|");
    render(links, signature);
  }

  // ---------- Fit (PC) ----------
  function measure() {
    const inner = document.querySelector("#site-header .header-inner");
    const nav = inner?.querySelector("[data-header-cats]");
    const list = nav?.querySelector("[data-header-cats-list]");
    if (!inner || !nav || !list || nav.hidden || window.innerWidth <= 768) {
      // Links still on their way (first visit): the inline layout set by
      // the header's inline script holds their place.
      if (root.getAttribute(PENDING_ATTR) === "pending") return;
      root.removeAttribute("data-header-cats");
      root.removeAttribute("data-header-cats-slim");
      return;
    }
    // The list is max-content wide in every mode; 0 while hidden in the slim
    // bar, so the last measurement stands in.
    if (list.offsetWidth > 0) naturalWidth = list.offsetWidth;
    const brand = inner.querySelector(".brand-home");
    if (brand && brand.offsetWidth > 0) {
      // Width plus its right margin (style.css: 32px+ to the next item).
      brandWidth = brand.offsetWidth + (parseFloat(getComputedStyle(brand).marginRight) || 0);
    }
    if (!naturalWidth) return;
    const style = getComputedStyle(inner);
    const width =
      inner.clientWidth -
      (parseFloat(style.paddingLeft) || 0) -
      (parseFloat(style.paddingRight) || 0);
    const gap = parseFloat(style.columnGap) || 12;
    const navbar = inner.querySelector(".navbar");
    const navbarWidth = navbar ? navbar.offsetWidth : 0;
    const linksWidth = naturalWidth + LINK_GAP;
    const fullFits =
      (brandWidth || 140) + linksWidth + FIT_MIN_SEARCH + navbarWidth + gap * 3 <= width;
    const slimFits = linksWidth + FIT_MIN_SEARCH + navbarWidth + gap * 2 <= width;
    const full = fullFits ? "inline" : "row";
    const slim = slimFits ? "inline" : "hide";
    if (root.getAttribute("data-header-cats") !== full) {
      root.setAttribute("data-header-cats", full);
      window.TBHomeHeader?.refresh();
      saveLinks();
    }
    if (root.getAttribute("data-header-cats-slim") !== slim) {
      root.setAttribute("data-header-cats-slim", slim);
    }
  }

  let resizeFrame = 0;
  window.addEventListener(
    "resize",
    () => {
      if (resizeFrame) return;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        measure();
        if (window.innerWidth > 768) closeMenu({ returnFocus: false });
      });
    },
    { passive: true },
  );
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        naturalWidth = 0;
        measure();
      })
      .catch(() => {});
  }

  // ---------- Phone menu ----------
  const getMenu = () => document.querySelector("#site-header [data-header-menu]");
  const getToggle = () =>
    document.querySelector("#site-header [data-header-menu-toggle]");
  const isMenuOpen = () => Boolean(getMenu() && !getMenu().hidden);
  // Everything behind the panel is inert while it is open.
  const backgroundNodes = () =>
    [
      document.querySelector("#site-header .header-inner"),
      document.getElementById("main-content"),
      document.getElementById("site-footer"),
      document.querySelector(".flash-bar"),
      document.getElementById("tb-chat-widget-root"),
    ].filter(Boolean);

  function focusables(menu) {
    return Array.from(
      menu.querySelectorAll(".header-menu-panel a[href], .header-menu-panel button"),
    ).filter((el) => !el.disabled && el.offsetParent !== null);
  }

  function openMenu() {
    const menu = getMenu();
    const toggle = getToggle();
    if (!menu || !toggle) return;
    document
      .querySelector("#site-header [data-header-search-close]")
      ?.click(); // the phone search overlay and the menu never stack
    menuReturnFocus = toggle;
    menu.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    document.body.classList.add("tb-menu-open");
    backgroundNodes().forEach((node) => node.setAttribute("inert", ""));
    requestAnimationFrame(() => menu.classList.add("is-open"));
    const current = menu.querySelector(".header-menu-link[aria-current='page']");
    (current || focusables(menu)[0])?.focus({ preventScroll: true });
  }

  function closeMenu({ returnFocus = true } = {}) {
    const menu = getMenu();
    document.body.classList.remove("tb-menu-open");
    backgroundNodes().forEach((node) => node.removeAttribute("inert"));
    if (!menu || menu.hidden) return;
    menu.classList.remove("is-open");
    menu.hidden = true;
    const toggle = getToggle();
    toggle?.setAttribute("aria-expanded", "false");
    const target = menuReturnFocus && menuReturnFocus.isConnected ? menuReturnFocus : toggle;
    menuReturnFocus = null;
    if (returnFocus) target?.focus({ preventScroll: true });
  }

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (target.closest?.("[data-header-menu-toggle]")) {
      event.preventDefault();
      if (isMenuOpen()) closeMenu();
      else openMenu();
      return;
    }
    if (!isMenuOpen()) return;
    if (target.closest?.("[data-header-menu-close]")) {
      event.preventDefault();
      closeMenu();
      return;
    }
  });

  // A link closes the panel; the link itself still navigates (in place on
  // the shop, or SPAManager elsewhere). Capture phase: the shop's in-place
  // router stops the click from reaching bubble-phase listeners.
  document.addEventListener(
    "click",
    (event) => {
      if (isMenuOpen() && event.target.closest?.(".header-menu-link")) {
        closeMenu();
      }
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (!isMenuOpen()) return;
    const menu = getMenu();
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key !== "Tab") return;
    const items = focusables(menu);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !menu.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !menu.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  });

  window.addEventListener("spa:navigated", () => {
    closeMenu({ returnFocus: false });
    refresh();
  });
  window.addEventListener("popstate", () => setTimeout(syncActive, 0));
  // Categories renamed / relinked / first loaded: redraw the links.
  window.addEventListener("tb:categories", () => refresh());

  function setNavMenu(next) {
    const before = JSON.stringify(navMenu);
    const wasKnown = settingsKnown;
    settingsKnown = true;
    navMenu = next || null;
    if (JSON.stringify(navMenu) !== before || !wasKnown) refresh();
  }

  // The site settings could not be loaded: go by what is there.
  function settleNavMenu() {
    if (settingsKnown) return;
    settingsKnown = true;
    refresh();
  }

  // The category links the header shows now (the "category not found" page).
  function categoryLinks() {
    return getLinks(readMenuItemsSnapshot())
      .filter((link) => link.key.startsWith("category:"))
      .map(({ label, href }) => ({ label, href }));
  }

  refresh();
  // Pages that never load the menu still need the categories (header).
  window.TBCategories.load().catch(() => {});

  return {
    refresh,
    syncActive,
    measure,
    close: closeMenu,
    setNavMenu,
    settleNavMenu,
    categoryLinks,
  };
})();

// ================== HEADER SEARCH SUGGESTIONS (search redesign) ==================
// Typing in the header search shows suggestions; the page itself changes
// only when a search is submitted (the results page, ?q=, TBStorefront) or a
// suggestion is picked.
// PC (769px and up): a soft panel drops under the field from the first
// letter: up to 6 products (thumbnail, name, category, price), matching
// categories, then "See all results for 'x'".
// Phones (768px and down): the search icon opens the form as a full-screen
// view (.header-inner.is-search-open) with the field focused and the same
// suggestions under it. Opening it pushes a history entry, so Back closes
// it; the close button, Escape and picking something close it too (and take
// that entry back off first, so Back never lands on a closed search).
// Matching is TBStorefront.searchItems over the menu already loaded (no
// request per keystroke), debounced. ARIA combobox + listbox: the input
// keeps focus, aria-activedescendant follows the highlighted option, and a
// polite status line announces the count. Database text: textContent only.
// The header is swapped on SPA navigation, so listeners are delegated and
// state is reset on spa:navigated. No top-level names other than
// window.TBSearchSuggest.
window.TBSearchSuggest = (function createSearchSuggest() {
  const DEBOUNCE_MS = 150;
  const PRODUCT_LIMIT = 6;
  const PHONE_QUERY = "(max-width: 768px)";
  const OPEN_CLASS = "is-search-open";
  const BODY_CLASS = "tb-search-open";
  const HISTORY_FLAG = "tbSearchView";
  let timer = 0;
  let activeIndex = -1;
  let shownQuery = ""; // the query the panel was drawn for
  let optionCounter = 0;
  let pendingPop = null; // { then } while history.back() for the view runs
  let popFallback = 0;
  let lastPopAt = 0;
  let fetchStarted = false;
  let inertNodes = [];

  const header = () => document.getElementById("site-header");
  const find = (selector) => header()?.querySelector(selector) || null;
  const getForm = () => find("[data-header-search]");
  const getInput = () => find("[data-header-search-input]");
  const getPanel = () => find("[data-header-search-panel]");
  const getList = () => find("[data-header-search-list]");
  const getInner = () => find(".header-inner");
  const getToggle = () => find("[data-header-search-toggle]");
  const isPhone = () => {
    try {
      return window.matchMedia(PHONE_QUERY).matches;
    } catch {
      return window.innerWidth <= 768;
    }
  };
  const isViewOpen = () => Boolean(getInner()?.classList.contains(OPEN_CLASS));
  const isPanelOpen = () => {
    const panel = getPanel();
    return Boolean(panel && !panel.hidden);
  };
  const getOptions = () =>
    Array.from(getList()?.querySelectorAll('[role="option"]') || []);

  // ---------- Drawing ----------
  function nextOptionId() {
    optionCounter += 1;
    return `site-search-option-${optionCounter}`;
  }

  function makeOption(href, className) {
    const li = document.createElement("li");
    li.setAttribute("role", "presentation");
    const option = document.createElement("a");
    option.className = `header-search-option ${className}`;
    option.id = nextOptionId();
    option.href = href;
    option.tabIndex = -1;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    li.appendChild(option);
    return { li, option };
  }

  function productOption(item) {
    const href =
      getProductPageHref(item?.id) ||
      `index.html?q=${encodeURIComponent(toSafeString(item?.title))}`;
    const { li, option } = makeOption(href, "header-search-option--product");
    const placeholder = PUBLIC_IMAGE_PLACEHOLDERS.menu;
    const thumb = document.createElement("img");
    thumb.className = "header-search-thumb";
    // The 480px copy (the cards use it too, so it is often cached already),
    // not the full photo, for a 48px square.
    thumb.src = toSafeString(item?.image_thumb).trim() || item?.image || placeholder;
    thumb.alt = "";
    thumb.width = 48;
    thumb.height = 48;
    thumb.loading = "lazy";
    thumb.decoding = "async";
    thumb.addEventListener("error", () => {
      if (thumb.src !== placeholder) thumb.src = placeholder;
    });
    const text = document.createElement("span");
    text.className = "header-search-option-text";
    const name = document.createElement("span");
    name.className = "header-search-option-name";
    name.textContent = toSafeString(item?.title, "Product");
    text.appendChild(name);
    const categoryLabel = formatCategoryLabel(item?.category);
    if (categoryLabel) {
      const meta = document.createElement("span");
      meta.className = "header-search-option-meta";
      meta.textContent = categoryLabel;
      text.appendChild(meta);
    }
    option.append(thumb, text);
    const price = Math.max(0, toMoney(item?.price, 0));
    if (price > 0) {
      const discount = getComputedDiscount(item?.original_price, item?.price);
      const priceEl = document.createElement("span");
      priceEl.className = "header-search-option-price";
      priceEl.textContent = formatNairaValue(
        discount ? discount.currentPrice : price,
      );
      option.appendChild(priceEl);
    }
    return li;
  }

  function categoryOption({ key, label }) {
    const { li, option } = makeOption(
      `index.html?category=${encodeURIComponent(key)}`,
      "header-search-option--category",
    );
    const name = document.createElement("span");
    name.className = "header-search-option-name";
    name.textContent = label;
    const meta = document.createElement("span");
    meta.className = "header-search-option-kind";
    meta.textContent = "Category";
    option.append(name, meta);
    return li;
  }

  function seeAllOption(query) {
    const { li, option } = makeOption(
      `index.html?q=${encodeURIComponent(query)}`,
      "header-search-option--all",
    );
    option.append(tbIcon("search"));
    const label = document.createElement("span");
    label.className = "header-search-option-name";
    label.textContent = `See all results for '${query}'`;
    option.appendChild(label);
    return li;
  }

  function allProductsOption() {
    const { li, option } = makeOption("index.html?view=all", "header-search-option--all");
    const label = document.createElement("span");
    label.className = "header-search-option-name";
    label.textContent = "See all products";
    option.appendChild(label);
    return li;
  }

  function groupLabel(text) {
    const li = document.createElement("li");
    li.setAttribute("role", "presentation");
    li.className = "header-search-group";
    li.textContent = text;
    return li;
  }

  function setStatus(text) {
    const status = find("[data-header-search-status]");
    if (status && status.textContent !== text) status.textContent = text;
  }

  function showPanel() {
    const panel = getPanel();
    if (!panel) return;
    panel.hidden = false;
    getInput()?.setAttribute("aria-expanded", "true");
    getForm()?.classList.add("has-suggestions");
  }

  function hidePanel() {
    clearTimeout(timer);
    timer = 0;
    const panel = getPanel();
    if (panel) panel.hidden = true;
    setActive(-1);
    getInput()?.setAttribute("aria-expanded", "false");
    getForm()?.classList.remove("has-suggestions");
  }

  // No menu here yet (first visit to a page that doesn't load it): fetch it
  // once, then redraw. Until then the panel offers the results page.
  function ensureMenu() {
    if (fetchStarted || typeof getMenuItems !== "function") return;
    fetchStarted = true;
    Promise.resolve(getMenuItems())
      .then(() => refresh())
      .catch(() => {});
  }

  function render(rawQuery) {
    clearTimeout(timer);
    timer = 0;
    const list = getList();
    const empty = find("[data-header-search-empty]");
    if (!list || !empty) return;
    const query = toSafeString(rawQuery).trim();
    shownQuery = query;
    setActive(-1);
    if (!query) {
      list.replaceChildren();
      empty.hidden = true;
      hidePanel();
      setStatus("");
      return;
    }
    const items = readMenuItemsSnapshot();
    if (items.length === 0) ensureMenu();
    const result =
      items.length > 0 && window.TBStorefront?.searchItems
        ? window.TBStorefront.searchItems(items, query, PRODUCT_LIMIT)
        : null;
    const fragment = document.createDocumentFragment();
    if (!result) {
      // Menu not here yet: Enter (or this row) still opens the results.
      empty.hidden = true;
      fragment.appendChild(seeAllOption(query));
      setStatus("");
    } else if (result.total === 0) {
      empty.textContent = `No products match '${query}'`;
      empty.hidden = false;
      if (result.allCategories.length) {
        fragment.appendChild(groupLabel("Browse a category"));
        result.allCategories.forEach((category) =>
          fragment.appendChild(categoryOption(category)),
        );
      }
      // Always a way on, even with no categories to offer.
      fragment.appendChild(allProductsOption());
      setStatus(`No products match '${query}'`);
    } else {
      empty.hidden = true;
      result.products.forEach(({ item }) =>
        fragment.appendChild(productOption(item)),
      );
      if (result.categories.length) {
        fragment.appendChild(groupLabel("Categories"));
        result.categories.forEach((category) =>
          fragment.appendChild(categoryOption(category)),
        );
      }
      fragment.appendChild(seeAllOption(query));
      const noun = result.total === 1 ? "product" : "products";
      setStatus(
        `${result.total} ${noun} found. Use the up and down arrows to browse suggestions.`,
      );
    }
    list.replaceChildren(fragment);
    showPanel();
  }

  function schedule(value) {
    clearTimeout(timer);
    if (!toSafeString(value).trim()) {
      render("");
      return;
    }
    timer = setTimeout(() => render(value), DEBOUNCE_MS);
  }

  // Content sync (or the first menu load) changed the products: redraw an
  // open panel for the same query.
  function refresh() {
    if (!isPanelOpen() || !shownQuery) return;
    const input = getInput();
    render(input && input.value.trim() ? input.value : shownQuery);
  }

  // ---------- Highlight ----------
  function setActive(index) {
    const options = getOptions();
    const input = getInput();
    activeIndex = index >= 0 && index < options.length ? index : -1;
    options.forEach((option, i) => {
      const on = i === activeIndex;
      option.setAttribute("aria-selected", on ? "true" : "false");
      option.classList.toggle("is-active", on);
    });
    if (!input) return;
    if (activeIndex >= 0) {
      const option = options[activeIndex];
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function move(step) {
    const count = getOptions().length;
    if (count === 0) return;
    if (activeIndex < 0) {
      setActive(step > 0 ? 0 : count - 1);
      return;
    }
    const next = activeIndex + step;
    // Past either end: back to the field (no highlight).
    setActive(next < 0 || next >= count ? -1 : next);
  }

  // ---------- Phone view ----------
  function backgroundNodes() {
    const nodes = [
      find(".brand-home"),
      find("[data-header-cats]"),
      find(".navbar"),
      find("[data-header-menu-toggle]"),
      document.getElementById("main-content"),
      document.getElementById("site-footer"),
      document.querySelector(".flash-bar"),
      document.getElementById("tb-chat-widget-root"),
    ];
    return nodes.filter(Boolean);
  }

  function setBackgroundInert(on) {
    inertNodes.forEach((node) => node.removeAttribute("inert"));
    inertNodes = [];
    if (!on) return;
    inertNodes = backgroundNodes().filter((node) => !node.hasAttribute("inert"));
    inertNodes.forEach((node) => node.setAttribute("inert", ""));
  }

  function openView() {
    const inner = getInner();
    if (!inner || isViewOpen()) return;
    inner.classList.add(OPEN_CLASS);
    document.body.classList.add(BODY_CLASS);
    getToggle()?.setAttribute("aria-expanded", "true");
    setBackgroundInert(true);
    try {
      window.history.pushState(
        { ...(window.history.state || {}), [HISTORY_FLAG]: true },
        "",
        window.location.href,
      );
    } catch {}
    const input = getInput();
    if (input) {
      input.focus();
      if (input.value.trim()) render(input.value);
    }
  }

  function finishPop() {
    clearTimeout(popFallback);
    popFallback = 0;
    const pending = pendingPop;
    pendingPop = null;
    if (pending && typeof pending.then === "function") pending.then();
  }

  // options.then runs once the view is closed and its history entry is gone
  // (navigation must not leave that entry behind).
  function closeView({ returnFocus = true, then = null, fromPop = false } = {}) {
    if (!isViewOpen()) {
      if (then) then();
      return;
    }
    getInner()?.classList.remove(OPEN_CLASS);
    document.body.classList.remove(BODY_CLASS);
    getToggle()?.setAttribute("aria-expanded", "false");
    setBackgroundInert(false);
    hidePanel();
    if (returnFocus && !then) getToggle()?.focus();
    if (!fromPop && window.history.state && window.history.state[HISTORY_FLAG]) {
      pendingPop = { then };
      try {
        window.history.back();
      } catch {
        finishPop();
        return;
      }
      // If the browser never reports the Back (it should), carry on anyway.
      popFallback = setTimeout(finishPop, 700);
      return;
    }
    if (then) then();
  }

  // Close whatever is open, then run fn (open a page, run a search).
  function closeThen(fn) {
    if (isViewOpen()) {
      closeView({ returnFocus: false, then: fn });
      return;
    }
    hidePanel();
    fn();
  }

  function pick(option) {
    const href = option?.getAttribute("href");
    if (!href) return;
    getInput()?.blur();
    closeThen(() => {
      if (window.TBStorefront?.openUrl) window.TBStorefront.openUrl(href);
      else window.location.href = href;
    });
  }

  // Back while the view is open (or the Back we started to close it).
  // Capture phase on window runs before SPAManager's own popstate listener,
  // which would otherwise treat it as a same-page navigation.
  window.addEventListener(
    "popstate",
    (event) => {
      if (!pendingPop && !isViewOpen()) return;
      event.stopImmediatePropagation();
      lastPopAt = Date.now();
      if (pendingPop) finishPop();
      else closeView({ returnFocus: true, fromPop: true });
    },
    true,
  );
  // Belt and braces: if SPAManager saw that Back anyway, claim its
  // same-route event so the page is not reloaded.
  window.addEventListener(
    "spa:sameroute",
    (event) => {
      if (Date.now() - lastPopAt > 50) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );

  // ---------- Events ----------
  document.addEventListener("input", (event) => {
    if (!event.target.closest?.("#site-header [data-header-search-input]")) return;
    schedule(event.target.value);
  });

  document.addEventListener("focusin", (event) => {
    const target = event.target;
    const form = getForm();
    if (!form) return;
    if (target.matches?.("#site-header [data-header-search-input]")) {
      if (target.value.trim() && !isPanelOpen()) render(target.value);
      return;
    }
    // Focus left the search (Tab, or a click elsewhere): fold the panel.
    if (!form.contains(target) && isPanelOpen() && !isViewOpen()) hidePanel();
  });

  document.addEventListener("keydown", (event) => {
    const input = event.target.closest?.("#site-header [data-header-search-input]");
    if (!input) {
      if (event.key === "Escape" && isViewOpen() && event.target.closest?.("#site-header")) {
        event.preventDefault();
        closeView();
      }
      return;
    }
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isPanelOpen() || shownQuery !== input.value.trim()) {
        if (!input.value.trim()) return;
        render(input.value);
      }
      move(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (event.key === "Enter") {
      const options = getOptions();
      if (isPanelOpen() && activeIndex >= 0 && options[activeIndex]) {
        event.preventDefault();
        pick(options[activeIndex]);
      }
      // Otherwise the form submits: the results page (TBStorefront).
      return;
    }
    if (event.key === "Escape") {
      if (isPanelOpen() && !isViewOpen()) {
        event.preventDefault();
        hidePanel();
        return;
      }
      if (isViewOpen()) {
        event.preventDefault();
        closeView();
      }
    }
  });

  // Window capture: before SPAManager's link handler and the storefront's
  // in-place router, so the phone view can close (and drop its history
  // entry) before the page changes.
  window.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!target.closest) return;
      const option = target.closest("#site-header .header-search-option");
      if (option) {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return; // new tab / window
        }
        event.preventDefault();
        event.stopPropagation();
        pick(option);
        return;
      }
      if (target.closest("#site-header [data-header-search-toggle]")) {
        event.preventDefault();
        openView();
        return;
      }
      if (target.closest("#site-header [data-header-search-close]")) {
        event.preventDefault();
        closeView();
        return;
      }
      const form = getForm();
      if (isPanelOpen() && !isViewOpen() && form && !form.contains(target)) {
        hidePanel();
      }
    },
    true,
  );

  window.addEventListener(
    "resize",
    () => {
      if (isViewOpen() && !isPhone()) closeView({ returnFocus: false });
    },
    { passive: true },
  );

  // The header was swapped: its open state went with it.
  window.addEventListener("spa:navigated", () => {
    clearTimeout(timer);
    timer = 0;
    activeIndex = -1;
    shownQuery = "";
    document.body.classList.remove(BODY_CLASS);
    setBackgroundInert(false);
  });

  return { refresh, closeThen, close: () => closeThen(() => {}) };
})();

// ================== SCROLL FRAME (R-1) ==================
// One passive window-scroll listener for everything that follows the page
// scroll (the home header's slim switch, the desktop scroll thumb). It
// reads the scroll position once per animation frame and hands it to the
// subscribers, so no subscriber runs on every scroll event and nothing reads
// layout between writes in the same frame. Subscribers must only WRITE
// (attributes, transform, opacity); anything that needs layout reads
// (sizes, offsets) measures on resize / ResizeObserver / pageshow instead.
// Inner scrollers (cart drawer, carousel track, chips, chat) are ignored.
// No top-level names other than window.TBScrollFrame.
window.TBScrollFrame = (function createScrollFrame() {
  const root = document.documentElement;
  const subscribers = new Set();
  let frame = 0;
  function readPos() {
    return Math.max(
      window.scrollY || 0,
      root.scrollTop || 0,
      document.body ? document.body.scrollTop : 0
    );
  }
  function run() {
    frame = 0;
    const pos = readPos();
    subscribers.forEach((fn) => {
      try {
        fn(pos);
      } catch {}
    });
  }
  document.addEventListener(
    "scroll",
    (event) => {
      const t = event.target;
      if (t !== document && t !== document.body && t !== root) return;
      if (!frame) frame = requestAnimationFrame(run);
    },
    { passive: true, capture: true }
  );
  return {
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    readPos,
  };
})();

// ================== HOME HEADER STATE (Visual A-2b) ==================
// On the home page (html[data-page-header="hero"]) the header is
// transparent over the hero and scrolls away with it. Once the hero has
// scrolled out, html[data-header-slim] turns the header's inner bar into a
// slim fixed deep-green bar (style.css, "Home header over the hero").
// Values: "in" = appeared while scrolling (slides down), "on" = drawn in
// place (a page restored mid-scroll, a big jump). Band pages never get it.
// SPA navigations land at the top (spa-manager resetPageScroll), so they
// never need the slim bar at swap time.
//
// The bar comes in once the strip of hero still on screen is no taller than
// the bar itself (--slim-bar-h), so it slides over the hero's last pixels and
// there is no moment with no header at all. That also catches "Shop now"
// (#catalogue): its scroll-margin is the slim bar's height, so the jump ends
// on the threshold. (Before, the threshold was the hero's very end and the
// 84px scroll-margin landed the jump 84px short of it, since the catalogue
// starts right at the hero's bottom, so the bar waited for the next scroll.)
//
// Cost per frame while scrolling (R-1: via window.TBScrollFrame, one rAF
// per frame, not per scroll event): a compare against the cached threshold
// and at most one attribute write. The hero's end (as a scroll offset) is
// cached and re-measured only when it can move, never in the scroll path:
// the hero resizes (ResizeObserver: slides, fonts, viewport), a direct
// child of <body> is added or removed (the flash bar above the header),
// resize, pageshow (bfcache Back) and spa:navigated (new hero element).
// The window scrolls (polish round, 2026-12-23; <body> used to be the
// scroller); scrollPos() still reads <body> too, in case that comes back.
// No top-level names other than window.TBHomeHeader.
(function initHomeHeaderState() {
  const ATTR = "data-header-slim";
  // A jump bigger than this (restore, scroll to the catalogue) draws the
  // bar in place instead of sliding it in.
  const MAX_ANIMATED_STEP = 240;
  const root = document.documentElement;

  let hero = null;
  let observedHeader = null;
  let heroEnd = null; // scroll offset at which the slim bar comes in
  let dirty = true;
  let lastPos = null;

  // ResizeObserver callbacks run after layout, so measuring there is free.
  const heroObserver =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          dirty = true;
          sync(false);
        })
      : null;
  // Body children added/removed (the flash bar) or a jump: measure in the
  // next frame, before that frame's writes, never in the scroll callback.
  let measureFrame = 0;
  function scheduleMeasure() {
    dirty = true;
    if (measureFrame) return;
    measureFrame = requestAnimationFrame(() => {
      measureFrame = 0;
      sync(false);
    });
  }

  function scrollPos() {
    return Math.max(
      document.body ? document.body.scrollTop : 0,
      window.scrollY || 0,
      root.scrollTop || 0
    );
  }

  function measure() {
    dirty = false;
    const next =
      root.getAttribute("data-page-header") === "hero"
        ? document.querySelector("#main-content > .hero")
        : null;
    if (next !== hero) {
      if (heroObserver) {
        if (hero) heroObserver.unobserve(hero);
        if (next) heroObserver.observe(next);
      }
      hero = next;
      lastPos = null;
    }
    // The header's height changes too (category links on a second row).
    const header = document.getElementById("site-header");
    if (header !== observedHeader) {
      if (heroObserver) {
        if (observedHeader) heroObserver.unobserve(observedHeader);
        if (header) heroObserver.observe(header);
      }
      observedHeader = header;
    }
    const slimBarH =
      parseFloat(getComputedStyle(root).getPropertyValue("--slim-bar-h")) || 0;
    // Floored: the "Shop now" jump lands exactly on this offset, and the
    // browser may round its scroll position down to a device pixel.
    heroEnd = hero
      ? Math.floor(hero.getBoundingClientRect().bottom + scrollPos() - slimBarH)
      : null;
  }

  function sync(animate, knownPos) {
    if (dirty) measure();
    if (heroEnd === null) {
      if (root.hasAttribute(ATTR)) root.removeAttribute(ATTR);
      return;
    }
    const pos = typeof knownPos === "number" ? knownPos : scrollPos();
    const step = lastPos === null ? Infinity : Math.abs(pos - lastPos);
    lastPos = pos;

    if (pos < heroEnd) {
      if (root.hasAttribute(ATTR)) root.removeAttribute(ATTR);
      return;
    }
    if (!root.hasAttribute(ATTR)) {
      root.setAttribute(
        ATTR,
        animate === true && step <= MAX_ANIMATED_STEP ? "in" : "on"
      );
    }
  }

  function refresh() {
    dirty = true;
    sync(false);
  }

  window.TBHomeHeader = { sync, refresh };

  // Window scrolls arrive once per frame from TBScrollFrame. A pending
  // re-measure (dirty) is left to its own frame (scheduleMeasure), so the
  // scroll path only compares and writes.
  window.TBScrollFrame.subscribe((pos) => {
    if (dirty) {
      scheduleMeasure();
      return;
    }
    sync(true, pos);
  });
  window.addEventListener("resize", refresh, { passive: true });
  window.addEventListener("pageshow", refresh);
  window.addEventListener("spa:navigated", refresh);
  // In-page anchor jumps: the scroll events normally cover them; this is a
  // belt-and-braces check at the moment the hash changes.
  window.addEventListener("hashchange", () => sync(true));
  if (document.body && typeof MutationObserver === "function") {
    new MutationObserver(scheduleMeasure).observe(document.body, { childList: true });
  }
  sync(false);
})();

// ================== PAGE SCROLLBAR (desktop) ==================
// With a mouse or trackpad, style.css hides the window's native scrollbar
// on the storefront pages and this draws a thin thumb on the right edge
// instead (#tb-scroll-thumb, aria-hidden, outside the SPA-swapped regions).
// It fades in while the page scrolls and out 1s after; it also shows when
// the pointer comes within EDGE_ZONE px of the right edge, and widens on
// hover. Dragging the thumb moves the page; a press on the strip above or
// below it pages that way. It never listens to wheel, keys or touch, so
// those scroll natively as before. Phones / touch screens: CSS hides it and
// the system overlay scrollbar stays. Reduced motion: CSS drops the fades.
// No top-level names other than window.TBScrollThumb.
window.TBScrollThumb = (function createScrollThumb() {
  const HIDE_DELAY = 1000;
  const EDGE_ZONE = 16;
  const MIN_THUMB = 32;
  const root = document.documentElement;
  const desktop =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(hover: hover) and (pointer: fine)")
      : null;
  let track = null;
  let bar = null;
  let hideTimer = 0;
  let frame = 0;
  let hovering = false;
  let nearEdge = false;
  let drag = null;
  let thumbSize = 0;
  let maxScroll = 0;

  function active() {
    return Boolean(desktop && desktop.matches && root.hasAttribute("data-page-header"));
  }

  function ensure() {
    if (track && track.isConnected) return true;
    if (!document.body) return false;
    track = document.createElement("div");
    track.id = "tb-scroll-thumb";
    track.setAttribute("aria-hidden", "true");
    bar = document.createElement("div");
    bar.className = "tb-scroll-thumb-bar";
    track.appendChild(bar);
    track.addEventListener("pointerdown", onPointerDown);
    track.addEventListener("pointerenter", () => {
      hovering = true;
      show();
    });
    track.addEventListener("pointerleave", () => {
      hovering = false;
      scheduleHide();
    });
    document.body.appendChild(track);
    return true;
  }

  function scrollPos() {
    return window.scrollY || root.scrollTop || 0;
  }

  // R-1: sizes are measured only when they can change (resize, the body
  // ResizeObserver, pageshow, SPA swaps); a scroll frame only moves the
  // thumb (transform) with the position TBScrollFrame already read.
  let viewportH = 0;
  let sizeDirty = true;
  let lastHeight = -1;
  let lastOffset = -1;

  function measureSize() {
    sizeDirty = false;
    viewportH = window.innerHeight;
    const scrollHeight = root.scrollHeight;
    maxScroll = Math.max(0, scrollHeight - viewportH);
    thumbSize =
      maxScroll < 1
        ? 0
        : Math.max(MIN_THUMB, Math.round((viewportH * viewportH) / scrollHeight));
  }

  function place(pos) {
    if (maxScroll < 1) {
      if (!track.hasAttribute("data-disabled")) track.setAttribute("data-disabled", "");
      return;
    }
    if (track.hasAttribute("data-disabled")) track.removeAttribute("data-disabled");
    const ratio = Math.min(1, Math.max(0, pos / maxScroll));
    const offset = Math.round(ratio * (viewportH - thumbSize));
    if (thumbSize !== lastHeight) {
      lastHeight = thumbSize;
      bar.style.height = `${thumbSize}px`;
    }
    if (offset !== lastOffset) {
      lastOffset = offset;
      bar.style.transform = `translateY(${offset}px)`;
    }
  }

  function layout() {
    frame = 0;
    if (!active() || !ensure()) return;
    if (sizeDirty) measureSize();
    place(scrollPos());
  }

  function update() {
    sizeDirty = true;
    if (!frame) frame = requestAnimationFrame(layout);
  }

  function reveal() {
    if (!track.classList.contains("is-visible")) track.classList.add("is-visible");
    scheduleHide();
  }

  function show() {
    if (!active() || !ensure()) return;
    if (!frame) frame = requestAnimationFrame(layout);
    reveal();
  }

  // Called inside TBScrollFrame's frame: writes only.
  function onScrollFrame(pos) {
    if (!active() || !ensure()) return;
    if (sizeDirty) {
      if (!frame) frame = requestAnimationFrame(layout);
    } else {
      place(pos);
    }
    reveal();
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (hovering || nearEdge || drag || !track) return;
      track.classList.remove("is-visible");
    }, HIDE_DELAY);
  }

  function scrollToPos(top) {
    window.scrollTo({ top, behavior: "instant" });
  }

  function onPointerDown(event) {
    if (event.button !== 0 || maxScroll < 1) return;
    event.preventDefault();
    if (event.target === bar) {
      drag = { id: event.pointerId, y: event.clientY, start: scrollPos() };
      track.setPointerCapture(event.pointerId);
      track.classList.add("is-dragging");
      return;
    }
    // Strip above or below the thumb: one page that way.
    const box = bar.getBoundingClientRect();
    const page = window.innerHeight * 0.875;
    window.scrollBy({ top: event.clientY < box.top ? -page : page });
    show();
  }

  function onPointerMove(event) {
    if (drag && event.pointerId === drag.id) {
      const travel = window.innerHeight - thumbSize;
      if (travel > 0) scrollToPos(drag.start + ((event.clientY - drag.y) * maxScroll) / travel);
      return;
    }
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
    const near = event.clientX >= window.innerWidth - EDGE_ZONE;
    if (near === nearEdge) return;
    nearEdge = near;
    if (near) show();
    else scheduleHide();
  }

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    if (track) track.classList.remove("is-dragging");
    scheduleHide();
  }

  window.TBScrollFrame.subscribe(onScrollFrame);
  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);
  document.documentElement.addEventListener("pointerleave", () => {
    if (!nearEdge) return;
    nearEdge = false;
    scheduleHide();
  });
  window.addEventListener("resize", update, { passive: true });
  window.addEventListener("pageshow", update);
  window.addEventListener("spa:navigated", update);
  if (desktop && typeof desktop.addEventListener === "function") {
    desktop.addEventListener("change", update);
  }
  if (typeof ResizeObserver === "function" && document.body) {
    new ResizeObserver(update).observe(document.body);
  }
  update();

  return { update, show };
})();

// ================== PRODUCT PAGE (product.html) ==================
// product.html?id=<menu item uuid>     full page with the inline configurator
// product.html?special=<uuid>          old link (before Phase 8b): the special
//                                      was copied into menu_items with the same
//                                      id, so the URL is rewritten to ?id=<uuid>
// The id is read from location.search on every load(), so this works on a
// cold load and after SPA navigation. All database text goes in through
// textContent. Handlers are delegated from document and bound once.
window.TBProductPage = (function createProductPage() {
  const SUGGESTION_LIMIT = 4;
  let renderToken = 0;
  let renderedSignature = "";
  let trackedViewKey = null;

  function getRoot() {
    return document.getElementById("pdp-root");
  }

  function readParams() {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("id");
    if (id !== null) return { kind: "menu", id: id.trim() };
    const special = params.get("special");
    if (special !== null) {
      const legacyId = special.trim();
      rewriteLegacySpecialUrl(params, legacyId);
      return { kind: "menu", id: legacyId };
    }
    return { kind: "menu", id: "" };
  }

  // ?special=<uuid> -> ?id=<uuid> in place (no reload, no history entry), so
  // the address bar, the share link and a later refresh use the menu id.
  function rewriteLegacySpecialUrl(params, legacyId) {
    if (!isUuidValue(legacyId)) return;
    try {
      params.delete("special");
      params.set("id", legacyId);
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}?${params.toString()}${window.location.hash}`,
      );
      window.spaManager?.syncCurrentUrl?.();
    } catch {}
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function setPageTitle(text) {
    document.title = text ? `${text} | Toke Bakes` : "Toke Bakes";
  }

  // "Not found" / "no longer available" pages: not for search engines.
  // The product.html robots value comes back when a product shows.
  let indexableRobots = null;
  function setIndexable(indexable) {
    const meta = document.querySelector('meta[name="robots"]');
    if (!meta) return;
    if (indexableRobots === null) indexableRobots = meta.getAttribute("content") || "";
    meta.setAttribute("content", indexable ? indexableRobots : "noindex,follow");
  }

  function getShareUrl(id) {
    return `${window.location.origin}/api/p?id=${encodeURIComponent(id)}`;
  }

  // ---------- data ----------
  function findCachedMenuItem(id) {
    const now = Date.now();
    const pick = (list) =>
      toArray(list).find(
        (item) => normalizeItemId(item.id) === id && isMenuItemAvailable(item),
      ) || null;

    if (Array.isArray(cachedMenuItems)) {
      const item = pick(cachedMenuItems);
      if (item) {
        return {
          item,
          fresh: Boolean(cacheTimestamp) && now - cacheTimestamp < CACHE_DURATION,
        };
      }
    }
    try {
      const parsed = JSON.parse(localStorage.getItem(MENU_CACHE_KEY) || "null");
      if (parsed && Array.isArray(parsed.data)) {
        const item = pick(normalizeMenuItems(parsed.data));
        if (item) {
          return {
            item,
            fresh: now - Number(parsed.timestamp || 0) < CACHE_DURATION_GENERAL,
          };
        }
      }
    } catch {}
    return null;
  }

  function buildRowQuery(id) {
    return `?select=*&id=eq.${encodeURIComponent(id)}&limit=1`;
  }

  async function fetchMenuRow(id, forceRefresh) {
    const rows = await loadFromSupabase(API_ENDPOINTS.MENU, buildRowQuery(id), {
      forceRefresh,
    });
    return normalizeMenuItems(rows).filter(isMenuItemAvailable)[0] || null;
  }

  // First load without a cached copy (C-1): fetch the whole menu once and
  // take the product from it. "You might also like" needs that list anyway,
  // so this is one request where the row + list were two. A product that
  // isn't in the list still gets its own row request, as before (it then
  // shows as unavailable). A live refresh (forceRefresh) keeps the single
  // row request, unchanged.
  async function fetchMenuItemForPage(id, forceRefresh) {
    if (forceRefresh) return fetchMenuRow(id, true);
    const items = await getMenuItems(false);
    const found = toArray(items).find(
      (item) => normalizeItemId(item.id) === id && isMenuItemAvailable(item),
    );
    return found || fetchMenuRow(id, false);
  }

  async function loadMenuGroups(id, forceRefresh, reportErrors = false) {
    await getMenuOptionMap(forceRefresh, reportErrors);
    return getOptionsForMenuItem(id);
  }

  // Available menu items, without the excluded id. force (live refresh)
  // skips the snapshot so a menu edit shows up.
  async function getMenuList(excludeId, force = false) {
    let items = force ? [] : readMenuItemsSnapshot();
    if (!items.length) {
      try {
        items = await getMenuItems(force);
      } catch {
        items = readMenuItemsSnapshot();
      }
    }
    return normalizeMenuItems(items).filter(
      (item) =>
        isMenuItemAvailable(item) && normalizeItemId(item.id) !== excludeId,
    );
  }

  // Featured items first, then the owner's display order. Capped at 4.
  async function getPopularItems(excludeId) {
    const available = await getMenuList(excludeId);
    const byId = new Map(available.map((item) => [normalizeItemId(item.id), item]));
    const picked = [];
    const seen = new Set();
    const add = (id) => {
      const item = byId.get(id);
      if (!item || seen.has(id)) return;
      seen.add(id);
      picked.push(item);
    };
    readFeaturedMenuIds().forEach(add);
    available.forEach((item) => add(normalizeItemId(item.id)));
    return picked.slice(0, SUGGESTION_LIMIT);
  }

  function matchKey(value) {
    const fold = window.TBStorefront?.foldKey;
    return typeof fold === "function" ? fold(value) : normalizeItemName(value);
  }

  // ---------- "You might also like" (2026-12-23) ----------
  // Up to 4, as a mix: 2 from the same category (not near-copies of this
  // product or of each other), 1 on sale (else a featured one), 1 from
  // another category. A slot that can't be filled is topped up from the
  // rest. Never this product, never twice.
  // Order within each pool comes from a seed kept for the tab's session
  // (sessionStorage, new key), hashed with the two product ids: the same
  // product shows the same picks on every re-render and reload during a
  // visit, and a new visit can show others.
  const RELATED_SEED_KEY = "toke_bakes_related_seed";
  let relatedSeed = "";

  function getRelatedSeed() {
    if (relatedSeed) return relatedSeed;
    try {
      relatedSeed = sessionStorage.getItem(RELATED_SEED_KEY) || "";
    } catch {}
    if (!relatedSeed) {
      relatedSeed = Math.random().toString(36).slice(2, 10);
      try {
        sessionStorage.setItem(RELATED_SEED_KEY, relatedSeed);
      } catch {}
    }
    return relatedSeed;
  }

  // FNV-1a, 32-bit. Only used to order candidates.
  function hashText(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash;
  }

  const TITLE_STOP_WORDS = new Set(["a", "an", "and", "the", "of", "with", "in", "inch", "inches"]);

  function titleWords(title) {
    return new Set(
      matchKey(title)
        .split(/[^a-z0-9]+/)
        .filter((word) => word && !TITLE_STOP_WORDS.has(word) && !/^\d+$/.test(word)),
    );
  }

  // Near-copy: half or more of the title words shared ("Red Velvet Cake" /
  // "Red Velvet Cake 10 inch"), so the row doesn't show one product twice.
  function isNearCopy(wordsA, wordsB) {
    if (!wordsA.size || !wordsB.size) return false;
    let shared = 0;
    wordsA.forEach((word) => {
      if (wordsB.has(word)) shared += 1;
    });
    return shared / (wordsA.size + wordsB.size - shared) >= 0.5;
  }

  // "Most loved" ids: the visit's ranking, fetched once if this visit
  // hasn't yet (only reached when nothing is on sale).
  async function getFeaturedMenuIds() {
    const cached = readFeaturedMenuIds();
    if (cached.length || !window.TBPopular) return cached;
    try {
      return await window.TBPopular.load();
    } catch {
      return [];
    }
  }

  async function getRelatedItems(item, force = false) {
    const itemId = normalizeItemId(item.id);
    const seed = `${getRelatedSeed()}|${itemId}|`;
    const seen = new Set([itemId]);
    const candidates = (await getMenuList(itemId, force))
      .filter((other) => {
        const id = normalizeItemId(other.id);
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((other) => ({
        item: other,
        id: normalizeItemId(other.id),
        category: toSafeString(other.main_category_key),
        keys: toArray(other.category_keys),
        words: titleWords(other.title),
        rank: hashText(seed + normalizeItemId(other.id)),
      }))
      .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id));

    const categoryKey = toSafeString(item.main_category_key);
    const ownKeys = toArray(item.category_keys);
    const sharesAny = (entry) => entry.keys.some((key) => ownKeys.includes(key));
    const ownWords = titleWords(item.title);
    const picked = [];
    const isPicked = (entry) => picked.includes(entry);
    const pick = (entry) => {
      if (entry && !isPicked(entry) && picked.length < SUGGESTION_LIMIT) {
        picked.push(entry);
      }
      return entry;
    };
    const differsFromPicked = (entry) =>
      !isNearCopy(entry.words, ownWords) &&
      !picked.some((other) => isNearCopy(entry.words, other.words));

    // 1-2: same category: products in this one's main category first,
    // then ones sharing any of its categories; near-copies only if nothing
    // else is left.
    const inMain = candidates.filter(
      (entry) => categoryKey && entry.keys.includes(categoryKey),
    );
    const sameCategory = inMain.concat(
      candidates.filter((entry) => !inMain.includes(entry) && sharesAny(entry)),
    );
    for (let slot = 0; slot < 2; slot += 1) {
      pick(
        sameCategory.find((entry) => !isPicked(entry) && differsFromPicked(entry)) ||
          sameCategory.find((entry) => !isPicked(entry)),
      );
    }

    // 3: on sale, else featured.
    const onSale = candidates.find(
      (entry) =>
        !isPicked(entry) &&
        getComputedDiscount(entry.item.original_price, entry.item.price),
    );
    if (onSale) {
      pick(onSale);
    } else {
      const featuredIds = new Set(await getFeaturedMenuIds());
      pick(candidates.find((entry) => !isPicked(entry) && featuredIds.has(entry.id)));
    }

    // 4: another category (sharing none), preferably one not already in
    // the row.
    const otherCategory = candidates.filter(
      (entry) => !isPicked(entry) && !sharesAny(entry) && entry.category !== categoryKey,
    );
    pick(
      otherCategory.find(
        (entry) => !picked.some((other) => other.category === entry.category),
      ) || otherCategory[0],
    );

    // Top up any empty slot from the rest (still avoiding near-copies first).
    candidates
      .filter((entry) => !isPicked(entry) && differsFromPicked(entry))
      .forEach(pick);
    candidates.forEach(pick);

    return picked.map((entry) => entry.item);
  }

  // Fills (or refreshes) the related row under the product. Runs on every
  // render and on unchanged re-renders, so a live menu edit reaches it.
  function updateRelated(root, item, token, force = false) {
    let row = root.querySelector(".pdp-related");
    if (!row) {
      row = createProductRow({
        title: "You might also like",
        className: "pdp-related",
      });
      root.appendChild(row);
    }
    getRelatedItems(item, force)
      .then((items) => {
        if (token !== renderToken || !row.isConnected) return;
        fillProductRow(row, items, "menu");
      })
      .catch(() => {});
  }

  // ---------- shared pieces ----------
  function buildBreadcrumb(trail) {
    const nav = el("nav", "pdp-breadcrumb");
    nav.setAttribute("aria-label", "Breadcrumb");
    const list = el("ol");
    trail.forEach((step, index) => {
      const li = el("li");
      const isLast = index === trail.length - 1;
      if (step.href && !isLast) {
        const link = el("a", "", step.label);
        link.href = step.href;
        li.appendChild(link);
      } else {
        const span = el("span", "", step.label);
        if (isLast) span.setAttribute("aria-current", "page");
        li.appendChild(span);
      }
      list.appendChild(li);
    });
    nav.appendChild(list);
    return nav;
  }

  // The price on its own line. On a deal (Phase 8a original_price): the new
  // price, the old one struck through, and the short chip, as on the cards.
  function buildPriceBlock(item) {
    const discount = getComputedDiscount(item.original_price, item.price);
    const price = el("p", "pdp-price");
    price.appendChild(
      el(
        "span",
        "pdp-price-now",
        formatNairaValue(discount ? discount.currentPrice : item.price),
      ),
    );
    if (discount) {
      const was = el("s", "pdp-price-was");
      was.appendChild(el("span", "storefront-sr-only", "Was "));
      was.appendChild(document.createTextNode(formatNairaValue(discount.originalPrice)));
      price.appendChild(was);
      price.appendChild(el("span", "pdp-discount", `-${discount.percent}%`));
    }
    return price;
  }

  // The product's own notice period as a small pill (only when it has one;
  // never a generic notice).
  function buildLeadPill(item) {
    const label = formatLeadTimeLabel(item.lead_time_days);
    if (!label) return null;
    const pill = el("p", "pdp-lead");
    pill.appendChild(tbIcon("clock", "tb-icon--fa7"));
    pill.appendChild(el("span", "", label));
    return pill;
  }

  function buildMedia(item, placeholder) {
    const media = el("div", "pdp-media");
    const img = document.createElement("img");
    img.alt = toSafeString(item.title, "Product");
    img.loading = "eager";
    img.decoding = "async";
    img.setAttribute("fetchpriority", "high");
    img.width = 800;
    img.height = 800;
    let usedPlaceholder = false;
    img.addEventListener("error", () => {
      if (usedPlaceholder) return;
      usedPlaceholder = true;
      img.src = placeholder;
    });
    img.src = item.image || placeholder;
    media.appendChild(img);
    prepareManagedImageElement(img, { parent: media, timeoutMs: 2200 });
    return media;
  }

  // One Share button (Visual Pass B). The page draws two: a round one on
  // the photo (phones) and a "Share" pill next to the name (larger screens);
  // CSS shows one. The shared URL is the one the old WhatsApp / Copy link
  // buttons used (/api/p?id=..., which carries the preview card).
  function buildShareButton(id, title, variant) {
    const button = el("button", `pdp-share-btn pdp-share-btn--${variant}`);
    button.type = "button";
    button.dataset.pdpShare = "true";
    button.dataset.shareUrl = getShareUrl(id);
    button.dataset.shareTitle = toSafeString(title);
    button.appendChild(tbIcon("share"));
    if (variant === "pill") {
      button.appendChild(el("span", "", "Share"));
    } else {
      button.setAttribute("aria-label", "Share this product");
    }
    return button;
  }

  // navigator.share where there is one; else (or if it fails for any reason
  // but the customer closing the sheet) copy the link and say so.
  async function shareProduct(url, title) {
    if (!url) return;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: title, url });
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return;
      }
    }
    const ok = await copyText(url);
    showNotification(
      ok ? "Link copied." : "Couldn't copy the link. Please try again.",
      ok ? "success" : "warning",
    );
  }

  function trackView(metadata) {
    const key = `${window.location.pathname}${window.location.search}`;
    if (trackedViewKey === key) return;
    trackedViewKey = key;
    trackSiteEvent("product_view", { metadata });
  }

  // ---------- states ----------
  // Same markup as product.html's static placeholder.
  function showLoading(root) {
    renderedSignature = "";
    const skeleton = el("div", "pdp-skeleton");
    skeleton.setAttribute("aria-hidden", "true");
    skeleton.setAttribute("data-tb-skeleton", "");
    skeleton.appendChild(el("span", "tb-skel tb-skel--media"));
    const info = el("div", "pdp-skeleton-info");
    ["tb-skel tb-skel--crumb", "tb-skel tb-skel--title", "tb-skel tb-skel--line", "tb-skel tb-skel--line", "tb-skel tb-skel--line tb-skel--short"].forEach(
      (className) => info.appendChild(el("span", className)),
    );
    skeleton.appendChild(info);
    root.replaceChildren(skeleton);
    root.setAttribute("aria-busy", "true");
  }

  function renderMessage(root, token, options) {
    renderedSignature = "";
    root.removeAttribute("aria-busy");
    root.replaceChildren();
    root.appendChild(
      buildBreadcrumb([{ label: "Shop", href: "index.html" }, { label: options.title }]),
    );

    const box = el("div", `pdp-message${options.isError ? " is-error" : ""}`);
    box.appendChild(el("h1", "pdp-message-title", options.title));
    box.appendChild(el("p", "pdp-message-text", options.text));
    const actions = el("div", "pdp-message-actions");
    if (options.retry) {
      const retry = el("button", "pdp-retry", "Try again");
      retry.type = "button";
      retry.dataset.pdpRetry = "true";
      actions.appendChild(retry);
    }
    const back = el("a", "pdp-back-link", "Back to the shop");
    back.href = "index.html";
    actions.appendChild(back);
    box.appendChild(actions);
    root.appendChild(box);
    setPageTitle(options.title);

    if (!options.suggestionsTitle) return;
    const section = createProductRow({
      title: options.suggestionsTitle,
      className: "pdp-suggestions",
    });
    root.appendChild(section);

    getPopularItems(options.excludeId || "")
      .then((items) => {
        if (token !== renderToken || !section.isConnected) return;
        fillProductRow(section, items, "menu");
      })
      .catch(() => {});
  }

  function renderNotFound(root, token) {
    setIndexable(false);
    renderMessage(root, token, {
      title: "Product not found",
      text: "We couldn't find that product. The link may be incomplete.",
      suggestionsTitle: "Popular right now",
    });
  }

  function renderUnavailable(root, token, excludeId) {
    // RLS hides unavailable rows, so "unavailable" and "deleted" look the same.
    setIndexable(false);
    renderMessage(root, token, {
      title: "This item is no longer available",
      text: "It may be sold out or off the menu for now.",
      suggestionsTitle: "You might like",
      excludeId,
    });
  }

  function renderLoadError(root, token) {
    renderMessage(root, token, {
      title: "We couldn't load this product",
      text: "Please check your connection and try again.",
      retry: true,
      isError: true,
    });
  }

  // ---------- product views ----------
  // The quiet line under the buttons: how ordering works. (The notice
  // period is the pill under the price since Visual Pass B.)
  function buildOrderInfo() {
    const box = el("div", "pdp-order-info");
    const line = el("p", "pdp-delivery");
    const part = (icon, iconClass, text) => {
      const span = el("span", "pdp-delivery-part");
      span.appendChild(tbIcon(icon, iconClass));
      span.appendChild(el("span", "", text));
      return span;
    };
    // The shop is in Lagos. The pre-footer's delivery area (admin Content
    // tab) names it more precisely when the owner has set one.
    const area =
      toSafeString(lastSiteSettingsSurfaces?.prefooter?.deliveryArea).trim() ||
      toSafeString(readSiteSettingsCache()?.settings?.prefooter?.deliveryArea).trim() ||
      "Lagos";
    line.appendChild(part("truck", "tb-icon--fa7", `Delivery across ${area}`));
    const dot = el("span", "pdp-delivery-sep", "\u00b7");
    dot.setAttribute("aria-hidden", "true");
    line.appendChild(dot);
    line.appendChild(part("whatsapp", "", "Order on WhatsApp"));
    box.appendChild(line);
    return box;
  }

  function renderMenuProduct(root, item, groups, token, force = false) {
    const signature = JSON.stringify({ kind: "menu", item, groups });
    if (signature === renderedSignature && root.querySelector(".pdp")) {
      updateRelated(root, item, token, force);
      return;
    }
    renderedSignature = signature;
    setIndexable(true);

    ensureProductConfiguratorStyles();
    root.removeAttribute("aria-busy");
    root.replaceChildren();

    const itemId = normalizeItemId(item.id);
    // The main category (TBCategories); none: Shop > product.
    const categoryLabel = toSafeString(item.main_category_name);
    const categoryKey = toSafeString(item.main_category_key);
    const trail = [{ label: "Shop", href: "index.html" }];
    if (categoryLabel) {
      trail.push({
        label: categoryLabel,
        href: categoryKey
          ? `index.html?category=${encodeURIComponent(categoryKey)}`
          : "",
      });
    }
    trail.push({ label: item.title });

    // Visual Pass B order: breadcrumb, name, price, lead-time pill,
    // description, divider, message box, quantity + buttons, delivery line.
    // The breadcrumb is inside the grid so phones can put it under the
    // full-width photo (style.css, "Product page").
    const article = el("article", "pdp");
    article.appendChild(buildBreadcrumb(trail));

    const figure = el("div", "pdp-figure");
    figure.appendChild(buildMedia(item, PUBLIC_IMAGE_PLACEHOLDERS.menu));
    figure.appendChild(buildShareButton(itemId, item.title, "round"));
    article.appendChild(figure);

    const info = el("div", "pdp-info");
    const head = el("div", "pdp-head");
    head.appendChild(el("h1", "pdp-title", item.title));
    head.appendChild(buildShareButton(itemId, item.title, "pill"));
    info.appendChild(head);
    info.appendChild(buildPriceBlock(item));
    const leadPill = buildLeadPill(item);
    if (leadPill) info.appendChild(leadPill);
    if (item.description) {
      info.appendChild(el("p", "pdp-description", item.description));
    }
    info.appendChild(el("hr", "pdp-divider"));

    const panel = el("div", "pdp-configurator pc-inline");
    panel.innerHTML = buildConfiguratorMarkup("inline"); // static template
    info.appendChild(panel);

    // The add-to-cart card announces the add; this stays a visible note.
    const added = el("p", "pdp-added");
    added.hidden = true;
    added.appendChild(el("span", "", "Added to cart. "));
    const cartLink = el("a", "", "View cart");
    cartLink.href = "order.html";
    added.appendChild(cartLink);
    info.appendChild(added);

    info.appendChild(buildOrderInfo());
    article.appendChild(info);
    root.appendChild(article);

    const dom = bindConfiguratorSurface(panel, {
      mode: "inline",
      onAdded: () => {
        added.hidden = false;
      },
    });
    activateConfigurator(dom, item, groups);
    // Up to 3 published reviews of this product (reviews-wall.js, on demand).
    const reviewsSlot = el("section", "pdp-reviews");
    reviewsSlot.dataset.reviewsProduct = itemId;
    root.appendChild(reviewsSlot);
    watchReviewsTarget(reviewsSlot);
    updateRelated(root, item, token, force);
    setPageTitle(item.title);
    trackView({
      item_id: itemId || null,
      item_name: item.title || null,
      category: item.category || null,
    });
  }

  // ---------- loader ----------
  async function load(forceReload = false, silent = false) {
    const root = getRoot();
    if (!root) return;
    const token = ++renderToken;
    const isCurrent = () => token === renderToken && root.isConnected;
    const { id } = readParams();

    if (!isUuidValue(id)) {
      renderNotFound(root, token);
      return;
    }

    const cached = forceReload ? null : findCachedMenuItem(id);

    if (cached) {
      const groups = await loadMenuGroups(id, false);
      if (!isCurrent()) return;
      renderMenuProduct(root, cached.item, groups, token);
      if (cached.fresh) return;
    } else if (!silent || !renderedSignature) {
      showLoading(root);
    }

    // Failsafe: a request that never settles ends in the error state with a
    // retry. A late result still renders over it (same token).
    const failsafe = setTimeout(() => {
      if (isCurrent() && root.querySelector("[data-tb-skeleton]")) {
        renderLoadError(root, token);
      }
    }, SECTION_LOAD_FAILSAFE_MS);

    try {
      const [fetched, groups] = await Promise.all([
        fetchMenuItemForPage(id, forceReload),
        loadMenuGroups(id, forceReload, forceReload && silent),
        window.TBCategories.load({ force: forceReload }),
      ]);
      if (!isCurrent()) return;
      // Described again now that the categories are surely in.
      const item = fetched ? normalizeMenuItems([fetched])[0] : null;
      if (!item) {
        renderUnavailable(root, token, id);
        return;
      }
      renderMenuProduct(root, item, groups, token, silent);
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Error loading product:", error);
      // Keep showing what is already on screen (cached copy or last render).
      if (!cached && !(silent && renderedSignature)) {
        renderLoadError(root, token);
      }
      // A content sync must hear about it, so it retries.
      if (forceReload && silent) throw error;
    } finally {
      clearTimeout(failsafe);
    }
  }

  // Categories renamed / relinked: redraw the breadcrumb and the related row
  // from the cached copy (renderMenuProduct skips an identical item).
  window.addEventListener("tb:categories", () => {
    if (getRoot() && renderedSignature) load(false, true).catch(() => {});
  });

  // Live updates (update-sync): re-check the item, re-render only if changed.
  function refresh(kind) {
    if (!getRoot()) return Promise.resolve();
    if (readParams().kind !== kind) return Promise.resolve();
    return load(true, true);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  document.addEventListener("click", (event) => {
    const target =
      event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target) return;

    if (target.closest("[data-pdp-retry]")) {
      event.preventDefault();
      load(true, false);
      return;
    }

    const shareButton = target.closest("[data-pdp-share]");
    if (shareButton) {
      event.preventDefault();
      shareProduct(
        shareButton.dataset.shareUrl || "",
        shareButton.dataset.shareTitle || document.title,
      );
    }
  });

  window.addEventListener("spa:navigated", () => {
    renderToken += 1;
    renderedSignature = "";
    trackedViewKey = null;
  });

  return { load, refresh };
})();

// ================== ORIGINAL TOKE BAKES CODE ==================

function computeCurrentPage() {
  const p = window.location.pathname.split("/").pop();
  return p === "" ? "index.html" : p;
}

let currentPage = computeCurrentPage();

// Keep page detection accurate during SPA navigation (script.js is not reloaded)
window.addEventListener("spa:navigated", () => {
  currentPage = computeCurrentPage();
});
window.addEventListener("popstate", () => {
  currentPage = computeCurrentPage();
});

/* Storage keys */
const CART_KEY = "toke_bakes_cart_v1";
const THEME_KEY = "toke_bakes_theme";
// Cart row image when an entry has none (was inline in the row markup).
const CART_ROW_PLACEHOLDER_IMAGE =
  "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iODAiIGhlaWdodD0iODAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0iI2ZmZTVjYyIvPjx0ZXh0IHg9IjUwJSIgeT0iNTAlIiBmb250LWZhbWlseT0iQXJpYWwiIGZvbnQtc2l6ZT0iMTIiIGZpbGw9IiMzMzMiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGR5PSIuM2VtIj5DYXJ0PC90ZXh0Pjwvc3ZnPg==";

/* Business info: the number lives in config.js (TB_CONTACT). */
const BUSINESS_PHONE_WAME = TB_CONTACT.WHATSAPP;

// Footer phone links: the static pages carry a copy for first paint; set
// them from TB_CONTACT on load and after each SPA swap (new footer markup).
function applyContactLinks(root = document) {
  root.querySelectorAll("a.phone-link[href^='tel:']").forEach((link) => {
    link.setAttribute("href", `tel:${TB_CONTACT.PHONE_LOCAL}`);
    const label = link.querySelector("span");
    if (label && label.textContent !== TB_CONTACT.PHONE_LOCAL) {
      label.textContent = TB_CONTACT.PHONE_LOCAL;
    }
  });
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => applyContactLinks(), { once: true });
} else {
  applyContactLinks();
}
window.addEventListener("spa:navigated", () => applyContactLinks());
const ORDER_PREFILL_CACHE_LIMIT = 24;
const orderPrefillCache = new Map();
const orderSummaryState = {
  key: "",
  payload: null,
};
let latestOrderSheetPayload = null;

function ensureChatWidgetScriptLoaded() {
  if (window.TBChatWidget && typeof window.TBChatWidget.init === "function") {
    window.TBChatWidget.init();
    return;
  }

  if (window.__TB_CHAT_WIDGET_SCRIPT_REQUESTED__) return;
  window.__TB_CHAT_WIDGET_SCRIPT_REQUESTED__ = true;

  if (document.querySelector("script[data-tb-chat-widget-script='true']")) {
    return;
  }

  const script = document.createElement("script");
  script.src = "scripts/chat-widget.js";
  script.defer = true;
  script.dataset.tbChatWidgetScript = "true";
  script.addEventListener("load", () => {
    try {
      if (
        window.TBChatWidget &&
        typeof window.TBChatWidget.init === "function"
      ) {
        window.TBChatWidget.init();
      }
    } catch {}
  });
  script.addEventListener("error", () => {
    window.__TB_CHAT_WIDGET_SCRIPT_REQUESTED__ = false;
  });
  document.head.appendChild(script);
}

/* Utility functions */
// Display only: whole naira, rounded (not truncated), thousands separated,
// e.g. 28500 -> "28,500" and 28.5 -> "29". Cart maths still runs on the
// exact values through toMoney / addMoney / multiplyMoney. Callers prefix
// the naira sign with no space: `₦${formatPrice(x)}`.
function formatPrice(num) {
  return Math.round(toMoney(num, 0)).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

function isMenuItemAvailable(item) {
  return parseBoolean(item?.is_available, true);
}

function decodeHtml(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (!/[&<>"']/.test(text)) return text;
  const textarea = document.createElement("textarea");
  textarea.innerHTML = text;
  return textarea.value;
}

function normalizeItemName(value) {
  return decodeHtml(value).trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeItemId(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function normalizeSelectedOptionGroups(rawOptions) {
  const normalized = toArray(rawOptions)
    .map((rawGroup) => {
      const groupId = normalizeItemId(rawGroup?.group_id || rawGroup?.id);
      const groupName = toSafeString(
        rawGroup?.group_name || rawGroup?.name,
        "Options",
      );
      const groupType = normalizeOptionType(rawGroup?.type);
      const values = toArray(rawGroup?.values)
        .map((rawValue) => {
          const valueId = normalizeItemId(rawValue?.id);
          const valueName = toSafeString(rawValue?.name);
          if (!valueName) return null;
          const normalizedValue = {
            id: valueId,
            name: valueName,
            price_adjustment: parseNumber(rawValue?.price_adjustment, 0),
          };
          // "Other colour (tell us)": what the customer typed. Only present
          // when typed, so entries without it keep their exact shape.
          const text = toSafeString(rawValue?.text).trim().slice(0, OPTION_TEXT_MAX);
          if (text) normalizedValue.text = text;
          return normalizedValue;
        })
        .filter(Boolean)
        .sort((a, b) => {
          if (a.name !== b.name) return a.name.localeCompare(b.name);
          return a.id.localeCompare(b.id);
        });

      if (values.length === 0) return null;

      const normalizedGroup = {
        group_id: groupId,
        group_name: groupName,
        type: groupType,
        values,
      };
      // The option's place on the product (display order in the cart and
      // the WhatsApp message). Not part of configuration_key.
      const position = Number(rawGroup?.position);
      if (Number.isInteger(position) && position >= 0) {
        normalizedGroup.position = position;
      }
      return normalizedGroup;
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (a.group_name !== b.group_name) {
        return a.group_name.localeCompare(b.group_name);
      }
      return a.group_id.localeCompare(b.group_id);
    });

  return normalized;
}

// Cart and message order: the product's option order when every group
// knows its place (entries added since the option sets round), else the
// stored order (by name), as before.
function sortOptionGroupsForDisplay(groups) {
  const list = toArray(groups);
  if (!list.length || !list.every((group) => Number.isInteger(group?.position))) {
    return list;
  }
  return [...list].sort((a, b) => a.position - b.position);
}

function getSelectedOptionsAdjustment(selectedOptions) {
  const cents = normalizeSelectedOptionGroups(selectedOptions).reduce(
    (sum, group) =>
      sum +
      group.values.reduce(
        (valueSum, value) => valueSum + moneyToCents(value.price_adjustment),
        0,
      ),
    0,
  );
  return centsToMoney(cents);
}

function buildCartConfigurationKey({
  id,
  name,
  selectedOptions = [],
  customMessage = "",
}) {
  const productToken = normalizeItemId(id) || normalizeItemName(name) || "item";
  const optionsToken = normalizeSelectedOptionGroups(selectedOptions).map(
    (group) => ({
      group_id: group.group_id || "",
      group_name: group.group_name,
      values: group.values.map((value) => {
        const token = {
          id: value.id || "",
          name: value.name,
          price_adjustment: toMoney(value.price_adjustment, 0).toFixed(2),
        };
        // Only when typed: keys of every older entry stay byte-identical.
        if (value.text) token.text = value.text.toLowerCase();
        return token;
      }),
    }),
  );
  const messageToken = toSafeString(customMessage).trim().toLowerCase();
  return `${productToken}::${JSON.stringify(optionsToken)}::${messageToken}`;
}

function getCartItemBasePrice(item) {
  const explicitBase = Number(item?.base_price);
  if (Number.isFinite(explicitBase)) return toMoney(explicitBase, 0);

  const unitPrice = Number(item?.unit_price ?? item?.price);
  const adjustment = Number(item?.option_adjustment);
  if (Number.isFinite(unitPrice) && Number.isFinite(adjustment)) {
    return addMoney(unitPrice, -adjustment);
  }

  return Number.isFinite(unitPrice) ? toMoney(unitPrice, 0) : 0;
}

function getCartItemOptionAdjustment(item) {
  const explicit = Number(item?.option_adjustment);
  if (Number.isFinite(explicit)) return toMoney(explicit, 0);
  return toMoney(getSelectedOptionsAdjustment(item?.selected_options), 0);
}

function getCartItemUnitPrice(item) {
  const explicit = Number(item?.unit_price ?? item?.price);
  if (Number.isFinite(explicit)) return toMoney(explicit, 0);
  return addMoney(
    getCartItemBasePrice(item),
    getCartItemOptionAdjustment(item),
  );
}

function normalizeCartEntry(rawItem = {}) {
  const normalizedOptions = normalizeSelectedOptionGroups(
    rawItem.selected_options || rawItem.selectedOptions,
  );
  const optionAdjustment = getSelectedOptionsAdjustment(normalizedOptions);
  const quantity = Math.max(1, Math.floor(parseNumber(rawItem.quantity, 1)));

  const rawBase = Number(rawItem.base_price);
  const basePrice = Number.isFinite(rawBase)
    ? toMoney(rawBase, 0)
    : addMoney(
        parseNumber(rawItem.unit_price ?? rawItem.price, 0),
        -optionAdjustment,
      );
  const unitPrice = toMoney(
    rawItem.unit_price ?? rawItem.price,
    addMoney(basePrice, optionAdjustment),
  );
  const customMessage = toSafeString(
    rawItem.custom_message ?? rawItem.customMessage,
  );

  const normalized = {
    ...rawItem,
    id: normalizeItemId(rawItem.id),
    name: toSafeString(rawItem.name, "Menu Item"),
    image: toSafeString(rawItem.image),
    quantity,
    base_price: basePrice,
    option_adjustment: optionAdjustment,
    unit_price: unitPrice,
    price: unitPrice,
    selected_options: normalizedOptions,
    custom_message: customMessage || null,
  };

  normalized.configuration_key =
    toSafeString(rawItem.configuration_key) ||
    buildCartConfigurationKey({
      id: normalized.id,
      name: normalized.name,
      selectedOptions: normalized.selected_options,
      customMessage: normalized.custom_message || "",
    });

  return normalized;
}

function readCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY));
    return toArray(parsed).map((item) => normalizeCartEntry(item));
  } catch {
    return [];
  }
}

function queueLiveOrderPayloadPrime(cartItems = []) {
  const snapshot = toArray(cartItems).map((item) => normalizeCartEntry(item));
  const runPrime = () => {
    try {
      updateLiveOrderSummaryState(snapshot);
    } catch {}
  };

  if (
    typeof window !== "undefined" &&
    typeof window.requestIdleCallback === "function"
  ) {
    window.requestIdleCallback(runPrime, { timeout: 1200 });
    return;
  }

  setTimeout(runPrime, 0);
}

function saveCart(cart) {
  const normalizedCart = toArray(cart).map((item) => normalizeCartEntry(item));
  localStorage.setItem(CART_KEY, JSON.stringify(normalizedCart));
  refreshCartCount();
  queueLiveOrderPayloadPrime(normalizedCart);

  // Let any page (including SPA-swapped pages) react immediately to cart changes
  try {
    window.dispatchEvent(
      new CustomEvent("cart:updated", { detail: { cart: normalizedCart } }),
    );
  } catch {}
}

// Escape HTML for security (already defined in admin.js, but defined here too)
function escapeHtml(text) {
  // String replace, not a div round-trip (security round): the old
  // div.textContent -> innerHTML trick does not escape quotes, and this is
  // also used inside attribute values.
  return String(text === null || text === undefined ? "" : text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ================== FIXED CART VALIDATION FUNCTIONS ================== */

async function validateCartItems() {
  try {
    const cart = readCart();
    if (cart.length === 0) return { valid: true, items: [] };

    const currentMenu = await getMenuItems();

    if (!currentMenu || currentMenu.length === 0) {
      return {
        valid: true,
        hasChanges: false,
        hasRemovals: false,
        results: [],
      };
    }

    // Current choice prices (option sets round): a set's price change
    // reaches carts too. A choice that no longer exists keeps its price.
    let optionMap = null;
    if (cart.some((item) => toArray(item.selected_options).length)) {
      try {
        optionMap = await getMenuOptionMap(false);
      } catch {
        optionMap = null;
      }
    }

    const validationResults = [];
    let hasChanges = false;
    let hasRemovals = false;

    cart.forEach((cartItem, index) => {
      let currentItem = null;

      const cartName = normalizeItemName(cartItem.name);
      const cartId = normalizeItemId(cartItem.id);

      // Prefer id match (more stable), fallback to normalized name match
      if (cartId) {
        currentItem = currentMenu.find(
          (item) => normalizeItemId(item.id) === cartId,
        );
      }

      if (!currentItem && cartName) {
        currentItem = currentMenu.find(
          (item) => normalizeItemName(item.title) === cartName,
        );
      }

      if (!currentItem) {
        validationResults.push({
          index,
          name: cartItem.name,
          status: "removed",
          message: "This item is no longer available",
          oldPrice: getCartItemUnitPrice(cartItem),
          newPrice: null,
        });
        hasRemovals = true;
        hasChanges = true;
      } else {
        if (!isMenuItemAvailable(currentItem)) {
          validationResults.push({
            index,
            name: cartItem.name,
            status: "unavailable",
            message: "This item is currently unavailable",
            oldPrice: getCartItemUnitPrice(cartItem),
            newPrice: getCartItemUnitPrice(cartItem),
          });
          hasChanges = true;
          return;
        }

        const currentBasePrice = toMoney(currentItem.price, 0);
        const cartBasePrice = getCartItemBasePrice(cartItem);
        const repriced = repriceCartOptions(
          cartItem,
          optionMap ? optionMap.get(normalizeItemId(currentItem.id)) : null,
        );
        const optionAdjustment = repriced
          ? repriced.adjustment
          : getCartItemOptionAdjustment(cartItem);
        const currentUnitPrice = addMoney(currentBasePrice, optionAdjustment);
        const cartUnitPrice = getCartItemUnitPrice(cartItem);

        if (
          Number.isFinite(currentBasePrice) &&
          Number.isFinite(cartBasePrice) &&
          (moneyToCents(currentBasePrice) !== moneyToCents(cartBasePrice) ||
            (repriced && repriced.changed))
        ) {
          validationResults.push({
            index,
            name: cartItem.name,
            status: "price_changed",
            message: `Price updated from ₦${formatPrice(
              cartUnitPrice,
            )} to ₦${formatPrice(currentUnitPrice)}`,
            oldPrice: cartUnitPrice,
            newPrice: currentUnitPrice,
            newBasePrice: currentBasePrice,
            newSelectedOptions: repriced && repriced.changed ? repriced.options : null,
          });
          hasChanges = true;
        } else {
          validationResults.push({
            index,
            name: cartItem.name,
            status: "valid",
            message: null,
            oldPrice: cartUnitPrice,
            newPrice: !Number.isFinite(currentBasePrice)
              ? cartUnitPrice
              : currentUnitPrice,
            newBasePrice: !Number.isFinite(currentBasePrice)
              ? cartBasePrice
              : currentBasePrice,
          });
        }
      }
    });

    return {
      valid: !hasRemovals,
      hasChanges,
      hasRemovals,
      results: validationResults,
    };
  } catch (error) {
    console.error("Error validating cart:", error);
    return { valid: false, hasChanges: false, hasRemovals: false, results: [] };
  }
}

// The cart line's choices at today's prices. null when it has none.
function repriceCartOptions(cartItem, productGroups) {
  const options = normalizeSelectedOptionGroups(cartItem?.selected_options);
  if (!options.length) return null;
  const groups = toArray(productGroups);
  let changed = false;
  const updated = options.map((group) => {
    const current = groups.find(
      (candidate) => normalizeItemId(candidate.id) === group.group_id,
    );
    return {
      ...group,
      values: group.values.map((value) => {
        const match = current
          ? toArray(current.values).find(
              (candidate) => normalizeItemId(candidate.id) === value.id,
            )
          : null;
        if (!match) return value;
        const price = toMoney(match.price_adjustment, 0);
        if (moneyToCents(price) === moneyToCents(value.price_adjustment)) {
          return value;
        }
        changed = true;
        return { ...value, price_adjustment: price };
      }),
    };
  });
  return {
    changed,
    options: updated,
    adjustment: toMoney(getSelectedOptionsAdjustment(updated), 0),
  };
}

function updateCartWithValidation(validationResults) {
  const cart = readCart();
  let updatedCart = [...cart];
  let changesMade = false;

  validationResults.forEach((result) => {
    const item = updatedCart[result.index];
    if (!item) return;

    if (result.status === "price_changed" && result.newPrice !== null) {
      if (Number.isFinite(Number(result.newBasePrice))) {
        item.base_price = toMoney(result.newBasePrice, 0);
      }
      // New choice prices; configuration_key stays as stored.
      if (Array.isArray(result.newSelectedOptions)) {
        item.selected_options = result.newSelectedOptions;
        item.option_adjustment = getSelectedOptionsAdjustment(
          result.newSelectedOptions,
        );
      }
      item.unit_price = toMoney(result.newPrice, getCartItemUnitPrice(item));
      item.price = item.unit_price;
      changesMade = true;
    }

    if (result.status === "removed" || result.status === "unavailable") {
      if (!item.unavailable) {
        item.unavailable = true;
        changesMade = true;
      }
      return;
    }

    if (item.unavailable) {
      delete item.unavailable;
      changesMade = true;
    }
  });

  if (changesMade) {
    saveCart(updatedCart);
  }

  return updatedCart;
}

function formatOptionPriceAdjustment(adjustment) {
  const value = toMoney(adjustment, 0);
  if (value === 0) return "";
  const prefix = value > 0 ? "+" : "-";
  return ` (${prefix}₦${formatPrice(Math.abs(value))})`;
}

function getOrderItemOptionLines(item) {
  const lines = [];
  const selectedOptions = sortOptionGroupsForDisplay(
    normalizeSelectedOptionGroups(item?.selected_options),
  );

  selectedOptions.forEach((group) => {
    const valueLabel = group.values
      .map(
        (value) =>
          `${value.text ? `${value.text} (${value.name})` : value.name}${formatOptionPriceAdjustment(value.price_adjustment)}`,
      )
      .join(", ");
    lines.push(`${group.group_name}: ${valueLabel}`);
  });

  const customMessage = toSafeString(item?.custom_message).trim();
  if (customMessage) {
    lines.push(`Custom message: ${customMessage}`);
  }

  return lines;
}

function getOrderItemMessageLines(item) {
  const name = toSafeString(item?.name, "Item");
  const unitPrice = toMoney(item?.price, 0);
  const quantity = Math.max(1, Math.floor(parseNumber(item?.qty, 1)));
  const itemTotal = multiplyMoney(unitPrice, quantity);
  const baseLine = `- Product: ${name}`;
  const detailsLine = `  Quantity: ${quantity} | Unit Price: ₦${formatPrice(
    unitPrice,
  )} | Total: ₦${formatPrice(itemTotal)}`;
  // One line per option, in the product's order: "  Size: 8 inch (+₦5,000)".
  const optionLines = getOrderItemOptionLines(item).map((line) => `  ${line}`);
  return [baseLine, ...optionLines, detailsLine];
}

/* ================== NOTIFICATION FUNCTION ================== */
// Storefront toasts, the same family as the add-to-cart card: an opaque
// surface (--background), a soft shadow, a line icon in a round badge and
// the shared close icon. Where they sit (B3, extended):
// - Phones (<=768px): just below the header, every time, so they never
//   cover the header or its cart icon. When the add-to-cart card shows
//   (also below the header) they stack under it (--tb-toast-lift).
// - Desktop: bottom right above the chat launcher, stacked above the card.
// - With the order sheet open (phones) they sit at the top of the screen,
//   off the sheet's send button; the sheet covers the header then.
function ensureToastUi() {
  if (!document.getElementById("tb-toast-style")) {
    const style = document.createElement("style");
    style.id = "tb-toast-style";
    style.textContent = `
      .tb-toast-wrap {
        position: fixed;
        right: 1.1rem;
        bottom: calc(1.1rem + 3.7rem + 0.75rem + var(--tb-toast-lift, 0px));
        z-index: 12000;
        display: grid;
        gap: 0.55rem;
        width: min(22rem, calc(100vw - 1.5rem));
        pointer-events: none;
      }
      .tb-toast {
        --tb-toast-accent: var(--toast-success);
        pointer-events: auto;
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        gap: 0.7rem;
        padding: 0.7rem 0.6rem 0.7rem 0.75rem;
        border-radius: 16px;
        border: 1px solid var(--border);
        background: var(--background);
        color: var(--text);
        box-shadow: var(--shadow-md);
        transform: translate3d(0, 8px, 0);
        opacity: 0;
        transition: transform 200ms var(--ease-soft, ease), opacity 180ms ease;
      }
      .tb-toast.is-visible {
        transform: translate3d(0, 0, 0);
        opacity: 1;
      }
      .tb-toast-icon {
        width: 2rem;
        height: 2rem;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--tb-toast-accent);
        background: color-mix(in srgb, var(--tb-toast-accent) 14%, var(--background));
      }
      .tb-toast-icon .tb-badge-icon {
        width: 1.1rem;
        height: 1.1rem;
      }
      .tb-toast-body {
        font-size: 0.9rem;
        font-weight: 600;
        line-height: 1.35;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .tb-toast-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: none;
        width: 44px;
        height: 44px;
        margin: -0.6rem -0.3rem -0.6rem 0;
        padding: 0;
        border-radius: 999px;
        background: transparent;
        color: var(--text-light);
        cursor: pointer;
        font-size: 1.05rem;
      }
      .tb-toast-close:hover {
        background: var(--primary-soft);
        color: var(--text);
      }
      .tb-toast-close:focus-visible {
        outline: 2px solid var(--primary-strong);
        outline-offset: -2px;
      }
      .tb-toast.has-action {
        grid-template-columns: auto 1fr auto auto;
      }
      .tb-toast-action {
        border: none;
        border-radius: 999px;
        padding: 0.38rem 0.85rem;
        font: inherit;
        font-size: 0.82rem;
        font-weight: 600;
        cursor: pointer;
        background: var(--brand-deep);
        color: var(--on-brand-deep);
      }
      .tb-toast-action:focus-visible {
        outline: 2px solid var(--text);
        outline-offset: 2px;
      }
      /* A long action (My orders' "Put these back in my cart") gets its own
         row under the message: 44px tall, never squeezed at 320px. */
      .tb-toast.has-wide-action {
        grid-template-columns: auto 1fr auto;
      }
      .tb-toast.has-wide-action .tb-toast-action {
        grid-column: 2 / 4;
        grid-row: 2;
        justify-self: start;
        min-height: 44px;
        padding: 0.5rem 1rem;
      }
      .tb-toast-link {
        color: inherit;
        font-weight: 700;
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .tb-toast-link:focus-visible {
        outline: 2px solid var(--text);
        outline-offset: 2px;
        border-radius: 4px;
      }
      .tb-toast-success { --tb-toast-accent: var(--toast-success); }
      .tb-toast-error { --tb-toast-accent: var(--toast-error); }
      .tb-toast-info { --tb-toast-accent: var(--toast-info); }
      .tb-toast-warning { --tb-toast-accent: var(--toast-warning); }
      @media (max-width: 768px) {
        .tb-toast-wrap {
          top: calc(
            var(--site-header-h) + 0.5rem + env(safe-area-inset-top, 0px) +
              var(--tb-toast-lift, 0px)
          );
          bottom: auto;
          left: 0.75rem;
          right: 0.75rem;
          width: auto;
        }
        .tb-toast {
          transform: translate3d(0, -8px, 0);
        }
        .tb-toast.is-visible {
          transform: translate3d(0, 0, 0);
        }
        body.tb-order-sheet-open .tb-toast-wrap {
          top: calc(0.8rem + env(safe-area-inset-top, 0px));
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .tb-toast,
        .tb-toast.is-visible {
          transition: opacity 160ms ease;
          transform: none;
        }
      }
    `;
    document.head.appendChild(style);
  }

  let wrap = document.getElementById("tb-toast-wrap");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "tb-toast-wrap";
    wrap.className = "tb-toast-wrap";
    wrap.setAttribute("aria-live", "polite");
    wrap.setAttribute("aria-atomic", "false");
    document.body.appendChild(wrap);
  }
  return wrap;
}

// options (optional): { actionLabel, onAction, duration, icon, link,
// onDismiss }. An action adds a button after the message (used by the
// update toast) and, unless duration says otherwise, keeps the toast up
// until dismissed or used. link {href, label} adds a same-site link after
// the message; onDismiss runs once when the toast closes (any way).
// icon picks the badge ("check", "trash", "info", "warning"); by default it
// follows the type.
function showNotification(message, type = "success", options = null) {
  const wrap = ensureToastUi();
  const normalizedType = ["success", "error", "info", "warning"].includes(type)
    ? type
    : "info";
  const iconMap = {
    success: "check",
    error: "warning",
    info: "info",
    warning: "warning",
  };
  const iconKind =
    options && Object.prototype.hasOwnProperty.call(TB_BADGE_ICON_PATHS, options.icon)
      ? options.icon
      : iconMap[normalizedType];
  const toast = document.createElement("article");
  toast.className = `tb-toast tb-toast-${normalizedType}`;
  toast.setAttribute("role", normalizedType === "error" ? "alert" : "status");
  const toastIcon = document.createElement("span");
  toastIcon.className = "tb-toast-icon";
  toastIcon.setAttribute("aria-hidden", "true");
  toastIcon.appendChild(tbBadgeIcon(iconKind));
  const toastBody = document.createElement("div");
  toastBody.className = "tb-toast-body";
  toastBody.textContent = toSafeString(message, "Done.");
  const link = options && options.link;
  if (link && /^[A-Za-z0-9_-]+\.html([?#][^\s]*)?$/.test(toSafeString(link.href))) {
    const anchor = document.createElement("a");
    anchor.className = "tb-toast-link";
    anchor.href = link.href;
    anchor.textContent = toSafeString(link.label, "Open");
    toastBody.append(" ", anchor);
  }
  const toastClose = document.createElement("button");
  toastClose.type = "button";
  toastClose.className = "tb-toast-close";
  toastClose.setAttribute("aria-label", "Dismiss notification");
  toastClose.appendChild(tbIcon("xmark"));
  toast.append(toastIcon, toastBody, toastClose);
  const actionLabel = options && toSafeString(options.actionLabel, "");
  const onAction = options && options.onAction;
  if (actionLabel && typeof onAction === "function") {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "tb-toast-action";
    actionBtn.textContent = actionLabel;
    actionBtn.addEventListener("click", () => {
      actionBtn.disabled = true;
      try {
        onAction();
      } catch {}
    });
    toast.classList.add("has-action");
    if (actionLabel.length > 14) toast.classList.add("has-wide-action");
    toast.insertBefore(actionBtn, toast.querySelector(".tb-toast-close"));
  }
  wrap.appendChild(toast);
  // B3: the chat launcher steps aside on phones while a toast shows.
  const syncToastOpen = () => {
    const isPhone =
      window.matchMedia && window.matchMedia("(max-width: 768px)").matches;
    document.documentElement.classList.toggle(
      "tb-toast-open",
      isPhone && Boolean(wrap.querySelector(".tb-toast")),
    );
  };
  syncToastOpen();

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    if (options && typeof options.onDismiss === "function") {
      try {
        options.onDismiss();
      } catch {}
    }
    toast.classList.remove("is-visible");
    setTimeout(() => {
      toast.remove();
      syncToastOpen();
    }, 200);
  };

  toast.querySelector(".tb-toast-close")?.addEventListener("click", dismiss, {
    once: true,
  });

  requestAnimationFrame(() => {
    toast.classList.add("is-visible");
  });

  const timeoutByType = {
    success: 2600,
    info: 3200,
    warning: 3600,
    error: 4600,
  };
  const hasAction = toast.classList.contains("has-action");
  const duration =
    options && Number(options.duration) > 0
      ? Number(options.duration)
      : hasAction
        ? 0
        : timeoutByType[normalizedType] || 3000;
  if (duration > 0) setTimeout(dismiss, duration);
}

/* ================== ADD-TO-CART CARD ================== */
// One small card for "it's in your cart": a check badge, thumbnail, name,
// options and how many of that line are in the cart, View cart / Keep
// shopping. A new add refreshes the same card (never a stack). Always in the
// same place: phones just below the header, desktop bottom right. Hides
// after CART_CARD_MS unless hovered, focused or touched; on phones a swipe
// up or sideways flicks it away. Screen readers hear one polite line from a
// separate status node, not the whole card. Everything from the cart entry
// goes in through textContent / img.src.
const CART_CARD_MS = 2500;
const cartCardState = {
  root: null,
  status: null,
  timer: 0,
  hideTimer: 0,
  hovered: false,
  pressed: false,
  imageToken: 0,
  opener: null, // what had focus when the card appeared (focus goes back)
};

function cartCardReducedMotion() {
  return Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
}

function ensureCartCard() {
  if (cartCardState.root && document.body.contains(cartCardState.root)) {
    return cartCardState.root;
  }
  const root = document.createElement("div");
  root.id = "tb-cart-card";
  root.className = "tb-cart-card";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Added to your cart");
  root.hidden = true;

  // Fixed-size box: the placeholder shows until the new photo has loaded.
  const media = document.createElement("div");
  media.className = "tb-cart-card__media is-loading";
  const thumb = document.createElement("img");
  thumb.className = "tb-cart-card__thumb";
  thumb.alt = "";
  thumb.width = 56;
  thumb.height = 56;
  thumb.decoding = "async";
  media.appendChild(thumb);

  const text = document.createElement("div");
  text.className = "tb-cart-card__text";
  const line = document.createElement("p");
  line.className = "tb-cart-card__line";
  const badge = document.createElement("span");
  badge.className = "tb-cart-card__badge";
  badge.setAttribute("aria-hidden", "true");
  badge.appendChild(tbBadgeIcon("check"));
  line.append(badge, "Added to your cart");
  const name = document.createElement("p");
  name.className = "tb-cart-card__name";
  const meta = document.createElement("p");
  meta.className = "tb-cart-card__meta";
  text.append(line, name, meta);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "tb-cart-card__close";
  close.setAttribute("aria-label", "Dismiss");
  close.appendChild(tbIcon("xmark"));

  const actions = document.createElement("div");
  actions.className = "tb-cart-card__actions";
  const view = document.createElement("a");
  view.className = "tb-cart-card__view";
  view.href = "order.html";
  view.textContent = "View cart";
  const keep = document.createElement("button");
  keep.type = "button";
  keep.className = "tb-cart-card__keep";
  keep.textContent = "Keep shopping";
  actions.append(view, keep);

  root.append(media, text, close, actions);
  document.body.appendChild(root);

  const settleImage = (token) => {
    if (token !== cartCardState.imageToken) return;
    media.classList.remove("is-loading");
  };
  thumb.addEventListener("load", () => settleImage(Number(thumb.dataset.token)));
  thumb.addEventListener("error", () => {
    const token = Number(thumb.dataset.token);
    if (token !== cartCardState.imageToken) return;
    if (thumb.getAttribute("src") !== CART_ROW_PLACEHOLDER_IMAGE) {
      thumb.src = CART_ROW_PLACEHOLDER_IMAGE;
    } else {
      settleImage(token);
    }
  });

  view.addEventListener("click", () => hideCartCard());
  keep.addEventListener("click", () => hideCartCard());
  close.addEventListener("click", () => hideCartCard());
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideCartCard();
  });
  root.addEventListener("mouseenter", () => {
    cartCardState.hovered = true;
    clearTimeout(cartCardState.timer);
  });
  root.addEventListener("mouseleave", () => {
    cartCardState.hovered = false;
    resumeCartCardTimer();
  });
  root.addEventListener("focusin", () => clearTimeout(cartCardState.timer));
  root.addEventListener("focusout", (event) => {
    if (root.contains(event.relatedTarget)) return;
    // Focus leaves after the card closes too; only a visible card restarts.
    setTimeout(resumeCartCardTimer, 0);
  });
  bindCartCardSwipe(root);

  if (!cartCardState.status || !document.body.contains(cartCardState.status)) {
    const status = document.createElement("p");
    status.id = "tb-cart-card-status";
    status.className = "storefront-sr-only";
    status.setAttribute("role", "status");
    document.body.appendChild(status);
    cartCardState.status = status;
  }
  cartCardState.root = root;
  return root;
}

// Restart the hide timer unless the card is hovered, pressed or focused.
function resumeCartCardTimer() {
  const root = cartCardState.root;
  if (!root || root.hidden || !root.classList.contains("is-visible")) return;
  if (cartCardState.hovered || cartCardState.pressed) return;
  if (root.contains(document.activeElement)) return;
  startCartCardTimer();
}

// Phones: press pauses the timer; a drag up or sideways follows the finger
// and flicks the card away past a threshold (or on a quick flick), else it
// springs back. A press that barely moves is a tap and changes nothing, so
// View cart / Keep shopping / close still work. Reduced motion: no follow,
// a swipe past the threshold just fades it out.
function bindCartCardSwipe(root) {
  const phoneQuery = window.matchMedia
    ? window.matchMedia("(max-width: 768px)")
    : null;
  let drag = null;

  const reset = () => {
    root.classList.remove("is-dragging");
    root.style.removeProperty("transform");
    root.style.removeProperty("opacity");
  };

  root.addEventListener("pointerdown", (event) => {
    cartCardState.pressed = true;
    clearTimeout(cartCardState.timer);
    if (event.pointerType === "mouse" || !(phoneQuery && phoneQuery.matches)) return;
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: performance.now(),
      dx: 0,
      dy: 0,
      moving: false,
      lastX: event.clientX,
      lastY: event.clientY,
      lastT: performance.now(),
      vx: 0,
      vy: 0,
    };
  });

  root.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const now = performance.now();
    drag.dx = event.clientX - drag.x;
    drag.dy = Math.min(0, event.clientY - drag.y);
    const dt = Math.max(1, now - drag.lastT);
    drag.vx = (event.clientX - drag.lastX) / dt;
    drag.vy = (event.clientY - drag.lastY) / dt;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.lastT = now;
    if (!drag.moving && Math.hypot(drag.dx, drag.dy) < 8) return;
    if (!drag.moving) {
      drag.moving = true;
      try {
        root.setPointerCapture(drag.id);
      } catch {}
    }
    if (cartCardReducedMotion()) return;
    root.classList.add("is-dragging");
    const travel = Math.max(Math.abs(drag.dx), Math.abs(drag.dy) * 1.6);
    root.style.transform = `translate3d(${drag.dx}px, ${drag.dy}px, 0)`;
    root.style.opacity = String(Math.max(0.2, 1 - travel / 220));
  });

  const finish = (event) => {
    cartCardState.pressed = false;
    const current = drag;
    drag = null;
    if (!current || event.pointerId !== current.id || !current.moving) {
      resumeCartCardTimer();
      return;
    }
    const flickX = Math.abs(current.vx) > 0.5 && Math.abs(current.dx) > 16;
    const flickUp = current.vy < -0.5 && current.dy < -12;
    const sideways = Math.abs(current.dx) >= 60 || flickX;
    const upward = current.dy <= -40 || flickUp;
    if (event.type !== "pointercancel" && (sideways || upward)) {
      if (cartCardReducedMotion()) {
        reset();
        hideCartCard();
        return;
      }
      root.classList.remove("is-dragging");
      const width = window.innerWidth || 400;
      const toX = sideways ? Math.sign(current.dx || current.vx || 1) * width : current.dx;
      const toY = sideways && !upward ? current.dy : -(root.offsetHeight + 120);
      root.style.transform = `translate3d(${toX}px, ${toY}px, 0)`;
      root.style.opacity = "0";
      hideCartCard({ swiped: true });
      return;
    }
    // Spring back.
    reset();
    resumeCartCardTimer();
  };
  root.addEventListener("pointerup", finish);
  root.addEventListener("pointercancel", finish);
}

function startCartCardTimer() {
  clearTimeout(cartCardState.timer);
  cartCardState.timer = setTimeout(hideCartCard, CART_CARD_MS);
}

function hideCartCard(options = null) {
  const root = cartCardState.root;
  clearTimeout(cartCardState.timer);
  if (!root || root.hidden) return;
  // Focus inside a card that is going away would be lost: hand it back to
  // what had it before the card (the add button), else just let it go.
  if (root.contains(document.activeElement)) {
    const opener = cartCardState.opener;
    try {
      if (opener && opener.isConnected && !opener.disabled) {
        opener.focus({ preventScroll: true });
      } else {
        document.activeElement.blur();
      }
    } catch {}
  }
  cartCardState.opener = null;
  cartCardState.hovered = false;
  cartCardState.pressed = false;
  root.classList.remove("is-visible");
  document.documentElement.classList.remove("tb-cart-card-open");
  document.documentElement.style.removeProperty("--tb-toast-lift");
  clearTimeout(cartCardState.hideTimer);
  cartCardState.hideTimer = setTimeout(
    () => {
      if (!root.classList.contains("is-visible")) {
        root.hidden = true;
        root.classList.remove("is-dragging");
        root.style.removeProperty("transform");
        root.style.removeProperty("opacity");
      }
    },
    options && options.swiped ? 260 : 220,
  );
}

function describeCartEntryOptions(entry) {
  const parts = [];
  normalizeSelectedOptionGroups(entry?.selected_options).forEach((group) => {
    group.values.forEach((value) => {
      parts.push(value.text ? `${value.name}: ${value.text}` : value.name);
    });
  });
  return parts;
}

// How many of this line (same configuration_key) the cart holds now, so the
// card says what the cart says.
function cartLineQuantity(entry) {
  const key = toSafeString(entry?.configuration_key);
  const line = key ? readCart().find((item) => item.configuration_key === key) : null;
  return Math.max(1, Math.trunc(parseNumber(line ? line.quantity : entry?.quantity, 1)));
}

// trigger (optional, unused since the card always sits in one place) kept
// so callers need not change.
function showCartAddedCard(entry, trigger = null) {
  if (!entry) return;
  const root = ensureCartCard();
  const focused = document.activeElement;
  if (focused && focused !== document.body && !root.contains(focused)) {
    cartCardState.opener = focused;
  } else if (trigger && trigger.focus && !root.contains(trigger)) {
    cartCardState.opener = trigger;
  }
  const name = toSafeString(entry.name, "Your treat");
  const added = Math.max(1, Math.trunc(parseNumber(entry.quantity, 1)));
  const inCart = cartLineQuantity(entry);
  const options = describeCartEntryOptions(entry);

  // Hide the old photo before the new one: placeholder until it loads.
  const media = root.querySelector(".tb-cart-card__media");
  const thumb = root.querySelector(".tb-cart-card__thumb");
  cartCardState.imageToken += 1;
  const token = cartCardState.imageToken;
  media.classList.add("is-loading");
  thumb.removeAttribute("src");
  thumb.dataset.token = String(token);
  thumb.src = resolveImageForDisplay(entry.image, CART_ROW_PLACEHOLDER_IMAGE);
  if (thumb.complete && thumb.naturalWidth > 0) media.classList.remove("is-loading");

  root.querySelector(".tb-cart-card__name").textContent = name;
  root.querySelector(".tb-cart-card__meta").textContent = [
    ...options,
    `${inCart} in your cart`,
  ].join(" · ");

  clearTimeout(cartCardState.hideTimer);
  root.classList.remove("is-dragging");
  root.style.removeProperty("transform");
  root.style.removeProperty("opacity");
  root.hidden = false;
  const html = document.documentElement;
  html.classList.add("tb-cart-card-open");
  // Toasts stack past the card (under it on phones, above it on desktop).
  html.style.setProperty(
    "--tb-toast-lift",
    `${Math.ceil(root.getBoundingClientRect().height) + 8}px`,
  );

  requestAnimationFrame(() => root.classList.add("is-visible"));

  // Clear, then set a frame later, so the same line is announced again.
  const status = cartCardState.status;
  if (status) {
    status.textContent = "";
    const qtyText = added > 1 ? `${added} of ` : "";
    setTimeout(() => {
      status.textContent = `Added ${qtyText}${name} to your cart.`;
    }, 60);
  }

  if (!cartCardState.hovered && !cartCardState.pressed && !root.contains(document.activeElement)) {
    startCartCardTimer();
  }
}

/* ================== BULLETPROOF NAV HIGHLIGHT ================== */
(function highlightNav() {
  // Skip navigation highlighting on admin pages
  if (
    window.location.pathname.includes("admin") ||
    document.querySelector(".admin-dashboard") ||
    document.querySelector(".admin-login-container")
  ) {
    debugLog("Skipping nav highlight on admin page");
    return;
  }

  const navLinks = document.querySelectorAll("nav a");

  // Get current location info
  const loc = {
    href: window.location.href.toLowerCase(),
    pathname: window.location.pathname.toLowerCase(),
    hostname: window.location.hostname,
  };

  // Determine if we're local or online
  const isLocal =
    loc.hostname === "localhost" || loc.href.startsWith("file://");

  // Parse current page
  let currentPage = loc.pathname.split("/").pop() || "index";
  currentPage = currentPage.replace(/\.(html|htm)$/, "").split("?")[0];
  if (currentPage === "") currentPage = "index";

  debugLog(
    `Nav Debug: Current page="${currentPage}", Path="${loc.pathname}", Local=${isLocal}`,
  );

  navLinks.forEach((link, index) => {
    const href = link.getAttribute("href");
    if (!href) return;
    // Header category / Deals links: TBHeaderNav marks the current one
    // (is-active + aria-current). By page alone every index.html?… link
    // would look current here.
    if (link.hasAttribute("data-nav-key")) {
      link.classList.remove("active");
      return;
    }

    // Parse link page
    let linkPage = href.split("/").pop() || "index";
    linkPage = linkPage.replace(/\.(html|htm)$/, "").split("?")[0];
    if (linkPage === "") linkPage = "index";

    // Reset
    link.classList.remove("active");

    // LOGIC THAT WORKS EVERYWHERE:

    // 1. Home page check
    if (linkPage === "index" && currentPage === "index") {
      link.classList.add("active");
      debugLog(`Link ${index} (${href}) activated as HOME`);
      return;
    }

    // 2. Direct match
    if (linkPage === currentPage && linkPage !== "index") {
      link.classList.add("active");
      debugLog(`Link ${index} (${href}) activated as DIRECT MATCH`);
      return;
    }

    // 3. For online (Netlify) - check if current path contains page name
    if (!isLocal && loc.pathname.includes(linkPage) && linkPage !== "index") {
      link.classList.add("active");
      debugLog(`Link ${index} (${href}) activated as PATH CONTAINS`);
      return;
    }

    // 4. For local - check full path
    if (isLocal && loc.href.endsWith(href)) {
      link.classList.add("active");
      debugLog(`Link ${index} (${href}) activated as LOCAL MATCH`);
      return;
    }

    debugLog(`Link ${index} (${href}) NOT activated`);
  });

  debugLog("--- Navigation Highlight Complete ---");
})();

/* ================== FIXED CART COUNT - NO ZERO FLASH ================== */
function refreshCartCount() {
  const countEls = document.querySelectorAll("#cart-count");
  const cart = readCart();
  const totalItems = cart.reduce(
    (sum, item) =>
      sum + Math.max(1, Math.floor(parseNumber(item?.quantity, 1))),
    0,
  );

  // The link's aria-label replaces its text for screen readers, so the
  // count goes in the label too.
  const cartLabel =
    totalItems > 0
      ? `Cart, ${totalItems} ${totalItems === 1 ? "item" : "items"}`
      : "Cart, empty";
  document.querySelectorAll("a.cart-link").forEach((link) => {
    link.setAttribute("aria-label", cartLabel);
  });

  countEls.forEach((el) => {
    el.textContent = totalItems;
    el.setAttribute("data-count", String(totalItems));

    // FIX: Hide immediately if zero
    if (totalItems === 0) {
      el.style.display = "none";
    } else {
      el.style.display = "inline-block";
    }
  });
}

/* ================== PRODUCT CONFIGURATOR ================== */
const productConfiguratorState = {
  isOpen: false,
  activeItem: null,
  groups: [],
  quantity: 1,
  selectedSingle: new Map(),
  selectedMultiple: new Map(),
  // groupId -> what the customer typed for an "Other (tell us)" choice
  customText: new Map(),
};
// The configurator renders on two surfaces: the modal (#product-configurator)
// and the inline panel on product.html. Both share productConfiguratorState.
// productConfiguratorDom is the ACTIVE surface; the modal is cached apart.
let productConfiguratorDom = null;
let productConfiguratorModalDom = null;
let productConfiguratorEscapeHandler = null;

function ensureProductConfiguratorStyles() {
  if (document.getElementById("product-configurator-styles")) return;

  const style = document.createElement("style");
  style.id = "product-configurator-styles";
  style.textContent = `
    .menu-item-meta {
      margin-top: 0.85rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.8rem;
    }
    .menu-item-cta {
      font-size: 0.82rem;
      font-weight: 700;
      letter-spacing: 0.01em;
      color: var(--primary);
    }
    /* Closed = not rendered at all (R-1 follow-up): on Android the fixed
       layer can lag the collapsing toolbar, and a sheet that was only
       translated below the edge peeked in (cream top + its shadow).
       visibility flips after the closing slide (280ms). */
    .product-configurator {
      position: fixed;
      inset: 0;
      z-index: 5000;
      pointer-events: none;
      visibility: hidden;
      transition: visibility 0s linear 300ms;
    }
    .product-configurator.visible {
      pointer-events: auto;
      visibility: visible;
      transition-delay: 0s;
    }
    .product-configurator .pc-backdrop {
      position: absolute;
      inset: 0;
      background: var(--tb-backdrop, rgba(18, 15, 10, 0.56));
      opacity: 0;
      transition: opacity 220ms ease;
    }
    .product-configurator .pc-panel {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      background: var(--background);
      color: var(--text);
      /* Past the edge by its shadow and the safe area too. */
      transform: translateY(calc(100% + 4rem + env(safe-area-inset-bottom, 0px)));
      transition: transform 280ms cubic-bezier(0.2, 0.9, 0.3, 1);
      border-radius: 22px 22px 0 0;
      overflow: hidden;
      box-shadow: 0 -22px 44px rgba(0, 0, 0, 0.2);
    }
    .product-configurator.visible .pc-backdrop {
      opacity: 1;
    }
    .product-configurator.visible .pc-panel {
      transform: translateY(0);
    }
    .pc-header {
      position: sticky;
      top: 0;
      z-index: 2;
      display: flex;
      justify-content: flex-end;
      padding: 0.8rem 1rem 0.2rem;
      background: var(--background);
      border-bottom: 1px solid var(--border);
    }
    .pc-close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      padding: 0;
      border-radius: 50%;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-size: 1rem;
      cursor: pointer;
    }
    .pc-scroll {
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      padding: 0 1rem 7.25rem;
    }
    .pc-image-wrap img {
      width: 100%;
      height: auto;
      border-radius: 16px;
      object-fit: cover;
      aspect-ratio: 1.2/1;
    }
    .pc-title {
      margin: 0.9rem 0 0.25rem;
      font-size: 1.45rem;
      line-height: 1.15;
    }
    .pc-description {
      margin: 0;
      color: var(--text-light);
    }
    .pc-price-row {
      margin-top: 0.75rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.8rem;
      font-weight: 700;
    }
    .pc-options {
      margin-top: 1rem;
      display: grid;
      gap: 0.95rem;
    }
    .pc-group {
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 0.8rem;
      background: var(--surface);
    }
    .pc-group-head {
      margin-bottom: 0.6rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.6rem;
      font-size: 0.9rem;
      font-weight: 600;
    }
    .pc-required {
      font-size: 0.74rem;
      font-weight: 700;
      /* --accent-text: the theme colour that holds as text (--primary was
         2.87:1 in Halloween). */
      color: var(--accent-text);
      text-transform: uppercase;
    }
    /* Option sets round: chips. Native radios/checkboxes stay in the
       label (keyboard + screen readers), visually replaced by the chip. */
    .pc-group {
      margin: 0;
      min-width: 0;
    }
    .pc-group-head {
      float: left;
      width: 100%;
      padding: 0;
    }
    .pc-group-head + * {
      clear: both;
    }
    .pc-group-name {
      color: var(--text);
    }
    .pc-optional-hint {
      font-size: 0.74rem;
      font-weight: 600;
      color: var(--text-light);
    }
    .pc-chip-list {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .pc-chip {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      min-height: 44px;
      padding: 0.5rem 0.9rem;
      border: 1.5px solid var(--border-strong, var(--border));
      border-radius: 999px;
      background: var(--background);
      color: var(--text);
      font-size: 0.92rem;
      line-height: 1.2;
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .pc-chip-input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
    .pc-chip:hover {
      border-color: var(--primary);
    }
    .pc-chip:has(.pc-chip-input:checked) {
      border-color: var(--primary);
      background: color-mix(in srgb, var(--primary) 12%, var(--background));
      font-weight: 700;
    }
    .pc-chip:has(.pc-chip-input:focus-visible) {
      outline: 3px solid var(--accent-text, var(--primary));
      outline-offset: 2px;
    }
    .pc-chip-dot {
      width: 1.1rem;
      height: 1.1rem;
      flex: none;
      border-radius: 50%;
      background: var(--pc-swatch);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 25%, transparent);
    }
    .pc-chip-price {
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--text-light);
      white-space: nowrap;
    }
    .pc-group.is-missing {
      border-color: var(--danger, var(--primary));
    }
    .pc-other-text {
      margin-top: 0.7rem;
      display: grid;
      gap: 0.35rem;
    }
    .pc-other-text[hidden] {
      display: none;
    }
    .pc-other-text label {
      font-size: 0.86rem;
      font-weight: 600;
    }
    .pc-other-input {
      width: 100%;
      min-height: 44px;
      padding: 0.55rem 0.75rem;
      border: 1px solid var(--border-strong, var(--border));
      border-radius: 10px;
      background: var(--background);
      color: var(--text);
      font: inherit;
    }
    .pc-other-input[aria-invalid="true"] {
      border-color: var(--danger, var(--primary));
    }
    .pc-custom-msg {
      margin-top: 1rem;
      display: grid;
      gap: 0.45rem;
    }
    .pc-custom-msg label {
      font-weight: 600;
      font-size: 0.92rem;
    }
    .pc-custom-msg textarea {
      width: 100%;
      min-height: 88px;
      resize: vertical;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      padding: 0.65rem 0.75rem;
      font: inherit;
    }
    .pc-footer {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      background: var(--background);
      border-top: 1px solid var(--border);
      padding: 0.7rem 1rem 1rem;
      display: grid;
      gap: 0.62rem;
    }
    .pc-total-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      font-weight: 700;
    }
    .pc-qty-wrap {
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }
    .pc-qty-btn {
      /* 44px touch targets (launch audit). */
      width: 44px;
      height: 44px;
      font-size: 1.15rem;
      line-height: 1;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-weight: 700;
      cursor: pointer;
    }
    .pc-qty-btn[aria-disabled="true"] {
      opacity: 0.4;
      cursor: default;
    }
    .pc-qty-value {
      min-width: 2.1rem;
      text-align: center;
      font-weight: 700;
    }
    .pc-action-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.55rem;
    }
    .pc-action-btn {
      border: none;
      border-radius: 10px;
      padding: 0.72rem 0.75rem;
      font-weight: 700;
      cursor: pointer;
    }
    .pc-action-btn.add {
      background: var(--action-secondary, var(--secondary));
      color: var(--on-action-secondary, #fff);
    }
    .pc-action-btn.order {
      background: var(--primary);
      color: var(--on-primary, #fff);
    }
    .pc-error-note {
      min-height: 1.05rem;
      font-size: 0.86rem;
      font-weight: 600;
      color: var(--danger, #d9534f);
    }
    body.product-configurator-open {
      overflow: hidden;
    }
    .summary-option {
      margin: 0.15rem 0 0.35rem 0.25rem;
      padding-left: 0.6rem;
      border-left: 2px solid var(--border);
      color: var(--text-light);
      font-size: 0.84rem;
    }
    .cart-option-lines {
      margin: 0.4rem 0 0.5rem;
      padding-left: 0.75rem;
      color: var(--text-light);
      font-size: 0.86rem;
      list-style: disc;
    }
    @media (min-width: 992px) {
      .product-configurator .pc-panel {
        left: auto;
        width: min(560px, 92vw);
        border-radius: 20px 0 0 20px;
        transform: translateX(100%);
        box-shadow: -14px 0 32px rgba(0, 0, 0, 0.24);
      }
      .product-configurator.visible .pc-panel {
        transform: translateX(0);
      }
    }
  `;
  document.head.appendChild(style);
}

// Static markup only (no database values). Parts carry data-pc="..." so the
// modal and an inline panel can coexist without clashing ids.
function buildConfiguratorMarkup(mode = "modal") {
  if (mode === "inline") {
    return `
      <div class="pc-options pc-inline-options" data-pc="options"></div>
      <div class="pc-custom-msg">
        <label for="pdp-custom-message">Message on the cake <span class="pc-optional">(optional)</span></label>
        <textarea id="pdp-custom-message" data-pc="customMessage" maxlength="160" placeholder="e.g. Happy Birthday Ada"></textarea>
      </div>
      <div class="pc-total-row">
        <div class="pc-qty-wrap">
          <button type="button" class="pc-qty-btn" data-pc="qtyMinus" aria-label="Decrease quantity">−</button>
          <span class="pc-qty-value" data-pc="qtyValue" aria-live="polite">1</span>
          <button type="button" class="pc-qty-btn" data-pc="qtyPlus" aria-label="Increase quantity">+</button>
        </div>
        <div class="pc-total"><span class="pc-total-label">Total</span> <span class="pc-total-price" data-pc="totalPrice">₦0</span></div>
      </div>
      <div class="pc-error-note" data-pc="errorNote" aria-live="polite"></div>
      <div class="pc-action-row">
        <button type="button" class="pc-action-btn add" data-pc="addToCart">Add to cart<span class="pc-add-price"> · <span data-pc="addPrice">₦0</span></span></button>
        <button type="button" class="pc-action-btn order" data-pc="orderNow">Order now</button>
      </div>
    `;
  }

  return `
    <div class="pc-backdrop" data-pc-close="true"></div>
    <div class="pc-panel" role="dialog" aria-modal="true" aria-labelledby="pc-title" aria-label="Product options">
      <div class="pc-header">
        <button type="button" class="pc-close" data-pc-close="true" aria-label="Close configurator">${tbIconMarkup("xmark")}</button>
      </div>
      <div class="pc-scroll">
        <div class="pc-image-wrap">
          <img id="pc-image" data-pc="image" src="" alt="" width="600" height="500" loading="lazy" decoding="async" />
        </div>
        <h2 id="pc-title" class="pc-title" data-pc="title"></h2>
        <p id="pc-description" class="pc-description" data-pc="description"></p>
        <div class="pc-price-row">
          <span>Base price</span>
          <strong id="pc-base-price" data-pc="basePrice"></strong>
        </div>
        <div id="pc-options" class="pc-options" data-pc="options"></div>
        <div class="pc-custom-msg">
          <label for="pc-custom-message">Custom Message (Optional)</label>
          <textarea id="pc-custom-message" data-pc="customMessage" maxlength="160" placeholder="Write a custom cake message or instructions"></textarea>
        </div>
      </div>
      <div class="pc-footer">
        <div class="pc-total-row">
          <div class="pc-qty-wrap">
            <button type="button" class="pc-qty-btn" id="pc-qty-minus" data-pc="qtyMinus" aria-label="Decrease quantity">-</button>
            <span class="pc-qty-value" id="pc-qty-value" data-pc="qtyValue">1</span>
            <button type="button" class="pc-qty-btn" id="pc-qty-plus" data-pc="qtyPlus" aria-label="Increase quantity">+</button>
          </div>
          <div id="pc-total-price" data-pc="totalPrice">₦0</div>
        </div>
        <div id="pc-error-note" class="pc-error-note" data-pc="errorNote" aria-live="polite"></div>
        <div class="pc-action-row">
          <button type="button" class="pc-action-btn add" id="pc-add-cart" data-pc="addToCart">Add to Cart</button>
          <button type="button" class="pc-action-btn order" id="pc-order-now" data-pc="orderNow">Order Now</button>
        </div>
      </div>
    </div>
  `;
}

// Wires a configurator surface to the shared state. Listeners read
// productConfiguratorState, so they work for whichever surface is active.
// mode "modal": has a close control. mode "inline": never closes;
// onAdded(entry) runs after an add to cart.
function bindConfiguratorSurface(root, options = {}) {
  const mode = options.mode === "inline" ? "inline" : "modal";
  const part = (name) => root.querySelector(`[data-pc="${name}"]`);
  const dom = {
    root,
    mode,
    onAdded: typeof options.onAdded === "function" ? options.onAdded : null,
    image: part("image"),
    title: part("title"),
    description: part("description"),
    basePrice: part("basePrice"),
    options: part("options"),
    customMessage: part("customMessage"),
    qtyValue: part("qtyValue"),
    totalPrice: part("totalPrice"),
    addPrice: part("addPrice"), // inline only: "Add to cart · ₦X" on PC
    errorNote: part("errorNote"),
    qtyMinus: part("qtyMinus"),
    qtyPlus: part("qtyPlus"),
    addToCart: part("addToCart"),
    orderNow: part("orderNow"),
  };

  if (root.dataset.pcBound === "true") return dom;
  root.dataset.pcBound = "true";

  if (mode === "modal") {
    root.addEventListener("click", (event) => {
      if (event.target.closest("[data-pc-close='true']")) {
        closeProductConfigurator();
      }
    });
  }

  dom.qtyMinus.addEventListener("click", () => {
    productConfiguratorState.quantity = Math.max(
      1,
      productConfiguratorState.quantity - 1,
    );
    renderConfiguratorTotals();
  });

  dom.qtyPlus.addEventListener("click", () => {
    productConfiguratorState.quantity += 1;
    renderConfiguratorTotals();
  });

  dom.options.addEventListener(
    "pointerdown",
    (event) => {
      // The chip (label) is what gets pressed; look up its radio.
      const chip =
        event.target instanceof Element ? event.target.closest(".pc-chip") : null;
      const target =
        event.target instanceof HTMLInputElement
          ? event.target
          : chip?.querySelector("input");
      if (!(target instanceof HTMLInputElement) || target.type !== "radio") {
        return;
      }

      const groupId = normalizeItemId(target.dataset.groupId);
      const group = productConfiguratorState.groups.find(
        (item) => item.id === groupId,
      );
      if (!group || group.required) return;

      target.dataset.wasCheckedBefore = target.checked ? "true" : "false";
    },
    { passive: true },
  );

  dom.options.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "radio") {
      return;
    }

    const groupId = normalizeItemId(target.dataset.groupId);
    const group = productConfiguratorState.groups.find(
      (item) => item.id === groupId,
    );
    if (!group || group.required) return;

    const wasCheckedBefore = target.dataset.wasCheckedBefore === "true";
    target.dataset.wasCheckedBefore = target.checked ? "true" : "false";
    if (!wasCheckedBefore) return;

    event.preventDefault();
    target.checked = false;
    productConfiguratorState.selectedSingle.delete(groupId);
    requestAnimationFrame(() => {
      target.checked = false;
    });
    syncConfiguratorOtherField(groupId);
    renderConfiguratorTotals();
  });

  // "Other (tell us)" answers.
  dom.options.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.dataset.otherFor) return;
    productConfiguratorState.customText.set(
      target.dataset.otherFor,
      target.value.slice(0, OPTION_TEXT_MAX),
    );
    target.closest(".pc-group")?.classList.remove("is-missing");
    target.removeAttribute("aria-invalid");
    if (target.value.trim()) setConfiguratorError("");
  });

  dom.options.addEventListener("change", (event) => {
    const target = event.target;
    if (!target || !target.name || target.dataset.otherFor) return;
    target.closest(".pc-group")?.classList.remove("is-missing");

    const groupId = normalizeItemId(target.dataset.groupId);
    if (!groupId) return;
    const group = productConfiguratorState.groups.find(
      (item) => item.id === groupId,
    );
    if (!group) return;

    if (group.type === "single") {
      if (target.checked) {
        productConfiguratorState.selectedSingle.set(
          groupId,
          normalizeItemId(target.value),
        );
      } else {
        productConfiguratorState.selectedSingle.delete(groupId);
      }
      syncConfiguratorOtherField(groupId);
      renderConfiguratorTotals();
      return;
    }

    const currentSelection =
      productConfiguratorState.selectedMultiple.get(groupId) || new Set();
    const valueId = normalizeItemId(target.value);
    if (target.checked) {
      const maxSelections = parseNumber(group.max_selections, null);
      if (
        Number.isFinite(maxSelections) &&
        currentSelection.size >= maxSelections
      ) {
        target.checked = false;
        setConfiguratorError(
          `Maximum ${maxSelections} selections for ${group.name}.`,
        );
        return;
      }
      currentSelection.add(valueId);
    } else {
      currentSelection.delete(valueId);
    }
    productConfiguratorState.selectedMultiple.set(groupId, currentSelection);
    syncConfiguratorOtherField(groupId);
    renderConfiguratorTotals();
  });

  dom.addToCart.addEventListener("click", () => {
    submitConfiguredProduct("cart");
  });

  dom.orderNow.addEventListener("click", () => {
    submitConfiguredProduct("order");
  });

  return dom;
}

// Creates (once) and returns the modal surface. It does not make the modal
// the active surface: openProductConfigurator does that.
function ensureProductConfiguratorDom() {
  ensureProductConfiguratorStyles();

  let root = document.getElementById("product-configurator");
  if (!root) {
    root = document.createElement("div");
    root.id = "product-configurator";
    root.className = "product-configurator";
    root.setAttribute("aria-hidden", "true");
    root.inert = true;
    root.innerHTML = buildConfiguratorMarkup("modal");
    document.body.appendChild(root);
  }

  if (productConfiguratorModalDom && productConfiguratorModalDom.root === root) {
    return productConfiguratorModalDom;
  }

  productConfiguratorModalDom = bindConfiguratorSurface(root, {
    mode: "modal",
  });
  return productConfiguratorModalDom;
}

function getActiveConfiguratorDom() {
  if (productConfiguratorDom && productConfiguratorDom.root.isConnected) {
    return productConfiguratorDom;
  }
  return ensureProductConfiguratorDom();
}

// Loads an item into a surface and makes that surface active.
function activateConfigurator(dom, item, groups) {
  productConfiguratorDom = dom;
  productConfiguratorState.isOpen = true;
  productConfiguratorState.activeItem = item;
  productConfiguratorState.groups = toArray(groups);
  productConfiguratorState.quantity = 1;
  initializeConfiguratorSelections(productConfiguratorState.groups);
  if (dom.customMessage) dom.customMessage.value = "";
  renderConfiguratorGroupOptions();
  renderConfiguratorTotals();
}

function setConfiguratorError(message = "") {
  const dom = getActiveConfiguratorDom();
  dom.errorNote.textContent = toSafeString(message);
}

function resetProductConfiguratorState() {
  productConfiguratorState.activeItem = null;
  productConfiguratorState.groups = [];
  productConfiguratorState.quantity = 1;
  productConfiguratorState.selectedSingle = new Map();
  productConfiguratorState.selectedMultiple = new Map();
  productConfiguratorState.customText = new Map();
}

// Nothing is picked for the customer (option sets round, owner's choice):
// a required option starts empty and must be tapped.
function initializeConfiguratorSelections(groups) {
  productConfiguratorState.selectedSingle = new Map();
  productConfiguratorState.selectedMultiple = new Map();
  productConfiguratorState.customText = new Map();

  toArray(groups).forEach((group) => {
    if (group.type !== "single") {
      productConfiguratorState.selectedMultiple.set(group.id, new Set());
    }
  });
}

// The typed answer for a group's "Other (tell us)" choice, if picked.
function getConfiguratorCustomText(groupId) {
  return toSafeString(productConfiguratorState.customText.get(groupId))
    .trim()
    .slice(0, OPTION_TEXT_MAX);
}

function toConfiguratorCartValue(group, value) {
  const entry = {
    id: value.id,
    name: value.name,
    price_adjustment: toMoney(value.price_adjustment, 0),
  };
  if (value.is_custom_text) {
    const text = getConfiguratorCustomText(group.id);
    if (text) entry.text = text;
  }
  return entry;
}

function getConfiguratorSelectedOptions() {
  const selectedGroups = [];
  const missingRequiredGroups = [];
  // Groups whose "Other (tell us)" choice is picked but left blank.
  const missingTextGroups = [];
  let adjustmentTotal = 0;

  productConfiguratorState.groups.forEach((group, position) => {
    let selectedValues;
    if (group.type === "single") {
      const selectedValueId = normalizeItemId(
        productConfiguratorState.selectedSingle.get(group.id),
      );
      const selectedValue = group.values.find(
        (value) => normalizeItemId(value.id) === selectedValueId,
      );
      selectedValues = selectedValue ? [selectedValue] : [];
    } else {
      const selectedSet =
        productConfiguratorState.selectedMultiple.get(group.id) || new Set();
      selectedValues = group.values.filter((value) =>
        selectedSet.has(normalizeItemId(value.id)),
      );
    }

    if (selectedValues.length === 0) {
      if (group.required) missingRequiredGroups.push(group);
      return;
    }

    if (
      selectedValues.some((value) => value.is_custom_text) &&
      !getConfiguratorCustomText(group.id)
    ) {
      missingTextGroups.push(group);
    }

    const groupAdjustment = selectedValues.reduce(
      (sum, value) => addMoney(sum, toMoney(value.price_adjustment, 0)),
      0,
    );
    adjustmentTotal = addMoney(adjustmentTotal, groupAdjustment);
    selectedGroups.push({
      group_id: group.id,
      group_name: group.name,
      type: group.type,
      position,
      values: selectedValues.map((value) => toConfiguratorCartValue(group, value)),
    });
  });

  return {
    selectedGroups,
    missingRequiredGroups,
    missingTextGroups,
    adjustmentTotal,
  };
}

function formatConfiguratorChipPrice(adjustment) {
  const value = toMoney(adjustment, 0);
  if (value === 0) return "";
  return `${value > 0 ? "+" : "-"}₦${formatPrice(Math.abs(value))}`;
}

// One fieldset per option, with native radios (one choice) or checkboxes
// (several), drawn as chips. Built with createElement: names come from the
// database. Arrow keys move between the radios of one option for free.
function buildConfiguratorGroupElement(group, groupIndex, surfaceId) {
  const isSingle = group.type === "single";
  const fieldset = document.createElement("fieldset");
  fieldset.className = "pc-group";
  fieldset.dataset.groupId = group.id;

  const legend = document.createElement("legend");
  legend.className = "pc-group-head";
  const title = document.createElement("span");
  title.className = "pc-group-name";
  title.textContent = group.name;
  const hint = document.createElement("span");
  hint.className = group.required ? "pc-required" : "pc-optional-hint";
  const hintParts = [group.required ? "Required" : "Optional"];
  if (!isSingle && group.max_selections) {
    hintParts.push(`up to ${group.max_selections}`);
  } else if (!isSingle) {
    hintParts.push("pick any");
  }
  hint.textContent = hintParts.join(" · ");
  legend.append(title, hint);
  fieldset.appendChild(legend);

  const list = document.createElement("div");
  list.className = "pc-chip-list";
  const inputName = `pc-${surfaceId}-group-${groupIndex}`;
  const selectedSingle = normalizeItemId(
    productConfiguratorState.selectedSingle.get(group.id),
  );
  const selectedMultiple =
    productConfiguratorState.selectedMultiple.get(group.id) || new Set();
  let customPicked = false;

  group.values.forEach((value) => {
    const valueId = normalizeItemId(value.id);
    const label = document.createElement("label");
    label.className = "pc-chip";
    if (value.is_custom_text) label.classList.add("pc-chip--other");

    const input = document.createElement("input");
    input.type = isSingle ? "radio" : "checkbox";
    input.className = "pc-chip-input";
    input.name = inputName;
    input.value = valueId;
    input.dataset.groupId = group.id;
    input.checked = isSingle ? selectedSingle === valueId : selectedMultiple.has(valueId);
    if (input.checked && value.is_custom_text) customPicked = true;
    label.appendChild(input);

    if (value.swatch) {
      const dot = document.createElement("span");
      dot.className = "pc-chip-dot";
      dot.setAttribute("aria-hidden", "true");
      // A colour from the database, checked against #RRGGBB on load.
      dot.style.setProperty("--pc-swatch", value.swatch);
      label.appendChild(dot);
    }

    const name = document.createElement("span");
    name.className = "pc-chip-name";
    name.textContent = value.name;
    label.appendChild(name);

    const priceText = formatConfiguratorChipPrice(value.price_adjustment);
    if (priceText) {
      const price = document.createElement("span");
      price.className = "pc-chip-price";
      price.textContent = priceText;
      label.appendChild(price);
    }
    list.appendChild(label);
  });
  fieldset.appendChild(list);

  // "Other colour (tell us)": a short text field while that chip is picked.
  if (group.values.some((value) => value.is_custom_text)) {
    const wrap = document.createElement("div");
    wrap.className = "pc-other-text";
    wrap.hidden = !customPicked;
    const fieldId = `pc-${surfaceId}-other-${groupIndex}`;
    const textLabel = document.createElement("label");
    textLabel.htmlFor = fieldId;
    textLabel.textContent =
      group.kind === "colour" ? "Which colour?" : `Tell us your ${group.name.toLowerCase()}`;
    const textInput = document.createElement("input");
    textInput.type = "text";
    textInput.id = fieldId;
    textInput.className = "pc-other-input";
    textInput.maxLength = OPTION_TEXT_MAX;
    textInput.autocomplete = "off";
    textInput.dataset.otherFor = group.id;
    textInput.value = toSafeString(productConfiguratorState.customText.get(group.id));
    textInput.placeholder = group.kind === "colour" ? "e.g. sky blue" : "";
    wrap.append(textLabel, textInput);
    fieldset.appendChild(wrap);
  }

  return fieldset;
}

function syncConfiguratorOtherField(groupId) {
  const dom = getActiveConfiguratorDom();
  const group = productConfiguratorState.groups.find((item) => item.id === groupId);
  if (!dom?.options || !group) return;
  const fieldset = Array.from(dom.options.querySelectorAll(".pc-group")).find(
    (node) => node.dataset.groupId === groupId,
  );
  const wrap = fieldset?.querySelector(".pc-other-text");
  if (!wrap) return;
  const picked = group.values.some((value) => {
    if (!value.is_custom_text) return false;
    const id = normalizeItemId(value.id);
    return group.type === "single"
      ? normalizeItemId(productConfiguratorState.selectedSingle.get(groupId)) === id
      : (productConfiguratorState.selectedMultiple.get(groupId) || new Set()).has(id);
  });
  const wasHidden = wrap.hidden;
  wrap.hidden = !picked;
  if (picked && wasHidden) {
    wrap.querySelector("input")?.focus({ preventScroll: false });
  }
}

let configuratorSurfaceCounter = 0;
function renderConfiguratorGroupOptions() {
  const dom = getActiveConfiguratorDom();
  const groups = productConfiguratorState.groups;

  // Inline (product page): no option groups means no options box at all;
  // the customer adds to cart directly.
  if (dom.mode === "inline") {
    dom.options.hidden = groups.length === 0;
    if (!groups.length) {
      dom.options.replaceChildren();
      return;
    }
  }

  if (!groups.length) {
    const empty = document.createElement("div");
    empty.className = "pc-group";
    const note = document.createElement("p");
    note.className = "pc-description";
    note.textContent = "No choices to make for this item.";
    empty.appendChild(note);
    dom.options.replaceChildren(empty);
    return;
  }

  if (!dom.surfaceId) {
    configuratorSurfaceCounter += 1;
    dom.surfaceId = `${dom.mode}${configuratorSurfaceCounter}`;
  }
  dom.options.replaceChildren(
    ...groups.map((group, index) =>
      buildConfiguratorGroupElement(group, index, dom.surfaceId),
    ),
  );
}

function renderConfiguratorTotals() {
  const dom = getActiveConfiguratorDom();
  const item = productConfiguratorState.activeItem;
  if (!item) return;

  const { adjustmentTotal } = getConfiguratorSelectedOptions();
  const basePrice = toMoney(item.price, 0);
  const unitPrice = Math.max(0, addMoney(basePrice, adjustmentTotal));
  const quantity = Math.max(1, productConfiguratorState.quantity);
  const totalPrice = multiplyMoney(unitPrice, quantity);

  dom.qtyValue.textContent = String(quantity);
  // At 1 the minus does nothing: say so (aria-disabled, not disabled, so a
  // keyboard user's focus stays on it).
  if (dom.qtyMinus) {
    dom.qtyMinus.setAttribute("aria-disabled", quantity <= 1 ? "true" : "false");
  }
  dom.totalPrice.textContent = `₦${formatPrice(totalPrice)}`;
  if (dom.addPrice) dom.addPrice.textContent = `₦${formatPrice(totalPrice)}`;
  setConfiguratorError("");
}

function closeProductConfigurator() {
  // The inline panel on product.html is never closed or torn down here.
  if (productConfiguratorDom && productConfiguratorDom.mode === "inline") {
    return;
  }
  productConfiguratorDom = null;
  const dom = productConfiguratorModalDom;
  if (!dom) {
    document.body.classList.remove("product-configurator-open");
    resetProductConfiguratorState();
    return;
  }
  productConfiguratorState.isOpen = false;
  resetProductConfiguratorState();
  dom.root.classList.remove("visible");
  dom.root.setAttribute("aria-hidden", "true");
  dom.root.inert = true;
  dom.title.textContent = "";
  dom.description.textContent = "";
  dom.basePrice.textContent = "₦0";
  dom.totalPrice.textContent = "₦0";
  dom.qtyValue.textContent = "1";
  dom.options.innerHTML = "";
  dom.customMessage.value = "";
  dom.image.removeAttribute("src");
  dom.image.removeAttribute("alt");
  dom.image.classList.remove("is-ready");
  dom.errorNote.textContent = "";
  document.body.classList.remove("product-configurator-open");
  if (productConfiguratorEscapeHandler) {
    document.removeEventListener("keydown", productConfiguratorEscapeHandler);
    productConfiguratorEscapeHandler = null;
  }
}

// Drops the inline surface when its page goes away (SPA navigation).
function releaseInlineConfigurator() {
  if (!productConfiguratorDom || productConfiguratorDom.mode !== "inline") {
    return;
  }
  productConfiguratorDom = null;
  productConfiguratorState.isOpen = false;
  resetProductConfiguratorState();
}

async function openProductConfigurator(item) {
  if (!item) return;

  // Never steal the shared state from a mounted inline panel.
  if (
    productConfiguratorDom &&
    productConfiguratorDom.mode === "inline" &&
    productConfiguratorDom.root.isConnected
  ) {
    return;
  }

  const dom = ensureProductConfiguratorDom();
  await getMenuOptionMap(false);

  const groups = getOptionsForMenuItem(item.id);

  dom.image.src = item.image;
  dom.image.alt = item.title;
  prepareManagedImageElement(dom.image, {
    parent: dom.image.parentElement,
    timeoutMs: 2200,
  });
  dom.title.textContent = item.title;
  dom.description.textContent = item.description || "";
  dom.basePrice.textContent = `₦${formatPrice(toMoney(item.price, 0))}`;

  activateConfigurator(dom, item, groups);

  dom.root.inert = false;
  dom.root.classList.add("visible");
  dom.root.setAttribute("aria-hidden", "false");
  document.body.classList.add("product-configurator-open");

  if (productConfiguratorEscapeHandler) {
    document.removeEventListener("keydown", productConfiguratorEscapeHandler);
  }
  productConfiguratorEscapeHandler = (event) => {
    if (event.key === "Escape") {
      closeProductConfigurator();
    }
  };
  document.addEventListener("keydown", productConfiguratorEscapeHandler);
}

function buildConfiguredCartItem() {
  const item = productConfiguratorState.activeItem;
  const quantity = Math.max(1, productConfiguratorState.quantity);
  const customMessage = toSafeString(
    productConfiguratorDom?.customMessage?.value,
  ).trim();
  const { selectedGroups, adjustmentTotal } = getConfiguratorSelectedOptions();
  const basePrice = toMoney(item?.price, 0);
  const unitPrice = Math.max(0, addMoney(basePrice, adjustmentTotal));
  const configurationKey = buildCartConfigurationKey({
    id: item?.id,
    name: item?.title,
    selectedOptions: selectedGroups,
    customMessage,
  });

  return normalizeCartEntry({
    id: item?.id,
    name: item?.title,
    image: item?.image,
    quantity,
    base_price: basePrice,
    option_adjustment: adjustmentTotal,
    unit_price: unitPrice,
    price: unitPrice,
    selected_options: selectedGroups,
    custom_message: customMessage || null,
    configuration_key: configurationKey,
  });
}

// Adds an entry to the cart, merging with an existing line that has the same
// configuration_key. The only place a configured product enters the cart.
function addEntryToCart(rawEntry) {
  const configuredEntry = normalizeCartEntry(rawEntry || {});
  const cart = readCart();
  const existing = cart.find(
    (entry) => entry.configuration_key === configuredEntry.configuration_key,
  );

  if (existing) {
    existing.quantity =
      Math.max(1, Math.floor(parseNumber(existing.quantity, 1))) +
      Math.max(1, Math.floor(parseNumber(configuredEntry.quantity, 1)));
    existing.base_price = configuredEntry.base_price;
    existing.option_adjustment = configuredEntry.option_adjustment;
    existing.unit_price = configuredEntry.unit_price;
    existing.price = configuredEntry.price;
    existing.selected_options = configuredEntry.selected_options;
    existing.custom_message = configuredEntry.custom_message;
    existing.image = configuredEntry.image;
    existing.id = configuredEntry.id;
    if (existing.unavailable) delete existing.unavailable;
  } else {
    cart.push(configuredEntry);
  }

  saveCart(cart);
  trackSiteEvent("add_to_cart", {
    amount: multiplyMoney(
      configuredEntry.unit_price,
      Math.max(1, Math.floor(parseNumber(configuredEntry.quantity, 1))),
    ),
    metadata: {
      item_id: configuredEntry.id ?? null,
      item_name: configuredEntry.name || null,
      quantity: Math.max(
        1,
        Math.floor(parseNumber(configuredEntry.quantity, 1)),
      ),
    },
  });
  return configuredEntry;
}

// Says which option still needs a choice, marks it and moves focus there.
function flagConfiguratorMissing(missingGroups, missingTextGroups) {
  const dom = getActiveConfiguratorDom();
  const fieldsets = Array.from(dom.options?.querySelectorAll(".pc-group") || []);
  const fieldsetFor = (group) =>
    fieldsets.find((node) => node.dataset.groupId === group.id);
  fieldsets.forEach((node) => node.classList.remove("is-missing"));

  const names = missingGroups.map((group) => group.name.toLowerCase());
  let message = "";
  if (names.length === 1) {
    message = `Please choose a ${names[0]}.`;
  } else if (names.length > 1) {
    message = `Please choose: ${missingGroups.map((group) => group.name).join(", ")}.`;
  }
  if (missingTextGroups.length) {
    const textGroup = missingTextGroups[0];
    const ask =
      textGroup.kind === "colour"
        ? "Tell us which colour you'd like."
        : `Tell us your ${textGroup.name.toLowerCase()}.`;
    message = message ? `${message} ${ask}` : ask;
  }
  setConfiguratorError(message);

  missingGroups.forEach((group) => fieldsetFor(group)?.classList.add("is-missing"));
  missingTextGroups.forEach((group) => {
    const node = fieldsetFor(group);
    node?.classList.add("is-missing");
    node?.querySelector(".pc-other-input")?.setAttribute("aria-invalid", "true");
  });

  const first = missingGroups[0] || missingTextGroups[0];
  const node = first ? fieldsetFor(first) : null;
  const focusTarget = missingGroups[0]
    ? node?.querySelector(".pc-chip-input")
    : node?.querySelector(".pc-other-input");
  if (focusTarget) {
    focusTarget.focus({ preventScroll: true });
    node.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

function submitConfiguredProduct(mode = "cart") {
  const item = productConfiguratorState.activeItem;
  if (!item) return;
  const dom = getActiveConfiguratorDom();
  const isInline = dom.mode === "inline";

  const { missingRequiredGroups, missingTextGroups } =
    getConfiguratorSelectedOptions();
  if (missingRequiredGroups.length > 0 || missingTextGroups.length > 0) {
    flagConfiguratorMissing(missingRequiredGroups, missingTextGroups);
    return;
  }

  const configuredEntry = buildConfiguredCartItem();

  if (mode === "cart") {
    const addedEntry = addEntryToCart(configuredEntry);
    showCartAddedCard(addedEntry || configuredEntry, isInline ? dom.addToCart : null);
    if (isInline) {
      // The panel stays: reset quantity and message, keep the selections.
      productConfiguratorState.quantity = 1;
      if (dom.customMessage) dom.customMessage.value = "";
      renderConfiguratorTotals();
      if (dom.onAdded) dom.onAdded(addedEntry);
      return;
    }
    closeProductConfigurator();
    return;
  }

  const orderData = {
    type: "single",
    items: [
      {
        name: configuredEntry.name,
        price: configuredEntry.unit_price,
        qty: configuredEntry.quantity,
        selected_options: configuredEntry.selected_options,
        custom_message: configuredEntry.custom_message,
      },
    ],
    subject: `Order Inquiry: ${configuredEntry.name}`,
  };

  trackSiteEvent("order_now", {
    amount: multiplyMoney(
      configuredEntry.unit_price,
      Math.max(1, Math.floor(parseNumber(configuredEntry.quantity, 1))),
    ),
    metadata: {
      item_id: configuredEntry.id ?? null,
      item_name: configuredEntry.name || null,
      quantity: Math.max(
        1,
        Math.floor(parseNumber(configuredEntry.quantity, 1)),
      ),
    },
  });

  if (!isInline) closeProductConfigurator();
  showOrderOptions(orderData);
}

// A click anywhere on a linked card (not on its own links/buttons) follows
// the title link, so the SPA intercepts it like any other link.
// Registered once on document, so it survives SPA content swaps.
function initProductCardLinkInteractions() {
  if (window.productCardLinkClickHandler) return;

  const clickHandler = (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target =
      event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target) return;
    const card = target.closest(".product-card[data-href]");
    if (!card) return;
    if (target.closest("a, button, input, textarea, select, label")) return;
    const link = card.querySelector(".product-card-link");
    if (!link) return;
    event.preventDefault();
    link.click();
  };

  document.addEventListener("click", clickHandler);
  window.productCardLinkClickHandler = clickHandler;
}

// The menu row behind a quick-add card: the menu row, not the card dataset,
// supplies price, title and image.
async function findMenuItemForQuickAdd(itemId) {
  const id = normalizeItemId(itemId);
  if (!id) return null;
  const matches = (item) => normalizeItemId(item?.id) === id;
  if (renderedMenuItemLookup.has(id)) return renderedMenuItemLookup.get(id);
  const cached = toArray(cachedMenuItems).find(matches);
  if (cached) return cached;
  try {
    return toArray(await getMenuItems(false)).find(matches) || null;
  } catch {
    return null;
  }
}

// Quick add (Phase 7): "Add to cart" on a card adds one of a product that
// has no required options, as a configurator add with nothing selected would
// (same configuration_key, so the lines merge). Registered once on document.
function initProductCardQuickAdd() {
  if (window.productCardQuickAddHandler) return;

  const clickHandler = async (event) => {
    const target =
      event.target instanceof Element ? event.target : event.target?.parentElement;
    const button = target?.closest("button[data-quick-add='true']");
    if (!button) return;
    const card = button.closest(".product-card[data-quick-add-id]");
    if (!card) return;
    event.preventDefault();
    event.stopPropagation();
    // Busy flag, not disabled: disabling the focused button threw a
    // keyboard user's focus away on every add.
    if (button.disabled || button.dataset.busy === "true") return;
    const setBusy = (busy) => {
      if (busy) {
        button.dataset.busy = "true";
        button.setAttribute("aria-disabled", "true");
      } else {
        delete button.dataset.busy;
        button.removeAttribute("aria-disabled");
      }
    };
    setBusy(true);

    const openProductPage = () => {
      setBusy(false);
      const link = card.querySelector(".product-card-link");
      if (link) link.click();
    };

    try {
      const itemId = card.dataset.quickAddId;
      // The card may have been drawn before the option map arrived.
      await getMenuOptionMap(false).catch(() => null);
      if (menuItemNeedsOptions(itemId)) {
        openProductPage();
        return;
      }
      const item = await findMenuItemForQuickAdd(itemId);
      if (!item || !isMenuItemAvailable(item)) {
        openProductPage();
        return;
      }

      const name = toSafeString(item.title, "Menu Item");
      const basePrice = Math.max(0, toMoney(item.price, 0));
      const quickEntry = addEntryToCart({
        id: item.id,
        name,
        image: toSafeString(item.image),
        quantity: 1,
        base_price: basePrice,
        option_adjustment: 0,
        unit_price: basePrice,
        price: basePrice,
        selected_options: [],
        custom_message: null,
        configuration_key: buildCartConfigurationKey({
          id: item.id,
          name,
          selectedOptions: [],
          customMessage: "",
        }),
      });
      showCartAddedCard(quickEntry, button);

      // The round button keeps its + icon; data-added dims it for the same
      // 1.5s the old text button showed "Added". The toast announces it.
      button.dataset.added = "true";
      setTimeout(() => {
        delete button.dataset.added;
        setBusy(false);
      }, 1500);
    } catch (error) {
      console.error("Quick add failed:", error);
      setBusy(false);
      showNotification("Hmm, that didn't go in. Please try again.", "error");
    }
  };

  document.addEventListener("click", clickHandler);
  window.productCardQuickAddHandler = clickHandler;
}

function getMenuItemFromElement(menuItem) {
  if (!menuItem) return null;
  const itemId = normalizeItemId(menuItem.dataset.id);
  if (itemId && renderedMenuItemLookup.has(itemId)) {
    return renderedMenuItemLookup.get(itemId);
  }

  const fallbackTitle = toSafeString(
    menuItem.dataset.item || menuItem.querySelector("h3")?.textContent,
    "Menu Item",
  );
  return {
    id: itemId || null,
    title: fallbackTitle,
    description: toSafeString(
      menuItem.dataset.description ||
        menuItem.querySelector(".product-card-desc")?.textContent,
    ),
    price: parseNumber(menuItem.dataset.price, 0),
    image: toSafeString(menuItem.querySelector("img")?.getAttribute("src")),
  };
}

/* ================== MENU INTERACTIONS ================== */
function initMenuInteractions() {
  ensureProductConfiguratorDom();

  // Rebind safely to avoid duplicate handlers after SPA navigation
  if (window.menuInteractionsClickHandler) {
    document.removeEventListener("click", window.menuInteractionsClickHandler);
  }
  if (window.menuInteractionsKeyHandler) {
    document.removeEventListener("keydown", window.menuInteractionsKeyHandler);
  }

  const clickHandler = async (event) => {
    const menuItem = event.target.closest(".product-card[data-menu-item='true']");
    if (!menuItem) return;
    event.preventDefault();
    const item = getMenuItemFromElement(menuItem);
    if (!item) return;
    await openProductConfigurator(item);
  };

  const keyHandler = async (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const menuItem = event.target.closest(".product-card[data-menu-item='true']");
    if (!menuItem) return;
    event.preventDefault();
    const item = getMenuItemFromElement(menuItem);
    if (!item) return;
    await openProductConfigurator(item);
  };

  document.addEventListener("click", clickHandler);
  document.addEventListener("keydown", keyHandler);

  window.menuInteractionsClickHandler = clickHandler;
  window.menuInteractionsKeyHandler = keyHandler;
  window.menuInteractionsInitialized = true;
}

window.addEventListener("spa:navigated", () => {
  trackCurrentPageView(true);
  closeProductConfigurator();
  releaseInlineConfigurator();
});

/* ================== ORDER FUNCTIONALITY ================== */
function buildOrderDataFromCart(cartItems = []) {
  const items = toArray(cartItems).map((it) => ({
    name: toSafeString(it?.name, "Item"),
    price: getCartItemUnitPrice(it),
    qty: Math.max(1, Math.floor(parseNumber(it?.quantity, 1))),
    selected_options: normalizeSelectedOptionGroups(it?.selected_options),
    custom_message: toSafeString(it?.custom_message).trim() || null,
  }));

  return {
    type: "cart",
    items,
    subject: "New Order from Website",
  };
}

function updateLiveOrderSummaryState(cartItems = []) {
  const safeCartItems = toArray(cartItems).map((item) =>
    normalizeCartEntry(item),
  );
  if (!safeCartItems.length) {
    orderSummaryState.key = "";
    orderSummaryState.payload = null;
    latestOrderSheetPayload = null;
    return null;
  }

  const orderData = buildOrderDataFromCart(safeCartItems);
  const key = createOrderPrefillCacheKey(orderData);
  if (orderSummaryState.key === key && orderSummaryState.payload) {
    latestOrderSheetPayload = orderSummaryState.payload;
    return orderSummaryState.payload;
  }

  const prepared = getPreparedOrderPayload(orderData);
  orderSummaryState.key = key;
  orderSummaryState.payload = prepared || null;
  latestOrderSheetPayload = prepared || null;
  return prepared;
}

function initOrderFunctionality() {
  // Rebind safely to avoid duplicate handlers after SPA navigation
  if (window.orderFunctionalityHandler) {
    document.removeEventListener("click", window.orderFunctionalityHandler);
  }

  // Proceed to order button
  const handler = async (e) => {
    if (!e.target || e.target.id !== "proceed-order") return;

    const cart = readCart();
    if (!cart || cart.length === 0) {
      const cartContainer = document.getElementById("cart-container");
      if (cartContainer) {
        const existingMessage = cartContainer.querySelector(
          ".empty-cart-message",
        );
        if (!existingMessage) {
          const message = document.createElement("div");
          message.className = "empty-cart-message";
          message.setAttribute("role", "status");
          message.textContent =
            "Your cart is empty. Visit the menu to add items.";
          cartContainer.appendChild(message);
          setTimeout(() => message.remove(), 4000);
        }
      }
      return;
    }

    const prepared =
      latestOrderSheetPayload || updateLiveOrderSummaryState(cart);
    showPreparedOrderOptions(prepared);
  };

  document.addEventListener("click", handler);
  window.orderFunctionalityHandler = handler;
  window.orderFunctionalityInitialized = true;
}

function createOrderPrefillCacheKey(orderData) {
  const normalizedItems = toArray(orderData?.items).map((it) => ({
    name: toSafeString(it?.name, "Item"),
    qty: Math.max(1, Math.floor(parseNumber(it?.qty, 1))),
    price: toMoney(it?.price, 0),
    options: normalizeSelectedOptionGroups(it?.selected_options).map(
      (group) => ({
        group_id: normalizeItemId(group.group_id),
        values: toArray(group.values).map((value) => normalizeItemId(value.id)),
      }),
    ),
    custom_message: toSafeString(it?.custom_message).trim(),
  }));

  return JSON.stringify({
    type: toSafeString(orderData?.type, "cart"),
    subject: toSafeString(orderData?.subject, "Order from website"),
    items: normalizedItems,
  });
}

function buildDefaultOrderPrefillTemplate() {
  return encodeURIComponent(
    [
      "Hello Toke Bakes,",
      "",
      "I would like to place an order.",
      "",
      "Name:",
      "Phone:",
      "Delivery address:",
      "",
      "Please confirm availability and payment method.",
    ].join("\n"),
  );
}

function buildPreparedOrderPayload(orderData) {
  const safeItems = toArray(orderData?.items)
    .map((it) => ({
      name: toSafeString(it?.name, "Item"),
      qty: Math.max(1, Math.floor(parseNumber(it?.qty, 1))),
      price: toMoney(it?.price, 0),
      selected_options: normalizeSelectedOptionGroups(it?.selected_options),
      custom_message: toSafeString(it?.custom_message).trim() || null,
    }))
    .filter((item) => item.name);

  if (!safeItems.length) return null;

  const summaryRows = [];
  const orderTotal = safeItems.reduce((sum, item) => {
    const itemTotal = multiplyMoney(item.price, item.qty);
    summaryRows.push({
      type: "item",
      left: item.name,
      right:
        item.qty > 1
          ? `${item.qty}x ₦${formatPrice(item.price)}`
          : `₦${formatPrice(item.price)}`,
    });

    getOrderItemOptionLines(item).forEach((line) => {
      summaryRows.push({
        type: "option",
        text: line,
      });
    });

    if (item.qty > 1) {
      summaryRows.push({
        type: "subtotal",
        left: "Subtotal",
        right: `₦${formatPrice(itemTotal)}`,
      });
    }

    return addMoney(sum, itemTotal);
  }, 0);

  const orderLines = safeItems.flatMap((item) =>
    getOrderItemMessageLines(item),
  );
  const commonContactLines = [
    "Name:",
    "Phone:",
    "Delivery address:",
    "",
    "Please confirm availability and payment method.",
  ];
  const subjectRaw = toSafeString(orderData?.subject, "Order from website");
  const waLines = [
    "Hello Toke Bakes,",
    "",
    "I would like to place the following order:",
    ...orderLines,
    "",
    `Order total: ₦${formatPrice(orderTotal)}`,
    "",
    ...commonContactLines,
  ];

  const defaultTemplate = buildDefaultOrderPrefillTemplate();
  const waBody = encodeURIComponent(waLines.join("\n")) || defaultTemplate;

  return {
    type: toSafeString(orderData?.type, "cart"),
    items: safeItems,
    itemCount: safeItems.length,
    orderTotal,
    summaryRows,
    subjectRaw,
    waUrl: `https://wa.me/${BUSINESS_PHONE_WAME}?text=${waBody}`,
  };
}

function getPreparedOrderPayload(orderData) {
  const key = createOrderPrefillCacheKey(orderData);
  if (orderPrefillCache.has(key)) {
    return orderPrefillCache.get(key);
  }

  const prepared = buildPreparedOrderPayload(orderData);
  if (!prepared) return null;

  orderPrefillCache.set(key, prepared);
  if (orderPrefillCache.size > ORDER_PREFILL_CACHE_LIMIT) {
    const oldestKey = orderPrefillCache.keys().next().value;
    if (oldestKey) orderPrefillCache.delete(oldestKey);
  }
  return prepared;
}

function renderOrderSummary(summaryEl, prepared) {
  if (!summaryEl) return;
  summaryEl.innerHTML = "";
  if (!prepared) return;

  const fragment = document.createDocumentFragment();
  prepared.summaryRows.forEach((entry) => {
    if (entry.type === "item") {
      const row = document.createElement("div");
      row.className = "summary-row";
      row.innerHTML = `
        <div class="s-left">${escapeHtml(entry.left)}</div>
        <div class="s-right">${escapeHtml(entry.right)}</div>
      `;
      fragment.appendChild(row);
      return;
    }

    if (entry.type === "option") {
      const optionRow = document.createElement("div");
      optionRow.className = "summary-option";
      optionRow.textContent = entry.text;
      fragment.appendChild(optionRow);
      return;
    }

    if (entry.type === "subtotal") {
      const subtotal = document.createElement("div");
      subtotal.className = "summary-subtotal";
      subtotal.innerHTML = `
        <div class="s-left"><em>${escapeHtml(entry.left)}</em></div>
        <div class="s-right"><em>${escapeHtml(entry.right)}</em></div>
      `;
      fragment.appendChild(subtotal);
    }
  });

  const totalRow = document.createElement("div");
  totalRow.className = "summary-total";
  totalRow.innerHTML = `
    <div class="s-left"><strong>Order total:</strong></div>
    <div class="s-right"><strong>₦${formatPrice(prepared.orderTotal)}</strong></div>
  `;
  fragment.appendChild(totalRow);
  summaryEl.appendChild(fragment);
}

function ensureBottomSheet() {
  let sheet = document.getElementById("order-bottom-sheet");
  if (sheet) return sheet;
  initBottomSheet();
  return document.getElementById("order-bottom-sheet");
}

// The on-screen keyboard shrinks the visual viewport but not the layout one
// that position:fixed uses: lift the panel above the keyboard and cap its
// height to what is visible, so the fields and the send button stay
// reachable. Only bound while the sheet is open.
function syncOrderSheetViewport() {
  const sheet = document.getElementById("order-bottom-sheet");
  const vv = window.visualViewport;
  if (!sheet || !vv) return;
  const keyboard = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  sheet.style.setProperty("--tb-vvh", `${Math.round(vv.height)}px`);
  sheet.style.setProperty("--tb-kb", `${Math.round(keyboard)}px`);
}

function bindOrderSheetViewport(bind) {
  const vv = window.visualViewport;
  if (!vv) return;
  if (bind) {
    vv.addEventListener("resize", syncOrderSheetViewport);
    vv.addEventListener("scroll", syncOrderSheetViewport);
    syncOrderSheetViewport();
  } else {
    vv.removeEventListener("resize", syncOrderSheetViewport);
    vv.removeEventListener("scroll", syncOrderSheetViewport);
  }
}

// A close's transitionend listener can outlive the close (the timer hid
// the sheet first); left attached it would hide the next open. Drop it.
function clearOrderSheetHide(sheet) {
  if (sheet.__tbHideTimer) {
    clearTimeout(sheet.__tbHideTimer);
    sheet.__tbHideTimer = null;
  }
  if (sheet.__tbHideOnEnd) {
    sheet.querySelector(".sheet-panel")?.removeEventListener("transitionend", sheet.__tbHideOnEnd);
    sheet.__tbHideOnEnd = null;
  }
}

function openBottomSheet(sheet) {
  if (!sheet) return;
  clearOrderSheetHide(sheet);
  const wasOpen = sheet.classList.contains("visible");
  if (!wasOpen) {
    const active = document.activeElement;
    sheet.__tbOpener =
      active && active !== document.body && !sheet.contains(active) ? active : null;
  }
  sheet.removeAttribute("hidden");
  sheet.style.display = "";
  sheet.setAttribute("aria-hidden", "false");
  document.body.classList.add("tb-order-sheet-open");
  bindOrderSheetViewport(true);

  requestAnimationFrame(() => {
    sheet.classList.add("visible");
    if (!wasOpen) {
      const panel = sheet.querySelector(".sheet-panel");
      if (panel) panel.scrollTop = 0;
      sheet.querySelector("#order-sheet-title")?.focus({ preventScroll: true });
    }
  });
}

function closeBottomSheet(sheet) {
  if (!sheet) return;
  clearOrderSheetHide(sheet);

  const wasVisible = sheet.classList.contains("visible");
  sheet.classList.remove("visible");
  sheet.setAttribute("aria-hidden", "true");
  document.body.classList.remove("tb-order-sheet-open");
  bindOrderSheetViewport(false);

  // Focus goes back to the button that opened the sheet.
  if (wasVisible) {
    const opener = sheet.__tbOpener;
    sheet.__tbOpener = null;
    if (opener && opener.isConnected && typeof opener.focus === "function") {
      opener.focus({ preventScroll: true });
    } else if (sheet.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }

  const hideNow = () => {
    clearOrderSheetHide(sheet);
    sheet.setAttribute("hidden", "hidden");
    sheet.style.display = "none";
  };

  if (
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    hideNow();
    return;
  }

  const panel = sheet.querySelector(".sheet-panel");
  if (!panel || !wasVisible) {
    hideNow();
    return;
  }

  // Only the panel's own slide counts, not a field's transition inside it.
  const onEnd = (event) => {
    if (event.target === panel) hideNow();
  };
  sheet.__tbHideOnEnd = onEnd;
  panel.addEventListener("transitionend", onEnd);
  sheet.__tbHideTimer = setTimeout(hideNow, 420);
}

/* ---------- Reviews (scripts/reviews-wall.js, loaded on demand) ----------
   The home "Sweet words" section ([data-reviews-home], index.html) and the
   product page's reviews ([data-reviews-product]) load their files and
   data only when they come within 800px of the screen, so first paint
   never pays for them. Nothing shows until a published review exists. */
const REVIEWS_ASSETS = [
  { tag: "link", url: "styles/mascot.css" },
  { tag: "link", url: "styles/reviews.css" },
  { tag: "script", url: "scripts/mascot.js", skip: () => Boolean(window.TBMascot) },
  { tag: "script", url: "scripts/reviews-wall.js", skip: () => Boolean(window.TBReviews) },
];

function watchReviewsTarget(target) {
  if (!target || target.dataset.reviewsWatched === "true") return;
  target.dataset.reviewsWatched = "true";
  const start = () => {
    Promise.all(REVIEWS_ASSETS.map(ensureOrderFormAsset))
      .then(() => {
        if (!target.isConnected || !window.TBReviews) return;
        target.dataset.reviewsMounted = "true";
        return window.TBReviews.mount(target);
      })
      .catch(() => {});
  };
  if (!("IntersectionObserver" in window)) {
    start();
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      start();
    },
    { rootMargin: "800px 0px" },
  );
  // The slot starts empty (zero height, not hidden: a hidden box is never
  // seen by the observer); reviews-wall.js fills it or hides it.
  observer.observe(target);
}

function initReviewsLazy() {
  document.querySelectorAll("[data-reviews-home]").forEach(watchReviewsTarget);
}
window.addEventListener("spa:navigated", () => initReviewsLazy());

/* ---------- Order form (scripts/order-form.js, loaded on demand) ----------
   The form's files load when the sheet first opens (or when a customer
   points at an order button), never on first paint. Until the form has
   mounted the send button cannot send ("Getting your form ready…"). Only
   if loading fails (an error, or 8 s without the form) does the sheet fall
   back to the old plain link with the item-only message. */
const ORDER_FORM_LOAD_TIMEOUT_MS = 8000;
const ORDER_FORM_ASSETS = [
  { tag: "link", url: "styles/mascot.css" },
  { tag: "link", url: "styles/order-form.css" },
  { tag: "script", url: "scripts/mascot.js", skip: () => Boolean(window.TBMascot) },
  { tag: "script", url: "scripts/order-form.js", skip: () => Boolean(window.TBOrderForm) },
  // My orders (saves the request on this device when it is sent).
  { tag: "script", url: "scripts/my-orders.js", skip: () => Boolean(window.TBMyOrders) },
];
let orderFormAssetsPromise = null;

// One <link>/<script> per file, tagged with its load state. A failed one is
// replaced on the next try; one still loading is waited on, not duplicated.
function ensureOrderFormAsset({ tag, url, skip }) {
  if (skip && skip()) return Promise.resolve();
  let node = document.querySelector(`[data-tb-order-asset="${url}"]`);
  if (node && node.dataset.tbState === "loaded") return Promise.resolve();
  if (node && node.dataset.tbState === "error") {
    node.remove();
    node = null;
  }
  if (!node) {
    node = document.createElement(tag);
    node.dataset.tbOrderAsset = url;
    node.dataset.tbState = "loading";
    if (tag === "link") {
      node.rel = "stylesheet";
      node.href = url;
    } else {
      node.src = url;
      node.async = false;
    }
    node.addEventListener("load", () => {
      node.dataset.tbState = "loaded";
    });
    node.addEventListener("error", () => {
      node.dataset.tbState = "error";
    });
    (tag === "link" ? document.head : document.body).appendChild(node);
  }
  return new Promise((resolve, reject) => {
    node.addEventListener("load", () => resolve(), { once: true });
    node.addEventListener("error", () => reject(new Error(`Failed to load ${url}`)), {
      once: true,
    });
  });
}

function loadOrderFormAssets() {
  if (window.TBOrderForm && window.TBMascot && orderFormAssetsPromise === null) {
    const cssReady = ORDER_FORM_ASSETS.filter((a) => a.tag === "link").every(
      (a) =>
        document.querySelector(`[data-tb-order-asset="${a.url}"]`)?.dataset.tbState ===
        "loaded",
    );
    if (cssReady) return Promise.resolve();
  }
  if (orderFormAssetsPromise) return orderFormAssetsPromise;

  let timer = 0;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Order form took too long to load")),
      ORDER_FORM_LOAD_TIMEOUT_MS,
    );
  });
  const loads = Promise.all(ORDER_FORM_ASSETS.map(ensureOrderFormAsset)).then(() => {
    if (!window.TBOrderForm) throw new Error("Order form did not start");
  });
  orderFormAssetsPromise = Promise.race([loads, timeout])
    .then(() => {
      clearTimeout(timer);
      orderFormAssetsPromise = null;
    })
    .catch((error) => {
      clearTimeout(timer);
      orderFormAssetsPromise = null;
      throw error;
    });
  return orderFormAssetsPromise;
}

// Pointing at (or focusing, or touching) an order button starts the
// download, so the form is usually ready before the sheet opens.
function initOrderFormWarmup() {
  if (window.orderFormWarmupBound) return;
  window.orderFormWarmupBound = true;
  const warm = (event) => {
    const target =
      event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target?.closest("#proceed-order, [data-pc='orderNow']")) return;
    document.removeEventListener("pointerover", warm);
    document.removeEventListener("focusin", warm);
    loadOrderFormAssets().catch(() => {});
  };
  document.addEventListener("pointerover", warm, { passive: true });
  document.addEventListener("focusin", warm);
}

function getOrderNoticeDays() {
  const fromPage = lastSiteSettingsSurfaces?.prefooter?.noticeDays;
  if (Number.isFinite(fromPage)) return fromPage;
  const cached = readSiteSettingsCache()?.settings?.prefooter?.noticeDays;
  return Number.isFinite(cached) ? cached : null;
}

// loading: no href, aria-disabled, spinner. ready: the form decides on
// click. fallback: the old plain link with the item-only message + note.
function setOrderSheetFormState(sheet, formState, prepared) {
  const waLink = sheet.querySelector("#order-via-whatsapp");
  const label = sheet.querySelector(".order-btn-label");
  const note = sheet.querySelector(".sheet-note");
  const slot = sheet.querySelector(".order-form-slot");
  sheet.dataset.formState = formState;
  if (!waLink) return;

  waLink.classList.toggle("is-loading", formState === "loading");
  if (formState === "loading") {
    waLink.removeAttribute("href");
    waLink.setAttribute("aria-disabled", "true");
    waLink.setAttribute("tabindex", "0");
    if (label) label.textContent = "Getting your form ready…";
    if (note) note.hidden = true;
    return;
  }

  waLink.removeAttribute("aria-disabled");
  waLink.removeAttribute("tabindex");
  if (prepared?.waUrl) waLink.setAttribute("href", prepared.waUrl);
  else waLink.removeAttribute("href");

  if (formState === "ready") {
    if (label) label.textContent = "Send my order on WhatsApp";
    if (note) note.hidden = true;
    if (slot) slot.hidden = false;
    return;
  }

  // fallback
  if (label) label.textContent = "Order via WhatsApp";
  if (note) note.hidden = false;
  if (slot) slot.hidden = true;
}

// Fully booked days for the order form (get_unavailable_dates, see
// supabase/supabase-orders-4-booked-days.sql): dates only, fetched when the
// form opens, kept for 2 minutes. Any failure (or the SQL not run yet)
// blocks nothing.
const UNAVAILABLE_DATES_ENDPOINT = "/rest/v1/rpc/get_unavailable_dates";
const UNAVAILABLE_DATES_TTL_MS = 2 * 60 * 1000;
let unavailableDatesCache = { at: 0, promise: null };

function loadUnavailableDates() {
  const now = Date.now();
  if (unavailableDatesCache.promise && now - unavailableDatesCache.at < UNAVAILABLE_DATES_TTL_MS) {
    return unavailableDatesCache.promise;
  }
  if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.PUBLISHABLE_KEY) return Promise.resolve([]);
  const promise = fetch(`${SUPABASE_CONFIG.URL}${UNAVAILABLE_DATES_ENDPOINT}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...supabaseHeaders(),
    },
    body: "{}",
  })
    .then((response) => (response.ok ? response.json() : []))
    .then((dates) =>
      Array.isArray(dates)
        ? dates.filter((d) => /^\d{4}-\d{2}-\d{2}/.test(String(d))).map((d) => String(d).slice(0, 10))
        : [],
    )
    .catch(() => {
      unavailableDatesCache = { at: 0, promise: null };
      return [];
    });
  unavailableDatesCache = { at: now, promise };
  return promise;
}

function mountOrderFormInSheet(sheet, prepared) {
  const panel = sheet.querySelector(".sheet-panel");
  const mounted = window.TBOrderForm?.mount(panel, prepared, {
    noticeDays: getOrderNoticeDays(),
    formatPrice,
    itemMessageLines: getOrderItemMessageLines,
    itemOptionLines: getOrderItemOptionLines,
    waPhone: BUSINESS_PHONE_WAME,
    requestSend: () => sheet.querySelector("#order-via-whatsapp")?.click(),
    loadUnavailableDates,
  });
  setOrderSheetFormState(sheet, mounted ? "ready" : "fallback", prepared);
}

function showPreparedOrderOptions(prepared) {
  const sheet = ensureBottomSheet();
  if (!sheet) return;
  if (!prepared) {
    showNotification("Sorry, we couldn't get your order ready. Please try again.", "error");
    return;
  }

  latestOrderSheetPayload = prepared;
  sheet.__tbOrderPayload = prepared;
  sheet.dataset.order = orderSummaryState.key || "";

  renderOrderSummary(sheet.querySelector(".order-summary"), prepared);
  const count = toArray(prepared.items).reduce(
    (sum, item) => sum + Math.max(1, Math.floor(parseNumber(item?.qty, 1))),
    0,
  );
  const countEl = sheet.querySelector(".order-summary-count");
  if (countEl) {
    countEl.textContent = `${count} ${count === 1 ? "item" : "items"} · ₦${formatPrice(prepared.orderTotal)}`;
  }
  const details = sheet.querySelector(".order-summary-wrap");
  if (details) {
    const narrow = window.matchMedia?.("(max-width: 600px)").matches;
    details.open = !(narrow && toArray(prepared.summaryRows).length > 4);
  }

  if (window.TBOrderForm) {
    // Already loaded (warm-up or an earlier order): no loading state at all.
    mountOrderFormInSheet(sheet, prepared);
    openBottomSheet(sheet);
    return;
  }

  setOrderSheetFormState(sheet, "loading", prepared);
  openBottomSheet(sheet);
  const token = (sheet.__tbFormLoadToken || 0) + 1;
  sheet.__tbFormLoadToken = token;
  loadOrderFormAssets()
    .then(() => {
      if (sheet.__tbFormLoadToken !== token) return;
      mountOrderFormInSheet(sheet, sheet.__tbOrderPayload || prepared);
    })
    .catch((error) => {
      if (sheet.__tbFormLoadToken !== token) return;
      debugWarn("Order form unavailable, using the plain WhatsApp link:", error?.message);
      setOrderSheetFormState(sheet, "fallback", sheet.__tbOrderPayload || prepared);
    });
}

function showOrderOptions(orderData) {
  if (!orderData) {
    showNotification("Add a treat to your cart first.", "warning");
    return;
  }
  const prepared = getPreparedOrderPayload(orderData);
  orderSummaryState.key = createOrderPrefillCacheKey(orderData);
  orderSummaryState.payload = prepared || null;
  showPreparedOrderOptions(prepared);
}

// Called inside the send click, after WhatsApp has its link. A cart order
// empties the cart only when the cart still holds exactly what was sent
// (another tab may have changed it) and the request was saved on this
// device; "Order now" never touches the cart. No name, phone or address
// goes into My orders (scripts/my-orders.js).
function saveSentRequestToMyOrders(sheet, prepared, request) {
  const myOrders = window.TBMyOrders;
  if (!myOrders || !request) return;
  let cartSnapshot = null;
  if (prepared?.type === "cart") {
    const cart = readCart();
    const key = cart.length ? createOrderPrefillCacheKey(buildOrderDataFromCart(cart)) : "";
    if (key && key === (sheet?.dataset.order || "")) cartSnapshot = cart;
  }
  const entry = myOrders.addRequest({
    code: request.p_code,
    clientId: request.p_client_id,
    items: toArray(request.p_items).map((item) => ({
      name: item?.name,
      qty: item?.qty,
      price: item?.price,
      options: item?.options,
    })),
    total: request.p_total,
    date: request.p_date,
    method: request.p_method,
    cart: cartSnapshot,
  });
  if (!entry) return;
  if (cartSnapshot) {
    saveCart([]);
    if (document.getElementById("cart-container")) {
      Promise.resolve(renderCartOnOrderPage(false)).catch(() => {});
    }
  }
  tbSyncMyOrdersHeader();
  myOrders.showSentToast(entry);
}

// Bottom sheet functionality
function initBottomSheet() {
  if (document.getElementById("order-bottom-sheet")) return;

  // Static markup only: everything from the order or the customer is added
  // with createElement/textContent (renderOrderSummary, order-form.js).
  const html = `
    <div id="order-bottom-sheet" class="order-bottom-sheet" aria-hidden="true" hidden style="display:none;">
      <div class="sheet-backdrop"></div>
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="order-sheet-title">
        <button type="button" class="sheet-close" aria-label="Close">${tbIconMarkup("xmark")}</button>
        <div class="sheet-head">
          <span class="sheet-mascot" aria-hidden="true"></span>
          <div class="sheet-head-text">
            <h3 id="order-sheet-title" tabindex="-1">Place your order</h3>
            <p class="sheet-sub">A few details and your order goes to us on WhatsApp, ready to send.</p>
          </div>
        </div>
        <details class="order-summary-wrap" open>
          <summary class="order-summary-toggle"><span class="order-summary-title">Your order</span> <span class="order-summary-count"></span></summary>
          <div class="order-summary"></div>
        </details>
        <div class="order-form-slot"></div>
        <div class="sheet-actions">
          <a id="order-via-whatsapp" class="order-option-btn" aria-describedby="of-status"><span class="order-btn-spinner" aria-hidden="true"></span><span class="order-btn-label">Send my order on WhatsApp</span></a>
        </div>
        <small class="sheet-note" hidden>We will open WhatsApp with your order pre-filled. Please complete your contact details before sending.</small>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", html);

  if (!document.getElementById("tb-order-sheet-interaction-style")) {
    const style = document.createElement("style");
    style.id = "tb-order-sheet-interaction-style";
    style.textContent = `
      .order-option-btn.is-opening {
        transform: translateY(0) scale(0.98) !important;
        filter: brightness(0.97);
      }
      .order-option-btn[aria-busy="true"] {
        cursor: wait;
      }
      @media (prefers-reduced-motion: reduce) {
        .order-option-btn.is-opening {
          transform: none !important;
          filter: none;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // Sheet event listeners
  document.addEventListener("click", (e) => {
    const sheet = document.getElementById("order-bottom-sheet");
    if (!sheet) return;

    if (
      e.target.closest(".sheet-close") ||
      e.target.classList.contains("sheet-backdrop")
    ) {
      closeBottomSheet(sheet);
    }

    const waBtn = e.target.closest("#order-via-whatsapp");

    if (waBtn) {
      // The form isn't there yet: this button must not send.
      if (sheet.dataset.formState === "loading") {
        e.preventDefault();
        return;
      }

      // Anchors can't be disabled: swallow a fast double tap instead.
      if (waBtn.classList.contains("is-opening")) {
        e.preventDefault();
        return;
      }

      const prepared =
        sheet.__tbOrderPayload || latestOrderSheetPayload || null;

      // With the form: nothing opens until it is valid. The finished URL is
      // set here, inside the click, so the browser follows it with the
      // user's gesture (mobile browsers don't treat it as a popup).
      const withForm = sheet.dataset.formState === "ready" && window.TBOrderForm;
      let orderRequest = null;
      if (withForm && prepared) {
        let result = null;
        try {
          result = window.TBOrderForm.prepareSend();
        } catch (error) {
          // Never let a form error send the half-empty message. Fall back
          // to the old plain link (contact lines to fill in WhatsApp).
          e.preventDefault();
          console.error("Order form failed:", error);
          setOrderSheetFormState(sheet, "fallback", prepared);
          showNotification(
            "We couldn't prepare your message. Tap the button again to open WhatsApp and add your details there.",
            "error",
          );
          return;
        }
        if (!result?.ok || !result.url) {
          e.preventDefault();
          return;
        }
        waBtn.setAttribute("href", result.url);
        orderRequest = result.request || null;
      }

      // WhatsApp is a real <a>; let the browser follow it. Never
      // preventDefault on the happy path.
      if (!prepared || !waBtn.getAttribute("href")) {
        e.preventDefault();
        showNotification(
          "Sorry, your order message didn't come together. Please try again.",
          "error",
        );
        return;
      }

      waBtn.classList.add("is-opening");
      waBtn.setAttribute("aria-busy", "true");

      // keepalive in trackSiteEvent lets this survive the navigation.
      // Unchanged by the form: no customer details, and order_key still
      // hashes the item-only message, so the same order counts once.
      trackSiteEvent("order_submitted", {
        amount: prepared.orderTotal,
        metadata: {
          channel: "whatsapp",
          order_type: prepared.type || "unknown",
          item_count: prepared.itemCount || 0,
          order_key: computeStatsOrderKey(
            prepared.waUrl || `${prepared.orderTotal}|${prepared.itemCount}`,
          ),
        },
      });

      // After the browser has the link: saving never delays WhatsApp.
      if (orderRequest) submitOrderRequestInBackground(orderRequest);

      // My orders: the request is kept on this device and, for a cart
      // order, the sent items leave the cart (Undo puts them back).
      if (orderRequest) {
        try {
          saveSentRequestToMyOrders(sheet, prepared, orderRequest);
        } catch (error) {
          debugWarn("My orders could not save the request:", error?.message);
        }
      }

      if (withForm) window.TBOrderForm.celebrate(waBtn);

      setTimeout(() => {
        waBtn.classList.remove("is-opening");
        waBtn.removeAttribute("aria-busy");
        // The customer's details leave the page's DOM once sent.
        if (sheet.dataset.formState === "ready" && prepared.waUrl) {
          waBtn.setAttribute("href", prepared.waUrl);
        }
      }, 500);

      closeBottomSheet(sheet);
    }
  });

  document.addEventListener("keydown", (e) => {
    const sheet = document.getElementById("order-bottom-sheet");
    if (!sheet || !sheet.classList.contains("visible")) return;
    if (e.key === "Escape") {
      closeBottomSheet(sheet);
      return;
    }
    // aria-modal: Tab cycles inside the panel.
    if (e.key === "Tab") {
      const panel = sheet.querySelector(".sheet-panel");
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll(
          'a[href], a[tabindex="0"], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary',
        ),
      ).filter(
        (node) => node.tabIndex >= 0 && node.getClientRects().length > 0,
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !panel.contains(active) || active === panel.querySelector("#order-sheet-title"))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}

/* ================== FIXED CART RENDERING WITH CLEAR BUTTON ================== */
async function renderCartOnOrderPage(shouldValidate = true) {
  const cartContainer = document.getElementById("cart-container");

  if (!cartContainer) return;

  let cart = readCart();

  const renderCartUI = (currentCart) => {
    // Looked up on every render: each one replaces the button with a clone, so
    // a second render (a price changed) would otherwise throw on the old one.
    const clearCartBtn = document.getElementById("clear-cart");
    // Clear container first
    cartContainer.innerHTML = "";

    syncCartPageState(currentCart.length === 0);

    if (currentCart.length === 0) {
      latestOrderSheetPayload = null;
      orderSummaryState.key = "";
      orderSummaryState.payload = null;
      // The empty intro above the container (order.html [data-cart-empty])
      // says it now; the "Most loved" row follows the section.

      // Hide clear cart button if cart is empty
      if (clearCartBtn) {
        clearCartBtn.style.display = "none";
        // Remove any existing event listener
        clearCartBtn.onclick = null;
      }
      return;
    }

    updateLiveOrderSummaryState(currentCart);

    // Show clear cart button only if there are items
    if (clearCartBtn) {
      clearCartBtn.style.display = "block";
      // Remove previous event listener and add new one
      const newClearCartBtn = clearCartBtn.cloneNode(true);
      clearCartBtn.parentNode.replaceChild(newClearCartBtn, clearCartBtn);

      // Get fresh reference
      const freshClearCartBtn = document.getElementById("clear-cart");
      freshClearCartBtn.addEventListener("click", (e) => {
        e.preventDefault();
        // One tap empties it, so the toast offers Undo (the same entries
        // go back exactly as they were).
        const previous = readCart();
        saveCart([]);
        renderCartOnOrderPage(false);
        showNotification("All clear. Your cart is empty.", "success", {
          icon: "trash",
          actionLabel: "Undo",
          onAction: () => {
            if (readCart().length === 0 && previous.length) {
              saveCart(previous);
              renderCartOnOrderPage(false);
              showNotification("Your cart is back.", "success");
            }
          },
        });
      });
    }

    // Render cart items
    currentCart.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "cart-row";
      row.dataset.index = index;

      // Check if item is unavailable
      const isUnavailable = item.unavailable;
      const unitPrice = getCartItemUnitPrice(item);
      const quantity = Math.max(1, Math.floor(parseNumber(item.quantity, 1)));
      const optionLines = getOrderItemOptionLines(item);

      // createElement + textContent (security round): name, image URL and
      // option text come from the cart in localStorage (first from the
      // database), so none of them goes through innerHTML. Same markup and
      // classes as before.
      const img = document.createElement("img");
      img.src = toSafeString(item.image) || CART_ROW_PLACEHOLDER_IMAGE;
      img.alt = toSafeString(item.name);
      img.width = 76;
      img.height = 76;
      img.loading = "lazy";
      img.decoding = "async";

      const info = document.createElement("div");
      info.className = "item-info";

      const head = document.createElement("div");
      head.className = "cart-row-head";
      const nameEl = document.createElement("strong");
      nameEl.className = "cart-row-name";
      nameEl.textContent = toSafeString(item.name);
      const removeBtn = document.createElement("button");
      removeBtn.className = "remove-item";
      removeBtn.textContent = "Remove";
      head.append(nameEl, removeBtn);
      info.appendChild(head);

      if (isUnavailable) {
        const note = document.createElement("div");
        note.className = "cart-row-unavailable";
        note.append(tbIcon("alert"), " This item is no longer available");
        info.appendChild(note);
      }

      if (optionLines.length > 0) {
        const list = document.createElement("ul");
        list.className = "cart-option-lines";
        optionLines.forEach((line) => {
          const li = document.createElement("li");
          li.textContent = line;
          list.appendChild(li);
        });
        info.appendChild(list);
      }

      const qty = document.createElement("div");
      qty.className = "qty-controls";
      const decrease = document.createElement("button");
      decrease.className = "qty-btn decrease";
      decrease.type = "button";
      decrease.textContent = "−";
      decrease.setAttribute("aria-label", "Decrease quantity");
      decrease.disabled = Boolean(isUnavailable) || quantity <= 1;
      const qtyDisplay = document.createElement("span");
      qtyDisplay.className = "qty-display";
      qtyDisplay.textContent = String(quantity);
      const increase = document.createElement("button");
      increase.className = "qty-btn increase";
      increase.type = "button";
      increase.textContent = "+";
      increase.setAttribute("aria-label", "Increase quantity");
      increase.disabled = Boolean(isUnavailable);
      const total = document.createElement("div");
      total.className = "cart-row-total";
      total.textContent = `₦${formatPrice(multiplyMoney(unitPrice, quantity))}`;
      qty.append(decrease, qtyDisplay, increase, total);
      info.appendChild(qty);

      row.append(img, info);

      cartContainer.appendChild(row);
    });

    // Add event listeners for cart items
    setupCartEventListeners();
  };

  // Render immediately so cart appears without delay
  renderCartUI(cart);

  // Validate in the background, then re-render if needed
  if (shouldValidate && cart.length > 0) {
    const validation = await validateCartItems();
    const validatedCart = updateCartWithValidation(validation.results);
    if (JSON.stringify(validatedCart) !== JSON.stringify(cart)) {
      renderCartUI(validatedCart);
    }
    // Say so when a price moved (the product's or a choice's).
    const repriced = toArray(validation.results).filter(
      (result) => result.status === "price_changed",
    );
    if (repriced.length === 1) {
      showNotification(`${repriced[0].name}: ${repriced[0].message}.`, "info");
    } else if (repriced.length > 1) {
      showNotification(`Prices updated for ${repriced.length} items in your cart.`, "info");
    }
  }
}

// Cart page (R-1): which intro shows (order.html [data-cart-empty] /
// [data-cart-filled]) and, while empty, the "Most loved" row under it.
// data-cart-state on the section drives the CSS (actions hidden when empty).
function syncCartPageState(isEmpty) {
  const section = document.querySelector(".cart-page");
  if (!section) return;
  const state = isEmpty ? "empty" : "filled";
  const changed = section.dataset.cartState !== state;
  section.dataset.cartState = state;
  const emptyIntro = section.querySelector("[data-cart-empty]");
  const filledIntro = section.querySelector("[data-cart-filled]");
  if (emptyIntro) emptyIntro.hidden = !isEmpty;
  if (filledIntro) filledIntro.hidden = isEmpty;
  const popular = document.getElementById("cart-most-loved");
  if (popular) {
    if (isEmpty) {
      renderCartPopularRow(changed).catch(() => {});
    } else {
      popular.hidden = true;
    }
  }
}

let cartPopularRenderToken = 0;
async function renderCartPopularRow(force = false) {
  const holder = document.getElementById("cart-most-loved");
  if (!holder) return;
  const token = ++cartPopularRenderToken;
  let items = [];
  try {
    const [menu] = await Promise.all([
      getMenuItems(false),
      window.TBPopular ? window.TBPopular.load().catch(() => []) : null,
    ]);
    items = toArray(menu).filter(isMenuItemAvailable);
  } catch {
    items = [];
  }
  if (token !== cartPopularRenderToken || !holder.isConnected) return;
  const cartEmpty = readCart().length === 0;
  const picked = cartEmpty ? pickMostLovedItems(items, 8) : [];
  if (picked.length === 0) {
    holder.hidden = true;
    return;
  }
  // The static skeleton in order.html is replaced by the real row.
  let section = holder.querySelector(".product-row.cart-popular-row");
  if (!section || force) {
    section = createProductRow({
      title: "Most loved",
      className: "cart-popular-row",
      seeAll: { href: "index.html?view=all", label: "products" },
    });
    section.querySelector(".product-row-title").id = "cart-most-loved-title";
    section.querySelector(".product-row-title").tabIndex = -1;
    holder.replaceChildren(section);
  }
  fillProductRow(section, picked, "menu");
  holder.hidden = false;
  enhanceProductRow(section);
  if (typeof syncQuickAddButtons === "function") syncQuickAddButtons(holder);
}

// "See what's popular" on the empty cart: scroll to the row, focus its title.
document.addEventListener("click", (event) => {
  const trigger = event.target?.closest?.("[data-cart-show-popular]");
  if (!trigger) return;
  event.preventDefault();
  const holder = document.getElementById("cart-most-loved");
  const go = () => {
    const title = document.getElementById("cart-most-loved-title");
    if (!holder || holder.hidden || !title) return false;
    const reduceMotion =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    holder.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    title.focus({ preventScroll: true });
    return true;
  };
  if (!go()) {
    renderCartPopularRow(false).then(go).catch(() => {});
  }
});

/* ================== HOME UX ENHANCEMENTS (HOME ONLY) ================== */
// Layout helpers for cards (height, intrinsic size, wrapping, mobile line
// clamp). The scroll reveal, ripple, 3D tilt and cursor glow that used to live
// around here were removed on purpose (low-end phones); don't reintroduce them.
function ensureHomeEnhancementStyles() {
  if (document.getElementById("home-enhancement-styles")) return;

  const style = document.createElement("style");
  style.id = "home-enhancement-styles";
  style.textContent = `
    .product-card {
      height: 100%;
    }
    #menu-container .product-card {
      content-visibility: auto;
      contain-intrinsic-size: auto 330px;
    }
    .product-card-title,
    .product-card-was,
    .product-card-now,
    .product-card-current {
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    @media (max-width: 768px) {
      .product-card-title {
        display: -webkit-box !important;
        -webkit-line-clamp: 2 !important;
        -webkit-box-orient: vertical !important;
        overflow: hidden !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function refreshHomeEnhancements() {
  ensureHomeEnhancementStyles();
}


let postRenderEnhanceRaf = 0;
function schedulePostRenderEnhancements() {
  if (postRenderEnhanceRaf) {
    cancelAnimationFrame(postRenderEnhanceRaf);
    postRenderEnhanceRaf = 0;
  }

  postRenderEnhanceRaf = requestAnimationFrame(() => {
    postRenderEnhanceRaf = 0;
    refreshHomeEnhancements();
  });
}

window.addEventListener(TB_PERF_PROFILE_EVENT, () => {
  schedulePostRenderEnhancements();
});

// Refresh enhancements after SPA navigation swaps the DOM
window.addEventListener("spa:navigated", () => {
  setTimeout(() => {
    schedulePostRenderEnhancements();
  }, 0);
});

window.addEventListener("spa:reinitialized", () => {
  setTimeout(() => {
    schedulePostRenderEnhancements();
  }, 0);
});

/* ================== MY ORDERS (header button + lazy load) ==================
   scripts/my-orders.js holds My orders; this is only what every page needs:
   show the header button (and its dot) from the device's list, and load
   my-orders.js when there is something to check, a "sent" card to show
   again, or the My orders page is open. A device with no requests or
   orders loads nothing extra. boot-header.js draws the button at first
   paint; this redraws it after an SPA swap (the header is replaced) and
   when another tab changes the list. */
const MY_ORDERS_KEY = "toke_bakes_my_orders_v1";
const MY_ORDERS_SCRIPT = "scripts/my-orders.js";
const MY_ORDERS_TOAST_MS = 15 * 60 * 1000;
let tbMyOrdersScriptPromise = null;

function tbReadMyOrdersEntries() {
  try {
    const data = JSON.parse(localStorage.getItem(MY_ORDERS_KEY) || "null");
    return data && Array.isArray(data.entries) ? data.entries.filter((e) => e && typeof e === "object") : [];
  } catch {
    return [];
  }
}

function tbSyncMyOrdersHeader() {
  if (window.TBMyOrders) {
    window.TBMyOrders.syncHeader();
    return;
  }
  const entries = tbReadMyOrdersEntries();
  const unseen = entries.some((e) => typeof e.sig === "string" && e.seen !== e.sig);
  document.querySelectorAll("[data-my-orders-link]").forEach((link) => {
    link.hidden = entries.length === 0;
    link.toggleAttribute("data-unseen", unseen);
    link.setAttribute("aria-label", unseen ? "My orders, new update" : "My orders");
  });
}

function tbLoadMyOrdersScript() {
  if (window.TBMyOrders) return Promise.resolve();
  if (tbMyOrdersScriptPromise) return tbMyOrdersScriptPromise;
  tbMyOrdersScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${MY_ORDERS_SCRIPT}"]`);
    const node = existing || document.createElement("script");
    node.addEventListener("load", () => resolve(), { once: true });
    node.addEventListener("error", () => {
      tbMyOrdersScriptPromise = null;
      reject(new Error("My orders did not load"));
    }, { once: true });
    if (!existing) {
      node.src = MY_ORDERS_SCRIPT;
      node.async = true;
      document.body.appendChild(node);
    }
  });
  return tbMyOrdersScriptPromise;
}

// On idle, and only when needed: a waiting request, an order still on its
// way, or a "sent" card to show again after a reload.
function tbMaybeLoadMyOrders() {
  if (window.TBMyOrders) return;
  const now = Date.now();
  const needed = tbReadMyOrdersEntries().some(
    (e) =>
      (e.kind === "request" && e.status === "waiting") ||
      (e.kind === "order" && e.stage !== "delivered" && e.stage !== "cancelled") ||
      (e.toastPending && now - Number(e.createdAt || 0) < MY_ORDERS_TOAST_MS),
  );
  if (!needed) return;
  const run = () => tbLoadMyOrdersScript().catch(() => {});
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 3000 });
  } else {
    setTimeout(run, 1200);
  }
}

// The My orders page reached by an SPA swap: its own <script> didn't run.
function tbMountMyOrdersPage() {
  if (!document.getElementById("my-orders-root")) return;
  tbLoadMyOrdersScript()
    .then(() => window.TBMyOrders?.mount())
    .catch(() => {});
}

window.addEventListener("spa:swapped", () => tbSyncMyOrdersHeader());
window.addEventListener("spa:reinitialized", () => tbMountMyOrdersPage());
window.addEventListener("storage", (event) => {
  if (event.key === MY_ORDERS_KEY || event.key === null) tbSyncMyOrdersHeader();
});
document.addEventListener("DOMContentLoaded", () => {
  tbSyncMyOrdersHeader();
  tbMaybeLoadMyOrders();
});

/* The PWA install button ("Install" / "Add to home screen") was removed in
   R-1 along with the manifest and the service worker. */

/* ================== FIXED CART EVENT HANDLING ================== */
function setupCartEventListeners() {
  const cartContainer = document.getElementById("cart-container");
  if (!cartContainer) return;

  if (cartContainer.dataset.listenersAttached === "true") return;
  cartContainer.dataset.listenersAttached = "true";

  // Add fresh event listener
  cartContainer.addEventListener("click", function (e) {
    const target = e.target;
    const row = target.closest(".cart-row");

    if (!row) return;

    const index = parseInt(row.dataset.index);
    let cart = readCart();

    if (isNaN(index) || index < 0 || index >= cart.length) return;

    // Handle quantity buttons
    if (target.classList.contains("qty-btn")) {
      e.preventDefault();
      e.stopPropagation();

      if (target.classList.contains("increase")) {
        cart[index].quantity =
          Math.max(1, Math.floor(parseNumber(cart[index].quantity, 1))) + 1;
      } else if (target.classList.contains("decrease")) {
        // Do not allow quantity to drop below 1
        const currentQty = Math.max(
          1,
          Math.floor(parseNumber(cart[index].quantity, 1)),
        );
        if (currentQty > 1) {
          cart[index].quantity = currentQty - 1;
        } else {
          row.classList.remove("qty-bump");
          // Force reflow so animation retriggers
          void row.offsetWidth;
          row.classList.add("qty-bump");
          return;
        }
      }

      saveCart(cart);
      renderCartOnOrderPage(false);
    }

    // Handle remove button
    if (target.classList.contains("remove-item")) {
      e.preventDefault();
      e.stopPropagation();

      cart.splice(index, 1);
      saveCart(cart);
      renderCartOnOrderPage(false);
      showNotification("Removed from your cart.", "success", { icon: "trash" });
    }
  });
}

// Keep cart UI in sync across SPA navigation and immediate cart adds
let cartUpdatedRaf = 0;
window.addEventListener("cart:updated", (event) => {
  const incomingCart = toArray(event?.detail?.cart);
  if (incomingCart.length) {
    updateLiveOrderSummaryState(incomingCart);
  } else {
    updateLiveOrderSummaryState(readCart());
  }

  if (cartUpdatedRaf) return;
  cartUpdatedRaf = requestAnimationFrame(() => {
    cartUpdatedRaf = 0;
    if (document.getElementById("cart-container")) {
      Promise.resolve(renderCartOnOrderPage(false)).catch(() => {});
    }
  });
});

// Initialize when DOM is loaded
document.addEventListener("DOMContentLoaded", async () => {
  debugLog("Initializing Toke Bakes with Enhanced Sync...");

  ensureContentCacheVersion();
  // Flash bar (8c-2): cached render first, never awaited, so it can't delay content.
  refreshSiteSettings(false).catch(() => {});
  document
    .querySelectorAll("img.logo-sm, img.hero-logo")
    .forEach((img) => {
      if (img?.src) {
        warmImageInBackground(img.src, "high");
      }
    });
  warmCachedContentImages();
  window.addEventListener("carousel:ready", () => {
    document
      .querySelectorAll(".hero-carousel img.slide-image")
      .forEach((img, index) => {
        // Inside a <picture> the src is the desktop art; phones use the
        // <source> crop, so warm only what the browser actually chose (R-1).
        const url =
          img?.currentSrc || (img?.closest("picture") ? "" : img?.src);
        if (url) {
          warmImageInBackground(url, index === 0 ? "high" : "auto");
        }
      });
  });
  ensureChatWidgetScriptLoaded();
  trackCurrentPageView(true);

  // Initialize cart count immediately to prevent flash
  refreshCartCount();
  updateLiveOrderSummaryState(readCart());

  // STEP 2: Initialize sync system
  try {
    if (
      window.websiteUpdater &&
      typeof window.websiteUpdater.destroy === "function"
    ) {
      window.websiteUpdater.destroy();
    }
    window.websiteUpdater = new WebsiteAutoUpdater();
  } catch (error) {
    console.error("WebsiteAutoUpdater failed to initialize:", error);
    window.websiteUpdater = null;
  }

  // STEP 3: Initialize everything else
  initMenuInteractions();
  initProductCardLinkInteractions();
  initProductCardQuickAdd();
  initOrderFunctionality();
  initOrderFormWarmup();
  initReviewsLazy();
  // R-1: no service worker any more; clean up after the old one.
  tbCleanupRetiredServiceWorker();

  // STEP 4: Load dynamic content (this will use cache first)
  try {
    await loadDynamicContent();
  } catch (error) {
    console.error("Failed to load initial content:", error);
  }

  schedulePostRenderEnhancements();

  // If on order page, render cart
  if (currentPage.includes("order")) {
    await renderCartOnOrderPage(true);
  }

  // Update copyright year
  syncAutoYearBadges();

  debugLog("Toke Bakes fully initialized");
});
