-- =====================================================================
-- Toke Bakes: automatic "Most loved" ranking (get_popular_items)
-- =====================================================================
-- ADDITIVE ONLY. Creates one read-only function. It drops nothing,
-- renames nothing, adds no table or column, and does not touch any RLS
-- policy, is_admin(), site_metadata or the content_version sync.
-- Safe to run more than once (CREATE OR REPLACE).
--
-- Run it in the Supabase SQL editor BEFORE deploying the home page round.
-- (The storefront tolerates either order: until the function exists the
-- "Most loved" row is filled with on-sale products, then by display order.)
--
--   public.get_popular_items()
--     Ranks products by the site events log_site_event already records:
--     over the last 30 days, each order_now event scores 3 and each
--     add_to_cart event scores 1, per metadata->>'item_id'. Returns the
--     top 8 as (item_id uuid, score integer), only for products that still
--     exist and are available. Nothing else leaves the function: no session
--     ids, amounts, names, timestamps or other event data.
--
--   SECURITY DEFINER so anon can read the ranking without any read access
--   to site_events itself (site_events stays as locked down as it is now).
--   search_path is fixed to public, pg_temp; every name is schema-qualified.
--   STABLE: no writes.
--
-- metadata->>'item_id' is compared as text against menu_items.id::text,
-- so junk or missing ids in old events are skipped instead of failing a
-- uuid cast.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.get_popular_items()
RETURNS TABLE (item_id uuid, score integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH scored AS (
    SELECT
      se.metadata->>'item_id' AS raw_id,
      SUM(CASE se.event_name WHEN 'order_now' THEN 3 ELSE 1 END)::integer AS score
    FROM public.site_events se
    WHERE se.event_name IN ('order_now', 'add_to_cart')
      AND se.created_at >= now() - interval '30 days'
      AND se.metadata->>'item_id' IS NOT NULL
    GROUP BY se.metadata->>'item_id'
  )
  SELECT m.id AS item_id, s.score
  FROM scored s
  JOIN public.menu_items m ON m.id::text = s.raw_id
  WHERE m.is_available = true
  ORDER BY s.score DESC, m.display_order ASC NULLS LAST, m.id
  LIMIT 8;
$function$;

COMMENT ON FUNCTION public.get_popular_items() IS
  'Most loved: top 8 available products by order_now x3 + add_to_cart x1 over 30 days. Ids and scores only.';

-- Only the ranking is public. (CREATE FUNCTION grants EXECUTE to PUBLIC by
-- default; this makes the grant explicit and limits it to the API roles.)
REVOKE ALL ON FUNCTION public.get_popular_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_popular_items() TO anon, authenticated;

-- Ask PostgREST to pick up the new function straight away.
NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Read-only checks (run after the block above)
-- ---------------------------------------------------------------------
-- 1. The ranking (what the storefront sees):
--    SELECT * FROM public.get_popular_items();
--
-- 2. With product names, for your own eyes only (not exposed):
--    SELECT p.score, m.title
--    FROM public.get_popular_items() p
--    JOIN public.menu_items m ON m.id = p.item_id
--    ORDER BY p.score DESC;
--
-- 3. The function is SECURITY DEFINER with a fixed search_path:
--    SELECT proname, prosecdef, proconfig
--    FROM pg_proc WHERE proname = 'get_popular_items';
