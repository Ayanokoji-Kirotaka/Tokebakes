-- =====================================================================
-- Toke Bakes: Stats v2 (owner runs this in the SQL editor)
-- =====================================================================
-- Re-runnable. One transaction: if any step fails, nothing is changed.
-- Backward-compatible: run it BEFORE deploying the code of this round;
-- the current live site keeps working (same log_site_event arguments).
-- It never loosens a policy, never touches is_admin(), never drops or
-- renames a table, column, key or RPC, and does not touch the
-- content_version sync. The old get_site_stats* functions are left as
-- they are (the Developer section still uses them).
--
-- What it does:
--  1. public.stats_excluded_sessions: devices (stats session ids) whose
--     events are left out of the stats, e.g. the owner's own phone and
--     laptop. Admin only (RLS + is_admin()); anon has no access at all.
--  2. log_site_event: same rules as the security round (allowed events,
--     session id format, 60 events / session / 10 min, metadata object
--     with known keys only, strings cut to 200 chars, at most 2 KB).
--     Changes: five more metadata keys the site now sends
--       ref (referrer host), utm (utm_source), device (mobile/desktop),
--       order_key (fingerprint of an order, so a re-tap counts once),
--       landing (true on the first page of a visit);
--     and events from an excluded device are dropped.
--     Name, arguments, defaults, return type and grants are read from the
--     live function, as in the security round.
--  3. get_store_stats(p_days): everything the new Stats tab shows, in one
--     call. Admin only (is_admin() guard + EXECUTE only for
--     authenticated). Days are Lagos calendar days; the range is 7, 30 or
--     90 days ending today. Excluded devices are left out everywhere.
-- =====================================================================

BEGIN;

-- 1. Excluded devices --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stats_excluded_sessions (
  session_id text PRIMARY KEY CHECK (session_id ~ '^[A-Za-z0-9-]{8,64}$'),
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 60),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stats_excluded_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stats_excluded_sessions_admin_all ON public.stats_excluded_sessions;
CREATE POLICY stats_excluded_sessions_admin_all
  ON public.stats_excluded_sessions
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.stats_excluded_sessions FROM PUBLIC, anon;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.stats_excluded_sessions FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stats_excluded_sessions TO authenticated;

COMMENT ON TABLE public.stats_excluded_sessions IS
  'Stats session ids (one per browser/device) left out of get_store_stats and not logged by log_site_event. Admin only.';

-- 2. log_site_event ----------------------------------------------------
DO $do$
DECLARE
  v_oid oid;
  v_args text;
  v_result text;
  v_return text;
