-- =====================================================================
-- Toke Bakes: order REQUESTS from the order form (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable. One transaction: if any step fails, nothing
-- is changed. It never loosens a policy, never touches is_admin(),
-- site_metadata, touch_update_signal(), bump_update_signal(),
-- get_update_signal(), log_site_event() or any existing table.
--
-- When: any time, before or after the deploy. Before it runs, the order
-- form still opens WhatsApp exactly as today; the background save just
-- fails quietly (the owner can make the order by hand with the code).
-- Run supabase-fix-is-admin.sql before this (it stops if you haven't).
--
-- What it adds:
--  1. public.order_requests: what the customer typed in the order form
--     when they tapped "Send my order on WhatsApp", with the short code
--     that was put in their message (R-4K7P). Admin only (is_admin()):
--     anon (logged-out visitors) can't read, insert, change or delete.
--  2. public.request_daily_counts: an ANONYMOUS count of requests per
--     Lagos day (no names, no numbers), kept for the stats after the
--     requests themselves are deleted. Devices excluded from the stats
--     (stats_excluded_sessions, ?stats=off, admin devices) don't count.
--  3. public.submit_order_request(...): the ONLY way a visitor can add a
--     request. SECURITY DEFINER, same safe pattern as log_site_event:
--     validated + trimmed fields with length caps, links stripped from
--     free text, a honeypot, at most 5 requests per device, 15 per
--     connection (hashed IP, tb_request_hits) and 400 in total per
--     10 minutes, fixed search_path, EXECUTE for anon only.
--     A code collision is stored as R-4K7P-2, -3 ...; the same request
--     sent twice (a retry) is stored once.
--  4. public.purge_old_requests(): PRIVACY. Deletes requests that did
--     not become an order 7 days after they were made. A request that
--     became an order has its personal details removed at that moment
--     (the order keeps them, see supabase-orders-2-orders.sql). The admin
--     panel runs it on load; supabase-orders-cron.sql schedules it daily.
--     Callable by the admin, service_role and cron only.
--
-- Run it in the Supabase SQL editor (the whole file at once), then the
-- CHECK block at the end (read-only) and keep its output.
-- =====================================================================

BEGIN;

-- 0. Guards ------------------------------------------------------------
DO $guard$
DECLARE
  v_src text;
BEGIN
  SELECT p.prosrc INTO v_src
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'is_admin' AND p.pronargs = 0;
  IF v_src IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: public.is_admin() not found.';
  END IF;
  IF position('tb-is-admin-v2' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-fix-is-admin.sql first (is_admin() is not the fixed version).';
  END IF;
  IF to_regclass('public.stats_excluded_sessions') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: public.stats_excluded_sessions not found (Stats tab table).';
  END IF;
END
$guard$;

-- 1. order_requests ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_requests (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text        NOT NULL,
  client_id       uuid,
  items           jsonb       NOT NULL DEFAULT '[]'::jsonb,
  total_shown     numeric(12,2) NOT NULL DEFAULT 0,
  customer_name   text,
  phone           text,
  method          text,
  address         text,
  area            text,
  date_needed     date,
  preferred_time  text,
  cake_message    text,
  notes           text,
  status          text        NOT NULL DEFAULT 'new',
  order_id        uuid,
  session_id      text,
  counted         boolean     NOT NULL DEFAULT true,
  closed_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_requests_code_key UNIQUE (code),
  CONSTRAINT order_requests_code_format CHECK (code ~ '^R-[A-HJKMNP-Z2-9]{4}(-[0-9]{1,2})?$'),
  CONSTRAINT order_requests_status_check CHECK (status IN ('new', 'not_going_ahead', 'converted')),
  CONSTRAINT order_requests_method_check CHECK (method IS NULL OR method IN ('pickup', 'delivery')),
  CONSTRAINT order_requests_lengths CHECK (
    char_length(coalesce(customer_name, '')) <= 60
    AND char_length(coalesce(phone, '')) <= 24
    AND char_length(coalesce(address, '')) <= 160
    AND char_length(coalesce(area, '')) <= 80
    AND char_length(coalesce(preferred_time, '')) <= 20
    AND char_length(coalesce(cake_message, '')) <= 80
    AND char_length(coalesce(notes, '')) <= 300
    AND octet_length(items::text) <= 32768
  ),
  CONSTRAINT order_requests_total_range CHECK (total_shown >= 0 AND total_shown <= 100000000)
);

CREATE INDEX IF NOT EXISTS order_requests_created_at_idx ON public.order_requests (created_at);
CREATE INDEX IF NOT EXISTS order_requests_session_idx ON public.order_requests (session_id, created_at);
CREATE INDEX IF NOT EXISTS order_requests_status_idx ON public.order_requests (status, created_at);

COMMENT ON TABLE public.order_requests IS
  'Order form requests (R-XXXX codes). Admin only. Not converted: deleted 7 days after creation (purge_old_requests). Converted: personal fields removed at conversion.';

ALTER TABLE public.order_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.order_requests TO authenticated;

DROP POLICY IF EXISTS order_requests_admin_all ON public.order_requests;
CREATE POLICY order_requests_admin_all ON public.order_requests
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. request_daily_counts (anonymous) ------------------------------------
CREATE TABLE IF NOT EXISTS public.request_daily_counts (
  day        date    PRIMARY KEY,
  requests   integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  converted  integer NOT NULL DEFAULT 0 CHECK (converted >= 0)
);

COMMENT ON TABLE public.request_daily_counts IS
  'Anonymous requests per Lagos day (and how many became orders), for the Stats tab. No personal data. Excluded devices are not counted.';

ALTER TABLE public.request_daily_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_daily_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.request_daily_counts TO authenticated;

DROP POLICY IF EXISTS request_daily_counts_admin_read ON public.request_daily_counts;
CREATE POLICY request_daily_counts_admin_read ON public.request_daily_counts
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 3. Text cleaner shared by the customer-facing RPCs ---------------------
-- Control characters out (newlines kept unless one_line), links out
-- (http(s)://... and www....), spaces trimmed, cut to max characters
-- (characters, not bytes: an emoji is never split).
CREATE OR REPLACE FUNCTION public.tb_clean_text(p_value text, p_max integer, p_one_line boolean DEFAULT true)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $fn$
  SELECT nullif(
    left(
      btrim(
        CASE WHEN p_one_line
             THEN regexp_replace(
                    regexp_replace(
                      regexp_replace(coalesce(p_value, ''), '[\x01-\x08\x0B-\x1F\x7F]', ' ', 'g'),
                      '(https?://|www\.)[^[:space:]]*', '', 'gi'),
                    '[[:space:]]+', ' ', 'g')
             ELSE regexp_replace(
                    regexp_replace(
                      regexp_replace(
                        regexp_replace(coalesce(p_value, ''), E'\r\n?', E'\n', 'g'),
                        '[\x01-\x08\x0B-\x1F\x7F]', '', 'g'),
                      '(https?://|www\.)[^[:space:]]*', '', 'gi'),
                    E'\n{3,}', E'\n\n', 'g')
        END
      ),
      greatest(coalesce(p_max, 0), 0)
    ),
    ''
  );
$fn$;

REVOKE ALL ON FUNCTION public.tb_clean_text(text, integer, boolean) FROM PUBLIC, anon, authenticated;

-- 3b. Hits per connection (hashed IP), kept one hour ---------------------
CREATE TABLE IF NOT EXISTS public.tb_request_hits (
  ip_hash  text        NOT NULL,
  at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tb_request_hits_idx ON public.tb_request_hits (ip_hash, at);
CREATE INDEX IF NOT EXISTS tb_request_hits_at_idx ON public.tb_request_hits (at);
COMMENT ON TABLE public.tb_request_hits IS
  'Order-request rate limit per connection: md5 of the IP + time. Rows older than 1 hour are deleted. Nobody can read it through the API.';
ALTER TABLE public.tb_request_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_request_hits FROM PUBLIC, anon, authenticated;

-- The caller's IP from the API gateway's headers, NULL outside a request.
-- cf-connecting-ip is set by Cloudflare (can't be faked by the browser);
-- then x-real-ip; then the first x-forwarded-for entry.
CREATE OR REPLACE FUNCTION public.tb_request_ip()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_headers json;
  v_ip text;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;
  IF v_headers IS NULL THEN
    RETURN NULL;
  END IF;
  v_ip := coalesce(
    nullif(btrim(v_headers->>'cf-connecting-ip'), ''),
    nullif(btrim(v_headers->>'x-real-ip'), ''),
    nullif(btrim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), '')
  );
  RETURN left(v_ip, 64);
END;
$fn$;
REVOKE ALL ON FUNCTION public.tb_request_ip() FROM PUBLIC, anon, authenticated;

-- A general area ("Yaba", "Lekki Phase", "Victoria Island") or NULL.
CREATE OR REPLACE FUNCTION public.tb_general_area(p_area text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $fn$
  SELECT CASE
    WHEN v IS NULL THEN NULL
    WHEN char_length(v) > 30 THEN NULL
    WHEN v ~ '[0-9,/#;:()@]' THEN NULL
    WHEN array_length(regexp_split_to_array(v, '\s+'), 1) > 3 THEN NULL
    WHEN lower(v) ~ '(^|\s)(behind|opposite|opp|near|beside|close|after|before|by|off|along|inside|next|junction|jct|street|st|road|rd|avenue|ave|crescent|cres|lane|ln|way|drive|dr|estate|house|flat|block|gate|plaza|mall|church|mosque|school|bus|stop|filling|station|hotel|bank|market|apartment|apt|suite|floor)(\.|\s|$)' THEN NULL
    ELSE v
  END
  FROM (SELECT nullif(btrim(regexp_replace(coalesce(p_area, ''), '\s+', ' ', 'g')), '') AS v) s;
$fn$;
REVOKE ALL ON FUNCTION public.tb_general_area(text) FROM PUBLIC, anon, authenticated;

-- 4. submit_order_request ------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_order_request(
  p_code       text,
  p_client_id  text,
  p_session_id text,
  p_items      jsonb,
  p_total      numeric,
  p_name       text,
  p_phone      text,
  p_method     text,
  p_address    text    DEFAULT NULL,
  p_area       text    DEFAULT NULL,
  p_date       text    DEFAULT NULL,
  p_time       text    DEFAULT NULL,
  p_cake       text    DEFAULT NULL,
  p_notes      text    DEFAULT NULL,
  p_counted    boolean DEFAULT true,
  p_website    text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  c_tz CONSTANT text := 'Africa/Lagos';
  c_per_device CONSTANT integer := 5;
  c_per_ip     CONSTANT integer := 15;
  c_global     CONSTANT integer := 400;
  v_code    text := upper(btrim(coalesce(p_code, '')));
  v_session text := btrim(coalesce(p_session_id, ''));
  v_client  uuid;
  v_today   date := (now() AT TIME ZONE c_tz)::date;
  v_name    text := public.tb_clean_text(p_name, 60);
  v_phone   text := public.tb_clean_text(p_phone, 24);
  v_method  text := lower(btrim(coalesce(p_method, '')));
  v_address text := public.tb_clean_text(p_address, 160);
  v_area    text := public.tb_clean_text(p_area, 80);
  v_time    text := btrim(coalesce(p_time, ''));
  v_cake    text := public.tb_clean_text(p_cake, 80);
  v_notes   text := public.tb_clean_text(p_notes, 300, false);
  v_ip      text := public.tb_request_ip();
  v_ip_hash text;
  v_date    date;
  v_total   numeric(12,2);
  v_items   jsonb;
  v_count   integer;
  v_recent  integer;
  v_existing text;
  v_try     text;
  v_id      uuid;
  v_counted boolean;
BEGIN
  -- Honeypot: a hidden field people never fill. Bots get "ok", nothing stored.
  IF nullif(btrim(coalesce(p_website, '')), '') IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'code', v_code);
  END IF;

  IF v_code !~ '^R-[A-HJKMNP-Z2-9]{4}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'code');
  END IF;
  IF coalesce(p_client_id, '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'client');
  END IF;
  v_client := p_client_id::uuid;
  -- The stats session id: crypto.randomUUID() or "<base36 time>-<random>".
  IF v_session !~ '^[A-Za-z0-9-]{8,64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'session');
  END IF;

  -- The same request sent again (the site's retry, or its resend as the
  -- page is left while the first send is still on its way): stored once.
  -- The lock makes two copies arriving together wait for each other.
  PERFORM pg_advisory_xact_lock(hashtext('tb-request:' || v_client::text));
  SELECT r.code INTO v_existing
  FROM public.order_requests r
  WHERE r.client_id = v_client
    AND (r.code = v_code OR r.code LIKE v_code || '-%')
  LIMIT 1;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'code', v_existing);
  END IF;

  -- Rate limits per 10 minutes: 5 per device id, 15 per connection (IP),
  -- 400 for the whole shop. A device id is free to invent, an IP is not,
  -- so one person can't reach the shop-wide cap from one connection.
  SELECT count(*) INTO v_recent FROM public.order_requests
  WHERE session_id = v_session AND created_at > now() - interval '10 minutes';
  IF v_recent >= c_per_device THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rate');
  END IF;
  IF v_ip IS NOT NULL THEN
    v_ip_hash := md5('tb-request-ip:' || v_ip);
    DELETE FROM public.tb_request_hits WHERE at < now() - interval '1 hour';
    SELECT count(*) INTO v_recent FROM public.tb_request_hits
    WHERE ip_hash = v_ip_hash AND at > now() - interval '10 minutes';
    IF v_recent >= c_per_ip THEN
      RETURN jsonb_build_object('ok', false, 'error', 'rate');
    END IF;
  END IF;
  SELECT count(*) INTO v_recent FROM public.order_requests
  WHERE created_at > now() - interval '10 minutes';
  IF v_recent >= c_global THEN
    RETURN jsonb_build_object('ok', false, 'error', 'busy');
  END IF;

  -- Contact + method (the order form checks the same before sending).
  IF v_name IS NULL OR char_length(v_name) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'name');
  END IF;
  IF v_phone IS NULL OR v_phone !~ '^\+?[0-9][0-9 ]{6,22}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'phone');
  END IF;
  IF v_method NOT IN ('pickup', 'delivery') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'method');
  END IF;
  IF v_method = 'delivery' AND (v_address IS NULL OR char_length(v_address) < 5) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'address');
  END IF;
  IF v_method = 'pickup' THEN
    v_address := NULL;
    v_area := NULL;
  END IF;
  IF coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'date');
  END IF;
  BEGIN
    v_date := p_date::date;
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('ok', false, 'error', 'date');
  END;
  IF v_date < v_today - 1 OR v_date > v_today + 400 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'date');
  END IF;
  IF v_time NOT IN ('Morning', 'Afternoon', 'Evening') THEN
    v_time := NULL;
  END IF;

  -- Items: 1-30, each {name, qty 1-99, price 0-10M, options[] <= 10 lines,
  -- message <= 160}; nothing else is kept.
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'items');
  END IF;
  v_count := jsonb_array_length(p_items);
  IF v_count < 1 OR v_count > 30 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'items');
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e(item)
    WHERE jsonb_typeof(e.item) <> 'object'
       OR public.tb_clean_text(e.item->>'name', 80) IS NULL
       OR jsonb_typeof(e.item->'qty') <> 'number'
       OR (e.item->>'qty')::numeric NOT BETWEEN 1 AND 99
       OR jsonb_typeof(e.item->'price') <> 'number'
       OR (e.item->>'price')::numeric NOT BETWEEN 0 AND 10000000
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'items');
  END IF;
  SELECT jsonb_agg(
           jsonb_strip_nulls(jsonb_build_object(
             'name', public.tb_clean_text(e.item->>'name', 80),
             'qty', floor((e.item->>'qty')::numeric)::integer,
             'price', round((e.item->>'price')::numeric, 2),
             'options', (
               SELECT jsonb_agg(public.tb_clean_text(o.line, 120) ORDER BY o.n)
               FROM jsonb_array_elements_text(
                      CASE WHEN jsonb_typeof(e.item->'options') = 'array'
                           THEN e.item->'options' ELSE '[]'::jsonb END
                    ) WITH ORDINALITY o(line, n)
               WHERE o.n <= 10 AND public.tb_clean_text(o.line, 120) IS NOT NULL
             ),
             'message', public.tb_clean_text(e.item->>'message', 160)
           ))
           ORDER BY e.n)
  INTO v_items
  FROM jsonb_array_elements(p_items) WITH ORDINALITY e(item, n);

  IF p_total IS NULL OR p_total < 0 OR p_total > 100000000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'total');
  END IF;
  v_total := round(p_total, 2);

  v_counted := coalesce(p_counted, true)
    AND NOT EXISTS (SELECT 1 FROM public.stats_excluded_sessions x WHERE x.session_id = v_session);

  -- Store. A code already used by another request: R-4K7P-2, -3, ...
  FOR i IN 1..20 LOOP
    v_try := CASE WHEN i = 1 THEN v_code ELSE v_code || '-' || i::text END;
    INSERT INTO public.order_requests (
      code, client_id, items, total_shown, customer_name, phone, method,
      address, area, date_needed, preferred_time, cake_message, notes,
      session_id, counted
    ) VALUES (
      v_try, v_client, v_items, v_total, v_name, v_phone, v_method,
      v_address, v_area, v_date, v_time, v_cake, v_notes,
      v_session, v_counted
    )
    ON CONFLICT (code) DO NOTHING
    RETURNING id INTO v_id;
    EXIT WHEN v_id IS NOT NULL;
  END LOOP;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'code_taken');
  END IF;

  IF v_ip_hash IS NOT NULL THEN
    INSERT INTO public.tb_request_hits (ip_hash) VALUES (v_ip_hash);
  END IF;

  IF v_counted THEN
    INSERT INTO public.request_daily_counts AS c (day, requests)
    VALUES (v_today, 1)
    ON CONFLICT (day) DO UPDATE SET requests = c.requests + 1;
  END IF;

  RETURN jsonb_build_object('ok', true, 'code', v_try);
