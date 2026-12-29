#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { performance } = require('node:perf_hooks');
const WebSocket = require('ws');

const DEFAULTS = {
  baseUrl: 'http://127.0.0.1:3000',
  eventId: null,
  pin: '',
  mode: 'ws',
  stages: [500, 1000, 2000, 5000],
  pollStages: null,
  endpoint: '',
  hold: 120,
  ramp: 10,
  cooldown: 5,
  connectTimeoutMs: 15000,
  requestTimeoutMs: 10000,
  pollIntervalMinMs: 4500,
  pollIntervalMaxMs: 6500,
  syncStart: false,
  reconnect: false,
  riders: 50,
  riderInterval: 45,
  riderPrefix: 'LT-',
  riderLat: -7.328056,
  riderLon: 108.229362,
  duration: 0,
  withRiders: false,
  label: 'run',
  outDir: path.join(__dirname, '..', 'loadtest-results'),
  userAgent: 'CycloPonLoadTest/1.0'
};

function parseList(value) {
  return String(value)
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
    .map(Number);
}

function parseBool(value, flag) {
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  throw new Error(`Nilai boolean tidak valid untuk --${flag}: ${value}`);
}

function parseArgs(argv) {
  const cfg = { ...DEFAULTS };
  const numericFlags = {
    event: ['eventId', 'int'],
    hold: ['hold', 'float'],
    ramp: ['ramp', 'float'],
    cooldown: ['cooldown', 'float'],
    'connect-timeout': ['connectTimeoutMs', 'int'],
    'request-timeout': ['requestTimeoutMs', 'int'],
    'poll-min': ['pollIntervalMinMs', 'int'],
    'poll-max': ['pollIntervalMaxMs', 'int'],
    riders: ['riders', 'int'],
    'rider-interval': ['riderInterval', 'float'],
    lat: ['riderLat', 'float'],
    lon: ['riderLon', 'float'],
    duration: ['duration', 'float']
  };
  const stringFlags = {
    url: 'baseUrl',
    pin: 'pin',
    mode: 'mode',
    endpoint: 'endpoint',
    'rider-prefix': 'riderPrefix',
    label: 'label',
    out: 'outDir',
    'user-agent': 'userAgent'
  };
  const booleanFlags = {
    'sync-start': 'syncStart',
    reconnect: 'reconnect',
    'with-riders': 'withRiders'
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      cfg.help = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      throw new Error(`Argumen tidak dikenal: ${arg}`);
    }

    let flag;
    let value;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flag = arg.slice(2, eq);
      value = arg.slice(eq + 1);
    } else {
      flag = arg.slice(2);
      if (booleanFlags[flag]) {
        value = 'true';
      } else {
        if (i + 1 >= argv.length) throw new Error(`Nilai untuk --${flag} tidak ada`);
        value = argv[++i];
      }
    }

    if (booleanFlags[flag]) {
      cfg[booleanFlags[flag]] = parseBool(value, flag);
    } else if (flag === 'stages') {
      cfg.stages = parseList(value);
    } else if (flag === 'poll-stages') {
      cfg.pollStages = parseList(value);
    } else if (stringFlags[flag]) {
      cfg[stringFlags[flag]] = value;
    } else if (numericFlags[flag]) {
      const [key, kind] = numericFlags[flag];
      const num = Number(value);
      if (!Number.isFinite(num)) throw new Error(`Nilai numerik tidak valid untuk --${flag}: ${value}`);
      cfg[key] = kind === 'int' ? Math.floor(num) : num;
    } else {
      throw new Error(`Opsi tidak dikenal: --${flag}`);
    }
  }

  return validateConfig(cfg);
}

