const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

test('DB_PATH isolates database file', () => {
  const tmp = path.join(os.tmpdir(), `cyclopon-dbpath-${Date.now()}.db`);
  const res = spawnSync(process.execPath, ['-e', "const db=require('./db/database'); console.log(db.db.name)"], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DB_PATH: tmp },
    encoding: 'utf8'
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.includes(tmp));
  for (const ext of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(tmp + ext); } catch {}
  }
});
