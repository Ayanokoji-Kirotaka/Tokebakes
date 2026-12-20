-- =====================================================================
-- Toke Bakes: DELETE the 12 seed products (run before launch)
-- =====================================================================
-- Removes exactly the rows added by supabase-seed-dummy-products.sql and
-- nothing else. The DELETE names the 12 seed ids one by one AND requires
-- the 5eed5eed- prefix, so it can't match any other product. No other
-- table is touched.
--
-- If the owner has since featured a seed product or given one options in
-- the admin, those rows still point at it and the DELETE fails with a
-- foreign-key error. Inside the transaction that means nothing is deleted.
-- The preflight below lists any such rows; remove them in the admin first
-- (Featured / product options), then run this again.
--
-- Safe to run more than once: a second run deletes 0 rows.
-- Run in the Supabase SQL editor.
-- =====================================================================

-- Preflight (read-only, optional): rows in other tables that still point
-- at a seed product. Both should return no rows.
-- SELECT id, title, menu_item_id FROM public.featured_items
--  WHERE menu_item_id::text LIKE '5eed5eed-%';
-- SELECT id, product_id FROM public.product_option_groups
--  WHERE product_id::text LIKE '5eed5eed-%';

BEGIN;

DELETE FROM public.menu_items
 WHERE id IN (
         '5eed5eed-0000-4000-8000-000000000001',
         '5eed5eed-0000-4000-8000-000000000002',
         '5eed5eed-0000-4000-8000-000000000003',
         '5eed5eed-0000-4000-8000-000000000004',
         '5eed5eed-0000-4000-8000-000000000005',
         '5eed5eed-0000-4000-8000-000000000006',
         '5eed5eed-0000-4000-8000-000000000007',
         '5eed5eed-0000-4000-8000-000000000008',
         '5eed5eed-0000-4000-8000-000000000009',
         '5eed5eed-0000-4000-8000-000000000010',
         '5eed5eed-0000-4000-8000-000000000011',
         '5eed5eed-0000-4000-8000-000000000012'
       )
   AND id::text LIKE '5eed5eed-%';

COMMIT;

-- Check (read-only): should return 0.
-- SELECT count(*) FROM public.menu_items WHERE id::text LIKE '5eed5eed-%';