function validateConfig(cfg) {
  cfg.baseUrl = String(cfg.baseUrl || '').replace(/\/+$/, '');
  let parsedUrl;
  try {
    parsedUrl = new URL(cfg.baseUrl);
  } catch {
    throw new Error(`URL tidak valid: ${cfg.baseUrl}`);
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('URL harus memakai http:// atau https://');
  }
  if (!cfg.help) {
    if (!Number.isInteger(cfg.eventId) || cfg.eventId <= 0) {
      throw new Error('--event wajib diisi dengan ID event uji');
    }
    if (!['ws', 'polling', 'riders', 'all'].includes(cfg.mode)) {
      throw new Error('--mode harus ws, polling, riders, atau all');
    }
    if (!Array.isArray(cfg.stages) || !cfg.stages.length || cfg.stages.some(n => !Number.isInteger(n) || n <= 0)) {
      throw new Error('--stages harus berupa daftar angka positif, mis. 500,1000,2000,5000');
    }
    if (cfg.pollStages != null && (!Array.isArray(cfg.pollStages) || !cfg.pollStages.length || cfg.pollStages.some(n => !Number.isInteger(n) || n <= 0))) {
      throw new Error('--poll-stages harus berupa daftar angka positif');
    }
    if (cfg.hold <= 0) throw new Error('--hold harus lebih dari 0');
    if (cfg.ramp < 0) throw new Error('--ramp tidak boleh negatif');
    if (cfg.cooldown < 0) throw new Error('--cooldown tidak boleh negatif');
    if (cfg.pollIntervalMinMs <= 0 || cfg.pollIntervalMaxMs < cfg.pollIntervalMinMs) {
      throw new Error('--poll-min dan --poll-max harus valid dan poll-min <= poll-max');
    }
    if (!Number.isInteger(cfg.riders) || cfg.riders < 0) throw new Error('--riders harus bilangan bulat >= 0');
    if (cfg.riderInterval <= 0) throw new Error('--rider-interval harus lebih dari 0');
    if (cfg.duration < 0) throw new Error('--duration tidak boleh negatif');
  }
  return cfg;
}

function printHelp() {
  console.log(`Pemakaian:
  node scripts/loadtest-viewers.js --url URL --event ID [opsi]

Mode:
  --mode ws        uji WebSocket /traccar-ws bertahap (default)
  --mode polling   uji fallback GET positions/latest
  --mode riders    simulator rider saja
  --mode all       simulator rider + uji WS + uji polling dalam satu run

Opsi:
  --url URL                base URL target (default http://127.0.0.1:3000)
  --event ID               ID event uji (wajib)
  --pin PIN                PIN akses event (opsional)
  --stages 500,1000,...    tahap jumlah penonton (default 500,1000,2000,5000)
  --poll-stages LIST       tahap polling (default sama dengan --stages)
  --hold DETIK             durasi tahan per tahap (default 120)
  --ramp DETIK             durasi ramp koneksi/start (default 10; 0 = serentak)
  --cooldown DETIK         jeda antar tahap (default 5)
  --connect-timeout MS     timeout handshake WS (default 15000)
  --request-timeout MS     timeout request HTTP (default 10000)
  --poll-min MS            jeda polling minimum (default 4500)
  --poll-max MS            jeda polling maksimum (default 6500)
  --sync-start             polling: semua penonton request pertama serentak
  --reconnect              WS: reconnect otomatis setelah putus
  --endpoint PATH          path polling (default /api/events/ID/positions/latest)
  --with-riders            aktifkan simulator rider di mode ws/polling
  --riders N               jumlah rider simulator (default 50)
  --rider-interval DETIK   interval kirim tiap rider (default 45)
  --rider-prefix PREFIX    prefix BIB rider uji (default LT-)
  --lat / --lon            koordinat awal rider uji
  --duration DETIK         batas waktu mode riders (0 = sampai Ctrl+C)
  --label NAMA             label hasil, mis. before atau after
  --out DIR                folder hasil (default loadtest-results)
  --user-agent STRING      User-Agent request dan WebSocket
  --help                   tampilkan bantuan

Contoh:
  node scripts/loadtest-viewers.js --url https://uji.domain --event 123 --pin 4567 --label before --mode ws
  node scripts/loadtest-viewers.js --url https://uji.domain --event 123 --label before --mode all --hold 120
  node scripts/loadtest-viewers.js --url https://uji.domain --event 123 --mode riders --riders 50 --duration 300`);
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function abortableSleep(ms, signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve();
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function round(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
}

function bump(map, key) {
  map[key] = (map[key] || 0) + 1;
}

class Reservoir {
  constructor(limit) {
    this.limit = limit;
    this.count = 0;
    this.values = [];
  }

  push(value) {
    if (!Number.isFinite(value)) return;
    this.count++;
    if (this.values.length < this.limit) {
      this.values.push(value);
      return;
    }
    const idx = Math.floor(Math.random() * this.count);
    if (idx < this.limit) this.values[idx] = value;
  }

  percentile(p) {
    if (!this.values.length) return null;
    const sorted = [...this.values].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return round(sorted[idx]);
  }
}

function joinUrl(base, pathname) {
  return `${base.replace(/\/+$/, '')}${pathname}`;
}

function defaultEndpoint(cfg) {
  return `/api/events/${cfg.eventId}/positions/latest`;
}

function buildWsUrl(cfg) {
  const url = new URL(cfg.baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/traccar-ws';
  url.search = '';
  url.searchParams.set('event_id', String(cfg.eventId));
  if (cfg.pin) url.searchParams.set('pin', cfg.pin);
  return url.toString();
}

function createAgent(cfg, maxSockets) {
  const isHttps = cfg.baseUrl.startsWith('https:');
  const Agent = isHttps ? https.Agent : http.Agent;
  return new Agent({
    keepAlive: true,
    maxSockets: Math.max(1, maxSockets),
    maxFreeSockets: Math.max(1, Math.min(maxSockets, 500))
  });
}

function requestOnce(urlString, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const lib = url.protocol === 'https:' ? https : http;
    const started = performance.now();
    const headers = { 'User-Agent': options.userAgent || 'CycloPonLoadTest/1.0', ...(options.headers || {}) };
    const bodyBuf = options.body != null ? Buffer.from(options.body) : null;
    if (bodyBuf) headers['Content-Length'] = bodyBuf.length;

    const req = lib.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: options.method || 'GET',
      headers,
      agent: options.agent,
      timeout: options.timeoutMs || 10000
    }, res => {
      let bytes = 0;
      res.on('data', chunk => { bytes += chunk.length; });
      res.on('end', () => resolve({ status: res.statusCode, bytes, latencyMs: performance.now() - started }));
      res.on('error', reject);
    });

    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (bodyBuf) req.end(bodyBuf);
    else req.end();
  });
}

