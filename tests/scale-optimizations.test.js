const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const WebSocket = require('ws');
const app = require('../server');
const db = require('../db/database');
const { setupTraccarWsProxy, broadcastToClients, closeUpstream } = require('../lib/traccar-ws-proxy');

test('Scale optimizations: API micro-cache invalidation & WS batch coalescing', async (t) => {
  let server;
  let port;
  let mockTraccar;
  let mockTraccarPort;
  let mockTraccarSocket;
  let eventId;
  let riderId;
  let deviceId;
  let prevBatchEnv;

  await t.test('setup server and test event', async () => {
    prevBatchEnv = process.env.WS_BATCH_MS;
    process.env.WS_BATCH_MS = '80';

    await new Promise((resolve) => {
      mockTraccar = new WebSocket.Server({ port: 0 }, () => {
        mockTraccarPort = mockTraccar.address().port;
        resolve();
      });
    });
    mockTraccar.on('connection', (sock) => { mockTraccarSocket = sock; });
    process.env.TRACCAR_HOST = `http://127.0.0.1:${mockTraccarPort}`;

    await new Promise((resolve) => {
      server = http.createServer(app);
      setupTraccarWsProxy(server);
      server.listen(0, () => {
        port = server.address().port;
        resolve();
      });
    });

    const ev = db.createEvent.run({ name: 'Scale Opt Test Event', date: '2027-01-17' });
    eventId = Number(ev.lastInsertRowid);
    deviceId = 770000 + eventId;
    const r = db.createRider.run({
      event_id: eventId,
      bib: 'SO-01',
      name: 'Scale Rider',
      pin: '1234',
      traccar_device_id: deviceId,
      color: '#00E5FF'
    });
    riderId = Number(r.lastInsertRowid);
  });

  await t.test('alerts micro-cache invalidates immediately on SOS create and resolve', async () => {
    const emptyRes = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/alerts?active=1`);
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.headers.get('cache-control'), 'public, max-age=3, stale-while-revalidate=10');
    assert.deepEqual(await emptyRes.json(), []);

    const createRes = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/alerts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rider_id: riderId,
        token: db.getRiderById.get(riderId).token,
        session_version: db.getEventById.get(eventId)?.rider_session_version ?? 1,
        type: 'MEDICAL',
        message: 'Uji SOS instan'
      })
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).alert;

    const afterCreateRes = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/alerts?active=1`);
    const activeList = await afterCreateRes.json();
    assert.equal(activeList.length, 1);
    assert.equal(activeList[0].id, created.id);

    const resolveRes = await fetch(`http://127.0.0.1:${port}/api/alerts/${created.id}/resolve`, { method: 'PUT' });
    assert.equal(resolveRes.status, 200);

    const afterResolveRes = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/alerts?active=1`);
    assert.deepEqual(await afterResolveRes.json(), []);
  });

  await t.test('public checkpoints & splits cache never leaks qr_token and invalidates on write', async () => {
    const cpCreate = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/checkpoints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'CP Test', km_distance: 10 })
    });
    assert.equal(cpCreate.status, 201);
    const cp = (await cpCreate.json()).checkpoint;
    assert.ok(cp.qr_token, 'Admin response should include qr_token');

    const pubCpRes = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/checkpoints`);
    const pubCps = await pubCpRes.json();
    assert.equal(pubCps.length, 1);
    assert.equal(pubCps[0].qr_token, undefined, 'Public checkpoint cache must never leak qr_token');

    const splitRes = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/splits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rider_id: riderId, checkpoint_id: cp.id })
    });
    assert.equal(splitRes.status, 201);

    const afterSplit = await (await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/splits`)).json();
    assert.equal(afterSplit.length, 1);
  });

  await t.test('virtual-cot sets public Cache-Control header on open events', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/events/${eventId}/virtual-cot`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=3, stale-while-revalidate=10');
    const body = await res.json();
    assert.equal(body.enabled, false);
  });

  await t.test('WS proxy coalesces rapid upstream position pings while delivering alerts immediately', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/traccar-ws?event_id=${eventId}`);
    await new Promise((resolve) => ws.on('open', resolve));
    const messages = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    await new Promise((r) => setTimeout(r, 100));

    // Send 3 rapid position updates for the same rider inside the 80ms batch window
    mockTraccarSocket.send(JSON.stringify({ positions: [{ deviceId, latitude: -7.1, longitude: 108.1, speed: 20 }] }));
    mockTraccarSocket.send(JSON.stringify({ positions: [{ deviceId, latitude: -7.2, longitude: 108.2, speed: 25 }] }));
    mockTraccarSocket.send(JSON.stringify({ positions: [{ deviceId, latitude: -7.3, longitude: 108.3, speed: 30 }] }));

    // Send an alert immediately via broadcastToClients — must arrive right away before batch flush
    broadcastToClients(JSON.stringify({ type: 'alert', alerts: [{ id: 1, type: 'SOS' }] }), eventId);
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(messages.some(m => m.type === 'alert'), 'SOS alert must bypass batching and deliver immediately');

    // Wait for batch window to flush
    await new Promise((r) => setTimeout(r, 130));
    const posFrames = messages.filter(m => Array.isArray(m.positions));
    assert.equal(posFrames.length, 1, `Expected 1 coalesced position frame, got ${posFrames.length}`);
    assert.equal(posFrames[0].positions[0].latitude, -7.3, 'Coalesced frame should keep the latest coordinate');

    ws.close();
  });

  await t.test('teardown', async () => {
    if (prevBatchEnv === undefined) delete process.env.WS_BATCH_MS;
    else process.env.WS_BATCH_MS = prevBatchEnv;
    closeUpstream();
    if (mockTraccarSocket) mockTraccarSocket.close();
    if (mockTraccar) await new Promise((r) => mockTraccar.close(r));
    if (server) await new Promise((r) => server.close(r));
    try { db.db.prepare('DELETE FROM events WHERE id = ?').run(eventId); } catch {}
  });
});
