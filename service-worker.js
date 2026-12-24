// Toke Bakes: service worker RETIRED (R-1, 2026-12-24).
//
// The site no longer uses a service worker, an app manifest or an install
// prompt. Browsers that installed an older version (up to v73) keep checking
// this URL for updates, so this file must STAY here, permanently, as the
// retirement stub. Never delete it and never add a real service worker back.
//
// What it does, once per browser that still has the old one:
//   install  -> take over at once (skipWaiting).
//   activate -> delete every "toke-bakes-*" cache, unregister itself, then
//               reload each page it controlled exactly once so that page
//               runs without a worker and fetches fresh files.
// Loop guard: the registration is gone before any page reloads, and the
// current pages no longer register a worker, so a reloaded page is never
// controlled again and is not reloaded a second time. Pages that were not
// controlled by this worker are never reloaded.
// No fetch handler: requests go straight to the network meanwhile.
//
// Fresh JS/CSS after deploys no longer depends on a worker: Vercel serves
// every file with "cache-control: public, max-age=0, must-revalidate" plus
// an ETag, so each load revalidates (304 when unchanged).

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((key) => key.startsWith("toke-bakes-"))
            .map((key) => caches.delete(key))
        );
      } catch {}

      // The pages this worker controls, listed before unregistering (the
      // list is what gets reloaded; uncontrolled pages are left alone).
      let clients = [];
      try {
        clients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: false,
        });
      } catch {}

      let unregistered = false;
      try {
        unregistered = await self.registration.unregister();
      } catch {}
      if (!unregistered) return;

      await Promise.all(
        clients.map((client) => {
          if (!client.url || typeof client.navigate !== "function") return null;
          // One reload per page: the registration is already gone.
          return client.navigate(client.url).catch(() => null);
        })
      );
    })()
  );
});