function createWsStats() {
  return {
    connectLatency: new Reservoir(10000),
    latency: new Reservoir(20000),
    firstMessage: new Reservoir(5000),
    connectFailures: 0,
    connected: 0,
    liveAtStart: 0,
    earlyCloses: 0,
    messages: 0,
    bytes: 0,
    disconnects: 0,
    reconnectAttempts: 0,
    reconnectSuccesses: 0,
    closeCodes: {},
    measuring: false
  };
}

function createPollStats() {
  return {
    requests: 0,
    ok: 0,
    errors: 0,
    bytes: 0,
    statusCounts: {},
    latency: new Reservoir(20000),
    measuring: false
  };
}

function createRiderStats() {
  return {
    requests: 0,
    ok: 0,
    errors: 0,
    statusCounts: {},
    latency: new Reservoir(5000)
  };
}

function extractLatencySamples(data, stats) {
  try {
    const payload = JSON.parse(data.toString());
    const positions = Array.isArray(payload.positions) ? payload.positions : [];
    for (const pos of positions.slice(0, 5)) {
      const ts = pos && (pos.fixTime || pos.deviceTime);
      if (!ts) continue;
      const parsed = Date.parse(ts);
      if (!Number.isFinite(parsed)) continue;
      const lag = Date.now() - parsed;
      if (lag >= -1000 && lag <= 60000) stats.latency.push(Math.max(0, lag));
    }
  } catch {}
}

