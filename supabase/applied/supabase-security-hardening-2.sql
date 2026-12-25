-- =====================================================================
-- Toke Bakes: security hardening 2 (tightening only, re-runnable)
-- =====================================================================
-- RUN supabase-fix-is-admin.sql FIRST: until it has run, is_admin() is
-- true for everyone and the guards below protect nothing.
--
-- Follow-up to supabase-security-hardening.sql. One transaction: if any
-- step fails, nothing is changed. It never loosens a policy or a grant,
-- never touches is_admin(), and keeps every function's name, arguments,
-- return type, owner, SECURITY DEFINER and search_path.
--
-- Written without sight of the live function bodies (run
-- security-audit-2-readonly.sql first if you want to see them). So it
-- does not paste in new bodies: it reads each live definition and adds a
-- guard at the start of it. If a body has a shape it can't guard safely,
-- it stops with "Nothing was changed: ..." and rolls everything back.
--
--  1. get_site_stats, get_site_stats_counts, get_site_stats_daily,
--     purge_site_events: start with
--       IF NOT is_admin() THEN RAISE 'forbidden' (42501)
--     can_access_admin_stats: starts with
--       IF NOT is_admin() THEN RETURN false
--     They already call can_access_admin_stats(); the explicit is_admin()
--     check doesn't depend on what that function allows. The admin
--     (is_admin() true) sees no difference; the Stats tab keeps working.
--     EXECUTE: revoked from PUBLIC and anon, granted to authenticated
--     and service_role.
--
--  2. bump_update_signal, bump_content_version: start with a guard that
--     lets a call through when ANY of these holds:
--       a. it runs inside a trigger (pg_trigger_depth() > 0): the
--          touch_update_signal path on every content write. This does
--          not depend on is_admin(): is_admin() reads the caller's JWT,
--          and SECURITY DEFINER changes the database user, not the JWT,
--          so it is NOT automatically true inside touch_update_signal
--          (for example for a write made in the SQL editor);
--       b. public.is_admin() is true: the admin panel's direct calls;
--       c. the caller is not anon/authenticated at all (SQL editor,
--          cron, service_role).
--     Otherwise: 'forbidden' (42501). anon already lost EXECUTE in
--     hardening 1; this also stops a signed-in non-admin.
--
--  3. Every table in public: TRUNCATE, TRIGGER and REFERENCES revoked
--     from anon and authenticated (TRUNCATE ignores RLS). The same three
--     are removed from the default privileges for tables postgres
--     creates later. SELECT / INSERT / UPDATE / DELETE grants unchanged.
--
--  4. After COMMIT: a read-only check block.
--
-- Re-running is safe: a guarded function carries the marker
-- /* tb-admin-guard */ and is skipped; REVOKE/GRANT are idempotent.
-- =====================================================================

BEGIN;

