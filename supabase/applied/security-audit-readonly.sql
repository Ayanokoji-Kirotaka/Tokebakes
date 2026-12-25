-- =====================================================================
-- Toke Bakes: security audit, READ-ONLY (owner runs this, pastes result)
-- =====================================================================
-- One SELECT, nothing else: it changes nothing, it creates nothing. Run it
-- in the Supabase SQL editor, then "Export > CSV" (or copy the grid) and
-- paste the result back. The editor shows only the last statement's rows,
-- so every check is one section of this single result.
--
-- Sections:
--   1 rls            every public table: RLS on/off, forced
--   2 policy         every policy on public tables and storage.objects
--   3 table_grant    what anon / authenticated may do per table
--   4 function       every public function: SECURITY DEFINER, search_path,
--                    who may EXECUTE
--   5 function_def   full source of the functions this round changes
--   6 bucket         storage buckets: public, size limit, MIME types
--   7 cta_link       hero links that would fail the new CHECK
--   8 image_host     hosts used by product / hero images (for the CSP)
--   9 options        option groups / values counts and types
--  10 site_events    size, last-30-day counts per event, busiest sessions
--  11 columns        current columns of the option tables
--  12 admins         how many admin rows exist (no emails, no ids)
-- No personal data is selected (no emails, no user ids, no metadata text).
-- =====================================================================

WITH
rls AS (
  SELECT 1 AS s, 'rls' AS section, c.relname::text AS item,
         jsonb_build_object('rls_enabled', c.relrowsecurity,
                            'rls_forced', c.relforcerowsecurity) AS detail
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
),
pol AS (
  SELECT 2, 'policy', schemaname || '.' || tablename || ' / ' || policyname,
         jsonb_build_object('cmd', cmd, 'roles', roles, 'permissive', permissive,
                            'using', qual, 'with_check', with_check)
  FROM pg_policies
  WHERE schemaname = 'public'
     OR (schemaname = 'storage' AND tablename IN ('objects', 'buckets'))
),
grants AS (
  SELECT 3, 'table_grant', table_name::text,
         jsonb_object_agg(grantee || ':' || privilege_type, true)
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated', 'PUBLIC')
  GROUP BY table_name
),
fn AS (
  SELECT 4, 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         jsonb_build_object(
           'security_definer', p.prosecdef,
           'config', p.proconfig,
           'returns', pg_get_function_result(p.oid),
           'owner', pg_get_userbyid(p.proowner),
           'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
           'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prokind = 'f'
),
fndef AS (
  SELECT 5, 'function_def', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         jsonb_build_object('source', pg_get_functiondef(p.oid))
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('log_site_event', 'bump_update_signal', 'bump_content_version',
                      'is_admin', 'get_popular_items', 'get_update_signal',
                      'touch_update_signal', 'normalize_change_type')
),
buckets AS (
  SELECT 6, 'bucket', b.id::text,
         jsonb_build_object('public', b.public, 'file_size_limit', b.file_size_limit,
                            'allowed_mime_types', b.allowed_mime_types,
                            'objects', (SELECT count(*) FROM storage.objects o WHERE o.bucket_id = b.id))
  FROM storage.buckets b
),
cta AS (
  SELECT 7, 'cta_link', coalesce(h.title, '(no title)'),
         jsonb_build_object('cta_link', h.cta_link, 'is_active', h.is_active)
  FROM public.hero_carousel h
  WHERE h.cta_link IS NOT NULL
    AND h.cta_link !~ '^(https://[^/[:space:]][^[:space:]]*|/[^/[:space:]][^[:space:]]*|[A-Za-z0-9_-]+\.html([?#][^[:space:]]*)?)$'
),
hosts AS (
  SELECT 8, 'image_host', src || ': ' || coalesce(substring(url FROM '^[a-z]+://([^/]+)'), '(relative) ' || left(url, 40)),
         jsonb_build_object('rows', count(*))
  FROM (
    SELECT 'menu_items.image' AS src, image AS url FROM public.menu_items
    UNION ALL SELECT 'menu_items.image_thumb', image_thumb FROM public.menu_items WHERE image_thumb IS NOT NULL
    UNION ALL SELECT 'hero_carousel.image', image FROM public.hero_carousel
    UNION ALL SELECT 'featured_items.image', image FROM public.featured_items
  ) x
  GROUP BY 1, 2, 3
),
opts AS (
  SELECT 9, 'options', 'groups',
         jsonb_build_object('total', count(*),
                            'single', count(*) FILTER (WHERE type = 'single'),
                            'multiple', count(*) FILTER (WHERE type = 'multiple'),
                            'required', count(*) FILTER (WHERE required),
                            'products', count(DISTINCT product_id))
  FROM public.product_option_groups
  UNION ALL
  SELECT 9, 'options', 'values', jsonb_build_object('total', count(*))
  FROM public.product_option_values
),
ev AS (
  SELECT 10, 'site_events', 'table',
         jsonb_build_object('rows', (SELECT count(*) FROM public.site_events),
                            'total_size', pg_size_pretty(pg_total_relation_size('public.site_events')),
                            'max_metadata_bytes', (SELECT max(octet_length(metadata::text)) FROM public.site_events))
  UNION ALL
  SELECT 10, 'site_events', 'event:' || event_name,
         jsonb_build_object('last_30_days', count(*), 'sessions', count(DISTINCT session_id))
  FROM public.site_events
  WHERE created_at >= now() - interval '30 days'
  GROUP BY event_name
  UNION ALL
  SELECT 10, 'site_events', 'busiest_session_rank_' || rn,
         jsonb_build_object('events_last_30_days', n)
  FROM (
    SELECT count(*) AS n, row_number() OVER (ORDER BY count(*) DESC) AS rn
    FROM public.site_events
    WHERE created_at >= now() - interval '30 days'
    GROUP BY session_id
  ) s
  WHERE rn <= 5
),
cols AS (
  SELECT 11, 'columns', table_name::text,
         jsonb_agg(column_name || ' ' || data_type || CASE WHEN is_nullable = 'NO' THEN ' not null' ELSE '' END
                   ORDER BY ordinal_position)
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name IN ('product_option_groups', 'product_option_values', 'hero_carousel', 'site_events')
  GROUP BY table_name
),
admins AS (
  SELECT 12, 'admins', 'app_admins', jsonb_build_object('rows', count(*))
  FROM public.app_admins
)
SELECT section, item, detail FROM (
  SELECT * FROM rls UNION ALL SELECT * FROM pol UNION ALL SELECT * FROM grants
  UNION ALL SELECT * FROM fn UNION ALL SELECT * FROM fndef UNION ALL SELECT * FROM buckets
  UNION ALL SELECT * FROM cta UNION ALL SELECT * FROM hosts UNION ALL SELECT * FROM opts
  UNION ALL SELECT * FROM ev UNION ALL SELECT * FROM cols UNION ALL SELECT * FROM admins
) all_rows (s, section, item, detail)
ORDER BY s, item;
