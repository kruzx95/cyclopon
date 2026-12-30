const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { requireAdminAuth, safeStringCompare, isAdminRequest } = require('../lib/admin-auth');
const { requireEventAccess } = require('../lib/event-access');
const { haversineKm } = require('../lib/telemetry-ingest');
const virtualCot = require('../lib/virtual-cot');

/**
 * Middleware to check event access PIN for protected events.
 * Used for history/replay data, positions, etc.
 */
const requireEventAccessForHistory = requireEventAccess();

// In-memory micro-cache to mitigate high spectator concurrency spikes (TTL: 2s)
const latestPositionsCache = new Map(); // eventId -> { timestamp: number, json: string, etag: string, data: Array }
const LATEST_POSITIONS_TTL_MS = 2000;

function invalidateLatestPositionsCache(eventId) {
  if (eventId != null) {
    latestPositionsCache.delete(Number(eventId));
  } else {
    latestPositionsCache.clear();
  }
}

// GET /api/events/:id/positions/latest — Fetch the single latest position per rider (ultra-fast for live map sync)
router.get('/events/:id/positions/latest', requireEventAccessForHistory, (req, res) => {
  const eventId = Number(req.params.id);
  const now = Date.now();

  // Fast-path: serve serialized cache if fresh (< 2s old)
  const cached = latestPositionsCache.get(eventId);
  if (cached && (now - cached.timestamp < LATEST_POSITIONS_TTL_MS)) {
    res.set('ETag', cached.etag);
    res.set('Cache-Control', 'no-cache');
    if (String(req.headers['if-none-match'] || '').trim() === cached.etag) {
      return res.status(304).end();
    }
    return res.type('application/json').send(cached.json);
  }

  const event = db.getEventById.get(eventId);
  if (!event) return res.status(404).json({ error: 'Event tidak ditemukan' });

  try {
    const route = virtualCot.loadRoute ? virtualCot.loadRoute(eventId) : null;
    const eventDist = (route && route.totalKm > 0) ? route.totalKm : 0;
    const startPoint = (route && Array.isArray(route.points) && route.points.length > 0)
      ? route.points[0]
      : null;
    const finishPoint = (route && Array.isArray(route.points) && route.points.length > 0)
      ? route.points[route.points.length - 1]
      : null;
    const cps = db.getCheckpointsByEvent ? db.getCheckpointsByEvent.all(eventId) : [];
    const officialCps = cps.filter(cp => cp.cp_type !== 'refuel');
    const officialCpIds = new Set(officialCps.map(cp => cp.id));
    const totalCps = officialCps.length;

    const latestRows = db.db.prepare(`
      SELECT
        h.rider_id,
        h.latitude,
        h.longitude,
        h.recorded_at,
        h.moved_m,
        h.is_idle,
        h.distance_km,
        agg.max_distance_km
      FROM position_history h
      JOIN (
        SELECT rider_id, MAX(id) AS max_id, MAX(distance_km) AS max_distance_km
        FROM position_history
        WHERE event_id = ?
        GROUP BY rider_id
      ) agg ON agg.max_id = h.id
    `).all(eventId);

    const startMinMs = event.date ? virtualCot.wibToEpochMs(event.date, '00:00') : null;
    const startBoundaryIso = Number.isFinite(startMinMs)
      ? new Date(startMinMs).toISOString()
      : '1970-01-01T00:00:00.000Z';

    const startTimeByRiderId = new Map();
    if (startPoint) {
      const latPad = 0.5 / 111;
      const lonPad = 0.5 / 100;
      const startCandidates = db.db.prepare(`
        SELECT rider_id, latitude, longitude, recorded_at
        FROM position_history
        WHERE event_id = ?
          AND recorded_at >= ?
          AND latitude BETWEEN ? AND ?
          AND longitude BETWEEN ? AND ?
        ORDER BY recorded_at ASC, id ASC
      `).all(
        eventId,
        startBoundaryIso,
        Number(startPoint.lat) - latPad,
        Number(startPoint.lat) + latPad,
        Number(startPoint.lon) - lonPad,
        Number(startPoint.lon) + lonPad
      );

      for (const row of startCandidates) {
        if (startTimeByRiderId.has(row.rider_id)) continue;
        if (haversineKm(Number(row.latitude), Number(row.longitude), Number(startPoint.lat), Number(startPoint.lon)) <= 0.5) {
          startTimeByRiderId.set(row.rider_id, row.recorded_at || startBoundaryIso);
        }
      }
    }

    const finishTimeByRiderId = new Map();
    if (finishPoint && eventDist > 0) {
      const minFinishDistKm = eventDist > 1.0 ? (eventDist * 0.5) : (eventDist * 0.35);
      const latPad = 0.25 / 111;
      const lonPad = 0.25 / 100;
      const finishCandidates = db.db.prepare(`
        SELECT rider_id, latitude, longitude, distance_km, recorded_at
        FROM position_history
        WHERE event_id = ?
          AND recorded_at >= ?
          AND COALESCE(distance_km, 0) >= ?
          AND latitude BETWEEN ? AND ?
          AND longitude BETWEEN ? AND ?
        ORDER BY recorded_at ASC, id ASC
      `).all(
        eventId,
        startBoundaryIso,
        minFinishDistKm,
        Number(finishPoint.lat) - latPad,
        Number(finishPoint.lat) + latPad,
        Number(finishPoint.lon) - lonPad,
        Number(finishPoint.lon) + lonPad
      );

      for (const row of finishCandidates) {
        if (finishTimeByRiderId.has(row.rider_id)) continue;
        if (startPoint) {
          const startTime = startTimeByRiderId.get(row.rider_id);
          if (!startTime || (row.recorded_at && row.recorded_at < startTime)) continue;
        }
        if (haversineKm(Number(row.latitude), Number(row.longitude), Number(finishPoint.lat), Number(finishPoint.lon)) <= 0.25) {
          finishTimeByRiderId.set(row.rider_id, row.recorded_at || null);
        }
      }
    }

    const splits = (totalCps > 0 && db.getSplitsByEvent) ? db.getSplitsByEvent.all(eventId) : [];

    const enriched = latestRows.map(row => {
      const maxKm = Number(row.max_distance_km || row.distance_km || 0);
      const hasPassedStart = startPoint ? startTimeByRiderId.has(row.rider_id) : true;
      const hasReachedFinish = (finishPoint && eventDist > 0)
        ? finishTimeByRiderId.has(row.rider_id)
        : true;
      const finishTime = (finishPoint && eventDist > 0)
        ? (finishTimeByRiderId.get(row.rider_id) || null)
        : null;
      let isFinished = false;

      if (totalCps > 0) {
        const clearedCps = splits.filter(s => s.rider_id === row.rider_id && s.verification_status !== 'PENDING_VERIFY' && officialCpIds.has(s.checkpoint_id)).length;
        if (clearedCps >= totalCps && hasPassedStart && hasReachedFinish) {
          isFinished = true;
        }
      } else if (eventDist > 0 && finishPoint) {
        if (hasPassedStart && hasReachedFinish) {
          isFinished = true;
        }
      }

      return {
        rider_id: row.rider_id,
        latitude: row.latitude,
        longitude: row.longitude,
        recorded_at: row.recorded_at,
        moved_m: row.moved_m != null ? row.moved_m : null,
        is_idle: row.is_idle != null ? row.is_idle : null,
        max_distance_km: maxKm,
        has_passed_start: hasPassedStart,
        is_finished: isFinished,
        finish_time: isFinished ? finishTime : null
      };
    });

    const payload = enriched || [];
    const json = JSON.stringify(payload);
    const etag = `"${crypto.createHash('sha256').update(json).digest('hex').slice(0, 32)}"`;
    latestPositionsCache.set(eventId, { timestamp: now, json, etag, data: payload });
    res.set('ETag', etag);
    res.set('Cache-Control', 'no-cache');
    res.type('application/json').send(json);
  } catch (err) {
    console.error('[History] Gagal mengambil posisi terbaru:', err.message);
    res.status(500).json({ error: 'Gagal mengambil posisi terbaru.' });
  }
});

