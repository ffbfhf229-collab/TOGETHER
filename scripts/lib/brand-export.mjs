// Reproducible sRGB exports from the one vector source.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { brandSvg, BRAND_COLORS, BACK_PATH, FRONT_PATH } from '../../src/lib/brand-mark.mjs';
import { adminSvg } from '../../src/lib/admin-mark.mjs';

export async function exportBrand(root) {
  const output = [];
  async function write(file, value) {
    const target = path.join(root, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, value);
    output.push(file);
  }
  async function png(file, svg, size, opaque = true) {
    const image = sharp(Buffer.from(svg)).resize(size, size).toColourspace('srgb');
    if (opaque) image.removeAlpha();
    await write(file, await image.png().toBuffer());
  }
  /** Small frames zoom in on the ring; the tile has soft corners because Windows does not mask icons. */
  async function ico(draw) {
    const sizes = [16, 24, 32, 48, 64, 128, 256];
    const images = await Promise.all(sizes.map(size => sharp(Buffer.from(draw({ rounded: true, scale: size <= 48 ? 1.36 : 1.18 }))).resize(size).png().toBuffer()));
    const header = Buffer.alloc(6 + sizes.length * 16);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(sizes.length, 4);
    let offset = header.length;
    images.forEach((image, i) => {
      const entry = 6 + i * 16, size = sizes[i];
      header.writeUInt8(size === 256 ? 0 : size, entry);
      header.writeUInt8(size === 256 ? 0 : size, entry + 1);
      header.writeUInt16LE(1, entry + 4);
      header.writeUInt16LE(32, entry + 6);
      header.writeUInt32LE(image.length, entry + 8);
      header.writeUInt32LE(offset, entry + 12);
      offset += image.length;
    });
    return Buffer.concat([header, ...images]);
  }

  const variants = {
    original: {},
    minimal: { mono: true },
    dark: { background: BRAND_COLORS.ink },
    light: { background: BRAND_COLORS.mist, front: BRAND_COLORS.violet, back: '#a383f7' },
    gradient: { background: '#2b0a86', back: '#a67cff' },
    planet: { background: '#0b1f4d', back: '#86b6ff' },
  };
  // The keys are what members have saved; every one shows the same ring.
  for (const [name, options] of Object.entries(variants)) {
    const svg = brandSvg(options);
    await write(`public/icons/app-${name}.svg`, svg);
    for (const size of [192, 512]) await png(`public/icons/app-${name}-${size}.png`, svg, size);
    await png(`public/icons/app-${name}-maskable-512.png`, svg, 512);
  }
  const main = brandSvg(), admin = adminSvg();
  const tab = brandSvg({ rounded: true, scale: 1.36 });
  await write('public/brand/icon-master.svg', main);
  await write('src/app/icon.svg', tab);
  await png('public/brand/icon-master.png', main, 1024);
  await write('src/app/favicon.ico', await ico(brandSvg));
  await png('src/app/apple-icon.png', main, 180);
  await png('desktop/build/icon.png', main, 1024);
  await write('desktop/build/icon.ico', await ico(brandSvg));
  await write('together-admin/public/icon.svg', adminSvg({ rounded: true, scale: 1.36 }));
  await write('together-admin/public/favicon.ico', await ico(adminSvg));
  await png('dashboard-admin/build/icon.png', admin, 1024);
  await write('dashboard-admin/build/icon.ico', await ico(adminSvg));
  await write('public/brand/mark-white.svg', brandSvg({ background: '', mono: true, tight: true }));
  await write('public/brand/mark-ink.svg', brandSvg({ background: '', front: BRAND_COLORS.ink, mono: true, tight: true }));
  const symbol = brandSvg({ background: '', front: BRAND_COLORS.violet, back: '#b693fb', tight: true });
  await write('public/brand/together-mark.svg', symbol);
  await write('public/brand/together-mark-dark.svg', brandSvg({ background: '', tight: true }));
  await png('public/brand/symbol-transparent.png', symbol, 1024, false);

  // Android: 108dp layers, foreground inside the central 66dp circle.
  await png('android/app/src/main/res/drawable/brand.png', brandSvg({ background: '', scale: 0.78 }), 432, false);
  await write('android/app/src/main/res/values/icon_colors.xml', `<resources><color name="launcher_background">${BRAND_COLORS.violet}</color></resources>\n`);
  const vector = (mono) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="1024" android:viewportHeight="1024"><group android:scaleX="0.78" android:scaleY="0.78" android:pivotX="512" android:pivotY="512"><path android:fillColor="${mono ? BRAND_COLORS.white : BRAND_COLORS.lilac}" android:pathData="${BACK_PATH}"/><path android:fillColor="${BRAND_COLORS.white}" android:pathData="${FRONT_PATH}"/></group></vector>\n`;
  await write('android/app/src/main/res/drawable/brand_foreground.xml', vector(false));
  await write('android/app/src/main/res/drawable/brand_monochrome.xml', vector(true));
  await write('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/launcher_background"/><foreground android:drawable="@drawable/brand_foreground"/></adaptive-icon>\n');
  await write('android/app/src/main/res/mipmap-anydpi-v33/ic_launcher.xml', '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/launcher_background"/><foreground android:drawable="@drawable/brand_foreground"/><monochrome android:drawable="@drawable/brand_monochrome"/></adaptive-icon>\n');

  for (const size of [16, 32, 64, 128, 256, 512, 1024]) await png(`docs/brand/together-ring/exports/together-${size}.png`, main, size);
  await write('docs/brand/together-ring/exports/together-master.svg', main);
  await write('docs/brand/together-ring/exports/together-symbol.svg', symbol);
  await png('docs/brand/together-ring/exports/together-symbol-transparent-1024.png', symbol, 1024, false);
  await png('docs/brand/together-ring/exports/together-monochrome-1024.png', brandSvg({ mono: true }), 1024);
  await png('docs/brand/together-ring/exports/app-store-1024.png', main, 1024);
  await png('docs/brand/together-ring/exports/google-play-512.png', main, 512);
  await write('docs/brand/together-ring/asset-inventory.json', JSON.stringify(output, null, 2));
  return output;
}
