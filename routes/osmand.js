const express = require('express');
const router = express.Router();
const db = require('../db/database');
const ingest = require('../lib/telemetry-ingest');

// Universal body parsers for Traccar Client / OsmAnd payloads (form-urlencoded, text, JSON)
router.use(express.urlencoded({ extended: true, limit: '1mb' }));
router.use(express.text({ type: ['text/*', 'application/octet-stream', 'application/x-www-form-urlencoded'] }));

let wsBroadcastFn = null;
try {
  const wsProxy = require('../lib/traccar-ws-proxy');
  wsBroadcastFn = wsProxy.broadcastToClients;
} catch (e) {
  console.warn('[OsmAnd API] WebSocket proxy not loaded:', e.message);
}

function calcHaversineKm(lat1, lon1, lat2, lon2) {
  return ingest.haversineKm(lat1, lon1, lat2, lon2);
}

// In-memory cache for last coordinates and odometer distance to prevent DB hammering.
// Shape: rider_id -> { lat, lon, totalKm, lastTime, timeMs }
const lastCoords = new Map();

// Pre-compiled statements to avoid SQL re-preparation on every GPS ping
const findRiderByEventStmt = db.db.prepare(`
  SELECT * FROM riders 
  WHERE event_id = ? AND (
    bib = ? OR bib = ? OR bib = ? OR bib = ? OR bib = ? OR bib = ?
    OR traccar_device_id = ?
    OR id = ?
  )
  ORDER BY id DESC
  LIMIT 1
`);

const findRiderGlobalStmt = db.db.prepare(`
  SELECT r.* FROM riders r
  JOIN events e ON r.event_id = e.id
  WHERE r.bib = ? OR r.bib = ? OR r.bib = ? OR r.bib = ? OR r.bib = ? OR r.bib = ?
     OR r.traccar_device_id = ?
     OR r.id = ?
  ORDER BY CASE WHEN e.active = 1 THEN 0 ELSE 1 END, e.created_at DESC, r.id DESC
  LIMIT 1
`);

const getAllRidersStmt = db.db.prepare('SELECT * FROM riders');
const getLastPositionByRiderStmt = db.db.prepare(
  'SELECT latitude, longitude, distance_km, recorded_at FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1'
);

/**
 * Universal OsmAnd / Traccar Client Protocol Handler
 * Accepts GET and POST from Traccar Client app (Android / iOS)
 * e.g. /api/osmand?id=195&lat=-7.123&lon=107.123&speed=5.2&timestamp=1731640000&batt=85
 */
