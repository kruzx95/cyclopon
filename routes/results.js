const express = require('express');
const router  = express.Router();
const db      = require('../db/database');
const { sanitizeEvent, requireEventAccess } = require('../lib/event-access');
const { requireAdminAuth } = require('../lib/admin-auth');
const virtualCot = require('../lib/virtual-cot');
const xlsx = require('../lib/xlsx');

const VALID_MANUAL_STATUSES = new Set(['IN_PROGRESS', 'FINISHER', 'OVER_COT', 'DNF']);

const requireEventAccessForResults = requireEventAccess();

// Results aggregate the full position history per event. Spectator pages poll
// this endpoint, so reuse the last snapshot briefly instead of recomputing it
// on every request. Admin mutations invalidate immediately.
const RESULTS_CACHE_TTL_MS = 2000;
const resultsCache = new Map(); // eventId -> { at, data }

function getCachedEventResults(eventId) {
  const id = Number(eventId);
  const now = Date.now();
  const cached = resultsCache.get(id);
  if (cached && now - cached.at < RESULTS_CACHE_TTL_MS) {
    return cached.data;
  }
  const data = calculateEventResults(id);
  if (data) {
    if (resultsCache.size >= 200) {
      const oldestKey = resultsCache.keys().next().value;
      if (oldestKey !== undefined) resultsCache.delete(oldestKey);
    }
    resultsCache.set(id, { at: now, data });
  }
  return data;
}

function invalidateResultsCache(eventId) {
  if (eventId != null) resultsCache.delete(Number(eventId));
  else resultsCache.clear();
}

const getHistoryStatsByEventStmt = db.db.prepare(`
  SELECT
    rider_id,
    COUNT(*) AS point_count,
    MAX(COALESCE(distance_km, 0)) AS max_distance_km,
    MIN(recorded_at) AS first_recorded_at,
    MAX(recorded_at) AS last_recorded_at
  FROM position_history
  WHERE event_id = ?
    AND recorded_at >= ?
  GROUP BY rider_id
`);

const getHistoryTimingByEventStmt = db.db.prepare(`
  SELECT rider_id, latitude, longitude, speed, moved_m, is_idle, recorded_at
  FROM position_history
  WHERE event_id = ?
    AND recorded_at >= ?
  ORDER BY rider_id ASC, recorded_at ASC, id ASC
`);

const MOVING_GAP_MAX_SEC = 180;
// Ambang idle berbasis jarak (meter). Sumber utama `moved_m` dari ingest;
// fallback haversine dipakai untuk baris lama yang belum punya kolom tersebut.
const IDLE_THRESHOLD_M = Number(process.env.IDLE_THRESHOLD_M || 30);

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Resolve UTC ISO boundary for 00:00 WIB on event.date so pre-event test pings
 * are excluded from official ride time calculations.
 */
function getEventDayStartIso(event) {
  const startMs = event && event.date ? virtualCot.wibToEpochMs(event.date, '00:00') : null;
  return Number.isFinite(startMs) ? new Date(startMs).toISOString() : '1970-01-01T00:00:00.000Z';
}

/**
 * Hitung total detik BERGERAK per rider sejak hari-H event.
 *
 * Basis keputusan adalah JARAK, bukan kecepatan:
 * - Baris dengan `moved_m` terisi → pakai penanda `is_idle` dari ingest.
 * - Baris lama tanpa `moved_m` → fallback haversine antar titik, dibandingkan
 *   dengan IDLE_THRESHOLD_M.
 * Kecepatan (`speed`) tidak dipakai sama sekali di sini.
 */
