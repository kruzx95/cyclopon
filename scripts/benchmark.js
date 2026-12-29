#!/usr/bin/env node

/**
 * CycloPon Automated Stress & Load Benchmark Suite
 * Simulates high concurrency race-day traffic:
 * 1. 100 concurrent WebSocket spectator clients receiving live broadcast fan-out
 * 2. 200 burst HTTP telemetry batch uploads and page views
 * 3. Measures latency percentiles (P50, P95, P99), RPS throughput, and memory RSS
 */

const http = require('node:http');
const { performance } = require('node:perf_hooks');
const WebSocket = require('ws');
const app = require('../server');
const db = require('../db/database');
const { setupTraccarWsProxy, closeUpstream } = require('../lib/traccar-ws-proxy');
const { flushQueue } = require('../lib/traffic-queue');

function parseCliInt(flag, fallback, min = 1, max = 100000) {
  const prefix = `--${flag}=`;
  const match = process.argv.find(a => a.startsWith(prefix));
  if (!match) return fallback;
  const val = Number(match.slice(prefix.length));
  return Number.isFinite(val) ? Math.min(max, Math.max(min, Math.floor(val))) : fallback;
}

const WS_CONCURRENCY = parseCliInt('ws', 100, 1, 20000);
const RIDERS_COUNT = parseCliInt('riders', 1, 1, 500);
const WS_BROADCAST_ROUNDS = parseCliInt('rounds', 20, 1, 200);
const HTTP_REQUESTS_COUNT = parseCliInt('http', 200, 1, 50000);
const HTTP_CONCURRENCY = parseCliInt('concurrency', 20, 1, 500);

