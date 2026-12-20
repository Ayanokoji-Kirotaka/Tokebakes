-- =====================================================================
-- Toke Bakes: Phase 8b-2c, DROP public.specials
-- =====================================================================
-- DESTRUCTIVE AND IRREVERSIBLE. It deletes the specials table and its 3
-- rows. No code change can bring them back.
--
-- BEFORE RUNNING, the owner must have saved:
--   1. A fresh admin backup (admin panel: Settings → Export), kept as JSON.
--      The 2.3.0 export does NOT include specials, so it is not enough on
--      its own.
--   2. The output of this query, downloaded as CSV or JSON:
--        SELECT * FROM public.specials;
--   3. The preflight results (Query A and Query B of
--      supabase-phase8b-preflight-specials.sql).
--
-- What it does, in one transaction (any error rolls ALL of it back):
--   0. Guard: every special must already be a menu item (8b-1 migration).
--   1. Rewrites three functions so they stop reading public.specials.
--      CREATE OR REPLACE only: same names, arguments, return types,
--      SECURITY DEFINER and search_path, so grants and callers are kept.
--      a. site_last_updated(): the specials term leaves the GREATEST().
--         This function feeds the content_version sync. Its value doesn't
--         change: max(specials.updated_at) = 2026-12-07 is older than
--         max(menu_items.updated_at) = 2026-12-13 (owner-checked).
--      b. get_site_state_snapshot(): specials_last_updated_at is now
--         NULL::timestamptz. The column stays.
--      c. get_site_stats(): core.specials_items_total is now 0. The key
--         stays. get_site_stats_counts() reads it from here and is not
--         touched.
--   2. Guard: no function in the database may still read the table.
--      site_last_updated() is LANGUAGE sql, so Postgres records no
--      dependency on the table, and DROP TABLE alone would not catch it.
--   3. DROP TABLE public.specials, with NO CASCADE. Its 2 policies, 4
--      triggers, indexes and constraints go with it. Any unexpected
--      dependency makes the DROP fail, and everything rolls back.
--   4. NOTIFY PostgREST to reload its schema.
--
-- What it does NOT touch:
--   - The shared trigger functions handle_updated_at, touch_update_signal,
--     set_display_order_default and normalize_display_order_conflicts.
--     Other tables use them.
--   - normalize_change_type(): it only has 'specials' string literals.
--   - get_update_signal, bump_update_signal, site_metadata, is_admin(),
--     any RLS policy on another table, and the `specials` storage bucket
--     (migrated menu items still use its images).
--
-- How to run: in the Supabase SQL editor, paste the WHOLE file and run it
-- once. Then run the read-only checks at the bottom (commented out),
-- one at a time.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 0. Guard: the table exists and every row is already a menu item.
-- ---------------------------------------------------------------------
DO $guard0$
DECLARE
  v_missing BIGINT;
BEGIN
  IF to_regclass('public.specials') IS NULL THEN
    RAISE EXCEPTION 'public.specials does not exist (already dropped?). Nothing to do.';
  END IF;

  SELECT count(*) INTO v_missing
    FROM public.specials s
   WHERE NOT EXISTS (SELECT 1 FROM public.menu_items m WHERE m.id = s.id);

  IF v_missing <> 0 THEN
    RAISE EXCEPTION '% special(s) are not in menu_items. Run the 8b-1 migration first. Nothing was changed.', v_missing;
  END IF;
END
$guard0$;


-- ---------------------------------------------------------------------
-- 1a. site_last_updated(): specials term removed (content_version sync).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.site_last_updated()
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT GREATEST(
    COALESCE((SELECT max(updated_at) FROM public.menu_items), 'epoch'::TIMESTAMPTZ),
    COALESCE((SELECT max(updated_at) FROM public.featured_items), 'epoch'::TIMESTAMPTZ),
    COALESCE((SELECT max(updated_at) FROM public.hero_carousel), 'epoch'::TIMESTAMPTZ),
    COALESCE((SELECT max(updated_at) FROM public.website_themes), 'epoch'::TIMESTAMPTZ),
    COALESCE((SELECT max(updated_at) FROM public.product_option_groups), 'epoch'::TIMESTAMPTZ),
    COALESCE((SELECT max(updated_at) FROM public.product_option_values), 'epoch'::TIMESTAMPTZ),
    COALESCE((SELECT updated_at FROM public.site_metadata WHERE key = 'content_version'), 'epoch'::TIMESTAMPTZ)
  );
$function$;


