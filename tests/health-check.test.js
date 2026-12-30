const http = require('node:http');
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { checkDatabase } = require('../lib/health-check');
const app = require('../server');

test('checkDatabase reads schema and events table', () => {
  const db = new Database(':memory:');
  assert.equal(checkDatabase(db), false);
  db.exec('CREATE TABLE events (id INTEGER PRIMARY KEY)');
  assert.equal(checkDatabase(db), true);
  db.close();
  assert.equal(checkDatabase(db), false);
});

test('GET /api/health reports database status and uptime', async () => {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.db, 'ok');
    assert.equal(typeof body.uptimeSec, 'number');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
