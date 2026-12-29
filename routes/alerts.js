const express = require('express');
const router  = express.Router();
const db      = require('../db/database');
const { requireAdminAuth, safeStringCompare } = require('../lib/admin-auth');
const { requireEventAccess, isAccessPinRequired, getClientIp } = require('../lib/event-access');

const requireEventAccessForAlerts = requireEventAccess();

// Micro-cache for spectator polling (?active=1); invalidated immediately on SOS create/resolve
const activeAlertsCache = new Map(); // eventId -> { timestamp: number, data: Array }
const ACTIVE_ALERTS_TTL_MS = 3000;

function invalidateAlertsCache(eventId) {
  if (eventId != null) activeAlertsCache.delete(Number(eventId));
  else activeAlertsCache.clear();
}

let wsBroadcastFn = null;
try {
  const wsProxy = require('../lib/traccar-ws-proxy');
  wsBroadcastFn = wsProxy.broadcastToClients;
} catch (e) {
  // WebSocket proxy not loaded in standalone test environment
}

// In-memory rate limiter for emergency SOS alerts and rider replies.
// Keyed per rider (so riders sharing a carrier NAT IP don't block each other)
// with a generous per-IP safety cap for abuse.
const SOS_RATE_WINDOW_MS = 60000;
const SOS_ALERT_PER_RIDER_LIMIT = 5;
const SOS_ALERT_PER_IP_LIMIT = 60;
const SOS_REPLY_PER_RIDER_LIMIT = 20;
const SOS_REPLY_PER_IP_LIMIT = 120;

const sosRateBuckets = new Map();
const sosCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of sosRateBuckets.entries()) {
    if (now - record.resetTime > SOS_RATE_WINDOW_MS) sosRateBuckets.delete(key);
  }
}, SOS_RATE_WINDOW_MS);
if (sosCleanupTimer.unref) sosCleanupTimer.unref();

function consumeSosRate(key, limit) {
  const now = Date.now();
  let record = sosRateBuckets.get(key);
  if (!record || now - record.resetTime > SOS_RATE_WINDOW_MS) {
    record = { count: 1, resetTime: now };
    sosRateBuckets.set(key, record);
  } else {
    record.count++;
  }
  return record.count <= limit;
}

function riderRateKey(prefix, riderId, req) {
  const id = Number(riderId);
  return Number.isInteger(id) && id > 0
    ? `${prefix}:rider:${id}`
    : `${prefix}:anon:${getClientIp(req)}`;
}

function allowSosAlert(riderId, req) {
  return consumeSosRate(riderRateKey('alert', riderId, req), SOS_ALERT_PER_RIDER_LIMIT) &&
    consumeSosRate(`alert:ip:${getClientIp(req)}`, SOS_ALERT_PER_IP_LIMIT);
}

function allowSosReply(riderId, req) {
  return consumeSosRate(riderRateKey('reply', riderId, req), SOS_REPLY_PER_RIDER_LIMIT) &&
    consumeSosRate(`reply:ip:${getClientIp(req)}`, SOS_REPLY_PER_IP_LIMIT);
}

// Friendly Indonesian labels & fallback descriptions per SOS situation type.
const SOS_TYPE_DEFAULTS = {
  MEDICAL:    'Rider mengalami cedera atau masalah medis dan membutuhkan bantuan segera.',
  CRASH:      'Rider mengalami tabrakan atau jatuh dan membutuhkan bantuan segera.',
  MECHANICAL: 'Rider mengalami kerusakan sepeda dan membutuhkan bantuan mekanik.',
  EVACUATION: 'Rider meminta evakuasi dan tidak dapat melanjutkan perjalanan.'
};

function normalizeAlertType(type) {
  const key = String(type == null ? '' : type).trim().toUpperCase();
  return key || 'SOS';
}