async function runWsStage(cfg, target) {
  const wsUrl = buildWsUrl(cfg);
  const stats = createWsStats();
  const clients = [];
  const sockets = new Set();
  let closing = false;
  const keepReconnect = cfg.reconnect;

  const scheduleReconnect = (state) => {
    if (closing || !keepReconnect || state.reconnectTimer) return;
    const delayMs = 2000 + Math.floor(Math.random() * 750);
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      if (closing) return;
      stats.reconnectAttempts++;
      openSocket(state, true).then(ok => {
        if (ok && !closing) stats.reconnectSuccesses++;
      });
    }, delayMs);
  };

  const openSocket = (state, isReconnect) => new Promise(resolve => {
    const started = performance.now();
    let settled = false;
    let didOpen = false;
    let ws;

    try {
      ws = new WebSocket(wsUrl, {
        perMessageDeflate: false,
        handshakeTimeout: cfg.connectTimeoutMs,
        headers: { 'User-Agent': cfg.userAgent }
      });
    } catch {
      if (!isReconnect) stats.connectFailures++;
      resolve(false);
      return;
    }

    state.ws = ws;
    sockets.add(ws);

    const connectTimer = setTimeout(() => {
      if (settled) return;
      try { ws.terminate(); } catch {}
      finish(false);
    }, cfg.connectTimeoutMs + 1000);

    function finish(ok) {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      if (ok) {
        stats.connectLatency.push(performance.now() - started);
        if (!isReconnect) stats.connected++;
        resolve(true);
      } else {
        if (!isReconnect) stats.connectFailures++;
        resolve(false);
        if (isReconnect && stats.measuring) scheduleReconnect(state);
      }
    }

    ws.on('open', () => {
      didOpen = true;
      state.firstMessageSeen = false;
      finish(true);
    });

    ws.on('message', data => {
      if (!stats.measuring) return;
      const size = Buffer.isBuffer(data) ? data.length : Buffer.byteLength(data);
      stats.messages++;
      stats.bytes += size;
      if (!state.firstMessageSeen) {
        state.firstMessageSeen = true;
        stats.firstMessage.push(performance.now() - started);
      }
      if (stats.messages % 10 === 0) extractLatencySamples(data, stats);
    });

    ws.on('error', () => {
      if (!settled) finish(false);
    });

    ws.on('close', code => {
      sockets.delete(ws);
      if (!settled) {
        finish(false);
        return;
      }
      if (!didOpen || closing) return;
      bump(stats.closeCodes, String(code));
      if (!stats.measuring) {
        stats.earlyCloses++;
        return;
      }
      stats.disconnects++;
      if (keepReconnect) scheduleReconnect(state);
    });
  });

  const stageStarted = performance.now();
  const connectPromises = [];
  for (let i = 0; i < target; i++) {
    const state = { ws: null, firstMessageSeen: false, reconnectTimer: null };
    clients.push(state);
    const delayMs = cfg.ramp > 0 ? (i / target) * cfg.ramp * 1000 : 0;
    connectPromises.push((async () => {
      if (delayMs > 0) await sleep(delayMs);
      if (closing) return;
      await openSocket(state, false);
    })());
  }

  await Promise.all(connectPromises);
  const connectPhaseMs = performance.now() - stageStarted;
  stats.liveAtStart = Array.from(sockets).filter(ws => ws.readyState === WebSocket.OPEN).length;

  stats.measuring = true;
  const measureStart = performance.now();
  await sleep(cfg.hold * 1000);
  const holdSeconds = (performance.now() - measureStart) / 1000;
  stats.measuring = false;

  closing = true;
  for (const state of clients) {
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  }
  for (const ws of sockets) {
    try { ws.close(1000); } catch {}
  }
  await sleep(500);
  for (const ws of sockets) {
    try { ws.terminate(); } catch {}
  }
  sockets.clear();

  const callers = stats.liveAtStart || 0;
  return {
    mode: 'ws',
    stage: target,
    targetViewers: target,
    connected: stats.liveAtStart,
    handshakeOpened: stats.connected,
    handshakeFailures: stats.connectFailures,
    earlyCloses: stats.earlyCloses,
    connectFailures: target - stats.liveAtStart,
    connectSuccessPct: round((stats.liveAtStart / target) * 100),
    connectPhaseMs: round(connectPhaseMs),
    connectP50Ms: stats.connectLatency.percentile(50),
    connectP95Ms: stats.connectLatency.percentile(95),
    holdSeconds: round(holdSeconds),
    messages: stats.messages,
    bytes: stats.bytes,
    avgMessageBytes: stats.messages ? round(stats.bytes / stats.messages) : 0,
    messagesPerSec: holdSeconds > 0 ? round(stats.messages / holdSeconds) : 0,
    bytesPerViewerPerSec: callers > 0 && holdSeconds > 0 ? round(stats.bytes / callers / holdSeconds) : 0,
    egressMbps: holdSeconds > 0 ? round((stats.bytes * 8) / 1e6 / holdSeconds) : 0,
    p95LatencyMs: stats.latency.percentile(95),
    p95FirstMessageMs: stats.firstMessage.percentile(95),
    latencySamples: stats.latency.count,
    disconnects: stats.disconnects,
    reconnectAttempts: stats.reconnectAttempts,
    reconnectSuccesses: stats.reconnectSuccesses,
    closeCodes: stats.closeCodes
  };
}

