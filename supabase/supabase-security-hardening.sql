-- =====================================================================
-- Toke Bakes: security hardening (owner runs this in the SQL editor)
-- =====================================================================
-- TIGHTENING ONLY. Re-runnable. One transaction: if any step fails,
-- nothing is changed. It never loosens a policy, never touches is_admin(),
-- never renames or drops a table, column, key or RPC, and keeps the
-- content_version sync (site_metadata / get_update_signal /
-- bump_update_signal) working for the admin and for the triggers.
--
-- Run it any time (before or after deploying the code of this round):
-- the site keeps working either way. Then run the CHECK block at the end
-- (read-only) and keep its output.
--
-- What it does:
--  1. log_site_event: drops junk instead of storing it. Allowed event
--     names only; metadata must be a JSON object, only the keys the site
--     sends, strings cut to 200 chars, at most 2 KB; page_path <= 512;
--     a session id in the site's format; amount 0..100,000,000; at most
--     60 events per session per 10 minutes (more are silently dropped).
--     The function keeps its exact name, arguments, defaults, return type
--     and grants (they are read from the live function), so the site's
--     calls are unchanged. A guard stops the whole script if the live
--     function's arguments are not the ones the site sends.
--  2. get_popular_items ("Most loved"): counts DIFFERENT SESSIONS per
--     product (order_now x3, add_to_cart x1) instead of raw events, so one
--     visitor repeating a click can't push a product up.
--  3. bump_update_signal / bump_content_version: no longer callable by
--     anon (logged-out visitors). The admin (authenticated) and the
--     triggers keep using them.
--  4. hero_carousel.cta_link: CHECK that it is https://…, a /path or a
--     page like order.html (the rule the admin and the storefront use).
--     Added NOT VALID (new writes are checked); validated only if every
--     current row passes, otherwise a NOTICE says so.
--  5. Storage: product/hero buckets accept only images (webp, jpeg, png,
--     avif) up to 2.5 MB (hero 6 MB). The admin compresses to well under
--     that. Anyone can still view images by their public URL; only the
--     admin can list, upload, overwrite or delete (the existing
--     tb_storage_admin_write policy). The anon/authenticated SELECT policy
--     on storage.objects (which let anyone LIST every file) is narrowed to
--     the admin. Skipped with a NOTICE if this role may not alter storage.
--  6. Every SECURITY DEFINER function in public without a fixed
--     search_path gets `search_path = public, pg_temp` (is_admin() is
--     left alone and only reported).
-- =====================================================================

BEGIN;

-- 1. log_site_event ----------------------------------------------------
DO $do$
DECLARE
  v_oid oid;
  v_args text;
  v_result text;
  v_return text;
