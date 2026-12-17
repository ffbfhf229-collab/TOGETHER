import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron, expect } from '@playwright/test';
const require = createRequire(import.meta.url);
const { validateOrigin, readConnection } = require('../../desktop/connection.cjs');
for (const value of ['http://public.together.com', 'https://localhost', 'https://127.0.0.1', 'https://192.168.1.1', 'https://example.com', 'https://a.test', 'https://u:p@public.together.com', 'https://public.together.com/login', 'https://public.together.com/?token=abc', 'javascript:alert(1)']) assert.throws(() => validateOrigin(value));
assert.equal(validateOrigin('https://social.together.com/'), 'https://social.together.com');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'together-connection-'));
assert.equal(readConnection(profile), null);
fs.writeFileSync(path.join(profile, 'connection.json'), '{invalid'); assert.equal(readConnection(profile), null);
fs.writeFileSync(path.join(profile, 'connection.json'), JSON.stringify({url:'http://localhost:3000'})); assert.equal(readConnection(profile), null);
console.log('PASS HTTPS origin restrictions and corrupt/saved configuration validation');
const env = { ...process.env, TOGETHER_USER_DATA: profile };
delete env.ELECTRON_RUN_AS_NODE; delete env.TOGETHER_URL;
let application;
try {
  application = await _electron.launch({ executablePath: path.resolve('desktop/node_modules/electron/dist/electron.exe'), args: [path.resolve('desktop')], env, timeout: 60000 });
  await expect.poll(() => application.windows().some(w => w.url().endsWith('/connect.html')), {timeout:30000}).toBe(true);
  const page = application.windows().find(w => w.url().endsWith('/connect.html'));
  await expect(page.getByRole('heading', {name:'Your people. One place.'})).toBeVisible();
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  for (const address of ['http://insecure.together.com', 'https://localhost', 'https://example.com']) {
    await page.locator('#address').fill(address); await page.locator('#submit').click();
    await expect(page.locator('#status')).toContainText('public HTTPS address');
  }
  await page.screenshot({path:'docs/screenshots/ecosystem/desktop-connection.png'});
  console.log('PASS first-launch setup, sandbox, malformed-address UI and recovery');
} finally {
  await application?.close();
  if(profile.startsWith(os.tmpdir()+path.sep))fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
