-- =====================================================================
-- Toke Bakes: REVIEWS (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable. One transaction: if any step fails, nothing
-- is changed. It never loosens a policy, never touches is_admin(),
-- site_metadata, touch_update_signal(), bump_update_signal(),
-- get_update_signal() or any existing table. It only CALLS
-- touch_update_signal('all') from its own triggers, like every content
-- table does.
--
-- Run order: supabase-orders-1-requests.sql, then -2-orders.sql, then
-- this file. Any time, before or after the deploy. Until it runs, the
-- tracking page doesn't offer the review form, the admin "Reviews" tab
-- says so, and the home and product pages show no reviews section.
--
-- What it adds:
--  1. public.reviews. A review is shown on the website ONLY when the owner
--     has approved it (status 'published') AND the customer agreed to show
--     it (consent). Visitors can read only those rows, and only the public
--     columns: never order_id, consent or status. Because of that
--     column-level grant, a website query must list the columns it wants
--     (select=id,customer_name,...): select=* is refused for visitors.
--     One review per order (unique order_id).
--  2. Triggers: when a PUBLISHED review is added, changed, hidden or
--     deleted, open pages refresh (touch_update_signal('all')). A pending
--     customer submission does not refresh anything.
--  3. submit_review(token, ...): the tracking page's "How was it?" form.
--     Only for a DELIVERED order, only with consent, once per order.
--     Saved as pending + verified; the owner approves it in the admin.
--     Links are removed; the words are otherwise kept as typed (emojis
--     included). Honeypot + a global rate limit, like the order requests.
--
-- Run it in the Supabase SQL editor (the whole file at once), then the
-- CHECK block at the end (read-only) and keep its output.
-- =====================================================================

BEGIN;

-- 0. Guards ------------------------------------------------------------
DO $guard$
BEGIN
  IF to_regclass('public.orders') IS NULL
     OR to_regprocedure('public.get_order_tracking(text)') IS NULL
     OR to_regprocedure('public.tb_clean_text(text,integer,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-orders-1-requests.sql and supabase-orders-2-orders.sql first.';
  END IF;
  IF position('tb-is-admin-v2' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.is_admin()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-fix-is-admin.sql first.';
  END IF;
  IF to_regprocedure('public.touch_update_signal()') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: public.touch_update_signal() is missing (content sync).';
  END IF;
  IF to_regclass('public.menu_items') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: public.menu_items is missing.';
  END IF;
END
$guard$;

-- 1. reviews -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id       uuid        REFERENCES public.orders(id) ON DELETE SET NULL,
  verified       boolean     NOT NULL DEFAULT false,
  customer_name  text        NOT NULL,
  area           text,
  quote          text        NOT NULL,
  rating         smallint,
  menu_item_id   uuid        REFERENCES public.menu_items(id) ON DELETE SET NULL,
  photo          text,
  source         text        NOT NULL DEFAULT 'Other',
  received_on    date        NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Lagos')::date),
  consent        boolean     NOT NULL DEFAULT false,
  status         text        NOT NULL DEFAULT 'pending',
  sort_order     integer     NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reviews_name_len    CHECK (char_length(btrim(customer_name)) BETWEEN 1 AND 30),
  CONSTRAINT reviews_area_len    CHECK (area IS NULL OR char_length(area) <= 40),
  CONSTRAINT reviews_quote_len   CHECK (char_length(btrim(quote)) BETWEEN 1 AND 400),
  CONSTRAINT reviews_rating      CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_photo       CHECK (photo IS NULL OR (char_length(photo) <= 500 AND photo ~ '^https://')),
  CONSTRAINT reviews_source      CHECK (source IN ('Order', 'WhatsApp', 'Instagram', 'In person', 'Other')),
  CONSTRAINT reviews_status      CHECK (status IN ('pending', 'published', 'hidden')),
  CONSTRAINT reviews_sort        CHECK (sort_order BETWEEN -100000 AND 100000),
  -- Never on the website without the customer's yes.
  CONSTRAINT reviews_publish_needs_consent CHECK (status <> 'published' OR consent)
);

-- One review per order (hand-added reviews have no order).
CREATE UNIQUE INDEX IF NOT EXISTS reviews_one_per_order
  ON public.reviews (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS reviews_public_idx
  ON public.reviews (sort_order, received_on DESC) WHERE status = 'published' AND consent;
CREATE INDEX IF NOT EXISTS reviews_menu_item_idx
  ON public.reviews (menu_item_id) WHERE status = 'published' AND consent;

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reviews_public_read ON public.reviews;
CREATE POLICY reviews_public_read ON public.reviews
  FOR SELECT TO anon
  USING (status = 'published' AND consent);

DROP POLICY IF EXISTS reviews_admin_all ON public.reviews;
CREATE POLICY reviews_admin_all ON public.reviews
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Grants. Supabase's default privileges give anon/authenticated
-- everything on a new table: take it all back, then grant exactly this.
REVOKE ALL ON public.reviews FROM PUBLIC, anon, authenticated;
-- Visitors: the public columns of published + consented rows only
-- (never order_id, consent, status). select=* is refused for them.
GRANT SELECT (id, verified, customer_name, area, quote, rating, menu_item_id,
              photo, source, received_on, sort_order, created_at)
  ON public.reviews TO anon;
-- The owner (RLS: is_admin()). Inserting or editing by hand can't set
-- order_id or verified: only submit_review makes a verified review.
GRANT SELECT, DELETE ON public.reviews TO authenticated;
GRANT INSERT (customer_name, area, quote, rating, menu_item_id, photo, source,
              received_on, consent, status, sort_order)
  ON public.reviews TO authenticated;
GRANT UPDATE (customer_name, area, quote, rating, menu_item_id, photo, source,
              received_on, consent, status, sort_order)
  ON public.reviews TO authenticated;

-- 2. Refresh open pages when what visitors see changes -------------------
-- Row triggers with WHEN: only a published row (before or after) counts,
-- so a pending submission from the tracking page refreshes nothing.
DROP TRIGGER IF EXISTS trg_reviews_signal_insert ON public.reviews;
CREATE TRIGGER trg_reviews_signal_insert
  AFTER INSERT ON public.reviews
  FOR EACH ROW WHEN (NEW.status = 'published' AND NEW.consent)
  EXECUTE FUNCTION public.touch_update_signal('all');

DROP TRIGGER IF EXISTS trg_reviews_signal_update ON public.reviews;
CREATE TRIGGER trg_reviews_signal_update
  AFTER UPDATE ON public.reviews
  FOR EACH ROW WHEN ((OLD.status = 'published' AND OLD.consent)
                     OR (NEW.status = 'published' AND NEW.consent))
  EXECUTE FUNCTION public.touch_update_signal('all');

DROP TRIGGER IF EXISTS trg_reviews_signal_delete ON public.reviews;
CREATE TRIGGER trg_reviews_signal_delete
  AFTER DELETE ON public.reviews
  FOR EACH ROW WHEN (OLD.status = 'published' AND OLD.consent)
  EXECUTE FUNCTION public.touch_update_signal('all');

-- 3. submit_review (tracking page) ---------------------------------------
CREATE OR REPLACE FUNCTION public.submit_review(
  p_token        text,
  p_name         text,
  p_area         text,
  p_menu_item_id text,
  p_quote        text,
  p_rating       integer,
  p_consent      boolean,
  p_website      text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  o       public.orders%ROWTYPE;
  v_name  text;
  v_area  text;
  v_quote text;
  v_item  uuid;
  v_id    uuid;
BEGIN
  -- Honeypot: a bot filled the hidden field. Pretend it worked.
  IF nullif(btrim(coalesce(p_website, '')), '') IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'status', 'saved');
  END IF;

  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  SELECT * INTO o FROM public.orders WHERE tracking_token = p_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF o.stage <> 'delivered' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_delivered');
  END IF;
  IF EXISTS (SELECT 1 FROM public.reviews WHERE order_id = o.id) THEN
    RETURN jsonb_build_object('ok', true, 'status', 'already');
  END IF;
  IF p_consent IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('ok', false, 'error', 'consent');
  END IF;

  v_name  := public.tb_clean_text(p_name, 30, true);
  v_area  := public.tb_clean_text(p_area, 40, true);
  v_quote := public.tb_clean_text(p_quote, 400, false);
  IF v_name IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'name');
  END IF;
  IF v_quote IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'quote');
  END IF;
  IF p_rating IS NOT NULL AND (p_rating < 1 OR p_rating > 5) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rating');
  END IF;
  IF coalesce(p_menu_item_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT m.id INTO v_item FROM public.menu_items m WHERE m.id = p_menu_item_id::uuid;
  END IF;

  -- Global limit: delivered orders are few; a flood is not a customer.
  IF (SELECT count(*) FROM public.reviews
       WHERE source = 'Order' AND created_at > now() - interval '10 minutes') >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'busy');
  END IF;

  INSERT INTO public.reviews (order_id, verified, customer_name, area, quote, rating,
                              menu_item_id, source, consent, status)
  VALUES (o.id, true, v_name, v_area, v_quote, p_rating::smallint,
          v_item, 'Order', true, 'pending')
  ON CONFLICT (order_id) WHERE order_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'status', 'already');
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', 'saved');
END;
$fn$;

