/* ================== admin.js ================== */
/* Toke Bakes Admin Panel - MODERN CONFIRMATION DIALOG VERSION */
/* UPDATED WITH CAROUSEL FUNCTIONALITY */

/* ================== AUTO-UPDATE SYSTEM ================== */
class DataSyncManager {
  constructor() {
    this.syncBus = null;
    this.destroyBound = false;
    this.refreshUnsubscribe = null;
    // Content versions this tab's own saves produced. When the update bus
    // echoes one back, the lists still refresh but no "synced" toast shows
    // (the save already said so). Other tabs/devices have other versions.
    this.ownWrittenVersions = new Set();
    this.init();
  }

  isOwnContentVersion(version) {
    const value = Number(version);
    return Number.isFinite(value) && value > 0 && this.ownWrittenVersions.has(value);
  }

  init() {
    if (window.TokeUpdateSync) {
      this.syncBus = window.TokeUpdateSync;
      recordAdminLog("sync", "Connected to shared update bus");
    }

    if (
      this.syncBus &&
      typeof this.syncBus.registerRefreshHandler === "function" &&
      !this.refreshUnsubscribe
    ) {
      this.refreshUnsubscribe = this.syncBus.registerRefreshHandler(
        async (payload) => {
          const normalizedType = normalizeChangeType(
            payload?.changeType ||
              payload?.lastChangeType ||
              payload?.itemType ||
              "all",
          );
          await refreshAdminUiFromSync(normalizedType, payload || {});
          return true;
        },
        {
          id: "admin-content-refresh",
          showIndicator: false,
          priority: 65,
          changeTypes: [
            "all",
            "menu",
            "featured",
            "specials",
            "carousel",
            "theme",
          ],
        },
      );
    }

    if (!this.destroyBound) {
      this.destroyBound = true;
      window.addEventListener(
        "beforeunload",
        () => {
          this.destroy();
        },
        { once: true },
      );
    }
  }

  notifyDataChanged(operationType, itemType, extra = {}) {
    if (typeof queueStatsPanelRefresh === "function") {
      queueStatsPanelRefresh(700);
    }
    const normalizedType = normalizeChangeType(itemType || "all");
    const ownVersion = Number(extra?.contentVersion);
    if (Number.isFinite(ownVersion) && ownVersion > 0) {
      this.ownWrittenVersions.add(ownVersion);
      if (this.ownWrittenVersions.size > 50) {
        this.ownWrittenVersions.delete(this.ownWrittenVersions.values().next().value);
      }
    }

    if (this.syncBus && typeof this.syncBus.publishDataUpdate === "function") {
      recordAdminLog("sync", "Publishing admin change", {
        operationType,
        itemType: normalizedType,
        version: extra?.contentVersion || 0,
      });
      this.syncBus.publishDataUpdate(operationType, normalizedType, {
        source: "admin",
        lastChangeType: normalizedType,
        ...(extra || {}),
      });

      if (typeof this.syncBus.requestServerCheck === "function") {
        Promise.resolve(
          this.syncBus.requestServerCheck("admin-write", true),
        ).catch(() => {});
      }
      return;
    }
    debugWarn("TokeUpdateSync unavailable; update notification skipped.");
  }

  destroy() {
    if (this.refreshUnsubscribe) {
      try {
        this.refreshUnsubscribe();
      } catch {}
      this.refreshUnsubscribe = null;
    }
    this.syncBus = null;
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

function syncAutoYearBadges() {
  const currentYear = String(new Date().getFullYear());
  document
    .querySelectorAll("#admin-year, #current-year, [data-auto-year]")
    .forEach((node) => {
      node.textContent = currentYear;
    });
}

const adminSyncBadgeState = {
  initialized: false,
};

function getAdminSyncBadge() {
  return document.getElementById("admin-sync-badge");
}

function setAdminSyncBadge(state, detail = {}) {
  const badge = getAdminSyncBadge();
  if (!badge) return;

  badge.classList.remove("is-syncing", "is-ok", "is-error");
  // Phone header: the menu button's dot shows the same state.
  document
    .getElementById("admin-menu-toggle")
    ?.setAttribute("data-sync", state === "syncing" || state === "error" ? state : "ok");

  if (state === "syncing") {
    badge.classList.add("is-syncing");
    badge.textContent = "Syncing...";
    recordAdminLog("sync", "Sync in progress", {
      version: Number(detail?.contentVersion || detail?.appliedVersion || 0),
      changeType: detail?.changeType || detail?.lastChangeType || "all",
    });
    return;
  }

  if (state === "error") {
    badge.classList.add("is-error");
    badge.textContent = "Sync failed";
    recordAdminLog("sync", "Sync failed", detail || {});
    return;
  }

  const version =
    Number(detail?.contentVersion) ||
    Number(detail?.appliedVersion) ||
    Number(detail?.version) ||
    0;
  badge.classList.add("is-ok");
  // "content vN", not "vN": the number is site_metadata.content_version (one
  // step per content save), and bare "vN" read like the service worker's
  // SW_VERSION. Label only; the content_version sync itself is unchanged.
  badge.textContent =
    version > 0 ? `Up to date · content v${version}` : "Sync: ready";
  badge.title =
    "Content version: goes up by one each time shop content is saved. It is not the site's app version.";
  recordAdminLog("sync", "Sync ready", {
    version,
    mode: detail?.mode || "",
    status: detail?.status || "",
  });
}

function initAdminSyncBadge() {
  if (adminSyncBadgeState.initialized) return;
  adminSyncBadgeState.initialized = true;

  const badge = getAdminSyncBadge();
  if (!badge) return;

  if (
    window.TokeUpdateSync &&
    typeof window.TokeUpdateSync.getStatus === "function"
  ) {
    const status = window.TokeUpdateSync.getStatus();
    if (status?.applying) {
      setAdminSyncBadge("syncing", status);
    } else {
      setAdminSyncBadge("ok", status);
    }
  } else {
    setAdminSyncBadge("ok", {});
  }

  window.addEventListener("tb:update-syncing", (event) => {
    setAdminSyncBadge("syncing", event?.detail || {});
  });

  window.addEventListener("tb:update-applied", (event) => {
    setAdminSyncBadge("ok", event?.detail || {});
  });

  window.addEventListener("tb:update-failed", () => {
    setAdminSyncBadge("error", {});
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

// Current admin state
let currentAdmin = null;
let isEditing = false;
let currentEditId = null;
// Inactivity sign-out lives in scripts/admin-idle-logout.js (TBAdminIdle).

// Store for temporary image data
let tempImageCache = new Map();

function normalizeTempImageCacheKey(id) {
  return toSafeString(id).trim();
}

function cacheTempImageForItem(id, imageUrl) {
  const key = normalizeTempImageCacheKey(id);
  const safeUrl = toSafeString(imageUrl).trim();
  if (!key || !safeUrl) return;
  tempImageCache.set(key, safeUrl);
}

function getExistingImageUrlForItem(itemType, id) {
  const key = normalizeTempImageCacheKey(id);
  if (!key) return "";

  let cachedUrl = toSafeString(tempImageCache.get(key)).trim();
  if (cachedUrl) return cachedUrl;

  // Legacy fallback for older numeric keys that may still exist in memory.
  for (const [entryKey, entryUrl] of tempImageCache.entries()) {
    if (normalizeTempImageCacheKey(entryKey) === key) {
      cachedUrl = toSafeString(entryUrl).trim();
      if (cachedUrl) {
        tempImageCache.set(key, cachedUrl);
        return cachedUrl;
      }
    }
  }

  const record = getCachedItemForType(itemType, key);
  const resolved = toSafeString(resolveRecordImage(record)).trim();
  if (resolved) {
    tempImageCache.set(key, resolved);
    return resolved;
  }

  return "";
}

// Storage buckets aligned with Supabase SQL
const STORAGE_BUCKETS = {
  featured: "featured-items",
  menu: "menu-items",
  // The specials table is retired (Phase 8b) and has no admin tab, but this
  // bucket still holds the images of the specials migrated into menu_items,
  // so storage usage keeps counting it.
  specials: "specials",
  carousel: "hero-carousel",
};

const STORAGE_LIMITS_KB = {
  featured: 2000,
  menu: 2000,
  carousel: 5000,
};

// Storage plan limit: 500 MB (this project's Supabase free tier). The real limit comes from get_storage_usage()
// (site_metadata storage_plan_limit_mb, editable in the Stats tab).
const STORAGE_DEFAULT_LIMIT_MB = 500;
const BYTES_PER_MB = 1024 * 1024;
let storagePlanLimitMb = STORAGE_DEFAULT_LIMIT_MB;
let lastStorageUsage = null;
const STORAGE_LIST_PAGE_SIZE = 100;

const ITEM_TYPES = ["featured", "menu", "carousel"];
const DISPLAY_ORDER_MANAGED_TYPES = new Set([
  "featured",
  "menu",
  "carousel",
]);
const itemStateCache = ITEM_TYPES.reduce((acc, type) => {
  acc[type] = new Map();
  return acc;
}, {});
const loadedAdminTabs = new Set();
const STATS_ENDPOINTS = {
  counts: "/rest/v1/rpc/get_site_stats_counts", // old raw counters (Developer section)
  store: "/rest/v1/rpc/get_store_stats", // supabase-stats-v2.sql
  storage: "/rest/v1/rpc/get_storage_usage", // supabase-storage-usage.sql
  setStorageLimit: "/rest/v1/rpc/set_storage_plan_limit",
};
const statsPanelState = {
  refreshing: false,
  lastLoadedDays: 30,
  lastRefreshAt: 0,
  refreshTimer: null,
};
const CONTENT_VERSION_STORAGE_KEY = "toke_bakes_content_version";
const LAST_CHANGE_TYPE_STORAGE_KEY = "toke_bakes_last_change_type";
const LAST_SYNC_CHECK_STORAGE_KEY = "toke_bakes_last_sync_check_at";
const SW_LAST_UPDATE_KEY = "toke_bakes_sw_last_update_detected_at";
const ADMIN_ERROR_LOG_LIMIT = 30;
const ADMIN_ACTIVITY_LOG_LIMIT = 60;
const ADMIN_TOAST_DEDUP_WINDOW_MS = 600;
const ADMIN_POPUP_QUEUE = [];
function getAdminDiagnosticsState() {
  const host =
    typeof window !== "undefined"
      ? window
      : typeof globalThis !== "undefined"
        ? globalThis
        : {};

  if (
    host.__tbAdminDiagnosticsState &&
    typeof host.__tbAdminDiagnosticsState === "object"
  ) {
    return host.__tbAdminDiagnosticsState;
  }

  host.__tbAdminDiagnosticsState = {
    errors: [],
    logs: [],
    lastCachePurgeAt: 0,
  };
  return host.__tbAdminDiagnosticsState;
}

const adminDiagnosticsState = getAdminDiagnosticsState();
let dataSyncManager = null;
function ensureDataSyncManager() {
  if (dataSyncManager) return dataSyncManager;
  dataSyncManager = new DataSyncManager();
  return dataSyncManager;
}
const dataSync = {
  notifyDataChanged(...args) {
    ensureDataSyncManager().notifyDataChanged(...args);
  },
  isOwnContentVersion(version) {
    return ensureDataSyncManager().isOwnContentVersion(version);
  },
};
let adminPopupActive = false;
const adminToastLastShownAt = new Map();
const adminActionLocks = new Set();
const adminControlState = new WeakMap();
const adminCrudProgressState = {
  root: null,
  fill: null,
  value: null,
  title: null,
  status: null,
  timer: null,
  progress: 0,
};

function parseContentVersion(raw) {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : null;
  }
  if (typeof raw === "string") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : null;
  }
  if (Array.isArray(raw)) {
    if (!raw.length) return null;
    return parseContentVersion(raw[0]);
  }
  if (raw && typeof raw === "object") {
    return parseContentVersion(
      raw.get_content_version ??
        raw.content_version ??
        raw.value ??
        raw.version ??
        null,
    );
  }
  return null;
}

function normalizeChangeType(raw) {
  const value = String(raw || "")
    .trim()
    .toLowerCase();
  if (
    value === "menu_options" ||
    value === "menu-options" ||
    value === "menuoptions" ||
    value === "option" ||
    value === "options"
  ) {
    return "menu";
  }
  if (
    ["menu", "featured", "specials", "carousel", "theme", "all"].includes(value)
  ) {
    return value;
  }
  return "all";
}

function parseUpdateSignalPayload(raw) {
  const row = Array.isArray(raw) ? raw[0] : raw;
  const version = parseContentVersion(row || raw);
  if (!Number.isFinite(version)) return null;
  const updatedAtRaw =
    row && typeof row === "object" ? row.updated_at || row.updatedAt : null;
  const parsedTs = updatedAtRaw ? Date.parse(updatedAtRaw) : NaN;
  return {
    contentVersion: version,
    lastChangeType: normalizeChangeType(
      row?.last_change_type || row?.change_type || row?.item_type || "all",
    ),
    updatedAtTs: Number.isNaN(parsedTs) ? 0 : Math.trunc(parsedTs),
  };
}

function getStoredContentVersion() {
  try {
    return (
      parseContentVersion(localStorage.getItem(CONTENT_VERSION_STORAGE_KEY)) ||
      0
    );
  } catch {
    return 0;
  }
}

function setStoredContentVersion(version) {
  const normalized = parseContentVersion(version);
  if (!Number.isFinite(normalized)) return;
  try {
    localStorage.setItem(CONTENT_VERSION_STORAGE_KEY, String(normalized));
  } catch {}
}

function getStoredLastChangeType() {
  try {
    return normalizeChangeType(
      localStorage.getItem(LAST_CHANGE_TYPE_STORAGE_KEY) || "all",
    );
  } catch {
    return "all";
  }
}

function setStoredLastChangeType(changeType) {
  try {
    localStorage.setItem(
      LAST_CHANGE_TYPE_STORAGE_KEY,
      normalizeChangeType(changeType),
    );
  } catch {}
}

function recordAdminError(type, message, details = null) {
  const diagnostics = getAdminDiagnosticsState();
  const entry = {
    ts: Date.now(),
    type: toSafeString(type, "error"),
    message: toSafeString(message, "Unknown error"),
    details:
      details && typeof details === "object"
        ? JSON.stringify(details).slice(0, 500)
        : toSafeString(details).slice(0, 500),
  };
  diagnostics.errors.unshift(entry);
  if (diagnostics.errors.length > ADMIN_ERROR_LOG_LIMIT) {
    diagnostics.errors.length = ADMIN_ERROR_LOG_LIMIT;
  }
  if (typeof document !== "undefined" && document.getElementById("debug-errors-body")) {
    renderDebugErrorLog();
  }
  recordAdminLog(type, message, details);
}

function recordAdminLog(type, message, details = null) {
  const diagnostics = getAdminDiagnosticsState();
  const suffix =
    details && typeof details === "object"
      ? ` ${JSON.stringify(details).slice(0, 220)}`
      : details
        ? ` ${toSafeString(details).slice(0, 220)}`
        : "";
  diagnostics.logs.unshift({
    ts: Date.now(),
    type: toSafeString(type, "info"),
    message: `${toSafeString(message, "Event")}${suffix}`.trim(),
  });
  if (diagnostics.logs.length > ADMIN_ACTIVITY_LOG_LIMIT) {
    diagnostics.logs.length = ADMIN_ACTIVITY_LOG_LIMIT;
  }
  if (typeof document !== "undefined" && document.getElementById("debug-logs-body")) {
    renderDebugActivityLog();
  }
}

function setControlsBusy(controls = [], isBusy = false) {
  controls.filter(Boolean).forEach((control) => {
    if (!control || typeof control !== "object") return;
    if (isBusy) {
      if (!adminControlState.has(control)) {
        adminControlState.set(control, {
          disabled: Boolean(control.disabled),
          ariaBusy: control.getAttribute("aria-busy"),
        });
      }
      control.disabled = true;
      control.setAttribute("aria-busy", "true");
      control.classList.add("is-busy");
      return;
    }

    const previous = adminControlState.get(control);
    control.disabled = previous ? previous.disabled : false;
    if (!previous || previous.ariaBusy === null) {
      control.removeAttribute("aria-busy");
    } else {
      control.setAttribute("aria-busy", previous.ariaBusy);
    }
    control.classList.remove("is-busy");
    adminControlState.delete(control);
  });
}

function beginAdminAction(actionKey, controls = []) {
  if (!actionKey) return false;
  if (adminActionLocks.has(actionKey)) return false;
  adminActionLocks.add(actionKey);
  setControlsBusy(controls, true);
  return true;
}

function endAdminAction(actionKey, controls = []) {
  if (actionKey) {
    adminActionLocks.delete(actionKey);
  }
  setControlsBusy(controls, false);
}

function ensureAdminCrudProgressUi() {
  if (!document.getElementById("tb-admin-progress-style")) {
    const style = document.createElement("style");
    style.id = "tb-admin-progress-style";
    style.textContent = `
      .tb-admin-progress {
        position: fixed;
        top: 1rem;
        left: 50%;
        transform: translate3d(-50%, -18px, 0);
        opacity: 0;
        width: min(420px, calc(100vw - 1.5rem));
        z-index: 14000;
        pointer-events: none;
        transition: transform 200ms ease, opacity 180ms ease;
      }
      .tb-admin-progress.is-visible {
        opacity: 1;
        transform: translate3d(-50%, 0, 0);
      }
      .tb-admin-progress-card {
        background: color-mix(in srgb, var(--surface, #faf7f5) 94%, white);
        border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
        border-radius: 12px;
        box-shadow: 0 18px 38px rgba(0, 0, 0, 0.18);
        padding: 0.68rem 0.78rem;
      }
      .tb-admin-progress-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.75rem;
      }
      .tb-admin-progress-title {
        font-size: 0.86rem;
        font-weight: 700;
        color: var(--text, #222);
      }
      .tb-admin-progress-value {
        font-size: 0.8rem;
        font-weight: 700;
        color: var(--text-light, #666);
      }
      .tb-admin-progress-track {
        position: relative;
        height: 8px;
        margin-top: 0.45rem;
        border-radius: 999px;
        background: color-mix(in srgb, var(--text-light, #777) 18%, transparent);
        overflow: hidden;
      }
      .tb-admin-progress-fill {
        position: absolute;
        inset: 0 auto 0 0;
        width: 0%;
        border-radius: inherit;
        background: linear-gradient(90deg, var(--primary, #e67a00), #32b26a);
        transition: width 180ms ease;
      }
      .tb-admin-progress-status {
        margin-top: 0.35rem;
        font-size: 0.78rem;
        color: var(--text-light, #666);
      }
      .tb-admin-progress.is-success .tb-admin-progress-fill {
        background: linear-gradient(90deg, var(--toast-success), var(--toast-success-deep));
      }
      .tb-admin-progress.is-error .tb-admin-progress-fill {
        background: linear-gradient(90deg, #da4a4a, #bf3030);
      }
      .tb-field-invalid {
        border-color: #d64545 !important;
        box-shadow: 0 0 0 2px rgba(214, 69, 69, 0.16) !important;
      }
      .tb-field-error {
        margin-top: 0.3rem;
        font-size: 0.76rem;
        color: #c83535;
      }
      @media (prefers-reduced-motion: reduce) {
        .tb-admin-progress {
          transition: none;
          transform: translate3d(-50%, 0, 0);
        }
        .tb-admin-progress-fill {
          transition: none;
        }
      }
    `;
    document.head.appendChild(style);
  }

  if (adminCrudProgressState.root) return adminCrudProgressState;

  const root = document.createElement("section");
  root.className = "tb-admin-progress";
  root.setAttribute("aria-live", "polite");
  root.innerHTML = `
    <div class="tb-admin-progress-card">
      <div class="tb-admin-progress-head">
        <div class="tb-admin-progress-title">Saving changes</div>
        <div class="tb-admin-progress-value">0%</div>
      </div>
      <div class="tb-admin-progress-track">
        <div class="tb-admin-progress-fill"></div>
      </div>
      <p class="tb-admin-progress-status">Preparing request...</p>
    </div>
  `;
  document.body.appendChild(root);

  adminCrudProgressState.root = root;
  adminCrudProgressState.fill = root.querySelector(".tb-admin-progress-fill");
  adminCrudProgressState.value = root.querySelector(".tb-admin-progress-value");
  adminCrudProgressState.title = root.querySelector(".tb-admin-progress-title");
  adminCrudProgressState.status = root.querySelector(
    ".tb-admin-progress-status",
  );
  adminCrudProgressState.progress = 0;
  return adminCrudProgressState;
}

function setAdminCrudProgress(nextValue, statusText = "") {
  const ui = ensureAdminCrudProgressUi();
  const safe = Math.max(0, Math.min(100, Math.round(Number(nextValue) || 0)));
  ui.progress = safe;
  if (ui.fill) ui.fill.style.width = `${safe}%`;
  if (ui.value) ui.value.textContent = `${safe}%`;
  if (statusText && ui.status) ui.status.textContent = statusText;
}

function startAdminCrudProgress(
  titleText,
  statusText = "Preparing request...",
) {
  const ui = ensureAdminCrudProgressUi();
  if (ui.timer) {
    clearInterval(ui.timer);
    ui.timer = null;
  }
  ui.root.classList.remove("is-success", "is-error");
  ui.root.classList.add("is-visible");
  if (ui.title) ui.title.textContent = titleText || "Saving changes";
  if (ui.status) ui.status.textContent = statusText;
  setAdminCrudProgress(0, statusText);

  ui.timer = setInterval(() => {
    if (ui.progress >= 90) return;
    const step = ui.progress < 45 ? 7 : ui.progress < 70 ? 4 : 2;
    setAdminCrudProgress(ui.progress + step, "Syncing changes...");
  }, 140);

  return {
    complete(doneText = "Done") {
      if (ui.timer) {
        clearInterval(ui.timer);
        ui.timer = null;
      }
      ui.root.classList.remove("is-error");
      ui.root.classList.add("is-success");
      setAdminCrudProgress(100, doneText);
      setTimeout(() => {
        ui.root.classList.remove("is-visible", "is-success");
        setAdminCrudProgress(0, "Preparing request...");
      }, 900);
    },
    fail(errorText = "Request failed") {
      if (ui.timer) {
        clearInterval(ui.timer);
        ui.timer = null;
      }
      ui.root.classList.remove("is-success");
      ui.root.classList.add("is-error", "is-visible");
      setAdminCrudProgress(Math.max(ui.progress, 25), errorText);
    },
  };
}

function clearFieldError(field) {
  if (!field) return;
  field.classList.remove("tb-field-invalid");
  const messageEl = field.parentElement?.querySelector(
    `[data-field-error-for="${field.id}"]`,
  );
  if (messageEl) {
    messageEl.remove();
  }
}

function setFieldError(field, message) {
  if (!field || !field.id) return;
  clearFieldError(field);
  field.classList.add("tb-field-invalid");
  const messageEl = document.createElement("p");
  messageEl.className = "tb-field-error";
  messageEl.setAttribute("data-field-error-for", field.id);
  messageEl.textContent = toSafeString(message);
  field.parentElement?.appendChild(messageEl);
}

function clearFormFieldErrors(form) {
  if (!form) return;
  form.querySelectorAll(".tb-field-invalid").forEach((field) => {
    field.classList.remove("tb-field-invalid");
  });
  form.querySelectorAll(".tb-field-error").forEach((msg) => msg.remove());
}

async function runAdminAction({
  actionKey,
  controls = [],
  progressTitle = "Saving changes",
  progressText = "Preparing request...",
  task,
}) {
  if (typeof task !== "function") {
    throw new Error("runAdminAction requires a task function");
  }

  if (!beginAdminAction(actionKey, controls)) {
    showNotification("Please wait for the current action to finish.", "info");
    return { ok: false, skipped: true, error: null, value: null };
  }

  const progress = startAdminCrudProgress(progressTitle, progressText);
  // Guided tour practice mode (admin-tour.js): the form's own checks have
  // passed and the write guard refused the save. Not an error: the caller
  // shows nothing (skipped) and the tour says "Practice: nothing was saved".
  let core = null;
  try {
    core = getAdminAuthCore();
  } catch {}
  const blocksBefore = core?.practiceBlockCount ? core.practiceBlockCount() : 0;
  const practiceStopped = () =>
    Boolean(core?.isPracticeMode?.()) && core.practiceBlockCount() > blocksBefore;
  const practiceResult = () => {
    progress.complete(core?.PRACTICE_MESSAGE || "Practice: nothing was saved");
    return { ok: false, skipped: true, practice: true, error: null, value: null, progress };
  };
  try {
    const value = await task(progress);
    if (practiceStopped()) return practiceResult();
    return { ok: true, skipped: false, error: null, value, progress };
  } catch (error) {
    if (error?.practice || practiceStopped()) return practiceResult();
    progress.fail(error?.message || "Request failed");
    return { ok: false, skipped: false, error, value: null, progress };
  } finally {
    endAdminAction(actionKey, controls);
  }
}

if (typeof window !== "undefined") {
  window.runAdminAction = runAdminAction;
}

function requestAdminDynamicCacheClear() {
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

function requestServiceWorkerMessage(type) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(false);
  }

  const send = async (worker) => {
    if (!worker) return false;
    try {
      worker.postMessage({ type });
      return true;
    } catch {
      return false;
    }
  };

  if (navigator.serviceWorker.controller) {
    return send(navigator.serviceWorker.controller);
  }

  return navigator.serviceWorker
    .getRegistration()
    .then((registration) =>
      send(
        registration?.active ||
          registration?.waiting ||
          registration?.installing,
      ),
    )
    .catch(() => false);
}

async function clearThemeCachesSafely() {
  try {
    recordAdminLog("cache", "Clearing theme cache");
    await requestServiceWorkerMessage("CLEAR_THEME_CACHE");
    if (typeof caches !== "undefined") {
      const cacheNames = await caches.keys();
      for (const cacheName of cacheNames) {
        const cache = await caches.open(cacheName);
        const entries = await cache.keys();
        for (const request of entries) {
          const url = request.url || "";
          if (
            /\/styles\/style\.css/i.test(url) ||
            /\/styles\/theme-[a-z0-9-]+\.css/i.test(url)
          ) {
            await cache.delete(request);
          }
        }
      }
    }
    adminDiagnosticsState.lastCachePurgeAt = Date.now();
    return true;
  } catch (error) {
    recordAdminError("cache", "Failed to clear theme caches", {
      message: error?.message || "",
    });
    return false;
  }
}

async function clearAppCachesSafely() {
  try {
    recordAdminLog("cache", "Clearing application caches");
    await requestServiceWorkerMessage("CLEAR_DYNAMIC_CACHES");
    if (typeof caches !== "undefined") {
      const names = await caches.keys();
      for (const name of names) {
        if (name.startsWith("toke-bakes")) {
          await caches.delete(name);
        }
      }
    }
    markPublicContentCacheDirty();
    clearDataCache();
    adminDiagnosticsState.lastCachePurgeAt = Date.now();
    return true;
  } catch (error) {
    recordAdminError("cache", "Failed to clear app caches", {
      message: error?.message || "",
    });
    return false;
  }
}

async function fetchServerUpdateSignal() {
  try {
    const result = await secureRequest(
      "/rest/v1/rpc/get_update_signal",
      "POST",
      {},
      {
        authRequired: true,
        retries: 2,
        timeout: 9000,
        suppressNotifications: true,
      },
    );
    const parsed = parseUpdateSignalPayload(result);
    if (parsed && Number.isFinite(parsed.contentVersion)) {
      setStoredContentVersion(parsed.contentVersion);
      setStoredLastChangeType(parsed.lastChangeType);
      return parsed;
    }
  } catch {}

  try {
    const legacyResult = await secureRequest(
      "/rest/v1/rpc/get_content_version",
      "POST",
      {},
      {
        authRequired: true,
        retries: 2,
        timeout: 9000,
        suppressNotifications: true,
      },
    );
    const parsedVersion = parseContentVersion(legacyResult);
    if (Number.isFinite(parsedVersion) && parsedVersion >= 0) {
      setStoredContentVersion(parsedVersion);
      return {
        contentVersion: parsedVersion,
        lastChangeType: getStoredLastChangeType(),
        updatedAtTs: 0,
      };
    }
  } catch {}

  return {
    contentVersion: getStoredContentVersion(),
    lastChangeType: getStoredLastChangeType(),
    updatedAtTs: 0,
  };
}

async function bumpServerUpdateSignal(changeType = "all") {
  const normalizedType = normalizeChangeType(changeType);
  try {
    const result = await secureRequest(
      "/rest/v1/rpc/bump_update_signal",
      "POST",
      { p_change_type: normalizedType },
      {
        authRequired: true,
        retries: 2,
        timeout: 10000,
        suppressNotifications: true,
      },
    );
    const parsed = parseContentVersion(result);
    if (Number.isFinite(parsed) && parsed >= 0) {
      setStoredContentVersion(parsed);
      setStoredLastChangeType(normalizedType);
      return parsed;
    }
  } catch {}

  try {
    const legacyBump = await secureRequest(
      "/rest/v1/rpc/bump_content_version",
      "POST",
      {},
      {
        authRequired: true,
        retries: 1,
        timeout: 9000,
        suppressNotifications: true,
      },
    );
    const parsedLegacy = parseContentVersion(legacyBump);
    if (Number.isFinite(parsedLegacy) && parsedLegacy >= 0) {
      setStoredContentVersion(parsedLegacy);
      setStoredLastChangeType(normalizedType);
      return parsedLegacy;
    }
  } catch {}

  const current = getStoredContentVersion();
  const fallback = current + 1;

  try {
    await secureRequest(
      "/rest/v1/site_metadata?on_conflict=key",
      "POST",
      {
        key: "content_version",
        value: String(fallback),
        version: fallback,
        last_change_type: normalizedType,
        updated_at: new Date().toISOString(),
      },
      {
        authRequired: true,
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        suppressNotifications: true,
      },
    );
  } catch {}

  setStoredContentVersion(fallback);
  setStoredLastChangeType(normalizedType);
  return fallback;
}

// strict (R-1): throw when the server signal could not be bumped, instead
// of inventing a local version. The global refresh button uses it: before,
// a failed bump still reported "Global refresh sent" while no storefront
// would ever see a new version.
async function ensureContentVersionAfterWrite(
  previousVersion = null,
  changeType = "all",
  forceIncrement = false,
  strict = false,
) {
  const before =
    Number.isFinite(previousVersion) && previousVersion >= 0
      ? previousVersion
      : (await fetchServerUpdateSignal()).contentVersion;

  const currentSignal = await fetchServerUpdateSignal();
  const current = currentSignal.contentVersion;
  if (!forceIncrement && Number.isFinite(current) && current > before) {
    return current;
  }

  const bumped = await bumpServerUpdateSignal(changeType);
  if (strict) {
    // bumpServerUpdateSignal falls back to a made-up local version when the
    // RPCs fail, so confirm on the server itself (no local fallback here).
    let confirmed = NaN;
    try {
      const result = await secureRequest(
        "/rest/v1/rpc/get_update_signal",
        "POST",
        {},
        { authRequired: true, retries: 1, timeout: 9000, suppressNotifications: true },
      );
      confirmed = Number(parseUpdateSignalPayload(result)?.contentVersion);
    } catch {}
    if (
      !Number.isFinite(confirmed) ||
      (Number.isFinite(before) && confirmed <= before)
    ) {
      if (Number.isFinite(before)) setStoredContentVersion(before);
      throw new Error(
        "Couldn't publish the update signal, so shops were not told to refresh. Try again.",
      );
    }
    setStoredContentVersion(confirmed);
    return confirmed;
  }
  if (Number.isFinite(bumped) && bumped >= 0) {
    return bumped;
  }

  const fallback = Math.max(before || 0, getStoredContentVersion() || 0) + 1;
  setStoredContentVersion(fallback);
  setStoredLastChangeType(changeType);
  return fallback;
}

// R-1: does menu_items have image_thumb yet (supabase-menu-image-thumb.sql)?
// null until products are loaded; read from the loaded rows (select=*).
let adminMenuThumbColumn = null;

function cacheItemsForType(itemType, items) {
  const map = itemStateCache[itemType];
  if (!map) return;
  map.clear();

  if (!Array.isArray(items)) return;
  if (itemType === "menu" && items.length && items[0] && typeof items[0] === "object") {
    adminMenuThumbColumn = Object.prototype.hasOwnProperty.call(items[0], "image_thumb");
  }
  items.forEach((item) => {
    if (item && item.id !== undefined && item.id !== null) {
      map.set(String(item.id), item);
    }
  });
  if (itemType === "menu") syncMenuThumbsPanel();
}

function getCachedItemForType(itemType, id) {
  const map = itemStateCache[itemType];
  if (!map) return null;
  return map.get(String(id)) || null;
}

function removeCachedItemForType(itemType, id) {
  const map = itemStateCache[itemType];
  if (!map) return;
  map.delete(String(id));
  if (itemType === "menu") syncMenuThumbsPanel();
}

function clearAllItemStateCache() {
  Object.values(itemStateCache).forEach((map) => map.clear());
}

function resetLoadedTabs() {
  loadedAdminTabs.clear();
}

function getEndpointForType(itemType) {
  const endpoints = {
    featured: API_ENDPOINTS.FEATURED,
    menu: API_ENDPOINTS.MENU,
    carousel: API_ENDPOINTS.CAROUSEL,
  };
  return endpoints[itemType] || null;
}

function getBucketForType(itemType) {
  const buckets = {
    featured: STORAGE_BUCKETS.featured,
    menu: STORAGE_BUCKETS.menu,
    carousel: STORAGE_BUCKETS.carousel,
  };
  return buckets[itemType] || null;
}

function invalidateEndpointCache(endpoint) {
  if (!endpoint) return;
  dataCache.forEach((_value, key) => {
    if (key.startsWith(endpoint)) {
      dataCache.delete(key);
    }
  });
}

function buildItemDetailsFromRecord(itemType, item) {
  if (!item) return null;
  return {
    id: item.id,
    title: item.title || item.alt || "Item",
    description: item.description || item.subtitle || "",
    price: item.price || null,
    created: item.created_at || null,
    type: itemType,
    image: resolveRecordImage(item) || null,
  };
}

async function getEditableItem(itemType, id) {
  const cached = getCachedItemForType(itemType, id);
  if (cached) return cached;

  const endpoint = getEndpointForType(itemType);
  if (!endpoint) return null;
  return loadDataFromSupabase(endpoint, id);
}

async function loadAdminTabData(tabId, force = false) {
  if (!force && loadedAdminTabs.has(tabId)) return;

  if (tabId === "menu") {
    await renderMenuItems();
    loadedAdminTabs.add(tabId);
    return;
  }

  // Orders (scripts/admin-orders.js). Reloaded on every visit.
  if (tabId === "orders") {
    await window.TBAdminOrders?.loadTab(force);
    return;
  }

  // Reviews (scripts/admin-reviews.js). Reloaded on every visit.
  if (tabId === "reviews") {
    await window.TBAdminReviews?.loadTab(force);
    return;
  }

  if (tabId === "carousel") {
    await renderCarouselItems();
    loadedAdminTabs.add(tabId);
    return;
  }

  if (tabId === "stats") {
    await loadStatsPanel(force);
    return;
  }

  if (tabId === "settings") {
    await updateItemCounts();
    return;
  }

  if (tabId === "home") {
    if (await loadHomeSectionsPanel()) loadedAdminTabs.add(tabId);
    return;
  }

  if (tabId === "categories") {
    if (await loadCategoriesPanel(force)) loadedAdminTabs.add(tabId);
    return;
  }

  if (tabId === "navmenu") {
    if (await loadNavMenuPanel()) loadedAdminTabs.add(tabId);
    return;
  }

  // Saved option sets (scripts/admin-options.js). Reloaded on every visit:
  // the "used by" counts follow product edits.
  if (tabId === "options") {
    await window.TBAdminOptions?.loadTab(force);
    return;
  }

  if (tabId === "content") {
    // Only mark it loaded on success, so a failed load retries on the next
    // tab click; a loaded form is not re-filled over unsaved edits.
    if (await loadSiteSettingsPanel()) loadedAdminTabs.add(tabId);
    // Customer messages box (scripts/admin-orders.js), its own form.
    Promise.resolve(window.TBAdminOrders?.loadMessages()).catch(() => {});
  }
}

// ---------------------------------------------------------------------
// Content tab (Phase 8c): public.site_settings, a single row (id = 1).
// flash_bar_ends_at hides the flash bar ONLY. It never expires a discount;
// a discount stays until the owner clears that product's original_price.
// ---------------------------------------------------------------------
// The endpoint lives in config.js (8c-2). The fallback covers an old precached
// config.js until the new service worker activates.
const SITE_SETTINGS_ENDPOINT =
  window.API_ENDPOINTS?.SITE_SETTINGS || "/rest/v1/site_settings";
const SITE_SETTINGS_FLASH_TEXT_MAX = 160;
// Same rule as the site_settings_flash_link_format CHECK: https://…, a site
// path (/order.html) or a bare page (index.html?view=specials).
const SITE_SETTINGS_LINK_PATTERN =
  /^(https:\/\/[^\/\s][^\s]*|\/[^\/\s][^\s]*|[A-Za-z0-9_-]+\.html([?#][^\s]*)?)$/;
const SITE_SETTINGS_MISSING_MESSAGE =
  "Site content isn't set up yet. Run supabase/applied/supabase-phase8c-site-settings.sql in Supabase, then reload this page.";

function setSiteSettingsStatus(message) {
  const status = document.getElementById("site-settings-status");
  if (status) status.textContent = message || "";
}

// The announcement's end is a DATE: it shows through the end of that day in
// Lagos (UTC+1 all year, no DST). The storefront reads any stored instant
// the same way (script.js flashBarEndOfLagosDay), so older rows saved with
// the time of saving still end at midnight Lagos.
const ADMIN_LAGOS_OFFSET_MS = 60 * 60 * 1000;

function isoToLagosDateInput(isoValue) {
  if (!isoValue) return "";
  const ms = new Date(isoValue).getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + ADMIN_LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

function todayInLagos() {
  return new Date(Date.now() + ADMIN_LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

// The guided tour (admin-tour.js) won't start over unsaved edits: after a
// load or a save, these areas tell it what "saved" looks like.
function markAdminAreaClean(area) {
  try {
    window.TBAdminTour?.markClean(area);
  } catch {}
}

function updateSiteFlashTextCount() {
  const input = document.getElementById("site-flash-text");
  const count = document.getElementById("site-flash-text-count");
  if (!input || !count) return;
  count.textContent = `${input.value.length} / ${SITE_SETTINGS_FLASH_TEXT_MAX}`;
}

// ---- Pre-footer box (supabase/supabase-prefooter-socials.sql) ----
// site_settings.prefooter (jsonb) + instagram_url / tiktok_url. Same shape,
// caps and defaults as script.js PREFOOTER_DEFAULTS / normalizePrefooter
// (keep them in step). Until the SQL runs the row has none of these keys:
// the box is disabled and the save leaves them out, so the announcement
// bar still saves.
const ADMIN_PREFOOTER_DEFAULTS = Object.freeze({
  steps: [
    ["Pick your treats", "Choose a flavour and size, then add it to your cart."],
    [
      "Send it on WhatsApp",
      "Your order arrives ready-written. We reply to confirm the date and total.",
    ],
    [
      "Pay, then enjoy",
      "We'll confirm your order and share how to pay. Pick it up or have it delivered.",
    ],
  ],
  baked: "Baked fresh for every order",
  panelTitle: "Questions before you order?",
  panelText: "Custom cakes, dates or allergies: just ask us.",
  waLabel: "Chat on WhatsApp",
  igLabel: "See our cakes on Instagram",
});
const ADMIN_PREFOOTER_STEP_TITLE_MAX = 40;
const ADMIN_PREFOOTER_STEP_TEXT_MAX = 140;
const ADMIN_PREFOOTER_TRUST_MAX = 60;
const ADMIN_PREFOOTER_PANEL_TITLE_MAX = 60;
const ADMIN_PREFOOTER_PANEL_TEXT_MAX = 120;
const ADMIN_PREFOOTER_LABEL_MAX = 30;
const ADMIN_SOCIAL_URL_MAX = 300;
// Same rules as the site_settings CHECKs and script.js SOCIAL_URL_PATTERNS.
const ADMIN_SOCIAL_URL_PATTERNS = {
  instagram: /^https:\/\/(www\.)?instagram\.com\/\S*$/,
  tiktok: /^https:\/\/(www\.)?tiktok\.com\/\S*$/,
};
const PREFOOTER_MISSING_MESSAGE =
  "The pre-footer isn't set up yet. Run supabase/supabase-prefooter-socials.sql in Supabase, then reload this page.";
// Whether the loaded row has the pre-footer columns (SQL has run).
let siteSettingsHasPrefooter = false;

function rowHasPrefooterColumns(row) {
  return Boolean(
    row &&
      typeof row === "object" &&
      ["prefooter", "instagram_url", "tiktok_url"].every((key) =>
        Object.prototype.hasOwnProperty.call(row, key),
      ),
  );
}

function fillPrefooterFields(row) {
  const setValue = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
  };
  const d = ADMIN_PREFOOTER_DEFAULTS;
  const pf =
    row?.prefooter && typeof row.prefooter === "object" && !Array.isArray(row.prefooter)
      ? row.prefooter
      : {};
  // A key that was never saved shows its default; a saved "" stays empty
  // (for the trust points that means hidden).
  const orDefault = (value, fallback) =>
    value === undefined || value === null ? fallback : toSafeString(value);
  const steps = Array.isArray(pf.steps) ? pf.steps : [];
  setValue("prefooter-enabled", pf.enabled === false ? "false" : "true");
  d.steps.forEach(([title, text], i) => {
    const step = steps[i] && typeof steps[i] === "object" ? steps[i] : {};
    setValue(`prefooter-step-${i + 1}-title`, toSafeString(step.title).trim() || title);
    setValue(`prefooter-step-${i + 1}-text`, toSafeString(step.text).trim() || text);
  });
  setValue("prefooter-baked", orDefault(pf.baked, d.baked));
  const days = Math.round(Number(pf.notice_days));
  setValue(
    "prefooter-notice-days",
    pf.notice_days !== null && pf.notice_days !== undefined && days >= 1 && days <= 60
      ? String(days)
      : "",
  );
  setValue("prefooter-delivery-area", toSafeString(pf.delivery_area));
  setValue("prefooter-panel-title", toSafeString(pf.panel_title).trim() || d.panelTitle);
  setValue("prefooter-panel-text", toSafeString(pf.panel_text).trim() || d.panelText);
  setValue("prefooter-wa-label", toSafeString(pf.wa_label).trim() || d.waLabel);
  setValue("prefooter-ig-label", toSafeString(pf.ig_label).trim() || d.igLabel);
  setValue("site-instagram-url", toSafeString(row?.instagram_url));
  setValue("site-tiktok-url", toSafeString(row?.tiktok_url));

  siteSettingsHasPrefooter = rowHasPrefooterColumns(row);
  const fields = document.getElementById("prefooter-fields");
  if (fields) fields.disabled = !siteSettingsHasPrefooter;
  const note = document.getElementById("prefooter-status");
  if (note) {
    note.textContent = siteSettingsHasPrefooter ? "" : PREFOOTER_MISSING_MESSAGE;
    note.hidden = siteSettingsHasPrefooter;
  }
}

// Returns { patch } (the columns to send) or { error }.
function readPrefooterFields() {
  const getValue = (id) =>
    toSafeString(document.getElementById(id)?.value).trim();
  const d = ADMIN_PREFOOTER_DEFAULTS;

  const steps = [];
  for (let i = 1; i <= 3; i += 1) {
    const title = getValue(`prefooter-step-${i}-title`);
    const text = getValue(`prefooter-step-${i}-text`);
    if (!title || !text) {
      return { error: `Pre-footer step ${i} needs a title and a line.` };
    }
    if (title.length > ADMIN_PREFOOTER_STEP_TITLE_MAX) {
      return {
        error: `Pre-footer step ${i} title must be ${ADMIN_PREFOOTER_STEP_TITLE_MAX} characters or fewer.`,
      };
    }
    if (text.length > ADMIN_PREFOOTER_STEP_TEXT_MAX) {
      return {
        error: `Pre-footer step ${i} line must be ${ADMIN_PREFOOTER_STEP_TEXT_MAX} characters or fewer.`,
      };
    }
    steps.push({ title, text });
  }

  const baked = getValue("prefooter-baked");
  const area = getValue("prefooter-delivery-area");
  if (baked.length > ADMIN_PREFOOTER_TRUST_MAX || area.length > ADMIN_PREFOOTER_TRUST_MAX) {
    return {
      error: `Trust points must be ${ADMIN_PREFOOTER_TRUST_MAX} characters or fewer.`,
    };
  }
  const daysRaw = getValue("prefooter-notice-days");
  let noticeDays = null;
  if (daysRaw) {
    if (!/^\d{1,2}$/.test(daysRaw) || Number(daysRaw) < 1 || Number(daysRaw) > 60) {
      return { error: "Days of notice must be a whole number from 1 to 60, or empty." };
    }
    noticeDays = Number(daysRaw);
  }

  const capped = [
    ["prefooter-panel-title", ADMIN_PREFOOTER_PANEL_TITLE_MAX, "The panel heading", d.panelTitle],
    ["prefooter-panel-text", ADMIN_PREFOOTER_PANEL_TEXT_MAX, "The panel line", d.panelText],
    ["prefooter-wa-label", ADMIN_PREFOOTER_LABEL_MAX, "The WhatsApp button", d.waLabel],
    ["prefooter-ig-label", ADMIN_PREFOOTER_LABEL_MAX, "The Instagram button", d.igLabel],
  ];
  const texts = {};
  for (const [id, max, name, fallback] of capped) {
    const value = getValue(id);
    if (value.length > max) {
      return { error: `${name} must be ${max} characters or fewer.` };
    }
    // Empty = the default wording (these can't be hidden).
    texts[id] = value || fallback;
  }

  const socials = {};
  for (const [network, id, name, host] of [
    ["instagram", "site-instagram-url", "Instagram", "instagram.com"],
    ["tiktok", "site-tiktok-url", "TikTok", "tiktok.com"],
  ]) {
    const url = getValue(id);
    if (
      url &&
      (url.length > ADMIN_SOCIAL_URL_MAX || !ADMIN_SOCIAL_URL_PATTERNS[network].test(url))
    ) {
      return {
        error: `${name} link must start with https://${host}/ (or https://www.${host}/).`,
      };
    }
    socials[network] = url || null;
  }

  return {
    patch: {
      prefooter: {
        v: 1,
        enabled: getValue("prefooter-enabled") !== "false",
        steps,
        baked,
        notice_days: noticeDays,
        delivery_area: area,
        panel_title: texts["prefooter-panel-title"],
        panel_text: texts["prefooter-panel-text"],
        wa_label: texts["prefooter-wa-label"],
        ig_label: texts["prefooter-ig-label"],
      },
      instagram_url: socials.instagram,
      tiktok_url: socials.tiktok,
    },
  };
}

function fillSiteSettingsForm(row) {
  const setValue = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
  };
  setValue("site-flash-enabled", row?.flash_bar_enabled ? "true" : "false");
  setValue("site-flash-text", toSafeString(row?.flash_bar_text));
  setValue("site-flash-link", toSafeString(row?.flash_bar_link));
  setValue("site-flash-ends-at", isoToLagosDateInput(row?.flash_bar_ends_at));
  updateSiteFlashTextCount();
  fillPrefooterFields(row);
}

async function loadSiteSettingsPanel() {
  setSiteSettingsStatus("Loading site content...");
  let rows = null;
  try {
    rows = await secureRequest(
      `${SITE_SETTINGS_ENDPOINT}?id=eq.1&select=*`,
      "GET",
      null,
      {
        authRequired: true,
        suppressNotifications: true,
        timeout: 15000,
        retries: 2,
      },
    );
  } catch (error) {
    debugWarn("Site settings load failed:", error?.message || error);
    setSiteSettingsStatus(
      `Couldn't load site content. ${SITE_SETTINGS_MISSING_MESSAGE}`,
    );
    return false;
  }

  const row = Array.isArray(rows) ? rows[0] || null : null;
  if (!row) {
    setSiteSettingsStatus(SITE_SETTINGS_MISSING_MESSAGE);
    return false;
  }

  fillSiteSettingsForm(row);
  setSiteSettingsStatus("");
  markAdminAreaClean("content");
  return true;
}

// Returns { payload } or { error } (a message for the owner).
function readSiteSettingsForm() {
  const getValue = (id) =>
    toSafeString(document.getElementById(id)?.value).trim();

  const flashEnabled = getValue("site-flash-enabled") === "true";
  const flashText = getValue("site-flash-text");
  const flashLink = getValue("site-flash-link");
  const endsAtRaw = getValue("site-flash-ends-at");

  if (flashText.length > SITE_SETTINGS_FLASH_TEXT_MAX) {
    return {
      error: `Announcement bar text must be ${SITE_SETTINGS_FLASH_TEXT_MAX} characters or fewer.`,
    };
  }
  if (flashEnabled && !flashText) {
    return { error: "Add the announcement bar's text before showing it." };
  }
  if (
    flashLink &&
    (flashLink.length > 500 || !SITE_SETTINGS_LINK_PATTERN.test(flashLink))
  ) {
    return {
      error:
        "The link must be a page on this site (e.g. index.html?view=specials) or start with https://",
    };
  }

  let endsAtIso = null;
  if (endsAtRaw) {
    const endsAt = /^\d{4}-\d{2}-\d{2}$/.test(endsAtRaw)
      ? new Date(`${endsAtRaw}T23:59:59.999+01:00`)
      : new Date(NaN);
    if (Number.isNaN(endsAt.getTime())) {
      return { error: "The end date isn't a valid date." };
    }
    if (flashEnabled && endsAtRaw < todayInLagos()) {
      return {
        error:
          "That date has already passed, so the bar would stay hidden. Clear it or pick today or a later date.",
      };
    }
    endsAtIso = endsAt.toISOString();
  }

  // Pre-footer + social links: only once their columns exist, so this
  // save still works before supabase-prefooter-socials.sql has run.
  let prefooterPatch = {};
  if (siteSettingsHasPrefooter) {
    const prefooter = readPrefooterFields();
    if (prefooter.error) return { error: prefooter.error };
    prefooterPatch = prefooter.patch;
  }

  return {
    payload: {
      ...prefooterPatch,
      flash_bar_enabled: flashEnabled,
      flash_bar_text: flashText || null,
      flash_bar_link: flashLink || null,
      flash_bar_ends_at: endsAtIso,
      // The Fact row section left the form (admin round). Its fact_* columns
      // are not sent, so the stored values stay as they are.
    },
  };
}

async function saveSiteSettings(event) {
  if (event) event.preventDefault();
  const { payload, error } = readSiteSettingsForm();
  if (error) {
    showNotification(error, "error");
    return;
  }

  const submitBtn = document.getElementById("site-settings-save");
  const actionResult = await runAdminAction({
    actionKey: "site-settings-save",
    controls: submitBtn ? [submitBtn] : [],
    progressTitle: "Saving site content",
    progressText: "Saving...",
    task: async (progress) => {
      const baselineVersion = (await fetchServerUpdateSignal()).contentVersion;
      const result = await secureRequest(
        `${SITE_SETTINGS_ENDPOINT}?id=eq.1`,
        "PATCH",
        payload,
        { authRequired: true, retries: 2, timeout: 15000 },
      );
      const saved = Array.isArray(result)
        ? result[0] || null
        : result && typeof result === "object"
          ? result
          : null;
      if (!saved) {
        throw new Error(SITE_SETTINGS_MISSING_MESSAGE);
      }

      // The table's trigger already bumps the version with 'all'; this
      // only bumps again if that didn't happen.
      const contentVersion = await ensureContentVersionAfterWrite(
        baselineVersion,
        "all",
      );
      markPublicContentCacheDirty();
      fillSiteSettingsForm(saved);
      setSiteSettingsStatus("");
      markAdminAreaClean("content");
      loadedAdminTabs.add("content");
      progress.complete("Site content saved");
      showNotification("Site content saved.", "success");
      dataSync.notifyDataChanged("update", "all", { contentVersion });
      return saved;
    },
  });

  if (!actionResult.ok && !actionResult.skipped) {
    console.error("Error saving site content:", actionResult.error);
    showNotification(
      actionResult.error?.message || "Failed to save site content",
      "error",
    );
  }
}

// ---------------------------------------------------------------------
// Home page tab (R-1): site_settings.home_sections (jsonb). Layout only:
// order, show/hide, heading and item count per home row. Which products a
// row shows stays automatic, so no surface holds a product list.
// Same shape and rules as script.js normalizeHomeSections / renderHome.
// ---------------------------------------------------------------------
const HOME_SECTIONS_LIMIT_MIN = 4;
const HOME_SECTIONS_LIMIT_MAX = 12;
const HOME_SECTIONS_LIMIT_DEFAULT = 8;
const HOME_SECTIONS_MISSING_MESSAGE =
  "The home page layout isn't set up yet. Run supabase/supabase-home-sections.sql in Supabase, then reload this page.";
// Rows currently in the editor: { key, defaultTitle, visible, title, limit }.
let homeSectionsRows = [];
// Customer reviews (reviews-wall.js): heading + on/off only. It always sits
// just above "How ordering works", so it stays last and can't be moved.
const HOME_REVIEWS_SECTION = { key: "reviews", defaultTitle: "Sweet words from sweet people" };

function setHomeSectionsStatus(message) {
  const status = document.getElementById("home-sections-status");
  if (status) status.textContent = message || "";
}

// Same folding as the storefront's category keys (script.js fold()).
function foldHomeCategoryKey(value) {
  let text = toSafeString(value).toLowerCase();
  try {
    text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch {}
  return text.replace(/\s+/g, " ").trim();
}

// Same as script.js formatCategoryLabel: "birthday-cakes" -> "Birthday Cakes".
function formatHomeCategoryLabel(raw) {
  return toSafeString(raw)
    .trim()
    .replace(/[-_]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

// The storefront's default order: "Most loved", categories biggest first
// (available products; ties alphabetical), then Deals. With the categories
// table (supabase-categories.sql): every category in its order, keyed by
// id ("category:<uuid>"), so a rename or a new link name keeps the row.
function buildDefaultHomeSections(menuItems, categoryState = null) {
  if (categoryState && categoryState.loaded && !categoryState.missing) {
    return [
      { key: "most-loved", defaultTitle: "Most loved" },
      ...categoryState.rows.map((c) => ({ key: `category:${c.id}`, defaultTitle: c.name })),
      { key: "deals", defaultTitle: "Deals" },
      HOME_REVIEWS_SECTION,
    ];
  }
  const byKey = new Map();
  toArray(menuItems).forEach((item) => {
    if (!item || item.is_available === false) return;
    const key = foldHomeCategoryKey(item.category);
    if (!key) return;
    const existing = byKey.get(key);
    if (existing) existing.count += 1;
    else byKey.set(key, { key, label: formatHomeCategoryLabel(item.category), count: 1 });
  });
  const categories = Array.from(byKey.values()).sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
  return [
    { key: "most-loved", defaultTitle: "Most loved" },
    ...categories.map((c) => ({ key: `category:${c.key}`, defaultTitle: c.label })),
    { key: "deals", defaultTitle: "Deals" },
    HOME_REVIEWS_SECTION,
  ];
}

// Saved order first (keys the shop still has), then new sections at the end.
// aliases: old saved key -> current key ("category:cakes" -> "category:<id>"),
// for a layout saved before the categories table.
function mergeHomeSections(defaults, saved, aliases = null) {
  const byKey = new Map(defaults.map((d) => [d.key, d]));
  const rows = [];
  const placed = new Set();
  const savedList = Array.isArray(saved?.sections) ? saved.sections : [];
  savedList.forEach((section) => {
    let key = toSafeString(section?.key);
    if (!byKey.has(key) && aliases && aliases.has(key)) key = aliases.get(key);
    const def = byKey.get(key);
    if (!def || placed.has(key)) return;
    placed.add(key);
    const limit = Math.round(Number(section.limit));
    rows.push({
      key,
      defaultTitle: def.defaultTitle,
      visible: section.visible !== false,
      title: toSafeString(section.title).trim().slice(0, 60),
      limit: Number.isFinite(limit)
        ? Math.min(HOME_SECTIONS_LIMIT_MAX, Math.max(HOME_SECTIONS_LIMIT_MIN, limit))
        : HOME_SECTIONS_LIMIT_DEFAULT,
    });
  });
  defaults.forEach((def) => {
    if (placed.has(def.key)) return;
    rows.push({
      key: def.key,
      defaultTitle: def.defaultTitle,
      visible: true,
      title: "",
      limit: HOME_SECTIONS_LIMIT_DEFAULT,
    });
  });
  return rows;
}

function readHomeSectionsEditor() {
  const list = document.getElementById("home-sections-list");
  if (!list) return;
  Array.from(list.children).forEach((li, index) => {
    const row = homeSectionsRows[index];
    if (!row || li.dataset.key !== row.key) return;
    row.visible = Boolean(li.querySelector("[data-home-visible]")?.checked);
    row.title = toSafeString(li.querySelector("[data-home-title]")?.value)
      .trim()
      .slice(0, 60);
    const limit = Math.round(Number(li.querySelector("[data-home-limit]")?.value));
    row.limit = Number.isFinite(limit)
      ? Math.min(HOME_SECTIONS_LIMIT_MAX, Math.max(HOME_SECTIONS_LIMIT_MIN, limit))
      : HOME_SECTIONS_LIMIT_DEFAULT;
  });
}

function renderHomeSectionsEditor(focusKey, focusDirection) {
  const list = document.getElementById("home-sections-list");
  if (!list) return;
  const fragment = document.createDocumentFragment();
  homeSectionsRows.forEach((row, index) => {
    const li = document.createElement("li");
    li.className = "home-section-row";
    li.dataset.key = row.key;
    if (!row.visible) li.classList.add("is-hidden");
    const idBase = `home-section-${index}`;

    const order = document.createElement("span");
    order.className = "home-section-order";
    order.textContent = String(index + 1);
    order.setAttribute("aria-hidden", "true");

    const name = document.createElement("div");
    name.className = "home-section-name";
    const strong = document.createElement("strong");
    strong.textContent = row.defaultTitle;
    const kind = document.createElement("small");
    const isReviews = row.key === "reviews";
    kind.textContent =
      row.key === "most-loved"
        ? "Most popular products"
        : row.key === "deals"
          ? "Products on sale"
          : isReviews
            ? "Customer reviews · always just above \"How ordering works\" · shows only when a review is on the site"
            : "Category";
    name.append(strong, kind);

    const visibleLabel = document.createElement("label");
    visibleLabel.className = "home-section-visible";
    const visible = document.createElement("input");
    visible.type = "checkbox";
    visible.checked = row.visible;
    visible.dataset.homeVisible = "";
    visible.addEventListener("change", () => {
      li.classList.toggle("is-hidden", !visible.checked);
    });
    visibleLabel.append(visible, document.createTextNode(" Show"));

    const titleWrap = document.createElement("div");
    titleWrap.className = "home-section-field";
    const titleLabel = document.createElement("label");
    titleLabel.setAttribute("for", `${idBase}-title`);
    titleLabel.textContent = "Heading";
    const title = document.createElement("input");
    title.type = "text";
    title.id = `${idBase}-title`;
    title.maxLength = 60;
    title.placeholder = row.defaultTitle;
    title.value = row.title;
    title.dataset.homeTitle = "";
    titleWrap.append(titleLabel, title);

    const limitWrap = document.createElement("div");
    limitWrap.className = "home-section-field home-section-field--limit";
    const limitLabel = document.createElement("label");
    limitLabel.setAttribute("for", `${idBase}-limit`);
    limitLabel.textContent = "Items";
    const limit = document.createElement("select");
    limit.id = `${idBase}-limit`;
    limit.dataset.homeLimit = "";
    for (let n = HOME_SECTIONS_LIMIT_MIN; n <= HOME_SECTIONS_LIMIT_MAX; n += 1) {
      const option = document.createElement("option");
      option.value = String(n);
      option.textContent = String(n);
      if (n === row.limit) option.selected = true;
      limit.appendChild(option);
    }
    limitWrap.append(limitLabel, limit);
    // Reviews: up to 12 approved reviews, in the Reviews tab's order.
    if (isReviews) limitWrap.hidden = true;

    const moves = document.createElement("div");
    moves.className = "home-section-moves";
    [
      ["up", "fa-arrow-up", -1],
      ["down", "fa-arrow-down", 1],
    ].forEach(([direction, icon, step]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-secondary btn-small home-section-move";
      button.dataset.direction = direction;
      button.setAttribute("aria-label", `Move ${row.defaultTitle} ${direction}`);
      const i = document.createElement("i");
      i.className = `fas ${icon}`;
      i.setAttribute("aria-hidden", "true");
      button.appendChild(i);
      const target = index + step;
      button.disabled =
        isReviews ||
        target < 0 ||
        target >= homeSectionsRows.length ||
        homeSectionsRows[target].key === "reviews";
      button.addEventListener("click", () => {
        readHomeSectionsEditor();
        const [moved] = homeSectionsRows.splice(index, 1);
        homeSectionsRows.splice(target, 0, moved);
        renderHomeSectionsEditor(moved.key, direction);
      });
      moves.appendChild(button);
    });

    li.append(order, name, visibleLabel, titleWrap, limitWrap, moves);
    fragment.appendChild(li);
  });
  list.replaceChildren(fragment);
  if (focusKey) {
    const li = Array.from(list.children).find((n) => n.dataset.key === focusKey);
    const button =
      li?.querySelector(`.home-section-move[data-direction="${focusDirection}"]:not(:disabled)`) ||
      li?.querySelector(".home-section-move:not(:disabled)");
    if (button) button.focus();
  }
}

async function loadHomeSectionsPanel() {
  setHomeSectionsStatus("Loading home page layout...");
  let row = null;
  let menuItems = [];
  try {
    const [settingsRows, items] = await Promise.all([
      secureRequest(`${SITE_SETTINGS_ENDPOINT}?id=eq.1&select=*`, "GET", null, {
        authRequired: true,
        suppressNotifications: true,
        timeout: 15000,
        retries: 2,
      }),
      loadDataFromSupabase(API_ENDPOINTS.MENU),
    ]);
    row = Array.isArray(settingsRows) ? settingsRows[0] || null : null;
    menuItems = Array.isArray(items) ? items : [];
  } catch (error) {
    debugWarn("Home sections load failed:", error?.message || error);
    setHomeSectionsStatus("Couldn't load the home page layout. Try the tab again.");
    return false;
  }
  if (!row) {
    setHomeSectionsStatus(SITE_SETTINGS_MISSING_MESSAGE);
    return false;
  }
  if (!Object.prototype.hasOwnProperty.call(row, "home_sections")) {
    setHomeSectionsStatus(HOME_SECTIONS_MISSING_MESSAGE);
  } else {
    setHomeSectionsStatus("");
  }
  let categoryState = null;
  try {
    categoryState = await loadAdminCategories();
  } catch {}
  homeSectionsRows = mergeHomeSections(
    buildDefaultHomeSections(menuItems, categoryState),
    row.home_sections,
    buildHomeSectionAliases(categoryState),
  );
  homeSectionsRows.sort((a, b) => (a.key === "reviews") - (b.key === "reviews"));
  renderHomeSectionsEditor();
  markAdminAreaClean("home");
  return true;
}

// "category:<folded slug>" -> "category:<id>" (table mode only).
function buildHomeSectionAliases(categoryState) {
  if (!categoryState || !categoryState.loaded || categoryState.missing) return null;
  const aliases = new Map();
  categoryState.rows.forEach((c) => {
    aliases.set(`category:${foldHomeCategoryKey(c.slug)}`, `category:${c.id}`);
  });
  return aliases;
}

async function saveHomeSections(reset = false) {
  readHomeSectionsEditor();
  const payload = {
    home_sections: reset
      ? null
      : {
          v: 1,
          sections: homeSectionsRows.map((row) => ({
            key: row.key,
            visible: row.visible,
            title: row.title,
            limit: row.limit,
          })),
        },
  };
  const saveBtn = document.getElementById("home-sections-save");
  const resetBtn = document.getElementById("home-sections-reset");
  const actionResult = await runAdminAction({
    actionKey: "home-sections-save",
    controls: [saveBtn, resetBtn].filter(Boolean),
    progressTitle: "Saving home page",
    progressText: "Saving...",
    task: async (progress) => {
      const baselineVersion = (await fetchServerUpdateSignal()).contentVersion;
      let result;
      try {
        result = await secureRequest(
          `${SITE_SETTINGS_ENDPOINT}?id=eq.1`,
          "PATCH",
          payload,
          { authRequired: true, retries: 1, timeout: 15000 },
        );
      } catch (error) {
        if (/home_sections|42703|PGRST204/i.test(toSafeString(error?.message))) {
          throw new Error(HOME_SECTIONS_MISSING_MESSAGE);
        }
        throw error;
      }
      const saved = Array.isArray(result) ? result[0] || null : result;
      if (!saved || typeof saved !== "object") {
        throw new Error(SITE_SETTINGS_MISSING_MESSAGE);
      }
      // The table's trigger bumps the version with 'all'; this only bumps
      // again if that didn't happen. Open storefronts redraw their rows.
      const contentVersion = await ensureContentVersionAfterWrite(
        baselineVersion,
        "all",
      );
      markPublicContentCacheDirty();
      homeSectionsRows = mergeHomeSections(
        homeSectionsRows.map(({ key, defaultTitle }) => ({ key, defaultTitle })),
        saved.home_sections,
      );
      renderHomeSectionsEditor();
      markAdminAreaClean("home");
      setHomeSectionsStatus(
        reset ? "Home page is back to the default layout." : "Home page saved.",
      );
      progress.complete("Home page saved");
      showNotification(
        reset ? "Home page reset to default." : "Home page saved.",
        "success",
      );
      dataSync.notifyDataChanged("update", "all", { contentVersion });
      return saved;
    },
  });
  if (!actionResult.ok && !actionResult.skipped) {
    const message = actionResult.error?.message || "Failed to save the home page";
    setHomeSectionsStatus(message);
    showNotification(message, "error");
  }
}

// ---------------------------------------------------------------------
// Categories (records) + header menu: the Categories tab, the Menu tab and
// the Products form's categories. Tables from supabase/supabase-categories.sql.
// Until that has run (state.missing), the Products form keeps the single
// category select and the Home page tab keeps folded category names.
// Every write bumps the content version ('menu', or 'all' when
// site_settings changes), so open storefronts redraw without a reload.
// Database values only go into the page through textContent / value.
// ---------------------------------------------------------------------
const CATEGORIES_ENDPOINT =
  window.API_ENDPOINTS?.CATEGORIES || "/rest/v1/categories";
const PRODUCT_CATEGORIES_ENDPOINT =
  window.API_ENDPOINTS?.PRODUCT_CATEGORIES || "/rest/v1/product_categories";
const CATEGORIES_MISSING_MESSAGE =
  "Categories aren't set up yet. Run supabase/supabase-categories.sql in Supabase, then reload this page.";
const CATEGORY_NAME_MAX = 50;
const CATEGORY_DESCRIPTION_MAX = 300;
// Slugs made or changed here; an untouched backfilled slug ("pastry boxes")
// is kept as it is.
const CATEGORY_NEW_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Menu links stay on this site: /path or page.html[?#...]. No scheme, no //host.
const NAV_MENU_LINK_PATTERN = /^(\/(?!\/)[^\s]*|[A-Za-z0-9_-]+\.html([?#][^\s]*)?)$/;
const NAV_MENU_LABEL_MAX = 40;
const NAV_MENU_HREF_MAX = 300;

const adminCategoryState = {
  loaded: false,
  missing: false,
  rows: [], // { id, name, slug, sortOrder, description, itemIds: [] }, in order
  products: [], // menu_items rows (select=*)
  loadedAt: 0,
  inFlight: null,
  openId: null, // category open in the Categories tab, or null for the list
};

function isMissingTableError(error) {
  return /HTTP 404|PGRST205|PGRST200|42P01/.test(toSafeString(error?.message));
}

function friendlyCategoryError(error) {
  const message = toSafeString(error?.message);
  if (/23505|duplicate key/i.test(message)) {
    return "That link name is already used by another category. Pick a different one.";
  }
  if (isMissingTableError(error) || /main_category_id|42703|PGRST204/.test(message)) {
    return CATEGORIES_MISSING_MESSAGE;
  }
  return message || "Couldn't save the change. Try again.";
}

// "Birthday Cakes & More" -> "birthday-cakes-and-more".
function slugifyCategory(value) {
  let text = toSafeString(value).toLowerCase();
  try {
    text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch {}
  return text
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

function normalizeAdminCategory(row) {
  const id = toSafeString(row?.id).trim();
  if (!isUuidLike(id)) return null;
  return {
    id,
    name: toSafeString(row.name).trim(),
    slug: toSafeString(row.slug).trim(),
    sortOrder: Number(row.sort_order) || 0,
    description: toSafeString(row.description).trim(),
    itemIds: toArray(row.product_categories)
      .map((link) => toSafeString(link?.menu_item_id).trim())
      .filter(Boolean),
  };
}

async function loadAdminCategories(force = false) {
  const state = adminCategoryState;
  if (!force && state.loaded && Date.now() - state.loadedAt < CACHE_TTL) {
    return state;
  }
  if (state.inFlight) return state.inFlight;
  state.inFlight = (async () => {
    const [categoryResult, products] = await Promise.all([
      secureRequest(
        `${CATEGORIES_ENDPOINT}?select=id,name,slug,sort_order,description,product_categories(menu_item_id)&order=sort_order.asc,name.asc`,
        "GET",
        null,
        { authRequired: true, suppressNotifications: true, timeout: 15000, retries: 2 },
      ).then(
        (rows) => ({ rows }),
        (error) => ({ error }),
      ),
      loadDataFromSupabase(API_ENDPOINTS.MENU, null, force),
    ]);
    if (categoryResult.error) {
      if (!isMissingTableError(categoryResult.error)) throw categoryResult.error;
      state.missing = true;
      state.rows = [];
    } else {
      state.missing = false;
      state.rows = toArray(categoryResult.rows)
        .map(normalizeAdminCategory)
        .filter(Boolean);
    }
    state.products = toArray(products).slice().sort(compareRecordsByDisplayOrder);
    state.loaded = true;
    state.loadedAt = Date.now();
    return state;
  })();
  try {
    return await state.inFlight;
  } finally {
    state.inFlight = null;
  }
}

function getAdminCategory(id) {
  return adminCategoryState.rows.find((row) => row.id === id) || null;
}

function getAdminCategoryProduct(id) {
  return adminCategoryState.products.find((item) => toSafeString(item?.id) === id) || null;
}

// The product's categories, in category order.
function adminCategoriesForProduct(productId) {
  return adminCategoryState.rows.filter((row) => row.itemIds.includes(productId));
}

function adminProductTitle(product) {
  return toSafeString(product?.title).trim() || "Untitled product";
}

// ---- Low-level writes (ids are checked before they go into a URL) ----
function uuidList(ids) {
  const clean = toArray(ids).filter(isUuidLike);
  if (clean.length !== toArray(ids).length) throw new Error("Invalid id.");
  return clean;
}

async function linkProductsToCategory(categoryId, productIds) {
  const ids = uuidList(productIds);
  uuidList([categoryId]);
  if (ids.length === 0) return;
  await secureRequest(
    `${PRODUCT_CATEGORIES_ENDPOINT}?on_conflict=menu_item_id,category_id`,
    "POST",
    ids.map((id) => ({ menu_item_id: id, category_id: categoryId })),
    {
      authRequired: true,
      retries: 1,
      timeout: 15000,
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    },
  );
}

async function unlinkProductsFromCategory(categoryId, productIds) {
  const ids = uuidList(productIds);
  uuidList([categoryId]);
  if (ids.length === 0) return;
  await secureRequest(
    `${PRODUCT_CATEGORIES_ENDPOINT}?category_id=eq.${categoryId}&menu_item_id=in.(${ids.join(",")})`,
    "DELETE",
    null,
    { authRequired: true, retries: 1, timeout: 15000 },
  );
}

// Main category + the old text column (kept filled with the main's name).
async function setProductsMainCategory(productIds, category) {
  const ids = uuidList(productIds);
  uuidList([category.id]);
  if (ids.length === 0) return;
  await secureRequest(
    `${API_ENDPOINTS.MENU}?id=in.(${ids.join(",")})`,
    "PATCH",
    { main_category_id: category.id, category: sanitizeInput(category.name) },
    { authRequired: true, retries: 1, timeout: 15000 },
  );
}

// runAdminAction + content version + reload, for every category write.
async function runCategoryWrite({
  actionKey,
  controls = [],
  title,
  success,
  changeType = "menu",
  task,
}) {
  const result = await runAdminAction({
    actionKey,
    controls: controls.filter(Boolean),
    progressTitle: title,
    progressText: "Saving...",
    task: async (progress) => {
      const baselineVersion = (await fetchServerUpdateSignal()).contentVersion;
      const value = await task(progress);
      const contentVersion = await ensureContentVersionAfterWrite(
        baselineVersion,
        changeType,
      );
      invalidateEndpointCache(API_ENDPOINTS.MENU);
      markPublicContentCacheDirty();
      loadedAdminTabs.delete("menu");
      loadedAdminTabs.delete("home");
      loadedAdminTabs.delete("navmenu");
      await loadAdminCategories(true);
      progress.complete(success);
      if (success) showNotification(value?.message || success, "success");
      dataSync.notifyDataChanged("update", changeType, { contentVersion });
      return value;
    },
  });
  if (!result.ok && !result.skipped) {
    const message = friendlyCategoryError(result.error);
    setCategoriesStatus(message);
    showNotification(message, "error");
  }
  return result;
}

// A small modal (native <dialog>): resolves true on confirm. `body` may
// hold extra fields; a required field blocks the confirm until filled.
function openCategoryDialog({ title, message, body = null, confirmLabel = "OK", danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "category-dialog";
    dialog.setAttribute("aria-labelledby", "category-dialog-title");
    const form = document.createElement("form");
    form.method = "dialog";
    const heading = document.createElement("h3");
    heading.id = "category-dialog-title";
    heading.textContent = title;
    form.appendChild(heading);
    toArray(Array.isArray(message) ? message : [message]).forEach((line) => {
      if (!line) return;
      const p = document.createElement("p");
      p.textContent = line;
      form.appendChild(p);
    });
    if (body) form.appendChild(body);
    const actions = document.createElement("div");
    actions.className = "category-dialog-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-secondary";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => dialog.close("cancel"));
    const confirm = document.createElement("button");
    confirm.type = "submit";
    confirm.value = "ok";
    confirm.className = danger ? "btn btn-danger" : "btn btn-admin";
    confirm.textContent = confirmLabel;
    actions.append(cancel, confirm);
    form.appendChild(actions);
    dialog.appendChild(form);
    const opener = document.activeElement;
    dialog.addEventListener("close", () => {
      resolve(dialog.returnValue === "ok");
      dialog.remove();
      if (opener && opener.isConnected) opener.focus();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    (body?.querySelector("select, input, textarea") || cancel).focus();
  });
}

function makeAdminIconButton(icon, label, className = "btn btn-secondary btn-small") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("aria-label", label);
  button.title = label;
  const i = document.createElement("i");
  i.className = `fas ${icon}`;
  i.setAttribute("aria-hidden", "true");
  button.appendChild(i);
  return button;
}

function makeAdminTextButton(text, icon = "", className = "btn btn-secondary btn-small") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  if (icon) {
    const i = document.createElement("i");
    i.className = `fas ${icon}`;
    i.setAttribute("aria-hidden", "true");
    button.append(i, document.createTextNode(" "));
  }
  button.appendChild(document.createTextNode(text));
  return button;
}

function makeCategorySelect(categories, placeholder) {
  const select = document.createElement("select");
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = placeholder;
  select.appendChild(empty);
  categories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    select.appendChild(option);
  });
  return select;
}

// ================== Categories tab ==================
function setCategoriesStatus(message) {
  const status = document.getElementById("categories-status");
  if (status) status.textContent = message || "";
}

async function loadCategoriesPanel(force = false) {
  setCategoriesStatus("Loading categories...");
  try {
    await loadAdminCategories(force);
  } catch (error) {
    debugWarn("Categories load failed:", error?.message || error);
    setCategoriesStatus("Couldn't load the categories. Try the tab again.");
    return false;
  }
  if (adminCategoryState.missing) {
    setCategoriesStatus(CATEGORIES_MISSING_MESSAGE);
    const form = document.getElementById("category-create-form");
    if (form) form.hidden = true;
    return false;
  }
  setCategoriesStatus("");
  renderCategoriesPanel();
  return true;
}

function renderCategoriesPanel() {
  const listView = document.getElementById("categories-list-view");
  const detailView = document.getElementById("category-detail-view");
  if (!listView || !detailView) return;
  const createForm = document.getElementById("category-create-form");
  if (createForm) createForm.hidden = false;
  const open = adminCategoryState.openId ? getAdminCategory(adminCategoryState.openId) : null;
  if (!open) adminCategoryState.openId = null;
  listView.hidden = Boolean(open);
  detailView.hidden = !open;
  if (open) renderCategoryDetail(open);
  else {
    renderCategoryList();
    renderUnassignedProducts();
  }
}

function renderCategoryList(focus) {
  const list = document.getElementById("categories-list");
  if (!list) return;
  if (!focus && list.contains(document.activeElement)) {
    // A sync redraw: keep focus on the same row's move button.
    const active = document.activeElement;
    const row = active.closest("li[data-id]");
    if (row && active.dataset.direction) {
      focus = { id: row.dataset.id, direction: active.dataset.direction };
    }
  }
  const rows = adminCategoryState.rows;
  const fragment = document.createDocumentFragment();
  if (rows.length === 0) {
    const empty = document.createElement("li");
    empty.className = "category-empty";
    empty.textContent = "No categories yet. Add the first one above.";
    fragment.appendChild(empty);
  }
  rows.forEach((category, index) => {
    const li = document.createElement("li");
    li.className = "category-row";
    li.dataset.id = category.id;

    const order = document.createElement("span");
    order.className = "home-section-order";
    order.setAttribute("aria-hidden", "true");
    order.textContent = String(index + 1);

    const name = document.createElement("div");
    name.className = "home-section-name";
    const strong = document.createElement("strong");
    strong.textContent = category.name;
    const small = document.createElement("small");
    const count = category.itemIds.length;
    small.textContent = `${count} ${count === 1 ? "product" : "products"} · ?category=${category.slug}`;
    name.append(strong, small);

    const actions = document.createElement("div");
    actions.className = "category-row-actions";
    const openBtn = makeAdminTextButton("Open", "fa-folder-open");
    openBtn.setAttribute("aria-label", `Open ${category.name}`);
    openBtn.addEventListener("click", () => {
      adminCategoryState.openId = category.id;
      renderCategoriesPanel();
      document.getElementById("category-detail-name")?.focus();
    });
    const up = makeAdminIconButton("fa-arrow-up", `Move ${category.name} up`, "btn btn-secondary btn-small home-section-move");
    up.dataset.direction = "up";
    up.disabled = index === 0;
    up.addEventListener("click", () => moveCategory(index, -1, up));
    const down = makeAdminIconButton("fa-arrow-down", `Move ${category.name} down`, "btn btn-secondary btn-small home-section-move");
    down.dataset.direction = "down";
    down.disabled = index === rows.length - 1;
    down.addEventListener("click", () => moveCategory(index, 1, down));
    const del = makeAdminIconButton("fa-trash", `Delete ${category.name}`, "btn btn-danger btn-small home-section-move");
    del.addEventListener("click", () => deleteCategory(category.id, del));
    actions.append(openBtn, up, down, del);

    li.append(order, name, actions);
    fragment.appendChild(li);
  });
  list.replaceChildren(fragment);
  if (focus) {
    const li = Array.from(list.children).find((node) => node.dataset.id === focus.id);
    const button =
      li?.querySelector(`[data-direction="${focus.direction}"]:not(:disabled)`) ||
      li?.querySelector(".home-section-move:not(:disabled)");
    button?.focus();
  }
}

function renderUnassignedProducts() {
  const section = document.getElementById("categories-unassigned");
  const list = document.getElementById("categories-unassigned-list");
  if (!section || !list) return;
  const linked = new Set();
  adminCategoryState.rows.forEach((row) => row.itemIds.forEach((id) => linked.add(id)));
  const products = adminCategoryState.products.filter(
    (item) => isUuidLike(item?.id) && !linked.has(toSafeString(item.id)),
  );
  section.hidden = products.length === 0;
  const fragment = document.createDocumentFragment();
  products.forEach((product) => {
    const id = toSafeString(product.id);
    const li = document.createElement("li");
    li.className = "category-unassigned-row";
    const name = document.createElement("span");
    name.className = "category-unassigned-name";
    name.textContent = adminProductTitle(product);
    const select = makeCategorySelect(adminCategoryState.rows, "Choose a category");
    select.setAttribute("aria-label", `Category for ${adminProductTitle(product)}`);
    const assign = makeAdminTextButton("Assign", "fa-check");
    assign.disabled = adminCategoryState.rows.length === 0;
    assign.addEventListener("click", async () => {
      const category = getAdminCategory(select.value);
      if (!category) {
        showNotification("Choose a category first.", "error");
        select.focus();
        return;
      }
      const result = await runCategoryWrite({
        actionKey: `category-assign-${id}`,
        controls: [assign, select],
        title: "Assigning category",
        success: `${adminProductTitle(product)} is now in ${category.name}.`,
        task: async () => {
          await linkProductsToCategory(category.id, [id]);
          await setProductsMainCategory([id], category);
        },
      });
      if (result.ok) renderCategoriesPanel();
    });
    li.append(name, select, assign);
    fragment.appendChild(li);
  });
  list.replaceChildren(fragment);
}

async function moveCategory(index, step, button) {
  const rows = adminCategoryState.rows.slice();
  const target = index + step;
  if (target < 0 || target >= rows.length) return;
  const [moved] = rows.splice(index, 1);
  rows.splice(target, 0, moved);
  const payload = rows.map((row, i) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    sort_order: (i + 1) * 10,
  }));
  const result = await runCategoryWrite({
    actionKey: "category-reorder",
    controls: [button],
    title: "Saving the order",
    success: "",
    task: () =>
      secureRequest(`${CATEGORIES_ENDPOINT}?on_conflict=id`, "POST", payload, {
        authRequired: true,
        retries: 1,
        timeout: 15000,
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      }),
  });
  if (result.ok) {
    renderCategoryList({ id: moved.id, direction: step < 0 ? "up" : "down" });
  }
}

function syncCategoryCreateSlug() {
  const name = document.getElementById("category-create-name");
  const slug = document.getElementById("category-create-slug");
  const preview = document.getElementById("category-create-preview");
  if (!name || !slug) return;
  if (slug.dataset.touched !== "true") slug.value = slugifyCategory(name.value);
  if (preview) {
    preview.textContent = slug.value
      ? `Its page: index.html?category=${slug.value}`
      : "";
  }
}

// Returns an error message or "".
function validateCategorySlug(slug, exceptId = null) {
  if (!slug) return "Give the category a link name (letters, numbers and hyphens).";
  if (!CATEGORY_NEW_SLUG_PATTERN.test(slug) || slug.length > 80) {
    return "The link name can only use lowercase letters, numbers and single hyphens (e.g. birthday-cakes).";
  }
  if (adminCategoryState.rows.some((row) => row.slug === slug && row.id !== exceptId)) {
    return "That link name is already used by another category.";
  }
  return "";
}

function validateCategoryName(name, exceptId = null) {
  if (!name) return "Give the category a name.";
  if (name.length > CATEGORY_NAME_MAX) {
    return `Category names can be up to ${CATEGORY_NAME_MAX} characters.`;
  }
  const lower = name.toLowerCase();
  if (adminCategoryState.rows.some((row) => row.name.toLowerCase() === lower && row.id !== exceptId)) {
    return "There's already a category with that name.";
  }
  return "";
}

async function createCategory(event) {
  event?.preventDefault();
  const nameField = document.getElementById("category-create-name");
  const slugField = document.getElementById("category-create-slug");
  const saveBtn = document.getElementById("category-create-save");
  if (!nameField || !slugField) return;
  clearFieldError(nameField);
  clearFieldError(slugField);
  const name = sanitizeInput(toSafeString(nameField.value).replace(/\s+/g, " ").trim());
  const slug = toSafeString(slugField.value).trim();
  const nameError = validateCategoryName(name);
  if (nameError) {
    setFieldError(nameField, nameError);
    showNotification(nameError, "error");
    return;
  }
  const slugError = validateCategorySlug(slug);
  if (slugError) {
    setFieldError(slugField, slugError);
    showNotification(slugError, "error");
    return;
  }
  const maxOrder = adminCategoryState.rows.reduce(
    (max, row) => Math.max(max, row.sortOrder),
    0,
  );
  const result = await runCategoryWrite({
    actionKey: "category-create",
    controls: [saveBtn],
    title: "Adding category",
    success: `${name} added. Add it to the Menu tab to show it in the header.`,
    task: () =>
      secureRequest(
        CATEGORIES_ENDPOINT,
        "POST",
        { name, slug, sort_order: maxOrder + 10 },
        { authRequired: true, retries: 1, timeout: 15000 },
      ),
  });
  if (result.ok) {
    nameField.value = "";
    slugField.value = "";
    delete slugField.dataset.touched;
    syncCategoryCreateSlug();
    renderCategoriesPanel();
  }
}

function renderCategoryDetail(category) {
  const view = document.getElementById("category-detail-view");
  if (!view) return;
  const fragment = document.createDocumentFragment();

  const back = makeAdminTextButton("All categories", "fa-arrow-left");
  back.classList.add("category-back");
  back.addEventListener("click", () => {
    adminCategoryState.openId = null;
    renderCategoriesPanel();
    document
      .querySelector(`#categories-list [data-id="${category.id}"] button`)
      ?.focus();
  });
  fragment.appendChild(back);

  // Name + description.
  const form = document.createElement("form");
  form.className = "category-detail-form";
  form.noValidate = true;
  const heading = document.createElement("h3");
  heading.textContent = category.name;
  form.appendChild(heading);

  const nameWrap = document.createElement("div");
  nameWrap.className = "home-section-field";
  const nameLabel = document.createElement("label");
  nameLabel.setAttribute("for", "category-detail-name");
  nameLabel.textContent = "Name";
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.id = "category-detail-name";
  nameInput.maxLength = CATEGORY_NAME_MAX;
  nameInput.value = category.name;
  nameWrap.append(nameLabel, nameInput);

  const descWrap = document.createElement("div");
  descWrap.className = "home-section-field";
  const descLabel = document.createElement("label");
  descLabel.setAttribute("for", "category-detail-description");
  descLabel.textContent = "Description (optional, shown under the heading on its page)";
  const descInput = document.createElement("textarea");
  descInput.id = "category-detail-description";
  descInput.rows = 2;
  descInput.maxLength = CATEGORY_DESCRIPTION_MAX;
  descInput.value = category.description;
  descWrap.append(descLabel, descInput);

  const saveBtn = makeAdminTextButton("Save name", "fa-save", "btn btn-admin");
  saveBtn.type = "submit";
  const help = document.createElement("small");
  help.className = "form-help";
  help.textContent =
    "Renaming changes the name everywhere (menu, home page, cards). Its link stays the same.";
  form.append(nameWrap, descWrap, help, saveBtn);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    saveCategoryDetails(category.id, nameInput, descInput, saveBtn);
  });
  fragment.appendChild(form);

  // Link (slug).
  const linkBox = document.createElement("div");
  linkBox.className = "category-link-box";
  const linkText = document.createElement("p");
  linkText.className = "category-link-text";
  const linkLabel = document.createElement("strong");
  linkLabel.textContent = "Link: ";
  const linkCode = document.createElement("code");
  linkCode.textContent = `index.html?category=${category.slug}`;
  linkText.append(linkLabel, linkCode);
  const changeLink = makeAdminTextButton("Change link...", "fa-link");
  const slugWrap = document.createElement("div");
  slugWrap.className = "category-slug-edit";
  slugWrap.hidden = true;
  const slugField = document.createElement("div");
  slugField.className = "home-section-field";
  const slugLabel = document.createElement("label");
  slugLabel.setAttribute("for", "category-detail-slug");
  slugLabel.textContent = "New link name";
  const slugInput = document.createElement("input");
  slugInput.type = "text";
  slugInput.id = "category-detail-slug";
  slugInput.maxLength = 80;
  slugInput.value = category.slug;
  slugField.append(slugLabel, slugInput);
  const slugWarn = document.createElement("small");
  slugWarn.className = "form-help category-warning";
  slugWarn.textContent =
    "Old links to this category (shared links, bookmarks, the hero button) stop working if you change it.";
  const slugSave = makeAdminTextButton("Save link", "fa-save");
  slugWrap.append(slugField, slugWarn, slugSave);
  changeLink.addEventListener("click", () => {
    slugWrap.hidden = !slugWrap.hidden;
    if (!slugWrap.hidden) slugInput.focus();
  });
  slugSave.addEventListener("click", () =>
    saveCategorySlug(category.id, slugInput, slugSave),
  );
  linkBox.append(linkText, changeLink, slugWrap);
  fragment.appendChild(linkBox);

  // Products in it.
  const inHeading = document.createElement("h4");
  const members = category.itemIds
    .map((id) => getAdminCategoryProduct(id))
    .filter(Boolean);
  inHeading.textContent = `Products in ${category.name} (${members.length})`;
  fragment.appendChild(inHeading);
  const inList = document.createElement("ul");
  inList.className = "category-product-list";
  if (members.length === 0) {
    const empty = document.createElement("li");
    empty.className = "category-empty";
    empty.textContent = "No products yet. Add some below.";
    inList.appendChild(empty);
  }
  members.forEach((product) => {
    const id = toSafeString(product.id);
    const li = document.createElement("li");
    li.className = "category-product-row";
    const name = document.createElement("span");
    name.className = "category-product-name";
    name.textContent = adminProductTitle(product);
    if (toSafeString(product.main_category_id) === category.id) {
      const badge = document.createElement("span");
      badge.className = "category-main-badge";
      badge.textContent = "Main";
      name.append(" ", badge);
    }
    const remove = makeAdminTextButton("Remove", "fa-xmark");
    remove.setAttribute("aria-label", `Remove ${adminProductTitle(product)} from ${category.name}`);
    remove.addEventListener("click", () => removeProductFromCategory(category.id, id, remove));
    li.append(name, remove);
    inList.appendChild(li);
  });
  fragment.appendChild(inList);

  // Add products.
  const addHeading = document.createElement("h4");
  addHeading.textContent = "Add products";
  fragment.appendChild(addHeading);
  const candidates = adminCategoryState.products.filter(
    (item) => isUuidLike(item?.id) && !category.itemIds.includes(toSafeString(item.id)),
  );
  const search = document.createElement("input");
  search.type = "search";
  search.className = "category-add-search";
  search.placeholder = "Search products";
  search.setAttribute("aria-label", "Search products to add");
  const picker = document.createElement("ul");
  picker.className = "category-add-list";
  candidates.forEach((product) => {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = toSafeString(product.id);
    const current = adminCategoriesForProduct(toSafeString(product.id))
      .map((row) => row.name)
      .join(", ");
    const text = document.createElement("span");
    text.textContent = adminProductTitle(product);
    label.append(box, text);
    if (current) {
      const small = document.createElement("small");
      small.textContent = current;
      label.appendChild(small);
    }
    li.dataset.search = adminProductTitle(product).toLowerCase();
    li.appendChild(label);
    picker.appendChild(li);
  });
  if (candidates.length === 0) {
    const empty = document.createElement("li");
    empty.className = "category-empty";
    empty.textContent = "Every product is already in this category.";
    picker.appendChild(empty);
    search.hidden = true;
  }
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    Array.from(picker.children).forEach((li) => {
      if (!li.dataset.search) return;
      li.hidden = Boolean(q) && !li.dataset.search.includes(q);
    });
  });
  const addBtn = makeAdminTextButton("Add selected", "fa-plus", "btn btn-admin");
  addBtn.disabled = candidates.length === 0;
  addBtn.addEventListener("click", () => {
    const ids = Array.from(picker.querySelectorAll("input:checked")).map((box) => box.value);
    addProductsToCategory(category.id, ids, addBtn);
  });
  fragment.append(search, picker, addBtn);

  // Delete.
  const del = makeAdminTextButton("Delete this category", "fa-trash", "btn btn-danger category-delete");
  del.addEventListener("click", () => deleteCategory(category.id, del));
  fragment.appendChild(del);

  view.replaceChildren(fragment);
}

async function saveCategoryDetails(categoryId, nameInput, descInput, saveBtn) {
  const category = getAdminCategory(categoryId);
  if (!category) return;
  clearFieldError(nameInput);
  const name = sanitizeInput(toSafeString(nameInput.value).replace(/\s+/g, " ").trim());
  const description = sanitizeInput(toSafeString(descInput.value).trim()).slice(
    0,
    CATEGORY_DESCRIPTION_MAX,
  );
  const nameError = validateCategoryName(name, categoryId);
  if (nameError) {
    setFieldError(nameInput, nameError);
    showNotification(nameError, "error");
    return;
  }
  const renamed = name !== category.name;
  const result = await runCategoryWrite({
    actionKey: `category-save-${categoryId}`,
    controls: [saveBtn],
    title: "Saving category",
    success: renamed ? `Renamed to ${name}.` : "Category saved.",
    task: async () => {
      await secureRequest(
        `${CATEGORIES_ENDPOINT}?id=eq.${uuidList([categoryId])[0]}`,
        "PATCH",
        { name, description: description || null },
        { authRequired: true, retries: 1, timeout: 15000 },
      );
      if (renamed) {
        // Keep the old text column in step for products whose main this is.
        await secureRequest(
          `${API_ENDPOINTS.MENU}?main_category_id=eq.${categoryId}`,
          "PATCH",
          { category: name },
          { authRequired: true, retries: 1, timeout: 15000 },
        );
      }
    },
  });
  if (result.ok) renderCategoriesPanel();
}

async function saveCategorySlug(categoryId, slugInput, saveBtn) {
  const category = getAdminCategory(categoryId);
  if (!category) return;
  clearFieldError(slugInput);
  const slug = toSafeString(slugInput.value).trim();
  if (slug === category.slug) {
    showNotification("The link is unchanged.", "info");
    return;
  }
  const slugError = validateCategorySlug(slug, categoryId);
  if (slugError) {
    setFieldError(slugInput, slugError);
    showNotification(slugError, "error");
    return;
  }
  const confirmed = await openCategoryDialog({
    title: "Change this category's link?",
    message: [
      `index.html?category=${category.slug} will stop working.`,
      `The new link is index.html?category=${slug}. Update anything that points at the old one (shared links, the hero button).`,
    ],
    confirmLabel: "Change link",
    danger: true,
  });
  if (!confirmed) return;
  const result = await runCategoryWrite({
    actionKey: `category-slug-${categoryId}`,
    controls: [saveBtn],
    title: "Changing link",
    success: "Link changed.",
    task: () =>
      secureRequest(
        `${CATEGORIES_ENDPOINT}?id=eq.${uuidList([categoryId])[0]}`,
        "PATCH",
        { slug },
        { authRequired: true, retries: 1, timeout: 15000 },
      ),
  });
  if (result.ok) renderCategoriesPanel();
}

async function addProductsToCategory(categoryId, productIds, button) {
  const category = getAdminCategory(categoryId);
  if (!category) return;
  if (productIds.length === 0) {
    showNotification("Tick the products to add first.", "error");
    return;
  }
  // Products with no (valid) main category get this one as main.
  const needMain = productIds.filter((id) => {
    const main = toSafeString(getAdminCategoryProduct(id)?.main_category_id);
    return !main || !getAdminCategory(main);
  });
  const result = await runCategoryWrite({
    actionKey: `category-add-${categoryId}`,
    controls: [button],
    title: "Adding products",
    success: `${productIds.length} ${productIds.length === 1 ? "product" : "products"} added to ${category.name}.`,
    task: async () => {
      await linkProductsToCategory(categoryId, productIds);
      await setProductsMainCategory(needMain, category);
    },
  });
  if (result.ok) renderCategoriesPanel();
}

async function removeProductFromCategory(categoryId, productId, button) {
  const category = getAdminCategory(categoryId);
  const product = getAdminCategoryProduct(productId);
  if (!category || !product) return;
  const others = adminCategoriesForProduct(productId).filter((row) => row.id !== categoryId);
  if (others.length === 0) {
    const message = `${adminProductTitle(product)} is only in ${category.name}. Add it to another category first: every product needs a main category.`;
    setCategoriesStatus(message);
    showNotification(message, "error");
    return;
  }
  const isMain = toSafeString(product.main_category_id) === categoryId;
  const newMain = others[0];
  const result = await runCategoryWrite({
    actionKey: `category-remove-${categoryId}-${productId}`,
    controls: [button],
    title: "Removing product",
    success: isMain
      ? `Removed. ${adminProductTitle(product)}'s main category is now ${newMain.name}.`
      : `${adminProductTitle(product)} removed from ${category.name}.`,
    task: async () => {
      if (isMain) await setProductsMainCategory([productId], newMain);
      await unlinkProductsFromCategory(categoryId, [productId]);
    },
  });
  if (result.ok) renderCategoriesPanel();
}

// Removes a deleted category from nav_menu and home_sections. Returns true
// when site_settings was changed.
async function removeCategoryFromSiteSettings(categoryId, slug = "") {
  const rows = await secureRequest(
    `${SITE_SETTINGS_ENDPOINT}?id=eq.1&select=*`,
    "GET",
    null,
    { authRequired: true, suppressNotifications: true, timeout: 15000, retries: 2 },
  );
  const row = Array.isArray(rows) ? rows[0] || null : null;
  if (!row) return false;
  const patch = {};
  const nav = row.nav_menu;
  if (nav && Array.isArray(nav.items)) {
    const items = nav.items.filter(
      (item) => !(item && item.type === "category" && item.id === categoryId),
    );
    if (items.length !== nav.items.length) patch.nav_menu = { ...nav, items };
  }
  const home = row.home_sections;
  if (home && Array.isArray(home.sections)) {
    // By id, and an old "category:<slug>" key saved before the table.
    const keys = new Set([`category:${categoryId}`]);
    if (slug) keys.add(`category:${foldHomeCategoryKey(slug)}`);
    const sections = home.sections.filter(
      (section) => !keys.has(toSafeString(section?.key)),
    );
    if (sections.length !== home.sections.length) {
      patch.home_sections = { ...home, sections };
    }
  }
  if (Object.keys(patch).length === 0) return false;
  await secureRequest(`${SITE_SETTINGS_ENDPOINT}?id=eq.1`, "PATCH", patch, {
    authRequired: true,
    retries: 1,
    timeout: 15000,
  });
  return true;
}

async function deleteCategory(categoryId, button) {
  const category = getAdminCategory(categoryId);
  if (!category) return;
  const mains = adminCategoryState.products.filter(
    (item) => toSafeString(item?.main_category_id) === categoryId,
  );
  const others = adminCategoryState.rows.filter((row) => row.id !== categoryId);
  if (mains.length > 0 && others.length === 0) {
    const message = `${category.name} is the main category of ${mains.length} ${mains.length === 1 ? "product" : "products"}. Add another category first, so they can move to it.`;
    setCategoriesStatus(message);
    showNotification(message, "error");
    return;
  }
  let targetSelect = null;
  let body = null;
  if (mains.length > 0) {
    body = document.createElement("div");
    body.className = "home-section-field";
    const label = document.createElement("label");
    label.setAttribute("for", "category-delete-target");
    label.textContent = `Move these products to (their new main category):`;
    const names = document.createElement("small");
    names.className = "form-help";
    names.textContent = mains.map(adminProductTitle).join(", ");
    targetSelect = makeCategorySelect(others, "Choose a category");
    targetSelect.id = "category-delete-target";
    targetSelect.required = true;
    body.append(label, targetSelect, names);
  }
  const count = category.itemIds.length;
  const confirmed = await openCategoryDialog({
    title: `Delete ${category.name}?`,
    message: [
      `Its ${count} ${count === 1 ? "product stays" : "products stay"} in the shop; only the category goes. It is also removed from the menu and the home page.`,
      `index.html?category=${category.slug} will show "category not found".`,
    ],
    body,
    confirmLabel: "Delete category",
    danger: true,
  });
  if (!confirmed) return;
  const target = targetSelect ? getAdminCategory(targetSelect.value) : null;
  if (mains.length > 0 && !target) {
    showNotification("Choose where to move the products first.", "error");
    return;
  }
  const result = await runCategoryWrite({
    actionKey: `category-delete-${categoryId}`,
    controls: [button],
    title: "Deleting category",
    success: target
      ? `${category.name} deleted. Its products moved to ${target.name}.`
      : `${category.name} deleted.`,
    changeType: "all",
    task: async () => {
      if (target) {
        const ids = mains.map((item) => toSafeString(item.id));
        await linkProductsToCategory(target.id, ids);
        await setProductsMainCategory(ids, target);
      }
      await secureRequest(
        `${CATEGORIES_ENDPOINT}?id=eq.${uuidList([categoryId])[0]}`,
        "DELETE",
        null,
        { authRequired: true, retries: 1, timeout: 15000 },
      );
      await removeCategoryFromSiteSettings(categoryId, category.slug);
    },
  });
  if (result.ok) {
    if (adminCategoryState.openId === categoryId) adminCategoryState.openId = null;
    renderCategoriesPanel();
  }
}

// ================== Menu tab (site_settings.nav_menu) ==================
// Rows: { type: "deals" | "category" | "link", id?, label?, href?, visible }.
let navMenuRows = [];
let navMenuColumnMissing = false;

function setNavMenuStatus(message) {
  const status = document.getElementById("nav-menu-status");
  if (status) status.textContent = message || "";
}

function normalizeNavMenuRows(raw) {
  const rows = [];
  const seen = new Set();
  toArray(raw?.items).forEach((item) => {
    if (!item || typeof item !== "object") return;
    const visible = item.visible !== false;
    if (item.type === "deals") {
      if (seen.has("deals")) return;
      seen.add("deals");
      rows.push({ type: "deals", visible });
    } else if (item.type === "category") {
      const id = toSafeString(item.id);
      if (!getAdminCategory(id) || seen.has(`category:${id}`)) return;
      seen.add(`category:${id}`);
      rows.push({ type: "category", id, visible });
    } else if (item.type === "link") {
      const label = toSafeString(item.label).trim().slice(0, NAV_MENU_LABEL_MAX);
      const href = toSafeString(item.href).trim();
      if (!label || href.length > NAV_MENU_HREF_MAX || !NAV_MENU_LINK_PATTERN.test(href)) return;
      rows.push({ type: "link", label, href, visible });
    }
  });
  return rows;
}

// What the storefront shows with no nav_menu saved: Deals, then the
// categories that have products.
function defaultNavMenuRows() {
  return [
    { type: "deals", visible: true },
    ...adminCategoryState.rows
      .filter((row) => row.itemIds.length > 0)
      .map((row) => ({ type: "category", id: row.id, visible: true })),
  ];
}

function navMenuRowLabel(row) {
  if (row.type === "deals") return "Deals";
  if (row.type === "category") return getAdminCategory(row.id)?.name || "Category";
  return row.label;
}

function navMenuRowKind(row) {
  if (row.type === "deals") return "Shown while something is on sale";
  if (row.type === "category") {
    const count = getAdminCategory(row.id)?.itemIds.length || 0;
    return count ? "Category" : "Category (no products yet: hidden on the site)";
  }
  return `Link · ${row.href}`;
}

async function loadNavMenuPanel() {
  setNavMenuStatus("Loading the menu...");
  let row = null;
  try {
    const [, rows] = await Promise.all([
      loadAdminCategories(true),
      secureRequest(`${SITE_SETTINGS_ENDPOINT}?id=eq.1&select=*`, "GET", null, {
        authRequired: true,
        suppressNotifications: true,
        timeout: 15000,
        retries: 2,
      }),
    ]);
    row = Array.isArray(rows) ? rows[0] || null : null;
  } catch (error) {
    debugWarn("Menu load failed:", error?.message || error);
    setNavMenuStatus("Couldn't load the menu. Try the tab again.");
    return false;
  }
  const saveBtn = document.getElementById("nav-menu-save");
  if (!row) {
    setNavMenuStatus(SITE_SETTINGS_MISSING_MESSAGE);
    return false;
  }
  navMenuColumnMissing =
    adminCategoryState.missing ||
    !Object.prototype.hasOwnProperty.call(row, "nav_menu");
  if (navMenuColumnMissing) {
    setNavMenuStatus(CATEGORIES_MISSING_MESSAGE);
    if (saveBtn) saveBtn.disabled = true;
    navMenuRows = [];
    renderNavMenuEditor();
    return false;
  }
  if (saveBtn) saveBtn.disabled = false;
  if (row.nav_menu && Array.isArray(row.nav_menu.items)) {
    navMenuRows = normalizeNavMenuRows(row.nav_menu);
    setNavMenuStatus("");
  } else {
    navMenuRows = defaultNavMenuRows();
    setNavMenuStatus("Not saved yet: this is the automatic menu. Save to keep your own.");
  }
  renderNavMenuEditor();
  markAdminAreaClean("navmenu");
  return true;
}

function renderNavMenuPreview() {
  const preview = document.getElementById("nav-menu-preview");
  if (!preview) return;
  const labels = navMenuRows.filter((row) => row.visible).map(navMenuRowLabel);
  preview.textContent = labels.length
    ? `The menu reads: ${labels.join(" · ")}`
    : "The menu is empty: the header shows no links.";
}

function renderNavMenuAddControls() {
  const type = document.getElementById("nav-menu-add-type");
  const categorySelect = document.getElementById("nav-menu-add-category");
  if (!type || !categorySelect) return;
  const dealsOption = type.querySelector('option[value="deals"]');
  if (dealsOption) dealsOption.disabled = navMenuRows.some((row) => row.type === "deals");
  const used = new Set(navMenuRows.filter((r) => r.type === "category").map((r) => r.id));
  const available = adminCategoryState.rows.filter((row) => !used.has(row.id));
  const fresh = makeCategorySelect(
    available,
    available.length ? "Choose a category" : "Every category is in the menu",
  );
  categorySelect.replaceChildren(...Array.from(fresh.children));
  const categoryOption = type.querySelector('option[value="category"]');
  if (categoryOption) categoryOption.disabled = available.length === 0;
  if (type.selectedOptions[0]?.disabled) type.value = "";
  syncNavMenuAddFields();
}

function syncNavMenuAddFields() {
  const type = document.getElementById("nav-menu-add-type")?.value || "";
  const categoryWrap = document.getElementById("nav-menu-add-category-wrap");
  const linkWrap = document.getElementById("nav-menu-add-link-wrap");
  if (categoryWrap) categoryWrap.hidden = type !== "category";
  if (linkWrap) linkWrap.hidden = type !== "link";
}

function renderNavMenuEditor(focus) {
  const list = document.getElementById("nav-menu-list");
  if (!list) return;
  const fragment = document.createDocumentFragment();
  if (navMenuRows.length === 0 && !navMenuColumnMissing) {
    const empty = document.createElement("li");
    empty.className = "category-empty";
    empty.textContent = "No items. Add Deals, a category or a link below.";
    fragment.appendChild(empty);
  }
  navMenuRows.forEach((row, index) => {
    const label = navMenuRowLabel(row);
    const li = document.createElement("li");
    li.className = "nav-menu-row";
    li.dataset.index = String(index);
    if (!row.visible) li.classList.add("is-hidden");

    const order = document.createElement("span");
    order.className = "home-section-order";
    order.setAttribute("aria-hidden", "true");
    order.textContent = String(index + 1);

    const name = document.createElement("div");
    name.className = "home-section-name";
    const strong = document.createElement("strong");
    strong.textContent = label;
    const small = document.createElement("small");
    small.textContent = navMenuRowKind(row);
    name.append(strong, small);

    const visibleLabel = document.createElement("label");
    visibleLabel.className = "home-section-visible";
    const visible = document.createElement("input");
    visible.type = "checkbox";
    visible.checked = row.visible;
    visible.addEventListener("change", () => {
      row.visible = visible.checked;
      li.classList.toggle("is-hidden", !visible.checked);
      renderNavMenuPreview();
    });
    visibleLabel.append(visible, document.createTextNode(" Show"));

    const moves = document.createElement("div");
    moves.className = "home-section-moves";
    [
      ["up", "fa-arrow-up", -1],
      ["down", "fa-arrow-down", 1],
    ].forEach(([direction, icon, step]) => {
      const button = makeAdminIconButton(
        icon,
        `Move ${label} ${direction}`,
        "btn btn-secondary btn-small home-section-move",
      );
      button.dataset.direction = direction;
      const target = index + step;
      button.disabled = target < 0 || target >= navMenuRows.length;
      button.addEventListener("click", () => {
        const [moved] = navMenuRows.splice(index, 1);
        navMenuRows.splice(target, 0, moved);
        renderNavMenuEditor({ row: moved, direction });
      });
      moves.appendChild(button);
    });
    const remove = makeAdminIconButton(
      "fa-xmark",
      `Remove ${label} from the menu`,
      "btn btn-danger btn-small home-section-move",
    );
    remove.addEventListener("click", () => {
      navMenuRows.splice(index, 1);
      renderNavMenuEditor();
      document.getElementById("nav-menu-add-type")?.focus();
    });
    moves.appendChild(remove);

    li.append(order, name, visibleLabel, moves);
    fragment.appendChild(li);
  });
  list.replaceChildren(fragment);
  renderNavMenuPreview();
  renderNavMenuAddControls();
  if (focus) {
    const li = list.children[navMenuRows.indexOf(focus.row)];
    const button =
      li?.querySelector(`[data-direction="${focus.direction}"]:not(:disabled)`) ||
      li?.querySelector(".home-section-move:not(:disabled)");
    button?.focus();
  }
}

function addNavMenuItem() {
  const typeField = document.getElementById("nav-menu-add-type");
  const type = typeField?.value || "";
  if (navMenuColumnMissing) return;
  if (type === "deals") {
    if (navMenuRows.some((row) => row.type === "deals")) return;
    navMenuRows.push({ type: "deals", visible: true });
  } else if (type === "category") {
    const select = document.getElementById("nav-menu-add-category");
    const category = getAdminCategory(select?.value || "");
    if (!category) {
      showNotification("Choose a category to add.", "error");
      select?.focus();
      return;
    }
    navMenuRows.push({ type: "category", id: category.id, visible: true });
  } else if (type === "link") {
    const labelField = document.getElementById("nav-menu-add-link-label");
    const hrefField = document.getElementById("nav-menu-add-link-href");
    clearFieldError(labelField);
    clearFieldError(hrefField);
    const label = sanitizeInput(toSafeString(labelField?.value).replace(/\s+/g, " ").trim());
    const href = toSafeString(hrefField?.value).trim();
    if (!label || label.length > NAV_MENU_LABEL_MAX) {
      const message = `Give the link a label (up to ${NAV_MENU_LABEL_MAX} characters).`;
      setFieldError(labelField, message);
      showNotification(message, "error");
      return;
    }
    if (!href || href.length > NAV_MENU_HREF_MAX || !NAV_MENU_LINK_PATTERN.test(href)) {
      const message =
        "The link must be a page on this site, e.g. about.html or /order.html. Links to other sites aren't allowed in the menu.";
      setFieldError(hrefField, message);
      showNotification(message, "error");
      return;
    }
    navMenuRows.push({ type: "link", label, href, visible: true });
    labelField.value = "";
    hrefField.value = "";
  } else {
    showNotification("Choose what to add first.", "error");
    typeField?.focus();
    return;
  }
  if (typeField) typeField.value = "";
  renderNavMenuEditor();
}

async function saveNavMenu() {
  if (navMenuColumnMissing) {
    showNotification(CATEGORIES_MISSING_MESSAGE, "error");
    return;
  }
  const items = navMenuRows.map((row) => {
    if (row.type === "category") return { type: "category", id: row.id, visible: row.visible };
    if (row.type === "link") {
      return { type: "link", label: row.label, href: row.href, visible: row.visible };
    }
    return { type: "deals", visible: row.visible };
  });
  const saveBtn = document.getElementById("nav-menu-save");
  const result = await runAdminAction({
    actionKey: "nav-menu-save",
    controls: [saveBtn].filter(Boolean),
    progressTitle: "Saving the menu",
    progressText: "Saving...",
    task: async (progress) => {
      const baselineVersion = (await fetchServerUpdateSignal()).contentVersion;
      const saved = await secureRequest(
        `${SITE_SETTINGS_ENDPOINT}?id=eq.1`,
        "PATCH",
        { nav_menu: { v: 1, items } },
        { authRequired: true, retries: 1, timeout: 15000 },
      );
      const row = Array.isArray(saved) ? saved[0] || null : saved;
      if (!row || typeof row !== "object") throw new Error(SITE_SETTINGS_MISSING_MESSAGE);
      const contentVersion = await ensureContentVersionAfterWrite(baselineVersion, "all");
      markPublicContentCacheDirty();
      navMenuRows = normalizeNavMenuRows(row.nav_menu);
      renderNavMenuEditor();
      markAdminAreaClean("navmenu");
      setNavMenuStatus("Menu saved.");
      progress.complete("Menu saved");
      showNotification("Menu saved.", "success");
      dataSync.notifyDataChanged("update", "all", { contentVersion });
      return row;
    },
  });
  if (!result.ok && !result.skipped) {
    const message = /nav_menu|42703|PGRST204/.test(toSafeString(result.error?.message))
      ? CATEGORIES_MISSING_MESSAGE
      : result.error?.message || "Failed to save the menu";
    setNavMenuStatus(message);
    showNotification(message, "error");
  }
}

// ================== Products form: categories ==================
// Table mode: ticked categories + a required main category. Legacy mode
// (SQL not run): the single #menu-category select, unchanged.
function isMenuCategoryMultiMode() {
  return adminCategoryState.loaded && !adminCategoryState.missing;
}

function syncMenuCategoryMode() {
  const multi = document.getElementById("menu-categories-multi");
  const single = document.getElementById("menu-category-single");
  const on = isMenuCategoryMultiMode();
  if (multi) multi.hidden = !on;
  if (single) single.hidden = on;
  if (!on) return;
  // Keep what is ticked in an open form; otherwise the product's own.
  const box = document.getElementById("menu-categories-checks");
  if (box && box.querySelector("input[type='checkbox']")) {
    renderMenuCategoryChecks(
      getTickedMenuCategoryIds(),
      toSafeString(document.getElementById("menu-main-category")?.value),
    );
    return;
  }
  const id = toSafeString(document.getElementById("menu-id")?.value).trim();
  const product = id ? getAdminCategoryProduct(id) : null;
  renderMenuCategoryChecks(
    id ? adminCategoriesForProduct(id).map((row) => row.id) : [],
    toSafeString(product?.main_category_id),
  );
}

function renderMenuCategoryChecks(selectedIds = [], mainId = "") {
  const box = document.getElementById("menu-categories-checks");
  const main = document.getElementById("menu-main-category");
  if (!box || !main) return;
  const selected = new Set(selectedIds);
  const fragment = document.createDocumentFragment();
  if (adminCategoryState.rows.length === 0) {
    const empty = document.createElement("p");
    empty.className = "form-help";
    empty.textContent = "No categories yet. Add one in the Categories tab first.";
    fragment.appendChild(empty);
  }
  adminCategoryState.rows.forEach((category) => {
    const label = document.createElement("label");
    label.className = "menu-category-check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = category.id;
    input.checked = selected.has(category.id);
    input.addEventListener("change", () => syncMenuMainCategoryOptions());
    label.append(input, document.createTextNode(` ${category.name}`));
    fragment.appendChild(label);
  });
  box.replaceChildren(fragment);
  syncMenuMainCategoryOptions(mainId);
}

function getTickedMenuCategoryIds() {
  return Array.from(
    document.querySelectorAll("#menu-categories-checks input[type='checkbox']:checked"),
  ).map((input) => input.value);
}

function syncMenuMainCategoryOptions(preferred) {
  const main = document.getElementById("menu-main-category");
  if (!main) return;
  const keep = preferred !== undefined ? preferred : main.value;
  const ticked = getTickedMenuCategoryIds()
    .map((id) => getAdminCategory(id))
    .filter(Boolean);
  const fresh = makeCategorySelect(
    ticked,
    ticked.length ? "Choose the main category" : "Tick at least one category",
  );
  main.replaceChildren(...Array.from(fresh.children));
  if (ticked.some((row) => row.id === keep)) main.value = keep;
  else if (ticked.length === 1) main.value = ticked[0].id;
  else main.value = "";
}

// { ids, main } or { error, field }.
function readMenuCategoryChoice() {
  const ids = getTickedMenuCategoryIds().filter((id) => getAdminCategory(id));
  const mainField = document.getElementById("menu-main-category");
  if (ids.length === 0) {
    return {
      error: adminCategoryState.rows.length
        ? "Tick at least one category."
        : "Add a category in the Categories tab first.",
      field: document.getElementById("menu-categories-checks"),
    };
  }
  const main = getAdminCategory(toSafeString(mainField?.value));
  if (!main || !ids.includes(main.id)) {
    return { error: "Choose the main category.", field: mainField };
  }
  return { ids, main };
}

// After a product save: add/remove its links to match the ticked list.
async function syncProductCategoryLinks(productId, wantedIds) {
  if (!isUuidLike(productId)) return;
  const current = adminCategoriesForProduct(productId).map((row) => row.id);
  const add = wantedIds.filter((id) => !current.includes(id));
  const remove = current.filter((id) => !wantedIds.includes(id));
  for (const categoryId of add) {
    await linkProductsToCategory(categoryId, [productId]);
  }
  if (remove.length) {
    await secureRequest(
      `${PRODUCT_CATEGORIES_ENDPOINT}?menu_item_id=eq.${productId}&category_id=in.(${uuidList(remove).join(",")})`,
      "DELETE",
      null,
      { authRequired: true, retries: 1, timeout: 15000 },
    );
  }
}

const MENU_THUMBS_MISSING_MESSAGE =
  "Run supabase/supabase-menu-image-thumb.sql in the Supabase SQL editor first, then try again.";

function setMenuThumbsStatus(text) {
  const el = document.getElementById("menu-thumbs-status");
  if (el) el.textContent = toSafeString(text);
}

// Products whose photo is in our storage but has no small copy yet (the ones
// backfillMenuThumbs can fix). Read from the loaded product list.
function countMenuItemsMissingThumb() {
  const map = itemStateCache.menu;
  if (!map) return 0;
  const bucket = STORAGE_BUCKETS.menu;
  let missing = 0;
  for (const item of map.values()) {
    if (
      item &&
      !toSafeString(item.image_thumb).trim() &&
      extractStoragePath(toSafeString(item.image), bucket)
    ) {
      missing += 1;
    }
  }
  return missing;
}

// The Products tab box: hidden while every product photo has a small copy;
// otherwise "N products need a small copy" + Fix now. Runs whenever the
// cached product list changes (cacheItemsForType / upsert / remove).
function syncMenuThumbsPanel() {
  const panel = document.getElementById("menu-thumbs-panel");
  if (!panel) return;
  if (adminActionLocks.has("menu-thumbs-backfill")) return; // mid-run: it syncs at the end
  const button = document.getElementById("menu-thumbs-backfill");
  const missing = adminMenuThumbColumn === null ? 0 : countMenuItemsMissingThumb();
  if (!missing) {
    panel.hidden = true;
    return;
  }
  if (adminMenuThumbColumn === false) {
    // Older database: Fix now would only fail. Say what turns it on.
    setMenuThumbsStatus(
      "Small product photos are off. Run supabase/supabase-menu-image-thumb.sql in the Supabase SQL editor to turn them on.",
    );
    if (button) button.hidden = true;
  } else {
    setMenuThumbsStatus(
      missing === 1
        ? "1 product needs a small copy of its photo, so the shop opens faster."
        : `${missing} products need a small copy of their photo, so the shop opens faster.`,
    );
    if (button) button.hidden = false;
  }
  panel.hidden = false;
}

// R-1: makes the 480px copy for products saved before small copies existed.
// The owner presses it once after running the SQL; safe to press again
// (only products without a copy are touched).
async function backfillMenuThumbs() {
  const button = document.getElementById("menu-thumbs-backfill");
  const bucket = STORAGE_BUCKETS.menu;
  const actionResult = await runAdminAction({
    actionKey: "menu-thumbs-backfill",
    controls: [button].filter(Boolean),
    progressTitle: "Making small copies",
    progressText: "Checking products...",
    task: async (progress) => {
      const items = await loadDataFromSupabase(API_ENDPOINTS.MENU, null, true);
      const list = Array.isArray(items) ? items : [];
      if (list.length) cacheItemsForType("menu", list.slice().sort(compareRecordsByDisplayOrder));
      if (!list.length) throw new Error("There are no products yet.");
      if (adminMenuThumbColumn !== true) throw new Error(MENU_THUMBS_MISSING_MESSAGE);

      const todo = list.filter(
        (item) =>
          item &&
          !toSafeString(item.image_thumb).trim() &&
          extractStoragePath(toSafeString(item.image), bucket),
      );
      if (!todo.length) {
        progress.complete("Nothing to do");
        return { made: 0, failed: 0, total: 0 };
      }

      const baselineVersion = (await fetchServerUpdateSignal()).contentVersion;
      let made = 0;
      let failed = 0;
      for (let i = 0; i < todo.length; i += 1) {
        const item = todo[i];
        setAdminCrudProgress(
          Math.round((i / todo.length) * 90),
          `Product ${i + 1} of ${todo.length}...`,
        );
        setMenuThumbsStatus(`Working: product ${i + 1} of ${todo.length}...`);
        try {
          const response = await fetch(toSafeString(item.image), { cache: "no-store" });
          if (!response.ok) throw new Error(`Photo download failed (${response.status})`);
          const sourceBlob = await response.blob();
          const storagePath = extractStoragePath(toSafeString(item.image), bucket);
          const { thumbUrl } = await uploadMenuThumb(bucket, storagePath, sourceBlob);
          if (!thumbUrl) throw new Error("Small copy failed");
          await secureRequest(
            `${API_ENDPOINTS.MENU}?id=eq.${encodeURIComponent(item.id)}`,
            "PATCH",
            { image_thumb: thumbUrl },
            { authRequired: true, retries: 1, timeout: 15000 },
          );
          made += 1;
        } catch (error) {
          failed += 1;
          debugWarn(`Small copy failed for ${toSafeString(item.title)}:`, error);
        }
      }

      if (made > 0) {
        const contentVersion = await ensureContentVersionAfterWrite(
          baselineVersion,
          "menu",
        );
        invalidateEndpointCache(API_ENDPOINTS.MENU);
        markPublicContentCacheDirty();
        await withPreservedScroll(() => renderMenuItems(true));
        dataSync.notifyDataChanged("update", "menu", { contentVersion });
      }
      progress.complete(failed ? "Done, with some failures" : "Small copies made");
      return { made, failed, total: todo.length };
    },
  });

  if (actionResult.ok) {
    const { made, failed, total } = actionResult.value || {};
    let text;
    if (!total) {
      text = "Every product photo already has a small copy.";
    } else if (!failed) {
      text = `Made ${made} small ${made === 1 ? "copy" : "copies"}. The shop picks them up within a minute.`;
    } else {
      text = `Made ${made} of ${total}. ${failed} failed: press Fix now again to retry them.`;
    }
    showNotification(text, failed ? "warning" : "success");
    syncMenuThumbsPanel(); // hides the box once nothing is missing
    if (failed) setMenuThumbsStatus(text);
  } else if (!actionResult.skipped) {
    const message = actionResult.error?.message || "Could not make the small copies";
    setMenuThumbsStatus(message);
    showNotification(message, "error");
  }
}

function preloadAdminTabsInBackground() {
  // Orders: new-request badge + the privacy clean-up (scripts/admin-orders.js).
  Promise.resolve(window.TBAdminOrders?.onAdminReady()).catch(() => {});
  Promise.resolve(window.TBAdminReviews?.onAdminReady()).catch(() => {});
  const run = () => {
    Promise.allSettled([
      loadAdminTabData("menu"),
      loadAdminTabData("carousel"),
    ]).catch(() => {});
  };

  if ("requestIdleCallback" in window) {
    requestIdleCallback(run, { timeout: 1200 });
  } else {
    setTimeout(run, 350);
  }
}

function getSelectedStatsDays() {
  const daysInput = document.getElementById("stats-days");
  const parsed = Number(daysInput?.value || 30);
  if (parsed <= 7) return 7;
  if (parsed <= 30) return 30;
  return 90;
}

function formatStatsCount(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "0";
  return Math.max(0, Math.floor(num)).toLocaleString("en-US");
}

function formatStatsMoney(value) {
  return `₦${formatPrice(value)}`;
}

function setStatsStatus(message, isError = false) {
  const statusEl = document.getElementById("stats-status");
  if (!statusEl) return;
  statusEl.textContent = message || "";
  statusEl.classList.toggle("is-error", Boolean(isError));
}

function setStatsLastUpdated(dateLike = Date.now()) {
  const label = document.getElementById("stats-last-updated");
  if (!label) return;
  const value = new Date(dateLike);
  if (Number.isNaN(value.getTime())) {
    label.textContent = "Not refreshed yet";
    return;
  }
  label.textContent = `Last updated: ${value.toLocaleString()}`;
}

// Developer section: the old raw counters (get_site_stats_counts). They
// include excluded devices and count taps, not people.
function renderStatsCountsRow(row = {}) {
  const mapping = {
    "stat-menu-items-total": "menu_items_total",
    "stat-menu-items-active": "menu_items_active",
    "stat-featured-items-total": "featured_items_total",
    "stat-carousel-items-total": "carousel_items_total",
    "stat-option-groups-total": "option_groups_total",
    "stat-option-values-total": "option_values_total",
    "stat-unread-messages": "unread_messages",
    "stat-total-events": "total_events",
    "stat-menu-views": "menu_views",
    "stat-add-to-cart": "add_to_cart",
    "stat-order-now-clicks": "order_now_clicks",
    "stat-orders-submitted": "orders_submitted",
    "stat-unique-sessions": "unique_sessions",
  };

  Object.entries(mapping).forEach(([elementId, key]) => {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.textContent = formatStatsCount(row[key] || 0);
  });

  const revenueEl = document.getElementById("stat-submitted-revenue");
  if (revenueEl) {
    revenueEl.textContent = formatStatsMoney(row.submitted_revenue || 0);
  }
}

/* ---------- Stats v2 (get_store_stats, supabase-stats-v2.sql) ---------- */

const STATS_SOURCE_LABELS = {
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  google: "Google",
  direct: "Typed the address or a saved link",
  other: "Other websites",
  not_recorded: "Not recorded",
};
const STATS_DEVICE_LABELS = {
  mobile: "Phone or tablet",
  desktop: "Computer",
  not_recorded: "Not recorded",
};

function clearChildren(el) {
  if (!el) return;
  while (el.firstChild) el.removeChild(el.firstChild);
}

// createElement + textContent only: database values never go through innerHTML.
function statsEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function formatStatsDay(day, options = { day: "numeric", month: "short" }) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(toSafeString(day));
  if (!match) return "-";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString("en-GB", options);
}

function statsPercent(part, whole) {
  const p = Number(part) || 0;
  const w = Number(whole) || 0;
  if (w <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((p / w) * 100)));
}

function setStatText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderStatsEmpty(list, text = "Nothing yet in this period.") {
  clearChildren(list);
  if (list) list.appendChild(statsEl("li", "stats-empty", text));
}

// Horizontal bars: rows = [{ label, value, valueText, note }].
function renderStatsBars(list, rows, maxValue) {
  if (!list) return;
  clearChildren(list);
  const max = Math.max(1, Number(maxValue) || 0, ...rows.map((r) => Number(r.value) || 0));
  rows.forEach((row) => {
    const li = statsEl("li", "stats-bar-row");
    const head = statsEl("div", "stats-bar-head");
    head.appendChild(statsEl("span", "stats-bar-label", row.label));
    head.appendChild(statsEl("span", "stats-bar-value", row.valueText));
    li.appendChild(head);
    const track = statsEl("div", "stats-bar-track");
    const fill = statsEl("div", "stats-bar-fill");
    fill.style.width = `${Math.max(0, Math.min(100, ((Number(row.value) || 0) / max) * 100))}%`;
    track.appendChild(fill);
    li.appendChild(track);
    if (row.note) li.appendChild(statsEl("p", "stats-bar-note", row.note));
    list.appendChild(li);
  });
}

function renderStatsDailyChart(daily) {
  const host = document.getElementById("stats-daily-chart");
  const body = document.getElementById("stats-daily-body");
  if (!host) return;
  clearChildren(host);
  clearChildren(body);
  const rows = Array.isArray(daily) ? daily : [];
  const max = Math.max(0, ...rows.map((r) => Number(r.visitors) || 0));

  const plot = statsEl("div", "stats-chart-plot");
  plot.classList.toggle("is-dense", rows.length > 30);
  const scale = statsEl("div", "stats-chart-scale");
  scale.appendChild(statsEl("span", "", formatStatsCount(max)));
  scale.appendChild(statsEl("span", "", "0"));
  const bars = statsEl("div", "stats-chart-bars");
  const tip = statsEl("div", "stats-chart-tip");
  tip.hidden = true;
  tip.setAttribute("role", "status");

  const describe = (r) =>
    `${formatStatsDay(r.day, { weekday: "short", day: "numeric", month: "short" })}: ` +
    `${formatStatsCount(r.visitors)} visitors, ${formatStatsCount(r.page_views)} page views, ` +
    `${formatStatsCount(r.orders)} orders sent`;

  const showTip = (bar, r) => {
    tip.textContent = describe(r);
    tip.hidden = false;
    const plotBox = bars.getBoundingClientRect();
    const barBox = bar.getBoundingClientRect();
    const center = barBox.left + barBox.width / 2 - plotBox.left;
    const tipWidth = tip.offsetWidth;
    const left = Math.max(0, Math.min(plotBox.width - tipWidth, center - tipWidth / 2));
    tip.style.left = `${left}px`;
  };
  const hideTip = () => {
    tip.hidden = true;
  };

  rows.forEach((r) => {
    const value = Number(r.visitors) || 0;
    const bar = statsEl("button", "stats-chart-bar");
    bar.type = "button";
    bar.setAttribute("aria-label", describe(r));
    const fill = statsEl("span", "stats-chart-fill");
    fill.style.height = max > 0 ? `${(value / max) * 100}%` : "0%";
    if (value > 0) fill.classList.add("has-value");
    bar.appendChild(fill);
    bar.addEventListener("pointerenter", () => showTip(bar, r));
    bar.addEventListener("focus", () => showTip(bar, r));
    bar.addEventListener("click", () => showTip(bar, r));
    bar.addEventListener("pointerleave", hideTip);
    bar.addEventListener("blur", hideTip);
    bars.appendChild(bar);

    if (body) {
      const tr = document.createElement("tr");
      tr.appendChild(statsEl("td", "", formatStatsDay(r.day, { weekday: "short", day: "numeric", month: "short" })));
      tr.appendChild(statsEl("td", "", formatStatsCount(r.visitors)));
      tr.appendChild(statsEl("td", "", formatStatsCount(r.page_views)));
      tr.appendChild(statsEl("td", "", formatStatsCount(r.orders)));
      body.insertBefore(tr, body.firstChild); // newest first in the table
    }
  });

  plot.appendChild(scale);
  plot.appendChild(bars);
  plot.appendChild(tip);
  host.appendChild(plot);

  if (rows.length) {
    const axis = statsEl("div", "stats-chart-axis");
    axis.appendChild(statsEl("span", "", formatStatsDay(rows[0].day)));
    if (rows.length > 2) axis.appendChild(statsEl("span", "", formatStatsDay(rows[Math.floor((rows.length - 1) / 2)].day)));
    axis.appendChild(statsEl("span", "", formatStatsDay(rows[rows.length - 1].day)));
    host.appendChild(axis);
  }
  if (max === 0) host.appendChild(statsEl("p", "stats-block-note", "No visitors in this period yet."));
}

function renderStatsFunnel(funnel = {}) {
  const list = document.getElementById("stats-funnel");
  const steps = [
    ["Visited the website", funnel.visited],
    ["Looked at a product", funnel.viewed_product],
    ["Added to cart or tapped \"Order now\"", funnel.chose_product],
    ["Sent an order on WhatsApp", funnel.sent_order],
  ].map(([label, value]) => ({ label, value: Number(value) || 0 }));
  const visited = steps[0].value;
  if (!visited) {
    renderStatsEmpty(list, "No visitors in this period yet.");
    return;
  }
  renderStatsBars(
    list,
    steps.map((step, i) => {
      const prev = i > 0 ? steps[i - 1].value : 0;
      const lost = i > 0 && prev > 0 ? Math.max(0, 100 - statsPercent(step.value, prev)) : null;
      return {
        label: step.label,
        value: step.value,
        valueText: i === 0
          ? `${formatStatsCount(step.value)} people`
          : `${formatStatsCount(step.value)} (${statsPercent(step.value, visited)}% of visitors)`,
        note: lost === null ? "" : `Lost since the step before: ${lost}%`,
      };
    }),
    visited,
  );
}

function renderStatsRankList(id, rows, describe) {
  const list = document.getElementById(id);
  if (!list) return;
  const safe = Array.isArray(rows) ? rows : [];
  if (!safe.length) {
    renderStatsEmpty(list);
    return;
  }
  clearChildren(list);
  safe.forEach((row) => {
    const li = statsEl("li", "stats-rank-row");
    li.appendChild(statsEl("span", "stats-rank-name", toSafeString(row.name, "Unknown product")));
    li.appendChild(statsEl("span", "stats-rank-value", describe(row)));
    list.appendChild(li);
  });
}

function renderStatsSearches(rows) {
  const body = document.getElementById("stats-searches-body");
  if (!body) return;
  clearChildren(body);
  const safe = Array.isArray(rows) ? rows : [];
  if (!safe.length) {
    const tr = document.createElement("tr");
    const td = statsEl("td", "stats-empty", "No searches without results in this period.");
    td.colSpan = 4;
    tr.appendChild(td);
    body.appendChild(tr);
    return;
  }
  safe.forEach((row) => {
    const tr = document.createElement("tr");
    tr.appendChild(statsEl("td", "stats-search-term", toSafeString(row.term)));
    tr.appendChild(statsEl("td", "", formatStatsCount(row.times)));
    tr.appendChild(statsEl("td", "", formatStatsCount(row.people)));
    const seen = new Date(row.last_seen);
    tr.appendChild(statsEl("td", "", Number.isNaN(seen.getTime()) ? "-" : seen.toLocaleDateString("en-GB", { day: "numeric", month: "short" })));
    body.appendChild(tr);
  });
}

function renderStatsShares(id, counts, labels) {
  const list = document.getElementById(id);
  const entries = Object.entries(counts && typeof counts === "object" ? counts : {})
    .map(([key, value]) => ({ key, value: Number(value) || 0 }))
    .filter((e) => e.value > 0);
  const total = entries.reduce((sum, e) => sum + e.value, 0);
  if (!total) {
    renderStatsEmpty(list, "No visitors in this period yet.");
    return;
  }
  // Fixed order (labels' order), "not recorded" last, so rows don't jump around.
  const order = Object.keys(labels);
  entries.sort((a, b) => {
    const ai = order.indexOf(a.key) === -1 ? 99 : order.indexOf(a.key);
    const bi = order.indexOf(b.key) === -1 ? 99 : order.indexOf(b.key);
    return ai - bi;
  });
  renderStatsBars(
    list,
    entries.map((e) => ({
      label: labels[e.key] || e.key,
      value: e.value,
      valueText: `${formatStatsCount(e.value)} (${statsPercent(e.value, total)}%)`,
    })),
    total,
  );
}

function renderStoreStats(stats = {}) {
  const totals = stats.totals || {};
  setStatText("stat-visitors", formatStatsCount(totals.visitors));
  setStatText("stat-page-views", formatStatsCount(totals.page_views));
  setStatText("stat-orders-sent", formatStatsCount(totals.orders_sent));
  setStatText("stat-order-value", formatStatsMoney(totals.order_value || 0));
  setStatText("stat-avg-order", formatStatsMoney(totals.avg_order_value || 0));
  renderStatsDailyChart(stats.daily);
  renderStatsFunnel(stats.funnel);
  renderStatsRankList("stats-top-viewed", stats.top_viewed, (r) =>
    `${formatStatsCount(r.people)} ${Number(r.people) === 1 ? "person" : "people"} · ${formatStatsCount(r.views)} views`);
  renderStatsRankList("stats-top-added", stats.top_added, (r) =>
    `${formatStatsCount(r.people)} ${Number(r.people) === 1 ? "person" : "people"} · ${formatStatsCount(r.quantity)} added`);
  renderStatsSearches(stats.no_result_searches);
  renderStatsShares("stats-sources", stats.sources, STATS_SOURCE_LABELS);
  renderStatsShares("stats-devices", stats.devices, STATS_DEVICE_LABELS);
}

/* ---------- This device / excluded devices ---------- */

// localStorage keys shared with the storefront (script.js trackSiteEvent).
// toke_bakes_stats_session_id already existed; toke_bakes_stats_opt_out is new:
// "1" = don't log this device, "0" = the owner chose to count it.
const STATS_OPT_OUT_KEY = "toke_bakes_stats_opt_out";
const STATS_SESSION_ID_KEY = "toke_bakes_stats_session_id";
const STATS_EXCLUDED_ENDPOINT = "/rest/v1/stats_excluded_sessions";

function readStatsOptOut() {
  try {
    return localStorage.getItem(STATS_OPT_OUT_KEY);
  } catch {
    return null;
  }
}

function writeStatsOptOut(value) {
  try {
    localStorage.setItem(STATS_OPT_OUT_KEY, value);
  } catch {}
}

function readStatsSessionId() {
  try {
    const id = toSafeString(localStorage.getItem(STATS_SESSION_ID_KEY));
    return /^[A-Za-z0-9-]{8,64}$/.test(id) ? id : "";
  } catch {
    return "";
  }
}

function describeThisDevice() {
  const ua = toSafeString(navigator.userAgent);
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iPhone/iPad"
    : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "device";
  const day = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `${browser} on ${os}, admin since ${day}`.slice(0, 60);
}

// Signing in stops this device being counted (unless the owner chose to
// count it) and hides its past visits. Quiet: the table may not exist yet.
async function excludeThisDeviceFromStats({ auto = false } = {}) {
  if (auto && readStatsOptOut() === "0") return false;
  writeStatsOptOut("1");
  const sessionId = readStatsSessionId();
  if (!sessionId) return true;
  try {
    await secureRequest(
      `${STATS_EXCLUDED_ENDPOINT}?on_conflict=session_id`,
      "POST",
      { session_id: sessionId, label: describeThisDevice() },
      {
        authRequired: true,
        suppressNotifications: true,
        retries: 1,
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      },
    );
    return true;
  } catch (error) {
    debugWarn("Could not exclude this device from stats:", error);
    return false;
  }
}

async function countThisDeviceInStats() {
  writeStatsOptOut("0");
  const sessionId = readStatsSessionId();
  if (!sessionId) return true;
  await secureRequest(
    `${STATS_EXCLUDED_ENDPOINT}?session_id=eq.${encodeURIComponent(sessionId)}`,
    "DELETE",
    null,
    { authRequired: true, suppressNotifications: true, headers: { Prefer: "return=minimal" } },
  );
  return true;
}

function renderThisDeviceControls() {
  const box = document.getElementById("stats-count-this-device");
  const status = document.getElementById("stats-this-device-status");
  const optOut = readStatsOptOut();
  if (box) box.checked = optOut === "0";
  if (status) {
    status.textContent = optOut === "0"
      ? "This device is counted like a customer."
      : "This device is not counted.";
  }
}

async function loadExcludedDevices() {
  const list = document.getElementById("stats-excluded-list");
  if (!list) return;
  try {
    const rows = await secureRequest(
      `${STATS_EXCLUDED_ENDPOINT}?select=session_id,label,created_at&order=created_at.desc`,
      "GET",
      null,
      { authRequired: true, suppressNotifications: true, retries: 1 },
    );
    renderExcludedDevices(Array.isArray(rows) ? rows : []);
  } catch (error) {
    renderStatsEmpty(
      list,
      Number(error?.status) === 404
        ? "Available once supabase-stats-v2.sql has been run."
        : "Couldn't load the list. Try Refresh Stats.",
    );
  }
}

function renderExcludedDevices(rows) {
  const list = document.getElementById("stats-excluded-list");
  if (!list) return;
  if (!rows.length) {
    renderStatsEmpty(list, "None yet.");
    return;
  }
  clearChildren(list);
  const mine = readStatsSessionId();
  rows.forEach((row) => {
    const li = statsEl("li", "stats-excluded-row");
    const text = statsEl("span", "stats-excluded-label", toSafeString(row.label, "Unnamed device"));
    if (row.session_id === mine) text.appendChild(statsEl("strong", "stats-excluded-mine", " (this device)"));
    li.appendChild(text);
    const remove = statsEl("button", "btn btn-secondary", "Count again");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        if (row.session_id === mine) {
          await countThisDeviceInStats();
        } else {
          await secureRequest(
            `${STATS_EXCLUDED_ENDPOINT}?session_id=eq.${encodeURIComponent(row.session_id)}`,
            "DELETE",
            null,
            { authRequired: true, suppressNotifications: true, headers: { Prefer: "return=minimal" } },
          );
        }
        renderThisDeviceControls();
        await loadStatsPanel(true);
      } catch (error) {
        remove.disabled = false;
        showNotification("Couldn't change that device. Please try again.", "error");
      }
    });
    li.appendChild(remove);
    list.appendChild(li);
  });
}

function initStatsDeviceControls() {
  const box = document.getElementById("stats-count-this-device");
  if (box && !box.dataset.bound) {
    box.dataset.bound = "true";
    box.addEventListener("change", async () => {
      box.disabled = true;
      try {
        if (box.checked) await countThisDeviceInStats();
        else await excludeThisDeviceFromStats();
        showNotification(
          box.checked ? "This device is counted again." : "This device is no longer counted.",
          "success",
        );
        await loadStatsPanel(true);
      } catch (error) {
        showNotification("Couldn't change this setting. Please try again.", "error");
      } finally {
        box.disabled = false;
        renderThisDeviceControls();
      }
    });
  }

  const form = document.getElementById("storage-limit-form");
  if (form && !form.dataset.bound) {
    form.dataset.bound = "true";
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = document.getElementById("storage-limit-input");
      const mb = Math.floor(Number(input?.value));
      if (!Number.isFinite(mb) || mb < 50 || mb > 1000000) {
        showNotification("Enter a plan limit between 50 and 1000000 MB.", "warning");
        return;
      }
      try {
        await secureRequest(STATS_ENDPOINTS.setStorageLimit, "POST", { p_mb: mb }, {
          authRequired: true,
          suppressNotifications: true,
        });
        storagePlanLimitMb = mb;
        await updateStorageUsage();
        showNotification("Plan limit saved.", "success");
      } catch (error) {
        showNotification(
          Number(error?.status) === 404
            ? "Run supabase-storage-usage.sql first."
            : "Couldn't save the plan limit.",
          "error",
        );
      }
    });
  }
  renderThisDeviceControls();
}

function queueStatsPanelRefresh(delayMs = 900) {
  if (statsPanelState.refreshTimer) {
    clearTimeout(statsPanelState.refreshTimer);
  }

  statsPanelState.refreshTimer = setTimeout(() => {
    statsPanelState.refreshTimer = null;
    const statsTab = document.getElementById("stats-tab");
    if (statsTab?.classList.contains("active")) {
      Promise.resolve(loadStatsPanel(true)).catch((error) => {
        console.error("Stats auto-refresh failed:", error);
      });
    } else {
      loadedAdminTabs.delete("stats");
    }
  }, delayMs);
}

async function loadStatsPanel(force = false) {
  const statsTab = document.getElementById("stats-tab");
  if (!statsTab) return;

  const days = getSelectedStatsDays();
  if (
    !force &&
    loadedAdminTabs.has("stats") &&
    statsPanelState.lastLoadedDays === days
  ) {
    return;
  }

  if (statsPanelState.refreshing) return;
  statsPanelState.refreshing = true;
  recordAdminLog("stats", force ? "Refreshing stats panel" : "Loading stats panel");
  initStatsDeviceControls();

  const refreshBtn = document.getElementById("refresh-stats-btn");
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.setAttribute("aria-busy", "true");
  }

  setStatsStatus("Loading stats...");
  // Order cards (scripts/admin-orders.js, get_order_stats): independent.
  Promise.resolve(window.TBAdminOrders?.loadStats(days)).catch(() => {});
  const requestOptions = {
    authRequired: true,
    suppressNotifications: true,
    timeout: 22000,
  };

  try {
    const [storeResult, countsResult] = await Promise.allSettled([
      secureRequest(STATS_ENDPOINTS.store, "POST", { p_days: days }, requestOptions),
      secureRequest(STATS_ENDPOINTS.counts, "POST", { p_days: days }, requestOptions),
    ]);

    const countsRows =
      countsResult.status === "fulfilled"
        ? Array.isArray(countsResult.value)
          ? countsResult.value
          : countsResult.value
            ? [countsResult.value]
            : []
        : [];
    const countsRow = countsRows[0] || {};
    renderStatsCountsRow(countsRow);

    statsPanelState.lastLoadedDays = days;
    statsPanelState.lastRefreshAt = Date.now();
    loadedAdminTabs.add("stats");
    setStatsLastUpdated(statsPanelState.lastRefreshAt);

    if (storeResult.status === "fulfilled" && storeResult.value) {
      const stats = Array.isArray(storeResult.value) ? storeResult.value[0] : storeResult.value;
      renderStoreStats(stats || {});
      const range = stats?.range || {};
      setStatsStatus(
        range.from && range.to
          ? `Showing ${formatStatsDay(range.from, { day: "numeric", month: "short", year: "numeric" })} to ${formatStatsDay(range.to, { day: "numeric", month: "short", year: "numeric" })} (Lagos time).`
          : `Showing the last ${days} days.`,
      );
      recordAdminLog("stats", "Stats refreshed", { days });
    } else {
      const error = storeResult.reason;
      renderStoreStats({});
      setStatsStatus(
        Number(error?.status) === 404
          ? "These stats need a one-time database update: run supabase/applied/supabase-stats-v2.sql in Supabase."
          : "Couldn't load the stats. Check the connection and press Refresh Stats.",
        true,
      );
    }

    await Promise.allSettled([
      loadExcludedDevices(),
      renderStorageBreakdown(lastStorageUsage),
      loadDebugStatePanel(countsRow),
    ]);
  } catch (error) {
    console.error("Failed to load stats panel:", error);
    setStatsStatus("Couldn't load the stats. Press Refresh Stats to try again.", true);
  } finally {
    statsPanelState.refreshing = false;
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.removeAttribute("aria-busy");
    }
  }
}

function getActiveAdminTabId() {
  return (
    document.querySelector(".admin-tab.active")?.dataset?.tab || "menu"
  );
}

async function refreshAdminUiFromSync(changeType = "all", payload = {}) {
  if (!currentAdmin) return false;
  recordAdminLog("sync", "Applying synced admin refresh", {
    changeType,
    version: Number(payload?.contentVersion || 0),
  });
  const dashboard = document.getElementById("admin-dashboard");
  if (!dashboard || dashboard.style.display === "none") {
    return false;
  }

  const normalizedType = normalizeChangeType(changeType || "all");
  const activeTab = getActiveAdminTabId();

  clearDataCache();
  resetLoadedTabs();
  adminCategoryState.loadedAt = 0;
  queueStatsPanelRefresh(320);

  const tasks = [];

  if (normalizedType === "all") {
    tasks.push(loadAdminTabData(activeTab, true));
    tasks.push(updateItemCounts());
    tasks.push(loadStatsPanel(true));
  } else {
    if (normalizedType === "menu") {
      if (activeTab === "menu") tasks.push(renderMenuItems(true));
      if (activeTab === "categories") tasks.push(loadAdminTabData("categories", true));
    }
    if (normalizedType === "carousel" && activeTab === "carousel") {
      tasks.push(renderCarouselItems(true));
    }
    if (normalizedType === "theme") {
      tasks.push(
        Promise.resolve(
          window.ThemeManager &&
            typeof window.ThemeManager.checkForThemeUpdates === "function"
            ? window.ThemeManager.checkForThemeUpdates(true)
            : null,
        ),
      );
    }
    tasks.push(updateItemCounts());
    if (activeTab === "stats") tasks.push(loadStatsPanel(true));
  }

  if (tasks.length) {
    await Promise.allSettled(tasks);
  }

  if (normalizedType === "all" && payload?.forcedGlobalRefresh) {
    showNotification("Global refresh applied. Sync complete.", "success");
  } else if (dataSync.isOwnContentVersion(payload?.contentVersion)) {
    // This tab's own save coming back: refreshed quietly.
  } else if (normalizedType === "all") {
    // An ordinary save of site-wide content (Content / Home page tabs).
    showNotification("Admin synced latest changes.", "info");
  } else {
    showNotification("Admin synced latest changes.", "info");
  }
  return true;
}

async function runGlobalRefreshFromStats() {
  const globalRefreshBtn = document.getElementById("global-refresh-btn");
  const actionResult = await runAdminAction({
    actionKey: "global-refresh",
    controls: [globalRefreshBtn].filter(Boolean),
    progressTitle: "Publishing global refresh",
    progressText: "Preparing global sync signal...",
    task: async (progress) => {
      setStatsStatus("Publishing global refresh signal...");

      const baselineSignal = await fetchServerUpdateSignal();
      const baselineVersion = Number(baselineSignal?.contentVersion || 0) || 0;

      setAdminCrudProgress(20, "Clearing local caches...");
      await Promise.allSettled([
        clearThemeCachesSafely(),
        clearAppCachesSafely(),
      ]);

      setAdminCrudProgress(46, "Bumping global content version...");
      let contentVersion = await ensureContentVersionAfterWrite(
        baselineVersion,
        "all",
        true,
        true,
      );
      const verifiedSignal = await fetchServerUpdateSignal();
      if (
        Number.isFinite(verifiedSignal?.contentVersion) &&
        verifiedSignal.contentVersion > contentVersion
      ) {
        contentVersion = verifiedSignal.contentVersion;
      }

      setAdminCrudProgress(68, "Broadcasting update across clients...");
      dataSync.notifyDataChanged("sync", "all", {
        source: "admin-global-refresh",
        forcedGlobalRefresh: true,
        contentVersion,
      });

      if (
        window.TokeUpdateSync &&
        typeof window.TokeUpdateSync.requestServerCheck === "function"
      ) {
        await window.TokeUpdateSync.requestServerCheck(
          "admin-global-refresh",
          true,
        );
      }

      setAdminCrudProgress(82, "Refreshing admin snapshots...");
      clearDataCache();
      markPublicContentCacheDirty();
      resetLoadedTabs();
      await Promise.allSettled([updateItemCounts(), loadStatsPanel(true)]);

      progress.complete("Global refresh published");
      return contentVersion;
    },
  });

  if (actionResult.ok) {
    const versionLabel = Number.isFinite(actionResult.value)
      ? `v${actionResult.value}`
      : "latest version";
    setStatsStatus(
      `Global refresh published (${versionLabel}). Open shop pages pick it up within about 35 seconds (at once when a tab is brought back to the front).`,
    );
    showNotification(`Global refresh sent (${versionLabel}).`, "success");
    // Short cooldown (R-1): a second press right after a successful one
    // would make every open shop refresh twice.
    if (globalRefreshBtn) {
      const label = Array.from(globalRefreshBtn.childNodes);
      globalRefreshBtn.disabled = true;
      globalRefreshBtn.textContent = "Sent \u2713";
      setTimeout(() => {
        globalRefreshBtn.replaceChildren(...label);
        globalRefreshBtn.disabled = false;
      }, 5000);
    }
    return;
  }

  if (actionResult.skipped) return;

  recordAdminError("sync", "Global refresh action failed", {
    message: actionResult.error?.message || "",
  });
  const failReason = toSafeString(actionResult.error?.message).trim();
  setStatsStatus(
    `Global refresh failed. ${failReason || "Check diagnostics."}`,
    true,
  );
  showNotification("Global refresh failed.", "error");
}

function formatDebugDate(value) {
  if (!value) return "-";
  const date = new Date(Number(value) || value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

function setDebugValue(elementId, value) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = toSafeString(value, "-");
}

function setDebugStatusLine(message, isError = false) {
  const el = document.getElementById("debug-status-line");
  if (!el) return;
  el.textContent = message;
  el.style.color = isError ? "#c62828" : "var(--text-light)";
}

async function sendMessageToServiceWorker(worker, message, timeoutMs = 1500) {
  if (!worker || typeof MessageChannel === "undefined") return null;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      finish(event?.data || null);
    };
    try {
      worker.postMessage(message, [channel.port2]);
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

async function getServiceWorkerDebugSnapshot() {
  const snapshot = {
    supported: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    registered: false,
    controlling: false,
    version: "-",
    cacheNames: [],
    lastUpdateDetectedAt: 0,
  };
  if (!snapshot.supported) return snapshot;

  try {
    snapshot.controlling = Boolean(navigator.serviceWorker.controller);
    const registration = await navigator.serviceWorker.getRegistration();
    snapshot.registered = Boolean(registration);
    const worker =
      navigator.serviceWorker.controller ||
      registration?.active ||
      registration?.waiting ||
      registration?.installing ||
      null;

    const statusResp = await sendMessageToServiceWorker(worker, {
      type: "GET_SW_STATUS",
    });
    if (statusResp?.ok) {
      snapshot.version = statusResp.version || "-";
      snapshot.cacheNames = Array.isArray(statusResp.cacheNames)
        ? statusResp.cacheNames
        : [];
    }
  } catch (error) {
    recordAdminError("sw", "Failed to inspect service worker", {
      message: error?.message || "",
    });
  }

  try {
    snapshot.lastUpdateDetectedAt =
      Number(localStorage.getItem(SW_LAST_UPDATE_KEY) || "0") || 0;
  } catch {}

  return snapshot;
}

async function getCacheHealthSnapshot() {
  const snapshot = {
    names: [],
    totalEntries: 0,
    counts: [],
  };
  if (typeof caches === "undefined") return snapshot;
  try {
    const names = await caches.keys();
    snapshot.names = names;
    for (const name of names) {
      const cache = await caches.open(name);
      const entries = await cache.keys();
      snapshot.counts.push({ name, count: entries.length });
      snapshot.totalEntries += entries.length;
    }
  } catch (error) {
    recordAdminError("cache", "Failed to inspect cache storage", {
      message: error?.message || "",
    });
  }
  return snapshot;
}

async function fetchAdminUpdateSignal() {
  try {
    const result = await secureRequest(
      "/rest/v1/rpc/get_update_signal",
      "POST",
      {},
      { authRequired: true, suppressNotifications: true },
    );
    return parseUpdateSignalPayload(result);
  } catch {
    return {
      contentVersion: getStoredContentVersion(),
      lastChangeType: getStoredLastChangeType(),
      updatedAtTs: 0,
    };
  }
}

async function fetchAdminStateSnapshot() {
  try {
    return await secureRequest(
      "/rest/v1/rpc/get_site_state_snapshot",
      "POST",
      {},
      { authRequired: true, suppressNotifications: true },
    );
  } catch {
    return null;
  }
}

function renderDebugErrorLog() {
  const body = document.getElementById("debug-errors-body");
  if (!body) return;
  const rows = adminDiagnosticsState.errors.slice(0, ADMIN_ERROR_LOG_LIMIT);
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="3">No recent errors.</td></tr>';
    return;
  }
  body.innerHTML = rows
    .map(
      (entry) => `
        <tr>
          <td>${escapeHtml(formatDebugDate(entry.ts))}</td>
          <td>${escapeHtml(entry.type)}</td>
          <td>${escapeHtml(entry.message)}</td>
        </tr>
      `,
    )
    .join("");
}

function renderDebugMetricsRows(rows = []) {
  const body = document.getElementById("debug-metrics-body");
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="2">No diagnostics yet.</td></tr>';
    return;
  }
  body.innerHTML = rows
    .map(
      (row) => `
        <tr>
          <td>${escapeHtml(toSafeString(row.label))}</td>
          <td>${escapeHtml(toSafeString(row.value))}</td>
        </tr>
      `,
    )
    .join("");
}

function renderDebugActivityLog() {
  const body = document.getElementById("debug-logs-body");
  if (!body) return;
  const rows = adminDiagnosticsState.logs.slice(0, ADMIN_ACTIVITY_LOG_LIMIT);
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="3">No activity yet.</td></tr>';
    return;
  }

  body.innerHTML = rows
    .map(
      (row) => `
        <tr>
          <td>${escapeHtml(formatDebugDate(row.ts))}</td>
          <td>${escapeHtml(row.type)}</td>
          <td>${escapeHtml(row.message)}</td>
        </tr>
      `,
    )
    .join("");
}

function clearAdminDiagnosticsLogs() {
  adminDiagnosticsState.logs = [];
  adminDiagnosticsState.errors = [];
  renderDebugActivityLog();
  renderDebugErrorLog();
  setDebugStatusLine("Diagnostics logs cleared.");
}

async function loadDebugStatePanel(countsRow = {}) {
  setDebugStatusLine("Collecting diagnostics...");
  try {
    const [signal, rawStateSnapshot, swSnapshot, cacheSnapshot, dbTheme] =
      await Promise.all([
        fetchAdminUpdateSignal(),
        fetchAdminStateSnapshot(),
        getServiceWorkerDebugSnapshot(),
        getCacheHealthSnapshot(),
        window.ThemeManager &&
        typeof window.ThemeManager.fetchActiveThemeFromDatabase === "function"
          ? window.ThemeManager.fetchActiveThemeFromDatabase(true).catch(
              () => null,
            )
          : Promise.resolve(null),
      ]);
    const stateSnapshot = Array.isArray(rawStateSnapshot)
      ? rawStateSnapshot[0] || null
      : rawStateSnapshot;

    const syncStatus =
      window.TokeUpdateSync &&
      typeof window.TokeUpdateSync.getStatus === "function"
        ? window.TokeUpdateSync.getStatus()
        : null;
    const localVersion = getStoredContentVersion();
    const localChangeType = getStoredLastChangeType();
    const lastSyncCheck =
      Number(localStorage.getItem(LAST_SYNC_CHECK_STORAGE_KEY) || "0") || 0;
    const lastAppliedThemeTs = Math.max(
      Number(
        localStorage.getItem("toke_bakes_global_theme_updated_at") || "0",
      ) || 0,
      Number(localStorage.getItem("toke_bakes_theme_last_update") || "0") || 0,
    );

    const localThemePath =
      window.ThemeManager?.currentTheme ||
      localStorage.getItem("toke_bakes_global_theme_css") ||
      localStorage.getItem("toke_bakes_css_theme") ||
      "styles/style.css";
    const themePath = dbTheme?.css_file || localThemePath;
    const themeLabel =
      dbTheme?.theme_name ||
      window.ThemeManager?.getThemeName?.(themePath) ||
      themePath;

    setDebugValue("debug-active-theme", themeLabel);
    setDebugValue("debug-theme-path", themePath);
    setDebugValue("debug-content-version", String(signal?.contentVersion || 0));
    setDebugValue("debug-last-change-type", signal?.lastChangeType || "all");
    setDebugValue(
      "debug-sync-mode",
      syncStatus
        ? `${syncStatus.mode} (${syncStatus.status}${
            syncStatus.isLeader ? `, realtime ${syncStatus.realtimeState || "off"}` : ", follower tab"
          })`
        : "fallback",
    );
    setDebugValue(
      "debug-poll-interval",
      syncStatus?.pollIntervalMs ? `${syncStatus.pollIntervalMs}ms` : "-",
    );
    setDebugValue("debug-last-sync-check", formatDebugDate(lastSyncCheck));
    setDebugValue(
      "debug-sw-status",
      // R-1: the site has no service worker. An old one still registered
      // here is the retirement stub on its way out (it unregisters itself).
      !swSnapshot.supported || !swSnapshot.registered
        ? "retired (none registered)"
        : `retiring: old worker still registered / ${
            swSnapshot.controlling ? "controlling" : "not-controlling"
          }`,
    );
    setDebugValue(
      "debug-sw-version",
      swSnapshot.registered
        ? `${swSnapshot.version} | ${swSnapshot.cacheNames.length} caches`
        : "retired",
    );
    setDebugValue(
      "debug-sw-update-time",
      formatDebugDate(swSnapshot.lastUpdateDetectedAt),
    );
    setDebugValue(
      "debug-local-version",
      `${localVersion} (${localChangeType})`,
    );

    const mismatchFlags = [];
    if (localVersion !== Number(signal?.contentVersion || 0)) {
      mismatchFlags.push("version");
    }
    if (
      normalizeChangeType(localChangeType) !==
      normalizeChangeType(signal?.lastChangeType)
    ) {
      mismatchFlags.push("change-type");
    }
    if (
      dbTheme?.css_file &&
      localThemePath &&
      dbTheme.css_file !== localThemePath
    ) {
      mismatchFlags.push("theme");
    }
    setDebugValue(
      "debug-mismatch-flags",
      mismatchFlags.length ? mismatchFlags.join(", ") : "None",
    );

    const cacheBreakdown = cacheSnapshot.counts.length
      ? cacheSnapshot.counts
          .map((entry) => `${entry.name}: ${entry.count}`)
          .join(" | ")
      : "None";
    const signalUpdatedAt =
      signal?.updatedAtTs && Number(signal.updatedAtTs) > 0
        ? formatDebugDate(signal.updatedAtTs)
        : "-";
    const snapshotLastUpdated =
      stateSnapshot?.last_updated_at ||
      stateSnapshot?.site_last_updated_at ||
      signalUpdatedAt;
    const metricsRows = [
      {
        label: "Menu/Carousel totals",
        value: `${countsRow?.menu_items_total || 0} / ${
          countsRow?.carousel_items_total || 0
        }`,
      },
      {
        label: "Signal updated at",
        value: signalUpdatedAt,
      },
      {
        label: "Last table update (snapshot)",
        value: snapshotLastUpdated,
      },
      {
        label: "Menu/Featured table updated",
        value: `${formatDebugDate(stateSnapshot?.menu_last_updated_at)} / ${formatDebugDate(
          stateSnapshot?.featured_last_updated_at,
        )}`,
      },
      {
        label: "Carousel updated",
        value: formatDebugDate(stateSnapshot?.carousel_last_updated_at),
      },
      {
        label: "Theme/Options updated",
        value: `${formatDebugDate(stateSnapshot?.themes_last_updated_at)} / ${formatDebugDate(
          stateSnapshot?.options_last_updated_at,
        )}`,
      },
      {
        label: "Sync bus leader",
        value: syncStatus ? String(Boolean(syncStatus.isLeader)) : "-",
      },
      {
        label: "Sync bus last successful check",
        value: syncStatus?.lastServerCheckOkAt
          ? formatDebugDate(syncStatus.lastServerCheckOkAt)
          : "-",
      },
      {
        label: "Cache names",
        value: cacheSnapshot.names.length
          ? cacheSnapshot.names.join(", ")
          : "None",
      },
      {
        label: "Cache entry breakdown",
        value: cacheBreakdown,
      },
      {
        label: "Approx cache entries",
        value: `${cacheSnapshot.totalEntries}`,
      },
      {
        label: "Last applied theme snapshot",
        value: formatDebugDate(lastAppliedThemeTs),
      },
      {
        label: "Last cache purge",
        value: formatDebugDate(adminDiagnosticsState.lastCachePurgeAt),
      },
    ];
    renderDebugMetricsRows(metricsRows);
    renderDebugActivityLog();
    renderDebugErrorLog();
    setDebugStatusLine(
      `Diagnostics refreshed at ${new Date().toLocaleTimeString()}.`,
    );
  } catch (error) {
    recordAdminError("debug", "Failed to load diagnostics panel", {
      message: error?.message || "",
    });
    renderDebugActivityLog();
    renderDebugErrorLog();
    setDebugStatusLine("Failed to load diagnostics.", true);
  }
}

/* ================== MODERN CONFIRMATION DIALOG SYSTEM ================== */

class ModernConfirmationDialog {
  constructor() {
    this.dialogId = "modern-confirmation-dialog";
    this.init();
  }

  init() {
    if (!document.getElementById(this.dialogId)) {
      this.createDialog();
    }
  }

  createDialog() {
    const dialogHTML = `
      <div id="${this.dialogId}" class="confirmation-dialog" aria-hidden="true">
        <div class="confirmation-content" role="dialog" aria-modal="true" aria-labelledby="confirmation-title">
          <div class="confirmation-header">
            <i class="fas fa-exclamation-triangle"></i>
            <h3 id="confirmation-title">Confirm Deletion</h3>
            <p>Are you sure you want to delete this item?</p>
          </div>
          <div class="confirmation-body">
            <div id="confirmation-details"></div>
          </div>
          <div class="confirmation-actions">
            <button id="confirm-cancel" class="btn-confirm-cancel">
              <i class="fas fa-times"></i> Cancel
            </button>
            <button id="confirm-delete" class="btn-confirm-delete">
              <i class="fas fa-trash"></i> Delete
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML("beforeend", dialogHTML);
  }

  show(itemDetails) {
    return new Promise((resolve) => {
      const dialog = document.getElementById(this.dialogId);
      const detailsEl = document.getElementById("confirmation-details");
      const cancelBtn = document.getElementById("confirm-cancel");
      const deleteBtn = document.getElementById("confirm-delete");
      const titleEl = document.getElementById("confirmation-title");

      // Set dialog content based on item type
      let itemType = "Item";
      if (itemDetails.type === "featured") itemType = "Featured Item";
      if (itemDetails.type === "menu") itemType = "Menu Item";
      if (itemDetails.type === "carousel") itemType = "Carousel Image"; // Added

      titleEl.textContent = `Delete ${itemType}`;

      const detailsHTML = `
        <p>This action cannot be undone. The following ${itemType.toLowerCase()} will be permanently deleted:</p>
        <div class="confirmation-item">
          <h4>${escapeHtml(itemDetails.title)}</h4>
          ${
            itemDetails.description
              ? `<p>${escapeHtml(itemDetails.description)}</p>`
              : ""
          }
          ${
            itemDetails.price
              ? `<p><strong>Price:</strong> ₦${formatPrice(
                  itemDetails.price,
                )}</p>`
              : ""
          }
          ${
            itemDetails.created
              ? `<p><small>Created: ${new Date(
                  itemDetails.created,
                ).toLocaleDateString()}</small></p>`
              : ""
          }
        </div>
        <p><strong>Warning:</strong> This will permanently remove this item from your database.</p>
      `;

      detailsEl.innerHTML = detailsHTML;

      // Show dialog
      dialog.classList.add("active");
      dialog.setAttribute("aria-hidden", "false");
      deleteBtn.focus();

      // Handle escape key
      const handleEscape = (e) => {
        if (e.key === "Escape") {
          dialog.classList.remove("active");
          dialog.setAttribute("aria-hidden", "true");
          resolve(false);
          document.removeEventListener("keydown", handleEscape);
        }
      };

      document.addEventListener("keydown", handleEscape);

      // Button event handlers
      const handleCancel = () => {
        dialog.classList.remove("active");
        dialog.setAttribute("aria-hidden", "true");
        resolve(false);
        cleanup();
      };

      const handleDelete = () => {
        dialog.classList.remove("active");
        dialog.setAttribute("aria-hidden", "true");
        resolve(true);
        cleanup();
      };

      const cleanup = () => {
        cancelBtn.removeEventListener("click", handleCancel);
        deleteBtn.removeEventListener("click", handleDelete);
        document.removeEventListener("keydown", handleEscape);
      };

      cancelBtn.addEventListener("click", handleCancel, { once: true });
      deleteBtn.addEventListener("click", handleDelete, { once: true });
    });
  }
}

// Initialize the modern confirmation dialog system
const confirmationDialog = new ModernConfirmationDialog();

// Helper function to get item details
async function getItemDetails(itemId, itemType) {
  const cachedItem = getCachedItemForType(itemType, itemId);
  if (cachedItem) {
    return buildItemDetailsFromRecord(itemType, cachedItem);
  }

  try {
    const endpoint = getEndpointForType(itemType) || API_ENDPOINTS.FEATURED;
    const item = await loadDataFromSupabase(endpoint, itemId, true);

    if (item) {
      return buildItemDetailsFromRecord(itemType, item);
    }
  } catch (error) {
    console.error("Error fetching item details:", error);
  }

  return {
    id: itemId,
    title: itemType === "carousel" ? "Carousel Image" : "Unknown Item",
    description: "",
    type: itemType,
  };
}

// Price formatting: whole naira, rounded (not truncated), thousands
// separated, e.g. 28500 -> "28,500". Callers prefix the naira sign with no
// space: `₦${formatPrice(x)}`. Same rule as the storefront's formatPrice.
function formatPrice(num) {
  const amount = Number(num);
  const safe = Number.isFinite(amount) ? amount : 0;
  return Math.round(safe).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

function toMoney(value, fallback = 0) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return fallback;
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function parseDisplayOrderValue(value, fallback = 0) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  const safeFallback = Number.parseInt(fallback, 10);
  return Number.isFinite(safeFallback) && safeFallback >= 0 ? safeFallback : 0;
}

function parseRecordBoolean(value, fallback = false) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  return fallback;
}

function attachImagePreviewHandler(imageFieldId, previewContainerId) {
  const imageField = document.getElementById(imageFieldId);
  const previewContainer = document.getElementById(previewContainerId);
  if (!imageField || !previewContainer) return;

  imageField.addEventListener("change", (event) => {
    const file = event.target.files?.[0] || null;
    if (!file) {
      previewContainer.innerHTML = "";
      return;
    }
    if (isHeicImageFile(file)) {
      previewContainer.innerHTML = "";
      showHeicPhotoMessage();
      return;
    }
    if (!file.type.startsWith("image/")) {
      previewContainer.innerHTML = "";
      showNotification("Please select a valid image file.", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result || "";
      previewContainer.innerHTML = `
        <img src="${result}" alt="Selected image preview" style="max-height: 150px; border-radius: 8px;" decoding="async" />
      `;
    };
    reader.onerror = () => {
      previewContainer.innerHTML = "";
      showNotification("Unable to preview selected image.", "error");
    };
    reader.readAsDataURL(file);
  });
}

function compareRecordsByDisplayOrder(a, b) {
  const aOrder = parseDisplayOrderValue(a?.display_order, 0);
  const bOrder = parseDisplayOrderValue(b?.display_order, 0);
  if (aOrder !== bOrder) return aOrder - bOrder;

  const aCreated = Date.parse(a?.created_at || "") || 0;
  const bCreated = Date.parse(b?.created_at || "") || 0;
  if (aCreated !== bCreated) return bCreated - aCreated;

  return String(a?.id || "").localeCompare(String(b?.id || ""));
}

async function withPreservedScroll(task) {
  if (typeof task !== "function") return null;
  const x = window.scrollX || 0;
  const y = window.scrollY || 0;
  const result = await task();
  try {
    window.scrollTo({ left: x, top: y, behavior: "auto" });
  } catch {
    window.scrollTo(x, y);
  }
  return result;
}

function getAdminListContainer(itemType) {
  const selectors = {
    featured: "featured-items-list",
    menu: "menu-items-list",
    carousel: "carousel-admin-grid",
  };
  return document.getElementById(selectors[itemType] || "");
}

function buildMenuAdminCardElement(item = {}) {
  const id = toSafeString(item.id).trim();
  if (!id) return null;
  const imgSrc = resolveImageForDisplay(
    resolveRecordImage(item),
    ADMIN_IMAGE_PLACEHOLDERS.menu,
  );
  const title = toSafeString(item.title, "Menu Item");
  const description = toSafeString(item.description);
  const orderValue = parseDisplayOrderValue(item.display_order, 0);
  const priceValue = toMoney(item.price, 0);
  const card = document.createElement("div");
  card.className = "item-card";
  card.dataset.id = id;
  card.dataset.order = String(orderValue);
  card.dataset.item = title;
  card.dataset.price = String(priceValue);

  // createElement + listeners (security round): the old innerHTML used
  // inline onclick/onerror attributes, which the Content-Security-Policy
  // blocks, and put the image URL into src unescaped.
  const img = document.createElement("img");
  img.className = "item-card-img";
  img.src = imgSrc;
  img.alt = title;
  img.loading = "lazy";
  img.decoding = "async";
  img.addEventListener(
    "error",
    () => {
      img.src = ADMIN_IMAGE_PLACEHOLDERS.menu;
    },
    { once: true },
  );

  const content = document.createElement("div");
  content.className = "item-card-content";
  const heading = document.createElement("h3");
  heading.className = "item-card-title";
  heading.textContent = title;
  const desc = document.createElement("p");
  desc.className = "item-card-desc";
  desc.textContent = description;

  const actions = document.createElement("div");
  actions.className = "item-card-actions";
  const addAction = (className, iconClass, label, handler) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    const icon = document.createElement("i");
    icon.className = iconClass;
    button.append(icon, ` ${label}`);
    button.addEventListener("click", () => handler(id));
    actions.appendChild(button);
  };
  addAction("btn-edit", "fas fa-edit", "Edit", editMenuItem);
  addAction("btn-delete", "fas fa-trash", "Delete", deleteMenuItem);

  content.append(heading, desc, actions);
  card.append(img, content);

  return card;
}

function calculateDiscountPreviewMeta(originalPrice, discountedPrice) {
  const original = toMoney(originalPrice, 0);
  const discounted = toMoney(discountedPrice, 0);
  if (
    !Number.isFinite(original) ||
    !Number.isFinite(discounted) ||
    original <= 0 ||
    discounted < 0 ||
    original <= discounted
  ) {
    return null;
  }

  // Always round down, in whole cents (owner, Phase 8): same rule as the
  // storefront chip (getComputedDiscount in script.js), so the admin preview
  // never shows a different percentage from the one customers see.
  const originalCents = Math.round(original * 100);
  const discountedCents = Math.round(discounted * 100);
  const percent = Math.floor(
    ((originalCents - discountedCents) * 100) / originalCents,
  );
  if (!Number.isFinite(percent) || percent <= 0) return null;

  return {
    original,
    discounted,
    percent,
  };
}

// Menu item form (Phase 8a): live hint under "Original price".
const MENU_DISCOUNT_HINT_DEFAULT =
  "To show a discount, enter the old price here and the new price above.";

function updateMenuDiscountPreview() {
  const hint = document.getElementById("menu-discount-preview");
  if (!hint) return;
  const originalRaw = toSafeString(
    document.getElementById("menu-original-price")?.value,
  ).trim();
  const priceRaw = toSafeString(
    document.getElementById("menu-price")?.value,
  ).trim();
  if (originalRaw === "") {
    hint.textContent = MENU_DISCOUNT_HINT_DEFAULT;
    return;
  }
  const meta = calculateDiscountPreviewMeta(
    originalRaw,
    priceRaw === "" ? null : priceRaw,
  );
  hint.textContent = meta
    ? `Customers see: -${meta.percent}% OFF, was ₦${formatPrice(
        meta.original,
      )}, now ₦${formatPrice(meta.discounted)}.`
    : "The original price must be higher than the price, or blank.";
}

function buildCarouselAdminCardElement(item = {}, badgeOrder = null) {
  const id = toSafeString(item.id).trim();
  if (!id) return null;
  const alt = toSafeString(item.alt, "Carousel image");
  const orderValue = parseDisplayOrderValue(item.display_order, 0);
  // The bubble is the slide's place in the list (refreshOrderBadges keeps it
  // right); the stored display_order is never shown.
  const badgeValue =
    Number.isFinite(Number(badgeOrder)) && Number(badgeOrder) > 0
      ? Math.trunc(Number(badgeOrder))
      : 1;
  const isActive = parseRecordBoolean(item.is_active, true);

  const card = document.createElement("div");
  card.className = "carousel-admin-item";
  card.dataset.id = id;
  card.dataset.order = String(orderValue);

  const badge = document.createElement("div");
  badge.className = `carousel-slide-badge ${isActive ? "active" : "inactive"}`;
  const badgeIcon = document.createElement("i");
  badgeIcon.className = `fas fa-${isActive ? "check-circle" : "pause-circle"}`;
  badgeIcon.setAttribute("aria-hidden", "true");
  badge.append(badgeIcon, document.createTextNode(` ${isActive ? "Active" : "Inactive"}`));

  const number = document.createElement("div");
  number.className = "carousel-slide-number";
  number.dataset.orderBadge = "true";
  number.setAttribute("aria-label", `Slide ${badgeValue}`);
  number.textContent = String(badgeValue);

  const img = document.createElement("img");
  img.alt = alt;
  img.loading = "lazy";
  img.decoding = "async";
  img.addEventListener(
    "error",
    () => {
      img.src = ADMIN_IMAGE_PLACEHOLDERS.carousel;
    },
    { once: true },
  );
  img.src = resolveImageForDisplay(
    resolveRecordImage(item),
    ADMIN_IMAGE_PLACEHOLDERS.carousel,
  );

  const overlay = document.createElement("div");
  overlay.className = "carousel-admin-overlay";

  const title = document.createElement("p");
  title.className = "carousel-admin-title";
  title.textContent = toSafeString(item.title).trim() || "(No title)";

  const ctaText = toSafeString(item.cta_text).trim();
  const ctaLink = toSafeString(item.cta_link).trim();
  const button = document.createElement("p");
  button.className = "carousel-admin-cta";
  const buttonLabel = document.createElement("strong");
  buttonLabel.textContent = "Button: ";
  button.appendChild(buttonLabel);
  button.appendChild(
    document.createTextNode(
      ctaText && ctaLink ? `${ctaText} → ${describeCarouselCtaLink(ctaLink)}` : "No button",
    ),
  );

  const description = document.createElement("p");
  description.className = "carousel-admin-alt";
  const descriptionLabel = document.createElement("strong");
  descriptionLabel.textContent = "Photo description: ";
  description.append(descriptionLabel, document.createTextNode(alt));

  const actions = document.createElement("div");
  actions.className = "carousel-admin-actions";

  const moves = document.createElement("div");
  moves.className = "carousel-admin-moves";
  [
    ["up", "fa-arrow-up", "earlier"],
    ["down", "fa-arrow-down", "later"],
  ].forEach(([direction, icon, word]) => {
    const move = document.createElement("button");
    move.type = "button";
    move.className = "btn btn-secondary btn-small home-section-move carousel-move";
    move.dataset.direction = direction;
    move.setAttribute(
      "aria-label",
      `Move slide "${toSafeString(item.title).trim() || alt}" ${word}`,
    );
    const moveIcon = document.createElement("i");
    moveIcon.className = `fas ${icon}`;
    moveIcon.setAttribute("aria-hidden", "true");
    move.appendChild(moveIcon);
    move.addEventListener("click", () => moveCarouselSlide(id, direction));
    moves.appendChild(move);
  });

  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "btn-edit";
  const editIcon = document.createElement("i");
  editIcon.className = "fas fa-edit";
  editIcon.setAttribute("aria-hidden", "true");
  edit.append(editIcon, document.createTextNode(" Edit"));
  edit.addEventListener("click", () => editCarouselItem(id));

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn-delete";
  const removeIcon = document.createElement("i");
  removeIcon.className = "fas fa-trash";
  removeIcon.setAttribute("aria-hidden", "true");
  remove.append(removeIcon, document.createTextNode(" Delete"));
  remove.addEventListener("click", () => deleteCarouselItem(id));

  actions.append(moves, edit, remove);
  overlay.append(title, button, description, actions);
  card.append(badge, number, img, overlay);
  return card;
}

function buildAdminCardElement(itemType, item, badgeOrder = null) {
  if (itemType === "menu") return buildMenuAdminCardElement(item);
  if (itemType === "carousel")
    return buildCarouselAdminCardElement(item, badgeOrder);
  return null;
}

function refreshOrderBadges(itemType) {
  const container = getAdminListContainer(itemType);
  if (!container) return;
  const cards = Array.from(container.children).filter(
    (child) => child && child.dataset && child.dataset.id,
  );
  cards.forEach((card, index) => {
    const badgeValue = String(index + 1);
    const badge = card.querySelector("[data-order-badge='true']");
    if (badge) badge.textContent = badgeValue;
    const label = card.querySelector("[data-order-label='true']");
    if (label) label.textContent = badgeValue;
    // Carousel arrows: first can't go up, last can't go down.
    card.querySelectorAll(".carousel-move").forEach((move) => {
      move.disabled =
        move.dataset.direction === "up" ? index === 0 : index === cards.length - 1;
    });
  });
}

function syncCachedListAfterUpsert(itemType, item) {
  if (!item || item.id === undefined || item.id === null) return;
  const id = String(item.id);
  const endpoint = getEndpointForType(itemType);
  const map = itemStateCache[itemType];
  if (map) {
    map.set(id, item);
  }
  if (itemType === "menu") syncMenuThumbsPanel();
  cacheTempImageForItem(id, resolveRecordImage(item));

  if (!endpoint) return;
  const listCache = dataCache.get(endpoint);
  if (listCache && Array.isArray(listCache.data)) {
    const nextList = listCache.data.slice();
    const existingIndex = nextList.findIndex(
      (entry) => String(entry?.id || "") === id,
    );
    if (existingIndex >= 0) {
      nextList[existingIndex] = item;
    } else {
      nextList.push(item);
    }
    nextList.sort(compareRecordsByDisplayOrder);
    dataCache.set(endpoint, {
      data: nextList,
      timestamp: Date.now(),
    });
  }

  dataCache.set(`${endpoint}_${id}`, {
    data: item,
    timestamp: Date.now(),
  });
}

function upsertItemCardInUi(itemType, item) {
  if (!item || item.id === undefined || item.id === null) return false;
  const container = getAdminListContainer(itemType);
  const nextCard = buildAdminCardElement(itemType, item);
  if (!container || !nextCard) return false;

  const emptyState = container.querySelector(".empty-state");
  if (emptyState && container.children.length === 1) {
    container.innerHTML = "";
  }

  const safeId = String(item.id).replace(/"/g, '\\"');
  const existing = container.querySelector(`[data-id="${safeId}"]`);
  if (existing) {
    existing.replaceWith(nextCard);
  } else {
    container.appendChild(nextCard);
  }

  const cards = Array.from(container.children).filter(
    (child) => child && child.dataset && child.dataset.id,
  );
  if (cards.length > 1) {
    cards.sort((a, b) => {
      const aOrder = parseDisplayOrderValue(a.dataset.order, 0);
      const bOrder = parseDisplayOrderValue(b.dataset.order, 0);
      if (aOrder !== bOrder) return aOrder - bOrder;
      return String(a.dataset.id || "").localeCompare(
        String(b.dataset.id || ""),
      );
    });
    const fragment = document.createDocumentFragment();
    cards.forEach((card) => fragment.appendChild(card));
    container.appendChild(fragment);
  }

  refreshOrderBadges(itemType);

  syncCachedListAfterUpsert(itemType, item);
  return true;
}

async function normalizeDisplayOrderConflicts(itemType, itemId, desiredOrder) {
  if (!DISPLAY_ORDER_MANAGED_TYPES.has(itemType)) {
    return { normalized: false, changedCount: 0 };
  }

  const endpoint = getEndpointForType(itemType);
  const id = String(itemId || "").trim();
  const orderValue = parseDisplayOrderValue(desiredOrder, 0);
  if (!endpoint || !id) {
    return { normalized: false, changedCount: 0 };
  }

  try {
    const encodedId = encodeURIComponent(id);
    const conflictRows = await secureRequest(
      `${endpoint}?select=id&display_order=eq.${orderValue}&id=neq.${encodedId}&limit=1`,
      "GET",
      null,
      {
        authRequired: true,
        retries: 1,
        timeout: 9000,
        suppressNotifications: true,
      },
    );

    if (!Array.isArray(conflictRows) || conflictRows.length === 0) {
      return { normalized: false, changedCount: 0 };
    }

    const rows = await secureRequest(
      `${endpoint}?select=id,display_order,created_at&order=display_order.asc,created_at.desc`,
      "GET",
      null,
      {
        authRequired: true,
        retries: 1,
        timeout: 12000,
        suppressNotifications: true,
      },
    );

    if (!Array.isArray(rows) || rows.length === 0) {
      return { normalized: false, changedCount: 0 };
    }

    const orderedIds = rows
      .map((row) => String(row?.id || "").trim())
      .filter(Boolean)
      .filter((rowId) => rowId !== id);

    const insertIndex = Math.min(orderValue, orderedIds.length);
    orderedIds.splice(insertIndex, 0, id);

    const currentById = new Map(
      rows.map((row) => [
        String(row?.id || "").trim(),
        parseDisplayOrderValue(row?.display_order, 0),
      ]),
    );

    const changedRows = orderedIds
      .map((rowId, idx) => ({
        id: rowId,
        display_order: idx,
      }))
      .filter(
        (row) =>
          currentById.has(row.id) &&
          currentById.get(row.id) !== row.display_order,
      );

    if (!changedRows.length) {
      return { normalized: false, changedCount: 0 };
    }

    await Promise.all(
      changedRows.map((row) =>
        secureRequest(
          `${endpoint}?id=eq.${encodeURIComponent(row.id)}`,
          "PATCH",
          { display_order: row.display_order },
          {
            authRequired: true,
            retries: 1,
            timeout: 12000,
            suppressNotifications: true,
          },
        ),
      ),
    );

    invalidateEndpointCache(endpoint);
    dataCache.delete(endpoint);
    changedRows.forEach((row) => {
      dataCache.delete(`${endpoint}_${row.id}`);
    });

    return { normalized: true, changedCount: changedRows.length };
  } catch (error) {
    console.error(`Display order normalization failed (${itemType}):`, error);
    return { normalized: false, changedCount: 0, error };
  }
}

function removeItemFromUi(itemType, id) {
  if (!id) return;
  const selectorMap = {
    featured: `#featured-items-list [data-id="${id}"]`,
    menu: `#menu-items-list [data-id="${id}"]`,
    carousel: `#carousel-admin-grid [data-id="${id}"]`,
  };
  const target = document.querySelector(selectorMap[itemType]);
  if (!target) return;
  target.classList.add("removing");
  setTimeout(() => {
    if (target && target.parentElement) {
      target.remove();
      refreshOrderBadges(itemType); // positions close up
    }
  }, 160);
}

function refreshListAfterDelete(itemType, forceRefresh = false) {
  try {
    if (itemType === "menu") {
      return renderMenuItems(forceRefresh);
    }
    if (itemType === "carousel") {
      return renderCarouselItems(forceRefresh);
    }
  } catch (error) {
    console.error(`Refresh after delete failed for ${itemType}:`, error);
  }
  return Promise.resolve();
}

// Modified delete functions with modern confirmation dialog
async function deleteItemByType(id, itemType) {
  const endpoint = getEndpointForType(itemType);
  const bucket = getBucketForType(itemType);
  if (!endpoint || !bucket) {
    showNotification("Unknown item type", "error");
    return;
  }

  const labels = {
    featured: "Featured item",
    menu: "Product",
    carousel: "Carousel image",
  };
  const label = labels[itemType] || "Item";

  try {
    const cached = getCachedItemForType(itemType, id);
    const itemDetails =
      buildItemDetailsFromRecord(itemType, cached) ||
      (await getItemDetails(id, itemType));

    const confirmed = await confirmationDialog.show(itemDetails);

    if (!confirmed) {
      showNotification("Deletion cancelled", "info");
      return;
    }
    const actionResult = await runAdminAction({
      actionKey: `delete-${itemType}-${id}`,
      progressTitle: `Deleting ${label.toLowerCase()}`,
      progressText: "Removing item...",
      task: async (progress) => {
        const baselineVersion = (await fetchServerUpdateSignal())
          .contentVersion;
        await secureRequest(`${endpoint}?id=eq.${id}`, "DELETE", null, {
          authRequired: true,
        });

        const storagePath = extractStoragePath(itemDetails.image, bucket);
        const thumbStoragePath =
          itemType === "menu"
            ? extractStoragePath(toSafeString(cached?.image_thumb), bucket)
            : null;
        try {
          await deleteFromStorage(bucket, storagePath);
          if (thumbStoragePath) await deleteFromStorage(bucket, thumbStoragePath);
        } catch (storageError) {
          console.error(
            "Storage cleanup failed after DB delete:",
            storageError,
          );
        }

        tempImageCache.delete(id);
        removeCachedItemForType(itemType, id);
        invalidateEndpointCache(endpoint);
        markPublicContentCacheDirty();
        removeItemFromUi(itemType, id);

        const contentVersion = await ensureContentVersionAfterWrite(
          baselineVersion,
          itemType,
        );

        const refreshPromise = refreshListAfterDelete(itemType, true);
        refreshPromise.catch((error) =>
          console.error(`Background refresh failed (${itemType}):`, error),
        );
        Promise.resolve(updateItemCounts()).catch((error) =>
          console.error("Update counts failed:", error),
        );

        dataSync.notifyDataChanged("delete", itemType, { contentVersion });
        progress.complete(`${label} deleted`);
      },
    });

    if (!actionResult.ok) {
      if (!actionResult.skipped) {
        throw actionResult.error || new Error(`Failed to delete ${label}`);
      }
      return;
    }

    showNotification(`${label} deleted!`, "success");
  } catch (error) {
    console.error(`Error deleting ${itemType} item:`, error);
    showNotification(`Failed to delete ${label.toLowerCase()}`, "error");
  }
}

async function deleteMenuItem(id) {
  return deleteItemByType(id, "menu");
}

/* ================== CAROUSEL DELETE FUNCTION ================== */
async function deleteCarouselItem(id) {
  return deleteItemByType(id, "carousel");
}

/* ================== ENHANCED SECURITY FUNCTIONS ================== */

// Input sanitization
function sanitizeInput(input) {
  if (typeof input !== "string") return input;
  return input
    .replace(/[<>]/g, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+=/gi, "")
    .trim();
}

const UUID_FORMAT_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuidLike(value) {
  return UUID_FORMAT_REGEX.test(toSafeString(value));
}

// Escape HTML for safety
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

function toSafeString(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  const text = String(value)
    .replace(/\u0000/g, "")
    .trim();
  return text || fallback;
}

function maskLoginIdentifier(value) {
  const raw = toSafeString(value);
  if (!raw) return "";
  const atIndex = raw.indexOf("@");
  if (atIndex <= 0) return "***";
  const local = raw.slice(0, atIndex);
  const domain = raw.slice(atIndex + 1);
  return `${local.charAt(0)}***@${domain}`;
}

function logAdminLogin(message, details = null) {
  if (details && typeof details === "object") {
    console.info("[Admin Login]", message, details);
    return;
  }
  console.info("[Admin Login]", message);
}

function warnAdminLogin(message, details = null) {
  if (details && typeof details === "object") {
    console.warn("[Admin Login]", message, details);
    return;
  }
  console.warn("[Admin Login]", message);
}

function normalizeAssetPath(value) {
  const raw = toSafeString(value);
  if (!raw) return "";
  return raw.replace(/\s+\.(?=[a-z0-9]+($|\?))/gi, ".");
}

function resolveRecordImage(record) {
  if (!record) return "";
  return normalizeAssetPath(
    record.image ||
      record.image_url ||
      record.imageUrl ||
      record.src ||
      record.url,
  );
}

const ADMIN_IMAGE_PLACEHOLDERS = {
  featured:
    "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmZlNWNjIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzMzMyIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPkZlYXR1cmVkPC90ZXh0Pjwvc3ZnPg==",
  menu: "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmZlNWNjIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzMzMyIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPk1lbnUgSXRlbTwvdGV4dD48L3N2Zz4=",
  carousel:
    "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjMwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmZlNWNjIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIyNCIgZmlsbD0iIzMzMyIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPkNhcm91c2VsPC90ZXh0Pjwvc3ZnPg==",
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
    // Hero slide art shipped in the repo (images/hero/*.webp etc.).
    if (/^images\/hero\/[a-z0-9][a-z0-9-]*\.(webp|jpe?g|png)$/.test(path)) {
      return true;
    }
    const filename = path.split("/").pop();
    return KNOWN_PUBLIC_IMAGE_FILES.has(filename);
  }
  return false;
}

function getAdminAssetVersionToken() {
  try {
    const contentVersion =
      parseContentVersion(localStorage.getItem(CONTENT_VERSION_STORAGE_KEY)) ||
      0;
    const themeUpdateTs =
      Number(localStorage.getItem("toke_bakes_theme_last_update") || "0") || 0;
    if (contentVersion <= 0 && themeUpdateTs <= 0) return "";
    return `${contentVersion}-${themeUpdateTs}`;
  } catch {
    return "";
  }
}

function appendAdminAssetVersion(src) {
  const raw = toSafeString(src);
  if (!raw) return "";

  const lower = raw.toLowerCase();
  if (lower.startsWith("data:") || lower.startsWith("blob:")) {
    return raw;
  }

  const version = getAdminAssetVersionToken();
  if (!version) return raw;

  try {
    const parsed = new URL(raw, window.location.origin);
    parsed.searchParams.set("cv", version);

    if (/^https?:\/\//i.test(raw) || raw.startsWith("//")) {
      return parsed.toString();
    }

    const relative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return relative || raw;
  } catch {
    const encodedVersion = encodeURIComponent(version);
    if (raw.includes("cv=")) {
      return raw.replace(/([?&])cv=[^&#]*/i, `$1cv=${encodedVersion}`);
    }
    return `${raw}${raw.includes("?") ? "&" : "?"}cv=${encodedVersion}`;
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
  return appendAdminAssetVersion(normalized);
}

/* ================== CUSTOM POPUP SYSTEM ================== */

function showPopup(options) {
  return new Promise((resolve) => {
    ADMIN_POPUP_QUEUE.push({ options, resolve });
    pumpAdminPopupQueue();
  });
}

function pumpAdminPopupQueue() {
  if (adminPopupActive) return;
  const next = ADMIN_POPUP_QUEUE.shift();
  if (!next) return;

  adminPopupActive = true;
  showPopupInternal(next.options)
    .then((result) => {
      next.resolve(result);
    })
    .catch(() => {
      next.resolve(false);
    })
    .finally(() => {
      adminPopupActive = false;
      pumpAdminPopupQueue();
    });
}

// Custom popup system to replace alert/confirm
function showPopupInternal(options) {
  return new Promise((resolve) => {
    // Remove existing popup if any
    const existingPopup = document.getElementById("custom-popup-overlay");
    if (existingPopup) {
      existingPopup.remove();
    }

    const {
      title = "Notification",
      message,
      type = "info",
      showCancel = false,
      showInput = false,
      inputPlaceholder = "",
      inputValue = "",
      cancelText = "Cancel",
      confirmText = "OK",
      onConfirm = () => {},
      onCancel = () => {},
    } = options;

    // Create overlay
    const overlay = document.createElement("div");
    overlay.id = "custom-popup-overlay";
    overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10001;
      backdrop-filter: blur(4px);
      animation: fadeIn 0.3s ease;
    `;

    // Create popup
    const popup = document.createElement("div");
    popup.style.cssText = `
      background: white;
      border-radius: 12px;
      padding: 0;
      min-width: 320px;
      max-width: 450px;
      box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2);
      animation: slideIn 0.3s ease;
      overflow: hidden;
      font-family: 'Poppins', sans-serif;
    `;

    // Header with type-based color
    // White text on these is at least 4.5:1 (the old orange was 2.16:1).
    // Warnings here are "are you sure?" questions: the danger token.
    const typeColors = {
      info: "#1d5fb8",
      success: "#1b7a43",
      warning: "var(--danger, #b42318)",
      error: "var(--danger, #b42318)",
      question: "#6a1b9a",
    };

    const header = document.createElement("div");
    header.style.cssText = `
      background: ${typeColors[type] || typeColors.info};
      color: white;
      padding: 1.5rem;
      text-align: center;
    `;

    const titleEl = document.createElement("h3");
    titleEl.textContent = title;
    titleEl.style.cssText = `
      margin: 0;
      color: inherit;
      font-size: 1.4rem;
      font-weight: 600;
    `;

    header.appendChild(titleEl);
    popup.appendChild(header);

    // Message
    const messageEl = document.createElement("div");
    messageEl.style.cssText = `
      padding: 2rem;
      color: #333;
      line-height: 1.6;
      text-align: center;
      font-size: 1rem;
    `;
    const messageText = document.createElement("p");
    messageText.style.margin = "0";
    messageText.textContent = toSafeString(message, "");
    messageEl.appendChild(messageText);

    let inputEl = null;
    if (showInput) {
      inputEl = document.createElement("input");
      inputEl.type = "text";
      inputEl.value = toSafeString(inputValue);
      inputEl.placeholder = toSafeString(inputPlaceholder);
      inputEl.autocomplete = "off";
      inputEl.style.cssText = `
        width: 100%;
        margin-top: 1rem;
        border: 1px solid #ddd;
        border-radius: 10px;
        padding: 0.72rem 0.8rem;
        font-size: 0.95rem;
        font-family: 'Poppins', sans-serif;
      `;
      messageEl.appendChild(inputEl);
    }
    popup.appendChild(messageEl);

    // Buttons container
    const buttonsContainer = document.createElement("div");
    buttonsContainer.style.cssText = `
      display: flex;
      gap: 12px;
      padding: 0 2rem 2rem;
      justify-content: ${showCancel ? "space-between" : "center"};
    `;

    let settled = false;
    const closeWithValue = (value, onAction) => {
      if (settled) return;
      settled = true;
      overlay.remove();
      try {
        onAction();
      } catch {}
      resolve(value);
    };

    // Cancel button
    if (showCancel) {
      const cancelBtn = document.createElement("button");
      cancelBtn.textContent = cancelText;
      cancelBtn.style.cssText = `
        flex: 1;
        padding: 12px 24px;
        background: #f5f5f5;
        color: #666;
        border: none;
        border-radius: 8px;
        font-size: 1rem;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s ease;
        font-family: 'Poppins', sans-serif;
      `;

      cancelBtn.addEventListener("mouseenter", () => {
        cancelBtn.style.background = "#e0e0e0";
      });

      cancelBtn.addEventListener("mouseleave", () => {
        cancelBtn.style.background = "#f5f5f5";
      });

      cancelBtn.addEventListener("click", () => {
        closeWithValue(false, onCancel);
      });

      buttonsContainer.appendChild(cancelBtn);
    }

    // Confirm button
    const confirmBtn = document.createElement("button");
    confirmBtn.textContent = confirmText;
    confirmBtn.style.cssText = `
      flex: 1;
      padding: 12px 24px;
      background: ${typeColors[type] || typeColors.info};
      color: white;
      border: none;
      border-radius: 8px;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
      font-family: 'Poppins', sans-serif;
    `;

    confirmBtn.addEventListener("mouseenter", () => {
      confirmBtn.style.opacity = "0.9";
      confirmBtn.style.transform = "translateY(-2px)";
    });

    confirmBtn.addEventListener("mouseleave", () => {
      confirmBtn.style.opacity = "1";
      confirmBtn.style.transform = "translateY(0)";
    });

    confirmBtn.addEventListener("click", () => {
      const value = showInput ? toSafeString(inputEl?.value).trim() : true;
      closeWithValue(value, onConfirm);
    });

    buttonsContainer.appendChild(confirmBtn);
    popup.appendChild(buttonsContainer);
    overlay.appendChild(popup);
    const mountRoot = document.body || document.documentElement;
    if (!mountRoot) {
      resolve(false);
      return;
    }
    mountRoot.appendChild(overlay);

    // Add animations
    if (!document.querySelector("#popup-animations")) {
      const style = document.createElement("style");
      style.id = "popup-animations";
      style.textContent = `
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        @keyframes slideIn {
          from {
            opacity: 0;
            transform: translateY(-20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        #custom-popup-overlay button:active {
          transform: scale(0.98);
        }

        @media (max-width: 480px) {
          #custom-popup-overlay > div {
            width: 90%;
            min-width: auto;
            margin: 20px;
          }
        }
      `;
      document.head.appendChild(style);
    }

    // Close on overlay click (outside popup)
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) {
        if (showCancel) {
          closeWithValue(false, onCancel);
        }
      }
    });

    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && showCancel) {
        event.preventDefault();
        closeWithValue(false, onCancel);
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        const value = showInput ? toSafeString(inputEl?.value).trim() : true;
        closeWithValue(value, onConfirm);
      }
    });

    if (showInput && inputEl) {
      setTimeout(() => {
        try {
          inputEl.focus({ preventScroll: true });
          inputEl.select();
        } catch {}
      }, 40);
    } else {
      setTimeout(() => {
        try {
          confirmBtn.focus({ preventScroll: true });
        } catch {}
      }, 40);
    }
  });
}

/* ================== ENHANCED UTILITY FUNCTIONS ================== */

/**
 * ULTRA-OPTIMIZED IMAGE COMPRESSION WITH POPUP NOTIFICATIONS
 * Features:
 * - WebP-first compression (25-35% smaller than JPEG)
 * - User-friendly popup errors and progress
 * - Smart quality adjustment for food images
 * - Performance-optimized processing
 * - Fallback to JPEG for old browsers
 */

// ================== IMAGE COMPRESSION ==================

// HEIC/HEIF (the default camera format on iPhones and many Samsungs) can't
// be decoded by canvas in most browsers, so it's refused with instructions
// instead of failing later. Option A (convert in the browser) is logged in
// REFACTOR_PLAN loose end 14 for if an iPhone user takes over the admin.
// Some browsers give HEIC files an empty type, so the extension is checked too.
const HEIC_PHOTO_MESSAGE =
  "This photo is in HEIC format, which the admin can't read. Choose a JPEG or PNG instead, or set the phone camera to save JPEGs and take the photo again. " +
  "iPhone: Settings > Camera > Formats > Most Compatible. " +
  'Samsung: turn off "High efficiency pictures" in the camera settings.';
const HEIC_PHOTO_MESSAGE_DURATION_MS = 20000;

function isHeicImageFile(file) {
  if (!file) return false;
  const type = String(file.type || "").toLowerCase();
  if (type === "image/heic" || type === "image/heif") return true;
  if (type === "image/heic-sequence" || type === "image/heif-sequence") {
    return true;
  }
  return /\.(heic|heif)$/i.test(String(file.name || ""));
}

function showHeicPhotoMessage() {
  showNotification(HEIC_PHOTO_MESSAGE, "error", {
    duration: HEIC_PHOTO_MESSAGE_DURATION_MS,
  });
}

async function compressImage(file, maxSizeKB = 300) {
  return new Promise((resolve, reject) => {
    // 1. VALIDATION WITH USER-FRIENDLY ERRORS
    if (isHeicImageFile(file)) {
      showHeicPhotoMessage();
      // Same text as the toast: the save path shows error.message too, and the
      // toast de-duplication drops that repeat instead of stacking a second one.
      reject(new Error(HEIC_PHOTO_MESSAGE));
      return;
    }

    if (!file.type.startsWith("image/")) {
      showNotification(
        "Please select an image file (JPEG, PNG, WebP, etc.).",
        "error",
      );
      reject(new Error("File is not an image"));
      return;
    }

    // Check for unsupported formats
    const unsupportedFormats = ["image/raw", "image/tiff"];
    if (unsupportedFormats.includes(file.type.toLowerCase())) {
      showNotification(
        "Please convert TIFF/RAW images to JPEG or PNG first.",
        "error",
      );
      reject(new Error("Unsupported image format"));
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      // Increased to 10MB for food photography
      showNotification("Image is too large. Maximum size is 10MB.", "error");
      reject(new Error("Image must be less than 10MB"));
      return;
    }

    // Show compression started notification
    showNotification("Optimizing image...", "info");

    const reader = new FileReader();

    reader.onload = function (event) {
      const img = new Image();

      img.onload = function () {
        // Use requestAnimationFrame for smoother UI
        requestAnimationFrame(() => {
          try {
            // 2. SMART DIMENSION CALCULATION FOR FOOD IMAGES
            const canvas = document.createElement("canvas");
            const maxDimension = 1000; // Standardized for consistent sizing

            // Preserve aspect ratio with food-optimized sizing
            let width = img.width;
            let height = img.height;
            const aspectRatio = width / height;

            if (width > height && width > maxDimension) {
              width = maxDimension;
              height = Math.round(maxDimension / aspectRatio);
            } else if (height > maxDimension) {
              height = maxDimension;
              width = Math.round(maxDimension * aspectRatio);
            }

            // Ensure minimum size for food detail
            if (width < 500) width = 500;
            if (height < 500) height = 500;

            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d", { alpha: false }); // Disable alpha for speed

            // Optimized drawing settings
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "medium"; // Balance of quality and speed
            ctx.drawImage(img, 0, 0, width, height);

            // 3. WEBP-OPTIMIZED COMPRESSION WITH SMART QUALITY ADJUSTMENT
            showNotification(
              "Adjusting quality for optimal file size...",
              "info",
            );

            const compressionResult = optimizeImage(canvas, maxSizeKB);

            // 4. SUCCESS NOTIFICATION WITH DETAILED STATS
            const originalKB = (file.size / 1024).toFixed(1);
            const compressedKB = (compressionResult.data.length / 1024).toFixed(
              1,
            );
            const savings = (
              (1 - compressionResult.data.length / file.size) *
              100
            ).toFixed(1);

            let successMessage;
            if (savings > 75) {
              successMessage = `Excellent compression: ${originalKB}KB -> ${compressedKB}KB (${savings}% saved)`;
            } else if (savings > 50) {
              successMessage = `Great optimization: ${originalKB}KB -> ${compressedKB}KB`;
            } else if (savings > 20) {
              successMessage = `Image optimized to ${compressedKB}KB`;
            } else {
              successMessage = `Image ready at ${compressedKB}KB (high quality preserved)`;
            }

            // Add format info
            successMessage += ` | ${compressionResult.format.toUpperCase()}`;

            showNotification(successMessage, "success");

            // 5. RETURN COMPRESSED DATA
            const result = {
              data: compressionResult.data,
              format: compressionResult.format,
              size: compressionResult.data.length,
              dimensions: { width, height },
              originalSize: file.size,
              qualityUsed: compressionResult.quality,
            };

            debugLog(
              `Food image compressed: ${originalKB}KB -> ${compressedKB}KB (${savings}% saved) ` +
                `as ${compressionResult.format.toUpperCase()} at ${(
                  compressionResult.quality * 100
                ).toFixed(0)}% quality`,
            );

            resolve(result);
          } catch (error) {
            // 6. PROCESSING ERROR WITH HELPFUL GUIDANCE
            showNotification(
              "Failed to process image. Try a different format or smaller size.",
              "error",
            );
            console.error("Image processing failed:", error);
            reject(new Error(`Image processing failed: ${error.message}`));
          }
        });
      };

      img.onerror = () => {
        showNotification(
          "Could not load image. The file may be corrupted.",
          "error",
        );
        reject(new Error("Failed to load image"));
      };

      img.src = event.target.result;
    };

    reader.onerror = () => {
      showNotification(
        "Error reading file. Please try selecting the image again.",
        "error",
      );
      reject(new Error("Failed to read file"));
    };

    reader.readAsDataURL(file);
  });
}

/**
 * Optimize image to target size with WebP priority
 */
function optimizeImage(canvas, maxSizeKB) {
  const TARGET_SIZE = maxSizeKB * 1024;
  let quality = 0.85; // Start high for food quality
  let base64;
  let format = "webp";

  try {
    // Primary: Try WebP (95% of users)
    base64 = canvas.toDataURL("image/webp", quality);

    // Smart size optimization (fewer iterations = faster)
    if (base64.length > TARGET_SIZE) {
      // Calculate needed reduction
      const oversizeRatio = base64.length / TARGET_SIZE;

      if (oversizeRatio > 2) {
        // Very oversized - bigger quality drop
        quality = 0.7;
        base64 = canvas.toDataURL("image/webp", quality);
      } else if (oversizeRatio > 1.3) {
        // Moderately oversized
        quality = 0.78;
        base64 = canvas.toDataURL("image/webp", quality);
      }

      // One final check
      if (base64.length > TARGET_SIZE * 1.1 && quality > 0.65) {
        quality = 0.65;
        base64 = canvas.toDataURL("image/webp", quality);
      }
    }

    // If still too large after optimization
    if (base64.length > TARGET_SIZE * 1.2) {
      debugWarn("Food image remains large - prioritizing quality over size");
    }
  } catch (error) {
    // Secondary: WebP failed, use JPEG fallback (5% of users)
    showNotification(
      "Using standard format for maximum compatibility.",
      "info",
    );
    quality = 0.82;
    base64 = canvas.toDataURL("image/jpeg", quality);
    format = "jpeg";

    // JPEG size adjustment
    if (base64.length > TARGET_SIZE && quality > 0.7) {
      quality = 0.75;
      base64 = canvas.toDataURL("image/jpeg", quality);
    }
  }

  return { data: base64, format, quality };
}

function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(",");
  const mimeMatch = header.match(/data:(.*);base64/);
  const mime = mimeMatch ? mimeMatch[1] : "image/webp";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "")
    .slice(0, 50);
}

function buildStoragePath(itemType, originalName, format) {
  const safeName = slugify(originalName || itemType || "image");
  const stamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return `${stamp}-${rand}-${safeName}.${format}`;
}

async function prepareImageForUpload(file, itemType) {
  const maxSizeKB = STORAGE_LIMITS_KB[itemType] || 2000;
  const compressed = await compressImage(file, maxSizeKB);
  const blob = dataUrlToBlob(compressed.data);
  return {
    blob,
    format: compressed.format,
    width: compressed.dimensions?.width,
    height: compressed.dimensions?.height,
    size: blob.size,
  };
}

async function uploadToStorage(bucket, path, blob) {
  assertAdminWriteAllowed(
    "POST",
    `${SUPABASE_CONFIG.URL}/storage/v1/object/${bucket}/${path}`,
  );
  const session = await ensureValidSession();
  if (!session?.access_token) {
    throw new Error("Authentication required to upload");
  }

  const response = await fetch(
    `${SUPABASE_CONFIG.URL}/storage/v1/object/${bucket}/${path}`,
    {
      method: "POST",
      headers: {
        ...supabaseHeaders(session.access_token),
        "Content-Type": blob.type || "application/octet-stream",
        "x-upsert": "true",
      },
      body: blob,
    },
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || "Upload failed");
  }

  return `${SUPABASE_CONFIG.URL}/storage/v1/object/public/${bucket}/${path}`;
}

function extractStoragePath(url, bucket) {
  if (!url || !bucket) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  return url.substring(index + marker.length);
}

async function deleteFromStorage(bucket, path) {
  if (!bucket || !path) return;
  assertAdminWriteAllowed(
    "DELETE",
    `${SUPABASE_CONFIG.URL}/storage/v1/object/${bucket}/${path}`,
  );
  const session = await ensureValidSession();
  if (!session?.access_token) return;

  await fetch(`${SUPABASE_CONFIG.URL}/storage/v1/object/${bucket}/${path}`, {
    method: "DELETE",
    headers: {
      ...supabaseHeaders(session.access_token),
    },
  });
}

function parseTags(rawTags) {
  if (!rawTags) return [];
  return rawTags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

async function getNextDisplayOrder(endpoint) {
  const result = await secureRequest(
    `${endpoint}?select=display_order&order=display_order.desc&limit=1`,
    "GET",
    null,
    { authRequired: true },
  );

  // Use 0 as the fallback max so the first item will receive display order 1
  const maxValue =
    Array.isArray(result) && result[0] && result[0].display_order !== null
      ? Number(result[0].display_order)
      : 0;

  return Number.isFinite(maxValue) ? maxValue + 1 : 1;
}

async function prefillNextDisplayOrder(itemType, fieldId) {
  if (!DISPLAY_ORDER_MANAGED_TYPES.has(itemType)) return;
  const input = document.getElementById(fieldId);
  if (!input) return;

  const current = toSafeString(input.value).trim();
  if (current !== "") return;

  const endpoint = getEndpointForType(itemType);
  if (!endpoint) return;

  input.placeholder = "Auto";
  input.setAttribute("data-auto-order-loading", "true");
  try {
    const nextValue = await getNextDisplayOrder(endpoint);
    // Always show the computed next value explicitly so the admin sees the
    // concrete next display position (1-based) rather than an empty "Auto".
    if (toSafeString(input.value).trim() === "") {
      input.value = String(nextValue);
    }
  } catch (error) {
    debugWarn(`Failed to prefill display order for ${itemType}:`, error);
  } finally {
    input.removeAttribute("data-auto-order-loading");
  }
}

// R-1: product cards load a 480px copy of the photo. Made in the browser
// from the already-compressed upload, stored under thumbs/ in the same bucket.
const MENU_THUMB_WIDTH = 480;

async function makeImageThumbBlob(blob, maxWidth = MENU_THUMB_WIDTH) {
  let source = null;
  let objectUrl = "";
  try {
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(blob);
    } else {
      objectUrl = URL.createObjectURL(blob);
      source = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Could not read the photo"));
        img.src = objectUrl;
      });
    }
    const srcWidth = source.width || source.naturalWidth;
    const srcHeight = source.height || source.naturalHeight;
    if (!srcWidth || !srcHeight) throw new Error("Could not read the photo");
    const width = Math.min(maxWidth, srcWidth);
    const height = Math.max(1, Math.round((srcHeight * width) / srcWidth));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, width, height);
    const toBlob = (type, quality) =>
      new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    let out = await toBlob("image/webp", 0.8);
    if (!out || out.type !== "image/webp") out = await toBlob("image/jpeg", 0.82);
    if (!out) throw new Error("Could not make the small copy");
    return out;
  } finally {
    if (source && typeof source.close === "function") source.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function buildMenuThumbPath(storagePath, blob) {
  const base = toSafeString(storagePath)
    .split("?")[0]
    .split("#")[0]
    .replace(/^thumbs\//, "")
    .replace(/\.[a-z0-9]+$/i, "");
  const ext = blob && blob.type === "image/jpeg" ? "jpg" : "webp";
  return `thumbs/${base}.${ext}`;
}

// Best effort: a failed small copy never blocks saving the product.
async function uploadMenuThumb(bucket, storagePath, sourceBlob) {
  try {
    const thumbBlob = await makeImageThumbBlob(sourceBlob);
    const thumbPath = buildMenuThumbPath(storagePath, thumbBlob);
    const thumbUrl = await uploadToStorage(bucket, thumbPath, thumbBlob);
    return { thumbUrl, thumbPath };
  } catch (error) {
    debugWarn("Small product photo failed:", error);
    return { thumbUrl: null, thumbPath: null };
  }
}

async function processImageUpload(itemType, imageFile, existingUrl, existingThumbUrl = "") {
  const bucket = STORAGE_BUCKETS[itemType];
  if (!bucket) {
    throw new Error("Invalid storage bucket");
  }

  if (!imageFile && existingUrl) {
    return {
      url: existingUrl,
      meta: null,
      bucket,
      uploadedPath: null,
      previousPath: null,
    };
  }

  if (!imageFile) {
    throw new Error("Please select an image");
  }

  const prepared = await prepareImageForUpload(imageFile, itemType);
  const path = buildStoragePath(itemType, imageFile.name, prepared.format);
  const url = await uploadToStorage(bucket, path, prepared.blob);
  const previousPath = extractStoragePath(existingUrl, bucket);
  const thumb =
    itemType === "menu" && adminMenuThumbColumn === true
      ? await uploadMenuThumb(bucket, path, prepared.blob)
      : { thumbUrl: null, thumbPath: null };

  return {
    url,
    bucket,
    uploadedPath: path,
    previousPath: previousPath || null,
    thumbUrl: thumb.thumbUrl,
    thumbPath: thumb.thumbPath,
    previousThumbPath: extractStoragePath(existingThumbUrl, bucket) || null,
    meta: {
      width: prepared.width,
      height: prepared.height,
      size: prepared.size,
    },
  };
}

async function rollbackUploadedImage(uploadResult) {
  if (!uploadResult || !uploadResult.bucket || !uploadResult.uploadedPath) {
    return;
  }

  try {
    await deleteFromStorage(uploadResult.bucket, uploadResult.uploadedPath);
    if (uploadResult.thumbPath) {
      await deleteFromStorage(uploadResult.bucket, uploadResult.thumbPath);
    }
  } catch (error) {
    console.error("Failed to rollback uploaded image:", error);
  }
}

async function finalizeImageReplacement(uploadResult) {
  // The old small copy goes with the old photo (R-1).
  if (
    uploadResult &&
    uploadResult.bucket &&
    uploadResult.uploadedPath &&
    uploadResult.previousThumbPath &&
    uploadResult.previousThumbPath !== uploadResult.thumbPath
  ) {
    try {
      await deleteFromStorage(uploadResult.bucket, uploadResult.previousThumbPath);
    } catch (error) {
      console.error("Failed to delete previous small photo:", error);
    }
  }
  if (
    !uploadResult ||
    !uploadResult.bucket ||
    !uploadResult.previousPath ||
    !uploadResult.uploadedPath
  ) {
    return;
  }

  if (uploadResult.previousPath === uploadResult.uploadedPath) {
    return;
  }

  try {
    await deleteFromStorage(uploadResult.bucket, uploadResult.previousPath);
  } catch (error) {
    console.error("Failed to delete previous image:", error);
  }
}

function ensureToastUi() {
  if (!document.getElementById("tb-toast-style")) {
    const style = document.createElement("style");
    style.id = "tb-toast-style";
    style.textContent = `
      .tb-toast-wrap {
        position: fixed;
        top: 1rem;
        right: 1rem;
        z-index: 14500;
        display: grid;
        gap: 0.55rem;
        width: min(360px, calc(100vw - 1.5rem));
        pointer-events: none;
      }
      .tb-toast {
        --tb-toast-accent: var(--toast-success);
        pointer-events: auto;
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        gap: 0.62rem;
        padding: 0.72rem 0.8rem;
        border-radius: 12px;
        border: 1px solid color-mix(in srgb, var(--tb-toast-accent) 28%, transparent);
        background: color-mix(in srgb, var(--surface, #faf7f5) 94%, white);
        color: var(--text, #222);
        box-shadow: 0 16px 32px rgba(0, 0, 0, 0.16);
        transform: translate3d(0, -8px, 0);
        opacity: 0;
        transition: transform 180ms ease, opacity 180ms ease;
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
        font-size: 0.74rem;
        font-weight: 700;
        color: var(--tb-toast-accent);
        background: color-mix(in srgb, var(--tb-toast-accent) 14%, transparent);
      }
      .tb-toast-body {
        font-size: 0.88rem;
        line-height: 1.35;
      }
      .tb-toast-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: none;
        width: 44px;
        height: 44px;
        margin: -0.6rem -0.55rem -0.6rem 0;
        padding: 0;
        border-radius: 999px;
        background: transparent;
        color: var(--text-light, #666);
        cursor: pointer;
        font-size: 1rem;
      }
      .tb-toast-close-icon {
        width: 0.75rem;
        height: 1rem;
      }
      .tb-toast-close:hover {
        background: color-mix(in srgb, var(--tb-toast-accent) 10%, transparent);
        color: var(--text, #222);
      }
      .tb-toast-success { --tb-toast-accent: var(--toast-success); }
      .tb-toast-error { --tb-toast-accent: var(--toast-error); }
      .tb-toast-info { --tb-toast-accent: var(--toast-info); }
      .tb-toast-warning { --tb-toast-accent: var(--toast-warning); }
      /* Phones: at the bottom, off the slim header's Help and menu
         buttons; above the new-deploy reload bar when it shows. */
      @media (max-width: 640px) {
        .tb-toast-wrap {
          top: auto;
          bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
          left: 0.75rem;
          right: 0.75rem;
          width: auto;
        }
        body:has(#admin-deploy-bar) .tb-toast-wrap {
          bottom: calc(8rem + env(safe-area-inset-bottom, 0px));
        }
        .tb-toast {
          transform: translate3d(0, 8px, 0);
        }
        .tb-toast.is-visible {
          transform: translate3d(0, 0, 0);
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
    const mountRoot = document.body || document.documentElement;
    if (!mountRoot) return null;
    wrap = document.createElement("div");
    wrap.id = "tb-toast-wrap";
    wrap.className = "tb-toast-wrap";
    wrap.setAttribute("aria-live", "polite");
    wrap.setAttribute("aria-atomic", "false");
    mountRoot.appendChild(wrap);
  }
  return wrap;
}

function showAdminPopup(message, type = "success", options = {}) {
  const wrap = ensureToastUi();
  if (!wrap) return;
  const normalizedType = ["success", "error", "info", "warning"].includes(type)
    ? type
    : "info";
  const safeMessage = toSafeString(message, "Action completed.");
  const dedupeKey = `${normalizedType}|${safeMessage}`;
  const now = Date.now();
  const lastShown = adminToastLastShownAt.get(dedupeKey) || 0;
  if (now - lastShown < ADMIN_TOAST_DEDUP_WINDOW_MS) return;
  adminToastLastShownAt.set(dedupeKey, now);

  const iconMap = {
    success: "ok",
    error: "!",
    info: "i",
    warning: "!",
  };

  const toast = document.createElement("article");
  toast.className = `tb-toast tb-toast-${normalizedType}`;
  toast.setAttribute("role", normalizedType === "error" ? "alert" : "status");

  const icon = document.createElement("span");
  icon.className = "tb-toast-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconMap[normalizedType];

  const body = document.createElement("div");
  body.className = "tb-toast-body";
  body.textContent = safeMessage;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "tb-toast-close";
  closeBtn.setAttribute("aria-label", "Dismiss notification");
  // Same xmark glyph as the storefront sprite, inline so it shows even
  // when the icon font hasn't loaded.
  const svgNs = "http://www.w3.org/2000/svg";
  const closeIcon = document.createElementNS(svgNs, "svg");
  closeIcon.setAttribute("viewBox", "0 0 384 512");
  closeIcon.setAttribute("aria-hidden", "true");
  closeIcon.setAttribute("focusable", "false");
  closeIcon.setAttribute("class", "tb-toast-close-icon");
  const closePath = document.createElementNS(svgNs, "path");
  closePath.setAttribute("fill", "currentColor");
  closePath.setAttribute(
    "d",
    "M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7 86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256 41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3 297.4 406.6c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256 342.6 150.6z"
  );
  closeIcon.appendChild(closePath);
  closeBtn.appendChild(closeIcon);

  toast.appendChild(icon);
  toast.appendChild(body);
  toast.appendChild(closeBtn);
  wrap.appendChild(toast);

  const dismiss = () => {
    toast.classList.remove("is-visible");
    setTimeout(() => toast.remove(), 200);
  };

  closeBtn.addEventListener("click", dismiss, { once: true });
  requestAnimationFrame(() => {
    toast.classList.add("is-visible");
  });

  const timeoutByType = {
    success: 2600,
    info: 3200,
    warning: 3600,
    error: 5000,
  };
  const customDuration = Number(options?.duration);
  setTimeout(
    dismiss,
    customDuration > 0
      ? customDuration
      : timeoutByType[normalizedType] || 3200,
  );
}

function showNotification(message, type = "success", options = {}) {
  showAdminPopup(message, type, options);
}

function setLoginFeedback(message = "", type = "info") {
  const feedback = document.getElementById("login-feedback");
  if (!feedback) return;

  const safeMessage = toSafeString(message);
  if (!safeMessage) {
    feedback.textContent = "";
    feedback.dataset.state = "";
    feedback.hidden = true;
    return;
  }

  feedback.textContent = safeMessage;
  feedback.dataset.state = ["success", "error", "warning", "info"].includes(type)
    ? type
    : "info";
  feedback.hidden = false;
}

function clearLoginFeedback() {
  setLoginFeedback("");
}

/* ================== SECURE API FUNCTIONS ================== */

function getAdminAuthCore() {
  if (window.TBAdminAuthCore) return window.TBAdminAuthCore;
  throw new Error("Admin auth core is not available.");
}

function cacheAdminAuthResponseData(result) {
  const rows = Array.isArray(result) ? result : [result];
  rows.forEach((item) => {
    const img = resolveRecordImage(item);
    if (img && item?.id && tempImageCache.size < 50) {
      cacheTempImageForItem(item.id, img);
    }
  });
}

let adminAuthCoreConfigured = false;
function configureAdminAuthCore() {
  if (adminAuthCoreConfigured) return getAdminAuthCore();
  const authCore = getAdminAuthCore();
  authCore.setHooks({
    notify: showNotification,
    recordError: recordAdminError,
    cacheResponseData: cacheAdminAuthResponseData,
    onUnauthorized: () => {
      try {
        logoutAdmin({ broadcast: false });
      } catch {}
    },
    debugWarn,
  });
  adminAuthCoreConfigured = true;
  return authCore;
}

function getStoredSession() {
  return getAdminAuthCore().getStoredSession();
}

function storeSession(session) {
  getAdminAuthCore().storeSession(session);
}

function clearSession() {
  getAdminAuthCore().clearSession();
}

function isSessionTokenUsable(session) {
  return getAdminAuthCore().isSessionTokenUsable(session);
}

async function ensureValidSession() {
  return configureAdminAuthCore().ensureValidSession();
}

// Practice mode (scripts/admin-tour.js): the raw-fetch writers below
// (storage upload/delete, password change) ask the auth core first, the same
// guard secureRequest uses. Throws PracticeBlockedError while the tour runs.
function assertAdminWriteAllowed(method, url) {
  configureAdminAuthCore().assertWriteAllowed(method, url);
}

async function secureRequest(
  endpoint,
  method = "GET",
  data = null,
  options = {},
) {
  return configureAdminAuthCore().secureRequest(
    endpoint,
    method,
    data,
    options,
  );
}

// Load data with caching
const dataCache = new Map();
const CACHE_TTL = 60000; // 1 minute
const ORDERING_MAP = {
  [API_ENDPOINTS.FEATURED]: "display_order.asc,created_at.desc",
  [API_ENDPOINTS.MENU]: "display_order.asc,created_at.desc",
  [API_ENDPOINTS.CAROUSEL]: "display_order.asc,created_at.desc",
  [API_ENDPOINTS.THEMES]: "is_active.desc,updated_at.desc,created_at.desc",
};

async function loadDataFromSupabase(endpoint, id = null, forceRefresh = false) {
  const cacheKey = id ? `${endpoint}_${id}` : endpoint;

  // Check cache if not forcing refresh
  if (!forceRefresh && dataCache.has(cacheKey)) {
    const cached = dataCache.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }
  }

  try {
    const orderBy = ORDERING_MAP[endpoint] || "created_at.desc";
    const url = id
      ? `${endpoint}?id=eq.${id}&select=*`
      : `${endpoint}?select=*&order=${orderBy}`;

    const result = await secureRequest(url, "GET", null, {
      authRequired: true,
      suppressNotifications: true,
      timeout: 24000,
      retries: 4,
    });

    // Handle Supabase response format
    let data;
    if (id) {
      // For single item queries, result is an array
      data = Array.isArray(result) && result.length > 0 ? result[0] : null;
    } else {
      // For list queries, result is the array
      data = result || [];
    }

    // Cache the result
    dataCache.set(cacheKey, {
      data,
      timestamp: Date.now(),
    });

    return data;
  } catch (error) {
    const errorMessage = toSafeString(error?.message);
    const lowerMessage = errorMessage.toLowerCase();
    const isTransientFailure =
      error?.name === "AbortError" ||
      lowerMessage.includes("failed to fetch") ||
      lowerMessage.includes("http 503") ||
      lowerMessage.includes("http 502") ||
      lowerMessage.includes("http 504");

    if (!isTransientFailure) {
      console.error(`Error loading from ${endpoint}:`, error);
    } else {
      debugWarn(`Transient fetch issue on ${endpoint}:`, errorMessage);
    }

    // Return cached data if available (even if stale)
    if (dataCache.has(cacheKey)) {
      debugLog("Using cached data. Some information may be outdated.");
      return dataCache.get(cacheKey).data;
    }

    if (!isTransientFailure) {
      console.error("Failed to load data from cloud");
    }
    return id ? null : [];
  }
}

// Clear cache function
function clearDataCache() {
  dataCache.clear();
  tempImageCache.clear();
  clearAllItemStateCache();
}

function markPublicContentCacheDirty() {
  const ts = Date.now();
  try {
    localStorage.setItem("toke_bakes_content_cache_version", `admin_${ts}`);
    if (window.API_ENDPOINTS?.FEATURED) {
      localStorage.removeItem(`${window.API_ENDPOINTS.FEATURED}_data`);
    }
    // Old specials cache key (nothing writes it since Phase 8b); kept
    // because storage keys are never removed.
    if (window.API_ENDPOINTS?.SPECIALS) {
      localStorage.removeItem(`${window.API_ENDPOINTS.SPECIALS}_data`);
    }
    localStorage.removeItem("toke_bakes_menu_cache_v2");
    localStorage.removeItem("toke_bakes_menu_options_cache_v1");
    localStorage.removeItem("hero_carousel_data");
  } catch {}

  requestAdminDynamicCacheClear();
}

/* ================== FIXED AUTHENTICATION - KEY CHANGES ================== */

// Enhanced login with rate limiting
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_TIME = 15 * 60 * 1000; // 15 minutes
const LOGIN_ATTEMPTS_STORAGE_KEY = "login_attempts";

function getStoredLoginAttempts() {
  try {
    const parsed = JSON.parse(
      sessionStorage.getItem(LOGIN_ATTEMPTS_STORAGE_KEY) ||
        '{"count":0,"timestamp":0}',
    );
    return {
      count: Math.max(0, Number(parsed?.count) || 0),
      timestamp: Math.max(0, Number(parsed?.timestamp) || 0),
    };
  } catch {
    return { count: 0, timestamp: 0 };
  }
}

function setStoredLoginAttempts(attempts) {
  try {
    sessionStorage.setItem(
      LOGIN_ATTEMPTS_STORAGE_KEY,
      JSON.stringify({
        count: Math.max(0, Number(attempts?.count) || 0),
        timestamp: Math.max(0, Number(attempts?.timestamp) || 0),
      }),
    );
  } catch {}
}

function clearStoredLoginAttempts() {
  try {
    sessionStorage.removeItem(LOGIN_ATTEMPTS_STORAGE_KEY);
  } catch {}
}

async function requestAuthSession(email, password) {
  const sanitizedEmail = sanitizeInput(email);
  const maskedEmail = maskLoginIdentifier(sanitizedEmail);
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), 12000)
    : null;

  logAdminLogin("Calling Supabase password sign-in", {
    email: maskedEmail,
  });

  try {
    const response = await fetch(
      `${SUPABASE_CONFIG.URL}/auth/v1/token?grant_type=password`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...supabaseHeaders(),
        },
        body: JSON.stringify({ email: sanitizedEmail, password }),
        signal: controller ? controller.signal : undefined,
      },
    );

    const contentType = response.headers.get("content-type") || "";
    const payload = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : null;
    const errorText =
      payload === null ? await response.text().catch(() => "") : "";

    if (!response.ok) {
      const message = toSafeString(
        payload?.msg ||
          payload?.message ||
          payload?.error_description ||
          payload?.error ||
          errorText,
        response.status === 400 || response.status === 401
          ? "Invalid email or password."
          : "Authentication failed.",
      );
      warnAdminLogin("Supabase login rejected the request", {
        email: maskedEmail,
        status: response.status,
        message,
      });
      return {
        success: false,
        message,
        status: response.status,
      };
    }

    const result = payload || {};
    const session = {
      access_token: result.access_token,
      refresh_token: result.refresh_token,
      expires_at:
        result.expires_at ||
        Math.floor(Date.now() / 1000) + (result.expires_in || 3600),
      user: result.user,
      email: (result.user && result.user.email) || sanitizedEmail,
    };

    logAdminLogin("Supabase session received", {
      email: maskLoginIdentifier(session.email),
      expiresAt: session.expires_at,
    });
    return { success: true, session };
  } catch (error) {
    const message =
      error?.name === "AbortError"
        ? "Login timed out while contacting Supabase. Please try again."
        : "Unable to reach Supabase right now. Please check your connection and try again.";
    console.error("[Admin Login] Supabase sign-in request failed:", error);
    return { success: false, message, status: 0 };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function checkIsAdmin(options = {}) {
  const { suppressNotifications = false } = options;
  const result = await secureRequest("/rest/v1/rpc/is_admin", "POST", null, {
    authRequired: true,
    suppressNotifications,
  });

  if (Array.isArray(result)) {
    return Boolean(result[0]);
  }
  return Boolean(result);
}

async function checkLogin(email, password) {
  try {
    const sanitizedEmail = sanitizeInput(email);
    const maskedEmail = maskLoginIdentifier(sanitizedEmail);
    const storedAttempts = getStoredLoginAttempts();

    logAdminLogin("Login attempt started", {
      email: maskedEmail,
    });

    if (storedAttempts.count >= MAX_LOGIN_ATTEMPTS) {
      const timeSinceFirstAttempt = Date.now() - storedAttempts.timestamp;
      if (timeSinceFirstAttempt < LOCKOUT_TIME) {
        const remainingMinutes = Math.ceil(
          (LOCKOUT_TIME - timeSinceFirstAttempt) / 60000,
        );
        return {
          success: false,
          message: `Too many login attempts. Try again in ${remainingMinutes} minutes.`,
        };
      } else {
        clearStoredLoginAttempts();
      }
    }

    if (!sanitizedEmail || !sanitizedEmail.includes("@")) {
      return {
        success: false,
        message: "Please enter a valid admin email.",
      };
    }

    if (!toSafeString(password)) {
      return {
        success: false,
        message: "Please enter your password.",
      };
    }

    const authResult = await requestAuthSession(sanitizedEmail, password);
    if (!authResult.success) {
      if (authResult.status >= 400 && authResult.status < 500) {
        const nextAttempts = {
          count: storedAttempts.count + 1,
          timestamp:
            storedAttempts.count === 0 ? Date.now() : storedAttempts.timestamp,
        };
        setStoredLoginAttempts(nextAttempts);
      }
      return {
        success: false,
        message:
          authResult.message || "Invalid email or password. Please try again.",
      };
    }

    if (!isSessionTokenUsable(authResult.session)) {
      clearSession();
      warnAdminLogin("Supabase returned an unusable session", {
        email: maskedEmail,
      });
      return {
        success: false,
        message: "Invalid session returned. Please try logging in again.",
      };
    }

    storeSession(authResult.session);
    logAdminLogin("Checking admin access", {
      email: maskedEmail,
    });

    let isAdmin = false;
    try {
      isAdmin = await checkIsAdmin({ suppressNotifications: true });
    } catch (error) {
      clearSession();
      console.error("[Admin Login] Admin access verification failed:", error);
      return {
        success: false,
        message:
          "Signed in, but admin access could not be verified. Please try again.",
      };
    }

    if (!isAdmin) {
      clearSession();
      warnAdminLogin("Admin access denied", {
        email: maskedEmail,
      });
      return {
        success: false,
        message: "Access denied. Your account is not an admin.",
      };
    }

    clearStoredLoginAttempts();
    startAdminIdle({ fresh: true });
    logAdminLogin("Login successful", {
      email: maskedEmail,
    });
    return {
      success: true,
      email: authResult.session.email || sanitizedEmail,
      session: authResult.session,
      message: "Login successful.",
    };
  } catch (error) {
    clearSession();
    console.error("[Admin Login] Unexpected login error:", error);
    return {
      success: false,
      message: "Unexpected login error. Please try again.",
    };
  }
}

// Auto sign-out (scripts/admin-idle-logout.js): 15 minutes without
// activity, or 12 hours, in any tab. Waits while a save is running.
function getAdminIdle() {
  return window.TBAdminIdle || null;
}

let adminIdleConfigured = false;
function startAdminIdle(options = {}) {
  const idle = getAdminIdle();
  if (!idle) return;
  if (!adminIdleConfigured) {
    idle.configure({
      isBusy: () => adminActionLocks.size > 0,
      signOut: async (reason, message) => {
        // End the guided tour (and practice mode) before anything else.
        try {
          window.TBAdminTour?.close("signed-out");
        } catch {}
        // Revoke only this browser's session, then the usual clean-up.
        await signOutAdmin({ scope: "local" });
        logoutAdmin({ revoke: false, broadcast: false });
        if (message) setLoginFeedback(message, "info");
      },
    });
    adminIdleConfigured = true;
  }
  idle.start(options);
}

async function signOutAdmin(options = {}) {
  return configureAdminAuthCore().signOutAdmin(options);
}

// Enhanced logout. revoke: false when the token was already revoked
// (auto sign-out); broadcast: false so other tabs stay signed in (an expired
// token in this tab only).
function logoutAdmin({ revoke = true, broadcast = true } = {}) {
  // FIRST: end the guided tour and its practice mode (admin-tour.js), at
  // once and synchronously, before anything signs out.
  try {
    window.TBAdminTour?.close("signed-out");
  } catch {}
  debugLog("Logging out admin...");

  // Clear all sensitive data
  currentAdmin = null;
  isEditing = false;
  currentEditId = null;
  getAdminIdle()?.stop({ broadcast });
  clearDataCache();
  resetLoadedTabs();
  if (revoke) signOutAdmin();
  clearSession();

  // Reset UI
  const loginScreen = document.getElementById("login-screen");
  const adminDashboard = document.getElementById("admin-dashboard");

  // "" lets the CSS display:flex centre the login card ("block" didn't).
  if (loginScreen) loginScreen.style.display = "";
  if (adminDashboard) adminDashboard.style.display = "none";
  // The dashboard may have been scrolled far down: show the card's top.
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch {
    window.scrollTo(0, 0);
  }

  // Clear forms
  resetMenuForm();
  resetCarouselForm(); // Added

  debugLog("Logged out successfully.");
}

// Updated password change for Supabase Auth
async function changePassword(currentPass, newPass, confirmPass) {
  try {
    if (newPass !== confirmPass) {
      return { success: false, message: "New passwords do not match" };
    }

    if (newPass.length < 8) {
      return {
        success: false,
        message: "Password must be at least 8 characters",
      };
    }

    const session = await ensureValidSession();
    const email = session?.email || session?.user?.email;
    if (!email) {
      return { success: false, message: "Please log in again to continue." };
    }

    const verify = await requestAuthSession(email, currentPass);
    if (!verify.success) {
      return { success: false, message: "Current password is incorrect" };
    }

    assertAdminWriteAllowed("PUT", `${SUPABASE_CONFIG.URL}/auth/v1/user`);
    const response = await fetch(`${SUPABASE_CONFIG.URL}/auth/v1/user`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...supabaseHeaders(verify.session.access_token),
      },
      body: JSON.stringify({ password: newPass }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return {
        success: false,
        message: errorText || "Failed to update password.",
      };
    }

    const refreshed = await requestAuthSession(email, newPass);
    if (refreshed.success) {
      storeSession(refreshed.session);
    }

    return {
      success: true,
      message: "Password updated successfully.",
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error("Password change error:", error);
    return { success: false, message: "Error changing password" };
  }
}

/* ================== ENHANCED CONTENT MANAGEMENT ================== */

// Common save function with validation - UPDATED WITH CAROUSEL
async function saveItem(itemType, formData, options = {}) {
  try {
    const endpoints = {
      featured: API_ENDPOINTS.FEATURED,
      menu: API_ENDPOINTS.MENU,
      carousel: API_ENDPOINTS.CAROUSEL, // Added
    };

    const endpoint = endpoints[itemType];
    if (!endpoint) {
      throw new Error(`Invalid item type: ${itemType}`);
    }

    // Validate required fields - UPDATED WITH CAROUSEL
    const requiredFields = {
      featured: ["title", "description", "image"],
      // Photo and description are optional for products (loose end 14):
      // an update leaves image out of the PATCH so the stored one is kept,
      // and a create sends image "" (the shop shows a placeholder).
      menu: ["title", "price"],
      carousel: ["alt", "image"], // Added
    };

    const missingFields = requiredFields[itemType].filter((field) => {
      const value = formData[field];
      return value === undefined || value === null || value === "";
    });
    if (missingFields.length > 0) {
      throw new Error(`Missing required fields: ${missingFields.join(", ")}`);
    }

    const payload = { ...formData };

    // Sanitize text fields
    Object.keys(payload).forEach((key) => {
      if (typeof payload[key] === "string") {
        payload[key] = sanitizeInput(payload[key]);
      }
    });

    const editingId = toSafeString(options.itemId || currentEditId).trim();
    const isUpdate = Boolean(editingId);
    const baselineVersion = (await fetchServerUpdateSignal()).contentVersion;

    let writeResult = null;
    if (isUpdate) {
      writeResult = await secureRequest(
        `${endpoint}?id=eq.${editingId}`,
        "PATCH",
        payload,
        { authRequired: true, retries: 2, timeout: 15000 },
      );
      debugLog(`${itemType} item updated successfully!`);
    } else {
      // Use a single create attempt to prevent duplicate inserts after network timeouts.
      writeResult = await secureRequest(endpoint, "POST", payload, {
        authRequired: true,
        retries: 1,
        timeout: 20000,
      });
      debugLog(`${itemType} item added successfully!`);
    }

    const savedRecord = Array.isArray(writeResult)
      ? writeResult[0] || null
      : writeResult && typeof writeResult === "object"
        ? writeResult
        : null;

    const contentVersion = await ensureContentVersionAfterWrite(
      baselineVersion,
      itemType,
    );

    // Clear cache for this endpoint
    dataCache.forEach((value, key) => {
      if (key.startsWith(endpoint)) {
        dataCache.delete(key);
      }
    });
    markPublicContentCacheDirty();
    return {
      success: true,
      operation: isUpdate ? "update" : "create",
      contentVersion,
      record: savedRecord,
    };
  } catch (error) {
    // A guided-tour practice save refused by the write guard is expected.
    if (!error?.practice) console.error(`Error saving ${itemType} item:`, error);
    return {
      success: false,
      message: error?.message || `Failed to save ${itemType} item`,
      error,
    };
  }
}

/* ================== SPECIFIC CONTENT MANAGEMENT FUNCTIONS ================== */

// Menu Items Management - FIXED: Price removed from visible display
async function renderMenuItems(forceRefresh = false) {
  const container = document.getElementById("menu-items-list");
  if (!container) return;

  try {
    const items = await loadDataFromSupabase(
      API_ENDPOINTS.MENU,
      null,
      forceRefresh,
    );
    const sortedItems = Array.isArray(items)
      ? items.slice().sort(compareRecordsByDisplayOrder)
      : [];

    if (sortedItems.length === 0) {
      cacheItemsForType("menu", []);
      container.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-utensils"></i>
          <p>No products yet. Add your first one!</p>
        </div>
      `;
      return;
    }

    const fragment = document.createDocumentFragment();
    sortedItems.forEach((item) => {
      const card = buildMenuAdminCardElement(item);
      if (card) fragment.appendChild(card);
    });

    if (!fragment.childNodes.length) {
      cacheItemsForType("menu", []);
      container.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-utensils"></i>
          <p>No products yet. Add your first one!</p>
        </div>
      `;
      return;
    }

    container.replaceChildren(fragment);
    cacheItemsForType("menu", sortedItems);
    populateMenuCategorySelect(); // keeps the current choice
    // Categories table (supabase-categories.sql): multi-select + main.
    Promise.resolve(loadAdminCategories(forceRefresh))
      .then(syncMenuCategoryMode)
      .catch(() => {});
  } catch (error) {
    console.error(`Error rendering menu items:`, error);
    cacheItemsForType("menu", []);
    container.innerHTML = `
      <div class="empty-state error">
        <i class="fas fa-exclamation-triangle"></i>
        <p>Failed to load products. Please check your connection.</p>
      </div>
    `;
  }
}

// ================== MENU CATEGORY DROPDOWN ==================
// Category is chosen from the categories the products already use, or added
// explicitly. Free text let "cake" silently become a second shop chip beside
// "cakes". The storefront folds case ("Cakes" = "cakes"), so matching here
// does the same, and also refuses a plain singular/plural near-copy.
const MENU_CATEGORY_NEW_VALUE = "__new__";

function foldMenuCategory(value) {
  return toSafeString(value).trim().toLowerCase();
}

function getKnownMenuCategories() {
  const byKey = new Map();
  const map = itemStateCache.menu;
  if (map) {
    for (const item of map.values()) {
      const raw = toSafeString(item?.category).trim();
      if (!raw) continue;
      const key = foldMenuCategory(raw);
      const entry = byKey.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        byKey.set(key, { value: raw, count: 1 });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => a.value.localeCompare(b.value));
}

function syncMenuCategoryNewField() {
  const select = document.getElementById("menu-category");
  const wrap = document.getElementById("menu-category-new-wrap");
  if (!select || !wrap) return;
  const adding = select.value === MENU_CATEGORY_NEW_VALUE;
  wrap.hidden = !adding;
  if (adding) document.getElementById("menu-category-new")?.focus();
}

// Rebuilds the options. selected: the value to select; undefined keeps the
// current choice (used when the product list reloads under an open form).
function populateMenuCategorySelect(selected) {
  const select = document.getElementById("menu-category");
  if (!select) return;
  const keep = selected === undefined ? select.value : toSafeString(selected).trim();
  const known = getKnownMenuCategories();
  const options = known.map((entry) => ({
    value: entry.value,
    label: `${entry.value} (${entry.count} ${entry.count === 1 ? "product" : "products"})`,
  }));
  // A product being edited keeps its category even if it's the only one.
  if (
    keep &&
    keep !== MENU_CATEGORY_NEW_VALUE &&
    !known.some((entry) => foldMenuCategory(entry.value) === foldMenuCategory(keep))
  ) {
    options.unshift({ value: keep, label: keep });
  }

  // createElement + textContent: category names are database values.
  select.textContent = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Choose a category";
  select.appendChild(placeholder);
  options.forEach(({ value, label }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  });
  const addNew = document.createElement("option");
  addNew.value = MENU_CATEGORY_NEW_VALUE;
  addNew.textContent = "+ Add a new category";
  select.appendChild(addNew);

  const match = options.find(
    (option) => foldMenuCategory(option.value) === foldMenuCategory(keep),
  );
  select.value =
    keep === MENU_CATEGORY_NEW_VALUE ? MENU_CATEGORY_NEW_VALUE : match ? match.value : "";
  syncMenuCategoryNewField();
}

// { value } or { error, field }.
function resolveMenuCategoryForSave() {
  const select = document.getElementById("menu-category");
  const newField = document.getElementById("menu-category-new");
  const chosen = toSafeString(select?.value).trim();
  if (chosen && chosen !== MENU_CATEGORY_NEW_VALUE) {
    return { value: chosen };
  }
  if (chosen !== MENU_CATEGORY_NEW_VALUE) {
    return { error: "Choose a category, or add a new one.", field: select };
  }
  const typed = toSafeString(newField?.value).trim().replace(/\s+/g, " ");
  if (!typed) {
    return { error: "Type a name for the new category.", field: newField };
  }
  if (typed.length > 50) {
    return { error: "Category names can be up to 50 characters.", field: newField };
  }
  const key = foldMenuCategory(typed);
  const known = getKnownMenuCategories();
  const same = known.find((entry) => foldMenuCategory(entry.value) === key);
  if (same) {
    // Same name in other capitals: use the existing one, no second chip.
    return { value: same.value };
  }
  const stem = (text) => text.replace(/s$/, "");
  const near = known.find(
    (entry) => stem(foldMenuCategory(entry.value)) === stem(key),
  );
  if (near) {
    return {
      error: `There's already a category called "${near.value}". Pick it from the list, or use a clearly different name.`,
      field: newField,
    };
  }
  return { value: typed };
}

// Current photo under the menu form. createElement, not innerHTML: the URL
// is a database value.
function renderMenuImagePreview(rawImage) {
  const preview = document.getElementById("menu-image-preview");
  if (!preview) return;
  preview.textContent = "";
  const raw = toSafeString(rawImage).trim();
  if (!raw) {
    const note = document.createElement("small");
    note.className = "form-help";
    note.textContent = "No photo yet: the shop shows a placeholder.";
    preview.appendChild(note);
    return;
  }
  const img = document.createElement("img");
  img.alt = "Current photo";
  img.decoding = "async";
  img.style.maxHeight = "150px";
  img.style.borderRadius = "8px";
  img.addEventListener(
    "error",
    () => {
      img.src = ADMIN_IMAGE_PLACEHOLDERS.menu;
    },
    { once: true },
  );
  img.src = resolveImageForDisplay(raw, ADMIN_IMAGE_PLACEHOLDERS.menu);
  preview.appendChild(img);
}

async function saveMenuItem(e) {
  e.preventDefault();
  const form = e.currentTarget || document.getElementById("menu-form");
  const submitBtn =
    e.submitter || form?.querySelector('button[type="submit"], .btn-admin');

  const titleField = document.getElementById("menu-title");
  const descriptionField = document.getElementById("menu-description");
  const priceField = document.getElementById("menu-price");
  const categoryField = document.getElementById("menu-category");
  const tagsField = document.getElementById("menu-tags");
  const availableField = document.getElementById("menu-available");
  const displayOrderField = document.getElementById("menu-display-order");
  const originalPriceField = document.getElementById("menu-original-price");
  const leadTimeField = document.getElementById("menu-lead-time");
  const imageField = document.getElementById("menu-image");
  const idField = document.getElementById("menu-id");

  clearFormFieldErrors(form);

  const title = toSafeString(titleField?.value).trim();
  const description = toSafeString(descriptionField?.value).trim();
  const rawPriceValue = Number(priceField?.value);
  const priceValue = toMoney(rawPriceValue, 0);
  const originalPriceInput = toSafeString(originalPriceField?.value).trim();
  const leadTimeInput = toSafeString(leadTimeField?.value).trim();
  // Set by editMenuItem: did the item being edited already have a value?
  const hadOriginalPrice = form?.dataset.hadOriginalPrice === "true";
  const hadLeadTime = form?.dataset.hadLeadTime === "true";
  const tagsRaw = toSafeString(tagsField?.value);
  const isAvailable = availableField?.value === "true";
  const displayOrderInput = toSafeString(displayOrderField?.value).trim();
  const imageFile = imageField?.files?.[0] || null;
  const itemId = toSafeString(idField?.value).trim();
  const isUpdate = Boolean(itemId);
  const existingUrl = isUpdate
    ? getExistingImageUrlForItem("menu", itemId)
    : "";

  if (!title || title.length > 100) {
    setFieldError(titleField, "Title must be 1-100 characters.");
    showNotification("Title must be 1-100 characters", "error");
    return;
  }

  // Categories table: ticked categories + main (the text column keeps the
  // main's name). Before the SQL has run: the single select, as before.
  const multiCategory = isMenuCategoryMultiMode();
  const categoryResult = multiCategory
    ? readMenuCategoryChoice()
    : resolveMenuCategoryForSave();
  if (categoryResult.error) {
    setFieldError(categoryResult.field || categoryField, categoryResult.error);
    showNotification(categoryResult.error, "error");
    return;
  }
  const category = multiCategory ? categoryResult.main.name : categoryResult.value;

  if (!Number.isFinite(rawPriceValue) || rawPriceValue < 0) {
    setFieldError(priceField, "Price must be 0 or higher.");
    showNotification("Price must be 0 or higher", "error");
    return;
  }

  // Phase 8a: original price (discount) and lead time. Blank = none.
  let originalPrice = null;
  if (originalPriceInput !== "") {
    const rawOriginal = Number(originalPriceInput);
    if (
      !Number.isFinite(rawOriginal) ||
      !calculateDiscountPreviewMeta(rawOriginal, priceValue)
    ) {
      setFieldError(
        originalPriceField,
        "Original price must be higher than the price, or blank.",
      );
      showNotification(
        "Original price must be higher than the price, or blank",
        "error",
      );
      return;
    }
    originalPrice = toMoney(rawOriginal, 0);
  }

  let leadTimeDays = null;
  if (leadTimeInput !== "") {
    const rawLead = Number(leadTimeInput);
    if (!Number.isInteger(rawLead) || rawLead < 1 || rawLead > 365) {
      setFieldError(
        leadTimeField,
        "Notice must be a whole number of days from 1 to 365, or blank.",
      );
      showNotification(
        "Notice must be a whole number of days from 1 to 365, or blank",
        "error",
      );
      return;
    }
    leadTimeDays = rawLead;
  }

  // Options (scripts/admin-options.js): checked before anything is saved.
  const optionsPlan = window.TBAdminOptions
    ? window.TBAdminOptions.collect()
    : { enabled: false };
  if (optionsPlan.error) {
    showNotification(optionsPlan.error, "error");
    optionsPlan.focus?.focus?.();
    return;
  }

  // The photo is optional (owner, 2026-12-20): the card has a placeholder.
  // A new product saved without one gets a warning, not a block. An edit
  // without a new file leaves the stored image alone (the image field is
  // left out of the PATCH): an empty image is not "missing a photo", and
  // there's no cached URL to send back for one. 14 of 19 products couldn't
  // be edited while a photo was required.
  const actionResult = await runAdminAction({
    actionKey: isUpdate ? `menu-update-${itemId}` : "menu-create",
    controls: [submitBtn],
    progressTitle: isUpdate ? "Updating product" : "Creating product",
    progressText: "Preparing product data...",
    task: async (progress) => {
      let displayOrder;
      if (displayOrderInput === "" && !isUpdate) {
        displayOrder = await getNextDisplayOrder(API_ENDPOINTS.MENU);
      } else {
        displayOrder = parseInt(displayOrderInput || "0", 10);
      }

      if (!Number.isFinite(displayOrder) || displayOrder < 0) {
        setFieldError(displayOrderField, "Display order must be 0 or higher.");
        throw new Error("Display order must be 0 or higher");
      }

      const existingThumbUrl = isUpdate
        ? toSafeString(getCachedItemForType("menu", itemId)?.image_thumb)
        : "";
      const upload = imageFile
        ? await processImageUpload("menu", imageFile, existingUrl, existingThumbUrl)
        : null;

      const formData = {
        title,
        description,
        price: toMoney(priceValue, 0),
        category,
        tags: parseTags(tagsRaw),
        is_available: isAvailable,
        display_order: displayOrder,
      };
      if (multiCategory) formData.main_category_id = categoryResult.main.id;
      // Calories left the form (admin round); the column stays and is not
      // sent, so a stored value is kept.
      // Phase 8a columns come from an owner-run SQL file. Send each one only
      // when it has a value, or when the item being edited already had one
      // (so clearing it sends null). Until the SQL has run, a save that
      // leaves both blank is byte-for-byte the old request and still works.
      if (originalPrice !== null || hadOriginalPrice) {
        formData.original_price = originalPrice;
      }
      if (leadTimeDays !== null || hadLeadTime) {
        formData.lead_time_days = leadTimeDays;
      }
      if (upload) {
        formData.image = upload.url;
      } else if (!isUpdate) {
        formData.image = "";
      }
      // Sent only once the column exists (R-1). A new photo without a small
      // copy clears the old one, so a card never shows the previous photo.
      if (upload && adminMenuThumbColumn === true) {
        formData.image_thumb = upload.thumbUrl || null;
      }
      // The product still saves; the owner hears once and can use Fix now.
      const thumbFailed = Boolean(
        upload && adminMenuThumbColumn === true && !upload.thumbUrl,
      );

      const result = await saveItem("menu", formData, { itemId });

      if (!result.success) {
        await rollbackUploadedImage(upload);
        throw new Error(result.message || "Failed to save product");
      }

      const recordCandidate =
        result.record && typeof result.record === "object"
          ? result.record
          : null;
      const savedRecord = {
        ...(recordCandidate || {}),
        ...formData,
        id: recordCandidate?.id || itemId || null,
      };
      if (!("image" in formData)) {
        savedRecord.image = recordCandidate?.image ?? existingUrl ?? "";
      }
      const savedId = toSafeString(savedRecord.id).trim();
      if (multiCategory && savedId) {
        await syncProductCategoryLinks(savedId, categoryResult.ids);
        await loadAdminCategories(true).catch(() => {});
      }
      // After the product row exists (a new product needs its id first).
      // The product is saved either way; a failure is reported at the end.
      let optionsChanged = false;
      let optionsError = null;
      if (optionsPlan.enabled && savedId) {
        try {
          optionsChanged = await window.TBAdminOptions.saveForProduct(
            savedId,
            optionsPlan,
          );
        } catch (error) {
          optionsError = error;
          optionsChanged = true; // part of it may have been written
          console.error("Product options save failed:", error);
        }
      }
      const normalization = await normalizeDisplayOrderConflicts(
        "menu",
        savedId,
        displayOrder,
      );

      await finalizeImageReplacement(upload);
      resetMenuForm();
      const updatedInPlace = savedId
        ? upsertItemCardInUi("menu", savedRecord)
        : false;
      if (normalization.normalized || !updatedInPlace) {
        await withPreservedScroll(() => renderMenuItems(true));
      }
      await updateItemCounts();
      progress.complete("Product saved");
      if (optionsError) {
        showNotification(optionsError.message, "error");
      } else if (!isUpdate && !upload) {
        showNotification(
          "Product saved without a photo. The shop shows a placeholder until you add one.",
          "warning",
        );
      } else if (thumbFailed) {
        showNotification(
          "Product saved, but its small photo copy could not be made. The shop shows the full photo for now; use Fix now above the product list to try again.",
          "warning",
        );
      } else if (normalization.normalized) {
        showNotification(
          "Product saved and display order normalized successfully.",
          "success",
        );
      } else {
        showNotification("Product saved successfully!", "success");
      }
      // Category links and order fixes after the save move the version on
      // again; report the latest so this tab knows the echo is its own.
      let notifyVersion = result.contentVersion;
      if (multiCategory || normalization.normalized || optionsChanged) {
        try {
          const latest = Number((await fetchServerUpdateSignal()).contentVersion);
          if (Number.isFinite(latest) && latest > Number(notifyVersion || 0)) {
            notifyVersion = latest;
          }
        } catch {}
      }
      dataSync.notifyDataChanged(result.operation, "menu", {
        contentVersion: notifyVersion,
      });
      return result;
    },
  });

  if (!actionResult.ok && !actionResult.skipped) {
    console.error("Error saving product:", actionResult.error);
    showNotification(
      actionResult.error?.message || "Failed to save product",
      "error",
    );
  }
}

async function editMenuItem(id) {
  try {
    const item = await getEditableItem("menu", id);

    if (!item) {
      showNotification("Product not found", "error");
      return;
    }

    document.getElementById("menu-id").value = item.id;
    document.getElementById("menu-title").value = item.title;
    document.getElementById("menu-description").value = item.description;
    document.getElementById("menu-price").value = item.price;
    populateMenuCategorySelect(item.category || "");
    if (isMenuCategoryMultiMode()) {
      renderMenuCategoryChecks(
        adminCategoriesForProduct(toSafeString(item.id)).map((row) => row.id),
        toSafeString(item.main_category_id),
      );
    }
    document.getElementById("menu-tags").value = Array.isArray(item.tags)
      ? item.tags.join(", ")
      : "";
    document.getElementById("menu-available").value = item.is_available
      ? "true"
      : "false";
    document.getElementById("menu-display-order").value =
      item.display_order ?? 0;
    // Phase 8a columns (absent until the owner runs the SQL file).
    const hasOriginalPrice =
      item.original_price !== null && item.original_price !== undefined;
    const hasLeadTime =
      item.lead_time_days !== null && item.lead_time_days !== undefined;
    document.getElementById("menu-original-price").value = hasOriginalPrice
      ? item.original_price
      : "";
    document.getElementById("menu-lead-time").value = hasLeadTime
      ? item.lead_time_days
      : "";
    const menuForm = document.getElementById("menu-form");
    if (menuForm) {
      menuForm.dataset.hadOriginalPrice = hasOriginalPrice ? "true" : "false";
      menuForm.dataset.hadLeadTime = hasLeadTime ? "true" : "false";
    }
    updateMenuDiscountPreview();
    const imageField = document.getElementById("menu-image");
    if (imageField) {
      imageField.required = false;
    }
    cacheTempImageForItem(item.id, resolveRecordImage(item));

    renderMenuImagePreview(resolveRecordImage(item));

    isEditing = true;
    currentEditId = id;
    revealAdminForm("menu-form-container", "menu-title");
    // Options load after the form shows (their own loading note).
    await window.TBAdminOptions?.loadForProduct(item.id);
  } catch (error) {
    console.error("Error loading product for edit:", error);
    showNotification("Failed to load product for editing", "error");
  }
}

/* ================== CAROUSEL MANAGEMENT FUNCTIONS ================== */

async function renderCarouselItems(forceRefresh = false) {
  const container = document.getElementById("carousel-admin-grid");
  if (!container) return;

  try {
    const [items] = await Promise.all([
      loadDataFromSupabase(API_ENDPOINTS.CAROUSEL, null, forceRefresh),
      // Category / product names for the cards' "Button:" line.
      loadCarouselCtaChoices().catch(() => {}),
    ]);
    const sortedItems = Array.isArray(items)
      ? items.slice().sort(compareRecordsByDisplayOrder)
      : [];

    if (sortedItems.length === 0) {
      cacheItemsForType("carousel", []);
      container.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-images"></i>
          <p>No carousel images yet. Add your first background image!</p>
        </div>
      `;
      return;
    }

    const fragment = document.createDocumentFragment();
    sortedItems.forEach((item, index) => {
      const card = buildCarouselAdminCardElement(item, index + 1);
      if (card) fragment.appendChild(card);
    });

    if (!fragment.childNodes.length) {
      cacheItemsForType("carousel", []);
      container.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-images"></i>
          <p>No carousel images yet. Add your first background image!</p>
        </div>
      `;
      return;
    }

    // Keep keyboard focus on the same button when the list is redrawn
    // (after a move, and again when the sync echo redraws it).
    const active = document.activeElement;
    const activeCard =
      active && container.contains(active) ? active.closest("[data-id]") : null;
    let focusSelector = "";
    if (activeCard) {
      if (active.classList.contains("carousel-move")) {
        focusSelector = `.carousel-move[data-direction="${active.dataset.direction === "up" ? "up" : "down"}"]`;
      } else if (active.classList.contains("btn-edit")) {
        focusSelector = ".btn-edit";
      } else if (active.classList.contains("btn-delete")) {
        focusSelector = ".btn-delete";
      }
    }
    container.replaceChildren(fragment);
    refreshOrderBadges("carousel");
    if (activeCard && focusSelector) {
      const card = Array.from(container.children).find(
        (node) => node.dataset && node.dataset.id === activeCard.dataset.id,
      );
      const target =
        card?.querySelector(`${focusSelector}:not(:disabled)`) ||
        card?.querySelector(".carousel-move:not(:disabled)");
      if (target) target.focus({ preventScroll: true });
    }
    cacheItemsForType("carousel", sortedItems);
  } catch (error) {
    console.error(`Error rendering carousel items:`, error);
    cacheItemsForType("carousel", []);
    container.innerHTML = `
      <div class="empty-state error">
        <i class="fas fa-exclamation-triangle"></i>
        <p>Failed to load carousel items. Please check your connection.</p>
      </div>
    `;
  }
}

// ================== CAROUSEL: SLIDE ORDER + BUTTON PICKER ==================
// Slides are ordered by the arrows on their cards (positions 1, 2, 3...);
// the form has no number field. The button link is built from a choice
// (category, Deals, all products, a product, custom) and stored in the same
// format as before (index.html?category=cakes, product.html?id=...), so the
// storefront (carousel.js) reads it unchanged.

const carouselCtaState = {
  categories: [], // { slug, name }
  products: [], // { id, title }
  productId: "",
  // The saved link of the slide being edited, until the owner changes the
  // choice: re-applied when categories/products arrive after the form opens.
  pendingLink: null,
};

const CAROUSEL_HTTPS_LINK_PATTERN = /^https:\/\/[^\s/?#]+\.[^\s/?#]+([/?#]\S*)?$/i;
const CAROUSEL_CUSTOM_LINK_HELP =
  "Use a page on this site (e.g. order.html) or a full address starting https://.";
const CAROUSEL_CTA_CATEGORY_PREFIX = "category:";

function getSortedCarouselSlides() {
  const map = itemStateCache.carousel;
  return map ? Array.from(map.values()).sort(compareRecordsByDisplayOrder) : [];
}

// The first active slide is the one index.html also has built in.
function getFirstLiveCarouselSlideId() {
  const first = getSortedCarouselSlides().find((slide) =>
    parseRecordBoolean(slide?.is_active, true),
  );
  return first ? toSafeString(first.id) : "";
}

function foldCarouselKey(value) {
  return toSafeString(value).trim().toLowerCase().replace(/\s+/g, " ");
}

// Categories from the categories table; while that table doesn't exist, the
// category text the products use (what ?category= matched before).
async function loadCarouselCtaChoices() {
  let state = null;
  try {
    state = await loadAdminCategories();
  } catch (error) {
    debugWarn("Carousel button picker: categories not loaded", error);
  }
  let products = toArray(state?.products);
  if (!products.length) {
    try {
      products = toArray(await loadDataFromSupabase(API_ENDPOINTS.MENU));
    } catch {}
  }
  carouselCtaState.products = products
    .map((row) => ({
      id: toSafeString(row?.id).trim(),
      title: toSafeString(row?.title).trim() || "(Untitled product)",
    }))
    .filter((row) => row.id)
    .sort((a, b) => a.title.localeCompare(b.title));

  if (state && !state.missing && state.rows.length) {
    carouselCtaState.categories = state.rows
      .filter((row) => row.slug)
      .map((row) => ({ slug: row.slug, name: row.name || row.slug }));
  } else {
    const byKey = new Map();
    products.forEach((row) => {
      const key = foldCarouselKey(row?.category);
      if (key && !byKey.has(key)) {
        byKey.set(key, { slug: key, name: formatHomeCategoryLabel(row.category) });
      }
    });
    carouselCtaState.categories = Array.from(byKey.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }
  renderCarouselCtaOptions();
  // Late arrival while editing: show the slide's real destination now.
  if (carouselCtaState.pendingLink !== null) {
    applyCarouselCtaChoice(parseCarouselCtaLink(carouselCtaState.pendingLink), {
      keepPending: true,
    });
  }
}

function getCarouselProductOptionLabel() {
  const chosen = carouselCtaState.products.find(
    (product) => product.id === carouselCtaState.productId,
  );
  return chosen ? `Product: ${chosen.title}` : "A product...";
}

// One dropdown, grouped: Categories (by name), Pages, Other.
function renderCarouselCtaOptions() {
  const select = document.getElementById("carousel-cta-type");
  if (!select) return;
  const keep = select.value;
  const option = (value, text) => {
    const el = document.createElement("option");
    el.value = value;
    el.textContent = text;
    return el;
  };
  const group = (label, options) => {
    const el = document.createElement("optgroup");
    el.label = label;
    el.append(...options);
    return el;
  };
  const fragment = document.createDocumentFragment();
  fragment.appendChild(option("", "Choose where the button goes"));
  if (carouselCtaState.categories.length) {
    fragment.appendChild(
      group(
        "Categories",
        carouselCtaState.categories.map((category) =>
          option(`${CAROUSEL_CTA_CATEGORY_PREFIX}${category.slug}`, category.name),
        ),
      ),
    );
  }
  fragment.appendChild(
    group("Pages", [option("deals", "Deals"), option("all", "All products")]),
  );
  const productOption = option("product", getCarouselProductOptionLabel());
  productOption.dataset.productOption = "true";
  fragment.appendChild(
    group("Other", [productOption, option("custom", "Custom link...")]),
  );
  select.replaceChildren(fragment);
  select.value = Array.from(select.options).some((o) => o.value === keep) ? keep : "";
}

function syncCarouselProductOptionLabel() {
  const productOption = document.querySelector(
    '#carousel-cta-type option[data-product-option="true"]',
  );
  if (productOption) productOption.textContent = getCarouselProductOptionLabel();
}

function renderCarouselCtaProductList() {
  const list = document.getElementById("carousel-cta-product-list");
  if (!list) return;
  const query = foldCarouselKey(
    document.getElementById("carousel-cta-product-search")?.value,
  );
  const selectedId = carouselCtaState.productId;
  const LIMIT = 40;
  let matches = carouselCtaState.products.filter(
    (product) => !query || foldCarouselKey(product.title).includes(query),
  );
  const extra = Math.max(0, matches.length - LIMIT);
  matches = matches.slice(0, LIMIT);
  // The chosen product stays visible whatever the search says.
  const selected = carouselCtaState.products.find((p) => p.id === selectedId);
  if (selected && !matches.includes(selected)) matches.unshift(selected);

  const fragment = document.createDocumentFragment();
  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "form-help";
    empty.textContent = carouselCtaState.products.length
      ? "No product matches that search."
      : "No products yet.";
    fragment.appendChild(empty);
  }
  matches.forEach((product) => {
    const label = document.createElement("label");
    label.className = "carousel-cta-product-option";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "carousel-cta-product";
    radio.value = product.id;
    radio.checked = product.id === selectedId;
    radio.addEventListener("change", () => {
      carouselCtaState.productId = product.id;
      carouselCtaState.pendingLink = null;
      syncCarouselProductOptionLabel();
      updateCarouselCtaPreview();
    });
    const text = document.createElement("span");
    text.textContent = product.title;
    label.append(radio, text);
    fragment.appendChild(label);
  });
  if (extra) {
    const more = document.createElement("p");
    more.className = "form-help";
    more.textContent = `${extra} more: type to narrow the list.`;
    fragment.appendChild(more);
  }
  list.replaceChildren(fragment);
}

// Shows the product picker or the custom link field when chosen.
function syncCarouselCtaDetail() {
  const type = toSafeString(document.getElementById("carousel-cta-type")?.value);
  [
    ["carousel-cta-product-wrap", "product"],
    ["carousel-cta-custom-wrap", "custom"],
  ].forEach(([wrapId, wrapType]) => {
    const wrap = document.getElementById(wrapId);
    if (wrap) wrap.hidden = type !== wrapType;
  });
  if (type === "product") renderCarouselCtaProductList();
  updateCarouselCtaPreview();
}

// { link } or { error, field } for the current choice; link "" = no button.
function buildCarouselCtaLink() {
  const typeField = document.getElementById("carousel-cta-type");
  const type = toSafeString(typeField?.value);
  if (type === "deals") return { link: "index.html?view=specials" };
  if (type === "all") return { link: "index.html?view=all" };
  if (type.startsWith(CAROUSEL_CTA_CATEGORY_PREFIX)) {
    const slug = type.slice(CAROUSEL_CTA_CATEGORY_PREFIX.length).trim();
    if (!slug) return { error: "Choose where the button goes.", field: typeField };
    return { link: `index.html?category=${encodeURIComponent(slug)}` };
  }
  if (type === "product") {
    const field = document.getElementById("carousel-cta-product-search");
    const id = carouselCtaState.productId;
    if (!id || !carouselCtaState.products.some((p) => p.id === id)) {
      return { error: "Pick the product the button opens.", field };
    }
    return { link: `product.html?id=${encodeURIComponent(id)}` };
  }
  if (type === "custom") {
    const field = document.getElementById("carousel-cta-custom");
    const link = toSafeString(field?.value).trim();
    if (!link) return { error: `Add the link. ${CAROUSEL_CUSTOM_LINK_HELP}`, field };
    if (link.length > 255) return { error: "The link can be up to 255 characters.", field };
    let valid = NAV_MENU_LINK_PATTERN.test(link);
    if (!valid && CAROUSEL_HTTPS_LINK_PATTERN.test(link)) {
      try {
        valid = new URL(link).protocol === "https:";
      } catch {
        valid = false;
      }
    }
    if (!valid) return { error: `That link doesn't look right. ${CAROUSEL_CUSTOM_LINK_HELP}`, field };
    return { link };
  }
  return { link: "" };
}

function updateCarouselCtaPreview() {
  const preview = document.getElementById("carousel-cta-preview");
  if (!preview) return;
  const type = toSafeString(document.getElementById("carousel-cta-type")?.value);
  const result = type ? buildCarouselCtaLink() : { link: "" };
  if (!result.link) {
    preview.textContent = "";
    return;
  }
  // The dropdown can cut a long product name short on phones: name it here.
  const product =
    type === "product"
      ? carouselCtaState.products.find((p) => p.id === carouselCtaState.productId)
      : null;
  preview.textContent = product
    ? `Button opens: ${product.title} (${result.link})`
    : `Button opens: ${result.link}`;
}

// Reads a saved link back into a choice. Anything that isn't exactly one of
// the built formats (or points at a category/product that isn't known)
// opens as a custom link, unchanged.
function parseCarouselCtaLink(rawLink) {
  const link = toSafeString(rawLink).trim();
  if (!link) return { type: "" };
  const custom = { type: "custom", value: link };
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith("//")) return custom;
  let url;
  try {
    url = new URL(link, `${window.location.origin}/`);
  } catch {
    return custom;
  }
  if (url.hash) return custom;
  const keys = Array.from(url.searchParams.keys());
  if (keys.length !== 1) return custom;
  const path = url.pathname.replace(/^\/+/, "");
  const key = keys[0];
  const value = url.searchParams.get(key) || "";
  if (path === "index.html" || path === "") {
    if (key === "view" && value === "specials") return { type: "deals" };
    if (key === "view" && value === "all") return { type: "all" };
    if (key === "category") {
      const folded = foldCarouselKey(value);
      const match = carouselCtaState.categories.find(
        (category) => foldCarouselKey(category.slug) === folded,
      );
      if (match) return { type: "category", value: match.slug };
    }
    return custom;
  }
  if (path === "product.html" && key === "id") {
    if (carouselCtaState.products.some((p) => p.id === value)) {
      return { type: "product", value };
    }
  }
  return custom;
}

// Short wording for the slide card: "Cakes", "Deals", a product name...
function describeCarouselCtaLink(link) {
  const choice = parseCarouselCtaLink(link);
  if (choice.type === "deals") return "Deals";
  if (choice.type === "all") return "All products";
  if (choice.type === "category") {
    const match = carouselCtaState.categories.find((c) => c.slug === choice.value);
    return match ? `${match.name} (category)` : link;
  }
  if (choice.type === "product") {
    const match = carouselCtaState.products.find((p) => p.id === choice.value);
    return match ? `${match.title} (product)` : link;
  }
  return link;
}

function applyCarouselCtaChoice(choice, { keepPending = false } = {}) {
  const typeField = document.getElementById("carousel-cta-type");
  const customField = document.getElementById("carousel-cta-custom");
  const searchField = document.getElementById("carousel-cta-product-search");
  if (!keepPending) carouselCtaState.pendingLink = null;
  carouselCtaState.productId = choice.type === "product" ? choice.value : "";
  syncCarouselProductOptionLabel();
  if (typeField) {
    typeField.value =
      choice.type === "category"
        ? `${CAROUSEL_CTA_CATEGORY_PREFIX}${choice.value}`
        : choice.type || "";
  }
  if (customField) customField.value = choice.type === "custom" ? choice.value : "";
  if (searchField) searchField.value = "";
  syncCarouselCtaDetail();
}

function setCarouselFirstNote(visible) {
  const note = document.getElementById("carousel-first-note");
  if (note) note.hidden = !visible;
}

function initCarouselCtaPicker() {
  const typeField = document.getElementById("carousel-cta-type");
  if (!typeField || typeField.dataset.bound === "true") return;
  typeField.dataset.bound = "true";
  renderCarouselCtaOptions();
  // Any change by the owner ends the "re-apply the saved link" wait.
  const ownerChanged = () => {
    carouselCtaState.pendingLink = null;
  };
  typeField.addEventListener("change", () => {
    ownerChanged();
    syncCarouselCtaDetail();
  });
  document.getElementById("carousel-cta-custom")?.addEventListener("input", () => {
    ownerChanged();
    updateCarouselCtaPreview();
  });
  document
    .getElementById("carousel-cta-product-search")
    ?.addEventListener("input", renderCarouselCtaProductList);
}

// Up/down arrows on a slide card. Saves at once and renumbers every slide
// 1, 2, 3... in two passes (first out of the way to 1000+, then into place)
// so no two slides ever share a number mid-way.
async function moveCarouselSlide(id, direction) {
  const step = direction === "up" ? -1 : 1;
  const grid = document.getElementById("carousel-admin-grid");
  const controls = grid ? Array.from(grid.querySelectorAll(".carousel-move")) : [];
  const actionResult = await runAdminAction({
    actionKey: "carousel-reorder",
    controls,
    progressTitle: "Moving slide",
    progressText: "Saving the new order...",
    task: async (progress) => {
      const fresh = await loadDataFromSupabase(API_ENDPOINTS.CAROUSEL, null, true);
      const slides = toArray(fresh).slice().sort(compareRecordsByDisplayOrder);
      const index = slides.findIndex((slide) => toSafeString(slide?.id) === id);
      const target = index + step;
      if (index < 0 || target < 0 || target >= slides.length) {
        await renderCarouselItems(true);
        return { moved: false };
      }
      const firstLive = () =>
        toSafeString(slides.find((slide) => parseRecordBoolean(slide?.is_active, true))?.id);
      const firstBefore = firstLive();
      const [moved] = slides.splice(index, 1);
      slides.splice(target, 0, moved);
      const firstChanged = firstLive() !== firstBefore;
      const changed = slides
        .map((slide, i) => ({ id: toSafeString(slide.id), order: i + 1, i, current: slide.display_order }))
        .filter((row) => parseDisplayOrderValue(row.current, -1) !== row.order);
      if (!changed.length) return { moved: false };

      const endpoint = API_ENDPOINTS.CAROUSEL;
      const patch = (row, order) =>
        secureRequest(
          `${endpoint}?id=eq.${encodeURIComponent(row.id)}`,
          "PATCH",
          { display_order: order },
          { authRequired: true, retries: 2, timeout: 12000, suppressNotifications: true },
        );
      const baselineVersion = (await fetchServerUpdateSignal()).contentVersion;
      for (const row of changed) await patch(row, 1000 + row.i);
      setAdminCrudProgress(55, "Almost done...");
      for (const row of changed) await patch(row, row.order);

      const contentVersion = await ensureContentVersionAfterWrite(
        baselineVersion,
        "carousel",
      );
      invalidateEndpointCache(endpoint);
      markPublicContentCacheDirty();
      await withPreservedScroll(() => renderCarouselItems(true));
      progress.complete("Slide moved");
      dataSync.notifyDataChanged("update", "carousel", { contentVersion });
      return { moved: true, firstChanged };
    },
  });

  if (actionResult.ok && actionResult.value?.moved) {
    if (actionResult.value.firstChanged) {
      showNotification(
        "Slide moved. The first slide changed: ask for index.html to be updated so visitors don't briefly see the old one.",
        "info",
      );
    } else {
      showNotification("Slide moved.", "success");
    }
    const card = document.querySelector(
      `#carousel-admin-grid [data-id="${id.replace(/"/g, '\\"')}"]`,
    );
    const focusTarget =
      card?.querySelector(`.carousel-move[data-direction="${direction}"]:not(:disabled)`) ||
      card?.querySelector(".carousel-move:not(:disabled)");
    if (focusTarget) focusTarget.focus();
  } else if (!actionResult.ok && !actionResult.skipped) {
    showNotification(
      actionResult.error?.message || "Couldn't move the slide. Try again.",
      "error",
    );
    await renderCarouselItems(true).catch(() => {});
  }
}

async function saveCarouselItem(e) {
  e.preventDefault();
  const form = e.currentTarget || document.getElementById("carousel-form");
  const submitBtn =
    e.submitter || form?.querySelector('button[type="submit"], .btn-admin');

  const altField = document.getElementById("carousel-alt");
  const titleField = document.getElementById("carousel-title");
  const subtitleField = document.getElementById("carousel-subtitle");
  const ctaTextField = document.getElementById("carousel-cta-text");
  const ctaTypeField = document.getElementById("carousel-cta-type");
  const activeField = document.getElementById("carousel-active");
  const imageField = document.getElementById("carousel-image");
  const idField = document.getElementById("carousel-id");

  clearFormFieldErrors(form);

  const alt = toSafeString(altField?.value).trim();
  const title = toSafeString(titleField?.value).trim();
  const subtitle = toSafeString(subtitleField?.value).trim();
  const ctaText = toSafeString(ctaTextField?.value).trim();
  const ctaType = toSafeString(ctaTypeField?.value);
  const isActive = activeField?.value === "true";
  const imageFile = imageField?.files?.[0] || null;
  const itemId = toSafeString(idField?.value).trim();
  const isUpdate = Boolean(itemId);
  const existingUrl = isUpdate
    ? getExistingImageUrlForItem("carousel", itemId)
    : "";

  // First problem wins: its field is marked and focused, and a toast says it.
  const fail = (field, message) => {
    setFieldError(field, message);
    showNotification(message, "error");
    if (field && typeof field.focus === "function") field.focus();
  };

  if (!alt || alt.length > 255) {
    fail(altField, "Add a short photo description (up to 255 characters).");
    return;
  }

  if (!title) {
    fail(titleField, "Add a title: it's the big heading on the slide.");
    return;
  }
  if (title.length > 100) {
    fail(titleField, "Title must be 100 characters or fewer.");
    return;
  }

  if (!subtitle) {
    fail(subtitleField, "Add a subtitle: it's the line under the title.");
    return;
  }
  if (subtitle.length > 200) {
    fail(subtitleField, "Subtitle must be 200 characters or fewer.");
    return;
  }

  // Button text and destination: both or neither.
  if (ctaText && !ctaType) {
    fail(ctaTypeField, "Choose where the button goes, or clear the button text for no button.");
    return;
  }
  if (!ctaText && ctaType) {
    fail(ctaTextField, 'Add the button text, or set "Button goes to" back to "Choose where the button goes" for no button.');
    return;
  }
  if (ctaText.length > 50) {
    fail(ctaTextField, "Button text can be up to 50 characters.");
    return;
  }
  const ctaResult = buildCarouselCtaLink();
  if (ctaResult.error) {
    fail(ctaResult.field, ctaResult.error);
    return;
  }
  const ctaLink = ctaText ? ctaResult.link : "";

  if (!imageFile && !existingUrl) {
    fail(imageField, "Choose a photo for the slide.");
    return;
  }

  const actionResult = await runAdminAction({
    actionKey: isUpdate ? `carousel-update-${itemId}` : "carousel-create",
    controls: [submitBtn],
    progressTitle: isUpdate
      ? "Updating carousel slide"
      : "Creating carousel slide",
    progressText: "Preparing carousel data...",
    task: async (progress) => {
      // Order is set by the card arrows. A new slide goes at the end; an
      // edit leaves its place alone (display_order not sent).
      const displayOrder = isUpdate
        ? null
        : await getNextDisplayOrder(API_ENDPOINTS.CAROUSEL);

      const upload = await processImageUpload(
        "carousel",
        imageFile,
        existingUrl,
      );

      const formData = {
        alt,
        title: title || null,
        subtitle: subtitle || null,
        cta_text: ctaText || null,
        cta_link: ctaLink || null,
        is_active: isActive,
        image: upload.url,
      };
      if (displayOrder !== null) formData.display_order = displayOrder;

      const result = await saveItem("carousel", formData, { itemId });

      if (!result.success) {
        await rollbackUploadedImage(upload);
        throw new Error(result.message || "Failed to save carousel image");
      }

      const firstBefore = getFirstLiveCarouselSlideId();
      await finalizeImageReplacement(upload);
      resetCarouselForm();
      // Redrawn from the server so every card shows its real position.
      invalidateEndpointCache(API_ENDPOINTS.CAROUSEL);
      await withPreservedScroll(() => renderCarouselItems(true));
      await updateItemCounts();
      progress.complete("Slide saved");
      const firstAfter = getFirstLiveCarouselSlideId();
      const savedId = toSafeString(result.record?.id || itemId).trim();
      if (firstAfter && (firstAfter === savedId || (firstBefore && firstAfter !== firstBefore))) {
        showNotification(
          "Slide saved. It's the first slide, so ask for index.html to be updated too.",
          "info",
        );
      } else {
        showNotification("Slide saved.", "success");
      }
      dataSync.notifyDataChanged(result.operation, "carousel", {
        contentVersion: result.contentVersion,
      });
      return result;
    },
  });

  if (!actionResult.ok && !actionResult.skipped) {
    console.error("Error saving carousel item:", actionResult.error);
    showNotification(
      actionResult.error?.message || "Failed to save carousel item",
      "error",
    );
  }
}

async function editCarouselItem(id) {
  try {
    const item = await getEditableItem("carousel", id);

    if (!item) {
      showNotification("Carousel item not found", "error");
      return;
    }

    document.getElementById("carousel-id").value = item.id;
    document.getElementById("carousel-alt").value = item.alt;
    document.getElementById("carousel-title").value = item.title || "";
    document.getElementById("carousel-subtitle").value = item.subtitle || "";
    document.getElementById("carousel-cta-text").value = item.cta_text || "";
    clearFormFieldErrors(document.getElementById("carousel-form"));
    // Show the saved destination with what is loaded now, and again once
    // categories/products arrive. A saved link without button text (or the
    // reverse) opens as-is; saving asks for the missing half.
    applyCarouselCtaChoice(parseCarouselCtaLink(item.cta_link));
    carouselCtaState.pendingLink = toSafeString(item.cta_link).trim();
    Promise.resolve(loadCarouselCtaChoices()).catch(() => {});
    if (!itemStateCache.carousel?.size) {
      // The list cache was just cleared by a sync; reload it for the note.
      const slides = await loadDataFromSupabase(API_ENDPOINTS.CAROUSEL).catch(() => []);
      cacheItemsForType("carousel", toArray(slides).slice().sort(compareRecordsByDisplayOrder));
    }
    setCarouselFirstNote(toSafeString(item.id) === getFirstLiveCarouselSlideId());
    document.getElementById("carousel-active").value = item.is_active
      ? "true"
      : "false";
    const imageField = document.getElementById("carousel-image");
    if (imageField) {
      imageField.required = false;
    }
    cacheTempImageForItem(item.id, resolveRecordImage(item));

    const preview = document.getElementById("carousel-image-preview");
    const previewImg = document.createElement("img");
    previewImg.alt = "Current image";
    previewImg.decoding = "async";
    previewImg.className = "carousel-form-preview-img";
    previewImg.addEventListener(
      "error",
      () => {
        previewImg.src = ADMIN_IMAGE_PLACEHOLDERS.carousel;
      },
      { once: true },
    );
    previewImg.src = resolveImageForDisplay(
      resolveRecordImage(item),
      ADMIN_IMAGE_PLACEHOLDERS.carousel,
    );
    preview.replaceChildren(previewImg);

    isEditing = true;
    currentEditId = id;
    revealAdminForm("carousel-form-container", "carousel-alt");
  } catch (error) {
    console.error("Error loading carousel item for edit:", error);
    showNotification("Failed to load carousel item for editing", "error");
  }
}

/* ================== STORAGE MANAGEMENT ================== */

function formatStorageMb(bytes) {
  const value = Math.max(0, Number(bytes) || 0) / BYTES_PER_MB;
  return value.toFixed(2);
}

function getStorageCapacityBytes() {
  const mb = Number(storagePlanLimitMb);
  return (Number.isFinite(mb) && mb > 0 ? mb : STORAGE_DEFAULT_LIMIT_MB) * BYTES_PER_MB;
}

// "1 GB", "1.5 GB", "750 MB".
function formatStorageLimit(mb = storagePlanLimitMb) {
  const value = Number(mb) || STORAGE_DEFAULT_LIMIT_MB;
  if (value >= 1024) {
    const gb = value / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${Math.round(value)} MB`;
}

// Plain size for people: KB under 1 MB, MB under 1 GB, then GB.
function formatStorageSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < BYTES_PER_MB) return `${Math.round(value / 1024)} KB`;
  if (value < 1024 * BYTES_PER_MB) return `${(value / BYTES_PER_MB).toFixed(1)} MB`;
  return `${(value / (1024 * BYTES_PER_MB)).toFixed(2)} GB`;
}

function getStoragePercent(usedBytes) {
  if (!Number.isFinite(usedBytes) || usedBytes <= 0) return 0;
  return Math.min((usedBytes / getStorageCapacityBytes()) * 100, 100);
}

function getStorageState(percentage) {
  if (percentage >= 90) return "danger";
  if (percentage >= 80) return "warning";
  return "ok";
}

function getAllStorageItems(itemsByType = {}) {
  return [
    ...(Array.isArray(itemsByType.featured) ? itemsByType.featured : []),
    ...(Array.isArray(itemsByType.menu) ? itemsByType.menu : []),
    ...(Array.isArray(itemsByType.carousel) ? itemsByType.carousel : []),
  ];
}

function parseStorageObjectSize(item) {
  const metadata = item?.metadata || {};
  const candidates = [
    item?.size,
    metadata.size,
    metadata.contentLength,
    metadata.content_length,
    metadata.contentlength,
    metadata["content-length"],
  ];

  for (const candidate of candidates) {
    const value = Number(candidate);
    if (Number.isFinite(value) && value >= 0) return value;
  }

  return null;
}

async function fetchStorageJson(url, options = {}, timeoutMs = 12000) {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller?.signal,
    });

    if (!response.ok) {
      const message = await response.text().catch(() => "");
      throw new Error(message || `Storage request failed (${response.status})`);
    }

    return await response.json();
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

// Fallback when get_storage_usage() isn't installed yet: walk the bucket with
// the Storage list API. A folder comes back as an entry without an id; the old
// code skipped those, so menu-items/thumbs/ was never counted. Now it
// descends into them (up to 4 levels) and counts only real files.
async function getBucketUsage(bucket, prefix = "", depth = 0) {
  const session = await ensureValidSession();
  if (!session?.access_token) {
    throw new Error("Authentication required to inspect storage");
  }

  let offset = 0;
  let totalBytes = 0;
  let objectCount = 0;
  let unknownCount = 0;
  const folders = [];

  while (true) {
    const objects = await fetchStorageJson(
      `${SUPABASE_CONFIG.URL}/storage/v1/object/list/${encodeURIComponent(bucket)}`,
      {
        method: "POST",
        headers: {
          ...supabaseHeaders(session.access_token),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prefix,
          limit: STORAGE_LIST_PAGE_SIZE,
          offset,
          sortBy: { column: "name", order: "asc" },
        }),
      },
    );

    if (!Array.isArray(objects)) {
      throw new Error(`Unexpected storage response for ${bucket}`);
    }

    objects.forEach((item) => {
      const isFolder = !item?.id && !item?.metadata && toSafeString(item?.name);
      if (isFolder) {
        folders.push(`${prefix}${item.name}/`);
        return;
      }
      objectCount += 1;
      const size = parseStorageObjectSize(item);
      if (Number.isFinite(size)) {
        totalBytes += size;
      } else {
        unknownCount += 1;
      }
    });

    if (objects.length < STORAGE_LIST_PAGE_SIZE) break;
    offset += STORAGE_LIST_PAGE_SIZE;
  }

  if (depth < 4) {
    for (const folder of folders) {
      const sub = await getBucketUsage(bucket, folder, depth + 1);
      totalBytes += sub.totalBytes;
      objectCount += sub.objectCount;
      unknownCount += sub.unknownCount;
    }
  }

  return { bucket, totalBytes, objectCount, unknownCount };
}

// get_storage_usage() (supabase-storage-usage.sql): exact sizes of every
// bucket from storage.objects, plus the plan limit. null when not installed.
async function fetchStorageUsageFromDatabase() {
  try {
    const result = await secureRequest(STATS_ENDPOINTS.storage, "POST", {}, {
      authRequired: true,
      suppressNotifications: true,
      retries: 1,
      timeout: 15000,
    });
    const data = Array.isArray(result) ? result[0] : result;
    if (!data || !Array.isArray(data.buckets)) return null;
    const limit = Number(data.plan_limit_mb);
    if (Number.isFinite(limit) && limit > 0) storagePlanLimitMb = limit;
    return {
      source: "database",
      usedBytes: Number(data.total_bytes) || 0,
      objectCount: Number(data.total_objects) || 0,
      unknownCount: data.buckets.reduce((sum, b) => sum + (Number(b.unmeasured) || 0), 0),
      buckets: data.buckets.map((b) => ({
        bucket: toSafeString(b.bucket),
        objectCount: Number(b.objects) || 0,
        totalBytes: Number(b.bytes) || 0,
      })),
    };
  } catch (error) {
    if (Number(error?.status) !== 404) throw error;
    return null;
  }
}

async function getActualStorageUsage() {
  const fromDatabase = await fetchStorageUsageFromDatabase();
  if (fromDatabase) return fromDatabase;

  const buckets = Array.from(new Set(Object.values(STORAGE_BUCKETS)));
  const results = await Promise.all(buckets.map((bucket) => getBucketUsage(bucket)));

  return results.reduce(
    (acc, result) => {
      acc.usedBytes += result.totalBytes;
      acc.objectCount += result.objectCount;
      acc.unknownCount += result.unknownCount;
      acc.buckets.push({
        bucket: result.bucket,
        objectCount: result.objectCount,
        totalBytes: result.totalBytes,
      });
      return acc;
    },
    {
      source: "bucket",
      usedBytes: 0,
      objectCount: 0,
      unknownCount: 0,
      buckets: [],
    },
  );
}

async function getRemoteImageSize(imageUrl) {
  if (!imageUrl) return null;

  try {
    const response = await fetch(imageUrl, {
      method: "HEAD",
      cache: "no-store",
    });
    const contentLength = Number(response.headers.get("content-length"));
    return Number.isFinite(contentLength) && contentLength >= 0
      ? contentLength
      : null;
  } catch (error) {
    console.warn("Failed to fetch image size for", imageUrl, error);
    return null;
  }
}

async function getEstimatedStorageUsage(itemsByType) {
  const allItems = getAllStorageItems(itemsByType);
  const seenImages = new Set();
  const unknownImages = [];
  let usedBytes = 0;

  allItems.forEach((item) => {
    const imageUrl = toSafeString(resolveRecordImage(item)).trim();
    if (!imageUrl || seenImages.has(imageUrl)) return;

    seenImages.add(imageUrl);
    const fileSize = Number(item?.file_size);

    if (Number.isFinite(fileSize) && fileSize > 0) {
      usedBytes += fileSize;
    } else {
      unknownImages.push(imageUrl);
    }
  });

  const measuredSizes = await Promise.all(
    unknownImages.map((imageUrl) => getRemoteImageSize(imageUrl)),
  );
  const unknownCount = measuredSizes.filter((size) => !Number.isFinite(size)).length;

  measuredSizes.forEach((size) => {
    if (Number.isFinite(size) && size > 0) {
      usedBytes += size;
    }
  });

  return {
    source: "estimate",
    usedBytes,
    itemCount: allItems.length,
    objectCount: seenImages.size,
    unknownCount,
  };
}

async function loadStorageItemsForEstimate() {
  const [featured, menu, carousel] = await Promise.all([
    loadDataFromSupabase(API_ENDPOINTS.FEATURED),
    loadDataFromSupabase(API_ENDPOINTS.MENU),
    loadDataFromSupabase(API_ENDPOINTS.CAROUSEL),
  ]);

  return { featured, menu, carousel };
}

function renderStorageUsage(usage) {
  const usedBytes = Math.max(0, Number(usage?.usedBytes) || 0);
  const capacityBytes = getStorageCapacityBytes();
  const remainingBytes = Math.max(capacityBytes - usedBytes, 0);
  const percentage = getStoragePercent(usedBytes);
  const percentageText = percentage.toFixed(1);
  const state = getStorageState(percentage);
  const mbUsed = formatStorageMb(usedBytes);
  const mbLeft = formatStorageMb(remainingBytes);
  const usedText = formatStorageSize(usedBytes);
  const leftText = formatStorageSize(remainingBytes);
  const limitText = formatStorageLimit();
  const unknownCount = Number(usage?.unknownCount) || 0;

  const storageUsedEl = document.getElementById("storage-used");
  const storageLimitEl = document.getElementById("storage-limit");
  const storagePercentEl = document.getElementById("storage-percent");
  const storageFillEl = document.getElementById("storage-fill");
  const storageBarEl = document.querySelector(".storage-bar");
  const storageInfoEl = document.getElementById("storage-info");

  // The card shows only the total. The Stats tab has the per-folder
  // breakdown and how it was measured.
  const failed = usage?.source === "error";
  if (storageUsedEl) storageUsedEl.textContent = usedText;
  if (storageLimitEl) storageLimitEl.textContent = limitText;
  if (storagePercentEl)
    storagePercentEl.textContent = failed ? "\u2014" : `${percentageText}%`;

  if (storageFillEl) {
    storageFillEl.style.width = `${percentage}%`;
    storageFillEl.dataset.state = state;
  }

  if (storageBarEl) {
    storageBarEl.setAttribute("aria-valuenow", percentageText);
    const barText = failed
      ? "Couldn't check storage usage."
      : `${usedText} of ${limitText} used, ${leftText} left`;
    storageBarEl.setAttribute("aria-valuetext", barText);
    storageBarEl.title = failed
      ? barText
      : `${usedText} of ${limitText} used`;
  }

  const unmeasuredNote =
    unknownCount > 0 ? ` ${unknownCount} file(s) have no size recorded.` : "";
  if (storageInfoEl) {
    storageInfoEl.textContent =
      `${usedText} used of ${limitText} (${leftText} left, ${percentageText}%)${unmeasuredNote}`;
  }

  return {
    mbUsed,
    mbLeft,
    percentage: percentageText,
    state,
    unknownCount,
  };
}

const STORAGE_BUCKET_LABELS = {
  "menu-items": "Product photos",
  "hero-carousel": "Home page slides",
  "featured-items": "Featured photos (no longer used)",
  specials: "Specials photos (no longer used)",
};

// Stats tab: per-folder breakdown and the plan limit input.
function renderStorageBreakdown(usage) {
  const summary = document.getElementById("stats-storage-summary");
  const body = document.getElementById("stats-storage-body");
  const input = document.getElementById("storage-limit-input");
  if (input && document.activeElement !== input) {
    input.value = String(Math.round(Number(storagePlanLimitMb) || STORAGE_DEFAULT_LIMIT_MB));
  }
  if (!summary || !body) return;
  clearChildren(body);
  if (!usage) {
    summary.textContent = "Checking storage usage...";
    return;
  }

  const used = Math.max(0, Number(usage.usedBytes) || 0);
  const percent = getStoragePercent(used).toFixed(1);
  let how = "";
  if (usage.source === "database") how = "Exact sizes from Supabase Storage.";
  else if (usage.source === "bucket")
    how = "Counted by listing the folders. Run supabase-storage-usage.sql for exact sizes.";
  else how = "Only an estimate: run supabase-storage-usage.sql for exact sizes.";
  summary.textContent =
    `${formatStorageSize(used)} of ${formatStorageLimit()} used (${percent}%). ${how}`;

  const buckets = Array.isArray(usage.buckets) ? usage.buckets : [];
  if (!buckets.length) {
    const tr = document.createElement("tr");
    const td = statsEl("td", "stats-empty", "No folder breakdown available.");
    td.colSpan = 3;
    tr.appendChild(td);
    body.appendChild(tr);
    return;
  }
  buckets
    .slice()
    .sort((a, b) => (Number(b.totalBytes) || 0) - (Number(a.totalBytes) || 0))
    .forEach((b) => {
      const tr = document.createElement("tr");
      const name = statsEl("td", "", STORAGE_BUCKET_LABELS[b.bucket] || b.bucket);
      tr.appendChild(name);
      tr.appendChild(statsEl("td", "", formatStatsCount(b.objectCount)));
      tr.appendChild(statsEl("td", "", formatStorageSize(b.totalBytes)));
      body.appendChild(tr);
    });
}

async function updateStorageUsage(preloadedItemsByType = null) {
  try {
    let usage;

    try {
      usage = await getActualStorageUsage();
    } catch (bucketError) {
      console.warn(
        "Falling back to estimated media storage usage:",
        bucketError,
      );
      const itemsByType =
        preloadedItemsByType || (await loadStorageItemsForEstimate());
      usage = await getEstimatedStorageUsage(itemsByType);
    }

    lastStorageUsage = usage;
    const rendered = renderStorageUsage(usage);
    renderStorageBreakdown(usage);
    const usedPercentage = Number(rendered.percentage);

    if (usedPercentage >= 90) {
      showNotification("CRITICAL: Media storage usage is at 90%+!", "error");
    } else if (usedPercentage >= 80) {
      showNotification(
        `Warning: media storage is ${rendered.percentage}% full (${formatStorageSize(usage.usedBytes)} of ${formatStorageLimit()}).`,
        "warning",
      );
    }

    return {
      ...usage,
      ...rendered,
      itemCount:
        usage.itemCount ||
        getAllStorageItems(preloadedItemsByType || {}).length ||
        0,
    };
  } catch (error) {
    console.error("Error updating storage usage:", error);
    const fallback = renderStorageUsage({
      source: "error",
      usedBytes: 0,
      objectCount: 0,
      unknownCount: 0,
    });
    return { ...fallback, itemCount: 0 };
  }
}

async function updateItemCounts() {
  try {
    const [featured, menu, carousel] = await Promise.all([
      loadDataFromSupabase(API_ENDPOINTS.FEATURED),
      loadDataFromSupabase(API_ENDPOINTS.MENU),
      loadDataFromSupabase(API_ENDPOINTS.CAROUSEL), // Added carousel
    ]);

    const countFeatured = document.getElementById("count-featured");
    const countMenu = document.getElementById("count-menu");
    const countCarousel = document.getElementById("count-carousel");

    if (countFeatured) countFeatured.textContent = featured.length || 0;
    if (countMenu) countMenu.textContent = menu.length || 0;
    if (countCarousel) countCarousel.textContent = carousel.length || 0;

    await updateStorageUsage();
  } catch (error) {
    console.error("Error updating counts:", error);
  }
}

/* ================== ENHANCED DATA BACKUP/RESTORE ================== */

async function exportData() {
  try {
    showNotification("Preparing export...", "info");

    // No specials since Phase 8b: they are menu items (format 2.3.0).
    const [featured, menu, carousel] = await Promise.all([
      loadDataFromSupabase(API_ENDPOINTS.FEATURED),
      loadDataFromSupabase(API_ENDPOINTS.MENU),
      loadDataFromSupabase(API_ENDPOINTS.CAROUSEL), // Added carousel
    ]);

    const data = {
      featured,
      menu,
      carousel, // Added carousel
      exportDate: new Date().toISOString(),
      version: "2.3.0",
      source: "Toke Bakes CMS",
      itemCount: {
        featured: featured.length,
        menu: menu.length,
        carousel: carousel.length, // Added carousel
      },
    };

    // Create and download file
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `toke-bakes-backup-${
      new Date().toISOString().split("T")[0]
    }.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showNotification("Data exported successfully!", "success");
  } catch (error) {
    console.error("Error exporting data:", error);
    showNotification("Failed to export data", "error");
  }
}

async function importData(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);

    // Validate backup file - UPDATED WITH CAROUSEL
    if (
      !Array.isArray(data.featured) ||
      !Array.isArray(data.menu) ||
      !Array.isArray(data.carousel)
    ) {
      showNotification("Invalid backup file format", "error");
      return;
    }
    // Backups made before Phase 8b carry a `specials` array. The table is
    // retired (those rows are menu items now), so it is never imported.
    const skippedSpecials = Array.isArray(data.specials)
      ? data.specials.length
      : 0;

    const confirmed = await showPopup({
      title: "Import Data",
      message:
        "WARNING: This will replace ALL current data. This action cannot be undone.\n\nAre you sure you want to continue?",
      type: "warning",
      showCancel: true,
      cancelText: "Cancel",
      confirmText: "Import",
    });

    if (!confirmed) {
      return;
    }

    const importDataBtn = document.getElementById("import-data");
    const actionResult = await runAdminAction({
      actionKey: "import-data",
      controls: [importDataBtn],
      progressTitle: "Importing data",
      progressText: "Uploading backup payload...",
      task: async (progress) => {
        const baselineVersion = (await fetchServerUpdateSignal())
          .contentVersion;

        await Promise.all([
          secureRequest(
            `${API_ENDPOINTS.FEATURED}?id=not.is.null`,
            "DELETE",
            null,
            {
              authRequired: true,
              suppressNotifications: true,
              timeout: 26000,
            },
          ),
          secureRequest(
            `${API_ENDPOINTS.MENU}?id=not.is.null`,
            "DELETE",
            null,
            {
              authRequired: true,
              suppressNotifications: true,
              timeout: 26000,
            },
          ),
          secureRequest(
            `${API_ENDPOINTS.CAROUSEL}?id=not.is.null`,
            "DELETE",
            null,
            {
              authRequired: true,
              suppressNotifications: true,
              timeout: 26000,
            },
          ),
        ]);
        setAdminCrudProgress(28, "Importing records...");

        const totalItems =
          data.featured.length +
          data.menu.length +
          data.carousel.length;
        let imported = 0;

        const importBatch = async (items, endpoint) => {
          for (const item of items) {
            await secureRequest(endpoint, "POST", item, { authRequired: true });
            imported++;
            const ratio = totalItems > 0 ? imported / totalItems : 1;
            const nextProgress = Math.min(90, Math.round(28 + ratio * 62));
            setAdminCrudProgress(
              nextProgress,
              `Imported ${imported}/${totalItems}`,
            );
            await new Promise((resolve) => setTimeout(resolve, 70));
          }
        };

        await importBatch(data.featured, API_ENDPOINTS.FEATURED);
        await importBatch(data.menu, API_ENDPOINTS.MENU);
        await importBatch(data.carousel, API_ENDPOINTS.CAROUSEL);

        clearDataCache();
        markPublicContentCacheDirty();
        const contentVersion = await ensureContentVersionAfterWrite(
          baselineVersion,
          "all",
        );

        await Promise.all([
          renderMenuItems(true),
          renderCarouselItems(true),
        ]);
        await updateItemCounts();

        dataSync.notifyDataChanged("import", "all", { contentVersion });
        progress.complete("Import complete");
        showNotification(
          skippedSpecials > 0
            ? `Successfully imported ${imported} items! ${skippedSpecials} old specials skipped (they are menu items since Phase 8b).`
            : `Successfully imported ${imported} items!`,
          "success",
        );
      },
    });

    if (!actionResult.ok && !actionResult.skipped) {
      throw actionResult.error || new Error("Import failed");
    }
  } catch (error) {
    console.error("Error importing data:", error);
    showNotification("Failed to import data", "error");
  }
}

/* ================== RESET FORM FUNCTIONS ================== */

// Show an admin form, bring its top into view below the sticky admin header
// and focus its first field (admin round). scrollIntoView alone left the
// form's top under the header (on phones its heading and first field were
// hidden) and focus on the Edit button.
function revealAdminForm(containerId, firstFieldId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.style.display = "block";
  const reduceMotion = Boolean(
    window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  requestAnimationFrame(() => {
    const header = document.querySelector(".admin-header");
    const headerStyle = header ? getComputedStyle(header) : null;
    const headerHeight =
      headerStyle &&
      (headerStyle.position === "sticky" || headerStyle.position === "fixed")
        ? header.getBoundingClientRect().height
        : 0;
    // The container's slideUpFade entrance starts shifted down, and
    // scrollIntoView measures that shifted box: add the shift back so the
    // form ends up below the header once the animation settles.
    let entranceShift = 0;
    try {
      const transform = getComputedStyle(container).transform;
      if (transform && transform !== "none" && typeof DOMMatrix === "function") {
        entranceShift = new DOMMatrix(transform).m42 || 0;
      }
    } catch (_) {
      entranceShift = 0;
    }
    container.style.scrollMarginTop = `${Math.ceil(headerHeight + 12 + entranceShift)}px`;
    container.scrollIntoView({
      block: "start",
      behavior: reduceMotion ? "auto" : "smooth",
    });
    const field = document.getElementById(firstFieldId);
    if (field && typeof field.focus === "function") {
      field.focus({ preventScroll: true });
    }
    // A smooth scroll can stall on a busy phone (long list, images still
    // loading). If the form isn't in place once it should be, jump there.
    setTimeout(
      () => {
        if (container.style.display === "none") return;
        const top = container.getBoundingClientRect().top;
        if (top < headerHeight - 1 || top > window.innerHeight * 0.6) {
          container.style.scrollMarginTop = `${Math.ceil(headerHeight + 12)}px`;
          container.scrollIntoView({ block: "start", behavior: "auto" });
        }
      },
      reduceMotion ? 50 : 900,
    );
  });
}

function resetMenuForm() {
  const form = document.getElementById("menu-form");
  if (form) {
    form.reset();
    delete form.dataset.hadOriginalPrice;
    delete form.dataset.hadLeadTime;
  }
  updateMenuDiscountPreview();
  document.getElementById("menu-id").value = "";
  const imageField = document.getElementById("menu-image");
  if (imageField) {
    imageField.required = false; // photo optional (2026-12-20)
  }
  populateMenuCategorySelect("");
  if (isMenuCategoryMultiMode()) renderMenuCategoryChecks([], "");
  document.getElementById("menu-image-preview").innerHTML = "";
  document.getElementById("menu-form-container").style.display = "none";
  window.TBAdminOptions?.reset();
  isEditing = false;
  currentEditId = null;
}

function resetCarouselForm() {
  const form = document.getElementById("carousel-form");
  if (form) form.reset();
  document.getElementById("carousel-id").value = "";
  clearFormFieldErrors(form);
  applyCarouselCtaChoice({ type: "" });
  setCarouselFirstNote(false);
  document.getElementById("carousel-active").value = "true";
  const imageField = document.getElementById("carousel-image");
  if (imageField) {
    imageField.required = true;
  }
  document.getElementById("carousel-image-preview").innerHTML = "";
  document.getElementById("carousel-form-container").style.display = "none";
  isEditing = false;
  currentEditId = null;
}

/* ================== FIXED INITIALIZATION ================== */

async function handleAdminLogin(event) {
  const loginForm = document.getElementById("login-form");
  const emailInput = document.getElementById("admin-email");
  const passwordInput = document.getElementById("admin-password");
  const submitBtn =
    document.getElementById("admin-login-submit") ||
    loginForm?.querySelector("button[type='submit']");

  if (!loginForm || !emailInput || !passwordInput) return false;

  const submitViaForm = () => {
    if (typeof loginForm.requestSubmit === "function") {
      loginForm.requestSubmit(submitBtn || undefined);
      return true;
    }
    return false;
  };

  if (event?.type === "click") {
    event.preventDefault();
    logAdminLogin("Login button clicked");
    if (submitViaForm()) return false;
  }

  if (event?.type === "keydown") {
    const isLoginField =
      event.target?.id === "admin-email" || event.target?.id === "admin-password";
    if (!isLoginField || event.key !== "Enter" || event.shiftKey) return false;
    event.preventDefault();
    logAdminLogin("Enter key pressed");
    if (submitViaForm()) return false;
  }

  if (event?.type === "submit") {
    event.preventDefault();
  }

  if (!SUPABASE_CONFIG || !SUPABASE_CONFIG.URL || !SUPABASE_CONFIG.PUBLISHABLE_KEY) {
    const message = "Supabase configuration is missing. Please check config.js.";
    warnAdminLogin("Login blocked because Supabase is not configured");
    setLoginFeedback(message, "error");
    showNotification(message, "error");
    return false;
  }

  const email = sanitizeInput(emailInput.value);
  const password = passwordInput.value;
  const maskedEmail = maskLoginIdentifier(email);

  clearLoginFeedback();
  logAdminLogin("Submitting login request", {
    email: maskedEmail,
  });

  const actionResult = await runAdminAction({
    actionKey: `login-${email || "attempt"}`,
    controls: submitBtn ? [submitBtn] : [],
    progressTitle: "Logging in...",
    progressText: "Checking credentials...",
    task: async (progress) => {
      setLoginFeedback("Signing in...", "info");
      const loginResult = await checkLogin(email, password);
      if (!loginResult.success) {
        progress.fail(loginResult.message || "Login failed");
        return loginResult;
      }
      progress.complete("Login successful");
      return loginResult;
    },
  });

  if (actionResult.skipped) return false;

  const loginResult =
    actionResult.value ||
    {
      success: false,
      message:
        actionResult.error?.message || "Login failed. Please try again.",
    };

  if (!actionResult.ok || !loginResult.success) {
    const message =
      loginResult.message || "Login failed. Please check your email and password.";
    warnAdminLogin("Login failed", {
      email: maskedEmail,
      message,
    });
    setLoginFeedback(message, "error");
    showNotification(message, "error");
    return false;
  }

  currentAdmin = loginResult.email || email;
  clearLoginFeedback();
  // The owner's own browsing is not customer traffic (Stats tab).
  excludeThisDeviceFromStats({ auto: true }).catch(() => {});

  const loginScreen = document.getElementById("login-screen");
  const adminDashboard = document.getElementById("admin-dashboard");
  if (loginScreen) loginScreen.style.display = "none";
  if (adminDashboard) adminDashboard.style.display = "block";

  passwordInput.value = "";
  passwordInput.type = "password";
  const passwordToggle = document.getElementById("admin-password-toggle");
  if (passwordToggle && typeof passwordToggle.__tbUpdatePasswordToggleUi === "function") {
    passwordToggle.__tbUpdatePasswordToggleUi();
  }

  showNotification(`Welcome back, ${currentAdmin}!`, "success");
  logAdminLogin("Dashboard unlocked", {
    email: maskLoginIdentifier(currentAdmin),
  });

  try {
    resetLoadedTabs();
    await loadAdminTabData("menu", true);
    await updateItemCounts();
    preloadAdminTabsInBackground();
  } catch (error) {
    console.error("Error loading admin data after login:", error);
    showNotification(
      "Login succeeded, but the dashboard data could not be fully loaded.",
      "warning",
    );
  }
  // First sign-in on this browser: offer the guided tour once (admin-tour.js).
  try {
    window.TBAdminTour?.offerOnce();
  } catch {}

  return true;
}

let adminPanelInitPromise = null;
async function initAdminPanel() {
  if (adminPanelInitPromise) return adminPanelInitPromise;

  adminPanelInitPromise = (async () => {
    debugLog("Initializing Admin Panel v2.1 (with carousel)...");

    ensureDataSyncManager();
    configureAdminAuthCore();
    syncAutoYearBadges();
    initAdminSyncBadge();
    setupEventListeners();
    // No customer WhatsApp chat widget in the admin: it floated over the
    // login and the forms (ensureChatWidgetScriptLoaded removed 2026-12-20).

    if (!SUPABASE_CONFIG || !SUPABASE_CONFIG.URL || !SUPABASE_CONFIG.PUBLISHABLE_KEY) {
      const warning = document.createElement("div");
      warning.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        background: #ff6b6b;
        color: white;
        padding: 10px;
        text-align: center;
        z-index: 10000;
        font-weight: bold;
      `;
      warning.textContent =
        "WARNING: Supabase not configured. Please check config.js";
      document.body.appendChild(warning);
      setLoginFeedback(
        "Supabase configuration is missing. Please check config.js.",
        "error",
      );
      return false;
    }

    let session = null;
    // Idle or 12-hour limit passed while the tab was closed, hidden or the
    // computer slept: sign out before restoring anything.
    const idle = getAdminIdle();
    const expiredReason = idle ? idle.expiredReason() : null;
    if (expiredReason) {
      if (getStoredSession()?.access_token) {
        await signOutAdmin({ scope: "local" });
        clearSession();
      }
      idle.stop({ broadcast: false });
      setLoginFeedback(idle.messageFor(expiredReason), "info");
    }
    try {
      session = expiredReason ? null : await ensureValidSession();
      debugLog("Session check:", session);
    } catch (error) {
      console.error("Admin session restore failed:", error);
      clearSession();
      warnAdminLogin("Saved session could not be restored", {
        message: error?.message || "Unknown error",
      });
    }

    if (session?.access_token) {
      try {
        const isAdmin = await checkIsAdmin({ suppressNotifications: true });
        if (isAdmin) {
          currentAdmin = session.email || session.user?.email;
          excludeThisDeviceFromStats({ auto: true }).catch(() => {});
          const loginScreen = document.getElementById("login-screen");
          const adminDashboard = document.getElementById("admin-dashboard");
          if (loginScreen) loginScreen.style.display = "none";
          if (adminDashboard) adminDashboard.style.display = "block";
          startAdminIdle({ fresh: false });
          logAdminLogin("Restored existing admin session", {
            email: maskLoginIdentifier(currentAdmin),
          });
        } else {
          clearSession();
          warnAdminLogin("Stored session is not authorized for admin access");
        }
      } catch (error) {
        clearSession();
        console.error("Admin authorization restore failed:", error);
        warnAdminLogin("Stored session authorization check failed", {
          message: error?.message || "Unknown error",
        });
      }
    }

    if (currentAdmin) {
      try {
        await loadAdminTabData("menu", true);
        await updateItemCounts();
        preloadAdminTabsInBackground();
      } catch (error) {
        console.error("Error loading initial data:", error);
      }
    }

    return true;
  })();

  return adminPanelInitPromise;
}

let adminEventListenersBound = false;
function setupEventListeners() {
  if (adminEventListenersBound) return;
  adminEventListenersBound = true;
  debugLog("Setting up event listeners...");

  setupPasswordVisibilityToggle("admin-password", "admin-password-toggle");

  // Tab switching - UPDATED TO RESET CAROUSEL FORM
  document.querySelectorAll(".admin-tab").forEach((tab) => {
    tab.addEventListener("click", async function () {
      const tabId = this.dataset.tab;

      // A tab click closes the open product / slide form: ask first when
      // it has changes. Lessons switch tabs themselves (practice data).
      const leaving = document.querySelector(".admin-tab.active")?.dataset?.tab;
      if (leaving && !window.TBAdminTour?.isActive?.()) {
        let unsavedTab = null;
        try {
          unsavedTab = window.TBAdminTour?.unsavedTab?.() || null;
        } catch {}
        if (
          unsavedTab === leaving &&
          !window.confirm("You have changes that aren't saved yet. Leave and lose them?")
        ) {
          return;
        }
      }

      // Update active tab
      document
        .querySelectorAll(".admin-tab")
        .forEach((t) => t.classList.remove("active"));
      this.classList.add("active");

      // Show corresponding content
      document
        .querySelectorAll(".tab-pane")
        .forEach((pane) => pane.classList.remove("active"));
      const targetTab = document.getElementById(`${tabId}-tab`);
      if (targetTab) {
        targetTab.classList.add("active");
        await loadAdminTabData(tabId);
      }

      // Reset any open forms
      resetMenuForm();
      resetCarouselForm();
    });
  });

  const menuThumbsBackfill = document.getElementById("menu-thumbs-backfill");
  if (menuThumbsBackfill) {
    menuThumbsBackfill.addEventListener("click", backfillMenuThumbs);
  }

  const homeSectionsSave = document.getElementById("home-sections-save");
  if (homeSectionsSave) {
    homeSectionsSave.addEventListener("click", () => saveHomeSections(false));
  }
  const homeSectionsReset = document.getElementById("home-sections-reset");
  if (homeSectionsReset) {
    homeSectionsReset.addEventListener("click", () => {
      if (window.confirm("Put the home page back to the default layout?")) {
        saveHomeSections(true);
      }
    });
  }

  // Categories tab + Menu tab (supabase-categories.sql).
  const categoryCreateForm = document.getElementById("category-create-form");
  if (categoryCreateForm) {
    categoryCreateForm.addEventListener("submit", createCategory);
  }
  const categoryCreateName = document.getElementById("category-create-name");
  if (categoryCreateName) {
    categoryCreateName.addEventListener("input", syncCategoryCreateSlug);
  }
  const categoryCreateSlug = document.getElementById("category-create-slug");
  if (categoryCreateSlug) {
    categoryCreateSlug.addEventListener("input", () => {
      // Typing a link name stops it following the name; clearing it resumes.
      if (categoryCreateSlug.value.trim()) categoryCreateSlug.dataset.touched = "true";
      else delete categoryCreateSlug.dataset.touched;
      syncCategoryCreateSlug();
    });
  }
  document
    .getElementById("nav-menu-add-type")
    ?.addEventListener("change", syncNavMenuAddFields);
  document.getElementById("nav-menu-add-btn")?.addEventListener("click", addNavMenuItem);
  document.getElementById("nav-menu-save")?.addEventListener("click", saveNavMenu);

  const siteSettingsForm = document.getElementById("site-settings-form");
  if (siteSettingsForm) {
    siteSettingsForm.addEventListener("submit", saveSiteSettings);
  }
  const siteFlashText = document.getElementById("site-flash-text");
  if (siteFlashText) {
    siteFlashText.addEventListener("input", updateSiteFlashTextCount);
  }

  const statsDaysSelect = document.getElementById("stats-days");
  if (statsDaysSelect) {
    statsDaysSelect.addEventListener("change", () => {
      loadedAdminTabs.delete("stats");
      Promise.resolve(loadStatsPanel(true)).catch((error) => {
        console.error("Failed to reload stats on range change:", error);
      });
    });
  }

  const refreshStatsBtn = document.getElementById("refresh-stats-btn");
  if (refreshStatsBtn) {
    refreshStatsBtn.addEventListener("click", () => {
      Promise.resolve(loadStatsPanel(true)).catch((error) => {
        console.error("Failed to refresh stats manually:", error);
      });
    });
  }

  const globalRefreshBtn = document.getElementById("global-refresh-btn");
  if (globalRefreshBtn) {
    globalRefreshBtn.addEventListener("click", () => {
      Promise.resolve(runGlobalRefreshFromStats()).catch((error) => {
        console.error("Failed to publish global refresh:", error);
      });
    });
  }

  const debugForceCheckBtn = document.getElementById("debug-force-check-btn");
  if (debugForceCheckBtn) {
    debugForceCheckBtn.addEventListener("click", async () => {
      try {
        if (
          window.TokeUpdateSync &&
          typeof window.TokeUpdateSync.requestServerCheck === "function"
        ) {
          await window.TokeUpdateSync.requestServerCheck(
            "admin-debug-force",
            true,
          );
        }
        await loadStatsPanel(true);
        showNotification("Version recheck completed.", "success");
      } catch (error) {
        recordAdminError("sync", "Force version recheck failed", {
          message: error?.message || "",
        });
        showNotification("Version recheck failed.", "error");
      }
    });
  }

  const debugForceRefetchBtn = document.getElementById(
    "debug-force-refetch-btn",
  );
  if (debugForceRefetchBtn) {
    debugForceRefetchBtn.addEventListener("click", async () => {
      try {
        clearDataCache();
        markPublicContentCacheDirty();
        await Promise.all([
          renderMenuItems(true),
          renderCarouselItems(true),
          updateItemCounts(),
        ]);
        await loadStatsPanel(true);
        showNotification("Content refetched successfully.", "success");
      } catch (error) {
        recordAdminError("sync", "Force refetch failed", {
          message: error?.message || "",
        });
        showNotification("Content refetch failed.", "error");
      }
    });
  }

  const debugClearThemeCacheBtn = document.getElementById(
    "debug-clear-theme-cache-btn",
  );
  if (debugClearThemeCacheBtn) {
    debugClearThemeCacheBtn.addEventListener("click", async () => {
      const ok = await clearThemeCachesSafely();
      await loadStatsPanel(true);
      showNotification(
        ok ? "Theme cache cleared." : "Theme cache clear failed.",
        ok ? "success" : "error",
      );
    });
  }

  const debugClearAppCacheBtn = document.getElementById(
    "debug-clear-app-cache-btn",
  );
  if (debugClearAppCacheBtn) {
    debugClearAppCacheBtn.addEventListener("click", async () => {
      const ok = await clearAppCachesSafely();
      await loadStatsPanel(true);
      showNotification(
        ok ? "App caches cleared." : "App cache clear failed.",
        ok ? "success" : "error",
      );
    });
  }

  const debugClearLogsBtn = document.getElementById("debug-clear-logs-btn");
  if (debugClearLogsBtn) {
    debugClearLogsBtn.addEventListener("click", () => {
      clearAdminDiagnosticsLogs();
      showNotification("Diagnostics logs cleared.", "success");
    });
  }

  const debugSoftReloadBtn = document.getElementById("debug-soft-reload-btn");
  if (debugSoftReloadBtn) {
    debugSoftReloadBtn.addEventListener("click", () => {
      window.location.reload();
    });
  }

  // Login form
  const loginForm = document.getElementById("login-form");
  const loginSubmitBtn =
    document.getElementById("admin-login-submit") ||
    loginForm?.querySelector("button[type='submit']");
  const adminEmailInput = document.getElementById("admin-email");
  const adminPasswordInput = document.getElementById("admin-password");
  if (loginForm) {
    loginForm.addEventListener("submit", handleAdminLogin);
    loginForm.addEventListener("keydown", handleAdminLogin);
  }
  if (loginSubmitBtn) {
    loginSubmitBtn.addEventListener("click", handleAdminLogin);
  }
  [adminEmailInput, adminPasswordInput]
    .filter(Boolean)
    .forEach((field) => {
      field.addEventListener("input", () => {
        clearLoginFeedback();
      });
      field.addEventListener("change", () => {
        clearLoginFeedback();
      });
    });
  if (adminPasswordInput) {
    adminPasswordInput.addEventListener("input", () => {
      if (adminPasswordInput.type !== "password") return;
      const passwordToggle = document.getElementById("admin-password-toggle");
      if (
        passwordToggle &&
        typeof passwordToggle.__tbUpdatePasswordToggleUi === "function"
      ) {
        passwordToggle.__tbUpdatePasswordToggleUi();
      }
    });
  }

  // Logout
  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", function (e) {
      e.preventDefault();
      clearLoginFeedback();
      logoutAdmin();
    });
  }

  // Form submissions - ADDED CAROUSEL
  const menuForm = document.getElementById("menu-form");
  const carouselForm = document.getElementById("carousel-form"); // Added

  if (menuForm) {
    menuForm.addEventListener("submit", saveMenuItem);
    document
      .getElementById("menu-category")
      ?.addEventListener("change", syncMenuCategoryNewField);
    ["menu-price", "menu-original-price"].forEach((fieldId) => {
      document
        .getElementById(fieldId)
        ?.addEventListener("input", updateMenuDiscountPreview);
    });
  }
  if (carouselForm) {
    // Added
    carouselForm.addEventListener("submit", saveCarouselItem);
  }

  // Change password form
  const passwordForm = document.getElementById("change-password-form");
  if (passwordForm) {
    passwordForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      const currentPass = document.getElementById("current-password").value;
      const newPass = document.getElementById("new-password").value;
      const confirmPass = document.getElementById("confirm-password").value;

      const result = await changePassword(currentPass, newPass, confirmPass);
      if (result.success) {
        showNotification(result.message, "success");
        passwordForm.reset();
      } else {
        showNotification(result.message, "error");
      }
    });
  }

  // Add admin access form
  const addAdminForm = document.getElementById("add-admin-form");
  if (addAdminForm) {
    addAdminForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      const rawUserId = document.getElementById("admin-user-id").value.trim();
      const userId = rawUserId.replace(/\u0000/g, "");

      if (!userId || !isUuidLike(userId)) {
        showNotification("Please enter a valid Auth User ID.", "error");
        return;
      }

      try {
        await secureRequest(
          "/rest/v1/app_admins",
          "POST",
          { user_id: userId },
          { authRequired: true },
        );
        showNotification("Admin access granted.", "success");
        addAdminForm.reset();
      } catch (error) {
        console.error("Failed to add admin:", error);
        showNotification("Failed to grant admin access.", "error");
      }
    });
  }

  // Add buttons - ADDED CAROUSEL
  const addMenuBtn = document.getElementById("add-menu-btn");
  const addCarouselBtn = document.getElementById("add-carousel-btn"); // Added

  if (addMenuBtn) {
    addMenuBtn.addEventListener("click", () => {
      resetMenuForm();
      revealAdminForm("menu-form-container", "menu-title");
      Promise.resolve(
        prefillNextDisplayOrder("menu", "menu-display-order"),
      ).catch(() => {});
      Promise.resolve(window.TBAdminOptions?.startNew()).catch(() => {});
    });
  }

  if (addCarouselBtn) {
    // Added
    addCarouselBtn.addEventListener("click", () => {
      resetCarouselForm();
      revealAdminForm("carousel-form-container", "carousel-alt");
      Promise.resolve(loadCarouselCtaChoices()).catch(() => {});
    });
  }
  initCarouselCtaPicker();

  // Cancel buttons - ADDED CAROUSEL
  const cancelMenu = document.getElementById("cancel-menu");
  const cancelCarousel = document.getElementById("cancel-carousel"); // Added

  if (cancelMenu) {
    cancelMenu.addEventListener("click", resetMenuForm);
  }
  if (cancelCarousel) {
    // Added
    cancelCarousel.addEventListener("click", resetCarouselForm);
  }

  attachImagePreviewHandler("menu-image", "menu-image-preview");
  attachImagePreviewHandler("carousel-image", "carousel-image-preview");

  // Data management buttons
  const exportDataBtn = document.getElementById("export-data");
  const importDataBtn = document.getElementById("import-data");
  const resetDataBtn = document.getElementById("reset-data");
  const importFileInput = document.getElementById("import-file");

  if (exportDataBtn) {
    exportDataBtn.addEventListener("click", exportData);
  }

  if (importDataBtn) {
    importDataBtn.addEventListener("click", () => {
      if (importFileInput) importFileInput.click();
    });
  }

  if (importFileInput) {
    importFileInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (file) {
        importData(file);
      }
      e.target.value = ""; // Reset file input
    });
  }

  if (resetDataBtn) {
    resetDataBtn.addEventListener("click", async () => {
      const confirmed = await showPopup({
        title: "Danger: Delete All Data",
        message:
          'This will PERMANENTLY delete ALL data. This action cannot be undone!\n\nTo confirm, please type "DELETE ALL" in the box below:',
        type: "error",
        showCancel: true,
        cancelText: "Cancel",
        confirmText: "Continue",
      });

      if (!confirmed) {
        return;
      }

      const confirmation = await showPopup({
        title: "Type Confirmation",
        message: 'Please type "DELETE ALL" to confirm deletion:',
        type: "warning",
        showInput: true,
        inputPlaceholder: "Type DELETE ALL here",
        showCancel: true,
        cancelText: "Cancel",
        confirmText: "Delete All",
      });

      if (confirmation !== "DELETE ALL") {
        showNotification("Deletion cancelled", "info");
        return;
      }

      try {
        const actionResult = await runAdminAction({
          actionKey: "reset-all-data",
          controls: [resetDataBtn],
          progressTitle: "Resetting all data",
          progressText: "Deleting existing records...",
          task: async (progress) => {
            const baselineVersion = (await fetchServerUpdateSignal())
              .contentVersion;
            await Promise.all([
              secureRequest(
                `${API_ENDPOINTS.FEATURED}?id=not.is.null`,
                "DELETE",
                null,
                {
                  authRequired: true,
                  suppressNotifications: true,
                  timeout: 26000,
                },
              ),
              secureRequest(
                `${API_ENDPOINTS.MENU}?id=not.is.null`,
                "DELETE",
                null,
                {
                  authRequired: true,
                  suppressNotifications: true,
                  timeout: 26000,
                },
              ),
              secureRequest(
                `${API_ENDPOINTS.CAROUSEL}?id=not.is.null`,
                "DELETE",
                null,
                {
                  authRequired: true,
                  suppressNotifications: true,
                  timeout: 26000,
                },
              ),
            ]);

            setAdminCrudProgress(80, "Refreshing dashboard...");
            clearDataCache();
            markPublicContentCacheDirty();
            const contentVersion = await ensureContentVersionAfterWrite(
              baselineVersion,
              "all",
              true,
            );

            await Promise.all([
              renderMenuItems(true),
              renderCarouselItems(true),
            ]);
            await updateItemCounts();

            dataSync.notifyDataChanged("reset", "all", {
              contentVersion,
              forcedGlobalRefresh: true,
            });
            progress.complete("Reset complete");
            showNotification("All data has been reset!", "success");
          },
        });

        if (!actionResult.ok && !actionResult.skipped) {
          throw actionResult.error || new Error("Failed to reset data");
        }
      } catch (error) {
        console.error("Error resetting data:", error);
        showNotification("Failed to reset data", "error");
      }
    });
  }

}

function setupPasswordVisibilityToggle(inputId, toggleId) {
  const input = document.getElementById(inputId);
  const toggle = document.getElementById(toggleId);
  if (!input || !toggle) return;

  const icon = toggle.querySelector("i");

  const updateUi = () => {
    const isVisible = input.type === "text";
    toggle.setAttribute("aria-pressed", isVisible ? "true" : "false");
    toggle.setAttribute(
      "aria-label",
      isVisible ? "Hide password" : "Show password",
    );
    if (!icon) return;
    icon.classList.toggle("fa-eye", !isVisible);
    icon.classList.toggle("fa-eye-slash", isVisible);
  };

  toggle.__tbUpdatePasswordToggleUi = updateUi;
  if (toggle.dataset.passwordToggleBound === "true") {
    updateUi();
    return;
  }

  toggle.dataset.passwordToggleBound = "true";
  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    input.type = input.type === "password" ? "text" : "password";
    updateUi();
    try {
      input.focus({ preventScroll: true });
      const cursorPos = input.value.length;
      input.setSelectionRange(cursorPos, cursorPos);
    } catch {}
  });

  updateUi();
}

// Make functions available globally - ADDED CAROUSEL
window.AdminSession = {
  getSession: () => getStoredSession(),
  getAccessToken: async () => {
    const session = await ensureValidSession();
    return session?.access_token || null;
  },
  secureRequest,
};

window.editMenuItem = editMenuItem;
window.deleteMenuItem = deleteMenuItem;
window.editCarouselItem = editCarouselItem; // Added
window.deleteCarouselItem = deleteCarouselItem; // Added

// Initialize when DOM is loaded
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAdminPanel);
} else {
  initAdminPanel();
}

/* ================== FINAL OPTIMIZATIONS ================== */

// Add connection status indicator
let connectionMonitorBound = false;
function setupConnectionMonitor() {
  if (connectionMonitorBound) return;
  connectionMonitorBound = true;

  window.addEventListener("online", () => {
    showNotification("Back online - sync active", "success");
  });

  window.addEventListener("offline", () => {
    showNotification("Offline - working locally", "warning");
  });
}

let adminErrorMonitorBound = false;
function setupAdminErrorMonitor() {
  if (adminErrorMonitorBound) return;
  adminErrorMonitorBound = true;

  window.addEventListener("error", (event) => {
    recordAdminError("window", event?.message || "Unhandled error", {
      file: event?.filename || "",
      line: event?.lineno || 0,
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event?.reason;
    recordAdminError(
      "promise",
      reason?.message || String(reason || "Unhandled promise rejection"),
    );
  });
}

// Deploy watch (B1, update-sync.js): this tab runs scripts from an older
// deploy. Offer a reload, never do it by itself, and refuse it while a form
// has unsaved work or a save is running (TBAdminTour.hasUnsavedWork).
function adminHasUnsavedWork() {
  try {
    return Boolean(window.TBAdminTour?.hasUnsavedWork?.());
  } catch {
    return false;
  }
}

// Closing or reloading the tab with an open form that has changes: the
// browser asks first. Not during a lesson (practice data is thrown away).
window.addEventListener("beforeunload", (event) => {
  if (window.TBAdminTour?.isActive?.()) return;
  if (!adminHasUnsavedWork()) return;
  event.preventDefault();
  event.returnValue = "";
});

function showDeployReloadBar() {
  if (document.getElementById("admin-deploy-bar")) return;
  const bar = document.createElement("div");
  bar.id = "admin-deploy-bar";
  bar.className = "admin-deploy-bar";
  bar.setAttribute("role", "status");
  const text = document.createElement("p");
  text.className = "admin-deploy-bar__text";
  text.textContent = "A newer version of the admin is ready.";
  const reload = document.createElement("button");
  reload.type = "button";
  reload.className = "btn btn-admin admin-deploy-bar__reload";
  reload.textContent = "Reload now";
  const later = document.createElement("button");
  later.type = "button";
  later.className = "btn btn-secondary admin-deploy-bar__later";
  later.textContent = "Later";
  reload.addEventListener("click", () => {
    if (adminHasUnsavedWork()) {
      showAdminPopup(
        "Save or close the form you're working on first, then reload.",
        "warning",
      );
      return;
    }
    window.location.reload();
  });
  later.addEventListener("click", () => bar.remove());
  bar.append(text, reload, later);
  document.body.appendChild(bar);
}

window.addEventListener("tb:deploy-changed", showDeployReloadBar);

// Phone header (B2): Site, Logout and the sync badge sit in a small menu
// behind #admin-menu-toggle. Desktop CSS hides the toggle and shows the
// navbar as before. The tour opens it for its header steps.
const adminHeaderMenu = {
  open() {
    const header = document.querySelector(".admin-header");
    const toggle = document.getElementById("admin-menu-toggle");
    if (!header || !toggle) return;
    header.classList.add("is-menu-open");
    toggle.setAttribute("aria-expanded", "true");
  },
  close({ focusToggle = false } = {}) {
    const header = document.querySelector(".admin-header");
    const toggle = document.getElementById("admin-menu-toggle");
    if (!header || !toggle || !header.classList.contains("is-menu-open")) return;
    header.classList.remove("is-menu-open");
    toggle.setAttribute("aria-expanded", "false");
    if (focusToggle) toggle.focus({ preventScroll: true });
  },
  isOpen() {
    return Boolean(document.querySelector(".admin-header.is-menu-open"));
  },
};
window.TBAdminHeaderMenu = adminHeaderMenu;

function setupAdminHeaderMenu() {
  const toggle = document.getElementById("admin-menu-toggle");
  const menu = document.getElementById("admin-header-menu");
  if (!toggle || !menu || toggle.dataset.bound === "true") return;
  toggle.dataset.bound = "true";
  toggle.addEventListener("click", () => {
    if (adminHeaderMenu.isOpen()) adminHeaderMenu.close();
    else adminHeaderMenu.open();
  });
  // Tapping Site or Logout closes it; so do Escape and a tap elsewhere.
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a")) adminHeaderMenu.close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && adminHeaderMenu.isOpen()) {
      adminHeaderMenu.close({ focusToggle: menu.contains(document.activeElement) });
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!adminHeaderMenu.isOpen()) return;
    if (toggle.contains(event.target) || menu.contains(event.target)) return;
    // The guided tour points into the menu: leave it open under its card.
    if (event.target.closest?.(".tour-root")) return;
    adminHeaderMenu.close();
  });
}
setupAdminHeaderMenu();

// Add to initAdminPanel
setupConnectionMonitor();
setupAdminErrorMonitor();

debugLog("Toke Bakes Admin Panel v2.1 - WITH CAROUSEL SUCCESS");
