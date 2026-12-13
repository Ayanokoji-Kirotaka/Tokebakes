-- =====================================================================
-- Toke Bakes: Phase 8b-2 PREFLIGHT for dropping public.specials
-- =====================================================================
-- READ-ONLY. Every statement below is a SELECT. It changes nothing: no
-- table, function, policy, trigger, RLS rule, is_admin() or the
-- content_version sync. It drops nothing.
--
-- Why: the DROP (Phase 8b-2c) can't be written blind. The admin stats read
-- `specials_items_total` from get_site_stats_counts() and
-- `specials_last_updated_at` from get_site_state_snapshot(), so database
-- functions read the specials table, and the update-signal functions may
-- too. Dropping the table without rewriting them first would break them.
--
-- How to run (Supabase SQL editor). The editor only shows the result of the
-- LAST statement, so run the two queries separately:
--   1. Select query A only, press Run, then download or copy the result.
--   2. Select query B only, press Run, then download or copy the result.
-- Send both results back. 8b-2c's DROP file is written from them.
--
-- Query A needs the 8b-1 migration to have run (its last check compares
-- specials with menu_items).
-- =====================================================================


-- ---------------------------------------------------------------------
-- Query A: everything that references public.specials (one result set)
-- ---------------------------------------------------------------------
SELECT check_name, item, detail
FROM (
  -- 1. Functions whose source mentions "specials" (outside system schemas).
  SELECT 1 AS ord,
         'function' AS check_name,
         n.nspname || '.' || p.proname
           || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS item,
         'language ' || l.lanname AS detail
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
     AND n.nspname NOT LIKE 'pg\_%'
     AND p.prosrc ILIKE '%specials%'

  UNION ALL
  -- 2. Views and materialized views whose definition mentions "specials".
  SELECT 2, 'view', schemaname || '.' || viewname, 'view'
    FROM pg_views
   WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
     AND definition ILIKE '%specials%'
  UNION ALL
  SELECT 2, 'view', schemaname || '.' || matviewname, 'materialized view'
    FROM pg_matviews
   WHERE definition ILIKE '%specials%'

  UNION ALL
  -- 3. Every object the catalog records as depending on the table
  --    (indexes, constraints, sequences, triggers, policies, view rules).
  SELECT 3, 'depends on table',
         pg_describe_object(d.classid, d.objid, d.objsubid),
         'deptype ' || d.deptype
    FROM pg_depend d
   WHERE d.refclassid = 'pg_class'::regclass
     AND d.refobjid = to_regclass('public.specials')

  UNION ALL
  -- 4. Triggers on the table, and the function each one calls.
  SELECT 4, 'trigger', t.tgname, pg_get_triggerdef(t.oid)
    FROM pg_trigger t
   WHERE t.tgrelid = to_regclass('public.specials')
     AND NOT t.tgisinternal

  UNION ALL
  -- 5. RLS policies on the table.
  SELECT 5, 'policy', policyname,
         cmd || ' to ' || array_to_string(roles, ',')
           || ' using ' || COALESCE(qual, '-')
           || ' check ' || COALESCE(with_check, '-')
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'specials'

  UNION ALL
  -- 6. Foreign keys in other tables that point at specials.
  SELECT 6, 'foreign key', c.conname || ' on ' || c.conrelid::regclass::text,
         pg_get_constraintdef(c.oid)
    FROM pg_constraint c
   WHERE c.confrelid = to_regclass('public.specials')

  UNION ALL
  -- 7. Realtime publications that include the table.
  SELECT 7, 'publication', pubname, 'publishes public.specials'
    FROM pg_publication_tables
   WHERE schemaname = 'public' AND tablename = 'specials'

  UNION ALL
  -- 8. Table size, for the record.
  SELECT 8, 'rows in specials', (SELECT count(*) FROM public.specials)::text,
         'total rows'

  UNION ALL
  -- 9. Migration check (8b-1): must be 0. Anything else means a special
  --    was never copied into menu_items; stop and report it.
  SELECT 9, 'specials NOT in menu_items',
         (SELECT count(*)
            FROM public.specials s
           WHERE NOT EXISTS (
                   SELECT 1 FROM public.menu_items m WHERE m.id = s.id
                 ))::text,
         'must be 0'

  UNION ALL
  -- 10. Menu items whose image lives in the specials storage bucket (the
  --     bucket stays; this only records how many rows depend on it).
  SELECT 10, 'menu_items using specials bucket',
         (SELECT count(*)
            FROM public.menu_items
           WHERE image ILIKE '%/object/public/specials/%')::text,
         'storage bucket is kept'
) AS checks
ORDER BY ord, item;


-- ---------------------------------------------------------------------
-- Query B: full definitions of the functions found in check 1
-- ---------------------------------------------------------------------
-- 8b-2c needs these to rewrite any function that reads specials, without
-- guessing at its other columns.
SELECT n.nspname || '.' || p.proname AS function,
       pg_get_functiondef(p.oid) AS definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
   AND n.nspname NOT LIKE 'pg\_%'
   AND p.prokind IN ('f', 'p')
   AND p.prosrc ILIKE '%specials%'
 ORDER BY 1;