BEGIN
  v_oid := to_regprocedure('public.log_site_event(text,text,text,text,numeric,jsonb)');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'log_site_event(text,text,text,text,numeric,jsonb) not found. Nothing was changed: send the output of security-audit-readonly.sql.';
  END IF;
  IF (SELECT proargnames FROM pg_proc WHERE oid = v_oid)
     IS DISTINCT FROM ARRAY['p_event_name','p_page_path','p_session_id','p_source','p_amount','p_metadata']::text[] THEN
    RAISE EXCEPTION 'log_site_event argument names differ from what the site sends. Nothing was changed: send the output of security-audit-readonly.sql.';
  END IF;

  -- plpgsql checks column names only when the function runs: make sure
  -- the columns the new body writes exist, or analytics would stop.
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'site_events'
        AND column_name IN ('event_name', 'page_path', 'session_id', 'user_id',
                            'source', 'amount', 'metadata', 'created_at')) <> 8 THEN
    RAISE EXCEPTION 'site_events columns differ from the expected ones. Nothing was changed: send the output of security-audit-readonly.sql.';
  END IF;

  v_args := pg_get_function_arguments(v_oid);     -- keeps any defaults
  v_result := pg_get_function_result(v_oid);      -- keeps the return type
  v_return := CASE WHEN v_result = 'void' THEN 'RETURN;' ELSE 'RETURN NULL;' END;

  EXECUTE format($fn$
CREATE OR REPLACE FUNCTION public.log_site_event(%1$s)
RETURNS %2$s
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $body$
DECLARE
  v_name text := lower(btrim(coalesce(p_event_name, '')));
  v_session text := btrim(coalesce(p_session_id, ''));
  v_source text := lower(btrim(coalesce(p_source, 'web')));
  v_meta jsonb := '{}'::jsonb;
  v_recent integer;
BEGIN
  -- Only the events the site sends (scripts/script.js trackSiteEvent).
  IF v_name NOT IN ('page_view', 'product_view', 'menu_view', 'add_to_cart',
                    'order_now', 'order_submitted', 'search_no_results') THEN
    %3$s
  END IF;

  -- crypto.randomUUID(), or the fallback "<base36 time>-<random>".
  IF v_session !~ '^[A-Za-z0-9-]{8,64}$' THEN
    %3$s
  END IF;

  -- At most 60 events per session in 10 minutes; the rest are dropped.
  SELECT count(*) INTO v_recent
  FROM public.site_events
  WHERE session_id = v_session
    AND created_at > now() - interval '10 minutes';
  IF v_recent >= 60 THEN
    %3$s
  END IF;

  -- Metadata: an object, known keys only, scalar values, strings cut.
  IF p_metadata IS NOT NULL AND jsonb_typeof(p_metadata) = 'object' THEN
    SELECT coalesce(jsonb_object_agg(
             key,
             CASE WHEN jsonb_typeof(value) = 'string'
                  THEN to_jsonb(left(value #>> '{}', 200))
                  ELSE value END), '{}'::jsonb)
    INTO v_meta
    FROM jsonb_each(p_metadata)
    WHERE key IN ('page', 'item_id', 'item_name', 'quantity', 'category',
                  'channel', 'order_type', 'item_count', 'query', 'view',
                  'specials_matches')
      AND jsonb_typeof(value) IN ('string', 'number', 'boolean', 'null');
  END IF;
  IF octet_length(v_meta::text) > 2048 THEN
    v_meta := '{}'::jsonb;
  END IF;

  IF v_source NOT IN ('web', 'admin', 'pwa', 'api', 'worker') THEN
    v_source := 'web';
  END IF;

  INSERT INTO public.site_events
    (event_name, page_path, session_id, user_id, source, amount, metadata)
  VALUES (
    v_name,
    nullif(left(coalesce(p_page_path, ''), 512), ''),
    v_session,
    auth.uid(),
    v_source,
    least(greatest(coalesce(p_amount, 0), 0), 100000000),
    v_meta
  );
  %3$s
END;
$body$;
$fn$, v_args, v_result, v_return);
END
$do$;

COMMENT ON FUNCTION public.log_site_event(text, text, text, text, numeric, jsonb) IS
  'Analytics insert for the site (anon). Allowed events only; metadata filtered to known keys, <= 2 KB; <= 60 events per session per 10 min (security round).';

-- 2. get_popular_items: distinct sessions, not raw events --------------
CREATE OR REPLACE FUNCTION public.get_popular_items()
RETURNS TABLE (item_id uuid, score integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH per_session AS (
    SELECT DISTINCT
      se.metadata->>'item_id' AS raw_id,
      se.event_name,
      se.session_id
    FROM public.site_events se
    WHERE se.event_name IN ('order_now', 'add_to_cart')
      AND se.created_at >= now() - interval '30 days'
      AND se.metadata->>'item_id' IS NOT NULL
      AND se.session_id IS NOT NULL
  ),
  scored AS (
    SELECT raw_id,
           SUM(CASE event_name WHEN 'order_now' THEN 3 ELSE 1 END)::integer AS score
    FROM per_session
    GROUP BY raw_id
  )
  SELECT m.id AS item_id, s.score
  FROM scored s
  JOIN public.menu_items m ON m.id::text = s.raw_id
  WHERE m.is_available = true
  ORDER BY s.score DESC, m.display_order ASC NULLS LAST, m.id
  LIMIT 8;
$function$;

COMMENT ON FUNCTION public.get_popular_items() IS
  'Most loved: top 8 available products by sessions that ordered (x3) or added to cart (x1) in 30 days. Ids and scores only.';
REVOKE ALL ON FUNCTION public.get_popular_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_popular_items() TO anon, authenticated;

-- 3. bump_update_signal / bump_content_version: not for anon ------------
DO $do$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('bump_update_signal', 'bump_content_version')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
  END LOOP;
END
$do$;

-- 4. hero_carousel.cta_link format --------------------------------------
DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'hero_carousel_cta_link_format'
      AND conrelid = 'public.hero_carousel'::regclass
  ) THEN
    ALTER TABLE public.hero_carousel
      ADD CONSTRAINT hero_carousel_cta_link_format CHECK (
        cta_link IS NULL
        OR (
          char_length(cta_link) <= 500
          AND cta_link ~ '^(https://[^/[:space:]][^[:space:]]*|/[^/[:space:]][^[:space:]]*|[A-Za-z0-9_-]+\.html([?#][^[:space:]]*)?)$'
        )
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.hero_carousel
    WHERE cta_link IS NOT NULL
      AND NOT (char_length(cta_link) <= 500
               AND cta_link ~ '^(https://[^/[:space:]][^[:space:]]*|/[^/[:space:]][^[:space:]]*|[A-Za-z0-9_-]+\.html([?#][^[:space:]]*)?)$')
  ) THEN
    ALTER TABLE public.hero_carousel VALIDATE CONSTRAINT hero_carousel_cta_link_format;
  ELSE
    RAISE NOTICE 'hero_carousel has cta_link values that do not pass the new rule; the CHECK applies to new saves only. Fix those slides in the admin (Carousel), then run: ALTER TABLE public.hero_carousel VALIDATE CONSTRAINT hero_carousel_cta_link_format;';
  END IF;
END
$do$;

-- 5. Storage: image types, size limits, no public listing ----------------
DO $do$
BEGIN
  UPDATE storage.buckets
     SET allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/avif'],
         file_size_limit = 2621440            -- 2.5 MB
   WHERE id IN ('menu-items', 'featured-items', 'specials');
  UPDATE storage.buckets
     SET allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/avif'],
         file_size_limit = 6291456            -- 6 MB
   WHERE id = 'hero-carousel';

  -- Public buckets serve /object/public/... without any policy. The broad
  -- SELECT policy only adds LIST for everyone; the admin keeps list access
  -- through tb_storage_admin_write (FOR ALL, is_admin()).
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'tb_storage_admin_write'
  ) AND EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'tb_storage_public_read'
  ) THEN
    ALTER POLICY tb_storage_public_read ON storage.objects
      TO authenticated
      USING (
        bucket_id IN ('featured-items', 'menu-items', 'specials', 'hero-carousel')
        AND public.is_admin()
      );
  ELSE
    RAISE NOTICE 'storage.objects policies are not the expected ones (tb_storage_public_read / tb_storage_admin_write); listing policy left unchanged. Send the audit output.';
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'This role may not change storage settings; set the bucket limits in the dashboard (see the checklist). Other steps are unaffected.';
END
$do$;