-- ---------------------------------------------------------------------
-- 1b. get_site_state_snapshot(): specials_last_updated_at is NULL.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_site_state_snapshot()
 RETURNS TABLE(content_version bigint, last_change_type text, signal_updated_at timestamp with time zone, menu_last_updated_at timestamp with time zone, featured_last_updated_at timestamp with time zone, specials_last_updated_at timestamp with time zone, carousel_last_updated_at timestamp with time zone, themes_last_updated_at timestamp with time zone, options_last_updated_at timestamp with time zone, site_last_updated_at timestamp with time zone, active_theme_name text, active_theme_css_file text, active_theme_logo_file text, last_updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.can_access_admin_stats() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH signal AS (
    SELECT
      COALESCE(sm.version, 0) AS content_version,
      public.normalize_change_type(sm.last_change_type) AS last_change_type,
      sm.updated_at AS signal_updated_at
    FROM public.site_metadata sm
    WHERE sm.key = 'content_version'
    LIMIT 1
  ),
  theme AS (
    SELECT
      wt.theme_name,
      wt.css_file,
      wt.logo_file
    FROM public.website_themes wt
    WHERE wt.is_active = true
    ORDER BY wt.updated_at DESC NULLS LAST, wt.created_at DESC NULLS LAST
    LIMIT 1
  )
  SELECT
    COALESCE(s.content_version, 0) AS content_version,
    COALESCE(s.last_change_type, 'all') AS last_change_type,
    s.signal_updated_at,
    (SELECT max(updated_at) FROM public.menu_items) AS menu_last_updated_at,
    (SELECT max(updated_at) FROM public.featured_items) AS featured_last_updated_at,
    NULL::timestamptz AS specials_last_updated_at, -- table dropped in 8b-2c
    (SELECT max(updated_at) FROM public.hero_carousel) AS carousel_last_updated_at,
    (SELECT max(updated_at) FROM public.website_themes) AS themes_last_updated_at,
    GREATEST(
      COALESCE((SELECT max(updated_at) FROM public.product_option_groups), 'epoch'::TIMESTAMPTZ),
      COALESCE((SELECT max(updated_at) FROM public.product_option_values), 'epoch'::TIMESTAMPTZ)
    ) AS options_last_updated_at,
    public.site_last_updated() AS site_last_updated_at,
    t.theme_name AS active_theme_name,
    t.css_file AS active_theme_css_file,
    t.logo_file AS active_theme_logo_file,
    public.site_last_updated() AS last_updated_at
  FROM signal s
  FULL OUTER JOIN theme t ON true
  LIMIT 1;
END;
$function$;


-- ---------------------------------------------------------------------
-- 1c. get_site_stats(): core.specials_items_total is 0.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_site_stats(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_days INTEGER := GREATEST(1, LEAST(COALESCE(p_days, 30), 3650));
  v_from TIMESTAMPTZ := now() - make_interval(days => v_days);
  v_payload JSONB;
BEGIN
  IF NOT public.can_access_admin_stats() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH event_totals AS (
    SELECT
      COUNT(*)::BIGINT AS total_events,
      COUNT(*) FILTER (WHERE event_name = 'page_view')::BIGINT AS page_views,
      COUNT(*) FILTER (WHERE event_name = 'menu_view')::BIGINT AS menu_views,
      COUNT(*) FILTER (WHERE event_name = 'add_to_cart')::BIGINT AS add_to_cart,
      COUNT(*) FILTER (WHERE event_name = 'order_now')::BIGINT AS order_now_clicks,
      COUNT(*) FILTER (WHERE event_name = 'order_submitted')::BIGINT AS orders_submitted,
      COUNT(DISTINCT session_id) FILTER (WHERE session_id IS NOT NULL)::BIGINT AS unique_sessions,
      COALESCE(SUM(amount) FILTER (WHERE event_name = 'order_submitted'), 0)::NUMERIC AS submitted_revenue
    FROM public.site_events
    WHERE created_at >= v_from
  ),
  top_events AS (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'event_name', t.event_name,
          'count', t.event_count
        )
        ORDER BY t.event_count DESC, t.event_name
      ),
      '[]'::JSONB
    ) AS rows
    FROM (
      SELECT
        se.event_name,
        COUNT(*)::BIGINT AS event_count
      FROM public.site_events se
      WHERE se.created_at >= v_from
      GROUP BY se.event_name
      ORDER BY event_count DESC, se.event_name
      LIMIT 10
    ) t
  ),
  core_totals AS (
    SELECT
      (SELECT COUNT(*)::BIGINT FROM public.menu_items) AS menu_items_total,
      (SELECT COUNT(*)::BIGINT FROM public.menu_items WHERE is_available = true) AS menu_items_active,
      (SELECT COUNT(*)::BIGINT FROM public.featured_items) AS featured_items_total,
      (SELECT COUNT(*)::BIGINT FROM public.featured_items WHERE is_active = true) AS featured_items_active,
      0::BIGINT AS specials_items_total, -- table dropped in 8b-2c
      (SELECT COUNT(*)::BIGINT FROM public.hero_carousel) AS carousel_items_total,
      (SELECT COUNT(*)::BIGINT FROM public.product_option_groups) AS option_groups_total,
      (SELECT COUNT(*)::BIGINT FROM public.product_option_values) AS option_values_total,
      (SELECT COUNT(*)::BIGINT FROM public.contact_messages WHERE is_read = false AND is_archived = false) AS unread_messages,
      (SELECT COALESCE(version, 0)::TEXT FROM public.site_metadata WHERE key = 'content_version' LIMIT 1) AS content_version,
      public.site_last_updated() AS site_last_updated
  )
  SELECT jsonb_build_object(
    'window_days', v_days,
    'generated_at', now(),
    'core', jsonb_build_object(
      'menu_items_total', c.menu_items_total,
      'menu_items_active', c.menu_items_active,
      'featured_items_total', c.featured_items_total,
      'featured_items_active', c.featured_items_active,
      'specials_items_total', c.specials_items_total,
      'carousel_items_total', c.carousel_items_total,
      'option_groups_total', c.option_groups_total,
      'option_values_total', c.option_values_total,
      'unread_messages', c.unread_messages,
      'content_version', c.content_version,
      'site_last_updated', c.site_last_updated
    ),
    'events', jsonb_build_object(
      'total_events', e.total_events,
      'page_views', e.page_views,
      'menu_views', e.menu_views,
      'add_to_cart', e.add_to_cart,
      'order_now_clicks', e.order_now_clicks,
      'orders_submitted', e.orders_submitted,
      'unique_sessions', e.unique_sessions,
      'submitted_revenue', e.submitted_revenue
    ),
    'top_events', t.rows
  )
  INTO v_payload
  FROM event_totals e
  CROSS JOIN core_totals c
  CROSS JOIN top_events t;

  RETURN v_payload;
