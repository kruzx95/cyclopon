/**
 * CycloPon Dummy Riders Seeder (scripts/seed-dummy-riders.js)
 * Populates 30 varied dummy riders into a LOCAL event so UI layout,
 * leaderboard sorting, status pills, and map markers can be inspected.
 *
 * Usage:
 *   node scripts/seed-dummy-riders.js [--event 4947]
 *   node scripts/seed-dummy-riders.js [--event 4947] --clean
 */

const db = require('../db/database');
const virtualCot = require('../lib/virtual-cot');

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('[SAFETY GUARD] Ditolak di environment PRODUCTION. Script ini hanya untuk lokal.');
  process.exit(1);
}

function getArgValue(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const eventId = Number(getArgValue('--event', '4947'));
const isCleanOnly = process.argv.includes('--clean');

const event = db.getEventById.get(eventId);
if (!event) {
  console.error(`Event #${eventId} tidak ditemukan di database lokal.`);
  process.exit(1);
}

const cleanDummyStmt = db.db.prepare(`
  DELETE FROM riders
  WHERE event_id = ? AND token LIKE 'DUMMY_${eventId}_%'
`);

if (isCleanOnly) {
  const info = cleanDummyStmt.run(eventId);
  console.log(`✓ Menghapus ${info.changes} rider dummy dari Event #${eventId} ("${event.name}").`);
  process.exit(0);
}

const route = virtualCot.loadRoute(eventId);
const points = route && Array.isArray(route.points) && route.points.length > 0
  ? route.points
  : [{ lat: -7.328056, lon: 108.229362, km: 0 }];
const totalKm = route && route.totalKm > 0 ? route.totalKm : 153;
const startPt = points[0];
const finishPt = points[points.length - 1];

function findPointAtKm(targetKm) {
  if (targetKm <= 0) return startPt;
  if (targetKm >= totalKm) return finishPt;
  for (let i = 0; i < points.length; i++) {
    if (points[i].km >= targetKm) return points[i];
  }
  return finishPt;
}

const DUMMY_NAMES = [
  'Raka Pratama',
  'Andi Wijaya',
  'Budi Santoso',
  'Dian Permatasari',
  'Muhammad Ridwan Hidayatullah',
  'Fajar Nugroho',
  'Taufik Rahman',
  'Citra Lestari',
  'Hendra Gunawan',
  'Eko Saputra',
  'Nadia Kusuma',
  'Fransiskus Xaverius Adi Nugroho',
  'Yoga Mahendra',
  'Reza Pahlevi',
  'Sari Wulandari',
  'Dimas Ramadhan',
  'Bagus Setiawan',
  'Rizky Maulana',
  'Putri Handayani',
  'Agus Hermawan',
  'Ilham Akbar',
  'Dewi Anggraini',
  'Arif Firmansyah',
  'Gilang Prakoso',
  'Wahyu Kurniawan',
  'Kevin Tanuwijaya',
  'Bayu Segara',
  'Naufal Hakim',
  'Larasati Putri',
  'Yusuf Mansyur'
];

const COLORS = [
  '#10B981', '#3B82F6', '#F59E0B', '#EC4899', '#8B5CF6',
  '#14B8A6', '#F97316', '#6366F1', '#84CC16', '#06B6D4'
];

const existingBibs = new Set(
  db.db.prepare('SELECT bib FROM riders WHERE event_id = ? AND (token IS NULL OR token NOT LIKE ?)')
    .all(eventId, `DUMMY_${eventId}_%`)
    .map(r => String(r.bib))
);

const bibs = [];
for (let n = 1; bibs.length < 30; n++) {
  const bib = String(n).padStart(3, '0');
  if (!existingBibs.has(bib)) bibs.push(bib);
}

// Distribution across 30 riders:
// 0..2   (3)  -> Finish (100%)
// 3..20  (18) -> Gowes (active on route, varied km)
// 21..24 (4)  -> Diam (stopped / idle)
// 25..27 (3)  -> Nyasar (off-route +500m)
// 28..29 (2)  -> Blank Spot / Offline
const insertRiderStmt = db.db.prepare(`
  INSERT INTO riders (event_id, bib, name, pin, traccar_device_id, color, phone, token, role)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'rider')
`);

const insertPosStmt = db.db.prepare(`
  INSERT INTO position_history (event_id, rider_id, latitude, longitude, speed, distance_km, recorded_at, accuracy, moved_m, is_idle)
  VALUES (?, ?, ?, ?, ?, ?, ?, 8.0, ?, ?)
`);

const nowMs = Date.now();
const startTs = new Date(nowMs - 5 * 3600 * 1000).toISOString();

db.db.transaction(() => {
  cleanDummyStmt.run(eventId);

  for (let i = 0; i < 30; i++) {
    const bib = bibs[i];
    const name = DUMMY_NAMES[i];
    const pin = String(1000 + i).slice(-4);
    const deviceId = 99000 + i + 1;
    const color = COLORS[i % COLORS.length];
    const token = `DUMMY_${eventId}_${bib}`;

    const res = insertRiderStmt.run(
      eventId,
      bib,
      name,
      pin,
      deviceId,
      color,
      `08120000${String(i + 1).padStart(4, '0')}`,
      token
    );
    const riderId = Number(res.lastInsertRowid);

    // 1) Start checkpoint ping so Finish / progress tracks cleanly
    insertPosStmt.run(eventId, riderId, startPt.lat, startPt.lon, 22.0, 0, startTs, 0, 0);

    let mode = 'moving';
    let km = 120;
    let speed = 26;
    let isIdle = 0;
    let ageSec = 15 + i * 2;
    let latOffset = 0;

    if (i <= 2) {
      mode = 'finish';
      km = totalKm;
      speed = 0;
      isIdle = 1;
      ageSec = 120 + i * 90;
    } else if (i <= 12) {
      // 10 riders packed together in a live peloton around km 88.35 (~10m span)
      mode = 'moving';
      const idx = i - 3;
      km = Math.round((88.35 - idx * 0.001) * 1000) / 1000;
      speed = 29 + (idx % 3);
      isIdle = 0;
      ageSec = 5 + idx * 2;
    } else if (i <= 20) {
      mode = 'moving';
      const idx = i - 13;
      km = Math.round((totalKm * 0.92 - idx * 11.5) * 10) / 10;
      speed = 21 + (idx % 10);
      isIdle = 0;
      ageSec = 14 + idx * 4;
    } else if (i <= 24) {
      mode = 'idle';
      const idx = i - 21;
      km = Math.round((95 - idx * 14) * 10) / 10;
      speed = 0;
      isIdle = 1;
      ageSec = 35 + idx * 45;
    } else if (i <= 27) {
      mode = 'offroute';
      const idx = i - 25;
      km = Math.round((105 - idx * 18) * 10) / 10;
      speed = 19 + idx * 2;
      isIdle = 0;
      ageSec = 18 + idx * 12;
      latOffset = 0.0045 + idx * 0.0012; // ~500m-750m off GPX route
    } else {
      mode = 'offline';
      const idx = i - 28;
      km = Math.round((68 - idx * 24) * 10) / 10;
      speed = 0;
      isIdle = 0;
      ageSec = 2700 + idx * 1800; // 45m & 75m ago
    }

    const pt = findPointAtKm(km);

    // 2) Previous ping 2 minutes prior for moving/offroute riders (gives ETA/avg speed)
    if (mode === 'moving' || mode === 'offroute' || mode === 'finish') {
      const prevKm = Math.max(0.5, km - (mode === 'finish' ? 1.2 : 0.8));
      const prevPt = findPointAtKm(prevKm);
      const prevTs = new Date(nowMs - (ageSec + 120) * 1000).toISOString();
      insertPosStmt.run(eventId, riderId, prevPt.lat, prevPt.lon, speed || 24, prevKm, prevTs, 800, 0);
    }

    // 3) Latest ping
    const latestTs = new Date(nowMs - ageSec * 1000).toISOString();
    insertPosStmt.run(
      eventId,
      riderId,
      pt.lat + latOffset,
      pt.lon,
      speed,
      km,
      latestTs,
      isIdle ? 0 : 250,
      isIdle
    );
  }
})();

const totalCount = db.db.prepare('SELECT COUNT(*) as c FROM riders WHERE event_id = ?').get(eventId).c;
console.log(`✓ Berhasil membuat 30 rider dummy untuk Event #${eventId} ("${event.name}"). Total rider sekarang: ${totalCount}.`);
console.log('  Komposisi: 3 Finish · 18 Gowes · 4 Diam · 3 Nyasar · 2 Blank Spot/Offline');
console.log(`  Hapus kapan saja dengan: node scripts/seed-dummy-riders.js --event ${eventId} --clean`);
