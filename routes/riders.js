const express = require('express');
const router  = express.Router();
const db      = require('../db/database');
const crypto  = require('crypto');
const { requireAdminAuth, recordAdminAudit } = require('../lib/admin-auth');
const { getClientIp } = require('../lib/event-access');
const { determineColorForRole } = require('../lib/constants');

// Protect all rider management routes with admin auth
router.use(requireAdminAuth);

function resolvePin(pin, phone) {
  const explicit = pin != null ? String(pin).trim() : '';
  if (/^\d{4,6}$/.test(explicit)) {
    return explicit;
  }
  if (phone) {
    const digits = String(phone).replace(/\D/g, '');
    if (digits.length >= 4) return digits.slice(-4);
  }
  return '1234';
}

// GET /api/admin/riders/events/:id — get full rider details for admin dashboard
router.get('/events/:id', (req, res) => {
  const eventId = Number(req.params.id);
  const riders = db.getRidersByEvent.all(eventId);
  res.json(riders);
});

// GET /api/admin/riders/events/:id/template — download CSV import template
router.get('/events/:id/template', (_req, res) => {
  const csvContent = [
    'bib,nama,no_hp,peran,pin',
    '001,Budi Santoso,081234567890,rider,',
    '002,Siti Rahma,081987654321,rider,',
    'SWEEP-01,Doni Sweeper,085678901234,sweeper,1234',
    'RC-1,Agus Marshall,087890123456,marshall,1234'
  ].join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="template_riders_cyclopon.csv"');
  res.send(csvContent);
});

// POST /api/admin/riders — add rider manually (supports rider, sweeper, marshall, medic, media)
router.post('/', (req, res) => {
  const { event_id, bib, name, pin, phone, role, traccar_device_id } = req.body;

  if (!event_id || !bib || !name) {
    return res.status(400).json({ error: 'event_id, bib, dan name wajib diisi' });
  }

  const cleanBib = String(bib).trim().toUpperCase();
  const cleanRole = role && ['rider', 'sweeper', 'marshall', 'medic', 'media'].includes(String(role).toLowerCase())
    ? String(role).toLowerCase()
    : 'rider';

  if (pin != null && String(pin).trim() !== '' && !/^\d{4,6}$/.test(String(pin).trim())) {
    return res.status(400).json({ error: 'PIN harus 4-6 digit angka' });
  }
  const finalPin = resolvePin(pin, phone);
  if (!/^\d{4,6}$/.test(finalPin)) {
    return res.status(400).json({ error: 'PIN harus 4-6 digit angka' });
  }

  const existing = db.getRidersByEvent.all(Number(event_id));
  const color = determineColorForRole(cleanRole, existing.length);
  const token = crypto.randomBytes(16).toString('hex');

  try {
    const result = db.createRider.run({
      event_id:          Number(event_id),
      bib:               cleanBib,
      name:              name.trim(),
      pin:               finalPin,
      phone:             phone ? String(phone).trim() : null,
      role:              cleanRole,
      token,
      traccar_device_id: traccar_device_id ? Number(traccar_device_id) : null,
      color
    });

    const newRider = db.getRiderById.get(result.lastInsertRowid);
    res.status(201).json(newRider);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: `Nomor BIB ${cleanBib} sudah terdaftar di event ini` });
    }
    console.error('[Riders] Gagal menambah rider:', err.message);
    res.status(500).json({ error: 'Gagal menambah rider.' });
  }
});

/**
 * Robust CSV Line Parser that handles quoted fields containing commas (e.g. "Budi, S.T.")
 */
function parseCsvLine(text) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' || char === "'") {
      if (inQuotes && text[i + 1] === char) {
        cur += char;
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += char;
    }
  }
  result.push(cur.trim());
  return result;
}

