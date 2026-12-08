PROJECT: Toke Bakes — artisan bakery storefront, Nigeria, prices in NGN.
Repo: github.com/ayanokoji-kirotaka/Tokebakes (branch main)
Stack: static HTML/CSS/vanilla JS, NO build step, NO framework, NO package.json.
Backend: Supabase (PostgREST + Auth + Storage) called directly from the browser
with the public anon key. Security is enforced by Row Level Security.
Hosting: Vercel static, auto-deploy from main. There is no vercel.json.
Orders: no payments, no order table. An order is a pre-filled wa.me WhatsApp
message. That stays.

================================================================
GOAL
================================================================
Refactor the public site from a PORTFOLIO/SHOWCASE structure into a real
E-COMMERCE storefront optimised for browsing and converting, without
introducing a framework or a build step.

Today the public site is three separate pages that each render one hardcoded
"context" of card:
  index.html     -> featured_items   (view-only, no price, no CTA)
  menu.html      -> menu_items       (the actual products)
  specials.html  -> specials         (discounted items, separate table)

That is wrong for a store. Target structure, matching how normal e-commerce
sites work:

  index.html    STOREFRONT. Compact hero, a "Featured" merchandising row,
                category chips, a search box, and the full product catalogue
                as a scrollable/paginated grid. Price on every card. Cards
                link to the product page. This is the main selling surface.

  product.html  PRODUCT DETAIL PAGE (PDP) for one item, via ?id=<uuid>.
                Large image, title, description, price, the full option
                configurator (currently a modal), quantity, custom message,
                Add to cart, Order now — and below it a "Related products"
                row of other items in the same category.

  order.html    Cart + WhatsApp checkout. Mostly unchanged.

  privacy.html / terms-of-use.html  unchanged.

"Featured" and "Specials" stop being pages and become MERCHANDISING:
featured = a row on the storefront; specials = a filter/badge over the
catalogue. menu.html and specials.html must not 404 — turn them into thin
redirects into the storefront with the right filter applied, because old
links have been shared over WhatsApp and they are in sitemap.xml and in the
service worker precache list.

Also required: a SEARCH system (details below) and a CATEGORY system.

================================================================
PHASE 0 — AUDIT FIRST. DO NOT EDIT ANY FILE YET.
================================================================
Read the repo and report back before touching anything. I want to approve a
plan before you write code. A previous AI attempt at roughly this refactor
was abandoned and the repo was restored from a snapshot — so: small,
reviewable, phased changes only.

Report on:
1. scripts/script.js (~6,350 lines). Specifically:
   - renderProductCard(item, context) (~2256-2497): the SINGLE card builder
     for all three contexts. List exactly what differs per context.
   - loadFeaturedItems / loadMenuItems / loadSpecialItems (~1499-1985) and
     loadDynamicContent (~1988-2053), the URL-based router for loaders.
   - the product configurator modal (~3692-4550). I want this logic REUSED
     on the PDP, not duplicated. Tell me how cleanly it separates from its
     modal DOM.
   - the cart model (~2595-2800), especially configuration_key and
     normalizeCartEntry. Do not change the cart entry shape.
   - the home splash loader (~3152-3451).
2. scripts/spa-manager.js — reinitializePage(). The SPA swaps ONLY the
   innerHTML of #site-header, #main-content and #site-footer. Inline <head>
   scripts and page-level <script> tags of the incoming page are NOT
   executed. Any new page must therefore be structured identically and any
   new behaviour must be global and safe to re-run on "spa:navigated".
