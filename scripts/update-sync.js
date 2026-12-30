
/* ================== update-sync.js ================== */
(function initTokeUpdateSync(global) {
  if (!global || global.TokeUpdateSync) return;

  const DEFAULT_CHANNEL = "toke_bakes_data_updates";
  const DEFAULT_EVENT = "toke:data-updated";
  const LEGACY_LAST_UPDATE_KEY = "toke_bakes_last_update";
  const LAST_UPDATE_PAYLOAD_KEY = "toke_bakes_last_update_payload";
  const CONTENT_VERSION_KEY = "toke_bakes_content_version";
  // The version the STOREFRONT has really applied. CONTENT_VERSION_KEY is also
  // written by admin.js on every save, so in the owner's browser it can be
  // ahead of what any shop tab has shown. Admin pages never write this key.
  const STOREFRONT_APPLIED_KEY = "toke_bakes_storefront_applied_version";
  const LAST_CHANGE_TYPE_KEY = "toke_bakes_last_change_type";
  const SERVER_LOCK_KEY = "toke_bakes_sync_server_lock";

  // Realtime (a websocket on the content_version row) brings changes within
  // about a second; polling is only the fallback, every 4 minutes, plus a
  // check on focus / visible / online.
  const DEFAULT_SERVER_POLL_INTERVAL_MS = 4 * 60 * 1000;
  // Deploy watch (B1): /api/version names the deployed commit. A tab open
  // since before a deploy keeps its old scripts; once the version differs
  // the next in-site navigation is a full page load (spa-manager.js), and
  // the admin is offered a reload (admin.js). Never a reload by itself.
  const DEPLOY_VERSION_URL = "/api/version";
  const DEPLOY_CHECK_MIN_GAP_MS = 60 * 1000;
  const RECENT_CHECK_SKIP_MS = {
    "handler-registered": 10000,
    // Covers changes made just before the channel went live; a check that
    // finished moments ago already did (the poll backs up the tiny rest).
    "realtime-live": 2000,
    focus: 3000,
    visible: 3000,
    pageshow: 3000,
  };
  const MIN_SERVER_POLL_INTERVAL_MS = 3 * 60 * 1000;
  const MAX_SERVER_POLL_INTERVAL_MS = 5 * 60 * 1000;
  // A tab hidden this long stops its socket and polling; becoming visible
  // reconnects and checks at once.
  const HIDDEN_PAUSE_MS = 5 * 60 * 1000;
  const REALTIME_TOPIC = "realtime:tb-content-version";
  const REALTIME_HEARTBEAT_MS = 25000;
  const REALTIME_JOIN_TIMEOUT_MS = 10000;
  const REALTIME_BACKOFF_MS = [1000, 2000, 5000, 15000, 60000];
  const REALTIME_MAX_FAILURES = 5; // then wait REALTIME_PARK_MS
  const REALTIME_PARK_MS = 5 * 60 * 1000;
  // Changes arriving this close together are applied as one refresh.
  const REALTIME_COALESCE_MS = 700;
  const REALTIME_COALESCE_MAX_MS = 2000;
  // A same-browser message that skipped versions waits this long for the
  // realtime burst, which knows every change type.
  const REALTIME_DEFER_MS = 1500;
  const DEFAULT_SERVER_MIN_GAP_MS = 9000;
  // Renewed every lease / 3 (20 s). A tab that leaves releases the lock
  // (pagehide); only a crashed leader makes the others wait this long.
  const DEFAULT_SERVER_LOCK_LEASE_MS = 60000;
  const DEFAULT_SEEN_EVENT_TTL_MS = 2 * 60 * 1000;
  const RETRY_BASE_MS = 5000;
  const RETRY_MAX_MS = 5 * 60 * 1000;
  const HANDLER_TIMEOUT_MS = 90000;

  const safeJsonParse = (value) => {
    if (typeof value !== "string" || !value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  const toPositiveInt = (value, fallback) => {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    return Math.trunc(num);
  };

  const clampPollInterval = (value, fallback = DEFAULT_SERVER_POLL_INTERVAL_MS) => {
    const parsed = toPositiveInt(value, fallback);
    return Math.min(MAX_SERVER_POLL_INTERVAL_MS, Math.max(MIN_SERVER_POLL_INTERVAL_MS, parsed));
  };

  const createSourceId = () => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `tab_${crypto.randomUUID()}`;
    }
    return `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  };

  const extractContentVersion = (raw) => {
    if (typeof raw === "number") {
      return Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : null;
    }

    if (typeof raw === "string") {
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : null;
    }

    if (Array.isArray(raw)) {
      if (!raw.length) return null;
      return extractContentVersion(raw[0]);
    }

    if (raw && typeof raw === "object") {
      const known =
        raw.get_content_version ??
        raw.content_version ??
        raw.value ??
        raw.version ??
        null;
      return extractContentVersion(known);
    }

    return null;
  };

  const normalizeChangeType = (raw) => {
    const value = String(raw || "")
      .trim()
      .toLowerCase();
    if (!value) return "all";

    if (
      value === "menu_options" ||
      value === "menu-options" ||
      value === "menuoptions" ||
      value === "option" ||
      value === "options"
    ) {
      return "menu";
    }

    if (value === "site" || value === "settings") return "all";

    if (
      value === "all" ||
      value === "menu" ||
      value === "featured" ||
      value === "specials" ||
      value === "carousel" ||
      value === "theme"
    ) {
      return value;
    }

    return "all";
  };

  const parseUpdateSignal = (raw) => {
    if (!raw) return null;
    const first = Array.isArray(raw) ? raw[0] : raw;

    if (!first || typeof first !== "object") {
      const fallbackVersion = extractContentVersion(raw);
      if (!Number.isFinite(fallbackVersion)) return null;
      return {
        version: fallbackVersion,
        changeType: "all",
        updatedAtTs: 0,
      };
    }

    const version = extractContentVersion(
      first.content_version ??
        first.version ??
        first.get_content_version ??
        first.value ??
        null
    );
    if (!Number.isFinite(version)) return null;

    const updatedAtRaw = first.updated_at ?? first.updatedAt ?? null;
    const parsedDate = updatedAtRaw ? Date.parse(updatedAtRaw) : NaN;

    return {
      version,
      changeType: normalizeChangeType(
        first.last_change_type ?? first.change_type ?? first.item_type ?? "all"
      ),
      updatedAtTs: Number.isNaN(parsedDate) ? 0 : Math.trunc(parsedDate),
    };
  };

  class UpdateSyncBus {
    constructor(options = {}) {
      this.channelName = options.channelName || DEFAULT_CHANNEL;
      this.eventName = options.eventName || DEFAULT_EVENT;
      this.lastUpdateKey = options.lastUpdateKey || LEGACY_LAST_UPDATE_KEY;
      this.lastPayloadKey = options.lastPayloadKey || LAST_UPDATE_PAYLOAD_KEY;
      this.contentVersionKey = options.contentVersionKey || CONTENT_VERSION_KEY;
      this.lastChangeTypeKey = options.lastChangeTypeKey || LAST_CHANGE_TYPE_KEY;
      this.serverLockKey = options.serverLockKey || SERVER_LOCK_KEY;
      this.sourceId = options.sourceId || createSourceId();

      this.seenEvents = new Map();
      this.seenEventTtlMs = toPositiveInt(
        options.seenEventTtlMs,
        DEFAULT_SEEN_EVENT_TTL_MS
      );

      this.serverSyncEnabled = options.serverSyncEnabled !== false;
      this.serverPollIntervalMs = clampPollInterval(
        options.serverPollIntervalMs,
        DEFAULT_SERVER_POLL_INTERVAL_MS
      );
      this.serverMinGapMs = toPositiveInt(
        options.serverMinGapMs,
        DEFAULT_SERVER_MIN_GAP_MS
      );
      this.serverLockLeaseMs = toPositiveInt(
        options.serverLockLeaseMs,
        DEFAULT_SERVER_LOCK_LEASE_MS
      );

      this.listeners = new Set();
      this.refreshHandlers = new Map();
      this.nextRefreshHandlerId = 0;
      this.channel = null;

      this.serverPollTimer = null;
      this.serverLockTimer = null;
      this.serverCheckInFlight = null;
      this.lastServerCheckAt = 0;
      this.lastServerCheckOkAt = 0;
      // Server version seen by this page's first successful check. Content
      // fetched at page load is already that fresh, so catching up to it is
      // not a change "during the visit" (no "New updates" toast for it).
      this.visitBaselineVersion = 0;
      this.deployVersion = "";
      this.deployChanged = false;
      this.deployCheckAt = 0;
      this.deployCheckInFlight = null;
      this.deployWatchOff = false;
      this.lastServerCheckReason = "";

      this.isServerLeader = false;
      this.syncMode = "polling";
      this.syncStatus = "active";
      this.initialized = false;

      this.boundStorageHandler = null;
      this.boundCustomHandler = null;
      this.boundVisibilityHandler = null;
      this.boundFocusHandler = null;
      this.boundOnlineHandler = null;

      // Realtime: only the leader tab holds the socket.
      this.rtSocket = null;
      this.rtState = "off"; // off | connecting | joining | live | waiting | parked | paused | unavailable
      this.rtHealthy = false;
      this.rtFailures = 0;
      this.rtRef = 0;
      this.rtJoinRef = null;
      this.rtHeartbeatTimer = null;
      this.rtHeartbeatPending = null;
      this.rtJoinTimer = null;
      this.rtReconnectTimer = null;
      this.rtLastEventAt = 0;
      this.rtBuffer = null; // { versions: Map(version -> type), timer, firstAt }
      this.rtCheckAfterFlush = false;
      this.hiddenPauseTimer = null;
      this.pausedForHidden = false;
      this.realtimeEnabled = false;

      this.isAdminPage =
        typeof window !== "undefined" &&
        window.location.pathname.includes("admin");
      this.appliedVersion = this.getStoredAppliedVersion();
      this.lastAppliedAt = 0;
      this.appliedChangeType = this.getStoredLastChangeType();
      this.pendingPayload = null;
      this.applyInFlight = null;
      this.applyingVersion = 0;
      // Set while a version has failed: { payload, version, changeType,
      // attempts, nextAt }. Cleared when that version (or a later one) lands.
      this.failedApply = null;
      this.retryTimer = null;
      this.indicatorHideTimer = null;
    }

    init() {
      if (this.initialized || typeof window === "undefined") return;
      this.initialized = true;
      this.openChannel();

      this.boundStorageHandler = (event) => {
        if (!event || !event.key) return;

        if (event.key === this.lastPayloadKey && event.newValue) {
          this.handleIncoming(safeJsonParse(event.newValue), "storage");
          return;
        }

        if (event.key === this.lastUpdateKey && event.newValue) {
          // persistPayload writes this key next to lastPayloadKey; when that
          // full payload carries the same timestamp it has been (or will be)
          // handled already, so a versionless "all" here would only force an
          // extra server check. Chromium hands the two keys to other tabs one
          // at a time, so look a moment later.
          const legacyStamp = String(event.newValue);
          setTimeout(() => {
            let fullPayload = null;
            try {
              fullPayload = safeJsonParse(
                localStorage.getItem(this.lastPayloadKey) || ""
              );
            } catch {}
            if (fullPayload && String(fullPayload.timestamp) === legacyStamp) {
              return;
            }
            this.handleIncoming(
              {
                type: "DATA_UPDATED",
                operation: "sync",
                itemType: "all",
                timestamp: Number(legacyStamp) || Date.now(),
                sourceId: "legacy-storage",
              },
              "storage"
            );
          }, 150);
          return;
        }

        if (event.key === this.contentVersionKey && event.newValue) {
          // Only a hint. admin.js writes this key too, sometimes with a
          // version it made up because the server call failed, so ask the
          // server (which also gives the real change type).
          const version = extractContentVersion(event.newValue);
          if (Number.isFinite(version) && version > this.appliedVersion) {
            this.requestServerCheck("storage-version", true);
          }
        }
      };
      window.addEventListener("storage", this.boundStorageHandler);

      this.boundCustomHandler = (event) => {
        const detail = event && event.detail ? event.detail : null;
        if (!detail) return;
        this.handleIncoming(detail, "custom");
      };
      window.addEventListener(this.eventName, this.boundCustomHandler);

      this.boundVisibilityHandler = () => this.handleVisibilityChange();
      document.addEventListener("visibilitychange", this.boundVisibilityHandler);

      this.boundFocusHandler = () => {
        this.resumeFromHidden();
        this.requestServerCheck("focus", true);
        this.checkDeployVersion();
      };
      window.addEventListener("focus", this.boundFocusHandler);

      this.boundOnlineHandler = () => {
        this.requestServerCheck("online", true);
      };
      window.addEventListener("online", this.boundOnlineHandler);

      this.startServerSync();
      this.requestServerCheck("init", true);
      this.checkDeployVersion(true);
    }

    // First answer = the version this page's scripts came with. Any failure
    // (offline, local dev without the function, odd body) changes nothing.
    checkDeployVersion(force = false) {
      if (this.deployChanged || this.deployWatchOff || typeof fetch !== "function") {
        return null;
      }
      if (this.deployCheckInFlight) return this.deployCheckInFlight;
      const now = Date.now();
      if (!force && now - this.deployCheckAt < DEPLOY_CHECK_MIN_GAP_MS) return null;
      this.deployCheckAt = now;
      this.deployCheckInFlight = (async () => {
        try {
          const response = await fetch(DEPLOY_VERSION_URL, {
            cache: "no-store",
            credentials: "omit",
          });
          // No such endpoint (a plain static server in local dev): stop
          // asking for the rest of this page.
          if (response.status === 404) {
            this.deployWatchOff = true;
            return;
          }
          if (!response.ok) return;
          const body = await response.json();
          const version = typeof body?.v === "string" ? body.v.trim().slice(0, 80) : "";
          if (!version) return;
          if (!this.deployVersion) {
            this.deployVersion = version;
            return;
          }
          if (version === this.deployVersion) return;
          this.deployChanged = true;
          window.dispatchEvent(
            new CustomEvent("tb:deploy-changed", {
              detail: { from: this.deployVersion, to: version },
            })
          );
        } catch {
        } finally {
          this.deployCheckInFlight = null;
        }
      })();
      return this.deployCheckInFlight;
    }

    handleVisibilityChange() {
      if (document.hidden) {
        if (this.isServerLeader) this.renewServerLock();
        clearTimeout(this.hiddenPauseTimer);
        this.hiddenPauseTimer = setTimeout(() => {
          this.hiddenPauseTimer = null;
          if (!document.hidden) return;
          this.pausedForHidden = true;
          this.stopServerPolling();
          this.closeRealtime("paused");
          // No lock renewals while paused: a visible tab takes over, and
          // this one picks the lock up again when it is shown.
          this.stopServerLockTimer();
        }, HIDDEN_PAUSE_MS);
        return;
      }
      this.resumeFromHidden();
      this.requestServerCheck("visible", true);
      this.checkDeployVersion();
    }

    // Visible again: take over from a hidden leader, restart what paused.
    resumeFromHidden() {
      clearTimeout(this.hiddenPauseTimer);
      this.hiddenPauseTimer = null;
      const wasPaused = this.pausedForHidden;
      this.pausedForHidden = false;
      if (!this.serverSyncEnabled) return;
      if (!this.serverLockTimer) {
        if (!this.serverLockTimerPaused) return;
        this.startServerLockTimer();
      }
      this.acquireServerLock();
      if (this.isServerLeader) {
        this.renewServerLock();
        if (wasPaused || !this.serverPollTimer) this.startServerPolling();
        this.ensureRealtime(true);
      }
    }

    openChannel() {
      if (this.channel || typeof BroadcastChannel === "undefined") return;
      try {
        this.channel = new BroadcastChannel(this.channelName);
        this.channel.onmessage = (event) => {
          this.handleIncoming(event && event.data ? event.data : null, "bc");
        };
      } catch {
        this.channel = null;
      }
    }

    closeChannel() {
      if (!this.channel) return;
      try {
        this.channel.close();
      } catch {}
      this.channel = null;
    }

    // The page is being left. It may come back (back/forward cache), so
    // handlers and listeners stay; resume() picks up where it was.
    suspend() {
      this.stopServerSync();
      this.closeRealtime("off");
      this.closeChannel();
    }

    resume() {
      if (!this.initialized) return;
      this.openChannel();
      this.startServerSync();
      this.requestServerCheck("pageshow", true);
    }

    createPayload(payload = {}) {
      const timestamp = Number(payload.timestamp) || Date.now();
      const type = payload.type || "DATA_UPDATED";
      const sourceId = payload.sourceId || this.sourceId;
      const operation = payload.operation || "notify";
      const itemType = normalizeChangeType(
        payload.itemType ?? payload.lastChangeType ?? payload.changeType ?? "all"
      );
      const lastChangeType = normalizeChangeType(
        payload.lastChangeType ?? itemType
      );

      const contentVersion = extractContentVersion(
        payload.contentVersion ?? payload.version
      );

      const id =
        payload.id ||
        `${type}_${timestamp}_${itemType}_${operation}_${sourceId}_${
          Number.isFinite(contentVersion) ? contentVersion : "na"
        }`;

      return {
        ...payload,
        id,
        type,
        timestamp,
        sourceId,
        operation,
        itemType,
        lastChangeType,
        contentVersion: Number.isFinite(contentVersion) ? contentVersion : undefined,
      };
    }

    eventKey(payload) {
      if (!payload) return "";
      if (payload.id) return String(payload.id);
      return [
        payload.type || "",
        payload.timestamp || "",
        payload.itemType || "",
        payload.lastChangeType || "",
        payload.operation || "",
        payload.sourceId || "",
        payload.contentVersion || "",
      ].join("|");
    }

    pruneSeenEvents() {
      const cutoff = Date.now() - this.seenEventTtlMs;
      this.seenEvents.forEach((seenAt, key) => {
        if (seenAt < cutoff) {
          this.seenEvents.delete(key);
        }
      });
    }

    shouldEmit(payload) {
      const key = this.eventKey(payload);
      if (!key) return false;
      const seenAt = this.seenEvents.get(key);
      return !seenAt || Date.now() - seenAt >= this.seenEventTtlMs;
    }

    markSeen(payload) {
      const key = this.eventKey(payload);
      if (!key) return;
      this.seenEvents.set(key, Date.now());
      if (this.seenEvents.size > 180) {
        this.pruneSeenEvents();
      }
    }

    getStoredContentVersion() {
      try {
        return extractContentVersion(localStorage.getItem(this.contentVersionKey)) || 0;
      } catch {
        return 0;
      }
    }

    setStoredContentVersion(version) {
      const normalized = extractContentVersion(version);
      if (!Number.isFinite(normalized)) return;
      try {
        localStorage.setItem(this.contentVersionKey, String(normalized));
      } catch {}
    }

    getStoredAppliedVersion() {
      if (this.isAdminPage) return this.getStoredContentVersion();
      try {
        return extractContentVersion(localStorage.getItem(STOREFRONT_APPLIED_KEY)) || 0;
      } catch {
        return 0;
      }
    }

    getStoredLastChangeType() {
      try {
        return normalizeChangeType(localStorage.getItem(this.lastChangeTypeKey) || "all");
      } catch {
        return "all";
      }
    }

    setStoredLastChangeType(changeType) {
      try {
        localStorage.setItem(this.lastChangeTypeKey, normalizeChangeType(changeType));
      } catch {}
    }

    updateAppliedState(version, changeType = "all") {
      const normalizedVersion = extractContentVersion(version);
      if (!Number.isFinite(normalizedVersion)) return;

      this.appliedVersion = Math.max(this.appliedVersion || 0, normalizedVersion);
      this.appliedChangeType = normalizeChangeType(changeType);
      this.lastAppliedAt = Date.now();
      this.setStoredContentVersion(this.appliedVersion);
      if (!this.isAdminPage) {
        try {
          localStorage.setItem(STOREFRONT_APPLIED_KEY, String(this.appliedVersion));
        } catch {}
      }
      this.setStoredLastChangeType(this.appliedChangeType);
    }

    // Tells other tabs about the event. It does not store the version or change
    // type: only updateAppliedState does, once a refresh has succeeded.
    persistPayload(payload) {
      try {
        localStorage.setItem(this.lastUpdateKey, String(payload.timestamp));
      } catch {}

      try {
        localStorage.setItem(this.lastPayloadKey, JSON.stringify(payload));
      } catch {}
    }

    getStatus() {
      return {
        mode: this.syncMode,
        status: this.syncStatus,
        isLeader: this.isServerLeader,
        realtimeEnabled: this.realtimeEnabled,
        realtimeState: this.rtState,
        realtimeHealthy: this.rtHealthy,
        realtimeLastEventAt: this.rtLastEventAt || 0,
        realtimeInBrowser: this.isRealtimeLiveInBrowser(),
        pausedForHidden: this.pausedForHidden,
        pollIntervalMs: this.serverPollIntervalMs,
        minGapMs: this.serverMinGapMs,
        lastServerCheckAt: this.lastServerCheckAt || 0,
        lastServerCheckOkAt: this.lastServerCheckOkAt || 0,
        deployVersion: this.deployVersion || "",
        deployChanged: this.deployChanged,
        lastServerCheckReason: this.lastServerCheckReason || "",
        contentVersion: this.getStoredContentVersion(),
        appliedVersion: this.appliedVersion || 0,
        lastChangeType: this.getStoredLastChangeType(),
        applying: Boolean(this.applyInFlight),
        pendingVersion: this.pendingPayload?.version || 0,
        failedVersion: this.failedApply?.version || 0,
        failedAttempts: this.failedApply?.attempts || 0,
        refreshHandlerCount: this.refreshHandlers.size,
      };
    }

    notifyListeners(payload) {
      this.listeners.forEach((listener) => {
        try {
          listener(payload);
        } catch {}
      });
    }

    async handleIncoming(rawPayload, transport = "unknown") {
      const payload = this.createPayload(rawPayload || {});
      payload.transport = payload.transport || transport;

      const isNew = this.shouldEmit(payload);
      if (isNew) {
        this.markSeen(payload);
        this.persistPayload(payload);
        this.notifyListeners(payload);
      }

      if (payload.type !== "DATA_UPDATED") return;
      // Every poll for one version builds the same event id, so a repeat must
      // still get here: whether to apply it depends on the version alone.
      if (isNew || Number.isFinite(payload.contentVersion)) {
        await this.handleVersionedUpdatePayload(payload);
      }
    }

    emitCustomEvent(payload) {
      try {
        window.dispatchEvent(
          new CustomEvent(this.eventName, {
            detail: payload,
          })
        );
      } catch {}
    }

    publish(payload = {}) {
      const normalized = this.createPayload(payload);
      this.persistPayload(normalized);

      if (this.channel) {
        try {
          this.channel.postMessage(normalized);
        } catch {}
      }

      this.emitCustomEvent(normalized);
      this.handleIncoming(normalized, "local");
      return normalized;
    }

    publishDataUpdate(operation = "update", itemType = "all", extra = {}) {
      return this.publish({
        type: "DATA_UPDATED",
        operation,
        itemType,
        ...extra,
      });
    }

    subscribe(listener) {
      if (typeof listener !== "function") {
        return () => {};
      }
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    }

    registerRefreshHandler(handler, options = {}) {
      if (typeof handler !== "function") {
        return () => {};
      }

      const providedId = String(options.id || "").trim();
      const handlerId =
        providedId || `refresh_handler_${(this.nextRefreshHandlerId += 1)}`;
      const priority = Number(options.priority) || 0;
      const showIndicator = options.showIndicator !== false;

      const normalizedTypes = Array.isArray(options.changeTypes)
        ? new Set(options.changeTypes.map((type) => normalizeChangeType(type)))
        : null;

      this.refreshHandlers.set(handlerId, {
        id: handlerId,
        fn: handler,
        priority,
        showIndicator,
        changeTypes: normalizedTypes,
      });

      this.requestServerCheck("handler-registered", true);
      this.flushPendingPayload();

      return () => {
        this.refreshHandlers.delete(handlerId);
      };
    }

    registerUpdateHandler(handler, options = {}) {
      return this.registerRefreshHandler(handler, options);
    }
    shouldRenderIndicator() {
      if (!this.refreshHandlers.size) return false;
      for (const entry of this.refreshHandlers.values()) {
        if (entry.showIndicator !== false) return true;
      }
      return false;
    }

    ensureIndicatorElement() {
      if (!this.shouldRenderIndicator()) return null;

      let indicator = document.getElementById("sync-status-indicator");
      if (!indicator && document.body) {
        indicator = document.createElement("div");
        indicator.id = "sync-status-indicator";
        indicator.setAttribute("aria-live", "polite");
        indicator.style.display = "none";
        document.body.appendChild(indicator);
      }
      return indicator;
    }

    clearIndicatorTimers() {
      if (this.indicatorHideTimer) {
        clearTimeout(this.indicatorHideTimer);
        this.indicatorHideTimer = null;
      }
    }

    showIndicator(state) {
      const indicator = this.ensureIndicatorElement();
      if (!indicator) return;

      this.clearIndicatorTimers();
      indicator.style.display = "";
      indicator.className = "";
      indicator.classList.add("is-visible");

      if (state === "syncing") {
        indicator.classList.add("syncing");
        indicator.textContent = "\u27F3";
        indicator.title = "Updating content...";
        return;
      }

      if (state === "error") {
        indicator.classList.add("error");
        indicator.textContent = "!";
        indicator.title = "Update failed";
        this.indicatorHideTimer = setTimeout(() => this.hideIndicator(), 2500);
      }
    }

    hideIndicator() {
      this.clearIndicatorTimers();
      const indicator = document.getElementById("sync-status-indicator");
      if (!indicator) return;
      indicator.style.display = "none";
      indicator.className = "";
      indicator.textContent = "";
      indicator.title = "";
    }

    shouldRunHandlerForChangeType(handlerEntry, changeType, changeTypes = null) {
      if (!handlerEntry?.changeTypes || handlerEntry.changeTypes.size === 0) {
        return true;
      }
      if (handlerEntry.changeTypes.has("all")) return true;
      // A coalesced burst: run if the handler cares about any of its types.
      if (Array.isArray(changeTypes) && changeTypes.length) {
        return changeTypes.some(
          (type) => type === "all" || handlerEntry.changeTypes.has(type)
        );
      }
      const normalized = normalizeChangeType(changeType);
      if (normalized === "all") return true;
      return handlerEntry.changeTypes.has(normalized);
    }

    // The page's own content loader (website or admin), as opposed to a helper
    // such as the theme handler. Nothing counts as applied until one has run.
    hasContentHandler() {
      for (const entry of this.refreshHandlers.values()) {
        if (!entry.changeTypes || entry.changeTypes.has("menu")) return true;
      }
      return false;
    }

    // Runs every matching handler even if one fails, then throws the first
    // error. A retry skips the handlers that already handled this version.
    async runRefreshHandlers(payload) {
      const sortedHandlers = Array.from(this.refreshHandlers.values()).sort(
        (a, b) => b.priority - a.priority
      );
      const doneKey = `${payload.contentVersion}:${payload.changeType}:${
        Array.isArray(payload.changeTypes) ? payload.changeTypes.join(",") : ""
      }`;
      let firstError = null;

      for (const entry of sortedHandlers) {
        if (!this.shouldRunHandlerForChangeType(entry, payload.changeType, payload.changeTypes)) {
          continue;
        }
        if (entry.doneKey === doneKey) continue;
        let timeoutId = null;
        try {
          await Promise.race([
            Promise.resolve(entry.fn(payload)),
            new Promise((_, reject) => {
              timeoutId = setTimeout(
                () => reject(new Error(`Refresh handler ${entry.id} timed out`)),
                HANDLER_TIMEOUT_MS
              );
            }),
          ]);
          entry.doneKey = doneKey;
        } catch (error) {
          firstError = firstError || error || new Error("Refresh handler failed");
        } finally {
          clearTimeout(timeoutId);
        }
      }

      if (firstError) throw firstError;
    }

    flushPendingPayload() {
      if (this.applyInFlight || !this.hasContentHandler()) return;
      const queued = this.pendingPayload;
      this.pendingPayload = null;
      if (!queued || queued.version <= this.appliedVersion) return;
      this.applyVersionedPayload(
        queued.payload,
        queued.version,
        queued.payload?.lastChangeType || queued.payload?.itemType || "all"
      );
    }

    clearFailedApply() {
      this.failedApply = null;
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    // 5s, 10s, 20s ... up to 5 minutes. Hidden tabs wait: becoming visible,
    // focus and coming online all force a check, which retries at once.
    recordFailedApply(payload, version, changeType) {
      const previous = this.failedApply;
      const attempts =
        previous && previous.version === version ? previous.attempts + 1 : 1;
      const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (attempts - 1));
      this.failedApply = {
        payload,
        version,
        changeType,
        attempts,
        nextAt: Date.now() + delay,
      };
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        const failed = this.failedApply;
        if (!failed || document.hidden) return;
        this.applyVersionedPayload(failed.payload, failed.version, failed.changeType);
      }, delay);
    }

    queuePendingPayload(payload, version) {
      const nextVersion = extractContentVersion(version);
      if (!Number.isFinite(nextVersion)) return;

      if (!this.pendingPayload || nextVersion > this.pendingPayload.version) {
        this.pendingPayload = { payload, version: nextVersion };
        return;
      }

      if (nextVersion === this.pendingPayload.version) {
        const pendingTs = Number(this.pendingPayload.payload?.timestamp || 0);
        const incomingTs = Number(payload?.timestamp || 0);
        if (incomingTs > pendingTs) {
          this.pendingPayload = { payload, version: nextVersion };
        }
      }
    }

    async applyVersionedPayload(payload, version, changeType) {
      const normalizedVersion = extractContentVersion(version);
      if (!Number.isFinite(normalizedVersion)) return false;

      if (normalizedVersion <= this.appliedVersion) {
        return false;
      }

      if (this.applyInFlight) {
        if (normalizedVersion > this.applyingVersion) {
          this.queuePendingPayload(payload, normalizedVersion);
        }
        return false;
      }

      // Too early: keep it until the page's content handler registers
      // (registerRefreshHandler flushes it).
      if (!this.hasContentHandler()) {
        this.queuePendingPayload(payload, normalizedVersion);
        return false;
      }

      // The polled signal names only the LAST change. A realtime burst lists
      // every change type from coveredFrom on: when that reaches back to what
      // this tab has applied, refresh just those types. Otherwise, if
      // versions were skipped or an earlier one failed with another type,
      // refresh everything.
      let normalizedChangeType = normalizeChangeType(changeType || "all");
      let changeTypes = null;
      const burstTypes = Array.isArray(payload?.changeTypes)
        ? Array.from(new Set(payload.changeTypes.map((t) => normalizeChangeType(t))))
        : null;
      const coveredFrom = extractContentVersion(payload?.coveredFrom);
      const burstCoversGap =
        burstTypes &&
        burstTypes.length > 0 &&
        !burstTypes.includes("all") &&
        Number.isFinite(coveredFrom) &&
        coveredFrom <= (this.appliedVersion || 0) + 1;
      const skippedVersions =
        !this.isAdminPage &&
        this.appliedVersion > 0 &&
        normalizedVersion - this.appliedVersion > 1;

      // A skipped-version message from this browser (an admin tab's own save)
      // arrives before the realtime burst: wait briefly for the burst, which
      // knows each change type, instead of refreshing everything.
      if (
        skippedVersions &&
        !burstCoversGap &&
        !payload?._deferredForRealtime &&
        !payload?.serverDriven &&
        this.isRealtimeLiveInBrowser()
      ) {
        setTimeout(() => {
          this.applyVersionedPayload(
            { ...payload, _deferredForRealtime: true },
            normalizedVersion,
            changeType
          );
        }, REALTIME_DEFER_MS);
        return false;
      }

      if (burstCoversGap) {
        changeTypes = burstTypes;
        normalizedChangeType = burstTypes.length === 1 ? burstTypes[0] : "all";
      } else if (skippedVersions) {
        normalizedChangeType = "all";
      }
      const failedOtherType =
        this.failedApply && this.failedApply.changeType !== normalizedChangeType;
      if (failedOtherType) {
        normalizedChangeType = "all";
        changeTypes = null;
      }
      if (changeTypes && changeTypes.length < 2) changeTypes = null;

      const applyPayload = {
        ...payload,
        contentVersion: normalizedVersion,
        previousVersion: this.appliedVersion || 0,
        liveDuringVisit:
          this.visitBaselineVersion > 0 &&
          (this.appliedVersion || 0) >= this.visitBaselineVersion,
        changeType: normalizedChangeType,
        changeTypes,
      };
      this.applyingVersion = normalizedVersion;

      this.applyInFlight = (async () => {
        try {
          try {
            window.dispatchEvent(
              new CustomEvent("tb:update-syncing", {
                detail: {
                  contentVersion: normalizedVersion,
                  changeType: normalizedChangeType,
                  payload: applyPayload,
                },
              })
            );
          } catch {}
          if (this.shouldRenderIndicator()) {
            this.showIndicator("syncing");
          }

          await this.runRefreshHandlers(applyPayload);
          this.updateAppliedState(normalizedVersion, normalizedChangeType);
          this.clearFailedApply();
          this.hideIndicator();

          try {
            window.dispatchEvent(
              new CustomEvent("tb:update-applied", {
                detail: {
                  contentVersion: normalizedVersion,
                  changeType: normalizedChangeType,
                  payload: applyPayload,
                },
              })
            );
          } catch {}

          return true;
        } catch (error) {
          console.warn("Content update failed, will retry:", error);
          this.recordFailedApply(payload, normalizedVersion, normalizedChangeType);
          if (this.shouldRenderIndicator()) {
            this.showIndicator("error");
          }
          try {
            window.dispatchEvent(
              new CustomEvent("tb:update-failed", {
                detail: {
                  contentVersion: normalizedVersion,
                  changeType: normalizedChangeType,
                  payload: applyPayload,
                },
              })
            );
          } catch {}
          return false;
        } finally {
          this.applyInFlight = null;
          this.applyingVersion = 0;
          this.flushPendingPayload();
        }
      })();

      return this.applyInFlight;
    }

    async handleVersionedUpdatePayload(payload) {
      const remoteVersion = extractContentVersion(
        payload.contentVersion ?? payload.version
      );
      const remoteChangeType = normalizeChangeType(
        payload.lastChangeType ?? payload.itemType ?? "all"
      );

      if (!Number.isFinite(remoteVersion)) {
        this.requestServerCheck("payload-missing-version", true);
        return false;
      }

      if (remoteVersion <= this.appliedVersion) {
        this.setStoredLastChangeType(remoteChangeType);
        return false;
      }

      return this.applyVersionedPayload(payload, remoteVersion, remoteChangeType);
    }
    isServerSyncEnabled() {
      return this.serverSyncEnabled;
    }

    setServerSyncEnabled(enabled) {
      const nextState = Boolean(enabled);
      if (this.serverSyncEnabled === nextState) return;
      this.serverSyncEnabled = nextState;
      if (nextState) {
        this.startServerSync();
        this.requestServerCheck("enabled", true);
      } else {
        this.stopServerSync();
      }
    }

    setServerPollInterval(intervalMs) {
      this.serverPollIntervalMs = clampPollInterval(
        intervalMs,
        DEFAULT_SERVER_POLL_INTERVAL_MS
      );
      if (this.serverPollTimer) {
        this.stopServerPolling();
        this.startServerPolling();
      }
    }

    readServerLock() {
      try {
        return safeJsonParse(localStorage.getItem(this.serverLockKey));
      } catch {
        return null;
      }
    }

    writeServerLock(expiresAt) {
      // hidden / rt are new fields in the same key (older code ignores them):
      // a visible tab takes over from a hidden leader, and other tabs can see
      // whether this browser has a live realtime socket.
      const lock = {
        sourceId: this.sourceId,
        expiresAt: Number(expiresAt) || Date.now() + this.serverLockLeaseMs,
        hidden: typeof document !== "undefined" && Boolean(document.hidden),
        rt: this.rtHealthy,
      };
      try {
        localStorage.setItem(this.serverLockKey, JSON.stringify(lock));
      } catch {}
      return lock;
    }

    updateLeaderState(isLeader) {
      if (this.isServerLeader === isLeader) return;
      this.isServerLeader = isLeader;
      this.syncStatus = isLeader ? "active" : "standby";
      if (isLeader) {
        if (!this.pausedForHidden) {
          this.startServerPolling();
          this.ensureRealtime(false);
        }
      } else {
        this.stopServerPolling();
        this.closeRealtime("off");
      }
    }

    acquireServerLock(force = false) {
      if (!this.serverSyncEnabled) {
        this.updateLeaderState(false);
        return false;
      }

      let lock = this.readServerLock();
      const now = Date.now();
      const isExpired =
        !lock ||
        !Number.isFinite(Number(lock.expiresAt)) ||
        Number(lock.expiresAt) <= now;
      const isMine = lock && lock.sourceId === this.sourceId;

      const holderHidden =
        lock && !isMine && lock.hidden === true && !document.hidden;
      if (force || isMine || isExpired || holderHidden) {
        lock = this.writeServerLock(now + this.serverLockLeaseMs);
      }

      const haveLock = lock && lock.sourceId === this.sourceId;
      this.updateLeaderState(Boolean(haveLock));
      return Boolean(haveLock);
    }

    renewServerLock() {
      if (!this.isServerLeader) return;
      this.writeServerLock(Date.now() + this.serverLockLeaseMs);
    }

    releaseServerLock() {
      if (!this.isServerLeader) return;
      try {
        const lock = this.readServerLock();
        if (lock && lock.sourceId === this.sourceId) {
          localStorage.removeItem(this.serverLockKey);
        }
      } catch {}
      this.updateLeaderState(false);
    }

    startServerPolling() {
      if (this.serverPollTimer) {
        clearInterval(this.serverPollTimer);
      }
      this.serverPollTimer = setInterval(() => {
        this.requestServerCheck("interval");
        this.checkDeployVersion();
      }, this.serverPollIntervalMs);
    }

    stopServerPolling() {
      if (this.serverPollTimer) {
        clearInterval(this.serverPollTimer);
        this.serverPollTimer = null;
      }
    }

    startServerSync() {
      if (!this.serverSyncEnabled) return;

      this.syncMode = this.rtHealthy ? "realtime+polling" : "polling";
      this.syncStatus = "starting";

      // A hidden tab (opened in the background) doesn't take the lead from a
      // visible one.
      const lock = this.readServerLock();
      const otherVisibleLeader =
        document.hidden &&
        lock &&
        lock.sourceId !== this.sourceId &&
        lock.hidden !== true &&
        Number(lock.expiresAt) > Date.now();
      this.acquireServerLock(!otherVisibleLeader);

      this.startServerLockTimer();
    }

    startServerLockTimer() {
      if (this.serverLockTimer) {
        clearInterval(this.serverLockTimer);
      }
      this.serverLockTimerPaused = false;
      // acquireServerLock() rewrites a lock this tab holds (the renewal),
      // so one write per tick.
      this.serverLockTimer = setInterval(() => {
        this.acquireServerLock();
      }, Math.max(3500, Math.floor(this.serverLockLeaseMs / 3)));
    }

    // Paused (hidden tab): resumeFromHidden starts it again.
    stopServerLockTimer() {
      if (!this.serverLockTimer) return;
      clearInterval(this.serverLockTimer);
      this.serverLockTimer = null;
      this.serverLockTimerPaused = true;
    }

    stopServerSync() {
      this.stopServerPolling();
      if (this.serverLockTimer) {
        clearInterval(this.serverLockTimer);
        this.serverLockTimer = null;
      }
      this.serverLockTimerPaused = false;
      this.releaseServerLock();
      this.syncStatus = "disabled";
    }

    // ---------- Realtime (Supabase Realtime, Phoenix protocol, no library) ----------
    // One socket per browser: only the leader tab opens it and relays changes
    // to the other tabs (BroadcastChannel + storage event, via publish()).

    isRealtimeLiveInBrowser() {
      if (this.rtHealthy) return true;
      const lock = this.readServerLock();
      return Boolean(
        lock && lock.rt === true && Number(lock.expiresAt) > Date.now()
      );
    }

    realtimeUrl() {
      const cfg = global.SUPABASE_CONFIG;
      if (!cfg?.URL || !cfg?.PUBLISHABLE_KEY) return "";
      const base = String(cfg.URL).replace(/^http/i, "ws").replace(/\/+$/, "");
      return `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.PUBLISHABLE_KEY)}&vsn=1.0.0`;
    }

    setRealtimeHealthy(healthy) {
      const next = Boolean(healthy);
      if (this.rtHealthy === next) return;
      this.rtHealthy = next;
      this.realtimeEnabled = next;
      this.syncMode = next ? "realtime+polling" : "polling";
      if (this.isServerLeader) this.renewServerLock();
    }

    // force: reconnect now even if waiting for a backoff or parked.
    ensureRealtime(force = false) {
      if (!this.isServerLeader || this.pausedForHidden || !this.serverSyncEnabled) return;
      if (typeof WebSocket === "undefined" || !this.realtimeUrl()) {
        this.rtState = "unavailable";
        return;
      }
      if (this.rtSocket) return;
      if (this.rtReconnectTimer) {
        if (!force) return;
        clearTimeout(this.rtReconnectTimer);
        this.rtReconnectTimer = null;
      }
      if (force && this.rtState === "parked") this.rtFailures = 0;
      this.openRealtime();
    }

    openRealtime() {
      let socket;
      try {
        socket = new WebSocket(this.realtimeUrl());
      } catch {
        this.handleRealtimeFailure();
        return;
      }
      this.rtSocket = socket;
      this.rtState = "connecting";
      this.rtHeartbeatPending = null;

      socket.onopen = () => {
        if (this.rtSocket !== socket) return;
        this.rtState = "joining";
        this.rtJoinRef = String(++this.rtRef);
        this.sendRealtime({
          topic: REALTIME_TOPIC,
          event: "phx_join",
          payload: {
            config: {
              broadcast: { ack: false, self: false },
              presence: { key: "" },
              postgres_changes: [
                {
                  event: "UPDATE",
                  schema: "public",
                  table: "site_metadata",
                  filter: "key=eq.content_version",
                },
              ],
              private: false,
            },
            // No access_token: the publishable key (URL apikey) makes this
            // an anonymous connection. It is not a JWT, so it never goes here.
          },
          ref: this.rtJoinRef,
          join_ref: this.rtJoinRef,
        });
        clearTimeout(this.rtJoinTimer);
        this.rtJoinTimer = setTimeout(() => {
          // No "subscribed" within the timeout (e.g. the table is not in the
          // supabase_realtime publication): treat as a failure.
          if (this.rtSocket === socket && !this.rtHealthy) this.dropRealtime(socket, true);
        }, REALTIME_JOIN_TIMEOUT_MS);
        this.startRealtimeHeartbeat(socket);
      };

      socket.onmessage = (event) => {
        if (this.rtSocket !== socket) return;
        let msg = null;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        this.handleRealtimeMessage(socket, msg);
      };

      socket.onerror = () => {};
      socket.onclose = () => {
        if (this.rtSocket !== socket) return;
        this.dropRealtime(socket, !this.rtHealthy || this.rtState !== "live");
      };
    }

    sendRealtime(message) {
      try {
        if (this.rtSocket && this.rtSocket.readyState === 1) {
          this.rtSocket.send(JSON.stringify(message));
          return true;
        }
      } catch {}
      return false;
    }

    startRealtimeHeartbeat(socket) {
      clearInterval(this.rtHeartbeatTimer);
      this.rtHeartbeatTimer = setInterval(() => {
        if (this.rtSocket !== socket) return;
        if (this.rtHeartbeatPending) {
          // The last heartbeat got no reply: the connection is dead.
          this.dropRealtime(socket, false);
          return;
        }
        this.rtHeartbeatPending = String(++this.rtRef);
        this.sendRealtime({
          topic: "phoenix",
          event: "heartbeat",
          payload: {},
          ref: this.rtHeartbeatPending,
        });
      }, REALTIME_HEARTBEAT_MS);
    }

    handleRealtimeMessage(socket, msg) {
      if (!msg || typeof msg !== "object") return;
      const { topic, event, payload, ref } = msg;

      if (topic === "phoenix" && event === "phx_reply") {
        if (ref && ref === this.rtHeartbeatPending) this.rtHeartbeatPending = null;
        return;
      }
      if (topic !== REALTIME_TOPIC) return;

      if (event === "phx_reply" && ref === this.rtJoinRef) {
        if (payload?.status !== "ok") this.dropRealtime(socket, true);
        return;
      }

      if (event === "system") {
        if (payload?.status === "ok" && (!payload.extension || payload.extension === "postgres_changes")) {
          clearTimeout(this.rtJoinTimer);
          this.rtJoinTimer = null;
          const wasLive = this.rtState === "live";
          this.rtState = "live";
          this.rtFailures = 0;
          this.setRealtimeHealthy(true);
          // Catch anything that changed while the socket was down.
          if (!wasLive) this.requestServerCheck("realtime-live", true);
        } else if (payload?.status === "error") {
          this.dropRealtime(socket, true);
        }
        return;
      }

      if (event === "postgres_changes") {
        const record = payload?.data?.record || payload?.record || null;
        const version = extractContentVersion(record?.version ?? record?.value ?? null);
        if (!Number.isFinite(version)) return;
        this.rtLastEventAt = Date.now();
        this.bufferRealtimeChange(
          version,
          normalizeChangeType(record?.last_change_type ?? "all")
        );
        return;
      }

      if (event === "phx_error" || event === "phx_close") {
        this.dropRealtime(socket, event === "phx_error");
      }
    }

    // Collect the versions of one burst (a product save bumps the version
    // several times) and publish them as one change with every type.
    bufferRealtimeChange(version, changeType) {
      const now = Date.now();
      if (!this.rtBuffer) {
        this.rtBuffer = { versions: new Map(), timer: null, firstAt: now };
      }
      this.rtBuffer.versions.set(version, changeType);
      clearTimeout(this.rtBuffer.timer);
      const wait = Math.max(
        0,
        Math.min(REALTIME_COALESCE_MS, this.rtBuffer.firstAt + REALTIME_COALESCE_MAX_MS - now)
      );
      this.rtBuffer.timer = setTimeout(() => this.flushRealtimeBuffer(), wait);
    }

    flushRealtimeBuffer() {
      const buffer = this.rtBuffer;
      this.rtBuffer = null;
      if (!buffer || !buffer.versions.size) return;
      const versions = Array.from(buffer.versions.keys()).sort((a, b) => a - b);
      const newest = versions[versions.length - 1];
      const types = Array.from(new Set(versions.map((v) => buffer.versions.get(v))));
      const lastType = buffer.versions.get(newest) || "all";
      // Versions listed here must be consecutive to vouch for the gap.
      let coveredFrom = newest;
      for (let i = versions.length - 1; i > 0 && versions[i - 1] === versions[i] - 1; i--) {
        coveredFrom = versions[i - 1];
      }
      if (newest > this.appliedVersion) {
        this.publishDataUpdate("sync", types.length === 1 ? types[0] : "all", {
          source: "realtime",
          serverDriven: true,
          contentVersion: newest,
          lastChangeType: lastType,
          changeTypes: types,
          coveredFrom,
          timestamp: Date.now(),
        });
      }
      if (this.rtCheckAfterFlush) {
        this.rtCheckAfterFlush = false;
        this.requestServerCheck("after-realtime", true);
      }
    }

    // failed: count towards the backoff (a drop after being live doesn't).
    // Supabase ends public (no signed-in user) Realtime connections after
    // 24 hours: that arrives here as a close / phx_close / system error on a
    // live socket, and the backoff opens a fresh one in 1-2 s; going live
    // again re-checks the server, and the 3-5 min poll runs meanwhile.
    dropRealtime(socket, failed) {
      if (socket && this.rtSocket !== socket) return;
      this.teardownRealtimeSocket();
      this.setRealtimeHealthy(false);
      if (failed) this.rtFailures += 1;
      this.handleRealtimeFailure();
    }

    handleRealtimeFailure() {
      this.rtSocket = null;
      if (!this.isServerLeader || this.pausedForHidden) {
        this.rtState = this.pausedForHidden ? "paused" : "off";
        return;
      }
      clearTimeout(this.rtReconnectTimer);
      let delay;
      if (this.rtFailures >= REALTIME_MAX_FAILURES) {
        this.rtState = "parked";
        delay = REALTIME_PARK_MS;
        this.rtFailures = REALTIME_MAX_FAILURES - 1; // one more try after parking
      } else {
        this.rtState = "waiting";
        delay = REALTIME_BACKOFF_MS[Math.min(this.rtFailures, REALTIME_BACKOFF_MS.length - 1)];
      }
      this.rtReconnectTimer = setTimeout(() => {
        this.rtReconnectTimer = null;
        this.ensureRealtime(false);
      }, delay);
    }

    teardownRealtimeSocket() {
      clearInterval(this.rtHeartbeatTimer);
      this.rtHeartbeatTimer = null;
      clearTimeout(this.rtJoinTimer);
      this.rtJoinTimer = null;
      this.rtHeartbeatPending = null;
      const socket = this.rtSocket;
      this.rtSocket = null;
      if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
        try {
          socket.close(1000);
        } catch {}
      }
    }

    // Deliberate close (not leader any more, hidden, page leaving).
    closeRealtime(state = "off") {
      clearTimeout(this.rtReconnectTimer);
      this.rtReconnectTimer = null;
      if (this.rtBuffer) {
        clearTimeout(this.rtBuffer.timer);
        this.flushRealtimeBuffer();
      }
      this.teardownRealtimeSocket();
      this.setRealtimeHealthy(false);
      this.rtState = state;
    }

    teardownRealtimeSubscription() {
      this.closeRealtime("off");
    }

    async fetchServerUpdateSignal() {
      if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.PUBLISHABLE_KEY) {
        return null;
      }

      const controller =
        typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeoutId = controller
        ? setTimeout(() => controller.abort(), 10000)
        : null;

      try {
        const response = await fetch(
          `${window.SUPABASE_CONFIG.URL}/rest/v1/rpc/get_update_signal`,
          {
            method: "POST",
            headers: {
              ...supabaseHeaders(),
              "Content-Type": "application/json",
              Pragma: "no-cache",
              "Cache-Control": "no-store",
            },
            cache: "no-store",
            signal: controller ? controller.signal : undefined,
          }
        );

        if (!response.ok) {
          const legacyResponse = await fetch(
            `${window.SUPABASE_CONFIG.URL}/rest/v1/rpc/get_content_version`,
            {
              method: "POST",
              headers: {
                ...supabaseHeaders(),
                "Content-Type": "application/json",
                Pragma: "no-cache",
                "Cache-Control": "no-store",
              },
              cache: "no-store",
              signal: controller ? controller.signal : undefined,
            }
          );
          if (!legacyResponse.ok) {
            return null;
          }
          const legacyData = await legacyResponse.json().catch(() => null);
          const legacyVersion = extractContentVersion(legacyData);
          if (!Number.isFinite(legacyVersion)) {
            return null;
          }
          return {
            version: legacyVersion,
            changeType: "all",
            updatedAtTs: 0,
          };
        }

        const data = await response.json().catch(() => null);
        const parsed = parseUpdateSignal(data);
        if (!parsed || !Number.isFinite(parsed.version)) {
          return null;
        }
        return parsed;
      } catch {
        return null;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }

    async requestServerCheck(reason = "manual", force = false) {
      if (!this.serverSyncEnabled) return false;
      if (typeof navigator !== "undefined" && "onLine" in navigator && !navigator.onLine) {
        if (!force) return false;
      }

      if (!force) {
        if (!this.isServerLeader) return false;
        const now = Date.now();
        if (now - this.lastServerCheckAt < this.serverMinGapMs) return false;
      }

      if (this.serverCheckInFlight) {
        return this.serverCheckInFlight;
      }

      // A check that just succeeded already covers these: its newer version,
      // if any, is applied or queued for the handler (flushPendingPayload).
      // Page load fired init + handler-registered (+ focus) back to back.
      const skipWindow = RECENT_CHECK_SKIP_MS[reason] || 0;
      if (
        skipWindow &&
        this.lastServerCheckOkAt &&
        Date.now() - this.lastServerCheckOkAt < skipWindow
      ) {
        return false;
      }

      // The regular poll respects the retry delay of a failing version.
      if (reason === "interval" && this.failedApply?.nextAt > Date.now()) {
        return false;
      }

      // A realtime burst is being collected: let it publish first (it knows
      // every change type), then check.
      if (this.rtBuffer) {
        this.rtCheckAfterFlush = true;
        return false;
      }

      const checkStartedAt = Date.now();
      this.lastServerCheckAt = checkStartedAt;
      this.lastServerCheckReason = String(reason || "");

      this.serverCheckInFlight = (async () => {
        const signal = await this.fetchServerUpdateSignal();
        if (!signal || !Number.isFinite(signal.version)) return false;

        const version = Math.max(0, Math.trunc(signal.version));
        const changeType = normalizeChangeType(signal.changeType || "all");
        const signalTimestamp =
          Number.isFinite(signal.updatedAtTs) && signal.updatedAtTs > 0
            ? Math.trunc(signal.updatedAtTs)
            : Date.now();

        this.lastServerCheckOkAt = Date.now();
        if (!this.visitBaselineVersion) this.visitBaselineVersion = Math.max(1, version);

        // Applied is ahead of the server: that version never existed there
        // (see the storage handler). Fall back, or the next real change would
        // look old. Not if something was applied while this check was running.
        if (version < this.appliedVersion && this.lastAppliedAt < checkStartedAt) {
          this.appliedVersion = version;
          this.updateAppliedState(version, changeType);
        }

        if (version <= this.appliedVersion) {
          this.setStoredContentVersion(Math.max(version, this.appliedVersion));
          this.setStoredLastChangeType(changeType);
          return false;
        }

        this.publishDataUpdate("sync", changeType, {
          source: "server",
          syncReason: reason,
          contentVersion: version,
          lastChangeType: changeType,
          serverDriven: true,
          timestamp: signalTimestamp,
        });
        return true;
      })()
        .catch(() => false)
        .finally(() => {
          this.serverCheckInFlight = null;
        });

      return this.serverCheckInFlight;
    }

    close() {
      this.stopServerSync();
      this.teardownRealtimeSubscription();
      clearTimeout(this.hiddenPauseTimer);
      this.hiddenPauseTimer = null;

      if (this.boundStorageHandler) {
        window.removeEventListener("storage", this.boundStorageHandler);
        this.boundStorageHandler = null;
      }
      if (this.boundCustomHandler) {
        window.removeEventListener(this.eventName, this.boundCustomHandler);
        this.boundCustomHandler = null;
      }
      if (this.boundVisibilityHandler) {
        document.removeEventListener("visibilitychange", this.boundVisibilityHandler);
        this.boundVisibilityHandler = null;
      }
      if (this.boundFocusHandler) {
        window.removeEventListener("focus", this.boundFocusHandler);
        this.boundFocusHandler = null;
      }
      if (this.boundOnlineHandler) {
        window.removeEventListener("online", this.boundOnlineHandler);
        this.boundOnlineHandler = null;
      }

      this.closeChannel();
      this.clearFailedApply();
      this.clearIndicatorTimers();
      this.listeners.clear();
      this.refreshHandlers.clear();
      this.seenEvents.clear();
      this.pendingPayload = null;
      this.applyInFlight = null;
      this.initialized = false;
    }
  }

  const syncBus = new UpdateSyncBus();
  syncBus.init();

  if (typeof window !== "undefined") {
    // Not beforeunload: it also fires when the page then stays (a mailto: or
    // tel: tap, a cancelled leave) or comes back with the Back button, and
    // sync was dead from then on.
    window.addEventListener("pagehide", () => syncBus.suspend());
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) syncBus.resume();
    });
  }

  global.TokeUpdateSync = syncBus;
})(window);
