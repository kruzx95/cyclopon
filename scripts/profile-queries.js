#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const dbPath = path.join(os.tmpdir(), `cyclopon-profile-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = dbPath;

const db = require('../db/database');
const virtualCot = require('../lib/virtual-cot');
const { calculateEventResults } = require('../routes/results');

const RIDERS = 50;
const POINTS_PER_RIDER = 960;
const TOTAL_POINTS = RIDERS * POINTS_PER_RIDER;
const gpxDir = path.join(__dirname, '..', 'public', 'gpx');

function round2(value) {
  return Math.round(value * 100) / 100;
}

function summarize(times) {
  const sorted = [...times].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { median: round2(median), max: round2(sorted[sorted.length - 1]) };
}

async function main() {
  let gpxPath = null;
  let lagTimer = null;
  try {
    fs.mkdirSync(gpxDir, { recursive: true });
    let eventId = 800000000 + Math.floor(Math.random() * 100000000);
    while (db.getEventById.get(eventId) || fs.existsSync(path.join(gpxDir, `${eventId}.gpx`))) {
      eventId++;
    }

    const todayWib = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const insertEvent = db.db.prepare('INSERT INTO events (id, name, date, gpx_path) VALUES (?, ?, ?, ?)');
    insertEvent.run(eventId, 'Profile Synthetic Event', todayWib, `/gpx/${eventId}.gpx`);
    const startMs = Date.now() - 60 * 60 * 1000;
    db.db.prepare(
      "UPDATE events SET cot_mode='live', cot_start_time='00:00', cot_start_ms=?, cot_pace=? WHERE id=?"
    ).run(startMs, 15, eventId);

    gpxPath = path.join(gpxDir, `${eventId}.gpx`);
    fs.writeFileSync(gpxPath, `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="0" lon="0"></trkpt><trkpt lat="-1.496" lon="0"></trkpt></trkseg></trk></gpx>`);

    const riders = [];
    for (let i = 0; i < RIDERS; i++) {
      const result = db.createRider.run({
        event_id: eventId,
        bib: String(i + 1).padStart(3, '0'),
        name: `Profile Rider ${i + 1}`,
        pin: '1234',
        traccar_device_id: 900000 + i,
        color: '#00E5FF'
      });
      riders.push(Number(result.lastInsertRowid));
    }

    const insert = db.db.prepare(`
      INSERT INTO position_history
        (event_id, rider_id, latitude, longitude, speed, distance_km, recorded_at, accuracy, moved_m, is_idle)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const now = Date.now();
    const insertAll = db.db.transaction(() => {
      for (let i = 0; i < RIDERS; i++) {
        const riderId = riders[i];
        for (let k = 0; k < POINTS_PER_RIDER; k++) {
          const distanceKm = (k / (POINTS_PER_RIDER - 1)) * 150;
          const recordedAt = new Date(now - (POINTS_PER_RIDER - 1 - k) * 45000).toISOString();
          insert.run(
            eventId,
            riderId,
            -(distanceKm / 111) - 0.001 * (i + 1),
            0.001 * (i + 1),
            25,
            round2(distanceKm),
            recordedAt,
            5,
            35,
            0
          );
        }
      }
    });
    insertAll();

    let maxEventLoopLagMs = 0;
    let expectedAt = Date.now() + 10;
    lagTimer = setInterval(() => {
      const nowMs = Date.now();
      const lag = nowMs - expectedAt;
      if (lag > maxEventLoopLagMs) maxEventLoopLagMs = lag;
      expectedAt = nowMs + 10;
    }, 10);

    const measureRuns = async (fn, runs = 3) => {
      const times = [];
      for (let i = 0; i < runs; i++) {
        await new Promise(resolve => setTimeout(resolve, 25));
        const started = performance.now();
        fn();
        times.push(performance.now() - started);
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      return summarize(times);
    };

    const resultsMs = await measureRuns(() => calculateEventResults(eventId));
    const virtualCotMs = await measureRuns(() => virtualCot.evaluateVirtualCot(eventId, { force: true }));

    console.log(JSON.stringify({
      riders: RIDERS,
      points: TOTAL_POINTS,
      resultsMs,
      virtualCotMs,
      maxEventLoopLagMs: Math.round(maxEventLoopLagMs)
    }));
  } finally {
    if (lagTimer) clearInterval(lagTimer);
    try { db.db.close(); } catch {}
    if (gpxPath) {
      try { fs.unlinkSync(gpxPath); } catch {}
    }
    for (const ext of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(dbPath + ext); } catch {}
    }
  }
}

main().catch(err => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
