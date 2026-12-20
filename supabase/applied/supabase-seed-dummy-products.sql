-- =====================================================================
-- Toke Bakes: SEED DATA, 12 dummy products (delete before launch)
-- =====================================================================
-- ADDITIVE ONLY. Inserts 12 placeholder products into public.menu_items so
-- the card redesign and the search work can be judged against a realistic
-- grid of about 20 products. It doesn't change or delete any existing row,
-- any RLS policy, is_admin(), site_metadata or the content_version sync.
--
-- SEED MARKER: every row's id starts with 5eed5eed- (ids
-- 5eed5eed-0000-4000-8000-000000000001 to ...012). No real product has
-- such an id. Deliberately NOT marked with a tag: tags feed search and the
-- "related products" list, so a seed tag would show up in search and tie
-- all the seed products to each other.
--
-- REMOVE: supabase-seed-dummy-products-delete.sql deletes exactly these 12
-- ids and nothing else. Run it before launch (REFACTOR_PLAN, "Seed
-- products").
--
-- Safe to run more than once: ON CONFLICT (id) DO NOTHING.
-- Run in the Supabase SQL editor (the editor's role bypasses RLS; the
-- storefront's anon key can't write menu_items).
--
-- Spread (live on 2026-12-20 before seeding: pastries 3, cakes 2,
-- cupcakes 1, desserts 1; 4 discounted):
--   cakes +3 -> 5, cupcakes +3 -> 4, desserts +4 -> 5, pastries +2 -> 5;
--   19 products in all. Deals: +4 discounted -> 8.
-- Variety on purpose:
--   names:     "Oreo", "Meat Pie" ... up to 60+ characters
--   prices:    NGN 1,000 to NGN 85,000
--   discounts: 4 with original_price > price, 8 without
--   notice:    5 with lead_time_days (1 to 7), 7 without
--   text:      some empty descriptions, some one-liners, one long
--   calories:  some set, some NULL
-- No images: image = '' (the card shows its generated placeholder).
-- =====================================================================

-- Preflight (read-only, optional). Lists menu_items columns that must have
-- a value and have no default. Each must be in the INSERT column list below;
-- if another shows up, stop and report it instead of running the insert.
-- SELECT column_name, data_type
--   FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'menu_items'
--    AND is_nullable = 'NO' AND column_default IS NULL;

WITH seed (
  n, id, title, description, price, original_price, category, tags,
  calories, lead_time_days
) AS (
  VALUES
  -- cakes
  (1, '5eed5eed-0000-4000-8000-000000000001'::uuid,
   'Red Velvet',
   'Classic red velvet sponge with cream cheese frosting.',
   18500::numeric, NULL::numeric, 'cakes',
   ARRAY['red velvet', 'birthday', 'classic']::text[],
   390, 2),
  (2, '5eed5eed-0000-4000-8000-000000000002'::uuid,
   'Three-Tier Buttercream Celebration Cake with Fresh Flowers',
   'Three tiers of vanilla, chocolate and red velvet sponge, finished in smooth Swiss meringue buttercream and dressed with seasonal fresh flowers. Serves around 60 guests. Colours and flavours can be changed when you order; tell us the date and the theme.',
   85000::numeric, 95000::numeric, 'cakes',
   ARRAY['wedding', 'celebration', 'custom']::text[],
   NULL::integer, 7),
  (3, '5eed5eed-0000-4000-8000-000000000003'::uuid,
   'Lemon Drizzle Loaf',
   '',
   6500::numeric, NULL::numeric, 'cakes',
   ARRAY['lemon', 'loaf']::text[],
   NULL::integer, NULL::integer),
  -- cupcakes
  (4, '5eed5eed-0000-4000-8000-000000000004'::uuid,
   'Oreo',
   'Chocolate cupcake, cookies-and-cream frosting.',
   1200::numeric, NULL::numeric, 'cupcakes',
   ARRAY['chocolate', 'cookies']::text[],
   260, NULL::integer),
  (5, '5eed5eed-0000-4000-8000-000000000005'::uuid,
   'Red Velvet Cupcakes, Box of Six with Cream Cheese Frosting',
   'Six red velvet cupcakes in a gift box.',
   9000::numeric, 10500::numeric, 'cupcakes',
   ARRAY['red velvet', 'gift', 'box']::text[],
   NULL::integer, 1),
  (6, '5eed5eed-0000-4000-8000-000000000006'::uuid,
   'Custom Logo Cupcakes (Dozen)',
   'Twelve vanilla cupcakes topped with your logo printed on edible paper.',
   24000::numeric, NULL::numeric, 'cupcakes',
   ARRAY['custom', 'corporate', 'vanilla']::text[],
   NULL::integer, 3),
  -- desserts
  (7, '5eed5eed-0000-4000-8000-000000000007'::uuid,
   'Tiramisu Cup',
   'Coffee-soaked sponge, mascarpone cream, cocoa.',
   4500::numeric, 5500::numeric, 'desserts',
   ARRAY['coffee', 'creamy']::text[],
   340, NULL::integer),
  (8, '5eed5eed-0000-4000-8000-000000000008'::uuid,
   'Banana Pudding',
   '',
   3800::numeric, NULL::numeric, 'desserts',
   ARRAY['banana', 'creamy']::text[],
   NULL::integer, NULL::integer),
  (9, '5eed5eed-0000-4000-8000-000000000009'::uuid,
   'Chocolate Lava Cake with Vanilla Bean Ice Cream and Salted Caramel',
   'Warm chocolate cake with a molten centre, served with ice cream.',
   7200::numeric, NULL::numeric, 'desserts',
   ARRAY['chocolate', 'warm', 'caramel']::text[],
   520, NULL::integer),
  (10, '5eed5eed-0000-4000-8000-000000000010'::uuid,
   'Parfait',
   'Yoghurt, granola and fresh fruit.',
   2500::numeric, 3000::numeric, 'desserts',
   ARRAY['fruit', 'light']::text[],
   210, NULL::integer),
  -- pastries
  (11, '5eed5eed-0000-4000-8000-000000000011'::uuid,
   'Meat Pie',
   'Buttery shortcrust filled with minced beef, potato and carrot.',
   1000::numeric, NULL::numeric, 'pastries',
   ARRAY['savoury', 'snack']::text[],
   NULL::integer, NULL::integer),
  (12, '5eed5eed-0000-4000-8000-000000000012'::uuid,
   'Small Chops Party Platter (50 Pieces)',
   'Puff-puff, samosas, spring rolls and peppered chicken for parties and office events.',
   35000::numeric, NULL::numeric, 'pastries',
   ARRAY['party', 'savoury', 'platter']::text[],
   NULL::integer, 2)
)
INSERT INTO public.menu_items (
  id,
  title,
  description,
  price,
  original_price,
  image,
  category,
  tags,
  is_available,
  display_order,
  calories,
  lead_time_days
)
SELECT
  s.id,
  s.title,
  s.description,
  s.price,
  s.original_price,
  '',
  s.category,
  s.tags,
  TRUE,
  -- After every existing product, in the order above.
  (SELECT COALESCE(MAX(m.display_order), 0) FROM public.menu_items m) + s.n,
  s.calories,
  s.lead_time_days
FROM seed s
ON CONFLICT (id) DO NOTHING;

-- Check (read-only): the 12 seed rows, then the count per category.
-- SELECT id, title, category, price, original_price, lead_time_days
--   FROM public.menu_items
--  WHERE id::text LIKE '5eed5eed-%'
--  ORDER BY display_order;
-- SELECT category, count(*) AS products,
--        count(*) FILTER (WHERE original_price > price) AS discounted
--   FROM public.menu_items
--  WHERE is_available
--  GROUP BY category ORDER BY category;