-- 1 + 2. Guards inside the function bodies -----------------------------
DO $do$
DECLARE
  c_marker CONSTANT text := '/* tb-admin-guard */';
  c_guard_raise CONSTANT text :=
    'IF NOT coalesce(public.is_admin(), false) THEN' || E'\n' ||
    '    RAISE EXCEPTION ''forbidden'' USING ERRCODE = ''42501'';' || E'\n' ||
    '  END IF;';
  c_guard_false CONSTANT text :=
    'IF NOT coalesce(public.is_admin(), false) THEN' || E'\n' ||
    '    RETURN false;' || E'\n' ||
    '  END IF;';
  c_guard_signal CONSTANT text :=
    'IF NOT (pg_catalog.pg_trigger_depth() > 0' || E'\n' ||
    '          OR coalesce(public.is_admin(), false)' || E'\n' ||
    '          OR (coalesce(nullif(current_setting(''request.jwt.claim.role'', true), ''''),' || E'\n' ||
    '                       nullif(current_setting(''request.jwt.claims'', true), '''')::jsonb ->> ''role'',' || E'\n' ||
    '                       '''') NOT IN (''anon'', ''authenticated'')' || E'\n' ||
    '              AND coalesce(current_setting(''role'', true), ''none'') NOT IN (''anon'', ''authenticated''))) THEN' || E'\n' ||
    '    RAISE EXCEPTION ''forbidden'' USING ERRCODE = ''42501'';' || E'\n' ||
    '  END IF;';
  r record;
  v_guard text;
  v_def text;
  v_new_src text;
  v_new_def text;
  v_body text;
  v_prefix text;
  v_pos integer;
  v_count integer;
  v_done text[] := '{}';
BEGIN
  FOR r IN
    SELECT p.oid,
           p.oid::regprocedure::text AS sig,
           p.proname,
           l.lanname,
           p.prosrc,
           p.prorettype,
           p.proretset,
           p.prosqlbody IS NOT NULL AS has_sql_body,
           coalesce(p.proargmodes::text[] && ARRAY['o', 'b'], false) AS has_out_args,
           pg_get_function_result(p.oid) AS result_type
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname IN ('get_site_stats', 'get_site_stats_counts', 'get_site_stats_daily',
                        'can_access_admin_stats', 'purge_site_events',
                        'bump_update_signal', 'bump_content_version')
    ORDER BY p.proname, p.oid
  LOOP
    v_done := v_done || r.proname;

    IF position(c_marker IN coalesce(r.prosrc, '')) > 0 THEN
      RAISE NOTICE '% already guarded, left as is.', r.sig;
      CONTINUE;
    END IF;

    IF r.prorettype = 'trigger'::regtype THEN
      RAISE EXCEPTION 'Nothing was changed: % is a trigger function, not expected here.', r.sig;
    END IF;

    v_guard := CASE
      WHEN r.proname IN ('bump_update_signal', 'bump_content_version') THEN c_guard_signal
      WHEN r.proname = 'can_access_admin_stats'
           AND r.prorettype = 'boolean'::regtype AND NOT r.proretset THEN c_guard_false
      ELSE c_guard_raise
    END;

    v_def := pg_get_functiondef(r.oid);

    IF r.lanname = 'plpgsql' THEN
      -- Insert the guard right after the main block's BEGIN.
      v_pos := regexp_instr(r.prosrc, '\mbegin\M', 1, 1, 0, 'i');
      v_prefix := left(r.prosrc, greatest(v_pos - 1, 0));
      IF v_pos = 0
         OR v_prefix !~* '^\s*(<<\s*\w+\s*>>\s*)?(declare\M.*)?$'
         OR v_prefix ~ '(--|/\*)' THEN
        RAISE EXCEPTION 'Nothing was changed: could not find where % starts (comment before BEGIN?). Send me its definition.', r.sig;
      END IF;
      v_new_src := v_prefix || substr(r.prosrc, v_pos, 5) || E'\n  ' || c_marker
                   || E'\n  ' || v_guard || substr(r.prosrc, v_pos + 5);
      v_new_def := v_def;

    ELSIF r.lanname = 'sql' THEN
      -- Turn a one-statement SQL function into plpgsql with the guard.
      IF r.has_sql_body THEN
        RAISE EXCEPTION 'Nothing was changed: % uses a BEGIN ATOMIC body. Send me its definition.', r.sig;
      END IF;
      v_body := btrim(regexp_replace(r.prosrc, '[\s;]+$', ''));
      IF position(';' IN v_body) > 0 THEN
        RAISE EXCEPTION 'Nothing was changed: % has more than one statement. Send me its definition.', r.sig;
      END IF;
      IF r.has_out_args AND NOT r.proretset THEN
        RAISE EXCEPTION 'Nothing was changed: % has OUT arguments. Send me its definition.', r.sig;
      END IF;
      IF r.proretset THEN
        v_new_src := E'\nBEGIN\n  ' || c_marker || E'\n  ' || v_guard
                     || E'\n  RETURN QUERY ' || v_body || E';\nEND\n';
      ELSIF r.prorettype = 'void'::regtype THEN
        v_new_src := E'\nBEGIN\n  ' || c_marker || E'\n  ' || v_guard || E'\n  '
                     || CASE WHEN v_body ~* '^select\M'
                             THEN 'PERFORM ' || substr(v_body, 7)
                             ELSE v_body END
                     || E';\nEND\n';
      ELSE
        v_new_src := E'\nDECLARE\n  v_tb_result ' || r.result_type || E';\nBEGIN\n  '
                     || c_marker || E'\n  ' || v_guard || E'\n  '
                     || v_body || E' INTO v_tb_result;\n  RETURN v_tb_result;\nEND\n';
      END IF;
      v_new_def := regexp_replace(v_def, '\n LANGUAGE sql\n', E'\n LANGUAGE plpgsql\n');
      IF v_new_def = v_def THEN
        RAISE EXCEPTION 'Nothing was changed: could not switch % to plpgsql.', r.sig;
      END IF;

    ELSE
      RAISE EXCEPTION 'Nothing was changed: % is written in %, not plpgsql or sql.', r.sig, r.lanname;
    END IF;

    -- The old body must appear exactly once in the definition.
    v_count := (length(v_new_def) - length(replace(v_new_def, r.prosrc, ''))) / greatest(length(r.prosrc), 1);
    IF length(r.prosrc) < 8 OR v_count <> 1 THEN
      RAISE EXCEPTION 'Nothing was changed: could not locate the body of %.', r.sig;
    END IF;
    v_new_def := replace(v_new_def, r.prosrc, v_new_src);

    EXECUTE v_new_def; -- CREATE OR REPLACE FUNCTION, same header
    RAISE NOTICE '% guarded.', r.sig;
  END LOOP;

  IF NOT 'bump_update_signal' = ANY (v_done) THEN
    RAISE EXCEPTION 'Nothing was changed: bump_update_signal not found.';
  END IF;
  IF NOT 'get_site_stats_counts' = ANY (v_done) OR NOT 'get_site_stats_daily' = ANY (v_done) THEN
    RAISE NOTICE 'get_site_stats_counts or get_site_stats_daily not found; the Stats tab calls both.';
  END IF;
END
$do$;

-- Grants on the same functions: no PUBLIC, no anon.
DO $do$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname IN ('get_site_stats', 'get_site_stats_counts', 'get_site_stats_daily',
                        'can_access_admin_stats', 'purge_site_events',
                        'bump_update_signal', 'bump_content_version')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END
$do$;

-- 3. Table privileges ---------------------------------------------------
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

DO $do$
BEGIN
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLES FROM anon, authenticated;
EXCEPTION WHEN insufficient_privilege OR undefined_object THEN
  RAISE NOTICE 'Default privileges for postgres not changed (%). Existing tables are done.', SQLERRM;
END
$do$;

COMMIT;

-- CHECK (read-only) ------------------------------------------------------
-- Expect: every row guarded = true, anon_can_execute = false,
-- public_can_execute = false, authenticated_can_execute = true; then no
-- table rows with TRUNCATE/TRIGGER/REFERENCES for anon or authenticated.
SELECT 'function' AS kind,
       p.oid::regprocedure::text AS name,
       (position('/* tb-admin-guard */' IN p.prosrc) > 0)::text AS guarded,
       has_function_privilege('anon', p.oid, 'EXECUTE')::text AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE')::text AS authenticated_can_execute,
       EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')::text AS public_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('get_site_stats', 'get_site_stats_counts', 'get_site_stats_daily',
                    'can_access_admin_stats', 'purge_site_events',
                    'bump_update_signal', 'bump_content_version')
UNION ALL
SELECT 'table privilege', table_name || ' → ' || grantee, privilege_type, NULL, NULL, NULL
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated')
  AND privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES')
ORDER BY 1, 2;