async function runPollingStage(cfg, target) {
  const stats = createPollStats();
  const controller = new AbortController();
  const endpoint = cfg.endpoint || defaultEndpoint(cfg);
  const url = joinUrl(cfg.baseUrl, endpoint);
  const headers = { 'Accept-Encoding': 'gzip, br' };
  if (cfg.pin) headers['x-event-pin'] = cfg.pin;
  const maxSockets = Math.min(Math.max(target, 20), 1500);
  const agent = createAgent(cfg, maxSockets);

  const runViewer = (index) => (async () => {
    const initialDelayMs = cfg.ramp > 0
      ? (index / target) * cfg.ramp * 1000
      : (cfg.syncStart ? 0 : Math.random() * cfg.pollIntervalMaxMs);
    await abortableSleep(initialDelayMs, controller.signal);
    if (controller.signal.aborted) return;

    while (!controller.signal.aborted) {
      try {
        const res = await requestOnce(url, {
          headers,
          agent,
          userAgent: cfg.userAgent,
          timeoutMs: cfg.requestTimeoutMs
        });
        if (stats.measuring) {
          stats.requests++;
          if (res.status >= 200 && res.status < 300) stats.ok++;
          else stats.errors++;
          bump(stats.statusCounts, String(res.status));
          stats.bytes += res.bytes;
          stats.latency.push(res.latencyMs);
        }
      } catch {
        if (stats.measuring) {
          stats.requests++;
          stats.errors++;
          bump(stats.statusCounts, 'network');
        }
      }

      const jitterMs = cfg.pollIntervalMinMs + Math.random() * (cfg.pollIntervalMaxMs - cfg.pollIntervalMinMs);
      await abortableSleep(jitterMs, controller.signal);
    }
  })();

  const loops = [];
  for (let i = 0; i < target; i++) loops.push(runViewer(i));

  if (cfg.ramp > 0) await sleep(cfg.ramp * 1000);
  stats.measuring = true;
  const measureStart = performance.now();
  await sleep(cfg.hold * 1000);
  const holdSeconds = (performance.now() - measureStart) / 1000;
  stats.measuring = false;

  controller.abort();
  agent.destroy();
  await Promise.allSettled(loops);

  const servedViewers = target;
  return {
    mode: 'polling',
    stage: target,
    targetViewers: target,
    endpoint,
    holdSeconds: round(holdSeconds),
    requests: stats.requests,
    ok: stats.ok,
    errors: stats.errors,
    errorPct: stats.requests > 0 ? round((stats.errors / stats.requests) * 100) : 0,
    statusCounts: stats.statusCounts,
    bytes: stats.bytes,
    avgResponseBytes: stats.ok > 0 ? round(stats.bytes / stats.ok) : 0,
    reqPerSec: holdSeconds > 0 ? round(stats.requests / holdSeconds) : 0,
    bytesPerViewerPerSec: servedViewers > 0 && holdSeconds > 0 ? round(stats.bytes / servedViewers / holdSeconds) : 0,
    egressMbps: holdSeconds > 0 ? round((stats.bytes * 8) / 1e6 / holdSeconds) : 0,
    p50HttpMs: stats.latency.percentile(50),
    p95HttpMs: stats.latency.percentile(95),
    p99HttpMs: stats.latency.percentile(99),
    latencySamples: stats.latency.count
  };
}