END;
$fn$;

COMMENT ON FUNCTION public.submit_order_request(text, text, text, jsonb, numeric, text, text, text, text, text, text, text, text, text, boolean, text) IS
  'Order form request (anon). Validated, capped, links stripped, honeypot; per 10 min: 5/device, 15/connection (hashed IP), 400 total. Returns {ok, code}.';

REVOKE ALL ON FUNCTION public.submit_order_request(text, text, text, jsonb, numeric, text, text, text, text, text, text, text, text, text, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_order_request(text, text, text, jsonb, numeric, text, text, text, text, text, text, text, text, text, boolean, text)
  TO anon;

-- 5. purge_old_requests (privacy) ----------------------------------------
CREATE OR REPLACE FUNCTION public.purge_old_requests()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_deleted integer := 0;
  v_cleared integer := 0;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.order_requests
  WHERE status IN ('new', 'not_going_ahead')
    AND created_at < now() - interval '7 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  -- Safety net: a converted request never keeps personal details or the
  -- cake messages typed into its items (the order holds them).
  UPDATE public.order_requests
     SET customer_name = NULL, phone = NULL, address = NULL, area = NULL,
         cake_message = NULL, notes = NULL,
         items = coalesce((
           SELECT jsonb_agg(CASE WHEN jsonb_typeof(e.item) = 'object' THEN e.item - 'message' ELSE e.item END ORDER BY e.n)
           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(items) = 'array' THEN items ELSE '[]'::jsonb END)
                WITH ORDINALITY e(item, n)
         ), '[]'::jsonb)
   WHERE status = 'converted'
     AND (customer_name IS NOT NULL OR phone IS NOT NULL OR address IS NOT NULL
          OR area IS NOT NULL OR cake_message IS NOT NULL OR notes IS NOT NULL
          OR jsonb_path_exists(items, '$[*].message'));
  GET DIAGNOSTICS v_cleared = ROW_COUNT;

  DELETE FROM public.tb_request_hits WHERE at < now() - interval '1 hour';

  RETURN jsonb_build_object('deleted', v_deleted, 'cleared', v_cleared);