function computeMovingSecondsByRider(eventId, startIso = '1970-01-01T00:00:00.000Z', riderWindows = null) {
  const movingByRider = new Map();
  let lastRiderId = null;
  let prev = null;

  for (const row of getHistoryTimingByEventStmt.iterate(eventId, startIso)) {
    const tCur = new Date(row.recorded_at).getTime();
    if (!Number.isFinite(tCur)) continue;

    const win = riderWindows ? riderWindows.get(row.rider_id) : null;
    if (win) {
      if (win.startMs != null && tCur < win.startMs) continue;
      if (win.endMs != null && tCur > win.endMs) continue;
    }

    if (row.rider_id !== lastRiderId) {
      lastRiderId = row.rider_id;
      prev = { lat: row.latitude, lon: row.longitude, time: tCur };
      continue;
    }

    const dtSec = (tCur - prev.time) / 1000;
    if (dtSec > 0 && dtSec <= MOVING_GAP_MAX_SEC) {
      let isMoving;

      if (row.moved_m != null) {
        // Jalur baru: ingest sudah menilai bergerak/diam dari jarak.
        isMoving = Number(row.is_idle) !== 1;
      } else {
        // Jalur lama: nilai sendiri dari jarak antar titik.
        isMoving = false;
        if (Number.isFinite(prev.lat) && Number.isFinite(prev.lon) &&
            Number.isFinite(row.latitude) && Number.isFinite(row.longitude)) {
          const movedM = haversineKm(prev.lat, prev.lon, row.latitude, row.longitude) * 1000;
          isMoving = movedM >= IDLE_THRESHOLD_M;
        }
      }

      if (isMoving) {
        movingByRider.set(row.rider_id, (movingByRider.get(row.rider_id) || 0) + dtSec);
      }
    }

    prev = { lat: row.latitude, lon: row.longitude, time: tCur };
  }

  return movingByRider;
}

