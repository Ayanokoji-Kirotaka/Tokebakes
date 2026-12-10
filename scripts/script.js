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
if (typeof window !== "undefined" && window.__tbInitialContentReady !== true) {
  window.__tbInitialContentReady = false;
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
      Number(localStorage.getItem("toke_bakes_content_version") || "0") || 0;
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
          const previousVersion = Number(this.lastAppliedVersion || 0) || 0;
          const shouldNotifyUser =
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

    window.addEventListener(
      "beforeunload",
      () => {
        this.destroy();
      },
      { once: true },
    );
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

  async refreshAffectedContent(changeType = "all", payload = {}) {
    const normalizedChangeType = this.normalizeChangeType(changeType);
    const forceReloadVersion = this.shouldForceHardReload(
      normalizedChangeType,
      payload,
    );
    if (forceReloadVersion > 0) {
      this.triggerHardReload(forceReloadVersion);
    }
    const shouldRefreshCarousel =
      normalizedChangeType === "carousel" || normalizedChangeType === "all";

    const runContentRefresh = async (target) => {
      if (target === "featured" && typeof loadFeaturedItems === "function") {
        await loadFeaturedItems(true, true);
        return;
      }
      if (target === "menu" && typeof loadMenuItems === "function") {
        await loadMenuItems(true, true);
        // Featured cards show their linked menu item's price.
        if (document.getElementById("featured-container")) {
          await loadFeaturedItems(true, true);
        }
        if (window.TBProductPage) await window.TBProductPage.refresh("menu");
        return;
      }
      if (target === "specials" && typeof loadSpecialItems === "function") {
        await loadSpecialItems(true, true);
        // The storefront shows specials behind its "Specials" chip.
        if (document.querySelector('#menu-container[data-catalogue="true"]')) {
          await loadStorefrontSpecials(true, true);
        }
        if (window.TBProductPage) await window.TBProductPage.refresh("special");
        return;
      }
      if (typeof loadDynamicContent === "function") {
        await loadDynamicContent(true, true);
      }
    };

    if (normalizedChangeType === "all") {
      clearContentCaches();
      requestDynamicCacheClearFromServiceWorker();
      await runContentRefresh("all");
    } else {
      clearContentCachesForChange(normalizedChangeType);
      requestDynamicCacheClearFromServiceWorker();
      await runContentRefresh(normalizedChangeType);
    }

    if (
      (normalizedChangeType === "theme" || normalizedChangeType === "all") &&
      window.ThemeManager &&
      typeof window.ThemeManager.checkForThemeUpdates === "function"
    ) {
      await window.ThemeManager.checkForThemeUpdates(true);
    }

    if (shouldRefreshCarousel) {
      if (window.heroCarousel) {
        if (typeof window.heroCarousel.refresh === "function") {
          await window.heroCarousel.refresh(true, { showLoading: false });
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
      (normalizedChangeType === "menu" ||
        normalizedChangeType === "all" ||
        normalizedChangeType === "theme")
    ) {
      await renderCartOnOrderPage(true);
      debugLog("Cart refreshed after content sync");
    }

    if (payload?._notifyUser && typeof showNotification === "function") {
      showNotification("New updates are now live.", "info");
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

// ================== DATA SOURCE CONFIGURATION ==================

const useSupabase = true; // Always use Supabase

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

function shouldUseConservativePerfMode(profile = getRuntimePerfProfile()) {
  return Boolean(profile?.conservativeMode);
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

function getAdaptiveImageHints(index = 0) {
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
const MENU_OPTIONS_CACHE_DURATION = 60 * 1000;
const CONTENT_CONTAINER_IDS = [
  "featured-container",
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
let renderedFeaturedItemLookup = new Map();
let renderedSpecialItemLookup = new Map();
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

  const featuredKey = `${API_ENDPOINTS.FEATURED}_data`;
  const specialsEndpoint =
    window.API_ENDPOINTS?.SPECIALS || API_ENDPOINTS.SPECIALS || "";
  const specialsKey = specialsEndpoint
    ? `${specialsEndpoint}_data`
    : SPECIALS_CACHE_KEY;

  warmFromRows(readCachedDatasetRows(featuredKey), 8, 2);
  warmFromRows(readCachedDatasetRows(MENU_CACHE_KEY), 14, 3);
  warmFromRows(readCachedDatasetRows(specialsKey), 12, 2);
  warmFromRows(readCachedDatasetRows("hero_carousel_data"), 5, 2);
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
      const linked = normalizeItemId(item?.linked_menu_item_id);
      return `${id}|${updated}|${image}|${title}|${price}|${active}|${linked}`;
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
  featured:
    "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmZlNWNjIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzMzMyIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPkZlYXR1cmVkPC90ZXh0Pjwvc3ZnPg==",
  menu: "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmZlNWNjIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzMzMyIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPk1lbnUgSXRlbTwvdGV4dD48L3N2Zz4=",
  specials:
    "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmZlNWNjIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzMzMyIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPlNwZWNpYWw8L3RleHQ+PC9zdmc+",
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
  "icon-192.png",
  "icon-192-v2.png",
  "icon-192-v3.png",
  "icon-512.png",
  "icon-512-v2.png",
  "icon-512-v3.png",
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
let siteEventSessionId = null;
let lastTrackedPagePath = "";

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
  if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.ANON_KEY) return;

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
      apikey: SUPABASE_CONFIG.ANON_KEY,
      Authorization: `Bearer ${SUPABASE_CONFIG.ANON_KEY}`,
    },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}

function trackCurrentPageView(force = false) {
  const path = toSafeString(window.location.pathname, "/") || "/";
  if (!force && lastTrackedPagePath === path) return;
  lastTrackedPagePath = path;

  trackSiteEvent("page_view", {
    pagePath: path,
    metadata: { page: path },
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

function normalizeDateOnly(value) {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString().split("T")[0];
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

function normalizeBadgeIcon(value, fallback = "fire") {
  const normalized = toSafeString(value, fallback).slice(0, 8);
  return normalized || fallback;
}

function normalizeFeaturedItem(rawItem = {}, index = 0) {
  return {
    id: rawItem.id ?? `featured-${index}`,
    title: toSafeString(rawItem.title || rawItem.name, "Featured Item"),
    description: toSafeString(
      rawItem.description || rawItem.subtitle || rawItem.summary,
      "",
    ),
    image: resolveImageForDisplay(
      rawItem.image || rawItem.image_url || rawItem.src,
      PUBLIC_IMAGE_PLACEHOLDERS.featured,
    ),
    price: toMoney(
      parseNumber(rawItem.price ?? rawItem.amount ?? rawItem.cost, 0),
      0,
    ),
    original_price: normalizeOriginalPrice(
      rawItem.original_price ?? rawItem.old_price ?? rawItem.previous_price,
    ),
    is_special: parseBoolean(rawItem.is_special, false),
    badge_right_text: toSafeString(rawItem.badge_right_text, "SPECIAL"),
    badge_right_icon: normalizeBadgeIcon(rawItem.badge_right_icon, "fire"),
    cta_label: toSafeString(rawItem.cta_label, "Order Now"),
    menu_item_id: normalizeItemId(rawItem.menu_item_id ?? rawItem.menuItemId) || null,
    display_order: parseNumber(rawItem.display_order, index),
    is_active: parseBoolean(rawItem.is_active ?? rawItem.active, true),
    start_date: normalizeDateOnly(rawItem.start_date || rawItem.startDate),
    end_date: normalizeDateOnly(rawItem.end_date || rawItem.endDate),
    created_at: rawItem.created_at || rawItem.createdAt || null,
  };
}

function normalizeMenuItem(rawItem = {}, index = 0) {
  return {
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
    image: resolveImageForDisplay(
      rawItem.image || rawItem.image_url || rawItem.src,
      PUBLIC_IMAGE_PLACEHOLDERS.menu,
    ),
    is_special: parseBoolean(rawItem.is_special, false),
    badge_right_text: toSafeString(rawItem.badge_right_text, "SPECIAL"),
    badge_right_icon: normalizeBadgeIcon(rawItem.badge_right_icon, "fire"),
    cta_label: toSafeString(rawItem.cta_label, "Preferences"),
    is_available: parseBoolean(
      rawItem.is_available ?? rawItem.available ?? rawItem.is_active,
      true,
    ),
    display_order: parseNumber(rawItem.display_order, index),
    created_at: rawItem.created_at || rawItem.createdAt || null,
    category: toSafeString(rawItem.category || "pastries", "pastries"),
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
}

function normalizeSpecialItem(rawItem = {}, index = 0) {
  const width = parseNumber(rawItem.width, null);
  const height = parseNumber(rawItem.height, null);
  return {
    id: rawItem.id ?? `special-${index}`,
    title: toSafeString(
      rawItem.title || rawItem.alt || rawItem.name,
      "Special Offer",
    ),
    description: toSafeString(
      rawItem.description || rawItem.summary || rawItem.caption,
      "",
    ),
    image: resolveImageForDisplay(
      rawItem.image_url || rawItem.image || rawItem.src,
      PUBLIC_IMAGE_PLACEHOLDERS.specials,
    ),
    image_url: toSafeString(rawItem.image_url || rawItem.image || rawItem.src),
    price: toMoney(
      parseNumber(rawItem.price ?? rawItem.amount ?? rawItem.cost, 0),
      0,
    ),
    original_price: normalizeOriginalPrice(
      rawItem.original_price ?? rawItem.old_price ?? rawItem.previous_price,
    ),
    is_special: parseBoolean(rawItem.is_special, false),
    badge_right_text: toSafeString(rawItem.badge_right_text, "SPECIAL"),
    badge_right_icon: normalizeBadgeIcon(rawItem.badge_right_icon, "fire"),
    cta_label: toSafeString(rawItem.cta_label, "Order Now"),
    is_active: parseBoolean(rawItem.is_active ?? rawItem.active, true),
    width: Number.isFinite(width) && width > 0 ? Math.round(width) : null,
    height: Number.isFinite(height) && height > 0 ? Math.round(height) : null,
    display_order: parseNumber(rawItem.display_order, index),
    created_at: rawItem.created_at || rawItem.createdAt || null,
    updated_at: rawItem.updated_at || rawItem.updatedAt || null,
  };
}

function normalizeFeaturedItems(items) {
  const normalized = toArray(items).map((item, index) =>
    normalizeFeaturedItem(item, index),
  );
  return sortByDisplayAndCreated(normalized);
}

function normalizeMenuItems(items) {
  const normalized = toArray(items).map((item, index) =>
    normalizeMenuItem(item, index),
  );
  return sortByDisplayAndCreated(normalized);
}

function normalizeSpecialItems(items) {
  const normalized = toArray(items).map((item, index) =>
    normalizeSpecialItem(item, index),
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
    created_at: rawGroup.created_at || rawGroup.createdAt || null,
  };
}

function normalizeProductOptionValue(rawValue = {}, index = 0) {
  const groupId = normalizeItemId(rawValue.group_id);
  if (!groupId) return null;

  return {
    id: normalizeItemId(rawValue.id) || `value-${index}`,
    group_id: groupId,
    name: toSafeString(rawValue.name, "Option"),
    price_adjustment: parseNumber(rawValue.price_adjustment, 0),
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
    const groupValues = (valuesByGroup.get(normalizedGroup.id) || []).sort(
      (a, b) => {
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

async function getMenuOptionMap(forceRefresh = false) {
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
      const groupEndpoint = getMenuOptionGroupsEndpoint();
      const valueEndpoint = getMenuOptionValuesEndpoint();
      const groupsQuery =
        "?select=id,product_id,name,type,required,max_selections,created_at,updated_at&order=created_at.asc";
      const valuesQuery =
        "?select=id,group_id,name,price_adjustment,created_at,updated_at&order=created_at.asc";

      const [groupsRaw, valuesRaw] = await Promise.all([
        loadFromSupabase(groupEndpoint, groupsQuery, { forceRefresh }),
        loadFromSupabase(valueEndpoint, valuesQuery, { forceRefresh }),
      ]);

      const groups = toArray(groupsRaw);
      const values = toArray(valuesRaw);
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
    return await requestPromise;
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

function normalizeQuery(query) {
  if (!query) {
    return "?select=*&order=created_at.desc";
  }
  return query.startsWith("?") ? query : `?${query}`;
}

function todayISO() {
  return new Date().toISOString().split("T")[0];
}

function buildFeaturedQuery() {
  return `?select=*&order=display_order.asc,created_at.desc`;
}

function buildMenuQuery() {
  return `?select=*&order=display_order.asc,created_at.desc`;
}

function buildSpecialsQuery() {
  return `?select=*&order=display_order.asc,created_at.desc`;
}

function isFeaturedActive(item) {
  if (!parseBoolean(item?.is_active, true)) {
    return false;
  }

  const today = todayISO();
  const startDate = normalizeDateOnly(item?.start_date);
  const endDate = normalizeDateOnly(item?.end_date);

  if (startDate && startDate > today) {
    return false;
  }
  if (endDate && endDate < today) {
    return false;
  }

  return true;
}

function isSpecialItemActive(item) {
  return parseBoolean(item?.is_active, true);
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
    !window.SUPABASE_CONFIG.ANON_KEY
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
          apikey: SUPABASE_CONFIG.ANON_KEY,
          Authorization: `Bearer ${SUPABASE_CONFIG.ANON_KEY}`,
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
    const freshItems = normalizeMenuItems(
      await loadFromSupabase(API_ENDPOINTS.MENU, buildMenuQuery(), {
        forceRefresh,
      }),
    );

    cachedMenuItems = freshItems;
    cacheTimestamp = now;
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

// ================== PUBLIC EMPTY STATES ==================
// Customers see these. Never put admin or developer instructions here.

// The featured row is merchandising: when there is nothing to feature, hide the
// whole section instead of telling customers it is empty.
function setFeaturedSectionVisible(container, visible) {
  const section = container?.closest("section");
  if (section) section.hidden = !visible;
}

function showFeaturedEmptyState(container) {
  if (!container) return;
  container.replaceChildren();
  setFeaturedSectionVisible(container, false);
}

function showMenuEmptyState(container) {
  if (!container) return;
  container.innerHTML = `
    <div class="empty-state">
      <i class="fas fa-utensils"></i>
      <p>Our menu is being prepared.</p>
      <p class="small">Delicious items coming soon!</p>
    </div>
  `;
  if (container.dataset.catalogue === "true" && window.TBStorefront) {
    window.TBStorefront.clear(container);
  }
}

// ================== LOAD FEATURED ITEMS - FIXED VERSION ==================
async function loadFeaturedItems(forceReload = false, silentRefresh = false) {
  const container = document.getElementById("featured-container");
  if (!container) return;

  // Check if we already have content to prevent flash
  if (
    container.children.length > 0 &&
    !container.querySelector(".loading-message") &&
    !forceReload
  ) {
    debugLog("Featured items already loaded, skipping");
    return;
  }

  // Check cache first - don't show loading if we have cached data
  const dataCacheKey = `${API_ENDPOINTS.FEATURED}_data`;
  let cachedData = null;

  const allowCachedView = !forceReload || silentRefresh;
  if (allowCachedView) {
    const cached = localStorage.getItem(dataCacheKey);
    try {
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.timestamp < CACHE_DURATION_GENERAL) {
          cachedData = normalizeFeaturedItems(parsed.data);
          debugLog("Using cached featured items");
        }
      }
    } catch (e) {}
  }

  if (cachedData !== null) {
    const cachedActive = cachedData.filter(isFeaturedActive);
    if (cachedActive.length > 0) {
      renderFeaturedItems(container, cachedActive);
    } else {
      showFeaturedEmptyState(container);
    }
    setContainerLoading(container, false);
    if (!forceReload) return;
  }

  const shouldShowLoading = cachedData === null && !silentRefresh;

  let loadingTimeout = null;

  // Only show loading if no cache
  if (shouldShowLoading) {
    setContainerLoading(container, true);
    container.innerHTML = `
      <div class="loading-message">
        <div class="loading-spinner"></div>
        <p>Loading featured creations...</p>
      </div>
    `;

    // Show empty state after 5 seconds if data hasn't loaded
    loadingTimeout = setTimeout(() => {
      if (container.querySelector(".loading-message")) {
        showFeaturedEmptyState(container);
        setContainerLoading(container, false);
      }
    }, 5000);
  }

  try {
    // Featured cards take their price (and later their product link) from the
    // linked menu item, so fetch the menu in parallel. A failed menu fetch must
    // not block featured cards: they just render without a price.
    const [featuredResult, menuResult] = await Promise.allSettled([
      loadFromSupabase(API_ENDPOINTS.FEATURED, buildFeaturedQuery(), {
        forceRefresh: forceReload,
      }),
      getMenuItems(forceReload),
    ]);
    if (featuredResult.status === "rejected") throw featuredResult.reason;
    const freshItems = normalizeFeaturedItems(featuredResult.value);
    const menuItems =
      menuResult.status === "fulfilled" ? menuResult.value : undefined;
    if (menuItems) {
      try {
        localStorage.setItem(
          MENU_CACHE_KEY,
          JSON.stringify({ data: menuItems, timestamp: Date.now() }),
        );
      } catch {}
    }

    // Clear loading timeout since data arrived
    if (loadingTimeout) clearTimeout(loadingTimeout);

    // Cache successful response (even if empty) so stale content doesn't linger.
    try {
      localStorage.setItem(
        dataCacheKey,
        JSON.stringify({ data: freshItems, timestamp: Date.now() }),
      );
    } catch (e) {}

    const items = freshItems.filter(isFeaturedActive);

    if (!items || items.length === 0) {
      showFeaturedEmptyState(container);
      setContainerLoading(container, false);
      return;
    }

    renderFeaturedItems(container, items, menuItems);
    setContainerLoading(container, false);
  } catch (error) {
    // Clear loading timeout on error
    if (loadingTimeout) clearTimeout(loadingTimeout);

    console.error("Error loading featured items:", error);

    // If error but we have cached data, keep showing it (including empty-state).
    if (cachedData !== null) {
      const cachedActive = cachedData.filter(isFeaturedActive);
      if (cachedActive.length > 0) {
        renderFeaturedItems(container, cachedActive);
      } else {
        showFeaturedEmptyState(container);
      }
    } else {
      // The catalogue below shows its own error if the connection is down; a
      // second error box above it adds nothing, so drop the optional row.
      showFeaturedEmptyState(container);
    }
  } finally {
    if (shouldShowLoading) {
      setContainerLoading(container, false);
    }
  }
}

// ================== LOAD MENU ITEMS - FIXED VERSION ==================
async function loadMenuItems(forceReload = false, silentRefresh = false) {
  const container = document.getElementById("menu-container");
  if (!container) return;

  // Check if we already have content to prevent flash
  if (
    container.children.length > 0 &&
    !container.querySelector(".loading-message") &&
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
    setContainerLoading(container, true);
    container.innerHTML = `
      <div class="loading-message">
        <div class="loading-spinner"></div>
        <p>Loading menu items...</p>
      </div>
    `;

    // Show empty state after 5 seconds if data hasn't loaded
    loadingTimeout = setTimeout(() => {
      if (container.querySelector(".loading-message")) {
        showMenuEmptyState(container);
        setContainerLoading(container, false);
      }
    }, 5000);
  }

  try {
    // Try to load fresh data
    const [menuItems] = await Promise.all([
      getMenuItems(forceReload),
      getMenuOptionMap(forceReload),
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
      container.innerHTML = `
        <div class="empty-state error">
          <i class="fas fa-exclamation-triangle"></i>
          <p>Unable to load menu.</p>
          <p class="small">Please try again later</p>
        </div>
      `;
      if (container.dataset.catalogue === "true" && window.TBStorefront) {
        window.TBStorefront.clear(container);
      }
    }
  } finally {
    if (shouldShowLoading) {
      setContainerLoading(container, false);
    }
  }
}

// ================== LOAD SPECIALS - FIXED VERSION ==================
async function loadSpecialItems(forceReload = false, silentRefresh = false) {
  const container = document.getElementById("specials-container");
  if (!container) return;

  // Check if we already have content to prevent flash
  if (
    container.children.length > 0 &&
    !container.querySelector(".loading-message") &&
    !forceReload
  ) {
    debugLog("Specials already loaded, skipping");
    return;
  }

  // Check cache first
  const specialsEndpoint =
    window.API_ENDPOINTS?.SPECIALS || "/rest/v1/specials";
  if (!specialsEndpoint) {
    container.innerHTML = `
      <div class="empty-state error">
        <i class="fas fa-exclamation-triangle"></i>
        <p>Specials are unavailable right now.</p>
        <p class="small">Please try again later.</p>
      </div>
    `;
    return;
  }
  const dataCacheKey =
    specialsEndpoint && specialsEndpoint.length > 0
      ? `${specialsEndpoint}_data`
      : SPECIALS_CACHE_KEY;
  let cachedData = null;

  const allowCachedView = !forceReload || silentRefresh;
  if (allowCachedView) {
    try {
      const cached = localStorage.getItem(dataCacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.timestamp < CACHE_DURATION_GENERAL) {
          cachedData = normalizeSpecialItems(parsed.data).filter(
            isSpecialItemActive,
          );
          debugLog("Using cached specials");
        }
      }
    } catch (e) {}
  }

  if (cachedData !== null) {
    if (cachedData.length > 0) {
      renderSpecialItems(container, cachedData);
    } else {
      container.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-tag"></i>
          <p>No specials right now.</p>
          <p class="small">Check back soon for fresh offers.</p>
        </div>
      `;
    }
    setContainerLoading(container, false);
    if (!forceReload) return;
  }

  const shouldShowLoading = cachedData === null && !silentRefresh;

  let loadingTimeout = null;

  // Only show loading if no cache
  if (shouldShowLoading) {
    setContainerLoading(container, true);
    container.innerHTML = `
      <div class="loading-message">
        <div class="loading-spinner"></div>
        <p>Loading specials...</p>
      </div>
    `;

    // Show empty state after 5 seconds if data hasn't loaded
    loadingTimeout = setTimeout(() => {
      if (container.querySelector(".loading-message")) {
        container.innerHTML = `
          <div class="empty-state">
            <i class="fas fa-tag"></i>
            <p>No specials right now.</p>
            <p class="small">Check back soon for fresh offers.</p>
          </div>
        `;
        setContainerLoading(container, false);
      }
    }, 5000);
  }

  try {
    // Try to load fresh data
    const items = normalizeSpecialItems(
      await loadFromSupabase(specialsEndpoint, buildSpecialsQuery(), {
        forceRefresh: forceReload,
      }),
    ).filter(isSpecialItemActive);

    // Clear loading timeout since data arrived
    if (loadingTimeout) clearTimeout(loadingTimeout);

    // Cache successful response (even if empty) so stale content doesn't linger.
    try {
      localStorage.setItem(
        dataCacheKey,
        JSON.stringify({ data: items, timestamp: Date.now() }),
      );
    } catch (e) {}

    if (!items || items.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-tag"></i>
          <p>No specials right now.</p>
          <p class="small">Check back soon for fresh offers.</p>
        </div>
      `;
      setContainerLoading(container, false);
      return;
    }

    renderSpecialItems(container, items);
    setContainerLoading(container, false);
  } catch (error) {
    // Clear loading timeout on error
    if (loadingTimeout) clearTimeout(loadingTimeout);

    console.error("Error loading specials:", error);

    // If error but we have cached data, keep showing it (including empty-state).
    if (cachedData !== null) {
      if (cachedData.length > 0) {
        renderSpecialItems(container, cachedData);
      } else {
        container.innerHTML = `
          <div class="empty-state">
            <i class="fas fa-tag"></i>
            <p>No specials right now.</p>
            <p class="small">Check back soon for fresh offers.</p>
          </div>
        `;
      }
    } else {
      container.innerHTML = `
        <div class="empty-state error">
          <i class="fas fa-exclamation-triangle"></i>
          <p>Unable to load specials.</p>
          <p class="small">Please check your connection</p>
        </div>
      `;
    }
  } finally {
    if (shouldShowLoading) {
      setContainerLoading(container, false);
    }
  }
}

// Storefront: featured row and catalogue load independently, so a slow or
// failed featured request never holds back the products (and vice versa).
async function loadStorefrontContent(forceReload = false, silentRefresh = false) {
  await Promise.allSettled([
    loadFeaturedItems(forceReload, silentRefresh),
    loadMenuItems(forceReload, silentRefresh),
    loadStorefrontSpecials(forceReload, silentRefresh),
  ]);
}

// Specials-table rows for the storefront's "Specials" view (?view=specials).
// They have no container of their own: TBStorefront shows them in the
// catalogue grid while the Specials chip is on. Same cache key and TTL as the
// old specials page, so the product page's special lookup shares it.
function setStorefrontSpecials(items, status) {
  if (Array.isArray(items)) {
    renderedSpecialItemLookup = new Map();
    items.forEach((item) => {
      const itemId = normalizeItemId(item.id);
      if (itemId) renderedSpecialItemLookup.set(itemId, item);
    });
  }
  updateStorefrontSpecialsRow(items);
  if (window.TBStorefront) window.TBStorefront.setSpecials(items, status);
}

async function loadStorefrontSpecials(forceReload = false, silentRefresh = false) {
  if (!document.querySelector('#menu-container[data-catalogue="true"]')) return;
  const specialsEndpoint =
    window.API_ENDPOINTS?.SPECIALS || "/rest/v1/specials";
  const dataCacheKey = `${specialsEndpoint}_data`;
  let cachedData = null;

  if (!forceReload || silentRefresh) {
    try {
      const parsed = JSON.parse(localStorage.getItem(dataCacheKey) || "null");
      if (
        parsed &&
        Array.isArray(parsed.data) &&
        Date.now() - Number(parsed.timestamp || 0) < CACHE_DURATION_GENERAL
      ) {
        cachedData = normalizeSpecialItems(parsed.data).filter(
          isSpecialItemActive,
        );
      }
    } catch {}
  }

  if (cachedData !== null) {
    setStorefrontSpecials(cachedData);
    if (!forceReload) return;
  }

  try {
    const items = normalizeSpecialItems(
      await loadFromSupabase(specialsEndpoint, buildSpecialsQuery(), {
        forceRefresh: forceReload,
      }),
    ).filter(isSpecialItemActive);
    // Cache even an empty result so a removed special doesn't linger.
    try {
      localStorage.setItem(
        dataCacheKey,
        JSON.stringify({ data: items, timestamp: Date.now() }),
      );
    } catch {}
    setStorefrontSpecials(items);
  } catch (error) {
    console.error("Error loading specials:", error);
    // A failed background refresh keeps whatever the shopper already sees.
    if (cachedData === null && !silentRefresh) {
      setStorefrontSpecials(null, "error");
    }
  }
}

// ================== LOAD DYNAMIC CONTENT - FIXED VERSION ==================
async function loadDynamicContent(forceReload = false, silentRefresh = false) {
  await waitForThemeReady();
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
      {
        matches: (page) => page.includes("specials"),
        label: "specials",
        handler: loadSpecialItems,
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
      const existingLoader = container.querySelector(".loading-message");

      // If this container is still on its initial stub loader, keep it masked to prevent flashing.
      const hasOnlyLoader =
        existingLoader && container.children && container.children.length === 1;

      if (hasOnlyLoader) {
        container.setAttribute("data-loading", "true");
        return;
      }

      container.removeAttribute("data-loading");
      if (existingLoader) existingLoader.remove();
    }
  });
}

function waitForThemeReady(timeoutMs = 1200) {
  return new Promise((resolve) => {
    const link = document.getElementById("theme-stylesheet");
    const alreadyReady =
      !document.documentElement.classList.contains("theme-loading") ||
      (link && link.dataset.loaded === "true");

    if (alreadyReady) {
      resolve();
      return;
    }

    const done = () => {
      window.removeEventListener("theme:ready", done);
      resolve();
    };

    window.addEventListener("theme:ready", done, { once: true });
    setTimeout(done, timeoutMs);
  });
}

function requestDynamicCacheClearFromServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }

  const notify = (worker) => {
    if (!worker) return;
    try {
      worker.postMessage({ type: "CLEAR_DYNAMIC_CACHES" });
    } catch {}
  };

  if (navigator.serviceWorker.controller) {
    notify(navigator.serviceWorker.controller);
    return;
  }

  navigator.serviceWorker
    .getRegistration()
    .then((registration) => {
      notify(
        registration?.active ||
          registration?.waiting ||
          registration?.installing,
      );
    })
    .catch(() => {});
}

function clearContentCaches() {
  cachedMenuItems = null;
  cacheTimestamp = null;
  cachedMenuOptionMap = new Map();
  menuOptionsCacheTimestamp = 0;
  inFlightMenuOptionRequest = null;
  renderedMenuItemLookup = new Map();
  renderedFeaturedItemLookup = new Map();
  renderedSpecialItemLookup = new Map();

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
  } catch (e) {}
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
          <i class="fas fa-exclamation-triangle"></i>
          <p>We couldn't load this section.</p>
          <p class="small">Please refresh the page or try again later.</p>
        </div>
      `;
    }
  });
}

function formatNairaValue(value) {
  return `NGN ${formatPrice(Math.max(0, toMoney(value, 0)))}`;
}

function getComputedDiscount(originalPrice, price) {
  const baseOriginal = normalizeOriginalPrice(originalPrice);
  const basePrice = Math.max(0, toMoney(price, 0));
  if (!Number.isFinite(baseOriginal) || baseOriginal <= basePrice) {
    return null;
  }
  const percent = Math.round(((baseOriginal - basePrice) / baseOriginal) * 100);
  if (!Number.isFinite(percent) || percent <= 0) return null;
  return {
    originalPrice: baseOriginal,
    currentPrice: basePrice,
    percent,
  };
}

// Product detail page (product.html). Cards link there while this is on.
// Turning it off is the kill switch: menu cards go back to opening the
// configurator modal and specials cards go back to ordering on tap.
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

// Specials-table rows have their own simple page (D2). Normalised specials
// without a real id get "special-<n>", which fails the UUID check: no link.
function getSpecialPageHref(specialId) {
  const id = normalizeItemId(specialId);
  if (!TB_PDP_ENABLED || !isUuidValue(id)) return "";
  return `${PRODUCT_PAGE_PATH}?special=${encodeURIComponent(id)}`;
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

// Menu item ids the featured row points at, from the featured cache (no
// request). Used to put featured items first in suggestions and fallbacks.
function readFeaturedMenuIds() {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(`${API_ENDPOINTS.FEATURED}_data`) || "null",
    );
    if (!parsed || !Array.isArray(parsed.data)) return [];
    return normalizeFeaturedItems(parsed.data)
      .filter(isFeaturedActive)
      .map((item) => normalizeItemId(item.menu_item_id))
      .filter(Boolean);
  } catch {
    return [];
  }
}

// Featured rows have no price of their own: take price and product link from
// the menu item they point at (menu_item_id), else from an exact title match.
// Unmatched featured items stay view-only, with no price and no link.
function resolveFeaturedMenuLinks(featuredItems, menuItems) {
  const menuList = Array.isArray(menuItems) ? menuItems : readMenuItemsSnapshot();
  const byId = new Map();
  const byName = new Map();
  menuList.filter(isMenuItemAvailable).forEach((menuItem) => {
    const id = normalizeItemId(menuItem.id);
    if (id) byId.set(id, menuItem);
    const name = normalizeItemName(menuItem.title);
    if (name && !byName.has(name)) byName.set(name, menuItem);
  });

  return toArray(featuredItems).map((item) => {
    const linked =
      byId.get(normalizeItemId(item.menu_item_id)) ||
      byName.get(normalizeItemName(item.title)) ||
      null;
    if (!linked) {
      return { ...item, linked_menu_item_id: null };
    }
    return {
      ...item,
      linked_menu_item_id: normalizeItemId(linked.id),
      price: toMoney(linked.price, 0),
    };
  });
}

const PRODUCT_CARD_MODIFIERS = {
  menu: "product-card--menu",
  featured: "product-card--featured",
  specials: "product-card--special",
};

// One card for every list. What varies by context:
//   menu      price; whole card opens the configurator (until the PDP exists)
//   featured  price + link only when linked to a menu item; otherwise view-only
//   specials  price, discount chip / SPECIAL badge, "Order now" button
function renderProductCard(item, context = "specials", index = 0) {
  const contextKey = PRODUCT_CARD_MODIFIERS[toSafeString(context).toLowerCase()]
    ? toSafeString(context).toLowerCase()
    : "specials";
  const isMenuCard = contextKey === "menu";
  const isSpecialCard = contextKey === "specials";
  const linkedMenuId =
    contextKey === "featured" ? item?.linked_menu_item_id : item?.id;
  const href =
    contextKey === "specials"
      ? getSpecialPageHref(item?.id)
      : getProductPageHref(linkedMenuId);
  const showActionCta = isSpecialCard;
  const showPricing =
    contextKey !== "featured" || Boolean(normalizeItemId(linkedMenuId));
  const imageHints = getAdaptiveImageHints(index);
  const placeholder =
    PUBLIC_IMAGE_PLACEHOLDERS[contextKey] || PUBLIC_IMAGE_PLACEHOLDERS.specials;
  const discount = getComputedDiscount(item?.original_price, item?.price);
  const showRightBadge = parseBoolean(item?.is_special, false);
  const badgeText = toSafeString(
    item?.badge_right_text,
    "SPECIAL",
  ).toUpperCase();
  const ctaLabel = toSafeString(item?.cta_label, "Order Now");
  const titleText = toSafeString(item?.title, "Product");
  const descriptionText = toSafeString(item?.description, "");
  const priceValue = Math.max(0, toMoney(item?.price, 0));
  const itemId = normalizeItemId(item?.id);
  const width = Number(item?.width) > 0 ? Number(item.width) : 800;
  const height = Number(item?.height) > 0 ? Number(item.height) : 600;

  const card = document.createElement("article");
  card.className = `product-card ${PRODUCT_CARD_MODIFIERS[contextKey]}`;
  card.style.setProperty("--tb-stagger-index", String(index % 8));
  card.dataset.ripple = "true";
  card.dataset.context = contextKey;
  card.dataset.id = itemId;
  card.dataset.item = titleText;
  card.dataset.description = descriptionText;
  card.dataset.price = String(priceValue);
  card.dataset.hasCta = showActionCta ? "true" : "false";
  card.dataset.hasPricing = showPricing ? "true" : "false";
  if (href) card.dataset.href = href;

  if (isMenuCard && !href) {
    // Whole card opens the configurator modal (initMenuInteractions).
    card.dataset.menuItem = "true";
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-label", `Customize ${titleText}`);
  } else if (isSpecialCard) {
    // The "Order now" button opens the WhatsApp order sheet. Without a
    // product page link the whole card does too.
    card.dataset.orderItem = "true";
  }

  const frame = document.createElement("div");
  frame.className = "product-card-frame";
  const media = document.createElement("div");
  media.className = "product-card-media";

  const image = document.createElement("img");
  image.src = item?.image || placeholder;
  image.alt = titleText;
  image.loading = imageHints.loading;
  image.decoding = "async";
  image.setAttribute("fetchpriority", imageHints.fetchPriority);
  image.width = width;
  image.height = height;
  image.sizes = "(max-width: 640px) 92vw, (max-width: 1024px) 45vw, 360px";
  image.addEventListener("error", () => {
    image.src = placeholder;
  });
  media.appendChild(image);
  prepareManagedImageElement(image, { parent: media, timeoutMs: 2200 });

  if (discount) {
    const discountChip = document.createElement("span");
    discountChip.className = "product-chip product-chip--discount";
    discountChip.textContent = `-${discount.percent}% OFF`;
    media.appendChild(discountChip);
  }

  if (showRightBadge && !discount) {
    const rightBadge = document.createElement("span");
    rightBadge.className = "product-chip product-chip--special";
    const iconSpan = document.createElement("span");
    iconSpan.className = "product-chip-icon";
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-fire";
    icon.setAttribute("aria-hidden", "true");
    iconSpan.appendChild(icon);
    const textSpan = document.createElement("span");
    textSpan.className = "product-chip-text";
    textSpan.textContent = badgeText;
    rightBadge.appendChild(iconSpan);
    rightBadge.appendChild(textSpan);
    media.appendChild(rightBadge);
  }

  frame.appendChild(media);
  if (href) {
    // Image link for mouse/touch (and SPA hover prefetch). Not focusable and
    // hidden from screen readers: the title link below is the real link.
    const mediaLink = document.createElement("a");
    mediaLink.className = "product-card-media-link";
    mediaLink.href = href;
    mediaLink.tabIndex = -1;
    mediaLink.setAttribute("aria-hidden", "true");
    mediaLink.appendChild(frame);
    card.appendChild(mediaLink);
  } else {
    card.appendChild(frame);
  }

  const body = document.createElement("div");
  body.className = "product-card-body";

  const title = document.createElement("h3");
  title.className = "product-card-title";
  if (href) {
    // Buttons stay siblings of the links (a button inside <a> is invalid).
    const link = document.createElement("a");
    link.className = "product-card-link";
    link.href = href;
    link.textContent = titleText;
    title.appendChild(link);
  } else {
    title.textContent = titleText;
  }
  body.appendChild(title);

  if (descriptionText) {
    const description = document.createElement("p");
    description.className = "product-card-desc";
    description.textContent = descriptionText;
    body.appendChild(description);
  }

  if (showPricing) {
    const pricing = document.createElement("div");
    pricing.className = "product-card-pricing";
    if (discount) {
      const wasLine = document.createElement("p");
      wasLine.className = "product-card-was";
      wasLine.textContent = `Was ${formatNairaValue(discount.originalPrice)}`;
      pricing.appendChild(wasLine);

      const nowLine = document.createElement("p");
      nowLine.className = "product-card-now";
      nowLine.textContent = `Now ${formatNairaValue(discount.currentPrice)}`;
      pricing.appendChild(nowLine);
    } else {
      const priceLine = document.createElement("p");
      priceLine.className = "product-card-current";
      priceLine.textContent =
        priceValue > 0 ? formatNairaValue(priceValue) : "";
      pricing.appendChild(priceLine);
    }
    body.appendChild(pricing);
  }

  if (showActionCta) {
    const actions = document.createElement("div");
    actions.className = "product-card-actions";
    const cta = document.createElement("button");
    cta.type = "button";
    cta.className = "product-card-cta";
    cta.dataset.ripple = "true";
    cta.dataset.orderDirect = "true";
    cta.textContent = ctaLabel;
    cta.setAttribute("aria-label", `Order ${titleText}`);
    actions.appendChild(cta);
    body.appendChild(actions);
  }

  card.appendChild(body);
  return card;
}

function renderProductCards(container, items, context) {
  const fragment = document.createDocumentFragment();
  items.forEach((item, index) => {
    const card = renderProductCard(item, context, index);
    fragment.appendChild(card);
  });
  container.replaceChildren(fragment);
  schedulePostRenderEnhancements();
}

// ================== PRODUCT ROWS ==================
// One horizontal row of shared cards: the storefront's Specials row and the
// product page's related/suggested items. index.html carries the Specials row
// as static markup with the same classes; the product page builds its rows
// here. A row is merchandising: with no items it hides, with no message.
function createProductRow({ title, className } = {}) {
  const section = document.createElement("section");
  section.className = `product-row${className ? ` ${className}` : ""}`;
  section.hidden = true;
  const head = document.createElement("div");
  head.className = "product-row-head";
  const heading = document.createElement("h2");
  heading.className = "product-row-title";
  heading.textContent = toSafeString(title, "");
  head.appendChild(heading);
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
  renderProductCards(track, list, context);
  section.hidden = false;
}

const STOREFRONT_SPECIALS_ROW_LIMIT = 8;

// items null = the load failed with nothing cached: hide the row.
function updateStorefrontSpecialsRow(items) {
  const row = document.querySelector("[data-specials-row]");
  if (!row) return;
  // Until the storefront has drawn (it then owns this flag), follow the URL,
  // so a cold load of ?view=specials doesn't flash the row.
  if (!row.hasAttribute("data-view-synced")) {
    const view = new URLSearchParams(window.location.search).get("view");
    row.toggleAttribute("data-view-suppressed", view === "specials");
  }
  fillProductRow(
    row,
    Array.isArray(items) ? items.slice(0, STOREFRONT_SPECIALS_ROW_LIMIT) : [],
    "specials",
  );
}

function renderFeaturedItems(container, items, menuItems) {
  const safeItems = resolveFeaturedMenuLinks(
    normalizeFeaturedItems(items).filter(isFeaturedActive),
    menuItems,
  );
  if (safeItems.length === 0) {
    showFeaturedEmptyState(container);
    return;
  }
  setFeaturedSectionVisible(container, true);
  const signature = buildItemsRenderSignature(safeItems);
  if (shouldSkipRenderForSignature(container, "featured", signature)) {
    return;
  }
  renderedFeaturedItemLookup = new Map();
  safeItems.forEach((item) => {
    const itemId = normalizeItemId(item.id);
    if (itemId) renderedFeaturedItemLookup.set(itemId, item);
  });
  renderProductCards(container, safeItems, "featured");
  warmImagesFromItems(safeItems, 8);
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
  renderProductCards(container, safeItems, "menu");
  warmImagesFromItems(safeItems, 14);
}

function renderSpecialItems(container, items) {
  const safeItems = normalizeSpecialItems(items).filter(isSpecialItemActive);
  const signature = buildItemsRenderSignature(safeItems);
  if (shouldSkipRenderForSignature(container, "specials", signature)) {
    return;
  }
  renderedSpecialItemLookup = new Map();
  safeItems.forEach((item) => {
    const itemId = normalizeItemId(item.id);
    if (itemId) renderedSpecialItemLookup.set(itemId, item);
  });
  renderProductCards(container, safeItems, "specials");
  warmImagesFromItems(safeItems, 12);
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
  const VIEW_SPECIALS = "specials";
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
    entries: [], // { item, order, title, categoryKey, tags, description }
    categories: [], // { key, label, count }
    category: ALL,
    query: "",
    visibleCount: PAGE_SIZE,
    viewContainer: null, // grid whose page view was set up (URL, menu_view)
    scrolledForQuery: false,
    cards: new Map(), // card key -> card element, for the current data
    loggedNoResults: new Set(), // queries already logged in this page view
    // "Specials" view (?view=specials): specials-table rows in the same grid.
    view: "", // "" (the menu) or VIEW_SPECIALS
    specialEntries: [],
    specialsStatus: "idle", // idle (not loaded yet) | ready | error
    specialsSignature: "",
    specialCards: new Map(), // specials have their own ids: separate cache
    revealPending: false, // fresh ?view=specials view: show the grid once
  };
  let urlTimer = null;
  let noResultsTimer = null;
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
    return toSafeString(raw)
      .trim()
      .replace(/[-_]+/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  }

  function buildEntries(items) {
    return items.map((item, order) => ({
      item,
      order,
      title: fold(item.title),
      categoryKey: fold(item.category),
      tags: Array.isArray(item.tags)
        ? item.tags.map(fold).filter(Boolean)
        : [],
      description: foldWithMap(item.description),
    }));
  }

  // Chip list comes from the data: the owner adds categories in the admin panel.
  function buildCategories(entries) {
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
        matchField(entry.categoryKey, token) ||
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

  function isSpecialsView() {
    return state.view === VIEW_SPECIALS;
  }

  function hasSpecials() {
    return state.specialEntries.length > 0;
  }

  // Entries the grid draws from: specials in the Specials view, else the
  // menu in the chosen category.
  function getPool() {
    if (isSpecialsView()) return state.specialEntries;
    return state.entries.filter(
      (entry) => state.category === ALL || entry.categoryKey === state.category,
    );
  }

  // Specials matching the query, for the hint in a failed "All" search.
  function countSpecialMatches() {
    const tokens = getQueryTokens();
    if (tokens.length === 0) return 0;
    return state.specialEntries.filter((entry) => matchEntry(entry, tokens))
      .length;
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
    // One category (or none) cannot filter anything; the Specials chip still
    // needs an "All" to go back to.
    const showCategories = state.categories.length >= 2;
    if (!showCategories && !hasSpecials()) {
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
    if (hasSpecials()) {
      const specials = document.createElement("button");
      specials.type = "button";
      specials.className = "storefront-chip storefront-chip--specials";
      specials.dataset.storefrontView = VIEW_SPECIALS;
      specials.textContent = "Specials";
      fragment.appendChild(specials);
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

  function syncChipPressedState() {
    const section = getSection();
    if (!section) return;
    section
      .querySelectorAll("[data-storefront-chips] [data-storefront-category]")
      .forEach((chip) => {
        chip.setAttribute(
          "aria-pressed",
          String(
            !isSpecialsView() &&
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
    // The section heading follows the view.
    const heading = section.querySelector("#catalogue-heading");
    if (heading) heading.textContent = isSpecialsView() ? "Specials" : "Shop all";
    // The Specials row would repeat the grid right below it.
    const specialsRow = document.querySelector("[data-specials-row]");
    if (specialsRow) {
      specialsRow.toggleAttribute("data-view-suppressed", isSpecialsView());
      specialsRow.setAttribute("data-view-synced", "");
    }
  }

  // ---------- No results ----------
  // Message, then categories to browse, then a few products to fall back on,
  // then a WhatsApp link: a failed search at a bakery is often a custom order.
  function buildNoResults(query, specialsMatches = 0) {
    const box = document.createElement("div");
    box.className = "empty-state storefront-empty";
    const icon = document.createElement("i");
    icon.className = "fas fa-search";
    icon.setAttribute("aria-hidden", "true");
    const message = document.createElement("p");
    message.className = "storefront-empty-message";
    if (isSpecialsView()) {
      message.textContent = query
        ? `No specials match '${query}'.`
        : "No specials right now.";
    } else {
      message.textContent = query
        ? `No products match '${query}'.`
        : "No products in this category right now.";
    }
    box.append(icon, message);

    // The menu has nothing, but a special does: point there instead of
    // leaving the shopper at "no products" for something we sell.
    if (specialsMatches > 0 && query) {
      const hint = document.createElement("p");
      hint.className = "storefront-specials-hint";
      const link = document.createElement("a");
      const params = new URLSearchParams();
      params.set("view", VIEW_SPECIALS);
      params.set("q", query);
      link.href = `index.html?${params.toString()}`;
      link.dataset.storefrontView = VIEW_SPECIALS;
      link.textContent = `${specialsMatches} ${
        specialsMatches === 1 ? "special matches" : "specials match"
      } '${query}'`;
      hint.appendChild(link);
      box.appendChild(hint);
    }

    const canBrowseSpecials = hasSpecials() && !isSpecialsView();
    if (state.categories.length >= 2 || canBrowseSpecials || isSpecialsView()) {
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
      if (canBrowseSpecials) {
        const specials = document.createElement("button");
        specials.type = "button";
        specials.className = "storefront-chip storefront-chip--specials";
        specials.dataset.storefrontBrowseView = VIEW_SPECIALS;
        specials.textContent = "Specials";
        chips.appendChild(specials);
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
    const icon = document.createElement("i");
    icon.className = "fab fa-whatsapp";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = "Ask about a custom order";
    link.append(icon, label);
    box.append(text, link);
    return box;
  }

  // Featured items first, then the owner's order; from the active category
  // if there is one. In the Specials view: other specials.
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
    if (!isSpecialsView()) {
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
      const query = state.query.trim();
      if (query) {
        const noun = filteredCount === 1 ? "result" : "results";
        status.textContent = `${filteredCount} ${noun} for '${query}'`;
      } else if (isSpecialsView()) {
        const noun = filteredCount === 1 ? "special" : "specials";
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
      state.category === ALL || isSpecialsView()
        ? null
        : state.categories.find(({ key }) => key === state.category) || null;
    const specials = isSpecialsView();
    if (!query && !category && !specials) {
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
      cross.textContent = "×";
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
    if (specials) {
      pills.push(makePill("view", "Specials", "Remove Specials filter"));
    }
    if (query && (category || specials)) {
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
    // Specials rows are specials-table items: their own card type ("Order
    // now") and their own cache, since ids from two tables may collide.
    const context = isSpecialsView() ? "specials" : "menu";
    const cache = isSpecialsView() ? state.specialCards : state.cards;
    const cards = rows.map((row, index) => {
      const key = cardKeyFor(row.item, seen);
      let card = cache.get(key);
      if (!card) {
        card = renderProductCard(row.item, context, index);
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
    schedulePostRenderEnhancements();
  }

  // Specials view while specials are still loading, or failed to load.
  function buildSpecialsStatusBox(status) {
    const box = document.createElement("div");
    if (status === "error") {
      box.className = "empty-state error storefront-empty";
      const icon = document.createElement("i");
      icon.className = "fas fa-exclamation-triangle";
      icon.setAttribute("aria-hidden", "true");
      const message = document.createElement("p");
      message.className = "storefront-empty-message";
      message.textContent = "Specials couldn't load right now.";
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "btn btn-secondary storefront-clear";
      clear.dataset.storefrontClear = "true";
      clear.textContent = "Show all products";
      box.append(icon, message, clear);
      return box;
    }
    // Not "loading-message": the menu loader treats that class as "grid not
    // loaded yet".
    box.className = "empty-state storefront-empty storefront-loading";
    const spinner = document.createElement("div");
    spinner.className = "loading-spinner";
    const text = document.createElement("p");
    text.textContent = "Loading specials...";
    box.append(spinner, text);
    return box;
  }

  function render() {
    const container = state.container;
    if (!container || !container.isConnected) return;
    // ?view=specials with no active specials (they ended, or an old link):
    // fall back to the full shop, like an unknown category.
    if (isSpecialsView() && state.specialsStatus === "ready" && !hasSpecials()) {
      state.view = "";
      syncChipPressedState();
      writeUrl("replace");
    }
    if (isSpecialsView() && state.specialsStatus !== "ready") {
      reconcileCards(container, [], {
        before: [buildSpecialsStatusBox(state.specialsStatus)],
      });
      const status = getSection()?.querySelector("[data-storefront-status]");
      if (status) status.textContent = "";
      const more = getSection()?.querySelector("[data-storefront-more]");
      if (more) more.hidden = true;
      renderActiveFilters();
      return;
    }
    const filtered = getFiltered();
    if (filtered.length === 0) {
      const query = state.query.trim();
      const specialsMatches =
        query && !isSpecialsView() ? countSpecialMatches() : 0;
      reconcileCards(container, getFallbackRows(), {
        before: [buildNoResults(query, specialsMatches)],
        after: query ? [buildCustomOrderPrompt(query)] : [],
      });
    } else {
      reconcileCards(container, filtered.slice(0, state.visibleCount));
    }
    updateFooter(filtered.length);
    renderActiveFilters();
    if (state.revealPending) {
      state.revealPending = false;
      if (isSpecialsView()) revealCatalogue();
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
    const specials = isSpecialsView();
    // Nothing to judge until the specials have loaded.
    if (specials && state.specialsStatus !== "ready") return;
    const query = clampQueryForLog(state.query);
    if (query.length < 2) return;
    if (getFiltered().length > 0) return;
    const category = state.category === ALL || specials ? null : state.category;
    const view = specials ? VIEW_SPECIALS : null;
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
        // Specials matching a failed "All" search (shown as a hint).
        specials_matches: specials ? 0 : countSpecialMatches(),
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
    if (firstNew && typeof firstNew.focus === "function") {
      firstNew.focus({ preventScroll: true });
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
  // The search field lives in the header on every page. On the storefront it
  // filters the grid live; elsewhere it submits to index.html?q=... The
  // filters are mirrored into the URL: typing uses a debounced replaceState,
  // chip clicks use pushState, and Back/Forward between them is claimed via
  // SPAManager's "spa:sameroute" event so the page is not re-swapped.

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
    // Only one view exists; anything else in ?view= is ignored (and dropped
    // from the URL on the next write).
    const view = fold(params.get("view")) === VIEW_SPECIALS ? VIEW_SPECIALS : "";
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
    if (state.category !== ALL && !isSpecialsView()) {
      url.searchParams.set("category", state.category);
    } else {
      url.searchParams.delete("category");
    }
    if (isSpecialsView()) url.searchParams.set("view", VIEW_SPECIALS);
    else url.searchParams.delete("view");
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
    state.query = value;
    state.visibleCount = PAGE_SIZE;
    if (hasData()) render();
    if (!value.trim()) {
      state.scrolledForQuery = false;
    } else if (wasEmpty && !state.scrolledForQuery) {
      state.scrolledForQuery = true;
      revealCatalogue();
    }
    scheduleUrlReplace();
    scheduleNoResultsLog();
  }

  // Filters for a new storefront view (cold load or SPA navigation): text the
  // shopper already typed while the grid was loading wins over the URL.
  function restoreFilters() {
    const fromUrl = readUrlState();
    const input = getHeaderInput();
    const typed = input ? input.value : "";
    state.query = typed.trim() ? typed : fromUrl.query;
    state.category = fromUrl.category;
    state.view = fromUrl.view;
    // Arriving on the Specials view (old specials.html link, hero link from
    // another page, Back): bring the grid into view once it has drawn.
    state.revealPending = Boolean(fromUrl.view);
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
      restoreFilters();
    }
    if (isNewContainer || signature !== state.signature) {
      // New grid or changed data: cached cards would show stale content.
      state.cards = new Map();
    }
    if (isNewContainer) state.specialCards = new Map();
    state.container = container;
    state.signature = signature;
    state.entries = buildEntries(items);
    state.categories = buildCategories(state.entries);
    // The chosen category may not exist (old link, or the owner removed it).
    if (
      state.category !== ALL &&
      !state.categories.some(({ key }) => key === state.category)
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

  // Specials-table rows (loadStorefrontSpecials). items null = the load
  // failed with nothing cached (status "error"). The data outlives a single
  // page view: it is shared by every storefront view until it changes.
  function setSpecials(items, status) {
    if (!Array.isArray(items)) {
      if (state.specialsStatus === "ready") return; // keep what we have
      state.specialsStatus = status === "error" ? "error" : "idle";
    } else {
      const signature = buildItemsRenderSignature(items);
      if (
        state.specialsStatus === "ready" &&
        signature === state.specialsSignature
      ) {
        return;
      }
      state.specialsSignature = signature;
      state.specialEntries = buildEntries(items);
      state.specialCards = new Map();
      state.specialsStatus = "ready";
    }
    if (!hasData()) return; // setItems draws chips and grid when it runs
    renderChips();
    render();
    if (isSpecialsView()) scheduleNoResultsLog();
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

  document.addEventListener("input", (event) => {
    const input = event.target.closest?.("[data-header-search-input]");
    if (!input) return;
    syncClearButton(input);
    if (isStorefrontPage()) applyQuery(input.value);
  });

  document.addEventListener("submit", (event) => {
    const form = event.target.closest?.("[data-header-search]");
    if (!form) return;
    const input = form.querySelector("[data-header-search-input]");
    const query = input ? input.value.trim() : "";
    event.preventDefault();
    // Drop the on-screen keyboard so the results are visible.
    if (input) input.blur();
    if (isStorefrontPage()) {
      writeUrl("replace");
      logNoResultsNow();
      return;
    }
    const target = query
      ? `index.html?q=${encodeURIComponent(query)}`
      : "index.html";
    if (window.spaManager && typeof window.spaManager.navigateTo === "function") {
      window.spaManager.navigateTo(target);
    } else {
      window.location.href = target;
    }
  });

  document.addEventListener("click", (event) => {
    const clearBtn = event.target.closest?.("[data-header-search-clear]");
    if (clearBtn) {
      const input = clearBtn
        .closest("[data-header-search]")
        ?.querySelector("[data-header-search-input]");
      if (!input) return;
      input.value = "";
      syncClearButton(input);
      input.focus();
      if (isStorefrontPage()) applyQuery("");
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
    // Specials chip: the search (if any) carries over, the category doesn't.
    const viewChip = event.target.closest?.("button[data-storefront-view]");
    if (viewChip) {
      enterSpecialsView();
      return;
    }
    if (event.target.closest?.("[data-storefront-more]")) {
      showMore();
      return;
    }
    // No-results "Browse" Specials chip: a fresh browse, like the others.
    if (event.target.closest?.("[data-storefront-browse-view]")) {
      enterSpecialsView({ query: "" });
      return;
    }
    // No-results "Browse a category": a fresh browse, so the search goes.
    const browse = event.target.closest?.("[data-storefront-browse]");
    if (browse) {
      const key = browse.dataset.storefrontBrowse || ALL;
      flushNoResultsLog();
      resetFilters();
      state.scrolledForQuery = false;
      state.category = state.categories.some((c) => c.key === key) ? key : ALL;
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

  // Switch the grid to the Specials view in place. options.query (when
  // given) replaces the search: "" for a fresh browse, or the query from a
  // specials hint link.
  function enterSpecialsView(options = {}) {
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

  // Links to the Specials view (hero button, specials hint). On the
  // storefront they switch the grid in place; capture phase, so SPAManager's
  // link handler never re-swaps the page. Elsewhere they navigate normally.
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest?.("a[data-storefront-view]");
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
      event.preventDefault();
      event.stopPropagation();
      let query = null;
      try {
        const q = new URL(link.href, window.location.href).searchParams.get("q");
        if (q !== null) query = q;
      } catch {}
      enterSpecialsView({
        query: query === null ? undefined : query,
        reveal: true,
      });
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
    state.query = fromUrl.query;
    state.view = fromUrl.view;
    state.category = state.categories.some(
      ({ key }) => key === fromUrl.category,
    )
      ? fromUrl.category
      : ALL;
    state.visibleCount = PAGE_SIZE;
    state.scrolledForQuery = Boolean(state.query.trim());
    const input = getHeaderInput();
    if (input) {
      input.value = fromUrl.query;
      syncClearButton(input);
    }
    syncChipPressedState();
    render();
    scheduleNoResultsLog();
  });

  return { setItems, setSpecials, clear, labelForCategory, foldKey: fold };
})();

// ================== PRODUCT PAGE (product.html) ==================
// product.html?id=<menu item uuid>     full page with the inline configurator
// product.html?special=<special uuid>  simple page: was/now price, "Order now"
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
    if (special !== null) return { kind: "special", id: special.trim() };
    return { kind: "menu", id: "" };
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

  function getShareUrl(kind, id) {
    const param = kind === "special" ? "special" : "id";
    return `${window.location.origin}/api/p?${param}=${encodeURIComponent(id)}`;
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

  function getSpecialsEndpoint() {
    return window.API_ENDPOINTS?.SPECIALS || "/rest/v1/specials";
  }

  function findCachedSpecial(id) {
    try {
      const parsed = JSON.parse(
        localStorage.getItem(`${getSpecialsEndpoint()}_data`) || "null",
      );
      if (!parsed || !Array.isArray(parsed.data)) return null;
      const item =
        normalizeSpecialItems(parsed.data)
          .filter(isSpecialItemActive)
          .find((special) => normalizeItemId(special.id) === id) || null;
      if (!item) return null;
      return {
        item,
        fresh: Date.now() - Number(parsed.timestamp || 0) < CACHE_DURATION_GENERAL,
      };
    } catch {
      return null;
    }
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

  async function fetchSpecialRow(id, forceRefresh) {
    const rows = await loadFromSupabase(getSpecialsEndpoint(), buildRowQuery(id), {
      forceRefresh,
    });
    return normalizeSpecialItems(rows).filter(isSpecialItemActive)[0] || null;
  }

  async function loadMenuGroups(id, forceRefresh) {
    await getMenuOptionMap(forceRefresh);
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

  // Related products (REFACTOR_PLAN Phase 5): same category in display order,
  // topped up by shared tags (most shared first), then by newest. Capped at 4.
  async function getRelatedItems(item, force = false) {
    const itemId = normalizeItemId(item.id);
    const others = await getMenuList(itemId, force);
    const categoryKey = matchKey(item.category);
    const tagKeys = new Set(toArray(item.tags).map(matchKey).filter(Boolean));

    const sameCategory = [];
    const byTags = [];
    const rest = [];
    others.forEach((other, order) => {
      if (categoryKey && matchKey(other.category) === categoryKey) {
        sameCategory.push(other);
        return;
      }
      const shared = new Set(
        toArray(other.tags)
          .map(matchKey)
          .filter((tag) => tagKeys.has(tag)),
      ).size;
      if (shared > 0) {
        byTags.push({ other, shared, order });
      } else {
        rest.push(other);
      }
    });
    byTags.sort((a, b) => b.shared - a.shared || a.order - b.order);
    const newest = rest
      .map((other, order) => ({
        other,
        order,
        created: Date.parse(other.created_at || "") || 0,
      }))
      .sort((a, b) => b.created - a.created || a.order - b.order)
      .map((entry) => entry.other);

    return sameCategory
      .concat(byTags.map((entry) => entry.other), newest)
      .slice(0, SUGGESTION_LIMIT);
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

  function buildShareRow(kind, id, title) {
    const shareUrl = getShareUrl(kind, id);
    const row = el("div", "pdp-share");

    const whatsapp = el("a", "pdp-share-btn");
    whatsapp.href = `https://wa.me/?text=${encodeURIComponent(
      `${title} - ${shareUrl}`,
    )}`;
    whatsapp.target = "_blank";
    whatsapp.rel = "noopener noreferrer";
    const waIcon = el("i", "fab fa-whatsapp");
    waIcon.setAttribute("aria-hidden", "true");
    whatsapp.appendChild(waIcon);
    whatsapp.appendChild(el("span", "", "Share on WhatsApp"));

    const copy = el("button", "pdp-share-btn");
    copy.type = "button";
    copy.dataset.pdpCopy = "true";
    copy.dataset.shareUrl = shareUrl;
    const copyIcon = el("i", "fas fa-link");
    copyIcon.setAttribute("aria-hidden", "true");
    copy.appendChild(copyIcon);
    copy.appendChild(el("span", "", "Copy link"));

    row.appendChild(whatsapp);
    row.appendChild(copy);
    return row;
  }

  function trackView(metadata) {
    const key = `${window.location.pathname}${window.location.search}`;
    if (trackedViewKey === key) return;
    trackedViewKey = key;
    trackSiteEvent("product_view", { metadata });
  }

  // ---------- states ----------
  function showLoading(root) {
    renderedSignature = "";
    root.replaceChildren();
    const box = el("div", "loading-message");
    box.appendChild(el("div", "loading-spinner"));
    box.appendChild(el("p", "", "Loading product..."));
    root.appendChild(box);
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
    renderMessage(root, token, {
      title: "Product not found",
      text: "We couldn't find that product. The link may be incomplete.",
      suggestionsTitle: "Popular right now",
    });
  }

  function renderUnavailable(root, token, excludeId) {
    // RLS hides unavailable rows, so "unavailable" and "deleted" look the same.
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
  function renderMenuProduct(root, item, groups, token, force = false) {
    const signature = JSON.stringify({ kind: "menu", item, groups });
    if (signature === renderedSignature && root.querySelector(".pdp")) {
      updateRelated(root, item, token, force);
      return;
    }
    renderedSignature = signature;

    ensureProductConfiguratorStyles();
    root.removeAttribute("aria-busy");
    root.replaceChildren();

    const itemId = normalizeItemId(item.id);
    const categoryLabel = item.category
      ? window.TBStorefront?.labelForCategory?.(item.category) || item.category
      : "";
    const trail = [{ label: "Shop", href: "index.html" }];
    if (categoryLabel) trail.push({ label: categoryLabel });
    trail.push({ label: item.title });
    root.appendChild(buildBreadcrumb(trail));

    const article = el("article", "pdp");
    article.appendChild(buildMedia(item, PUBLIC_IMAGE_PLACEHOLDERS.menu));

    const info = el("div", "pdp-info");
    info.appendChild(el("h1", "pdp-title", item.title));
    info.appendChild(el("p", "pdp-price", formatNairaValue(item.price)));
    if (item.description) {
      info.appendChild(el("p", "pdp-description", item.description));
    }

    const panel = el("div", "pdp-configurator pc-inline");
    panel.innerHTML = buildConfiguratorMarkup("inline"); // static template
    info.appendChild(panel);

    const added = el("p", "pdp-added");
    added.setAttribute("role", "status");
    added.hidden = true;
    added.appendChild(el("span", "", "Added to cart. "));
    const cartLink = el("a", "", "View cart");
    cartLink.href = "order.html";
    added.appendChild(cartLink);
    info.appendChild(added);

    info.appendChild(buildShareRow("menu", itemId, item.title));
    article.appendChild(info);
    root.appendChild(article);

    const dom = bindConfiguratorSurface(panel, {
      mode: "inline",
      onAdded: () => {
        added.hidden = false;
      },
    });
    activateConfigurator(dom, item, groups);
    updateRelated(root, item, token, force);
    setPageTitle(item.title);
    trackView({
      item_id: itemId || null,
      item_name: item.title || null,
      category: item.category || null,
    });
  }

  function renderSpecialProduct(root, item) {
    const signature = JSON.stringify({ kind: "special", item });
    if (signature === renderedSignature && root.querySelector(".pdp")) return;
    renderedSignature = signature;

    root.removeAttribute("aria-busy");
    root.replaceChildren();
    const itemId = normalizeItemId(item.id);
    root.appendChild(
      buildBreadcrumb([
        { label: "Shop", href: "index.html" },
        { label: "Specials", href: "index.html?view=specials" },
        { label: item.title },
      ]),
    );

    const article = el("article", "pdp pdp--special");
    article.appendChild(buildMedia(item, PUBLIC_IMAGE_PLACEHOLDERS.specials));

    const info = el("div", "pdp-info");
    info.appendChild(el("h1", "pdp-title", item.title));
    const discount = getComputedDiscount(item.original_price, item.price);
    if (discount) {
      const pricing = el("div", "pdp-pricing");
      pricing.appendChild(
        el("p", "pdp-price-was", `Was ${formatNairaValue(discount.originalPrice)}`),
      );
      const now = el("p", "pdp-price", `Now ${formatNairaValue(discount.currentPrice)}`);
      now.appendChild(el("span", "pdp-discount", `-${discount.percent}% OFF`));
      pricing.appendChild(now);
      info.appendChild(pricing);
    } else {
      info.appendChild(el("p", "pdp-price", formatNairaValue(item.price)));
    }
    if (item.description) {
      info.appendChild(el("p", "pdp-description", item.description));
    }

    const order = el(
      "button",
      "pc-action-btn order pdp-order-now",
      toSafeString(item.cta_label, "Order Now"),
    );
    order.type = "button";
    order.addEventListener("click", () => {
      orderProductCardDirectly(item, "product_page");
    });
    info.appendChild(order);

    info.appendChild(buildShareRow("special", itemId, item.title));
    article.appendChild(info);
    root.appendChild(article);

    setPageTitle(item.title);
    trackView({
      item_id: itemId || null,
      item_name: item.title || null,
      category: "specials",
      item_type: "special",
    });
  }

  // ---------- loader ----------
  async function load(forceReload = false, silent = false) {
    const root = getRoot();
    if (!root) return;
    const token = ++renderToken;
    const isCurrent = () => token === renderToken && root.isConnected;
    const { kind, id } = readParams();

    if (!isUuidValue(id)) {
      renderNotFound(root, token);
      return;
    }

    const isSpecial = kind === "special";
    const cached = forceReload
      ? null
      : isSpecial
        ? findCachedSpecial(id)
        : findCachedMenuItem(id);

    if (cached) {
      if (isSpecial) {
        renderSpecialProduct(root, cached.item);
      } else {
        const groups = await loadMenuGroups(id, false);
        if (!isCurrent()) return;
        renderMenuProduct(root, cached.item, groups, token);
      }
      if (cached.fresh) return;
    } else if (!silent || !renderedSignature) {
      showLoading(root);
    }

    try {
      if (isSpecial) {
        const item = await fetchSpecialRow(id, forceReload);
        if (!isCurrent()) return;
        if (!item) {
          renderUnavailable(root, token, "");
          return;
        }
        renderSpecialProduct(root, item);
        return;
      }

      const [item, groups] = await Promise.all([
        fetchMenuRow(id, forceReload),
        loadMenuGroups(id, forceReload),
      ]);
      if (!isCurrent()) return;
      if (!item) {
        renderUnavailable(root, token, id);
        return;
      }
      renderMenuProduct(root, item, groups, token, silent);
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Error loading product:", error);
      // Keep showing what is already on screen (cached copy or last render).
      if (cached || (silent && renderedSignature)) return;
      renderLoadError(root, token);
    }
  }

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

    const copyButton = target.closest("[data-pdp-copy]");
    if (copyButton) {
      event.preventDefault();
      copyText(copyButton.dataset.shareUrl || "").then((ok) => {
        showNotification(
          ok ? "Link copied" : "Couldn't copy the link",
          ok ? "success" : "warning",
        );
      });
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

/* Business info */
const BUSINESS_PHONE_E164 = "+234 706 346 6822";
const BUSINESS_PHONE_WAME = "2347063466822";
const BUSINESS_EMAIL = "tokebakes@gmail.com";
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
function formatPrice(num) {
  return toMoney(num, 0).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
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
          return {
            id: valueId,
            name: valueName,
            price_adjustment: parseNumber(rawValue?.price_adjustment, 0),
          };
        })
        .filter(Boolean)
        .sort((a, b) => {
          if (a.name !== b.name) return a.name.localeCompare(b.name);
          return a.id.localeCompare(b.id);
        });

      if (values.length === 0) return null;

      return {
        group_id: groupId,
        group_name: groupName,
        type: groupType,
        values,
      };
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
      values: group.values.map((value) => ({
        id: value.id || "",
        name: value.name,
        price_adjustment: toMoney(value.price_adjustment, 0).toFixed(2),
      })),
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
  const div = document.createElement("div");
  div.textContent = text === null || text === undefined ? "" : String(text);
  return div.innerHTML;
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
        const optionAdjustment = getCartItemOptionAdjustment(cartItem);
        const currentUnitPrice = addMoney(currentBasePrice, optionAdjustment);
        const cartUnitPrice = getCartItemUnitPrice(cartItem);

        if (
          Number.isFinite(currentBasePrice) &&
          Number.isFinite(cartBasePrice) &&
          moneyToCents(currentBasePrice) !== moneyToCents(cartBasePrice)
        ) {
          validationResults.push({
            index,
            name: cartItem.name,
            status: "price_changed",
            message: `Price updated from NGN ${formatPrice(
              cartUnitPrice,
            )} to NGN ${formatPrice(currentUnitPrice)}`,
            oldPrice: cartUnitPrice,
            newPrice: currentUnitPrice,
            newBasePrice: currentBasePrice,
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
  return ` (${prefix}NGN ${formatPrice(Math.abs(value))})`;
}

function getOrderItemOptionLines(item) {
  const lines = [];
  const selectedOptions = normalizeSelectedOptionGroups(item?.selected_options);

  selectedOptions.forEach((group) => {
    const valueLabel = group.values
      .map(
        (value) =>
          `${value.name}${formatOptionPriceAdjustment(value.price_adjustment)}`,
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
  const detailsLine = `  Quantity: ${quantity} | Unit Price: NGN ${formatPrice(
    unitPrice,
  )} | Total: NGN ${formatPrice(itemTotal)}`;
  const optionLines = getOrderItemOptionLines(item).map(
    (line) => `  Preferences: ${line}`,
  );
  return [baseLine, ...optionLines, detailsLine];
}

/* ================== NOTIFICATION FUNCTION ================== */
function ensureToastUi() {
  if (!document.getElementById("tb-toast-style")) {
    const style = document.createElement("style");
    style.id = "tb-toast-style";
    style.textContent = `
      .tb-toast-wrap {
        position: fixed;
        top: 1rem;
        right: 1rem;
        z-index: 12000;
        display: grid;
        gap: 0.55rem;
        width: min(360px, calc(100vw - 1.5rem));
        pointer-events: none;
      }
      .tb-toast {
        --tb-toast-accent: #2fa66a;
        pointer-events: auto;
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        gap: 0.65rem;
        padding: 0.72rem 0.78rem;
        border-radius: 12px;
        border: 1px solid color-mix(in srgb, var(--tb-toast-accent) 28%, transparent);
        background: color-mix(in srgb, var(--surface, #faf7f5) 92%, white);
        color: var(--text, #222);
        box-shadow: 0 14px 30px rgba(0, 0, 0, 0.14);
        transform: translate3d(0, -6px, 0);
        opacity: 0;
        transition: transform 180ms ease, opacity 180ms ease;
      }
      [data-theme="dark"] .tb-toast {
        background: color-mix(in srgb, var(--surface, #2a2a2a) 90%, #111);
      }
      .tb-toast.is-visible {
        transform: translate3d(0, 0, 0);
        opacity: 1;
      }
      .tb-toast-icon {
        width: 1.35rem;
        height: 1.35rem;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--tb-toast-accent);
        background: color-mix(in srgb, var(--tb-toast-accent) 14%, transparent);
      }
      .tb-toast-body {
        font-size: 0.88rem;
        line-height: 1.35;
      }
      .tb-toast-close {
        border: none;
        width: 1.55rem;
        height: 1.55rem;
        border-radius: 999px;
        background: transparent;
        color: var(--text-light, #666);
        cursor: pointer;
        font-size: 1rem;
      }
      .tb-toast-close:hover {
        background: color-mix(in srgb, var(--tb-toast-accent) 10%, transparent);
        color: var(--text, #222);
      }
      .tb-toast-success { --tb-toast-accent: #2fa66a; }
      .tb-toast-error { --tb-toast-accent: #d84343; }
      .tb-toast-info { --tb-toast-accent: #2f7ae0; }
      .tb-toast-warning { --tb-toast-accent: #e58a13; }
      @media (max-width: 640px) {
        .tb-toast-wrap {
          top: 0.8rem;
          left: 0.75rem;
          right: 0.75rem;
          width: auto;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .tb-toast {
          transition: none;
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

function showNotification(message, type = "success") {
  const wrap = ensureToastUi();
  const normalizedType = ["success", "error", "info", "warning"].includes(type)
    ? type
    : "info";
  const iconMap = {
    success: "ok",
    error: "!",
    info: "i",
    warning: "!",
  };
  const toast = document.createElement("article");
  toast.className = `tb-toast tb-toast-${normalizedType}`;
  toast.setAttribute("role", normalizedType === "error" ? "alert" : "status");
  toast.innerHTML = `
    <span class="tb-toast-icon" aria-hidden="true">${iconMap[normalizedType]}</span>
    <div class="tb-toast-body">${escapeHtml(toSafeString(message, "Action completed."))}</div>
    <button type="button" class="tb-toast-close" aria-label="Dismiss notification">x</button>
  `;
  wrap.appendChild(toast);

  const dismiss = () => {
    toast.classList.remove("is-visible");
    setTimeout(() => {
      toast.remove();
    }, 190);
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
  setTimeout(dismiss, timeoutByType[normalizedType] || 3000);
}

/* ================== HOME LOADER (CAROUSEL-READY) ================== */
(function initHomeLoader() {
  if (window.__tbHomeLoaderInitialized) return;
  window.__tbHomeLoaderInitialized = true;

  const loader = document.getElementById("loader");
  if (!loader) return;

  const loaderImage = loader.querySelector("img");
  const resolveStoredThemeLogo = () => {
    try {
      const saved =
        localStorage.getItem("toke_bakes_global_theme_logo") ||
        localStorage.getItem("toke_bakes_theme_logo") ||
        "";
      return normalizeAssetPath(saved);
    } catch {
      return "";
    }
  };
  const getLoaderLogo = () => {
    return (
      normalizeAssetPath(window.__tbInitialLoaderLogo) ||
      resolveStoredThemeLogo() ||
      normalizeAssetPath(window.ThemeManager?.currentLogo) ||
      "images/logos/logo.webp"
    );
  };
  let DEFAULT_LOADER_LOGO = getLoaderLogo();
  const MIN_VISIBLE_MS = 1800; // Match full animation cycle + buffer to ensure carousel renders
  const MAX_VISIBLE_MS = 12000;
  const LOGO_READY_TIMEOUT_MS = 1800;
  let hidden = false;
  let loaderHideScheduled = false;
  let hideLoaderTimer = null;
  let imagePaintFlushed = false;

  const setAppReadyState = (isReady) => {
    try {
      document.documentElement.setAttribute(
        "data-app-ready",
        isReady ? "1" : "0",
      );
      document.documentElement.classList.toggle("app-ready", Boolean(isReady));
    } catch {}
  };

  const isHomePage = () => {
    const page = window.location.pathname.split("/").pop() || "";
    return page === "" || page === "index.html" || page === "index";
  };

  const tryHideLoader = () => {
    if (hidden || loaderHideScheduled) return;

    // Check readiness conditions
    const isReady =
      document.readyState === "complete" &&
      window.__tbInitialContentReady === true &&
      (!document.querySelector(".hero-carousel") ||
        window.__tokeCarouselReady === true) &&
      !document.documentElement.classList.contains("theme-loading");

    if (!isReady) return;

    loaderHideScheduled = true;
    setAppReadyState(true);
    const shownAt = parseInt(loader.getAttribute("data-loader-shown") || "0");
    const elapsed = Date.now() - shownAt;
    const minRemaining = Math.max(0, MIN_VISIBLE_MS - elapsed);

    if (minRemaining > 0) {
      hideLoaderTimer = setTimeout(() => {
        hidden = true;
        hideLoaderTimer = null;
        loaderHideScheduled = false;
        loader.classList.add("fade-out");
        loader.style.opacity = "0";
        loader.style.pointerEvents = "none";

        const finish = () => {
          loader.style.display = "none";
          loader.classList.remove("fade-out");
        };

        loader.addEventListener("transitionend", finish, { once: true });
        setTimeout(finish, 360);
      }, minRemaining);
    } else {
      hidden = true;
      loaderHideScheduled = false;
      loader.classList.add("fade-out");
      loader.style.opacity = "0";
      loader.style.pointerEvents = "none";

      const finish = () => {
        loader.style.display = "none";
        loader.classList.remove("fade-out");
      };

      loader.addEventListener("transitionend", finish, { once: true });
      setTimeout(finish, 360);
    }

    try {
      document.documentElement.setAttribute("data-loader-seen", "1");
    } catch {}
  };

  const ensureLoaderImageLoaded = () => {
    if (!loaderImage) {
      imagePaintFlushed = true;
      return Promise.resolve();
    }

    let settled = false;
    const currentSrc = (loaderImage.getAttribute("src") || "").trim();
    DEFAULT_LOADER_LOGO = getLoaderLogo();

    if (!currentSrc) {
      loaderImage.setAttribute("src", DEFAULT_LOADER_LOGO);
    }

    return new Promise((resolve) => {
      let timeoutId = null;

      const cleanup = () => {
        if (loaderImage) {
          loaderImage.removeEventListener("load", onLoad);
          loaderImage.removeEventListener("error", onError);
        }
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
      };

      const markImageReady = () => {
        if (settled) return;
        settled = true;
        cleanup();

        // Force paint of image before starting animation
        if (loaderImage) {
          loaderImage.style.opacity = "1";
          // Flush DOM to ensure image is rendered
          loaderImage.offsetHeight;
        }
        imagePaintFlushed = true;
        resolve();
      };

      const onLoad = () => {
        if (typeof loaderImage?.decode === "function") {
          loaderImage
            .decode()
            .catch(() => {})
            .finally(markImageReady);
          return;
        }
        markImageReady();
      };

      const onError = () => {
        const current = (loaderImage?.getAttribute("src") || "").trim();
        if (current && current !== DEFAULT_LOADER_LOGO) {
          loaderImage.setAttribute("src", DEFAULT_LOADER_LOGO);
          return;
        }
        markImageReady();
      };

      loaderImage.addEventListener("load", onLoad);
      loaderImage.addEventListener("error", onError);
      timeoutId = setTimeout(markImageReady, LOGO_READY_TIMEOUT_MS);

      // Check if already loaded
      if (loaderImage.complete && loaderImage.naturalWidth > 0) {
        onLoad();
      }
    });
  };

  const clearRevealCheck = () => {
    // Removed - no longer used
  };

  const clearHardTimeout = () => {
    // Removed - no longer used
  };

  const hideLoader = () => {
    // Removed - use tryHideLoader instead
  };

  const maybeHideLoader = () => {
    // Removed - no longer used
  };

  const queueRevealCheck = () => {
    // Removed - no longer used
  };

  const showLoader = () => {
    // Removed - use initLoader instead
  };

  const initLoader = async () => {
    // Only run on home page
    if (!isHomePage()) {
      hidden = true;
      setAppReadyState(true);
      loader.style.display = "none";
      return;
    }

    setAppReadyState(false);

    // Mark loader shown time
    loader.setAttribute("data-loader-shown", String(Date.now()));

    // Initialize image
    await ensureLoaderImageLoaded();

    // Loader image is now ready - animation can start
    if (loaderImage) {
      loaderImage.style.transition = "";
      loaderImage.style.opacity = "1";
    }
  };

  // Initialize loader on script load
  initLoader().catch(() => {});

  // Try to hide loader when DOMContentLoaded fires
  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        setTimeout(() => {
          tryHideLoader();
        }, 0);
      },
      { once: true },
    );
  } else {
    // Already loaded
    setTimeout(() => {
      tryHideLoader();
    }, 0);
  }

  // Try to hide when assets are ready
  window.addEventListener("carousel:ready", () => {
    window.__tokeCarouselReady = true;
    setTimeout(() => tryHideLoader(), 0);
  });

  window.addEventListener("theme:ready", () => {
    setTimeout(() => tryHideLoader(), 0);
  });

  window.addEventListener("tb:initial-content-ready", () => {
    setTimeout(() => tryHideLoader(), 0);
  });

  window.addEventListener("spa:navigated", () => {
    if (!isHomePage()) {
      hidden = true;
      setAppReadyState(true);
      loaderHideScheduled = false;
      if (hideLoaderTimer) {
        clearTimeout(hideLoaderTimer);
        hideLoaderTimer = null;
      }
      loader.style.display = "none";
      loader.classList.remove("fade-out");
    }
  });

  // Hard fail-safe: never keep loader past MAX_VISIBLE_MS
  setTimeout(() => {
    if (!hidden) {
      hidden = true;
      setAppReadyState(true);
      loaderHideScheduled = false;
      if (hideLoaderTimer) {
        clearTimeout(hideLoaderTimer);
        hideLoaderTimer = null;
      }
      loader.classList.add("fade-out");
      loader.style.opacity = "0";
      loader.style.pointerEvents = "none";
      setTimeout(() => {
        loader.style.display = "none";
        loader.classList.remove("fade-out");
      }, 360);
    }
  }, MAX_VISIBLE_MS);
})();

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
    .product-configurator {
      position: fixed;
      inset: 0;
      z-index: 5000;
      pointer-events: none;
    }
    .product-configurator.visible {
      pointer-events: auto;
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
      transform: translateY(100%);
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
      width: 2.2rem;
      height: 2.2rem;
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
      color: var(--primary);
      text-transform: uppercase;
    }
    .pc-option-list {
      display: grid;
      gap: 0.45rem;
    }
    .pc-option {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      padding: 0.48rem 0.5rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.25);
      cursor: pointer;
    }
    .pc-option input {
      accent-color: var(--primary);
    }
    .pc-option-label {
      flex: 1;
      font-size: 0.92rem;
    }
    .pc-option-price {
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--text-light);
      white-space: nowrap;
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
      width: 2rem;
      height: 2rem;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-weight: 700;
      cursor: pointer;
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
      background: var(--secondary);
      color: #fff;
    }
    .pc-action-btn.order {
      background: var(--primary);
      color: #fff;
    }
    .pc-error-note {
      min-height: 1.05rem;
      font-size: 0.82rem;
      color: #d9534f;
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
        <label for="pdp-custom-message">Custom Message (Optional)</label>
        <textarea id="pdp-custom-message" data-pc="customMessage" maxlength="160" placeholder="Write a custom cake message or instructions"></textarea>
      </div>
      <div class="pc-total-row">
        <div class="pc-qty-wrap">
          <button type="button" class="pc-qty-btn" data-pc="qtyMinus" aria-label="Decrease quantity">-</button>
          <span class="pc-qty-value" data-pc="qtyValue" aria-live="polite">1</span>
          <button type="button" class="pc-qty-btn" data-pc="qtyPlus" aria-label="Increase quantity">+</button>
        </div>
        <div class="pc-total-price" data-pc="totalPrice">NGN 0</div>
      </div>
      <div class="pc-error-note" data-pc="errorNote" aria-live="polite"></div>
      <div class="pc-action-row">
        <button type="button" class="pc-action-btn add" data-pc="addToCart">Add to Cart</button>
        <button type="button" class="pc-action-btn order" data-pc="orderNow">Order Now</button>
      </div>
    `;
  }

  return `
    <div class="pc-backdrop" data-pc-close="true"></div>
    <aside class="pc-panel" role="dialog" aria-modal="true" aria-labelledby="pc-title">
      <div class="pc-header">
        <button type="button" class="pc-close" data-pc-close="true" aria-label="Close configurator">x</button>
      </div>
      <div class="pc-scroll">
        <div class="pc-image-wrap">
          <img id="pc-image" data-pc="image" src="" alt="" loading="lazy" decoding="async" />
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
          <div id="pc-total-price" data-pc="totalPrice">NGN 0</div>
        </div>
        <div id="pc-error-note" class="pc-error-note" data-pc="errorNote" aria-live="polite"></div>
        <div class="pc-action-row">
          <button type="button" class="pc-action-btn add" id="pc-add-cart" data-pc="addToCart">Add to Cart</button>
          <button type="button" class="pc-action-btn order" id="pc-order-now" data-pc="orderNow">Order Now</button>
        </div>
      </div>
    </aside>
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
      const target = event.target;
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
    renderConfiguratorTotals();
  });

  dom.options.addEventListener("change", (event) => {
    const target = event.target;
    if (!target || !target.name) return;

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
}

function initializeConfiguratorSelections(groups) {
  productConfiguratorState.selectedSingle = new Map();
  productConfiguratorState.selectedMultiple = new Map();

  toArray(groups).forEach((group) => {
    if (group.type === "single") {
      if (group.required && group.values[0]) {
        productConfiguratorState.selectedSingle.set(
          group.id,
          group.values[0].id,
        );
      }
      return;
    }
    productConfiguratorState.selectedMultiple.set(group.id, new Set());
  });
}

function getConfiguratorSelectedOptions() {
  const selectedGroups = [];
  const missingRequiredGroups = [];
  let adjustmentTotal = 0;

  productConfiguratorState.groups.forEach((group) => {
    if (group.type === "single") {
      const selectedValueId = normalizeItemId(
        productConfiguratorState.selectedSingle.get(group.id),
      );
      const selectedValue = group.values.find(
        (value) => normalizeItemId(value.id) === selectedValueId,
      );

      if (!selectedValue) {
        if (group.required) {
          missingRequiredGroups.push(group.name);
        }
        return;
      }

      adjustmentTotal = addMoney(
        adjustmentTotal,
        toMoney(selectedValue.price_adjustment, 0),
      );
      selectedGroups.push({
        group_id: group.id,
        group_name: group.name,
        type: group.type,
        values: [
          {
            id: selectedValue.id,
            name: selectedValue.name,
            price_adjustment: toMoney(selectedValue.price_adjustment, 0),
          },
        ],
      });
      return;
    }

    const selectedSet =
      productConfiguratorState.selectedMultiple.get(group.id) || new Set();
    const selectedValues = group.values.filter((value) =>
      selectedSet.has(normalizeItemId(value.id)),
    );

    if (group.required && selectedValues.length === 0) {
      missingRequiredGroups.push(group.name);
    }

    if (selectedValues.length === 0) return;

    const groupAdjustment = selectedValues.reduce(
      (sum, value) => addMoney(sum, toMoney(value.price_adjustment, 0)),
      0,
    );
    adjustmentTotal = addMoney(adjustmentTotal, groupAdjustment);
    selectedGroups.push({
      group_id: group.id,
      group_name: group.name,
      type: group.type,
      values: selectedValues.map((value) => ({
        id: value.id,
        name: value.name,
        price_adjustment: toMoney(value.price_adjustment, 0),
      })),
    });
  });

  return {
    selectedGroups,
    missingRequiredGroups,
    adjustmentTotal,
  };
}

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
    dom.options.innerHTML = `
      <div class="pc-group">
        <div class="pc-group-head"><span>Options</span></div>
        <p class="pc-description">No configurable options for this item yet.</p>
      </div>
    `;
    return;
  }

  dom.options.innerHTML = groups
    .map((group) => {
      const hintParts = [];
      if (group.required) hintParts.push("Required");
      if (group.type === "multiple" && group.max_selections) {
        hintParts.push(`Max ${group.max_selections}`);
      }

      const inputs = group.values
        .map((value) => {
          const valueId = normalizeItemId(value.id);
          const inputName = `pc-group-${group.id}`;
          const checked =
            group.type === "single"
              ? normalizeItemId(
                  productConfiguratorState.selectedSingle.get(group.id),
                ) === valueId
              : (
                  productConfiguratorState.selectedMultiple.get(group.id) ||
                  new Set()
                ).has(valueId);
          const adjustment = toMoney(value.price_adjustment, 0);
          const adjustmentLabel =
            adjustment === 0
              ? "No extra"
              : `${adjustment > 0 ? "+" : "-"}NGN ${formatPrice(Math.abs(adjustment))}`;

          return `
            <label class="pc-option">
              <input
                type="${group.type === "single" ? "radio" : "checkbox"}"
                name="${escapeHtml(inputName)}"
                value="${escapeHtml(valueId)}"
                data-group-id="${escapeHtml(group.id)}"
                ${checked ? "checked" : ""}
              />
              <span class="pc-option-label">${escapeHtml(value.name)}</span>
              <span class="pc-option-price">${adjustmentLabel}</span>
            </label>
          `;
        })
        .join("");

      return `
        <section class="pc-group" data-group-id="${escapeHtml(group.id)}">
          <div class="pc-group-head">
            <span>${escapeHtml(group.name)}</span>
            <span class="pc-required">${escapeHtml(hintParts.join(" | "))}</span>
          </div>
          <div class="pc-option-list">${inputs}</div>
        </section>
      `;
    })
    .join("");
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
  dom.totalPrice.textContent = `NGN ${formatPrice(totalPrice)}`;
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
  dom.title.textContent = "";
  dom.description.textContent = "";
  dom.basePrice.textContent = "NGN 0";
  dom.totalPrice.textContent = "NGN 0";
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
  dom.basePrice.textContent = `NGN ${formatPrice(toMoney(item.price, 0))}`;

  activateConfigurator(dom, item, groups);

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

function submitConfiguredProduct(mode = "cart") {
  const item = productConfiguratorState.activeItem;
  if (!item) return;
  const dom = getActiveConfiguratorDom();
  const isInline = dom.mode === "inline";

  const { missingRequiredGroups } = getConfiguratorSelectedOptions();
  if (missingRequiredGroups.length > 0) {
    setConfiguratorError(
      `Select required option(s): ${missingRequiredGroups.join(", ")}.`,
    );
    return;
  }

  const configuredEntry = buildConfiguredCartItem();

  if (mode === "cart") {
    const addedEntry = addEntryToCart(configuredEntry);
    showNotification("Item added to cart", "success");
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

function getProductItemFromElement(productCard) {
  if (!productCard) return null;
  const context = toSafeString(
    productCard.dataset.context,
    "specials",
  ).toLowerCase();
  const itemId = normalizeItemId(productCard.dataset.id);

  if (itemId) {
    if (context === "featured" && renderedFeaturedItemLookup.has(itemId)) {
      return renderedFeaturedItemLookup.get(itemId);
    }
    if (context === "specials" && renderedSpecialItemLookup.has(itemId)) {
      return renderedSpecialItemLookup.get(itemId);
    }
  }

  const fallbackTitle = toSafeString(
    productCard.dataset.item || productCard.querySelector("h3")?.textContent,
    "Special Offer",
  );
  return {
    id: itemId || null,
    title: fallbackTitle,
    price: parseNumber(productCard.dataset.price, 0),
  };
}

function orderProductCardDirectly(item, context = "specials") {
  if (!item) return;
  const unitPrice = Math.max(0, toMoney(item.price, 0));
  const itemName = toSafeString(item.title, "Special Offer");
  const itemId = normalizeItemId(item.id) || null;
  const orderData = {
    type: "single",
    items: [{ name: itemName, price: unitPrice, qty: 1 }],
    subject: `Order Inquiry: ${itemName}`,
  };

  trackSiteEvent("order_now", {
    amount: unitPrice,
    metadata: {
      item_id: itemId,
      item_name: itemName,
      quantity: 1,
      source_context: toSafeString(context, "specials"),
    },
  });

  showOrderOptions(orderData);
}

function initProductCardOrderInteractions() {
  if (window.productCardOrderClickHandler) {
    document.removeEventListener("click", window.productCardOrderClickHandler);
  }

  const clickHandler = (event) => {
    const target =
      event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target) return;

    const productCard = target.closest(".product-card[data-order-item='true']");
    if (!productCard) return;
    const directButton = target.closest(
      ".product-card-cta[data-order-direct='true']",
    );
    // A linked card opens its page on a plain tap; only the button orders.
    if (!directButton && productCard.dataset.href) return;
    if (
      !directButton &&
      target.closest(
        "button, a, input, textarea, select, label, [data-no-card-order]",
      )
    ) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const context = toSafeString(productCard.dataset.context, "specials");
    const item = getProductItemFromElement(productCard);
    if (!item) {
      showNotification("No order details available yet.", "warning");
      return;
    }

    orderProductCardDirectly(item, context);
  };

  document.addEventListener("click", clickHandler);
  window.productCardOrderClickHandler = clickHandler;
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

function primeOrderPayloadFromCart(cartItems = []) {
  const prepared = updateLiveOrderSummaryState(cartItems);
  if (!prepared) {
    return null;
  }
  return buildOrderDataFromCart(cartItems);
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
          message.style.cssText =
            "background: #fff3cd; color: #856404; padding: 12px; border-radius: 8px; margin: 15px 0; text-align: center; border: 1px solid #ffeaa7;";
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
          ? `${item.qty}x NGN ${formatPrice(item.price)}`
          : `NGN ${formatPrice(item.price)}`,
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
        right: `NGN ${formatPrice(itemTotal)}`,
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
  const gmailLines = [
    "Hello Toke Bakes,",
    "",
    "I would like to place the following order:",
    "",
    ...orderLines,
    "",
    `Order total: NGN ${formatPrice(orderTotal)}`,
    "",
    ...commonContactLines,
    "",
    "Thank you!",
  ];
  const waLines = [
    "Hello Toke Bakes,",
    "",
    "I would like to place the following order:",
    ...orderLines,
    "",
    `Order total: NGN ${formatPrice(orderTotal)}`,
    "",
    ...commonContactLines,
  ];

  const defaultTemplate = buildDefaultOrderPrefillTemplate();
  const gmailBody =
    encodeURIComponent(gmailLines.join("\n")) || defaultTemplate;
  const waBody = encodeURIComponent(waLines.join("\n")) || defaultTemplate;
  const subject = encodeURIComponent(subjectRaw || "Order from website");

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
    <div class="s-right"><strong>NGN ${formatPrice(prepared.orderTotal)}</strong></div>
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

function openBottomSheet(sheet) {
  if (!sheet) return;
  if (sheet.__tbHideTimer) {
    clearTimeout(sheet.__tbHideTimer);
    sheet.__tbHideTimer = null;
  }
  sheet.removeAttribute("hidden");
  sheet.style.display = "";
  sheet.setAttribute("aria-hidden", "false");

  requestAnimationFrame(() => {
    sheet.classList.add("visible");
  });
}

function closeBottomSheet(sheet) {
  if (!sheet) return;
  if (sheet.__tbHideTimer) {
    clearTimeout(sheet.__tbHideTimer);
    sheet.__tbHideTimer = null;
  }

  const wasVisible = sheet.classList.contains("visible");
  sheet.classList.remove("visible");
  sheet.setAttribute("aria-hidden", "true");

  const hideNow = () => {
    sheet.setAttribute("hidden", "hidden");
    sheet.style.display = "none";
    if (sheet.__tbHideTimer) {
      clearTimeout(sheet.__tbHideTimer);
      sheet.__tbHideTimer = null;
    }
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

  panel.addEventListener("transitionend", hideNow, { once: true });
  sheet.__tbHideTimer = setTimeout(hideNow, 420);
}

function showPreparedOrderOptions(prepared) {
  const sheet = ensureBottomSheet();
  if (!sheet) return;
  if (!prepared) {
    showNotification("Unable to prepare order details right now.", "error");
    return;
  }

  latestOrderSheetPayload = prepared;
  sheet.__tbOrderPayload = prepared;
  sheet.dataset.order = orderSummaryState.key || "";

  // Real link with the URL already set: opening from an anchor keeps the
  // user gesture, so mobile browsers don't treat it as a popup.
  const waLink = sheet.querySelector("#order-via-whatsapp");
  if (waLink) {
    if (prepared.waUrl) {
      waLink.setAttribute("href", prepared.waUrl);
    } else {
      waLink.removeAttribute("href");
    }
  }

  renderOrderSummary(sheet.querySelector(".order-summary"), prepared);
  openBottomSheet(sheet);
}

function showOrderOptions(orderData) {
  if (!orderData) {
    showNotification("No order details available yet.", "warning");
    return;
  }
  const prepared = getPreparedOrderPayload(orderData);
  orderSummaryState.key = createOrderPrefillCacheKey(orderData);
  orderSummaryState.payload = prepared || null;
  showPreparedOrderOptions(prepared);
}

// Bottom sheet functionality
function initBottomSheet() {
  if (document.getElementById("order-bottom-sheet")) return;

  const html = `
    <div id="order-bottom-sheet" class="order-bottom-sheet" aria-hidden="true" hidden style="display:none;">
      <div class="sheet-backdrop"></div>
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="Place your order">
        <button class="sheet-close" aria-label="Close">x</button>
        <h3>Place your order</h3>
        <div class="order-summary" aria-live="polite"></div>
        <div class="sheet-actions">
          <a id="order-via-whatsapp" class="order-option-btn">Order via WhatsApp</a>
        </div>
        <small class="sheet-note">We will open WhatsApp with your order pre-filled. Please complete your contact details before sending.</small>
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
      // WhatsApp is a real <a> whose href was set in showPreparedOrderOptions.
      // Let the browser follow it; never preventDefault on the happy path.
      const prepared =
        sheet.__tbOrderPayload || latestOrderSheetPayload || null;
      if (!prepared || !waBtn.getAttribute("href")) {
        e.preventDefault();
        showNotification(
          "Unable to build the order message. Please try again.",
          "error",
        );
        return;
      }

      // Anchors can't be disabled: swallow a fast double tap instead.
      if (waBtn.classList.contains("is-opening")) {
        e.preventDefault();
        return;
      }

      waBtn.classList.add("is-opening");
      waBtn.setAttribute("aria-busy", "true");

      // keepalive in trackSiteEvent lets this survive the navigation.
      trackSiteEvent("order_submitted", {
        amount: prepared.orderTotal,
        metadata: {
          channel: "whatsapp",
          order_type: prepared.type || "unknown",
          item_count: prepared.itemCount || 0,
        },
      });

      setTimeout(() => {
        waBtn.classList.remove("is-opening");
        waBtn.removeAttribute("aria-busy");
      }, 500);

      closeBottomSheet(sheet);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const sheet = document.getElementById("order-bottom-sheet");
      if (sheet) closeBottomSheet(sheet);
    }
  });
}

/* ================== FIXED CART RENDERING WITH CLEAR BUTTON ================== */
async function renderCartOnOrderPage(shouldValidate = true) {
  const cartContainer = document.getElementById("cart-container");
  const clearCartBtn = document.getElementById("clear-cart");

  if (!cartContainer) return;

  let cart = readCart();

  const renderCartUI = (currentCart) => {
    // Clear container first
    cartContainer.innerHTML = "";

    if (currentCart.length === 0) {
      latestOrderSheetPayload = null;
      orderSummaryState.key = "";
      orderSummaryState.payload = null;
      cartContainer.innerHTML =
        '<p class="empty-cart">Your cart is empty. Visit the <a href="index.html">shop</a> to add items.</p>';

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
        saveCart([]);
        renderCartOnOrderPage(false);
        showNotification("Cart cleared", "success");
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
      const optionLinesHtml =
        optionLines.length > 0
          ? `<ul class="cart-option-lines">${optionLines
              .map((line) => `<li>${escapeHtml(line)}</li>`)
              .join("")}</ul>`
          : "";

      row.innerHTML = `
        <img src="${
          item.image ||
          "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iODAiIGhlaWdodD0iODAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0iI2ZmZTVjYyIvPjx0ZXh0IHg9IjUwJSIgeT0iNTAlIiBmb250LWZhbWlseT0iQXJpYWwiIGZvbnQtc2l6ZT0iMTIiIGZpbGw9IiMzMzMiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGR5PSIuM2VtIj5DYXJ0PC90ZXh0Pjwvc3ZnPg=="
        }"
             alt="${escapeHtml(item.name)}" loading="lazy" />
        <div class="item-info">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${escapeHtml(item.name)}</strong>
            <button class="remove-item">Remove</button>
          </div>
          ${
            isUnavailable
              ? `
            <div style="color:#dc3545;font-size:0.9rem;margin-top:4px;margin-bottom:8px;">
              <i class="fas fa-exclamation-circle"></i> This item is no longer available
            </div>
          `
              : ""
          }
          ${optionLinesHtml}
          <div class="qty-controls">
            <button class="qty-btn decrease" ${
              isUnavailable || quantity <= 1 ? "disabled" : ""
            }>-</button>
            <span class="qty-display">${quantity}</span>
            <button class="qty-btn increase" ${
              isUnavailable ? "disabled" : ""
            }>+</button>
            <div style="margin-left:auto;font-weight:700;">NGN ${formatPrice(
              multiplyMoney(unitPrice, quantity),
            )}</div>
          </div>
        </div>
      `;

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
  }
}

/* ================== RIPPLE EFFECT ================== */
function initRipple(selector) {
  document.addEventListener(
    "pointerdown",
    function (e) {
      const el = e.target.closest(selector);
      if (!el) return;
      if (e.button && e.button !== 0) return;

      const rect = el.getBoundingClientRect();
      const ripple = document.createElement("span");
      ripple.className = "ripple-effect";
      const size = Math.max(rect.width, rect.height) * 1.4;
      ripple.style.width = ripple.style.height = size + "px";
      ripple.style.left = e.clientX - rect.left - size / 2 + "px";
      ripple.style.top = e.clientY - rect.top - size / 2 + "px";

      el.style.position = el.style.position || "relative";
      el.style.overflow = "hidden";
      el.appendChild(ripple);
      setTimeout(() => ripple.remove(), 1050);
    },
    { passive: true },
  );
}

/* ================== MODERN 3D INTERACTIONS ================== */
const MODERN_3D_SELECTOR =
  ".feature, .featured-card, .menu-item, .product-card, .specials-card";
let modern3DResizeListenerBound = false;

function ensureModern3DStyles() {
  if (document.getElementById("modern-3d-styles")) return;

  const style = document.createElement("style");
  style.id = "modern-3d-styles";
  style.textContent = `
    @media (hover: hover) and (pointer: fine) {
      .feature.interactive-3d,
      .featured-card.interactive-3d,
      .menu-item.interactive-3d,
      .product-card.interactive-3d,
      .specials-card.interactive-3d {
        --tilt-x: 0deg;
        --tilt-y: 0deg;
        --lift-3d: -16px;
        --zoom-3d: 1.04;
        --tb-card-perspective: 1800px;
        transform: perspective(var(--tb-card-perspective)) translate3d(0, 0, 0)
          scale(1) rotateX(0deg) rotateY(0deg);
        transform-style: preserve-3d;
        will-change: transform, box-shadow, filter;
        transition: transform 420ms cubic-bezier(0.18, 0.88, 0.28, 1),
          box-shadow 360ms ease, filter 320ms ease;
        backface-visibility: hidden;
      }

      .menu-item.interactive-3d {
        --lift-3d: -13px;
        --zoom-3d: 1.03;
      }

      .featured-card.interactive-3d,
      .product-card.interactive-3d,
      .specials-card.interactive-3d {
        --lift-3d: -16px;
        --zoom-3d: 1.04;
      }

      .feature.interactive-3d:hover,
      .feature.interactive-3d.is-interacting,
      .featured-card.interactive-3d:hover,
      .featured-card.interactive-3d.is-interacting,
      .menu-item.interactive-3d:hover,
      .menu-item.interactive-3d.is-interacting,
      .product-card.interactive-3d:hover,
      .product-card.interactive-3d.is-interacting,
      .specials-card.interactive-3d:hover,
      .specials-card.interactive-3d.is-interacting {
        transform: perspective(var(--tb-card-perspective))
          translate3d(0, var(--lift-3d), 0) scale(var(--zoom-3d))
          rotateX(var(--tilt-x)) rotateY(var(--tilt-y));
        box-shadow: 0 34px 78px rgba(20, 14, 10, 0.26);
        filter: saturate(1.08) brightness(1.02);
      }
    }

    @media (hover: none), (pointer: coarse) {
      .feature:hover,
      .featured-card:hover,
      .menu-item:hover,
      .product-card:hover,
      .specials-card:hover {
        transform: none !important;
      }

      .feature:hover::after,
      .featured-card:hover::before,
      .featured-card:hover .featured-card-glow,
      .menu-item:hover img,
      .product-card:hover img,
      .specials-card:hover img {
        transform: none !important;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .interactive-3d,
      .interactive-3d:hover,
      .interactive-3d.is-interacting {
        transform: none !important;
        transition: none !important;
      }
    }
  `;

  document.head.appendChild(style);
}

function resetModern3DCard(card) {
  card.classList.remove("is-interacting");
  card.style.removeProperty("--tilt-x");
  card.style.removeProperty("--tilt-y");
  card.style.removeProperty("--tb-card-pan-x");
  card.style.removeProperty("--tb-card-pan-y");
}

function bindModern3DCard(card) {
  if (!card || card.dataset.modern3dBound === "true") return;
  card.dataset.modern3dBound = "true";

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  let rafId = 0;
  let pendingPoint = null;

  const applyPointerTilt = () => {
    rafId = 0;
    if (!pendingPoint) return;

    const rect = card.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const posX = clamp((pendingPoint.x - rect.left) / rect.width, 0, 1);
    const posY = clamp((pendingPoint.y - rect.top) / rect.height, 0, 1);
    const tiltY = (posX - 0.5) * 12;
    const tiltX = (0.5 - posY) * 10;
    const panX = (posX - 0.5) * 28;
    const panY = (posY - 0.5) * 24;

    card.style.setProperty("--tilt-x", `${tiltX.toFixed(2)}deg`);
    card.style.setProperty("--tilt-y", `${tiltY.toFixed(2)}deg`);
    card.style.setProperty("--tb-card-pan-x", `${panX.toFixed(2)}px`);
    card.style.setProperty("--tb-card-pan-y", `${panY.toFixed(2)}px`);
    card.classList.add("is-interacting");
  };

  const onPointerMove = (event) => {
    if (!card.classList.contains("interactive-3d")) return;
    if (event.pointerType === "touch") return;

    pendingPoint = { x: event.clientX, y: event.clientY };
    if (rafId) return;
    rafId = requestAnimationFrame(applyPointerTilt);
  };

  const onPointerLeave = () => {
    pendingPoint = null;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    resetModern3DCard(card);
  };

  card.addEventListener("pointermove", onPointerMove, { passive: true });
  card.addEventListener("pointerleave", onPointerLeave, { passive: true });
  card.addEventListener("pointercancel", onPointerLeave, { passive: true });
  card.addEventListener("touchstart", onPointerLeave, { passive: true });
}

function initModern3DInteractions() {
  ensureModern3DStyles();

  const profile = getRuntimePerfProfile();
  const prefersReducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canUseFinePointer =
    window.matchMedia &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const enable3D =
    canUseFinePointer &&
    !prefersReducedMotion &&
    !shouldUseConservativePerfMode(profile);

  document.querySelectorAll(MODERN_3D_SELECTOR).forEach((card) => {
    bindModern3DCard(card);

    if (enable3D) {
      card.classList.add("interactive-3d");
      return;
    }

    card.classList.remove("interactive-3d");
    resetModern3DCard(card);
  });

  if (!modern3DResizeListenerBound) {
    modern3DResizeListenerBound = true;
    let resizeTimer = null;
    window.addEventListener(
      "resize",
      () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(initModern3DInteractions, 120);
      },
      { passive: true },
    );
  }
}

/* ================== HOME UX ENHANCEMENTS (HOME ONLY) ================== */
let homeRevealObserver = null;

function ensureHomeEnhancementStyles() {
  if (document.getElementById("home-enhancement-styles")) return;

  const style = document.createElement("style");
  style.id = "home-enhancement-styles";
  style.textContent = `
    .reveal {
      opacity: 0;
      transform: translate3d(0, var(--tb-reveal-y, 22px), 0)
        scale(var(--tb-reveal-scale, 0.985));
      filter: blur(var(--tb-reveal-blur, 8px));
      transition:
        opacity 760ms ease,
        transform 760ms cubic-bezier(0.2, 0.9, 0.3, 1),
        filter 760ms ease;
      will-change: opacity, transform, filter;
    }
    .reveal.reveal-lite {
      --tb-reveal-y: 16px;
      --tb-reveal-scale: 0.992;
      --tb-reveal-blur: 0px;
      transition:
        opacity 620ms ease,
        transform 620ms cubic-bezier(0.2, 0.9, 0.3, 1);
    }
    .reveal.is-visible {
      opacity: 1;
      transform: translate3d(0, 0, 0) scale(1);
      filter: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .reveal {
        opacity: 1;
        transform: none;
        filter: none;
        transition: none;
      }
    }
    .featured-card,
    .menu-item,
    .cms-menu-item,
    .product-card,
    .specials-card,
    .item-card {
      height: 100%;
    }
    #featured-container .product-card,
    #menu-container .product-card,
    #specials-container .product-card {
      content-visibility: auto;
      contain-intrinsic-size: 360px 420px;
    }
    .menu-item h3,
    .cms-menu-item h3,
    .product-card-title,
    .item-card-title,
    .product-card-desc,
    .product-card-was,
    .product-card-now,
    .product-card-current,
    .menu-item p,
    .cms-menu-item p,
    .item-card-desc {
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    @media (max-width: 768px) {
      .product-card-title,
      .menu-item h3,
      .cms-menu-item h3,
      .item-card-title {
        display: -webkit-box !important;
        -webkit-line-clamp: 2 !important;
        -webkit-box-orient: vertical !important;
        overflow: hidden !important;
      }
      .product-card-desc,
      .menu-item p,
      .cms-menu-item p,
      .item-card-desc {
        display: -webkit-box !important;
        -webkit-line-clamp: 3 !important;
        -webkit-box-orient: vertical !important;
        overflow: hidden !important;
      }
    }
  `;
  document.head.appendChild(style);
}

function isHomePageRuntime() {
  const page = window.location.pathname.split("/").pop() || "index.html";
  return (
    page === "" || page === "/" || page === "index.html" || page === "index"
  );
}

function setupHomeScrollReveal() {
  const selectors = [
    ".about-preview",
    ".about-features .feature",
    ".featured",
    ".menu-section",
    ".specials-section",
    ".cart-section",
    "#featured-container .product-card",
    "#menu-container .product-card",
    "#specials-container .product-card",
  ];
  const targets = Array.from(
    new Set(
      selectors.flatMap((selector) =>
        Array.from(document.querySelectorAll(selector)),
      ),
    ),
  ).filter(Boolean);

  // Cleanup if no targets
  if (targets.length === 0) {
    if (homeRevealObserver) {
      homeRevealObserver.disconnect();
      homeRevealObserver = null;
    }
    document.querySelectorAll("[data-reveal='true']").forEach((el) => {
      el.removeAttribute("data-reveal");
      el.classList.remove("reveal", "is-visible");
      el.classList.remove("reveal-lite");
      el.style.transitionDelay = "";
    });
    return;
  }

  const profile = getRuntimePerfProfile();
  const prefersReducedMotion = Boolean(profile?.prefersReducedMotion);
  const liteMotion = shouldUseConservativePerfMode(profile);

  if (prefersReducedMotion || !("IntersectionObserver" in window)) {
    if (homeRevealObserver) {
      homeRevealObserver.disconnect();
      homeRevealObserver = null;
    }
    targets.forEach((el) => {
      el.classList.add("reveal", "is-visible");
      if (liteMotion) {
        el.classList.add("reveal-lite");
      } else {
        el.classList.remove("reveal-lite");
      }
      el.style.transitionDelay = "";
    });
    return;
  }

  // Disconnect old observer to avoid memory leaks and double observations
  if (homeRevealObserver) {
    homeRevealObserver.disconnect();
  }

  homeRevealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          return;
        }
        entry.target.classList.remove("is-visible");
      });
    },
    {
      threshold: 0.12,
      rootMargin: "0px 0px -8% 0px",
    },
  );

  targets.forEach((el, idx) => {
    if (el.getAttribute("data-reveal") !== "true") {
      el.setAttribute("data-reveal", "true");
      el.classList.add("reveal");
    }

    if (liteMotion) {
      el.classList.add("reveal-lite");
    } else {
      el.classList.remove("reveal-lite");
    }

    el.style.transitionDelay = `${Math.min(idx % 6, 4) * 45}ms`;

    const rect = el.getBoundingClientRect();
    const isInViewport = rect.top < window.innerHeight && rect.bottom > 0;

    if (isInViewport) {
      requestAnimationFrame(() => {
        el.classList.add("is-visible");
      });
    } else {
      el.classList.remove("is-visible");
    }

    if (!homeRevealObserver) {
      return;
    }

    if (!el.dataset.revealObserved) {
      el.dataset.revealObserved = "true";
      homeRevealObserver.observe(el);
      return;
    }

    homeRevealObserver.observe(el);
  });
}

function refreshHomeEnhancements() {
  ensureHomeEnhancementStyles();
  setupHomeScrollReveal();
  markCursorGlowTargets();
  initCursorGlow();
}

let cursorGlowBound = false;
let cursorGlowRaf = 0;
let cursorGlowPendingEvent = null;
let cursorGlowActiveEl = null;
let cursorGlowLastX = -1;
let cursorGlowLastY = -1;

function shouldEnableCursorGlow() {
  if (!window.matchMedia) return false;
  const finePointer = window.matchMedia(
    "(hover: hover) and (pointer: fine)",
  ).matches;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  return Boolean(finePointer && !reducedMotion);
}

function markCursorGlowTargets(root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  const selectors = [
    ".product-card",
    ".btn",
    ".btn-secondary",
    ".btn-admin",
    ".cart-link",
    ".theme-toggle",
    ".carousel-nav button",
  ];

  root.querySelectorAll(selectors.join(",")).forEach((el) => {
    if (!(el instanceof HTMLElement)) return;
    el.setAttribute("data-cursor-glow", "1");
  });
}

function initCursorGlow() {
  if (cursorGlowBound) return;
  cursorGlowBound = true;
  if (!shouldEnableCursorGlow()) return;

  const applyGlow = () => {
    cursorGlowRaf = 0;
    const event = cursorGlowPendingEvent;
    if (!event || !(event.target instanceof Element)) return;

    const target = event.target.closest("[data-cursor-glow='1']");
    if (!(target instanceof HTMLElement)) return;

    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
    const rx = Math.round(x);
    const ry = Math.round(y);

    if (
      target === cursorGlowActiveEl &&
      rx === cursorGlowLastX &&
      ry === cursorGlowLastY
    ) {
      return;
    }

    cursorGlowActiveEl = target;
    cursorGlowLastX = rx;
    cursorGlowLastY = ry;
    target.style.setProperty("--tb-cursor-x", `${rx}px`);
    target.style.setProperty("--tb-cursor-y", `${ry}px`);
  };

  window.addEventListener(
    "pointermove",
    (event) => {
      cursorGlowPendingEvent = event;
      if (!cursorGlowRaf) {
        cursorGlowRaf = requestAnimationFrame(applyGlow);
      }
    },
    { passive: true },
  );
}

let homeScrollEffectRaf = 0;
let homeScrollEffectBound = false;
let homeScrollLastY = -1;

function resetHomeScrollEffect() {
  const hero = document.querySelector(".hero");
  const content = document.querySelector(".hero-content");
  if (hero) {
    hero.style.removeProperty("--tb-hero-scroll-shift");
  }
  if (content) {
    content.style.removeProperty("transform");
    content.style.removeProperty("opacity");
  }
  homeScrollLastY = -1;
}

function applyHomeScrollEffect() {
  homeScrollEffectRaf = 0;

  if (!isHomePageRuntime()) {
    resetHomeScrollEffect();
    return;
  }

  const prefersReducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReducedMotion) {
    resetHomeScrollEffect();
    return;
  }
  const liteMotion = shouldUseConservativePerfMode();

  const hero = document.querySelector(".hero");
  const content =
    document.querySelector(".hero-content") ||
    document.querySelector(".hero-inner");
  if (!hero || !content) return;

  const y = Math.max(0, window.scrollY || window.pageYOffset || 0);
  if (Math.abs(y - homeScrollLastY) < 1) return;
  homeScrollLastY = y;

  const clamped = Math.min(y, liteMotion ? 240 : 320);
  const contentShift = Math.round(clamped * (liteMotion ? 0.085 : 0.11));
  const overlayShift = Math.round(clamped * (liteMotion ? 0.045 : 0.06));
  const opacity = Math.max(liteMotion ? 0.82 : 0.74, 1 - clamped / 900);

  content.style.transform = `translate3d(0, calc(-1vh - ${contentShift}px), 0)`;
  content.style.opacity = opacity.toFixed(3);
  hero.style.setProperty("--tb-hero-scroll-shift", `${overlayShift}px`);
}

function scheduleHomeScrollEffect() {
  if (homeScrollEffectRaf) return;
  homeScrollEffectRaf = requestAnimationFrame(applyHomeScrollEffect);
}

function initHomeScrollEffect() {
  if (!homeScrollEffectBound) {
    homeScrollEffectBound = true;
    window.addEventListener("scroll", scheduleHomeScrollEffect, {
      passive: true,
    });
    window.addEventListener("resize", scheduleHomeScrollEffect, {
      passive: true,
    });
    window.addEventListener("orientationchange", scheduleHomeScrollEffect, {
      passive: true,
    });
  }
  scheduleHomeScrollEffect();
}

let postRenderEnhanceRaf = 0;
let postRenderEnhanceIdle = null;
function schedulePostRenderEnhancements() {
  if (postRenderEnhanceRaf) {
    cancelAnimationFrame(postRenderEnhanceRaf);
    postRenderEnhanceRaf = 0;
  }

  if (postRenderEnhanceIdle !== null) {
    if (typeof window.cancelIdleCallback === "function") {
      window.cancelIdleCallback(postRenderEnhanceIdle);
    } else {
      clearTimeout(postRenderEnhanceIdle);
    }
    postRenderEnhanceIdle = null;
  }

  postRenderEnhanceRaf = requestAnimationFrame(() => {
    postRenderEnhanceRaf = 0;
    refreshHomeEnhancements();
    initHomeScrollEffect();

    const run3D = () => {
      postRenderEnhanceIdle = null;
      initModern3DInteractions();
    };

    if (shouldUseConservativePerfMode()) {
      run3D();
      return;
    }

    if (typeof window.requestIdleCallback === "function") {
      postRenderEnhanceIdle = window.requestIdleCallback(run3D, {
        timeout: 260,
      });
      return;
    }

    postRenderEnhanceIdle = setTimeout(run3D, 48);
  });
}

window.addEventListener(TB_PERF_PROFILE_EVENT, () => {
  schedulePostRenderEnhancements();
});

// Refresh enhancements after SPA navigation swaps the DOM
window.addEventListener("spa:navigated", () => {
  setTimeout(() => {
    schedulePostRenderEnhancements();
    refreshPwaInstallUi();
  }, 0);
});

window.addEventListener("spa:reinitialized", () => {
  setTimeout(() => {
    schedulePostRenderEnhancements();
    refreshPwaInstallUi();
  }, 0);
});

/* ================== PWA INSTALL UI ================== */
let deferredInstallPrompt = null;
let pwaInstallUiBound = false;

function isStandaloneMode() {
  const displayStandalone =
    window.matchMedia &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = window.navigator?.standalone === true;
  return Boolean(displayStandalone || iosStandalone);
}

function isIosDevice() {
  const ua = String(window.navigator?.userAgent || "").toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

function isIosSafari() {
  if (!isIosDevice()) return false;
  const ua = String(window.navigator?.userAgent || "").toLowerCase();
  const isSafari = ua.includes("safari");
  const excluded = /(crios|fxios|edgios|opios|mercury|duckduckgo)/.test(ua);
  return isSafari && !excluded;
}

function isMobileInstallSurface() {
  const ua = String(window.navigator?.userAgent || "").toLowerCase();
  const compactViewport =
    window.matchMedia && window.matchMedia("(max-width: 1024px)").matches;
  const coarsePointer = Boolean(
    (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
      window.navigator?.maxTouchPoints > 1,
  );
  const isIpadOs = ua.includes("macintosh") && window.navigator?.maxTouchPoints > 1;
  const mobileUa = /android|iphone|ipad|ipod|mobile/.test(ua) || isIpadOs;
  const likelyDesktopPlatform =
    /windows nt|linux x86_64|cros/.test(ua) ||
    (ua.includes("macintosh") && !isIpadOs);
  return Boolean(mobileUa || (compactViewport && coarsePointer && !likelyDesktopPlatform));
}

function ensurePwaInstallUi() {
  let button = document.getElementById("tb-pwa-install-btn");
  if (!button) {
    button = document.createElement("button");
    button.id = "tb-pwa-install-btn";
    button.className = "tb-pwa-install-btn";
    button.type = "button";
    button.setAttribute("aria-label", "Install app");
    button.innerHTML =
      '<i class="fas fa-download" aria-hidden="true"></i><span class="tb-install-label">Install</span>';
    document.body.appendChild(button);
  }

  let panel = document.getElementById("tb-ios-install-panel");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "tb-ios-install-panel";
    panel.className = "tb-ios-install-panel";
    panel.setAttribute("aria-hidden", "true");
    panel.innerHTML = `
      <div class="tb-ios-install-backdrop" data-ios-install-close="true"></div>
      <div class="tb-ios-install-card" role="dialog" aria-modal="true" aria-labelledby="tb-ios-install-title">
        <button type="button" class="tb-ios-install-close" aria-label="Close install guide" data-ios-install-close="true">x</button>
        <h3 id="tb-ios-install-title">Install On iPhone/iPad</h3>
        <ol>
          <li>Tap the <strong>Share</strong> icon in Safari.</li>
          <li>Scroll and tap <strong>Add to Home Screen</strong>.</li>
          <li>Tap <strong>Add</strong> to finish.</li>
        </ol>
      </div>
    `;
    document.body.appendChild(panel);
  }

  return { button, panel };
}

function setPwaInstallButtonVisible(isVisible) {
  const button = document.getElementById("tb-pwa-install-btn");
  if (!button) return;
  button.hidden = !isVisible;
  button.setAttribute("aria-hidden", isVisible ? "false" : "true");
}

function closeIosInstallPanel() {
  const panel = document.getElementById("tb-ios-install-panel");
  if (!panel) return;
  panel.classList.remove("is-open");
  panel.setAttribute("aria-hidden", "true");
}

function openIosInstallPanel() {
  const panel = document.getElementById("tb-ios-install-panel");
  if (!panel) return;
  panel.classList.add("is-open");
  panel.setAttribute("aria-hidden", "false");
}

function refreshPwaInstallUi() {
  if (!isMobileInstallSurface()) {
    setPwaInstallButtonVisible(false);
    closeIosInstallPanel();
    return;
  }

  const standalone = isStandaloneMode();
  if (standalone) {
    setPwaInstallButtonVisible(false);
    closeIosInstallPanel();
    return;
  }

  const iosFlow = isIosSafari();
  const androidFlow = Boolean(deferredInstallPrompt);
  setPwaInstallButtonVisible(iosFlow || androidFlow);

  const button = document.getElementById("tb-pwa-install-btn");
  if (!button) return;
  const label = button.querySelector(".tb-install-label");
  if (iosFlow) {
    button.classList.add("ios-install");
    button.setAttribute("aria-label", "How to install on iOS");
    if (label) {
      label.textContent = "Add To Home";
    }
  } else {
    button.classList.remove("ios-install");
    button.setAttribute("aria-label", "Install app");
    if (label) {
      label.textContent = "Install";
    }
  }
}

async function onPwaInstallClick() {
  if (isStandaloneMode()) {
    setPwaInstallButtonVisible(false);
    return;
  }

  if (isIosSafari()) {
    openIosInstallPanel();
    return;
  }

  if (!deferredInstallPrompt) {
    setPwaInstallButtonVisible(false);
    return;
  }

  try {
    deferredInstallPrompt.prompt();
    const result = await deferredInstallPrompt.userChoice;
    if (result?.outcome === "accepted") {
      deferredInstallPrompt = null;
      setPwaInstallButtonVisible(false);
      return;
    }
    // Dismissed: keep hidden until next eligibility event to avoid loops.
    deferredInstallPrompt = null;
    setPwaInstallButtonVisible(false);
  } catch (error) {
    console.error("Install prompt failed:", error);
    deferredInstallPrompt = null;
    setPwaInstallButtonVisible(false);
  }
}

function initPwaInstallUi() {
  const { button, panel } = ensurePwaInstallUi();
  if (!pwaInstallUiBound) {
    pwaInstallUiBound = true;
    button.addEventListener("click", onPwaInstallClick);
    panel.addEventListener("click", (event) => {
      if (event.target.closest("[data-ios-install-close='true']")) {
        closeIosInstallPanel();
      }
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      setPwaInstallButtonVisible(false);
      closeIosInstallPanel();
    });
    window.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshPwaInstallUi();
    });
    window.addEventListener("focus", refreshPwaInstallUi);
  }

  refreshPwaInstallUi();
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  refreshPwaInstallUi();
});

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
      showNotification("Item removed from cart", "success");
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
  warmImageInBackground("images/logos/logo.webp", "high");
  document
    .querySelectorAll("img.logo-sm, img.hero-logo, #loader img")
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
        if (img?.src) {
          warmImageInBackground(img.src, index === 0 ? "high" : "auto");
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
  initProductCardOrderInteractions();
  initProductCardLinkInteractions();
  initOrderFunctionality();
  initPwaInstallUi();

  // Initialize ripple - EXACT WORKING SELECTOR
  initRipple(
    ".btn, .qty-btn, .order-option-btn, .remove-item, .theme-toggle, .menu-item, .featured-card, .product-card, .specials-card, .carousel-dot, .carousel-prev, .carousel-next, .pc-action-btn, .pc-qty-btn, .featured-item, .item-card, [data-ripple]",
  );

  // STEP 4: Load dynamic content (this will use cache first)
  try {
    await loadDynamicContent();
  } catch (error) {
    console.error("Failed to load initial content:", error);
  } finally {
    window.__tbInitialContentReady = true;
    try {
      window.dispatchEvent(new CustomEvent("tb:initial-content-ready"));
    } catch {}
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