function startRiderSimulator(cfg) {
  const stats = createRiderStats();
  const controller = new AbortController();
  const agent = createAgent(cfg, Math.min(Math.max(cfg.riders, 5), 200));
  const url = joinUrl(cfg.baseUrl, '/api/osmand');
  const started = performance.now();
  const riders = [];
  for (let i = 0; i < cfg.riders; i++) {
    riders.push({ bib: `${cfg.riderPrefix}${String(i + 1).padStart(2, '0')}`, tick: 0 });
  }

  const spawnWindowMs = Math.min(cfg.riderInterval * 1000, 10000);
  const loops = riders.map((rider, idx) => (async () => {
    const offsetMs = (idx / Math.max(1, riders.length)) * spawnWindowMs;
    await abortableSleep(offsetMs, controller.signal);
    while (!controller.signal.aborted) {
      rider.tick++;
      const phase = rider.tick + idx * 0.37;
      const lat = cfg.riderLat + Math.sin(phase / 6) * 0.01 + idx * 0.00005;
      const lon = cfg.riderLon + Math.cos(phase / 7) * 0.01;
      const body = new URLSearchParams({
        event_id: String(cfg.eventId),
        id: rider.bib,
        lat: lat.toFixed(6),
        lon: lon.toFixed(6),
        speed: '20',
        batt: '85'
      }).toString();

      try {
        const res = await requestOnce(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          agent,
          userAgent: cfg.userAgent,
          timeoutMs: cfg.requestTimeoutMs
        });
        stats.requests++;
        bump(stats.statusCounts, String(res.status));
        if (res.status >= 200 && res.status < 300) stats.ok++;
        else stats.errors++;
        stats.latency.push(res.latencyMs);
      } catch {
        stats.requests++;
        stats.errors++;
        bump(stats.statusCounts, 'network');
      }

      await abortableSleep(cfg.riderInterval * 1000, controller.signal);
    }
  })());

  const done = Promise.allSettled(loops);

  return {
    async stop() {
      controller.abort();
      agent.destroy();
      await done;
      const durationSec = Math.max(0.001, (performance.now() - started) / 1000);
      return {
        mode: 'riders',
        riders: cfg.riders,
        intervalSec: cfg.riderInterval,
        durationSec: round(durationSec),
        requests: stats.requests,
        ok: stats.ok,
        errors: stats.errors,
        errorPct: stats.requests > 0 ? round((stats.errors / stats.requests) * 100) : 0,
        statusCounts: stats.statusCounts,
        reqPerSec: round(stats.requests / durationSec),
        p50LatencyMs: stats.latency.percentile(50),
        p95LatencyMs: stats.latency.percentile(95)
      };
    }
  };
}

function buildMeta(cfg) {
  const pollStages = cfg.mode === 'all' || cfg.mode === 'polling'
    ? (cfg.pollStages || cfg.stages)
    : null;
  return {
    tool: 'scripts/loadtest-viewers.js',
    label: cfg.label,
    mode: cfg.mode,
    baseUrl: cfg.baseUrl,
    eventId: cfg.eventId,
    pinProvided: Boolean(cfg.pin),
    startedAt: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    config: {
      stages: cfg.stages,
      pollStages,
      endpoint: cfg.endpoint || defaultEndpoint(cfg),
      holdSec: cfg.hold,
      rampSec: cfg.ramp,
      cooldownSec: cfg.cooldown,
      connectTimeoutMs: cfg.connectTimeoutMs,
      requestTimeoutMs: cfg.requestTimeoutMs,
      pollIntervalMinMs: cfg.pollIntervalMinMs,
      pollIntervalMaxMs: cfg.pollIntervalMaxMs,
      syncStart: cfg.syncStart,
      reconnect: cfg.reconnect,
      withRiders: cfg.mode === 'all' || cfg.withRiders,
      riders: cfg.riders,
      riderIntervalSec: cfg.riderInterval,
      riderPrefix: cfg.riderPrefix,
      riderLat: cfg.riderLat,
      riderLon: cfg.riderLon,
      durationSec: cfg.duration
    }
  };
}

const CSV_COLUMNS = [
  'run_label',
  'started_at',
  'mode',
  'stage',
  'target_viewers',
  'hold_seconds',
  'connected',
  'handshake_opened',
  'handshake_failures',
  'early_closes',
  'connect_failures',
  'connect_success_pct',
  'connect_p95_ms',
  'disconnects',
  'reconnect_attempts',
  'reconnect_successes',
  'close_codes',
  'messages',
  'bytes',
  'avg_message_bytes',
  'messages_per_sec',
  'bytes_per_viewer_per_sec',
  'egress_mbps',
  'p95_latency_ms',
  'p95_first_message_ms',
  'requests',
  'http_ok',
  'http_errors',
  'http_error_pct',
  'req_per_sec',
  'avg_response_bytes',
  'p50_http_ms',
  'p95_http_ms',
  'p99_http_ms',
  'riders',
  'rider_interval_sec'
];

