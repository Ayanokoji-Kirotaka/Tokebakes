-- =====================================================================
-- Toke Bakes: Phase 8a (discounts and lead time on menu items)
-- =====================================================================
-- ADDITIVE ONLY. Adds two nullable columns to public.menu_items.
-- It drops nothing, renames nothing, and does not touch any RLS policy,
-- is_admin(), site_metadata or the content_version sync.
-- Safe to run more than once (IF NOT EXISTS / constraint-exists checks).
--
-- Run it in the Supabase SQL editor BEFORE deploying the Phase 8a code.
-- (The storefront tolerates either order. The admin "Original price" and
-- "Notice needed" fields need these columns before a value can be saved.)
--
--   original_price  The price before the discount. When it is higher than
--                   price, cards and the product page show the old price
--                   struck through, the new price and a "-N% OFF" chip
--                   (N rounded down). NULL = not discounted.
--   lead_time_days  Whole days of notice the product needs. Shown as
--                   "Needs N days' notice". NULL = nothing shown.
--
-- Existing RLS covers the new columns: menu_items_public_read still
-- returns only is_available = true rows, and writes stay admin-only.
-- =====================================================================

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS original_price NUMERIC(12, 2) NULL;

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS lead_time_days INTEGER NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'menu_items_original_price_positive'
      AND conrelid = 'public.menu_items'::regclass
  ) THEN
    ALTER TABLE public.menu_items
      ADD CONSTRAINT menu_items_original_price_positive
      CHECK (original_price IS NULL OR original_price > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'menu_items_lead_time_days_range'
      AND conrelid = 'public.menu_items'::regclass
  ) THEN
    ALTER TABLE public.menu_items
      ADD CONSTRAINT menu_items_lead_time_days_range
      CHECK (lead_time_days IS NULL OR lead_time_days BETWEEN 1 AND 365);
  END IF;
END $$;

COMMENT ON COLUMN public.menu_items.original_price IS
  'Phase 8a: price before discount. Discount shows when original_price > price.';
COMMENT ON COLUMN public.menu_items.lead_time_days IS
  'Phase 8a: days of notice needed; shown as "Needs N days'' notice".';

-- Make PostgREST see the new columns immediately.
NOTIFY pgrst, 'reload schema';

-- Check (read-only): both columns listed, all values NULL until edited.
-- SELECT column_name, data_type, is_nullable
--   FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'menu_items'
--    AND column_name IN ('original_price', 'lead_time_days');