END;
$function$;


-- ---------------------------------------------------------------------
-- 2. Guard: no function may still read the table. It matches
--    "public.specials" anywhere, or "FROM/JOIN specials". The 'specials'
--    string literals in normalize_change_type() don't match.
-- ---------------------------------------------------------------------
DO $guard2$
DECLARE
  v_list TEXT;
BEGIN
  SELECT string_agg(n.nspname || '.' || p.proname, ', ')
    INTO v_list
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
     AND n.nspname NOT LIKE 'pg\_%'
     AND p.prosrc ~* '(\mpublic\.specials\M)|(\m(from|join)\s+specials\M)';

  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'These functions still read specials: %. Nothing was changed.', v_list;
  END IF;
END
$guard2$;


-- ---------------------------------------------------------------------
-- 3. The DROP. No CASCADE, on purpose.
-- ---------------------------------------------------------------------
DROP TABLE public.specials;


-- ---------------------------------------------------------------------
-- 4. Let PostgREST forget /rest/v1/specials.
-- ---------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

COMMIT;


-- =====================================================================
-- AFTER RUNNING: read-only checks. Run each one on its own.
-- =====================================================================
-- a) The table is gone (expect: true).
--    SELECT to_regclass('public.specials') IS NULL AS specials_dropped;
--
-- b) The sync timestamp still works and equals the pre-drop value
--    (expect: a timestamp, no error).
--    SELECT public.site_last_updated();
--
-- c) The shared trigger functions are still there (expect 4 rows).
--    SELECT proname FROM pg_proc
--     WHERE pronamespace = 'public'::regnamespace
--       AND proname IN ('handle_updated_at', 'touch_update_signal',
--                       'set_display_order_default',
--                       'normalize_display_order_conflicts');
--
-- d) The other tables' triggers still exist (expect rows for menu_items,
--    featured_items, hero_carousel and so on; none for specials).
--    SELECT tgrelid::regclass AS table_name, tgname FROM pg_trigger
--     WHERE NOT tgisinternal
--       AND tgrelid::regclass::text LIKE 'public.%'
--     ORDER BY 1, 2;
--
-- get_site_state_snapshot() and get_site_stats() check
-- can_access_admin_stats(), so test them from the admin panel (Dashboard
-- stats and the debug panel), not from the SQL editor.
-- =====================================================================