async function handleOsmandPosition(req, res) {
  try {
    let bodyObj = {};
    if (typeof req.body === 'object' && req.body !== null) {
      bodyObj = req.body;
    } else if (typeof req.body === 'string' && req.body.trim()) {
      try {
        bodyObj = Object.fromEntries(new URLSearchParams(req.body));
      } catch (e) {}
    }

    const source = { ...req.query, ...bodyObj };
    const rawId = source.id || source.deviceid || source.deviceId;
    const rawLat = source.lat || source.latitude;
    const rawLon = source.lon || source.longitude || source.lng;

    if (!rawId || rawLat == null || rawLon == null) {
      return res.status(400).send('Missing id, lat, or lon parameter');
    }

    const lat = parseFloat(rawLat);
    const lon = parseFloat(rawLon);
    if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).send('Invalid latitude/longitude coordinates');
    }

    // Resolve Rider by BIB, traccar_device_id, or ID (with multi-event support)
    const rawEventId = source.event_id || source.event || req.query.event_id || req.query.event;
    let targetEventId = rawEventId ? Number(rawEventId) : null;
    let devStr = String(rawId).trim();

    // Check for composite format: {eventId}-{bib} or E{eventId}-{bib}
    const compositeMatch = /^E?(\d+)[-_:](.+)$/i.exec(devStr);
    if (compositeMatch) {
      if (!targetEventId) targetEventId = Number(compositeMatch[1]);
      devStr = compositeMatch[2].trim();
    }

    const cleanDev = devStr.replace(/^BIB-?/i, '').trim();
    const strippedZero = cleanDev.replace(/^0+/, '') || '0';
    const pad3 = cleanDev.padStart(3, '0');
    const pad4 = cleanDev.padStart(4, '0');

    let rider = null;
    try {
      if (targetEventId && Number.isInteger(targetEventId)) {
        // Scoped lookup strictly to specified event
        rider = findRiderByEventStmt.get(
          targetEventId,
          cleanDev,
          devStr,
          `BIB-${cleanDev}`,
          strippedZero,
          pad3,
          pad4,
          Number(cleanDev) || 0,
          Number(cleanDev) || 0
        );
      } else {
        // Fallback: check active events first, then newest
        rider = findRiderGlobalStmt.get(
          cleanDev,
          devStr,
          `BIB-${cleanDev}`,
          strippedZero,
          pad3,
          pad4,
          Number(cleanDev) || 0,
          Number(cleanDev) || 0
        );
      }
    } catch (e) {
      console.warn('[OsmAnd API] Error querying rider:', e.message);
    }

    // If still not found, check if there's only 1 rider in the system (testing convenience)
    if (!rider) {
      try {
        const allRiders = getAllRidersStmt.all();
        if (allRiders && allRiders.length === 1) {
          rider = allRiders[0];
        }
      } catch (e) {}
    }

    if (!rider) {
      console.warn(`[OsmAnd API] Telemetry received for unregistered device ID: "${devStr}"`);
      // Return 200 OK so Traccar Client does not flood retries or drain battery
      return res.status(200).send('OK (Rider not found)');
    }

    // Throttle writes per rider: minimum interval between records (default 1000ms)
    const now = Date.now();
    const prev = lastCoords.get(rider.id);
    if (prev && now - prev.lastTime < ingest.MIN_WRITE_INTERVAL_MS) {
      return res.status(200).send('OK (Throttled)');
    }

    // GPS accuracy gate: buang fix yang melenceng terlalu jauh agar peta & jarak bersih.
    const accuracy = ingest.extractAccuracy(source);
    if (!ingest.isAccuracyAcceptable(accuracy)) {
      return res.status(200).send('OK (Low Accuracy)');
    }

    // Timestamp dinormalisasi (epoch detik / milidetik / ISO string)
    const recordedAt = ingest.normalizeTimestamp(
      source.timestamp || source.time,
      new Date(now).toISOString()
    );
    const timeMs = new Date(recordedAt).getTime();

    // Speed tetap dibaca untuk kompatibilitas data lama; tidak dipakai untuk idle.
    const rawSpeed = parseFloat(source.speed || 0);
    const speedKmh = rawSpeed > 70 ? rawSpeed : Math.round(rawSpeed * 1.852 * 10) / 10;

    // Battery percentage
    const rawBatt = source.batt || source.battery;
    const battPct = rawBatt != null ? Math.round(Number(rawBatt)) : null;

    // Titik pembanding: cache memori, atau baris terakhir di DB (setelah restart).
    let base = prev;
    if (!base) {
      try {
        const lastRow = getLastPositionByRiderStmt.get(rider.id);
        if (lastRow) {
          base = {
            lat: Number(lastRow.latitude),
            lon: Number(lastRow.longitude),
            totalKm: Number(lastRow.distance_km) || 0,
            timeMs: new Date(lastRow.recorded_at).getTime()
          };
        }
      } catch (e) {
        base = null;
      }
    }

    const prepared = ingest.preparePosition(base, {
      lat,
      lon,
      accuracy,
      recordedAt,
      timeMs
    }, {
      allowGapReset: true,
      role: rider.role
    });

    // Titik ditolak (waktu mundur, gap terlalu besar, atau lompatan mustahil).
    // Kembalikan 200 agar Traccar Client tidak melakukan retry yang menguras baterai.
    if (!prepared) {
      return res.status(200).send('OK (Rejected)');
    }

    const totalDistKm = prepared.distance_km;

    // Simpan ke cache memori sebagai titik valid terakhir
    lastCoords.set(rider.id, { lat, lon, totalKm: totalDistKm, lastTime: now, timeMs });

    // 1. Record in position_history
    db.recordPositionHistory.run({
      event_id:    rider.event_id,
      rider_id:    rider.id,
      latitude:    prepared.latitude,
      longitude:   prepared.longitude,
      speed:       speedKmh,
      distance_km: prepared.distance_km,
      recorded_at: prepared.recorded_at,
      accuracy:    prepared.accuracy,
      moved_m:     prepared.moved_m,
      is_idle:     prepared.is_idle
    });

    // 2. Broadcast via WebSocket to all spectators on Live Map
    if (typeof wsBroadcastFn === 'function') {
      const devId = rider.traccar_device_id || (rider.bib ? Number(rider.bib) : rider.id) || rider.id;
      const wsPosition = {
        deviceId:    devId,
        rider_id:    rider.id,
        event_id:    rider.event_id,
        latitude:    prepared.latitude,
        longitude:   prepared.longitude,
        speed:       speedKmh,
        isKmh:       true,
        distance_km: prepared.distance_km,
        moved_m:     prepared.moved_m,
        is_idle:     prepared.is_idle,
        fixTime:     prepared.recorded_at,
        attributes:  battPct != null ? { batteryLevel: battPct } : {}
      };
      wsBroadcastFn(JSON.stringify({ positions: [wsPosition] }), rider.event_id);
    }

    // Standard OsmAnd response: HTTP 200 with text "OK"
    return res.status(200).send('OK');
  } catch (err) {
    console.error('[OsmAnd API] Error processing telemetry:', err);
    return res.status(500).send('Server Error');
  }
}

router.get('/', handleOsmandPosition);
router.post('/', handleOsmandPosition);
router.handleOsmandPosition = handleOsmandPosition;

module.exports = router;
