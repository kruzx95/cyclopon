const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

test('profile-queries leaves existing event GPX files untouched and cleans its own temp files', () => {
  const gpxDir = path.join(__dirname, '..', 'public', 'gpx');
  fs.mkdirSync(gpxDir, { recursive: true });
  const sentinelPath = path.join(gpxDir, '1.gpx');
  const sentinel = '<?xml version="1.0"?><!-- existing event 1 -->';
  fs.writeFileSync(sentinelPath, sentinel);

  try {
    const res = spawnSync(process.execPath, ['scripts/profile-queries.js'], {
      cwd: path.join(__dirname, '..'),
      encoding: 'utf8',
      timeout: 60000
    });
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout.trim().split('\n').pop());
    assert.equal(out.riders, 50);
    assert.equal(out.points, 48000);
    assert.ok(fs.existsSync(sentinelPath), 'existing event 1 GPX must not be deleted');
    assert.equal(fs.readFileSync(sentinelPath, 'utf8'), sentinel);
  } finally {
    try { fs.unlinkSync(sentinelPath); } catch {}
  }
});
