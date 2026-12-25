-- =====================================================================
-- Toke Bakes: pre-footer section + social links (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable. Adds THREE nullable columns to the existing
-- public.site_settings row. It does NOT change any policy, is_admin(),
-- site_metadata, normalize_change_type(), touch_update_signal(),
-- bump_update_signal(), get_update_signal(), any trigger or the
-- content_version sync, and deletes nothing.
--
-- prefooter (jsonb): the "How ordering works" band above the footer on the
-- home page and the catalogue views, edited in the admin Content tab
-- ("Pre-footer" box). NULL = the default copy, section shown.
--
--   {"v":1,"enabled":true,
--    "steps":[{"title":"Pick your treats","text":"..."},{...},{...}],
--    "baked":"Baked fresh for every order",
--    "notice_days":null,            -- 1-60, null = point hidden
--    "delivery_area":"",            -- "" = point hidden
--    "panel_title":"...","panel_text":"...",
--    "wa_label":"Chat on WhatsApp","ig_label":"See our cakes on Instagram"}
--
-- instagram_url / tiktok_url (text): the shop's profiles. Used by the
-- footer icons and the pre-footer Instagram button; NULL hides them.
-- https only, instagram.com / tiktok.com (with or without www.).
--
-- Access: covered by the existing site_settings policies (anyone reads,
-- only is_admin() inserts/updates). Saving fires the existing
-- trg_site_settings_update_signal trigger ('all'), so open shop tabs
-- update without a reload.
--
-- When: any time. The storefront and admin work before and after it.
-- Before it runs the section shows the default copy, the Instagram button
-- and footer icons stay hidden, and the admin Pre-footer box is disabled.
-- Run it in the Supabase SQL editor (the whole file at once).
-- =====================================================================

BEGIN;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS prefooter jsonb;
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS instagram_url text;
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS tiktok_url text;

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_prefooter_shape;
ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_prefooter_shape
  CHECK (
    prefooter IS NULL
    OR (
      jsonb_typeof(prefooter) = 'object'
      AND octet_length(prefooter::text) <= 8192
    )
  );

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_instagram_url_format;
ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_instagram_url_format
  CHECK (
    instagram_url IS NULL
    OR (
      char_length(instagram_url) <= 300
      AND instagram_url ~ '^https://(www\.)?instagram\.com/[^[:space:]]*$'
    )
  );

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_tiktok_url_format;
ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_tiktok_url_format
  CHECK (
    tiktok_url IS NULL
    OR (
      char_length(tiktok_url) <= 300
      AND tiktok_url ~ '^https://(www\.)?tiktok\.com/[^[:space:]]*$'
    )
  );

COMMENT ON COLUMN public.site_settings.prefooter IS
  'Pre-footer "How ordering works" band (admin Content tab). Text and switches only. NULL = default copy, shown.';
COMMENT ON COLUMN public.site_settings.instagram_url IS
  'Shop Instagram profile (https://instagram.com/...). Footer icon + pre-footer button; NULL hides them.';
COMMENT ON COLUMN public.site_settings.tiktok_url IS
  'Shop TikTok profile (https://tiktok.com/...). Footer icon; NULL hides it.';

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Read-only check after the run (optional):
-- SELECT prefooter, instagram_url, tiktok_url
--   FROM public.site_settings WHERE id = 1;   -- NULL, NULL, NULL
