-- =====================================================================
-- Toke Bakes: FULLY BOOKED DAYS (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable. One transaction: if any step fails, nothing
-- is changed. It never loosens a policy, never touches is_admin(),
-- site_metadata or the update-signal functions.
--
-- Run order: supabase-orders-1-requests.sql, -2-orders.sql, -3-reviews.sql,
-- then this file. Any time, before or after the deploy. Until it runs,
-- the order form blocks no dates and the admin Calendar says so.
--
-- What it adds:
--  1. public.booked_days: days the owner marked "fully booked" (admin
--     Orders > Calendar: tap a day). Admin only.
--  2. admin_set_booked_day(day, booked): mark / unmark a day (admin only).
--  3. get_unavailable_dates(): for the order form (visitors). The next 90
--     Lagos days that are marked booked, plus days that already have
--     "max paid orders per day" PAID orders (order_settings, set in the
--     Calendar; empty = no limit). Unpaid requests never count, cancelled
--     orders never count. Returns dates only: nothing about any order.
--
-- Run it in the Supabase SQL editor (the whole file at once), then the
-- CHECK block at the end (read-only) and keep its output.
-- =====================================================================

BEGIN;

-- 0. Guards ------------------------------------------------------------
DO $guard$
BEGIN
  IF to_regclass('public.orders') IS NULL OR to_regclass('public.order_settings') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-orders-1-requests.sql and supabase-orders-2-orders.sql first.';
  END IF;
  IF position('tb-is-admin-v2' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.is_admin()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-fix-is-admin.sql first.';
  END IF;
END
$guard$;

-- 1. booked_days ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booked_days (
  day        date        PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.booked_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booked_days FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.booked_days TO authenticated;

DROP POLICY IF EXISTS booked_days_admin_read ON public.booked_days;
CREATE POLICY booked_days_admin_read ON public.booked_days
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- In case an older run of file 2 predates the column.
ALTER TABLE public.order_settings ADD COLUMN IF NOT EXISTS max_paid_per_day integer;

-- 2. admin_set_booked_day ------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_booked_day(p_day date, p_booked boolean)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_day IS NULL OR p_day < v_today - 1 OR p_day > v_today + 400 THEN
    RAISE EXCEPTION 'Pick a day between today and a year ahead.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_booked, false) THEN
    INSERT INTO public.booked_days (day) VALUES (p_day) ON CONFLICT (day) DO NOTHING;
  ELSE
    DELETE FROM public.booked_days WHERE day = p_day;
  END IF;
  RETURN jsonb_build_object('ok', true, 'day', p_day, 'booked', coalesce(p_booked, false));
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_set_booked_day(date, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_booked_day(date, boolean) TO authenticated;

-- 3. get_unavailable_dates (order form) ----------------------------------
CREATE OR REPLACE FUNCTION public.get_unavailable_dates()
RETURNS date[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
  WITH bounds AS (
    SELECT (now() AT TIME ZONE 'Africa/Lagos')::date AS first_day,
           (now() AT TIME ZONE 'Africa/Lagos')::date + 90 AS last_day
  ),
  marked AS (
    SELECT b.day
    FROM public.booked_days b, bounds
    WHERE b.day BETWEEN bounds.first_day AND bounds.last_day
  ),
  full_days AS (
    SELECT o.date_needed AS day
    FROM public.orders o, bounds
    WHERE o.date_needed BETWEEN bounds.first_day AND bounds.last_day
      AND o.stage <> 'cancelled'
      AND o.paid_at IS NOT NULL
    GROUP BY o.date_needed
    HAVING count(*) >= (SELECT s.max_paid_per_day FROM public.order_settings s WHERE s.id = 1)
  )
  SELECT coalesce(array_agg(day ORDER BY day), '{}'::date[])
  FROM (SELECT day FROM marked UNION SELECT day FROM full_days) d;
$fn$;

REVOKE ALL ON FUNCTION public.get_unavailable_dates() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_unavailable_dates() TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- CHECK (read-only). Expect: booked_days rls true, anon_select false;
-- admin_set_booked_day anon_execute false, authenticated_execute true;
-- get_unavailable_dates anon_execute true.
-- =====================================================================
SELECT 'table' AS what, 'booked_days' AS item,
       jsonb_build_object('rls', c.relrowsecurity,
                          'anon_select', has_table_privilege('anon', c.oid, 'SELECT'),
                          'authenticated_insert', has_table_privilege('authenticated', c.oid, 'INSERT')) AS detail
FROM pg_class c WHERE c.oid = 'public.booked_days'::regclass
UNION ALL
SELECT 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       jsonb_build_object('config', p.proconfig, 'security_definer', p.prosecdef,
                          'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('admin_set_booked_day', 'get_unavailable_dates')
UNION ALL
SELECT 'next 90 days unavailable', '', to_jsonb(public.get_unavailable_dates());
