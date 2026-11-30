const express = require('express');
const router  = express.Router();
const db      = require('../db/database');
const { sanitizeEvent, requireEventAccess } = require('../lib/event-access');
const virtualCot = require('../lib/virtual-cot');

const requireEventAccessForResults = requireEventAccess();

const getHistoryStatsByEventStmt = db.db.prepare(`
  SELECT
    rider_id,
    COUNT(*) AS point_count,
    MAX(COALESCE(distance_km, 0)) AS max_distance_km,
    AVG(CASE WHEN speed > 2 THEN speed END) AS avg_moving_speed,
    MIN(recorded_at) AS first_recorded_at,
    MAX(recorded_at) AS last_recorded_at
  FROM position_history
  WHERE event_id = ?
  GROUP BY rider_id
`);

const getHistoryTimingByEventStmt = db.db.prepare(`
  SELECT rider_id, latitude, longitude, speed, recorded_at
  FROM position_history
  WHERE event_id = ?
  ORDER BY rider_id ASC, id ASC
`);

const MOVING_GAP_MAX_SEC = 180;
const MOVING_SPEED_MIN_KMH = 2.0;
const MOVING_SPEED_MAX_KMH = 90.0;

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeMovingSecondsByRider(eventId) {
  const movingByRider = new Map();
  let lastRiderId = null;
  let prev = null;

  for (const row of getHistoryTimingByEventStmt.iterate(eventId)) {
    const tCur = new Date(row.recorded_at).getTime();
    if (!Number.isFinite(tCur)) continue;

    if (row.rider_id !== lastRiderId) {
      lastRiderId = row.rider_id;
      prev = { lat: row.latitude, lon: row.longitude, time: tCur };
      continue;
    }

    const dtSec = (tCur - prev.time) / 1000;
    if (dtSec > 0 && dtSec <= MOVING_GAP_MAX_SEC) {
      const reportedSpeed = Number(row.speed);
      let isMoving = Number.isFinite(reportedSpeed) && reportedSpeed > MOVING_SPEED_MIN_KMH;
      if (!isMoving && Number.isFinite(prev.lat) && Number.isFinite(prev.lon) && Number.isFinite(row.latitude) && Number.isFinite(row.longitude)) {
        const dKm = haversineKm(prev.lat, prev.lon, row.latitude, row.longitude);
        const segKmh = (dKm / dtSec) * 3600;
        if (dKm >= 0.015 && segKmh > MOVING_SPEED_MIN_KMH && segKmh <= MOVING_SPEED_MAX_KMH) {
          isMoving = true;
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
  const checkpoints = db.getCheckpointsByEvent.all(eventId);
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

  // Aggregate per-rider telemetry in SQLite to avoid loading full history rows into JS
  const historyStatsByRider = new Map(
    getHistoryStatsByEventStmt.all(eventId).map(row => [row.rider_id, row])
  );
  const rawMovingByRider = computeMovingSecondsByRider(eventId);

  const totalCps = checkpoints.length;

  const results = riders.map(rider => {
    const riderSplits = splits.filter(s => s.rider_id === rider.id);
    const verifiedSplits = riderSplits.filter(s => s.verification_status !== 'PENDING_VERIFY');
    const pendingVerifyCount = riderSplits.length - verifiedSplits.length;
    const riderAlerts = alerts.filter(a => a.rider_id === rider.id);
    const historyStats = historyStatsByRider.get(rider.id);

    const clearedCpCount = verifiedSplits.length;
    const hasOverCot = verifiedSplits.some(s => s.status === 'OVER_COT');

    // Distance computation
    let distanceKm = 0;
    if (historyStats && historyStats.point_count > 0) {
      distanceKm = Number(historyStats.max_distance_km || 0);
    } else if (verifiedSplits.length > 0) {
      distanceKm = Math.max(...verifiedSplits.map(s => s.checkpoint_km || 0));
    }
    distanceKm = Math.round(distanceKm * 10) / 10;

    // Speed computation
    let avgSpeed = 0;
    if (historyStats && historyStats.avg_moving_speed != null) {
      avgSpeed = Math.round(Number(historyStats.avg_moving_speed) * 10) / 10;
    }

    // Time computation
    let elapsedSeconds = null;
    if (historyStats && historyStats.point_count >= 2) {
      const tStart = new Date(historyStats.first_recorded_at).getTime();
      const tEnd = new Date(historyStats.last_recorded_at).getTime();
      if (!isNaN(tStart) && !isNaN(tEnd) && tEnd >= tStart) {
        elapsedSeconds = Math.floor((tEnd - tStart) / 1000);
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

    // Determine Status
    let status = 'DNF';
    const eventDist = event && event.distance_km ? Number(event.distance_km) : 0;
    if (totalCps > 0 && clearedCpCount >= totalCps) {
      status = hasOverCot ? 'OVER_COT' : 'FINISHER';
    } else if (totalCps === 0) {
      // If no checkpoints, require completing at least 95% of route distance (or 1km if no route)
      if (eventDist > 0) {
        status = distanceKm >= (eventDist * 0.95) ? 'FINISHER' : 'DNF';
      } else {
        status = distanceKm >= 1.0 ? 'FINISHER' : 'DNF';
      }
    }

    // Virtual COT DNF (only affects riders that did not actually finish)
    const virtualDnf = virtualDnfByRider.get(rider.id) || null;
    let dnfReason = null;
    if (status === 'DNF') {
      dnfReason = virtualDnf ? 'VIRTUAL_COT' : 'INCOMPLETE';
    }

    // If speed is still 0 but we have distance & time
    if (avgSpeed === 0 && distanceKm > 0 && elapsedSeconds && elapsedSeconds > 0) {
      avgSpeed = Math.round((distanceKm / (elapsedSeconds / 3600)) * 10) / 10;
    }

    let movingSeconds = null;
    let stopSeconds = null;
    if (historyStats && historyStats.point_count >= 2 && elapsedSeconds && elapsedSeconds > 0) {
      movingSeconds = Math.min(elapsedSeconds, Math.round(rawMovingByRider.get(rider.id) || 0));
      stopSeconds = Math.max(0, elapsedSeconds - movingSeconds);
    }

    return {
      rider_id: rider.id,
      bib: rider.bib,
      name: rider.name,
      color: rider.color,
      status,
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
      stop_seconds: stopSeconds,
      stop_time: formatDuration(stopSeconds),
      distance_km: distanceKm,
      avg_speed: avgSpeed,
      checkpoints_cleared: clearedCpCount,
      pending_verification_count: pendingVerifyCount,
      total_checkpoints: totalCps,
      splits: riderSplits,
      alerts_count: riderAlerts.length
    };
  });

  // Sort & Rank: FINISHER first (by elapsed_seconds asc), then OVER_COT, then DNF (by checkpoints_cleared desc, distance desc)
  results.sort((a, b) => {
    const statusPriority = { FINISHER: 1, OVER_COT: 2, DNF: 3 };
    const pA = statusPriority[a.status] || 4;
    const pB = statusPriority[b.status] || 4;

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
    dnf: results.filter(r => r.status === 'DNF').length,
    virtual_dnf: results.filter(r => r.dnf_reason === 'VIRTUAL_COT').length
  };

  return { event: sanitizeEvent(event), results, summary };
}

// ── GET /api/events/:id/results ──
router.get('/events/:id/results', requireEventAccessForResults, (req, res) => {
  const eventId = Number(req.params.id);
  const data = calculateEventResults(eventId);

  if (!data) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }

  res.json(data);
});

// ── GET /api/events/:id/export/csv ──
router.get('/events/:id/export/csv', requireEventAccessForResults, (req, res) => {
  const eventId = Number(req.params.id);
  const data = calculateEventResults(eventId);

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
