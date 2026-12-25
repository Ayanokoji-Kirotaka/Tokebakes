-- =====================================================================
-- Toke Bakes: categories as records + header menu (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable (one transaction). It creates two tables, adds
-- one nullable column to menu_items and one to site_settings, and fills
-- them from the existing data. It does NOT change any existing policy,
-- is_admin(), site_metadata, normalize_change_type(), touch_update_signal(),
-- bump_update_signal(), get_update_signal() or the content_version sync,
-- and it deletes nothing. menu_items.category (text) stays; the admin keeps
-- it filled with the product's main category name.
--
-- What it adds:
--   public.categories          id, name, slug (unique, lowercase, used in
--                              index.html?category=<slug>), sort_order,
--                              description, created_at, updated_at.
--   public.product_categories  (menu_item_id, category_id): a product can
--                              be in many categories.
--   menu_items.main_category_id  the one category shown on the card and the
--                              breadcrumb (NULL allowed).
--   site_settings.nav_menu     the header / phone menu as one ordered list:
--     {"v":1,"items":[{"type":"deals","visible":true},
--                     {"type":"category","id":"<uuid>","visible":true},
--                     {"type":"link","label":"About","href":"about.html",
--                      "visible":false}]}
--
-- Access: anyone reads categories and product_categories; only is_admin()
-- inserts, updates or deletes (the site_settings pattern). nav_menu is
-- covered by the existing site_settings policies.
--
-- Content sync: a change to either new table fires the existing
-- touch_update_signal('menu'), so open pages reload products and
-- categories; nav_menu changes fire the existing site_settings trigger
-- ('all').
--
-- Backfill (only products with no category links yet and no main
-- category, so a re-run never makes a second category from a renamed text):
--   1. One category per distinct category text, slug = the key the site
--      folds it to today (lowercase, spaces collapsed), so old
--      ?category=cakes links keep working. Name: "birthday-cakes" ->
--      "Birthday Cakes" (the site's label rule). Order: today's order
--      (most available products first, then name).
--      Products whose category text is NULL, empty or only spaces are
--      SKIPPED: no category is made for them, they get no link and no main
--      category. The admin Categories tab lists them under "Products
--      without a category" to assign by hand.
--   2. Each product gets its category as main category and as a link.
--   3. Saved home page rows (home_sections) "category:<slug>" keys become
--      "category:<category id>".
--   4. nav_menu, only if not set yet: Deals, then every category with an
--      available product, in order, all shown.
--
-- When: AFTER the new site code is pushed and live. The new storefront
-- and admin work before it (they fall back to the category text). The old
-- code with this run would lose the saved home row layout (the keys become
-- ids) and the old product form would not keep the links up to date.
-- Run it in the Supabase SQL editor (the whole file at once).
-- =====================================================================

BEGIN;

-- 1. Tables and columns ------------------------------------------------

CREATE TABLE IF NOT EXISTS public.categories (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL,
  slug        text        NOT NULL,
  sort_order  integer     NOT NULL DEFAULT 0,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categories_slug_key UNIQUE (slug),
  CONSTRAINT categories_name_len
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  -- Lowercase, trimmed, no double spaces. Slugs made in the admin are
  -- a-z0-9 and hyphens; backfilled ones keep today's folded key, which may
  -- hold a single space ("pastry boxes").
  CONSTRAINT categories_slug_format
    CHECK (
      slug = lower(slug)
      AND slug = btrim(slug)
      AND char_length(slug) BETWEEN 1 AND 80
      AND slug !~ '\s\s'
    ),
  CONSTRAINT categories_description_len
    CHECK (description IS NULL OR char_length(description) <= 300)
);

COMMENT ON TABLE public.categories IS
  'Shop categories (admin Categories tab). slug is the ?category= value; renaming keeps it.';

CREATE TABLE IF NOT EXISTS public.product_categories (
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  category_id  uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  PRIMARY KEY (menu_item_id, category_id)
);

CREATE INDEX IF NOT EXISTS product_categories_category_id_idx
  ON public.product_categories (category_id);

COMMENT ON TABLE public.product_categories IS
  'Which categories each product is in (many per product).';

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS main_category_id uuid
  REFERENCES public.categories(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS menu_items_main_category_id_idx
  ON public.menu_items (main_category_id);

COMMENT ON COLUMN public.menu_items.main_category_id IS
  'The category shown on the product card and breadcrumb. menu_items.category keeps its name.';

-- home_sections comes from supabase-home-sections.sql (already run); this
-- only guards the backfill below if it ever hadn't been.
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS home_sections jsonb;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS nav_menu jsonb;

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_nav_menu_shape;
ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_nav_menu_shape
  CHECK (
    nav_menu IS NULL
    OR (
      jsonb_typeof(nav_menu) = 'object'
      AND octet_length(nav_menu::text) <= 16384
    )
  );

COMMENT ON COLUMN public.site_settings.nav_menu IS
  'Header and phone menu (admin Menu tab): ordered items of type deals, category (id) or link (label + internal href), each with visible. NULL = automatic menu.';

-- 2. RLS -----------------------------------------------------------------

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS categories_public_read ON public.categories;
CREATE POLICY categories_public_read
  ON public.categories FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS categories_admin_insert ON public.categories;
CREATE POLICY categories_admin_insert
  ON public.categories FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS categories_admin_update ON public.categories;
CREATE POLICY categories_admin_update
  ON public.categories FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS categories_admin_delete ON public.categories;
CREATE POLICY categories_admin_delete
  ON public.categories FOR DELETE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS product_categories_public_read ON public.product_categories;
CREATE POLICY product_categories_public_read
  ON public.product_categories FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS product_categories_admin_insert ON public.product_categories;
CREATE POLICY product_categories_admin_insert
  ON public.product_categories FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_categories_admin_update ON public.product_categories;
CREATE POLICY product_categories_admin_update
  ON public.product_categories FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_categories_admin_delete ON public.product_categories;
CREATE POLICY product_categories_admin_delete
  ON public.product_categories FOR DELETE TO authenticated
  USING (public.is_admin());

GRANT SELECT ON public.categories, public.product_categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.categories, public.product_categories TO authenticated;

-- 3. Triggers (existing shared functions, not changed here) --------------

DROP TRIGGER IF EXISTS set_updated_at_categories ON public.categories;
CREATE TRIGGER set_updated_at_categories
  BEFORE UPDATE ON public.categories
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_categories_update_signal ON public.categories;
CREATE TRIGGER trg_categories_update_signal
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.touch_update_signal('menu');

DROP TRIGGER IF EXISTS trg_product_categories_update_signal ON public.product_categories;
CREATE TRIGGER trg_product_categories_update_signal
  AFTER INSERT OR UPDATE OR DELETE ON public.product_categories
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.touch_update_signal('menu');

-- 4. Backfill ---------------------------------------------------------------

-- 4a. One category per distinct folded category text (products not yet
--     linked; NULL / empty / spaces-only text skipped).
WITH src AS (
  SELECT
    m.is_available,
    btrim(m.category) AS raw,
    left(lower(regexp_replace(btrim(m.category), '\s+', ' ', 'g')), 80) AS slug
  FROM public.menu_items m
  WHERE m.category IS NOT NULL
    AND btrim(m.category) <> ''
    AND m.main_category_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.product_categories pc WHERE pc.menu_item_id = m.id
    )
),
grouped AS (
  SELECT
    btrim(slug) AS slug,
    mode() WITHIN GROUP (ORDER BY raw) AS raw,
    count(*) FILTER (WHERE is_available IS TRUE) AS available
  FROM src
  GROUP BY btrim(slug)
),
labelled AS (
  SELECT
    g.slug,
    g.available,
    left(
      coalesce(
        (
          SELECT string_agg(upper(left(t.w, 1)) || substr(t.w, 2), ' ' ORDER BY t.ord)
          FROM regexp_split_to_table(
                 btrim(regexp_replace(g.raw, '[-_]+', ' ', 'g')), '\s+'
               ) WITH ORDINALITY AS t(w, ord)
          WHERE t.w <> ''
        ),
        g.slug
      ),
      50
    ) AS name
  FROM grouped g
  WHERE g.slug <> ''
),
ranked AS (
  SELECT
    slug,
    name,
    row_number() OVER (ORDER BY available DESC, lower(name), slug) AS rn
  FROM labelled
)
INSERT INTO public.categories (name, slug, sort_order)
SELECT
  r.name,
  r.slug,
  (SELECT coalesce(max(c.sort_order), 0) FROM public.categories c) + r.rn * 10
FROM ranked r
ON CONFLICT (slug) DO NOTHING;

-- 4b. Main category for each such product.
UPDATE public.menu_items m
SET main_category_id = c.id
FROM public.categories c
WHERE m.main_category_id IS NULL
  AND m.category IS NOT NULL
  AND btrim(m.category) <> ''
  AND c.slug = btrim(left(lower(regexp_replace(btrim(m.category), '\s+', ' ', 'g')), 80))
  AND NOT EXISTS (
    SELECT 1 FROM public.product_categories pc WHERE pc.menu_item_id = m.id
  );

-- 4c. ... and the matching link (products that have a main but no links).
INSERT INTO public.product_categories (menu_item_id, category_id)
SELECT m.id, m.main_category_id
FROM public.menu_items m
WHERE m.main_category_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.product_categories pc WHERE pc.menu_item_id = m.id
  )
ON CONFLICT DO NOTHING;

-- 4d. Saved home rows: "category:<slug>" -> "category:<id>".
UPDATE public.site_settings s
SET home_sections = jsonb_set(
  s.home_sections,
  '{sections}',
  (
    SELECT coalesce(
      jsonb_agg(
        CASE
          WHEN c.id IS NOT NULL
            THEN jsonb_set(e.sec, '{key}', to_jsonb('category:' || c.id::text))
          ELSE e.sec
        END
        ORDER BY e.ord
      ),
      '[]'::jsonb
    )
    FROM jsonb_array_elements(s.home_sections -> 'sections')
         WITH ORDINALITY AS e(sec, ord)
    LEFT JOIN public.categories c
      ON jsonb_typeof(e.sec) = 'object'
     AND (e.sec ->> 'key') LIKE 'category:%'
     AND c.slug = substr(e.sec ->> 'key', 10)
  )
)
WHERE s.id = 1
  AND jsonb_typeof(s.home_sections -> 'sections') = 'array'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(s.home_sections -> 'sections') AS x(sec)
    JOIN public.categories c
      ON jsonb_typeof(x.sec) = 'object'
     AND (x.sec ->> 'key') LIKE 'category:%'
     AND c.slug = substr(x.sec ->> 'key', 10)
  );

