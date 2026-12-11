import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const dist = path.resolve('desktop/dist');
const file = path.join(dist, 'build-info.json');
const info = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!info.startupTested) throw new Error('Desktop startup tests have not passed');
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const asset of info.assets) {
  if (digest(path.join(dist, asset.file)) !== asset.sha256) throw new Error('Package checksum mismatch');
}
// Installation affects only fresh GitHub-hosted VMs, never an existing user installation.
if (!process.env.CI) throw new Error('Run installation checks on a disposable CI runner');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'together-package-'));
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', timeout: 180000, windowsHide: true, ...options });
const smoke = binary => run(process.execPath, ['scripts/desktop-smoke.mjs'], { env: { ...process.env, TOGETHER_PACKAGED_EXE: binary } });
if (process.platform === 'win32') {
  // NSIS /D must be the final argument and must not contain quote characters.
  const install = path.join(temp, 'installed');
  if (install.includes(' ')) throw new Error('NSIS smoke test requires a path without spaces');
  run(path.join(dist, 'TOGETHER-Windows-x64.exe'), ['/S', '/D=' + install]);
  if (digest(path.join(install, 'resources/app.asar')) !== digest(path.join(dist, 'win-unpacked/resources/app.asar'))) throw new Error('Installed app payload differs');
  smoke(path.join(install, 'TOGETHER.exe'));
  run(path.join(install, 'Uninstall TOGETHER.exe'), ['/S']);
  // NSIS uninstaller can return before its temporary cleanup process completes.
  for (let n = 0; n < 100 && fs.existsSync(path.join(install, 'TOGETHER.exe')); n++) await new Promise(resolve => setTimeout(resolve, 100));
  if (fs.existsSync(path.join(install, 'TOGETHER.exe'))) throw new Error('Uninstallation did not remove the executable');
} else if (process.platform === 'darwin') {
  for (const asset of info.assets) {
    run('hdiutil', ['attach', path.join(dist, asset.file), '-readonly', '-nobrowse', '-mountpoint', temp]);
    try { smoke(path.join(temp, 'TOGETHER.app/Contents/MacOS/TOGETHER')); }
    finally { run('hdiutil', ['detach', temp]); }
  }
} else {
  const image = path.join(dist, 'TOGETHER-Linux.AppImage');
  run('chmod', ['+x', image]);
  run(image, ['--appimage-extract'], { cwd: temp, stdio: 'ignore' });
  smoke(path.join(temp, 'squashfs-root/together'));
  const deb = path.join(temp, 'deb');
  run('dpkg-deb', ['--extract', path.join(dist, 'TOGETHER-Linux.deb'), deb]);
  const find = folder => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const current = path.join(folder, entry.name);
      if (entry.isFile() && entry.name === 'together' && fs.existsSync(path.join(folder, 'resources/app.asar'))) return current;
      if (entry.isDirectory()) { const hit = find(current); if (hit) return hit; }
    }
  };
  const binary = find(deb);
  if (!binary) throw new Error('No application payload in Debian package');
  smoke(binary);
}
info.packageInspected = true;
info.packageInspectedAt = new Date().toISOString();
fs.writeFileSync(file, JSON.stringify(info, null, 2));
