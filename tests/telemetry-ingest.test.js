const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ingest = require('../lib/telemetry-ingest');
const { resolveRiderStatus } = require('../public/js/lib/utils');

// Helper: buat state titik sebelumnya dengan waktu tertentu.
function prevPoint(lat, lon, totalKm, timeMs) {
  return { lat, lon, totalKm, timeMs };
}

// Selisih 0.001 derajat lintang ~ 111 meter.
const M_PER_DEG_LAT = 111_000;

test('Telemetry Ingest — jarak, idle, dan filter akurasi', async (t) => {
  await t.test('titik pertama diterima tanpa menambah odometer', () => {
    const res = ingest.computeMovement(null, { lat: -6.9, lon: 107.6, timeMs: 1000 });
    assert.equal(res.accepted, true);
    assert.equal(res.totalKm, 0);
    assert.equal(res.isIdle, 0);
  });

  await t.test('GPS drift kecil saat diam tercatat idle tanpa menambah jarak', () => {
    const t0 = 1_000_000;
    // Geser ~10 meter dalam 45 detik (drift GPS tipikal saat diam)
    const prev = prevPoint(-6.9, 107.6, 5.0, t0);
    const cur = { lat: -6.9 + (10 / M_PER_DEG_LAT), lon: 107.6, timeMs: t0 + 45_000 };
    const res = ingest.computeMovement(prev, cur);

    assert.equal(res.accepted, true);
    assert.equal(res.isIdle, 1, 'Pergeseran < 30 m harus dianggap idle');
    assert.equal(res.totalKm, 5.0, 'Odometer tidak boleh bertambah saat idle');
  });

  await t.test('rider bergerak pelan di tanjakan tetap terdeteksi bergerak', () => {
    const t0 = 2_000_000;
    // 3 km/jam dalam 45 detik ~ 37.5 meter
    const prev = prevPoint(-6.9, 107.6, 10.0, t0);
    const cur = { lat: -6.9 + (37.5 / M_PER_DEG_LAT), lon: 107.6, timeMs: t0 + 45_000 };
    const res = ingest.computeMovement(prev, cur);

    assert.equal(res.accepted, true);
    assert.equal(res.isIdle, 0, 'Pergeseran > 30 m harus dianggap bergerak');
    assert.ok(res.totalKm > 10.0, 'Odometer harus bertambah');
  });

  await t.test('lompatan mustahil ditolak, bukan diakumulasi', () => {
    const t0 = 3_000_000;
    // ~1.9 km dalam 10 detik = ~684 km/jam
    const prev = prevPoint(-6.9, 107.6, 20.0, t0);
    const cur = { lat: -6.9 + (1900 / M_PER_DEG_LAT), lon: 107.6, timeMs: t0 + 10_000 };
    const res = ingest.computeMovement(prev, cur);

    assert.equal(res.accepted, false);
    assert.equal(res.reason, 'implausible_speed');
    assert.equal(res.totalKm, 20.0, 'Odometer tidak boleh tercemar lompatan');
  });

  await t.test('timestamp mundur tidak merusak akumulasi', () => {
    const t0 = 4_000_000;
    const prev = prevPoint(-6.9, 107.6, 30.0, t0);
    const cur = { lat: -6.91, lon: 107.6, timeMs: t0 - 30_000 };
    const res = ingest.computeMovement(prev, cur);

    assert.equal(res.accepted, false);
    assert.equal(res.reason, 'non_monotonic_time');
    assert.equal(res.totalKm, 30.0);
  });

  await t.test('celah data > 180 detik tidak dinilai idle maupun bergerak', () => {
    const t0 = 5_000_000;
    const prev = prevPoint(-6.9, 107.6, 40.0, t0);
    const cur = { lat: -6.9 + (5 / M_PER_DEG_LAT), lon: 107.6, timeMs: t0 + 200_000 };
    const res = ingest.computeMovement(prev, cur);

    assert.equal(res.accepted, false);
    assert.equal(res.reason, 'data_gap');
    assert.equal(res.totalKm, 40.0);
  });

  await t.test('akurasi GPS buruk ditolak, akurasi baik diterima', () => {
    assert.equal(ingest.isAccuracyAcceptable(null), true, 'Tanpa info akurasi dianggap layak');
    assert.equal(ingest.isAccuracyAcceptable(15), true);
    assert.equal(ingest.isAccuracyAcceptable(ingest.MAX_ACCURACY_M), true);
    assert.equal(ingest.isAccuracyAcceptable(ingest.MAX_ACCURACY_M + 1), false);
  });

  await t.test('ekstraksi akurasi membaca accuracy, acc, dan hdop', () => {
    assert.equal(ingest.extractAccuracy({ accuracy: '12.5' }), 12.5);
    assert.equal(ingest.extractAccuracy({ acc: 20 }), 20);
    assert.equal(ingest.extractAccuracy({ hdop: 3 }), 3);
    assert.equal(ingest.extractAccuracy({}), null);
    assert.equal(ingest.extractAccuracy({ accuracy: 'abc' }), null);
  });

  await t.test('normalisasi timestamp: detik, milidetik, dan ISO', () => {
    const fromSec = ingest.normalizeTimestamp(1763200000);
    const fromMs = ingest.normalizeTimestamp(1763200000000);
    assert.equal(fromSec, fromMs, 'Detik dan milidetik harus menunjuk waktu yang sama');
    assert.match(fromSec, /^\d{4}-\d{2}-\d{2}T/);

    const fromIso = ingest.normalizeTimestamp('2026-11-15T06:00:00Z');
    assert.equal(fromIso, '2026-11-15T06:00:00.000Z');

    // Nilai tidak valid jatuh ke fallback
    const fallback = '2026-01-01T00:00:00.000Z';
    assert.equal(ingest.normalizeTimestamp('bukan-waktu', fallback), fallback);
  });

  await t.test('preparePosition mengembalikan payload siap simpan', () => {
    const t0 = 6_000_000;
    const prev = prevPoint(-6.9, 107.6, 1.0, t0);
    const prepared = ingest.preparePosition(prev, {
      lat: -6.9 + (50 / M_PER_DEG_LAT),
      lon: 107.6,
      accuracy: 8,
      recordedAt: '2026-11-15T06:00:45.000Z',
      timeMs: t0 + 45_000
    });

    assert.ok(prepared);
    assert.equal(prepared.accuracy, 8);
    assert.equal(prepared.is_idle, 0);
    assert.ok(prepared.moved_m >= 45 && prepared.moved_m <= 55, `moved_m tak wajar: ${prepared.moved_m}`);
    assert.equal(prepared.recorded_at, '2026-11-15T06:00:45.000Z');
    assert.ok(prepared.distance_km > 1.0);
  });

  await t.test('preparePosition menolak titik yang gagal validasi', () => {
    const t0 = 7_000_000;
    const prev = prevPoint(-6.9, 107.6, 2.0, t0);
    const prepared = ingest.preparePosition(prev, {
      lat: -6.9 + (5000 / M_PER_DEG_LAT),
      lon: 107.6,
      accuracy: 8,
      recordedAt: '2026-11-15T06:00:10.000Z',
      timeMs: t0 + 10_000
    });
    assert.equal(prepared, null);
  });

  await t.test('allowGapReset memulihkan tracking setelah offline > 180 detik tanpa menggelembungkan odometer', () => {
    const t0 = 8_000_000;
    const prev = prevPoint(-6.9, 107.6, 12.5, t0);
    const prepared = ingest.preparePosition(prev, {
      lat: -6.95,
      lon: 107.65,
      accuracy: 10,
      recordedAt: '2026-11-15T07:00:00.000Z',
      timeMs: t0 + (3600 * 1000)
    }, { allowGapReset: true });

    assert.ok(prepared, 'Titik setelah gap panjang harus diterima sebagai anchor baru');
    assert.equal(prepared.distance_km, 12.5, 'Jarak selama blind spot tidak boleh ditambahkan ke odometer');
    assert.equal(prepared.moved_m, 0);
    assert.equal(prepared.is_idle, 0);
    assert.equal(prepared.latitude, -6.95);
    assert.equal(prepared.longitude, 107.65);
  });

  await t.test('kru pendukung (medic/marshall/sweeper) diizinkan melaju di atas 65 km/jam hingga 160 km/jam', () => {
    const t0 = 9_000_000;
    const prev = prevPoint(-6.9, 107.6, 5.0, t0);
    // Bergerak ~1000m dalam 36 detik = 100 km/jam
    const nextPoint = {
      lat: -6.9 + (1000 / M_PER_DEG_LAT),
      lon: 107.6,
      accuracy: 8,
      recordedAt: '2026-11-15T07:00:36.000Z',
      timeMs: t0 + 36_000
    };

    assert.equal(ingest.preparePosition(prev, nextPoint, { role: 'rider' }), null);

    const medicPrepared = ingest.preparePosition(prev, nextPoint, { role: 'medic' });
    assert.ok(medicPrepared, 'Role medic harus diterima saat melaju 100 km/jam di jalur');
    assert.ok(medicPrepared.distance_km > 5.9 && medicPrepared.distance_km < 6.1);
  });

  await t.test('resolveRiderStatus membedakan berhenti istirahat (is_idle=1) dari Blank Spot saat melaju', () => {
    const now = 1_765_880_000_000;
    const isoAgo = (sec) => new Date(now - sec * 1000).toISOString();

    const online = resolveRiderStatus(isoAgo(30), 0, now);
    assert.equal(online.text, 'Online');
    assert.equal(online.badge, '');

    const freshIdle = resolveRiderStatus(isoAgo(30), 1, now);
    assert.equal(freshIdle.text, 'Diam');
    assert.equal(freshIdle.badge, 'DIAM');

    // Berhenti > 5 menit (misal 8 menit) dengan ping terakhir is_idle=1 tetap Istirahat / Diam, bukan Blank Spot
    const restingGap = resolveRiderStatus(isoAgo(480), 1, now);
    assert.equal(restingGap.text, 'Istirahat / Diam');
    assert.equal(restingGap.badge, 'DIAM');

    // Jeda > 30 menit tanpa ping saat berhenti barulah menjadi Offline
    const longOffline = resolveRiderStatus(isoAgo(2000), 1, now);
    assert.equal(longOffline.text, 'Offline');
    assert.equal(longOffline.badge, 'OFFLINE');

    // Sedang melaju (is_idle=0) lalu tiba-tiba hilang > 5 menit tetap Blank Spot
    const movingDrop = resolveRiderStatus(isoAgo(360), 0, now);
    assert.equal(movingDrop.text, 'Blank Spot');
    assert.equal(movingDrop.badge, 'BLANK SPOT');

    // Verifikasi live-map menyalurkan is_idle dari /positions/latest
    const liveMapSrc = fs.readFileSync(path.join(__dirname, '..', 'public/js/pages/live-map.js'), 'utf8');
    assert.match(liveMapSrc, /is_idle:\s*pt\.is_idle/);
  });
});