async function runBenchmark() {
  console.log('='.repeat(70));
  console.log('🚴 CYCLOPON LIVE TRACKER — PERFORMANCE & STRESS BENCHMARK');
  console.log('='.repeat(70));

  const memStart = process.memoryUsage();
  let mockTraccarServer = null;
  let mockTraccarSocket = null;
  let appServer = null;
  let appPort = 0;
  let eventId = null;
  let riderId = null;
  let isolatedEventId = null;

  // 1. Setup Mock Traccar Server
  await new Promise((resolve) => {
    mockTraccarServer = new WebSocket.Server({ port: 0 }, () => resolve());
  });
  const mockPort = mockTraccarServer.address().port;
  mockTraccarServer.on('connection', (sock) => {
    mockTraccarSocket = sock;
  });
  process.env.TRACCAR_HOST = `http://127.0.0.1:${mockPort}`;

  // 2. Setup CycloPon Server on Dynamic Port
  await new Promise((resolve) => {
    appServer = http.createServer(app);
    setupTraccarWsProxy(appServer);
    appServer.listen(0, () => {
      appPort = appServer.address().port;
      resolve();
    });
  });

  // Isolated benchmark event + rider. All telemetry and simulated Traccar
  // positions land on this event and are removed at teardown, so real event,
  // rider and leaderboard data is never touched.
  const benchEventRes = db.createEvent.run({
    name: `Benchmark Race ${new Date().toISOString()}`,
    date: new Date().toISOString().substring(0, 10)
  });
  eventId = Number(benchEventRes.lastInsertRowid);
  isolatedEventId = eventId;
  const BENCH_DEVICE_BASE = 9000000 + (eventId % 100000) * 1000;

  const benchDeviceIds = [];
  for (let r = 0; r < RIDERS_COUNT; r++) {
    const devId = BENCH_DEVICE_BASE + r;
    const riderRes = db.createRider.run({
      event_id: eventId,
      bib: `BM-${String(r + 1).padStart(2, '0')}`,
      name: `Benchmark Rider ${r + 1}`,
      pin: '0000',
      traccar_device_id: devId,
      color: '#00E5FF'
    });
    if (r === 0) riderId = Number(riderRes.lastInsertRowid);
    benchDeviceIds.push(devId);
  }

  const benchRiderToken = db.getRiderById.get(riderId)?.token || '';
  const batchMs = Number(process.env.WS_BATCH_MS || 0);
  console.log(`\n[1/3] Benchmarking WebSocket Fan-out (${WS_CONCURRENCY} viewers, ${RIDERS_COUNT} riders, batch=${batchMs}ms)...`);
  const wsStartTime = performance.now();
  const clients = [];
  let totalMessagesReceived = 0;
  const latencies = [];

  // Connect WS clients in waves so local OS listen backlog never overflows
  const WAVE_SIZE = 150;
  for (let offset = 0; offset < WS_CONCURRENCY; offset += WAVE_SIZE) {
    const count = Math.min(WAVE_SIZE, WS_CONCURRENCY - offset);
    const wave = [];
    for (let i = 0; i < count; i++) {
      const ws = new WebSocket(`ws://127.0.0.1:${appPort}/traccar-ws?event_id=${eventId}`);
      clients.push(ws);
      ws.on('message', (data) => {
        totalMessagesReceived++;
        try {
          const payload = JSON.parse(data.toString());
          if (payload._t) {
            latencies.push(performance.now() - payload._t);
          }
        } catch (e) {}
      });
      wave.push(
        new Promise((res, rej) => {
          ws.on('open', res);
          ws.on('error', rej);
        })
      );
    }
    await Promise.all(wave);
  }

  const wsConnectDuration = performance.now() - wsStartTime;
  console.log(`  ✔ ${WS_CONCURRENCY} WebSocket clients connected in ${wsConnectDuration.toFixed(1)} ms`);

  // Wait for upstream handshake
  await new Promise((r) => setTimeout(r, 100));

  // Send broadcast rounds through Traccar upstream (all riders per round)
  const expectedTotalMessages = WS_CONCURRENCY * WS_BROADCAST_ROUNDS;
  const broadcastStart = performance.now();

  for (let round = 0; round < WS_BROADCAST_ROUNDS; round++) {
    if (mockTraccarSocket) {
      mockTraccarSocket.send(
        JSON.stringify({
          _t: performance.now(),
          positions: benchDeviceIds.map((devId, idx) => ({
            deviceId: devId,
            latitude: -6.9 + round * 0.001 + idx * 0.0001,
            longitude: 107.6,
            speed: 30
          }))
        })
      );
    }
    await new Promise((r) => setTimeout(r, 15));
  }

  // Allow fan-out distribution to settle
  await new Promise((r) => setTimeout(r, Math.max(250, batchMs + 200)));

  const broadcastDuration = performance.now() - broadcastStart;
  const avgWsLatency = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
  latencies.sort((a, b) => a - b);
  const p95WsLatency = latencies[Math.floor(latencies.length * 0.95)] || 0;

  console.log(`  ✔ Broadcast delivered ${totalMessagesReceived}/${expectedTotalMessages} messages`);
  console.log(`  ✔ Fan-out Latency: avg=${avgWsLatency.toFixed(2)} ms, P95=${p95WsLatency.toFixed(2)} ms`);

  // Close WS clients
  for (const c of clients) c.close();
  await new Promise((r) => setTimeout(r, 100));

  console.log(`\n[2/3] Benchmarking Concurrent HTTP Requests (${HTTP_REQUESTS_COUNT} requests, c=${HTTP_CONCURRENCY})...`);
  const httpLatencies = [];
  let httpSuccess = 0;
  let httpFailed = 0;

  const spectatorPaths = [
    `/api/events/${eventId}`,
    `/api/events/${eventId}/riders`,
    `/api/events/${eventId}/checkpoints`,
    `/api/events/${eventId}/splits`,
    `/api/events/${eventId}/sponsors`,
    `/api/events/${eventId}/positions/latest`,
    `/api/events/${eventId}/virtual-cot`,
    `/api/events/${eventId}/alerts?active=1`
  ];

  async function makeHttpRequest(index) {
    const t0 = performance.now();
    try {
      let res;
      if (index % 10 === 0) {
        // Telemetry batch POST
        res = await fetch(`http://127.0.0.1:${appPort}/api/events/${eventId}/history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-rider-token': benchRiderToken },
          body: JSON.stringify({
            rider_id: riderId,
            latitude: -6.9175,
            longitude: 107.6191,
            speed: 25.5,
            distance_km: 12.4
          })
        });
      } else {
        const target = spectatorPaths[index % spectatorPaths.length];
        res = await fetch(`http://127.0.0.1:${appPort}${target}`, {
          headers: { 'User-Agent': 'BenchmarkBot', 'Accept-Encoding': 'gzip' }
        });
      }

      if (res.ok) httpSuccess++;
      else httpFailed++;
    } catch (e) {
      httpFailed++;
    } finally {
      httpLatencies.push(performance.now() - t0);
    }
  }

  const httpStart = performance.now();
  let pendingIdx = 0;
  async function worker() {
    while (pendingIdx < HTTP_REQUESTS_COUNT) {
      const idx = pendingIdx++;
      await makeHttpRequest(idx);
    }
  }

  const workers = Array.from({ length: HTTP_CONCURRENCY }, () => worker());
  await Promise.all(workers);

  const httpDuration = performance.now() - httpStart;
  const httpRps = (HTTP_REQUESTS_COUNT / (httpDuration / 1000)).toFixed(1);
  httpLatencies.sort((a, b) => a - b);
  const p50Http = httpLatencies[Math.floor(httpLatencies.length * 0.5)].toFixed(2);
  const p95Http = httpLatencies[Math.floor(httpLatencies.length * 0.95)].toFixed(2);
  const p99Http = httpLatencies[Math.floor(httpLatencies.length * 0.99)].toFixed(2);
  const maxHttp = httpLatencies[httpLatencies.length - 1].toFixed(2);

  // Flush remaining in-memory traffic queues
  flushQueue();

  const memEnd = process.memoryUsage();
  const rssDeltaMb = ((memEnd.rss - memStart.rss) / (1024 * 1024)).toFixed(2);
  const heapUsedMb = (memEnd.heapUsed / (1024 * 1024)).toFixed(2);

  console.log(`\n[3/3] BENCHMARK RESULTS SUMMARY:`);
  console.log('-'.repeat(70));
  console.log(`• Concurrent WebSocket Viewers  : ${WS_CONCURRENCY} clients`);
  const packetCountNote = batchMs > 0
    ? `coalesced frames (${totalMessagesReceived} delivered for ${WS_CONCURRENCY} clients)`
    : `${totalMessagesReceived}/${expectedTotalMessages} packets`;
  console.log(`• WS Fan-out Packet Delivery    : ${packetCountNote}`);
  console.log(`• WS Fan-out Avg / P95 Latency  : ${avgWsLatency.toFixed(2)} ms / ${p95WsLatency.toFixed(2)} ms`);
  console.log(`• HTTP Throughput (RPS)         : ${httpRps} req/sec`);
  console.log(`• HTTP Latency (P50 / P95 / P99): ${p50Http} ms / ${p95Http} ms / ${p99Http} ms (Max: ${maxHttp} ms)`);
  console.log(`• HTTP Error Rate               : ${(httpFailed / HTTP_REQUESTS_COUNT * 100).toFixed(2)}% (${httpSuccess} OK / ${httpFailed} failed)`);
  console.log(`• Memory Heap Used / RSS Delta  : ${heapUsedMb} MB / ${rssDeltaMb} MB`);
  console.log('-'.repeat(70));

  const allPassed = httpFailed === 0 && (batchMs > 0 ? totalMessagesReceived >= WS_CONCURRENCY : totalMessagesReceived >= expectedTotalMessages * 0.95);
  if (allPassed) {
    console.log('🏆 BENCHMARK STATUS: EXCELLENT / ALL PERFORMANCE CRITERIA PASSED');
  } else {
    console.log('⚠️ BENCHMARK STATUS: SOME CRITERIA FAILED');
  }
  console.log('='.repeat(70) + '\n');

  // Teardown
  closeUpstream();
  if (mockTraccarSocket) mockTraccarSocket.close();
  if (mockTraccarServer) await new Promise((r) => mockTraccarServer.close(r));
  if (appServer) await new Promise((r) => appServer.close(r));

  // Remove the isolated benchmark event (riders & positions cascade)
  if (isolatedEventId) {
    try {
      db.db.prepare('DELETE FROM events WHERE id = ?').run(isolatedEventId);
    } catch (e) {
      console.error('Failed to clean up benchmark event:', e.message);
    }
  }

  process.exit(allPassed ? 0 : 1);
}

runBenchmark().catch((err) => {
  console.error('Fatal benchmark error:', err);
  process.exit(1);
});
