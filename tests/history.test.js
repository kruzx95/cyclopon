const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const db = require('../db/database');
const app = require('../server');

test('Telemetry History Logger & API', async (t) => {
  let server;
  let baseUrl;

  await t.test('setup server and test event', async () => {
    const eventResult = db.createEvent.run({
      name: 'Replay Test Event 2026',
      date: '2026-10-20'
    });
    const eventId = Number(eventResult.lastInsertRowid);

    const rider1Result = db.createRider.run({
      event_id: eventId,
      bib: '201',
      name: 'Rider Satu',
      pin: '1234',
      traccar_device_id: 20101,
      color: '#FFE600'
    });
    const rider1Id = Number(rider1Result.lastInsertRowid);

    const rider2Result = db.createRider.run({
      event_id: eventId,
      bib: '202',
      name: 'Rider Dua',
      pin: '1234',
      traccar_device_id: 20202,
      color: '#00E5FF'
    });
    const rider2Id = Number(rider2Result.lastInsertRowid);

    const rider1Token = db.getRiderById.get(rider1Id).token;
    const rider2Token = db.getRiderById.get(rider2Id).token;

    t.context = { eventId, rider1Id, rider2Id, rider1Token, rider2Token };

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  await t.test('POST /api/events/:id/history logs a single telemetry position', async () => {
    const { eventId, rider1Id, rider1Token } = t.context;

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
      body: JSON.stringify({
        rider_id: rider1Id,
        latitude: -6.9175,
        longitude: 107.6191,
        speed: 28.5,
        distance_km: 12.4,
        recorded_at: '2026-10-20T07:15:00.000Z'
      })
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.inserted, 1);
  });

  await t.test('POST /api/events/:id/history logs batch telemetry positions', async () => {
    const { eventId, rider1Id, rider2Id, rider1Token, rider2Token } = t.context;

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        positions: [
          {
            rider_id: rider1Id,
            token: rider1Token,
            latitude: -6.9200,
            longitude: 107.6250,
            speed: 31.0,
            distance_km: 15.0,
            recorded_at: '2026-10-20T07:20:00.000Z'
          },
          {
            rider_id: rider2Id,
            token: rider2Token,
            latitude: -6.9180,
            longitude: 107.6210,
            speed: 26.2,
            distance_km: 13.8,
            recorded_at: '2026-10-20T07:20:00.000Z'
          }
        ]
      })
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.inserted, 2);
  });

  await t.test('GET /api/events/:id/history returns sorted history points with rider info', async () => {
    const { eventId } = t.context;

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`);
    assert.equal(res.status, 200);
    const points = await res.json();

    assert.ok(Array.isArray(points));
    assert.equal(points.length, 3);
    assert.ok(points[0].rider_name);
    assert.ok(points[0].rider_bib);
    assert.equal(points[0].speed, 28.5);
    // Chronological ordering
    assert.ok(new Date(points[0].recorded_at) <= new Date(points[1].recorded_at));
  });

  await t.test('GET /api/events/:id/history?rider_id=X filters by rider', async () => {
    const { eventId, rider1Id } = t.context;

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history?rider_id=${rider1Id}`);
    assert.equal(res.status, 200);
    const points = await res.json();

    assert.ok(Array.isArray(points));
    assert.equal(points.length, 2);
    assert.ok(points.every(p => p.rider_id === rider1Id));
  });

  await t.test('GET /api/events/:id/history/meta returns telemetry aggregate metadata', async () => {
    const { eventId } = t.context;

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history/meta`);
    assert.equal(res.status, 200);
    const meta = await res.json();

    assert.equal(meta.total_points, 3);
    assert.equal(meta.rider_count, 2);
    assert.equal(meta.start_time, '2026-10-20T07:15:00.000Z');
    assert.equal(meta.end_time, '2026-10-20T07:20:00.000Z');
  });

  await t.test('GET /api/events/:id/history supports from, to, and limit filtering', async () => {
    const { eventId } = t.context;

    const resFrom = await fetch(`${baseUrl}/api/events/${eventId}/history?from=2026-10-20T07:20:00.000Z`);
    assert.equal(resFrom.status, 200);
    const pointsFrom = await resFrom.json();
    assert.equal(pointsFrom.length, 2);

    const resLimit = await fetch(`${baseUrl}/api/events/${eventId}/history?limit=1`);
    assert.equal(resLimit.status, 200);
    const pointsLimit = await resLimit.json();
    assert.equal(pointsLimit.length, 1);
  });

  await t.test('POST /api/events/:id/history handles PWA offline queue batch flush', async () => {
    const { eventId, rider1Id, rider1Token } = t.context;

    // Simulate 5 queued points buffered while rider was in a dead-zone mountain pass
    const offlineBatch = [
      { rider_id: rider1Id, latitude: -6.921, longitude: 107.626, speed: 22.0, distance_km: 16.0, recorded_at: '2026-10-20T07:25:00.000Z' },
      { rider_id: rider1Id, latitude: -6.923, longitude: 107.628, speed: 24.5, distance_km: 16.5, recorded_at: '2026-10-20T07:25:30.000Z' },
      { rider_id: rider1Id, latitude: -6.925, longitude: 107.630, speed: 27.0, distance_km: 17.0, recorded_at: '2026-10-20T07:26:00.000Z' },
      { rider_id: rider1Id, latitude: -6.928, longitude: 107.633, speed: 30.2, distance_km: 17.8, recorded_at: '2026-10-20T07:26:30.000Z' },
      { rider_id: rider1Id, latitude: -6.930, longitude: 107.635, speed: 32.1, distance_km: 18.5, recorded_at: '2026-10-20T07:27:00.000Z' }
    ];

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
      body: JSON.stringify({ positions: offlineBatch })
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.inserted, 5);

    // Verify all 5 points are retrievable
    const checkRes = await fetch(`${baseUrl}/api/events/${eventId}/history?rider_id=${rider1Id}`);
    const allRiderPoints = await checkRes.json();
    assert.equal(allRiderPoints.length, 7); // 2 previous + 5 newly flushed
  });

  await t.test('POST /api/events/:id/history rejects payloads exceeding 300 points', async () => {
    const { eventId, rider1Id } = t.context;
    const oversizedBatch = Array.from({ length: 301 }, (_, i) => ({
      rider_id: rider1Id,
      latitude: -6.9 + (i * 0.0001),
      longitude: 107.6,
      speed: 20
    }));

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positions: oversizedBatch })
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /melebihi batas maksimal/);
  });

  await t.test('POST /api/events/:id/history skips invalid/NaN GPS coordinates safely', async () => {
    const { eventId, rider1Id, rider1Token } = t.context;
    const mixedBatch = [
      { rider_id: rider1Id, latitude: -6.935, longitude: 107.640, speed: 25 },
      { rider_id: rider1Id, latitude: 999.0, longitude: 107.640, speed: 25 }, // Invalid lat (> 90)
      { rider_id: rider1Id, latitude: 'invalid', longitude: 107.640, speed: 25 } // NaN
    ];

    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
      body: JSON.stringify({ positions: mixedBatch })
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.inserted, 1); // Only the 1 valid point was recorded
  });

  await t.test('POST /api/events/:id/history rejects telemetry for riders not in event', async () => {
    const { eventId } = t.context;
    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rider_id: 999999, latitude: -6.9, longitude: 107.6, speed: 20 })
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(data.error.includes('Rider tidak valid'));
  });

  await t.test('POST /api/events/:id/history rejects telemetry with mismatched rider token', async () => {
    const { eventId, rider1Id } = t.context;
    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rider-token': 'wrong-token-123' },
      body: JSON.stringify({ rider_id: rider1Id, latitude: -6.9, longitude: 107.6, speed: 20 })
    });
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.ok(data.error.includes('Token'));
  });

  await t.test('POST /api/events/:id/history rejects telemetry without a rider token', async () => {
    const { eventId, rider1Id } = t.context;
    const singleRes = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rider_id: rider1Id, latitude: -6.9, longitude: 107.6, speed: 20 })
    });
    assert.equal(singleRes.status, 401);

    const batchRes = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positions: [{ rider_id: rider1Id, latitude: -6.9, longitude: 107.6, speed: 20 }] })
    });
    assert.equal(batchRes.status, 401);
  });

  await t.test('POST /api/events/:id/history refuses implausibly future timestamps', async () => {
    const { eventId, rider1Id, rider1Token } = t.context;
    const futureIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
      body: JSON.stringify({
        positions: [{ rider_id: rider1Id, latitude: -6.9, longitude: 107.6, speed: 20, recorded_at: futureIso }]
      })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.inserted, 0);
  });

  await t.test('GET /api/events/:id/positions/latest requires passing Start and reaching Finish line', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const { eventId, rider1Id } = t.context;
    const gpxDir = path.join(__dirname, '..', 'public', 'gpx');
    const gpxFile = path.join(gpxDir, `${eventId}.gpx`);
    // ~2.2 km route from (-6.900, 107.600) to (-6.920, 107.600)
    const gpxXml = `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="-6.9000" lon="107.6000"></trkpt><trkpt lat="-6.9100" lon="107.6000"></trkpt><trkpt lat="-6.9200" lon="107.6000"></trkpt></trkseg></trk></gpx>`;
    fs.mkdirSync(gpxDir, { recursive: true });
    fs.writeFileSync(gpxFile, gpxXml, 'utf8');

    try {
      const { rider1Token } = t.context;
      // 1. Reaches Finish (-6.9195) WITHOUT passing Start (-6.9000) -> NOT finished
      await fetch(`${baseUrl}/api/events/${eventId}/history`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
        body: JSON.stringify({
          rider_id: rider1Id,
          latitude: -6.9195,
          longitude: 107.6000,
          speed: 25,
          distance_km: 2.15,
          recorded_at: '2026-10-20T07:30:00.000Z'
        })
      });

      let res = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
      assert.equal(res.status, 200);
      let latest = await res.json();
      let r1 = latest.find(r => r.rider_id === rider1Id);
      assert.equal(r1.has_passed_start, false);
      assert.equal(r1.is_finished, false);

      // 2. Passes Start (-6.9000) then still ~1.1 km away from Finish (-6.9100) -> NOT finished
      await fetch(`${baseUrl}/api/events/${eventId}/history`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
        body: JSON.stringify({
          positions: [
            {
              rider_id: rider1Id,
              latitude: -6.9000,
              longitude: 107.6000,
              speed: 22,
              distance_km: 0.2,
              recorded_at: '2026-10-20T07:31:00.000Z'
            },
            {
              rider_id: rider1Id,
              latitude: -6.9100,
              longitude: 107.6000,
              speed: 25,
              distance_km: 2.15,
              recorded_at: '2026-10-20T07:33:00.000Z'
            }
          ]
        })
      });

      res = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
      latest = await res.json();
      r1 = latest.find(r => r.rider_id === rider1Id);
      assert.equal(r1.has_passed_start, true);
      assert.equal(r1.is_finished, false);

      // 3. Reaches within 250m of finish endpoint (-6.9195, 107.6000) after Start -> finished
      await fetch(`${baseUrl}/api/events/${eventId}/history`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
        body: JSON.stringify({
          rider_id: rider1Id,
          latitude: -6.9195,
          longitude: 107.6000,
          speed: 20,
          distance_km: 2.2,
          recorded_at: '2026-10-20T07:35:00.000Z'
        })
      });

      res = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
      assert.equal(res.status, 200);
      latest = await res.json();
      r1 = latest.find(r => r.rider_id === rider1Id);
      assert.equal(r1.has_passed_start, true);
      assert.equal(r1.is_finished, true);
      assert.equal(r1.finish_time, '2026-10-20T07:35:00.000Z');

      // 4. Rider rides > 4 km away from finish heading home -> MUST stay finished with original finish_time
      await fetch(`${baseUrl}/api/events/${eventId}/history`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-rider-token': rider1Token },
        body: JSON.stringify({
          rider_id: rider1Id,
          latitude: -6.9600,
          longitude: 107.6000,
          speed: 24,
          distance_km: 6.7,
          recorded_at: '2026-10-20T07:50:00.000Z'
        })
      });

      res = await fetch(`${baseUrl}/api/events/${eventId}/positions/latest`);
      assert.equal(res.status, 200);
      latest = await res.json();
      r1 = latest.find(r => r.rider_id === rider1Id);
      assert.equal(r1.has_passed_start, true);
      assert.equal(r1.is_finished, true);
      assert.equal(r1.finish_time, '2026-10-20T07:35:00.000Z');
      assert.ok(r1.max_distance_km >= 6.7);
    } finally {
      try { fs.unlinkSync(gpxFile); } catch (_) {}
    }
  });

  await t.test('DELETE /api/events/:id/history clears all position points', async () => {
    const { eventId } = t.context;
    const res = await fetch(`${baseUrl}/api/events/${eventId}/history`, {
      method: 'DELETE'
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);

    const checkRes = await fetch(`${baseUrl}/api/events/${eventId}/history`);
    const remaining = await checkRes.json();
    assert.equal(remaining.length, 0);
  });

  await t.test('teardown', async () => {
    const { eventId } = t.context;
    try {
      db.db.prepare('DELETE FROM position_history WHERE event_id = ?').run(eventId);
      db.db.prepare('DELETE FROM riders WHERE event_id = ?').run(eventId);
      db.db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    } catch (_) {}
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
  });
});
