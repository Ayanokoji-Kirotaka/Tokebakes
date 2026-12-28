// Share endpoint for product links (REFACTOR_PLAN.md, D5).
//
// GET /api/p?id=<menu item uuid>      -> preview, then /product.html?id=<uuid>
// GET /api/p?special=<uuid>           -> old share link (before Phase 8b). The
//                                        special was copied into menu_items
//                                        with the same id, so it is treated
//                                        exactly like ?id=<uuid>.
//
// WhatsApp and other link previewers don't run JavaScript, so product.html
// alone always previews as a generic page. This returns small HTML with the
// item's og: tags and redirects people straight on to the real page.
//
// Vercel Node function: no dependencies, no vercel.json. It uses the PUBLIC
// publishable key (the same one scripts/config.js ships to every browser; a
// server function can't read that file, so this is the one other copy), so
// RLS applies exactly as on the site. The key is not a JWT: it goes in the
// apikey header only, never as Authorization: Bearer. Never put a secret key
// (sb_secret_... / service_role) here.

const crypto = require("crypto");

const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://pxegqpnugoygqccpvdqf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable_PYhuhWTd9GtJCRX1SgtEUA_2wUMpRNL";

const SITE_NAME = "Toke Bakes";
const DEFAULT_ORIGIN = "https://tokebakes-ten.vercel.app";
const DEFAULT_DESCRIPTION = "Cakes, cupcakes and pastries from Toke Bakes.";
const LOGO_PATH = "/images/logos/logo.webp";
const FETCH_TIMEOUT_MS = 4000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

// The page's one inline script (the redirect). target is built only from a
// validated UUID; JSON.stringify keeps it a plain string literal, and "<" is
// escaped so it cannot close the script.
function redirectScript(target) {
  return `location.replace(${JSON.stringify(target).replace(/</g, "\\u003c")});`;
}

// Content-Security-Policy for this response (security round). vercel.json
// leaves /api/ out because this page has a per-request inline script; the
// policy allows exactly that script by its sha256 and nothing else runs.
// The meta refresh sends people on even where the script is blocked.
function contentSecurityPolicy(target) {
  const hash = crypto
    .createHash("sha256")
    .update(redirectScript(target), "utf8")
    .digest("base64");
  return [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "img-src 'self' data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function firstHeader(value) {
  return String(Array.isArray(value) ? value[0] : value || "")
    .split(",")[0]
    .trim();
}

// Preview deploys must point at themselves, so use the request host when it
// looks like a plain host name; otherwise fall back to production.
function getOrigin(req) {
  const host = firstHeader(req.headers["x-forwarded-host"] || req.headers.host);
  if (!host || !HOST_PATTERN.test(host)) return DEFAULT_ORIGIN;
  const proto = firstHeader(req.headers["x-forwarded-proto"]).toLowerCase();
  return `${proto === "http" ? "http" : "https"}://${host}`;
}

function toAbsoluteImage(raw, origin) {
  const value = String(raw || "").trim();
  if (/^https:\/\//i.test(value)) return value;
  if (/^http:\/\//i.test(value)) return value;
  if (!value || /^(data|blob|javascript):/i.test(value)) {
    return `${origin}${LOGO_PATH}`;
  }
  return `${origin}/${value.replace(/^\.?\/+/, "")}`;
}

function truncate(text, max) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

async function fetchRow(table, id) {
  const url = `${SUPABASE_URL}/rest/v1/${table}?select=*&id=eq.${encodeURIComponent(
    id,
  )}&limit=1`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Supabase ${response.status}`);
    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  } finally {
    clearTimeout(timer);
  }
}

function renderPage({ title, description, image, pageUrl, target }) {
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const i = escapeHtml(image);
  const u = escapeHtml(pageUrl);
  const href = escapeHtml(target);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${t}</title>
<meta name="description" content="${d}" />
<meta name="robots" content="noindex,follow" />
<link rel="canonical" href="${u}" />
<meta property="og:locale" content="en_US" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:image" content="${i}" />
<meta property="og:url" content="${u}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${i}" />
<meta http-equiv="refresh" content="0;url=${href}" />
</head>
<body>
<p><a href="${href}">Continue to ${t}</a></p>
<script>${redirectScript(target)}</script>
</body>
</html>`;
}

module.exports = async function handler(req, res) {
  const query = new URL(req.url || "/", "http://localhost").searchParams;
  const rawId = query.get("id");
  const id = String((rawId !== null ? rawId : query.get("special")) || "").trim();

  if (!UUID_PATTERN.test(id)) {
    res.statusCode = 302;
    res.setHeader("Location", "/index.html");
    res.setHeader("Cache-Control", "no-store");
    res.end();
    return;
  }

  const origin = getOrigin(req);
  const target = `/product.html?id=${id}`;
  const page = {
    title: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    image: `${origin}${LOGO_PATH}`,
    pageUrl: `${origin}${target}`,
    target,
  };

  let cacheControl = "public, max-age=0, s-maxage=300, stale-while-revalidate=86400";
  try {
    const row = await fetchRow("menu_items", id);
    if (row) {
      const name = truncate(row.title || row.name, 120);
      if (name) page.title = `${name} | ${SITE_NAME}`;
      page.description =
        truncate(row.description || row.alt, 200) || DEFAULT_DESCRIPTION;
      page.image = toAbsoluteImage(row.image || row.image_url, origin);
    }
  } catch {
    // Still send people on to the product page, just with a generic preview,
    // and don't let a CDN keep that generic preview.
    cacheControl = "no-store";
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", contentSecurityPolicy(target));
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.end(renderPage(page));
};
