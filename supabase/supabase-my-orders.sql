-- =====================================================================
-- Toke Bakes: "My orders" status lookup + stats fix (owner runs this)
-- =====================================================================
-- RUN ORDER: this file only, once, BEFORE deploying the "My orders"
-- version of the site. It needs supabase-orders-1-requests.sql and
-- supabase-orders-2-orders.sql (already live); it stops without
-- changing anything if they aren't there.
-- ADDITIVE and re-runnable. One transaction: if any step fails, nothing
-- is changed. It never loosens a policy, never touches is_admin(),
-- site_metadata, touch_update_signal(), bump_update_signal(),
-- get_update_signal(), log_site_event() or submit_order_request().
--
-- What it adds / changes:
--  1. public.tb_status_hits: rate limit for the lookup below, per
--     connection (md5 of the IP + time, deleted after an hour). Nobody
--     can read it through the API. Separate from tb_request_hits, so
--     checking a status can never use up the order-sending limit.
--  2. public.get_my_request_status(p_items jsonb): what the customer's
--     own phone may know about the requests and orders it saved in
--     "My orders". Each item is either
--        {"code": "R-4K7P", "client_id": "<uuid>"}
--     (the code AND the private random id this phone made when it sent
--     the request: both must match, so nobody can look up someone
--     else's request from a code alone), or
--        {"token": "<64 hex>"}
--     (a tracking link's secret, the same one get_order_tracking takes).
--     It returns ONLY a status per item:
--        new | expired | not_going_ahead | converted | closed
--     and, once converted, the order number, its tracking token and its
--     stage. A token gives only the stage, whether a review exists and
--     the delivered / cancelled times. No name, phone, address, notes
--     or prices. Not found (or deleted by the 7-day privacy clean-up)
--     = "closed". At most 20 items per call; 200 calls per connection
--     and 6000 for the whole shop per 10 minutes. SECURITY DEFINER,
--     fixed search_path, EXECUTE for anon only.
--  3. public.get_order_stats: a CANCELLED order no longer counts as a
--     request that became an order ("Request -> order" card). It is
--     worked out when the stats are read, so undoing a cancel counts it
--     again. Paid orders and money received already left cancelled
--     orders out. supabase-orders-2-orders.sql holds the same version,
--     so running that file again later keeps this fix.
--
-- If the site is deployed before this runs, "My orders" just keeps
-- showing "Waiting for confirmation" (and the browser console shows one
-- 404 per page view), so run this first.
--
-- Run it in the Supabase SQL editor (the whole file at once), then the
-- CHECK block at the end (read-only) and keep its output.
-- =====================================================================

BEGIN;

-- 0. Guards ------------------------------------------------------------
DO $guard$
BEGIN
  IF to_regclass('public.order_requests') IS NULL OR to_regclass('public.orders') IS NULL
     OR to_regprocedure('public.tb_request_ip()') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-orders-1-requests.sql and supabase-orders-2-orders.sql first.';
  END IF;
  IF position('tb-is-admin-v2' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.is_admin()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-fix-is-admin.sql first.';
  END IF;
END
$guard$;

-- 1. Hits per connection (hashed IP), kept one hour ---------------------
CREATE TABLE IF NOT EXISTS public.tb_status_hits (
  ip_hash  text        NOT NULL,
  at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tb_status_hits_idx ON public.tb_status_hits (ip_hash, at);
CREATE INDEX IF NOT EXISTS tb_status_hits_at_idx ON public.tb_status_hits (at);
COMMENT ON TABLE public.tb_status_hits IS
  'My orders status lookups: md5 of the IP + time, for the rate limit. Rows older than 1 hour are deleted. Nobody can read it through the API.';
ALTER TABLE public.tb_status_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_status_hits FROM PUBLIC, anon, authenticated;

-- 2. get_my_request_status ----------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_request_status(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  c_max_items CONSTANT integer := 20;
  c_per_ip    CONSTANT integer := 200;
  c_global    CONSTANT integer := 6000;
  v_ip        text := public.tb_request_ip();
  v_ip_hash   text;
  v_recent    integer;
  v_out       jsonb := '[]'::jsonb;
  v_item      jsonb;
  v_i         integer;
  v_code      text;
  v_client    text;
  v_token     text;
  v_has_review boolean;
  r           public.order_requests%ROWTYPE;
  o           public.orders%ROWTYPE;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN jsonb_build_object('error', 'items');
  END IF;
  IF jsonb_array_length(p_items) > c_max_items THEN
    RETURN jsonb_build_object('error', 'too_many');
  END IF;

  -- Rate limit (per 10 minutes): 200 per connection, 6000 shop-wide.
  DELETE FROM public.tb_status_hits WHERE at < now() - interval '1 hour';
  IF v_ip IS NOT NULL THEN
    v_ip_hash := md5('tb-status-ip:' || v_ip);
    SELECT count(*) INTO v_recent FROM public.tb_status_hits
    WHERE ip_hash = v_ip_hash AND at > now() - interval '10 minutes';
    IF v_recent >= c_per_ip THEN
      RETURN jsonb_build_object('error', 'rate');
    END IF;
  END IF;
  SELECT count(*) INTO v_recent FROM public.tb_status_hits
  WHERE at > now() - interval '10 minutes';
  IF v_recent >= c_global THEN
    RETURN jsonb_build_object('error', 'rate');
  END IF;
  INSERT INTO public.tb_status_hits (ip_hash) VALUES (coalesce(v_ip_hash, 'none'));

  FOR v_item, v_i IN
    SELECT e.item, (e.n - 1)::integer FROM jsonb_array_elements(p_items) WITH ORDINALITY e(item, n)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      v_out := v_out || jsonb_build_array(jsonb_build_object('i', v_i, 'status', 'closed'));
      CONTINUE;
    END IF;

    v_token := lower(btrim(coalesce(v_item->>'token', '')));
    IF v_token <> '' THEN
      -- A tracking link's token: the stage only.
      o := NULL;
      IF v_token ~ '^[0-9a-f]{64}$' THEN
        SELECT * INTO o FROM public.orders WHERE tracking_token = v_token;
      END IF;
      IF o.id IS NULL THEN
        v_out := v_out || jsonb_build_array(jsonb_build_object('i', v_i, 'status', 'closed'));
        CONTINUE;
      END IF;
      v_has_review := false;
      IF to_regclass('public.reviews') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.reviews WHERE order_id = $1)'
          INTO v_has_review USING o.id;
      END IF;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'i', v_i, 'status', 'order', 'order_number', o.order_number, 'stage', o.stage,
        'has_review', v_has_review, 'delivered_at', o.delivered_at, 'cancelled_at', o.cancelled_at));
      CONTINUE;
    END IF;

    -- A request: the code AND this phone's client id must both match.
    v_code := upper(btrim(coalesce(v_item->>'code', '')));
    v_client := lower(btrim(coalesce(v_item->>'client_id', '')));
    r := NULL;
    IF v_code ~ '^R-[A-HJKMNP-Z2-9]{4}$'
       AND v_client ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT * INTO r FROM public.order_requests q
      WHERE q.client_id = v_client::uuid
        AND (q.code = v_code OR q.code LIKE v_code || '-%')
      ORDER BY q.created_at
      LIMIT 1;
    END IF;
    IF r.id IS NULL THEN
      v_out := v_out || jsonb_build_array(jsonb_build_object('i', v_i, 'status', 'closed'));
      CONTINUE;
    END IF;

    IF r.status = 'converted' THEN
      o := NULL;
      IF r.order_id IS NOT NULL THEN
        SELECT * INTO o FROM public.orders WHERE id = r.order_id;
      END IF;
      IF o.id IS NULL OR o.tracking_token IS NULL THEN
        v_out := v_out || jsonb_build_array(jsonb_build_object('i', v_i, 'status', 'closed'));
      ELSE
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'i', v_i, 'status', 'converted', 'order_number', o.order_number,
          'tracking_token', o.tracking_token, 'stage', o.stage));
      END IF;
    ELSIF r.status = 'not_going_ahead' THEN
      v_out := v_out || jsonb_build_array(jsonb_build_object('i', v_i, 'status', 'not_going_ahead'));
    ELSIF r.created_at < now() - interval '7 days' THEN
      v_out := v_out || jsonb_build_array(jsonb_build_object('i', v_i, 'status', 'expired'));
    ELSE
      v_out := v_out || jsonb_build_array(jsonb_build_object('i', v_i, 'status', 'new'));
    END IF;
  END LOOP;

  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION public.get_my_request_status(jsonb) IS
  'My orders (anon): per item {code, client_id} (both must match) or {token}, only the status (+ order number, tracking token and stage once converted). Max 20 items; per 10 min 200/connection (hashed IP), 6000 total.';

