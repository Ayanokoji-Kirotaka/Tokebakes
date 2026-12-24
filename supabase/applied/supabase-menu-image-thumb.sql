-- =====================================================================
-- Toke Bakes: small product photos for cards (R-1), owner runs this
-- =====================================================================
-- ADDITIVE and re-runnable. Adds ONE nullable column to public.menu_items.
-- It does NOT change any policy, is_admin(), site_metadata, the update
-- signal functions or the content_version sync, and deletes nothing.
--
-- image_thumb holds the URL of a 480px-wide WebP copy of the product photo,
-- stored next to it in the menu-items bucket under thumbs/. Product cards
-- use it; the product page and the cart keep the full photo (image).
-- NULL = no small copy yet, so the card uses the full photo, as before.
--
-- Access: covered by the existing menu_items policies (anyone reads, only
-- is_admin() writes) and the existing menu-items bucket policies.
--
-- When: before uploading products or pressing "Make small copies for
-- existing products" in the admin Products tab. The storefront and admin
-- work before and after it; the admin only makes small copies once it
-- has run. Run it in the Supabase SQL editor (the whole file at once).
-- =====================================================================

BEGIN;

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS image_thumb text;

ALTER TABLE public.menu_items
  DROP CONSTRAINT IF EXISTS menu_items_image_thumb_shape;
ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_image_thumb_shape
  CHECK (
    image_thumb IS NULL
    OR (image_thumb LIKE 'https://%' AND char_length(image_thumb) <= 500)
  );

COMMENT ON COLUMN public.menu_items.image_thumb IS
  '480px WebP copy of image for product cards (menu-items bucket, thumbs/). NULL = cards use image.';

COMMIT;

NOTIFY pgrst, 'reload schema';
