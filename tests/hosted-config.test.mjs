import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

// Synthetic configuration only. --config-check never contacts these hosts.
const configuration = {
  APP_URL: 'https://config-fixture.onrender.com', RENDER: 'true',
  DATABASE_MODE: 'external',
  DATABASE_ADMIN_URL: 'postgresql://owner:synthetic@ep-fixture.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  DB_APP_PASSWORD: 'synthetic-app-password', SESSION_SECRET: 's'.repeat(64), DOCUMENT_ENCRYPTION_KEY: 'a'.repeat(64),
  STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://storage-fixture.neon.tech', S3_BUCKET: 'private-test',
  S3_ACCESS_KEY_ID: 'synthetic-access', S3_SECRET_ACCESS_KEY: 'synthetic-secret',
  SMTP_HOST: 'smtp-relay.brevo.com', SMTP_PORT: '2525', SMTP_USER: 'synthetic-user', SMTP_PASS: 'synthetic-password',
  MAIL_FROM: 'TOGETHER <fixture@sender.org>',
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
  ['missing delivery', { SMTP_HOST: '' }, /delivery is required/],
  ['forced outbox', { MAIL_TRANSPORT: 'outbox' }, /delivery is required/],
  ['blocked SMTP port', { SMTP_PORT: '587' }, /port Render Free blocks/],
  ['missing SMTP credential', { SMTP_PASS: '' }, /approved public MAIL_FROM/],
  ['SMTP without TLS', { SMTP_REQUIRE_TLS: 'false' }, /must not be disabled/],
  ['local database', { DATABASE_ADMIN_URL: 'postgresql://owner:synthetic@localhost/db?sslmode=require' }, /public persistent PostgreSQL/],
  ['unverified database TLS', { DATABASE_SSL_VERIFY: 'false' }, /verified TLS/],
  ['pooled LISTEN connection', { DATABASE_ADMIN_URL: 'postgresql://owner:synthetic@ep-fixture-pooler.aws.neon.tech/db?sslmode=require' }, /direct connection/],
  ['local app DB override', { DATABASE_URL: 'postgresql://together_app:synthetic@localhost/db?sslmode=require' }, /same public host/],
  ['ephemeral uploads despite old bypass', { STORAGE_DRIVER: 'local', ALLOW_EPHEMERAL_UPLOADS: '1' }, /persistent storage/],
  ['local S3 endpoint', { S3_ENDPOINT: 'https://localhost' }, /public HTTPS origin/],
  ['live payments', { STRIPE_SECRET_KEY: 'sk_live_synthetic' }, /LIVE key/],
]) {
  test(`hosted startup refuses ${label}`, () => {
    const result = check(overrides);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, message);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-(password|secret|app-password)/);
  });
}
