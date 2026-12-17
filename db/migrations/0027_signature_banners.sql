-- 0027: the Signature collection, twenty original banners made for TOGETHER.
-- The images ship with the app in public/assets/shop/banners/ (originals plus
-- smaller copies in sizes/ for phones). An item points at its image through
-- design.src with the "image" preset, so no uploaded asset is needed. Prices
-- follow the shop's rarity tiers; the owner can change them in the console.
-- Nothing here touches existing items, purchases or equipped cosmetics.

insert into public.shop_collections (slug, name, description, kind, status, starts_at, ends_at, sort_order) values
  ('signature', 'Signature', 'Twenty original banners made for TOGETHER.', 'standard', 'active', null, null, 1)
on conflict (slug) do nothing;

insert into public.shop_items (slug, kind, name, description, rarity, price_coins, plan_required, collection_id, design, featured, status, sort_order)
select v.slug, 'banner', v.name, v.description, v.rarity, v.price, 'free', c.id, v.design::jsonb, v.featured, 'active', v.sort
  from (values
  ('art-obsidian-atrium', 'Obsidian Atrium', 'Black glass and warm light in a quiet hall.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_01.webp","tone":"dark"}', false, 601),
  ('art-violet-tidal', 'Violet Tidal', 'A violet galaxy rolling in like a tide.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_02.webp","tone":"dark"}', true, 602),
  ('art-afterhours-circuit', 'Afterhours Circuit', 'Neon streets after midnight.', 'legendary', 1500, '{"preset":"image","src":"/assets/shop/banners/banner_03.webp","tone":"dark"}', false, 603),
  ('art-refracted-silence', 'Refracted Silence', 'Light bending through clear glass forms.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_04.webp","tone":"light"}', false, 604),
  ('art-aurum-drift', 'Aurum Drift', 'Gold haze drifting through still air.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_05.webp","tone":"dark"}', true, 605),
  ('art-quiet-monolith', 'Quiet Monolith', 'Black and white, nothing extra.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_06.webp","tone":"dark"}', false, 606),
  ('art-verdant-pulse', 'Verdant Pulse', 'Green energy running through the dark.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_07.webp","tone":"dark"}', false, 607),
  ('art-crimson-horizon', 'Crimson Horizon', 'A red sky at the edge of the day.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_08.webp","tone":"dark"}', false, 608),
  ('art-orbital-dawn', 'Orbital Dawn', 'A new day rising over another planet.', 'legendary', 1500, '{"preset":"image","src":"/assets/shop/banners/banner_09.webp","tone":"dark"}', false, 609),
  ('art-blue-resonance', 'Blue Resonance', 'Blue waves of signal and sound.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_10.webp","tone":"dark"}', false, 610),
  ('art-porcelain-metropolis', 'Porcelain Metropolis', 'White towers of a city not built yet.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_11.webp","tone":"light"}', false, 611),
  ('art-mercury-bloom', 'Mercury Bloom', 'Liquid metal opening like a flower.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_12.webp","tone":"dark"}', false, 612),
  ('art-nocturne-stone', 'Nocturne Stone', 'Dark marble with a soft sheen.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_13.webp","tone":"dark"}', false, 613),
  ('art-ultraviolet-lattice', 'Ultraviolet Lattice', 'Ultraviolet lines folding into shapes.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_14.webp","tone":"dark"}', false, 614),
  ('art-kyoto-tomorrow', 'Kyoto Tomorrow', 'Old streets, new lights.', 'legendary', 1500, '{"preset":"image","src":"/assets/shop/banners/banner_15.webp","tone":"dark"}', true, 615),
  ('art-cloudforest-passage', 'Cloudforest Passage', 'Mist moving through a green forest.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_16.webp","tone":"dark"}', false, 616),
  ('art-balanced-tension', 'Balanced Tension', 'Shapes holding each other in balance.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_17.webp","tone":"dark"}', false, 617),
  ('art-photon-engine', 'Photon Engine', 'The glow of a machine at work.', 'epic', 750, '{"preset":"image","src":"/assets/shop/banners/banner_18.webp","tone":"dark"}', false, 618),
  ('art-silver-current', 'Silver Current', 'Chrome currents in cool light.', 'rare', 350, '{"preset":"image","src":"/assets/shop/banners/banner_19.webp","tone":"light"}', false, 619),
  ('art-the-listening-dunes', 'The Listening Dunes', 'Wind-shaped dunes under a strange sky.', 'legendary', 1500, '{"preset":"image","src":"/assets/shop/banners/banner_20.webp","tone":"light"}', true, 620)
  ) as v(slug, name, description, rarity, price, design, featured, sort)
  cross join (select id from public.shop_collections where slug = 'signature') c
on conflict (slug) do nothing;