function normalizeAlertMessage(type, message) {
  const meta = SOS_TYPE_DEFAULTS[normalizeAlertType(type)] || 'Rider mengirim sinyal darurat dan membutuhkan bantuan.';
  const raw = typeof message === 'string' ? message.trim() : '';
  if (!raw) return meta;

  // Older rider clients sent generic fallback text that says nothing about the condition.
  const isGeneric = /^sinyal sos dari cockpit rider/i.test(raw) ||
                    /^bantuan darurat(\s*\(|\s+dari)/i.test(raw);
  if (isGeneric) return meta;

  return raw.slice(0, 1000);
}

const responseStatuses = ['SENT', 'ACKNOWLEDGED', 'DISPATCHED', 'RESOLVED'];

function publicAlert(alert) {
  if (!alert) return alert;
  const { response_message, response_contact, response_at, client_request_id, ...visible } = alert;
  return visible;
}

const saveResponse = db.db.transaction((id, status, message, contact = null) => {
  db.db.prepare(`UPDATE alerts SET response_status = ?, response_message = ?,
    response_at = datetime('now'), response_contact = COALESCE(?, response_contact), resolved = ? WHERE id = ?`)
    .run(status, message, contact, status === 'RESOLVED' ? 1 : 0, id);
  db.db.prepare('INSERT INTO alert_responses (alert_id, status, message) VALUES (?, ?, ?)')
    .run(id, status, message || '');
  return db.getAlertById.get(id);
});

function authenticatedSosRider(req) {
  const eventId = Number(req.params.id);
  const { rider_id, token, session_version } = req.body || {};
  const rider = db.getRiderById.get(Number(rider_id));
  const event = db.getEventById.get(eventId);
  if (!rider || !event || Number(rider.event_id) !== eventId || !rider.token ||
      typeof token !== 'string' || !safeStringCompare(token, String(rider.token)) ||
      Number(session_version ?? 1) !== Number(event.rider_session_version || 1)) {
    return null;
  }
  return rider;
}

router.post('/events/:id/sos/status', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const eventId = Number(req.params.id);
  const rider = authenticatedSosRider(req);
  if (!rider) return res.status(401).json({ error: 'Sesi rider tidak valid. Silakan login kembali.' });
  const alert = db.db.prepare('SELECT * FROM alerts WHERE event_id = ? AND rider_id = ? ORDER BY id DESC LIMIT 1')
    .get(eventId, rider.id);
  if (!alert) return res.json({ alert: null, responses: [] });
  const responses = db.db.prepare('SELECT status, message, sender, created_at FROM alert_responses WHERE alert_id = ? ORDER BY id DESC LIMIT 50')
    .all(alert.id).reverse();
  if (alert.resolved) alert.response_status = 'RESOLVED';
  return res.json({ alert, responses });
});

router.post('/events/:id/sos/reply', (req, res) => {
  const rider = authenticatedSosRider(req);
  if (!rider) return res.status(401).json({ error: 'Sesi rider tidak valid.' });
  if (!allowSosReply(rider.id, req)) {
    return res.status(429).json({ error: 'Terlalu banyak pesan dalam waktu singkat. Harap tunggu sebentar.' });
  }
  const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
  const alert = db.getAlertById.get(Number(req.body.alert_id));
  if (!alert || Number(alert.event_id) !== Number(req.params.id) || Number(alert.rider_id) !== Number(rider.id)) {
    return res.status(404).json({ error: 'SOS tidak ditemukan.' });
  }
  if (alert.resolved) return res.status(409).json({ error: 'SOS sudah selesai. Kirim SOS baru jika masih perlu bantuan.' });
  if (!message || message.length > 500) return res.status(400).json({ error: 'Pesan maksimal 500 karakter.' });
  db.db.prepare("INSERT INTO alert_responses (alert_id, status, message, sender) VALUES (?, ?, ?, 'RIDER')")
    .run(alert.id, alert.response_status || 'SENT', message);
  return res.json({ success: true });
});

router.get('/alerts/:id/responses', requireAdminAuth, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const rows = db.db.prepare('SELECT status, message, sender, created_at FROM alert_responses WHERE alert_id = ? ORDER BY id DESC LIMIT 50')
    .all(Number(req.params.id)).reverse();
  return res.json({ responses: rows });
});

