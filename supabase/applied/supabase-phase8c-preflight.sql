-- =====================================================================
-- Toke Bakes: Phase 8c-1 PREFLIGHT for public.site_settings
-- =====================================================================
-- READ-ONLY. Every statement below is a SELECT. It changes nothing: no
-- table, function, policy, trigger, RLS rule, is_admin() or the
-- content_version sync. It creates and drops nothing.
--
-- Why: 8c adds one new table, public.site_settings (flash sale bar, deals
-- row switch, fact row). An admin save must reach the storefront through
-- the existing content_version sync, so the table gets the shared
-- touch_update_signal trigger, the same one the other content tables use.
-- What that function does with a table name it doesn't know (and whether
-- site_metadata limits the change-type values) can't be read from this
-- repo, so the CREATE file (supabase-phase8c-site-settings.sql) is written
-- from these results instead of guessed.
--
-- How to run (Supabase SQL editor). The editor only shows the result of the
-- LAST statement, so run the two queries separately:
--   1. Select query A only, press Run, then download or copy the result.
--   2. Select query B only, press Run, then download or copy the result.
-- Send both results back.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Query A: facts the CREATE file depends on (one result set)
-- ---------------------------------------------------------------------
SELECT check_name, item, detail
FROM (
  -- 1. Does anything called site_settings already exist (any schema)?
  SELECT 1 AS ord, 'existing relation' AS check_name,
         n.nspname || '.' || c.relname AS item,
         'relkind ' || c.relkind AS detail
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE c.relname = 'site_settings'

  UNION ALL
  -- 2. Which tables use the shared trigger functions, and how
  --    (trigger name, BEFORE/AFTER, ROW/STATEMENT, events).
  SELECT 2, 'trigger',
         c.relname || '.' || t.tgname,
         p.proname || ' | ' || pg_get_triggerdef(t.oid)
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE NOT t.tgisinternal
     AND n.nspname = 'public'
     AND p.proname IN ('touch_update_signal', 'handle_updated_at')

  UNION ALL
  -- 3. site_metadata columns (the sync row the trigger writes to).
  SELECT 3, 'site_metadata column',
         a.attname,
         format_type(a.atttypid, a.atttypmod)
           || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END
    FROM pg_attribute a
   WHERE a.attrelid = 'public.site_metadata'::regclass
     AND a.attnum > 0
     AND NOT a.attisdropped

  UNION ALL
  -- 4. CHECK constraints on site_metadata (would one reject a new
  --    change-type value?).
  SELECT 4, 'site_metadata constraint',
         con.conname,
         pg_get_constraintdef(con.oid)
    FROM pg_constraint con
   WHERE con.conrelid = 'public.site_metadata'::regclass

  UNION ALL
  -- 5. menu_items policies, as the naming/role pattern to copy.
  SELECT 5, 'menu_items policy',
         pol.polname,
         CASE pol.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT'
              WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END
           || ' to ' || COALESCE(
                (SELECT string_agg(r.rolname, ',')
                   FROM pg_roles r WHERE r.oid = ANY (pol.polroles)),
                'public')
           || ' | USING ' || COALESCE(pg_get_expr(pol.polqual, pol.polrelid), '-')
           || ' | CHECK ' || COALESCE(pg_get_expr(pol.polwithcheck, pol.polrelid), '-')
    FROM pg_policy pol
   WHERE pol.polrelid = 'public.menu_items'::regclass

  UNION ALL
  -- 6. Table-level grants on menu_items for anon / authenticated.
  SELECT 6, 'menu_items grant',
         grantee,
         string_agg(privilege_type, ',' ORDER BY privilege_type)
    FROM information_schema.role_table_grants
   WHERE table_schema = 'public'
     AND table_name = 'menu_items'
     AND grantee IN ('anon', 'authenticated')
   GROUP BY grantee
) q
ORDER BY ord, item;


-- ---------------------------------------------------------------------
-- Query B: full definitions of the functions the new table relies on
-- ---------------------------------------------------------------------
-- Read only, to see what touch_update_signal() writes for a new table
-- name and how normalize_change_type() maps it. None of these is changed
-- by 8c.
SELECT n.nspname || '.' || p.proname AS function,
       pg_get_functiondef(p.oid) AS definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN (
         'touch_update_signal',
         'normalize_change_type',
         'handle_updated_at',
         'is_admin',
         'bump_update_signal',
         'get_update_signal'
       )
 ORDER BY 1;
