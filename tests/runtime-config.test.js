const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { validateProductionConfig } = require('../lib/runtime-config');

test('production config validation', () => {
  assert.ok(validateProductionConfig({ SESSION_SECRET: '', ADMIN_PASSWORD: 'x' }).errors.length > 0);
  assert.ok(validateProductionConfig({ SESSION_SECRET: 'change_this_to_a_random_32char_secret', ADMIN_PASSWORD: 'x' }).errors.length > 0);
  assert.ok(validateProductionConfig({ SESSION_SECRET: 'abc', ADMIN_PASSWORD: 'x' }).errors.length > 0);
  assert.ok(validateProductionConfig({ SESSION_SECRET: ' '.repeat(40), ADMIN_PASSWORD: 'x' }).errors.length > 0);
  assert.ok(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'ganti_dengan_password_admin_yang_sangat_kuat' }).errors.length > 0);
  assert.equal(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'x', TRACCAR_PASS: 'admin' }).errors.length, 0);
  assert.equal(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'x', TRACCAR_PASS: 'admin' }).warnings.length, 1);
  assert.equal(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'x', TRACCAR_PASS: 'rahasia' }).warnings.length, 0);
});

test('production startup refuses weak env before listening', () => {
  const res = spawnSync(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: '', ADMIN_PASSWORD: 'x', PORT: '0' },
    encoding: 'utf8',
    timeout: 5000
  });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /Runtime Config/);
});
