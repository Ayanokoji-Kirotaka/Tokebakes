/* Fixed SPA Manager with proper reinitialization of all components */

const SPA_DEBUG = false;
const spaDebugLog = (...args) => {
  if (SPA_DEBUG) console.log(...args);
};
const spaDebugWarn = (...args) => {
  if (SPA_DEBUG) console.warn(...args);
};

class SPAManager {
  constructor() {
    this.currentPage = this.normalizeUrl(
      `${window.location.pathname}${window.location.search || ""}`
    ).key;
    this.isTransitioning = false;
    this.pageTransitionMs = 260;
    this.progressEl = null;
    this.pageCache = new Map();
    this.pageCacheMaxAgeMs = 2 * 60 * 1000;
    this.scriptLoadPromises = new Map();
    this.prefetchInFlight = new Map();
    this.init();
  }

  init() {
    spaDebugLog("Initializing Enhanced SPA Manager...");

    // Setup link interception
    this.setupLinkInterception();
    this.preloadNavLinks();

    // Handle browser back/forward
    window.addEventListener("popstate", () => {
      if (this.isTransitioning) return;
      const target = `${window.location.pathname}${window.location.search || ""}`;
      if (this.handleSameRoute(target)) return;
      // Back/Forward to another page: land where that page was left
      // (history.state.tbScroll, saved by navigateTo when leaving it).
      const saved = Number(window.history.state?.tbScroll);
      this.loadPage(target, Number.isFinite(saved) ? saved : null);
    });
  }

  // Back/Forward between two history entries of the SAME page (for example
  // the storefront's ?q= / ?category= states) must not re-swap the page and
  // scroll to the top. The page's own code claims the change by calling
  // preventDefault() on the cancelable "spa:sameroute" event.
  handleSameRoute(target) {
    const next = this.normalizeUrl(target);
    const current = this.normalizeUrl(this.currentPage);
    if (next.path !== current.path) return false;
    const event = new CustomEvent("spa:sameroute", {
      cancelable: true,
      detail: { path: next.key },
    });
    const claimed = !window.dispatchEvent(event);
    if (claimed) this.currentPage = next.key;
    return claimed;
  }

  // Call after history.pushState/replaceState done outside SPAManager, so the
  // "already on this page" check in navigateTo compares against the real URL.
  syncCurrentUrl() {
    this.currentPage = this.normalizeUrl(
      `${window.location.pathname}${window.location.search || ""}`
    ).key;
  }

  setupLinkInterception() {
    const maybePrefetch = (e) => {
      const targetEl =
        e.target instanceof Element ? e.target : e.target?.parentElement;
      const link = targetEl ? targetEl.closest("a[href]") : null;
      if (!link) return;
      if (!this.shouldHandleLink(link)) return;
      const href = link.getAttribute("href");
      this.prefetchPage(href);
    };

    document.addEventListener("mouseover", maybePrefetch, { passive: true });
    document.addEventListener("focusin", maybePrefetch, { passive: true });
    document.addEventListener("touchstart", maybePrefetch, { passive: true });

    document.addEventListener("click", (e) => {
      if (this.isTransitioning) return;

      const targetEl =
        e.target instanceof Element ? e.target : e.target?.parentElement;
      const link = targetEl ? targetEl.closest("a[href]") : null;
      if (!link) return;

      if (!this.shouldHandleLink(link)) return;
      const href = link.getAttribute("href");

      e.preventDefault();
      this.navigateTo(href);
    });
  }

  startTransition() {
    document.body.classList.add("spa-navigating");
    this.showProgress();
  }

  endTransition() {
    this.hideProgress();
    document.body.classList.remove("spa-navigating");
  }

  showProgress() {
    if (!this.progressEl) {
      this.progressEl = document.querySelector(".spa-progress");
      if (!this.progressEl) {
        this.progressEl = document.createElement("div");
        this.progressEl.className = "spa-progress";
        document.body.appendChild(this.progressEl);
      }
    }
    this.progressEl.classList.add("active");
  }

