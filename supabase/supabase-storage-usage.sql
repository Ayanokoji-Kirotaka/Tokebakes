-- =====================================================================
-- Toke Bakes: real storage usage for the admin meter (owner runs this)
-- =====================================================================
-- Re-runnable. One transaction. Backward-compatible: run it before
-- deploying the code of this round. It never loosens a policy, never
-- touches is_admin() or the storage policies, and does not touch the
-- content_version sync (it only adds one more site_metadata row, which
-- anon can't read: the public policy shows only key = 'content_version').
--
-- Why: the admin meter listed only the top level of each bucket, so the
-- small product copies in menu-items/thumbs/ were never counted, and it
-- so the real total was understated. Plan limit: 500 MB (this project's free tier).
--
-- What it does:
--  1. site_metadata row 'storage_plan_limit_mb' = 500 (500 MB), only if it
--     isn't there yet. The admin can change it in the Stats tab.
--  2. get_storage_usage(): per bucket (every bucket in the project), the
--     number of files and their total size from storage.objects, plus the
--     plan limit. Admin only (is_admin() guard; EXECUTE only for
--     authenticated).
--  3. set_storage_plan_limit(p_mb): admin only; 50 MB .. 1,000,000 MB.
--
-- Checked before writing this file (read-only, with the site's anon
-- key): listing the buckets as anon returns no files, so hardening 1's
-- policy change is in effect. Public image URLs don't use that policy.
-- =====================================================================

BEGIN;

-- 1. Plan limit ---------------------------------------------------------
INSERT INTO public.site_metadata (key, value, version, last_change_type, updated_at)
VALUES ('storage_plan_limit_mb', '500', 0, 'all', now())
ON CONFLICT (key) DO NOTHING;

-- 2. Usage --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_storage_usage()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_limit_mb numeric;
  v_out jsonb;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT CASE WHEN sm.value ~ '^[0-9]+(\.[0-9]+)?$' THEN sm.value::numeric END
  INTO v_limit_mb
  FROM public.site_metadata sm
  WHERE sm.key = 'storage_plan_limit_mb';

  SELECT jsonb_build_object(
    'plan_limit_mb', coalesce(v_limit_mb, 500),
    'total_bytes', coalesce(sum(b.bytes), 0),
    'total_objects', coalesce(sum(b.objects), 0),
    'buckets', coalesce(jsonb_agg(jsonb_build_object(
        'bucket', b.bucket, 'objects', b.objects, 'bytes', b.bytes,
        'unmeasured', b.unmeasured) ORDER BY b.bytes DESC, b.bucket), '[]'::jsonb),
    'generated_at', now()
  )
  INTO v_out
  FROM (
    SELECT bk.id AS bucket,
           count(o.id) AS objects,
           coalesce(sum(CASE WHEN o.metadata->>'size' ~ '^[0-9]+$'
                             THEN (o.metadata->>'size')::bigint END), 0) AS bytes,
           count(o.id) FILTER (WHERE coalesce(o.metadata->>'size', '') !~ '^[0-9]+$') AS unmeasured
    FROM storage.buckets bk
    LEFT JOIN storage.objects o ON o.bucket_id = bk.id
    GROUP BY bk.id
  ) b;

  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION public.get_storage_usage() IS
  'Admin storage meter: files and bytes per bucket from storage.objects, plus the plan limit (site_metadata storage_plan_limit_mb). Admin only.';

REVOKE EXECUTE ON FUNCTION public.get_storage_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO authenticated, service_role;

-- 3. Changing the limit ------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_storage_plan_limit(p_mb integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_mb IS NULL OR p_mb < 50 OR p_mb > 1000000 THEN
    RAISE EXCEPTION 'plan limit must be between 50 and 1000000 MB' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.site_metadata (key, value, version, last_change_type, updated_at)
  VALUES ('storage_plan_limit_mb', p_mb::text, 0, 'all', now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN p_mb;
END;
$fn$;

REVOKE EXECUTE ON FUNCTION public.set_storage_plan_limit(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_storage_plan_limit(integer) TO authenticated, service_role;

COMMIT;

-- =====================================================================
-- CHECK (read-only): run after the script above, keep the output.
-- Expect: anon_execute false on both functions; 'usage' is the real
-- total (the SQL editor counts as admin) and the per-bucket numbers;
-- 'anon_can_read_limit' false.
-- =====================================================================
SELECT 'function' AS what,
       p.proname AS item,
       jsonb_build_object('anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE')) AS detail
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('get_storage_usage', 'set_storage_plan_limit')
UNION ALL
SELECT 'policy', 'anon_can_read_limit',
       to_jsonb(EXISTS (SELECT 1 FROM pg_policies
                        WHERE schemaname = 'public' AND tablename = 'site_metadata'
                          AND cmd IN ('SELECT', 'ALL')
                          AND ('anon' = ANY (roles) OR 'public' = ANY (roles))
                          AND coalesce(qual, '') NOT LIKE '%content_version%'))
UNION ALL
SELECT 'usage', 'total_mb',
       to_jsonb(round((public.get_storage_usage() ->> 'total_bytes')::numeric / 1048576, 2))
UNION ALL
SELECT 'usage', 'detail', public.get_storage_usage()
ORDER BY 1, 2;
