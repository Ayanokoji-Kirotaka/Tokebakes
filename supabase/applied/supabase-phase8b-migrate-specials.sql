-- =====================================================================
-- Toke Bakes: Phase 8b-1 (copy specials into menu_items)
-- =====================================================================
-- ADDITIVE ONLY. Inserts one menu_items row per specials row, keeping the
-- SAME id, so old product.html?special=<id> links resolve as ?id=<id>.
-- It does not change or delete the specials table (that is a separate,
-- later, owner-run step in Phase 8b-2), does not touch any RLS policy,
-- is_admin(), site_metadata or the content_version sync.
-- Safe to run more than once (ON CONFLICT (id) DO NOTHING).
--
-- Run it in the Supabase SQL editor BEFORE deploying the Phase 8b-1 code.
-- Needs the Phase 8a SQL (menu_items.original_price) to have run.
--
-- Mapping (specials -> menu_items):
--   id              same uuid
--   title           title (falls back to alt, then 'Special Offer')
--   description     description if the column exists, else ''
--   price           price
--   original_price  original_price only when it is above price, else NULL
--   image           image_url, else image, else ''
--   is_available    is_active
--   display_order   placed after every existing menu item
--   category        'pastries' (set explicitly; the storefront's own default)
--   tags            empty array (set explicitly)
-- cta_label, is_special and the badge_right_* fields are not carried over
-- (Phase 8 amendment: one action verb on every card).
--
-- The rows are throwaway dummies: the owner deletes them in the admin Menu
-- tab once the discounted-product path has been checked end to end.
-- =====================================================================

-- Preflight (read-only, optional). Lists menu_items columns that must have a
-- value and have no default. Every one of them must appear in the INSERT
-- column list below (id, title, description, price, original_price, image,
-- is_available, display_order, category, tags); if another column shows up,
-- stop and report it instead of running the insert.
-- SELECT column_name, data_type
--   FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'menu_items'
--    AND is_nullable = 'NO' AND column_default IS NULL;

INSERT INTO public.menu_items (
  id,
  title,
  description,
  price,
  original_price,
  image,
  is_available,
  display_order,
  category,
  tags
)
SELECT
  s.id,
  COALESCE(
    NULLIF(btrim(to_jsonb(s) ->> 'title'), ''),
    NULLIF(btrim(to_jsonb(s) ->> 'alt'), ''),
    'Special Offer'
  ),
  COALESCE(to_jsonb(s) ->> 'description', ''),
  COALESCE((to_jsonb(s) ->> 'price')::NUMERIC, 0),
  CASE
    WHEN (to_jsonb(s) ->> 'original_price')::NUMERIC
         > COALESCE((to_jsonb(s) ->> 'price')::NUMERIC, 0)
      THEN (to_jsonb(s) ->> 'original_price')::NUMERIC
    ELSE NULL
  END,
  COALESCE(
    NULLIF(to_jsonb(s) ->> 'image_url', ''),
    NULLIF(to_jsonb(s) ->> 'image', ''),
    ''
  ),
  COALESCE((to_jsonb(s) ->> 'is_active')::BOOLEAN, TRUE),
  (SELECT COALESCE(MAX(m.display_order), 0) FROM public.menu_items m)
    + ROW_NUMBER() OVER (
        ORDER BY COALESCE((to_jsonb(s) ->> 'display_order')::INTEGER, 0),
                 s.id
      ),
  'pastries',
  '{}'::TEXT[]
FROM public.specials s
ON CONFLICT (id) DO NOTHING;

-- Check (read-only): the copied rows, discounted ones with original_price set.
-- SELECT m.id, m.title, m.price, m.original_price, m.is_available,
--        m.display_order, m.category
--   FROM public.menu_items m
--   JOIN public.specials s ON s.id = m.id
--  ORDER BY m.display_order;
