import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

// Every run owns a fresh database and fresh secrets; no production users or e-mail.
const root = process.cwd();
const dir = path.join(root, 'data', 'release-checks', 'run-' + Date.now());
fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
if (process.env.CI && !fs.existsSync('.env.local')) fs.copyFileSync('.env.example', '.env.local');
const secret = () => crypto.randomBytes(32).toString('hex');
const password = secret();
const env = { ...process.env, DATA_DIR: dir, DATABASE_MODE: 'embedded', DB_PORT: '54339',
  DB_NAME: 'together_release_check', DB_SUPERUSER_PASSWORD: secret(), DB_APP_PASSWORD: password,
  DATABASE_URL: `postgres://together_app:${password}@127.0.0.1:54339/together_release_check`,
  SESSION_SECRET: secret(), DOCUMENT_ENCRYPTION_KEY: secret(), APP_URL: 'http://127.0.0.1:3198',
  AI_PROVIDER: 'builtin', AI_API_KEY: '', AUTH_PROVIDER: 'local', STORAGE_DRIVER: 'local', FIREBASE_AUTH_EMULATOR_HOST: '', FIREBASE_API_KEY: '', FIREBASE_SERVICE_ACCOUNT_JSON: '',
  NEXT_TELEMETRY_DISABLED: '1', MAIL_TRANSPORT: 'outbox', SMTP_HOST: '', GMAIL_USER: '', GMAIL_APP_PASSWORD: '' };
for (const name of ['BASE_URL', 'UI_BASE_URL']) delete env[name];
for (const [label, args] of [
  ['typegen', ['node_modules/next/dist/bin/next', 'typegen']],
  ['typecheck', ['node_modules/typescript/bin/tsc', '--noEmit']],
  ['lint', ['node_modules/eslint/bin/eslint.js', '.']],
  ['release-guards', ['--test', 'tests/release-guards.test.cjs']],
  ['credential-redaction', ['--test', 'tests/redact.test.mjs']],
  ['hosted-config', ['--test', 'tests/hosted-config.test.mjs']],
  ['storage', ['tests/storage-s3.test.mjs']],
  ['ads-db', ['tests/ads-db.test.mjs']],
  ['api', ['tests/e2e.mjs']],
  ['browser', ['node_modules/@playwright/test/cli.js', 'test', '--project=desktop', '--project=mobile', '--project=ios-webkit']],
  ['build', ['node_modules/next/dist/bin/next', 'build']],
]) {
  const file = path.join(dir, 'logs', label + '.log');
  const log = fs.openSync(file, 'w');
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', log, log], windowsHide: true });
  const code = await new Promise(resolve => child.on('exit', resolve));
  fs.closeSync(log);
  console.log(`${label}: exit ${code}`);
  let output = fs.readFileSync(file, 'utf8');
  for (const [name, value] of Object.entries(env)) if (/PASSWORD|SECRET|KEY/.test(name) && value) output = output.split(value).join('[redacted]');
  console.log(output.trim().split(/\r?\n/).slice(code === 0 ? -5 : -40).join('\n'));
  if (code !== 0 && process.env.GITHUB_ACTIONS) {
    // Annotations are public on a public repository, unlike job logs: name the stage and show its (redacted) tail.
    const tail = output.trim().split(/\r?\n/).slice(-80).join('\n').replace(/\x1b\[[0-9;]*m/g, '');
    const escape = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    console.log(`::error title=release:check stage ${label} failed (exit ${code})::${escape(tail)}`);
  }
  if (code !== 0) { console.error(`See ${file}`); process.exit(1); }
}
console.log('All release source checks passed. Evidence: ' + dir);
