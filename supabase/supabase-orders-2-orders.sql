-- =====================================================================
-- Toke Bakes: ORDERS + customer TRACKING (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable. One transaction: if any step fails, nothing
-- is changed. It never loosens a policy, never touches is_admin(),
-- site_metadata, touch_update_signal(), bump_update_signal(),
-- get_update_signal() or any existing table except order_requests
-- (created by supabase-orders-1-requests.sql: run that FIRST).
--
-- When: any time after file 1, before or after the deploy. Until it runs,
-- the admin "Orders" tab says so and the tracking page says it can't find
-- the order; nothing else changes.
--
-- What it adds:
--  1. public.orders: paid orders (TB-1001, TB-1002 ...). Admin only.
--     Made from a request ("Paid -> make it an order") or by hand. Each
--     has a long random tracking_token (244 random bits) for the
--     customer's private tracking link (track.html?t=...).
--  2. public.order_settings (one row, admin only): the WhatsApp message
--     templates per stage (NULL = the site's defaults) and the optional
--     "max paid orders per day" (used by supabase-orders-4-booked-days.sql).
--  3. Admin RPCs (is_admin() only): admin_convert_request,
--     admin_create_order, admin_set_order_stage (forward one stage, BACK
--     one stage to undo a mistaken tap, cancel, undo cancel),
--     admin_record_balance_paid, admin_close_request, get_order_stats.
--  4. get_order_tracking(token): the ONLY thing a visitor can read about an
--     order. Safe fields only: order number, FIRST name, items, date,
--     pickup/delivery + AREA, totals, balance, stage + times. Never the
--     phone, full address or notes.
--  5. purge_old_orders(): PRIVACY. 90 days after an order is delivered or
--     cancelled it erases the name, phone, address, cake message, notes,
--     the messages and options inside the items and any area that is not
--     a general area, and kills the tracking link. The anonymous row stays for the stats.
--     The admin panel runs it on load; supabase-orders-cron.sql daily.
--
-- Run it in the Supabase SQL editor (the whole file at once), then the
-- CHECK block at the end (read-only) and keep its output.
-- =====================================================================

BEGIN;

-- 0. Guards ------------------------------------------------------------
DO $guard$
BEGIN
  IF to_regclass('public.order_requests') IS NULL
     OR to_regprocedure('public.tb_clean_text(text,integer,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-orders-1-requests.sql first.';
  END IF;
  IF position('tb-is-admin-v2' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.is_admin()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Nothing was changed: run supabase-fix-is-admin.sql first.';
  END IF;
END
$guard$;

-- 1. orders --------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START WITH 1001 MINVALUE 1001;
REVOKE ALL ON SEQUENCE public.order_number_seq FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.orders (
  id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number         text          NOT NULL DEFAULT ('TB-' || nextval('public.order_number_seq')::text),
  request_code         text,
  items                jsonb         NOT NULL DEFAULT '[]'::jsonb,
  total_shown          numeric(12,2),
  customer_name        text,
  phone                text,
  method               text          NOT NULL DEFAULT 'pickup',
  address              text,
  area                 text,
  date_needed          date,
  preferred_time       text,
  cake_message         text,
  notes                text,
  owner_notes          text,
  final_price          numeric(12,2) NOT NULL DEFAULT 0,
  delivery_fee         numeric(12,2) NOT NULL DEFAULT 0,
  payment_type         text          NOT NULL DEFAULT 'full',
  deposit_amount       numeric(12,2),
  amount_paid          numeric(12,2) NOT NULL DEFAULT 0,
  stage                text          NOT NULL DEFAULT 'paid',
  stage_before_cancel  text,
  paid_at              timestamptz   NOT NULL DEFAULT now(),
  baking_at            timestamptz,
  ready_at             timestamptz,
  out_at               timestamptz,
  delivered_at         timestamptz,
  cancelled_at         timestamptz,
  tracking_token       text          DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  counted              boolean       NOT NULL DEFAULT true,
  personal_cleared_at  timestamptz,
  created_at           timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT orders_order_number_key UNIQUE (order_number),
  CONSTRAINT orders_tracking_token_key UNIQUE (tracking_token),
  CONSTRAINT orders_method_check CHECK (method IN ('pickup', 'delivery')),
  CONSTRAINT orders_payment_type_check CHECK (payment_type IN ('full', 'deposit')),
  CONSTRAINT orders_stage_check CHECK (stage IN ('paid', 'baking', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled')),
  CONSTRAINT orders_amounts_check CHECK (
    final_price BETWEEN 0 AND 100000000
    AND delivery_fee BETWEEN 0 AND 10000000
    AND amount_paid >= 0
    AND (deposit_amount IS NULL OR deposit_amount >= 0)
  ),
  CONSTRAINT orders_lengths CHECK (
    char_length(coalesce(request_code, '')) <= 12
    AND char_length(coalesce(customer_name, '')) <= 60
    AND char_length(coalesce(phone, '')) <= 24
    AND char_length(coalesce(address, '')) <= 160
    AND char_length(coalesce(area, '')) <= 80
    AND char_length(coalesce(preferred_time, '')) <= 20
    AND char_length(coalesce(cake_message, '')) <= 80
    AND char_length(coalesce(notes, '')) <= 300
    AND char_length(coalesce(owner_notes, '')) <= 500
    AND octet_length(items::text) <= 32768
  )
);

CREATE INDEX IF NOT EXISTS orders_stage_idx ON public.orders (stage, date_needed);
CREATE INDEX IF NOT EXISTS orders_paid_at_idx ON public.orders (paid_at);
CREATE INDEX IF NOT EXISTS orders_request_code_idx ON public.orders (request_code);

COMMENT ON TABLE public.orders IS
  'Paid orders (admin only). Name/phone/address/notes erased 90 days after delivery or cancellation (purge_old_orders); the anonymous row stays for stats.';

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.orders TO authenticated;
-- Plain edits from the admin (contact details, date, notes). Prices,
-- payments, stages and the token change only through the RPCs below.
GRANT UPDATE (customer_name, phone, address, area, date_needed, preferred_time, cake_message, notes, owner_notes)
  ON public.orders TO authenticated;

DROP POLICY IF EXISTS orders_admin_all ON public.orders;
CREATE POLICY orders_admin_all ON public.orders
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. order_settings ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_settings (
  id                 smallint    PRIMARY KEY DEFAULT 1,
  message_templates  jsonb,
  max_paid_per_day   integer,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_settings_single_row CHECK (id = 1),
  CONSTRAINT order_settings_templates_shape CHECK (
    message_templates IS NULL
    OR (jsonb_typeof(message_templates) = 'object' AND octet_length(message_templates::text) <= 8192)
  ),
  CONSTRAINT order_settings_max_range CHECK (max_paid_per_day IS NULL OR max_paid_per_day BETWEEN 1 AND 100)
);
INSERT INTO public.order_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.order_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_settings TO authenticated;
GRANT UPDATE (message_templates, max_paid_per_day, updated_at) ON public.order_settings TO authenticated;

DROP POLICY IF EXISTS order_settings_admin_all ON public.order_settings;
CREATE POLICY order_settings_admin_all ON public.order_settings
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 3. Admin RPCs ----------------------------------------------------------
-- Shared checks for prices and payments; returns the amount paid now.
CREATE OR REPLACE FUNCTION public.tb_order_amount_paid(
  p_final_price numeric, p_delivery_fee numeric, p_payment_type text, p_deposit numeric)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_total numeric := coalesce(p_final_price, 0) + coalesce(p_delivery_fee, 0);
BEGIN
  IF p_final_price IS NULL OR p_final_price < 0 OR p_final_price > 100000000 THEN
    RAISE EXCEPTION 'Final price must be between 0 and 100,000,000.' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_delivery_fee, 0) < 0 OR coalesce(p_delivery_fee, 0) > 10000000 THEN
    RAISE EXCEPTION 'Delivery fee must be between 0 and 10,000,000.' USING ERRCODE = '22023';
  END IF;
  IF p_payment_type = 'full' THEN
    RETURN v_total;
  ELSIF p_payment_type = 'deposit' THEN
    IF p_deposit IS NULL OR p_deposit <= 0 OR p_deposit >= v_total THEN
      RAISE EXCEPTION 'A deposit must be more than 0 and less than the total.' USING ERRCODE = '22023';
    END IF;
    RETURN round(p_deposit, 2);
  END IF;
  RAISE EXCEPTION 'Payment type must be full or deposit.' USING ERRCODE = '22023';
END;
$fn$;
REVOKE ALL ON FUNCTION public.tb_order_amount_paid(numeric, numeric, text, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_convert_request(
  p_code          text,
  p_final_price   numeric,
  p_delivery_fee  numeric DEFAULT 0,
  p_payment_type  text    DEFAULT 'full',
  p_deposit       numeric DEFAULT NULL,
  p_owner_notes   text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  c_tz CONSTANT text := 'Africa/Lagos';
  r public.order_requests%ROWTYPE;
  o public.orders%ROWTYPE;
  v_paid numeric;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO r FROM public.order_requests WHERE code = upper(btrim(coalesce(p_code, ''))) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request % not found.', p_code USING ERRCODE = 'P0002';
  END IF;
  IF r.status <> 'new' THEN
    RAISE EXCEPTION 'Request % is already closed.', r.code USING ERRCODE = '22023';
  END IF;

  v_paid := public.tb_order_amount_paid(p_final_price, coalesce(p_delivery_fee, 0), p_payment_type, p_deposit);

  INSERT INTO public.orders (
    request_code, items, total_shown, customer_name, phone, method, address, area,
    date_needed, preferred_time, cake_message, notes, owner_notes,
    final_price, delivery_fee, payment_type, deposit_amount, amount_paid, counted
  ) VALUES (
    r.code, r.items, r.total_shown, r.customer_name, r.phone, coalesce(r.method, 'pickup'), r.address, r.area,
    r.date_needed, r.preferred_time, r.cake_message, r.notes, public.tb_clean_text(p_owner_notes, 500, false),
    round(p_final_price, 2), round(coalesce(p_delivery_fee, 0), 2), p_payment_type,
    CASE WHEN p_payment_type = 'deposit' THEN v_paid END, v_paid, r.counted
  )
  RETURNING * INTO o;

  -- The order holds the details now; the request keeps none.
  UPDATE public.order_requests
     SET status = 'converted', order_id = o.id, closed_at = now(),
         customer_name = NULL, phone = NULL, address = NULL, area = NULL,
         cake_message = NULL, notes = NULL
   WHERE id = r.id;

  IF r.counted THEN
    INSERT INTO public.request_daily_counts AS c (day, converted)
    VALUES ((r.created_at AT TIME ZONE c_tz)::date, 1)
    ON CONFLICT (day) DO UPDATE SET converted = c.converted + 1;
  END IF;

  RETURN to_jsonb(o);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.admin_create_order(
  p_request_code  text,
  p_items         jsonb,
  p_name          text,
  p_phone         text,
  p_method        text,
  p_address       text,
  p_area          text,
  p_date          date,
  p_time          text,
  p_cake          text,
  p_notes         text,
  p_final_price   numeric,
  p_delivery_fee  numeric DEFAULT 0,
  p_payment_type  text    DEFAULT 'full',
  p_deposit       numeric DEFAULT NULL,
  p_owner_notes   text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  c_tz CONSTANT text := 'Africa/Lagos';
  v_code text := nullif(upper(btrim(coalesce(p_request_code, ''))), '');
  v_method text := lower(btrim(coalesce(p_method, '')));
  v_items jsonb;
  v_paid numeric;
  r public.order_requests%ROWTYPE;
  o public.orders%ROWTYPE;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_code IS NOT NULL AND v_code !~ '^R-[A-HJKMNP-Z2-9]{4}(-[0-9]{1,2})?$' THEN
    RAISE EXCEPTION 'A request code looks like R-4K7P.' USING ERRCODE = '22023';
  END IF;
  IF public.tb_clean_text(p_name, 60) IS NULL THEN
    RAISE EXCEPTION 'Please add the customer''s name.' USING ERRCODE = '22023';
  END IF;
  IF v_method NOT IN ('pickup', 'delivery') THEN
    RAISE EXCEPTION 'Pickup or delivery?' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Add at least one item.' USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'name', public.tb_clean_text(e.item->>'name', 80),
           'qty', CASE WHEN jsonb_typeof(e.item->'qty') = 'number'
                       THEN least(greatest(floor((e.item->>'qty')::numeric)::integer, 1), 99) ELSE 1 END,
           'price', CASE WHEN jsonb_typeof(e.item->'price') = 'number'
                         THEN least(greatest(round((e.item->>'price')::numeric, 2), 0), 10000000) END
         )) ORDER BY e.n)
    INTO v_items
    FROM jsonb_array_elements(p_items) WITH ORDINALITY e(item, n)
   WHERE jsonb_typeof(e.item) = 'object' AND public.tb_clean_text(e.item->>'name', 80) IS NOT NULL;
  IF v_items IS NULL THEN
    RAISE EXCEPTION 'Add at least one item.' USING ERRCODE = '22023';
  END IF;

  v_paid := public.tb_order_amount_paid(p_final_price, coalesce(p_delivery_fee, 0), p_payment_type, p_deposit);

  INSERT INTO public.orders (
    request_code, items, customer_name, phone, method, address, area,
    date_needed, preferred_time, cake_message, notes, owner_notes,
    final_price, delivery_fee, payment_type, deposit_amount, amount_paid
  ) VALUES (
    v_code, v_items, public.tb_clean_text(p_name, 60), public.tb_clean_text(p_phone, 24), v_method,
    CASE WHEN v_method = 'delivery' THEN public.tb_clean_text(p_address, 160) END,
    CASE WHEN v_method = 'delivery' THEN public.tb_clean_text(p_area, 80) END,
    p_date,
    CASE WHEN p_time IN ('Morning', 'Afternoon', 'Evening') THEN p_time END,
    public.tb_clean_text(p_cake, 80), public.tb_clean_text(p_notes, 300, false),
    public.tb_clean_text(p_owner_notes, 500, false),
    round(p_final_price, 2), round(coalesce(p_delivery_fee, 0), 2), p_payment_type,
    CASE WHEN p_payment_type = 'deposit' THEN v_paid END, v_paid
  )
  RETURNING * INTO o;

  -- Reusing the code of a request that is still open: that request is now
  -- this order (and keeps no personal details).
  IF v_code IS NOT NULL THEN
    SELECT * INTO r FROM public.order_requests WHERE code = v_code AND status = 'new' FOR UPDATE;
    IF FOUND THEN
      UPDATE public.order_requests
         SET status = 'converted', order_id = o.id, closed_at = now(),
             customer_name = NULL, phone = NULL, address = NULL, area = NULL,
             cake_message = NULL, notes = NULL
       WHERE id = r.id;
      UPDATE public.orders SET counted = r.counted, total_shown = r.total_shown WHERE id = o.id
      RETURNING * INTO o;
      IF r.counted THEN
        INSERT INTO public.request_daily_counts AS c (day, converted)
        VALUES ((r.created_at AT TIME ZONE c_tz)::date, 1)
        ON CONFLICT (day) DO UPDATE SET converted = c.converted + 1;
      END IF;
    END IF;
  END IF;

  RETURN to_jsonb(o);
END;
$fn$;

-- Stages move one step at a time:
--   forward: paid -> baking -> ready_for_pickup | out_for_delivery (from the
--            order's method) -> delivered
--   back (undo a mistaken tap): one step the other way, clearing the
--            timestamp of the stage being left
--   cancel:  from any stage except delivered; remembers the stage it had
--   undo cancel: back to that remembered stage
CREATE OR REPLACE FUNCTION public.admin_set_order_stage(p_order_id uuid, p_stage text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  o public.orders%ROWTYPE;
  v_to text := lower(btrim(coalesce(p_stage, '')));
  v_handoff text;
  v_forward text;
  v_back text;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002';
  END IF;

  v_handoff := CASE WHEN o.method = 'delivery' THEN 'out_for_delivery' ELSE 'ready_for_pickup' END;
  v_forward := CASE o.stage
                 WHEN 'paid' THEN 'baking'
                 WHEN 'baking' THEN v_handoff
                 WHEN 'ready_for_pickup' THEN 'delivered'
                 WHEN 'out_for_delivery' THEN 'delivered'
               END;
  v_back := CASE o.stage
              WHEN 'baking' THEN 'paid'
              WHEN 'ready_for_pickup' THEN 'baking'
              WHEN 'out_for_delivery' THEN 'baking'
              WHEN 'delivered' THEN v_handoff
              WHEN 'cancelled' THEN o.stage_before_cancel
            END;

  IF v_to = 'cancelled' AND o.stage NOT IN ('cancelled', 'delivered') THEN
    UPDATE public.orders
       SET stage = 'cancelled', stage_before_cancel = o.stage, cancelled_at = now()
     WHERE id = o.id RETURNING * INTO o;
  ELSIF v_to = v_forward THEN
    UPDATE public.orders
       SET stage = v_to,
           baking_at    = CASE WHEN v_to = 'baking' THEN now() ELSE baking_at END,
           ready_at     = CASE WHEN v_to = 'ready_for_pickup' THEN now() ELSE ready_at END,
           out_at       = CASE WHEN v_to = 'out_for_delivery' THEN now() ELSE out_at END,
           delivered_at = CASE WHEN v_to = 'delivered' THEN now() ELSE delivered_at END
     WHERE id = o.id RETURNING * INTO o;
  ELSIF v_back IS NOT NULL AND v_to = v_back THEN
    UPDATE public.orders
       SET stage = v_to,
           stage_before_cancel = CASE WHEN o.stage = 'cancelled' THEN NULL ELSE stage_before_cancel END,
           cancelled_at = CASE WHEN o.stage = 'cancelled' THEN NULL ELSE cancelled_at END,
           baking_at    = CASE WHEN o.stage = 'baking' THEN NULL ELSE baking_at END,
           ready_at     = CASE WHEN o.stage = 'ready_for_pickup' THEN NULL ELSE ready_at END,
           out_at       = CASE WHEN o.stage = 'out_for_delivery' THEN NULL ELSE out_at END,
           delivered_at = CASE WHEN o.stage = 'delivered' THEN NULL ELSE delivered_at END
     WHERE id = o.id RETURNING * INTO o;
  ELSE
    RAISE EXCEPTION 'Can''t move this order from % to %.', o.stage, v_to USING ERRCODE = '22023';
  END IF;

  RETURN to_jsonb(o);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.admin_record_balance_paid(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  o public.orders%ROWTYPE;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.orders
     SET amount_paid = final_price + delivery_fee
   WHERE id = p_order_id AND payment_type = 'deposit' AND stage <> 'cancelled'
  RETURNING * INTO o;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active deposit order can be marked as fully paid.' USING ERRCODE = '22023';
  END IF;
  RETURN to_jsonb(o);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.admin_close_request(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.order_requests
     SET status = 'not_going_ahead', closed_at = now()
   WHERE code = upper(btrim(coalesce(p_code, ''))) AND status = 'new'
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', v_id IS NOT NULL);
END;
$fn$;

-- 4. get_order_tracking (customer, anon) ---------------------------------
CREATE OR REPLACE FUNCTION public.get_order_tracking(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  o public.orders%ROWTYPE;
  v_total numeric;
  v_has_review boolean := false;
  v_items jsonb;
BEGIN
  IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO o FROM public.orders WHERE tracking_token = p_token;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- reviews comes with supabase-orders-3-reviews.sql; until then: none.
  IF to_regclass('public.reviews') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.reviews WHERE order_id = $1)'
      INTO v_has_review USING o.id;
  END IF;

  -- Items with the matching product id (if the product still exists), so
  -- the review form can preselect it. Names, quantities and prices only.
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'name', e.item->>'name',
           'qty', e.item->'qty',
           'price', e.item->'price',
           'options', e.item->'options',
           'menu_item_id', (SELECT m.id FROM public.menu_items m
                            WHERE lower(m.title) = lower(e.item->>'name') AND m.is_available
                            ORDER BY m.id LIMIT 1)
         )) ORDER BY e.n), '[]'::jsonb)
    INTO v_items
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END)
         WITH ORDINALITY e(item, n);

  v_total := o.final_price + o.delivery_fee;
  RETURN jsonb_build_object(
    'order_number', o.order_number,
    'first_name', nullif(split_part(btrim(coalesce(o.customer_name, '')), ' ', 1), ''),
    'items', v_items,
    'date_needed', o.date_needed,
    'preferred_time', o.preferred_time,
    'method', o.method,
    'area', o.area,
    'final_price', o.final_price,
    'delivery_fee', o.delivery_fee,
    'total', v_total,
    'payment_type', o.payment_type,
    'amount_paid', o.amount_paid,
    'balance_due', greatest(v_total - o.amount_paid, 0),
    'stage', o.stage,
    'paid_at', o.paid_at,
    'baking_at', o.baking_at,
    'ready_at', o.ready_at,
    'out_at', o.out_at,
    'delivered_at', o.delivered_at,
    'cancelled_at', o.cancelled_at,
    'has_review', v_has_review
  );
END;
$fn$;

-- 5. purge_old_orders (privacy) -------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_old_orders()
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_cleared integer := 0;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  -- Kept for the stats: items as {name, qty, price}, totals, payments,
  -- dates, stage, method and a general area. Everything typed is removed.
  UPDATE public.orders
     SET customer_name = NULL, phone = NULL, address = NULL,
         cake_message = NULL, notes = NULL, owner_notes = NULL,
         area = public.tb_general_area(area),
         items = coalesce((
           SELECT jsonb_agg(
                    CASE WHEN jsonb_typeof(e.item) = 'object'
                         THEN jsonb_strip_nulls(jsonb_build_object(
                                'name', e.item->'name',
                                'qty', e.item->'qty',
                                'price', e.item->'price'))
                         ELSE NULL END
                    ORDER BY e.n)
           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(items) = 'array' THEN items ELSE '[]'::jsonb END)
                WITH ORDINALITY e(item, n)
         ), '[]'::jsonb),
         tracking_token = NULL, personal_cleared_at = now()
   WHERE personal_cleared_at IS NULL
     AND stage IN ('delivered', 'cancelled')
     AND coalesce(delivered_at, cancelled_at) < now() - interval '90 days';
  GET DIAGNOSTICS v_cleared = ROW_COUNT;
  RETURN jsonb_build_object('cleared', v_cleared);
END;
$fn$;


-- 6. get_order_stats (admin Stats tab) --------------------------------------
-- A cancelled order is not a conversion (supabase-my-orders.sql holds the
-- same version).
CREATE OR REPLACE FUNCTION public.get_order_stats(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  c_tz CONSTANT text := 'Africa/Lagos';
  v_days integer;
  v_first date;
  v_from timestamptz;
  v_requests integer;
  v_converted integer;
  v_cancelled integer;
  v_out jsonb;
BEGIN
  /* tb-admin-guard */
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  v_days := CASE WHEN coalesce(p_days, 30) <= 7 THEN 7
                 WHEN coalesce(p_days, 30) <= 30 THEN 30
                 ELSE 90 END;
  v_first := (now() AT TIME ZONE c_tz)::date - (v_days - 1);
  v_from := v_first::timestamp AT TIME ZONE c_tz;

  SELECT coalesce(sum(requests), 0), coalesce(sum(converted), 0)
    INTO v_requests, v_converted
    FROM public.request_daily_counts WHERE day >= v_first;

  -- Counted requests from this period whose order was then cancelled:
  -- they were added to "converted" when the order was made; take them out
  -- (an undone cancel is no longer 'cancelled', so it counts again).
  SELECT count(*) INTO v_cancelled
    FROM public.orders o
    JOIN public.order_requests r ON r.order_id = o.id
   WHERE o.stage = 'cancelled'
     AND r.counted
     AND (r.created_at AT TIME ZONE c_tz)::date >= v_first;
  v_converted := greatest(v_converted - v_cancelled, 0);

  SELECT jsonb_build_object(
    'days', v_days,
    'requests', v_requests,
    'converted', v_converted,
    'conversion', CASE WHEN v_requests > 0 THEN round(100.0 * v_converted / v_requests, 1) END,
    'paid_orders', count(*) FILTER (WHERE o.stage <> 'cancelled' AND o.paid_at >= v_from),
    'paid_revenue', coalesce(sum(o.amount_paid) FILTER (WHERE o.stage <> 'cancelled' AND o.paid_at >= v_from), 0),
    'deposits_taken', count(*) FILTER (WHERE o.stage <> 'cancelled' AND o.paid_at >= v_from AND o.payment_type = 'deposit'),
    'deposits_open', count(*) FILTER (WHERE o.stage <> 'cancelled' AND o.payment_type = 'deposit'
                                        AND o.amount_paid < o.final_price + o.delivery_fee),
    'balance_due', coalesce(sum(o.final_price + o.delivery_fee - o.amount_paid)
                     FILTER (WHERE o.stage <> 'cancelled' AND o.payment_type = 'deposit'
                               AND o.amount_paid < o.final_price + o.delivery_fee), 0)
  )
  INTO v_out
  FROM public.orders o
  WHERE o.counted;

  RETURN v_out;
END;
$fn$;

-- 7. Grants -----------------------------------------------------------------
DO $grants$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('admin_convert_request', 'admin_create_order', 'admin_set_order_stage',
                        'admin_record_balance_paid', 'admin_close_request', 'purge_old_orders',
                        'get_order_stats', 'get_order_tracking')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    IF r.proname = 'get_order_tracking' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
    END IF;
  END LOOP;
END
$grants$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- CHECK (read-only): run after the script above, keep the output.
-- Expect: RLS on; anon has NO privileges on orders / order_settings;
-- get_order_tracking: anon_execute true; every admin_* / purge / stats
-- function: anon_execute false, authenticated true, search_path set.
-- =====================================================================
SELECT 'table' AS what, c.relname::text AS item,
       jsonb_build_object(
         'rls', c.relrowsecurity,
         'anon_select', has_table_privilege('anon', c.oid, 'SELECT'),
         'anon_insert', has_table_privilege('anon', c.oid, 'INSERT'),
         'anon_update', has_table_privilege('anon', c.oid, 'UPDATE'),
         'authenticated_insert', has_table_privilege('authenticated', c.oid, 'INSERT')) AS detail
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('orders', 'order_settings')
UNION ALL
SELECT 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       jsonb_build_object('config', p.proconfig, 'security_definer', p.prosecdef,
                          'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                          'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('admin_convert_request', 'admin_create_order', 'admin_set_order_stage',
                    'admin_record_balance_paid', 'admin_close_request', 'purge_old_orders',
                    'get_order_stats', 'get_order_tracking', 'tb_order_amount_paid')
UNION ALL
SELECT 'policy', tablename || '.' || policyname, jsonb_build_object('roles', roles, 'cmd', cmd, 'using', qual)
FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('orders', 'order_settings');
