const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

test('SOS response lifecycle and rider access', async () => {
  const root = path.resolve(__dirname, '..');
  const fixture = fs.mkdtempSync(path.join(root, 'node_modules', '.sos-test-'));
  let server;
  let db;
  try {
    for (const file of ['db/database.js', 'lib/admin-auth.js', 'lib/event-access.js', 'routes/alerts.js']) {
      fs.mkdirSync(path.dirname(path.join(fixture, file)), { recursive: true });
      fs.copyFileSync(path.join(root, file), path.join(fixture, file));
    }
    db = require(path.join(fixture, 'db/database.js'));
    const app = express();
    app.use(express.json());
    app.use('/api', require(path.join(fixture, 'routes/alerts.js')));
    server = await new Promise(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const eventId = Number(db.createEvent.run({ name: 'SOS Test', date: '2027-01-01' }).lastInsertRowid);
    const riderId = Number(db.createRider.run({ event_id: eventId, bib: '001', name: 'Rider', pin: '1234' }).lastInsertRowid);
    const token = db.getRiderById.get(riderId).token;
    const send = (url, body, method = 'POST') => fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const alertBody = { rider_id: riderId, token, session_version: 1, type: 'MEDICAL', client_request_id: 'test-request-123456' };
    const created = await (await send(`/events/${eventId}/alerts`, alertBody)).json();
    const id = created.alert.id;
    assert.equal((await (await send(`/events/${eventId}/alerts`, alertBody)).json()).alert.id, id);
    const credentials = { rider_id: riderId, token, session_version: 1 };
    assert.equal((await send(`/events/${eventId}/sos/status`, { ...credentials, token: 'wrong' })).status, 401);
    assert.equal((await send(`/alerts/${id}/response`, { status: 'ACKNOWLEDGED' }, 'PUT')).status, 200);
    assert.equal((await send(`/events/${eventId}/sos/reply`, { ...credentials, alert_id: id, message: 'Di gerbang' })).status, 200);
    assert.equal((await send(`/alerts/${id}/response`, { status: 'DISPATCHED', message: 'Tim berangkat', contact: '+628123456789' }, 'PUT')).status, 200);
    const publicAlerts = await (await fetch(`${base}/events/${eventId}/alerts`)).json();
    assert.equal(publicAlerts[0].response_contact, undefined);
    assert.equal(publicAlerts[0].response_message, undefined);
    assert.equal(publicAlerts[0].client_request_id, undefined);
    const status = await (await send(`/events/${eventId}/sos/status`, credentials)).json();
    assert.equal(status.alert.response_status, 'DISPATCHED');
    assert.ok(status.responses.some(r => r.sender === 'RIDER' && r.message === 'Di gerbang'));
    assert.equal((await send(`/alerts/${id}/response`, { status: 'ACKNOWLEDGED' }, 'PUT')).status, 409);
    assert.equal((await send(`/alerts/${id}/response`, { status: 'RESOLVED' }, 'PUT')).status, 200);
    assert.equal((await send(`/events/${eventId}/sos/reply`, { ...credentials, alert_id: id, message: 'Lagi' })).status, 409);

    // Per-rider SOS limit (5/min): the rider already sent 2 alerts above.
    // The 6th alert is rejected, but another rider behind the same IP is not.
    const alertFor = (rid) => send(`/events/${eventId}/alerts`, {
      rider_id: rid,
      token: db.getRiderById.get(rid).token,
      session_version: 1,
      type: 'MEDICAL'
    });
    assert.equal((await alertFor(riderId)).status, 201);
    assert.equal((await alertFor(riderId)).status, 201);
    assert.equal((await alertFor(riderId)).status, 201);
    assert.equal((await alertFor(riderId)).status, 429);
    const rider2 = Number(db.createRider.run({ event_id: eventId, bib: '002', name: 'Rider 2', pin: '1234' }).lastInsertRowid);
    assert.equal((await alertFor(rider2)).status, 201);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    db?.db.close();
    const expectedParent = path.join(root, 'node_modules');
    if (path.dirname(fixture) === expectedParent && path.basename(fixture).startsWith('.sos-test-')) {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  }
});
