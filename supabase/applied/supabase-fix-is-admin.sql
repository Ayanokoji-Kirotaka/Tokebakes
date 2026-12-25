-- =====================================================================
-- Toke Bakes: URGENT fix for is_admin() (tightening only, re-runnable)
-- =====================================================================
-- THE PROBLEM (confirmed 2026-12-25 on production: POST /rpc/is_admin
-- with only the public anon key returned true):
--   is_admin() is SECURITY DEFINER and owned by postgres. Inside such a
--   function current_user is always the owner, so its first condition
--     current_user IN ('postgres', 'supabase_admin')
--   is true for EVERY caller, including anonymous visitors. Every RLS
--   policy and function that checks is_admin() is therefore open to
--   anyone holding the anon key, which is public in the site's code.
--
-- THE FIX: same name, no arguments, boolean, STABLE, SECURITY DEFINER,
-- search_path = public, same owner and grants. True only for:
--   1. a signed-in user listed in public.app_admins (the admin panel);
--   2. the service_role key (server-side tools);
--   3. a direct database session with no API token at all (SQL editor,
--      cron): session_user is postgres / supabase_admin AND no JWT is
--      set. API requests always connect as "authenticator" and always
--      carry a JWT, so they can never match this branch.
--
-- SAFETY CHECKS before anything changes (any failure = nothing changed):
--   a. at least one app_admins row matches a real user in auth.users,
--      so the admin is not locked out;
--   b. the live body is the one above (or already fixed). A different
--      body means someone changed it; then it stops and asks.
--
-- Run it FIRST, before supabase-security-hardening-2.sql, and as soon as
-- possible. Then run the CHECK queries at the bottom.
-- =====================================================================

BEGIN;

DO $guard$
DECLARE
  v_src text;
  v_admins integer;
BEGIN
  SELECT p.prosrc INTO v_src
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'is_admin' AND p.pronargs = 0;

  IF v_src IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: public.is_admin() not found.';
  END IF;

  IF position('tb-is-admin-v2' IN v_src) = 0
     AND position('current_user IN (''postgres'', ''supabase_admin'')' IN v_src) = 0 THEN
    RAISE EXCEPTION 'Nothing was changed: is_admin() is not the version this file expects. Send me its definition.';
  END IF;

  SELECT count(*) INTO v_admins
  FROM public.app_admins a
  JOIN auth.users u ON u.id = a.user_id;

  IF v_admins = 0 THEN
    RAISE EXCEPTION 'Nothing was changed: no row in public.app_admins matches a user in auth.users, so nobody could use the admin panel afterwards. Add your user id to app_admins first.';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- tb-is-admin-v2: current_user is the owner inside SECURITY DEFINER,
  -- so it must never be used here. See supabase-fix-is-admin.sql.
  SELECT
    EXISTS (
      SELECT 1
      FROM public.app_admins a
      WHERE a.user_id = auth.uid()
    )
    OR coalesce(auth.role(), '') = 'service_role'
    OR (
      session_user IN ('postgres', 'supabase_admin')
      AND nullif(current_setting('request.jwt.claims', true), '') IS NULL
      AND nullif(current_setting('request.jwt.claim.role', true), '') IS NULL
    );
$function$;

COMMIT;

-- CHECK (read-only) ------------------------------------------------------
-- Run each on its own.
-- a) Who is admin now (expect your own account, nobody you don't know):
--    SELECT a.user_id, u.email, u.created_at, u.last_sign_in_at
--    FROM public.app_admins a LEFT JOIN auth.users u ON u.id = a.user_id;
-- b) In the SQL editor this is still true (direct session, no token):
--    SELECT public.is_admin();
-- c) The fix is live (expect true):
--    SELECT position('tb-is-admin-v2' IN prosrc) > 0 AS fixed
--    FROM pg_proc WHERE proname = 'is_admin' AND pronamespace = 'public'::regnamespace;
-- d) From outside: the site's anon key must now get false. Tell me and I
--    will re-run the same read-only call I used to confirm the problem.