REVOKE ALL ON FUNCTION public.submit_review(text, text, text, text, text, integer, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_review(text, text, text, text, text, integer, boolean, text)
  TO anon;

COMMIT;

-- Tell PostgREST about the new table and function.
NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- CHECK (read-only). Expect: rls true; anon_select_all false (column
-- grant only), anon_select_quote true, anon_select_order_id false,
-- anon_insert false; submit_review anon_execute true,
-- authenticated_execute false; policies reviews_public_read (anon) and
-- reviews_admin_all (authenticated); 3 triggers.
-- =====================================================================
SELECT 'table' AS what, 'reviews' AS item,
       jsonb_build_object(
         'rls', c.relrowsecurity,
         'anon_select_all', has_table_privilege('anon', c.oid, 'SELECT'),
         'anon_select_quote', has_column_privilege('anon', c.oid, 'quote', 'SELECT'),
         'anon_select_order_id', has_column_privilege('anon', c.oid, 'order_id', 'SELECT'),
         'anon_select_consent', has_column_privilege('anon', c.oid, 'consent', 'SELECT'),
         'anon_insert', has_table_privilege('anon', c.oid, 'INSERT'),
         'authenticated_update_verified', has_column_privilege('authenticated', c.oid, 'verified', 'UPDATE')) AS detail
FROM pg_class c WHERE c.oid = 'public.reviews'::regclass
UNION ALL
SELECT 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       jsonb_build_object('config', p.proconfig, 'security_definer', p.prosecdef,
                          'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'submit_review'
UNION ALL
SELECT 'policy', tablename || '.' || policyname, jsonb_build_object('roles', roles, 'cmd', cmd, 'using', qual)
FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reviews'
UNION ALL
SELECT 'trigger', tgname::text, jsonb_build_object('enabled', tgenabled)
FROM pg_trigger WHERE tgrelid = 'public.reviews'::regclass AND NOT tgisinternal;
