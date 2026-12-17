# TOGETHER ring: the current identity

This is the icon in use everywhere. It is a violet tile with two interlocking
swooshes: a white front stroke and a lilac back stroke. The owner supplied it as
the real TOGETHER icon (`source-icon.webp`). The folders next to this one
(`v2-concepts` … `v5-new-identity`, `connection-circle`) are earlier explorations
and are not used.

## Source of truth

- `src/lib/brand-mark.mjs`: the vector mark, traced from `source-icon.webp`. It
  holds both stroke paths and the colours: violet `#5a14fb`, lilac `#dac1fc`,
  white, ink `#14161a` and mist `#f6f7f8`.
- `src/lib/admin-mark.mjs`: the owner-console variant (the same mark on an ink
  tile), so the private console is never confused with the member app.

Never edit generated files by hand. Change the mark, then regenerate:

```powershell
node scripts/gen-icons.mjs
node scripts/validate-brand.mjs
```

## What is generated

`scripts/lib/brand-export.mjs` writes every file and lists them in
`asset-inventory.json`:

- Web and PWA: `src/app/icon.svg`, `src/app/favicon.ico`,
  `src/app/apple-icon.png`, `public/brand/*`, and the `public/icons/*` manifest
  icons, maskable ones included.
- Member desktop app: `desktop/build/icon.ico` and `icon.png`. Electron-builder
  embeds them in `TOGETHER.exe` and `TOGETHER-Setup.exe`.
- Owner console: `together-admin/public/icon.svg` and `favicon.ico`. The desktop
  build embeds `dashboard-admin/build/icon.ico` and `icon.png` in
  `TOGETHER-ADMIN.exe` and `TOGETHER-ADMIN-Setup.exe`.
- Android launcher layers under `android/app/src/main/res/`.
- Store and press sizes in `exports/`: 16–1024 px PNGs, the master and symbol
  SVGs, a monochrome version, and the App Store (1024) and Google Play (512)
  icons.

`validate-brand.mjs` checks the shipped files against the mark: pixel sizes,
opaque sRGB store artwork, and that the master and tab SVGs match `brand-mark.mjs`
exactly.
