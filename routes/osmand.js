const express = require('express');
const router = express.Router();
const db = require('../db/database');
const ingest = require('../lib/telemetry-ingest');
const { getClientIp } = require('../lib/event-access');
const historyRoutes = require('./history');

// Rate limiter for public OsmAnd/Traccar telemetry endpoint (120 req / min per IP)
const OSMAND_RATE_WINDOW_MS = 60 * 1000;
const OSMAND_RATE_MAX = 120;
const OSMAND_RATE_MAX_KEYS = 5000;
const osmandRateBuckets = new Map();

const osmandRateCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of osmandRateBuckets.entries()) {
    if (now > bucket.resetAt) osmandRateBuckets.delete(ip);
  }
}, 60 * 1000);
if (typeof osmandRateCleanupTimer.unref === 'function') osmandRateCleanupTimer.unref();

function osmandRateLimiter(req, res, next) {
  const ip = getClientIp(req);
  const now = Date.now();
  let bucket = osmandRateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    if (osmandRateBuckets.size >= OSMAND_RATE_MAX_KEYS) {
      const oldestKey = osmandRateBuckets.keys().next().value;
      if (oldestKey !== undefined) osmandRateBuckets.delete(oldestKey);
    }
    bucket = { count: 1, resetAt: now + OSMAND_RATE_WINDOW_MS };
    osmandRateBuckets.set(ip, bucket);
    return next();
  }
  bucket.count++;
  if (bucket.count > OSMAND_RATE_MAX) {
    return res.status(429).send('Too many telemetry requests');
  }
  return next();
}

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
  LIMIT 2