router.put('/alerts/:id/response', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const contact = typeof req.body?.contact === 'string' ? req.body.contact.trim() : '';
  const alert = db.getAlertById.get(id);
  if (!alert) return res.status(404).json({ error: 'SOS tidak ditemukan.' });
  if (!responseStatuses.slice(1).includes(status) || message.length > 500 ||
      (contact && !/^\+?[0-9]{8,15}$/.test(contact))) {
    return res.status(400).json({ error: 'Status atau pesan tidak valid.' });
  }
  const current = alert.resolved ? 'RESOLVED' : (alert.response_status || 'SENT');
  if (current === 'RESOLVED' || responseStatuses.indexOf(status) < responseStatuses.indexOf(current)) {
    return res.status(409).json({ error: 'Status SOS sudah berubah. Muat ulang laporan.' });
  }
  const updated = saveResponse(id, status, message, contact || null);
  invalidateAlertsCache(alert.event_id);
  return res.json({ success: true, alert: updated });
});

// POST /api/events/:id/alerts — create a new alert (SOS, crash, etc.)
router.post('/events/:id/alerts', requireEventAccessForAlerts, (req, res) => {
  const event_id = Number(req.params.id);
  const { rider_id } = req.body;
  const rawType = req.body.type;
  let latitude = (req.body.latitude != null ? req.body.latitude : req.body.lat);
  let longitude = (req.body.longitude != null ? req.body.longitude : req.body.lng);

  if (!rawType || !String(rawType).trim()) {
    return res.status(400).json({ error: 'type alert wajib diisi' });
  }

  // A rider_id claim must be backed by that rider's session token; anonymous
  // SOS (no rider_id) is still allowed but rate-limited per IP.
  let validRiderId = null;
  let existingRider = null;
  if (rider_id != null && rider_id !== '') {
    existingRider = authenticatedSosRider(req);
    if (!existingRider) {
      return res.status(401).json({ error: 'Sesi rider tidak valid. Silakan login kembali.' });
    }
    validRiderId = existingRider.id;
  }

  if (!allowSosAlert(validRiderId, req)) {
    return res.status(429).json({ error: 'Terlalu banyak panggilan darurat dalam waktu singkat. Harap tunggu 1 menit.' });
  }

  const type = normalizeAlertType(rawType);
  const message = normalizeAlertMessage(type, req.body.message);

  // Fallback GPS position from rider's latest recorded location in position_history if not provided
  if ((latitude == null || longitude == null || (Number(latitude) === 0 && Number(longitude) === 0)) && validRiderId) {
    try {
      const lastPos = db.db.prepare('SELECT latitude, longitude FROM position_history WHERE rider_id = ? ORDER BY id DESC LIMIT 1').get(validRiderId);
      if (lastPos && lastPos.latitude != null && lastPos.longitude != null) {
        latitude = lastPos.latitude;
        longitude = lastPos.longitude;
      }
    } catch (e) {
      // ignore
    }
  }

  try {
    const requestId = typeof req.body.client_request_id === 'string' && /^[a-zA-Z0-9-]{12,80}$/.test(req.body.client_request_id)
      ? req.body.client_request_id : null;
    if (requestId && validRiderId) {
      const existing = db.db.prepare('SELECT * FROM alerts WHERE event_id = ? AND rider_id = ? AND client_request_id = ?')
        .get(event_id, validRiderId, requestId);
      if (existing) return res.status(200).json({ success: true, alert: publicAlert(existing) });
    }
    const values = {
      event_id,
      rider_id:  validRiderId,
      type,
      latitude:  latitude != null ? Number(latitude) : null,
      longitude: longitude != null ? Number(longitude) : null,
      message:   message || ''
    };
    const result = requestId && validRiderId
      ? db.db.prepare(`INSERT INTO alerts (event_id, rider_id, type, latitude, longitude, message, client_request_id)
          VALUES (@event_id, @rider_id, @type, @latitude, @longitude, @message, @request_id)`)
          .run({ ...values, request_id: requestId })
      : db.createAlert.run(values);

    const created = db.getAlertById.get(result.lastInsertRowid);
    invalidateAlertsCache(event_id);
    res.status(201).json({ success: true, alert: created });

    // Immediate real-time WebSocket broadcast to connected Live Map spectators & panitia
    if (typeof wsBroadcastFn === 'function') {
      try {
        const fullAlert = {
          ...publicAlert(created),
          rider_bib:   existingRider?.bib,
          rider_name:  existingRider?.name,
          rider_color: existingRider?.color
        };
        wsBroadcastFn(JSON.stringify({
          type: 'alert',
          alerts: [fullAlert]
        }), event_id);
      } catch (wsErr) {
        console.warn('[Alerts] Gagal broadcast WebSocket SOS:', wsErr.message);
      }
    }
  } catch (err) {
    console.error('[Alerts] Gagal membuat alert:', err.message);
    res.status(500).json({ error: 'Gagal membuat alert. Coba lagi beberapa saat.' });
  }
});

