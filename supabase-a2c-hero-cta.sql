-- =====================================================================
-- Toke Bakes: Visual A-2c (repoint the hero slide CTAs)
-- =====================================================================
-- UPDATES 3 ROWS of public.hero_carousel, nothing else. No schema change,
-- no RLS / is_admin() change, no delete. The existing
-- trg_hero_carousel_update_signal trigger bumps the update signal, so open
-- storefronts pick the change up through the normal content sync.
--
-- Why: the slide CTAs still point at pages retired in 8b (/menu.html,
-- /specials.html) and at the cart (/order.html, a dead end on an empty
-- cart). Each now points at a live view on the home page:
--
--   slide 0 "Shop Now"      /menu.html     -> index.html?category=cakes
--   slide 1 "View Specials" /specials.html -> index.html?category=pastries
--           (text -> "Shop pastries": 8b removed the word "Specials" from
--            the storefront, and the hero's own "See deals" button already
--            leads to the Deals view, so a second deals button beside it
--            would duplicate it; the slide copy is about coffee breaks)
--   slide 2 "Order Today"   /order.html    -> index.html?category=desserts
--
-- Checked against live data on 2026-12-17 (read-only): cakes 2 products,
-- pastries 3, desserts 1. If the owner removes
-- every product in one of those categories, that CTA lands on "All".
--
-- Slide text and images are PLACEHOLDERS pending the owner's own copy and
-- photographs (REFACTOR_PLAN, A-2c). The images point at files that don't
-- exist; the storefront shows the generated placeholder for them.
--
-- Safe to run more than once: each UPDATE matches only the row's id AND its
-- old link, so a row already changed (by this file or in the admin) is left
-- alone. Run it in the Supabase SQL editor BEFORE pushing the A-2c code:
-- the live code drops every slide (none of their images exist), so nobody
-- sees the new links early, and once A-2c deploys no visitor ever sees the
-- old "View Specials" / dead links.
-- (The storefront code also handles index.html?view=specials here, if the
-- owner later points a slide at the Deals view.)
-- =====================================================================

BEGIN;

UPDATE public.hero_carousel
   SET cta_link = 'index.html?category=cakes'
 WHERE id = '4624a34c-a10d-4510-bdd4-82f42da4bfd3'
   AND cta_link = '/menu.html';

UPDATE public.hero_carousel
   SET cta_link = 'index.html?category=pastries',
       cta_text = 'Shop pastries'
 WHERE id = 'cea4e39b-72aa-454c-954e-00286cf6e13d'
   AND cta_link = '/specials.html';

UPDATE public.hero_carousel
   SET cta_link = 'index.html?category=desserts'
 WHERE id = 'f4841e45-d0df-4b4f-9841-39d7edd7ae99'
   AND cta_link = '/order.html';

COMMIT;

-- Check (read-only): expect the three new links above.
SELECT display_order, title, cta_text, cta_link, updated_at
  FROM public.hero_carousel
 ORDER BY display_order;
