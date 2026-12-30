const http = require('node:http');
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db/database');
const app = require('../server');
const { processTraccarIngestion } = require('../lib/traccar-ws-proxy');

test('positions/latest slim payload, ETag/304, PIN access, and Traccar invalidation', async (t) => {
  let server;
  let baseUrl;
  let eventId;
  let riderId;
  let riderToken;
  let pinnedEventId;
  let pinnedRiderId;

  const postPosition = async (body) => {
    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rider-token': riderToken },
      body: JSON.stringify(body)
    });
    assert.equal(res.status, 201);
  };

  await t.test('setup server and isolated events', async () => {
    const event = db.createEvent.run({ name: `Positions Cache Test ${Date.now()}`, date: '2026-12-30' });
    eventId = Number(event.lastInsertRowid);
    const rider = db.createRider.run({
      event_id: eventId,
      bib: '771',
      name: 'Cache Rider',
      pin: '1234',
      traccar_device_id: 77101,
      color: '#00E5FF'
    });
    riderId = Number(rider.lastInsertRowid);
    riderToken = db.getRiderById.get(riderId).token;

    const pinnedEvent = db.createEvent.run({ name: `Pinned Cache Test ${Date.now()}`, date: '2026-12-30' });
    pinnedEventId = Number(pinnedEvent.lastInsertRowid);
    db.updateEventAccessPin.run('2468', pinnedEventId);
    const pinnedRider = db.createRider.run({
      event_id: pinnedEventId,
      bib: '772',
      name: 'Pinned Rider',
      pin: '1234',
      color: '#00E5FF'
    });
    pinnedRiderId = Number(pinnedRider.lastInsertRowid);

    await new Promise(resolve => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  await t.test('returns only slim fields with ETag and Cache-Control', async () => {
    await postPosition({
      rider_id: riderId,
      latitude: -6.9,
      longitude: 107.6,
      distance_km: 1.2,
      moved_m: 20,
      is_idle: 0,
      recorded_at: new Date(Date.now() + 1000).toISOString()
    });

    const res = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    const etag = res.headers.get('etag');
    assert.ok(etag, 'ETag header must be present');
    const rows = await res.json();
    const row = rows.find(r => r.rider_id === riderId);
    assert.ok(row);
    assert.deepEqual(Object.keys(row).sort(), [
      'finish_time',
      'has_passed_start',
      'is_finished',
      'is_idle',
      'latitude',
      'longitude',
      'max_distance_km',
      'moved_m',
      'recorded_at',
      'rider_id'
    ]);
    assert.equal(row.latitude, -6.9);
    assert.equal(row.max_distance_km, 1.2);
  });

  await t.test('matching If-None-Match returns 304 without body', async () => {
    const first = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
    const etag = first.headers.get('etag');
    await first.text();

    const second = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(second.status, 304);
    assert.equal(await second.text(), '');
  });

  await t.test('new position changes ETag and returns fresh coordinates', async () => {
    const before = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
    const oldEtag = before.headers.get('etag');
    await before.text();

    const recordedAt = new Date(Date.now() + 2000).toISOString();
    await postPosition({
      rider_id: riderId,
      latitude: -6.901,
      longitude: 107.601,
      distance_km: 1.4,
      moved_m: 130,
      is_idle: 0,
      recorded_at: recordedAt
    });

    const after = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`, {
      headers: { 'If-None-Match': oldEtag }
    });
    assert.equal(after.status, 200);
    assert.notEqual(after.headers.get('etag'), oldEtag);
    const rows = await after.json();
    const row = rows.find(r => r.rider_id === riderId);
    assert.equal(row.latitude, -6.901);
    assert.equal(row.recorded_at, recordedAt);
  });

  await t.test('event PIN is enforced before cache/304 handling', async () => {
    const insert = db.db.prepare('INSERT INTO position_history (event_id, rider_id, latitude, longitude, distance_km, recorded_at) VALUES (?, ?, ?, ?, ?, ?)');
    insert.run(pinnedEventId, pinnedRiderId, -6.91, 107.61, 2.0, new Date().toISOString());

    const ok = await fetch(`${baseUrl}/api/events/${pinnedEventId}/positions/latest`, {
      headers: { 'x-event-pin': '2468' }
    });
    assert.equal(ok.status, 200);
    const etag = ok.headers.get('etag');
    await ok.text();

    const denied = await fetch(`${baseUrl}/api/events/${pinnedEventId}/positions/latest`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(denied.status, 403);
  });

  await t.test('Traccar ingestion invalidates cache immediately', async () => {
    const warm = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
    await warm.text();

    const fixTime = new Date(Date.now() + 3000).toISOString();
    processTraccarIngestion(JSON.stringify({
      positions: [{
        deviceId: 77101,
        rider_id: riderId,
        event_id: eventId,
        latitude: -6.9011,
        longitude: 107.6011,
        fixTime
      }]
    }));

    const res = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
    assert.equal(res.status, 200);
    const rows = await res.json();
    const row = rows.find(r => r.rider_id === riderId);
    assert.equal(row.latitude, -6.9011);
    assert.equal(row.recorded_at, fixTime);
  });

  await t.test('teardown', async () => {
    if (eventId) db.db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    if (pinnedEventId) db.db.prepare('DELETE FROM events WHERE id = ?').run(pinnedEventId);
    if (server) await new Promise(resolve => server.close(resolve));
  });
});