function csvCell(value) {
  if (value == null) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildCsvRows(cfg, result) {
  const startedAt = result.meta.startedAt;
  const rows = [];

  for (const stage of result.ws || []) {
    rows.push({
      run_label: cfg.label,
      started_at: startedAt,
      mode: 'ws',
      stage: stage.stage,
      target_viewers: stage.targetViewers,
      hold_seconds: stage.holdSeconds,
      connected: stage.connected,
      handshake_opened: stage.handshakeOpened,
      handshake_failures: stage.handshakeFailures,
      early_closes: stage.earlyCloses,
      connect_failures: stage.connectFailures,
      connect_success_pct: stage.connectSuccessPct,
      connect_p95_ms: stage.connectP95Ms,
      disconnects: stage.disconnects,
      reconnect_attempts: stage.reconnectAttempts,
      reconnect_successes: stage.reconnectSuccesses,
      close_codes: stage.closeCodes,
      messages: stage.messages,
      bytes: stage.bytes,
      avg_message_bytes: stage.avgMessageBytes,
      messages_per_sec: stage.messagesPerSec,
      bytes_per_viewer_per_sec: stage.bytesPerViewerPerSec,
      egress_mbps: stage.egressMbps,
      p95_latency_ms: stage.p95LatencyMs,
      p95_first_message_ms: stage.p95FirstMessageMs
    });
  }

  for (const stage of result.polling || []) {
    rows.push({
      run_label: cfg.label,
      started_at: startedAt,
      mode: 'polling',
      stage: stage.stage,
      target_viewers: stage.targetViewers,
      hold_seconds: stage.holdSeconds,
      bytes: stage.bytes,
      bytes_per_viewer_per_sec: stage.bytesPerViewerPerSec,
      egress_mbps: stage.egressMbps,
      requests: stage.requests,
      http_ok: stage.ok,
      http_errors: stage.errors,
      http_error_pct: stage.errorPct,
      req_per_sec: stage.reqPerSec,
      avg_response_bytes: stage.avgResponseBytes,
      p50_http_ms: stage.p50HttpMs,
      p95_http_ms: stage.p95HttpMs,
      p99_http_ms: stage.p99HttpMs
    });
  }

  if (result.riders) {
    const r = result.riders;
    rows.push({
      run_label: cfg.label,
      started_at: startedAt,
      mode: 'riders',
      stage: 'riders',
      hold_seconds: r.durationSec,
      requests: r.requests,
      http_ok: r.ok,
      http_errors: r.errors,
      http_error_pct: r.errorPct,
      req_per_sec: r.reqPerSec,
      p50_http_ms: r.p50LatencyMs,
      p95_http_ms: r.p95LatencyMs,
      riders: r.riders,
      rider_interval_sec: r.intervalSec
    });
  }

  return rows;
}

function writeResultFiles(cfg, result) {
  const dir = path.resolve(cfg.outDir);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = String(cfg.label || 'run').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'run';
  const baseName = path.join(dir, `loadtest-${safeLabel}-${cfg.mode}-${stamp}`);
  const jsonPath = `${baseName}.json`;
  const csvPath = `${baseName}.csv`;

  fs.writeFileSync(jsonPath, JSON.stringify(result, null, 2));

  const rows = buildCsvRows(cfg, result);
  const lines = [CSV_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push(CSV_COLUMNS.map(col => csvCell(row[col])).join(','));
  }
  fs.writeFileSync(csvPath, `${lines.join('\n')}\n`);

  return { jsonPath, csvPath };
}

function logWsStage(result) {
  console.log(
    `  WS ${result.targetViewers}: connect ${result.connected}/${result.targetViewers} ` +
    `(${result.connectSuccessPct}%), handshake ${result.handshakeOpened}, early close ${result.earlyCloses}, ` +
    `msg/s ${result.messagesPerSec}, ${result.bytesPerViewerPerSec} B/s/penonton, ` +
    `egress ${result.egressMbps} Mbps, p95 latensi ${result.p95LatencyMs ?? '-'} ms, ` +
    `putus ${result.disconnects}, reconnect ${result.reconnectSuccesses}/${result.reconnectAttempts}, ` +
    `close ${JSON.stringify(result.closeCodes)}`
  );
}

function logPollingStage(result) {
  console.log(
    `  Polling ${result.targetViewers}: req/s ${result.reqPerSec}, ` +
    `ok ${result.ok}, error ${result.errors} (${result.errorPct}%), ` +
    `avg ${result.avgResponseBytes} B, ${result.bytesPerViewerPerSec} B/s/penonton, ` +
    `egress ${result.egressMbps} Mbps, p95 HTTP ${result.p95HttpMs ?? '-'} ms, ` +
    `status ${JSON.stringify(result.statusCounts)}`
  );
}

function logRiderResult(result) {
  console.log(
    `  Riders (${result.riders} rider, ${result.intervalSec}s): ` +
    `${result.requests} req (${result.ok} ok, ${result.errors} error), ` +
    `req/s ${result.reqPerSec}, p95 ${result.p95LatencyMs ?? '-'} ms, ` +
    `status ${JSON.stringify(result.statusCounts)}`
  );
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2));
  if (cfg.help) {
    printHelp();
    return;
  }

  console.log(`Load test "${cfg.label}": mode=${cfg.mode} target=${cfg.baseUrl} event=${cfg.eventId}`);
  if (!cfg.pin) console.log('Tanpa --pin (pastikan event uji tidak memakai PIN akses).');
  const maxStage = Math.max(...cfg.stages, ...(cfg.pollStages || []));
  if (maxStage > 1000) {
    console.log('Tip: untuk ribuan koneksi jalankan di shell dengan `ulimit -n 20000` dan pantau RAM generator.');
  }

  const result = {
    meta: buildMeta(cfg),
    riders: null,
    ws: null,
    polling: null
  };

  if (cfg.mode === 'riders') {
    if (cfg.riders < 1) throw new Error('Mode riders membutuhkan --riders minimal 1');
    const sim = startRiderSimulator(cfg);
    console.log(`Simulator ${cfg.riders} rider aktif, interval ${cfg.riderInterval}s.`);
    if (cfg.duration > 0) {
      console.log(`Berjalan selama ${cfg.duration}s...`);
      await sleep(cfg.duration * 1000);
    } else {
      console.log('Tekan Ctrl+C untuk berhenti.');
      await new Promise(resolve => {
        process.once('SIGINT', resolve);
        process.once('SIGTERM', resolve);
      });
    }
    result.riders = await sim.stop();
    logRiderResult(result.riders);
  } else {
    const wantRiders = cfg.mode === 'all' || cfg.withRiders;
    const riderSim = wantRiders && cfg.riders > 0 ? startRiderSimulator(cfg) : null;
    if (riderSim) console.log(`Simulator ${cfg.riders} rider berjalan di latar belakang.`);

    try {
      if (cfg.mode === 'ws' || cfg.mode === 'all') {
        result.ws = [];
        console.log(`\nUji WebSocket, tahap: ${cfg.stages.join(', ')} penonton`);
        for (let i = 0; i < cfg.stages.length; i++) {
          const target = cfg.stages[i];
          console.log(`\nTahap ${i + 1}/${cfg.stages.length}: ${target} penonton (ramp ${cfg.ramp}s, hold ${cfg.hold}s)...`);
          const stageResult = await runWsStage(cfg, target);
          result.ws.push(stageResult);
          logWsStage(stageResult);
          if (i < cfg.stages.length - 1) await sleep(cfg.cooldown * 1000);
        }
      }

      if (cfg.mode === 'polling' || cfg.mode === 'all') {
        const pollStages = cfg.pollStages || cfg.stages;
        result.polling = [];
        console.log(`\nUji polling, tahap: ${pollStages.join(', ')} penonton`);
        for (let i = 0; i < pollStages.length; i++) {
          const target = pollStages[i];
          console.log(`\nTahap ${i + 1}/${pollStages.length}: ${target} penonton polling (ramp ${cfg.ramp}s, hold ${cfg.hold}s)...`);
          const stageResult = await runPollingStage(cfg, target);
          result.polling.push(stageResult);
          logPollingStage(stageResult);
          if (i < pollStages.length - 1) await sleep(cfg.cooldown * 1000);
        }
      }
    } finally {
      if (riderSim) {
        result.riders = await riderSim.stop();
        logRiderResult(result.riders);
      }
    }
  }

  result.meta.finishedAt = new Date().toISOString();
  const files = writeResultFiles(cfg, result);
  console.log(`\nHasil disimpan:\n  JSON: ${files.jsonPath}\n  CSV : ${files.csvPath}`);
}

main().catch(err => {
  console.error(`Gagal: ${err.message}`);
  process.exit(1);
});