REVOKE ALL ON FUNCTION public.get_my_request_status(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_request_status(jsonb) TO anon;

-- 3. get_order_stats: cancelled orders are not conversions ----------------
CREATE OR REPLACE FUNCTION public.get_order_stats(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  c_tz CONSTANT text := 'Africa/Lagos';
  v_days integer;
  v_first date;
  v_from timestamptz;
  v_requests integer;
  v_converted integer;
  v_cancelled integer;
  v_out jsonb;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  v_days := CASE WHEN coalesce(p_days, 30) <= 7 THEN 7
                 WHEN coalesce(p_days, 30) <= 30 THEN 30
                 ELSE 90 END;
  v_first := (now() AT TIME ZONE c_tz)::date - (v_days - 1);
  v_from := v_first::timestamp AT TIME ZONE c_tz;

  SELECT coalesce(sum(requests), 0), coalesce(sum(converted), 0)
    INTO v_requests, v_converted
    FROM public.request_daily_counts WHERE day >= v_first;

  -- Counted requests from this period whose order was then cancelled:
  -- they were added to "converted" when the order was made; take them out
  -- (an undone cancel is no longer 'cancelled', so it counts again).
  SELECT count(*) INTO v_cancelled
    FROM public.orders o
    JOIN public.order_requests r ON r.order_id = o.id
   WHERE o.stage = 'cancelled'
     AND r.counted
     AND (r.created_at AT TIME ZONE c_tz)::date >= v_first;
  v_converted := greatest(v_converted - v_cancelled, 0);

  SELECT jsonb_build_object(
    'days', v_days,
    'requests', v_requests,
    'converted', v_converted,
    'conversion', CASE WHEN v_requests > 0 THEN round(100.0 * v_converted / v_requests, 1) END,
    'paid_orders', count(*) FILTER (WHERE o.stage <> 'cancelled' AND o.paid_at >= v_from),
    'paid_revenue', coalesce(sum(o.amount_paid) FILTER (WHERE o.stage <> 'cancelled' AND o.paid_at >= v_from), 0),
    'deposits_taken', count(*) FILTER (WHERE o.stage <> 'cancelled' AND o.paid_at >= v_from AND o.payment_type = 'deposit'),
    'deposits_open', count(*) FILTER (WHERE o.stage <> 'cancelled' AND o.payment_type = 'deposit'
                                        AND o.amount_paid < o.final_price + o.delivery_fee),
    'balance_due', coalesce(sum(o.final_price + o.delivery_fee - o.amount_paid)
                     FILTER (WHERE o.stage <> 'cancelled' AND o.payment_type = 'deposit'
                               AND o.amount_paid < o.final_price + o.delivery_fee), 0)
  )
  INTO v_out
  FROM public.orders o
  WHERE o.counted;

  RETURN v_out;
END;
$fn$;

REVOKE ALL ON FUNCTION public.get_order_stats(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_order_stats(integer) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- CHECK (read-only): run after the script above, keep the output.
-- Expect: tb_status_hits rls true, anon_select false, anon_insert false;
-- get_my_request_status: security_definer true, config has search_path,
-- anon_execute true, authenticated_execute false, public_execute false;
-- get_order_stats: anon_execute false, authenticated_execute true.
-- =====================================================================
SELECT 'table' AS what, c.relname::text AS item,
       jsonb_build_object(
         'rls', c.relrowsecurity,
         'anon_select', has_table_privilege('anon', c.oid, 'SELECT'),
         'anon_insert', has_table_privilege('anon', c.oid, 'INSERT')) AS detail
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'tb_status_hits'
UNION ALL
SELECT 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       jsonb_build_object('config', p.proconfig, 'security_definer', p.prosecdef,
                          'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
                          'public_execute', EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('get_my_request_status', 'get_order_stats');
