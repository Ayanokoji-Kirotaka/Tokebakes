-- =====================================================================
-- Toke Bakes: product options rework, saved option sets (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable (one transaction). Run it BEFORE pushing the
-- code of this round: today's site ignores the new tables and columns, and
-- the new site needs them to show saved sets (without them it still shows
-- each product's own options, as now).
--
-- It creates two tables, adds nullable/defaulted columns to the two option
-- tables, and fills sort_order and kind for the options that exist. It does
-- NOT drop, rename or rewrite anything, does not change any existing
-- policy, is_admin(), site_metadata or the update signal, and deletes no
-- data.
--
-- New:
--   public.option_sets          a saved list of choices ("Cake sizes"),
--                               edited once in Admin > Options and used by
--                               many products.
--     id, name (1-80), kind flavour|size|colour|custom,
--     required (default for products that use it), timestamps
--   public.option_set_values    the choices of a set.
--     id, set_id (cascade), name (1-120), price_adjustment (+/- naira),
--     sort_order, swatch (#rrggbb or NULL), is_custom_text ("Other colour
--     (tell us)": the customer types it), timestamps
--   product_option_groups  + kind (default 'custom'), + sort_order
--                          + option_set_id (NULL = the product's own
--                            choices; set = the choices come from that set;
--                            a set in use cannot be deleted)
--   product_option_values  + sort_order, + swatch, + is_custom_text
--
-- Access: anyone reads option_sets / option_set_values (names and prices,
-- shown on the shop anyway); only is_admin() writes (the categories
-- pattern). A change fires the existing touch_update_signal('menu'), so
-- open shops refresh like for any product change.
-- =====================================================================

BEGIN;

-- 1. Tables ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.option_sets (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  kind       text NOT NULL DEFAULT 'custom',
  required   boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT option_sets_name_len CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT option_sets_kind CHECK (kind IN ('flavour', 'size', 'colour', 'custom'))
);

CREATE TABLE IF NOT EXISTS public.option_set_values (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id           uuid NOT NULL REFERENCES public.option_sets(id) ON DELETE CASCADE,
  name             text NOT NULL,
  price_adjustment numeric(10,2) NOT NULL DEFAULT 0,
  sort_order       integer NOT NULL DEFAULT 0,
  swatch           text,
  is_custom_text   boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT option_set_values_name_len CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT option_set_values_price_range CHECK (price_adjustment BETWEEN -10000000 AND 10000000),
  CONSTRAINT option_set_values_swatch CHECK (swatch IS NULL OR swatch ~ '^#[0-9a-fA-F]{6}$')
);

CREATE INDEX IF NOT EXISTS option_set_values_set_order_idx
  ON public.option_set_values (set_id, sort_order);

COMMENT ON TABLE public.option_sets IS
  'Saved option lists (Admin > Options), used by many products through product_option_groups.option_set_id.';
COMMENT ON TABLE public.option_set_values IS
  'Choices of a saved option set. is_custom_text = the customer types the choice (e.g. Other colour).';

-- 2. New columns on the existing option tables -----------------------------
ALTER TABLE public.product_option_groups
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'custom',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS option_set_id uuid;

ALTER TABLE public.product_option_values
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS swatch text,
  ADD COLUMN IF NOT EXISTS is_custom_text boolean NOT NULL DEFAULT false;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_option_groups_kind') THEN
    ALTER TABLE public.product_option_groups
      ADD CONSTRAINT product_option_groups_kind
      CHECK (kind IN ('flavour', 'size', 'colour', 'custom'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_option_groups_option_set_fk') THEN
    ALTER TABLE public.product_option_groups
      ADD CONSTRAINT product_option_groups_option_set_fk
      FOREIGN KEY (option_set_id) REFERENCES public.option_sets(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_option_values_swatch') THEN
    ALTER TABLE public.product_option_values
      ADD CONSTRAINT product_option_values_swatch
      CHECK (swatch IS NULL OR swatch ~ '^#[0-9a-fA-F]{6}$');
  END IF;
END
$do$;

CREATE INDEX IF NOT EXISTS product_option_groups_option_set_idx
  ON public.product_option_groups (option_set_id);

COMMENT ON COLUMN public.product_option_groups.option_set_id IS
  'NULL: the product''s own choices (product_option_values). Set: the choices come from that option set.';
COMMENT ON COLUMN public.product_option_groups.kind IS
  'flavour | size | colour | custom: which ready-made option this is in the admin product form.';

-- 3. RLS ----------------------------------------------------------------------
ALTER TABLE public.option_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.option_set_values ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS option_sets_public_read ON public.option_sets;
CREATE POLICY option_sets_public_read
  ON public.option_sets FOR SELECT TO anon, authenticated
  USING (true);
DROP POLICY IF EXISTS option_sets_admin_insert ON public.option_sets;
CREATE POLICY option_sets_admin_insert
  ON public.option_sets FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS option_sets_admin_update ON public.option_sets;
CREATE POLICY option_sets_admin_update
  ON public.option_sets FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS option_sets_admin_delete ON public.option_sets;
CREATE POLICY option_sets_admin_delete
  ON public.option_sets FOR DELETE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS option_set_values_public_read ON public.option_set_values;
CREATE POLICY option_set_values_public_read
  ON public.option_set_values FOR SELECT TO anon, authenticated
  USING (true);
DROP POLICY IF EXISTS option_set_values_admin_insert ON public.option_set_values;
CREATE POLICY option_set_values_admin_insert
  ON public.option_set_values FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS option_set_values_admin_update ON public.option_set_values;
CREATE POLICY option_set_values_admin_update
  ON public.option_set_values FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS option_set_values_admin_delete ON public.option_set_values;
CREATE POLICY option_set_values_admin_delete
  ON public.option_set_values FOR DELETE TO authenticated
  USING (public.is_admin());

GRANT SELECT ON public.option_sets, public.option_set_values TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.option_sets, public.option_set_values TO authenticated;

-- 4. Triggers (existing shared functions, not changed here) -----------------
DROP TRIGGER IF EXISTS set_updated_at_option_sets ON public.option_sets;
CREATE TRIGGER set_updated_at_option_sets
  BEFORE UPDATE ON public.option_sets
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_option_set_values ON public.option_set_values;
CREATE TRIGGER set_updated_at_option_set_values
  BEFORE UPDATE ON public.option_set_values
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_option_sets_update_signal ON public.option_sets;
CREATE TRIGGER trg_option_sets_update_signal
  AFTER INSERT OR UPDATE OR DELETE ON public.option_sets
  FOR EACH STATEMENT EXECUTE FUNCTION public.touch_update_signal('menu');
DROP TRIGGER IF EXISTS trg_option_set_values_update_signal ON public.option_set_values;
CREATE TRIGGER trg_option_set_values_update_signal
  AFTER INSERT OR UPDATE OR DELETE ON public.option_set_values
  FOR EACH STATEMENT EXECUTE FUNCTION public.touch_update_signal('menu');

-- 5. Backfill the options that exist -------------------------------------------
-- 5a. Order: a product whose groups all still have sort_order 0 gets them
--     numbered by creation time (today's order). Products the admin has
--     already ordered are left alone, so re-running changes nothing.
WITH unordered AS (
  SELECT product_id
  FROM public.product_option_groups
  GROUP BY product_id
  HAVING count(*) > 1 AND max(sort_order) = 0 AND min(sort_order) = 0
),
numbered AS (
  SELECT g.id, row_number() OVER (PARTITION BY g.product_id ORDER BY g.created_at, g.id) - 1 AS n
  FROM public.product_option_groups g
  JOIN unordered u ON u.product_id = g.product_id
)
UPDATE public.product_option_groups g
   SET sort_order = numbered.n
  FROM numbered
 WHERE numbered.id = g.id AND g.sort_order IS DISTINCT FROM numbered.n;

WITH unordered AS (
  SELECT group_id
  FROM public.product_option_values
  GROUP BY group_id
  HAVING count(*) > 1 AND max(sort_order) = 0 AND min(sort_order) = 0
),
numbered AS (
  SELECT v.id, row_number() OVER (PARTITION BY v.group_id ORDER BY v.created_at, v.id) - 1 AS n
  FROM public.product_option_values v
  JOIN unordered u ON u.group_id = v.group_id
)
UPDATE public.product_option_values v
   SET sort_order = numbered.n
  FROM numbered
 WHERE numbered.id = v.id AND v.sort_order IS DISTINCT FROM numbered.n;

-- 5b. Kind from the name, for single-choice groups still marked custom.
UPDATE public.product_option_groups
   SET kind = CASE
     WHEN btrim(name) ~* '^flavou?rs?$' THEN 'flavour'
     WHEN btrim(name) ~* '^(cake )?sizes?$' THEN 'size'
     WHEN btrim(name) ~* '^colou?rs?$' THEN 'colour'
     ELSE kind END
 WHERE kind = 'custom'
   AND type = 'single'
   AND btrim(name) ~* '^(flavou?rs?|(cake )?sizes?|colou?rs?)$';

COMMIT;

-- =====================================================================
-- CHECK (read-only): run after the script above.
-- Expect: both tables with RLS on, 4 policies each, and every existing
-- group listed with its kind and order.
-- =====================================================================
SELECT 'table' AS what, c.relname::text AS item,
       jsonb_build_object('rls', c.relrowsecurity,
                          'policies', (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname)) AS detail
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('option_sets', 'option_set_values')
UNION ALL
SELECT 'group', g.name, jsonb_build_object('kind', g.kind, 'sort_order', g.sort_order,
                                           'type', g.type, 'required', g.required,
                                           'values', (SELECT count(*) FROM public.product_option_values v WHERE v.group_id = g.id))
FROM public.product_option_groups g
ORDER BY 1, 2;
