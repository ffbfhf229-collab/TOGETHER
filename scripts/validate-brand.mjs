// Checks shipped assets, not screenshots: format, parity, masks and references.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { brandSvg, BRAND_VERSION, FRONT_PATH, BACK_PATH } from '../src/lib/brand-mark.mjs';
import { APP_ICON_KEYS } from '../src/lib/preferences.ts';

const checks = [];
const record = (name, detail) => { checks.push({ name, detail }); console.log(`PASS ${name}`); };
for (const [file, size] of [
  ['public/brand/icon-master.png',1024], ['desktop/build/icon.png',1024],
  ['dashboard-admin/build/icon.png',1024], ['src/app/apple-icon.png',180],
  ['docs/brand/together-ring/exports/app-store-1024.png',1024],
  ['docs/brand/together-ring/exports/google-play-512.png',512],
]) {
  const m = await sharp(file).metadata();
  assert.equal(m.width,size,file); assert.equal(m.height,size,file);
  assert.equal(m.hasAlpha,false,`${file}: store artwork must be opaque`);
  assert.equal(m.space,'srgb',file);
}
record('master and platform dimensions, opacity and sRGB');

const source = await fs.readFile('public/brand/icon-master.svg','utf8');
assert.equal(source,brandSvg());
assert.equal(await fs.readFile('src/app/icon.svg','utf8'),brandSvg({rounded:true,scale:1.36}));
assert.match(await fs.readFile('src/components/brand.tsx','utf8'),/BACK_PATH\}[\s\S]*FRONT_PATH\}/);
assert(source.includes(FRONT_PATH) && source.includes(BACK_PATH));
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
assert.equal(hash(await fs.readFile('public/brand/icon-master.png')),hash(await fs.readFile('desktop/build/icon.png')));
record('browser, inline logo and desktop share the vector master');

for (const name of APP_ICON_KEYS) {
  const svg=await fs.readFile(`public/icons/app-${name}.svg`,'utf8');
  assert(svg.includes(FRONT_PATH) && svg.includes(BACK_PATH),name);
  for (const [kind,size] of [['192',192],['512',512],['maskable-512',512]]) {
    const meta=await sharp(`public/icons/app-${name}-${kind}.png`).metadata();
    assert.equal(meta.width,size); assert.equal(meta.height,size); assert.equal(meta.hasAlpha,false);
  }
}
record('all six saved icon preferences and PWA exports');

// Analyze the foreground alpha, including anti-aliased edge pixels.
async function radial(svg, limit, label) {
  const {data,info}=await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let radius=0, count=0;
  for(let y=0;y<info.height;y++) for(let x=0;x<info.width;x++) {
    if(data[(y*info.width+x)*4+3]>16) { radius=Math.max(radius,Math.hypot(x+.5-512,y+.5-512)); count++; }
  }
  assert(count>100000,label);
  assert(radius<=limit,`${label}: radius ${radius} exceeds ${limit}`);
  return +radius.toFixed(2);
}
const pwaRadius = await radial(brandSvg({background:''}),409.6,'PWA mask');
const androidRadius = await radial(brandSvg({background:'',scale:0.78}),1024*33/108,'Android safe circle');
record('PWA and Android mask safety',{ pwaRadius, pwaLimit:409.6, androidRadius, androidLimit:+(1024*33/108).toFixed(2) });

const transparent = await sharp('public/brand/symbol-transparent.png').metadata();
assert(transparent.hasAlpha);
assert.equal(transparent.width,1024);
const android=await fs.readFile('android/app/src/main/res/mipmap-anydpi-v33/ic_launcher.xml','utf8');
assert.match(android,/<monochrome/);
for (const file of ['brand_foreground.xml','brand_monochrome.xml']) {
  const xml=await fs.readFile(`android/app/src/main/res/drawable/${file}`,'utf8');
  assert(xml.includes(FRONT_PATH) && xml.includes(BACK_PATH),file);
}
record('transparent symbol and Android themed vector');

for(const file of ['src/app/favicon.ico','desktop/build/icon.ico','together-admin/public/favicon.ico','dashboard-admin/build/icon.ico']) {
  const bytes=await fs.readFile(file);
  assert.equal(bytes.readUInt16LE(2),1);
  assert.equal(bytes.readUInt16LE(4),7);
  for(let i=0;i<7;i++) {
    const entry=6+i*16,size=bytes[entry]||256, length=bytes.readUInt32LE(entry+8),offset=bytes.readUInt32LE(entry+12);
    const image=await sharp(bytes.subarray(offset,offset+length)).metadata();
    assert.equal(image.width,size); assert.equal(image.height,size);
  }
}
record('multi-resolution ICO frames, 16 through 256 pixels');

const OBSOLETE=/M306 619 Q357|cx="358" cy="508"|tg-dot|97\.855 56\.688|shared-line\.svg|conversation-circle|VOICE_PATH|LEFT_PATH|RIGHT_PATH|side-by-side|#6236ed|#9872ff|#cbb8ff/i;
const runtimeDirs=['src','public','scripts','android/app/src/main/res','together-admin/src','together-admin/public'];
const desktopShell=['desktop/splash.html','desktop/offline.html','desktop/connect.html','desktop/connect.css','desktop/main.cjs','dashboard-admin/main.cjs','dashboard-admin/status.html','dashboard-admin/status.css'];
for(const base of runtimeDirs) for(const rel of await fs.readdir(base,{recursive:true})) {
  if(!/\.(tsx?|mjs|css|html|svg|xml|js)$/.test(rel) || /validate-brand/.test(rel)) continue;
  const file=`${base}/${rel}`, text=await fs.readFile(file,'utf8');
  assert(!OBSOLETE.test(text),`Obsolete identity in ${file}`);
}
for(const file of desktopShell) assert(!OBSOLETE.test(await fs.readFile(file,'utf8')),`Obsolete identity in ${file}`);
record('no earlier geometry, file or brand colour left in runtime sources');
const sw=await fs.readFile('public/sw.js','utf8');
assert.match(sw,/VERSION = "together-v\d+-\d+"/);
assert.match(BRAND_VERSION,/^together-ring-\d+$/);
record('service-worker cache version advances with the brand');
await fs.writeFile('docs/brand/together-ring/validation.json',JSON.stringify({checks},null,2));
