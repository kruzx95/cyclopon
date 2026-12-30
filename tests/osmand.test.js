const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const db = require('../db/database');
const app = require('../server');

test('OsmAnd / Traccar Client Integration API', async (t) => {
  let server;
  let baseUrl;
  let testEventId;
  let testRiderId;
  const TEST_BIB = String(Date.now()).slice(-7) + String(Math.floor(Math.random() * 10));
  const TEST_MEDIC_BIB = String(Number(TEST_BIB) + 1);

  await t.test('setup test event and rider', async () => {
    const eventRes = db.createEvent.run({
      name: 'OsmAnd Test Event',
      date: '2026-11-15'
    });
    testEventId = Number(eventRes.lastInsertRowid);

    const riderRes = db.createRider.run({
      event_id: testEventId,
      bib: TEST_BIB,
      name: 'Test OsmAnd Rider',
      pin: '1234',
      traccar_device_id: Number(TEST_BIB),
      color: '#10B981'
    });
    testRiderId = Number(riderRes.lastInsertRowid);

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  // Base epoch (detik) untuk rentang gerak realistis: 45 detik per titik (interval
  // yang direkomendasikan ke rider). Validator fisika menolak lompatan mustahil,
  // jadi setiap titik uji harus bergerak dengan kecepatan yang wajar.
  const T0 = 1763200000;

  await t.test('GET /api/osmand with BIB identifier logs position correctly', async () => {
    const res = await fetch(`${baseUrl}/api/osmand?id=${TEST_BIB}&lat=-6.9175&lon=107.6191&speed=10.0&batt=90&timestamp=${T0}`);
    assert.strictEqual(res.status, 200);
    const body = await res.text();
    assert.strictEqual(body, 'OK');

    const history = db.db.prepare('SELECT * FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(testRiderId);
    assert.ok(history, 'Position should be recorded in database');
    assert.strictEqual(history.rider_id, testRiderId);
    assert.strictEqual(history.latitude, -6.9175);
    assert.strictEqual(history.longitude, 107.6191);
    assert.ok(history.speed > 0, 'Speed should be converted and saved');
  });

  await t.test('GET /osmand route alias works identical to /api/osmand', async () => {
    // Wait > 1000ms so throttle does not skip
    await new Promise(r => setTimeout(r, 1100));
    const res = await fetch(`${baseUrl}/osmand?id=${TEST_BIB}&lat=-6.9180&lon=107.6198&speed=8.5&timestamp=${T0 + 45}`);
    assert.strictEqual(res.status, 200);
    const body = await res.text();
    assert.strictEqual(body, 'OK');

    const history = db.db.prepare('SELECT * FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(testRiderId);
    assert.strictEqual(history.latitude, -6.9180);
  });

  await t.test('GET /api/osmand works without admin authentication (never returns 401)', async () => {
    await new Promise(r => setTimeout(r, 1100));
    // Simulate production mode security check where x-enforce-auth is evaluated
    const res = await fetch(`${baseUrl}/api/osmand?id=${TEST_BIB}&lat=-6.9188&lon=107.6206&speed=12.0&timestamp=${T0 + 90}`, {
      headers: { 'x-enforce-auth': '1' }
    });
    assert.strictEqual(res.status, 200, 'Public telemetry endpoint must not be blocked by admin auth');
    const body = await res.text();
    assert.strictEqual(body, 'OK');
  });

  await t.test('POST /api/osmand with x-www-form-urlencoded body succeeds (Traccar Client default)', async () => {
    await new Promise(r => setTimeout(r, 1100));
    const res = await fetch(`${baseUrl}/api/osmand`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `id=${TEST_BIB}&lat=-6.9196&lon=107.6214&speed=15.0&batt=88&timestamp=${T0 + 135}`
    });
    assert.strictEqual(res.status, 200);
    const body = await res.text();
    assert.strictEqual(body, 'OK');

    const history = db.db.prepare('SELECT * FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(testRiderId);
    assert.strictEqual(history.latitude, -6.9196);
    assert.strictEqual(history.longitude, 107.6214);
  });

  await t.test('POST /api/osmand with text/plain body succeeds', async () => {
    await new Promise(r => setTimeout(r, 1100));
    const res = await fetch(`${baseUrl}/api/osmand`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: `id=${TEST_BIB}&lat=-6.9204&lon=107.6222&speed=11.0&timestamp=${T0 + 180}`
    });
    assert.strictEqual(res.status, 200);
    const body = await res.text();
    assert.strictEqual(body, 'OK');
  });

  await t.test('GET /api/osmand returns 400 when missing parameters', async () => {
    const res = await fetch(`${baseUrl}/api/osmand?lat=-6.9175`);
    assert.strictEqual(res.status, 400);
  });

  await t.test('GET /api/osmand recovers cleanly after >180s gap and resumes tracking', async () => {
    await new Promise(r => setTimeout(r, 1100));
    const afterGapTs = T0 + 3600;
    const resGap = await fetch(`${baseUrl}/api/osmand?id=${TEST_BIB}&lat=-6.9500&lon=107.6500&speed=12.0&timestamp=${afterGapTs}`);
    assert.strictEqual(resGap.status, 200);
    assert.strictEqual(await resGap.text(), 'OK');

    const gapHistory = db.db.prepare('SELECT * FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(testRiderId);
    assert.strictEqual(gapHistory.latitude, -6.9500);
    assert.strictEqual(gapHistory.longitude, 107.6500);

    await new Promise(r => setTimeout(r, 1100));
    const resNext = await fetch(`${baseUrl}/api/osmand?id=${TEST_BIB}&lat=-6.9506&lon=107.6506&speed=18.0&timestamp=${afterGapTs + 30}`);
    assert.strictEqual(resNext.status, 200);
    assert.strictEqual(await resNext.text(), 'OK');

    const nextHistory = db.db.prepare('SELECT * FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(testRiderId);
    assert.strictEqual(nextHistory.latitude, -6.9506);
  });

  await t.test('GET /api/osmand accepts medic role moving >65 km/h without locking out telemetry', async () => {
    const medicRes = db.createRider.run({
      event_id: testEventId,
      bib: TEST_MEDIC_BIB,
      name: 'Medic Crew',
      pin: '1234',
      traccar_device_id: Number(TEST_MEDIC_BIB),
      color: '#EF4444'
    });
    const medicId = Number(medicRes.lastInsertRowid);
    db.db.prepare("UPDATE riders SET role = 'medic' WHERE id = ?").run(medicId);

    const res1 = await fetch(`${baseUrl}/api/osmand?id=${TEST_MEDIC_BIB}&lat=-7.1000&lon=107.7000&speed=90.0&timestamp=${T0 + 5000}`);
    assert.strictEqual(res1.status, 200);
    assert.strictEqual(await res1.text(), 'OK');

    await new Promise(r => setTimeout(r, 1100));
    // Pindah ~0.008 deg (~890m) dalam 30 detik (~107 km/jam) -> harus diterima untuk role medic
    const res2 = await fetch(`${baseUrl}/api/osmand?id=${TEST_MEDIC_BIB}&lat=-7.1080&lon=107.7000&speed=105.0&timestamp=${T0 + 5030}`);
    assert.strictEqual(res2.status, 200);
    assert.strictEqual(await res2.text(), 'OK');

    const medicLatest = db.db.prepare('SELECT * FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(medicId);
    assert.strictEqual(medicLatest.latitude, -7.1080);
  });

  await t.test('POST /api/osmand accepts Traccar Client v9+ nested JSON payload and m/s speed', async () => {
    await new Promise(r => setTimeout(r, 1100));
    const jsonTs = new Date((afterGapEpoch(T0) + 120) * 1000).toISOString();
    const res = await fetch(`${baseUrl}/api/osmand?event_id=${testEventId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device_id: TEST_BIB,
        location: {
          timestamp: jsonTs,
          coords: {
            latitude: -6.9514,
            longitude: 107.6514,
            accuracy: 9.2,
            speed: 8.5
          },
          battery: {
            level: 0.78,
            is_charging: false
          }
        }
      })
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(await res.text(), 'OK');

    const latest = db.db.prepare('SELECT * FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(testRiderId);
    assert.strictEqual(latest.latitude, -6.9514);
    assert.strictEqual(latest.longitude, 107.6514);
    // 8.5 m/s -> 30.6 km/h
    assert.strictEqual(latest.speed, 30.6);
  });

  await t.test('POST /api/osmand handles negative speed (-1) and batched Traccar v9+ JSON array', async () => {
    await new Promise(r => setTimeout(r, 1100));
    const tBase = afterGapEpoch(T0) + 200;
    const res = await fetch(`${baseUrl}/api/osmand`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([
        {
          device_id: TEST_BIB,
          location: {
            timestamp: new Date((tBase + 45) * 1000).toISOString(),
            coords: { latitude: -6.9528, longitude: 107.6528, accuracy: 8.0, speed: 6.0 }
          }
        },
        {
          device_id: TEST_BIB,
          location: {
            timestamp: new Date(tBase * 1000).toISOString(),
            coords: { latitude: -6.9520, longitude: 107.6520, accuracy: 8.0, speed: -1 }
          }
        }
      ])
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(await res.text(), 'OK');

    const rows = db.db.prepare('SELECT latitude, speed FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 2').all(testRiderId);
    // Processed oldest-to-newest, so newest (-6.9528, speed 21.6 km/h) lands last
    assert.strictEqual(rows[0].latitude, -6.9528);
    assert.strictEqual(rows[0].speed, 21.6);
    assert.strictEqual(rows[1].latitude, -6.9520);
    assert.strictEqual(rows[1].speed, 0);
  });

  await t.test('teardown server and cleanup test data', async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    db.db.prepare('DELETE FROM position_history WHERE event_id = ?').run(testEventId);
    db.db.prepare('DELETE FROM riders WHERE event_id = ?').run(testEventId);
    db.db.prepare('DELETE FROM events WHERE id = ?').run(testEventId);
  });
});

function afterGapEpoch(base) {
  return base + 3600;
}
