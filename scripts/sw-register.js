(() => {
  if (window.__tokeSwRegisterInitialized) return;
  window.__tokeSwRegisterInitialized = true;

  if (!("serviceWorker" in navigator)) return;

  const isSecureContext =
    window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!isSecureContext) return;

  const SW_UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
  const SW_LAST_UPDATE_KEY = "toke_bakes_sw_last_update_detected_at";

  let controllerChangeNotified = false;
  let registrationRef = null;
  let updateTimer = null;
  let visibilityHandlerBound = false;
  let onlineHandlerBound = false;

  let storedUpdateTs = 0;
  try {
    storedUpdateTs = Number(localStorage.getItem(SW_LAST_UPDATE_KEY) || "0") || 0;
  } catch {}

  const swStatus = {
    registered: false,
    controlling: Boolean(navigator.serviceWorker.controller),
    lastUpdateDetectedAt: storedUpdateTs,
    lastControllerChangeAt: 0,
  };
  window.__tbSwStatus = swStatus;

  const emitSwStatus = () => {
    try {
      window.dispatchEvent(
        new CustomEvent("tb:sw-status", { detail: { ...swStatus } })
      );
    } catch {}
  };

  const updateSwStatus = (patch = {}) => {
    Object.assign(swStatus, patch);
    window.__tbSwStatus = swStatus;
    emitSwStatus();
  };

  const promptWorkerActivation = (worker) => {
    if (!worker) return;
    try {
      worker.postMessage({ type: "SKIP_WAITING" });
    } catch {}
  };

  // Update toast (v58): one per page, with a Refresh button that does the
  // work instead of only asking for a reload. Shown when a new worker takes
  // control (this page still runs the old code) or when one is installed but
  // still waiting. Refresh: hand control to the waiting worker (SKIP_WAITING),
  // wait for controllerchange (at most WAIT_FOR_CONTROL_MS), then reload. No
  // automatic reload: that would drop a half-filled form or the cart popup.
  const WAIT_FOR_CONTROL_MS = 10000;
  const WAITING_NOTICE_DELAY_MS = 4000;
  let updateToastShown = false;
  let reloading = false;

  const reloadOnce = () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  };

  const applyUpdateAndReload = () => {
    const waiting = registrationRef && registrationRef.waiting;
    if (!waiting) {
      reloadOnce();
      return;
    }
    navigator.serviceWorker.addEventListener("controllerchange", reloadOnce, {
      once: true,
    });
    promptWorkerActivation(waiting);
    setTimeout(reloadOnce, WAIT_FOR_CONTROL_MS);
  };

  const showUpdateToast = () => {
    if (updateToastShown) return;
    updateToastShown = true;
    const message = "A new version of the site is ready.";
    try {
      if (typeof window.showNotification === "function") {
        window.showNotification(message, "info", {
          actionLabel: "Refresh",
          onAction: applyUpdateAndReload,
        });
      } else {
        console.info(message);
      }
    } catch {}
  };

  const handleControllerChange = () => {
    const now = Date.now();
    const wasControlling = Boolean(swStatus.controlling);
    updateSwStatus({
      controlling: true,
      lastControllerChangeAt: now,
    });

    // First install (no previous controller) is not an update: no toast.
    if (wasControlling && !controllerChangeNotified) {
      controllerChangeNotified = true;
      showUpdateToast();
    }
  };

  // A worker that is installed but still waiting after a few seconds (the old
  // one is busy): offer the update rather than stay silent.
  const noticeIfStillWaiting = (worker) => {
    setTimeout(() => {
      if (
        registrationRef &&
        registrationRef.waiting === worker &&
        navigator.serviceWorker.controller
      ) {
        showUpdateToast();
      }
    }, WAITING_NOTICE_DELAY_MS);
  };

  navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);

  const checkForSwUpdates = () => {
    if (!registrationRef) return;
    if (document.hidden) return;
    registrationRef.update().catch(() => {});
  };

  const scheduleUpdateChecks = () => {
    if (updateTimer) clearInterval(updateTimer);
    updateTimer = setInterval(checkForSwUpdates, SW_UPDATE_CHECK_INTERVAL_MS);

    if (!onlineHandlerBound) {
      onlineHandlerBound = true;
      window.addEventListener("online", checkForSwUpdates);
    }

    if (!visibilityHandlerBound) {
      visibilityHandlerBound = true;
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) checkForSwUpdates();
      });
    }
  };

  const bindRegistrationState = (registration) => {
    if (!registration) return;
    registrationRef = registration;
    updateSwStatus({
      registered: true,
      controlling: Boolean(navigator.serviceWorker.controller),
    });

    if (registration.waiting) {
      promptWorkerActivation(registration.waiting);
      noticeIfStillWaiting(registration.waiting);
    }

    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;

      installing.addEventListener("statechange", () => {
        if (
          installing.state === "installed" &&
          navigator.serviceWorker.controller
        ) {
          const now = Date.now();
          try {
            localStorage.setItem(SW_LAST_UPDATE_KEY, String(now));
          } catch {}
          updateSwStatus({ lastUpdateDetectedAt: now });
          promptWorkerActivation(installing);
          noticeIfStillWaiting(installing);
        }
      });
    });
  };

  const registerWorker = async () => {
    try {
      const registration = await navigator.serviceWorker.register("service-worker.js");
      bindRegistrationState(registration);
      scheduleUpdateChecks();
      checkForSwUpdates();
    } catch (error) {
      console.warn("Service worker registration failed:", error);
    }
  };

  if (document.readyState === "complete") {
    registerWorker();
  } else {
    window.addEventListener("load", registerWorker, { once: true });
  }
})();
