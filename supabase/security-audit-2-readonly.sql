-- =====================================================================
-- Toke Bakes: security audit 2 (READ ONLY)
-- =====================================================================
-- SELECTs only. Safe to run any time; it changes nothing.
-- Run it in the Supabase SQL editor BEFORE supabase-security-hardening-2.sql
-- and paste the output back. Run each query on its own (the editor shows
-- only the last result of a multi-statement run).
-- =====================================================================

-- A. Full definitions of the functions hardening-2 touches, plus the two
--    it relies on (is_admin, touch_update_signal) and everything that
--    calls the bump functions.
SELECT p.oid::regprocedure AS function,
       l.lanname AS language,
       p.prosecdef AS security_definer,
       pg_get_userbyid(p.proowner) AS owner,
       p.proconfig AS settings,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_language l ON l.oid = p.prolang
WHERE n.nspname = 'public'
  AND p.prokind = 'f'
  AND (p.proname IN ('get_site_stats', 'get_site_stats_counts', 'get_site_stats_daily',
                     'can_access_admin_stats', 'purge_site_events',
                     'bump_update_signal', 'bump_content_version',
                     'touch_update_signal', 'is_admin')
       OR p.prosrc ~* 'bump_(update_signal|content_version)')
ORDER BY p.proname, p.oid;

-- B. Who can execute them today (anon / authenticated / PUBLIC).
SELECT p.oid::regprocedure AS function,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
       EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('get_site_stats', 'get_site_stats_counts', 'get_site_stats_daily',
                    'can_access_admin_stats', 'purge_site_events',
                    'bump_update_signal', 'bump_content_version')
ORDER BY 1;

-- C. Triggers that call touch_update_signal (the path that bumps the
--    signal on every content write).
SELECT c.relname AS table_name, t.tgname, t.tgfoid::regproc AS function
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal
  AND n.nspname = 'public'
ORDER BY 1, 2;

-- D. Table privileges anon / authenticated hold beyond the four RLS ones.
SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated')
  AND privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;
