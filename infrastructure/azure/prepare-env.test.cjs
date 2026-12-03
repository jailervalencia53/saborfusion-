const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parse} = require('dotenv');
const {serverEnvironment} = require('./prepare-env.cjs');
const host = 'saborfusion-jaile.chilecentral.cloudapp.azure.com';

test('preserves private encryption keys and hashes while configuring HTTPS origins', () => {
  const original = "PERSONAL_CREDENTIAL_KEY=private-key\nTABLE_QR_STORAGE_KEY=qr-key\nADMIN_PASSWORD_HASH='scrypt$123$456'\n";
  const env = parse(serverEnvironment(original, host));
  assert.equal(env.PERSONAL_CREDENTIAL_KEY, 'private-key');
  assert.equal(env.TABLE_QR_STORAGE_KEY, 'qr-key');
  assert.equal(env.ADMIN_PASSWORD_HASH, 'scrypt$123$456');
  assert.equal(env.ADMIN_COOKIE_SECURE, 'true');
  assert.equal(env.ADMIN_ALLOWED_ORIGINS, 'https://' + host);
  assert.equal(env.TABLE_PUBLIC_MENU_URL, 'https://' + host + '/');
  assert.equal(env.COMPOSE_PROJECT_NAME, 'saborfusion-azure');
});
test('rejects a URL or injected hostname', () => {
  for (const invalid of ['https://' + host, host + '\nOTHER=1', 'example.com', '']) {
    assert.throws(() => serverEnvironment('', invalid));
  }
});