END;
$fn$;

COMMENT ON FUNCTION public.purge_old_requests() IS
  'Privacy: deletes requests not converted 7 days after creation; converted requests keep no personal details or item messages. Admin, service_role and cron only.';

REVOKE ALL ON FUNCTION public.purge_old_requests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_requests() TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- CHECK (read-only): run after the script above, keep the output.
-- Expect: RLS on for both tables; anon has NO table privileges;
-- submit_order_request: anon_execute true, authenticated false;
-- purge_old_requests: anon false, authenticated true; both have
-- search_path set.
-- =====================================================================
SELECT 'table' AS what, c.relname::text AS item,
       jsonb_build_object(
         'rls', c.relrowsecurity,
         'anon_select', has_table_privilege('anon', c.oid, 'SELECT'),
         'anon_insert', has_table_privilege('anon', c.oid, 'INSERT'),
         'anon_update', has_table_privilege('anon', c.oid, 'UPDATE'),
         'anon_delete', has_table_privilege('anon', c.oid, 'DELETE')) AS detail
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('order_requests', 'request_daily_counts')
UNION ALL
SELECT 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       jsonb_build_object('config', p.proconfig, 'security_definer', p.prosecdef,
                          'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('submit_order_request', 'purge_old_requests', 'tb_clean_text', 'tb_request_ip', 'tb_general_area')
UNION ALL
SELECT 'policy', tablename || '.' || policyname, jsonb_build_object('roles', roles, 'cmd', cmd, 'using', qual)
FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('order_requests', 'request_daily_counts');