function parseSplitEpochMs(timeStr, eventDate) {
  if (!timeStr) return null;
  const raw = String(timeStr).trim();
  if (raw.includes('T') || raw.includes('-')) {
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (eventDate) {
    const parts = raw.split(':');
    if (parts.length >= 2) {
      const hhmm = `${String(parts[0]).padStart(2, '0')}:${String(parts[1]).padStart(2, '0')}`;
      const baseMs = virtualCot.wibToEpochMs(eventDate, hhmm);
      const sec = Number(parts[2] || 0);
      if (Number.isFinite(baseMs)) return baseMs + (Number.isFinite(sec) ? sec * 1000 : 0);
    }
  }
  return null;
}

function isStartSplit(split) {
  if (!split) return false;
  const name = String(split.checkpoint_name || '').trim();
  return /\bstart\b/i.test(name) || Number(split.checkpoint_km) === 0;
}

function isFinishSplit(split, totalCps, clearedCpCount) {
  if (!split) return false;
  const name = String(split.checkpoint_name || '').trim();
  if (/\bfinish\b/i.test(name)) return true;
  return totalCps > 0 && clearedCpCount >= totalCps;
}

/**
 * Helper to compute seconds difference between ISO timestamp or HH:MM:SS strings
 */
function parseTimeSeconds(timeStr) {
  if (!timeStr) return null;
  if (timeStr.includes('T') || timeStr.includes('-')) {
    const d = new Date(timeStr);
    return isNaN(d.getTime()) ? null : Math.floor(d.getTime() / 1000);
  }
  const parts = timeStr.split(':').map(Number);
  if (parts.length >= 2) {
    const h = parts[0] || 0;
    const m = parts[1] || 0;
    const s = parts[2] || 0;
    return h * 3600 + m * 60 + s;
  }
  return null;
}

function formatDuration(sec) {
  if (sec == null || isNaN(sec) || sec < 0) return '--:--:--';
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(Math.floor(sec % 60)).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/**
 * Aggregates official event results for all registered riders
 */
function calculateEventResults(eventId) {
  const event = db.getEventById.get(eventId);
  if (!event) return null;

  const riders = db.getRidersByEvent.all(eventId);
  const checkpoints = db.getCheckpointsByEvent.all(eventId).filter(cp => cp.cp_type !== 'refuel');
  const splits = db.getSplitsByEvent.all(eventId);
  const alerts = db.getAlertsByEvent.all(eventId);

  // Refresh the Virtual COT ledger (throttled internally) before reading it
  try {
    virtualCot.evaluateThrottled(eventId, { event });
  } catch (err) {
    console.warn(`[Results] Evaluasi Virtual COT gagal untuk event ${eventId}:`, err.message);
  }
  const virtualDnfByRider = new Map(
    db.getActiveVirtualDnfByEvent.all(eventId).map(row => [row.rider_id, row])
  );

  const eventDayStartIso = getEventDayStartIso(event);
  const route = virtualCot.loadRoute(eventId);
  const eventDist = (event && event.distance_km)
    ? Number(event.distance_km)
    : (route && route.totalKm > 0 ? Math.round(route.totalKm * 10) / 10 : 0);

  // Aggregate per-rider telemetry starting from event day (00:00 WIB)
  const historyStatsByRider = new Map(
    getHistoryStatsByEventStmt.all(eventId, eventDayStartIso).map(row => [row.rider_id, row])
  );
  const totalCps = checkpoints.length;

  // Build official START/FINISH timing windows from verified splits so pre-start waits
  // and post-finish ride-home pings do not inflate elapsed_time, moving_time, or idle_time.
  const riderWindows = new Map();
  for (const rider of riders) {
    const rSplits = splits.filter(s => s.rider_id === rider.id && s.verification_status !== 'PENDING_VERIFY');
    if (!rSplits.length) continue;
    const startSplit = rSplits.find(s => isStartSplit(s)) || null;
    const lastSplit = rSplits[rSplits.length - 1];
    const finishSplit = isFinishSplit(lastSplit, totalCps, rSplits.length) ? lastSplit : null;
    const startMsRaw = startSplit ? parseSplitEpochMs(startSplit.arrival_time, event.date) : null;
    const endMs = finishSplit ? parseSplitEpochMs(finishSplit.arrival_time, event.date) : null;
    const hStats = historyStatsByRider.get(rider.id);
    const estDistKm = Math.max(
      hStats ? Number(hStats.max_distance_km || 0) : 0,
      Math.max(...rSplits.map(s => Number(s.checkpoint_km) || 0))
    );
    // Ignore implausibly short START->FINISH split spans (< 5 min for >= 1 km),
    // e.g. when a rider forgets to scan START and scans all QR codes at FINISH.
    const isImplausibleSplitWindow = startMsRaw != null && endMs != null &&
      endMs >= startMsRaw && estDistKm >= 1.0 && ((endMs - startMsRaw) / 1000) < 300;
    const startMs = isImplausibleSplitWindow ? null : startMsRaw;
    if (startMs != null || endMs != null) {
      riderWindows.set(rider.id, { startMs, endMs });
    }
  }

  // Fallback for events without CP splits (0/0 CP): lock START/FINISH timing window
  // to the first GPS pass over the GPX start/finish line so post-finish ride-home pings
  // do not inflate elapsed_time, idle_time, or distort finisher rankings.
  const routePoints = (route && Array.isArray(route.points) && route.points.length >= 2) ? route.points : null;
  if (routePoints && eventDist > 0) {
    const startPt = routePoints[0];
    const finishPt = routePoints[routePoints.length - 1];
    const startLatPad = 0.5 / 111;
    const startLonPad = 0.5 / 100;
    const startTimeByRider = new Map();

    const minFinishDistKm = eventDist > 1.0 ? (eventDist * 0.5) : (eventDist * 0.35);
    const startCandidates = db.db.prepare(`
      SELECT rider_id, latitude, longitude, recorded_at
      FROM position_history
      WHERE event_id = ?
        AND recorded_at >= ?
        AND COALESCE(distance_km, 0) < ?
        AND latitude BETWEEN ? AND ?
        AND longitude BETWEEN ? AND ?
      ORDER BY recorded_at ASC, id ASC
    `).all(
      eventId,
      eventDayStartIso,
      minFinishDistKm,
      Number(startPt.lat) - startLatPad,
      Number(startPt.lat) + startLatPad,
      Number(startPt.lon) - startLonPad,
      Number(startPt.lon) + startLonPad
    );
    for (const row of startCandidates) {
      if (startTimeByRider.has(row.rider_id)) continue;
      if (haversineKm(Number(row.latitude), Number(row.longitude), Number(startPt.lat), Number(startPt.lon)) <= 0.5) {
        startTimeByRider.set(row.rider_id, row.recorded_at);
      }
    }

    const finLatPad = 0.25 / 111;
    const finLonPad = 0.25 / 100;
    const finishTimeByRider = new Map();

    const finishCandidates = db.db.prepare(`
      SELECT rider_id, latitude, longitude, recorded_at
      FROM position_history
      WHERE event_id = ?
        AND recorded_at >= ?
        AND COALESCE(distance_km, 0) >= ?
        AND latitude BETWEEN ? AND ?
        AND longitude BETWEEN ? AND ?
      ORDER BY recorded_at ASC, id ASC
    `).all(
      eventId,
      eventDayStartIso,
      minFinishDistKm,
      Number(finishPt.lat) - finLatPad,
      Number(finishPt.lat) + finLatPad,
      Number(finishPt.lon) - finLonPad,
      Number(finishPt.lon) + finLonPad
    );
    for (const row of finishCandidates) {
      if (finishTimeByRider.has(row.rider_id)) continue;
      const sTime = startTimeByRider.get(row.rider_id);
      if (sTime && row.recorded_at && row.recorded_at < sTime) continue;
      if (haversineKm(Number(row.latitude), Number(row.longitude), Number(finishPt.lat), Number(finishPt.lon)) <= 0.25) {
        finishTimeByRider.set(row.rider_id, row.recorded_at);
      }
    }

    for (const rider of riders) {
      const existing = riderWindows.get(rider.id) || {};
      const gpxStartMsRaw = startTimeByRider.has(rider.id) ? new Date(startTimeByRider.get(rider.id)).getTime() : null;
      const gpxEndMs = finishTimeByRider.has(rider.id) ? new Date(finishTimeByRider.get(rider.id)).getTime() : null;
      // Ignore implausibly short GPX start->finish spans (< 5 min for >= 1 km routes),
      // e.g. loop riders whose first ping inside Start/Finish occurred right at Finish.
      const isImplausibleGpxSpan = gpxStartMsRaw != null && gpxEndMs != null &&
        gpxEndMs >= gpxStartMsRaw && eventDist >= 1.0 && ((gpxEndMs - gpxStartMsRaw) / 1000) < 300;
      const gpxStartMs = isImplausibleGpxSpan ? null : gpxStartMsRaw;
      const nextStart = existing.startMs != null ? existing.startMs : (Number.isFinite(gpxStartMs) ? gpxStartMs : null);
      const nextEnd = existing.endMs != null ? existing.endMs : (Number.isFinite(gpxEndMs) ? gpxEndMs : null);
      if (nextStart != null || nextEnd != null) {
        riderWindows.set(rider.id, { startMs: nextStart, endMs: nextEnd });
      }
    }
  }

  const rawMovingByRider = computeMovingSecondsByRider(eventId, eventDayStartIso, riderWindows);

  const results = riders.map(rider => {
    const riderSplits = splits.filter(s => s.rider_id === rider.id);
    const verifiedSplits = riderSplits.filter(s => s.verification_status !== 'PENDING_VERIFY');
    const pendingVerifyCount = riderSplits.length - verifiedSplits.length;
    const riderAlerts = alerts.filter(a => a.rider_id === rider.id);
    const historyStats = historyStatsByRider.get(rider.id);

    const clearedCpCount = verifiedSplits.length;
    const hasOverCot = verifiedSplits.some(s => s.status === 'OVER_COT');

    // Distance computation: fall back to highest verified CP km when GPS odometer is 0
    const gpsDistanceKm = (historyStats && historyStats.point_count > 0)
      ? Number(historyStats.max_distance_km || 0)
      : 0;
    const splitDistanceKm = verifiedSplits.length > 0
      ? Math.max(...verifiedSplits.map(s => Number(s.checkpoint_km) || 0))
      : 0;
    let distanceKm = gpsDistanceKm > 0 ? gpsDistanceKm : splitDistanceKm;
    distanceKm = Math.round(distanceKm * 10) / 10;

    // Time computation: prefer official START/FINISH split window over raw first/last GPS ping
    let elapsedSeconds = null;
    const win = riderWindows.get(rider.id) || {};
    const histStartMs = (historyStats && historyStats.point_count >= 2)
      ? new Date(historyStats.first_recorded_at).getTime()
      : NaN;
    const histEndMs = (historyStats && historyStats.point_count >= 2)
      ? new Date(historyStats.last_recorded_at).getTime()
      : NaN;

    if (win.startMs != null && win.endMs != null && win.endMs >= win.startMs) {
      elapsedSeconds = Math.floor((win.endMs - win.startMs) / 1000);
    } else if (Number.isFinite(histStartMs) && Number.isFinite(histEndMs) && histEndMs >= histStartMs) {
      const effStart = (win.startMs != null && win.startMs > histStartMs) ? win.startMs : histStartMs;
      const effEnd = (win.endMs != null && win.endMs < histEndMs) ? win.endMs : histEndMs;
      if (effEnd >= effStart) {
        elapsedSeconds = Math.floor((effEnd - effStart) / 1000);
      } else {
        elapsedSeconds = Math.floor((histEndMs - histStartMs) / 1000);
      }
    }

    if (elapsedSeconds == null && riderSplits.length >= 2) {
      const s0 = parseTimeSeconds(riderSplits[0].arrival_time);
      const sEnd = parseTimeSeconds(riderSplits[riderSplits.length - 1].arrival_time);
      if (s0 != null && sEnd != null && sEnd >= s0) {
        elapsedSeconds = sEnd - s0;
      }
    }

    if (elapsedSeconds == null && riderSplits.length === 1 && totalCps === 1) {
      elapsedSeconds = 3600; // fallback minimal duration
    }

    // Determine Status (panitia manual override takes precedence over auto computation)
    let autoStatus = 'DNF';
    if (totalCps > 0 && clearedCpCount >= totalCps) {
      autoStatus = hasOverCot ? 'OVER_COT' : 'FINISHER';
    } else if (totalCps === 0) {
      // If no checkpoints, require completing at least 95% of route distance (or 1km if no route)
      if (eventDist > 0) {
        autoStatus = distanceKm >= (eventDist * 0.95) ? 'FINISHER' : 'DNF';
      } else {
        autoStatus = distanceKm >= 1.0 ? 'FINISHER' : 'DNF';
      }
    }

    const manualStatus = VALID_MANUAL_STATUSES.has(rider.manual_status) ? rider.manual_status : null;
    const status = manualStatus || autoStatus;

    // Virtual COT DNF (only affects riders whose effective status is DNF)
    const virtualDnf = virtualDnfByRider.get(rider.id) || null;
    let dnfReason = null;
    if (status === 'DNF') {
      dnfReason = manualStatus === 'DNF'
        ? 'MANUAL'
        : (virtualDnf ? 'VIRTUAL_COT' : 'INCOMPLETE');
    }

    let movingSeconds = null;
    let idleSeconds = null;
    if (historyStats && historyStats.point_count >= 2 && elapsedSeconds && elapsedSeconds > 0) {
      movingSeconds = Math.min(elapsedSeconds, Math.round(rawMovingByRider.get(rider.id) || 0));
      idleSeconds = Math.max(0, elapsedSeconds - movingSeconds);
    }

    const idlePct = (idleSeconds != null && elapsedSeconds > 0)
      ? Math.round((idleSeconds / elapsedSeconds) * 1000) / 10
      : null;

    return {
      rider_id: rider.id,
      bib: rider.bib,
      name: rider.name,
      role: rider.role || 'rider',
      color: rider.color,
      status,
      auto_status: autoStatus,
      manual_status: manualStatus,
      manual_status_note: rider.manual_status_note || null,
      manual_status_at: rider.manual_status_at || null,
      status_source: manualStatus ? 'MANUAL' : 'AUTO',
      dnf_reason: dnfReason,
      virtual_cot: virtualDnf ? {
        cot_km: virtualDnf.cot_km,
        rider_km: virtualDnf.rider_km,
        last_seen_at: virtualDnf.last_seen_at,
        marked_at: virtualDnf.marked_at
      } : null,
      elapsed_seconds: elapsedSeconds || 0,
      elapsed_time: formatDuration(elapsedSeconds),
      moving_seconds: movingSeconds,
      moving_time: formatDuration(movingSeconds),
      idle_seconds: idleSeconds,
      idle_time: formatDuration(idleSeconds),
      idle_pct: idlePct,
      // Alias lama agar konsumen yang belum diperbarui tetap berfungsi.
      stop_seconds: idleSeconds,
      stop_time: formatDuration(idleSeconds),
      distance_km: distanceKm,
      checkpoints_cleared: clearedCpCount,
      pending_verification_count: pendingVerifyCount,
      total_checkpoints: totalCps,
      splits: riderSplits,
      alerts_count: riderAlerts.length
    };
  });

  // Sort & Rank: FINISHER -> OVER_COT -> IN_PROGRESS -> DNF
  results.sort((a, b) => {
    const statusPriority = { FINISHER: 1, OVER_COT: 2, IN_PROGRESS: 3, DNF: 4 };
    const pA = statusPriority[a.status] || 5;
    const pB = statusPriority[b.status] || 5;

    if (pA !== pB) return pA - pB;

    if (a.status === 'FINISHER') {
      return (a.elapsed_seconds || Infinity) - (b.elapsed_seconds || Infinity);
    }
    if (a.status === 'OVER_COT') {
      return b.checkpoints_cleared - a.checkpoints_cleared;
    }
    return b.distance_km - a.distance_km;
  });

  // Assign numeric rank
  results.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const summary = {
    total_riders: riders.length,
    finishers: results.filter(r => r.status === 'FINISHER').length,
    over_cot: results.filter(r => r.status === 'OVER_COT').length,
    in_progress: results.filter(r => r.status === 'IN_PROGRESS').length,
    dnf: results.filter(r => r.status === 'DNF').length,
    virtual_dnf: results.filter(r => r.dnf_reason === 'VIRTUAL_COT').length
  };

  return { event: sanitizeEvent(event), results, summary };
}

// ── GET /api/events/admin/:id/results ── (Admin access, bypasses public event PIN)
router.get('/events/admin/:id/results', requireAdminAuth, (req, res) => {
  const eventId = Number(req.params.id);
  const data = getCachedEventResults(eventId);
  if (!data) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }
  res.json(data);
});

// ── PUT /api/events/admin/:id/riders/:riderId/status ── (Manual status override by panitia)
router.put('/events/admin/:id/riders/:riderId/status', requireAdminAuth, (req, res) => {
  const eventId = Number(req.params.id);
  const riderId = Number(req.params.riderId);
  const event = db.getEventById.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }

  const rider = db.getRiderById.get(riderId);
  if (!rider || Number(rider.event_id) !== eventId) {
    return res.status(404).json({ error: 'Peserta tidak ditemukan pada event ini' });
  }

  const body = req.body || {};
  const rawStatus = body.status == null ? '' : String(body.status).trim().toUpperCase();
  const isAutoReset = rawStatus === '' || rawStatus === 'AUTO';

  if (!isAutoReset && !VALID_MANUAL_STATUSES.has(rawStatus)) {
    return res.status(400).json({ error: 'Status tidak valid. Pilih AUTO, IN_PROGRESS, FINISHER, OVER_COT, atau DNF.' });
  }

  const cleanNote = isAutoReset || body.note == null
    ? null
    : (String(body.note).trim().slice(0, 160) || null);
  const nextStatus = isAutoReset ? null : rawStatus;
  const nextUpdatedAt = isAutoReset ? null : new Date().toISOString();

  db.updateRiderManualStatus.run(nextStatus, cleanNote, nextUpdatedAt, riderId, eventId);
  invalidateResultsCache(eventId);

  const data = calculateEventResults(eventId);
  res.json({
    success: true,
    rider_id: riderId,
    manual_status: nextStatus,
    manual_status_note: cleanNote,
    manual_status_at: nextUpdatedAt,
    ...data
  });
});

