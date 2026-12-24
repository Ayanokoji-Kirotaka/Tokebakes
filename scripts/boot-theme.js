/* boot-theme.js: runs before first paint, as a blocking <script src> in the
   <head> of every public page (security round: these were inline scripts;
   moved out so the Content-Security-Policy can be script-src 'self').

   Place it where it is now: after the base `styles/style.css` link and
   before `styles/product-card.css`, because it appends #theme-stylesheet
   to the <head> and that link's place in the cascade matters.

   index.html loads it with data-page="home" (the shop view, the loader
   palette, the home gate, warming the cached first hero slide and the 4 s
   failsafe). Every other page gets the plain theme loader. The code below
   is the old inline code, unchanged apart from being wrapped in branches.
   No globals: everything is inside IIFEs. */
(function bootTheme() {
  var me = document.currentScript;
  var isHomeDocument = !!(me && me.getAttribute("data-page") === "home");

  if (isHomeDocument) {
    // Home layout round: which view of the shop this URL is, before first
    // paint. "list" (a category, the deals, all products or a search) has
    // no hero, so the header is the solid band; "home" keeps the hero.
    // Same rule as shopViewForUrl() in script.js; keep them in step.
    (function initShopView() {
      try {
        var p = new URLSearchParams(window.location.search);
        var view = String(p.get("view") || "").trim().toLowerCase();
        var list =
          String(p.get("q") || "").trim() !== "" ||
          String(p.get("category") || "").trim() !== "" ||
          view === "specials" ||
          view === "all";
        var root = document.documentElement;
        root.setAttribute("data-shop-view", list ? "list" : "home");
        if (list) root.setAttribute("data-page-header", "band");
        // A category page: the static "All products" heading stays
        // invisible until presetCatalogueHeading (boot-heading.js, after the
        // heading) has put the name or a placeholder bar in.
        if (!view && String(p.get("category") || "").trim() !== "") {
          root.setAttribute("data-heading-pending", "");
        }
      } catch (e) {}
    })();

    (function initLoaderThemePreload() {
      const normalizeAssetPath = (value) => {
        if (value === null || value === undefined) return "";
        return String(value)
          .trim()
          .replace(/\s+\.(?=[a-z0-9]+($|\?))/gi, ".");
      };
      const fixLegacyThemePath = (value) => {
        const cssFile = normalizeAssetPath(value) || "styles/style.css";
        const legacyMap = {
          "style.css": "styles/style.css",
          "theme-christmas.css": "styles/theme-christmas.css",
          "theme-valentine.css": "styles/theme-valentine.css",
          "theme-ramadan.css": "styles/theme-ramadan.css",
          "theme-halloween.css": "styles/theme-halloween.css",
          "theme-independenceday.css": "styles/theme-independenceday.css",
          "theme-independence-day.css": "styles/theme-independenceday.css",
        };
        return legacyMap[cssFile] || cssFile;
      };
      const lsGet = (key) => {
        try {
          return localStorage.getItem(key);
        } catch {
          return null;
        }
      };
      const savedThemeRaw =
        lsGet("toke_bakes_global_theme_css") ||
        lsGet("toke_bakes_css_theme") ||
        "styles/style.css";
      const savedTheme = fixLegacyThemePath(savedThemeRaw);

      // First-paint colours per theme. background = that theme's exact
      // --background (the inline html colour is removed once the theme CSS
      // is in; style.css's html rule owns it from then on).
      const PALETTES = {
        "styles/style.css": { background: "#f7ede3", primary: "#e67a00" },
        "styles/theme-christmas.css": { background: "#fdfdfd", primary: "#c62828" },
        "styles/theme-valentine.css": { background: "#fff5f7", primary: "#ff2d55" },
        "styles/theme-ramadan.css": { background: "#f8fafc", primary: "#0b6b3a" },
        "styles/theme-halloween.css": { background: "#fff4ec", primary: "#ff7a00" },
        "styles/theme-independenceday.css": { background: "#ffffff", primary: "#1e4db7" },
      };

      const palette =
        PALETTES[savedTheme] || PALETTES["styles/style.css"] || null;
      const colors = palette;
      if (!colors) return;

      const css = document.documentElement.style;
      css.setProperty("--tb-loader-bg", colors.background);
      try {
        document.documentElement.style.backgroundColor = colors.background;
      } catch {}
    })();

    (function () {
      const normalizeAssetPath = (value) => {
        if (value === null || value === undefined) return "";
        return String(value)
          .trim()
          .replace(/\s+\.(?=[a-z0-9]+($|\?))/gi, ".");
      };
      const fixLegacyThemePath = (value) => {
        const cssFile = normalizeAssetPath(value) || "styles/style.css";
        const legacyMap = {
          "style.css": "styles/style.css",
          "theme-christmas.css": "styles/theme-christmas.css",
          "theme-valentine.css": "styles/theme-valentine.css",
          "theme-ramadan.css": "styles/theme-ramadan.css",
          "theme-halloween.css": "styles/theme-halloween.css",
          "theme-independenceday.css": "styles/theme-independenceday.css",
          "theme-independence-day.css": "styles/theme-independenceday.css",
        };
        return legacyMap[cssFile] || cssFile;
      };

      const lsGet = (key) => {
        try {
          return localStorage.getItem(key);
        } catch {
          return null;
        }
      };
      const lsSet = (key, value) => {
        try {
          localStorage.setItem(key, value);
        } catch {}
      };

      const savedThemeRaw = lsGet("toke_bakes_global_theme_css") || lsGet("toke_bakes_css_theme") || "styles/style.css";
      const savedTheme = fixLegacyThemePath(savedThemeRaw);
      const themeVersion = lsGet("toke_bakes_global_theme_updated_at") || lsGet("toke_bakes_theme_last_update") || "";

      if (savedThemeRaw !== savedTheme) {
        lsSet("toke_bakes_css_theme", savedTheme);
        lsSet("toke_bakes_global_theme_css", savedTheme);
      }

      const page = window.location.pathname.split("/").pop() || "";
      const isHomePage = page === "" || page === "index.html" || page === "index";
      if (!isHomePage) {
        document.documentElement.setAttribute("data-loader-seen", "1");
        document.documentElement.setAttribute("data-app-ready", "1");
      } else {
        document.documentElement.classList.add("home-shell-gated");
        document.documentElement.setAttribute("data-app-ready", "0");
      }
      document.documentElement.setAttribute("data-overlay-ready", "0");
      document.documentElement.classList.add("preload-no-transitions");
      try {
        document.documentElement.style.colorScheme = "light";
        const preloadBg = (
          document.documentElement.style.getPropertyValue("--tb-loader-bg") || ""
        ).trim();
        document.documentElement.style.backgroundColor =
          preloadBg || "#f7ede3";
      } catch {}
      let preloadStyle = document.getElementById("theme-preload-style");
      if (!preloadStyle) {
        preloadStyle = document.createElement("style");
        preloadStyle.id = "theme-preload-style";
        preloadStyle.textContent =
          "html.theme-loading:not([data-loader-seen=1]) body > :not(#sync-status-indicator){visibility:hidden!important;}html.home-shell-gated:not(.app-ready) body > :not(#sync-status-indicator){visibility:hidden!important;}";
        document.head.appendChild(preloadStyle);
      }
      document.documentElement.classList.add("theme-loading");
      const DEFAULT_THEME_CSS = "styles/style.css";
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.id = "theme-stylesheet";
      link.dataset.loaded = "false";
      let themeReady = false;
      let triedDefaultFallback = false;

      const finalizeThemeReady = () => {
        if (themeReady) return;
        themeReady = true;
        link.dataset.loaded = "true";
        document.documentElement.classList.remove("theme-loading");
        document.documentElement.style.removeProperty("background-color");
        document.documentElement.setAttribute("data-overlay-ready", "1");
        // The theme is the only gate: once it is ready the page shows, and
        // each section fills in behind its own skeleton (Phase 6).
        document.documentElement.setAttribute("data-loader-seen", "1");
        document.documentElement.setAttribute("data-app-ready", "1");
        document.documentElement.classList.add("app-ready");
        requestAnimationFrame(() => {
          document.documentElement.classList.remove("preload-no-transitions");
        });
        window.dispatchEvent(new CustomEvent("theme:ready"));
      };

      const applyThemeHref = (cssFile, useStoredVersion = true, cacheBust = false) => {
        const normalized = fixLegacyThemePath(cssFile || DEFAULT_THEME_CSS);
        // Default theme: the base link's exact URL (no ?v), so the sheet is
        // reused, not fetched and parsed twice (C-1).
        const suffix = useStoredVersion && themeVersion && normalized !== DEFAULT_THEME_CSS
          ? `?v=${themeVersion}`
          : cacheBust
            ? `?v=${Date.now()}`
            : "";
        link.href = `${normalized}${suffix}`;
      };

      link.addEventListener(
        "load",
        () => finalizeThemeReady(),
        { once: true }
      );
      link.addEventListener(
        "error",
        () => {
          if (!triedDefaultFallback) {
            triedDefaultFallback = true;
            applyThemeHref(DEFAULT_THEME_CSS, false, true);
            return;
          }
          finalizeThemeReady();
        },
        { once: true }
      );
      applyThemeHref(savedTheme, true, false);
      document.head.appendChild(link);
      setTimeout(() => {
        finalizeThemeReady();
      }, 3200);
    })();

    // The first hero slide the shopper saw last time (hero_carousel_data),
    // fetched early. The static first slide in index.html is named by
    // <html data-static-hero="images/hero/<name>">: when the cached slide
    // is that art, it is already in the page and nothing is fetched.
    (function warmHeroImageFromCache() {
      try {
        const raw = localStorage.getItem("hero_carousel_data");
        if (!raw) return;

        const parsed = JSON.parse(raw);
        const slides = Array.isArray(parsed?.data) ? parsed.data : [];
        const first = slides.find((slide) => slide && slide.image);
        if (!first || !first.image) return;

        let imageUrl = String(first.image).trim();
        if (!imageUrl) return;
        // Shipped art has a phone crop; carousel.js serves it at <=600px.
        if (
          /(^|\/)images\/hero\/[a-z0-9-]+-desktop\.webp(\?|#|$)/i.test(imageUrl) &&
          window.matchMedia &&
          window.matchMedia("(max-width: 600px)").matches
        ) {
          imageUrl = imageUrl.replace(/-desktop\.webp/i, "-mobile.webp");
        }
        // Already in the page: the static first slide in .carousel-track.
        const staticHero = String(
          document.documentElement.getAttribute("data-static-hero") || "",
        ).trim();
        if (
          staticHero &&
          (imageUrl === `${staticHero}-desktop.webp` ||
            imageUrl === `${staticHero}-mobile.webp`)
        ) {
          return;
        }

        const img = new Image();
        img.decoding = "async";
        img.fetchPriority = "high";
        img.src = imageUrl;
        if (typeof img.decode === "function") {
          img.decode().catch(() => {});
        }
      } catch {}
    })();

    // Failsafe: never leave the home page hidden if the theme step stalls.
    setTimeout(function () {
      try {
        var root = document.documentElement;
        root.setAttribute("data-loader-seen", "1");
        root.setAttribute("data-app-ready", "1");
        root.classList.add("app-ready");
        root.classList.remove("theme-loading");
        root.style.removeProperty("background-color");
        root.setAttribute("data-overlay-ready", "1");
      } catch (e) {}
    }, 4000);
    return;
  }

  // ---- Every other public page (product, order, privacy, terms) ----
  (function () {
    const normalizeAssetPath = (value) => {
      if (value === null || value === undefined) return "";
      return String(value)
        .trim()
        .replace(/\s+\.(?=[a-z0-9]+($|\?))/gi, ".");
    };
    const fixLegacyThemePath = (value) => {
      const cssFile = normalizeAssetPath(value) || "styles/style.css";
      const legacyMap = {
        "style.css": "styles/style.css",
        "theme-christmas.css": "styles/theme-christmas.css",
        "theme-valentine.css": "styles/theme-valentine.css",
        "theme-ramadan.css": "styles/theme-ramadan.css",
        "theme-halloween.css": "styles/theme-halloween.css",
        "theme-independenceday.css": "styles/theme-independenceday.css",
        "theme-independence-day.css": "styles/theme-independenceday.css",
      };
      return legacyMap[cssFile] || cssFile;
    };

    const lsGet = (key) => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    };
    const lsSet = (key, value) => {
      try {
        localStorage.setItem(key, value);
      } catch {}
    };

    const savedThemeRaw = lsGet("toke_bakes_global_theme_css") || lsGet("toke_bakes_css_theme") || "styles/style.css";
    const savedTheme = fixLegacyThemePath(savedThemeRaw);
    // First-paint canvas colour: each theme's exact --background, so the
    // page (and the strip Android exposes when the address bar hides)
    // matches before the stylesheet arrives. Removed once the theme CSS
    // is in; style.css's html rule owns it from then on.
    const THEME_BACKGROUNDS = {
      "styles/style.css": "#f7ede3",
      "styles/theme-christmas.css": "#fdfdfd",
      "styles/theme-valentine.css": "#fff5f7",
      "styles/theme-ramadan.css": "#f8fafc",
      "styles/theme-halloween.css": "#fff4ec",
      "styles/theme-independenceday.css": "#ffffff",
    };
    const themeVersion = lsGet("toke_bakes_global_theme_updated_at") || lsGet("toke_bakes_theme_last_update") || "";

    if (savedThemeRaw !== savedTheme) {
      lsSet("toke_bakes_css_theme", savedTheme);
      lsSet("toke_bakes_global_theme_css", savedTheme);
    }

    const page = window.location.pathname.split("/").pop() || "";
    const isHomePage = page === "" || page === "index.html" || page === "index";
    if (!isHomePage) {
      document.documentElement.setAttribute("data-loader-seen", "1");
    }
    document.documentElement.setAttribute("data-overlay-ready", "0");
    document.documentElement.classList.add("preload-no-transitions");
    try {
      document.documentElement.style.colorScheme = "light";
      document.documentElement.style.backgroundColor =
        THEME_BACKGROUNDS[savedTheme] || THEME_BACKGROUNDS["styles/style.css"];
    } catch {}
    let preloadStyle = document.getElementById("theme-preload-style");
    if (!preloadStyle) {
      preloadStyle = document.createElement("style");
      preloadStyle.id = "theme-preload-style";
      preloadStyle.textContent =
        "html.theme-loading:not([data-loader-seen=1]) body > :not(#loader):not(#sync-status-indicator){visibility:hidden!important;}";
      document.head.appendChild(preloadStyle);
    }
    document.documentElement.classList.add("theme-loading");

    // theme:ready goes out once: on load, on error, or from the 4 s
    // timeout (terms-of-use.html sent it on all three before the move;
    // the other pages only on load; once-only covers both).
    let themeReadySent = false;
    const sendThemeReady = () => {
      if (themeReadySent) return;
      themeReadySent = true;
      window.dispatchEvent(new CustomEvent("theme:ready"));
    };

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.id = "theme-stylesheet";
    link.dataset.loaded = "false";
    link.addEventListener(
      "load",
      () => {
        link.dataset.loaded = "true";
        document.documentElement.classList.remove("theme-loading");
        document.documentElement.style.removeProperty("background-color");
        document.documentElement.setAttribute("data-overlay-ready", "1");
        requestAnimationFrame(() => {
          document.documentElement.classList.remove("preload-no-transitions");
        });
        sendThemeReady();
      },
      { once: true }
    );
    link.addEventListener(
      "error",
      () => {
        link.dataset.loaded = "true";
        document.documentElement.classList.remove("theme-loading");
        document.documentElement.style.removeProperty("background-color");
        document.documentElement.setAttribute("data-overlay-ready", "1");
        requestAnimationFrame(() => {
          document.documentElement.classList.remove("preload-no-transitions");
        });
        sendThemeReady();
      },
      { once: true }
    );
    // Default theme: the exact URL of the base link (no ?v), so the browser
    // reuses that sheet instead of fetching and parsing style.css twice (C-1).
    link.href = `${savedTheme}${themeVersion && savedTheme !== "styles/style.css" ? `?v=${themeVersion}` : ""}`;
    document.head.appendChild(link);
    setTimeout(() => {
      document.documentElement.classList.remove("theme-loading");
      document.documentElement.style.removeProperty("background-color");
      document.documentElement.setAttribute("data-overlay-ready", "1");
      document.documentElement.classList.remove("preload-no-transitions");
      sendThemeReady();
    }, 4000);
  })();
})();
