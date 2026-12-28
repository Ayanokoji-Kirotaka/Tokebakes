# Toke Bakes: storefront refactor plan

Written so a fresh session can continue without re-reading the repo. Work one
phase at a time and stop at the end of each phase for the owner's approval.
Line numbers are hints (as of the Phase 2 working tree). Search by function name.

Project: an artisan bakery storefront in Nigeria, with prices in NGN.
Repo: github.com/ayanokoji-kirotaka/Tokebakes, branch main. Hosted on Vercel
(static, auto-deploys from main, no vercel.json). Static HTML/CSS/vanilla JS:
no build step, no framework, no package.json. Supabase (PostgREST, Auth,
Storage) is called from the browser with the public publishable key (apikey
header only); security is RLS.
Orders are pre-filled wa.me WhatsApp messages. There are no payments and no
orders table, and that stays for the whole refactor (see D6 for what comes
after).

Goal: turn three "portfolio" pages (index = featured, menu.html = menu,
specials.html = specials) into a real storefront. index.html becomes the shop,
with a new product page (product.html?id=<uuid>), search and categories.
Featured and specials become merchandising (a row, a filter, a badge) rather
than pages.

---

## 1. Phase status

| # | Phase | Status |
|---|---|---|
| 0 | Audit | Done (its findings are folded into sections 5 and 6) |
| 1 | One shared product card | **Done**, commit 3463636 |
| 2 | Storefront on index.html | **Done**, commit a26777d (remaining 2b items moved to Phases 4/5) |
| 3 | Product detail page | **Done**, commit e5b2582. See 3a |
| 4a | Header, header search, URL state, menu.html redirect | **Done**, commit e04835d; keyed-grid fix after it (SW v32). See 4a below |
| 4b | Search quality (matching, ranking, snippets, no-results) | **Done**, commit c593062 (SW v33). See 4b below |
| 4c | Specials data + Specials chip + specials.html redirect | **Done**, commit 1dc1bf5 (SW v34). See 4c below |
| 5 | Merchandising rows: related products + Specials row | **Done**, commit 027a01a (SW v35). See 5 below |
| 6a | Efficiency: gates, skeletons, loaders | **Done**, commit cc70cd9 (SW v38). See 6a below |
| 6b | Efficiency: admin CSS split + drop admin.js from precache | **Done**, commit 7f7a583 (SW v40). See 6b below |
| 6c | Efficiency: icons, polling, image hints, srcset go/no-go, final metrics | **Done**, commit 6a9b008 (SW v42). See 6c below |
| 7 | Conversion details: quick add, row prev/next (item 3 moved to Phase 8, mini-bar dropped) | **Done**, commit 4ac141e (SW v43). See 7 below |
| — | Decorative effects removed: scroll reveal, ripple, 3D tilt, cursor glow (outside the phases) | **Done**, commit 34e2a12 (SW v41). See "Decorative effects removed" below |
| — | Header brand art + cart ring (outside the phases) | **Done**, commit 7a42649 (SW v36). See "Header brand art" below |
| — | Interim hero copy (outside the phases) | **Done**, commit 5333446 (SW v37). See Visual Pass, COPY |
| V | Visual Pass (A header/hero, B palette/cards, copy removals) | Not started. **After Phase 8** (owner, 2026-12-13): half-blocked on cake photography and the business facts |
| V-A1 | Deep-green header band on all 5 pages, white logo/roundel only, search icon overlay, per-theme logo swap removed, seasonal logos out of precache, header cart badge white/deep-green (SW v50) | **Done**, commit ba9a7b0 (SW v50). **Amendment** (search collapsed on phones only, inline field from 769px, SW v51): **Done**, commit af60a89, re-verified 2026-12-15. See V-A1 below |
| V-A2a | Header state plumbing: `html[data-page-header]` hero/band, static on each page's `<html>` tag, set by spa-manager in the swap step, header transitions off during the swap. No visual change (SW v52) | **Done**, commit af60a89 (SW v52, with the A-1 amendment v51), re-verified 2026-12-15. See V-A2a below |
| V-A2b | Home: transparent header over hero + hero wash + hero logo removed + search legible over a photo + slim sticky bar, one piece; hero h2/lead/secondary button recoloured; header 80/64px and logo 60/44px on all 5 pages (owner amendments) | Built; revised after owner review 2 (theme contrast fixes, SPA scroll-to-top fix, cached scroll threshold) and review 3 (one-line phone lockup folded in). **Committed locally, not pushed; awaiting owner review/push** (SW v53). Tested with stand-in images. See V-A2b below |
| V-A2c | Per-slide hero text (`data-sync-hero-content`), CTA target (the `.hero .lead` colour moved into A-2b) | Built (owner unblocked it 2026-12-17: mechanics, not looks). **Committed locally, awaiting owner review/push** (SW v56; pause fix + placeholder note SW v57). Owner runs supabase/applied/supabase-a2c-hero-cta.sql **before** pushing. **Slide images and copy are placeholders** pending the owner. See V-A2c below |
| V-A3 | Fact band restyle (weight, not containment) | Not started |
| V-H | Themed hero slides: five shipped art slides in `images/hero/`, wash off for them only (SW v63) | Built, **committed locally, awaiting owner review/push**. Owner runs supabase-hero-themed-slides.sql **after** the push is live. See V-H below |
| — | Content sync fix: updates that needed a manual refresh, "New updates are now live" never shown (outside the phases, update-sync.js) | Built, **committed locally, awaiting owner review/push**. Same SW v63 as V-H. See "Content sync fix" below |
| — | Bigger desktop logo with a readable "CAKES": header-banner-white.webp 480x256 (was 480x231), 72px tall above 768px (was 60px), header padding 0.25rem so it fits the 80px band; #logo-critical on all five pages in step; phones unchanged (SW v64) | Built, **committed locally, awaiting owner review/push**. Checked at 769/1024/1366/1920 on home, product, order and privacy: header 80px, logo not clipped, page and hero positions unchanged, search moves 7px right (47px+ from the logo), slim bar unchanged |
| — | Page layout pass (SW v65): fact row under the hero removed (settings data and admin fields untouched; the fact_* columns now drive nothing on the storefront); product page gets a quiet "Delivery across Lagos · Order on WhatsApp" line under the buttons, with the product's own "Needs N days' notice" moved there from under the price; one gutter for everything below the hero (`--page-gutter` 16/24/32px at <600/600/1024px, `--page-max` 1280px content width, one rule in "PAGE LAYOUT" at the end of style.css; sections set only padding-block); featured row and "Shop all" lose their panel (a panel with no inner padding would hug the cards), cart and legal panels keep theirs with edges on the gutter line; thin quiet scrollbar (webkit rules + scrollbar-width/color where webkit isn't supported) | Built, **committed locally, awaiting owner review/push**. Checked at 360/390/768/1024/1366/1920 on home, product, order (privacy/terms at 360/768/1366): every section and footer row on the same edge (16/16/24/32/43/320px), no sideways scroll, product line 33px clear of the buttons. Also fixed: the legal pages put the panel class on `<main>`, which the SPA never swaps, so after privacy -> home the whole home page (hero included) sat in the 900px panel; the panel is now a section inside main. The featured panel also sat flush left on wide screens (margin 0 instead of auto). The header was put on the gutter in V-B2 (SW v67). |
| V-B | Visual Pass B: new product cards + product page redesign, from the owner's Design canvas mock "Toke Bakes product page redesign" (SW v66) | **Done.** Built, **committed locally, awaiting owner review/push**. Checked at 360/390/768/1024/1366/1920 on home, deals view, a sale product, a product with a lead time and one without, in all six themes (layout and contrast), plus the cart flow from the + button and from the product page. See "V-B Visual Pass B" below; the admin round it leaves is listed there |
| V-B2 | Visual Pass B follow-up: header on the page gutter, featured cards capped at the grid's card width, mixed "You might also like" picks (SW v67) | Built, **committed locally, awaiting owner review/push**. See "V-B2" below |
| V-C | Card tile refinement: one tile, inset photo, price/add bottom row (commit c2af702) | Built, **committed locally, awaiting owner review/push** (SW bump shared with A-1). See "V-C" below |
| A-1 | Admin round: "Most loved" checkbox replaces the Featured tab, Products naming, Calories and Fact row out of the forms, Developer info sections, bug fixes (SW v68) | Built, **committed locally, awaiting owner review/push**. `supabase-most-loved.sql` run 2026-12-23 (now in supabase/applied/). **The checkbox and badge were taken out again in H-1**; `is_featured` stays in the table, unused. See "A-1" below |
| H-1 | Home layout (Most loved / one row per category / Deals / Browse all), header category links + phone menu, automatic "Most loved" from site events, category/deals/all list pages, Ramadan + contrast (SW v69) | Built, **committed locally, awaiting owner review/push**. **Run `supabase-popular-items.sql` before pushing** (storefront tolerates either order). See "H-1" below |
| — | Dark mode removed: storefront + admin, light only, `color-scheme: light`, html canvas = theme `--background`, theme-color #033421 (outside the phases, owner 2026-12-16) | Built, **committed locally, awaiting owner review/push** (SW v55). See "Dark mode removed" below |
| S-1 | Search redesign, stage 1: suggestions under the header search field (PC), full-screen search view (phones) | Built with S-2 in one round (owner asked for both, 2026-12-23), **committed locally, awaiting owner review/push** (SW v70). See "S Search redesign" below |
| S-2 | Search redesign, stage 2: results page `?q=` with its own URL; typing no longer filters the home page | Built with S-1, same commit (SW v70). See "S Search redesign" below |
| P-1 | Final polish: the window scrolls (not `<body>`), strip under the header removed, dead featured loader + unused card tokens deleted; phone header order logo / search / cart / menu with the panel from the right; card price row never under the add button, 38px cart-plus button (SW v71) | Built, **committed locally, awaiting owner review/push**. No SQL. See "P Final polish" below |
| P-2 | Polish 2 (owner-approved small fixes): "Most loved" drawn once (no jump from the fallback order to the ranking), row scrollbars hidden at every width (SW v72) | Built, **committed locally (8299c25), awaiting owner review/push**. No SQL. See "P-2 Polish 2" below |
| P-3 | Visible polish after C-1 (owner, 2026-12-23): 32px logo-to-links gap, translucent dark category pill, auto-hiding desktop scrollbar (green scrollbar-track strip removed), Font Awesome cart-plus on the card add button (SW v73, the one bump for C-1 + P-3) | **Committed locally**, awaiting owner review/push. No SQL. See "P-3 Visible polish" below |
| C-1 | Cleanup + performance: dead CSS/JS/tokens out, duplicate theme and option requests merged, admin theme previews lazy, smaller SW precache, font preconnects. No visible or behavioural change | **Committed locally** (e67c749..7599d90, five commits), verified against P-2 with the local harness, awaiting owner review/push. No SQL. SW bump shared with P-3. See "C-1 Cleanup + performance" below |
| CAT-1 | Categories as records (many per product, one main) + header menu editor: SQL, admin Categories and Menu tabs, multi-category product form, storefront header/menu/rows/pages/cards/breadcrumbs/search/related read the records | Built, **committed locally (16d8c02 SQL, 3ba24b6 admin, storefront after it), not pushed**. Owner runs `supabase/supabase-categories.sql` **after the push is live**. See "CAT-1" below |
| P-4 | Aesthetic polish after CAT-1: no "All products" / missing header links on first load (cached links + heading drawn at parse time, held space and fade-in on a first visit), steadier product page skeleton, new empty-cart illustration, admin Categories row buttons tidied | Built, **committed locally (b23d988, 379377b, admin tidy after them), not pushed**. No SQL. See "P-4" below |
| R-1 | Announcement bar fix, admin "Home page" tab, warmer cart page, PWA/service worker retired, one scroll handler, global refresh fixes, PageSpeed follow-ups (fonts link, hero preload, card thumbnails, accessibility) | Built, **committed locally (544b912..HEAD), not pushed**. Owner runs two additive SQL files. See "R-1" below |
| SEC-1 | Security round: headers + enforced CSP (`script-src 'self'`, every inline script moved to scripts/), escapeHtml quotes, cart row and admin cards without innerHTML/inline handlers, hero CTA link check, SRI on Font Awesome, hardening + read-only audit SQL | Built, **committed locally (abcdd8a), awaiting owner review/push**. Owner runs `supabase/security-audit-readonly.sql` (read-only) and `supabase/supabase-security-hardening.sql` (any time) plus the Auth dashboard checklist. See "SEC-1" below |
| SEC-2 | Admin auto sign-out: 15 minutes without activity in any tab (and 12 hours at most), warning a minute before, never mid-save, every tab follows, local-scope token revoke | Built, **committed locally (1474645), awaiting owner review/push**. No SQL. See "SEC-2" below |
| SEC-4 | **URGENT** is_admin() fix: it returned true for anonymous visitors (confirmed on production) | SQL written and tested, **committed locally, not pushed**. Owner runs `supabase/supabase-fix-is-admin.sql` **now**, before hardening-2. See "SEC-4" below |
| SEC-3 | Hardening 2: stats functions and purge admin-only, bump functions guarded inside (trigger path kept), TRUNCATE/TRIGGER/REFERENCES revoked on public tables | SQL written and tested locally, **committed locally, not pushed**. Owner runs `supabase/supabase-security-hardening-2.sql` (any time). See "SEC-3" below |
| OPT-1 | Product options: Flavour / Size / Colour / other on the product form, saved option sets in a new Options tab, tap-to-select chips (no preselection), "Other colour (tell us)", one line per option in cart and WhatsApp, option prices re-checked in the cart | Built, **committed locally, awaiting owner review/push**. **Run `supabase/supabase-option-sets.sql` before pushing** (the storefront falls back, but the admin can't edit options until it has run). See "OPT-1" below |
| PF-1 | Pre-footer "How ordering works" band (home + catalogue views) editable in admin Content, footer Instagram/TikTok from real URLs, tour step | Committed locally, not pushed. SQL `supabase/supabase-prefooter-socials.sql` written, owner runs it (site works before it). See "PF-1" below |
| 8a | Discounts (`original_price`) and lead time (`lead_time_days`) on menu items | Commit a6c8618 (SW v44), SQL run. Follow-up fixes built, awaiting owner test/commit (SW v45). See 8a below |
| 8b-1 | Retire specials on the storefront: migration SQL, Deals chip, old-link redirects, special card type and `cta_label` gone (admin untouched) | **Done**, commit 7272ba1 (SW v46), SQL run, verified live. See 8b-1 below |
| 8b-2a | Retire specials in the admin (Specials tab/form/stats/backup/reset, `cta_label`) + read-only preflight SQL | **Done**, commit 1754be2, verified live (export 2.3.0, no specials key). Preflight run. See 8b-2a below |
| 8b-2b | Storefront dead code left by 8b-1, menu.html/specials.html precache review, specials.html copy | **Done**, commit 25bb888 (SW v47), verified live. See 8b-2b below |
| 8b-2c | Owner-run SQL dropping `specials` (backup first), written from the preflight results | Built: supabase/applied/supabase-phase8b-drop-specials.sql, awaiting owner dump + run. No SW bump (no frontend file). See 8b-2c below |
| 8c-1 | `site_settings` table (owner-run SQL) + admin "Content" tab | Built: supabase/applied/supabase-phase8c-site-settings.sql + Content tab, **awaiting owner SQL run + test/commit**. No SW bump (no precached file). See 8c-1 below |
| 8c-2 | Storefront flash sale bar (SW v48) | Built, **awaiting owner test/commit** (SW v48). See 8c-2 below |
| 8c-3 | Fact row + about block removed + Content tab tidy (SW v49); **no deals row** (owner) | Built, **awaiting owner test/commit** (SW v49). See 8c-3 below |

Commits outside the phases: 7763e75 (fix: mobile nav no longer auto-opens on
home), fcdcdd7 (hotfix: WhatsApp ordering via real links, no popup
blocking), 2b7abfa (hotfix: Instagram ordering removed, see D6), 4dcf773
(fix: WhatsApp links navigate the current tab). The three hotfixes bumped
SW_VERSION to v28, v29, v30.

**Phase 4 split (owner-approved, 2026-12-09):** 4a header + routing, 4b
search quality, 4c specials. The specials.html redirect moved from 4a to 4c,
because its target (`?view=specials`) only works once the Specials chip
exists. Stop for approval after each.

**Phase 6 split (owner-approved, 2026-12-10):** 6a gates + skeletons +
loaders; 6b admin CSS split (D3) + admin.js out of PRECACHE_URLS; 6c Font
Awesome → sprite, ThemeManager interval, conservative perf mode, image hints
offset, srcset go/no-go, final metrics. Stop for approval after each. Known
risks: 6b, `#theme-stylesheet` loads style.css a second time after the static
links, so admin rules moved to admin.css may lose to it (check the link order
on admin-panel.html before moving anything); 6c, theme-manager.js is also
loaded by admin-panel.html; the srcset check needs a read request to
production (ask first).

**Phase 8b split (owner-approved, 2026-12-13):** 8b-1 storefront +
migration; 8b-2 admin removal + the table drop. Stop for approval after each.
Owner answers: the storefront Specials row is **removed** (8c builds the deals
surface with its switch); the chip is called **"Deals"**.

**Phase 8b-2 split (owner-approved, 2026-12-13):** 8b-2a admin removal +
read-only preflight SQL; 8b-2b storefront dead code + precache review;
8b-2c the DROP. Stop for approval after each. Reasons: the whole of 8b-2
was too large to review in one sitting, and the DROP can't be written
blind. `get_site_stats_counts` returns `specials_items_total` and
`get_site_state_snapshot` returns `specials_last_updated_at`, so database
functions read the table, and the update-signal functions may as well.
archive/DANGER-DO-NOT-RUN-reset-reborn.sql.txt is not readable in these sessions (auto-mode deny
rule), so the owner runs the preflight and sends back the results.
Owner answer: Import **accepts** an old backup that still has a `specials`
array, **skips** it and says so.

**Phase 8c split (owner-approved, 2026-12-14):**
- **8c-1:** data + admin. Read-only preflight first, then the additive
  `site_settings` SQL and the admin "Content" tab. No precached file
  changes, so no SW bump.
- **8c-2:** the storefront flash sale bar.
- **8c-3:** the fact row and removing the about block. **No storefront
  deals row** (owner, 2026-12-14, superseding an earlier "interim
  hardcoded section" note): the owner waits for the sections system
  (Deferred item 3) to build it once, properly. The admin "Deals row"
  card is removed with it, and "Flash sale bar" is relabelled
  "Announcement bar".

Stop for approval after each. Reason: the whole of 8c is SQL + RLS + sync
trigger + a new admin tab + three storefront surfaces, which is too large
to review in one sitting.

Owner answers:
- **Storage:** one-row typed table `public.site_settings` (`id smallint PK
  CHECK (id = 1)`).
- **Columns:**
  - flash bar: `flash_bar_enabled`, `flash_bar_text` (≤ 160),
    `flash_bar_link`, `flash_bar_ends_at`;
  - deals: `deals_row_enabled`. **Present but unused** since 8c-3 (owner):
    no storefront row reads it and its admin card is gone. Kept, not
    dropped (a migration for no benefit); the sections system may reuse
    it when a section can take "discounted" as a source;
  - fact row: `fact_delivery`, `fact_notice`, `fact_how_to_order`
    (≤ 80 each);
  - `updated_at`.
- **RLS:** public SELECT, `is_admin()` INSERT/UPDATE, no DELETE.
- **Admin:** a new tab named **"Content"** (`data-tab="content"`), not
  "Site text". The ordered category rows / Sections list (Deferred item 3)
  will join this tab later.
- **Flash bar:** sits above `#site-header`, outside the SPA-swapped
  regions, on every public page, not sticky. It is dismissed under a new
  key `toke_bakes_flash_bar_dismissed`, which holds a hash of text +
  link. Settings are cached under `toke_bakes_site_settings_data`. Both
  keys are additive.
- **About block:** removed in 8c-3. The fact row does not take its slot;
  that space stays empty.
- **Fact row placement** (owner, 8c-3): a thin band directly below the
  hero, above the catalogue, on index.html. No heading, no card styling
  (furniture, not a section). **Reason:** the announcement bar is a
  dismissible, time-bound message; the fact row is permanent standing
  information. They must not share the top edge, or a visitor can
  dismiss away the answer to "do you deliver to me?".
- **`flash_bar_ends_at` only hides the bar. It does not expire any
  discount.** A discount stays on its product until the owner clears
  `original_price`. Never wire auto-expiry of discounts (or of the deals
  row) from this timestamp. This goes in the SQL column comment and the
  admin field hint too.

### PF-1 Pre-footer "How ordering works" + social links (2026-12-25)
From the owner's approved mockup. Committed locally, not pushed.
- **Storefront** (index.html only, so home + every list view: all,
  category, search, deals; not product/cart/legal): `section.prefooter`
  after `#catalogue`. It has an eyebrow + h2, an `<ol>` of 3 steps (44px
  Fraunces badges), a divider, a `<ul>` of 3 trust points (new stroke
  sprite icons `tb-i-cloche`, `tb-i-clock-line`, `tb-i-van`) and a
  `--brand-deep` panel with WhatsApp + Instagram pills. The markup ships
  with the default copy, so there's no layout shift and no new request.
  Mock CLS is identical to HEAD.
- Eyebrow and icons use `--accent-text`, not raw `--primary-strong` (the
  bright themes' `--primary-strong` fails 4.5:1 on the card). Trust grid
  at ≥768px: `grid-auto-flow: column; grid-auto-columns: minmax(0,1fr)`,
  so 1, 2 or 3 visible points share the row (`repeat(auto-fit,
  minmax(0,1fr))` gives one column). Hidden points are `display:none`,
  and the list + divider go with `[data-empty]`.
- **Data**: `supabase/supabase-prefooter-socials.sql` (additive, owner
  runs it) adds `site_settings.prefooter` jsonb (NULL = defaults, shown),
  `instagram_url` and `tiktok_url` (CHECK: https, instagram.com /
  tiktok.com, optional www.). Same rules in admin.js and script.js.
  Existing `'all'` trigger; no policy change.
- **script.js**: `normalizePrefooter`, `renderPrefooter` and
  `renderFooterSocials` are called from `renderSiteSettingsSurfaces`, so
  the live update uses the existing `'all'` → `refreshSiteSettings(true)`
  path. They are re-applied on `spa:swapped`, because the swap restores
  the static main + footer.
- **Footer** (5 storefront pages): the social icons no longer use
  `href="#"`. They ship `hidden` with `data-social`, and get the URL or
  stay hidden. "Follow Us" hides when neither is set.
- **Admin**: a "Pre-footer" card in the Content tab, inside
  `#site-settings-form`, uses the same Save button. If the row lacks the
  new columns (SQL not run), the card's fieldset is disabled with a note
  and the payload leaves the keys out, so the announcement still saves.
- **Tour**: chapter 5 has a new read step `prefooter` after `flashtext`
  (zero writes, checked).
- Verified on a local mock (scratchpad `pf/check.js`, Playwright) at 360
  and 1366: layout, no horizontal scroll, contrast in all 6 themes
  (min 4.58, Independence Day), 3/2/1/0 trust points, switched off,
  placement, footer icons, SPA, admin validation + save, live update
  without reload, SQL-not-run mode, and tour chapter 5 with zero writes.

### SEC-4 is_admin() returned true for everyone (2026-12-25)
Found in the owner's audit output, confirmed with one read-only call:
`POST /rest/v1/rpc/is_admin` with only the public anon key → `true`.
Cause: `is_admin()` is SECURITY DEFINER owned by postgres and began with
`current_user IN ('postgres', 'supabase_admin')`; inside a SECURITY DEFINER
function current_user is always the owner, so that was true for every
caller. Every `is_admin()` RLS policy (product, carousel, theme, settings,
categories, options, contact_messages, storage writes) and every
`is_admin()` / `can_access_admin_stats()` check was open to anyone with
the anon key.
- `supabase/supabase-fix-is-admin.sql`: same signature, owner, grants,
  STABLE, SECURITY DEFINER, search_path. True for an `app_admins` user,
  for `service_role`, or for a direct postgres/supabase_admin session
  with no JWT (SQL editor, cron). Refuses to run if no `app_admins` row
  matches a real user (lock-out guard) or if the live body differs from
  the audited one. Tightening only.
- PGlite with the live bodies verbatim (scratchpad
  `pg/test-fix-is-admin.mjs`): before, anon is admin and can update a
  product; after, anon / signed-in non-admin false, admin, service_role
  and SQL editor true, anon update touches 0 rows, admin update works;
  hardening-2 then guards the live bodies and the trigger still bumps.
- Audit query C fixed (it filtered on `regclass::text LIKE 'public.%'`,
  which never matches when public is on the search_path).
- CLAUDE.md: new Never line about current_user in SECURITY DEFINER.
- Owner follow-up: check `app_admins` and `auth.users` for accounts they
  don't know, and recent changes to content tables and storage.

### SEC-3 Security hardening 2 (2026-12-25)
SQL only; no front-end change. Files: `supabase/security-audit-2-readonly.sql`
(SELECTs: function definitions, grants, triggers, table privileges) and
`supabase/supabase-security-hardening-2.sql` (one transaction, re-runnable).
- Written without the live function bodies (Supabase MCP not connected,
  audit output not received). It reads each live definition and adds a
  guard after the main BEGIN (plpgsql), or turns a one-statement SQL
  function into plpgsql with the guard. Any other shape → "Nothing was
  changed: ..." and a full rollback. Marker `/* tb-admin-guard */` makes
  re-runs skip guarded functions.
- `get_site_stats`, `get_site_stats_counts`, `get_site_stats_daily`,
  `purge_site_events`: non-admin → 'forbidden' (42501).
  `can_access_admin_stats`: non-admin → false. EXECUTE: not PUBLIC/anon;
  authenticated + service_role.
- `bump_update_signal`, `bump_content_version`: allowed inside a trigger
  (`pg_trigger_depth() > 0`), for `is_admin()`, or for callers that are
  not anon/authenticated (SQL editor, cron, service_role). The trigger
  path deliberately doesn't rely on `is_admin()`: it reads the JWT, and
  SECURITY DEFINER doesn't change the JWT, so it isn't true for, e.g., a
  write made in the SQL editor.
- TRUNCATE / TRIGGER / REFERENCES revoked from anon and authenticated on
  every public table, and from postgres's default privileges for new
  tables. SELECT/INSERT/UPDATE/DELETE grants untouched.
- PGlite (scratchpad `pg/test-hardening-2.mjs`), run with a permissive
  and a strict `is_admin()`: all pass (admin Stats calls work; anon gets
  permission denied; signed-in non-admin gets forbidden; admin write,
  SQL-editor write and non-admin-JWT trigger all still bump; re-run
  safe; other SQL shapes work; a multi-statement body rolls everything
  back; CHECK block and audit file run).

### OPT-1 Product options rework (2026-12-25)
One commit, not pushed. SQL: `supabase/supabase-option-sets.sql` (additive,
re-runnable): `option_sets`, `option_set_values`, and `kind` /
`sort_order` / `option_set_id` on `product_option_groups`, `sort_order` /
`swatch` / `is_custom_text` on `product_option_values`; public read,
`is_admin()` writes, update-signal triggers, backfill of order and kind.
- **Admin, product form**: an "Options" section (scripts/admin-options.js):
  Flavour, Size, Colour toggles and "Add another option". Each option uses
  its own list or a saved set; list editor with extra price, up/down,
  remove; "Customers must choose" on by default; Colour adds an optional
  dot per choice and "Other colour (tell us)"; other options can allow
  several picks (with "up to"). Saved after the product (new products get
  their id first), only what changed is written. The old Options modal and
  card button are gone.
- **Admin, Options tab**: saved sets with "Used by N products"; editing a
  set changes every product using it; deleting a used set is refused with
  the product names (the database also refuses: ON DELETE RESTRICT).
- **Storefront**: one fieldset per option, native radios/checkboxes drawn
  as chips (keyboard and screen readers work), nothing preselected,
  colour dots, "Other colour" text field (60 characters, required when
  picked), live total, missing options named and focused. Built with
  createElement. Before the SQL has run, the older requests are used.
- **Cart**: entry shape kept; values may gain `text`, groups gain
  `position`. `configuration_key` adds `text` only when present, so old
  keys are byte-identical and old lines still merge. Cart and WhatsApp list
  one line per option in the product's order ("  Size: 8 inch (+₦5,000)").
  Cart validation re-prices choices and says "Price updated".
- **Fixed on the way**: two stray lines in admin.js's popup styles (from
  commit d9f36ff) threw `orderValue is not defined`, so every `showPopup`
  dialog in the admin silently answered "cancel".
- **Verified** against the mock (`options-check.mjs`): 51 checks with the
  SQL "run" (sets, product options, reorder, no writes when unchanged,
  legacy groups, validation, used-by and delete refusal, storefront at 360
  and 1366, keyboard, required, other text, totals, separate/merged lines,
  old cart entry, WhatsApp text, re-pricing) and 7 with it "not run"
  (storefront still works, admin says to run the SQL, product saves). CSP
  check on every page and admin tab: no problems.

### SEC-2 Admin auto sign-out (2026-12-25)
One commit, not pushed, no SQL. New file `scripts/admin-idle-logout.js`
(`TBAdminIdle`); the old in-tab 30-minute timer in admin.js is gone.
- **The limit is one constant**, `ADMIN_IDLE_TIMEOUT_MS` (15 min), at the
  top of the file. Also `ADMIN_IDLE_WARNING_MS` (60 s) and
  `ADMIN_MAX_SESSION_MS` (12 h, however active).
- **Activity** (mouse, keys, touch, scroll, wheel; one write per 5 s) goes
  to localStorage, so tabs share it. New keys only:
  `toke_bakes_admin_last_activity`, `toke_bakes_admin_session_started`,
  `toke_bakes_admin_signed_out_at` (other tabs follow a sign-out).
- **Checked** every second, on focus, visibilitychange, pageshow, the
  storage event, and on load before a saved session is restored (closed
  tab, sleeping laptop).
- **Warning** "Still there?" with a countdown; only its "Stay signed in"
  button keeps the session (a mouse brushing past does not).
- **Never mid-save**: while `adminActionLocks` is not empty the sign-out
  waits ("finishing your save") and happens right after.
- **Sign-out**: `POST /auth/v1/logout?scope=local` (awaited; other devices
  stay signed in), the usual `logoutAdmin()` clean-up, then the login
  screen says "You were signed out after 15 minutes of inactivity." (or
  "...after 12 hours"). The Log out button keeps the global sign-out and
  signs out every tab.
- **Verified** against the mock with Playwright's fake clock: 24 checks
  (reload after 16 idle minutes, warning + countdown + focus, Stay signed
  in, busy delay, 12 h, second tab follows idle and manual sign-out,
  reopened tab, local vs global scope in `/__log`, 360px warning), no
  console errors or CSP violations.

### SEC-1 Security round, part 1 (2026-12-24)
One commit, not pushed. No storage key, cart shape or content_version sync
changed; no policy loosened, `is_admin()` untouched.
- **Headers** in the new `vercel.json`: enforced CSP (`script-src 'self'`,
  styles keep `'unsafe-inline'`, only Google Fonts, cdnjs and the project's
  Supabase host allowed), `frame-ancestors 'none'` + X-Frame-Options,
  nosniff, Referrer-Policy, Permissions-Policy, HSTS; the admin also gets
  `X-Robots-Tag: noindex` and `no-store` (robots.txt no longer names it).
  `api/p.js` sends its own CSP with the sha256 of its redirect script.
- **Inline scripts moved out** (no hashes): `boot-theme.js` (head of the 5
  pages, `data-page="home"` on index), `boot-flash.js`, `boot-header.js`,
  `boot-heading.js`, `boot-cart.js`, `legacy-redirect.js` (target in
  `<html data-redirect>`), `admin-boot.js` (also the theme-preview image
  fallback, was `onerror`). The static hero name is `<html data-static-hero>`.
  JSON-LD stays inline. Each file sits exactly where its inline script was.
- **Code:** both `escapeHtml` escape quotes; order-page cart row and admin
  product cards built with createElement + listeners; hero `cta_link` checked
  on the storefront (https, /path or page.html only); SRI on Font Awesome.
- **SQL:** `log_site_event` allowlist, metadata filter and size cap,
  per-session rate guard; "Most loved" counts once per session;
  `bump_update_signal` / `bump_content_version` not callable by anon; hero
  link CHECK; bucket MIME/size limits; object listing admin-only; fixed
  search_path. Guards abort with no change if live signatures differ.
- **Verified:** CSP check on every page and admin tab at 360/1366: zero
  violations, console errors or failed requests (the old pages with the same
  header: many violations, so the check is real). SQL tested in PGlite, run
  twice. LCP/CLS A/B against the mock, old vs new: within run-to-run noise.

### P-4 Aesthetic polish after CAT-1 (2026-12-24)
Three commits, not pushed, no SQL. One new storage key,
`toke_bakes_header_links_v1` (nothing renamed or removed). Verified in the
local harness (mock Supabase, headless Chromium, Lighthouse mobile preset
against the mock with the host mapping checked in `/__log`).
- **First load.** index.html's early script marks category URLs
  (`html[data-heading-pending]`); an inline script after
  `#catalogue-heading` puts in the cached category name or a skeleton bar
  (`aria-busy`), never "All products". TBHeaderNav saves the links it
  draws with the PC layout and list width; an inline script after the
  header on every page with one (index, product, order, privacy, terms)
  draws them before script.js runs. No saved copy:
  `html[data-header-links="pending"]` keeps the phone menu button's slot,
  a placeholder pill holds the links' place on PC, and the links fade in
  once the menu, `TBCategories.settled()` and the site settings are all
  known (6 s fallback). Product page: the skeleton holds the screen below
  the header and has a breadcrumb line.
- **CLS (mock).** Lighthouse mobile: category 0.002 -> 0.001, product
  0.120 -> 0.000. Category page at 1024px (header links on a second row):
  first visit 0.28 -> 0.035, repeat 0.20 -> 0. A small shift while the
  stylesheet and logo settle (about 0.03 at 1024px) was there before.
- **Empty cart.** Redrawn SVG (open box, ribbon and bow, frosted cupcake
  with cherry, sprinkles); token colours mixed with `--background`, checked
  in all six themes; same canvas, label and one-time bob.
- **Admin.** Categories rows: text buttons 40px like the round buttons,
  actions centred and right-aligned on phones (as Menu / Home page tabs).

### CAT-1 Categories as records + menu editor (2026-12-24)
Three commits (SQL, admin, storefront), not pushed. No storage key renamed
or removed (one new key, `toke_bakes_categories_cache_v1`), cart entry
shape, `configuration_key` and the content_version sync unchanged, no
existing policy or `is_admin()` touched. Verified in the local harness
(stateful mock Supabase with "SQL run" and "SQL not run" modes, headless
Chromium, 360-1920px, two themes) and the SQL in PGlite (run twice).
- **SQL the owner runs: `supabase/supabase-categories.sql`, AFTER the
  push is live** (whole file, Supabase SQL editor; additive, re-runnable).
  The new code works without it. Run before the push, the old deployed
  code would lose the saved home-row layout (keys become ids) and its
  product form would not keep the links.
- **Data.** `categories` (name, unique lowercase slug, sort_order,
  optional description), `product_categories` (many per product,
  cascade), `menu_items.main_category_id` (ON DELETE SET NULL; the old
  `category` text stays, filled with the main name on save),
  `site_settings.nav_menu` (`{"v":1,"items":[{type: deals | category (id)
  | link (label, internal href), visible}]}`). RLS: public read, writes
  `is_admin()`. Statement triggers on both tables call
  `touch_update_signal('menu')`, so open pages redraw.
- **Backfill.** One category per distinct folded text value; slug = the
  old folded key, so `?category=cakes` keeps working. Products with
  NULL/empty/blank text are skipped (no category, no link, no main); the
  admin lists them under "Products without a category", and the
  storefront still shows them in Browse all and search. Saved home keys
  `category:<slug>` become `category:<id>`; nav_menu is seeded (Deals +
  categories with available products) only if empty.
- **Admin.** Categories tab (create with generated link name, rename keeps
  the link, "Change link..." warns, reorder, add/remove products with
  main reassignment and "only category" refusal, delete asks where
  products go and cleans nav_menu + home rows). Menu tab (Deals,
  category, internal link; show/hide, reorder, remove, preview; new
  categories are never added on their own). Product form: tick
  categories + required main. Home page tab keyed by id.
- **Storefront.** `window.TBCategories` store (cached, `tb:categories`
  event); normalized items carry `category_keys`, `main_category_key`,
  `main_category_name`. Header/phone menu follow nav_menu (hidden,
  empty categories, Deals with nothing on sale and unknown ids skipped);
  rows per category; `?category=` lists every linked product, shows the
  description, and an unknown slug gets a "Category not found" box with
  the menu's categories; cards and breadcrumbs use the main category;
  search matches any category name; "You might also like" prefers the
  main category, then any shared one.
- **SQL not run** (categories 404): everything as before; the only extra
  request is one `GET /rest/v1/categories` (404), cached for an hour.

### R-1 Announcement, Home page tab, cart, PWA out, header, refresh, PageSpeed (2026-12-24)
One commit per part from 544b912, not pushed. No storage key renamed
or removed, cart entry shape, `configuration_key` and the content_version
sync unchanged, no policy touched. Everything verified in the local
harness (mock Supabase + headless Chromium); production was only read.
- **SQL the owner runs** (Supabase SQL editor, whole file, any time; both
  additive and re-runnable; code works before and after):
  `supabase/supabase-home-sections.sql` before saving the admin "Home
  page" tab; `supabase/supabase-menu-image-thumb.sql` before uploading
  products or pressing "Make small copies for existing products".
- **Part 1, announcement bar.** Causes found: a dismissal remembered text
  + link only, so a dismissed bar stayed hidden after its end date
  changed; the admin's `datetime-local` saved the time of saving, so "26
  Dec" ended at 10:05 Lagos time; any 4xx (400/401/403) from site_settings
  was treated as "table missing" and wiped the bar and its cache; the old
  SW could answer with a stale cached settings row. Fixes: `ends_at` means
  the end of that day in Africa/Lagos (fixed UTC+1); the admin field is a
  date and saves `<date>T23:59:59.999+01:00`; new key
  `toke_bakes_flash_bar_dismissed_v2` = hash of text + link + Lagos end
  date (the old key is still read and migrated once, never removed); only
  404 / PGRST205 / 42P01 mean missing; `select=*`.
- **Part 2, Home page tab.** `site_settings.home_sections` (jsonb, layout
  only: per row key, visible, title, limit 4-12). `window.TBHomeLayout`
  in script.js; renderHome applies it over the default rows; categories
  not in the saved list are appended, shown. NULL = the old layout (DOM
  identical to before). Saving bumps content sync, open shops redraw.
- **Part 3, cart page.** Empty state (SVG in tokens, owner copy, "Browse
  cakes", "See what's popular" scrolls to a Most loved row under it, no
  send button), filled heading "Your treats", button "Send order on
  WhatsApp". Cart logic and the WhatsApp URL byte-identical (checked).
  `pickMostLovedItems` shared with the home row.
- **Part 4, PWA removed.** manifest.json, sw-register.js, the install UI
  and manifest-only icons deleted; service-worker.js is a retirement stub
  (see section 5); "new version is ready" toast gone, content-sync toast
  kept. Old-SW browser checked: caches and registration gone, at most one
  reload, fresh files after.
- **Part 5, header.** `window.TBScrollFrame`: one passive scroll listener,
  position read once per rAF, header and scroll thumb subscribe; header
  measuring moved off the scroll path; header transitions transform /
  opacity only. Scroll handler time per 120 events (median of 3): touch
  1024 440->153 ms, 1366 418->127, 1920 355->139, 390 262->116; mouse
  1024 387->90, 1366 244->108, 1920 335->117. CLS 0, forced layouts 0,
  switch points unchanged, no strip at the right edge.
- **Part 6, global refresh.** strict mode in
  `ensureContentVersionAfterWrite` confirms the bump on the server (the
  button used to report success with a made-up local version); 5 s
  "Sent" cooldown; storefront toast at most once per 10 s. Checked: double
  press = one bump; home, product, cart and category tabs refreshed in
  27-28 s without reload, one toast each; forced failure is reported.
- **Part 7.** 7a fonts `<link>` in every head instead of the `@import`,
  logo preloads removed. 7b static preload of the first slide
  (festive-mobile / festive-desktop; since the R-1 follow-up a static
  `<picture>` in index.html instead of preload links, update when the first slide changes;
  shipped hero art has no `?cv=`), fallback hero copy hidden until the
  slide text is in (4 s cap). 7c `menu_items.image_thumb`: admin makes a
  480px WebP under `thumbs/` on upload + a backfill button; cards use it
  via srcset (full photo for sharp screens), product page and cart keep
  the original. 7d Lighthouse accessibility 87-92 -> 100 on home,
  product, cart, category (dialog element/name, inert chat panel, 24px
  dot targets).
- **Part 7e, cart layout.** order.html picks empty/filled with a small
  inline script before first paint (reads `toke_bakes_cart_v1` only) and
  holds the Most loved row's space with the home skeleton row. Real
  browser, 412px, 4x CPU: cart CLS 0.04 (the announcement bar insert,
  same as before), no footer shift from the row; home 0.19-0.27 -> 0.167
  (hero text jump gone).
- **Lighthouse mobile, median of 3, local mock** (this machine's CPU is
  slow: absolute scores are low, compare before/after only):
  | page | score | FCP | LCP | TBT | SI |
  |---|---|---|---|---|---|
  | home | 32 -> 32 | 3.21 -> 2.86 s | 6.17 -> 6.54 s | 13.9 -> 7.9 s | 10.5 -> 9.1 s |
  | product | 32 -> 36 | 3.09 -> 2.75 s | 7.63 -> 6.50 s | 6.5 -> 4.6 s | 7.2 -> 5.9 s |
  | cart | 42 -> 41 | 3.08 -> 2.75 s | 5.52 -> 5.87 s | 3.9 -> 4.4 s | 4.5 -> 4.7 s |
  Home LCP is the first slide image: its load delay fell 4.8 s -> 0.5 s
  (preload), but it now waits on carousel.js creating the slide (render
  delay). Next step if wanted: the first slide's `<img>` in the HTML.
  Cards will shrink further once the thumbnail SQL runs and the backfill
  is pressed (the mock had no thumbnails in these runs).
- **Harness bug found (R-1):** `lighthouse --chrome-flags` splits on
  spaces and dropped the host-resolver MAP rules, so earlier Lighthouse
  runs (C-1: 2026-12-23 23:53Z-00:03Z and 2026-12-24 10:28-10:43Z, 27
  loads; R-1: 2026-12-24 13:11-13:34Z, 26 loads) loaded the pages against
  PRODUCTION Supabase: anon reads plus `page_view` / `menu_view` /
  `product_view` rows in site_events (no clicks, so no `add_to_cart` /
  `order_now`: "Most loved" is unaffected). C-1's Lighthouse numbers were
  therefore measured with live data. Fixed runner: start Chrome with the
  rules and run `lighthouse --port`; verify via the mock's `/__log`.
  Cleanup: `supabase/supabase-cleanup-lighthouse-events.sql` (owner runs
  it; count first, guarded delete).
- **Follow-up before push (2026-12-24, commits 02fa2b7..39c847d):**
  - Phone right-edge strip: the global `::-webkit-scrollbar { width }`
    turns Android Chromium's overlay scrollbar into a classic 10px one,
    and `scrollbar-gutter: stable` then reserved it. Both (and the custom
    track/thumb) are now inside `(hover: hover) and (pointer: fine)`.
    Touch: gutter 0 at 360/390/430 on home, category, product, cart.
    (DevTools' `mobile: true` emulation hides the root scrollbar: measure
    with a touch pointer via blink-settings + `OverlayScrollbar`.)
  - Cream sheet peeking: the product configurator panel, closed by
    transform only, with an upward shadow. Closed now = `visibility:
    hidden` (after the slide), `inert`, `aria-hidden`, and translated by
    100% + 4rem + the safe area.
  - Phone slim bar shows the compact logo (same size and 16px inset as
    the normal phone header).
  - Hero: first slide is static in index.html (`[data-static-slide]`,
    `<picture>`, fetchpriority high, 1920x1080); carousel.js adopts the
    same `<img>` node. Mock LCP first visit 390px 2.53 -> 0.64 s, 1366px
    2.77 -> 1.03 s; phones fetch only the -mobile file.
  - Layout shift: an inline script before `<header>` draws the
    announcement from `toke_bakes_flash_bar_early` (snapshot script.js
    keeps) before the first paint; a bar that arrives after the first
    paint (first visit) floats bottom-left instead of pushing the page.
    The home skeleton row sits inside the rows list and matches the real
    row within 2-5px at 360-1920. Mock 412px 4x CPU first visit: home CLS
    0.168 -> 0.001, cart 0.040 -> 0.001; slow-network repeat home 0.045 ->
    0. Left as is: the product page's footer settles as the product loads
    (0.04-0.05, was 0.08-0.22).

### P-3 Visible polish (2026-12-24, SW v73)
Deliberate visible changes, separate from C-1 (whose diff is zero). No SQL.
No storage key, cart shape, `configuration_key` or sync change.
- **Header gap (PC, 769px+).** `.brand-home` gets
  `margin-right: calc(max(var(--page-gutter), 2rem) - 0.75rem)`, so with
  `.header-inner`'s 0.75rem gap the logo is 32px from the category links
  (inline) or from the search (second-row layout). TBHeaderNav's
  `measure()` counts that margin in the brand width, so the inline/row
  switch point moves with it.
- **Category pill.** New token `--header-cats-pill-bg: rgba(0,0,0,0.25)`
  (style.css :root; themes may redefine it) replaces the band-green mix.
  One pill (2px padding, `--radius-pill`) behind the links on the hero, the
  solid band and the slim bar; the 6px backdrop blur stays on the hero
  only. White links measured 8.6:1 or more over every slide pixel behind
  them at 1024/1366/1920 (deals art is the lightest; 5.8:1 hovered), 16:1
  on the band, 10.4:1 over a white photo under the hero wash.
- **Desktop scrollbar.** With `(hover: hover) and (pointer: fine)` the
  storefront pages (`html[data-page-header]`; the admin keeps its own)
  hide the window's scrollbar (`scrollbar-width: none` +
  `::-webkit-scrollbar { display: none }` on html and body). The
  scrollbar-track green strip (`paintGutter`, `measureBand`,
  `measureSlimBar`, `--tb-gutter-*`, `body::-webkit-scrollbar-track`
  gradient) is gone. `window.TBScrollThumb` (script.js, "PAGE SCROLLBAR")
  draws `#tb-scroll-thumb` (aria-hidden, appended to body, outside the SPA
  regions, z-index 1500: over the header, under the cart sheet and menu):
  a 6px thumb from `--text`/`--background` that fades in while the window
  scrolls and out 1s after, shows when the pointer is within 16px of the
  right edge, widens to 10px on hover/drag; drag moves the page, a press
  above/below the thumb pages that way (87.5% of the viewport). It never
  handles wheel, keys or touch. Sized from `scrollHeight` on scroll (rAF),
  resize, pageshow, spa:navigated and a ResizeObserver on body; hidden
  under `body.tb-menu-open` / `tb-search-open`. Reduced motion: no fades.
  Phones/touch: CSS keeps it off and the system overlay scrollbar stays.
  Inner scrollers keep their own rules. Page width on desktop grows by the
  old 10px gutter.
- **Card add icon.** `cartPlusIcon()` returns the owner's Font Awesome Free
  v7.3.1 "cart-plus" (viewBox 0 0 640 640, path in `CART_PLUS_ICON_PATH`,
  licence kept as a comment node, `fill="currentColor"`, aria-hidden,
  focusable=false), built with createElementNS. 26px in the 38px button
  (product-card.css). Button size, tokens and aria-label unchanged. The
  "+" is now `currentColor` like the cart (single path), no longer
  `--action-secondary`.
- **Checks** (local harness, Chromium with a mouse pointer forced): wheel,
  PgUp/PgDn/Space/arrows/Home/End land on the same offsets as P-2/C-1;
  slim-bar switch point (400/458/580px at 1024/1366/1920) and Back scroll
  restore (1500) unchanged; phone menu lock on a narrow mouse window still
  holds the page and hides the thumb; swipe rows still scroll sideways
  without moving the page; drag/track press/edge reveal/fade work; flows
  (cart, WhatsApp URL, options, SPA, sync, admin) unchanged. Firefox not
  tested (no Firefox on the build machine): it gets the same
  `scrollbar-width: none` and the same thumb.

### C-1 Cleanup + performance (2026-12-24, commits e67c749..7599d90)
Owner brief: no visible or behavioural change for customers or the admin.
No SQL. No storage key, cart shape, `configuration_key` or content_version
sync change. The SW_VERSION bump is shared with P-3 (one bump per round).
- **1/5 dead CSS** (e67c749): rules whose selectors no page or script
  produces (`#featured-container`, `.featured-grid`, `.storefront-featured`,
  `.item-card-price`, `#cart-message`, `#order-via-gmail`, `.eyebrow`,
  `.section-copy`/`.section-title`, `.brand-name`, `.add-cart`,
  `.order-now`, `.hero-logo`, `#sync-status-indicator.updated`); admin.css
  `.admin-discount-preview`, `#themes-loading.loading-active`,
  `#themes-empty-state.empty-active`, `.show-overlay`; unused tokens
  (`--accent` in every theme, `--bg-/--text-primary/-secondary`,
  `--radius-sm`, `--accent-glow`, `--secondary-soft`, Ramadan's
  `--primary-stop-1/2`, `--primary-gradient`, `--accent-gradient`,
  `--bg-gradient`); `#loader img` / `img.hero-logo` in the inline
  `#logo-critical` style of order/product/privacy/terms (no `#loader` there).
- **2/5 dead JS** (9706484): the storefront card's `featured` context
  (owner OK: featured items are gone; this reverses the P-1 keep note),
  `useSupabase`, `shouldUseConservativePerfMode`, `BUSINESS_PHONE_E164`,
  `BUSINESS_EMAIL`, `primeOrderPayloadFromCart`, the unused Gmail body built
  on every order summary; admin Featured CRUD (`renderFeaturedItems`,
  `save/edit/deleteFeaturedItem`, `populateFeaturedMenuSelect`,
  `resetFeaturedForm`: its form no longer exists, and it returned before
  doing anything) and `generateSessionToken`. Kept: featured stats,
  export/import of `featured_items`, the `featured` sync type, endpoint
  maps. carousel.js's `fetchWithTimeout` is now `carouselFetchWithTimeout`
  (script.js's same-named global silently replaced it).
- **3/5 duplicate requests** (8cb6855): ThemeManager no longer fetches the
  active theme twice at start (init + `setupThemeAutoUpdate`), and
  focus + visibilitychange on a tab return share one check
  (`checkOnTabReturn`, one promise reused for 2s). Option groups and values
  come in one PostgREST embed
  (`product_option_groups?select=...,product_option_values(...)`,
  `fetchMenuOptionRows`), flattened back into the same arrays, so the
  `toke_bakes_menu_options_cache_v1` shape is unchanged; a 400 falls back
  to the two requests. The relationship was confirmed with one read-only
  production GET (HTTP 200). The product page takes its row from the full
  menu (the same request the header links need) and fetches the single row
  only for an item not in it (`fetchMenuItemForPage`). The default theme
  link is `styles/style.css` with no `?v=`, the same URL as the base link,
  so the browser reuses the sheet (inline head bootstraps + `applyTheme`);
  seasonal themes keep `?v=`.
- **4/5 admin images** (93cc527): the six Themes-tab previews have
  width/height, `loading="lazy"`, `decoding="async"`.
- **5/5 precache + hints** (7599d90): `icon-192.png`, `icon-512.png`
  (byte copies of the -v3 files nothing links) and `icon-512-v3.png` left
  PRECACHE_URLS; the files stay on the server. Preconnects to
  fonts.googleapis.com / fonts.gstatic.com on the five public pages and the
  admin.
- **Verification** (local harness, section 8: mock Supabase, nothing
  reached production). Screenshots of home, search, category, product,
  cart, privacy x 360/390/768/1024/1366/1920 x 6 themes (570), base
  8299c25 vs 7599d90. The pixel diffs that showed up were harness noise:
  a theme clash from a parallel test, 1px footer snapping (the base
  against itself shows the same on 59 of 239 re-shots) and the old
  scrollbar-track band's timing race at 768px. Proof for every page that
  differed (75 page/width/theme cases): every element's box (to 0.001px),
  text, and computed style incl. `::before`/`::after` (custom properties
  excluded, since unused tokens were deleted) are identical. Only the
  auto-numbered `product-row-track-N` ids come out in another order
  ("Most loved" is drawn earlier). Scripted flows (cart, options,
  WhatsApp URL byte-for-byte, list pages, SPA hops and Back, content sync,
  admin tabs) match; only request counts changed.
- **Numbers, base 8299c25 -> 7599d90.**
  Requests (harness flows, cold, fresh storage): home 62 -> 55, product
  47 -> 40, cart 29 -> 26, privacy 29 -> 27, tab return 4 -> 3, admin first
  load 49 -> 39 and 1.34 MB -> 0.57 MB (previews wait for the tab). SW
  precache 1423 KB -> 854 KB raw per install/update. gzip: style.css
  29.7 -> 27.9 KB, admin.js 57.7 -> 55.8 KB, script.js 78.2 -> 78.1 KB.
  Lighthouse 12.8 mobile preset, local mock, median of 3 (2-core machine,
  timings noisy; transfer depends on how many lazy images land before the
  trace ends):

  | Page | Score | LCP | TBT | Requests |
  |---|---|---|---|---|
  | home | 35 -> 30 | 6.47 -> 6.74 s | 7412 -> 5541 ms | 90 -> 76 |
  | product | 35 -> 39 | 8.29 -> 6.32 s | 2063 -> 2217 ms | 55 -> 41 |
  | cart | 33 -> 53 | 6.45 -> 4.34 s | 4145 -> 894 ms | 40 -> 29 |

### P-2 Polish 2 (2026-12-23, SW v72)
No SQL. No storage key, cart shape, `configuration_key` or sync change.
- **"Most loved" flicker.** On a visit's first home load the row was drawn
  in the fallback order (deals, then display order) and redrawn a moment
  later when `get_popular_items` answered. Now: script.js asks for the
  ranking as soon as it runs on the home view (alongside the menu request,
  not after the rows are drawn). `renderHome` leaves the static skeleton
  row (`[data-home-skeleton]`) in the "Most loved" slot and draws the other
  rows below it until the ranking settles (found or failed) or
  `MOST_LOVED_WAIT_MS` (1500ms) passes (`startMostLovedWait`), then draws
  the row once. The ranking cached for the visit (`toke_bakes_popular_v1`)
  makes later home loads draw it at once. A ranking that arrives after the
  1.5s cap does **not** redraw the home row (the onChange handler now only
  redraws the results page's "Most loved" row); the next home render uses
  it. A content-sync re-render after that could still reorder the row.
- **Row scrollbars.** `.product-row-track` had `scrollbar-width: thin`,
  hidden only at 769px+ once the prev/next buttons existed, so a narrow
  desktop window (≤768px, classic scrollbars) showed a scrollbar under every
  row. Now `scrollbar-width: none` + `::-webkit-scrollbar { display: none }`
  on every track at every width (home rows, "You might also like", search
  rows). Swipe, wheel/trackpad, shift+wheel, keyboard and the buttons still
  scroll.
- **Check before pushing** (not done here, no browser on the machine):
  first visit in a fresh tab (sessionStorage empty) with a slow network,
  the skeleton stays in the top slot and the row appears once; with the RPC
  failing, the fallback row appears once; a narrow Chrome window shows no
  row scrollbar and the rows still scroll by trackpad/shift+wheel.

### P Final polish (2026-12-23, SW v71)
No SQL. No storage key, cart shape, `configuration_key` or sync change.
- **The window scrolls.** Before, `html, body { height: 100%;
  overflow-x: hidden }` made `<body>` the scroller, so the browser's own
  scrollbar never appeared and `window.scrollY` was always 0. Now
  `html { min-height: 100%; overflow-x: hidden; scrollbar-gutter: stable }`
  and `body { min-height: 100%; overflow-x: clip }`. `clip`, not `hidden`,
  on body: `hidden` would make body a scroll container again. The scroll
  helpers (`getPageScrollTop`, `SPAManager.getPageScroll` /
  `restorePageScroll` / `resetPageScroll`) already read the largest of
  body/html/window and write all of them, so they did not change; the
  restore now keeps retrying for up to 5s (was 2s) while a swapped page
  fills in.
- **Scrollbar.** Still thin and quiet: the webkit rules (Chrome, Edge,
  Safari) with a solid thumb (`color-mix` of `--text` into
  `--background`, 24%, 42% on hover), and `scrollbar-width: thin` +
  `scrollbar-color` only where `::-webkit-scrollbar` is unsupported
  (Firefox). Don't put `scrollbar-color` on html/body for Chrome too:
  it is inherited, and Chrome drops the webkit rules on any element that
  sets it. Only `body::-webkit-scrollbar*` (or the bare selector) styles
  the window scrollbar; `html::` / `:root::` don't.
- **Green beside the header.** A classic scrollbar can't have content
  under it, and the gutter shows only the root background colour, never
  an image. So `body::-webkit-scrollbar-track` paints a gradient from three
  custom properties, `--tb-gutter-slim/-top/-bottom` on `<html>`, set by
  `paintGutter()` in TBHomeHeader (script.js): green (`--brand-deep`)
  beside the slim bar and beside the header/hero band, transparent below.
  It runs on scroll/resize and only writes when the values change; it
  clears them where scrollbars take no space (phones, overlay
  scrollbars). Beside a hero slide the gutter is brand green, not the
  slide's colour. Overlay scrollbars (phones, Firefox on Linux/macOS
  defaults) float over the page and need none of this.
- **Scroll locks** moved to `<html>`: `html:has(> body.tb-menu-open)` and
  `html:has(> body.tb-search-open)` set `overflow: hidden`
  (`scrollbar-gutter: stable` keeps the width, so nothing jumps). While
  the phone menu is open the gutter is painted `--brand-deep` too, so the
  panel (which ends at the gutter) reaches the edge. Checked with real
  touch swipes (Chromium, raw touch events) and wheel scrolling
  (Firefox): the page behind doesn't move and closing returns to the
  exact spot, so the position:fixed body lock was not needed.
- **Strip under the header** (non-home pages): the second `body {}` rule
  painted two hardcoded radial gradients that showed in the 18px gap
  between the header and `<main>`. Body is now flat `var(--background)`.
- **Removed (dead):** the storefront featured-row loader in script.js
  (`loadFeaturedItems`, `renderFeaturedItems`, `resolveFeaturedMenuLinks`,
  `normalizeFeaturedItem(s)`, `buildFeaturedQuery`, `isFeaturedActive`,
  `setFeaturedSectionVisible`, `showFeaturedEmptyState`, `todayISO`,
  `normalizeDateOnly`) and `featured-container` from the SPA/content lists;
  the `featured` sync change type is still accepted (a no-op), and the
  featured cache cleanup keys, `API_ENDPOINTS.FEATURED` and the card's
  `featured` context are kept (the card context was removed in C-1, owner
  OK). The hero scroll effect
  (`initHomeScrollEffect` and helpers, `--tb-hero-scroll-shift`) went
  too: it read `window.scrollY`, so it never ran, and would have switched
  on with window scrolling. 92 unused card colour token declarations went
  from style.css and the five theme files (`--tb-card-accent-*`,
  `--tb-card-img-bg-start/-end`, `--tb-card-img-border`, `--tb-card-ink`,
  `--tb-card-pill-text`, `--tb-product-badge-text`,
  `--tb-product-card-shadow(-hover)`, `--tb-product-chip-dark`,
  `--tb-product-discount-start/-end`, `--tb-product-frame-bg`,
  `--tb-product-now`, `--tb-product-title`, `--tb-product-was`,
  `--bg-card`); each was grepped first. Still dead but left: the
  `#featured-container` / `.featured-grid` CSS selectors in style.css
  (many share rules with live selectors).
- **Phone header order:** logo left; search, cart, menu (hamburger) right.
  The menu button moved after the cart inside `.navbar` on all 5 pages
  (DOM order = visual = tab order); its glyph sits on the right gutter
  (`margin-right: -10px`, -6px under 360px). An old `.cart-link
  { order: 2 }` phone rule was removed. The panel opens from the right
  (`right: 0`, `translateX(100%)`). Checked at 320/360/390/430 on the hero,
  the slim bar (no logo there, as before) and the solid header.
- **Card price + add button (product-card.css):** the price takes the room
  the button leaves (`flex: 1 1 auto; min-width: 0`); each figure is
  `white-space: nowrap` (beats the injected `overflow-wrap: anywhere`), so
  "₦85,000" never splits, and on a deal that doesn't fit beside the button
  the struck price wraps under the new one. The button is 38px visible on
  phones and PC (was 44/46) with a `::before` (inset -3px) for a 44px tap
  area, and shows a cart-with-"+" glyph (`cartPlusIcon()` in script.js,
  inline SVG: strokes and badge `currentColor`, the "+" in the button's
  `--action-secondary`). aria-label, hover reveal on PC and always-shown on
  touch unchanged. Checked with ₦85,000 (was ₦95,000), ₦80,000, ₦35,000
  (was ₦42,000), ₦15,000 (was ₦18,000) in rows, grids, deals and "You
  might also like" at 360-1920 in all six themes.
- **Firefox:** checked in headless Firefox 155 via geckodriver with
  `scripts/config.js` swapped for a local Supabase mock (nothing reached
  production). Headless Firefox won't size a window under 500px, so 360
  and 390 ran in a same-origin iframe of that width. Covered: no sideways
  scroll, window scrolling, thin scrollbar, phone header order and card
  price/button on home, category, results, product, cart and privacy at
  360/390/768 and on home/product/cart/privacy at 1366; Back restoring
  scroll at 768 and 1366; menu and search open/close with the lock at 768.
  Not covered in Firefox (the test machine ran out of memory): 1024 and
  1920, Back at 360/390.

### S Search redesign: suggestions + results page (2026-12-23, SW v70)
No SQL. No storage key, cart shape or sync change. Owner spec of
2026-12-23 (both stages in one round); it replaces the "Search redesign"
plan in section 2 where they differ (see "Differences" below).
- **Header markup** (all 5 pages, identical): the form now holds
  `.header-search-bar` (label, icon, input, clear, close) and
  `.header-search-panel[data-header-search-panel]` with
  `p[data-header-search-empty]` and `ul#site-search-listbox[role=listbox]`,
  plus a polite `role=status` line. The input is `role="combobox"`,
  `aria-autocomplete="list"`, `aria-controls="site-search-listbox"`.
- **`window.TBSearchSuggest`** (script.js, "HEADER SEARCH SUGGESTIONS",
  replaces the V-A1 overlay IIFE): 150ms debounce, from the first letter,
  over `readMenuItemsSnapshot()` (the menu already loaded; on a page with no
  cached menu it calls `getMenuItems()` once). Up to 6 products (48px
  thumbnail, name, category, price via `formatNairaValue`), matching
  categories ("Categories" group), then "See all results for 'x'". No match:
  "No products match 'x'" and every category as a link. Arrow keys move
  `aria-activedescendant` (past either end returns to the field; Up from the
  field goes to the last), Enter opens the highlighted option or submits,
  Escape closes. Status line: "N products found…" / "No products match…".
  Options are `a[role=option][tabindex=-1]` so a modified click still opens
  a new tab. Content sync: `getMenuItems` calls `TBSearchSuggest.refresh()`,
  which redraws an open panel.
- **Matching:** `TBStorefront.searchItems(items, query, limit)`, the 4b
  matcher and ranking (title word-start 1, title substring 4+ chars 2,
  category/tag 3, description 4; ties keep display order), so suggestions
  and the results page always agree. Categories match when every word
  matches the label or key.
- **PC:** the panel hangs under the field (opaque: `--surface` laid on
  `--background`, since `--surface` is translucent and the hero photo
  showed through), works in the band, over the hero and in the slim bar.
  It folds on Escape, outside click, or focus leaving the form.
- **Phones (<=768px):** the search icon opens the form as a full-screen
  view (`.header-inner.is-search-open`, `body.tb-search-open`), green bar on
  top, suggestions below on `--background`; everything behind is `inert`,
  the chat widget hidden. Opening pushes a same-URL history entry
  (`history.state.tbSearchView`); Back closes the view (a capture-phase
  popstate listener stops SPAManager's, plus a `spa:sameroute` claim as a
  fallback). Closing any other way (close button, Escape, picking something,
  Enter) first does `history.back()` and waits for that popstate before
  navigating, so Back never lands on a closed search view.
- **Results page** (`?q=`): heading "Results for 'x'", "N products", the
  grid with the 4b description snippets, title "Results for 'x' | Toke
  Bakes", the field shows the query. Pushed (its own history entry), in
  place on the storefront (`TBStorefront.openUrl` → `routeInPlace`) or
  through SPAManager from other pages. No matches: "No products match 'x'."
  plus a hint, then a "Most loved" row (same picks as home), then the
  existing "Ask about a custom order" WhatsApp prompt (kept).
- **Behaviour changes:** typing no longer filters the home page or writes
  the URL; the × clears the field only (the page stays). Active-filter pills
  only show for old `?q=&category=` / `?q=&view=specials` links.
  `search_no_results` is now logged from the results page only (no longer
  from typing on the storefront).
- **Differences from the section 2 plan:** categories are offered in the
  panel; phones get a full-screen view instead of a panel under the overlay
  field; no "Recent searches"; no price filter (owner: not yet).
- **Checked** with Supabase fully mocked (scratchpad search.js, scon.js,
  slimprobe.js; home.js, rowmode.js, cart.js, sync.js regressions), nothing
  reaching production: 360, 390, 768, 1024, 1366, 1920. Typing (first
  letter, word-start ranking, accents, tags/description), keyboard, a
  search with matches, one with only a description match (snippet), one
  with none (message + Most loved), category suggestion, Back through
  results pages, Back from a product opened from results (same scroll) and
  from one opened from a suggestion, phone Back/close/Escape, slim bar,
  content sync updating open suggestions, suggestions + Enter from the order
  and product pages. Suggestion text ≥5:1 in all six themes (highlighted
  rows included).

### H-1 Home layout + header categories + automatic "Most loved" (2026-12-23, SW v69)
Every section is a view over `menu_items`; no new product lists.
- **SQL: `supabase-popular-items.sql`** (repo root; move it to
  supabase/applied/ once run). Run it **before** the push. One read-only
  function, `public.get_popular_items()` → `(item_id uuid, score integer)`:
  last 30 days of `site_events`, `order_now` = 3, `add_to_cart` = 1, per
  `metadata->>'item_id'`, joined to `menu_items` (exists and
  `is_available`), top 8. SECURITY DEFINER, `search_path = public, pg_temp`,
  STABLE, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO anon, authenticated`.
  Only ids and scores leave it. No table, column or RLS change. Until it
  exists the RPC 404s and the storefront uses the fallback below.
- **`window.TBPopular`** (script.js): one POST to the RPC per visit, cached
  in sessionStorage `toke_bakes_popular_v1` (`{ids, at}`); a failure is
  remembered for the visit (no retry loop). `getIds / load / onChange /
  isSettled`.
- **"Most loved" fill** (`getMostLovedEntries`): ranked ids that are still
  in the menu, then on-sale products, then display order, no duplicates, at
  most 8. Content sync re-renders it (menu change → `setItems` → home rows);
  the ranking itself is not re-fetched within a visit.
- **Admin:** "Most loved" checkbox (`#menu-featured`) and the list badge
  removed; saves no longer send `is_featured` (the column is kept, unused).
  `supabase/applied/supabase-most-loved.sql` is no longer needed by the code.
  Nothing else in the admin changed.
- **Shop views** (index.html): `html[data-shop-view]` = `home` (no `q`,
  `category`, `view`) or `list`. An inline head script sets it before first
  paint, plus `data-page-header="band"` on list pages (solid header, no hero).
  `shopViewForUrl` / `setShopViewAttributes` keep it right after SPA swaps
  (`spa:swapped`, new event from spa-manager's `updatePage`) and in-place
  routes. Home shows the hero + `[data-home-rows]`; list shows the catalogue
  (heading, "N products", full grid). Chips row removed from index.html; the
  "Shop all" heading and the home grid are gone; the old featured section is
  removed (its loader now returns early, dead code).
- **Home rows** (`renderHome`): "Most loved", one row per category that has
  products (category order = `buildCategories`: count desc, then label), then
  "Deals" when anything is on sale. Each row: heading, "See all" (+ sr-only
  "cakes"), up to 8 cards. Keyed sections (`data-home-row`) so content sync
  updates in place. Rows reuse `createProductRow` / `enhanceProductRow`:
  phones swipe with scroll snap and a partly visible next card; 769+ shows
  3, 1024+ shows 4, with "Scroll cakes left/right" buttons hidden when all
  fit and disabled at the ends. "Browse all products" → `?view=all`.
- **List URLs:** `?category=x`, `?view=specials` (no deals → falls back to
  all), `?view=all` (new), `?q=`. Document title "<heading> | Toke Bakes".
  Hero "Shop now" now links to `?view=all`. A capture-phase router
  (`routeInPlace`) handles any same-page shop link: it saves the scroll in
  `history.state.tbScroll`, pushes the URL, renders, scrolls to top. Back /
  Forward (`spa:sameroute`, and spa-manager's popstate across pages) restore
  that scroll; `SPAManager.restorePageScroll(y, {waitForContent})` retries for
  up to 2s and gives up on user input.
- **Header categories (`window.TBHeaderNav`)**, all 5 pages: Deals (when
  any) then the categories, built with textContent. From 769px the links
  sit between logo and cart beside the search; `measure()` sets
  `html[data-header-cats]` = `inline` when they fit with the search at
  ≥340px, else `row` (slim second row inside the green band, 48px, header
  128px). Slim bar: `data-header-cats-slim` = `inline` or `hide`. Active link:
  solid pill, `aria-current="page"`. Over the hero the link strip gets a
  `--brand-deep` wash (≥5.7:1 on every slide, even over white).
  Phones (≤768): `.header-menu-toggle` (44px, "Menu") opens
  `#header-menu-panel` (dialog, same links). Closes on link, close button,
  Escape, backdrop; Tab is trapped; the rest of the page is `inert` and the
  WhatsApp widget hidden while open; focus returns to the toggle.
- **Ramadan:** `--secondary-strong: #cf7005` and
  `--action-secondary: var(--secondary-strong)`; card + fill 3.21:1 against
  the card, + glyph 4.55:1 (was 2.91 fill).
- **Not changed, on purpose:** the slim bar still hides the logo (existing
  V-A2b behaviour; the spec said "logo, search and cart"). The 32px gap
  between header and content on band pages is existing site spacing.
- **Checked** with Supabase fully mocked (scratchpad home.js, rowmode.js,
  vb.js, cart.js, sync.js, adm3.js), nothing reaching production: 360, 390,
  768, 1024, 1280, 1366, 1920 with ranking data and with the RPC failing;
  header links on every hero slide, product/order/privacy/terms; phone menu
  keyboard; each category page, deals, all, search; hero link; Back from a
  category page and a product page; an admin edit and an admin add updating
  the open home page; all six themes for contrast (text ≥4.5, + fill ≥3.21;
  the Ramadan list heading is 3.04 at ≥24px, the existing heading colour).

### A-1 Admin round (2026-12-23, SW v68)
- **SQL first: `supabase-most-loved.sql`** (repo root; move it to
  supabase/applied/ once run). Adds `menu_items.is_featured boolean NOT NULL
  DEFAULT false` and, only when it creates the column, ticks every product
  linked from an active `featured_items` row (is_active not false, today
  within start/end dates). Additive and safe to re-run (a re-run never
  re-ticks a product the owner unticked). `featured_items` is kept, not
  dropped; RLS unchanged (the existing menu_items policies cover the
  column). Run it **before** the push: the storefront tolerates either
  order, but the admin checkbox can't save until the column exists.
- **Storefront featured row** reads `is_featured` from menu_items
  (`featuredRowsFromMenu` in script.js, available products only, menu
  order). If the column is missing (SQL not run) or the menu fetch fails it
  falls back to `featured_items` as before. Same cache key
  (`${API_ENDPOINTS.FEATURED}_data`) and heading. Sync: a tick is a menu_items
  write, so it bumps "menu", and `refreshAffectedContent("menu")` already
  reloads the menu then the featured row: the row updates without a reload
  (checked in the browser).
- **Admin:** Featured tab and pane removed; Products is the first and
  active tab (UI text only: data-tab, ids, tables and storage keys still say
  menu). Products form: "Most loved" checkbox (`#menu-featured`), sent with
  the 8a rule (sent when ticked or when the product was ticked, so unticking
  sends false and an untouched save of a never-ticked product leaves the
  column out). Products list: "Most loved" badge. Calories field gone (the
  column stays and is no longer sent, so stored values are kept). Content
  tab: Fact row section gone; the fact_* columns are no longer read or sent
  (their data stays). Stats: the real metrics and Daily Activity stay; the
  count cards and "State & Sync Debug" moved into a closed `<details
  class="dev-info">` "Developer info" (all ids kept). Settings: Change
  Password and Data Management stay; Admin Access Helper and System Info
  moved into a closed "Developer info".
- **Bugs fixed:** `.btn-danger` was repainted caramel by the later public
  `.btn` rule; `.btn.btn-danger` in admin.css now uses new shared tokens
  `--danger` / `--danger-strong` / `--on-danger` (same red in every theme,
  white text 6.6:1). Edit (products and carousel) and Add now go through
  `revealAdminForm`: the form lands below the sticky admin header and its
  first field takes focus. The old `scrollIntoView` measured the form's
  slideUpFade entrance offset and left its top under the header (on phones
  the heading and first field were hidden); a smooth scroll that stalls is
  finished with an instant one. Carousel previews accept
  `images/hero/<name>.(webp|jpg|png)` so the new slides show their art.
- Checked with Supabase fully mocked (scratchpad adm2.js) at 360/390/768/1366:
  add, edit, untick, delete, the storefront row following each without a
  reload, carousel edit and save, no page errors.

### V-C Card tile refinement (2026-12-23, commit c2af702)
One tile per card (card tokens surface, thin border, soft shadow, 20px
corners, 8px padding) with the photo inset (14px corners) and the discount
chip on it; name, category, then a bottom row with the price on the left and
a 44px+ rounded-square + on the right. On mouse/trackpad PCs the + is hidden
(space kept) until hover or keyboard focus; always shown on touch. Hover lift
off under reduced motion. Note: Ramadan's + fill against the tile is 2.91:1
(the glyph itself 5.02:1).

### V-B2 Visual Pass B follow-up (2026-12-23, SW v67)
- **Header on the gutter.** `#site-header .header-inner` (and the slim bar)
  pads its sides to `max(--page-gutter, (100% - --page-max) / 2)`, so the
  logo and cart sit on the same edges as every section below at every width
  (checked 360-1920: 0px difference on home and product pages). Padding,
  not width, so the green band and the fixed slim bar still run edge to
  edge. Below 360px the header keeps its 0.75rem sides (the lockup and three
  icons need the room). Header 80/64px and slim bar 58.8px unchanged. The
  hero copy keeps its own spacing (it clears the carousel arrows); it now
  starts right of the logo on PC (103px vs 43px at 1366).
- **Featured row.** Featured cards are exactly the grid's card width on PC:
  column count set by container width (2 below 768px, 3 to 1031px, 4 from
  1032px, matching the grid's `minmax(240px, 1fr)` with 24px gaps), and a
  short row is centred ("PRODUCT CARD GRIDS" in style.css; change both
  together). On phones the row stays a sideways scroller; a short one is
  centred (`justify-content: safe center`), a long one starts at the left.
- **"You might also like"** (`getRelatedItems` in TBProductPage): at most 4,
  as a mix: 2 from the same category (skipping near-copies: half or more of
  the title words shared, sizes and numbers ignored), 1 on sale (else a
  featured product; the featured list is read from the home page's cache,
  else fetched once), 1 from another category (preferably one not already
  in the row). Empty slots are topped up from the rest. Never the current
  product, no duplicates; fewer than 4 others shows what there is, none
  hides the row. Order within each pool comes from a per-tab seed
  (sessionStorage `toke_bakes_related_seed`, a new key) hashed with the
  product ids: the same picks on re-render, reload and coming back during a
  visit; a new visit can differ (5 sessions gave 5 different sets in the
  check). "Popular right now" on the not-found page is unchanged.

**Planned home layout (H-1, owner 2026-12-23; built, see "H-1" above, where "Most loved" became automatic):**
1. "Most loved" row, driven by the `is_featured` checkbox.
2. One preview row per category: up to 8 cards, swipeable on phones, 4 with
   arrows on PC, no auto-scroll, and a "See all" link to that category's
   own page.
3. Then a deals row, only when deals exist.

### V-B Visual Pass B: cards + product page (2026-12-23, SW v66)
Follows the owner's Design canvas mock "Toke Bakes product page redesign"
(phone and PC artboards).

**Cards** (`renderProductCard`, the only builder; `styles/product-card.css`
rewritten). Every list uses the same card: home grid, deals view, featured
row, "You might also like" / "Popular right now".
- Square photo, 16px radius (18px above 768px), no frame, border or shadow.
- Discount chip top-left, short form "-26%" (same floor rule).
- Round + (44px, 46px above 768px) bottom-right: the same quick add as the
  old "Add to cart" (`data-quick-add`, same cart entry and configuration_key,
  same toast, 1.5s calm state via `data-added`; the icon stays).
  aria-label "Add {name} to cart". It sits outside both links, so it never
  opens the product page. Products with required options still get no +
  (the card goes to the product page). An unlinked featured card gets a
  round WhatsApp "ask" link in the same place.
- Under the photo, left-aligned: name (2 lines, then ellipsis), category
  (muted, `formatCategoryLabel`, new top-level; the storefront's
  `labelForCategory` now calls it), price. Deals: new price, then the old
  one struck through and smaller (`<s>` with a hidden "Was ").
- Gone from cards: description, "Fully Customizable", lead time, accent bar,
  glass/3D layers, hover lift. The search snippet stays (it is the only
  place a description match shows), two lines, under the title.
- Featured titles now match the rest (`.product-card .product-card-title`
  beats `.storefront-featured h3`). Featured cards take the linked menu
  item's category (`resolveFeaturedMenuLinks`).
- Colours: the + uses the configurator Add to Cart pair
  (`--action-secondary` / `--on-action-secondary`), the chip the card CTA
  pair (`--tb-card-cta-start/-end`, else `--primary`, text
  `--tb-card-on-accent`), prices `--accent-text`, category and old price
  `--text-light`. No literals except shadows via `--shadow`.
- Grids ("PRODUCT CARD GRIDS" at the end of style.css): 2 per row on
  phones; about 240px columns above (4 across at the 1280 max). A short
  featured row is centred under its heading. The featured row and product
  rows scroll sideways on phones at 2 cards plus a peek, the same size as
  the grid; product rows show 3 (4 from 1024px) on larger screens.
- The old `--tb-product-*` / `--tb-card-shell-*` / `--tb-card-img-*` palette
  tokens in style.css and the themes are no longer read by the card. Left
  in place (harmless); can be removed in a later cleanup.

**Product page** (`renderMenuProduct`, style.css "Product page").
- Order: breadcrumb, name, price (own line; deals: new, struck old, chip),
  the product's own lead time as a pill with a clock (only if set),
  description, thin divider, "Message on the cake (optional)", quantity +
  buttons, then the quiet delivery line. No panel around the configurator.
- Phones: photo full width at the top with a round Share button on its
  top-right corner, then the breadcrumb (without the product name). Stepper
  left, "Total ₦X" right, Add to cart and Order now side by side below.
- Above 768px: stepper, "Add to cart · ₦X" and Order now on one row (the
  separate Total is hidden; `data-pc="addPrice"` is updated by
  `renderConfiguratorTotals`). Share is a pill next to the name.
- Two columns (breadcrumb across the top) from 1000px; 1000-1199px gives
  the info column 6/11 so the action row stays on one line with a
  six-figure total (measured ₦425,000 at 1000/1024/1199). 600-999px is one
  column with a 3:2 photo, so the name and buttons are not pushed below the
  fold.
- Share: one button (two drawn, CSS shows one). `navigator.share({title,
  text, url})` with the same `/api/p?id=` URL the old WhatsApp / Copy link
  buttons used. AbortError (sheet closed) is ignored; no share API, or any
  other error, copies the link and shows "Link copied".
- Category crumb now links to `index.html?category={key}`.
- Sprite: `plus` and `share` symbols added on all five pages.
- Add to cart / Order now / options / message / WhatsApp sheet unchanged
  (same `data-pc` parts and handlers; inline labels now "Add to cart",
  "Order now"; the modal keeps its own).

**Checked** (Supabase mocked, nothing reached production): 6 widths x home,
deals, sale product, lead-time product, plain product x 6 themes; no
sideways scroll; card and page order/position checks all pass. Lowest
contrast: Independence Day chip and Order now 4.58, Christmas price 4.90,
chip 4.98; everything else above 5. Cart: + adds the same entry as before
and stays on the page, a second + merges (qty 2), the card body opens the
product page, product page quantity/total/message/add/Order now and a
required option with a price adjustment all work, share/abort/copy as
above. Sync scenarios A, B, FETCH, PDP, CART, SPA still pass; admin page
loads clean.

**Admin round (next, owner 2026-12-23):**
- Go through the admin tab by tab with the owner and clean each up.
- Remove the Featured tab.
- Rename the Menu tab to Products.
- Mobile: tapping Edit doesn't scroll up to the edit form.

### Content sync fix (2026-12-23, SW v63 shared with V-H)
Content sometimes needed a manual refresh, and "New updates are now live"
never showed. Reproduced on the old code in headless Chrome (network stubbed,
nothing sent to production) before fixing:
- **A. Signal before the handler.** update-sync.js loads before script.js,
  so its first server check can answer before WebsiteAutoUpdater registers.
  runRefreshHandlers returned early with no handler, the version was still
  marked applied, and nothing refreshed (old: price stayed ₦22,000, version
  6). Also true with only the theme handler registered.
- **B. One failure blocks the version.** A handler that throws once: later
  polls build the same event id and shouldEmit dropped them for its 2-minute
  TTL, and persistPayload had already stored the new version, so a reload
  started there too (old: handler ran once, stored 6, applied stayed 5).
- **Also found:**
  - The loaders swallowed failed fetches, so a sync "succeeded" with an
    error box or stale data and still showed the toast (old: menu 503 left
    an empty grid, version 6 and the toast). The same happened with the
    product page, theme, slides, site settings and the cart check.
  - **Admin in the same browser:** admin.js writes toke_bakes_content_version
    on every save. A shop tab opened afterwards started at that version and
    never refreshed (old: ₦22,000 at version 6), and a version made up by
    admin.js's fallback put the shop ahead of the server.
  - **beforeunload closed the bus for good**, so after a mailto:/tel: tap or
    a back/forward-cache return the page never synced again.
  - A cart page with items threw on the second render (the clear-cart button
    reference was stale), so a price change could never be applied there.
- **Fix (update-sync.js, script.js, theme-manager.js; no storage key renamed
  or removed):**
  - A version is stored as applied only by updateAppliedState, after the
    page's content handler (one that handles "menu": website or admin) ran
    without error. persistPayload no longer stores the version or type.
  - A signal with no content handler is held (pendingPayload) and run when
    one registers.
  - A failure is retried: 5 s doubling to 5 min, at once on focus, visible or
    online. A repeat poll of the same version is no longer dropped. Handlers
    that already succeeded for that version are skipped on the retry; a
    handler that hangs times out after 90 s.
  - The storefront keeps its applied version in a NEW key,
    toke_bakes_storefront_applied_version, which the admin never writes.
    toke_bakes_content_version is still written as before. A storage event on
    that key now only triggers a server check. If the server is behind the
    applied version, the tab falls back to the server's version.
  - If versions were skipped the refresh is "all" (the signal names only the
    last change type).
  - Loaders throw only on the sync path (force + silent); a normal page load
    still shows its fallback.
  - pagehide/pageshow replace beforeunload.
- **Tested** (new code): A and B fixed; failing menu, featured, options,
  slides, site settings or theme keeps the page as it was with no toast,
  then applies on recovery; product page and cart page the same; SPA to the
  cart page; two changes inside one poll; admin save before and while a shop
  tab is open; made-up admin version; beforeunload; first visit (no toast).
  **End to end** with the real service worker and the real 35 s poll, no
  reload: content changed on the mock server, the page showed the new price
  and "New updates are now live." 27.6 s later; with one failed menu fetch
  first, 35.5 s later. Old code with that failure: toast shown over an empty
  grid.
- **Known, not changed:** a logged-out admin page holds signals (its handler
  registers at admin init and returns without refreshing). Realtime stays
  off (no supabase-js on any page).

### V-H Themed hero slides (SW v63)
- **What:** `images/hero/<name>-desktop.webp` (2000x720) plus a phone crop
  `<name>-mobile.webp` (900x1000, used up to 600px through `<picture>`).
  carousel.js recognises them by path (`CAROUSEL_ART_PATTERN`) and sets
  `.hero[data-slide-art]`.
- **The green hero wash is off for these files only.** Uploaded photos and
  the placeholder keep it. New art must hold white text at 4.5:1 on its left
  half (desktop) and top 60% (phone).
- `.hero[data-slide-deals]` hides "See deals" on a slide whose own button
  already goes to the deals view.
- The home hero now has a fixed height per width range and left-aligned text
  from 601px, for photo slides too.
- **Changed from the supplied patch, after testing:**
  - The arrows sat on the text at 769-860px: the 24px edge padding now stops
    at 768px, where the arrows are hidden.
  - The pastry art ran under the subhead at 1024px (1.5:1): the art sits
    further right up to 1100px and the text column is capped at 400px.
  - Stacked buttons made the hero jump between 420 and 487px at 769-960px:
    fixed at 490px there.
  - An art image that failed after a same-content refresh could leave the
    wash off over the pale placeholder. The error handler now updates the
    live slide object too.
  - The active dot used a hardcoded #ffffff; now `--on-brand-deep`.
- **Checked** in headless Chrome with the real fonts and a stubbed database,
  7 slides (5 art, a pure white photo, a missing file) at 360, 390, 601, 700,
  768, 769, 860, 900, 960, 961, 1024, 1100, 1101, 1366 and 1920: worst text
  contrast on the art 5.2:1, no arrow or dot over text, wash on for the photo
  and the missing file.
- **SQL:** supabase-hero-themed-slides.sql (repo root, pending) hides the
  current slides and adds the five. Move it to supabase/applied/ once run.
- Known: the admin Carousel tab shows its placeholder as the preview for
  these files (its image allow-list doesn't include `images/hero/`). Saving
  such a slide keeps its image. Admin change, so not made here.

### V-A2c. Visual A-2c: what was built (committed locally, awaiting owner review/push, SW v56)
Owner, 2026-12-17: unblock A-2c to test the mechanics, not the looks. No
photography sourced.
- **PLACEHOLDERS, pending the owner (log):**
  - **Slide imagery:** every live slide image (`/images/hero/hero-*.jpg`)
    points at a file that doesn't exist. Each slide shows a generated
    placeholder instead: the same treatment the product cards use for a
    missing image (peach `#ffe5cc` rect as a data-URI SVG). Nothing
    downloaded, nothing to licence. Its "Hero image" label was removed in
    the v57 fix (below); a small "Placeholder image" note in the hero's
    bottom-right corner marks it as provisional instead. Replaced by the owner's photographs (Blocked on the
    owner, item 1).
  - **Slide copy:** the titles, subtitles and CTA labels are the original
    dummy rows ("Freshly Baked Daily", "Sweet & Cozy", "Party Ready",
    "Shop Now", "Order Today"), plus "Shop pastries" from the SQL below.
    Replaced by the owner's own text in the admin Carousel tab.
- **carousel.js:**
  - Slides are no longer dropped when their image is missing or unknown;
    `resolveCarouselSlideImage` gives them `CAROUSEL_PLACEHOLDER_IMAGE`
    (both the cache and network loaders). Before this, every live slide was
    dropped, so the live hero had no slides at all.
  - The slide `<img>` is built with createElement (it was innerHTML with
    the database image URL and alt). A load error swaps in the placeholder
    (was a 1px transparent GIF); `CAROUSEL_FALLBACK_IMAGE` is gone.
- **index.html:** `.hero-carousel` has `data-sync-hero-content="true"`, so
  each slide's title, subtitle and CTA text + link replace the hero copy.
  The static copy stays as the no-slides fallback. The first hero button
  ("Shop now", `#catalogue` by default) carries `data-storefront-link`.
- **script.js (TBStorefront):** a capture-phase click handler for
  `a[data-storefront-link]`. When the href is a home-page `?category=` or
  `?view=specials` URL (both tested) it filters the grid in place (pushState, search
  cleared, chip pressed) and calls `revealCatalogue`, like the "See deals"
  link. Without it, the SPA would re-swap the page and land back on the
  hero with the filtered grid off-screen. Any other href behaves normally.
- **CTA targets (data, owner-run SQL `supabase/applied/supabase-a2c-hero-cta.sql`):** the
  3 dummy rows pointed at `/menu.html`, `/specials.html` (both retired in
  8b) and `/order.html` (a dead end on an empty cart). Now:
  slide 0 "Shop Now" → `index.html?category=cakes`; slide 1 →
  `index.html?category=pastries` with the label changed from "View
  Specials" to "Shop pastries" (8b removed "Specials" from the storefront;
  a deals CTA would sit beside the hero's own "See deals" button, two
  buttons to one place; the slide copy is about coffee breaks); slide 2
  "Order Today" → `index.html?category=desserts`. Live data checked
  read-only on 2026-12-17: cakes 2, pastries 3, desserts 1, so none is
  empty. Guarded UPDATEs (id + old link), safe to re-run; the
  existing `trg_hero_carousel_update_signal` trigger syncs open pages.
  **Run it before pushing:** the live code shows no slides, so nobody sees
  the change early.
- **Verified** (headless, mock mirroring the live categories, discounts
  and post-SQL slides; 390 and 1280): 3 slides, all on the placeholder,
  no request for `/images/hero/*`; per-slide title, subtitle, CTA text and
  href. Each CTA click is handled in place (DOM marker survives, no page
  swap): Cakes chip pressed, 2 products; Pastries, 3; Desserts, 1; no
  empty state. A slide pointed at `?view=specials` was tested too: Deals
  heading, 4 deals. With smooth scrolling off, desktop scrolls
  the catalogue to just under the slim bar; on phones the catalogue is
  already in view. Cold loads of the three URLs give the same views. No
  console errors.
- **If the owner empties a category** a slide points at, that CTA lands on
  "All" (an unknown category falls back). Re-point the slide in the admin.

**Fix from the owner's live check (2026-12-17, SW v57, committed locally):**
- **Bug:** the carousel kept rotating while the pointer was on the CTA.
  Each slide swaps the CTA label and href, so the button changed target
  under the pointer ("Order Today" clicked, pastries opened). Two causes:
  the hover pause was timed (resumed after 2.6s with the pointer still),
  and it listened on `.hero-carousel`, while the CTA is in
  `.hero-content`, a sibling, so hovering the CTA wasn't seen at all.
- **Now (carousel.js):** held pauses on the whole `.hero` (`heroRoot`).
  `pointerInside` (pointerenter/leave, mouse and pen; touch keeps its timed
  interaction pause) and `focusInside` (focusin/focusout, ignoring focus
  moves within the hero). While either is set, auto-advance doesn't run.
  Once both have left, the next slide waits a full interval (2.5s). Both
  are re-derived when the carousel is rebuilt with the pointer or focus
  already inside. The timed hover handlers (mouseenter/leave/move) are
  gone; dot, arrow, swipe and key pauses are unchanged.
- **Hidden tab:** the existing visibilitychange stop/restart (verified).
- **prefers-reduced-motion:** no auto-advance at all (was a 5s interval),
  read live through a matchMedia listener (removed in destroy). Arrows,
  dots and swipe still work.
- **Placeholder label:** the label baked into the SVG was cropped
  differently by `object-fit: cover` at each width, so it landed large,
  dark on the deep-green wash, half under the "Our Signature" card. The
  SVG is now a plain fill. `syncPlaceholderNote` adds one
  `<p class="carousel-placeholder-note" aria-hidden="true">Placeholder
  image</p>` to `.hero-carousel`, shown only while the active slide is the
  placeholder (including after an image fails to load). style.css:
  bottom-right, 0.72rem (0.68rem on phones), `--on-brand-deep` at 70%,
  z-index 6 (above the wash, below the dots), pointer-events none.
  Delete the note's code and CSS once the owner's photographs are in.
- **Verified** (headless, real mouse events over CDP, 1280): no pointer
  or focus, 3 advances in 7s. Pointer held on the CTA, 0 advances in 9s
  (label and href unchanged). Pointer elsewhere in the hero, 0. Pointer
  out, first advance after 2.6s. Focus on the CTA, 0 in 8s. Focus gone
  with the pointer still on the CTA, 0. Pointer gone with focus still
  there, 0. Focus moved to a dot, 0. Both gone, advance after 2.6s.
  Hidden tab, 0 in 6s; visible again, resumes. Reduced motion switched on
  live, 0 in 8s; a dot click still changes slide. Cold load under reduced
  motion, 0 in 9s. After an SPA round trip (DOM marker kept) the hover
  hold still works, with one note. Note at 390 and 1280: bottom-right,
  clear of the hero copy, side cards and dots. No console errors.

### Dark mode removed (outside the phases, owner 2026-12-16, SW v55)
Light only, storefront and admin. Owner answers: admin panel included;
theme-color is the header green #033421.
- **Removed:** every `[data-theme="dark"]` and `.bakes-footer.dark-theme`
  rule (style.css, product-card.css, admin.css, the dark block of each of
  the 5 theme files, the injected CSS in script.js toast, chat-widget.js,
  admin.js progress card + toast); the `#themeToggle` button on the 5 pages
  and the admin header, its CSS (only `.theme-toggle` taken out of the
  shared header icon lists; search/cart rules unchanged) and the
  `tb-i-sun`/`tb-i-moon` sprite symbols; the band and slim-bar 1px
  hairlines (dark-only selectors, no effect in light); theme-manager.js
  `currentMode`, system-mode listener, `setupModeToggle`, `toggleMode`,
  `updateModeToggleUI`, `updateFooterTheme`, `bindSpaReapplyHooks`;
  spa-manager.js `reinitThemeToggle`, `initThemeToggleFallback`,
  `updateFooterTheme`; the head bootstraps' mode/`matchMedia` reads and
  the `data-theme` attribute (nothing reads it now). script.js's
  "emergency" `updateFooterTheme` stub is left (defensive no-op).
- **Shared tokens:** all 49 tokens in the dark blocks also have a light
  `:root` value, which is untouched (e.g. `--brand-deep`/`--on-brand-deep`,
  Independence Day `--heading-accent`/`--action-secondary`). Only
  `--secondary-gradient` (Ramadan) and `--tb-card-pill-text` were
  dark-only, and nothing read them.
- **7 light rules keyed on the dark attribute** were rewritten from
  `html:not([data-theme="dark"]) X` to `html:root X` (same (0,2,1)
  specificity, commented so nobody simplifies them): footer `.tagline`,
  `.follow-text`, `.legal-link`, `.copyright`; `.menu-section .lead`;
  `.product-card-desc`; `.product-card-snippet`.
- **`color-scheme: light`** on `:root`, and the bootstraps set the inline
  `colorScheme` to "light" (they used to set the saved/system mode, which
  put form controls and scrollbars in dark on dark devices).
- **html canvas:** the bootstraps wrote an inline `html` background from a
  hardcoded table that never matched the themes (band pages: #ffffff in
  every theme) and never removed it, so the strip Android exposes when the
  address bar hides was the wrong colour. Now the first-paint colour is each
  theme's exact `--background`, it is removed once the theme CSS is in, and
  an explicit `html { background-color: var(--background) }` owns it.
  `overscroll-behavior` left unset (none on html/body; `none` would kill
  pull-to-refresh).
- **theme-color** #e67a00 → #033421 on the 5 pages and in manifest.json
  (admin has none).
- **Storage key `toke_bakes_theme_mode` kept:** nothing reads, writes or
  clears it any more (the old cleanup of invalid values went with the read).
- **Verified** (headless, mock Supabase): computed styles of every element,
  5 pages × 6 themes × 390/1280, before vs after: identical apart from the
  html canvas colour and load-timing noise. Under emulated dark
  (`prefers-color-scheme: dark` + saved key "dark"): identical to light,
  `color-scheme` light on the page and inputs, no `data-theme`, key still
  "dark". SPA round trip, no console errors. The admin login card is
  dark-styled by design, unchanged (see loose end 9).

### V-A2b. Visual A-2b: what was built (committed locally, awaiting owner review/push, SW v53)

Files:
- index.html, product.html, order.html, privacy.html, terms-of-use.html;
- styles/style.css;
- scripts/script.js, scripts/spa-manager.js;
- service-worker.js (**v53**);
- this file.

No SQL, RLS, storage key, cart shape, sync, theme-manager, carousel.js,
admin file or CLAUDE.md change. Nothing written to production.

**Owner decisions taken into this phase (2026-12-15):**
- **Hero text recoloured here, not in A-2c.** The wash would have left the
  light-mode h2 (`--text`) and lead (`--text-light`) dark on deep green.
  The h2 and the lead are `--on-brand-deep` (the lead was 88% until
  review 2), and "See deals" is a transparent button with a white ring.
- **Header size, all 5 pages.** At 48px the name was barely legible and
  the "CAKES" strapline was a smudge.
  - New token `--site-header-h`: 80px in `:root`, 64px at ≤768px. The
    phone value is set in the A-1 block's phone media query.
  - The A-1 `.header-inner` `min-height` uses the token (was 64/56).
  - The logo is 60px, or 44px on phones (was 48/40).
  - Every page's `#logo-critical` is in step, with a new 44px media rule.
  - At 769px, brand, the 420px field and the icons still fit on one row
    (measured on all 5 pages).
  - `--nav-height` (76px) is unchanged.

**Owner review 2 (2026-12-15), all fixed in this phase:**
- **Theme re-check against Independence Day and Halloween** (with default
  for reference), light and dark, 390 and 1280. Measured over a pure-white
  photo (worst case) at each element's real position in the wash. Failures
  found, and the fix:

  | Check | Before | Fix | After |
  |---|---|---|---|
  | "Shop now" (white on the theme's `--primary`) | Independence Day dark 1.31, Halloween dark 1.78, Halloween light 2.33, Independence Day light 3.08, default 4.03 | in the hero only: `--on-brand-deep` fill, `--brand-deep` text (the cart badge pair) | 13.8 in every theme; 3.9 against the wash |
  | Slim bar vs a dark page | 1.36-1.43 in every dark mode (Independence Day's green-black the worst); the shadow can't show on dark | dark mode only: a 1px hairline, `color-mix(--on-brand-deep 30%, --brand-deep)`, as a `box-shadow` (no height change), on the slim bar **and** the band pages, so the sticky treatment stays one | 3.46-3.64 against the page |
  | Lead text (88% white) | 3.50 | wash lower stops 62/58% → 68/66%; lead full `--on-brand-deep` | 4.94 (h2 5.0) |
  | Search clear button focus ring (`--primary` on the field) | Halloween light 2.71 | `--text` (the field's own text colour) | 13.7+ |

  Passing already: the field text (13.7+), the placeholder (4.49 default
  light, 5.1+ in the two themes), the header icons and focus rings
  (`--on-brand-deep`, theme-independent), and the bar against every light
  page (12+). Screenshots: Independence Day dark scrolled, Independence
  Day light top, Halloween light top, Halloween dark scrolled.
- **SPA scroll-to-top fixed** (was Loose end 5). See spa-manager below.
- **Scroll listener:** confirmed passive. It was measuring the hero
  (`getBoundingClientRect`) on every scroll event, and on inner scrollers'
  events too. Now cached; see script.js below.

**Owner review 3 (2026-12-16): one-line phone lockup folded in** (was
Loose end 3). The roundel was already deleted, so phones had a broken
header.
- All 5 pages: the header `<picture>`'s `<source media="(max-width:
  768px)">` is `images/brand/header-lockup-white.webp`, with
  `width="560" height="140"` from the file (4:1 exactly, not 3.8). Sized
  by height: 44px in the 64px band, so 176px wide.
- **Below 360px** (new `@media (max-width: 359px)` in style.css and in
  every `#logo-critical`): 36px high (144px wide), and `.header-inner`
  side padding 0.75rem. At 320px the 176px lockup ran the row to 357px and
  pushed the theme toggle off-screen (`overflow-x: hidden` hid it).
- Measured on all 5 pages, light and dark: 390px: logo 16-192, icons
  237-374, 45px spare. 360px: icons 207-344, 15px spare. 320px: logo
  16-160, icons 172-309, inside the 12px padding. With the image delayed
  2s, the box is already 176x44 (144x36 below 360) before it loads: no
  shift.
- **Service worker:** nothing to replace. The roundel was never
  precached. Brand art in `images/brand/` is deliberately not precached:
  it is stale-while-revalidate (service-worker.js "Brand art"), so a file
  swap reaches visitors without an `SW_VERSION` bump. The lockup follows
  the white banner's treatment. SW stays v53; service-worker.js is
  unchanged in this round.
- Also committed: the deletions of `header-roundel-white.webp`, colour
  `header-banner.webp` and colour `header-roundel.webp`. No file
  references them (grep), and `header-lockup-white.webp` is added
  (tracked).
- The asset still carries a small "CAKES" strapline under "Bakes"; the
  brief was no strapline. That is the owner's call on the artwork.
- **Wash figures, for the record:** as built in the first round, 80% at
  the top, 62% at 40%, 58% at the bottom; both reports describe that. The
  plan's "~75% easing to ~55%" was the pre-build estimate. Since review 2:
  80/68/66.

**CSS** (style.css, "Home header over the hero (Visual A-2b)", right after
the A-2a guard). Every rule is scoped to
`html[data-page-header="hero"]`, so the band pages keep the A-1 rules:
sticky and green.
- **Header:** `#site-header` is `position: relative` (not sticky),
  transparent, with `height: var(--site-header-h)`.
- **Hero:** `#main-content > .hero:first-child` has a negative top margin
  of one header height, with the same amount as top padding. The photo
  runs behind the header. The flash bar stays in flow above the header.
- **Hero base:** `var(--brand-deep)`. With no slides, slides still
  loading, or a 404 image, the logo sits on green. Measured: there are no
  slides, so the hero is solid deep green.
  - The old cream `.hero::before/::after` blobs are `content: none`.
  - The old `.carousel-overlay` is `display: none`, for two reasons:
    carousel.js hides it in `.is-empty`, and the hero scroll effect shifts
    it down, which would bare a strip under the logo.
- **Wash:** on `.hero-carousel::after`, z 4: above the slides, below the
  content. It is a top-down `color-mix(--brand-deep)` gradient: 80% at
  the top, 68% at 40%, 66% at the bottom (62/58% before review 2). The rule carries the owner's
  "required, not decoration" comment.
- **Inline search over a photo:** an opaque fill (`--surface-2` layered
  over `--background`, because `--surface-2` is translucent in several
  themes), a 1px white ring at 55%, and `--shadow-sm`.
- **Slim bar:** under `[data-header-slim]`, the header's own
  `.header-inner` becomes `position: fixed` at the top, full width, with
  `--brand-deep` and `--shadow-sm`.
  - It is 56px high, or 52px on phones. The content is centred to 1200px
    by padding.
  - `.brand-home` is `display: none`, so the bar holds search, cart and
    theme toggle.
  - `#site-header` keeps its height, so nothing jumps.
  - Reusing the header keeps `#cart-count`, `#themeToggle` and
    `#site-search` unique, and the phone overlay works inside the bar
    unchanged.
  - Dark mode adds the 1px hairline (review 2), same as the band pages.
  - `="in"` runs `tbSlimBarIn`, a `--motion-fast` translateY slide. It
    is off under reduced motion and off while `body.spa-navigating`. `="on"`
    draws in place.
- **A-2a guard:** `body.spa-navigating #site-header .header-inner` also
  gets `animation: none`. This is only on the inner bar: on `#site-header`
  itself, it would replay the old `header` slideDownFade when the class
  comes off.

**script.js, "HOME HEADER STATE (Visual A-2b)"** (after the search overlay
IIFE). It is an IIFE whose only global is
`window.TBHomeHeader = { sync, refresh }`.
- **Rule:** the bar is slim once the body's scroll position reaches the
  hero's end, i.e. the hero's bottom edge is at or above 0 ("once the hero
  has scrolled out").
- **Cached threshold (review 2).** The hero's end is stored as a scroll
  offset (`rect.bottom + scrollTop`). A scroll event costs one `scrollTop`
  read and a compare. It is re-measured only when it can move:
  - a `ResizeObserver` on the hero (slides, fonts, viewport);
  - a `MutationObserver` on `<body>`'s direct children (the flash bar
    inserted or dismissed above the header); it only marks the cache
    dirty;
  - resize, `pageshow`, `spa:navigated` (new hero element).
- **Scroll listener:** `scroll` on `document`, **passive, capture**,
  because `<body>` is the scroller (6.1) and element scroll events don't
  bubble. Events whose target isn't the document, `<body>` or `<html>`
  (cart drawer, carousel track, chat) are ignored.
- **"in" or "on":** "in" only when the scroll moved ≤240px since the last
  sync. A big jump (a restore mid-page, scroll to the catalogue) gets
  "on". Kept for those: SPA navigations now land at the top, so they never
  need it, but a reload or bfcache Back restored mid-page does.
- **Deviation from the plan: no IntersectionObserver.**
  - Scroll events are dispatched in the rendering step before rAF, so the
    state is set before that frame paints. An IO callback is a frame
    late.
- **Cold load:** `home-shell-gated` hides the page until `app-ready`, and
  `sync` runs when the deferred script executes.

**spa-manager.js, `updatePage` (review 2):** SPA navigations now land at
the top. Before, `window.scrollTo` did nothing (the page scrolls inside
`<body>`), so a new page opened at the old, clamped scroll position.
- New `SPAManager.resetPageScroll()`: sets `scrollTop`/`scrollLeft` to 0
  on `<html>` and `<body>` (and `window.scrollTo`), with
  `scroll-behavior` set to `auto` inline for the assignment, because
  `html, body` carry `scroll-behavior: smooth`. Instant, not smooth: a
  smooth scroll would run through the new page from the old offset.
- Called in the same synchronous step as the header/main/footer swap, so
  the new page's first frame is its top.
- Then `data-header-slim` is removed: a page that lands at the top never
  shows the slim bar. The earlier "decide slim against the old scroll
  position at the swap" call is gone; script.js re-measures on
  `spa:navigated`.
- The same-route Back/Forward path (`spa:sameroute`, ?q= states) doesn't
  swap and is unchanged.

**index.html:** removed the hero `<img class="hero-logo">`, the
`logo.webp` preload, and the `img.hero-logo` lines in `#logo-critical`.
- `logo.webp` stays precached and warmed: the chat widget, favicons and
  admin use it.
- The `.hero-logo` CSS in style.css is now dead (see Loose ends).

**Verified** (headless chrome-headless-shell via playwright-core, local
static server, Supabase mocked by route, SW blocked, stand-in hero images:
a near-white SVG and a busy high-contrast SVG). 73/73 checks, no page
errors:
- **Cold loads, all 5 pages at 390, 769, 1024 and 1280:**
  - home is transparent and relative, with no slim attribute;
  - band pages are sticky and `rgb(3,52,33)`;
  - the header is 64 or 80px, and the logo 44 or 60px;
  - at 769px everything fits on one row.
- **Home at 390 and 1280, light and dark:**
  - wash present, hero base green, overlay hidden, no hero logo, h2 white;
  - small scroll steps → `in`, the bar fixed at top 0 in green, no logo;
  - phone overlay opens inside the bar (top 0, focus in the field);
  - the desktop field is 420px in the bar;
  - the cart is hit-testable;
  - back to the top → no attribute and the brand shown;
  - big jump → `on`.
- **SPA home mid-scroll → product → Back,** with a MutationObserver on
  `#main-content` at swap time:
  - product swap: band, no slim, `spa-navigating` on;
  - home swap: hero, with slim set to match the scroll position at the
    swap (`on` mid-page, none near the top), never `in`, animation none.
  - After the swap the state follows the scroll.
- **`pageshow` mid-scroll → `on`.** On reload, slim matches the scroll
  position. Headless did not restore the body scroll, so this ran at the
  top.
- **No slides:** the hero is solid deep green behind the white logo.
  Pale and busy stand-ins, light and dark, plus christmas and ramadan,
  light and dark: logo and search legible (screenshots reviewed).
- **Headless gotcha:** frames are slow here (~85ms), so a test must await
  two rAFs after setting `scrollTop` before reading the state. The swap
  check used the MutationObserver above instead of a small
  `--virtual-time-budget` capture.
- **Pre-existing, not changed:** with no slides, the home shell gate
  holds for about 3s (its timeout fallback) before `app-ready`.

**Re-verified after review 2:** 84/89, no page errors. The 5 failures
are all the cold loads at 390px: the phone logo is a broken image (16px
alt text), because `images/brand/header-roundel-white.webp` was deleted
in the working tree (owner's lockup swap in progress, Loose end 3).
Desktop widths are unaffected. New checks, all passing at 390 and 1280,
light and dark:
- 25 scroll frames: 0 hero measurements; an inner scroller's scroll: at
  most the one re-measure from its own insertion into `<body>`;
- a 150px flash bar inserted above the header moves the threshold; a
  hero grown by 300px and shrunk back moves it;
- SPA home (mid-page) → product: `scrollTop` 0 at the swap and in the
  first frame, no slim; Back → home: the same, brand shown, header
  relative; then scrolling past the hero still turns it slim;
- Independence Day and Halloween, light and dark, alongside Christmas and
  Ramadan.

### V-A2a. Visual A-2a: what was built (commit af60a89, SW v52)

Files: index.html, product.html, order.html, privacy.html,
terms-of-use.html, scripts/spa-manager.js, styles/style.css,
service-worker.js, this file. Nothing looks different yet.
- **Marker:** `data-page-header` on each page's own `<html>` tag:
  `"hero"` on index.html and `"band"` on product, order, privacy and
  terms. menu.html and specials.html are redirect stubs with no header,
  and spa-manager resolves them to index.html, so they get no marker.
- **Deviation from the plan:** the plan said to set the state in the
  inline `<head>` theme script. A static attribute in the markup is
  earlier still (before any script runs), needs no script change, and
  lets the SPA read the target page's state from the fetched document.
  The theme scripts are untouched.
- **SPA:** `parseHtmlToContent` adds `pageHeader`, from
  `SPAManager.readPageHeader(newDoc)` (a static next to `LEGACY_ROUTES`).
  It reads the fetched page's `<html>` marker. If the marker is missing
  (stale HTML from an old cache), it falls back to whether
  `#main-content .hero` exists. `updatePage` sets the attribute on the
  live `<html>` right before the `#site-header` innerHTML swap, in the
  same synchronous step.
- **CSS:** `body.spa-navigating #site-header` (and `.header-inner`) get
  `transition: none`. The rule sits after the A-1 `#site-header` block.
  No rule reads the attribute yet; A-2b adds them.
- **`#logo-critical`: nothing added.** style.css is a render-blocking
  `<link>` on all 5 pages, so header-state rules in style.css are already
  in place at first paint. A-2b adds critical rules only if a test shows
  a first-frame flash.
- **Verified** (headless Chromium, mock Supabase, SW blocked; 390 and
  1280, light and dark):
  - Cold load of all 5 pages: correct value, green band everywhere (no
    visual change).
  - SPA home → product → Back → privacy → terms → order → home: correct
    value after each step.
  - A MutationObserver on `#site-header` childList saw the new value
    already set when the header's children changed, with
    `spa-navigating` on and the header transition at 0s.
  - No page errors.
- **Re-verified 2026-12-15 against commit af60a89** (same harness, 390
  and 1280, light and dark, 60 checks, no page errors): all 5 cold loads;
  the SPA sequence above with real links and `history.back()`; the
  observer saw `spa-navigating` on and 0s transitions on `#site-header`
  and `.header-inner` at every swap; `readPageHeader` fallback returns
  hero / band / band for hero-without-marker, no-hero, bogus marker; A-1
  amendment: at 390 toggle shown, form hidden, opens on tap with focus in
  the input, Escape closes and focus returns to the toggle; at 1280 the
  form is inline, toggle and close `display:none`.
- **Not yet tested** (needs A-2b's visible states): Back to a home page
  restored mid-scroll, and the small `--virtual-time-budget` first-frame
  capture.

### V-A1. Visual A-1: what was built (commit ba9a7b0, SW v50)

**Amendment (owner, 2026-12-15): the collapsed search is phones only.**
Commit af60a89, **SW v51**, re-verified 2026-12-15. Files: styles/style.css,
scripts/script.js, service-worker.js, this file. No HTML change.
- **Below 769px:** unchanged. The icon is in the nav and tapping it opens
  the overlay.
- **769px and up:** the field is inline, and the toggle and close button
  are `display:none`.
  - The form is `flex: 0 1 420px`, `min-width: 320px`, `max-width:
    420px`, `margin: 0 auto`. The brand loses its `margin-right: auto`,
    so the order is brand, centred field, icons.
  - Field styling is shared (`--surface-2` and `--text`).
- **CSS structure:** the overlay rules (form hidden, `.is-search-open`
  absolute overlay, phone icon and clear offsets) now live only in the
  `max-width: 768px` query, so the open class is inert on desktop. The
  inline rules are in a `min-width: 769px` query.
- **script.js:** the overlay code is unchanged apart from comments. The
  `?q=` cold-load opener (`syncToUrlQuery`, and its DOMContentLoaded,
  `spa:navigated` and `spa:sameroute` hooks) is **removed**. It only ever
  opened on desktop, where the field is now always visible and is filled
  by the 4a URL state. Phones still start closed.
- **Verified** (headless, mock Supabase):
  - At 390 and 768: toggle visible, form hidden. Open → focus in the
    field. "cho" → "1 result for 'cho'". Escape → closed, focus on the
    toggle, value kept.
  - At 769, 1024 and 1280: toggle and close hidden; field visible, 420px
    wide; header 64px. Typing filters. Escape doesn't add the open class.
  - `?q=cake` at 1280: field visible with "cake", no open class. At 390:
    closed, and the value is there when opened.
  - No console errors.
  - Screenshots: 1280 light and dark, 769 with a query, 390.
- **Unchanged from 4a:** on desktop, a real browser's native Escape on a
  `type=search` field may clear it (Chrome does). That is pre-A-1
  behaviour. The overlay's Escape handler (which prevents it) only runs
  while the phone overlay is open.
Files:
- index.html, product.html, order.html, privacy.html, terms-of-use.html;
- styles/style.css, scripts/script.js, scripts/theme-manager.js;
- service-worker.js (**v50**);
- images/brand/header-roundel-white.webp (new);
- this file.

No SQL, RLS, storage key, cart shape, sync, spa-manager.js, update-sync.js,
admin file or CLAUDE.md change. Nothing written to production.

- **Token:** `--brand-deep: #033421` and `--on-brand-deep: #ffffff` in
  style.css `:root`, restated in the first `[data-theme="dark"]` block.
  No theme file defines them.
- **Header markup (identical on all 5 pages, same md5):**
  - One `<picture class="brand-art">` replaces the colour picture and the
    white img. Its source is the white roundel at ≤768px, and its img is
    the white lockup (eager).
  - `button.header-search-toggle[data-header-search-toggle]`
    (`aria-label="Search"`, `aria-expanded`, `aria-controls="site-search"`)
    is first in `nav.navbar`.
  - `button.header-search-close[data-header-search-close]` is added at the
    end of the unchanged 4a form.
  - Each page's `#logo-critical` loses its `.brand-art--white` rule.
- **CSS:**
  - The "Site header (Phase 4a)" and "Header brand art" blocks are
    replaced by one "Site header (Visual A-1)" block at the same place as
    the old brand-art block.
  - It draws a deep-green band, 64px on desktop and 56px on phones, with
    the logo at 48px and 40px.
  - Search, cart and toggle are 44px transparent icon buttons in
    `--on-brand-deep` (the glass toggle and the `::before` shimmer are
    off), with white focus rings.
  - The orange count badge gets a 2px `--brand-deep` ring.
  - The form is `display:none` until `.header-inner.is-search-open`. Then
    it covers the band (absolute, inset 0) with the field on
    `--surface-2` and `--text`, plus the close button.
  - The phone-only `.storefront-catalogue` scroll-margin (+3.5rem for the
    old search row) went with the 4a block.
  - The old `header {}` rules (≈104, ≈2679) are left; `#site-header`
    outranks them.
- **Open class on `.header-inner`, not `#site-header`** (deviation from the
  approved plan, found while building). The SPA swap replaces only
  `#site-header`'s innerHTML, so a class on `#site-header` itself would
  survive a navigation.
- **script.js, "HEADER SEARCH OVERLAY (Visual A-1)"** (after the
  TBStorefront IIFE):
  - It is an IIFE, so it adds no top-level names, and it uses delegated
    listeners.
  - **Open:** the toggle opens the overlay and focuses `#site-search`.
  - **Close:** the close button, Escape inside the header (it calls
    preventDefault, so the native search field isn't cleared and the query
    stays), or an outside click. Each resets `aria-expanded` and returns
    focus to the toggle. After an outside click, focus returns only if it
    was in the field.
  - **`?q=` set:** the overlay starts open on desktop (≥769px) without
    taking focus, and stays closed on phones. This is also checked on
    `spa:navigated` and `spa:sameroute`.
  - The 4a submit, search-as-you-type and clear button are untouched.
- **theme-manager.js:**
  - Removed: `updateThemeLogo()`, its four calls (CSS swap success,
    rollback, end of `applyTheme`, the SPA `reapply`) and the
    `deferLogoUpdateUntilThemeReady` flag.
  - Kept, because they are the storage-key and sync contract:
    `toke_bakes_theme_logo` and `toke_bakes_global_theme_logo` (still
    written), `currentLogo`, `getLogoForTheme`, `resolveLogoFile`,
    `fixLegacyLogoPath`, `logo_file` on theme records, and the admin cards'
    `data-theme-logo`.
  - **Effect:** the hero logo (until A-2 removes it) and the admin header
    logo stay `logo.webp` in every theme.
- **Seasonal logos:**
  - Removed from PRECACHE_URLS (5 files; `logo.webp` kept).
  - Their 5 `<link rel="prefetch">` lines in index.html are removed too
    (the `logo.webp` preload stays for the hero logo until A-2).
  - Other references: the admin-panel.html theme cards'
    `data-theme-logo`; the `KNOWN_PUBLIC_IMAGE_FILES` allowlists in
    script.js, carousel.js and admin.js; `fixLegacyLogoPath` in
    theme-manager.js; and PROJECT_FULL_DOCUMENTATION.txt. None of them
    downloads anything, and they were left alone.
  - The files stay on disk.
- **Verified** (headless chrome-headless-shell, a local static server
  plus a mock Supabase, section 8):
  - `node --check` passes on script.js, theme-manager.js and
    service-worker.js. `updateThemeLogo` has no hits.
  - Overlay at 390 and 1280:
    - open → `aria-expanded=true` and focus in the field;
    - typing "cho" → "1 result for 'cho'";
    - Escape → closed, focus on the toggle, value kept;
    - the close button and an outside click close it;
    - the clear button is unchanged.
  - `?q=cake` cold load: open at 1280, closed at 390, value filled.
  - SPA home (overlay open) → product: one header, overlay closed, green,
    white roundel. Back: one header, closed. Catalogue cards 0 after Back
    is the known headless rAF gotcha.
  - Switching to Halloween: no console error. The hero logo stays
    `logo.webp` and the header stays white.
  - Frame at a 150ms virtual budget on product, order and privacy: the
    header pixel is already rgb(3,52,33) with the white logo. The home page
    is hidden by its gate until ready.
  - Screenshots (390 / 1280): default light and dark, Christmas light,
    Halloween dark (product), Ramadan (order), privacy dark, terms, and
    the overlay in light (390) and dark (1280).
- **First paint, index and terms (owner follow-up, 2026-12-15):**
  - Frames at 50, 150, 400, 1000 and 3000ms virtual budgets are
    identical: green header (rgb 3,52,33) and white roundel. Index shows
    the hero beneath it.
  - Limit: headless can't capture a frame from before style.css loads.
    style.css is a render-blocking `<link>` in `<head>`, and index also
    hides `body` until the theme is ready.
- **Cart badge on green (measured in all 6 themes × light/dark, 2026-12-15):**
  - **Theme primaries:** the theme CSS files' real `--primary` values
    differ from the head script's preload PALETTES (which only feed the
    loader background).
    - Ramadan is indigo `#4338ca` (light) and amber `#fbbf24` (dark), not
      green.
    - **Independence Day** is the green theme: `#008751` light, `#00ff8f`
      dark.
  - **Badge against the band** (WCAG): every theme is above 3:1 except
    Ramadan light (indigo, 1.75:1) and Christmas light (2.78:1). Ramadan
    light's pill still reads by hue in screenshots. Independence Day
    light, green on green, is 3.02:1: visible, but the weakest.
  - **The badge digit** is literal `#fff` on `--primary`. That pairing
    predates A-1 (this is not new to A-1). It fails in:
    - Independence Day dark: 1.34:1, "12" barely legible;
    - Ramadan dark: 1.67:1;
    - Halloween dark 2.33:1 and light 2.87:1;
    - Valentine dark: 2.62:1.

    Default is 4.03:1.
  - **Badge position:** it sits at -6px on the new 44px cart box, so on
    phones it reaches the band's top edge and sits off the glyph.
  - **Fixed in A-1 (owner-approved, 2026-12-15; SW stays v50, nothing
    committed yet):** in the header only, `#site-header .cart-link
    #cart-count` now has:
    - `--on-brand-deep` background and a `--brand-deep` digit at weight
      700, which is 13.6:1 in every theme and mode;
    - `top: 4px; right: 2px`, so it overlaps the cart glyph's top-right
      corner;
    - the 2px band-green ring, kept.

    It deliberately sets no `display`, because that would outrank the
    `[data-count="0"]` hide rule.
  - **Re-verified, 6 themes × light/dark** (3 items in light, 12 in dark):
    - the computed colours are white on rgb(3,52,33) in all 12;
    - the badge box overlaps the glyph by about 9×7px at 390px;
    - its top is now 10px below the band edge (it was flush);
    - the screenshot contact sheet is legible in all 12, desktop too;
    - an empty cart still hides it (`display: none`).
- **Not exercised:** a real browser against live Supabase, real touch
  devices (soft keyboard with the overlay open), and the admin panel's
  look with the fixed admin logo.

### 8c-3. Phase 8c-3: what was built (awaiting owner test/commit)
Files: index.html, order.html, product.html, privacy.html,
terms-of-use.html (sprite only), scripts/script.js, styles/style.css,
service-worker.js (**v49**), admin-panel.html, scripts/admin.js, this
file. No SQL, RLS, storage key, sync, spa-manager.js, update-sync.js or
admin.css change. Nothing written to production.

**Owner scope corrections (2026-12-14)**, given before approval:
- no storefront deals row;
- the admin "Deals row" card is removed;
- `deals_row_enabled` is kept but unused;
- "Flash sale bar" → "Announcement bar" (label only);
- the fact row goes under the hero;
- the about block is deleted with nothing in its place.

- **About block removed:**
  - index.html `section.about-preview` is gone. `#main-content` now ends
    with `#catalogue`, and nothing fills the space.
  - In style.css, every `.about-*` and `.feature*` rule went, including
    the media-query copies. In the grouped `.about-preview, .featured, …`
    rules, only the about member went. About 200 lines.
  - `grep -nE "about-|\.feature\b" styles/` returns nothing.
- **Fact row** (index.html, static markup right after the hero, before
  `.storefront-featured`):
  - Markup: `div.fact-row[data-fact-row][hidden]`, `role="note"`,
    `aria-label="Ordering information"`, no heading. It holds three
    `li.fact-row-item[data-fact=delivery|notice|how][hidden]`, each with an
    icon (truck, clock, WhatsApp) and `span.fact-row-text`.
  - **script.js** (in the site settings block):
    - `renderFactRow(settings)` fills the items through textContent,
      hides each empty item, and hides the band when all three are empty
      or the settings are missing.
    - `renderSiteSettingsSurfaces` renders the flash bar and then the
      fact row.
    - `refreshFlashBar` was **renamed `refreshSiteSettings`** (same
      logic, both callers updated) and now renders both.
    - `refreshFactRow()` runs in `loadStorefrontContent`. It renders from
      a fresh cache without touching the flash bar; otherwise it calls
      `refreshSiteSettings(false)`. Needed because the band is inside
      `#main-content`, so an SPA navigation into index brings an empty
      copy.
    - No new storage key or change type.
  - **CSS:** a "Fact row (Phase 8c-3)" block at the end of style.css,
    tokens only:
    - A thin band with a `--border` hairline below it, and no
      background, card, radius or shadow.
    - Stacked on phones; three across, centred, at ≥769px.
    - Icons use `--primary-strong`, and `--primary` in dark mode.
    - `[hidden]` wins with `!important`.
    - **The FA 7 truck and clock get a `tb-icon--fa7` class and draw at
      1.2em inside the fact row only.** Their 640×640 box has padding,
      so at 1em they looked visibly smaller than the FA 6 WhatsApp glyph
      (checked in screenshots). The global `.tb-icon` is unchanged.
- **Sprite:**
  - `tb-i-truck` and `tb-i-clock` were added to all 5 pages identically
    (same md5 for the sprite block).
  - They are FA Free 7.3.1 paths, supplied verbatim by the owner, with
    `viewBox 0 0 640 640`.
  - They have no `TB_ICON_WIDTH_CLASSES` entry, because the box is
    square.
- **Admin (owner-approved):**
  - admin-panel.html: the "Deals row" card is deleted, and the heading
    "Flash sale bar" now reads "Announcement bar" (same icon, ids and
    fields).
  - admin.js: the `site-deals-enabled` fill is dropped, and
    `deals_row_enabled` is no longer sent in the PATCH, so a save leaves
    the column as it is.
  - Two validation messages now say "announcement bar".
  - The Content tab now has two cards: Announcement bar and Fact row.
- **Verified** (local mock Supabase + headless Chrome, section 8):
  - `node --check` passes on script.js, admin.js and service-worker.js,
    and the new names are unique.
  - The band sits right after `.hero` and before `.storefront-featured`.
  - One empty fact → that item hidden; all empty → band hidden.
  - `<img onerror>` as fact text → literal text, no `<img>`.
  - site_settings 404 → band hidden, no console error.
  - No `.about-preview` remains.
  - SPA order.html → index → band filled, icons resolve from
    order.html's sprite, one flash bar.
  - Screenshots at 390px: default light, default dark, Christmas light,
    Halloween dark. At 1280px: light.
  - **Headless caveat:** SPA reinit into index sometimes doesn't run in
    headless (0 catalogue cards too). HEAD shows the same (5 of 6 runs),
    so it is the known rAF gotcha, not 8c-3. In every run where the
    catalogue loaded, the band was filled.
- **Not exercised:** a real browser against live Supabase, and the admin
  save round trip (needs a live save).

### 8c-2. Phase 8c-2: what was built (awaiting owner test/commit)
Files: scripts/config.js, scripts/script.js, styles/style.css,
service-worker.js (**v48**), scripts/admin.js (one line), this file. No HTML
page, update-sync.js, spa-manager.js, SQL, RLS or existing storage key
touched. Nothing written to production.

- **config.js:** `API_ENDPOINTS.SITE_SETTINGS = "/rest/v1/site_settings"`.
  Both readers resolve it as `window.API_ENDPOINTS?.SITE_SETTINGS ||
  "/rest/v1/site_settings"` (owner, plan review): config.js is precached
  stale-while-revalidate, so new script.js / admin.js can run against an
  old config.js on the load before v48 activates. script.js resolves it at
  call time inside `getSiteSettings` (no new global); admin.js keeps its
  `SITE_SETTINGS_ENDPOINT` const with the fallback.
- **script.js, "SITE SETTINGS + FLASH BAR (Phase 8c-2)" block** (after
  `getMenuItems`):
  - New keys (additive): `toke_bakes_site_settings_data` (`{data,
    timestamp}`, the raw row) and `toke_bakes_flash_bar_dismissed` (FNV-1a
    hex of `text + "\n" + link`).
  - `normalizeSiteSettings` also normalizes the deals/fact fields, and
    `getSiteSettings({forceRefresh})` is the shared reader: **8c-3 reuses
    both**. It returns `{settings}`, `{missing:true}` (HTTP 4xx or no row:
    SQL not run; cache dropped) or `{error}` (network/5xx: keep what shows).
  - The link is re-checked against the DB CHECK regex
    (`FLASH_BAR_LINK_PATTERN`); a failing link renders the text without an
    `<a>`. Text goes in via textContent only.
  - `renderFlashBar` builds `div#tb-flash-bar.flash-bar` (a div: the bare
    `header {}` rule in style.css is sticky), `role=region`,
    `aria-label="Announcement"`, inserted right before `#site-header`
    (outside the SPA-swapped regions, so one instance survives every SPA
    navigation). Close button `aria-label="Dismiss announcement"` stores the
    hash, removes the bar and returns focus to the header brand link.
    `flash_bar_ends_at` schedules a hide on an open page. **It only hides
    the bar; nothing reads it for discounts.**
  - `refreshFlashBar(force)`: renders from the cache straight away (no
    shift on repeat visits), fetches only when the cache is older than 60s.
  - Hooks: DOMContentLoaded calls `refreshFlashBar(false)` un-awaited
    after `ensureContentCacheVersion()`; `clearContentCaches()` also drops
    the settings cache; `refreshAffectedContent` calls
    `refreshFlashBar(true)` on change type `all` (what the site_settings
    trigger and the admin save send). No new change type.
- **style.css:** a "Flash sale bar (Phase 8c-2)" block at the end. Tokens
  only (`--primary-soft`, `--text`, `--border`, `--primary-strong`,
  `--primary`). Not sticky. **Deviation found while testing:** the link text
  uses `--text` with a `--primary-strong` underline, not `--primary-strong`
  text: the default dark palette keeps the light `--primary-strong`
  (#8b4b1f), about 1.6:1 on the dark bar.
- **Verified (local mock Supabase + headless Chrome, section 8):**
  - `node --check` passes on every changed JS file, and the new top-level
    names are unique;
  - the bar is the element right before `#site-header`, and there's only
    one;
  - `<img onerror>` in the text renders as literal text;
  - dismissing stores the hash, and it stays hidden on a cache re-render
    and a refetch. New text shows it again;
  - a past `ends_at`, a disabled bar and a live timer each hide it;
  - a `javascript:` link renders without an `<a>`;
  - a 404 (table missing) gives no bar and no console error;
  - with a stale config.js (no `SITE_SETTINGS`), the fallback fetches
    correctly;
  - SPA navigation index → order.html → Back keeps exactly one bar;
  - it shows on product.html and privacy.html;
  - screenshots at 390px in default light, default dark, Christmas light
    and Halloween dark, and at 1280px.
- **Not exercised:** a real browser against live Supabase, and the admin
  save → open-tab refresh round trip (needs a live save).

### 8c-1. Phase 8c-1: what was built (awaiting owner SQL run + test/commit)
Files: supabase/applied/supabase-phase8c-preflight.sql (read-only, already committed),
supabase/applied/supabase-phase8c-site-settings.sql (new, owner runs it), admin-panel.html,
scripts/admin.js, this file. **No precached file changed, so SW stays
v47** (admin-panel.html and admin.js are not precached; admin.js is
network-first since v45). No storefront file touched. No storage key, cart
shape, RLS policy on an existing table, `is_admin()` or sync function
changed. Nothing written to production.

**Preflight results (owner, 2026-12-14):**
- `site_settings` does not exist, and `is_admin()` exists. admin.js calls
  `/rpc/is_admin` with no arguments, so the policies use
  `public.is_admin()`.
- `touch_update_signal()` reads `TG_ARGV[0]` through
  `normalize_change_type()`. With no argument it defaults to 'all', and
  it `RETURN`s `NULL`, so it must be an AFTER trigger.
- `normalize_change_type()` maps anything unrecognised to 'all'.
- **Owner rule:** don't add 'settings' to `normalize_change_type()`. It is
  shared, and the sync contract stays untouched. The trigger passes 'all'
  explicitly. A full refresh is right, because the flash bar shows on
  every page.
- The owner sent back check-only rows for Query A, not the trigger,
  policy and grant rows. Query B lacked `is_admin`, `bump_update_signal`
  and `get_update_signal`. Nothing in the CREATE file depends on those:
  - the trigger pattern follows from `RETURN NULL`;
  - the policy and trigger names follow the 8b preflight
    (`specials_public_read`, `set_updated_at_specials`,
    `trg_specials_update_signal`).

**supabase/applied/supabase-phase8c-site-settings.sql** (additive, re-runnable, in one
transaction):
- **The table:** `public.site_settings`, one row (`id smallint PK
  DEFAULT 1`, `CHECK (id = 1)`).
- **Columns:**
  - `flash_bar_enabled bool NOT NULL default false`;
  - `flash_bar_text`, ≤ 160;
  - `flash_bar_link`, ≤ 500 and matching
    `^(https://…|/path|page.html[?#…])$`, so no http:, javascript:,
    data: or //host;
  - `flash_bar_ends_at timestamptz`;
  - `deals_row_enabled bool NOT NULL default false`;
  - `fact_delivery`, `fact_notice`, `fact_how_to_order`, ≤ 80 each;
  - `updated_at`.
- **Comments:** on the table, and on `flash_bar_ends_at`. That one says it
  hides the bar only and never expires a discount; do not wire
  auto-expiry from it.
- **Seed:** `INSERT (1) ON CONFLICT DO NOTHING`, done before the triggers
  exist, so the first run doesn't bump the version.
- **RLS on:**
  - `site_settings_public_read` (SELECT, anon + authenticated,
    `true`);
  - `site_settings_admin_insert` / `_admin_update` (authenticated,
    `public.is_admin()`);
  - **no DELETE policy**.
- **Grants:** explicit SELECT to anon + authenticated, and INSERT/UPDATE
  to authenticated. Supabase usually grants these by default; they're
  explicit so the table works either way.
- **Triggers** (shared functions, unchanged):
  - `set_updated_at_site_settings`, BEFORE UPDATE FOR EACH ROW
    `handle_updated_at()`;
  - `trg_site_settings_update_signal`, AFTER INSERT OR UPDATE FOR EACH
    STATEMENT `touch_update_signal('all')`.
- Ends with `NOTIFY pgrst, 'reload schema'`, plus commented read-only
  post-run checks.
- Reviewed, not executed (no local Postgres).

**Admin "Content" tab** (`data-tab="content"`, pane `#content-tab`,
between Hero Carousel and Themes):
- It reuses `settings-grid` / `settings-card` / `form-group` /
  `form-help` and the Shown/Hidden `<select>` pattern of the other forms.
  **No admin.css change.**
- Cards:
  - **Flash sale bar:** status, text with a live "N / 160" count, an
    optional link, and "Hide after" (`datetime-local`). The hint reads
    "Hides the bar only. Discounts stay until you clear a product's
    original price."
  - **Deals row:** status, with a hint about original price. (Removed in
    8c-3, owner.)
  - **Fact row:** three inputs, with the hidden-while-empty hint.
- admin.js:
  - `loadAdminTabData("content")` → `loadSiteSettingsPanel()` (GET
    `?id=eq.1`). The tab is marked loaded only on success, so a reload
    never overwrites unsaved edits. If the table or row is missing, the
    status line says to run the SQL.
  - `readSiteSettingsForm()` validates the same limits as the CHECKs.
    It also refuses to show the bar with no text, or with an end time
    already past. Blank → null; the local time is stored as ISO UTC.
  - `saveSiteSettings()` runs through `runAdminAction` and PATCHes
    `?id=eq.1`. If 0 rows come back, it shows the "run the SQL" error.
    Then it calls `ensureContentVersionAfterWrite(baseline, "all")`
    (the trigger has normally bumped already), then
    `markPublicContentCacheDirty()`, then
    `dataSync.notifyDataChanged("update", "all")`.
  - Values are set only with `.value` / textContent.
  - The endpoint is `SITE_SETTINGS_ENDPOINT` in admin.js. It moves to
    config.js in 8c-2 (done: admin.js now reads
    `window.API_ENDPOINTS?.SITE_SETTINGS` with the old string as fallback).
- Logout already clears `loadedAdminTabs`.

**Verified:**
- `node --check` passes, and every new top-level name is unique across
  the admin page's scripts.
- A Node harness ran the new block with stubbed DOM and network. It
  checked:
  - the load fill, including UTC → local time;
  - the validation cases (no text, 161 characters, javascript:,
    //host, http:, a past end time, an 81-character fact);
  - that accepted links and the end time are stored as UTC;
  - a disabled bar with a past end time saves;
  - the PATCH payload;
  - 0 rows gives the "run the SQL" error;
  - success sends the sync with 'all'.
- **Not exercised in a real browser:** that needs an admin login and a
  live save.

### 8b-1. Phase 8b-1: what was built (awaiting owner SQL run + test/commit)
Files: supabase/applied/supabase-phase8b-migrate-specials.sql (new, owner runs it),
scripts/script.js, index.html, product.html (comment), api/p.js,
styles/product-card.css, styles/style.css, service-worker.js (v45 → v46),
this file. **No admin file touched.** No storage key renamed or removed, no
cart shape change, no RLS change.
- **SQL (additive, re-runnable):** copies every `specials` row into
  `menu_items` with the **same id** (`ON CONFLICT (id) DO NOTHING`). Reads
  specials columns through `to_jsonb(s)->>…`, so it doesn't depend on the
  exact specials schema. `original_price` only when above `price`;
  `is_available = is_active`; display_order after every existing menu item.
  `category = 'pastries'` and `tags = '{}'` are set **explicitly** (the repo
  can't confirm `category`'s nullability: the only file defining menu_items
  is archive/DANGER-DO-NOT-RUN-reset-reborn.sql.txt, not read), description/image COALESCEd to
  `''`. A commented read-only preflight lists menu_items columns that are
  NOT NULL with no default. `cta_label`, `is_special`, `badge_right_*` are
  not carried over. The 3 migrated dummy rows add a "Pastries" category chip
  until the owner deletes them.
- **Deploy order: run the SQL first, then push.** Code first means the Deals
  chip is hidden and `?special=` links show "no longer available" until the
  SQL runs. SQL first means the *old* storefront shows those 3 items twice
  for a few minutes (dummy data).
- **Storefront:** nothing public requests `/rest/v1/specials` any more
  (verified: zero hits on the mock across every run). Deleted:
  `loadStorefrontSpecials`, `setStorefrontSpecials`,
  `updateStorefrontSpecialsRow`, `normalizeSpecialItem(s)`,
  `buildSpecialsQuery`, `isSpecialItemActive`, `normalizeBadgeIcon`,
  `renderedSpecialItemLookup`, `getSpecialPageHref`,
  `orderProductCardDirectly`, `getProductItemFromElement`,
  `initProductCardOrderInteractions`, the specials image placeholder and the
  specials image-warm block. `SPECIALS_CACHE_KEY` and the existing
  `removeItem` cache-clear calls stay (keys unchanged); nothing writes them.
  update-sync's "specials" change type is still accepted;
  `runContentRefresh("specials")` now refreshes nothing.
- **Card:** one context set, `menu` and `featured`; the `specials` context,
  `product-card--special`, the SPECIAL right badge, `data-order-item` and the
  "Order now" button are gone. `cta_label` is gone from the featured and menu
  normalizers (neither table has the column; the admin never wrote it).
- **Deals view:** `TBStorefront` keeps `?view=specials` as the URL value
  (specials.html, LEGACY_ROUTES, the hero button and old links still land
  there). The view is now a filter: `state.entries` where
  `getComputedDiscount(original_price, price)` is truthy, the same test as
  the card chip. Chip / heading / pill say "Deals", count "N deals",
  no-results "No deals match 'q'." / "No deals right now.". Nothing
  discounted: no chip, and `?view=specials` falls back to the full shop
  (replaceState), as before. Separate specials state, the loading/error box,
  the "N specials match" hint and the `specials_matches` metadata on
  `search_no_results` are gone (deals are a subset of the menu, so the hint
  could no longer fire). Public API: `{ setItems, clear, labelForCategory,
  foldKey }`.
- **index.html:** the Specials row section is deleted; the hero button reads
  "See deals" (same href and `data-storefront-view`).
- **PDP:** `readParams` maps `?special=<uuid>` to the menu id and rewrites the
  URL to `?id=<uuid>` with replaceState + `spaManager.syncCurrentUrl()`
  (cold load and SPA). `renderSpecialProduct`, `findCachedSpecial`,
  `fetchSpecialRow`, `getSpecialsEndpoint` deleted; share links always use
  `/api/p?id=`.
- **api/p.js:** `?special=<uuid>` is treated as `?id=<uuid>` (menu_items
  fetch, target `/product.html?id=`).
- **CSS:** removed `.product-card--special`, `.product-chip--special`,
  `.product-chip-icon`, `@keyframes tbFlameFlicker`,
  `.storefront-specials-hint`, `.storefront-specials-row`,
  `[data-specials-row]`. The chip keeps its `storefront-chip--specials` class.
- **Service worker (owner decision):** v46; **admin-panel.html removed from
  PRECACHE_URLS** (the admin can't work offline since admin.js left the
  precache in 6b, so it only cost every visitor a download). It is still a
  network-first navigation. admin.css is not precached either.
- Verified headless with mock rows (4 menu items, 2 discounted, one with a
  former-special uuid; featured linked to a discounted one): no Specials
  row; Deals chip → 2 deals, aria-pressed right; search inside Deals; no-match
  falls back to other deals; pill removal; cold `?view=specials` → Deals;
  with no discounted rows → full shop, no chip, URL cleaned; quick add of the
  discounted brownie → cart `price` 8500, key `<id>::[]::`; cold
  `product.html?special=<uuid>` → URL `?id=`, full PDP with was/now/chip,
  Add to cart, share `/api/p?id=`; SPA order → `product.html?special=`
  (rewritten, SPA key synced) → `index.html?view=specials` (Deals) → Back
  (PDP). api/p.js run in Node with a stubbed fetch: `?special=` →
  menu_items, target `?id=`; bad id → 302. Screens: 390 light, 390
  Christmas, 1280 dark Halloween. (Headless gotcha: CSS transitions don't
  advance in virtual time, so a chip's pressed background can look stale in
  a screenshot; check `aria-pressed` or inject
  `*{transition:none!important}`.) The SQL was reviewed, not executed (no
  local Postgres).

### 8b-2a. Phase 8b-2a: what was built (awaiting owner test/commit + preflight run)
Files: scripts/admin.js, admin-panel.html, styles/admin.css,
supabase/applied/supabase-phase8b-preflight-specials.sql (new, read-only), this file. **No
precached file changed, so SW stays v46.** admin.js, admin.css and
admin-panel.html are not precached; admin.js/admin.css are network-first
since v45. No storage key renamed or removed, no RLS change, nothing
written to production.
- **admin-panel.html:** removed the Specials tab button and the whole
  `#specials-tab` pane: the form, the discount preview, the
  `[data-specials-auto-badge-row]` badge row, `#specials-cta-label` and the
  grid. Also removed the "Specials Items" stats card
  (`stat-specials-items-total`), the `count-specials` line and the footer
  "View Specials" quick link.
- **admin.js (−561/+29):**
  - Deleted functions: `renderSpecialsItems`, `saveSpecialsItem`,
    `editSpecialsItem`, `deleteSpecialsItem`, `resetSpecialsForm`,
    `updateSpecialsDiscountPreview`, `buildSpecialsAdminCardElement`, and
    the `window.*` exports.
  - Removed every caller: tab load/preload, sync refresh, tab-switch and
    logout form resets, debug refetch, import, reset-all, and the
    form/add/cancel/image-preview listeners.
  - Removed the `specials` entries from `ITEM_TYPES`,
    `DISPLAY_ORDER_MANAGED_TYPES`, `STORAGE_LIMITS_KB`,
    `getEndpointForType`, `getBucketForType`, the per-type grid, selector,
    label and render maps, `saveItem`, `ADMIN_IMAGE_PLACEHOLDERS` and
    `ORDERING_MAP`.
  - Deleted `SPECIALS_ENDPOINT`.
  - The stats mapping drops `specials_items_total`. The debug panel rows
    are now "Menu/Carousel totals" and "Carousel updated". The RPCs still
    return the specials fields; the admin just doesn't read them.
  - `updateItemCounts` and the storage estimate fetch no specials.
  - Check after the edit: no function lost its last caller.
- **Backup:**
  - Export writes no `specials` key; the format version is now `2.3.0`.
  - Import no longer requires `specials`. An old file's `specials` array
    is skipped, and the success message says "N old specials skipped (they
    are menu items since Phase 8b)".
  - Import and "Reset all data" no longer DELETE `/rest/v1/specials`.
- **Kept on purpose:**
  - `STORAGE_BUCKETS.specials`, with a comment. The migrated menu items'
    images live in that bucket, so storage usage still counts it.
  - The `${API_ENDPOINTS.SPECIALS}_data` cache clear in
    `markPublicContentCacheDirty`, now read inline from
    `window.API_ENDPOINTS` (keys are never removed).
  - The `"specials"` sync change type in the listener list and the
    normaliser. The sync contract is untouched; that type now refreshes
    nothing.
- **admin.css (−140):** every `.specials-admin-*` rule. In mixed selector
  lists only the specials selector was removed. Braces still balance.
- **Deviation:** `[data-specials-auto-badge-row]` in style.css moved to
  8b-2b. style.css is precached, so changing it here would have forced a
  SW bump in a phase that otherwise changes no precached file. The rule is
  now dead (nothing has the attribute).
- **Known side effect:** deleting a migrated menu item leaves its image in
  the `specials` bucket. `extractStoragePath` only matches the menu
  bucket, so the image is orphaned silently. It is not an error.
- **supabase/applied/supabase-phase8b-preflight-specials.sql (read-only):**
  - Query A lists, in one result set:
    1. functions whose source mentions specials;
    2. views and matviews whose definition mentions specials;
    3. everything in `pg_depend` on `public.specials`;
    4. triggers;
    5. policies;
    6. foreign keys pointing in;
    7. realtime publications;
    8. the row count;
    9. specials NOT in menu_items (must be 0);
    10. menu_items whose image uses the specials bucket.
  - Query B prints the full definition of each matching function.
  - Run them separately: the SQL editor only shows the last result.
  - Reviewed for SELECT-only, not executed ### 8b-2b. Phase 8b-2b: what was built (awaiting owner test/commit)
Files: styles/style.css, the 5 seasonal theme files, scripts/script.js,
specials.html, service-worker.js (v46 → v47), this file. **No admin file
touched** (none used any removed selector or token). No storage key, cart
shape, RLS or sync change. Nothing written to production.
- **style.css (−96 lines, deletions only):**
  - Every `#specials-container`, `.specials-section` and `.specials-grid`
    selector is gone (nothing renders them). Rules where specials was the
    only selector were deleted whole; in mixed lists only that entry went.
  - `[data-specials-auto-badge-row]` and the default
    `--tb-card-accent-special*` tokens are gone too.
  - The duplicated `[data-loading]` skeleton groups stay duplicated
    (out of scope).
- **Theme files:** the two `--tb-card-accent-special*` lines in each.
  Nothing read them.
- **script.js:**
  - `renderedFeaturedItemLookup` deleted (declaration, reset, write; it
    was never read).
  - `.specials-card` and `#specials-container .product-card` removed from
    the injected `#home-enhancement-styles`.
- **Kept on purpose:** `CONTENT_CONTAINER_IDS` and spa-manager.js
  `primeCmsLoadingState` still list `specials-container` (harmless;
  spa-manager stays out of the diff). `SPECIALS_CACHE_KEY`, the "specials"
  sync type and `?view=specials` stay (hard constraints).
- **Precache review:** menu.html and specials.html **stay** in
  PRECACHE_URLS, with a comment saying why. Offline, the precached stub
  still forwards to the precached index.html. Without it, the navigation
  fallback serves index.html *at* `/specials.html`, where
  `loadDynamicContent` has no matching loader and the shop stays empty.
- **specials.html:**
  - The comment now describes the Deals chip, and `og:description` reads
    "Discounted Toke Bakes cakes and treats…".
  - Beyond the to-do: `<title>` / `og:title` are "Deals | Toke Bakes" and
    the body text says "deals", because link previews show it.
  - The redirect script and the URLs are unchanged.
- **Verified headless** (mock Supabase, section 8):
  - the 390 grid has 4 cards and the chips All/Deals/Cakes/Cupcakes/Desserts;
    the Deals click gives 2 deals;
  - cold `?view=specials` at 1280 lands on Deals;
  - cold `specials.html?q=brownie` → `index.html?q=brownie&view=specials`
    (1 deal);
  - an SPA card click → PDP;
  - no request to `/rest/v1/specials`.
  - Computed styles of every header/main element are identical to HEAD at
    390 light, 1280 dark, 390 Christmas, 1280 dark Halloween and 390 dark
    Ramadan. The same-run pairs matched exactly; one apparent difference
    was run-to-run `content-visibility` timing, which also showed up
    between two HEAD runs.
  - Headless gotcha: after SPA → PDP → `history.back()`, the grid is still
    empty within the virtual-time budget on **both HEAD and this tree**.
    It's a headless timing artefact; check Back manually.

t.js are precached).

### 8b-2c. Phase 8b-2c: what was built (awaiting owner dump + run)
File: **supabase/applied/supabase-phase8b-drop-specials.sql** (new; the owner runs it after
saving `SELECT * FROM public.specials`). No frontend file changed, so no SW
bump. Reviewed, not executed (no local Postgres).
- **One transaction:** `BEGIN … COMMIT`. Any error rolls everything back,
  including the function rewrites.
- **Order:**
  1. Guard 0: the table exists and check 9 = 0, else RAISE.
  2. `CREATE OR REPLACE` `site_last_updated()` (specials term removed from
     the `GREATEST()`), `get_site_state_snapshot()`
     (`NULL::timestamptz AS specials_last_updated_at`) and `get_site_stats()`
     (`0::BIGINT AS specials_items_total`).
     - These are the live definitions from Query B with only those lines
       changed. Signatures, `SECURITY DEFINER`, `STABLE` and `search_path`
       are unchanged.
  3. Guard 2: RAISE if any function's source still matches
     `public.specials` or `FROM/JOIN specials` as a whole word. That covers
     `LANGUAGE sql` bodies, which record no dependency.
  4. `DROP TABLE public.specials;` with no CASCADE.
  5. `NOTIFY pgrst, 'reload schema'`.
- **Not touched:** `get_site_stats_counts`, `normalize_change_type`, the 4
  shared trigger functions, `get_update_signal` / `bump_update_signal` /
  `site_metadata`, the `specials` bucket.
- The file ends with commented read-only post-run checks:
  - the table is gone;
  - `site_last_updated()` still works;
  - the trigger functions are intact;
  - the other tables' triggers are intact.
  - The two stats functions need `can_access_admin_stats()`, so check them
    from the admin panel.
- **After it runs**, any client still on a pre-v46 script that requests
  `/rest/v1/specials` gets a 404 for that one request. The current
  storefront and admin make none.

**Inputs it was written from:**
**Preflight results (owner, 2026-12-14):**
- Functions that **read `public.specials`** and must be rewritten before
  the DROP:
  - `site_last_updated()`. **It feeds the content_version sync**:
    breaking it breaks admin-to-storefront updates. The owner explicitly
    approved rewriting its body: name and signature unchanged, specials
    taken out.
  - `get_site_state_snapshot()`.
  - `get_site_stats()`.
- `normalize_change_type()` has only `'specials'` string literals.
  **Leave it.**
- `get_site_stats_counts()` does **not** read the table. That corrects the
  earlier note in this file.
- **Owner preference:** keep every existing return signature and return
  0 / NULL for the specials fields. No column is removed, so there's no
  `DROP FUNCTION` + `CREATE` on functions the sync depends on; use
  `CREATE OR REPLACE` only. admin.js stopped reading those fields in 8b-2a.
- **Timestamps:**
  - `max(specials.updated_at)` = 2026-12-07 21:44:07+00;
  - `max(menu_items.updated_at)` = 2026-12-13 20:43:56+00.
  - So taking specials out of a "latest timestamp" calculation can't make
    `site_last_updated()` go backwards; check against its definition.
- **Query A (owner, 2026-12-14):**
  - Check 9 = **0** and the specials row count is 3: all rows are migrated.
  - No views, matviews, foreign keys or realtime publications reference the
    table. The `pg_depend` rows are its own indexes
    (`idx_specials_active`, `idx_specials_display_order`), columns,
    constraints, policies and triggers. The objects with both an `a` and an
    `n` row fit CHECK constraints and defaults, which depend on the table
    and on columns of that same table.
  - **2 policies** (`specials_admin_all`, `specials_public_read`) and
    **4 triggers** (`normalize_display_order_specials`,
    `set_display_order_default_specials`, `set_updated_at_specials`,
    `trg_specials_update_signal`). All of them go with the table.
- **Rules for the DROP file (owner):**
  - The trigger functions `handle_updated_at`, `touch_update_signal`,
    `set_display_order_default` and `normalize_display_order_conflicts`
    are shared with other tables. **Never drop them**; only the triggers
    go, with the table.
  - Use plain `DROP TABLE public.specials;`. **No CASCADE**, so an
    unexpected dependency makes it fail loudly instead of silently
    removing something.
  - `site_last_updated()` is `LANGUAGE sql` with a quoted body, so Postgres
    records no dependency on the table. The DROP would succeed and the
    function would only fail when called, which is the content_version
    sync. The three rewrites run **before** the DROP, in the same file,
    in this order.
- **The `site_last_updated()` timestamp check is confirmed (owner):**
  menu_items is 6 days newer, so the specials term isn't the maximum in
  the `GREATEST()`. Removing it leaves the value unchanged.
- Query B received (2026-12-14): the five definitions are the basis of the rewrites.

**Status of the preconditions (owner, 2026-12-14):**
- 8b-1, 8b-2a and 8b-2b are live and verified. The live admin runs the
  new admin.js (export 2.3.0, no specials key).
- The admin Export backup is saved.
- The `SELECT * FROM public.specials` dump is **not saved yet**; the owner
  does it before running the DROP.

1. **Owner backs up first (owner, 2026-12-13).** The DROP is irreversible
   and no code change can undo it. Before running it:
   - export a fresh backup from the admin panel (Settings → Export) and
     keep the JSON;
   - because the 8b-2a export no longer includes specials, also save the
     output of `SELECT * FROM public.specials` and the preflight results.

   The DROP SQL file's header repeats both steps.
2. Write the DROP from the preflight results. The DROP is the last
   statement in that file.
   - Rewrite `site_last_updated()`, `get_site_state_snapshot()` and
     `get_site_stats()` first (see above), with `CREATE OR REPLACE` and the
     same signatures.
   - Anything else that touches the sync still needs an explicit exception:
     `get_update_signal`, `get_content_version`, `bump_update_signal`, or a
     `site_metadata` trigger reading specials. If one shows up, stop and
     ask the owner.
3. Only once 8b-1 and 8b-2a are deployed and the live admin is confirmed
   to run the new admin.js. `cta_label` goes with the table.
4. The `specials` storage bucket stays (preflight check 10).
5. **Owner report to check, not assumed:** "fetchStorageJson (admin.js:6438)
   POSTs `/storage/v1/object/list/<bucket>` without `prefix`, so every
   bucket 400s." The current admin.js already sends it: `getBucketUsage`
   (≈6111 after 8b-2a) has `prefix: ""` (29aa069), and `fetchStorageJson`
   is ≈6086. Line 6438 matches the **pre-8a** admin.js (the stale-script
   case the v45 network-first fix addressed). After the 8b-2a deploy,
   confirm in DevTools that the live admin runs the new file (Sources line
   numbers, Network payload has `"prefix":""`). Debug only if the 400
   persists with `prefix` present.

### 8a. Phase 8a: what was built (awaiting owner SQL run + test/commit)
Files: supabase/applied/supabase-phase8a-menu-discount-lead-time.sql (new, owner runs it),
scripts/script.js, scripts/admin.js, admin-panel.html (menu form only),
styles/product-card.css, styles/style.css, service-worker.js (v43 → v44),
this file. No storage keys, no cart shape change, no RLS change.
- **SQL (additive, re-runnable):** `menu_items.original_price NUMERIC(12,2)
  NULL` (CHECK > 0) and `menu_items.lead_time_days INTEGER NULL` (CHECK
  1..365), column comments, `NOTIFY pgrst, 'reload schema'`. Existing RLS
  covers the new columns. (archive/DANGER-DO-NOT-RUN-reset-reborn.sql.txt was not read or
  changed; it is blocked for this agent.)
- **Deploy order:** the storefront works before or after the SQL (every
  menu query is `select=*`; a missing column just means no discount). The
  admin form also works before the SQL as long as both new fields stay
  blank: `saveMenuItem` sends `original_price` / `lead_time_days` only
  when a value is entered, or when the item being edited already had one
  (`form.dataset.hadOriginalPrice` / `hadLeadTime`, set by `editMenuItem`,
  cleared by `resetMenuForm`), so clearing a value sends null. Entering a
  value before the SQL has run fails the save with PostgREST's
  unknown-column error. **Run the SQL first.**
- **Rounding:** `getComputedDiscount` (script.js) and
  `calculateDiscountPreviewMeta` (admin.js) now round down, in integer
  cents (float division can turn an exact 29% into 28.999…). Also applies
  to the current specials cards/PDP and the admin specials preview.
- **Storefront:** `normalizeMenuItem` carries `lead_time_days`
  (`normalizeLeadTimeDays`: whole days 1..365, else null;
  `formatLeadTimeLabel`: "Needs 1 day's notice" / "Needs N days' notice").
  The card already drew was/now + chip for any item with `original_price`,
  so a discounted menu item shows it with no card change. New:
  `p.product-card-lead` under the price on any card that stands for a menu
  item (not specials, not an unlinked featured card).
  `resolveFeaturedMenuLinks` copies the linked menu item's
  `original_price` and `lead_time_days` (a discount belongs to the
  product). `buildItemsRenderSignature` now includes both, or a featured
  card would keep a stale price after only the discount changed.
- **PDP:** `buildPriceBlock(item)` (inside TBProductPage) draws was/now +
  chip or the plain price, shared by the menu and special views;
  `p.pdp-lead` under it. Cart price is still `price` (the discounted one);
  quick add of a discounted product verified: `price` 8500, the usual
  configuration_key.
- **Admin:** menu form gets "Original price (NGN, optional)" with a live
  hint (`#menu-discount-preview`, textContent: "Customers see: -15% OFF,
  was NGN 10,000, now NGN 8,500.") and "Notice needed (days, optional)".
  Validation: original price must be above the price; notice a whole
  number 1..365. The admin menu list cards don't show the discount yet
  (not in scope; open the item to see it).
- Verified headless with mock rows (discounted + 3 days, plain, 100→71
  float case, original below price + 1 day, featured linked to the
  discounted one): chips -15% / -29%, no chip when original ≤ price,
  labels, featured inherits, PDP was/now/chip/notice; 390 light,
  Christmas, 1280 dark. Admin rounding checked in Node (same results).
  Admin form not exercised in a browser (needs a login; no live saves).
- **Follow-up (owner report after deploy, SW v45).** "Original price" and
  "Notice needed" didn't persist in the live admin. Diagnosis: the code was
  right (Vercel served the 8a admin.js byte-for-byte; both columns exist,
  checked read-only; a headless run of the committed admin.js with stubbed
  network sends `original_price: 39, lead_time_days: 2` and reopening fills
  39 and 2). The owner's console line numbers (saveMenuItem frame 5093,
  fetchStorageJson 6438) match the **pre-8a admin.js** exactly: the
  browser ran old JS with the new admin-panel.html. Cause: admin.js,
  admin-auth-core.js and admin.css were served stale-while-revalidate,
  while the admin page itself is network-first, so the first admin load
  after a deploy paired new HTML with the previous script. Fix:
  `isAdminAssetPath` in service-worker.js routes those three files
  network-first (cache only as the offline fallback). Lesson: **any new
  admin form field is invisible to an old admin.js; after an admin deploy,
  confirm the console line numbers or Sources view show the new file.**
  The Storage list 400s were the same staleness: the `prefix: ""` fix is
  already in 29aa069; the stale script predates it. No change needed.
- **Logo 404 (images/logo.webp), same follow-up.** Not a reference in the
  repo: commit 56d01d6 moved logos to images/logos/, and browsers that ran
  older code still hold `images/logo.webp` in the theme logo storage values
  (`toke_bakes_global_theme_logo` / `toke_bakes_theme_logo`; keys
  unchanged). `ThemeManager.fixLegacyLogoPath` maps the six known logo
  files to images/logos/ in resolveLogoFile, updateThemeLogo, init and the
  storage sync; the stored value heals on the next persisted apply.
  Verified headless with the stale value seeded: old code requests
  /images/logo.webp, new code doesn't (admin and index).

### 7. Phase 7: what was built (commit 4ac141e)
Files: scripts/script.js, styles/product-card.css, styles/style.css,
index.html, product.html, order.html, privacy.html, terms-of-use.html (one
sprite symbol each), service-worker.js (v42 → v43), this file. No admin
files, no SQL, no storage keys, no cart shape change.
Owner decisions (2026-12-13): item 3 (availability) deferred to Phase 8 as a
per-product `lead_time_days`; the sticky mobile cart mini-bar dropped; quick
add on every menu-item card, featured included; an unresolved featured card
gets a WhatsApp "Ask about this" action.
- **Quick add.** `renderProductCard` puts "Add to cart"
  (`button.product-card-cta.product-card-cta--add[data-quick-add]`, the same
  CTA slot and styling as "Order now") on every card that stands for a menu
  item: catalogue (`menu`), PDP related/suggestion rows (`menu`), and
  `featured` cards whose `linked_menu_item_id` resolved. Never on specials
  (D2). The card carries `data-quick-add-id`.
  - Hidden when the product has a **required** option group
    (`menuItemNeedsOptions`, from `cachedMenuOptionMap`). Cards drawn before
    the option map arrived are fixed by `syncQuickAddButtons()`, which runs
    after every `getMenuOptionMap` and after each keyed-grid reconcile (cached
    cards). Optional-only groups still get quick add (nothing selected, as
    the configurator would).
  - `initProductCardQuickAdd` (document-level, bound once at boot): awaits
    the option map, re-checks required groups (→ follows the title link to
    the PDP), resolves the menu row (`findMenuItemForQuickAdd`: rendered
    lookup → `cachedMenuItems` → `getMenuItems`), then `addEntryToCart` with
    an entry identical to a configurator add with nothing selected: same
    `configuration_key` (`id::[]::`), so the lines merge. Toast "Item added
    to cart"; the button reads "Added" (disabled) for 1.5s.
  - **Unresolved featured card** (no `menu_item_id` match): no price, no
    link, so it gets `a.product-card-cta--ask` "Ask about this" →
    `wa.me/BUSINESS_PHONE_WAME` with "Hi Toke Bakes, I'd like to ask about
    "<title>"." (encodeURIComponent), outline style, pinned to the card
    bottom (`.product-card-actions--ask { margin-top: auto }`) so it lines up
    with the Add buttons. **Leaving `menu_item_id` blank on a featured row
    now has a visible cost** (see "Blocked on the owner" 2).
- **Row prev/next.** `enhanceProductRow(section)` runs at the end of
  `fillProductRow` (Specials row, PDP rows). Idempotent per track. Adds
  `.product-row-nav` (two buttons, `aria-controls` the track, labels
  "Previous/Next <heading>", icon `tb-i-chevron`, prev mirrored in CSS) to
  `.product-row-head`; click scrolls 90% of the track width (smooth unless
  reduced motion). Disabled at each end; hidden when the row doesn't
  overflow. Updates on setup/resize (ResizeObserver)/scrollend directly, on
  scroll via rAF. CSS shows the buttons at ≥769px only; there, and only once
  JS set `data-row-nav`, the track scrollbar is hidden (trackpad/shift-wheel
  still scroll). Phones unchanged (swipe). The featured row wraps on desktop,
  so it has no buttons.
- **Sprite:** new `tb-i-chevron` (FA Free 6.5.1 chevron-right, verbatim)
  in all 5 public pages.
- Verified headless (mock data incl. a required-option product and an
  unlinked featured row), 390 and 1280: buttons on the right cards, required
  one excluded (also after a late option map), two adds → one line qty 2 with
  the configurator's key, required featured → PDP, Specials keep "Order now",
  ask href encoded, nav visible/disabled/hidden correctly, scroll 727px with
  prev enabled after; SPA index → PDP → Back: PDP related row has quick add
  + nav, one add per click, index row re-enhanced once. Dark mode computed
  colours (nav: dark surface, light icon) and Christmas/Halloween
  screenshots. Admin login: no errors, FA intact (admin doesn't load
  script.js).
- **Known, not changed:** white CTA text on the light featured/menu orange
  gradient is low contrast (same as the existing "Order now"); belongs to
  Visual B's "orange for actions" pass. A keyed-grid card cached off-screen
  keeps its button until it is re-inserted (then synced); a click before
  that still routes to the PDP.
- Headless gotchas: rAF doesn't fire in these `--dump-dom` runs (polyfill it
  with setTimeout in the test to exercise SPA re-init); CSS transitions don't
  advance either, so check dark-mode colours with `transition:none`. The
  theme comes from the `website_themes` mock answer, not localStorage.

### Decorative effects removed (outside the phases, SW v41)
Owner decision: removed outright, not gated behind conservative perf mode.
Files: scripts/script.js, styles/style.css, styles/product-card.css,
service-worker.js (v40 → v41), this file. No admin files, no HTML.
- **Removed:** `initRipple` (+ its boot call and `data-ripple` attributes,
  `.ripple-effect`, `@keyframes enhancedRipple` / `themeRipple`); the 3D tilt
  (`initModern3DInteractions`, `bindModern3DCard`, `#modern-3d-styles`,
  `.interactive-3d` / `.is-interacting`); the scroll reveal
  (`setupHomeScrollReveal`, its IntersectionObserver, the `.reveal` rules in
  the injected block and in style.css); the cursor glow
  (`markCursorGlowTargets`, `initCursorGlow`, the
  `:where([data-cursor-glow="1"])` block, `.product-card[data-cursor-glow]
  ::after` and the empty `.product-card::after`).
- **Kept on purpose:** `#home-enhancement-styles` still injects the card
  layout helpers that shared its block (`height:100%`,
  `content-visibility`/`contain-intrinsic-size`, `overflow-wrap`, the mobile
  2/3-line clamp with `!important` that the compact card relies on); only its
  `.reveal` rules went. Ordinary `:hover`/`:focus-within` card lift, button
  shine and simple transitions stay. The hero scroll effect and the
  `tbCardEnter` entrance animation were not in scope and stay.
- product-card.css: `--tb-card-pan-x/y` (written only by the tilt, default
  `0px`) replaced by `0`, so `translate3d(0, 0, <z>)` renders exactly as
  before for everyone not mid-tilt. `.is-interacting` dropped from the
  `:is()`/`:not()` lists.
- Cart badge (v39): `#site-header .cart-link { overflow: visible }` stays as
  a guard (the badge sits outside the link box; the glow AND the ripple's
  inline `overflow:hidden` both used to clip it). The `.cart-link::after`
  `content:none` existed only for the glow halo and was removed.
- **Live search finding:** every keyed-grid filter pass called
  `schedulePostRenderEnhancements()` → `setupHomeScrollReveal()`, which
  rebuilt the observer, reassigned every card's stagger `transitionDelay`,
  removed `is-visible` from off-screen cards and faded re-inserted cards in
  again (760 ms, blur). A likely contributor to the card flicker fixed in 4a.
- Side effect: phones lose ~3px of empty space at the bottom of each card
  (the empty `::after` was an in-flow flex item there; on desktop the glow
  had made it absolute).
- Verified headless (mock data): home 390/1280, light/dark, after typing in
  the header search; product page; order page. Every formerly animated
  element is at full opacity, unblurred and visible; no visible opacity-0
  element in main; no reveal/3D/glow/ripple classes, attributes or style
  blocks left (the pre-change tree shows 17/15/16/13 of them).
- Phase 6c's "skip tilt, cursor glow, scroll reveal in conservative perf
  mode" item is superseded; only the hero scroll effect is left for it.

### 6c. Phase 6c: what was built (awaiting owner test/commit)
Files: index.html, product.html, order.html, privacy.html, terms-of-use.html,
scripts/script.js, scripts/theme-manager.js, scripts/chat-widget.js (one
attribute), styles/style.css, styles/product-card.css, service-worker.js
(v41 → v42), this file. No admin files, no SQL, no storage keys.
Owner scope change: the `shouldUseConservativePerfMode` gating was dropped
(nothing left to gate after the effects removal); the hero scroll effect is
unchanged.
- **Font Awesome → SVG sprite (public pages).** Each of the 5 pages starts
  `<body>` with the same `svg.tb-icon-sprite` (inline-hidden, outside the
  SPA swap regions) holding 15 `<symbol id="tb-i-NAME">`: search, xmark,
  cart, sun, moon, phone, instagram, tiktok (HTML) and warning, alert,
  utensils, fire, whatsapp, link, download (JS). Path data is verbatim FA
  Free 6.5.1 (CC BY 4.0, credited in the comment). The 3 cdnjs `<link>`s are
  gone from those pages. Usage: `<svg class="tb-icon"><use href="#tb-i-x">`.
  **A new icon needs a symbol added to all 5 pages identically.**
  8c-3 added `tb-i-truck` and `tb-i-clock` (17 symbols now). They are
  **Font Awesome Free 7.3.1** paths supplied verbatim by the owner, with
  a square `viewBox="0 0 640 640"`, so no width class; the sprite comment
  says so.
  - CSS (style.css, before `.theme-toggle .icon`): `.tb-icon` is 1em tall,
    `fill: currentColor`, `vertical-align: -0.125em`; width classes
    `--w75 / --w875 / --w1125 / --w125` reproduce the FA glyph widths
    (viewBox width / 512), so layout is unchanged. Rules that styled `i`
    (phone link, empty states, PWA button, the special chip's flame flicker)
    now target `.tb-icon`.
  - script.js "ICONS": `tbIcon(name)` (createElementNS) and
    `tbIconMarkup(name)` for the existing template strings; names are
    literals, never data. `TB_ICON_WIDTH_CLASSES` maps the width class.
  - The sun/moon keep classes `icon sun` / `icon moon`, so
    `updateModeToggleUI` and the `.theme-toggle .moon` CSS work as before.
  - Admin keeps FA (admin-panel.html untouched; theme-manager's admin-only
    `status.innerHTML` FA icons untouched; `.theme-status i` stays).
- **ThemeManager polling:** the 45s `setInterval` (and the
  `themeAutoUpdateTimer` property) are gone. Theme changes arrive through the
  update-sync handler (`registerRefreshHandler`, "theme"/"all"); the startup
  check and the focus/visibilitychange re-checks stay.
- **Image hints:** `getAdaptiveImageHints(index, { belowFold })`;
  `renderProductCard(..., { belowFold })` and `renderProductCards(..., options)`
  pass it through. `belowFold: true` for product rows (`fillProductRow`:
  Specials row, PDP related/suggestions), the catalogue (`renderMenuItems`,
  TBStorefront `reconcileCards`). Only the featured row keeps eager/high.
  width/height added to the three images that lacked them (cart row 76×76,
  configurator `#pc-image` 600×500 with `height: auto` added to its injected
  rule, chat avatar 40×40); all three already had fixed CSS boxes.
  - **Not changed:** `warmImagesFromItems` still preloads the first 6
    catalogue images (and 8 featured) at auto priority right after render,
    so the catalogue's first 6 images are still fetched on load; the hint
    change removes their *high* priority, not the bytes. Dropping the
    catalogue warm-up is a one-line follow-up if wanted.
- **srcset: no-go.** Read-only production check (owner-approved,
  2026-12-13): every `image` in menu_items (4), featured_items (3),
  specials (3) and hero_carousel (3) is a repo path (`/images/menu/…`,
  `/images/featured/…`, `/images/specials/…`, `/images/hero/…`) and none of
  those folders exist. Nothing lives on Storage, so there is nothing to
  transform. The render endpoint answered "Object not found" for a probe
  path in every bucket, which says nothing about whether transforms are
  enabled (Storage looks up the object first).
- **Upload compression (admin.js `compressImage`, the only sizing lever):**
  long edge capped at 1000px for every bucket, WebP q0.85. The quality
  step-down only triggers above `STORAGE_LIMITS_KB` (menu/featured 2000,
  specials/carousel 5000) measured against base64 length, so in practice it
  never triggers. Run on 5 real cake photos (Wikimedia Commons, 3113–3500px)
  with the exact algorithm in Chrome: 1000px q0.85 → 49 / 103 / 106 / 205 /
  255 KB (every one at q0.85). The same photos at 800px q0.80 → 29–125 KB
  (about half); at 600px q0.80 → 21–86 KB (about a third).
  Assessment: a compact card is about 175 CSS px (350–525 device px at 2–3×)
  with a 1:1 crop, so 1000px is about 2× what a card needs. But the same
  file is the PDP main image (~360 CSS px wide on phones, ~1080 device px
  at 3×), so 800px is the sensible floor for one-file-per-product. Hero
  carousel images get the same 1000px cap but display full-width on desktop:
  they are undersized there, not oversized. Also found: the "minimum 500px"
  step sets width and height independently, so a wide photo is
  **stretched** (3264×1305 → 1000×400 → forced to 1000×500).
  Recommendation (admin change, owner decides, not built): per-bucket caps
  (menu/featured/specials 800px q0.80; carousel ~1600–1920px q0.80), a real
  byte target (~150 KB) measured on bytes not base64, and a proportional
  minimum-size rule.
- **Measured** (headless 390×844, mock Supabase, cdnjs and Google Fonts on the
  real network, cold profile, 2 runs each):
  | Page | Requests | Bytes (local uncompressed) | First card |
  |---|---|---|---|
  | index | 40 → 37-38 | 1,263 → 1,081-1,117 KB | 3.2-3.6 s → 2.1-2.6 s |
  | product | 32 → 29-30 | 828 → 646-682 KB | 2.8 s → 1.8-2.5 s |
  | order | 27 → 25 | 825 → 679 KB | (no cards) |
  Real transfer removed per cold load: all.min.css 18.9 KB + fa-solid-900.woff2
  156.5 KB (gzip/woff2), plus fa-brands-400.woff2 117.4 KB whenever the
  footer icons render (it didn't load inside the headless window). Added:
  the sprite, 8.4 KB raw / 3.5 KB gzipped per HTML page, plus ~1 KB gzipped
  of JS/CSS. Net ≈ −171 KB per cold load (−288 KB with the brands font), and
  one less render-blocking third-party stylesheet. The first-card times
  include real cdnjs latency from this machine; treat them as direction,
  not a benchmark.
- Verified headless: header/footer/no-results/PDP share/order "no longer
  available" at 390 and 1280, light/dark, Christmas and Halloween, all
  pixel-equivalent to the pre-change screenshots (the no-results block sits
  3px lower: inline-SVG baseline vs the font glyph's line box). Every
  `use` resolves, no `i.fa*` left on public pages, 0 cdnjs requests, after
  SPA hops index → product → order → privacy too. No 45000ms interval
  registered; the theme sync handler is registered. Admin login screen still
  loads FA (all.min.css + solid font), icons render, no errors.
- Not done (outside the owner's 6c list): the dead `#loader img` selectors
  in order/product/privacy/terms inline `#logo-critical` and theme-manager
  ≈827; ThemeManager fetching the active theme twice at startup (init +
  `checkForThemeUpdates`) and on both focus and visibilitychange.
- Headless gotchas (harness): with `--virtual-time-budget`, programmatic
  scrolling leaves the scrolled-to area unpainted in screenshots; hide the
  sections above instead (`display:none`). CSS animations stay at frame 0,
  so screenshots need `*{animation:none!important}`, not just the card one.
  cdnjs does not host FA's SVG files; they are in the npm package
  (`@fortawesome/fontawesome-free@6.5.1/svgs/…` on jsDelivr).

### 6b. Phase 6b: what was built (awaiting owner test/commit)
Files: styles/admin.css (new), styles/style.css, admin-panel.html (one
line), service-worker.js (v39 → v40), this file. No JS logic, no SQL, no
storage keys, no public HTML.
- **admin.css:** 316 whole admin-only rules plus the admin halves of 7
  split rules (411 selector entries), moved verbatim out of style.css in
  original source order, each inside its original `@media` wrapper.
  style.css 144,692 → 96,371 bytes (7,302 → 4,853 lines); public pages fetch
  it twice with the default theme. Keyframes and tokens stay in style.css.
- **Classification:** a selector is admin when it has a class/id that
  occurs in admin files (admin-panel.html, admin.js, admin-auth-core.js) and
  in no public page or public script. `.item-card*` counts as admin: public
  JS names it only in generic selector lists (script.js injected style and
  the ripple list); no public markup uses it.
- **Mixed rules are split** (admin selectors → admin.css at their original
  relative position, public selectors stay with identical declarations):
  `html[data-overlay-ready="0"] …` (#custom-popup-overlay,
  .confirmation-dialog), the dark `.theme-card` list, both `.navbar a,
  .admin-navbar a` overrides, the `.theme-card` radius list, the 768px grid
  list (.items-list, .specials-admin-grid, .carousel-admin-grid) and
  `.form-group input/textarea/select`. Leaving them whole would flip the
  cascade (the late `.admin-navbar a` override would lose to the moved base
  rule).
- **15 admin selectors deliberately stay in style.css** (they used to
  LOSE to a later public rule of equal specificity on the same element; in
  admin.css they would win):
  - `.btn-admin`, `.btn-admin:hover`, `.btn-admin:active`, `.btn-danger`,
    `.btn-danger:hover`: the buttons are `class="btn btn-admin"`, and the
    later public `.btn`, `.btn:hover`, `.btn:active` won. Moved, every admin
    button lost its pill radius, weight and padding (seen in the 6b
    computed-style diff, then fixed).
  - `.form-group textarea`, `.form-group select` (+ `:focus`) and
    `.stats-range-control select`: the later `[data-theme="dark"] textarea`
    / `select` (+ `:focus`) won in dark mode (form-field background and
    border).
  - `.form-group input` (+ `:focus`), `#carousel-display-order` (+ `:focus`,
    dark): kept conservatively (`:not()` specificity isn't computed by the
    checker); keeping a rule in place is always safe.
  Found by testing every (admin selector, later selector, same specificity,
  overlapping property family) pair for a common element on the real admin
  DOM (light, dark, dark+Christmas; with cards, popup, toast and dialog
  built), then keeping every admin selector that lost to a rule staying in
  style.css, to a fixpoint. **Rule for new admin CSS:** an admin rule meant
  to lose to a public rule of equal specificity (e.g. a base `.btn-*`
  variant, a form control the dark theme restyles) stays in style.css;
  everything else admin goes in admin.css.
- **Link order (the known risk):** the link is
  `<link rel="stylesheet" href="styles/admin.css">` directly **after the
  inline theme `<script>`**, not directly after `#base-stylesheet`. That
  script appends `#theme-stylesheet` while parsing, so the theme link lands
  before admin.css; ThemeManager swaps with `insertAdjacentElement("afterend")`
  on the current link and never re-appends, so admin.css stays last. Do not
  move the link above the script, or the second style.css copy (default
  theme) beats every admin rule of equal specificity.
- **Precache:** `scripts/admin.js` removed from PRECACHE_URLS; admin.css not
  added. Both are cached on the first admin visit by the existing
  script/style stale-while-revalidate route. admin-panel.html stays
  precached.
- **Verified:** a move-proof script (all 1,193 selector entries accounted
  for; every moved selector/declaration triple appears unchanged in
  admin.css; both files keep base order; exactly the 15 kept selectors
  remain); `git diff --color-moved` (2,287 of 2,368 added non-blank lines
  detected as moved; the rest are wrappers, the header, split selector
  lists and short lines); a headless computed-style diff of every element
  (+ ::before/::after) on admin-panel.html, base 46043e8 vs this tree, at
  390/1280 × light/dark × default/Christmas: 5 of 8 identical, the other 3
  differ only in properties that differ equally between two runs of the
  same tree (scrollbar-color theme-load timing, a toast/dialog transition).
  On index/product/order, none of the 254 moved selectors matches any
  element; 1280 runs identical, 390 residuals are script.js runtime state.
  Link order checked on load and after live ThemeManager swaps (valentine,
  ramadan). Hover/focus are not in the dump; the pair test covers them by
  stripping the pseudo-class.

### 6a. Phase 6a: what was built (commit cc70cd9)
Files: index.html, product.html, scripts/script.js, styles/style.css,
styles/product-card.css, service-worker.js (v37 → v38), this file. No admin
files, no SQL, no storage keys.
- **Gate:** the #loader splash is gone (element, `#loader-critical`, its
  style.css rules, `initHomeLoader` with `MIN_VISIBLE_MS`/`MAX_VISIBLE_MS`,
  `__tbInitialContentReady`, `__tbInitialLoaderLogo`, the
  `tb:initial-content-ready` event). index.html's `finalizeThemeReady` now
  sets `app-ready` (+ `data-app-ready`/`data-loader-seen`); the inline
  failsafe is 4s (was 20s) and doesn't need #loader. Class names unchanged.
  `loadDynamicContent` no longer awaits the theme (`waitForThemeReady`
  deleted). The `--tb-loader-bg` preload background stays (pre-paint colour).
- **Skeletons:** `buildSkeletonCards` / `showSkeletonCards` /
  `isContainerPlaceholder` (top level, script.js "SKELETONS"). The same
  markup is static in index.html (3 featured, 8 catalogue) and product.html
  (`.pdp-skeleton`), so first paint has them. CSS "Skeletons (Phase 6)" at
  the end of product-card.css: theme tokens only, compact on phones, no
  shimmer under reduced motion. **Skeleton containers never get
  `data-loading`**: the old loading CSS sets `opacity:0` on every child of a
  data-loading container. For the same reason spa-manager's
  `primeCmsLoadingState` was left alone (it only marks `.loading-message`).
  Phone grid: `#menu-container > :not(.product-card)` spans full width, so
  the selector now also excludes `.product-card-skeleton`.
- **15s failsafe** (`SECTION_LOAD_FAILSAFE_MS`) replaces the fake 5s "empty"
  timers. Catalogue → `showMenuErrorState` (error + "Try again", which calls
  `loadMenuItems(true)`; also used for a real error with no cache). Featured →
  hidden. PDP → `renderLoadError`. A late success renders over it.
- **Dead code removed:** `loadSpecialItems`, `renderSpecialItems`, the
  "specials" page loader; `runContentRefresh("specials")` now refreshes only
  the storefront specials + PDP.
- Not changed: the hero carousel's own loading state; the `#loader img`
  selectors in other pages' inline `#logo-critical` and in theme-manager.js
  (they match nothing; the pages are edited in 6c, theme-manager is shared
  with the admin).
- **Measured** (headless, 390×844, mock data, virtual time; Google Fonts and
  cdnjs answered by the mock): requests 41 → 41, bytes 1,306 → 1,294 KB
  (cold). Page visible: cold ~1.7-2.9s behind the splash → ~1.4-1.8s with
  skeletons; first card in the DOM ~1.7-3.0s both before and after (run-to-run
  noise is larger than any difference; the data path is unchanged). Warm
  (cached) load: cards at ~60ms and now visible at ~60ms; before, the splash
  kept them hidden for at least `MIN_VISIBLE_MS` (1.8s), and in headless until
  its 12s cap (no frames → carousel never "ready").
- Headless gotcha: a slow mock server doesn't test the failsafe, because
  virtual time pauses while a real fetch is pending. Stub `window.fetch` in
  the test script with a never-settling promise instead.

### Header brand art + cart ring (outside the phases, commit 7a42649)
Files: index.html, order.html, product.html, privacy.html,
terms-of-use.html (the 5 pages with the shared header; menu.html and
specials.html are redirect stubs without one), styles/style.css,
scripts/theme-manager.js, service-worker.js (v35 → v36), images/brand/
(new), this file. No admin files.
- Header: the roundel `img.logo-sm` + `<h1>Toke Bakes</h1>` are replaced by
  `h1.brand-lockup[data-fixed-logo]` inside the same `a.brand.brand-home`
  (aria-label unchanged). Inside it: `picture.brand-art--colour` (colour
  lockup; `<source media="(max-width: 768px)">` = the roundel) and
  `img.brand-art--white` (white lockup, `loading=lazy`). Every image has
  `alt="Toke Bakes"`, so the h1 keeps its name. CSS ("Header brand art" at
  the end of style.css, plus a few lines in each page's inline
  `#logo-critical` style so nothing flashes at 480px): light = colour
  lockup, dark = white lockup, phones (≤768px) = colour roundel in both
  modes. 52px tall (44px on phones).
- **Owner decision: the header brand art is fixed; seasonal themes change
  colours only.** `ThemeManager.updateThemeLogo` skips images inside
  `[data-fixed-logo]`. The hero logo, the #loader logo and the admin logo
  still follow the theme, as before. images/logos/* and the theme CSS are
  untouched; the admin Themes tab is unchanged.
- Cart button: `#site-header .cart-link` loses the border, pill background,
  shadow and the `.navbar a::before` underline (they overlapped the count
  badge and clipped the number).
- Specificity gotcha: `#site-header .brand-lockup img` must not set
  `display`, or it outranks the show/hide rules (and the inline critical
  rule must hide `.brand-lockup .brand-art--white`, not `.brand-art--white`).

### Brand assets (images/brand/): replace by overwriting, no code change
| File | Content | Used for | Format |
|---|---|---|---|
| `header-banner-white.webp` | white lockup | header, >768px, every theme and mode (Visual A-1; over the hero from A-2b), shown 60px high (A-2b) | transparent WebP, trimmed to the artwork, ~480px wide, ~2:1 |
| `header-lockup-white.webp` | one-line white lockup: roundel + "Toke Bakes" | header on phones (≤768px), every theme and mode (A-2b review 3), 44px high (176px wide); 36px below 360px | transparent WebP, 560×140 (4:1). Replaces `header-roundel-white.webp` (deleted) |
| `header-banner.webp` | colour lockup | **deleted** (owner, A-2b review 3); unused since Visual A-1 | — |
| `header-roundel.webp` | colour roundel only | **deleted** (owner, A-2b review 3); unused since Visual A-1 | — |
- The white roundel (A-1) was cut with PIL: the disc's connected pixels
  (alpha > 8, every component ending at x ≤ 205) with a 5px dilation, so
  no sliver of the "T" comes along. Then padded square and resized to 192.
- The current files were generated from `images/new-banner.webp`: colour
  from its committed version (an older lockup, tagline "Cakes & More"),
  white from the white version the owner saved over it in the working tree
  (tagline "CAKES"). The roundel is cut from the colour lockup.
- Any aspect ratio works: the CSS fixes the height, and width follows the
  file. Keep the artwork trimmed (no empty margin), or it renders small.
- The service worker serves `/images/brand/` **stale-while-revalidate**
  (other same-origin images are cache-first for 30 days) and does not
  precache it, so an overwrite reaches a returning visitor on their next
  load without an SW_VERSION bump. The width/height attributes in the
  markup only reserve space; a new ratio causes a small one-time shift.

### 5. Phase 5: what was built (commit 027a01a)
Files: scripts/script.js, index.html, styles/style.css, service-worker.js
(v34 → v35), this file. No admin files, no SQL, no storage keys, no new
analytics events.
- **Row helper** (top level, after `renderProductCards`):
  `createProductRow({title, className})` builds
  `section.product-row[hidden]` > `.product-row-head` > `h2.product-row-title`,
  then `.product-row-track[data-catalogue="true"]` (so phones get the compact
  card). `fillProductRow(section, items, context)`: empty → hide, no message;
  same items as last time (signature in `data-row-signature`) → no re-render.
- **Specials row** (index.html, static markup between the featured row and
  `#catalogue`, `[data-specials-row]`, heading "Specials", "See all" =
  `a[data-storefront-view="specials"]`, which 4c's capture handler switches
  in place). Filled from `setStorefrontSpecials` via
  `updateStorefrontSpecialsRow` (first 8, display order, "specials" cards
  with "Order now"). Load error with nothing cached → hidden; a failed silent
  refresh leaves it alone. **Hidden while the Specials view is on** (owner
  plan approval): TBStorefront's `syncChipPressedState` toggles
  `data-view-suppressed` and sets `data-view-synced`; before that the row
  follows `?view=` from the URL, so a cold `?view=specials` load never flashes it.
- **Related products** (TBProductPage): `getRelatedItems(item, force)` =
  same category (in display order), then shared tags (most shared first),
  then newest `created_at`; max 4; current item excluded. Keys go through
  TBStorefront's `fold` (now exported as `foldKey`), so "Cakes" = "cakes" and
  accents fold like the chips. `updateRelated` runs on every
  `renderMenuProduct`, **including the unchanged-signature early return**,
  so a live menu edit refreshes the row; a silent refresh passes `force`
  (fresh `getMenuItems(true)`). Shared menu-list code: `getMenuList`.
  Special pages have no related row (specials have no category/tags).
- **PDP suggestions** (not found / no longer available) now use the same
  row instead of the 2-column grid; old `.pdp-suggestions-*` CSS removed.
- CSS: "Product rows (Phase 5)" block at the end of style.css. Horizontal
  scroll-snap row at all widths (220-260px cards on desktop; on phones
  `minmax(150px, 44%)`, bleeding to the screen edge). Link colour
  `--primary-strong`, `--primary` in dark mode (dark doesn't redefine
  `--primary-strong`).
- Known, not changed: row images use `getAdaptiveImageHints(index)`, so the
  first row cards are eager/high priority even below the fold. Phase 6
  (images) should pass a below-the-fold offset.

### 4c. Phase 4c: what was built (commit 1dc1bf5)
Files: scripts/script.js, scripts/spa-manager.js, specials.html, index.html,
styles/product-card.css, styles/style.css, sitemap.xml, service-worker.js
(v33 → v34), this file. No admin files, no SQL, no storage keys added or
removed (specials reuse the `${SPECIALS}_data` cache).

Owner decision (4c): **specials show only behind the Specials chip**; the
"All" grid stays menu-only. Addition: when an "All" search finds no menu
items but active specials match, the no-results box shows "N special(s)
match 'q'", linking to `index.html?view=specials&q=…`.
- **Loader:** `loadStorefrontSpecials(force, silent)` (top level) runs in
  `loadStorefrontContent`'s `allSettled` next to featured + menu. 60s cache,
  same key as the old specials page. It fills `renderedSpecialItemLookup` and
  calls `TBStorefront.setSpecials(items | null, "error")`. A failed *silent*
  refresh keeps the current data. `runContentRefresh("specials")` now also
  calls it on the storefront, so admin edits show live.
- **TBStorefront view:** `state.view` ("" or "specials"), `specialEntries`
  (same matcher; specials have only title and description), `specialsStatus`
  idle/ready/error, and a separate `specialCards` cache (ids from two tables).
  `getPool()` feeds `getFiltered` and the fallbacks. Cards are built with
  context "specials" ("Order now", link to `product.html?special=`).
  States: loading box (class `storefront-loading`, **not** `loading-message`,
  which the menu loader reads as "not loaded"), error box with "Show all
  products", and no active specials → the view is dropped and the URL
  replaced.
- **Chips:** All, **Specials** (`button[data-storefront-view]`), then the
  categories. The row also shows with fewer than 2 categories if there are
  specials. Specials and category are exclusive; both push. Pill "Specials
  ×". Heading `#catalogue-heading` switches "Shop all" ↔ "Specials". Count
  "N specials". The no-results "Browse" list has a Specials chip
  (`data-storefront-browse-view`, clears the query).
- **URL:** `?view=specials` (anything else ignored); a view drops
  `category`. Restored on fresh views and `spa:sameroute`. A fresh view
  with `view=specials` scrolls the grid into view once (`revealPending`).
- **Links to the view** (`a[data-storefront-view]`: hero "Seasonal
  specials", specials hint) are caught in a **capture-phase** click listener
  on the storefront and switch in place, so there is no SPA re-swap.
  Elsewhere they navigate normally. The PDP breadcrumb "Specials" links to
  `index.html?view=specials`.
- **specials.html** is a redirect stub (like menu.html): keeps the query,
  sets `view=specials`, keeps the hash. `SPAManager.LEGACY_ROUTES` targets
  may now carry a query; its params are added unless the link sets them.
  Removed from sitemap.xml, kept in PRECACHE_URLS.
- **search_no_results** metadata is now `{query, category, view,
  specials_matches}` (additive). Dedupe key includes the view; nothing is
  logged in the Specials view until specials have loaded.
- **Now unused:** `loadSpecialItems` / `renderSpecialItems` and the "specials"
  page loader entry (no page has `#specials-container`). Remove in Phase 6
  with the loader rewrite.
- The admin "View Specials" link (admin-panel.html, `target=_blank`) still
  points at specials.html and reaches the view through the stub. It was not
  changed.
- Headless: the harness can't scroll in `--dump-dom` (even a manual
  `body.scrollTop` doesn't stick), but `--screenshot` runs do show the
  reveal.

### 4b. Phase 4b: what was built (commit c593062)
Files: scripts/script.js, styles/style.css, styles/product-card.css,
index.html, service-worker.js (v32 → v33), this file. No admin files, no
SQL, no storage keys added or removed.
- **Matcher** (TBStorefront): per-field folded text (title, category, each
  tag, description with a folded→original index map). Every token must
  match. Word-prefix at any length; mid-word substring only for tokens of 4+
  chars. Score per token: 1 title prefix, 2 title substring, 3 tag/category,
  4 description; rows sorted by total, ties keep display_order. The
  acceptance cases pass against mock data ("pe" none, "cho" brownie, "cake"
  vanilla → cupcake → cheesecake, "creme" = "crème").
- **Snippet**: `p.product-card-snippet` after the title, built with
  textContent + `<mark>`, only when a token matched in the description
  alone. It hides the card's `.product-card-desc` (CSS sibling rule) and
  stays on the compact phone card (2-line clamp). Cards are cached, so
  `applySnippet` sets/removes it on every render.
- **Count**: "N products" / "N result(s) for 'q'".
- **Active filters**: `[data-storefront-active]` pills (query ×, category ×,
  "Clear all" when both). Category removal pushes; query removal replaces.
- **No results**: `reconcileCards` takes `{before, after}` extra nodes. Grid
  = message box (with "Browse a category" chips that **clear the query** and
  set the category; owner-approved) → up to 4 fallback cards as direct grid
  children (featured-linked first via the now top-level
  `readFeaturedMenuIds`, then display_order, limited to the active category) →
  "Ask about a custom order" wa.me link pre-filled with the query (same tab,
  per 4dcf773).
- **Chips sorted by count** (then label), per spec.
- **Catalogue grid uses `auto-fill`** (storefront block only), so one or two
  results keep card width instead of stretching across the row (an
  `auto-fit` problem from before 4b, which search made common).
- **`search_no_results` analytics** (owner addition): `trackSiteEvent`
  with `metadata: {query, category}`. Fires after the query settles
  (1200ms), immediately on submit, on a fresh view with `?q=`, and as a flush
  when the field is cleared, the category changes, the view changes or the
  tab is hidden. Deduped per query+category per storefront view, so
  returning to the view (e.g. Back from another page) can log it again. **`log_site_event` stores metadata
  unclamped**, so the client clamps: control chars stripped, whitespace
  collapsed, 100 chars max, no trailing lone surrogate. Not shown in the
  admin stats (would need admin.js + SQL). Query it in Supabase:
  `select metadata->>'query', count(*) from site_events where
  event_name='search_no_results' group by 1 order by 2 desc;`

### 4a. Phase 4a: what was built (commit e04835d, plus the keyed-grid fix)
Files: index.html, menu.html, specials.html, order.html, product.html,
privacy.html, terms-of-use.html, scripts/script.js, scripts/spa-manager.js,
styles/style.css, service-worker.js (v30 → v31), sitemap.xml, this file.
No admin files, no SQL, no storage keys added or removed.
- **Header** (identical on the 6 full pages): `a.brand.brand-home` → index.html,
  `form.header-search[data-header-search]` (role=search, GET index.html,
  `input[name=q][data-header-search-input]#site-search`, own ×
  `[data-header-search-clear]`), `nav.navbar` with the cart (`#cart-count`)
  and `#themeToggle`. Nav links and hamburger removed. CSS: "Site header"
  block at the end of style.css, scoped to `#site-header` (the admin header
  shares `.header-inner`/`.brand`/`.logo-sm`/`.theme-toggle`). Phones
  (≤768px): search on its own full-width row. The `.navbar` wrapper and its
  `.navbar a` rules stay, because they style the cart link.
- **Deleted:** `initMobileMenu` + its call, SPAManager `reinitMobileMenu`,
  every `.navbar ul` / `.navbar-toggle` rule, the in-catalogue search box and
  its CSS/handlers.
- **TBStorefront:** filters on every keystroke; only the URL write is
  debounced (300ms replaceState). Chip click → pushState. `?q=&category=`
  restored per page view (`state.viewContainer`), header text typed while
  the grid loads wins over the URL. An unknown category is dropped from the
  URL. Scroll to `#catalogue` once when a query starts (smooth unless reduced
  motion). Submitting from another page → `spaManager.navigateTo("index.html?q=…")`.
  The matcher itself is unchanged (4b).
- **SPAManager:** `syncCurrentUrl()` (called after every storefront
  push/replaceState); popstate on the same path dispatches a cancelable
  `spa:sameroute` event, and TBStorefront claims it to re-filter in place
  (no swap, no scroll to top). `SPAManager.LEGACY_ROUTES` (`menu.html` →
  `index.html`) is applied in `normalizeUrl`.
- **menu.html** is a redirect stub (inline `location.replace` keeping query
  and hash, meta refresh, canonical/og → index.html, noindex). It stays in
  PRECACHE_URLS and is dropped from sitemap.xml.
- **menu_view** fires from TBStorefront once per storefront view, when the
  catalogue first renders; the menu.html branch in `trackCurrentPageView` is
  gone. If the catalogue fails to load, no menu_view is logged for that view.
- **Keyed grid update (fix after e04835d, SW v31 → v32).** The grid used to
  be rebuilt with `replaceChildren` on every keystroke, so every card was
  re-created and replayed `tbCardEnter` (a flicker). `TBStorefront` now
  reconciles: `state.cards` caches card elements by product id (fallback
  `title:<title>`); a render removes only the cards that dropped out,
  inserts only new or returning ones, and leaves kept cards in place.
  Kept cards that must move get `data-tb-settled="true"`, which turns off
  the entry animation (product-card.css), because re-inserting a node
  restarts it. The cache resets when the data signature or the grid
  element changes. "Show more" goes through the same path. 4b's ranking
  will reorder cards; the reconciler already handles that.
- Headless gotcha: after a smooth scroll starts, `--dump-dom` stops
  producing frames, so the test script must shim `requestAnimationFrame` with
  `setTimeout` before any SPA navigation. Use `--force-prefers-reduced-motion`
  to measure scroll positions.

### 2a. Phase 2: what was built (commit a26777d)
Files: index.html, scripts/script.js, scripts/carousel.js, styles/style.css,
service-worker.js (SW_VERSION v24 → v25).
- Compact hero: no min-height, smaller type. On phones (≤768px) the hero logo
  and the two side panels are hidden. At 390×844 the hero is about 243px tall
  and the first product card is on the first screen.
- index.html section order: hero → featured row → "Shop all" catalogue
  (search box, category chips, product count, grid, "Show more") → about block.
  The hero CTA "Shop now" jumps to `#catalogue`.
- On phones the featured row scrolls sideways.
- The catalogue reuses `#menu-container` with `data-catalogue="true"`.
  `renderMenuItems` hands it to `window.TBStorefront` (an IIFE in script.js),
  which filters the in-memory menu list. Matching ignores case and accents and
  covers title, description, category and tags. Chips are built from the data.
  "Show more" adds `PAGE_SIZE` cards at a time. Handlers are delegated from
  document and bound once.
- `loadStorefrontContent()` loads the featured row and the catalogue in
  parallel (`Promise.allSettled`).
- Customer-facing text cleaned up. The featured row now hides itself when it
  is empty or fails with no cache, instead of saying "Admin can add items…".
  The carousel's "Add a hero slide in the Admin panel" message is removed. The
  config/specials errors no longer mention config.js or endpoints. Rule: no
  admin or developer wording in any public empty or error state.
- Verified headless against mock data, without touching production (see
  section 8): 12 cards, then "Show more", search, chips, no-results, clear,
  empty featured row, no "admin" text.

### 2b. Phase 2: gaps against the approved plan (fix or re-approve first)
1. ~~`PAGE_SIZE` is 12~~ **Fixed in Phase 3:** now 24 (D4).
2. ~~Pick one home for Phase 3+ code~~ **Decided (owner, Phase 3):** script.js,
   as IIFEs on `window` (`TBStorefront`, `TBProductPage`). No
   `scripts/storefront.js`: a new file would need a `<script>` tag on all 6
   public pages, because SPA swaps don't load page-level scripts.
3. Not built yet, though it was in the approved Phase 2:
   - a specials row on the storefront, plus a "Specials" chip at
     `index.html?view=specials` (D2);
   - menu.html and specials.html as thin redirects. Today both are still
     full working pages. A redirect page also needs an SPAManager
     `LEGACY_ROUTES` map, because SPA swaps don't run inline scripts;
   - the nav change. Superseded: Phase 4 now removes the nav links and the
     hamburger altogether (header = logo, search, cart);
   - `WebsiteAutoUpdater.refreshAffectedContent` re-pointed for the
     multi-section storefront. Today "menu" already refreshes the catalogue
     and the featured row, but "specials" does nothing on index;
   - sitemap.xml: drop menu.html and specials.html (product.html is added in
     Phase 3);
   - firing `menu_view` when the catalogue renders, so the admin "Menu views"
     stat survives the redirect (needed only once menu.html redirects).
   All of these now have a confirmed phase:
   - **Phase 4:** the redirects, the nav change, sitemap/precache, specials
     data + the Specials chip, the update-sync re-pointing, `menu_view`.
   - **Phase 5:** the Specials row.

### 3a. Phase 3: what was built (commit e5b2582)
Files: product.html (new), api/p.js (new), scripts/script.js,
styles/style.css, service-worker.js (v26 → v27), menu.html (one sentence),
this file. No admin files, no SQL, no storage keys added or removed.

Owner decisions (Phase 3):
- Code home: script.js (see 2b).
- **Special cards link** to `product.html?special=<id>`. A plain tap on a
  special card opens its page; only the "Order now" button orders
  (`initProductCardOrderInteractions` ignores plain taps on cards with
  `data-href`). Specials without a UUID id get no link.
- **product.html is NOT in sitemap.xml.** Bare product.html renders "Product
  not found" (a soft 404). Per-product URLs would need a generated sitemap
  (out of scope). This overrides "add it to sitemap.xml" below and the
  new-page rule in section 5.

What was built:
- **Configurator split** (no copy): `buildConfiguratorMarkup(mode)` (static
  template, parts tagged `data-pc="..."`), `bindConfiguratorSurface(root,
  {mode, onAdded})`, `activateConfigurator(dom, item, groups)`,
  `getActiveConfiguratorDom()`. `productConfiguratorDom` = the active
  surface; the modal is cached in `productConfiguratorModalDom`.
  `closeProductConfigurator` ignores an inline surface;
  `releaseInlineConfigurator()` drops it on `spa:navigated`.
  `openProductConfigurator` refuses to run while an inline panel is mounted.
- **`addEntryToCart(entry)`**: the merge-by-`configuration_key` block, plus
  `saveCart` and the unchanged `add_to_cart` event. It normalises its input,
  so Phase 7 quick-add can call it directly.
- Inline mode: an add never closes the panel; qty goes back to 1, the
  message clears, selections stay, and "Added to cart. View cart" shows.
  With no option groups, the options box is hidden.
- **`window.TBProductPage`** (`load(force, silent)`, `refresh(kind)`).
  Lookup: fresh menu cache → no request; stale cache → render, then fetch
  the row; nothing cached → spinner, then fetch. States: not found (+
  popular), no longer available (+ suggestions), fetch error (+ Retry). A
  render token drops stale results on quick A → B navigation.
  `product_view` fires once per view (keyed on `location.search`, reset on
  `spa:navigated`, never on silent refresh).
- Popular/suggestions: featured-linked items first **only if the featured
  cache is in localStorage** (product.html doesn't load featured), then
  display_order; max 4. Compact cards (grid has `data-catalogue="true"`).
- Breadcrumb: Shop › Category › Item. The category is **plain text** until
  Phase 4 adds `?category=` URL state; make it a link then.
- Live updates: `runContentRefresh` "menu" → `TBProductPage.refresh("menu")`,
  "specials" → `refresh("special")`. If unchanged (signature), nothing is
  re-rendered, so selections survive.
- `TB_PDP_ENABLED = true`. Setting it to false is the kill switch: menu cards
  open the modal again and specials cards order on tap.
- SW: `product.html` precached; offline navigations to `/product.html?…`
  fall back to it, not index.html.
- `api/p.js`: CommonJS, no deps, publishable key (env `SUPABASE_URL` /
  `SUPABASE_PUBLISHABLE_KEY` override, fallback = the public values in config.js).
  Bad id → 302 /index.html. Fetch failure → generic preview, `no-store`.
  Host header validated (else production origin). **Owner: check WhatsApp
  previews on a Vercel preview deploy before merging to main.**
- `--tb-backdrop` token (style.css, "Product page" block) replaces the
  configurator backdrop literal.
- **Pre-existing bug fixed:** `PUBLIC_IMAGE_PLACEHOLDERS.specials` was
  invalid base64, so every special without an image showed a broken icon on
  the live site. Re-encoded (same SVG).

Not done / known gaps: no canonical tag on product.html (a single static one
would merge all products); share events are not tracked; product.html's
`<head>` og tags stay generic (api/p.js covers shared links).

---

## 2. Remaining phases

**Phase 3: product.html?id=<uuid>** (original spec, kept for reference)
- Copy menu.html's full page structure. `#main-content` holds `#pdp-root`.
  Add it to PRECACHE_URLS and sitemap.xml.
- Read `id` from `location.search` when called, so it works on a cold load
  and after `spa:navigated`. Validate the UUID format before any request.
  Look in the cached catalogue first; fetch `menu_items?id=eq.<id>` only if
  the item is missing.
- States: missing or invalid id → "Product not found" plus popular items.
  No row returned → "This item is no longer available" plus suggestions (RLS
  hides unavailable rows, so "unavailable" and "deleted" can't be told apart).
  No option groups → add to cart directly. Fetch error → retry.
- **Reuse the configurator; don't copy it.** Split `ensureProductConfiguratorDom`
  (≈4402) into markup + `bindConfiguratorSurface(root, {mode:"modal"|"inline"})`
  so `productConfiguratorDom` points at the active surface.
  `submitConfiguredProduct` (≈4888) must not close or tear down the inline
  panel. Lift its merge-into-cart block into `addEntryToCart(entry)`.
- Breadcrumb (Shop › Category › Item), document.title,
  `trackSiteEvent("product_view", {metadata:{item_id,item_name,category}})`.
  Keep the existing analytics events.
- `product.html?special=<id>` variant for specials-table rows: was/now price
  and "Order now" only (D2).
- Share endpoint `api/p.js` (D5). Turn `TB_PDP_ENABLED` on (script.js ≈2289).
  SW: for `/product.html?*`, fall back to the precached product.html, not
  index.html.

**Phase 4: search, categories and header**

Scope rule (owner): Phase 4 is routing, filtering and data. Phase 5 is
merchandising rows.

> **Phase 4 is now the largest remaining phase.** If it becomes unwieldy,
> split it and stop for approval after each half:
> - **4a:** redirects, header search, URL state;
> - **4b:** chips, specials, analytics.

*Header (owner decision)*
- Remove the mobile hamburger nav entirely, not just change it. The header
  becomes: logo (links to the storefront), search, and cart with count.
  Menu and Specials stop being nav links: Specials becomes a category chip,
  and Menu is the storefront itself. Privacy and Terms stay in the footer.
- Delete the now-dead mobile menu code (`initMobileMenu`, SPAManager's
  `reinitMobileMenu`, the `.navbar-toggle` button and its CSS).
  **Already done early (hotfix after Phase 2):** the home-page auto-open is
  gone. It had three sources: `<ul class="show">` in index.html, the
  `shouldAutoOpenHomeMenu` logic in `initMobileMenu` (plus a resize listener
  that re-opened it), and a force-open in SPAManager `reinitMobileMenu`. The
  `toke_home_menu_dismissed` sessionStorage key went with it; it was the
  owner-approved exception to the "never remove a storage key" rule in
  section 5. The menu now opens only when tapped. SW_VERSION was bumped to
  v26.
- When rebuilding the header, `#cart-count` and `#themeToggle` keep their
  ids, because JS depends on them. The header is part of every page's
  `#site-header`, so it is swapped on SPA navigation. Edit all 6 public pages
  identically.
- menu.html and specials.html become thin redirects into the storefront
  (menu.html → index.html; specials.html → index.html?view=specials).
  Update sitemap.xml and PRECACHE_URLS. Old shared links must not 404. A
  redirect page needs an SPAManager `LEGACY_ROUTES` map as well, because
  inline scripts don't run on SPA swaps.
- **Search lives in the header only (owner decision).** Remove the
  in-catalogue search box that Phase 2 put on index.html. On the home page
  the header search filters the grid live. Two conditions:
  - **On mobile the header search stays a visible field**, never collapsed
    behind an icon. Give it its own row under the logo if needed.
  - **Typing in it on the home page scrolls the catalogue grid into view**,
    so results aren't filtered off-screen behind the hero. Scroll once,
    when the user starts typing, not on every keystroke, so typing isn't
    jumpy. Respect the sticky header (`scroll-margin-top`, already on
    `#catalogue`) and use smooth scrolling only without reduced motion.

*Specials data and analytics (owner decision)*
- **Load specials on the storefront**, plus the **Specials chip** at
  `?view=specials`, which relies on the URL state this phase builds.
  Specials-table rows render with the shared card in the catalogue grid while
  the chip is active (D2: "Order now", no add-to-cart). The Specials *row*
  itself is Phase 5.
- **Live updates must refresh specials on the home page**, in the same change
  that first puts specials data there. Otherwise an admin edit silently fails
  to show. Re-point `WebsiteAutoUpdater.refreshAffectedContent` /
  `runContentRefresh` (script.js ≈204) so "specials" refreshes the
  storefront's specials data (today it calls `loadSpecialItems`, which does
  nothing on index).
- **Fix the `menu_view` analytics** together with the redirect. Once
  menu.html redirects, `menu_view` stops firing and the admin "Menu views"
  stat (admin.js ≈1252) drops to zero. The storefront is the menu now, so
  log `menu_view` there: once per storefront page view (cold load or SPA
  navigation), when the catalogue first renders. Not on silent refreshes or
  re-renders, or the count inflates. `trackCurrentPageView` (≈903) is where
  it fires today.

*Search: matching*
- Normalise both the query and the fields the same way: lowercase, NFD
  accent fold, collapse whitespace. "crème" and "creme" are the same.
- Split the query on spaces. **Every token must match (AND, not OR)**, so
  "vanilla cake" doesn't return every cake.
- **Word-prefix match, at any token length.** A word starts at the start of
  the field or after any character that isn't a letter or digit (after
  normalising). "cho" matches "chocolate"; "pe" does **not** match "whipped".
- **Substring match only for tokens of 4+ characters**, so "cake" still finds
  "cheesecake" (ranked lower) while short queries stay tight. Count length on
  the normalised token. (Amended 2026-12-09: Phase 2's matcher does mid-word
  substring at any length, so "pe" matched "whipped" and "topped".)
- Fields searched: title, category, tags, description. Specials (D2) have
  only title and description, so only those are searched for them.

*Search: ranking (highest first)*
1. title word-prefix
2. title substring
3. tag or category
4. description. This is the lowest, and **only description matches show a
   snippet**: an excerpt around the match, built with createElement +
   textContent (a `<mark>` element for the hit, never innerHTML).
Ties keep display_order.

*Search: acceptance cases* (checked 2026-12-09 against the live data in
section 7 with a prototype of these rules; re-run them in Phase 4)
- "pe" → nothing. (Phase 2's matcher returns the vanilla cake and the cupcake.)
- "cho" → Chocolate Fudge Brownie only.
- "cake" → Classic Vanilla Cake (title word-prefix), then Salted Caramel
  Cupcake and Berry Cheesecake Slice (title substring).
- "creme" and "crème" → the same item. No live item has an accent, so the
  mock data (section 8) must include one, e.g. "Crème Brûlée Tart".

*Search: behaviour*
- Filter the catalogue grid live as the user types, **on every keystroke**.
  Only the `replaceState` URL update is debounced. No suggestions dropdown.
- The form still submits without JS:
  `<form role="search" action="index.html" method="get">` with an input
  `name="q"`. With JS, submitting on another page goes through
  `spaManager.navigateTo("index.html?q=…")`.
- An empty query shows the full catalogue. Search is a filter, not a mode.
- Search and category chips combine. Show the active filters (query and
  category), each one removable on its own.
- Show a count: "3 products" with no query, "2 results for 'cake'" with one.
- A clear (×) button appears inside the field once there is text. Build it
  ourselves: native `type=search` clear buttons are missing in Firefox and
  inconsistent elsewhere.
- **Do NOT autofocus the search box**, especially on mobile. It opens the
  keyboard on load and hides the products.

*Search: no results*
- "No products match 'xyz'", then the category chips, then a few products to
  fall back to (featured items first; from the active category if there is
  one; otherwise the first catalogue items).
- Then a WhatsApp link to ask for a custom order. A failed search at a
  bakery is usually a custom-order lead. Use `BUSINESS_PHONE_WAME`
  (script.js ≈2949) and pre-fill the text with the query
  (`encodeURIComponent`).

*URL, SPA, categories*
- URL state `?q=&category=&view=`. Typing uses replaceState (debounced);
  chip clicks use pushState. SPAManager needs a same-route hook, because
  `navigateTo` returns early when the key (path + query) is unchanged, and
  popstate would otherwise re-swap the whole page and scroll to the top.
  Restore state on a cold load and after `spa:navigated`.
- Normalise chip keys (trim, lowercase, collapse spaces), because the admin
  category is a free-text field. Sort chips by count.
- Client-side is fine up to about 2,000 rows. The fallback would be PostgREST
  `or=(title.ilike.*q*,…)` (not needed).

*Where the Phase 2 code differs from this spec (change in Phase 4)*
- `TBStorefront` matches substrings only, at any token length ("pe" matches
  "whipped"), with no word-prefix ranking, and no snippets.
- It debounces the filtering (150ms). It should filter on every keystroke and
  debounce only the URL.
- Its count says `N products found for "q"`. It should say
  "N results for 'q'".
- It has no × clear button and no removable active-filter chips.
- Its no-results state has only a "Show all products" button. It needs the
  chips, fallback products and the WhatsApp link.
- The in-catalogue search box (`[data-storefront-search]` in index.html, and
  its handlers in `TBStorefront`) is removed; the header search drives the
  same filtering instead.

**Phase 5: merchandising rows (related products + Specials row)**
Both are horizontal product rows using the shared card: same code shape,
same testing. Build them as one row helper.
- **Related products** on the PDP: same category, excluding the current
  item, capped at 4. Top up by shared tags, then by newest. Hide the block
  when there are none.
- **Specials row** on the storefront (D2). It uses the specials data that
  Phase 4 loads and the live-update refresh Phase 4 wires up. Hide the row
  when there are no active specials, with no customer-facing empty message.

**Phase 6: efficiency**
- Gates (section 6.4). Keep the class names `theme-loading`,
  `home-shell-gated` and `app-ready`. Make the theme finalize step set
  `app-ready`. Delete #loader, #loader-critical, the splash code and
  `MIN_VISIBLE_MS` (≈3608). Shorten the inline failsafe from 20s to about 4s.
  Remove the `waitForThemeReady` await in `loadDynamicContent`.
- Skeletons per section: same box as `.product-card`, theme variables,
  `aria-hidden`, no shimmer under reduced motion. Cached data skips them. A
  15s failsafe falls back to the error state plus Retry. Remove the fake 5s
  "empty" timers in the three loaders.
- Admin CSS: move it into `styles/admin.css` (D3).
- Polling: remove only ThemeManager's 45s interval (theme-manager.js ≈175).
  update-sync (35s, leader tab) already handles the "theme" change type.
- Drop `scripts/admin.js` from PRECACHE_URLS (deferred item 2, section 4).
  Do it together with the admin CSS split.
- Images: width/height on every image; eager + high priority only for the
  first visible row (`getAdaptiveImageHints`).
- **Responsive sizes: only if Supabase Storage allows it.** That means image
  transforms (`/storage/v1/render/image/…`, a paid-plan feature) and the
  images actually living on Storage. Today their paths point at missing
  `/images/menu` and `/images/specials` folders (section 7). Check both
  conditions in Phase 6; if either fails, skip srcset and say why.
- Font Awesome → an inline SVG sprite on public pages, placed outside
  header/main/footer so SPA swaps keep it. The admin keeps FA.
- ~~In `shouldUseConservativePerfMode()`, skip the hero scroll effect.~~
  Dropped by the owner in 6c (tilt, cursor glow, scroll reveal and ripple
  were removed outright, SW v41; nothing left to gate).
- Report requests, bytes and time to first card, before and after.

**Phase 7: conversion**
Owner's scope (confirmed 2026-12-13): three items.
1. **Quick add-to-cart from a catalogue card** when the product has no
   *required* option groups (through `addEntryToCart` +
   `normalizeCartEntry`, with the same configuration_key). Otherwise the
   card goes to the product page.
2. **Prev/next controls on horizontal product rows at desktop widths**
   (moved here from Visual B). Swipe is discoverable on phones; sideways
   scroll on a laptop often isn't. Same component: the row's horizontal
   scrollbar is visually crude at desktop widths. Restyle or hide it once
   the buttons exist (keep it usable by keyboard and trackpad).
3. ~~**Clearer availability state on cards.**~~ **Deferred to Phase 8
   (owner, 2026-12-13)** as a per-product `lead_time_days` (see the Phase 8
   stub). Original note: RLS
   (`menu_items_public_read USING (is_available = true)`, section 7) means
   the storefront never receives an unavailable product, and there is no
   stock tracking. So today a card has no "unavailable" state to show. Either
   define what "availability" means here (e.g. "made to order / needs N
   days' notice", which is blocked on the notice period, see "Blocked on the
   owner"), or show unavailable items, which needs an RLS change, and that
   is a hard constraint (section 5). Don't invent stock counts.

*Was in the earlier draft, not in the owner's list:* a sticky mobile cart
mini-bar driven by `cart:updated`. **Dropped (owner, 2026-12-13):** the
sticky header already shows the cart count and ring.

**Visual Pass (after Phase 8; owner reordered 2026-12-13)**

*VISUAL A: header and hero*

*Visual A split (owner-approved, 2026-12-14).* Stop for approval after each.
- **A-1:** a `--brand-deep` token; the deep-green header band on all 5
  pages (home included, until A-2); the white lockup and white roundel
  only; search as an icon that opens an overlay; per-theme logo swapping
  removed from theme-manager.js; the 5 seasonal logos dropped from
  PRECACHE_URLS and from index.html's prefetch links (logo.webp kept).
- **A-2:** home only. The transparent header over the hero, the slim
  sticky bar, before-paint and SPA-swap state, the hero wash, the hero
  logo removed, and per-slide text turned on.
- **A-3:** the fact band restyle (spec below).

A-1 goes first because A-2 reuses its token, bar and overlay.

*Visual A-2 split (owner-approved, 2026-12-15).* Stop for approval after
each. Reason: A-2 touched 5 pages' heads, the SPA router, the carousel,
style.css and a new sticky component, with a large test matrix.
- **A-2a:** header state plumbing only (`html[data-page-header]`, before
  paint and in the SPA swap, transitions off during the swap). No visual
  change.
- **A-2b:** the transparent home header over the hero, the hero wash
  (hard dependency), the hero logo removed, the inline search field
  legible over a photo, **and** the slim sticky bar, all in one piece.
  They can't ship separately: the header is `position: sticky` today, a
  transparent sticky header would put the white logo on cream, and a
  non-sticky header without the bar leaves no cart once the home page is
  scrolled. Tests use stand-in images (a near-white one and a busy one)
  until the owner's photos exist.
- **A-2c:** per-slide hero text (`data-sync-hero-content`) and the CTA
  target. (The `.hero .lead` colour over the wash shipped in A-2b, owner
  2026-12-15.) The Supabase MCP is
  read-only (owner, 2026-12-15), so production reads for this need no
  prior ask.

*A-2c content blocker (read 2026-12-15, live `hero_carousel`, 3 active
slides, all last updated 2026-12-07).* **Unblocked 2026-12-17 (owner):
A-2c ships with placeholder images and copy and repointed CTAs; see V-A2c.**
The table below is the data as it was:

| order | title | subtitle | cta_text | cta_link | image |
|---|---|---|---|---|---|
| 0 | Freshly Baked Daily | Discover handcrafted cakes, brownies, and cupcakes. | Shop Now | `/menu.html` | `/images/hero/hero-cake.jpg` |
| 1 | Sweet & Cozy | Perfect for coffee breaks and late-night cravings. | **View Specials** | **`/specials.html`** | `/images/hero/hero-brownie.jpg` |
| 2 | Party Ready | Custom desserts made for your next celebration. | Order Today | `/order.html` | `/images/hero/hero-cupcake.jpg` |

- `/menu.html` and `/specials.html` still resolve through the redirect
  stubs. But turning on per-slide text would put the word "Specials"
  back on the home page, which 8b removed. Repoint the CTAs at
  `index.html?category=<slug>` (or `?view=…` for deals) URLs.
- `/order.html` is the cart page: "Order Today" on an empty cart is a
  dead end. The owner decides the target.
- **The images don't exist.** There is no `images/hero/` folder in the
  repo, so all three slide images 404 today. The real photos (owner) fix
  this; until then, A-2b and A-2c test with stand-ins.

*Deep green (owner, 2026-12-14):* the logo's own green, **`#033421`**
(sampled from header-banner.webp), the same on all 6 themes and in light
and dark. Token: `--brand-deep` in style.css. Seasonal themes don't
override it, because the white logo is fixed brand art.

*Requirement for A-2 (owner, 2026-12-15): the inline desktop search
field must stay legible over any hero photo, not just over the green
band.* From 769px the field sits inline in the header, and on the home
page A-2 makes the header transparent over the hero. Today the field uses
`--surface-2` with a `--border` hairline, chosen against the green.
- A-2 must test it over the palest and the busiest slide, in light and
  dark.
- If needed, give it an opaque surface or a shadow or ring that holds on
  any image.
- The phone overlay is opaque green, so this doesn't apply there.

*Hard dependency for A-2 (owner, 2026-12-14):* **the hero wash (the
deep-green colour wash or the top-down dark gradient) is what keeps the
white logo legible over a pale hero photo.** It is not optional styling.
- It is required wherever the white logo sits over the hero.
- Removing or weakening it later makes the logo vanish on a light image.
- A-2's tests must include the palest available slide.
- The wash rule in CSS carries a comment saying this.

*Amendment (owner, 2026-12-13): one logo only.* This replaces the earlier
"three logo states" and "solid background on scroll" bullets.
- **One logo: the white lockup** (`header-banner-white.webp`), plus a
  **white roundel cropped from it for phones** (new file, e.g.
  `images/brand/header-roundel-white.webp`, same spec as the current
  roundel: transparent WebP, square, 192×192, cut from the white lockup).
  **No colour variant anywhere in the header.** `header-banner.webp` and
  the colour `header-roundel.webp` stop being used by the header; whether
  to delete the files is a separate owner call (other uses: check before
  removing). Update the "Brand assets" table when this lands.
- **Rule: the white logo only ever sits on a photo or on deep green, never
  on cream.** Any header state that would put it on a light surface is a
  bug. This holds in light and dark mode and in every seasonal theme
  (themes change colours, not the brand art; the header-brand-art owner
  decision stands).
- **Home page (index.html, has the hero):** the header is transparent over
  the hero carousel and carries the white lockup (roundel on phones). It
  is **not** sticky: it scrolls away with the hero. Once the hero has
  scrolled out, a **slim sticky bar** appears with **search and cart only,
  no logo**. (Earlier history: transparent header in e4812e0 / ce7ae76,
  background on scroll in 4be7070; the restore reverted both. The new
  design differs: the bar replaces the header rather than the header
  turning solid.)
- **Pages with no hero (product, order, privacy, terms):** a short
  **deep-green header band** with the same white lockup (roundel on
  phones), search and cart. The deep green is the brand's second colour
  from Visual B, so it must be a CSS custom property defined per theme
  (and per light/dark), never a literal. Visual A and B therefore share
  that token: define it once, in whichever lands first.
*Settled (owner, 2026-12-13):*
- **Header contents: logo, search, cart, theme toggle. Nothing else.**
  There are no nav links and no mobile menu button (Phase 4a removed the
  Home/Menu/Specials list and the hamburger; today's markup is
  `a.brand` + `form.header-search` + `nav.navbar` holding `.cart-link` and
  `#themeToggle`). The **transparent hero header carries all four, with
  white icons** (search icon, cart, theme toggle; the search field must
  stay legible over a photo). The **slim sticky bar carries search, cart
  and the theme toggle** (no logo); the toggle was missing from the first
  note, include it.
- **One sticky-header treatment everywhere: deep green.** The slim bar on
  the home page and the no-hero header band use the same deep-green
  surface, so a visitor sees the same bar whether scrolled down the home
  page or on a product page. A cream bar on home and a green one elsewhere
  would read as two components. Same token for both.
- **The header's state is decided before paint, never corrected after.**
  - Cold load: set it in the same inline `<head>` script that already
    applies the theme before first paint, keyed off whether the page has a
    hero (index.html: hero; product/order/privacy/terms: no hero). E.g. a
    class or data attribute on `<html>`; CSS draws the header from that.
    Each page knows statically whether it has a hero, so this needs no
    DOM lookup. Add the matching rules to each page's inline
    `#logo-critical` style so the first paint is already right.
  - SPA navigation: the header must **swap into its correct state as part
    of the swap, not transition into it afterwards**. Home → product must
    never show a transparent header over cream, even for one frame.
    Codebase fact: `SPAManager` already replaces `#site-header`,
    `#main-content` and `#site-footer` innerHTML in one step (spa-manager.js
    ≈435-443, inside the fade). Set the `<html>` hero/no-hero state in that
    same synchronous step, before the next frame, and keep any header
    colour/background `transition` off for that change (e.g. a
    `spa-navigating` guard; `body.spa-navigating` already exists ≈99).
  - The home page's slim bar: an IntersectionObserver on the hero decides
    when it shows, but IO's first callback is async. So on a cold load and
    on Back/Forward to a scroll-restored home page, compute the initial
    state synchronously (hero's bounding rect vs. the viewport) before the
    first frame, then let the observer take over.
  - **Tests (required):** home → product → Back, and a cold load of each
    page type (home, product, order, privacy, terms), at phone and desktop
    widths, light and dark, plus Back to a home page restored mid-scroll.
    Headless: capture the frame right after the swap
    (`--virtual-time-budget` small) to catch a one-frame flash.
- Superseded detail in "Header brand art" above: light = colour lockup,
  dark = white lockup, phones = colour roundel. After Visual A the header
  is white-lockup / white-roundel only.
- Hero images get a deep-green colour wash (~50-60%) or a top-down dark
  gradient, so the white logo and the hero text stay readable over any
  slide. Without it the logo disappears over pale cake photos.
- Remove the duplicate logo inside the hero; the header carries it.
- The hero becomes real cake photography, not the logo. It is a carousel,
  so this needs two or three photos (owner to supply).
- Turn on per-slide hero text. The `hero_carousel` table already has
  Title, Subtitle, CTA Text and CTA Link, and the admin panel edits them,
  but they are never rendered because index.html's `.hero-carousel` lacks
  `data-sync-hero-content="true"`. carousel.js targets `.hero-content h2`,
  `.hero-content .lead` and the first `.hero-content .btn`. The `.lead`
  now exists (interim subhead, below), and its text is the fallback when a
  slide has no subtitle. Check the CTA target: the first `.btn` is "Shop now".
- **Fact band: weight, not containment** (owner, 2026-12-14; replaces
  the earlier "stack at ~14px" note AND the later "tinted band" note,
  both withdrawn). Tested at v49: it stacks at ~14px and still reads as
  too small. The fix is visual weight per item, not a surface behind the
  group.
  - Each fact is one row: a circular tinted badge holding the icon, then
    the text beside it. Badge ~44px with a ~20px icon on mobile. The
    tint is a pale wash of the brand colour; the icon sits in the brand
    colour.
  - Text 16px, medium weight, body text colour. One line per fact. No
    heading and no description: our facts are self-contained lines, and
    a heading above them would be padding. (The reference site uses
    heading + body copy; do not copy that, their copy is generic filler
    and ours is not.)
  - Mobile: three full-width rows stacked, ~16px gap between them,
    generous padding above and below the group. No divider rules: the
    badges carry the rhythm.
  - Desktop: three across, centred, same badge and type size.
  - Background stays the page background. No band tint, no border, no
    card. The furniture rule still holds (a round icon badge is not a
    card).
  - The group must not exceed about a third of a phone screen. The
    reference site spends nearly three screens on this; too much for
    three short facts. At 844px tall that is ~280px; three 44px rows +
    two 16px gaps = 164px, which leaves ~115px for the padding above
    and below (and for a fact that wraps to a second line at 80
    characters).
  - Codebase facts (8c-3, "Fact row (Phase 8c-3)" block at the end of
    style.css):
    - Today: no background, a `--border` hairline at the bottom (goes
      under this spec), 0.875rem text on phones, 0.925rem on desktop,
      0.6rem padding, 0.5rem gap.
    - Every colour is a token, never a literal (6 themes, light/dark).
      The badge wash can be `--primary-soft`, or
      `color-mix(in srgb, var(--primary) ~15%, transparent)`, which is
      already used in product-card.css. Check it against the page
      background in every theme and in both modes. Note that the
      announcement bar's background is `--primary-soft` too.
    - Icons are already `--primary-strong`, with `--primary` in dark
      mode, where `--primary-strong` stays a dim brown. Keep that split
      for the icon inside the badge. Visual B makes the logo's deep green
      the second brand colour and keeps orange for actions. Decide then
      which one "brand colour" means here.
    - Icon size today is `font-size` on `.fact-row-item .tb-icon`. The
      FA 7 truck and clock carry `.tb-icon--fa7` (1.2em, because their
      640x640 box has padding). Size the ~20px by glyph, not by box, so
      all three look the same size inside equal badges.
    - The badge is a wrapper around the existing `<svg>` in index.html's
      static fact-row markup (three `li[data-fact]`). `renderFactRow`
      only sets `.fact-row-text` and `hidden`, so a wrapper needs no JS
      change.
- **Header search becomes an icon** (owner, 2026-12-14). **Amended
  2026-12-15: on phones only (≤768px). From 769px the field is inline,
  ~320-420px wide, and has no toggle (see V-A1 amendment).**
  - Replace the full-width search row with a search icon beside the cart
    and theme icons.
  - Tapping it overlays the input across the header, rather than pushing
    a new row down.
  - Reason: it frees the vertical space that the
    transparent-header-over-hero design needs.
  - This refines "Settled" above: the header still carries search, but as
    an icon that opens an overlay. The overlaid field must stay legible
    over a photo. The same pattern applies to the slim sticky bar.
  - Codebase facts:
    - today's `form.header-search` is a real form, submitted through
      TBStorefront's URL state (4a);
    - phones get it as its own row.

    The overlay needs focus moved into the input on open, Escape and
    outside-tap to close, focus returned to the icon, and the 4a
    search-as-you-type behaviour kept unchanged.

*VISUAL B: palette and cards*
- The logo's deep green becomes the second brand colour: structure,
  headings, footer. Orange is reserved strictly for actions (buttons,
  prices, active chips), so orange always means "you can do something here".
- Unify the two oranges. Specials CTAs use a salmon/coral that doesn't
  match the brand brown-orange used elsewhere.
- Specials cards render washed out next to menu cards (lower contrast
  surface and text). Fix with the orange above. If Phase 8 has already
  scrapped the special card type by then, both items go with it.
- Simplify the product cards. The "Cinematic Glass" treatment was designed
  for a page with no photography; with real cake photos the card should get
  out of the way: flat surface, consistent image ratio, title, price.
- ~~The price sits in its own full-width band under the title, so the card
  reads as two blocks. Bring it into the same container, quieter than the
  title.~~ Superseded by the card spec below (price on its own full-width
  line, same size on every card).
- ~~Decide whether "Fully Customizable" returns as a small badge.~~
  Decided in the card spec below: product page only, never on cards.
- **Keep the loose-end-9 contrast tokens (owner, 2026-12-21).** The
  redesigned card's Add to cart, its discount chip and every other
  primary-filled control must use `--on-primary`, `--tb-card-on-accent`,
  `--tb-card-cta-start` / `--tb-card-cta-end` (and `--accent-text` for
  prices and links), never a hardcoded fill or text colour. B restyles the
  same button, and a hardcoded fill would silently undo loose end 9. If B
  changes a fill, re-measure that theme's text against the fill's worst
  gradient stop (bar 4.5) in all 6 themes. Independence Day is the tightest
  (4.58).
- **One title size for featured and menu cards (owner, 2026-12-21).**
  Featured card titles are still sized by `.storefront-featured h3`
  (style.css:3247, `clamp(1.5rem, 3vw, 2.2rem)`). That rule is meant for
  the "Featured Creations" heading, but it also matches each card's
  `h3.product-card-title` and outranks `.product-card-title`
  (product-card.css, `clamp(1.24rem, 2.4vw, 1.62rem)`). Menu cards use
  1.35rem (`.product-card--menu .product-card-title`). Loose end 9 narrowed
  the colour rule (`.featured > h3`) but deliberately left this size rule
  alone, to avoid a visual change. No contrast impact. When B builds the one
  card spec for both, narrow this selector too (e.g. `.storefront-featured
  > h3`) so the card's own title size applies everywhere.

*Card spec (owner, 2026-12-13, approved from a mockup).* This is the
target for every catalogue card (menu grid, product rows, featured).
The mockup is a design canvas made on 2026-12-13. It shows the three card
states at desktop width and a 390px
two-up phone grid: https://claude.ai/artifact/6SGj1KQKsWeX76N8f1TxRX
- **No description on cards.** It stays on the product page. The
  description is the main cause of today's card height.
- **Order inside the card:** image, name, category, price.
  - The category is a quiet subtitle **under** the name, and it links to
    that category's filter.
  - If the product has `lead_time_days`, it is appended to the category
    line after a middle dot ("Weddings · 3 days' notice"), so it adds no
    height.
- **Add action: a circular icon button floating on the image,
  bottom-right**, not a row in the text block. It must have an
  `aria-label`. If a product has required options, the button links to
  the configurator instead of doing a quick add.
- **Price on its own full-width line.** On a given breakpoint every price
  is the same size (desktop ~27px, phone ~16px).
- **Discounted products:** a "-N% OFF" chip at the image's top-left. The
  old price is struck through directly above the new price, at ~60% of
  the new price's size. It is not a caption. The discount % still rounds
  down (8a).
- **Price ranges:** a product whose options change the price shows a
  range with a hyphen and no spaces, e.g. `₦90,000-₦120,000`. Never
  "from X".
- **Naira sign site-wide.** Show `₦` instead of the letters "NGN"
  everywhere (cards, PDP, cart, configurator, WhatsApp message). This
  changes the display format in `formatNairaValue` only. The money helpers
  and stored values stay the same. When it lands, update section 5 and
  CLAUDE.md, which both say "NGN 12,500". Check that the WhatsApp message
  renders `₦` correctly through wa.me encoding.
- **No "Fully Customizable" badge on cards.** Nearly every product has
  it, so on a card it tells the customer nothing. It stays on the product
  page.
- **Size:** desktop card ~336px wide. The phone grid stays two-up (6.1).
- **OPEN: dark card on cream vs light card on cream.** Decide this once
  real product photography exists, not before.
- ~~Horizontal product rows need prev/next controls on desktop.~~ Moved
  to Phase 7, together with the crude desktop scrollbar.

*COPY (blocked on owner input: the business isn't fully set up yet)*
- Delivery area and fee, lead time for custom cakes and a price floor don't
  exist yet. So:
  - **Remove the "about" block above the footer entirely** (owner,
    2026-12-13). **Done in 8c-3.** It is removed, not replaced: don't rewrite it and don't
    put filler or the fact row in its slot. It goes whether or not the
    fact row is ever turned on.
  - **The fact row is a separate, optional element**, not the about
    block's replacement: a compact row, not prose, of three items with
    icons (delivery area, notice required for custom cakes, how to order).
    Blocked on the business facts. Built in 8c and owner-editable from the
    admin panel, because delivery areas and notice periods change
    seasonally. Hidden entirely while empty.
- When those facts exist, the owner edits them in the admin panel; they
  are not hardcoded. Folded into Phase 8 together with the flash sale bar:
  both are owner-editable text, one piece of work.
- **Hero copy: interim, already applied (SW v37, before Phase 6).** The
  eyebrow line ("ARTISAN BAKERY • MADE FOR LIFE'S SWEETEST MOMENTS") is
  removed. The headline stays. A subhead `p.lead` under it reads "Custom
  cakes and everyday pastries, baked to order. Browse below, or message us
  on WhatsApp." Both buttons stay. **This is interim copy, pending the
  delivery area, lead time and price floor.** CSS: a `.hero .lead` rule in
  the storefront hero block uses `--text-light`; the older `.hero .lead`
  (≈5615) is near-white, written for a photo hero, and loses to it. Revisit
  the colour in Visual A once the hero has photos and the dark wash.

**Search redesign (owner, 2026-12-16; after Visual Pass B)** (built 2026-12-23 as "S Search redesign" in section 1, which wins where they differ)

Search stops being a filtered state of the home page and becomes its own
surface, in two stages. Stop for approval after each.

*Supersedes, from the Phase 4 spec* (4a/4b stay as the record of what was
built; these lines no longer describe the target):
- "No suggestions dropdown" (Phase 4, Search: behaviour). There is now one.
- "Search is a filter, not a mode" and "Search and category chips combine".
  Search is its own view; the category chips are a home-page filter only.
- The `?q=` part of the home URL state `?q=&category=&view=`, the removable
  query chip in the active filters, and "typing on the home page scrolls the
  catalogue into view".
- Submitting from another page via `spaManager.navigateTo("index.html?q=…")`.

*Kept from Phase 4/4b:* the matcher (normalise, NFD fold, every token must
match, word-prefix at any length, substring only for 4+ characters), the
ranking, the × clear button, no autofocus, the V-A1 phone overlay (icon
opens the field) and the inline field from 769px.

*Stage 1 (S-1): dropdown*
- A panel hanging under the header search field, on desktop and on phones.
  On phones it hangs under the opened overlay field. It must work in every
  header state: the deep-green band, the transparent header over the hero
  (A-2b) and the slim fixed bar.
- **Matches from the first character.** No minimum length: the catalogue is
  already client-side. (The 4b matcher already word-prefix matches a
  1-character token, so "c" finds words starting with c.)
- **Each row: thumbnail + product name.** Tapping a row goes straight to
  `product.html?id=<uuid>` (through `spaManager.navigateTo`, a plain link
  without JS).
- **Dedupe results**: one row per product. A featured row linked to a menu
  item (`menu_item_id`) and that menu item are the same product; key on the
  menu item id.
- **Styling:** a soft panel with a shadow, not a hard-bordered box. Colours
  and shadow from CSS custom properties, checked in all 6 themes, light and
  dark.
- Rows are built with createElement + textContent (names and image URLs are
  database values). Thumbnails are small, lazy, with fixed dimensions so the
  panel doesn't jump.
- Accessibility: the combobox pattern (`role="combobox"` on the input,
  `aria-expanded`, `aria-controls`, a `role="listbox"` panel,
  `aria-activedescendant`). Up/Down move through rows, Enter on a
  highlighted row opens that product, Enter with no highlight submits.
  Escape closes the panel first; a second Escape closes the phone overlay
  (A-1 behaviour). Outside tap closes the panel.
- The catalogue must be available on every page, not just home (product,
  order, privacy, terms). Check how each page gets the menu data today (the
  cached catalogue in localStorage, existing key, no new key needed) and
  load it on first focus of the field if it's missing.
- In S-1, Enter/Search still does today's thing (home `?q=` filter). It
  changes in S-2.
- **OPEN (decide at the start of S-1):** cap on rows (suggest 6-8), and
  whether the panel ends with a "See all N results" row (that row would go
  to the S-2 view, so it lands in S-2). What an empty match shows in the
  panel (suggest a single "No matches" line, not the full no-results state).

*Stage 2 (S-2): results view*
- **Search or Enter goes to a dedicated view with its own URL**, a heading
  and a result count ("6 results for chocolate"), showing the product grid
  (the shared card, ranked by the 4b order).
- **None of the home page furniture:** no hero, no fact row, no
  announcement bar. Header in band state (`data-page-header="band"`).
- **Recommended URL: a new page `search.html?q=`** rather than a mode of
  index.html, because the "no furniture" rule and the band header come for
  free from a separate page. Add it to PRECACHE_URLS (SW bump), give it
  `meta name="robots" content="noindex"`, keep it out of sitemap.xml. The
  no-JS form becomes `action="search.html"`. Confirm with the owner at the
  start of S-2.
- **Remove the home page's `?q=` filtered state** in the same change, not
  before (S-1 still needs it for Enter). TBStorefront drops the query from
  its URL state, filtering, count, active filters and scroll-on-type. The
  category chips and `?category=&view=` stay exactly as they are.
- **Old links must not break:** `index.html?q=…` (shared links, history,
  the 4c `specials.html?q=` redirect target) redirect to `search.html?q=…`,
  on a cold load and on SPA navigation (SPAManager routing, cf.
  `LEGACY_ROUTES`). A `category` in the old URL is dropped (the results
  view has no category filter).
- **No results:** the 4b no-results content moves here: "No products
  match 'xyz'", fallback products, and the "Ask about a custom order"
  WhatsApp link pre-filled with the query. The home category chips do not
  come with it (they are a home-page filter).
- **Analytics:** `search_no_results` moves to the results view. Keep the
  event name and metadata keys (`category`/`view` empty there) and the
  client-side clamping. **OPEN:** whether the results view logs
  `menu_view` (suggest no: it isn't the menu; the admin "Menu views" stat
  then counts home only).
- **OPEN:** Enter on an empty field: suggest it does nothing.

*Deferred within this phase*
- **Occasion chips on the results page.** Waits on categories switching to
  occasions ("Blocked on the owner", item 2).
- **Price filter.** Not worth building until the catalogue has about 15-20
  products.

**Phase 8 (stub, not specified yet)**
*Order (owner, 2026-12-13): Phase 8 comes before the Visual Pass.* Phase 8
is unblocked; the Visual Pass is half-blocked on photography and business
facts. **Phase 8 must land before the real catalogue is entered:** the
specials migration is trivial with 3 dummy rows and becomes a careful data
move once they are real.

*Split and decisions (owner, 2026-12-13).* Three parts, stop for approval
after each; different risk profiles, different test rounds:
- **8a, discounts and lead time (additive).** SQL file adding
  `menu_items.original_price` and `menu_items.lead_time_days`; admin item
  form fields; was/now + chip and "Needs N days' notice" on cards and PDP.
- **8b, retire specials (destructive).** Includes dropping `cta_label`
  (amendment below) and old-link redirects. **Migrate the 3 specials into
  discounted menu items, don't drop them**: throwaway rows exercise the
  whole path (special row → menu item with original_price → chip on the
  card → options → cart), so the first discounted product ever created
  isn't a real one. The owner deletes them in the admin afterwards.
- **8c, owner-editable site text (new feature).**
  - **Flash sale bar:** one line of text, an optional link, an on/off
    switch, an optional end time that hides it automatically. **The
    visitor can dismiss it; the dismissal is keyed to the message text**
    (e.g. a hash of it), so a new campaign reappears. A new storage key is
    allowed (it's additive; existing keys stay untouched).
  - **Two separate switches** for the flash sale bar and the deals
    surface. The bar is an announcement (it may not be a sale: a holiday
    closure, a lead-time change); the deals surface is a product row.
  - **The flash sale / deals surface is a VIEW over discounted
    `menu_items`** (`original_price > price`), never its own product list.
    Adding a product to a sale means setting `original_price` on that
    product. See section 5, "No surface holds its own product list".
  - **Fact row:** editable in the admin and **hidden entirely while
    empty** (same rule as the admin-facing empty states removed in
    Phase 2).
- **Discount percentage: always round down** (`Math.floor`), everywhere it
  is computed (storefront chip and admin preview/badge). Never claim a
  larger saving than the real one.

Owner-editable text, done as one piece of work: the flash sale bar, plus
the optional three-item fact row with icons (delivery area, notice
required for custom cakes, how to order; see Visual Pass, COPY). The fact
row does not replace the about block: the about block is removed
regardless. Both are edited by the owner in the admin panel, because delivery
areas and notice periods change seasonally. The owner has also
called Phase 8 "specials merge"; that is now settled by the amendment below.
Also unwritten: what the flash sale bar does.

*Amendment (owner, 2026-12-10): the specials concept is scrapped entirely,
not merged.* This supersedes D2 and the "merging specials" out-of-scope line
in section 4.
- **A discount is a property of a product.** `menu_items` gets a nullable
  `original_price`. When `original_price > price`, the card shows the struck
  old price, the new price and the discount chip automatically, everywhere
  a card appears. A discounted product is a normal product: options, cart,
  product page, search.
- **The specials table, its admin tab, its card type and its separate
  ordering path all go.**
- **Separately, a deals surface the owner can toggle on and off:** a row or
  banner promoting what is currently discounted. When it is off, discounted
  products still show was/now pricing in the catalogue; only the
  promotional surface disappears. Two independent controls: discount a
  product, and separately decide whether to run a campaign.
  The surface is a view over discounted `menu_items`, never its own
  product list (section 5, "No surface holds its own product list").
- **The Specials chip survives only as a filter over discounted products**,
  not as a separate data source. Revisit whether it earns its place once
  discounts are a normal product property.

*Amendment (owner, 2026-12-13): availability as lead time, per product.*
Phase 7 item 3 moves here. `menu_items` gets a nullable `lead_time_days`
(integer), edited in the admin item form next to `original_price`, and the
card/PDP show "Needs N days' notice" when it is set. Per product, not a
global label: a cupcake and a three-tier wedding cake have different lead
times, and that difference is what makes the label worth showing. Schema
work (additive SQL, owner-run), so it belongs with `original_price`, not
with the owner-editable site text. Don't invent stock counts.

*Amendment (owner, 2026-12-13): drop the per-special `cta_label`.* Specials
carry three different button labels today ("Order Now", "Grab Deal", "See
Box"), so the customer has to read every button instead of learning one.
Once a discount is a product property, every card uses the same action verb
as the rest of the catalogue (the card's normal CTA, e.g. "Add to cart").
**Remove the field together with the specials table; don't carry it over**
to `menu_items` and don't add a per-product label field. Where it lives
today (search `cta_label`): script.js, the specials/featured/menu normalizers
(≈1038, ≈1070 with default "Preferences", ≈1121), `renderProductCard`'s
`ctaLabel` (≈2423, used by the special card's "Order now"), the special
PDP's order button (≈4549); admin.js, the specials form
(`#specials-cta-label`, save ≈5972, edit-fill ≈6073) and its markup in
admin-panel.html. Goes in the specials-retirement part (8b, if the
proposed split is approved). The column itself goes when the `specials`
table is dropped (the owner-run final step), not with a separate ALTER.
Check whether `menu_items`/`featured_items` actually have a `cta_label`
column before touching the ≈1070/≈1121 normalizer lines (read the
normalizer's callers; no production query needed unless that's unclear).

*To settle when Phase 8 is written* (constraints from section 5 that this
touches):
- Schema: `original_price` goes in a separate additive SQL file for the
  owner to run. Dropping the `specials` table is destructive: do it last, as
  its own owner-run step, only once nothing reads it. Never via
  archive/DANGER-DO-NOT-RUN-reset-reborn.sql.txt. No staging, so nothing is tested by editing live
  rows.
- The 3 live specials rows: convert them to discounted menu items, or let
  them go? Owner decides.
- Where the deals on/off switch is stored (a settings row needs public read,
  `is_admin()` write, additive SQL). Is the deals surface the same thing as
  the flash sale bar, or a second control?
- This brings admin changes into scope (remove the Specials tab, add an
  "Original price" field to the menu form, add the deals toggle). Section 4
  had admin restructuring out of scope; this phase is the exception.
- Old links must not break: specials.html, `index.html?view=specials` and
  `product.html?special=<id>` (shared WhatsApp links) need a redirect or a
  sensible landing page. api/p.js handles only `?id=`.
- Storage and sync: the `${SPECIALS}_data` localStorage cache can stop being
  read, but removing the key needs an owner exception (section 5). The
  update-sync "specials" change type can go quiet; don't rename the
  content_version sync.
- The cart needs no change: a discounted product is a menu item, so
  `validateCartItems` and the cart entry shape already cover it. Money goes
  through `toMoney`. Define the chip's percentage (rounding) once.
- Analytics: `search_no_results` metadata `specials_matches` (4c) loses its
  meaning; the 4c "N specials match" hint becomes a discounted-products hint
  or goes.
- Knock-on effects for earlier phases: deferred item 1 (specials in the cart)
  becomes moot. Visual B's "specials CTAs use a coral" item disappears with
  the special card type. Phase 7 quick add covers discounted products for
  free.

---

## 3. Decisions made

- **D1 Card colour: keep the default, theme it.**
  - The default palette got a card-accent token that holds the exact orange
    the cards already used, so **the default theme looks unchanged**. In
    code that token is `--tb-card-accent-base: #f0a04b` (strong variant
    `#d6601e`, plus `-featured`, `-menu` and `-special` variants), in the
    "Product Card Palette" block of style.css (≈5770). Before Phase 1 the
    same value was hardcoded as `--tb-card-accent` inside the card rules.
  - Each seasonal theme file maps the token to its own `--primary`, for
    light and dark mode. It's one block at the end of the theme's `:root`;
    `var()` resolves per mode. The other card tokens (`--tb-card-shell-*`,
    `--tb-card-ink`, `--tb-product-*`) map to the theme's `--surface`,
    `--surface-2`, `--text`, `--text-light`, `--primary-strong` and
    `--accent`.
  - Rejected: (a) following `--primary` directly. That would have shifted
    default-theme cards to the site's brown-orange `#b76c33`. (b) Keeping the
    orange hardcoded everywhere, which breaks the seasonal themes.
  - So: never point default-theme card colours at `--primary`, and never
    hardcode the orange. Change the token. The only literals allowed in
    product-card.css are neutral white highlights and near-black shadows.
- **D2 Specials.** *(Current build; superseded by Phase 8, which scraps
  specials for a product discount + a deals surface. See the Phase 8 stub.)*
  Keep the separate `specials` table and its admin tab.
  Show specials with the shared card in a storefront "Specials" row and behind
  a "Specials" chip (`index.html?view=specials`, the target of the
  specials.html redirect). They keep "Order now" via WhatsApp. Simple PDP at
  `product.html?special=<id>`. No options, no add-to-cart, and no change to
  `validateCartItems`.
- **D3 Admin CSS.** Approved: add exactly one
  `<link rel="stylesheet" href="styles/admin.css">` to admin-panel.html, after
  style.css, in Phase 6. Move the admin rules as they are (about 20 scattered
  ranges, some inside media queries). No other admin change. Check every
  admin tab visually afterwards, without saving anything.
- **D4 Catalogue.** Show everything, in batches of **24** with a "Show more"
  button. Search and filters always run over the full in-memory list.
  Reasons: there are only 4 items today and a few hundred at most; infinite
  scroll hides the footer and breaks Back; numbered pages are overkill. (The
  build currently uses 12. See 2b.)
- **D5 Link preview.** A share endpoint, `api/p.js`: a Vercel Node function
  with no dependencies and no vercel.json. `GET /api/p?id=<uuid>` validates the
  id, fetches the item with the anon key, and returns HTML with escaped
  og:title, og:description, og:image (absolute URL) and og:url, then
  redirects to `/product.html?id=`. The PDP's "Share on WhatsApp" and copy-link
  use it. Test on a Vercel preview deploy before merging to main. Known gap:
  product.html URLs copied from the address bar still get a generic preview.
- **D6 Ordering channels (owner decision, Dec 2026).**
  - WhatsApp ordering (the order sheet's "Order via WhatsApp" wa.me link) is
    the **interim checkout**. A bank-transfer payment system will be built
    as a **separate project after the refactor**, not as a refactor phase.
    When it lands, it becomes the primary checkout and WhatsApp ordering
    becomes a secondary "Order on WhatsApp instead" path.
  - The WhatsApp chat widget (scripts/chat-widget.js) stays as customer
    service regardless of checkout changes.
  - **Instagram ordering is dropped permanently.** The order sheet has exactly
    one action, and `buildPreparedOrderPayload` no longer returns
    `instagramUrl`. Do not reintroduce an Instagram order button.
  - The footer Instagram and TikTok icons are **intentionally inactive**
    (`href="#"`) on every page until the owner supplies real profile URLs.
    Leave them visible and unchanged. Don't remove them and don't guess URLs.

## 4. Deferred

1. **Specials in the cart: its own phase, after the refactor ships.** Let
   specials be added to the cart by teaching `validateCartItems` (≈3230) to
   also check the specials table by id. The cart entry shape stays
   unchanged. It's kept separate because it touches live customer carts and
   the owner wants that change isolated. Until then specials are "Order now"
   only. **Moot once Phase 8 lands** (specials are scrapped; discounted
   products are normal menu items).
2. **Drop `scripts/admin.js` from PRECACHE_URLS** so visitors stop
   precaching the admin bundle. This is **not** postponed beyond the
   refactor: it's scheduled in **Phase 6**, together with the admin CSS
   split (D3). The admin page keeps working: the service worker's normal
   runtime route caches admin.js on the first admin visit.

3. **Home-page sections: ordered category rows** (owner, 2026-12-13).
   This replaces the earlier "section customiser / `promo_sections` table
   with display-order controls" entry. The plan is now:
   - One row per category on the home page.
   - **Each section row carries** (owner, 2026-12-13):
     - the **category** it draws its products from. That is a selector,
       not a product list: the row shows whatever `menu_items` have that
       category (section 5, "No surface holds its own product list");
     - an owner-editable **heading**. It defaults to the category name
       and can be overridden, so the copy can change without renaming the
       category;
     - an optional one-line **description** shown under the heading,
       hidden entirely when blank;
     - an **order position**;
     - an **on/off toggle**.
   - **Sections admin** (owner, 2026-12-13; supersedes "existing
     display-order controls, no drag-and-drop"): a Sections list in the
     admin panel, one entry per category row on the home page. Each entry
     has an on/off toggle and the list is **reordered by dragging**.
     - Must work with **touch on a phone**, not only a mouse. HTML5
       drag-and-drop does not fire on mobile, so build it on **pointer
       events**.
     - **Auto-scroll** the page while dragging near the top or bottom
       edge of the viewport.
     - A **keyboard-accessible alternative** (e.g. focus an entry, move
       it with arrow keys, announce the new position).
     - The owner chose drag over up/down buttons knowing it costs more to
       build.
   - No arbitrary section types, no page builder.
   - **End time and countdown** (owner, 2026-12-14). A section may have an
     optional **end time**. When it passes, the section hides itself
     automatically. Separately and optionally, a section may show a
     **visible countdown** to that time. These are two fields, not one: a
     seasonal section can expire quietly while a promo section shows the
     clock.
   - **"Flash sale" is NOT a special section type** (owner, 2026-12-14).
     The owner makes a section (e.g. "Hot Deals", a name the owner chooses,
     not a built-in), orders it first and gives it a countdown. No bespoke
     flash-sale feature is built.
   - **Discount chips stay on product cards everywhere** the product
     appears, including inside ordinary category rows. A deals section
     gathers discounted products; it does not hide the chip elsewhere.
   - **No interim deals row** (owner, 2026-12-14, superseding an earlier
     "interim hardcoded section" plan). The sections system builds it,
     with a section source of **"discounted"** alongside **"category"**.
     `site_settings.deals_row_enabled` is present but unused, and may be
     reused then.
   - **`featured_items` is the last product membership list** (owner,
     2026-12-14). Each row points at a product through `menu_item_id`, the
     same pattern retired with specials in 8b (section 5, "No surface
     holds its own product list"). When the sections system lands,
     consider replacing it with an `is_featured` boolean on `menu_items`,
     so the featured row becomes a view like the others. A section's
     source then becomes **"featured"** alongside **"category"** and
     **"discounted"**. **Do not build it before then.**
   - **Rename the admin Content tab's "Flash sale bar" card to
     "Announcement bar"** (owner, 2026-12-14). **Done in 8c-3.** It is a site-wide
     announcement line, not a sale: the storefront already labels it
     `aria-label="Announcement"` (8c-2), and sales now belong to sections.
     **Label change only:** the `site_settings` field names
     (`flash_bar_*`) stay as they are.
   - **Depends on occasion-based categories (Blocked on the owner, item 2)
     and a real catalogue. Do not build it before both exist.**
   - It is an admin change, so it needs explicit approval like other admin
     work ("Out of scope" below).
4. **"Successful deliveries" counter (Jumia-style): not until there is a
   real orders table with a paid status** (the bank-transfer project, D6).
   `order_submitted` counts WhatsApp opens, not sales, so a counter built
   from it would be dishonest.
5. **About section: later, the owner writes it (owner, 2026-12-20). Held
   copy below.** The two hero side cards were removed on 2026-12-20 (the
   hero is now headline, subhead and CTAs over the image, on desktop and
   phone; SW v59). Their copy is **held for a future about section** so it
   isn't lost. Don't build the section until the owner supplies the text.
   This is reference material, not approved final copy. Verbatim, as it
   was in index.html (the line break after "dessert—" rendered as a
   space):
   ```html
   <div class="hero-panel hero-panel--signature">
     <span class="panel-label">Our Signature</span>

     <h3>Beauty You Can Taste.</h3>

     <p>
       Every creation is thoughtfully designed to delight the eyes,
       satisfy the palate, and become the highlight of every celebration.
     </p>
   </div>

   <div class="hero-panel hero-panel--mini">
     <span class="panel-label">Always in Season</span>

     <p>
       There's never a wrong time for great dessert—
       only another reason to celebrate.
     </p>
   </div>
   ```
   As plain text:
   - **Our Signature.** "Beauty You Can Taste." Every creation is
     thoughtfully designed to delight the eyes, satisfy the palate, and
     become the highlight of every celebration.
   - **Always in Season.** There's never a wrong time for great dessert—
     only another reason to celebrate.

**Smaller items (not yet scheduled):**
- **Admin sync badge is misleading.** *Label done 2026-12-20 (loose end
  14): it reads "Up to date · content v35" with an explanatory tooltip.
  Showing the live SW version beside it is still open.* The admin sync badge (admin.js
  ≈158, `badge.textContent = …`) shows `Up to date (v133)`. That number is the site_metadata
  content_version, but it reads like a build version. Relabel it (e.g.
  "Content v133"), and show the live `SW_VERSION` next to it, because that
  is the number that tells you whether a deploy landed. The SW version can
  be read from the active cache names (`toke-bakes-precache-vNN`) or by
  messaging the service worker. This is an admin.js change, so it needs the
  same explicit approval as other admin work (section 4 "Out of scope").
  Label only: don't rename the content_version sync (section 5).
- Specials washed out + salmon CTAs: folded into Visual B (above).
- Crude desktop scrollbar under product rows: done in Phase 7 item 2.

### Loose ends
Small follow-ups that belong to no phase (owner, 2026-12-15).
1. **Regenerate the colour brand art from the current artwork.** (Both
   files were deleted in A-2b review 3. If colour art is wanted again for a
   favicon, a WhatsApp picture or print, make it fresh from the candle
   artwork.)
   - `images/brand/header-banner.webp` and `header-roundel.webp` still
     carry the superseded artwork: berries on the cake, from before the
     candle revision. The white lockup and the A-1 white roundel have the
     candle.
   - After A-1 no code uses them, so this isn't urgent.
   - But they are the files anyone would reach for as a favicon, a
     WhatsApp display picture or a print mark.
   - Regenerate both from the current candle artwork, same spec (see
     "Brand assets"), and update that table.
2. **Check the site icons for the same old artwork; these come first.**
   Unlike the banners, the icons are precached and visible: in the browser
   tab and as the installed app icon. If any is on the old artwork,
   regenerate it before item 1.
   - `images/icons/favicon.webp` is the tab icon on every page.
   - `icon-192.png` and `icon-512.png` are precached.
   - **Also `icon-192-v3.png` and `icon-512-v3.png`.** These are what
     manifest.json (the installed app icon) and the
     `<link rel="apple-touch-icon">` actually use, and they are precached
     too.
   - `-v2` files exist as well. Nothing listed above uses them; grep
     before deciding.

   **When replacing:** a changed precached file needs an `SW_VERSION`
   bump. An installed app may also need its manifest `?v=` bumped (today
   `manifest.json?v=3`) before it picks up a new icon.
3. ~~One-line phone lockup~~ **(done in A-2b, review 3).** Phones show
   only the white roundel today. A one-line lockup is being made, so
   phones show the brand name:
   - the roundel plus "Toke Bakes" on one line, no strapline, about 4:1;
   - it replaces the `<source media="(max-width: 768px)">` in the header
     `<picture>` on all 5 pages (same markup on each);
   - at 44px high, about 4:1 is ~176px wide, so check the phone row: brand,
     search icon, cart and toggle;
   - add it to "Brand assets".
   - **Done in A-2b (owner review 3, 2026-12-16).** See V-A2b.
4. **Dead `.hero-logo` CSS (since A-2b).** The hero logo markup is gone,
   but `.hero-logo` / `img.hero-logo` rules remain in style.css (≈555,
   ≈729, ≈2508, ≈2706, ≈3498, ≈3560). The other pages' `#logo-critical`
   still lists `img.hero-logo`, and script.js (DOMContentLoaded) still
   queries `img.hero-logo`. All are harmless; delete them in a tidy-up.
5. ~~SPA navigation keeps the scroll position.~~ **Fixed in A-2b**
   (owner review 2): `SPAManager.resetPageScroll()`.
6. ~~Section headings invisible in Independence Day light.~~ **Fixed**
   (owner, 2026-12-16; own commit after A-2b; SW stays v53, which hasn't
   shipped yet). Cause: rules using `--secondary` as a text colour or as a
   white-text fill, and Independence Day sets `--secondary: #ffffff` (flag
   white) in light and dark.
   - Measured before (WCAG ratio): Independence Day light: "Featured
     Creations" / "Shop all" 1.03, order h2 1.0, privacy/terms h2 1.0, the
     PDP/popup **"Add to Cart" 1.0**; Independence Day dark: "Add to Cart"
     1.0. Also found: **default dark** privacy/terms h2 1.39
     (`.content-wrapper h2` had no dark override, unlike its siblings).
   - Fix, tokens only:
     - style.css: `.featured h3`, `.menu-section h2`, `.order-section
       h2`, `.content-wrapper h2` use `var(--heading-accent,
       var(--secondary))`; new `[data-theme="dark"] .content-wrapper h2 {
       color: var(--text) }`, as its siblings have;
     - script.js (injected configurator CSS): `.pc-action-btn.add` fill is
       `var(--action-secondary, var(--secondary))`;
     - theme-independenceday.css sets `--heading-accent` (light `#004d2e`,
       dark `var(--text)`) and `--action-secondary` (light `#004d2e`, dark
       `#008751`).
     - Other themes don't set the tokens, so they render exactly as before.
   - After: Independence Day light 9.7-10, dark 4.58 (Add to Cart) to 19;
     default dark privacy/terms h2 16.8. Measured on all 6 themes, light
     and dark.
7. ~~Search placeholder below 4.5.~~ **Fixed with loose end 9
   (2026-12-21, SW v62):** the header search placeholder's opacity 0.85 -> 1
   and the generic `input/textarea::placeholder` colour mix (82%) -> plain
   `--text-light`. Was default 4.28-4.38, Christmas ~4.36 (plus the
   configurator note and admin email/password at 4.29-4.33); now >= 6.1 in
   all 6 themes.
8. **Hero wash: localised scrim once real photos exist (owner,
   2026-12-16; not now).** The full-image wash (80/68/66%) keeps the
   white logo and text legible over any photo, but it also mutes the
   whole photo. Once real hero photos exist, revisit it: a localised scrim
   behind the header strip and the text block (h2, lead, buttons) would
   keep those at the same contrast and let the rest of the photo show.
   Re-measure the logo, h2 (≥3:1 large), lead (≥4.5:1) and the buttons
   over the real photos, not the stand-ins. The "required, not
   decoration" rule still applies to whatever replaces it.
9. ~~Light-mode contrast failures.~~ **Fixed 2026-12-21, SW v62 (commit b4c3d5e,
   not pushed; owner to review the Christmas and Ramadan fill changes below).**
   Re-measured first (the 2026-12-16 table predated the hero-card removal
   and the admin card fix): headless Chromium, writes to Supabase blocked,
   theme forced by mocking the `website_themes` read, a mocked featured row
   so the hidden featured section renders; 6 themes x 390/1280, home, menu,
   product, product + add toast, order empty and with an item,
   privacy, terms, admin login. Every visible text node; background
   composited up the ancestors; **worst gradient stop**; placeholder
   opacity counted. Bar 4.5, or 3 for large text.
   - Before -> after (worst ratio; "ok" = already passing):

     | Item | Def | Xmas | Hall | Indep | Ram | Val |
     |---|---|---|---|---|---|---|
     | A1 card "Add to cart" | 1.93 -> 5.10 | 3.74 -> 4.98 | 2.33 -> 6.06 | 3.08 -> 4.58 | ok (4.96) | 2.47 -> 5.12 |
     | A2 discount chip | 2.20 -> 5.49 | 3.85 -> 4.98 | 2.33 -> 6.06 | 3.08 -> 4.58 | ok | 2.47 -> 5.12 |
     | A3 Proceed to Order, admin Login | 4.03 -> 5.21 | 3.85 -> 4.98 | 2.33 -> 6.06 | 3.08 -> 4.58 | ok | 2.47 -> 5.12 |
     | A4 Order Now, cart "+" | 4.03 -> 5.21 | ok | 2.87 -> 6.06 | ok (4.58) | ok | 4.10 -> 5.12 |
     | B1 card "Now" price | 2.98 -> 5.95 | ok | 2.69 -> 10.9 | 4.47 -> 9.75 | ok | 3.88 -> 5.56 |
     | B2 breadcrumb, "View cart" | 3.49 -> 5.82 | ok | 2.65 -> 10.7 | ok | ok | 3.84 -> 5.49 |
     | B3 PDP price (large) | ok | ok | 2.15 -> 7.77 | ok | ok | 2.31 -> 5.49 |
     | B4 privacy/terms h1 (large) | ok | ok | 2.65 -> 10.7 | ok | ok | ok |
     | B5 footer brand h3 (large) | ok | ok | 2.71 -> 11.0 | ok | ok | ok |
     | C1 configurator "Add to Cart" | ok | ok | ok | ok | 3.19 -> 5.02 | ok |
     | C2 featured card title | ok | ok | ok | ok | 2.91 -> 14.6 | ok |
     | D1/D2 placeholders | 4.28 -> 6.16 | 4.29 -> 6.12 | ok | ok | ok | ok |

   - **Tokens** (style.css `:root` holds the default theme's; each seasonal
     theme sets its own): `--on-primary` (text on `--primary` fills: .btn,
     .btn-admin, Order Now, qty "+", cart badge, sync "updated"),
     `--primary-fill-end` (.btn/.btn-admin gradient end), `--accent-text`
     (text in the theme colour: prices incl. `--tb-product-now`, breadcrumb,
     "View cart"/back link, privacy/terms h1, footer brand),
     `--tb-card-on-accent` (card CTA + discount chip),
     `--tb-card-cta-start/-end` (optional, pin the card CTA fill; fallback is
     the card's own accent gradient), `--on-action-secondary` (configurator
     Add to Cart). **Visual Pass B must keep using them** (see VISUAL B).
   - **Why not a foreground token alone:** where a gradient's two ends sit
     on either side of the white/black crossover, no text colour passes on
     both (default .btn: white 4.03 / black 3.12; Christmas: white 3.85 /
     black 4.22). There the fill end moved to another of the theme's own
     colours.
   - **Per theme (owner decisions 2026-12-21):**
     - Default: text on fills `#000000` (tinted near-blacks fail: `#0d0703`
       4.86 on the menu CTA end). .btn/.btn-admin solid caramel (black on
       the brown end is 3.12); card palette gradients kept. Accent text
       `--primary-strong` `#8b4b1f`.
     - **Christmas: white; .btn/.btn-admin, card CTA and discount chip lose
       the red->bright-red gradient and are solid `#d32f2f`.** Awaiting
       owner review before December. Accent text unchanged (`--primary`).
     - Halloween: text on fills `--text`, gradients kept. Accent text
       purple `--secondary` `#4b2a63` (option B). Option A (darken the
       palette) rejected: the hardcoded `rgba(255,106,0,...)` borders and
       focus ring would stay bright against darker fills.
     - **Independence Day: black, gradients kept. 4.58 (black on `#008751`)
       is the tightest margin on the site;** it needs pure `#000` (`--text`
       gives 4.17). Re-measure after any change to this theme's colours.
       Accent text `--heading-accent` `#004d2e`.
     - Ramadan: white (as before). **`--tb-card-accent-featured` changed
       from the 72%-white mix to full `--primary`** (featured CTA start was
       2.96); invisible on the live site while there are no featured items,
       owner to review. Configurator Add to Cart keeps amber with `--text`.
     - Valentine: black on fills; **white can't reach 4.5 on any Valentine
       fill without changing its palette** (best 4.10; `--text` 4.03).
       Accent text magenta `--secondary` `#b5179e` (no pink passes).
   - C2 cause: `.featured h3` also matched every featured card's title and
     painted it `--secondary`. Narrowed to `.featured > h3` (both rules);
     featured card titles now use `--tb-product-title`, like menu cards.
     Not changed: `.storefront-featured h3` still sizes the card titles
     (font-size only, so not a contrast issue).
   - Left on purpose: cart "Remove" (hardcoded `#c94b4b`): default 4.37,
     Independence Day 4.44 (owner). The toast's "ok" badge (2.6, all
     themes) is `aria-hidden` decoration; the message carries the meaning.
   - Found, pre-existing, not changed: `.btn-danger` never draws its red
     gradient (the later `.btn` rule at the same specificity overrides it),
     so the admin reset/delete buttons use the theme's primary fill. Their
     text now follows `--on-primary` like other .btn, so it passes. Logged
     as loose end 17 (admin work).
10. ~~Add to Cart fill below 4.5:1 in some dark modes.~~ **Closed with dark
    mode (2026-12-16).** The light-mode remainder (Ramadan 3.19) is 9d.
11. ~~Four live-site fixes (owner, 2026-12-16, SW v54).~~ **Fixed:**
    - **Slim bar late after "Shop now".** The jump fired scroll events
      fine. The catalogue starts right at the hero's bottom
      (`.storefront-catalogue` has `margin: 0 auto`), so the 84px
      scroll-margin landed 84px short of the threshold. Now the threshold
      is the hero's end minus `--slim-bar-h` (new token, 56/52px, also the
      slim bar's min-height), floored, and the home catalogue's
      scroll-margin is exactly `--slim-bar-h`. A `hashchange` sync was
      added too.
    - **Chip row clipped on phones.** `data-overflow` ("start"/"end") set by
      `syncChipEdges` in TBStorefront. style.css fades those edges with a
      mask (no colour).
    - **Hero side-card text uneven.** `.hero-panel::before` (blurred glow)
      is positioned and the text isn't, so the glow painted over the text.
      Now `isolation: isolate` + `z-index: -1`, and light-mode `p` uses
      `--text` (>= 9.5:1 at the card's darkest point in all 6 themes;
      `--text-light` was down to ~4.5). Not fixed: the `.panel-label`
      (`--primary-strong`) is below 4.5 on the card in Christmas 2.7,
      Halloween 1.6, Independence Day 2.1 and Valentine 1.7 (light).
      *Moot since 2026-12-20: the cards were removed (Deferred item 5
      holds their copy).*
    - **"Featured Creations" flash.** The section ships `hidden` in
      index.html with no skeletons; `renderFeaturedItems` unhides it. With
      featured items and no cache (first visit), the row now pops in
      above the catalogue instead of holding skeletons.
12. ~~Updates never arrive: "Update available" toast, refresh still serves
    the previous build (owner, live, 2026-12-17).~~ **Fixed, SW v58
    (pushed).** Follow-up, committed locally, not pushed: theme-CSS route
    `no-store` -> `no-cache` (below). SW_VERSION stays v58: no precached
    file changed, and a changed service-worker.js installs anyway.
    - **Not missing skipWaiting/claim.** The worker already had both:
      `skipWaiting()` in install and `clients.claim()` in activate.
    - **Cause 1, activation blocked.** `skipWaiting()` only activates the
      new worker once the old one has **no pending events**, and anything
      under `event.waitUntil()` counts. Every cached response ran a full
      `pruneCache()` under waitUntil, so loading one image meant walking
      up to 280 image-cache entries. Reproduced headless: returning
      visitor with 250 cached images, deploy, the page loads 30 images,
      and the new worker is **still `waiting` 70s after the page went
      quiet**. A reload in that window adds a fresh batch, so on a busy
      phone it never activates.
    - **Cause 2, old JS on fresh HTML.** Same-origin JS/CSS were
      stale-while-revalidate, but pages are network-first. Every first
      load after a deploy got the new HTML with the previous scripts. The
      fresh copy only came on a later load, if the background write had
      landed (and those writes queued behind cause 1).
    - **Fix, service-worker.js:**
      - Pruning never holds a fetch event. `maybeSchedulePrune`: at most
        one per cache every 15s, never two at once, no waitUntil. It is
        used in place of the per-response `pruneCache` in networkFirst and
        cacheFirst. `pruneCache` opens the meta cache once per walk.
      - Same-origin JS/CSS are network-first: `no-cache` revalidation
        (304 when unchanged; Vercel sends `max-age=0, must-revalidate`),
        then the cached copy, then the precache. Timeouts (owner review):
        **CSS 2s** (`CSS_NETWORK_TIMEOUT_MS`; render-blocking, and the
        cached stylesheet renders at once), **JS 8s**
        (`JS_NETWORK_TIMEOUT_MS`). The timer covers response headers only.
        The theme-CSS route (`style.css`, `theme-*.css`, network-first
        since before v58) dropped from 16s to the same 2s and gained the
        precache fallback. Cross-origin scripts/styles stay
        stale-while-revalidate.
    - **Cost measured** (owner asked, before pushing). Throttling HTTP/2
      server with ETag/304 and gzip, Slow 3G (400ms RTT, 400 kbps
      shared). Repeat visit with warm worker caches. v57 against v58,
      4 runs each, medians:
      - **Requests: unchanged, 10 own JS/CSS to the network in both**
        (9 x 304, plus `style.css` as a full 200, see below). v57 made the
        same revalidations in the background. v58 waits for them.
      - **Added time: about half to one and a half round trips.**
        product-card.css +0.4s (one RTT, render-blocking). script.js
        ready at 2.0s (was 0.7s), but the scripts wait for `style.css`
        either way, so the last own file arrives +0.64s later. DCL
        +0.18s, load +0.19s. First paint not later (3.1s against 3.4s,
        noise: it waits on `style.css`, network-first in both). The 2s CSS
        timeout isn't reached on Slow 3G (product-card.css 304 at 0.95s).
      - **Found, then fixed (owner, 2026-12-20):** the theme-CSS route
        fetched with `cache: "no-store"`, so `style.css` was a full download
        on every load for every visitor (about 22 KB gzipped; 1.3s on Slow
        3G). It had been like that since before v58. Now it uses
        `cache: "no-cache"`: same freshness (revalidated with the server on
        every load), but sent as a conditional request. Vercel sends both
        `ETag` and `Last-Modified` for `style.css` and the theme files
        (checked live). The theme files use the same route.
        `theme-*.css?v=<theme timestamp>` keeps a stable URL between theme
        changes (theme-manager.js reads the stored update time), so they
        revalidate too.
        Harness (Slow 3G, repeat visit, warm caches; server sends ETag +
        Last-Modified like Vercel), before and after:
        - Default theme: `style.css` was 200 (99 KB raw), now **304, no
          body**, done at 0.95s (was 1.31s).
        - Christmas: `theme-christmas.css?v=…` was 200, now **304**, done
          at 1.41s (was 1.88s). `style.css` is 304 too.
        - Changed `style.css` between visits: a full 200 with the new
          contents, which the page applied.
        - Product-card CSS and all 10 JS files: 304, unchanged.
      - Measurement gotchas: Chrome doesn't store responses in its HTTP
        cache over a certificate error, so `--ignore-certificate-errors`
        turns every 304 into a 200. Pin the test cert with
        `--ignore-certificate-errors-spki-list` (needs `--user-data-dir`).
        Killing headless Chrome loses its disk cache, so warm up and
        measure in one session.
    - **Fix, toast.** `showNotification` takes an optional
      `{ actionLabel, onAction, duration }`. Toasts with an action stay up
      until dismissed or used. sw-register shows "A new version of the
      site is ready." with **Refresh** (one per page). It appears when a
      new worker takes control, or when one has been waiting for 4s.
      Refresh posts `SKIP_WAITING` to a waiting worker, waits for
      `controllerchange` (at most 10s), then reloads. With no waiting
      worker it reloads straight away. There's still no automatic reload,
      so a half-filled order form isn't lost.
    - **Rollout caveat.** Visitors still controlled by v57 or older have the
      old prune behaviour until v58 activates, which happens once their
      tab has been quiet for a while. From v58 on, an update activates in
      about 1s.
    - **Verified** (headless, real worker updates against a local copy of
      the site):
      - The same 250-image, 30-image test from v58 to v59: activated
        about 1s after the images finished (was more than 70s).
      - The very first load after a deploy runs the new carousel.js.
      - Toast with Refresh, still up after 11s; Refresh reloads.
      - Old worker kept busy on purpose: toast appears while the update is
        waiting; Refresh reloads after the 10s limit.
      - Offline reload: scripts and CSS from cache, 7 cards render.
      - Test-harness gotcha: posting messages to the active worker (e.g.
        GET_SW_STATUS) is itself a pending event and blocks activation.
        Read states from the registration instead.

13. **SEED PRODUCTS: DELETE BEFORE LAUNCH (added 2026-12-20, owner).**
    `supabase/applied/supabase-seed-dummy-products.sql` adds 12 dummy products to
    `menu_items` (owner-run, SQL editor). That takes the catalogue to 19, so
    the card redesign (Visual B) and the search phase (S-1/S-2) can be
    judged against a realistic grid. **Delete them before launch with
    `supabase-seed-dummy-products-delete.sql`.**
    - **Marker:** every seed id starts with `5eed5eed-`
      (`5eed5eed-0000-4000-8000-000000000001` to `...012`). Not a tag:
      tags feed search and related products, so a seed tag would show in
      search and tie the seeds to each other.
    - **Delete file:** names the 12 ids one by one AND requires the
      prefix, so it can't touch any other row. It runs in one transaction.
      *(Corrected 2026-12-20: this said a foreign key would stop the
      delete. Per the project docs, 6.7, it doesn't.)* Deleting a product
      cascades to its option groups and values, and sets `menu_item_id` to
      null on featured rows linked to it, which stay, unlinked. The
      preflight lists both kinds; deal with any featured rows in the admin.
      Check afterwards: `SELECT count(*) FROM menu_items WHERE
      id::text LIKE '5eed5eed-%'` returns 0.
    - **Spread** (existing categories, product types, as asked; the planned
      occasion categories in "Blocked on the owner" item 2 replace them
      with the real catalogue): cakes 5, desserts 5, pastries 5, cupcakes
      4 (was 2/1/3/1). Deals 8 (was 4).
    - **Variety:** names from "Oreo" to 66 characters. NGN 1,000 to 85,000.
      4 discounted, 8 not. 5 with a notice period (1 to 7 days), 7
      without. Descriptions empty, one line, or long. No images (the
      card's placeholder).
    - **Checked before handing over** (local storefront, mock Supabase
      returning the live rows plus the seeds, 1280 and 390): chips All 19,
      Deals 8, Cakes 5, Desserts 5, Pastries 5, Cupcakes 4. Search "red
      velvet" finds 3, "chocolate" 4, "party" 1. Long names clamp to 2
      lines, descriptions to 3. Not run against production yet (owner
      runs the SQL).
    - **Seen while checking (input for Visual B, not changed):** the
      discounted "Now NGN 85,000" wraps onto two lines in a desktop card.
      The "Fully customizable" pill shows on every card. Cards in a row
      stretch to the tallest (807px on desktop), so short-name cards have
      a large empty band above the price.

14. **Admin fixes from the owner-task audit (owner, 2026-12-20;
    committed locally, not pushed).** Admin only; the storefront isn't
    touched. No SW bump: admin-panel.html, admin.js and admin.css aren't
    precached.
    - **Photo optional (was blocking 14 of 19 products).** No photo is
      required on edit, or on create (a warning toast instead: "Product
      saved without a photo..."). An edit without a new file **leaves
      `image` out of the PATCH**, so the stored value is kept: an empty
      image isn't "no photo", and there's no cached URL to send back for
      one. Create without a photo sends `image: ""`. The preview says "No
      photo yet" and is built with createElement (it was innerHTML with the
      database URL).
    - **Description optional.** `required` removed (the browser blocked the
      3 migrated deals and 2 seeds before any code ran).
    - **Login contrast:** see 9g. Changing the critical shell's body colour
      to `--text` also fixed 6 stats-tab table cells that were invisible
      (1.13 -> 15.7). A diff of every text element on the dashboard showed
      no other changes.
    - **Category dropdown.** Built from the categories the loaded products
      use, with counts, plus "+ Add a new category". Names are matched like
      the storefront matches them, ignoring case: "Cakes" reuses "cakes". A
      plain singular/plural near-copy ("cake") is refused with a message.
      Choosing a category is required ("Choose a category, or add a new
      one").
    - **Help text:** "Any photo up to 10MB (JPEG, PNG or WebP). It's shrunk
      automatically" (was "Max 500KB") on all three image fields.
    - **Hero button link:** `type="url"` became `type="text"`. The
      browser's url check refused relative links, so **no live slide
      could be saved**. The placeholder is `index.html?category=cakes`,
      with help listing category, deals and https://. admin.js still checks
      the value.
    - **Wording:** "Position" (with "1 shows first..."), "Calories
      (optional, not shown on the shop)", "Photo description" with a plain
      explanation, "Button text/link", and the login note no longer
      mentions Supabase Auth / `app_admins`. Error messages to match.
    - **No customer chat widget in the admin** (the loader call and the
      function are removed from admin.js).
    - **Theme previews:** `.png` became `.webp`, and Valentine's file name
      is fixed. All 6 load.
    - **Badge:** "Up to date · content vN" plus a tooltip.
    - **Verified headless:** the real `saveMenuItem` via `requestSubmit`,
      with only the network calls stubbed. The 12 seeds' shape (empty image
      and description) and the migrated deals' shape save, with no `image`
      key sent. Create without a photo sends `image: ""` and warns. The
      category cases behave as described. The button link accepts
      `index.html?category=cakes`.
    - **Correction (owner found it live, 2026-12-20): the claim above was
      wrong.** `saveItem` still had
      `menu: ["title", "description", "price", "image"]` in its
      required-fields check, so every product edit without a new photo,
      and every product with an empty description, failed at 25% with
      "Missing required fields: …" (Vanilla Cake, Lemon Drizzle Loaf,
      Banana Pudding). The headless test had stubbed the layer that
      contains the check, so it never ran. Fixed: menu requires
      `["title", "price"]`; featured and carousel still require their
      image. Re-tested by calling `saveItem` directly and through
      `saveMenuItem`, with only `secureRequest` and the content-version
      calls stubbed, against both the old and new code. Old: "Missing
      required fields: description, image". New: an update PATCHes with no
      `image` key, a create sends `image: ""`, price 0 saves, and a
      missing title or price is still refused. Featured and carousel
      without an image are still refused. SW v61.
    - **Testing rule from this:** stub only the network calls
      (`secureRequest`, `fetchServerUpdateSignal`,
      `ensureContentVersionAfterWrite`), never `saveItem` or anything else
      that validates. Run the test against the previous commit too, to
      prove it reaches the check.
    - **HEIC: Option C done (owner, 2026-12-20).** Still refused, but
      now with instructions: choose a JPEG or PNG, or change the camera
      (iPhone: Settings > Camera > Formats > Most Compatible; Samsung:
      turn off "High efficiency pictures" in the camera settings). The
      refusal comes when the file is picked (no broken preview) and again
      on save. HEIC is also detected by its `.heic`/`.heif` name, because
      some browsers give it an empty type. The toast stays 20 s (errors
      normally 5 s). TIFF/RAW keep the old one-line refusal.
    - **Option A: the fix to build if an iPhone user ever takes over the
      admin.** Convert HEIC to JPEG in the browser before the existing
      compression, with heic2any (a bundle of over 1 MB). Vendor it
      into the repo rather than loading it from a CDN, and load it lazily,
      only when a HEIC file is picked, so the admin's normal load doesn't
      pay for it. Replace the refusal in `compressImage` and
      `attachImagePreviewHandler` (`isHeicImageFile` is already the
      detection). Not built now, by the owner's decision.
15. **Repo housekeeping (owner, 2026-12-20).**
    - **.gitignore added** (the repo is public): `.env`, `.env.*`, `*.log`,
      `*.pid`, `node_modules/`, `.DS_Store`, `scratchpad/`. A stray `.env`
      plus `git add -A` would otherwise publish the service-role key.
    - **Applied SQL moved to `supabase/applied/`.** All eight were
      confirmed live on 2026-12-20 by read-only REST checks: a2c hero CTA
      links set, 8a columns present, 8b migrate done and `specials` gone
      (so 8b-drop ran), 8c `site_settings` row present, and the seed
      products live (19 products). Only pending files stay in the root:
      `supabase-seed-dummy-products-delete.sql` (run before launch, loose
      end 13). References in this plan, the admin's "Site content isn't
      set up yet" message and the delete file's header now name the
      new paths. New migrations go in the root until they've been run,
      then move to `supabase/applied/`.
    - **test.txt** (empty scratch file) deleted.
    - **Reset file moved (owner, commit 5f8a39c).** It is now
      `archive/DANGER-DO-NOT-RUN-reset-reborn.sql.txt`, with a DO-NOT-RUN
      first line, and CLAUDE.md, `.claude/settings.json` (deny rule now
      `*reset-reborn*`), PROJECT_FULL_DOCUMENTATION.txt and this plan name
      the new path. Claude's sessions still can't touch it, by design.
16. **Prices shown as "₦28,500" (owner, 2026-12-20).** Was "NGN 28.5" /
    "NGN 18,500". The sign has no space, there are thousands separators and
    no decimals. Covers product cards, product page, configurator, cart,
    order page, the WhatsApp message, toasts and the admin (labels, option
    adjustments, discount preview, stats revenue).
    - **Display only.** `formatPrice` (script.js and admin.js) rounds to
      whole naira (`Math.round`, not truncation). Cart maths and stored
      values still use exact amounts through toMoney / addMoney /
      multiplyMoney, so no cart entry or stored price changed.
    - **Font:** Manrope has no ₦ (checked in Google's font files: its
      latin-ext subset lists the range but has no glyph). Each device was
      drawing the sign in its own fallback font. Fixed with
      `styles/fonts/naira-sign-inter.woff2`: Inter subset to U+20A6 only
      (1.3 KB, variable weight, OFL, licence beside it). It's declared as
      "TB Naira" with `unicode-range: U+20A6` and placed first in
      `--font-body` (and the admin's critical shell). Fraunces has its own
      ₦. Headless Chrome confirms Inter draws the ₦ and Manrope the digits,
      on the home, product and order pages (390 and 1280) and in the admin.
      The font is precached (SW v60).
    - **Admin price inputs are whole naira** (`step="1"` on price, original
      price and option adjustment). A product still holding a decimal
      price can't be saved until its price is made whole.
    - **Open: the 7 original sample products hold decimal prices.**
      Salted Caramel Cupcake 12.5 (shows ₦13), Berry Cheesecake Slice 16.75
      (₦17), Midweek Coffee Treat 19.5 / was 24 (₦20), Vanilla Cake 28.5 /
      was 39 (₦29), Weekend Bundle Deal 39.99 / was 49.99 (₦40 / ₦50).
      Chocolate Fudge Brownie 14 and Birthday Surprise Box 29 / 35 are
      whole numbers but just as unrealistic. Rounding makes them readable,
      not right. Because only the display rounds, a quantity of two can read
      "2x ₦29 = ₦57". That can't happen with whole-naira prices. **The
      owner re-enters real prices for these in the admin** (or deletes
      them) before launch. Nothing was written to the database.
17. **Admin destructive buttons aren't red (owner, 2026-12-21; logged, not
    fixed).** Admin work, not a storefront phase: it needs the same
    explicit approval as other admin work (section 4 "Out of scope").
    - **What:** `.btn-danger` (style.css:1558, red gradient
      `#ff6b6b`->`#e64a4a`; hover at 1563) never shows its red. The second
      `.btn` rule (style.css:2522, `linear-gradient(135deg, var(--primary),
      var(--primary-fill-end))`) has the same specificity and comes later, so
      it overrides the danger fill. (The first `.btn` at 631 comes before it
      and doesn't.) Only the red box-shadow survives.
    - **Where it shows:** the admin's "Reset data" button
      (admin-panel.html:1829, `#reset-data`), "Remove value" on option rows
      (admin.js:5649, `.remove-option-value-row`) and "Delete option group"
      (admin.js:5744, `.delete-option-group`). They look identical to the
      ordinary Save/Add buttons around them.
    - **Why it matters:** destructive controls in the admin should be
      visually distinct. This is the same class of problem as the reset SQL
      sitting among the migration files (loose end 15): a dangerous thing
      that looks like the safe things next to it.
    - **Fix when approved:** raise the danger rule above the later `.btn`
      (e.g. `.btn.btn-danger`, or move it after 2522). Then give it its own
      text token (white on `#ff6b6b` is 2.78, on `#e64a4a` 3.86, so the red needs
      darkening or dark text) and measure it in all 6 themes. Since loose
      end 9, its text follows `--on-primary`, which is right only while it
      wrongly draws the primary fill.

### Blocked on the owner
Nothing below can be built well until the owner supplies it. Listed
together so it stays visible.
1. **Real product photography.** Two or three photos for the hero
   carousel, plus product shots. **This has the longest lead time in the
   project.** Visual A (photo hero, colour wash, header over the hero) and
   Visual B (flat cards built for real photos) both depend on it. Today
   every image path points at folders that don't exist (section 7, 6c).
2. **A real catalogue** with category and tags filled in, replacing the 4
   dummy menu rows (and the dummy featured/specials/hero rows), **and the
   12 seed products: run `supabase-seed-dummy-products-delete.sql`
   first** (Loose end 13). **Enter it
   only after Phase 8 lands** (owner, 2026-12-13), so no real specials
   rows ever need migrating. Chips,
   search ranking and related products are all driven by this data.
   **Hero slides** (2026-12-15): the live `hero_carousel` rows are dummy
   data. A-2c no longer waits on them (owner, 2026-12-17): it ships with
   placeholder images and copy (V-A2c). The owner's photographs and slide
   text replace them in the admin Carousel tab.
   **Catalogue-entry checklist** for every row the owner adds: category,
   tags, and on every featured row a `menu_item_id` (the "Linked Menu Item"
   field in the admin featured form). Since Phase 7 a featured row without it
   shows no price and no "Add to cart", only "Ask about this", so a blank
   link is visible to customers.
   **Categories should be occasion-based** (owner, 2026-12-13): e.g.
   Birthdays, Weddings, Children, Christmas, Express. Not product types
   (Cakes, Cupcakes, Desserts). This one choice gates three things: the
   per-slide hero CTAs (Visual A), the home-page category rows (Deferred
   item 3) and the chip row. It needs no code change. It only decides what
   goes in the category field.
3. **Business facts:** delivery area (and fee), notice period for custom
   cakes, and a price floor. Blocks the hero copy (interim, SW v37) and the
   optional fact row (8c). It does not block removing the about block,
   which goes regardless. The "needs N days'
   notice" label is per product (`lead_time_days`, Phase 8), so it needs
   each product's lead time, not one global notice period.

Responsive image sizes are **not** a deferred item. They are a conditional
inside Phase 6 ("if Supabase Storage allows it", see Phase 6).

**Out of scope (flag, don't build):** merging specials into menu_items
(superseded: Phase 8 scraps specials instead, see its stub); any
admin panel restructuring (it must keep working unchanged; Phase 8's
specials/discount/deals changes are the approved exception); `product_view` in
the admin stats (needs admin.js + SQL); separate "unavailable" vs "deleted"
PDP states (needs an RLS change); payments or an orders table (bank transfer
is its own project after the refactor, see D6); the missing
image files (section 7).

---

## 5. Hard constraints

- Never run `archive/DANGER-DO-NOT-RUN-reset-reborn.sql.txt`: it DROPs every table. A needed
  migration goes in a separate additive SQL file for the owner to run.
- Local dev talks to **production** Supabase (config.js is hardcoded and there
  is no staging). No destructive writes. Don't test by editing live content
  in the admin panel. Even a plain page load writes analytics events.
- Don't rename or remove any localStorage/sessionStorage key (single
  owner-approved exception: `toke_home_menu_dismissed`, already removed in
  the auto-open hotfix). `toke_bakes_theme_mode` is retained but unused
  since dark mode was removed (2026-12-16): don't reuse or clear it,
  the cart entry shape, `configuration_key`, the content_version sync (`site_metadata`,
  `get_update_signal`, `bump_update_signal`), `is_admin()` or any RLS policy.
  Never put a service_role key in frontend code.
- Database values go in through createElement + textContent, or
  `escapeHtml` (script.js ≈3222). Never innerHTML.
- Money goes through `toMoney` / `addMoney` / `multiplyMoney`
  (script.js ≈809-828) and displays as "NGN 12,500" (`formatNairaValue`).
- Colours, radii and shadows only through CSS custom properties. The 6 themes
  work by redefining them, and light/dark comes from `html[data-theme]`.
- Classic deferred scripts share one global scope. **Grep before declaring
  any top-level name**: a duplicate top-level const/let is a SyntaxError that
  blanks the page. Also avoid syntax older browsers can't parse (the
  previous session removed a `\p{L}` regex for this reason).
- After changing any JS file, run `node --check` on it. There is no test suite.
- **No service worker since R-1 (2026-12-24).** service-worker.js is a
  permanent retirement stub: an old install fetches it, deletes its
  `toke-bakes-*` caches, unregisters and reloads its pages once. Never
  delete it, never add a worker or a manifest back, and there is no
  `SW_VERSION` to bump (the last real one was v73). Fresh files after a
  deploy come from Vercel's `cache-control: public, max-age=0,
  must-revalidate` + ETag on every file (checked live), so each load
  revalidates. script.js `tbCleanupRetiredServiceWorker` also unregisters
  any leftover worker and deletes its caches, without reloading.
- **No surface holds its own product list** (owner, 2026-12-13). A row,
  section, sale or any other grouping on the storefront is a VIEW over
  `menu_items`, selected by a property of the product itself: its
  category, or a discount (`original_price > price`). The surface stores
  only its own settings (on/off, heading, description, link, order, end
  time), never which products belong to it. Putting a product in a group
  means editing that product. If a surface ever gains a membership list,
  a product lives in two places and they drift: that is what the specials
  table was, and why 8b removed it. Applies to the deals surface / flash
  sale (8c) and the home-page category sections (Deferred item 3).
- A new page copies an existing page's full structure (the inline `<head>`
  theme scripts, `#site-header`, `#main-content`, `#site-footer`, the same
  deferred scripts) and is added to sitemap.xml (no precache since R-1)
  (exception: product.html is not in the sitemap, see 3a).
- Clean URLs aren't configured. Link pages with `.html`.
- Don't commit unless asked.

---

## 6. Codebase facts (things we had to discover)

### 6.1 Card builder (script.js)
- `renderProductCard(item, context, index)` (≈2352) is the only card builder.
  Contexts are `menu` and `featured` (`specials` removed in 8b-1). It produces
  `article.product-card.product-card--{menu|featured|special}`.
  - menu: whole card `data-menu-item`, `role=button`; it opens the
    configurator modal (`initMenuInteractions` ≈5120).
  - specials: `data-order-item` plus an "Order now" button; it opens the
    WhatsApp sheet.
  - featured: priced and linked only when matched to a menu item.
- `renderProductCards`, `renderFeaturedItems`, `renderMenuItems` and
  `renderSpecialItems` (≈2530-2610) fill the containers. Each keeps a lookup
  map (`renderedMenuItemLookup` and so on) that click handlers use, through
  `getMenuItemFromElement` (≈5096).
- `resolveFeaturedMenuLinks` and `renderFeaturedItems` were removed with
  the storefront featured row (P Final polish); the `featured` card context
  remains.
- `TB_PDP_ENABLED = true` since Phase 3 (≈2289). `getProductPageHref` (menu,
  featured) and `getSpecialPageHref` (specials, UUID only) build the links. Links are a stretched `.product-card-link` on the title
  plus an aria-hidden image link. Buttons stay siblings of the links.
- Card CSS is entirely in `styles/product-card.css`. It is linked on every
  public page after the theme stylesheet.
- **One card size everywhere since Visual Pass B (SW v66).** The compact
  phone card and its `[data-catalogue]` rules are gone; see "V-B Visual
  Pass B". script.js's injected `contain-intrinsic-size` for off-screen
  grid cards is now `auto 330px`.
- The window scrolls (since P Final polish, SW v71). Before that the
  public pages scrolled inside `<body>` and `window.scrollY` was always 0.
  The scroll helpers read and write body, html and window, so either
  model works with them.

### 6.2 Loaders and router (script.js)
- `loadFeaturedItems` / `loadMenuItems` / `loadSpecialItems` (≈1535 / 1672 /
  1828) are near-copies of each other. The flow is:
  1. Skip if the container is already rendered.
  2. Read the localStorage cache (60s TTL). If there is one, render it and
     return.
  3. Otherwise show a spinner and start a **fake 5s "empty" timer**.
  4. Fetch, write the cache, and render the data, an empty state or an error.
- Empty states go through `showFeaturedEmptyState` / `showMenuEmptyState`
  (≈1514-1530).
- `loadDynamicContent` (≈2000) first awaits `waitForThemeReady` (up to 1.2s).
  It then picks **one** loader by a substring of the page name. On index that
  loader is `loadStorefrontContent`. A new page (product.html) needs its own
  entry.
- `getMenuItems` keeps the in-memory `cachedMenuItems` plus
  `MENU_CACHE_KEY` in localStorage. `loadFromSupabase` dedupes in-flight
  requests.
- `CONTENT_CONTAINER_IDS` (≈453) and SPAManager `primeCmsLoadingState`
  (spa-manager.js ≈166) hardcode the container ids `featured-container`,
  `menu-container` and `specials-container` (the last is dead since 8b-1,
  kept on purpose in 8b-2b as harmless). Reusing `#menu-container` on
  index is why the update-sync refresh and the configurator work there for
  free.
- `WebsiteAutoUpdater.refreshAffectedContent` / `runContentRefresh` (≈204)
  maps update-sync change types (featured, menu, specials, carousel, all) onto
  the loaders.

### 6.3 Cart and configurator (script.js)
- `CART_KEY = "toke_bakes_cart_v1"` (≈2944). The entry is built by
  `normalizeCartEntry` (≈3131). `buildCartConfigurationKey` (≈3081) gives
  `` `${id||name}::${JSON(sorted options)}::${message.toLowerCase()}` ``.
  Same-key adds merge inside `submitConfiguredProduct`.
- `validateCartItems` (≈3230) checks the cart **only against menu_items**, so
  a specials entry would be flagged as removed.
- Configurator: its state is the singleton `productConfiguratorState`. Pure
  logic, reusable as-is: selections, the price maths, `getMenuOptionMap`.
  Tied to the modal DOM: `ensureProductConfiguratorDom` builds `#pc-*` and is
  called by the render, totals and error helpers; `submitConfiguredProduct`
  always closes the modal. Its injected styles carry one hardcoded backdrop
  rgba. Replace it with a variable when touching that code.

### 6.4 Page gates (index.html + script.js)
- `theme-loading` is removed when the theme stylesheet loads (3.2s failsafe).
  Outside the home page it hides nothing, because those pages set
  `data-loader-seen=1` right away.
- **Since Phase 6a:** there is no splash. index.html's `finalizeThemeReady`
  sets `app-ready` (the 3.2s theme failsafe and a 4s inline failsafe cover
  stalls); sections fill in behind skeletons. The rest of this entry
  describes the old gate.
- `home-shell-gated` hides the whole body on index until `html.app-ready`.
  **Only the #loader splash sets `app-ready`.** It waits for document
  complete, `__tbInitialContentReady` (which `loadDynamicContent` sets once it
  finishes, so it waits for featured *and* catalogue), the carousel, the
  theme, and a 1.8s minimum. There is a 12s cap and a 20s inline failsafe.
  Deleting the splash without moving `app-ready` leaves the home page blank.
- In headless tests the gate can still be up, so elements report
  `visibility:hidden`. Layout measurements are still valid.

### 6.5 SPA (scripts/spa-manager.js)
- Swaps **only** the innerHTML of `#site-header`, `#main-content` and
  `#site-footer`. The `<head>`, inline scripts and page-level `<script>` tags
  of the incoming page are not applied. So every stylesheet must be linked on
  every page, and new behaviour must be global and safe to re-run.
- After a swap it dispatches `spa:navigated`, then `reinitializePage()`
  (≈433) runs:
  1. carousel
  2. mobile menu (removed in Phase 4a)
  3. `refreshCartCount`
  4. `loadDynamicContent`
  5. `initMenuInteractions`
  6. `initOrderFunctionality`
  7. theme toggle
  8. nav highlight
  9. cart page render
  Finally it fires `spa:reinitialized`.
- The robust pattern: document-level delegated handlers bound once, plus
  state reset when the container element changes. `TBStorefront` resets its
  filters when it sees a new `#menu-container`.
- `shouldHandleLink` (≈184) skips `#…`, mailto/tel, `_blank`, download and
  any href containing "admin". Hash links scroll natively. It intercepts link
  clicks only, not form submits.
- `navigateTo` (≈291) returns early when the key (path + **query**) equals
  the current page. popstate calls `navigateTo(…, {updateHistory:false})`
  (≈750).

### 6.6 style.css cascade
- About 6,760 lines. The base rules come first. Then come appended override
  layers that re-declare the same selectors, and the later one wins:
  - "DESIGN SYSTEM OVERRIDES" (≈4823), including a second `:root` (≈4824)
  - "HOME SCROLL REVEAL" (≈5494)
  - "Featured Card Surface" (≈5718)
  - "Product Card Palette" (≈5770)
  - "UI Refresh Overrides" (≈5968, with another `:root` ≈5969)
  - an empty "Cinematic Glass" header (≈6442), whose rules moved to
    product-card.css in Phase 1
  - "Storefront (index.html)" (≈6444, Phase 2, last on purpose)
- The same selector shows up in several places, often inside different
  media queries. `.hero`, for example, appears at ≈473, at max-width 980 and
  640 (≈782/806), at max-width 768 (≈4740) and again at ≈5684. Before
  changing a rule, grep every occurrence, then override at the end or edit
  the winning one.
- Old card rules had to be **deleted**, not overridden. For the default
  theme, `#theme-stylesheet` loads `styles/style.css` a **second** time (and
  theme-manager may re-append it), so an override in an earlier-loaded file
  can lose.
- An inline `<style id="logo-critical">` in each page uses `img.hero-logo`
  (higher specificity than `.hero-logo`). Beat it with `.hero img.hero-logo`.
- Since Phase 6b the admin panel styles live in `styles/admin.css`
  (admin-panel.html only, linked after the inline theme script; see 6b).
  New admin rules go there, never in style.css. style.css still has many
  pre-existing hardcoded colours in old hero/featured rules. Don't add more.
- A script-injected style block (`#home-enhancement-styles`) sets
  `content-visibility:auto`, wrapping and the mobile line clamp on cards.
  There is no scroll reveal any more (removed, SW v41): sections and cards
  are visible from first paint.
- Useful tokens: `--primary`, `--primary-strong`, `--primary-soft`,
  `--secondary`, `--text`, `--text-light`, `--background`, `--surface`,
  `--surface-2`, `--surface-secondary`, `--border`, `--shadow-sm|md|lg`,
  `--radius-xl`, `--nav-height` (76px; used for scroll margins),
  `--site-header-h` (80px, 64px at ≤768px, since A-2b: the header band;
  the home header is not sticky, its slim bar is fixed),
  `--motion-fast|medium|slow`, `--ease-soft|smooth`. There is no
  "on-primary" text colour: for selected states use `--primary-soft`
  background with `--text`.

### 6.7 Service worker (retired) and polling
- Retired in R-1: see section 5. No precache, no offline fallback, no
  "new version is ready" toast. The manifest, sw-register.js and the
  install button are gone; favicon, apple-touch-icon (icon-192-v3.png) and
  theme-color stay.
- One polling loop: update-sync's `get_update_signal` poll (35s, leader tab,
  with a cross-tab lock). ThemeManager's 45s interval was removed in 6c;
  theme changes reach every tab through update-sync.

### 6.8 Analytics
`trackSiteEvent(name, options)` (≈866) and `trackCurrentPageView` (≈903) fire
on every load. Since Phase 4c `search_no_results` metadata also has `view` and
`specials_matches`. Since Phase 4a `menu_view` fires from TBStorefront, once per
storefront view (menu.html is a redirect). The admin "Menu views" stat
(admin.js ≈1252) reads it. Since Phase 4b `search_no_results` (metadata
`{query, category}`) logs failed searches; no admin view yet.

---

## 7. Live data (Phase 0, read-only counts)
- menu_items: 4. Categories: cakes 2, desserts 1, cupcakes 1. All have tags.
  Titles (checked 2026-12-09): Classic Vanilla Cake (cakes), Chocolate Fudge
  Brownie (desserts), Salted Caramel Cupcake (cupcakes), Berry Cheesecake
  Slice (cakes).
- featured_items: 3, all with `menu_item_id` set.
- specials: 3, all discounted.
- option groups / values: 0 / 0. "No options" is the normal case.
- hero_carousel: 3.
- Schema: `menu_items.category TEXT DEFAULT 'pastries'` and `tags TEXT[]`
  exist. `featured_items.menu_item_id` is a nullable FK, so no schema change
  is needed for categories or featured links.
- `featured_items` has no price column. `menu_items` has no
  original_price / is_special columns, so discount chips only appear on
  specials.
- RLS `menu_items_public_read USING (is_available = true)`.
- Every image path points at `/images/menu/*` or `/images/specials/*`.
  **Those folders don't exist in the repo**, so cards show placeholders. That
  is not a refactor bug.

## 8. How to verify without touching production
1. Run `node --check` on every changed JS file.
2. Serve the repo locally with a small static server. To run a test script,
   make the server inject `<script src="/__test.js" defer></script>` before
   `</body>` for a test URL.
3. Run a mock Supabase over HTTPS on 127.0.0.1:8443 with a self-signed cert.
   It answers GET `/rest/v1/menu_items` and `/rest/v1/featured_items` with
   fake rows, everything else with `[]`, POST with `[]`, and OPTIONS with CORS
   headers.
4. Run chrome-headless-shell (in `~/.cache/ms-playwright/`; there is no
   playwright module, no jsdom, no websocket library, and Node is 20) with:
   `--host-resolver-rules="MAP pxegqpnugoygqccpvdqf.supabase.co:443 127.0.0.1:8443"
   --ignore-certificate-errors --window-size=390,844 --virtual-time-budget=15000`,
   and either `--dump-dom` (the test writes JSON into a `<pre>`) or
   `--screenshot`. Allow a budget of 25-30s for screenshots, because the
   scroll reveal fades content in late.
5. Gotcha: `pkill -f <script name>` also matches its own shell and kills the
   command. Kill by PID instead.
   Headless gotchas found in Phase 3:
   - While `home-shell-gated` is up (no `app-ready`), headless Chrome stops
     producing frames, so `requestAnimationFrame` never fires and SPAManager's
     `reinitializePage` (which runs in a rAF) never reloads content after an
     SPA navigation that started on index. Add `app-ready` to `<html>` in the
     test script first. Real browsers are not affected.
   - CSS animation timelines don't advance in `--dump-dom` runs
     (`tbCardEnter` stays at opacity 0). For screenshots, inject
     `.product-card{animation:none!important}` from the test script.
   - Spy on `showOrderOptions` by reassigning `window.showOrderOptions`
     (top-level function declarations are window properties).
6. Manual checklist for the owner each phase:
   - light and dark mode, and at least 2 seasonal themes (set
     `toke_bakes_global_theme_css` in localStorage; never activate a theme in
     the live admin);
   - about 360-390px width;
   - a cold load and an SPA navigation into each touched page, plus
     Back/Forward;
   - the new SW version active;
   - the admin panel opens on every tab, with no saves;
   - `git diff --stat` shows no admin files, apart from approved changes.
