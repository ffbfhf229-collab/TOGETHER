import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateAppUrl, probeBackend } from './lib/release-url.cjs';
const origin = validateAppUrl(process.env.TOGETHER_APP_URL);
await probeBackend(origin);
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const root = path.resolve('release-out/clients');
const destination = path.resolve('release-out/publish');
fs.mkdirSync(destination, { recursive: true });
const required = new Set(['TOGETHER-Windows-x64.exe', 'TOGETHER-macOS-x64.dmg', 'TOGETHER-macOS-arm64.dmg', 'TOGETHER-Linux.AppImage', 'TOGETHER-Linux.deb', 'TOGETHER-Android.apk']);
const evidence = [];
const checksums = [];
for (const folder of fs.readdirSync(root)) {
  const directory = path.join(root, folder);
  const info = JSON.parse(fs.readFileSync(path.join(directory, 'build-info.json'), 'utf8'));
  if (info.qa !== false || info.appUrl !== origin || info.version !== version || !info.startupTested || !info.packageInspected) throw new Error('Unverified or QA build: ' + folder);
  if (info.platform === 'android' && info.signatureVerified !== true) throw new Error('Android signature not verified');
  for (const asset of info.assets) {
    if (!required.delete(asset.file)) throw new Error('Unexpected or duplicate asset');
    const source = path.join(directory, asset.file);
    const bytes = fs.readFileSync(source);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== asset.sha256 || bytes.length !== asset.size || bytes.length === 0) throw new Error('Asset checksum/size mismatch');
    fs.copyFileSync(source, path.join(destination, asset.file));
    checksums.push(`${sha256}  ${asset.file}`);
  }
  evidence.push(info);
}
if (required.size) throw new Error('Missing packages: ' + [...required].join(', '));
fs.writeFileSync(path.join(destination, 'SHA256SUMS.txt'), checksums.join('\n') + '\n');
fs.writeFileSync(path.join(destination, 'release-evidence.json'), JSON.stringify({ version, appUrl: origin, commit: process.env.GITHUB_SHA, builds: evidence }, null, 2));
