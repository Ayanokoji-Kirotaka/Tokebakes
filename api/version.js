// Deployed version (B1): GET /api/version -> { "v": "<git commit sha>" }.
//
// update-sync.js asks on load, on focus / visible and with its poll. When the
// answer changes, the page is running scripts from an older deploy (a tab
// left open, e.g. WhatsApp's in-app browser): the next in-site navigation
// becomes a full page load, and the admin is offered a reload. Vercel sets
// VERCEL_GIT_COMMIT_SHA on every deploy, so there is nothing to bump by hand.
//
// Vercel Node function: no dependencies, no secrets, nothing from the request
// is read. no-store so neither the browser nor the CDN keeps an old answer.

module.exports = function handler(req, res) {
  const version =
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    "";
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    res.end(JSON.stringify({ error: "method not allowed" }));
    return;
  }
  res.statusCode = 200;
  res.end(req.method === "HEAD" ? "" : JSON.stringify({ v: String(version) }));
};