`);

const getAllRidersStmt = db.db.prepare('SELECT * FROM riders');
const getLastPositionByRiderStmt = db.db.prepare(
  'SELECT latitude, longitude, distance_km, recorded_at FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1'
);

function parseRequestBody(rawBody) {
  if (rawBody == null) return {};
  if (typeof rawBody === 'object') return rawBody;
  if (typeof rawBody === 'string') {
    const trimmed = rawBody.trim();
    if (!trimmed) return {};
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {}
    }
    try {
      return Object.fromEntries(new URLSearchParams(trimmed));
    } catch {}
  }
  return {};
}

function buildNormalizedEntry(item, sharedQuery, fallbackId, fallbackEventId) {
  if (!item || typeof item !== 'object') return null;

  // Traccar Client v9+ sends { device_id, location: { timestamp, coords: { latitude, longitude, accuracy, speed }, battery: { level } } }
  const loc = item.location && typeof item.location === 'object' && !Array.isArray(item.location)
    ? item.location
    : (item.coords && typeof item.coords === 'object' ? item : null);
  const coords = loc && loc.coords && typeof loc.coords === 'object' ? loc.coords : null;
  const isModernJson = Boolean(coords);

  const rawId = item.id || item.deviceid || item.deviceId || item.device_id || fallbackId;
  const rawLat = coords ? coords.latitude : (item.lat ?? item.latitude);
  const rawLon = coords ? coords.longitude : (item.lon ?? item.longitude ?? item.lng);
  const rawEventId = item.event_id || item.event || fallbackEventId;

  const accuracySource = coords
    ? { ...item, accuracy: coords.accuracy ?? item.accuracy ?? item.acc ?? item.hdop }
    : item;

  const rawSpeed = coords && coords.speed != null
    ? coords.speed
    : (loc && loc.speed != null ? loc.speed : (item.speed ?? sharedQuery.speed));

  const jsonBattObj = loc && loc.battery && typeof loc.battery === 'object'
    ? loc.battery
    : (item.battery && typeof item.battery === 'object' ? item.battery : null);
  const rawBatt = jsonBattObj && jsonBattObj.level != null
    ? jsonBattObj.level
    : (item.batt ?? (typeof item.battery !== 'object' ? item.battery : null) ?? sharedQuery.batt);

  const timestamp = (loc && (loc.timestamp || loc.time)) || item.timestamp || item.time || sharedQuery.timestamp || sharedQuery.time;

  return {
    rawId,
    rawLat,
    rawLon,
    rawEventId,
    accuracy: ingest.extractAccuracy(accuracySource),
    rawSpeed,
    rawBatt,
    battIsRatio: Boolean(jsonBattObj && jsonBattObj.level != null),
    isModernJson,
    timestamp
  };
}

function extractPayloadEntries(req) {
  const query = req.query || {};
  const parsedBody = parseRequestBody(req.body);

  if (Array.isArray(parsedBody)) {
    return parsedBody
      .map(item => buildNormalizedEntry(item, query, query.id || query.deviceid || query.deviceId || query.device_id, query.event_id || query.event))
      .filter(Boolean);
  }

  const sharedId = parsedBody.id || parsedBody.deviceid || parsedBody.deviceId || parsedBody.device_id || query.id || query.deviceid || query.deviceId || query.device_id;
  const sharedEventId = parsedBody.event_id || parsedBody.event || query.event_id || query.event;

  const batchList = Array.isArray(parsedBody.locations)
    ? parsedBody.locations
    : (Array.isArray(parsedBody.location) ? parsedBody.location : null);
  if (batchList) {
    return batchList
      .map(locItem => buildNormalizedEntry(
        (locItem && locItem.coords) ? { ...parsedBody, location: locItem } : { ...parsedBody, ...locItem },
        query,
        sharedId,
        sharedEventId
      ))
      .filter(Boolean);
  }

  const merged = { ...query, ...parsedBody };
  const single = buildNormalizedEntry(merged, query, sharedId, sharedEventId);
  return single ? [single] : [];
}

function resolveRider(rawId, rawEventId) {
  let targetEventId = rawEventId ? Number(rawEventId) : null;
  let devStr = String(rawId).trim();

  // Support composite format: {eventId}-{bib} or E{eventId}-{bib}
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
      const matches = findRiderGlobalStmt.all(
        cleanDev,
        devStr,
        `BIB-${cleanDev}`,
        strippedZero,
        pad3,
        pad4,
        Number(cleanDev) || 0,
        Number(cleanDev) || 0
      );
      if (matches.length === 1) {
        rider = matches[0];
      } else if (matches.length > 1) {
        console.warn(`[OsmAnd API] Ambiguous telemetry without event_id for device ID "${devStr}" (${matches.length}+ riders match across events) — ignored`);
        return { rider: null, devStr, ambiguous: true };
      }
    }
  } catch (e) {
    console.warn('[OsmAnd API] Error querying rider:', e.message);
  }

  if (!rider) {
    try {
      const allRiders = getAllRidersStmt.all();
      if (allRiders && allRiders.length === 1) {
        rider = allRiders[0];
      }
    } catch {}
  }

  return { rider, devStr };
}

function normalizeSpeedKmh(rawSpeed, isModernJson) {
  const num = parseFloat(rawSpeed ?? 0);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (isModernJson) {
    return Math.round(num * 3.6 * 10) / 10;
  }
  return num > 70 ? num : Math.round(num * 1.852 * 10) / 10;
}

function normalizeBatteryPct(rawBatt, battIsRatio) {
  if (rawBatt == null || rawBatt === '') return null;
  const num = Number(rawBatt);
  if (!Number.isFinite(num) || num < 0) return null;
  if (battIsRatio && num <= 1) {
    return Math.round(num * 100);
  }
  return Math.round(num);
}

function ingestPoint(entry, isBatchSubsequent) {
  const { rawId, rawLat, rawLon, rawEventId, accuracy, rawSpeed, rawBatt, battIsRatio, isModernJson, timestamp } = entry;
  if (!rawId || rawLat == null || rawLon == null) {
    return { httpStatus: 400, message: 'Missing id, lat, or lon parameter' };
  }

  const lat = parseFloat(rawLat);
  const lon = parseFloat(rawLon);
  if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return { httpStatus: 400, message: 'Invalid latitude/longitude coordinates' };
  }

  const { rider, devStr, ambiguous } = resolveRider(rawId, rawEventId);
  if (!rider) {
    if (ambiguous) {
      return { httpStatus: 200, message: 'OK (Ambiguous ID: event_id required)' };
    }
    console.warn(`[OsmAnd API] Telemetry received for unregistered device ID: "${devStr}"`);
    // Return 200 OK so Traccar Client does not flood retries or drain battery
    return { httpStatus: 200, message: 'OK (Rider not found)' };
  }

  const now = Date.now();
  const prev = lastCoords.get(rider.id);
  if (!isBatchSubsequent && prev && now - prev.lastTime < ingest.MIN_WRITE_INTERVAL_MS) {
    return { httpStatus: 200, message: 'OK (Throttled)' };
  }

  if (!ingest.isAccuracyAcceptable(accuracy)) {
    return { httpStatus: 200, message: 'OK (Low Accuracy)' };
  }

  const recordedAt = ingest.normalizeTimestamp(timestamp, new Date(now).toISOString());
  const timeMs = new Date(recordedAt).getTime();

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
    } catch {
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

  if (!prepared) {
    return { httpStatus: 200, message: 'OK (Rejected)' };
  }

  const speedKmh = normalizeSpeedKmh(rawSpeed, isModernJson);
  const battPct = normalizeBatteryPct(rawBatt, battIsRatio);
  const totalDistKm = prepared.distance_km;

  lastCoords.set(rider.id, { lat, lon, totalKm: totalDistKm, lastTime: now, timeMs });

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

  if (typeof historyRoutes.invalidateLatestPositionsCache === 'function') {
    historyRoutes.invalidateLatestPositionsCache(rider.event_id);
  }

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

  return { httpStatus: 200, message: 'OK' };
}

/**
 * Universal OsmAnd / Traccar Client Protocol Handler
 * Accepts GET and POST from both legacy OsmAnd query/form builds and
 * modern Traccar Client v9+ JSON payloads ({ device_id, location: { coords } }).
 */
async function handleOsmandPosition(req, res) {
  try {
    const entries = extractPayloadEntries(req);
    if (!entries.length) {
      return res.status(400).send('Missing id, lat, or lon parameter');
    }

    if (entries.length === 1) {
      const outcome = ingestPoint(entries[0], false);
      return res.status(outcome.httpStatus).send(outcome.message);
    }

    // Batch flush (Traccar Client buffered points): process oldest-to-newest
    const indexed = entries.map((entry, idx) => ({
      entry,
      idx,
      ms: entry.timestamp ? new Date(ingest.normalizeTimestamp(entry.timestamp)).getTime() : idx
    }));
    indexed.sort((a, b) => a.ms - b.ms || a.idx - b.idx);

    let acceptedCount = 0;
    let firstError = null;
    for (let i = 0; i < indexed.length; i++) {
      const outcome = ingestPoint(indexed[i].entry, i > 0);
      if (outcome.httpStatus === 200 && outcome.message === 'OK') {
        acceptedCount += 1;
      } else if (outcome.httpStatus >= 400 && !firstError) {
        firstError = outcome;
      }
    }

    if (acceptedCount > 0) {
      return res.status(200).send('OK');
    }
    if (firstError) {
      return res.status(firstError.httpStatus).send(firstError.message);
    }
    return res.status(200).send('OK');
  } catch (err) {
    console.error('[OsmAnd API] Error processing telemetry:', err);
    return res.status(500).send('Server Error');
  }
}

router.get('/', osmandRateLimiter, handleOsmandPosition);
router.post('/', osmandRateLimiter, handleOsmandPosition);
router.handleOsmandPosition = handleOsmandPosition;

module.exports = router;
