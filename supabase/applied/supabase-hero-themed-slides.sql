-- Toke Bakes: five themed hero slides.
-- RUN AFTER the hero-slides code is live (older code shows a placeholder for
-- images/hero/ files).
-- Hides the current slides (is_active = false, nothing deleted or overwritten)
-- and adds five new ones. Safe to run twice.
-- Undo: DELETE FROM public.hero_carousel WHERE id::text LIKE 'c4a05e10-%';
--       then switch the old slides back on in the admin.
BEGIN;

UPDATE public.hero_carousel
   SET is_active = false
 WHERE is_active = true
   AND id::text NOT LIKE 'c4a05e10-%';

INSERT INTO public.hero_carousel
  (id, alt, title, subtitle, cta_text, cta_link, image, width, height, display_order, is_active)
VALUES
  ('c4a05e10-0000-4000-8000-000000000001', 'Three layered dessert glasses with cream and berries',
   'Sweet Season, Sweeter Desserts', 'Layered treats for every gathering, all through the holidays.',
   'Shop desserts', 'index.html?category=desserts', 'images/hero/festive-desktop.webp', 2000, 720, 0, true),
  ('c4a05e10-0000-4000-8000-000000000002', 'Two-tier birthday cake with candles and balloons',
   'Make Their Birthday Unforgettable', 'Celebration cakes baked to order, in the colours they love.',
   'Shop cakes', 'index.html?category=cakes', 'images/hero/birthday-desktop.webp', 2000, 720, 1, true),
  ('c4a05e10-0000-4000-8000-000000000003', 'Three frosted cupcakes with sprinkles',
   'Small Cakes, Big Smiles', 'Swirled, sprinkled and ready to share.',
   'Shop cupcakes', 'index.html?category=cupcakes', 'images/hero/cupcakes-desktop.webp', 2000, 720, 2, true),
  ('c4a05e10-0000-4000-8000-000000000004', 'Meat pies and croissants on a wooden board',
   'Golden, Flaky, Fresh', 'Meat pies, buttery bakes and party bites, baked to order.',
   'Shop pastries', 'index.html?category=pastries', 'images/hero/pastries-desktop.webp', 2000, 720, 3, true),
  ('c4a05e10-0000-4000-8000-000000000005', 'Wrapped gift boxes with a discount tag',
   'Treat Yourself for Less', 'Our best prices on bundles and favourites.',
   'See the deals', 'index.html?view=specials', 'images/hero/deals-desktop.webp', 2000, 720, 4, true)
ON CONFLICT (id) DO NOTHING;

COMMIT;

SELECT display_order, is_active, title, cta_link FROM public.hero_carousel ORDER BY is_active DESC, display_order;
