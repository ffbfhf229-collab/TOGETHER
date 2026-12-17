import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

// Synthetic configuration only. --config-check never contacts these hosts.
const configuration = {
  APP_URL: 'https://config-fixture.onrender.com', RENDER: 'true',
  DATABASE_MODE: 'external',
  DATABASE_ADMIN_URL: 'postgresql://owner:synthetic@ep-fixture.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  DB_APP_PASSWORD: 'synthetic-app-password', SESSION_SECRET: 's'.repeat(64), DOCUMENT_ENCRYPTION_KEY: 'a'.repeat(64),
  AUTH_PROVIDER: 'firebase', FIREBASE_PROJECT_ID: 'config-fixture', FIREBASE_API_KEY: 'synthetic-api-key',
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: 'config-fixture', private_key: 'synthetic-private-key', client_email: 'auth@config-fixture.iam.gserviceaccount.com' }),
  STORAGE_DRIVER: 'cloudinary', CLOUDINARY_CLOUD_NAME: 'config-fixture',
  CLOUDINARY_API_KEY: 'synthetic-access', CLOUDINARY_API_SECRET: 'synthetic-secret',
};
function check(overrides = {}) {
  return spawnSync(process.execPath, ['scripts/render-start.mjs', '--config-check'], {
    encoding: 'utf8', timeout: 10_000,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...configuration, ...overrides },
  });
}
test('hosted configuration preflight accepts complete HTTPS configuration without network access', () => {
  const result = check();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Configuration checked/);
  assert.doesNotMatch(result.stdout + result.stderr, /synthetic-(password|secret|app-password)/);
});
for (const [label, overrides, message] of [
  ['localhost origin', { APP_URL: 'https://localhost' }, /actual public HTTPS/],
  ['HTTP origin despite old bypass', { APP_URL: 'http://localhost:3000', ALLOW_INSECURE_APP_URL: '1' }, /actual public HTTPS/],
  ['local password authentication', { AUTH_PROVIDER: 'local' }, /AUTH_PROVIDER must be firebase/],
  ['missing authentication API key', { FIREBASE_API_KEY: '' }, /required server environment/],
  ['authentication emulator', { FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' }, /emulator configuration is forbidden/],
  ['missing private service account', { FIREBASE_SERVICE_ACCOUNT_JSON: '' }, /private service account/],
  ['wrong service account project', { FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({project_id:'wrong',private_key:'synthetic',client_email:'test'}) }, /private service account/],
  ['missing private storage credential', { CLOUDINARY_API_SECRET: '' }, /Private Cloudinary/],
  ['local database', { DATABASE_ADMIN_URL: 'postgresql://owner:synthetic@localhost/db?sslmode=require' }, /public persistent PostgreSQL/],
  ['unverified database TLS', { DATABASE_SSL_VERIFY: 'false' }, /verified TLS/],
  ['pooled LISTEN connection', { DATABASE_ADMIN_URL: 'postgresql://owner:synthetic@ep-fixture-pooler.aws.neon.tech/db?sslmode=require' }, /direct connection/],
  ['local app DB override', { DATABASE_URL: 'postgresql://together_app:synthetic@localhost/db?sslmode=require' }, /same public host/],
  ['ephemeral uploads despite old bypass', { STORAGE_DRIVER: 'local', ALLOW_EPHEMERAL_UPLOADS: '1' }, /temporary local uploads/],
  ['live payments', { STRIPE_SECRET_KEY: 'sk_live_synthetic' }, /LIVE key/],
]) {
  test(`hosted startup refuses ${label}`, () => {
    const result = check(overrides);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, message);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-(password|secret|app-password)/);
  });
}
