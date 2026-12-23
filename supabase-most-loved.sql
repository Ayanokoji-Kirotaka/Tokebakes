-- =====================================================================
-- Toke Bakes: "Most loved" (menu_items.is_featured)
-- =====================================================================
-- ADDITIVE ONLY. Adds one boolean column to public.menu_items and fills
-- it once from the current featured_items rows.
-- It drops nothing (featured_items stays as it is), renames nothing, and
-- does not touch any RLS policy, is_admin(), site_metadata or the
-- content_version sync.
--
-- Safe to run more than once: the column and the one-time copy only
-- happen when the column does not exist yet, so a second run never
-- re-ticks a product that an admin has since unticked.
--
-- Run it in the Supabase SQL editor BEFORE deploying the admin round.
-- (The storefront tolerates either order: without the column it keeps
-- reading featured_items. The admin "Most loved" checkbox needs the
-- column before a tick can be saved.)
--
--   is_featured  true = the product shows in the storefront's featured
--                ("Most loved") row. Default false.
--
-- The copy ticks every menu item linked from an ACTIVE featured_items
-- row: is_active is not false, and today falls inside start_date /
-- end_date when those are set (the same rule the storefront used).
--
-- Existing RLS covers the new column: menu_items_public_read still
-- returns only is_available = true rows, and writes stay admin-only.
-- =====================================================================

DO $$
DECLARE
  has_dates boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'menu_items'
      AND column_name = 'is_featured'
  ) THEN
    ALTER TABLE public.menu_items
      ADD COLUMN is_featured BOOLEAN NOT NULL DEFAULT false;

    SELECT COUNT(*) = 2 INTO has_dates
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'featured_items'
      AND column_name IN ('start_date', 'end_date');

    IF has_dates THEN
      UPDATE public.menu_items m
      SET is_featured = true
      WHERE EXISTS (
        SELECT 1 FROM public.featured_items f
        WHERE f.menu_item_id = m.id
          AND f.is_active IS NOT false
          AND (f.start_date IS NULL OR f.start_date <= CURRENT_DATE)
          AND (f.end_date IS NULL OR f.end_date >= CURRENT_DATE)
      );
    ELSE
      UPDATE public.menu_items m
      SET is_featured = true
      WHERE EXISTS (
        SELECT 1 FROM public.featured_items f
        WHERE f.menu_item_id = m.id
          AND f.is_active IS NOT false
      );
    END IF;
  END IF;
END $$;

COMMENT ON COLUMN public.menu_items.is_featured IS
  'Most loved: true shows the product in the storefront featured row.';

-- Ask PostgREST to pick up the new column straight away.
NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Read-only checks (run after the block above)
-- ---------------------------------------------------------------------
-- 1. The column exists, NOT NULL, default false:
--    SELECT column_name, data_type, is_nullable, column_default
--    FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'menu_items'
--      AND column_name = 'is_featured';
--
-- 2. Which products are now "Most loved":
--    SELECT id, title, is_available, is_featured
--    FROM public.menu_items WHERE is_featured ORDER BY display_order;
--
-- 3. featured_items is untouched:
--    SELECT COUNT(*) FROM public.featured_items;