// GET /api/events/:id/history/meta — Fetch history metadata (min/max time, count, riders)
router.get('/events/:id/history/meta', requireEventAccessForHistory, (req, res) => {
  const eventId = Number(req.params.id);
  const event = db.getEventById.get(eventId);
  if (!event) return res.status(404).json({ error: 'Event tidak ditemukan' });

  try {
    const meta = db.db.prepare(`
      SELECT 
        MIN(recorded_at) as start_time,
        MAX(recorded_at) as end_time,
        COUNT(*) as total_points,
        COUNT(DISTINCT rider_id) as rider_count
      FROM position_history
      WHERE event_id = ?
    `).get(eventId);
    res.json(meta || { start_time: null, end_time: null, total_points: 0, rider_count: 0 });
  } catch (err) {
    console.error('[History] Gagal mengambil metadata history:', err.message);
    res.status(500).json({ error: 'Gagal mengambil metadata history.' });
  }
});

// GET /api/events/:id/history — Fetch historical telemetry for replay
router.get('/events/:id/history', requireEventAccessForHistory, (req, res) => {
  const eventId = Number(req.params.id);
  const event = db.getEventById.get(eventId);
  if (!event) return res.status(404).json({ error: 'Event tidak ditemukan' });

  const { rider_id, from, to, limit } = req.query;

  try {
    let history;
    const maxLimit = limit ? Math.min(Math.max(1, Number(limit) || 10000), 20000) : 10000;

    let query = `
      SELECT h.*, r.bib as rider_bib, r.name as rider_name, r.color as rider_color
      FROM position_history h
      JOIN riders r ON h.rider_id = r.id
      WHERE h.event_id = ?
    `;
    const params = [eventId];

    if (rider_id) {
      query += ` AND h.rider_id = ?`;
      params.push(Number(rider_id));
    }
    if (from) {
      query += ` AND h.recorded_at >= ?`;
      params.push(String(from));
    }
    if (to) {
      query += ` AND h.recorded_at <= ?`;
      params.push(String(to));
    }

    query += ` ORDER BY h.recorded_at ASC LIMIT ?`;
    params.push(maxLimit);

    history = db.db.prepare(query).all(...params);
    res.json(history);
  } catch (err) {
    console.error('[History] Gagal mengambil data history:', err.message);
    res.status(500).json({ error: 'Gagal mengambil data history.' });
  }
});

