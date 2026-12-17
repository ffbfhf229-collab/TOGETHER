# Shop artwork: where it lives and what is missing

## Banners: 20 of 20 in place

| What | Where |
| --- | --- |
| Full size (2172 px wide, WebP) | `public/assets/shop/banners/banner_01.webp` … `banner_20.webp` |
| Smaller sizes for phones and tiles | `public/assets/shop/banners/sizes/banner_NN-640.webp`, `banner_NN-1280.webp` |
| Source files | `03_ASSETS/TOGETHER_SHOP_PREMIUM/TOGETHER_BANNERS` |
| Shop items | migration `db/migrations/0027_signature_banners.sql` (collection `signature`, 20 items, 350 / 750 / 1500 Coins) |

Each banner is its own product. Its `design` is
`{"preset":"image","src":"/assets/shop/banners/banner_NN.webp","tone":"…"}`; `libraryArt()` in
`src/lib/shop.ts` turns that into a `srcSet` (640w, 1280w, 2172w), so a phone downloads the 640 px
file and a 1440 px screen the 1280 px one.

## Avatar frames: 0 of 20. The artwork was not supplied

`public/assets/shop/avatar-frames/` exists and is empty. The only avatar folder that was supplied,
`03_ASSETS/TOGETHER_SHOP_PREMIUM/TOGETHER_AVATARS`, holds 20 **avatar portraits**, not frames: they
are opaque pictures of characters, with no transparent centre for the member's own photo. Under the
brief's rules ("do not generate or add any new avatar artwork or avatar-image products", no CSS
stand-ins), they were not turned into frames, and no frame was drawn in code.

The shop already sells, previews, equips and removes avatar frames: `CosmeticArt` and `AvatarArt`
(`src/components/cosmetics/`) draw a frame as a transparent overlay at 1.6× the avatar size, on the
profile, the feed, chats and the shop. The only thing missing is the 20 image files.

### Adding the 20 frames when the artwork exists

1. Export each frame as a **transparent** WebP or PNG, square, at least 512 × 512 px, with the avatar
   area left fully transparent in the middle (about 62 % of the width, since the frame is drawn at
   1.6× the avatar).
2. Save them as `public/assets/shop/avatar-frames/frame_01.webp` … `frame_20.webp`.
3. Add the products in one of two ways:
   - **A migration** modelled on `0027_signature_banners.sql`, with `kind = 'avatar_frame'` and
     `design = {"preset":"image","src":"/assets/shop/avatar-frames/frame_NN.webp"}`. `libraryArt()`
     already accepts that folder (WebP or PNG). Back up the database first (`npm run db:backup`).
     Items made this way show in the admin console as "TOGETHER artwork" and can be edited there.
   - **Or the admin console** → Economy → Shop → New item, kind *Avatar frame*, art source *Upload*.
     This stores the file in the app's media storage instead of `public/`. The console cannot pick
     a file from `public/assets/shop/` for a new item.