// ── GET /api/events/:id/results ──
router.get('/events/:id/results', requireEventAccessForResults, (req, res) => {
  const eventId = Number(req.params.id);
  const data = getCachedEventResults(eventId);

  if (!data) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }

  res.json(data);
});

// ── GET /api/events/admin/:id/export/xlsx ── (Formatted Excel telemetry report)
router.get('/events/admin/:id/export/xlsx', requireAdminAuth, (req, res) => {
  const eventId = Number(req.params.id);
  const event = db.getEventById.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }

  const riders = db.getRidersByEvent.all(eventId);
  const latestRows = db.db.prepare(`
    SELECT h.rider_id, h.latitude, h.longitude, h.distance_km, h.is_idle, h.recorded_at, agg.max_distance_km
    FROM position_history h
    JOIN (
      SELECT rider_id, MAX(id) AS max_id, MAX(COALESCE(distance_km, 0)) AS max_distance_km
      FROM position_history
      WHERE event_id = ?
      GROUP BY rider_id
    ) agg ON agg.max_id = h.id
  `).all(eventId);
  const latestByRider = new Map(latestRows.map(r => [r.rider_id, r]));

  const wb = new xlsx.Workbook({ creator: 'CycloPon', title: `Laporan Telemetri - ${event.name}` });
  const cols = [
    { width: 10 }, // BIB
    { width: 28 }, // Nama Rider
    { width: 13 }, // Role
    { width: 24 }, // Status Terkini
    { width: 16 }, // Jarak GPS (km)
    { width: 22 }, // Kontak Terakhir (WIB)
    { width: 14 }, // Latitude
    { width: 14 }, // Longitude
    { width: 46 }  // Tautan Google Maps
  ];
  const sheet = wb.addSheet('Laporan Telemetri', {
    columns: cols,
    freeze: { row: 4, col: 0 },
    autoFilter: 'A4:I4',
    showGridLines: true
  });

  const thin = { style: 'thin', color: 'FFCBD5E1' };
  const borderAll = { all: thin };
  const titleStyle = {
    font: { bold: true, size: 13, color: 'FFFFFFFF' },
    fill: 'FF0F172A',
    align: { horizontal: 'left', vertical: 'center' }
  };
  const subStyle = {
    font: { size: 10, color: 'FF475569' },
    align: { horizontal: 'left', vertical: 'center' }
  };
  const headStyle = {
    font: { bold: true, size: 10, color: 'FFFFFFFF' },
    fill: 'FF0F172A',
    align: { horizontal: 'center', vertical: 'center' },
    border: borderAll
  };

  sheet.addRow({ height: 28, cells: [{ value: 'LAPORAN TELEMETRI & RIWAYAT EVENT', style: titleStyle }, ...Array(8).fill({ value: '', style: titleStyle })] });
  sheet.addRow({ height: 20, cells: [{ value: `${event.name} · ${event.date || '-'} · Diekspor ${xlsx.formatJakartaDateTime(new Date())}`, style: subStyle }] });
  sheet.addRow({ height: 8, cells: [] });
  sheet.addRow({
    height: 24,
    cells: ['BIB', 'Nama Rider', 'Role', 'Status Terkini', 'Jarak GPS (km)', 'Kontak Terakhir (WIB)', 'Latitude', 'Longitude', 'Tautan Google Maps']
      .map(h => ({ value: h, style: headStyle }))
  });

  riders.forEach((rider, idx) => {
    const pt = latestByRider.get(rider.id) || null;
    const fill = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    const base = { font: { size: 10, color: 'FF0F172A' }, fill, align: { horizontal: 'left', vertical: 'center' }, border: borderAll };
    const center = { ...base, align: { horizontal: 'center', vertical: 'center' } };
    const num = { ...base, align: { horizontal: 'right', vertical: 'center' }, numFmt: '0.0' };
    const coord = { ...base, align: { horizontal: 'right', vertical: 'center' }, numFmt: '0.00000' };

    let statusText = 'Belum Ada Sinyal';
    if (pt) {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(pt.recorded_at).getTime()) / 1000));
      if (elapsedSec <= 90) statusText = Number(pt.is_idle) === 1 ? 'Berhenti / Diam' : 'Gowes';
      else if (elapsedSec <= 300) statusText = `Idle (${Math.round(elapsedSec / 60)}m lalu)`;
      else statusText = 'Hilang Kontak';
    }

    const lat = pt ? Number(pt.latitude) : null;
    const lng = pt ? Number(pt.longitude) : null;
    const distKm = pt ? Math.round(Number(pt.max_distance_km || pt.distance_km || 0) * 10) / 10 : 0;
    const mapsUrl = (Number.isFinite(lat) && Number.isFinite(lng)) ? `https://www.google.com/maps?q=${lat},${lng}` : '';

    sheet.addRow({
      height: 20,
      cells: [
        { value: String(rider.bib || ''), style: center },
        { value: xlsx.sanitizeCellText(rider.name || ''), style: base },
        { value: xlsx.sanitizeCellText(rider.role || 'rider'), style: center },
        { value: statusText, style: center },
        { value: distKm, style: num },
        { value: pt ? xlsx.formatJakartaDateTime(pt.recorded_at) : '-', style: center },
        { value: Number.isFinite(lat) ? lat : '', style: Number.isFinite(lat) ? coord : center },
        { value: Number.isFinite(lng) ? lng : '', style: Number.isFinite(lng) ? coord : center },
        { value: mapsUrl, style: base }
      ]
    });
  });

  if (typeof sheet.mergeCells === 'function') {
    sheet.mergeCells(1, 0, 1, 8);
    sheet.mergeCells(2, 0, 2, 8);
  }

  const slug = String(event.name || 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
  const filename = `laporan-telemetri-${slug}-${xlsx.getJakartaDateYmd(new Date())}.xlsx`;
  const buf = wb.toBuffer();

  res.setHeader('Content-Type', xlsx.XLSX_MIME);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(buf);
});

