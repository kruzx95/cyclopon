const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('zlib');
const app = require('../server');
const { encryptOpenSslPbkdf2, resolveSafeBackupPath } = require('../lib/panel-backup');

test('Admin Backups API & Security Suite', async (t) => {
  let server;
  let baseUrl;
  const createdFiles = [];
  const panelBackupDir = path.join(__dirname, '..', 'backups', 'panel');

  await t.test('setup server on dynamic port', async () => {
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  await t.test('GET /api/admin/backups/status rejects unauthenticated request in strict mode', async () => {
    const res = await fetch(`${baseUrl}/api/admin/backups/status`, {
      headers: { 'x-enforce-auth': '1' }
    });
    assert.equal(res.status, 401);
  });

  await t.test('POST /api/admin/backups/run rejects unauthenticated request in strict mode', async () => {
    const res = await fetch(`${baseUrl}/api/admin/backups/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-enforce-auth': '1' }
    });
    assert.equal(res.status, 401);
  });

  let createdFilename = null;
  let createdSha256 = null;

  await t.test('POST /api/admin/backups/run creates a verified SQLite WAL + asset snapshot without secrets', async () => {
    const res = await fetch(`${baseUrl}/api/admin/backups/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(data.backup, 'Should return created backup metadata');
    assert.equal(data.backup.integrityOk, true, 'SQLite integrity_check must pass');
    assert.match(data.backup.filename, /^cyclopon_panel_\d{8}_\d{6}\.tar\.gz(\.enc)?$/);
    assert.match(data.backup.sha256, /^[a-f0-9]{64}$/);
    assert.ok(data.backup.sizeBytes > 0);

    createdFilename = data.backup.filename;
    createdSha256 = data.backup.sha256;
    createdFiles.push(
      path.join(panelBackupDir, createdFilename),
      path.join(panelBackupDir, `${createdFilename}.sha256`),
      path.join(panelBackupDir, `${createdFilename}.meta.json`)
    );

    if (!createdFilename.endsWith('.enc')) {
      const archiveBuf = fs.readFileSync(path.join(panelBackupDir, createdFilename));
      const tarText = zlib.gunzipSync(archiveBuf).toString('utf8');
      assert.ok(tarText.includes('data/cyclopon.db'), 'Backup tar must include data/cyclopon.db');
      assert.ok(!tarText.includes('ga4-service-account.json'), 'Backup tar must never include ga4-service-account.json');
    }
  });

  await t.test('GET /api/admin/backups/download/:filename streams archive and blocks path traversal', async () => {
    assert.ok(createdFilename, 'Backup must have been created first');
    const res = await fetch(`${baseUrl}/api/admin/backups/download/${encodeURIComponent(createdFilename)}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((res.headers.get('content-disposition') || '').includes(createdFilename));

    const downloaded = Buffer.from(await res.arrayBuffer());
    const actualSha = crypto.createHash('sha256').update(downloaded).digest('hex');
    assert.equal(actualSha, createdSha256);

    const badRes = await fetch(`${baseUrl}/api/admin/backups/download/..%2F..%2F.env`);
    assert.equal(badRes.status, 400);
    assert.equal(resolveSafeBackupPath(panelBackupDir, '../.env'), null);
    assert.equal(resolveSafeBackupPath(panelBackupDir, 'random.tar.gz'), null);
  });

  await t.test('encryptOpenSslPbkdf2 produces valid Salted__ PBKDF2-SHA256 ciphertext', () => {
    const plain = Buffer.from('cyclopon-test-payload-123');
    const pass = 'super-strong-passphrase';
    const encrypted = encryptOpenSslPbkdf2(plain, pass);

    assert.equal(encrypted.subarray(0, 8).toString('ascii'), 'Salted__');
    const salt = encrypted.subarray(8, 16);
    const ciphertext = encrypted.subarray(16);
    const derived = crypto.pbkdf2Sync(pass, salt, 10000, 48, 'sha256');
    const decipher = crypto.createDecipheriv('aes-256-cbc', derived.subarray(0, 32), derived.subarray(32, 48));
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    assert.deepEqual(decrypted, plain);
  });

  await t.test('teardown', async () => {
    for (const filePath of createdFiles) {
      try { fs.rmSync(filePath, { force: true }); } catch {}
    }
    await new Promise((resolve) => server.close(resolve));
  });
});