BEGIN
  v_oid := to_regprocedure('public.log_site_event(text,text,text,text,numeric,jsonb)');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'log_site_event(text,text,text,text,numeric,jsonb) not found. Nothing was changed.';
  END IF;
  IF (SELECT proargnames FROM pg_proc WHERE oid = v_oid)
     IS DISTINCT FROM ARRAY['p_event_name','p_page_path','p_session_id','p_source','p_amount','p_metadata']::text[] THEN
    RAISE EXCEPTION 'log_site_event argument names differ from what the site sends. Nothing was changed.';
  END IF;

  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'site_events'
        AND column_name IN ('event_name', 'page_path', 'session_id', 'user_id',
                            'source', 'amount', 'metadata', 'created_at')) <> 8 THEN
    RAISE EXCEPTION 'site_events columns differ from the expected ones. Nothing was changed.';
  END IF;

  v_args := pg_get_function_arguments(v_oid);     -- keeps any defaults
  v_result := pg_get_function_result(v_oid);
  v_return := CASE WHEN v_result = 'void' THEN 'RETURN;' ELSE 'RETURN NULL;' END;

  EXECUTE format($fn$
CREATE OR REPLACE FUNCTION public.log_site_event(%1$s)
RETURNS %2$s
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $body$
DECLARE
  v_name text := lower(btrim(coalesce(p_event_name, '')));
  v_session text := btrim(coalesce(p_session_id, ''));
  v_source text := lower(btrim(coalesce(p_source, 'web')));
  v_meta jsonb := '{}'::jsonb;
  v_recent integer;
BEGIN
  -- tb-stats-v2
  -- Only the events the site sends (scripts/script.js trackSiteEvent).
  IF v_name NOT IN ('page_view', 'product_view', 'menu_view', 'add_to_cart',
                    'order_now', 'order_submitted', 'search_no_results') THEN
    %3$s
  END IF;

  -- crypto.randomUUID(), or the fallback "<base36 time>-<random>".
  IF v_session !~ '^[A-Za-z0-9-]{8,64}$' THEN
    %3$s
  END IF;

  -- A device the owner excluded from the stats (Stats tab).
  IF EXISTS (SELECT 1 FROM public.stats_excluded_sessions x WHERE x.session_id = v_session) THEN
    %3$s
  END IF;

  -- At most 60 events per session in 10 minutes; the rest are dropped.
  SELECT count(*) INTO v_recent
  FROM public.site_events
  WHERE session_id = v_session
    AND created_at > now() - interval '10 minutes';
  IF v_recent >= 60 THEN
    %3$s
  END IF;

  -- Metadata: an object, known keys only, scalar values, strings cut.
  IF p_metadata IS NOT NULL AND jsonb_typeof(p_metadata) = 'object' THEN
    SELECT coalesce(jsonb_object_agg(
             key,
             CASE WHEN jsonb_typeof(value) = 'string'
                  THEN to_jsonb(left(value #>> '{}', 200))
                  ELSE value END), '{}'::jsonb)
    INTO v_meta
    FROM jsonb_each(p_metadata)
    WHERE key IN ('page', 'item_id', 'item_name', 'quantity', 'category',
                  'channel', 'order_type', 'item_count', 'query', 'view',
                  'specials_matches',
                  'ref', 'utm', 'device', 'order_key', 'landing')
      AND jsonb_typeof(value) IN ('string', 'number', 'boolean', 'null');
  END IF;
  IF octet_length(v_meta::text) > 2048 THEN
    v_meta := '{}'::jsonb;
  END IF;

  IF v_source NOT IN ('web', 'admin', 'pwa', 'api', 'worker') THEN
    v_source := 'web';
  END IF;

  INSERT INTO public.site_events
    (event_name, page_path, session_id, user_id, source, amount, metadata)
  VALUES (
    v_name,
    nullif(left(coalesce(p_page_path, ''), 512), ''),
    v_session,
    auth.uid(),
    v_source,
    least(greatest(coalesce(p_amount, 0), 0), 100000000),
    v_meta
  );
  %3$s
END;
$body$;
$fn$, v_args, v_result, v_return);
END
$do$;

COMMENT ON FUNCTION public.log_site_event(text, text, text, text, numeric, jsonb) IS
  'Analytics insert for the site (anon). Allowed events only; metadata filtered to known keys, <= 2 KB; <= 60 events per session per 10 min; excluded devices dropped (stats v2).';

-- 3. get_store_stats ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_stats(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  c_tz CONSTANT text := 'Africa/Lagos';
  v_days integer;
  v_today date;
  v_first date;
  v_from timestamptz;
  v_out jsonb;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  v_days := CASE WHEN coalesce(p_days, 30) <= 7 THEN 7
                 WHEN coalesce(p_days, 30) <= 30 THEN 30
                 ELSE 90 END;
  v_today := (now() AT TIME ZONE c_tz)::date;
  v_first := v_today - (v_days - 1);
  v_from := v_first::timestamp AT TIME ZONE c_tz;   -- midnight in Lagos

  WITH ev AS (
    SELECT e.id, e.event_name, e.session_id, e.amount, e.metadata, e.created_at,
           (e.created_at AT TIME ZONE c_tz)::date AS day
    FROM public.site_events e
    WHERE e.created_at >= v_from
      AND NOT EXISTS (SELECT 1 FROM public.stats_excluded_sessions x
                      WHERE x.session_id = e.session_id)
  ),
  -- One row per order sent: the same order (same device, same order_key)
  -- tapped twice counts once. Older rows have no key: one each.
  orders AS (
    SELECT DISTINCT ON (o.session_id, o.okey) o.session_id, o.okey, o.amount, o.day
    FROM (
      SELECT ev.*, coalesce(nullif(ev.metadata->>'order_key', ''), 'ev' || ev.id::text) AS okey
      FROM ev WHERE ev.event_name = 'order_submitted'
    ) o
    ORDER BY o.session_id, o.okey, o.created_at
  ),
  days AS (
    SELECT d::date AS day FROM generate_series(v_first, v_today, interval '1 day') d
  ),
  daily AS (
    SELECT d.day,
           (SELECT count(DISTINCT ev.session_id) FROM ev WHERE ev.day = d.day) AS visitors,
           (SELECT count(*) FROM ev WHERE ev.day = d.day AND ev.event_name = 'page_view') AS page_views,
           (SELECT count(*) FROM orders o WHERE o.day = d.day) AS orders
    FROM days d
  ),
  funnel AS (
    SELECT
      (SELECT count(DISTINCT session_id) FROM ev) AS visited,
      (SELECT count(DISTINCT session_id) FROM ev
        WHERE event_name IN ('product_view', 'add_to_cart', 'order_now')) AS viewed_product,
      (SELECT count(DISTINCT session_id) FROM ev
        WHERE event_name IN ('add_to_cart', 'order_now')) AS chose_product,
      (SELECT count(DISTINCT session_id) FROM orders) AS sent_order
  ),
  top_viewed AS (
    SELECT t.item_id, coalesce(m.title, t.logged_name, 'Unknown product') AS name,
           t.views, t.people
    FROM (
      SELECT ev.metadata->>'item_id' AS item_id, max(ev.metadata->>'item_name') AS logged_name,
             count(*) AS views, count(DISTINCT ev.session_id) AS people
      FROM ev
      WHERE ev.event_name = 'product_view' AND coalesce(ev.metadata->>'item_id', '') <> ''
      GROUP BY 1
    ) t
    LEFT JOIN public.menu_items m ON m.id::text = t.item_id
    ORDER BY t.people DESC, t.views DESC, name
    LIMIT 10
  ),
  top_added AS (
    SELECT t.item_id, coalesce(m.title, t.logged_name, 'Unknown product') AS name,
           t.adds, t.quantity, t.people
    FROM (
      SELECT ev.metadata->>'item_id' AS item_id, max(ev.metadata->>'item_name') AS logged_name,
             count(*) AS adds,
             sum(CASE WHEN jsonb_typeof(ev.metadata->'quantity') = 'number'
                      THEN greatest((ev.metadata->>'quantity')::numeric, 0) ELSE 1 END) AS quantity,
             count(DISTINCT ev.session_id) AS people
      FROM ev
      WHERE ev.event_name = 'add_to_cart' AND coalesce(ev.metadata->>'item_id', '') <> ''
      GROUP BY 1
    ) t
    LEFT JOIN public.menu_items m ON m.id::text = t.item_id
    ORDER BY t.people DESC, t.adds DESC, name
    LIMIT 10
  ),
  searches AS (
    SELECT s.term, count(*) AS times, count(DISTINCT s.session_id) AS people,
           max(s.created_at) AS last_seen
    FROM (
      SELECT lower(btrim(regexp_replace(ev.metadata->>'query', '\s+', ' ', 'g'))) AS term,
             ev.session_id, ev.created_at
      FROM ev WHERE ev.event_name = 'search_no_results'
    ) s
    WHERE coalesce(s.term, '') <> ''
    GROUP BY s.term
    ORDER BY times DESC, last_seen DESC
    LIMIT 20
  ),
  -- Where each device came from: its first landing page in the range.
  landings AS (
    SELECT DISTINCT ON (ev.session_id) ev.session_id,
           lower(coalesce(ev.metadata->>'ref', '')) AS ref,
           lower(coalesce(ev.metadata->>'utm', '')) AS utm
    FROM ev
    WHERE ev.event_name = 'page_view' AND ev.metadata ? 'landing'
    ORDER BY ev.session_id, ev.created_at
  ),
  sessions AS (
    SELECT DISTINCT ev.session_id FROM ev WHERE ev.session_id IS NOT NULL
  ),
  sources AS (
    SELECT src, count(*) AS visitors FROM (
      SELECT CASE
        WHEN l.session_id IS NULL THEN 'not_recorded'
        WHEN l.utm ~ '(instagram|^ig$)' OR l.ref ~ '(^|\.)instagram\.com$' THEN 'instagram'
        WHEN l.utm ~ '(whatsapp|^wa$)' OR l.ref ~ '((^|\.)whatsapp\.(com|net)$|^wa\.me$)' THEN 'whatsapp'
        WHEN l.utm ~ 'google' OR l.ref ~ '(^|\.)google\.[a-z.]+$' THEN 'google'
        WHEN l.ref = '' AND l.utm = '' THEN 'direct'
        ELSE 'other'
      END AS src
      FROM sessions s LEFT JOIN landings l ON l.session_id = s.session_id
    ) c
    GROUP BY src
  ),
  devices AS (
    SELECT dev, count(*) AS visitors FROM (
      SELECT s.session_id,
             coalesce((SELECT CASE WHEN ev.metadata->>'device' IN ('mobile', 'desktop')
                                   THEN ev.metadata->>'device' END
                       FROM ev
                       WHERE ev.session_id = s.session_id AND ev.metadata ? 'device'
                       ORDER BY ev.created_at DESC LIMIT 1), 'not_recorded') AS dev
      FROM sessions s
    ) d
    GROUP BY dev
  ),
  totals AS (
    SELECT
      (SELECT count(DISTINCT session_id) FROM ev) AS visitors,
      (SELECT count(*) FROM ev WHERE event_name = 'page_view') AS page_views,
      (SELECT count(*) FROM orders) AS orders_sent,
      (SELECT coalesce(sum(amount), 0) FROM orders) AS order_value,
      (SELECT count(*) FROM ev WHERE event_name = 'search_no_results') AS no_result_searches,
      (SELECT count(*) FROM public.stats_excluded_sessions) AS excluded_devices
  )
  SELECT jsonb_build_object(
    'range', jsonb_build_object('days', v_days, 'from', v_first, 'to', v_today, 'timezone', c_tz),
    'generated_at', now(),
    'totals', (SELECT jsonb_build_object(
        'visitors', t.visitors,
        'page_views', t.page_views,
        'orders_sent', t.orders_sent,
        'order_value', round(t.order_value, 2),
        'avg_order_value', CASE WHEN t.orders_sent > 0 THEN round(t.order_value / t.orders_sent, 2) ELSE 0 END,
        'no_result_searches', t.no_result_searches,
        'excluded_devices', t.excluded_devices) FROM totals t),
    'daily', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'day', d.day, 'visitors', d.visitors, 'page_views', d.page_views, 'orders', d.orders)
        ORDER BY d.day), '[]'::jsonb) FROM daily d),
    'funnel', (SELECT jsonb_build_object(
        'visited', f.visited, 'viewed_product', f.viewed_product,
        'chose_product', f.chose_product, 'sent_order', f.sent_order) FROM funnel f),
    'top_viewed', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'item_id', x.item_id, 'name', x.name, 'views', x.views, 'people', x.people)), '[]'::jsonb)
        FROM top_viewed x),
    'top_added', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'item_id', x.item_id, 'name', x.name, 'adds', x.adds, 'quantity', x.quantity, 'people', x.people)), '[]'::jsonb)
        FROM top_added x),
    'no_result_searches', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'term', x.term, 'times', x.times, 'people', x.people, 'last_seen', x.last_seen)), '[]'::jsonb)
        FROM searches x),
    'sources', (SELECT coalesce(jsonb_object_agg(x.src, x.visitors), '{}'::jsonb) FROM sources x),
    'devices', (SELECT coalesce(jsonb_object_agg(x.dev, x.visitors), '{}'::jsonb) FROM devices x)
  )
  INTO v_out;

  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION public.get_store_stats(integer) IS
  'Stats tab (stats v2): visitors, funnel, top products, orders sent, searches, sources, devices. Admin only.';