  hideProgress() {
    if (this.progressEl) {
      this.progressEl.classList.remove("active");
    }
  }

  loadScriptOnce(src) {
    if (this.scriptLoadPromises.has(src)) {
      return this.scriptLoadPromises.get(src);
    }

    const promise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        // If it already exists in DOM, treat as loaded to avoid hanging on
        // scripts whose load event already fired before this call.
        existing.dataset.loaded = "true";
        resolve();
        return;
      }

      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.addEventListener(
        "load",
        () => {
          script.dataset.loaded = "true";
          resolve();
        },
        { once: true }
      );
      script.addEventListener(
        "error",
        () => reject(new Error(`Failed to load ${src}`)),
        { once: true }
      );
      document.body.appendChild(script);
    });

    this.scriptLoadPromises.set(src, promise);
    return promise;
  }

  normalizeUrl(url) {
    try {
      const resolved = new URL(url, window.location.href);
      // Retired pages (now thin redirects) map straight to their new home,
      // keeping the query, so SPA clicks never fetch the redirect stub.
      const fileName = resolved.pathname.split("/").pop().toLowerCase();
      const legacyTarget = SPAManager.LEGACY_ROUTES[fileName];
      if (legacyTarget) {
        // A target may carry its own query (specials.html ->
        // index.html?view=specials). Its params are added unless the link
        // already sets them.
        const [targetFile, targetQuery = ""] = legacyTarget.split("?");
        resolved.pathname = resolved.pathname.replace(/[^/]*$/, targetFile);
        new URLSearchParams(targetQuery).forEach((value, name) => {
          if (!resolved.searchParams.has(name)) {
            resolved.searchParams.set(name, value);
          }
        });
      }
      const key = `${resolved.pathname}${resolved.search || ""}`;
      return {
        key,
        path: resolved.pathname,
        fetchUrl: key,
        pushUrl: key,
      };
    } catch {
      return { key: url, path: url, fetchUrl: url, pushUrl: url };
    }
  }

  parseHtmlToContent(html) {
    const parser = new DOMParser();
    const newDoc = parser.parseFromString(html, "text/html");
    return {
      pageHeader: SPAManager.readPageHeader(newDoc),
      header: newDoc.getElementById("site-header")?.innerHTML,
      main: newDoc.getElementById("main-content")?.innerHTML,
      footer: newDoc.getElementById("site-footer")?.innerHTML,
      title: newDoc.querySelector("title")?.textContent,
    };
  }

  primeCmsLoadingState() {
    try {
      [
        "menu-container",
        "specials-container",
      ].forEach(
        (id) => {
          const el = document.getElementById(id);
          if (!el) return;
          if (el.querySelector(".loading-message")) {
            el.setAttribute("data-loading", "true");
          }
        }
      );
    } catch {}
  }

  shouldHandleLink(link) {
    const href = link.getAttribute("href");
    if (!href) return false;

    // Skip external links
    try {
      const resolved = new URL(href, window.location.href);
      if (resolved.origin !== window.location.origin) return false;
    } catch {}

    if (
      href.startsWith("#") ||
      href.includes("admin") ||
      href.startsWith("mailto:") ||
      href.startsWith("tel:") ||
      link.target === "_blank" ||
      link.hasAttribute("download") ||
      // A page whose own scripts must run (track.html from My orders):
      // load it for real.
      link.dataset.spa === "off"
    ) {
      return false;
    }
    return true;
  }

  preloadNavLinks() {
    if (!this.shouldPrefetch()) return;

    const run = () => {
      const links = document.querySelectorAll(".navbar a[href]");
      links.forEach((link) => {
        const href = link.getAttribute("href");
        if (!href) return;
        this.prefetchPage(href);
      });
    };

    if ("requestIdleCallback" in window) {
      requestIdleCallback(run, { timeout: 1200 });
    } else {
      setTimeout(run, 400);
    }
  }

  shouldPrefetch() {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return true;
    if (conn.saveData) return false;
    const effectiveType = String(conn.effectiveType || "").toLowerCase();
    if (effectiveType === "slow-2g" || effectiveType === "2g") return false;
    return true;
  }

  getCachedPage(key) {
    const cached = this.pageCache.get(key);
    if (!cached) return null;
    if (Date.now() - Number(cached.ts || 0) > this.pageCacheMaxAgeMs) {
      this.pageCache.delete(key);
      return null;
    }
    return cached.content || null;
  }

  setCachedPage(key, content) {
    if (!key || !content) return;
    this.pageCache.set(key, { content, ts: Date.now() });
    if (this.pageCache.size > 6) {
      const firstKey = this.pageCache.keys().next().value;
      this.pageCache.delete(firstKey);
    }
  }

  async prefetchPage(url) {
    if (!this.shouldPrefetch()) return;

    const normalized = this.normalizeUrl(url);
    if (this.getCachedPage(normalized.key)) return;
    if (this.prefetchInFlight.has(normalized.key)) {
      return this.prefetchInFlight.get(normalized.key);
    }

    const prefetchPromise = (async () => {
      try {
        const response = await fetch(normalized.fetchUrl, {
          cache: "no-cache",
          credentials: "same-origin",
        });
        if (!response.ok) return;
        const html = await response.text();
        const content = this.parseHtmlToContent(html);
        if (!content.main) return;

        this.setCachedPage(normalized.key, content);
      } catch {
        // Ignore prefetch errors silently
      } finally {
        this.prefetchInFlight.delete(normalized.key);
      }
    })();

    this.prefetchInFlight.set(normalized.key, prefetchPromise);

    try {
      await prefetchPromise;
    } catch {
      // Intentional no-op for prefetch
    }
  }

  async navigateTo(url, options = {}) {
    const normalized = this.normalizeUrl(url);
    const { updateHistory = true, restoreScroll = null } = options || {};
    if (this.isTransitioning || normalized.key === this.currentPage) return;

    // A newer deploy is live and this tab still runs the old scripts
    // (update-sync.js deploy watch): load the page for real instead of
    // swapping it in. Only here, on a navigation the visitor asked for.
    if (window.TokeUpdateSync && window.TokeUpdateSync.deployChanged) {
      if (updateHistory) SPAManager.rememberPageScroll();
      window.location.href = normalized.pushUrl || normalized.fetchUrl || url;
      return;
    }

    // Keep this page's scroll position in its history entry, so Back can
    // return to it (home layout round).
    if (updateHistory) SPAManager.rememberPageScroll();

    this.isTransitioning = true;
    this.startTransition();

    const mainEl = document.getElementById("main-content");
    if (!mainEl) {
      this.isTransitioning = false;
      this.endTransition();
      window.location.href = normalized.pushUrl || normalized.fetchUrl || url;
      return;
    }

    mainEl.classList.add("spa-fade-out");
    const fadePromise = new Promise((resolve) =>
      setTimeout(resolve, this.pageTransitionMs)
    );
    spaDebugLog(`SPA navigating to: ${normalized.pushUrl}`);

    try {
      const contentPromise = (async () => {
        let newContent = this.getCachedPage(normalized.key);

        if (!newContent) {
          const staleFallback = this.pageCache.get(normalized.key)?.content || null;
          try {
            const response = await fetch(normalized.fetchUrl, {
              cache: "no-cache",
              credentials: "same-origin",
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const html = await response.text();
            newContent = this.parseHtmlToContent(html);
            this.setCachedPage(normalized.key, newContent);
          } catch (error) {
            if (staleFallback && staleFallback.main) {
              newContent = staleFallback;
            } else {
              throw error;
            }
          }
        }

        if (!newContent.main) throw new Error("No main content found");
        return newContent;
      })();

      const [newContent] = await Promise.all([contentPromise, fadePromise]);

      // Update page
      await this.updatePage(newContent, true, normalized.key);

      // Update URL
      if (updateHistory) {
        window.history.pushState({}, "", normalized.pushUrl);
      }
      this.currentPage = normalized.key;

      if (newContent.title) {
        document.title = newContent.title;
      }

      window.dispatchEvent(
        new CustomEvent("spa:navigated", { detail: { path: normalized.key } })
      );

      // REINITIALIZE EVERYTHING - CRITICAL FIX
      this.reinitializePage();

      if (restoreScroll !== null && restoreScroll > 0) {
        SPAManager.restorePageScroll(restoreScroll, { waitForContent: true });
      }

      // Keep cache warm (stale-while-revalidate)
      this.prefetchPage(normalized.fetchUrl);

      spaDebugLog(`SPA navigation complete: ${normalized.pushUrl}`);
    } catch (error) {
      console.error("SPA navigation failed:", error);
      // Fallback to full page load
      window.location.href = normalized.pushUrl || normalized.fetchUrl || url;
      return;
    } finally {
      this.isTransitioning = false;
      this.endTransition();
    }
  }

  async updatePage(content, skipFadeOut = false, url = null) {
    const mainEl = document.getElementById("main-content");
    if (!mainEl) return;

    if (!skipFadeOut) {
      // 1. Fade out
      mainEl.classList.add("spa-fade-out");

      // Wait for fade out
      await new Promise((resolve) => setTimeout(resolve, this.pageTransitionMs));
    }

    // 2. Update content
    const headerEl = document.getElementById("site-header");
    const footerEl = document.getElementById("site-footer");

    // Header state (Visual A-2a): set in the same synchronous step as the
    // swap, so the next frame already draws the new page's header (home ->
    // product never shows a hero header over cream). body.spa-navigating
    // keeps header transitions off meanwhile (style.css).
    if (content.pageHeader) {
      document.documentElement.setAttribute(
        "data-page-header",
        content.pageHeader
      );
    }

    if (content.header && headerEl) {
      headerEl.innerHTML = content.header;
    }

    if (content.main && mainEl) {
      mainEl.innerHTML = content.main;
    }

    if (content.footer && footerEl) {
      footerEl.innerHTML = content.footer;
    }

    // Same step as the swap: let the page set state that depends on the
    // URL (script.js sets index.html's shop view and header state here, so
    // a category page never draws the hero header first).
    window.dispatchEvent(
      new CustomEvent("spa:swapped", {
        detail: { url: url || `${window.location.pathname}${window.location.search || ""}` },
      })
    );

    // Prime CMS containers immediately to avoid a brief unmasked flash
    this.primeCmsLoadingState();

    // Land the new page at the top, in this same step as the swap, so the
    // first frame of the new page is its top. The public pages scroll inside
    // <body> (html, body { height: 100% }), so window.scrollTo alone did
    // nothing and SPA navigations kept the old scroll position; reset every
    // candidate scroller. Instant, not smooth: a smooth scroll would run
    // through the new page from the old offset.
    SPAManager.resetPageScroll();
    // A page that lands at the top never shows the slim home bar (Visual
    // A-2b); script.js re-measures the new hero on spa:navigated.
    document.documentElement.removeAttribute("data-header-slim");

    // 3. Fade in
    mainEl.classList.remove("spa-fade-out");
    mainEl.classList.add("spa-fade-in");

    // Remove fade-in class after animation
    setTimeout(() => {
      mainEl.classList.remove("spa-fade-in");
    }, this.pageTransitionMs + 60);
  }

  reinitializePage() {
    spaDebugLog("Reinitializing page components after SPA navigation...");

    const run = async () => {
      try {
        // Reset initialization flags to allow re-initialization on new pages
        window.menuInteractionsInitialized = false;
        window.orderFunctionalityInitialized = false;

        // 1. Reinitialize carousel if on homepage
        await this.reinitCarousel();

        // 3. Reinitialize cart functionality
        if (typeof refreshCartCount === "function") {
          refreshCartCount();
        }

        // 4. Reinitialize CMS content for the new page
        if (typeof loadDynamicContent === "function") {
          Promise.resolve(loadDynamicContent()).catch((e) =>
            spaDebugWarn("Dynamic content reload failed:", e)
          );
        }

        // 5. Reinitialize menu interactions
        if (typeof initMenuInteractions === "function") {
          initMenuInteractions();
        }

        // 6. Reinitialize order functionality
        if (typeof initOrderFunctionality === "function") {
          initOrderFunctionality();
        }

        // 7. (Was: theme toggle re-init. Dark mode removed, 2026-12-16.)

        // 8. Re-run navigation highlighting
        this.reinitNavHighlight();

        // 9. Reinitialize cart page if on order page
        if (
          window.location.pathname.includes("order") &&
          typeof renderCartOnOrderPage === "function"
        ) {
          Promise.resolve(renderCartOnOrderPage(true)).catch((e) =>
            spaDebugWarn("Cart render failed:", e)
          );
        }

        window.dispatchEvent(new CustomEvent("spa:reinitialized"));
        spaDebugLog("All components reinitialized successfully");
      } catch (error) {
        spaDebugWarn("Some components failed to reinitialize:", error);
      }
    };

    requestAnimationFrame(() => {
      Promise.resolve(run()).catch((error) =>
        spaDebugWarn("Reinitialization task failed:", error)
      );
    });
  }

  // NEW: Reinitialize carousel
  reinitCarousel() {
    const run = async () => {
      const carouselContainer = document.querySelector(".hero-carousel");
      if (!carouselContainer) {
        if (window.heroCarousel && typeof window.heroCarousel.destroy === "function") {
          window.heroCarousel.destroy();
        }
        window.heroCarousel = null;
        spaDebugLog("No carousel on this page");
        return;
      }

      spaDebugLog("Reinitializing carousel...");

      if (
        typeof window.initializeCarousel !== "function" &&
        typeof window.HeroCarousel !== "function"
      ) {
        await this.loadScriptOnce("scripts/carousel.js");
      }

      if (window.heroCarousel && typeof window.heroCarousel.destroy === "function") {
        window.heroCarousel.destroy();
      } else if (window.heroCarousel && typeof window.heroCarousel.stopAutoPlay === "function") {
        window.heroCarousel.stopAutoPlay();
        window.heroCarousel = null;
      }

      if (typeof window.initializeCarousel === "function") {
        window.initializeCarousel();
      } else if (typeof window.HeroCarousel === "function") {
        window.heroCarousel = new window.HeroCarousel();
      }
    };

    return Promise.resolve(run()).catch((error) => {
      spaDebugWarn("Carousel reinitialization failed:", error);
    });
  }

  reinitNavHighlight() {
    const navLinks = document.querySelectorAll("nav a");
    const currentPath = window.location.pathname;
    const currentPage = currentPath.split("/").pop() || "index";

    navLinks.forEach((link) => {
      const href = link.getAttribute("href");
      if (!href) return;
      // Header category / Deals links are marked by TBHeaderNav.
      if (link.hasAttribute("data-nav-key")) {
        link.classList.remove("active");
        return;
      }

      const linkPage = href.split("/").pop() || "index";

      link.classList.remove("active");

      // Check for home page
      if (
        (linkPage === "index" ||
          linkPage === "" ||
          linkPage === "index.html") &&
        (currentPage === "index" ||
          currentPage === "" ||
          currentPage === "index.html")
      ) {
        link.classList.add("active");
      }
      // Check for other pages
      else if (
        linkPage.replace(".html", "") === currentPage.replace(".html", "")
      ) {
        link.classList.add("active");
      }
    });
  }

  // Load a specific page (for popstate)
  async loadPage(path, restoreScroll = null) {
    if (this.isTransitioning) return;
    this.navigateTo(path, { updateHistory: false, restoreScroll });
  }
}

// Retired page file name -> page that replaced it. The retired file stays a
// thin redirect for old shared links (see menu.html).
SPAManager.LEGACY_ROUTES = Object.freeze({
  "menu.html": "index.html",
  "specials.html": "index.html?view=specials",
});

// Scroll the page to the top, instantly. The window scrolls (polish round;
// <body> used to be the scroller, and is still reset in case it ever is).
// html and body carry scroll-behavior: smooth (style.css), so it is turned
// off inline for the assignment, then put back.
SPAManager.resetPageScroll = () => {
  const targets = [document.documentElement, document.body].filter(Boolean);
  const saved = targets.map((el) => el.style.scrollBehavior);
  targets.forEach((el) => {
    el.style.scrollBehavior = "auto";
  });
  try {
    window.scrollTo(0, 0);
  } catch {}
  targets.forEach((el) => {
    el.scrollTop = 0;
    el.scrollLeft = 0;
  });
  targets.forEach((el, i) => {
    el.style.scrollBehavior = saved[i];
  });
};

// Current page scroll offset (the window's; <body>'s read too, see above).
SPAManager.getPageScroll = () =>
  Math.max(
    document.body ? document.body.scrollTop : 0,
    document.documentElement ? document.documentElement.scrollTop : 0,
    window.scrollY || 0
  );

// Save the scroll offset into the current history entry (history.state
// .tbScroll), keeping whatever else the entry holds.
SPAManager.rememberPageScroll = () => {
  try {
    const state =
      window.history.state && typeof window.history.state === "object"
        ? window.history.state
        : {};
    window.history.replaceState(
      { ...state, tbScroll: SPAManager.getPageScroll() },
      ""
    );
  } catch {}
};

// Scroll the page to y instantly. With waitForContent the page is still
// filling in (a swapped page loading its products), so it keeps trying for
// up to 5s until the page is tall enough (a slow phone can take over 2s), and gives up as soon as the
// shopper scrolls, taps or types.
SPAManager.restorePageScroll = (y, { waitForContent = false } = {}) => {
  const target = Math.max(0, Number(y) || 0);
  const targets = [document.documentElement, document.body].filter(Boolean);
  const apply = () => {
    const saved = targets.map((el) => el.style.scrollBehavior);
    targets.forEach((el) => {
      el.style.scrollBehavior = "auto";
    });
    targets.forEach((el) => {
      el.scrollTop = target;
    });
    targets.forEach((el, i) => {
      el.style.scrollBehavior = saved[i];
    });
    return Math.abs(SPAManager.getPageScroll() - target) <= 2;
  };
  if (apply() || !waitForContent) return;
  const deadline = Date.now() + 5000;
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
  };
  const events = ["wheel", "touchstart", "keydown", "mousedown"];
  events.forEach((name) =>
    window.addEventListener(name, cancel, { once: true, passive: true })
  );
  const tick = () => {
    if (cancelled) return;
    if (apply() || Date.now() > deadline) {
      events.forEach((name) => window.removeEventListener(name, cancel));
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

// Header state of a fetched page (Visual A-2a). Each page states it on its
// own <html> tag (data-page-header="hero" on index.html, "band" on the
// rest), which is how a cold load has it before first paint. A page with no
// marker (stale HTML from an old cache) falls back to whether its main
// holds the hero.
SPAManager.readPageHeader = (doc) => {
  const value = doc?.documentElement?.getAttribute("data-page-header");
  if (value === "hero" || value === "band") return value;
  return doc?.querySelector("#main-content .hero") ? "hero" : "band";
};

const initSpaManager = () => {
  if (window.__tbSpaManagerBooted) return;
  window.__tbSpaManagerBooted = true;
  window.spaManager = new SPAManager();
};

// Initialize SPA Manager
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSpaManager, { once: true });
} else {
  initSpaManager();
}


