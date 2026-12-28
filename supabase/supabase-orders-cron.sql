-- =====================================================================
-- Toke Bakes: daily privacy clean-up with pg_cron (OPTIONAL, owner runs)
-- =====================================================================
-- Run AFTER supabase-orders-1-requests.sql and supabase-orders-2-orders.sql.
-- Re-runnable: it replaces its own job, nothing else.
--
-- Without this, the clean-up still happens every time the admin panel is
-- opened. With it, it also runs every night at 03:15 Lagos time (02:15 UTC),
-- even if nobody opens the admin for a while:
--   purge_old_requests(): requests not turned into an order, 7 days old,
--                         are deleted;
--   purge_old_orders():   name, phone, address, notes and the tracking link
--                         are erased 90 days after delivery/cancellation.
--
-- STEP 1 (dashboard): Database > Extensions > search "pg_cron" > enable it.
-- STEP 2: run this whole file in the SQL editor.
-- To stop it later:  SELECT cron.unschedule('tb-privacy-cleanup');
-- =====================================================================

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'Nothing was changed: enable pg_cron first (Database > Extensions > pg_cron).';
  END IF;
  IF to_regprocedure('public.purge_old_requests()') IS NULL
     OR to_regprocedure('public.purge_old_orders()') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-orders-1-requests.sql and supabase-orders-2-orders.sql first.';
  END IF;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'tb-privacy-cleanup') THEN
    PERFORM cron.unschedule('tb-privacy-cleanup');
  END IF;
  -- Cron runs as a direct database session with no API token, which
  -- is_admin() accepts (see supabase-fix-is-admin.sql), so the guarded
  -- functions run.
  PERFORM cron.schedule(
    'tb-privacy-cleanup',
    '15 2 * * *',
    'SELECT public.purge_old_requests(); SELECT public.purge_old_orders();'
  );
END
$do$;

-- CHECK (read-only): expect one row, schedule 15 2 * * *, active true.
SELECT jobid, jobname, schedule, command, active FROM cron.job WHERE jobname = 'tb-privacy-cleanup';
-- After the first night, the run history:
-- SELECT status, return_message, start_time FROM cron.job_run_details
-- WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'tb-privacy-cleanup')
-- ORDER BY start_time DESC LIMIT 5;
