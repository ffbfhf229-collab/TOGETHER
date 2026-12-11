import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
const dir = path.resolve('data', 'release-screenshots-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const secret = () => crypto.randomBytes(32).toString('hex');
const password = secret();
Object.assign(process.env, { DATA_DIR: dir, DATABASE_MODE: 'embedded', DB_PORT: '54339', DB_NAME: 'together_screenshots',
  DB_SUPERUSER_PASSWORD: secret(), DB_APP_PASSWORD: password,
  DATABASE_URL: `postgres://together_app:${password}@127.0.0.1:54339/together_screenshots`,
  SESSION_SECRET: secret(), DOCUMENT_ENCRYPTION_KEY: secret(), UI_PORT: '3198', MAIL_TRANSPORT: 'outbox' });
const log = fs.openSync(path.join(dir, 'server.log'), 'w');
const server = spawn(process.execPath, ['tests/ui/server.mjs'], { env: process.env, stdio: ['ignore', log, log], windowsHide: true });
const base = 'http://127.0.0.1:3198';
let browser;
try {
  let ready = false;
  for (let i = 0; i < 180; i++) {
    ready = await fetch(base + '/api/health').then(r => r.ok).catch(() => false);
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error('Screenshot server did not start');
  fs.mkdirSync('docs/screenshots', { recursive: true });
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(base);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.screenshot({ path: 'docs/screenshots/landing.png' });
  const { newPerson, signUpApi, api } = await import('../tests/ui/helpers.mjs');
  const person = newPerson('release');
  person.displayName = 'Alex · Demo account';
  await signUpApi(context, base, person, { verify: true });
  const author = await browser.newContext();
  const demo = newPerson('demo');
  demo.nickname = 'sam_demo_' + demo.nickname.slice(-6);
  demo.displayName = 'Sam � Demo account';
  await signUpApi(author, base, demo, { verify: true });
  const post = await api(author, base, 'POST', '/api/posts', { type: 'text', body: 'Anyone up for a game this weekend? ⚽ This is a demonstration post in an isolated screenshot database.', categoryId: 'football', tags: ['football'] });
  if (post.status !== 200) throw new Error('Screenshot demo post failed');
  await page.goto(base + '/home');
  await page.getByText('Anyone up for a game this weekend?', { exact: false }).first().waitFor();
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.screenshot({ path: 'docs/screenshots/feed-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'docs/screenshots/feed-mobile.png' });
  console.log('Captured real application screens using only an isolated demo database.');
} finally {
  await browser?.close();
  if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { server.kill(); } }
  else server.kill();
  fs.closeSync(log);
}