// POST /api/events/:id/history — Log single or batch telemetry points
router.post('/events/:id/history', requireEventAccessForHistory, (req, res) => {
  const eventId = Number(req.params.id);
  const event = db.getEventById.get(eventId);
  if (!event) return res.status(404).json({ error: 'Event tidak ditemukan' });

  const isSingle = !Array.isArray(req.body.positions);
  let positions = [];
  if (Array.isArray(req.body.positions)) {
    positions = req.body.positions;
  } else if (req.body.rider_id != null && req.body.latitude != null && req.body.longitude != null) {
    positions = [req.body];
  } else {
    return res.status(400).json({ error: 'Data posisi tidak valid' });
  }

  // Guard against massive batch payloads (DoS protection)
  if (positions.length > 300) {
    return res.status(400).json({ error: 'Ukuran batch melebihi batas maksimal (300 titik)' });
  }

  const headerRiderToken = req.headers && req.headers['x-rider-token'];
  const isAdminWriter = isAdminRequest(req);
  const hasValidRiderToken = (rider, rawToken) => {
    if (!rawToken || !rider || !rider.token) return false;
    return safeStringCompare(String(rawToken).trim(), String(rider.token).trim());
  };

  // For single-position submissions, validate the rider immediately to return explicit errors
  if (isSingle) {
    const singlePos = positions[0];
    const riderId = Number(singlePos.rider_id);
    if (!Number.isInteger(riderId) || riderId <= 0) {
      return res.status(400).json({ error: 'rider_id tidak valid' });
    }
    const rider = db.getRiderById.get(riderId);
    if (!rider || rider.event_id !== eventId) {
      return res.status(400).json({ error: 'Rider tidak valid untuk event ini' });
    }
    if (!isAdminWriter && !hasValidRiderToken(rider, headerRiderToken || singlePos.token)) {
      return res.status(401).json({ error: 'Token rider tidak valid atau tidak disertakan' });
    }
  }

  // Batch writes without any rider token are rejected up front instead of
  // silently dropping every point.
  if (!isSingle && !isAdminWriter && !headerRiderToken && positions.every(p => !p || !p.token)) {
    return res.status(401).json({ error: 'Token rider tidak valid atau tidak disertakan' });
  }

  const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

  try {
    const validPositions = [];
    const riderCache = new Map();

    const insertTx = db.db.transaction((items) => {
      let count = 0;
      for (const pos of items) {
        const lat = Number(pos.latitude);
        const lon = Number(pos.longitude);
        if (Number.isNaN(lat) || Number.isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          continue; // Skip invalid coordinates safely
        }

        const riderId = Number(pos.rider_id);
        if (!Number.isInteger(riderId) || riderId <= 0) continue;

        let rider = riderCache.get(riderId);
        if (rider === undefined) {
          rider = db.getRiderById.get(riderId) || null;
          riderCache.set(riderId, rider);
        }

        // Rider must exist and belong to this event
        if (!rider || rider.event_id !== eventId) continue;

        // Non-admin writers must present the matching rider token.
        const token = headerRiderToken || pos.token;
        if (!isAdminWriter && !hasValidRiderToken(rider, token)) {
          continue;
        }

        let recordedAt = new Date().toISOString();
        if (pos.recorded_at) {
          const parsedMs = new Date(pos.recorded_at).getTime();
          if (!Number.isFinite(parsedMs) || parsedMs > Date.now() + MAX_FUTURE_SKEW_MS) continue;
          recordedAt = new Date(parsedMs).toISOString();
        }

        const speed = Number(pos.speed || 0);
        const distanceKm = Number(pos.distance_km || 0);

        db.recordPositionHistory.run({
          event_id: eventId,
          rider_id: riderId,
          latitude: lat,
          longitude: lon,
          speed: Number.isFinite(speed) ? Math.max(0, speed) : 0,
          distance_km: Number.isFinite(distanceKm) ? Math.max(0, distanceKm) : 0,
          recorded_at: recordedAt
        });
        pos.recorded_at = recordedAt;
        count++;
        validPositions.push({ pos, rider });
      }
      return count;
    });

    const inserted = insertTx.immediate(positions);

    try {
      const { broadcastToClients } = require('../lib/traccar-ws-proxy');
      if (typeof broadcastToClients === 'function' && validPositions.length > 0) {
        const wsPositions = validPositions.map(({ pos, rider: r }) => {
          const devId = (r && r.traccar_device_id) ? r.traccar_device_id : (r && r.bib ? (Number(r.bib) || pos.rider_id) : pos.rider_id);
          const rawBatt = pos.battery != null ? pos.battery : (pos.attributes && pos.attributes.batteryLevel != null ? pos.attributes.batteryLevel : (pos.batteryLevel != null ? pos.batteryLevel : null));
          const attributes = {};
          if (rawBatt != null) {
            attributes.batteryLevel = rawBatt;
          }
          return {
            deviceId: devId,
            rider_id: Number(pos.rider_id),
            event_id: r ? r.event_id : eventId,
            latitude: Number(pos.latitude),
            longitude: Number(pos.longitude),
            speed: Number(pos.speed || 0),
            isKmh: true,
            course: Number(pos.course || 0),
            altitude: Number(pos.altitude || 0),
            distance_km: Number(pos.distance_km || 0),
            fixTime: pos.recorded_at || new Date().toISOString(),
            attributes
          };
        });
        broadcastToClients(JSON.stringify({ positions: wsPositions }), eventId);
      }
    } catch (wsErr) {}

    invalidateLatestPositionsCache(eventId);
    res.status(201).json({ success: true, inserted });
  } catch (err) {
    console.error('[History] Gagal menyimpan history:', err.message);
    res.status(500).json({ error: 'Gagal menyimpan history.' });
  }
});

// DELETE /api/events/:id/history — Clear all telemetry history for an event (Admin only)
router.delete('/events/:id/history', requireAdminAuth, (req, res) => {
  const eventId = Number(req.params.id);
  const event = db.getEventById.get(eventId);
  if (!event) return res.status(404).json({ error: 'Event tidak ditemukan' });

  try {
    const info = db.db.prepare('DELETE FROM position_history WHERE event_id = ?').run(eventId);
    invalidateLatestPositionsCache(eventId);
    res.json({ success: true, message: `Berhasil menghapus ${info.changes} titik jejak GPS untuk event ini.` });
  } catch (err) {
    console.error('[History] Gagal membersihkan history:', err.message);
    res.status(500).json({ error: 'Gagal membersihkan history.' });
  }
});

router.invalidateLatestPositionsCache = invalidateLatestPositionsCache;

module.exports = router;
