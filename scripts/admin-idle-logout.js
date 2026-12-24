/* ================== admin-idle-logout.js ==================
   Admin auto sign-out (security round). admin-panel.html only, loaded
   (deferred) before admin.js, which wires it in through TBAdminIdle.

   - Signs out after ADMIN_IDLE_TIMEOUT_MS without activity (mouse, keys,
     touch, scroll, wheel) and after ADMIN_MAX_SESSION_MS however active.
   - Activity is stored in localStorage, so every admin tab shares it and a
     tab that was closed, or a laptop that slept, is checked on return.
   - ADMIN_IDLE_WARNING_MS before the end: "Still there?" with a button
     that keeps the session (for every tab).
   - Never mid-save: while admin.js reports work in progress (isBusy), the
     sign-out waits and happens as soon as the work has finished.
   - Signing out here, or with the Log out button, signs out every tab.

   localStorage keys (new in this round; nothing else renamed or removed):
     toke_bakes_admin_last_activity     ms timestamp of the last activity
     toke_bakes_admin_session_started   ms timestamp of the sign-in
     toke_bakes_admin_signed_out_at     {"at": ms, "reason": "..."} so
                                        other tabs follow a sign-out
   ========================================================== */
(function initTbAdminIdle(global) {
  if (!global || global.TBAdminIdle) return;

  // Change the inactivity limit here (the only place).
  const ADMIN_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
  const ADMIN_IDLE_WARNING_MS = 60 * 1000;
  const ADMIN_MAX_SESSION_MS = 12 * 60 * 60 * 1000;

  const TICK_MS = 1000;
  const ACTIVITY_WRITE_THROTTLE_MS = 5000;
  const KEY_ACTIVITY = "toke_bakes_admin_last_activity";
  const KEY_STARTED = "toke_bakes_admin_session_started";
  const KEY_SIGNED_OUT = "toke_bakes_admin_signed_out_at";
  const ACTIVITY_EVENTS = [
    "pointerdown",
    "pointermove",
    "mousemove",
    "keydown",
    "touchstart",
    "scroll",
    "wheel",
  ];

  const hooks = {
    // true while a save / upload / delete is running (admin.js)
    isBusy: () => false,
    // signs out (revoke token, clear session, show login); returns a promise
    signOut: async () => {},
  };

  const state = {
    running: false,
    timer: null,
    lastWrite: 0,
    signingOut: false,
    warning: null, // { root, countdown, button }
    // Newest times this tab has seen, so it still times out if another
    // tab clears the keys.
    seenActivity: 0,
    seenStarted: 0,
    listenersBound: false,
  };

  const minutesLabel = () => {
    const minutes = Math.round(ADMIN_IDLE_TIMEOUT_MS / 60000);
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  };

  const MESSAGES = {
    idle: () => `You were signed out after ${minutesLabel()} of inactivity.`,
    max: () =>
      `You were signed out after ${Math.round(ADMIN_MAX_SESSION_MS / 3600000)} hours. Please sign in again.`,
    manual: () => "",
  };

  const readNumber = (key) => {
    try {
      const value = Number(localStorage.getItem(key));
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch {
      return 0;
    }
  };

  const writeNumber = (key, value) => {
    try {
      localStorage.setItem(key, String(Math.floor(value)));
    } catch {}
  };

  const remove = (key) => {
    try {
      localStorage.removeItem(key);
    } catch {}
  };

  // Which limit has passed, if any: "max", "idle" or null.
  function expiredReason(now = Date.now()) {
    const started = readNumber(KEY_STARTED) || state.seenStarted;
    const lastActivity = Math.max(readNumber(KEY_ACTIVITY), state.seenActivity);
    if (started && now - started >= ADMIN_MAX_SESSION_MS) return "max";
    if (lastActivity && now - lastActivity >= ADMIN_IDLE_TIMEOUT_MS) return "idle";
    return null;
  }

  function recordActivity(force = false) {
    if (!state.running || state.signingOut) return;
    // While the warning shows, only its button keeps the session: a mouse
    // brushing past should not silently cancel it.
    if (state.warning && !force) return;
    const now = Date.now();
    if (!force && now - state.lastWrite < ACTIVITY_WRITE_THROTTLE_MS) return;
    state.lastWrite = now;
    state.seenActivity = now;
    writeNumber(KEY_ACTIVITY, now);
  }

  const onActivity = () => recordActivity(false);

  // ---- warning dialog ----
  function showWarning() {
    if (state.warning) return;
    const root = document.createElement("div");
    root.className = "tb-idle-warning";
    root.setAttribute("role", "alertdialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "tb-idle-warning-title");
    root.setAttribute("aria-describedby", "tb-idle-warning-text");

    const panel = document.createElement("div");
    panel.className = "tb-idle-warning__panel";

    const title = document.createElement("h2");
    title.id = "tb-idle-warning-title";
    title.className = "tb-idle-warning__title";
    title.textContent = "Still there?";

    const text = document.createElement("p");
    text.id = "tb-idle-warning-text";
    text.className = "tb-idle-warning__text";
    const countdown = document.createElement("strong");
    text.append("For your security you will be signed out in ", countdown, ".");

    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-primary tb-idle-warning__button";
    button.textContent = "Stay signed in";
    button.addEventListener("click", () => {
      recordActivity(true);
      hideWarning();
    });

    panel.append(title, text, button);
    root.appendChild(panel);
    document.body.appendChild(root);
    state.warning = { root, countdown, button };
    try {
      button.focus({ preventScroll: true });
    } catch {}
  }

  function hideWarning() {
    if (!state.warning) return;
    state.warning.root.remove();
    state.warning = null;
  }

  function updateCountdown(msLeft) {
    if (!state.warning) return;
    const seconds = Math.max(0, Math.ceil(msLeft / 1000));
    state.warning.countdown.textContent = `${seconds} second${seconds === 1 ? "" : "s"}`;
  }

  // ---- sign-out ----
  async function signOut(reason, { broadcast = true } = {}) {
    if (state.signingOut) return;
    state.signingOut = true;
    stopTimer();
    hideWarning();
    if (broadcast) {
      try {
        localStorage.setItem(
          KEY_SIGNED_OUT,
          JSON.stringify({ at: Date.now(), reason }),
        );
      } catch {}
    }
    remove(KEY_ACTIVITY);
    remove(KEY_STARTED);
    state.running = false;
    state.seenActivity = 0;
    state.seenStarted = 0;
    const message = (MESSAGES[reason] || MESSAGES.manual)();
    try {
      await hooks.signOut(reason, message);
    } catch (error) {
      try {
        console.error("Admin sign-out failed:", error);
      } catch {}
    } finally {
      state.signingOut = false;
    }
  }

  // ---- ticking ----
  function tick() {
    if (!state.running || state.signingOut) return;
    const now = Date.now();
    state.seenActivity = Math.max(state.seenActivity, readNumber(KEY_ACTIVITY));
    state.seenStarted = readNumber(KEY_STARTED) || state.seenStarted;
    const reason = expiredReason(now);
    if (reason) {
      // Finish the save first; the warning stays, saying so.
      if (hooks.isBusy()) {
        showWarning();
        if (state.warning) {
          state.warning.countdown.textContent = "a moment (finishing your save)";
        }
        return;
      }
      signOut(reason);
      return;
    }
    const lastActivity = state.seenActivity || now;
    const idleLeft = ADMIN_IDLE_TIMEOUT_MS - (now - lastActivity);
    if (idleLeft <= ADMIN_IDLE_WARNING_MS) {
      showWarning();
      updateCountdown(idleLeft);
    } else {
      hideWarning();
    }
  }

  function startTimer() {
    stopTimer();
    state.timer = setInterval(tick, TICK_MS);
  }

  function stopTimer() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
  }

  function bindListeners() {
    if (state.listenersBound) return;
    state.listenersBound = true;
    ACTIVITY_EVENTS.forEach((type) => {
      document.addEventListener(type, onActivity, { passive: true, capture: true });
    });
    // Coming back to the tab or the laptop waking up: check at once.
    global.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") tick();
    });
    global.addEventListener("pageshow", tick);
    global.addEventListener("storage", (event) => {
      if (!state.running) return;
      if (event.key === KEY_SIGNED_OUT && event.newValue) {
        let reason = "manual";
        try {
          reason = JSON.parse(event.newValue).reason || "manual";
        } catch {}
        signOut(reason, { broadcast: false });
        return;
      }
      if (event.key === KEY_ACTIVITY) {
        // Another tab was used (or its "Stay signed in" was pressed).
        tick();
      }
    });
  }

  global.TBAdminIdle = {
    ADMIN_IDLE_TIMEOUT_MS,
    ADMIN_IDLE_WARNING_MS,
    ADMIN_MAX_SESSION_MS,
    configure(nextHooks = {}) {
      Object.assign(hooks, nextHooks);
    },
    // After a sign-in (fresh) or a restored session.
    start({ fresh = false } = {}) {
      const now = Date.now();
      if (fresh || !readNumber(KEY_STARTED)) writeNumber(KEY_STARTED, now);
      if (fresh || !readNumber(KEY_ACTIVITY)) writeNumber(KEY_ACTIVITY, now);
      state.lastWrite = now;
      state.seenStarted = readNumber(KEY_STARTED) || now;
      state.seenActivity = readNumber(KEY_ACTIVITY) || now;
      state.running = true;
      bindListeners();
      startTimer();
      tick();
    },
    // Manual Log out (admin.js): stop, and tell other tabs to follow.
    stop({ broadcast = true } = {}) {
      stopTimer();
      hideWarning();
      if (state.running && broadcast) {
        try {
          localStorage.setItem(
            KEY_SIGNED_OUT,
            JSON.stringify({ at: Date.now(), reason: "manual" }),
          );
        } catch {}
      }
      state.running = false;
      state.seenActivity = 0;
      state.seenStarted = 0;
      remove(KEY_ACTIVITY);
      remove(KEY_STARTED);
    },
    // On page load, before restoring a saved session: "idle", "max" or null.
    expiredReason,
    messageFor(reason) {
      return (MESSAGES[reason] || MESSAGES.manual)();
    },
    isRunning: () => state.running,
  };
})(window);
