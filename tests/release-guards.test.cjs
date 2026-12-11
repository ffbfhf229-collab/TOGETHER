/* eslint-disable @typescript-eslint/no-require-imports -- tests shared CommonJS build guard */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateAppUrl } = require('../scripts/lib/release-url.cjs');
test('public packages refuse missing, local, placeholder and credential-bearing backend addresses', () => {
  for (const value of [undefined, '', 'http://app.together.org', 'https://localhost', 'https://127.0.0.1',
    'https://192.168.1.1', 'https://[::1]', 'https://example.com', 'https://demo.test',
    'https://user:password@app.together.org', 'https://app.together.org/?token=private', 'https://app.together.org/home']) {
    assert.throws(() => validateAppUrl(value), String(value));
  }
  assert.equal(validateAppUrl('https://app.together.org/'), 'https://app.together.org');
});
test('QA requires an explicit option for loopback; it does not permit insecure remote servers', () => {
  assert.equal(validateAppUrl('http://127.0.0.1:3198', { qa: true }), 'http://127.0.0.1:3198');
  assert.throws(() => validateAppUrl('http://app.together.org', { qa: true }));
});