// GET /api/events/:id/alerts — fetch alerts for event (filter with ?active=1)
router.get('/events/:id/alerts', requireEventAccessForAlerts, (req, res) => {
  const event_id = Number(req.params.id);
  const activeOnly = req.query.active === '1' || req.query.active === 'true';

  if (activeOnly) {
    const now = Date.now();
    const cached = activeAlertsCache.get(event_id);
    if (cached && (now - cached.timestamp < ACTIVE_ALERTS_TTL_MS)) {
      if (!isAccessPinRequired(req.event)) {
        res.set('Cache-Control', 'public, max-age=3, stale-while-revalidate=10');
      }
      return res.json(cached.data);
    }
    const alerts = db.getActiveAlertsByEvent.all(event_id).map(publicAlert);
    activeAlertsCache.set(event_id, { timestamp: now, data: alerts });
    if (!isAccessPinRequired(req.event)) {
      res.set('Cache-Control', 'public, max-age=3, stale-while-revalidate=10');
    }
    return res.json(alerts);
  }

  const alerts = db.getAlertsByEvent.all(event_id).map(publicAlert);
  res.json(alerts);
});

// GET /api/admin/alerts/active — fetch all unresolved alerts across all events for admin
router.get('/admin/alerts/active', requireAdminAuth, (req, res) => {
  try {
    const alerts = db.getAllActiveAlerts.all();
    res.json(alerts);
  } catch (err) {
    console.error('[Alerts] Gagal mengambil alert aktif:', err.message);
    res.status(500).json({ error: 'Gagal mengambil alert aktif.' });
  }
});

// GET /api/admin/alerts/history — recent SOS alerts (active + resolved) for admin console
router.get('/admin/alerts/history', requireAdminAuth, (req, res) => {
  try {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
    const alerts = db.getRecentAlerts.all(limit);
    res.json(alerts);
  } catch (err) {
    console.error('[Alerts] Gagal mengambil riwayat alert:', err.message);
    res.status(500).json({ error: 'Gagal mengambil riwayat alert.' });
  }
});

// PUT /api/alerts/:id/resolve — resolve an alert (admin only)
router.put('/alerts/:id/resolve', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.getAlertById.get(id);
  if (!existing) return res.status(404).json({ error: 'SOS tidak ditemukan.' });
  const updated = existing.resolved ? existing : saveResponse(id, 'RESOLVED', '');
  if (updated && updated.event_id != null) invalidateAlertsCache(updated.event_id);
  else invalidateAlertsCache();
  res.json({ success: true, alert: updated });

  if (typeof wsBroadcastFn === 'function' && updated && updated.event_id != null) {
    try {
      wsBroadcastFn(JSON.stringify({
        type: 'alert_resolved',
        alert_id: id,
        alert: publicAlert(updated)
      }), updated.event_id);
    } catch (wsErr) {
      console.warn('[Alerts] Gagal broadcast WebSocket resolve SOS:', wsErr.message);
    }
  }
});

module.exports = router;