// POST /api/admin/riders/events/:id/import — bulk import riders via JSON or CSV
router.post('/events/:id/import', (req, res) => {
  const eventId = Number(req.params.id);
  const event = db.getEventById.get(eventId);
  if (!event) return res.status(404).json({ error: 'Event tidak ditemukan' });

  let rawList = [];
  if (Array.isArray(req.body.riders)) {
    rawList = req.body.riders;
  } else if (typeof req.body.csv === 'string') {
    // Parse CSV lines with quote-aware parser
    const lines = req.body.csv.trim().split(/\r?\n/);
    if (lines.length > 1) {
      const header = parseCsvLine(lines[0].toLowerCase());
      const bibIdx   = header.findIndex(h => h.includes('bib') || h.includes('nomor'));
      const nameIdx  = header.findIndex(h => h.includes('nam') || h.includes('rider'));
      const phoneIdx = header.findIndex(h => h.includes('hp') || h.includes('phone') || h.includes('wa'));
      const roleIdx  = header.findIndex(h => h.includes('peran') || h.includes('role') || h.includes('tipe'));
      const pinIdx   = header.findIndex(h => h.includes('pin'));

      for (let i = 1; i < lines.length; i++) {
        const row = parseCsvLine(lines[i]);
        if (row.length && row[bibIdx >= 0 ? bibIdx : 0]) {
          rawList.push({
            bib:   bibIdx >= 0 ? row[bibIdx] : row[0],
            name:  nameIdx >= 0 ? row[nameIdx] : (row[1] || `Rider ${row[0]}`),
            phone: phoneIdx >= 0 ? row[phoneIdx] : null,
            role:  roleIdx >= 0 ? row[roleIdx] : 'rider',
            pin:   pinIdx >= 0 ? row[pinIdx] : null
          });
        }
      }
    }
  }

  if (!rawList.length) {
    return res.status(400).json({ error: 'Data peserta kosong atau format tidak sesuai' });
  }

  const existing = db.getRidersByEvent.all(eventId);
  const existingBibs = new Set(existing.map(r => String(r.bib).toUpperCase()));
  let nextIdx = existing.length;

  const inserted = [];
  const skipped = [];

  const importTx = db.db.transaction((items) => {
    for (const item of items) {
      const cleanBib = String(item.bib || '').trim().toUpperCase();
      if (!cleanBib || existingBibs.has(cleanBib)) {
        skipped.push({ bib: cleanBib, reason: 'BIB sudah terdaftar atau kosong' });
        continue;
      }

      const cleanRole = item.role && ['rider', 'sweeper', 'marshall', 'medic', 'media'].includes(String(item.role).toLowerCase())
        ? String(item.role).toLowerCase()
        : 'rider';
      const cleanName = String(item.name || `Rider ${cleanBib}`).trim();
      const cleanPhone = item.phone ? String(item.phone).trim() : null;
      const rawPin = item.pin != null ? String(item.pin).trim() : '';
      if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
        skipped.push({ bib: cleanBib, reason: 'PIN harus 4-6 digit angka' });
        continue;
      }
      const finalPin = resolvePin(rawPin, cleanPhone);
      const color = determineColorForRole(cleanRole, nextIdx++);
      const token = crypto.randomBytes(16).toString('hex');

      try {
        const res = db.createRider.run({
          event_id: eventId,
          bib: cleanBib,
          name: cleanName,
          pin: finalPin,
          phone: cleanPhone,
          role: cleanRole,
          token,
          traccar_device_id: item.traccar_device_id ? Number(item.traccar_device_id) : null,
          color
        });
        existingBibs.add(cleanBib);
        inserted.push({ id: res.lastInsertRowid, bib: cleanBib, name: cleanName, role: cleanRole, pin: finalPin, token });
      } catch (err) {
        skipped.push({ bib: cleanBib, reason: err.message });
      }
    }
  });

  importTx(rawList);

  res.status(201).json({
    success: true,
    total: rawList.length,
    imported: inserted.length,
    skipped: skipped.length,
    details: { inserted, skipped }
  });
});

// PUT /api/admin/riders/:id/role — update a rider's role (and role color)
router.put('/:id/role', (req, res) => {
  const riderId = Number(req.params.id);
  const rider = db.getRiderById.get(riderId);
  if (!rider) {
    return res.status(404).json({ error: 'Peserta tidak ditemukan' });
  }

  const rawRole = String(req.body?.role || '').trim().toLowerCase();
  const ALLOWED_ROLES = ['rider', 'sweeper', 'marshall', 'medic', 'media'];
  if (!ALLOWED_ROLES.includes(rawRole)) {
    return res.status(400).json({ error: 'Peran tidak valid. Pilih: rider, sweeper, marshall, medic, atau media.' });
  }

  const siblings = db.getRidersByEvent.all(rider.event_id);
  const nextColor = determineColorForRole(rawRole, siblings.findIndex(r => r.id === riderId));
  db.updateRiderRole.run(rawRole, nextColor, riderId);

  recordAdminAudit(
    'RIDER_ROLE_UPDATED',
    'admin',
    getClientIp(req),
    `rider_id=${riderId} bib=${rider.bib} event_id=${rider.event_id} role=${rider.role}->${rawRole}`
  );

  const updated = db.getRiderById.get(riderId);
  res.json({ success: true, rider: updated });
});

// POST /api/admin/riders/events/:id/logout-all — invalidate all active browser rider sessions for one event
router.post('/events/:id/logout-all', (req, res) => {
  const eventId = Number(req.params.id);
  const event = db.getEventById.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }

  db.bumpEventRiderSessionVersion.run(eventId);
  const updatedEvent = db.getEventById.get(eventId);
  const riders = db.getRidersByEvent.all(eventId);
  const nextVersion = Number(updatedEvent?.rider_session_version || 1);

  recordAdminAudit(
    'RIDERS_LOGOUT_EVENT',
    'admin',
    getClientIp(req),
    `event_id=${eventId} version=${nextVersion} riders=${riders.length}`
  );

  res.json({
    success: true,
    event_id: eventId,
    event_name: event.name,
    rider_session_version: nextVersion,
    affected_riders: riders.length
  });
});

// POST /api/admin/riders/logout-all — invalidate active browser rider sessions across events
router.post('/logout-all', (req, res) => {
  const scope = req.body && req.body.scope === 'archived' ? 'archived' : 'all';
  const info = scope === 'archived'
    ? db.bumpArchivedEventsRiderSessionVersion.run()
    : db.bumpAllEventsRiderSessionVersion.run();

  recordAdminAudit(
    'RIDERS_LOGOUT_ALL',
    'admin',
    getClientIp(req),
    `scope=${scope} updated_events=${Number(info.changes || 0)}`
  );

  res.json({
    success: true,
    scope,
    updated_events: Number(info.changes || 0)
  });
});

// DELETE /api/admin/riders/:id — remove rider
router.delete('/:id', (req, res) => {
  db.deleteRider.run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
