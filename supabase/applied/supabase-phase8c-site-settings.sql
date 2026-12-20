-- =====================================================================
-- Toke Bakes: Phase 8c-1, public.site_settings (owner runs this)
-- =====================================================================
-- ADDITIVE and re-runnable. It creates one new table with one row, its
-- RLS policies and its two triggers. It does NOT change any existing
-- table, policy, is_admin(), site_metadata, normalize_change_type(),
-- touch_update_signal(), bump_update_signal(), get_update_signal() or the
-- content_version sync. It never deletes data.
--
-- What it holds (owner-editable in the admin "Content" tab):
--   - the flash sale bar: on/off, one line of text, an optional link and
--     an optional end time;
--   - the deals row on/off switch (the row is a VIEW over discounted
--     menu_items, original_price > price; this table holds no product
--     list);
--   - the optional fact row: three short lines.
--
-- Written from the 8c preflight results (owner, 2026-12-14):
--   - site_settings did not exist; is_admin() exists (no arguments).
--   - touch_update_signal() reads TG_ARGV[0] through
--     normalize_change_type() and RETURNs NULL, so it is an AFTER trigger.
--     This table passes 'all' explicitly: the flash bar shows on every
--     page, so a full refresh is right. No new change type is added.
--
-- Run it in the Supabase SQL editor (the whole file at once). Then reload
-- the admin panel; the Content tab reads and saves this row.
-- =====================================================================

BEGIN;

-- 1. The table: exactly one row (id = 1).
CREATE TABLE IF NOT EXISTS public.site_settings (
  id                 smallint    PRIMARY KEY DEFAULT 1,
  flash_bar_enabled  boolean     NOT NULL DEFAULT false,
  flash_bar_text     text,
  flash_bar_link     text,
  flash_bar_ends_at  timestamptz,
  deals_row_enabled  boolean     NOT NULL DEFAULT false,
  fact_delivery      text,
  fact_notice        text,
  fact_how_to_order  text,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_settings_single_row CHECK (id = 1),
  CONSTRAINT site_settings_flash_text_len
    CHECK (flash_bar_text IS NULL OR char_length(flash_bar_text) <= 160),
  -- https://..., a site path (/order.html) or a bare page
  -- (index.html?view=specials). No http:, javascript:, data: or //host.
  CONSTRAINT site_settings_flash_link_format
    CHECK (
      flash_bar_link IS NULL
      OR (
        char_length(flash_bar_link) <= 500
        AND flash_bar_link ~ '^(https://[^/[:space:]][^[:space:]]*|/[^/[:space:]][^[:space:]]*|[A-Za-z0-9_-]+\.html([?#][^[:space:]]*)?)$'
      )
    ),
  CONSTRAINT site_settings_fact_delivery_len
    CHECK (fact_delivery IS NULL OR char_length(fact_delivery) <= 80),
  CONSTRAINT site_settings_fact_notice_len
    CHECK (fact_notice IS NULL OR char_length(fact_notice) <= 80),
  CONSTRAINT site_settings_fact_how_len
    CHECK (fact_how_to_order IS NULL OR char_length(fact_how_to_order) <= 80)
);

COMMENT ON TABLE public.site_settings IS
  'Owner-editable site text and switches (Phase 8c). One row, id = 1. Holds no product list: the deals row is a view over menu_items where original_price > price.';
COMMENT ON COLUMN public.site_settings.flash_bar_ends_at IS
  'Hides the flash sale bar after this time. It ONLY hides the bar: it never expires a discount or the deals row. A discount stays on its product until the owner clears menu_items.original_price. Do not wire discount auto-expiry from this column.';
COMMENT ON COLUMN public.site_settings.deals_row_enabled IS
  'Shows the storefront deals row (discounted menu_items). Off hides only the row; discounted products keep their was/now pricing.';

-- 2. The single row. Inserted before the triggers exist, so the first run
--    does not bump the content version on its own.
INSERT INTO public.site_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 3. RLS: anyone can read; only an admin can insert or update. No DELETE
--    policy, so nobody can delete the row through the API.
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS site_settings_public_read ON public.site_settings;
CREATE POLICY site_settings_public_read
  ON public.site_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS site_settings_admin_insert ON public.site_settings;
CREATE POLICY site_settings_admin_insert
  ON public.site_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS site_settings_admin_update ON public.site_settings;
CREATE POLICY site_settings_admin_update
  ON public.site_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Table privileges (Supabase usually grants these by default; explicit so
-- the table works either way). RLS above still decides which rows.
GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON public.site_settings TO authenticated;

-- 4. Triggers, using the existing shared functions (not changed here).
DROP TRIGGER IF EXISTS set_updated_at_site_settings ON public.site_settings;
CREATE TRIGGER set_updated_at_site_settings
  BEFORE UPDATE ON public.site_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_site_settings_update_signal ON public.site_settings;
CREATE TRIGGER trg_site_settings_update_signal
  AFTER INSERT OR UPDATE ON public.site_settings
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.touch_update_signal('all');

COMMIT;

-- 5. Tell PostgREST about the new table.
NOTIFY pgrst, 'reload schema';


-- ---------------------------------------------------------------------
-- Read-only checks after the run (optional; run one at a time)
-- ---------------------------------------------------------------------
-- SELECT * FROM public.site_settings;                -- one row, id 1
-- SELECT polname, polcmd FROM pg_policy
--  WHERE polrelid = 'public.site_settings'::regclass; -- 3 policies
-- SELECT tgname FROM pg_trigger
--  WHERE tgrelid = 'public.site_settings'::regclass AND NOT tgisinternal;
