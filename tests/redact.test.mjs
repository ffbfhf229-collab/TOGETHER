import assert from 'node:assert/strict';
import test from 'node:test';
import { redactSecrets } from '../src/server/redact.mjs';

test('removes private-key-shaped text with real and escaped newlines', () => {
  const key = ['-----BEGIN', 'PRIVATE KEY-----\nnot-cryptographic-test-text\n-----END', 'PRIVATE KEY-----'].join(' ');
  for(const value of [key,JSON.stringify({private_key:key})]) {
    const result=redactSecrets(value,{});
    assert.ok(!result.includes('not-cryptographic-test-text'));
    assert.match(result,/redacted/);
  }
});
test('removes server environment secrets and service-account JSON from messages', () => {
  const environment={FIREBASE_API_KEY:'test-only-api-value',DATABASE_ADMIN_URL:'postgresql://test:test-only-password@localhost/test',FIREBASE_SERVICE_ACCOUNT_JSON:'test-only-json-value'};
  const result=redactSecrets(Object.values(environment).join(' '),environment);
  for(const value of Object.values(environment))assert.ok(!result.includes(value));
});
test('removes URL credentials, token parameters and bearer headers without environment lookup', () => {
  const result=redactSecrets('postgresql://user:credential@host/db https://host/auth?key=sensitive&mode=verify Bearer header-value https://host/action?apiKey=key-value&newPassword=password-value',{});
  assert.ok(!result.includes('credential@'));assert.ok(!result.includes('key=sensitive'));assert.ok(!result.includes('header-value'));assert.ok(!result.includes('key-value'));assert.ok(!result.includes('password-value'));assert.ok(result.includes('mode=verify'));
});
test('retains useful non-sensitive diagnostics', () => {
  assert.equal(redactSecrets('Firebase provider unavailable; code auth/user-disabled',{}),'Firebase provider unavailable; code auth/user-disabled');
});