-- 4e. Header menu, only if not set yet: Deals + categories with an
--     available product, in order.
UPDATE public.site_settings s
SET nav_menu = jsonb_build_object(
  'v', 1,
  'items',
  jsonb_build_array(jsonb_build_object('type', 'deals', 'visible', true))
  || coalesce(
    (
      SELECT jsonb_agg(
        jsonb_build_object('type', 'category', 'id', c.id::text, 'visible', true)
        ORDER BY c.sort_order, lower(c.name), c.slug
      )
      FROM public.categories c
      WHERE EXISTS (
        SELECT 1
        FROM public.product_categories pc
        JOIN public.menu_items m ON m.id = pc.menu_item_id
        WHERE pc.category_id = c.id AND m.is_available IS TRUE
      )
    ),
    '[]'::jsonb
  )
)
WHERE s.id = 1
  AND s.nav_menu IS NULL;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Read-only checks after the run (optional; one at a time)
-- ---------------------------------------------------------------------
-- SELECT name, slug, sort_order FROM public.categories ORDER BY sort_order;
-- SELECT c.name, count(pc.menu_item_id) AS products
--   FROM public.categories c
--   LEFT JOIN public.product_categories pc ON pc.category_id = c.id
--  GROUP BY c.name ORDER BY c.name;
-- Products left without a category (assign them in the admin):
-- SELECT id, title, category FROM public.menu_items m
--  WHERE NOT EXISTS (SELECT 1 FROM public.product_categories pc
--                     WHERE pc.menu_item_id = m.id);
-- SELECT nav_menu, home_sections FROM public.site_settings WHERE id = 1;
-- SELECT polname, polcmd FROM pg_policy
--  WHERE polrelid IN ('public.categories'::regclass,
--                     'public.product_categories'::regclass);