3. styles/style.css (8,483 lines) — card rules are scattered and then
   re-overridden in three appended blocks near the end ("DESIGN SYSTEM
   OVERRIDES" ~5466, "UI Refresh Overrides" ~7285, "Cinematic Glass Product
   Cards" ~7881). Later rules win. Also read styles/featured-menu-specials-
   cards.css (950 lines) — it is currently an ORPHAN, linked by nothing, and
   looks like an abandoned extraction of the card styles. Tell me if it is
   a usable base for the unified card or should be deleted.
4. supabase-reset-reborn.sql — the schema. Confirm what I believe:
   menu_items already has `category TEXT default 'pastries'` and
   `tags TEXT[]`, both stored by the admin panel and never displayed
   publicly; featured_items already has a nullable menu_item_id FK to
   menu_items that is never used on the public site. If that is right, the
   category system and featured->PDP linking need NO schema change.
5. service-worker.js — SW_VERSION (currently "v23"), PRECACHE_URLS, and the
   navigation routing strategy.

Then give me a phased plan with the phases below, and STOP.

================================================================
WORK PHASES (one at a time, each independently deployable)
================================================================
PHASE 1 — One shared card component.
  Collapse the three contexts into one base .product-card style plus small
  modifier classes. Every card shows a price (it is a shop). Every card
  links to product.html?id=<uuid>. Keep the discount chip when
  original_price > price, and the SPECIAL badge when is_special.

PHASE 2 — Storefront (index.html).
  Shrink the hero so products are visible without scrolling on a phone.
  Add: category chips, search box, catalogue grid (paginated or
  infinite-scroll — recommend one and say why, given a catalogue likely
  under a few hundred items), and the Featured row which now links through
  to PDPs using featured_items.menu_item_id (fall back to title match, and
  if neither resolves, keep the card view-only rather than linking nowhere).

PHASE 3 — Product detail page (product.html?id=<uuid>).
  Reuse the existing configurator and cart functions; do not fork them.
  Must work on a cold full page load AND via SPA navigation. Must handle:
  missing/invalid id, an item that is no longer available, and an item with
  no option groups. Keep the existing analytics calls and add a product_view
  event using the existing trackSiteEvent helper.

PHASE 4 — Search + categories.
  Requirements:
  - Search box in the site header, present on every page.
  - Matches title, description, category and tags. Case- and accent-
    insensitive, tolerant of partial words.
  - Results must feel instant. Prefer CLIENT-SIDE filtering over the
    already-cached catalogue (the site already caches menu_items in
    localStorage with a 60s TTL) rather than a network request per
    keystroke. Debounce input. If the catalogue is too large for that,
    say so with numbers and propose a PostgREST ilike/full-text fallback.
  - Empty state must sell, not dead-end: show "no results" plus popular or
    same-category suggestions.
  - Keep it shareable/bookmarkable: reflect the query and the active
    category in the URL (e.g. ?q=&category=) and restore state from the URL
    on load. Must not break SPA navigation or the back button.
  - Categories come from the existing menu_items.category values. Derive the
    chip list from the data, do not hardcode it — the owner adds categories
    from the admin panel.

PHASE 5 — Related products.
  Same category, exclude the current item, cap the count, fall back to
  shared tags then to newest if the category is thin.

PHASE 6 — Efficiency and delivery. All of these:
  - Replace the blocking content gate with skeleton loading.
    There are TWO separate masks in the repo; treat them differently:
      (a) KEEP the inline <head> theme gate (classes theme-loading /
          home-shell-gated, ~3.2s failsafe). It waits only on the theme
          stylesheet and prevents a genuine flash of wrong-theme colours.
          Do not break these classes — mistakes here leave the page blank
          until a failsafe fires.
      (b) REMOVE the #loader content gate in script.js (~3152-3451), which
          holds the whole page until document-complete AND featured content
          AND carousel AND theme are all ready, with a 1.8s MINIMUM, a 12s
          cap and a 20s inline failsafe in index.html. Delete the minimum
          display floor entirely — on a fast connection it is deliberate
          added delay.
    Instead: paint the page shell immediately and render per-section
    skeleton placeholders (hero, featured row, catalogue grid) that each
    resolve independently as their data arrives. One slow Supabase response
    must never hold back sections that are already ready.
    Skeletons must: match the real card's dimensions exactly so there is no
    layout shift when data lands; use theme CSS variables, not hardcoded
    greys, so they work in dark mode and all 6 seasonal themes; respect
    prefers-reduced-motion (no shimmer animation when set); and be removed
    from the accessibility tree (aria-hidden) rather than read out as
    content.
    Keep a long failsafe timeout for the genuinely-broken case, and keep the
    existing error and empty states — a skeleton must never be the terminal
    state. Note that the existing loaders already render a stale
    localStorage cache before fetching; cached content should display
    instantly and skip the skeleton entirely.
  - style.css currently contains the ADMIN panel styles too, so every
    visitor downloads them. Split admin CSS out into its own file loaded
    only by admin-panel.html.
  - There are TWO independent polling loops on every page (update-sync every
    35s and ThemeManager every 45s) doing overlapping work. Remove the
    redundant one; update-sync already handles the "theme" change type.
  - Images: proper width/height to stop layout shift, loading="lazy" below
    the fold, eager + high priority for the first visible row, and
    responsive sizes if Supabase Storage allows it.
  - Font Awesome is loaded from CDN on every page for a handful of icons.
    Replace with inline SVG or a subset.
  - Defer or drop the decorative effects (3D card tilt, cursor glow, scroll
    reveal) on low-end devices and when prefers-reduced-motion is set — the
    code already has a "conservativeMode" concept; use it.
  - Report before/after: requests, transferred bytes, and time to first
    product card visible on a throttled mobile profile.

PHASE 7 — Conversion details (small, high value):
  Add-to-cart directly from a catalogue card where the item has no REQUIRED
  option groups; otherwise the card goes to the PDP. Persistent cart
  indicator. Clear availability state. Breadcrumbs on the PDP.

NOT IN THIS REFACTOR (flag, do not implement):
  - Merging the separate `specials` table into menu_items. For now, treat
    specials as a filter/badge over the catalogue and leave that table and
    its admin tab working as they are.
  - Admin panel restructuring. The admin panel is currently organised around
    the three old pages. It must KEEP WORKING UNCHANGED after this refactor.
    If any change there is unavoidable, list it and stop.
  - Online payments or an orders table.

================================================================
HARD CONSTRAINTS
================================================================
- No framework, no bundler, no build step, no package.json. Classic scripts
  with defer, sharing one global scope. New code goes in an existing file or
  a new IIFE exposing a single window.X namespace. A duplicated top-level
  const/let across two scripts is a SyntaxError that kills the whole page —
  grep before naming anything.
- Do NOT rename or remove: any localStorage/sessionStorage key, the cart
  entry shape, configuration_key, the content_version sync mechanism
  (site_metadata, get_update_signal, bump_update_signal), is_admin(), or any
  RLS policy.
- Do NOT run supabase-reset-reborn.sql. It DROPs every table. If a migration
  is genuinely needed, write it as a separate additive SQL file and explain
  it; I will run it myself.
- Local dev talks to the PRODUCTION Supabase project (config.js is
  hardcoded, there is no staging). So: no destructive writes, and do not
  test by editing live content.
- All colours/radii/shadows via CSS custom properties. There are 6 seasonal
  themes that work purely by redefining :root variables, plus a separate
  light/dark mode on html[data-theme]. Hardcoded hex breaks them.
- Rendering of database content must stay XSS-safe: createElement +
  textContent, or the existing escapeHtml helper for template strings.
  Never innerHTML with database values.
- Money must use the existing toMoney / addMoney / multiplyMoney cent-based
  helpers and format as "NGN 12,500".
- Every new page must copy an existing page's full structure: the inline
  <head> theme-preload scripts, #site-header, #main-content, #site-footer,
  and the same deferred script tags. Add it to PRECACHE_URLS and
  sitemap.xml.
- Bump SW_VERSION in service-worker.js on any change to precached files,
  otherwise returning visitors keep the old JS/CSS (stale-while-revalidate).
- Vercel has no vercel.json and clean URLs are not configured; pages are
  linked with the .html extension. If you want /product/<slug> style URLs,
  that needs a vercel.json rewrite — propose it, don't assume it.

================================================================
DECIDE-AND-ASK (surface these, do not pick silently)
================================================================
1. WhatsApp/social link previews for products. A single product.html?id=
   cannot have per-product og:image/og:title, because crawlers don't run JS.
   This business runs on WhatsApp sharing, so a shared cake link showing a
   generic preview is a real loss. Lay out the options (accept it;
   pre-generated static pages per product; a Vercel serverless function or
   middleware for meta tags; something else) with the cost of each, and let
   me choose.
2. Catalogue pagination vs infinite scroll vs show-all, with reasoning based
   on the actual item count.
3. Anything that would force a change to the admin panel.

================================================================
DELIVERABLES PER PHASE
================================================================
- The smallest reviewable diff for that phase, deployable on its own.
- A plain-language summary of what changed and why.
- A manual test checklist: which pages to open, what to click, verified in
  light AND dark mode, on at least two seasonal themes, on mobile width, as
  a cold load AND via SPA navigation, and with the service worker active
  after a version bump.
- Explicit confirmation that the admin panel still works.

Work in plain language. Ask instead of guessing. Stop at the end of each
phase and wait for my approval.