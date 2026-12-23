/* ==================== THEME MANAGER - UPDATED FOR AUTO-UPDATE ==================== */
const THEME_DEBUG = false;
const themeDebugLog = (...args) => {
  if (THEME_DEBUG) console.log(...args);
};
const themeDebugWarn = (...args) => {
  if (THEME_DEBUG) console.warn(...args);
};
const THEME_STORAGE_KEYS = {
  legacyCss: "toke_bakes_css_theme",
  legacyLogo: "toke_bakes_theme_logo",
  legacyUpdated: "toke_bakes_theme_last_update",
  globalCss: "toke_bakes_global_theme_css",
  globalLogo: "toke_bakes_global_theme_logo",
  globalUpdated: "toke_bakes_global_theme_updated_at",
  localCheck: "my_theme_check",
};
const ThemeManager = {
  currentTheme: "styles/style.css",
  currentLogo: "images/logos/logo.webp",
  lastThemeUpdate: 0,
  lastDbCheck: 0,
  dbCheckInterval: 30000,
  themeSyncUnsubscribe: null,
  themeLoadingTimer: null,
  themeTransitionActivateTimer: null,
  themeTransitionCleanupTimer: null,
  themeVisibilityBound: false,
  themeAutoUpdateBound: false,
  themeActivationInFlight: false,
  initialized: false,
  tabReturnCheck: null,
  tabReturnCheckAt: 0,

  /* ================== INITIALIZATION ================== */
  init() {
    if (this.initialized) return;
    this.initialized = true;
    themeDebugLog("?? Theme Manager Initialized - FIXED VERSION");

    // Load saved preferences
    const savedThemeRaw =
      localStorage.getItem(THEME_STORAGE_KEYS.globalCss) ||
      localStorage.getItem(THEME_STORAGE_KEYS.legacyCss) ||
      "styles/style.css";
    const savedTheme = this.fixLegacyThemePath(
      this.normalizeAssetPath(savedThemeRaw) || "styles/style.css"
    );
    // Dark mode was removed (2026-12-16). Its key, toke_bakes_theme_mode, is
    // kept (never remove a storage key): nothing reads, writes or clears it.
    if (savedThemeRaw !== savedTheme) {
      localStorage.setItem(THEME_STORAGE_KEYS.legacyCss, savedTheme);
      localStorage.setItem(THEME_STORAGE_KEYS.globalCss, savedTheme);
    }
    const savedLogo =
      this.fixLegacyLogoPath(
        localStorage.getItem(THEME_STORAGE_KEYS.globalLogo) ||
          localStorage.getItem(THEME_STORAGE_KEYS.legacyLogo)
      ) || this.getLogoForTheme(savedTheme);

    this.currentTheme = savedTheme;
    this.currentLogo = savedLogo;

    // Apply saved theme WITHOUT modifying the path
    this.applyTheme(savedTheme, false, false, { logoFile: savedLogo });

    // Setup admin panel
    if (this.isAdminPanel()) {
      this.setupAdminListeners();
      this.updateAdminUI(savedTheme);
    }

    // Setup theme auto-update detection. It also aligns with the
    // database's active theme once at startup (checkForThemeUpdates); init
    // no longer fetches it a second time (C-1).
    this.setupThemeAutoUpdate();
  },

  /* ================== NEW: THEME AUTO-UPDATE SYSTEM ================== */
  setupThemeAutoUpdate() {
    if (this.themeAutoUpdateBound) return;
    this.themeAutoUpdateBound = true;

    // Theme updates are driven only by update-sync.
    if (
      window.TokeUpdateSync &&
      typeof window.TokeUpdateSync.registerRefreshHandler === "function"
    ) {
      if (this.themeSyncUnsubscribe) {
        try {
          this.themeSyncUnsubscribe();
        } catch {}
        this.themeSyncUnsubscribe = null;
      }

      this.themeSyncUnsubscribe = window.TokeUpdateSync.registerRefreshHandler(
        async (payload) => {
          const changeType = this.normalizeSyncChangeType(
            payload?.changeType || payload?.lastChangeType || payload?.itemType
          );
          if (changeType !== "theme" && changeType !== "all") {
            return false;
          }
          return this.checkForThemeUpdates(true, { reportErrors: true });
        },
        {
          id: "theme-manager-refresh",
          showIndicator: false,
          priority: 50,
          changeTypes: ["theme", "all"],
        }
      );
    }

    // Ensure startup alignment with DB active theme.
    this.checkForThemeUpdates(true).catch(() => {});

    if (!this.themeVisibilityBound && typeof document !== "undefined") {
      this.themeVisibilityBound = true;
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        this.checkOnTabReturn();
      });
      window.addEventListener("focus", () => {
        this.checkOnTabReturn();
      });
    }

    // No polling timer (Phase 6c): update-sync's leader-tab poll delivers
    // "theme" changes to every tab through the handler above.
  },

  // A tab return fires both visibilitychange and focus: one check for both
  // (C-1). Only these two listeners share it; the update-sync handler and
  // the startup check call checkForThemeUpdates directly.
  checkOnTabReturn() {
    const now = Date.now();
    if (this.tabReturnCheck && now - this.tabReturnCheckAt < 2000) {
      return this.tabReturnCheck;
    }
    this.tabReturnCheckAt = now;
    this.tabReturnCheck = this.checkForThemeUpdates(true).catch(() => false);
    return this.tabReturnCheck;
  },

  // reportErrors (content sync only): throw when the database could not be
  // read, so update-sync retries.
  async checkForThemeUpdates(force = false, { reportErrors = false } = {}) {
    if (!force && document.hidden) return false;

    // DB remains the source of truth for active theme.
    const dbTheme = await this.fetchActiveThemeFromDatabase(force, {
      reportErrors,
    });
    const dbCandidate = this.buildThemeCandidateFromRecord(dbTheme);
    if (dbCandidate) {
      if (this.shouldApplyDbCandidate(dbCandidate)) {
        this.applyTheme(dbCandidate.cssFile, false, false, {
          logoFile: dbCandidate.logoFile,
          persist: true,
          timestampOverride: dbCandidate.timestamp,
          updatedAt: dbTheme.updated_at,
        });
        return true;
      }
      this.syncThemeSnapshotStorage(
        dbCandidate.cssFile,
        dbCandidate.logoFile,
        dbCandidate.timestamp
      );
    }

    // Local fallback is only allowed when offline.
    const canUseLocalFallback =
      !dbCandidate &&
      typeof navigator !== "undefined" &&
      navigator.onLine === false;

    if (canUseLocalFallback) {
      const lastUpdate = Math.max(
        Number(localStorage.getItem(THEME_STORAGE_KEYS.globalUpdated) || "0"),
        Number(localStorage.getItem(THEME_STORAGE_KEYS.legacyUpdated) || "0")
      );
      const myLastCheck = Number(
        localStorage.getItem(THEME_STORAGE_KEYS.localCheck) || "0"
      );

      if (lastUpdate > myLastCheck) {
        themeDebugLog("?? Theme snapshot update detected (offline fallback)");
        const newTheme = this.fixLegacyThemePath(
          this.normalizeAssetPath(
            localStorage.getItem(THEME_STORAGE_KEYS.globalCss) ||
              localStorage.getItem(THEME_STORAGE_KEYS.legacyCss) ||
              "styles/style.css"
          ) || "styles/style.css"
        );
        const newLogo =
          this.fixLegacyLogoPath(
            this.normalizeAssetPath(
              localStorage.getItem(THEME_STORAGE_KEYS.globalLogo) ||
                localStorage.getItem(THEME_STORAGE_KEYS.legacyLogo)
            )
          ) || this.getLogoForTheme(newTheme);

        localStorage.setItem(THEME_STORAGE_KEYS.localCheck, String(lastUpdate));

        if (newTheme !== this.currentTheme || newLogo !== this.currentLogo) {
          this.applyTheme(newTheme, false, false, {
            logoFile: newLogo,
            persist: true,
            timestampOverride: lastUpdate,
          });
          return true;
        }
      }
    }

    return false;
  },

  /* ================== FIXED: APPLY THEME FUNCTION ================== */
  applyTheme(cssFile, saveToStorage = true, isAdminChange = false, options = {}) {
    themeDebugLog("?? Applying theme:", cssFile, "isAdminChange:", isAdminChange);

    const {
      logoFile = null,
      persist = false,
      updatedAt = null,
      timestampOverride = null,
    } = options || {};
    const normalizedCssFile = this.fixLegacyThemePath(
      this.normalizeAssetPath(cssFile) || "styles/style.css"
    );
    const resolvedLogo = this.resolveLogoFile(normalizedCssFile, logoFile);

    const previousTheme = this.currentTheme;
    const previousLogo = this.currentLogo;

    // ?? CRITICAL FIX: DO NOT modify the cssFile path here!
    this.currentTheme = normalizedCssFile;
    this.currentLogo = resolvedLogo;

    // Save to localStorage (exact path)
    let timestamp = localStorage.getItem(THEME_STORAGE_KEYS.globalUpdated) || "";
    const shouldPersist = saveToStorage || persist;
    const previousStorageSnapshot = shouldPersist
      ? {
          legacyCss: localStorage.getItem(THEME_STORAGE_KEYS.legacyCss),
          globalCss: localStorage.getItem(THEME_STORAGE_KEYS.globalCss),
          legacyLogo: localStorage.getItem(THEME_STORAGE_KEYS.legacyLogo),
          globalLogo: localStorage.getItem(THEME_STORAGE_KEYS.globalLogo),
          legacyUpdated: localStorage.getItem(THEME_STORAGE_KEYS.legacyUpdated),
          globalUpdated: localStorage.getItem(THEME_STORAGE_KEYS.globalUpdated),
          localCheck: localStorage.getItem(THEME_STORAGE_KEYS.localCheck),
        }
      : null;
    if (shouldPersist) {
      localStorage.setItem(THEME_STORAGE_KEYS.legacyCss, normalizedCssFile);
      localStorage.setItem(THEME_STORAGE_KEYS.globalCss, normalizedCssFile);
      localStorage.setItem(THEME_STORAGE_KEYS.legacyLogo, resolvedLogo);
      localStorage.setItem(THEME_STORAGE_KEYS.globalLogo, resolvedLogo);

      const parsedTimestamp = Number(timestampOverride);
      const parsed = updatedAt ? Date.parse(updatedAt) : NaN;
      const existingTs = this.getStoredThemeTimestamp();
      let candidateTs = 0;
      if (Number.isFinite(parsedTimestamp) && parsedTimestamp > 0) {
        candidateTs = Math.trunc(parsedTimestamp);
      } else if (!Number.isNaN(parsed) && parsed > 0) {
        candidateTs = Math.trunc(parsed);
      } else {
        candidateTs = Date.now();
      }
      timestamp = `${Math.max(existingTs, candidateTs)}`;
      localStorage.setItem(THEME_STORAGE_KEYS.legacyUpdated, timestamp);
      localStorage.setItem(THEME_STORAGE_KEYS.globalUpdated, timestamp);
      localStorage.setItem(THEME_STORAGE_KEYS.localCheck, timestamp);

      // Cross-device propagation is handled by update-sync after content_version bump.
    }

    // Apply theme CSS - Use exact path without modification
    try {
      const link = document.getElementById("theme-stylesheet");
      if (link) {
        // The default theme uses the base link's exact URL (no ?v), the same
        // href the page bootstrap gives it, so the sheet is reused (C-1).
        const cacheSuffix =
          timestamp && normalizedCssFile !== "styles/style.css"
            ? `?v=${timestamp}`
            : "";
        const nextHref = `${normalizedCssFile}${cacheSuffix}`;
        const currentHref = (link.getAttribute("href") || "").trim();
        const appliedCssFile = this.fixLegacyThemePath(
          (currentHref.split("?")[0] || "").trim() || previousTheme || "styles/style.css"
        );
        const rollbackLogo =
          previousStorageSnapshot?.globalLogo ||
          previousLogo ||
          this.getLogoForTheme(appliedCssFile);

        const prefersReducedMotion = Boolean(
          window.matchMedia &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
        );
        const overlayReady =
          document.documentElement.getAttribute("data-overlay-ready") === "1";
        const loaderSeen =
          document.documentElement.getAttribute("data-loader-seen") === "1";
        const shouldAnimateThemeChange =
          (overlayReady || loaderSeen) && !prefersReducedMotion;

        const beginThemeTransition = () => {
          if (!shouldAnimateThemeChange) return;
          if (this.themeTransitionActivateTimer) {
            clearTimeout(this.themeTransitionActivateTimer);
            this.themeTransitionActivateTimer = null;
          }
          if (this.themeTransitionCleanupTimer) {
            clearTimeout(this.themeTransitionCleanupTimer);
            this.themeTransitionCleanupTimer = null;
          }
          document.documentElement.classList.add("theme-transitioning");
          this.themeTransitionActivateTimer = setTimeout(() => {
            this.themeTransitionActivateTimer = null;
            document.documentElement.classList.add("theme-transitioning-active");
          }, 0);
        };

        const endThemeTransition = () => {
          if (!shouldAnimateThemeChange) return;
          if (this.themeTransitionActivateTimer) {
            clearTimeout(this.themeTransitionActivateTimer);
            this.themeTransitionActivateTimer = null;
          }
          if (this.themeTransitionCleanupTimer) {
            clearTimeout(this.themeTransitionCleanupTimer);
            this.themeTransitionCleanupTimer = null;
          }
          document.documentElement.classList.remove("theme-transitioning-active");
          this.themeTransitionCleanupTimer = setTimeout(() => {
            this.themeTransitionCleanupTimer = null;
            document.documentElement.classList.remove("theme-transitioning");
          }, 520);
        };

        const restorePreviousStorage = () => {
          if (!previousStorageSnapshot) return;
          const restoreKey = (key, value) => {
            try {
              if (value === null || value === undefined) {
                localStorage.removeItem(key);
              } else {
                localStorage.setItem(key, value);
              }
            } catch {}
          };
          restoreKey(THEME_STORAGE_KEYS.legacyCss, previousStorageSnapshot.legacyCss);
          restoreKey(THEME_STORAGE_KEYS.globalCss, previousStorageSnapshot.globalCss);
          restoreKey(THEME_STORAGE_KEYS.legacyLogo, previousStorageSnapshot.legacyLogo);
          restoreKey(THEME_STORAGE_KEYS.globalLogo, previousStorageSnapshot.globalLogo);
          restoreKey(
            THEME_STORAGE_KEYS.legacyUpdated,
            previousStorageSnapshot.legacyUpdated
          );
          restoreKey(
            THEME_STORAGE_KEYS.globalUpdated,
            previousStorageSnapshot.globalUpdated
          );
          restoreKey(THEME_STORAGE_KEYS.localCheck, previousStorageSnapshot.localCheck);
        };

        // Cleanup any leftover pending link from an interrupted swap.
        const orphanPending = document.getElementById("theme-stylesheet-pending");
        if (orphanPending) {
          try {
            orphanPending.remove();
          } catch {}
        }

        if (currentHref === nextHref) {
          const stillLoading =
            document.documentElement.classList.contains("theme-loading") &&
            link.dataset.loaded !== "true";
          if (this.themeLoadingTimer) {
            clearTimeout(this.themeLoadingTimer);
            this.themeLoadingTimer = null;
          }
          // Don't force-ready during the initial page bootstrap; allow the
          // preload theme loader to reveal the UI when the CSS is truly loaded.
          if (!stillLoading) {
            link.dataset.loaded = "true";
            document.documentElement.classList.remove("theme-loading");
            window.dispatchEvent(new CustomEvent("theme:ready"));
            endThemeTransition();
          }
        } else {
          beginThemeTransition();
          document.documentElement.classList.add("theme-loading");

          const pending = document.createElement("link");
          pending.rel = "stylesheet";
          pending.id = "theme-stylesheet-pending";
          pending.dataset.loaded = "false";
          pending.setAttribute("href", nextHref);
          link.insertAdjacentElement("afterend", pending);

          let settled = false;
          const finalize = (ok) => {
            if (settled) return;
            settled = true;

            if (this.themeLoadingTimer) {
              clearTimeout(this.themeLoadingTimer);
              this.themeLoadingTimer = null;
            }

            if (ok) {
              try {
                link.removeAttribute("id");
              } catch {}
              pending.id = "theme-stylesheet";
              pending.dataset.loaded = "true";
              try {
                link.remove();
              } catch {}
              themeDebugLog("Theme CSS swapped to:", nextHref);
            } else {
              try {
                pending.remove();
              } catch {}
              this.currentTheme = appliedCssFile;
              this.currentLogo = rollbackLogo;
              restorePreviousStorage();
              themeDebugWarn("Theme CSS failed to load:", nextHref);
            }

            document.documentElement.classList.remove("theme-loading");
            try {
              window.dispatchEvent(new CustomEvent("theme:ready"));
            } catch {}
            endThemeTransition();
          };

          pending.addEventListener("load", () => finalize(true), { once: true });
          pending.addEventListener("error", () => finalize(false), { once: true });

          if (this.themeLoadingTimer) {
            clearTimeout(this.themeLoadingTimer);
          }
          this.themeLoadingTimer = setTimeout(() => {
            this.themeLoadingTimer = null;
            finalize(false);
          }, 5000);
          themeDebugLog("Theme CSS loading:", nextHref);
        }
      }
    } catch (error) {
      console.error("Error applying theme:", error);
    }

    // No logo swap (Visual A-1): the white brand logo is the same in every
    // theme. The logo storage keys and currentLogo above are still kept in
    // sync (theme sync contract); nothing draws them.

    // Update admin UI
    if (this.isAdminPanel()) {
      this.updateAdminUI(normalizedCssFile);
    }

    return true;
  },

  getStoredThemeTimestamp() {
    const stored = Math.max(
      Number(localStorage.getItem(THEME_STORAGE_KEYS.globalUpdated) || "0"),
      Number(localStorage.getItem(THEME_STORAGE_KEYS.legacyUpdated) || "0")
    );
    return Number.isFinite(stored) && stored > 0 ? Math.trunc(stored) : 0;
  },

  getRecordTimestamp(updatedAt) {
    const parsed = Date.parse(updatedAt || "");
    return Number.isNaN(parsed) || parsed <= 0 ? 0 : Math.trunc(parsed);
  },

  normalizeThemeRecord(record) {
    if (!record || !record.css_file) return null;
    const updatedAt =
      record.updated_at || record.updatedAt || record.created_at || null;
    return {
      ...record,
      updated_at: updatedAt,
    };
  },

  buildThemeCandidateFromRecord(record) {
    if (!record || !record.css_file) return null;
    const cssFile = this.fixLegacyThemePath(
      this.normalizeAssetPath(record.css_file) || "styles/style.css"
    );
    const logoFile = this.resolveLogoFile(cssFile, record.logo_file);
    const timestamp = this.getRecordTimestamp(record.updated_at);
    return { cssFile, logoFile, timestamp };
  },

  shouldApplyDbCandidate(candidate) {
    if (!candidate) return false;
    const differs =
      candidate.cssFile !== this.currentTheme || candidate.logoFile !== this.currentLogo;
    if (differs) return true;
    const localTs = this.getStoredThemeTimestamp();
    return candidate.timestamp > localTs;
  },

  syncThemeSnapshotStorage(cssFile, logoFile, timestamp = 0) {
    const normalizedCss = this.fixLegacyThemePath(
      this.normalizeAssetPath(cssFile) || "styles/style.css"
    );
    const normalizedLogo = this.resolveLogoFile(normalizedCss, logoFile);
    const ts = Number(timestamp);
    const timestampString =
      Number.isFinite(ts) && ts > 0
        ? String(Math.trunc(ts))
        : String(this.getStoredThemeTimestamp());

    try {
      localStorage.setItem(THEME_STORAGE_KEYS.legacyCss, normalizedCss);
      localStorage.setItem(THEME_STORAGE_KEYS.globalCss, normalizedCss);
      localStorage.setItem(THEME_STORAGE_KEYS.legacyLogo, normalizedLogo);
      localStorage.setItem(THEME_STORAGE_KEYS.globalLogo, normalizedLogo);
      if (timestampString && Number(timestampString) > 0) {
        localStorage.setItem(THEME_STORAGE_KEYS.legacyUpdated, timestampString);
        localStorage.setItem(THEME_STORAGE_KEYS.globalUpdated, timestampString);
        localStorage.setItem(THEME_STORAGE_KEYS.localCheck, timestampString);
      }
    } catch {}
  },

  /* ================== FIXED: ADMIN THEME ACTIVATION ================== */
  setupAdminListeners() {
    document.addEventListener("click", async (e) => {
      const btn = e.target.closest(".btn-activate-theme");
      if (!btn) return;

      e.preventDefault();
      e.stopPropagation();

      if (this.themeActivationInFlight) {
        return;
      }

      const card = btn.closest(".theme-card");
      if (!card || !card.dataset.themeFile) {
        return;
      }

      const themeFile = this.fixLegacyThemePath(
        this.normalizeAssetPath(card.dataset.themeFile) || "styles/style.css"
      );
      const logoFile = this.resolveLogoFile(
        themeFile,
        card.dataset.themeLogo || this.getLogoForTheme(themeFile)
      );
      const themeName = this.getThemeName(themeFile);
      themeDebugLog("Admin theme activation (strict):", themeFile);

      const runActivation = async (progress) => {
        if (progress && typeof setAdminCrudProgress === "function") {
          setAdminCrudProgress(18, `Activating ${themeName}...`);
        }
        const ok = await this.activateThemeGlobally(themeFile, logoFile);
        if (progress) {
          if (ok) {
            progress.complete(`${themeName} applied`);
          } else {
            progress.fail("Theme activation failed");
          }
        }
        return ok;
      };

      if (typeof window.runAdminAction === "function") {
        await window.runAdminAction({
          actionKey: "theme-activate",
          controls: [btn].filter(Boolean),
          progressTitle: `Applying ${themeName}`,
          progressText: "Updating theme across devices...",
          task: runActivation,
        });
      } else {
        await runActivation();
      }
    });
  },

  setAdminThemeButtonsBusy(isBusy) {
    const buttons = document.querySelectorAll(".btn-activate-theme");
    buttons.forEach((button) => {
      if (!button) return;
      button.disabled = Boolean(isBusy);
      button.setAttribute("aria-busy", isBusy ? "true" : "false");
    });
  },

  async activateThemeGlobally(cssFile, logoFile) {
    const normalizedCssFile = this.fixLegacyThemePath(
      this.normalizeAssetPath(cssFile) || "styles/style.css"
    );
    const resolvedLogo = this.resolveLogoFile(normalizedCssFile, logoFile);

    if (this.themeActivationInFlight) {
      return false;
    }

    this.themeActivationInFlight = true;
    this.setAdminThemeButtonsBusy(true);

    try {
      const persisted = await this.persistThemeToDatabase(
        normalizedCssFile,
        resolvedLogo
      );
      if (!persisted) {
        throw new Error("Theme persistence returned false");
      }

      const verifiedRow = await this.fetchActiveThemeFromDatabase(true);
      const verified = this.buildThemeCandidateFromRecord(verifiedRow);
      const verifiedCss = verified?.cssFile || "";
      const verifiedLogo = this.resolveLogoFile(
        verifiedCss || normalizedCssFile,
        verified?.logoFile || verifiedRow?.logo_file || null
      );
      const cssMatch = verifiedCss === normalizedCssFile;
      const logoMatch = verifiedLogo === resolvedLogo;

      if (!cssMatch || !logoMatch) {
        throw new Error("Theme verification mismatch after database write");
      }

      this.applyTheme(normalizedCssFile, true, false, {
        logoFile: resolvedLogo,
        persist: true,
        timestampOverride: verified.timestamp || Date.now(),
        updatedAt: verifiedRow?.updated_at || null,
      });

      if (typeof showNotification === "function") {
        showNotification(
          `${this.getThemeName(normalizedCssFile)} theme activated globally.`,
          "success"
        );
      }

      return true;
    } catch (error) {
      themeDebugWarn("Global theme activation failed:", error);
      if (typeof showNotification === "function") {
        showNotification(
          "Theme activation failed globally. No cross-device change was published.",
          "error"
        );
      }
      return false;
    } finally {
      this.themeActivationInFlight = false;
      this.setAdminThemeButtonsBusy(false);
      if (this.isAdminPanel()) {
        this.updateAdminUI(this.currentTheme);
      }
    }
  },

  /* ================== THEME LOGOS + DB SYNC ================== */
  getLogoForTheme(cssFile) {
    const logos = {
      "styles/style.css": "images/logos/logo.webp",
      "styles/theme-valentine.css": "images/logos/valantine-logo.webp",
      "styles/theme-ramadan.css": "images/logos/ramadan-logo.webp",
      "styles/theme-halloween.css": "images/logos/halloween-logo.webp",
      "styles/theme-independenceday.css": "images/logos/independence-day-logo.webp",
      "styles/theme-christmas.css": "images/logos/christmas-logo.webp",
    };
    return logos[cssFile] || "images/logos/logo.webp";
  },

  normalizeSyncChangeType(raw) {
    const value = this.normalizeAssetPath(raw).toLowerCase();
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
  },

  normalizeAssetPath(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .trim()
      .replace(/\s+\.(?=[a-z0-9]+($|\?))/gi, ".");
  },

  resolveLogoFile(cssFile, logoFile) {
    const cleanedLogo = this.fixLegacyLogoPath(
      this.normalizeAssetPath(logoFile)
    );
    if (cleanedLogo) {
      return cleanedLogo;
    }
    return this.getLogoForTheme(cssFile);
  },

  getThemeRecordName(cssFile) {
    const themeKeys = {
      "styles/style.css": "Default",
      "styles/theme-valentine.css": "Valentine",
      "styles/theme-ramadan.css": "Ramadan",
      "styles/theme-halloween.css": "Halloween",
      "styles/theme-independenceday.css": "Independence Day",
      "styles/theme-christmas.css": "Christmas",
    };
    return themeKeys[cssFile] || null;
  },

  async getAdminAccessToken() {
    if (window.AdminSession && window.AdminSession.getAccessToken) {
      return window.AdminSession.getAccessToken();
    }

    // Fallback: read Supabase auth session from localStorage (mobile browsers)
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.includes("supabase") && key.endsWith("auth-token")) {
          const raw = localStorage.getItem(key);
          const parsed = raw ? JSON.parse(raw) : null;
          const accessToken =
            parsed?.currentSession?.access_token ||
            parsed?.access_token ||
            parsed?.currentSession?.accessToken;
          if (accessToken) return accessToken;
        }
        if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) {
          const raw = localStorage.getItem(key);
          const parsed = raw ? JSON.parse(raw) : null;
          const accessToken =
            parsed?.currentSession?.access_token ||
            parsed?.access_token ||
            parsed?.currentSession?.accessToken;
          if (accessToken) return accessToken;
        }
      }
    } catch (error) {
      themeDebugWarn("Supabase localStorage token lookup failed:", error);
    }

    try {
      const raw = sessionStorage.getItem("secure_session");
      if (raw) {
        const parsed = JSON.parse(atob(raw));
        return parsed && parsed.access_token ? parsed.access_token : null;
      }
    } catch (error) {
      themeDebugWarn("Admin token read failed:", error);
    }

    return null;
  },

  async persistThemeToDatabase(cssFile, logoFile) {
    if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.ANON_KEY) {
      return false;
    }

    const accessToken = await this.getAdminAccessToken();
    if (!accessToken) {
      themeDebugWarn("No admin access token available for theme update.");
      return false;
    }

    const themeName = this.getThemeRecordName(cssFile);
    if (!themeName) {
      themeDebugWarn("Unknown theme name for:", cssFile);
      return false;
    }

    const baseHeaders = {
      apikey: SUPABASE_CONFIG.ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };
    const baselineVersion = await this.fetchThemeSignalVersion(baseHeaders);

    const deactivateUrl = `${SUPABASE_CONFIG.URL}/rest/v1/website_themes`;
    // Force all themes inactive first (avoids unique is_active index conflicts)
    const deactivateResponse = await fetch(`${deactivateUrl}?is_active=eq.true`, {
      method: "PATCH",
      headers: { ...baseHeaders, Prefer: "return=representation" },
      body: JSON.stringify({ is_active: false }),
    });
    if (!deactivateResponse.ok) {
      throw new Error(`Theme deactivate failed (${deactivateResponse.status})`);
    }

    const upsertBody = {
      theme_name: themeName,
      css_file: cssFile,
      logo_file: logoFile || this.getLogoForTheme(cssFile),
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    const updateByThemeUrl = `${deactivateUrl}?theme_name=eq.${encodeURIComponent(
      themeName
    )}`;
    const updateByCssUrl = `${deactivateUrl}?css_file=eq.${encodeURIComponent(
      cssFile
    )}`;

    const doPatch = async (url) =>
      fetch(url, {
        method: "PATCH",
        headers: { ...baseHeaders, Prefer: "return=representation" },
        body: JSON.stringify(upsertBody),
      });

    const upsertUrl = `${SUPABASE_CONFIG.URL}/rest/v1/website_themes?on_conflict=theme_name`;
    const doUpsert = async () =>
      fetch(upsertUrl, {
        method: "POST",
        headers: {
          ...baseHeaders,
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify(upsertBody),
      });

    let resp = await doPatch(updateByThemeUrl);
    let payload = null;
    if (resp.ok) {
      payload = await resp.json().catch(() => null);
    } else if (resp.status !== 409) {
      throw new Error(`Theme update failed (${resp.status})`);
    }

    if (!payload || (Array.isArray(payload) && payload.length === 0)) {
      resp = await doPatch(updateByCssUrl);
      if (resp.ok) {
        payload = await resp.json().catch(() => null);
      } else if (resp.status !== 409) {
        throw new Error(`Theme update failed (${resp.status})`);
      }
    }

    if (!payload || (Array.isArray(payload) && payload.length === 0)) {
      resp = await doUpsert();
      if (!resp.ok && resp.status === 409) {
        resp = await doPatch(updateByCssUrl);
      }
      if (!resp.ok) {
        throw new Error(`Theme upsert failed (${resp.status})`);
      }
      payload = await resp.json().catch(() => null);
    }

    const nowTs = Date.now();
    const observedVersion = await this.fetchThemeSignalVersion(baseHeaders);
    const bumpedVersion =
      observedVersion > baselineVersion
        ? observedVersion
        : await this.bumpThemeUpdateSignal(baseHeaders);

    if (!Number.isFinite(bumpedVersion) || bumpedVersion <= 0) {
      throw new Error("Theme update signal bump failed");
    }

    if (
      window.TokeUpdateSync &&
      typeof window.TokeUpdateSync.publishDataUpdate === "function"
    ) {
      window.TokeUpdateSync.publishDataUpdate("update", "theme", {
        source: "admin-theme",
        timestamp: nowTs,
        contentVersion: bumpedVersion,
        lastChangeType: "theme",
      });
    }

    if (
      window.TokeUpdateSync &&
      typeof window.TokeUpdateSync.requestServerCheck === "function"
    ) {
      Promise.resolve(
        window.TokeUpdateSync.requestServerCheck("theme-write", true)
      ).catch(() => {});
    }

    return true;
  },

  async bumpThemeUpdateSignal(baseHeaders) {
    if (!window.SUPABASE_CONFIG?.URL) return 0;

    const parseVersionPayload = (raw) => {
      if (typeof raw === "number") return Number.isFinite(raw) ? Math.trunc(raw) : 0;
      if (typeof raw === "string") {
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
      }
      if (Array.isArray(raw)) {
        if (!raw.length) return 0;
        return parseVersionPayload(raw[0]);
      }
      if (raw && typeof raw === "object") {
        return parseVersionPayload(
          raw.content_version ?? raw.version ?? raw.get_content_version ?? raw.value ?? 0
        );
      }
      return 0;
    };

    const callRpc = async (rpcName, payload = {}) => {
      const response = await fetch(
        `${SUPABASE_CONFIG.URL}/rest/v1/rpc/${rpcName}`,
        {
          method: "POST",
          headers: {
            ...baseHeaders,
            "Content-Type": "application/json",
            Prefer: "return=representation",
          },
          body: JSON.stringify(payload),
          cache: "no-store",
        }
      );
      if (!response.ok) return 0;
      const data = await response.json().catch(() => null);
      const parsed = parseVersionPayload(data);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    };

    const bumped =
      (await callRpc("bump_update_signal", { p_change_type: "theme" })) ||
      (await callRpc("bump_content_version", {}));

    return Number.isFinite(bumped) && bumped > 0 ? Math.trunc(bumped) : 0;
  },

  async fetchThemeSignalVersion(baseHeaders) {
    if (!window.SUPABASE_CONFIG?.URL) return 0;

    const parseVersionPayload = (raw) => {
      if (typeof raw === "number") return Number.isFinite(raw) ? Math.trunc(raw) : 0;
      if (typeof raw === "string") {
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
      }
      if (Array.isArray(raw)) {
        if (!raw.length) return 0;
        return parseVersionPayload(raw[0]);
      }
      if (raw && typeof raw === "object") {
        return parseVersionPayload(
          raw.content_version ?? raw.version ?? raw.get_content_version ?? raw.value ?? 0
        );
      }
      return 0;
    };

    try {
      const response = await fetch(
        `${SUPABASE_CONFIG.URL}/rest/v1/rpc/get_update_signal`,
        {
          method: "POST",
          headers: {
            ...baseHeaders,
            "Content-Type": "application/json",
          },
          body: "{}",
          cache: "no-store",
        }
      );
      if (!response.ok) return 0;
      const payload = await response.json().catch(() => null);
      const parsed = parseVersionPayload(payload);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  },

  async fetchActiveThemeFromDatabase(force = false, { reportErrors = false } = {}) {
    if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.ANON_KEY) {
      return null;
    }

    const now = Date.now();
    if (!force && now - this.lastDbCheck < this.dbCheckInterval) {
      return null;
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (reportErrors) throw new Error("Offline");
      return null;
    }

    this.lastDbCheck = now;

    const restCandidates = [
      {
        select: "css_file,logo_file,theme_name,updated_at,created_at",
        order: "updated_at.desc,created_at.desc",
      },
      {
        select: "css_file,logo_file,theme_name,created_at",
        order: "created_at.desc",
      },
      {
        select: "css_file,logo_file,theme_name",
        order: "theme_name.asc",
      },
    ];

    let lastError = null;
    let answered = false;
    for (const candidate of restCandidates) {
      try {
        const row = await this.fetchActiveThemeViaRest(
          candidate.select,
          candidate.order
        );
        answered = true;
        // An answer settles it: the other candidates only differ in
        // columns/order (for older schemas), so with no active row they
        // can't find one either (C-1: was up to three requests).
        return row;
      } catch (error) {
        lastError = error;
      }
    }

    if (lastError) {
      themeDebugWarn("Theme DB fetch failed:", lastError);
      if (reportErrors && !answered) throw lastError;
    }
    return null;
  },

  async fetchActiveThemeViaRest(
    selectClause = "css_file,logo_file,theme_name,updated_at",
    orderClause = "updated_at.desc,created_at.desc"
  ) {
    if (!window.SUPABASE_CONFIG?.URL || !window.SUPABASE_CONFIG?.ANON_KEY) {
      return null;
    }

    const params = new URLSearchParams();
    params.set("is_active", "eq.true");
    params.set("select", selectClause);
    params.set("order", orderClause);
    params.set("limit", "1");

    const url = `${SUPABASE_CONFIG.URL}/rest/v1/website_themes?${params.toString()}`;
    const response = await fetch(url, {
      headers: {
        apikey: SUPABASE_CONFIG.ANON_KEY,
        Authorization: `Bearer ${SUPABASE_CONFIG.ANON_KEY}`,
        Pragma: "no-cache",
        "Cache-Control": "no-store",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`Theme REST fetch failed (${response.status})`);
    }
    // Offline, the service worker answers "[]" with status 200.
    if (response.headers.get("x-sw-fallback")) {
      throw new Error("Theme REST fetch failed (offline)");
    }

    const data = await response.json();
    if (!Array.isArray(data) || !data.length) return null;
    return this.normalizeThemeRecord(data[0]);
  },

  /* ================== OTHER FUNCTIONS ================== */
  isAdminPanel() {
    return document.querySelector(".theme-card") !== null;
  },

  updateAdminUI(cssFile) {
    themeDebugLog("?? Updating admin UI for theme:", cssFile);

    const themeCards = document.querySelectorAll(".theme-card");
    if (themeCards.length === 0) return;

    // Reset ALL cards
    themeCards.forEach((card) => {
      const file = card.dataset.themeFile;
      card.classList.remove("active");

      const status = card.querySelector(".theme-status");
      if (status) {
        status.classList.remove("active");
        // Set default icons based on file name
        if (file === "styles/style.css") {
          status.innerHTML = '<i class="fas fa-palette"></i> DEFAULT';
        } else if (file === "styles/theme-christmas.css") {
          status.innerHTML = '<i class="fas fa-tree"></i> CHRISTMAS';
        } else if (file === "styles/theme-valentine.css") {
          status.innerHTML = '<i class="fas fa-heart"></i> VALENTINE';
        } else if (file === "styles/theme-ramadan.css") {
          status.innerHTML = '<i class="fas fa-moon"></i> RAMADAN';
        } else if (file === "styles/theme-halloween.css") {
          status.innerHTML = '<i class="fas fa-ghost"></i> HALLOWEEN';
        } else if (file === "styles/theme-independenceday.css") {
          status.innerHTML = '<i class="fas fa-flag"></i> INDEPENDENCE';
        }
      }
    });

    // Activate current theme card - use exact match
    const activeCard = document.querySelector(`[data-theme-file="${cssFile}"]`);
    if (activeCard) {
      activeCard.classList.add("active");

      const status = activeCard.querySelector(".theme-status");
      if (status) {
        status.classList.add("active");
        status.innerHTML = '<i class="fas fa-check-circle"></i> ACTIVE';
      }
    }
  },

  getThemeName(cssFile) {
    const themeNames = {
      "styles/style.css": "Default",
      "styles/theme-christmas.css": "Christmas",
      "styles/theme-valentine.css": "Valentine",
      "styles/theme-ramadan.css": "Ramadan",
      "styles/theme-independenceday.css": "Independence Day",
      "styles/theme-halloween.css": "Halloween",
    };
    return themeNames[cssFile] || cssFile;
  },

  getCurrentThemeName() {
    return this.getThemeName(this.currentTheme);
  },

  resetToDefault() {
    return this.activateThemeGlobally(
      "styles/style.css",
      this.getLogoForTheme("styles/style.css")
    );
  },

  /* ================== NEW: PATH FIXER FOR LEGACY SUPPORT ================== */
  // This ensures old saved themes get updated to new paths
  fixLegacyThemePath(cssFile) {
    // If it's an old path without 'styles/', fix it
    if (cssFile === "style.css") return "styles/style.css";
    if (cssFile === "theme-christmas.css") return "styles/theme-christmas.css";
    if (cssFile === "theme-valentine.css") return "styles/theme-valentine.css";
    if (cssFile === "theme-ramadan.css") return "styles/theme-ramadan.css";
    if (cssFile === "theme-halloween.css") return "styles/theme-halloween.css";
    if (cssFile === "theme-independenceday.css")
      return "styles/theme-independenceday.css";
    if (cssFile === "theme-independence-day.css")
      return "styles/theme-independenceday.css";

    // Otherwise return as-is
    return cssFile;
  },

  // Logos moved from images/ to images/logos/ (commit 56d01d6). Browsers that
  // ran older code still hold "images/logo.webp" etc. in the theme logo
  // storage values (keys unchanged), and that path 404s. Map the known files
  // to their current folder; anything else is returned untouched.
  fixLegacyLogoPath(logoFile) {
    if (!logoFile) return logoFile;
    const match = /^(\/?)images\/([a-z0-9-]+\.(?:webp|jpg|png))(\?.*)?$/i.exec(
      logoFile
    );
    if (!match) return logoFile;
    const knownLogos = [
      "logo.webp",
      "valantine-logo.webp",
      "ramadan-logo.webp",
      "halloween-logo.webp",
      "independence-day-logo.webp",
      "christmas-logo.webp",
    ];
    if (!knownLogos.includes(match[2].toLowerCase())) return logoFile;
    return `${match[1]}images/logos/${match[2]}${match[3] || ""}`;
  },
};

// Make globally accessible
window.ThemeManager = ThemeManager;

const bootThemeManager = () => {
  if (window.__tbThemeManagerBooted) return;
  window.__tbThemeManagerBooted = true;

  // Fix legacy saved theme paths before initialization.
  const savedTheme =
    localStorage.getItem(THEME_STORAGE_KEYS.globalCss) ||
    localStorage.getItem(THEME_STORAGE_KEYS.legacyCss);
  if (savedTheme && !savedTheme.includes("styles/")) {
    const fixedTheme = ThemeManager.fixLegacyThemePath(savedTheme);
    if (fixedTheme !== savedTheme) {
      themeDebugLog("?? Fixed legacy theme path:", savedTheme, "?", fixedTheme);
      localStorage.setItem(THEME_STORAGE_KEYS.legacyCss, fixedTheme);
      localStorage.setItem(THEME_STORAGE_KEYS.globalCss, fixedTheme);
    }
  }

  ThemeManager.init();
};

// Auto-initialize with legacy path fix
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootThemeManager, { once: true });
} else {
  bootThemeManager();
}

themeDebugLog("? Theme Manager FIXED VERSION loaded!");

