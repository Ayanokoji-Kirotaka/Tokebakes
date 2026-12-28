# Toke Bakes

Static site: vanilla HTML/CSS/JS, no build step, no framework, no package.json.
Supabase accessed directly from the browser with the publishable key
(SUPABASE_CONFIG.PUBLISHABLE_KEY in scripts/config.js; api/p.js has the one
other copy); security is RLS. Build headers with supabaseHeaders(token?).
Orders are pre-filled wa.me WhatsApp links. No payments, no orders table.

## Never
- Delete service-worker.js or add a service worker / manifest back. Since
  R-1 it is a permanent retirement stub (old installs fetch it, clean up,
  unregister). There is no SW_VERSION to bump; Vercel's max-age=0 +
  ETag keeps JS/CSS fresh after deploys.
- Run archive/DANGER-DO-NOT-RUN-reset-reborn.sql.txt. It DROPs every table.
- Rename or remove any localStorage/sessionStorage key, the cart entry shape,
  configuration_key, or the content_version sync (site_metadata,
  get_update_signal, bump_update_signal).
- Loosen an RLS policy or is_admin(). Never put a secret key (sb_secret_...,
  service_role) in frontend code.
- Send the publishable key as `Authorization: Bearer`. It is not a JWT: it goes
  in `apikey` only. Authorization carries only a signed-in user's access token.
- Decide rights with current_user inside a SECURITY DEFINER function: there it is
  always the owner (postgres). Use auth.uid() / auth.role() / app_admins.
- innerHTML with database values. Use createElement + textContent, or escapeHtml.
- Hardcode colours. Use CSS custom properties; 6 themes work by redefining them.
- Add an inline `<script>` (JSON-LD excepted) or an inline `on*=` handler, in HTML
  or in JS-built markup. vercel.json sends a CSP with `script-src 'self'`: they are
  blocked in production. Put code in scripts/ (blocking `<script src>` if it must
  run before first paint) and use addEventListener. A new external origin
  (fonts, images, API) must be added to that CSP.

## Always
- Check: run `node --check` on every JS file you changed. There is no test suite.
- Money goes through toMoney / addMoney / multiplyMoney, displayed as "₦12,500" (sign, no space, whole naira, rounded) via formatPrice.
- When the first live hero slide changes (admin > Carousel), update the
  static first slide in index.html (`.carousel-track` > `[data-static-slide]`:
  the `<source>` -mobile.webp and `<img>` -desktop.webp), the
  `data-static-hero` attribute on index.html's `<html>`, and the hero copy below it (h2,
  `.lead`, first `.btn` text + href = that slide's title, subtitle, CTA).
- Grep for a top-level name before declaring it. Classic scripts share one global
  scope; a duplicate top-level const is a SyntaxError that blanks the page.
- Local dev writes to PRODUCTION Supabase. There is no staging. No destructive writes.
## Current work
REFACTOR_PLAN.md holds the phased storefront refactor. Work one phase at a
time and stop at the end of each phase.