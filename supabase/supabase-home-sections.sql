-- =====================================================================
-- Toke Bakes: home page sections (R-1), owner runs this
-- =====================================================================
-- ADDITIVE and re-runnable. Adds ONE nullable column to the existing
-- public.site_settings row. It does NOT change any policy, is_admin(),
-- site_metadata, touch_update_signal(), bump_update_signal(),
-- get_update_signal() or the content_version sync, and deletes nothing.
--
-- home_sections holds the home page LAYOUT only, edited in the admin
-- "Home page" tab: for each row (Most loved, one per category, Deals) its
-- order, show/hide, heading and item count (4-12). It never lists
-- products: which products a row shows stays automatic (popularity,
-- category, on sale). NULL = the default layout (exactly as before).
--
--   {"v":1,"sections":[{"key":"most-loved","visible":true,"title":"","limit":8},
--                      {"key":"category:cakes",...},{"key":"deals",...}]}
--
-- Access: covered by the existing site_settings policies (anyone reads,
-- only is_admin() inserts/updates). Saving fires the existing
-- trg_site_settings_update_signal trigger ('all'), so open storefronts
-- redraw their rows without a reload.
--
-- When: any time. The storefront and admin work before and after it;
-- the admin "Home page" tab can only SAVE once this has run.
-- Run it in the Supabase SQL editor (the whole file at once).
-- =====================================================================

BEGIN;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS home_sections jsonb;

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_home_sections_shape;
ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_home_sections_shape
  CHECK (
    home_sections IS NULL
    OR (
      jsonb_typeof(home_sections) = 'object'
      AND octet_length(home_sections::text) <= 16384
    )
  );

COMMENT ON COLUMN public.site_settings.home_sections IS
  'Home page layout (admin Home page tab): order, visibility, heading and item count per home row. Layout only, never a product list. NULL = default layout.';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Read-only check after the run (optional):
-- SELECT home_sections FROM public.site_settings WHERE id = 1;  -- NULL
