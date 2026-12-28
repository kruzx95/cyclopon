/**
 * CycloPon Telemetry Ingest — satu sumber kebenaran untuk perhitungan posisi.
 *
 * Semua jalur masuk GPS (Traccar Client via /api/osmand dan Traccar Server via
 * WebSocket) memakai modul ini agar `distance_km`, `moved_m`, dan `is_idle`
 * dihitung dengan aturan yang sama.
 *
 * Prinsip:
 * - Fokus pada PERGERAKAN, JARAK, dan IDLE. Kecepatan bukan dasar keputusan.
 * - `speed` tetap dikembalikan apa adanya untuk kompatibilitas data lama,
 *   tetapi tidak dipakai untuk menentukan bergerak/diam.
 * - Idle ditentukan oleh jarak tempuh antar titik (meter), bukan oleh waktu.
 * - Semua ambang dapat diubah lewat environment variable.
 */

// ── Ambang (env-tunable) ──
const IDLE_THRESHOLD_M   = Number(process.env.IDLE_THRESHOLD_M   || 30);
const MIN_MOVE_M         = Number(process.env.MIN_MOVE_M         || 15);
const MAX_IMPLIED_KMH    = Number(process.env.MAX_IMPLIED_KMH    || 65);
const MAX_ACCURACY_M     = Number(process.env.MAX_ACCURACY_M     || 50);
const GAP_MAX_SEC        = Number(process.env.GAP_MAX_SEC        || 180);
const MIN_WRITE_INTERVAL_MS = Number(process.env.MIN_WRITE_INTERVAL_MS || 1000);

/**
 * Jarak great-circle dalam kilometer.
 */
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Normalisasi format waktu menjadi ISO string.
 * Menerima epoch seconds, epoch millis, atau string yang bisa diparse.
 * Mengembalikan null bila tidak valid.
 */
function normalizeTimestamp(raw, fallbackIso) {
  if (raw == null || raw === '') return fallbackIso || new Date().toISOString();

  const num = Number(raw);
  if (!isNaN(num) && num > 0) {
    // 10 digit = detik, 13 digit = milidetik
    const ms = num < 10000000000 ? num * 1000 : num;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? (fallbackIso || new Date().toISOString()) : d.toISOString();
  }

  const parsed = new Date(raw);
  return isNaN(parsed.getTime()) ? (fallbackIso || new Date().toISOString()) : parsed.toISOString();
}

/**
 * Ambil nilai akurasi GPS dalam meter dari payload.
 * Traccar Client mengirim `accuracy` (meter). Beberapa build mengirim `hdop`.
 * Mengembalikan null bila tidak tersedia.
 */
function extractAccuracy(source) {
  const raw = source.accuracy ?? source.acc ?? source.hdop;
  if (raw == null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Tentukan apakah sebuah fix GPS layak dipakai berdasarkan akurasinya.
 * `accuracy` null dianggap layak — banyak build Traccar tidak mengirimnya.
 */
function isAccuracyAcceptable(accuracy) {
  if (accuracy == null) return true;
  return accuracy <= MAX_ACCURACY_M;
}

/**
 * Hitung state perpindahan untuk satu titik baru relatif terhadap titik sebelumnya.
 *
 * @param {object|null} prev - { lat, lon, totalKm, timeMs } titik valid terakhir
 * @param {object} cur        - { lat, lon, accuracy, timeMs }
 * @returns {{
 *   accepted: boolean, reason: string|null, totalKm: number,
 *   movedM: number, isIdle: number
 * }}
 */
function computeMovement(prev, cur, options = {}) {
  const {
    allowGapReset = false,
    role = null,
    maxImpliedKmh: customMaxKmh = null
  } = options || {};

  const base = {
    accepted: true,
    reason: null,
    totalKm: prev ? prev.totalKm : 0,
    movedM: 0,
    isIdle: 0
  };

  if (!prev) {
    // Titik pertama: tidak ada pembanding, mulai dari 0 km dan dianggap belum bergerak.
    return base;
  }

  const dtSec = (cur.timeMs - prev.timeMs) / 1000;
  const deltaKm = haversineKm(prev.lat, prev.lon, cur.lat, cur.lon);
  const movedM = Math.round(deltaKm * 1000);

  // Waktu tidak maju → tidak bisa dinilai, jangan rusak akumulasi.
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return { ...base, accepted: false, reason: 'non_monotonic_time', movedM: 0 };
  }

  // Celah terlalu besar (data gap / offline) → pulihkan anchor tracking tanpa mengakumulasi jarak blind spot.
  if (dtSec > GAP_MAX_SEC) {
    if (allowGapReset) {
      return { ...base, accepted: true, reason: 'gap_reset', totalKm: prev.totalKm, movedM: 0, isIdle: 0 };
    }
    return { ...base, accepted: false, reason: 'data_gap', movedM };
  }

  // Validasi fisika: kru pendukung (medis/marshall/sweeper) dapat memakai kendaraan bermotor.
  const roleNormalized = String(role || '').trim().toLowerCase();
  const defaultMaxKmh = (roleNormalized === 'medic' || roleNormalized === 'marshall' || roleNormalized === 'sweeper' || roleNormalized === 'media')
    ? 160
    : MAX_IMPLIED_KMH;
  const maxImpliedKmh = (Number.isFinite(customMaxKmh) && customMaxKmh > 0) ? customMaxKmh : defaultMaxKmh;

  const impliedKmh = (deltaKm / dtSec) * 3600;
  if (impliedKmh > maxImpliedKmh) {
    return { ...base, accepted: false, reason: 'implausible_speed', movedM };
  }

  // Di bawah ambang idle → rider dianggap diam, odometer tidak bertambah.
  if (movedM < IDLE_THRESHOLD_M) {
    return { ...base, accepted: true, movedM, isIdle: 1 };
  }

  // Bergerak. Odometer hanya bertambah bila perpindahan cukup untuk membunuh drift GPS.
  if (movedM >= MIN_MOVE_M) {
    return {
      ...base,
      accepted: true,
      totalKm: Math.round((prev.totalKm + deltaKm) * 100) / 100,
      movedM,
      isIdle: 0
    };
  }

  // Di antara MIN_MOVE_M dan IDLE_THRESHOLD_M: bergerak, tapi terlalu kecil untuk dihitung.
  return { ...base, accepted: true, movedM, isIdle: 0 };
}

/**
 * Bangun payload lengkap siap disimpan ke `position_history`.
 * Mengembalikan null bila titik harus ditolak.
 *
 * @param {object} prev  - state titik valid terakhir (lihat stateForRider)
 * @param {object} point - { lat, lon, accuracy, recordedAt }
 */
function preparePosition(prev, point, options = {}) {
  const movement = computeMovement(prev, point, options);
  if (!movement.accepted) return null;

  return {
    latitude: point.lat,
    longitude: point.lon,
    distance_km: movement.totalKm,
    recorded_at: point.recordedAt,
    accuracy: point.accuracy,
    moved_m: movement.movedM,
    is_idle: movement.isIdle
  };
}

module.exports = {
  IDLE_THRESHOLD_M,
  MIN_MOVE_M,
  MAX_IMPLIED_KMH,
  MAX_ACCURACY_M,
  GAP_MAX_SEC,
  MIN_WRITE_INTERVAL_MS,
  haversineKm,
  normalizeTimestamp,
  extractAccuracy,
  isAccuracyAcceptable,
  computeMovement,
  preparePosition
};
