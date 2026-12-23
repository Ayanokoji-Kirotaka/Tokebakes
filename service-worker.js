const SW_VERSION = "v72";
const CACHE_PREFIX = "toke-bakes";
const CACHE_NAMES = {
  precache: `${CACHE_PREFIX}-precache-${SW_VERSION}`,
  pages: `${CACHE_PREFIX}-pages-${SW_VERSION}`,
  assets: `${CACHE_PREFIX}-assets-${SW_VERSION}`,
  images: `${CACHE_PREFIX}-images-${SW_VERSION}`,
  api: `${CACHE_PREFIX}-api-${SW_VERSION}`,
  meta: `${CACHE_PREFIX}-meta-${SW_VERSION}`,
};

const OFFLINE_FALLBACK_URL = "index.html";
const PRODUCT_PAGE_FALLBACK_URL = "product.html";
const SUPABASE_HOST_FRAGMENT = "supabase.co";
const PRUNE_DEBOUNCE_MS = 15000;
// Network-first timeouts for the site's own code. CSS is render-blocking: past
// this the cached stylesheet (which renders at once) beats waiting longer on a
// slow connection. The timer covers the response headers only (a 304 has no
// body; a changed file keeps downloading after it), so 2s is only hit when
// the connection is really bad. JS is deferred and doesn't block rendering.
const CSS_NETWORK_TIMEOUT_MS = 2000;
const JS_NETWORK_TIMEOUT_MS = 8000;
const META_KEY_PREFIX = `${self.location.origin}/__sw_meta__/`;

const CACHE_LIMITS = {
  [CACHE_NAMES.pages]: { maxEntries: 25, maxAgeMs: 24 * 60 * 60 * 1000 },
  [CACHE_NAMES.assets]: { maxEntries: 120, maxAgeMs: 14 * 24 * 60 * 60 * 1000 },
  [CACHE_NAMES.images]: { maxEntries: 280, maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
  [CACHE_NAMES.api]: { maxEntries: 60, maxAgeMs: 5 * 60 * 1000 },
};

const PRECACHE_URLS = [
  "index.html",
  // menu.html and specials.html are redirect stubs for old links, kept here
  // on purpose (8b-2b): offline, the stub still forwards to index.html, which
  // is precached. Without them the offline fallback would serve index.html at
  // /specials.html, where loadDynamicContent finds no loader and the shop
  // stays empty.
  "menu.html",
  "specials.html",
  "product.html",
  "order.html",
  // admin-panel.html is not precached (v46): the admin can't work offline
  // (admin.js left the precache in 6b), so it only cost every visitor a
  // download. It is still a network-first navigation like any page.
  "privacy.html",
  "terms-of-use.html",
  "manifest.json",
  "manifest.json?v=3",
  "styles/style.css",
  "styles/product-card.css",
  "styles/fonts/naira-sign-inter.woff2",
  "styles/theme-christmas.css",
  "styles/theme-halloween.css",
  "styles/theme-independenceday.css",
  "styles/theme-ramadan.css",
  "styles/theme-valentine.css",
  "scripts/config.js",
  "scripts/update-sync.js",
  "scripts/theme-manager.js",
  "scripts/carousel.js",
  "scripts/spa-manager.js",
  "scripts/script.js",
  "scripts/chat-widget.js",
  "scripts/sw-register.js",
  "images/logos/logo.webp",
  "images/icons/favicon.webp",
  // icon-192.png / icon-512.png are byte-identical copies of the -v3 files
  // that nothing links any more, and the browser fetches the 512px manifest
  // icon itself when installing; precaching them cost every visitor 574 KB
  // per SW version (C-1). The files stay on the server.
  "images/icons/icon-192-v3.png",
];

const inFlightFetches = new Map();
const lastPruneAt = new Map();

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAMES.precache);
      await cache.addAll(PRECACHE_URLS);
      await self.skipWaiting();
    })().catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const validCaches = new Set(Object.values(CACHE_NAMES));
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (!validCaches.has(key) && key.startsWith(CACHE_PREFIX)) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );

      if (self.registration?.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {}
      }

      await self.clients.claim();
      // Keep activation fast; heavy cleanup runs asynchronously.
      clearThemeStyleCacheEntries().catch(() => {});
      pruneAllCaches().catch(() => {});
    })()
  );
});