-- 6. Fixed search_path on SECURITY DEFINER functions ----------------------
DO $do$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) c
        WHERE c LIKE 'search_path=%'
      )
  LOOP
    IF r.proname = 'is_admin' THEN
      RAISE NOTICE 'is_admin() has no fixed search_path. Left unchanged on purpose; report this.';
    ELSE
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
      RAISE NOTICE 'search_path fixed on %', r.sig;
    END IF;
  END LOOP;
END
$do$;

COMMIT;

-- =====================================================================
-- CHECK (read-only): run after the script above, keep the output.
-- Expect: log_site_event has search_path; anon can no longer execute the
-- bump functions; buckets show limits and image types; constraint listed.
-- =====================================================================
SELECT 'function' AS what,
       p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS item,
       jsonb_build_object('config', p.proconfig,
                          'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE')) AS detail
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('log_site_event', 'get_popular_items', 'bump_update_signal', 'bump_content_version')
UNION ALL
SELECT 'bucket', id::text, jsonb_build_object('limit', file_size_limit, 'types', allowed_mime_types)
FROM storage.buckets
UNION ALL
SELECT 'constraint', conname::text, jsonb_build_object('validated', convalidated)
FROM pg_constraint WHERE conname = 'hero_carousel_cta_link_format'
UNION ALL
SELECT 'policy', policyname::text, jsonb_build_object('roles', roles, 'cmd', cmd, 'using', qual)
FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
ORDER BY 1, 2;