REVOKE EXECUTE ON FUNCTION public.get_store_stats(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_store_stats(integer) TO authenticated, service_role;

COMMIT;

-- =====================================================================
-- CHECK (read-only): run after the script above, keep the output.
-- Expect: log_site_event has_v2 = true; get_store_stats anon_execute =
-- false; the table has RLS on, one admin policy, no anon privileges;
-- the last row is your 30-day stats (the SQL editor counts as admin).
-- =====================================================================
SELECT 'function' AS what,
       p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS item,
       jsonb_build_object('has_v2', position('tb-stats-v2' IN p.prosrc) > 0,
                          'config', p.proconfig,
                          'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE')) AS detail
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('log_site_event', 'get_store_stats')
UNION ALL
SELECT 'table', 'stats_excluded_sessions',
       jsonb_build_object('rls', c.relrowsecurity,
                          'anon_select', has_table_privilege('anon', c.oid, 'SELECT'),
                          'anon_insert', has_table_privilege('anon', c.oid, 'INSERT'),
                          'rows', (SELECT count(*) FROM public.stats_excluded_sessions))
FROM pg_class c WHERE c.oid = 'public.stats_excluded_sessions'::regclass
UNION ALL
SELECT 'policy', policyname::text, jsonb_build_object('roles', roles, 'cmd', cmd, 'using', qual)
FROM pg_policies WHERE schemaname = 'public' AND tablename = 'stats_excluded_sessions'
UNION ALL
SELECT 'stats_30_days', 'totals', public.get_store_stats(30) -> 'totals'
ORDER BY 1, 2;