// ── GET /api/events/:id/export/csv ──
router.get('/events/:id/export/csv', requireEventAccessForResults, (req, res) => {
  const eventId = Number(req.params.id);
  const data = getCachedEventResults(eventId);

  if (!data) {
    return res.status(404).send('Event tidak ditemukan');
  }

  const header = ['Rank', 'BIB', 'Rider Name', 'Status', 'Total Time', 'Moving Time', 'Stop Time', 'Distance (km)', 'Checkpoints Cleared', 'SOS Alerts'];
  const rows = data.results.map(r => [
    r.rank,
    `"${r.bib}"`,
    `"${r.name.replace(/"/g, '""')}"`,
    r.status,
    `"${r.elapsed_time}"`,
    `"${r.moving_time || '--:--:--'}"`,
    `"${r.stop_time || '--:--:--'}"`,
    r.distance_km,
    `"${r.checkpoints_cleared}/${r.total_checkpoints}"`,
    r.alerts_count
  ]);

  const csvContent = [
    header.join(','),
    ...rows.map(row => row.join(','))
  ].join('\r\n');

  const filename = `cyclopon-event-${eventId}-results.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(csvContent);
});

module.exports = router;
module.exports.invalidateResultsCache = invalidateResultsCache;
module.exports.calculateEventResults = calculateEventResults;
