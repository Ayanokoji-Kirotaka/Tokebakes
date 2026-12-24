/* admin-boot.js: admin-panel.html head, blocking, at the old inline
   script's place (security round: moved out for the CSP). Unchanged. */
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

  const savedThemeRaw =
    lsGet("toke_bakes_global_theme_css") ||
    lsGet("toke_bakes_css_theme") ||
    "styles/style.css";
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
  const themeVersion =
    lsGet("toke_bakes_global_theme_updated_at") ||
    lsGet("toke_bakes_theme_last_update") ||
    "";

  if (savedThemeRaw !== savedTheme) {
    lsSet("toke_bakes_css_theme", savedTheme);
    lsSet("toke_bakes_global_theme_css", savedTheme);
  }

  document.documentElement.setAttribute("data-overlay-ready", "0");
  document.documentElement.classList.add("admin-pre-init");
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
      "html.theme-loading body.admin-root > :not(#sync-status-indicator){visibility:hidden!important;}";
    document.head.appendChild(preloadStyle);
  }
  document.documentElement.classList.add("theme-loading");

  const DEFAULT_THEME_CSS = "styles/style.css";
  const baseStylesheet = document.getElementById("base-stylesheet");
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.id = "theme-stylesheet";
  link.dataset.loaded = "false";
  let baseStylesReady = !baseStylesheet;
  let themeReady = false;
  let overlayRevealed = false;
  let themeReadyDispatched = false;
  let triedDefaultFallback = false;

  const dispatchThemeReady = () => {
    if (themeReadyDispatched) return;
    themeReadyDispatched = true;
    window.dispatchEvent(new CustomEvent("theme:ready"));
  };

  const revealAdminUi = () => {
    if (overlayRevealed || !themeReady || !baseStylesReady) return;
    overlayRevealed = true;
    document.documentElement.classList.remove("theme-loading");
    document.documentElement.style.removeProperty("background-color");
    document.documentElement.setAttribute("data-overlay-ready", "1");
    requestAnimationFrame(() => {
      document.documentElement.classList.remove("admin-pre-init");
      document.documentElement.classList.remove("preload-no-transitions");
    });
    dispatchThemeReady();
  };

  const finalizeThemeReady = () => {
    if (themeReady) return;
    themeReady = true;
    link.dataset.loaded = "true";
    revealAdminUi();
  };

  const applyThemeHref = (
    cssFile,
    useStoredVersion = true,
    cacheBust = false,
  ) => {
    const normalized = fixLegacyThemePath(cssFile || DEFAULT_THEME_CSS);
    // Default theme: the base link's exact URL (no ?v), so the sheet is
    // reused, not fetched and parsed twice (C-1).
    const suffix =
      useStoredVersion && themeVersion && normalized !== DEFAULT_THEME_CSS
        ? `?v=${themeVersion}`
        : cacheBust
          ? `?v=${Date.now()}`
          : "";
    link.href = `${normalized}${suffix}`;
  };

  link.addEventListener("load", () => finalizeThemeReady(), {
    once: true,
  });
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
    { once: true },
  );
  if (baseStylesheet) {
    const markBaseStylesReady = () => {
      baseStylesReady = true;
      revealAdminUi();
    };
    if (baseStylesheet.sheet) {
      baseStylesReady = true;
    } else {
      baseStylesheet.addEventListener("load", markBaseStylesReady, {
        once: true,
      });
      baseStylesheet.addEventListener("error", markBaseStylesReady, {
        once: true,
      });
    }
  }
  applyThemeHref(savedTheme, true, false);
  document.head.appendChild(link);
  setTimeout(() => {
    baseStylesReady = true;
    finalizeThemeReady();
    revealAdminUi();
  }, 3200);
  setTimeout(() => {
    if (overlayRevealed) return;
    baseStylesReady = true;
    themeReady = true;
    link.dataset.loaded = "true";
    revealAdminUi();
  }, 5200);
})();

// Theme preview images: show their built-in placeholder (data-fallback-src)
// if the file fails to load. Was an inline onerror="" on each <img>, which
// the CSP blocks. Capture phase on document: image errors don't bubble, and
// this runs in the <head>, so it is listening before any <img> exists.
document.addEventListener(
  "error",
  (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    const fallback = img.getAttribute("data-fallback-src");
    if (!fallback || img.dataset.fallbackApplied === "true") return;
    img.dataset.fallbackApplied = "true";
    img.src = fallback;
  },
  true,
);
