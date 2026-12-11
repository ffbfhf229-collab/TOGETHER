import fs from 'node:fs';
import { validateAppUrl, probeBackend } from './lib/release-url.cjs';
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
if (JSON.parse(fs.readFileSync('desktop/package.json', 'utf8')).version !== version) throw new Error('Desktop and server versions differ');
if (!fs.readFileSync('android/app/build.gradle', 'utf8').includes(`versionName '${version}'`)) throw new Error('Android version differs');
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== 'v' + version) throw new Error('Tag must match package versions');
await probeBackend(validateAppUrl(process.env.TOGETHER_APP_URL));
console.log(`v${version}: shared production backend checks passed.`);