self.addEventListener("message", (event) => {
  const message = event && event.data ? event.data : {};
  if (message.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (message.type === "PRUNE_CACHES") {
    event.waitUntil(pruneAllCaches());
    return;
  }

  if (message.type === "CLEAR_DYNAMIC_CACHES") {
    event.waitUntil(clearDynamicCaches());
    return;
  }

  if (message.type === "CLEAR_THEME_CACHE") {
    event.waitUntil(clearThemeStyleCacheEntries());
    return;
  }

  if (message.type === "GET_SW_STATUS") {
    const port = event.ports && event.ports[0];
    if (!port) return;
    event.waitUntil(
      (async () => {
        const cacheNames = await caches.keys();
        port.postMessage({
          ok: true,
          version: SW_VERSION,
          cachePrefix: CACHE_PREFIX,
          cacheNames,
        });
      })().catch(() => {
        try {
          port.postMessage({
            ok: false,
            version: SW_VERSION,
            cachePrefix: CACHE_PREFIX,
            cacheNames: [],
          });
        } catch {}
      })
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (!isHttpRequest(request)) return;

  event.respondWith(
    (async () => {
      try {
        return await routeRequest(request, event);
      } catch {
        try {
          return await fetch(request);
        } catch {
          return Response.error();
        }
      }
    })()
  );
});

function isHttpRequest(request) {
  return (
    request.url.startsWith("http://") || request.url.startsWith("https://")
  );
}

function isSupabaseRequest(url) {
  return (
    url.hostname.includes(SUPABASE_HOST_FRAGMENT) ||
    url.pathname.includes("/rest/v1/") ||
    url.pathname.includes("/auth/v1/") ||
    url.pathname.includes("/storage/v1/")
  );
}

function isNavigationRequest(request) {
  const accept = request.headers.get("accept") || "";
  return (
    request.mode === "navigate" ||
    request.destination === "document" ||
    accept.includes("text/html")
  );
}

function isCssRequest(request, url) {
  return request.destination === "style" || url.pathname.endsWith(".css");
}

function isScriptOrStyleRequest(request, url) {
  if (request.destination === "script" || request.destination === "style") {
    return true;
  }
  return url.pathname.endsWith(".js") || url.pathname.endsWith(".css");
}

// The admin page's own script/styles (not precached since 6b; the page
// itself not since v46). Served
// network-first, never stale-while-revalidate: admin-panel.html is a
// navigation (network-first), so SWR here paired a freshly deployed admin
// page with the previous admin.js on the first load after a deploy. New form
// fields then rendered but were never read or saved (Phase 8a defect).
function isAdminAssetPath(pathname = "") {
  if (typeof pathname !== "string") return false;
  return /\/(scripts\/admin(-auth-core)?\.js|styles\/admin\.css)$/i.test(
    pathname
  );
}

function isThemeStylePath(pathname = "") {
  if (typeof pathname !== "string") return false;
  return (
    pathname.endsWith("/styles/style.css") ||
    /\/styles\/theme-[a-z0-9-]+\.css$/i.test(pathname)
  );
}

function isThemeStylesheetRequest(request, url) {
  if (!url) return false;
  if (!isThemeStylePath(url.pathname)) return false;
  return request.destination === "style" || url.pathname.endsWith(".css");
}

function requestTargetsThemeStyle(requestUrl) {
  try {
    return isThemeStylePath(new URL(requestUrl).pathname);
  } catch {
    return false;
  }
}

function isFontRequest(request, url) {
  if (request.destination === "font") return true;
  return /\.(woff2?|ttf|otf)$/i.test(url.pathname);
}

function isImageRequest(request, url) {
  if (request.destination === "image") return true;
  return /\.(png|jpe?g|webp|gif|svg|avif|ico)$/i.test(url.pathname);
}

function isVersionedAssetRequest(url) {
  if (!url) return false;
  return url.searchParams.has("cv") || url.searchParams.has("v");
}

function isDataAssetRequest(url) {
  return url.pathname.endsWith(".json") || url.pathname.endsWith(".xml");
}

function isCacheableResponse(response, allowOpaque = false) {
  if (!response) return false;
  if (response.ok) return true;
  return allowOpaque && response.type === "opaque";
}

function canStoreRequest(request, cacheName = "") {
  try {
    const url = new URL(request.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (cacheName !== CACHE_NAMES.api && url.searchParams.has("_")) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

function stripCacheBustParam(requestUrl) {
  try {
    const url = new URL(requestUrl);
    let changed = false;
    if (url.searchParams.has("_")) {
      url.searchParams.delete("_");
      changed = true;
    }
    if (isThemeStylePath(url.pathname) && url.searchParams.has("v")) {
      url.searchParams.delete("v");
      changed = true;
    }
    return changed ? url.toString() : requestUrl;
  } catch {
    return requestUrl;
  }
}

function buildMetaKey(cacheName, requestUrl) {
  return `${META_KEY_PREFIX}${encodeURIComponent(
    cacheName
  )}/${encodeURIComponent(requestUrl)}`;
}

async function setCacheTimestamp(cacheName, requestUrl, timestamp = Date.now()) {
  const metaCache = await caches.open(CACHE_NAMES.meta);
  await metaCache.put(
    buildMetaKey(cacheName, requestUrl),
    new Response(String(timestamp), {
      headers: { "content-type": "text/plain; charset=utf-8" },
    })
  );
}

async function getCacheTimestamp(cacheName, requestUrl) {
  const metaCache = await caches.open(CACHE_NAMES.meta);
  const response = await metaCache.match(buildMetaKey(cacheName, requestUrl));
  if (!response) return 0;
  const value = Number(await response.text());
  return Number.isFinite(value) && value > 0 ? value : 0;
}

async function deleteCacheTimestamp(cacheName, requestUrl) {
  const metaCache = await caches.open(CACHE_NAMES.meta);
  await metaCache.delete(buildMetaKey(cacheName, requestUrl));
}

async function fetchWithTimeout(request, options = {}, timeoutMs = 10000) {
  if (!Number.isFinite(Number(timeoutMs)) || Number(timeoutMs) <= 0) {
    return fetch(request, options);
  }

  if (typeof AbortController === "undefined") {
    return fetch(request, options);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function dedupedFetch(request, options = {}, timeoutMs = 10000) {
  const cacheMode = options.cache || "default";
  const key = `${request.url}|${cacheMode}`;

  if (inFlightFetches.has(key)) {
    return inFlightFetches.get(key).then((response) => response.clone());
  }

  const networkPromise = fetchWithTimeout(request, options, timeoutMs).finally(
    () => {
      inFlightFetches.delete(key);
    }
  );
  inFlightFetches.set(key, networkPromise);

  return networkPromise.then((response) => response.clone());
}

async function failOpenFetch(request, fetchOptions = {}) {
  try {
    return await fetch(request, fetchOptions);
  } catch {
    return null;
  }
}

async function cachePut(cacheName, request, response) {
  if (!canStoreRequest(request, cacheName)) return;
  const cacheKey =
    cacheName === CACHE_NAMES.api || requestTargetsThemeStyle(request.url)
      ? stripCacheBustParam(request.url)
      : request.url;
  const cache = await caches.open(cacheName);
  await cache.put(cacheKey, response);
  await setCacheTimestamp(cacheName, cacheKey, Date.now());
}

async function getCachedResponse(cacheName, request, allowCacheBustFallback = false) {
  const cache = await caches.open(cacheName);
  const direct = await cache.match(request);
  if (direct) return direct;

  if (allowCacheBustFallback) {
    const fallbackKey = stripCacheBustParam(request.url);
    if (fallbackKey !== request.url) {
      const fallback = await cache.match(fallbackKey);
      if (fallback) return fallback;
    }
  }

  return null;
}

function buildSupabaseFallbackResponse(requestUrl) {
  try {
    const url = new URL(requestUrl);
    if (url.pathname.includes("/rest/v1/website_themes")) {
      return new Response("[]", {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-sw-fallback": "offline-empty-themes",
        },
      });
    }
  } catch {}

  return new Response(
    JSON.stringify({
      error: "offline",
      message: "Network unavailable and no cached response.",
    }),
    {
      status: 503,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-sw-fallback": "offline-unavailable",
      },
    }
  );
}

// Cache pruning is housekeeping, so it must never hold a fetch event open.
// skipWaiting() only activates a new worker once the old one has no pending
// events, and event.waitUntil() counts. Before v58 every cached response ran
// a full pruneCache() under waitUntil: one image load meant one walk over up
// to 280 entries. A page's images then kept the old worker busy for over a
// minute, the update stayed "waiting" across reloads, and the cache writes
// queued behind it served the previous build. Now: at most one prune per
// cache every PRUNE_DEBOUNCE_MS, never two at once, and not under waitUntil
// (if the worker stops mid-prune, the next one finishes the job).
const pruneInFlight = new Set();
function maybeSchedulePrune(cacheName) {
  if (!CACHE_LIMITS[cacheName] || pruneInFlight.has(cacheName)) return;
  const now = Date.now();
  const last = lastPruneAt.get(cacheName) || 0;
  if (now - last < PRUNE_DEBOUNCE_MS) return;
  lastPruneAt.set(cacheName, now);
  pruneInFlight.add(cacheName);
  pruneCache(cacheName)
    .catch(() => {})
    .finally(() => pruneInFlight.delete(cacheName));
}

async function pruneCache(cacheName) {
  const limits = CACHE_LIMITS[cacheName];
  if (!limits) return;

  const cache = await caches.open(cacheName);
  const metaCache = await caches.open(CACHE_NAMES.meta);
  const requests = await cache.keys();
  const now = Date.now();
  const entries = [];

  for (const request of requests) {
    // One meta cache handle for the whole walk (getCacheTimestamp opens it
    // per call).
    const metaResponse = await metaCache.match(
      buildMetaKey(cacheName, request.url)
    );
    const metaValue = metaResponse ? Number(await metaResponse.text()) : 0;
    const timestamp =
      Number.isFinite(metaValue) && metaValue > 0 ? metaValue : 0;
    if (limits.maxAgeMs && timestamp && now - timestamp > limits.maxAgeMs) {
      await cache.delete(request);
      await deleteCacheTimestamp(cacheName, request.url);
      continue;
    }
    entries.push({ request, timestamp: timestamp || 0 });
  }

  if (!limits.maxEntries || entries.length <= limits.maxEntries) return;

  entries.sort((a, b) => a.timestamp - b.timestamp);
  const removeCount = entries.length - limits.maxEntries;

  for (let i = 0; i < removeCount; i++) {
    const entry = entries[i];
    await cache.delete(entry.request);
    await deleteCacheTimestamp(cacheName, entry.request.url);
  }
}

async function pruneAllCaches() {
  await Promise.all([
    pruneCache(CACHE_NAMES.pages),
    pruneCache(CACHE_NAMES.assets),
    pruneCache(CACHE_NAMES.images),
    pruneCache(CACHE_NAMES.api),
  ]);
}

async function clearDynamicCaches() {
  await clearThemeStyleCacheEntries();
  await Promise.all([
    caches.delete(CACHE_NAMES.pages),
    caches.delete(CACHE_NAMES.assets),
    caches.delete(CACHE_NAMES.images),
    caches.delete(CACHE_NAMES.api),
    caches.delete(CACHE_NAMES.meta),
  ]);
}

async function clearThemeStyleCacheEntries() {
  const targetCaches = [CACHE_NAMES.assets, CACHE_NAMES.precache];
  await Promise.all(
    targetCaches.map(async (cacheName) => {
      const cache = await caches.open(cacheName);
      const requests = await cache.keys();
      await Promise.all(
        requests.map(async (request) => {
          try {
            const url = new URL(request.url);
            if (!isThemeStylePath(url.pathname)) return;
            await cache.delete(request);
            await deleteCacheTimestamp(cacheName, request.url);
          } catch {}
        })
      );
    })
  );
}

async function networkFirst(request, options = {}, event) {
  const {
    cacheName,
    timeoutMs = 10000,
    fetchOptions = {},
    fallbackUrl = null,
    allowOpaque = false,
    allowCacheBustFallback = false,
    errorResponseFactory = null,
    cacheWrites = true,
    preloadResponse = false,
    precacheFallback = false,
  } = options;

  try {
    if (preloadResponse && event?.preloadResponse) {
      const preloaded = await event.preloadResponse;
      if (preloaded) {
        if (cacheWrites && isCacheableResponse(preloaded, allowOpaque)) {
          const writeTask = cachePut(cacheName, request, preloaded.clone())
            .then(() => maybeSchedulePrune(cacheName))
            .catch(() => {});
          if (event) {
            event.waitUntil(writeTask);
          }
        }
        return preloaded;
      }
    }
  } catch {}

  try {
    const networkResponse = await dedupedFetch(request, fetchOptions, timeoutMs);

    if (cacheWrites && isCacheableResponse(networkResponse, allowOpaque)) {
      const writeTask = cachePut(cacheName, request, networkResponse.clone())
        .then(() => maybeSchedulePrune(cacheName))
        .catch(() => {});
      if (event) {
        event.waitUntil(writeTask);
      }
    }

    return networkResponse;
  } catch {
    const cached = await getCachedResponse(
      cacheName,
      request,
      allowCacheBustFallback
    );
    if (cached) return cached;

    if (precacheFallback) {
      const precache = await caches.open(CACHE_NAMES.precache);
      const precached = await precache.match(request, { ignoreSearch: false });
      if (precached) return precached;
    }

    if (fallbackUrl) {
      const fallback = await caches.match(fallbackUrl);
      if (fallback) return fallback;
    }

    if (typeof errorResponseFactory === "function") {
      return errorResponseFactory(request);
    }

    const fallbackNetwork = await failOpenFetch(request, fetchOptions);
    if (fallbackNetwork) return fallbackNetwork;
    return Response.error();
  }
}

async function staleWhileRevalidate(request, options = {}, event) {
  const {
    cacheName,
    timeoutMs = 12000,
    fetchOptions = {},
    allowOpaque = true,
  } = options;

  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const revalidateTask = dedupedFetch(request, fetchOptions, timeoutMs)
    .then(async (networkResponse) => {
      if (isCacheableResponse(networkResponse, allowOpaque)) {
        await cachePut(cacheName, request, networkResponse.clone());
        maybeSchedulePrune(cacheName);
      }
      return networkResponse;
    })
    .catch(() => null);

  if (cached) {
    if (event) {
      event.waitUntil(revalidateTask);
    }
    return cached;
  }

  const fresh = await revalidateTask;
  if (fresh) return fresh;

  const fallbackAnyCache = await caches.match(request);
  if (fallbackAnyCache) return fallbackAnyCache;

  const fallbackNetwork = await failOpenFetch(request, fetchOptions);
  if (fallbackNetwork) return fallbackNetwork;

  return Response.error();
}

async function cacheFirst(request, options = {}, event) {
  const {
    cacheName,
    timeoutMs = 12000,
    fetchOptions = {},
    allowOpaque = true,
  } = options;

  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const limits = CACHE_LIMITS[cacheName];

  if (cached) {
    const timestamp = await getCacheTimestamp(cacheName, request.url);
    const expired =
      limits && limits.maxAgeMs && timestamp
        ? Date.now() - timestamp > limits.maxAgeMs
        : false;

    if (!expired) {
      return cached;
    }

    const refreshTask = dedupedFetch(request, fetchOptions, timeoutMs)
      .then(async (networkResponse) => {
        if (isCacheableResponse(networkResponse, allowOpaque)) {
          await cachePut(cacheName, request, networkResponse.clone());
          maybeSchedulePrune(cacheName);
        }
      })
      .catch(() => {});

    if (event) {
      event.waitUntil(refreshTask);
    }
    return cached;
  }

  try {
    const networkResponse = await dedupedFetch(request, fetchOptions, timeoutMs);
    if (isCacheableResponse(networkResponse, allowOpaque)) {
      const writeTask = cachePut(cacheName, request, networkResponse.clone())
        .then(() => maybeSchedulePrune(cacheName))
        .catch(() => {});
      if (event) {
        event.waitUntil(writeTask);
      }
    }
    return networkResponse;
  } catch {
    const fallbackAnyCache = await caches.match(request);
    if (fallbackAnyCache) return fallbackAnyCache;

    const fallbackNetwork = await failOpenFetch(request, fetchOptions);
    if (fallbackNetwork) return fallbackNetwork;

    return Response.error();
  }
}

async function routeRequest(request, event) {
  const url = new URL(request.url);

  if (isSupabaseRequest(url)) {
    return networkFirst(
      request,
      {
        cacheName: CACHE_NAMES.api,
        timeoutMs: 28000,
        fetchOptions: { cache: "no-store" },
        allowOpaque: false,
        allowCacheBustFallback: true,
        errorResponseFactory: (failedRequest) =>
          buildSupabaseFallbackResponse(failedRequest.url),
      },
      event
    );
  }

  if (isNavigationRequest(request)) {
    // product.html?id=... offline: serve the precached product page shell (it
    // reads the id itself and shows cached data or a retry), not the home page.
    const isProductPage = /\/product\.html$/i.test(url.pathname);
    return networkFirst(
      request,
      {
        cacheName: CACHE_NAMES.pages,
        timeoutMs: 16000,
        fetchOptions: { cache: "no-store" },
        fallbackUrl: isProductPage
          ? PRODUCT_PAGE_FALLBACK_URL
          : OFFLINE_FALLBACK_URL,
        allowOpaque: false,
        preloadResponse: true,
      },
      event
    );
  }

  if (isThemeStylesheetRequest(request, url)) {
    return networkFirst(
      request,
      {
        cacheName: CACHE_NAMES.assets,
        // Was 16s: render-blocking, same reasoning as CSS_NETWORK_TIMEOUT_MS.
        timeoutMs: CSS_NETWORK_TIMEOUT_MS,
        // no-cache, not no-store (v58): still revalidated with the server on
        // every load, but as a conditional request (ETag/Last-Modified, both
        // sent by Vercel), so an unchanged stylesheet is a 304 instead of a
        // full download (style.css ~22 KB gzipped) on every page view. The
        // theme files' ?v=<theme timestamp> is stable between theme changes,
        // so they revalidate the same way.
        fetchOptions: { cache: "no-cache" },
        allowOpaque: false,
        allowCacheBustFallback: true,
        precacheFallback: true,
      },
      event
    );
  }

  if (isAdminAssetPath(url.pathname)) {
    // Online: always the deployed copy. Offline: the last cached one.
    return networkFirst(
      request,
      {
        cacheName: CACHE_NAMES.assets,
        timeoutMs: 16000,
        fetchOptions: { cache: "no-cache" },
        allowOpaque: false,
      },
      event
    );
  }

  if (isScriptOrStyleRequest(request, url) && url.origin === self.location.origin) {
    // The site's own JS/CSS: network-first (v58), like pages, theme CSS and
    // the admin assets. Stale-while-revalidate served every first load after
    // a deploy the previous build beside the fresh (network-first) HTML, and
    // the fresh copy only arrived if the background write landed before the
    // next load. Online, this is a revalidation per file (304 when nothing
    // changed; the host sends max-age=0, must-revalidate). Offline or past
    // the timeout: the cached copy, then the precache.
    return networkFirst(
      request,
      {
        cacheName: CACHE_NAMES.assets,
        timeoutMs: isCssRequest(request, url)
          ? CSS_NETWORK_TIMEOUT_MS
          : JS_NETWORK_TIMEOUT_MS,
        fetchOptions: { cache: "no-cache" },
        allowOpaque: false,
        precacheFallback: true,
      },
      event
    );
  }

  if (isScriptOrStyleRequest(request, url)) {
    // Cross-origin scripts/styles (versioned CDN URLs) keep SWR.
    return staleWhileRevalidate(
      request,
      {
        cacheName: CACHE_NAMES.assets,
        timeoutMs: 20000,
        fetchOptions: { cache: "no-cache" },
        allowOpaque: true,
      },
      event
    );
  }

  if (isFontRequest(request, url) || isDataAssetRequest(url)) {
    return staleWhileRevalidate(
      request,
      {
        cacheName: CACHE_NAMES.assets,
        timeoutMs: 22000,
        fetchOptions: { cache: "no-cache" },
        allowOpaque: true,
      },
      event
    );
  }

  if (isImageRequest(request, url)) {
    // Keep same-origin images cache-first for instant rendering across navigation.
    // Caches are cleared via CLEAR_DYNAMIC_CACHES when admin content/version changes.
    const sameOriginImage = url.origin === self.location.origin;
    // Brand art (images/brand/) is replaced by overwriting the files, with no
    // code change or SW_VERSION bump: revalidate it so a swap reaches visitors
    // on their next load instead of after the 30-day cache-first window.
    if (sameOriginImage && url.pathname.includes("/images/brand/")) {
      return staleWhileRevalidate(
        request,
        {
          cacheName: CACHE_NAMES.images,
          timeoutMs: 20000,
          fetchOptions: { cache: "no-cache" },
          allowOpaque: false,
        },
        event
      );
    }
    if (sameOriginImage || isVersionedAssetRequest(url)) {
      return cacheFirst(
        request,
        {
          cacheName: CACHE_NAMES.images,
          timeoutMs: 22000,
          fetchOptions: { cache: "force-cache" },
          allowOpaque: true,
        },
        event
      );
    }

    // Cross-origin images keep stale-while-revalidate behavior.
    return staleWhileRevalidate(
      request,
      {
        cacheName: CACHE_NAMES.images,
        timeoutMs: 20000,
        fetchOptions: { cache: "no-cache" },
        allowOpaque: true,
      },
      event
    );
  }

  return networkFirst(
    request,
    {
      cacheName: CACHE_NAMES.assets,
      timeoutMs: 20000,
      fetchOptions: { cache: "no-cache" },
      allowOpaque: true,
    },
    event
  );
}
