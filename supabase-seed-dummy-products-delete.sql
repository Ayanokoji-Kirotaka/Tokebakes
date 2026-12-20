-- =====================================================================
-- Toke Bakes: DELETE the 12 seed products (run before launch)
-- =====================================================================
-- Removes exactly the rows added by supabase/applied/supabase-seed-dummy-products.sql and
-- nothing else. The DELETE names the 12 seed ids one by one AND requires
-- the 5eed5eed- prefix, so it can't match any other product.
--
-- The foreign keys act on other tables too (PROJECT_FULL_DOCUMENTATION.txt,
-- 6.7 "Data lifecycle"): deleting a product CASCADES to its option groups
-- and their values, and SETS NULL on the menu_item_id of any featured row
-- linked to it. That featured row stays, unlinked: since Phase 7 it shows
-- no price and no "Add to cart", only "Ask about this". The DELETE doesn't
-- fail because of them.
-- So if the owner has since given a seed product options, they go with it.
-- If she featured one, that featured row is left unlinked. Run the preflight
-- below first. If it returns rows, decide in the admin whether to delete
-- or re-link those featured items before or after running this.
--
-- Safe to run more than once: a second run deletes 0 rows.
-- Run in the Supabase SQL editor.
-- =====================================================================

-- Preflight (read-only, recommended): rows in other tables that point at a
-- seed product. Option groups listed here are deleted with it; featured rows
-- listed here are left unlinked. No rows = nothing else is affected.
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
