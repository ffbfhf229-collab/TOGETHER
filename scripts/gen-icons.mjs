#!/usr/bin/env node
// Renders the app icon variants (public/icons/app-*.svg) to the PNG sizes
// that browsers need to install TOGETHER as an app. Run after changing an icon:
//   node scripts/gen-icons.mjs
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const dir = path.join(import.meta.dirname, "..", "public", "icons");
for (const file of fs.readdirSync(dir).filter((f) => /^app-[a-z]+\.svg$/.test(f))) {
  const svg = fs.readFileSync(path.join(dir, file));
  for (const size of [192, 512]) {
    const out = path.join(dir, file.replace(".svg", `-${size}.png`));
    await sharp(svg, { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(out);
  }
  console.log("✓", file);
}
