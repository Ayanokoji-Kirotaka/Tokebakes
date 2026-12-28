// config.js - the one place the Supabase project URL and key live.
//
// PUBLISHABLE_KEY is public by design (every visitor's browser has it);
// Row Level Security protects the data. It is NOT a JWT: send it only in
// the `apikey` header, never as `Authorization: Bearer`. Only a signed-in
// user's access token goes in Authorization. Never put a secret key
// (sb_secret_... / service_role) in this file or any frontend code.
// api/p.js (server side) keeps the one other copy.
const SUPABASE_CONFIG = {
  URL: "https://pxegqpnugoygqccpvdqf.supabase.co",
  PUBLISHABLE_KEY: "sb_publishable_PYhuhWTd9GtJCRX1SgtEUA_2wUMpRNL",
};

// Headers for a Supabase request: the publishable key in `apikey`, plus
// `Authorization: Bearer <token>` only when a signed-in user's access token
// is given. extra headers are added last.
function supabaseHeaders(accessToken, extra) {
  const headers = { apikey: SUPABASE_CONFIG.PUBLISHABLE_KEY };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return Object.assign(headers, extra || {});
}

const API_ENDPOINTS = {
  SPECIALS: "/rest/v1/specials",
  FEATURED: "/rest/v1/featured_items",
  MENU: "/rest/v1/menu_items",
  MENU_OPTION_GROUPS: "/rest/v1/product_option_groups",
  MENU_OPTION_VALUES: "/rest/v1/product_option_values",
  THEMES: "/rest/v1/website_themes",
  CAROUSEL: "/rest/v1/hero_carousel",
  SITE_SETTINGS: "/rest/v1/site_settings",
  CATEGORIES: "/rest/v1/categories",
  PRODUCT_CATEGORIES: "/rest/v1/product_categories",
};

// The shop's phone number: the one setting every WhatsApp link (orders,
// chat widget, pre-footer, reviews, tracking) and the footer phone link use.
// International format, digits only (wa.me). Every page loads this file
// first. Copies that must exist before any script runs, for first paint,
// crawlers and no-JS (script.js rewrites the footer links on load):
//   footer "tel:" links in index, order, product, track, privacy and
//   terms-of-use .html; index.html JSON-LD "telephone" and pre-footer href;
//   track.html <noscript>. Change the number there too.
const TB_CONTACT = {
  WHATSAPP: "2347063466822",
};
// Nigerian numbers dial locally as 0 + the rest ("07063466822").
TB_CONTACT.PHONE_LOCAL = TB_CONTACT.WHATSAPP.startsWith("234")
  ? `0${TB_CONTACT.WHATSAPP.slice(3)}`
  : `+${TB_CONTACT.WHATSAPP}`;

window.TB_CONTACT = TB_CONTACT;
window.SUPABASE_CONFIG = SUPABASE_CONFIG;
window.API_ENDPOINTS = API_ENDPOINTS;
window.supabaseHeaders = supabaseHeaders;
