const express = require('express');
const crypto = require('crypto');
const db = require('../db/database');
const { requireAdminAuth, recordAdminAudit } = require('../lib/admin-auth');
const { getClientIp } = require('../lib/event-access');
const { determineColorForRole, getPublicTraccarConfig } = require('../lib/constants');

const publicRouter = express.Router();
const adminRouter = express.Router();

adminRouter.use(requireAdminAuth);

const VALID_ROLES = new Set(['rider', 'sweeper', 'marshall', 'medic', 'media']);
const MAX_MEMBERS_PER_GROUP = 100;

// Rate limiter for public group submissions (20 req / minute per IP)
const groupRegRateMap = new Map();
const groupRegCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of groupRegRateMap.entries()) {
    if (now - record.resetTime > 60000) groupRegRateMap.delete(ip);
  }
}, 60000);
if (groupRegCleanupTimer.unref) groupRegCleanupTimer.unref();

function groupRateLimiter(req, res, next) {
  const ip = getClientIp(req);
  const now = Date.now();
  let record = groupRegRateMap.get(ip);
  if (!record || now - record.resetTime > 60000) {
    record = { count: 1, resetTime: now };
    groupRegRateMap.set(ip, record);
  } else {
    record.count++;
  }
  if (record.count > 20) {
    return res.status(429).json({
      error: 'Terlalu banyak pengiriman pendaftaran grup. Silakan coba lagi sebentar.'
    });
  }
  next();
}

function cleanStr(val, maxLen = 120) {
  if (val == null) return '';
  return String(val).trim().slice(0, maxLen);
}

function normalizePhoneDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

function isValidWhatsapp(val) {
  const digits = normalizePhoneDigits(val);
  return digits.length >= 8 && digits.length <= 16;
}

function derivePinFromPhone(phone) {
  const digits = normalizePhoneDigits(phone);
  return digits.length >= 4 ? digits.slice(-4) : '1234';
}

function normalizeRole(role) {
  const r = String(role || 'rider').trim().toLowerCase();
  return VALID_ROLES.has(r) ? r : 'rider';
}

function buildAdminGroupPayload(req, group, members) {
  const mappedMembers = members.map(m => {
    const hasRider = Boolean(m.rider_id && m.rider_token);
    const traccar = hasRider
      ? getPublicTraccarConfig(req, {
          id: m.rider_id,
          event_id: m.rider_event_id || group.imported_event_id,
          bib: m.rider_bib || m.imported_bib,
          traccar_device_id: m.rider_traccar_device_id
        })
      : null;

    return {
      id: m.id,
      group_id: m.group_id,
      full_name: m.full_name,
      whatsapp: m.whatsapp,
      role: m.role || 'rider',
      rider_id: m.rider_id || null,
      imported_bib: m.rider_bib || m.imported_bib || null,
      rider_pin: m.rider_pin || null,
      rider_token: m.rider_token || null,
      rider_color: m.rider_color || null,
      traccar
    };
  });

  return {
    ...group,
    member_count: mappedMembers.length,
    imported_member_count: mappedMembers.filter(m => m.rider_id != null).length,
    members: mappedMembers
  };
}

function buildPublicGroupPayload(group, members) {
  return {
    id: group.id,
    group_code: group.group_code,
    community_name: group.community_name,
    pic_name: group.pic_name,
    city: group.city || '',
    target_event_id: group.target_event_id || null,
    target_event_name: group.target_event_name || null,
    imported_event_id: group.imported_event_id || null,
    imported_event_name: group.imported_event_name || null,
    imported_event_date: group.imported_event_date || null,
    status: group.status,
    member_count: members.length,
    imported_member_count: members.filter(m => m.rider_id != null).length,
    imported_at: group.imported_at || null,
    created_at: group.created_at,
    members_preview: members.map(m => ({
      full_name: m.full_name,
      role: m.role || 'rider',
      imported_bib: m.rider_bib || m.imported_bib || null,
      is_imported: m.rider_id != null
    }))
  };
}

// GET /api/community-groups — public status list (no WhatsApp/PIN/token leaked)
publicRouter.get('/', (_req, res) => {
  const groups = db.getAllCommunityGroups.all();
  const allMembers = db.getAllCommunityMembersWithRiders.all();
  const membersByGroup = new Map();

  for (const m of allMembers) {
    if (!membersByGroup.has(m.group_id)) membersByGroup.set(m.group_id, []);
    membersByGroup.get(m.group_id).push(m);
  }

  const publicGroups = groups.map(g => buildPublicGroupPayload(g, membersByGroup.get(g.id) || []));
  res.json({ groups: publicGroups });
});

// POST /api/community-groups — public group/community registration submission
publicRouter.post('/', groupRateLimiter, (req, res) => {
  const body = req.body || {};
  const communityName = cleanStr(body.community_name, 80);
  const picName = cleanStr(body.pic_name, 80);
  const picWhatsapp = cleanStr(body.pic_whatsapp, 25);
  const city = cleanStr(body.city, 60);
  const notes = cleanStr(body.notes, 300);
  const rawTargetEventId = body.target_event_id ? Number(body.target_event_id) : null;

  if (!communityName || communityName.length < 2) {
    return res.status(400).json({ error: 'Nama grup atau komunitas wajib diisi (minimal 2 karakter).' });
  }
  if (!picName || picName.length < 2) {
    return res.status(400).json({ error: 'Nama penanggung jawab (PIC) grup wajib diisi.' });
  }
  if (!isValidWhatsapp(picWhatsapp)) {
    return res.status(400).json({ error: 'Nomor WhatsApp PIC tidak valid (8 sampai 16 digit).' });
  }

  let targetEventId = null;
  if (rawTargetEventId) {
    const ev = db.getEventById.get(rawTargetEventId);
    if (!ev) {
      return res.status(404).json({ error: 'Event tujuan yang dipilih tidak ditemukan.' });
    }
    targetEventId = ev.id;
  }

  const rawMembers = Array.isArray(body.members) ? body.members : [];
  if (rawMembers.length === 0) {
    return res.status(400).json({ error: 'Tambahkan minimal 1 peserta di dalam daftar anggota grup.' });
  }
  if (rawMembers.length > MAX_MEMBERS_PER_GROUP) {
    return res.status(400).json({ error: `Maksimal ${MAX_MEMBERS_PER_GROUP} anggota dalam satu kali pendaftaran grup.` });
  }

  const cleanMembers = [];
  for (let i = 0; i < rawMembers.length; i++) {
    const item = rawMembers[i] || {};
    const fullName = cleanStr(item.full_name || item.name, 80);
    const whatsapp = cleanStr(item.whatsapp || item.phone, 25);
    const role = normalizeRole(item.role);

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: `Nama peserta baris ke-${i + 1} wajib diisi.` });
    }
    if (!isValidWhatsapp(whatsapp)) {
      return res.status(400).json({ error: `Nomor WhatsApp peserta "${fullName}" (baris ke-${i + 1}) harus 8 sampai 16 digit.` });
    }
    cleanMembers.push({ full_name: fullName, whatsapp, role });
  }

  const insertTx = db.db.transaction(() => {
    const seqRow = db.getMaxCommunityGroupSeq.get();
    const nextSeq = (seqRow?.max_seq || 0) + 1;
    const groupCode = `GRP-${String(nextSeq).padStart(4, '0')}`;

    const groupRes = db.createCommunityGroup.run({
      group_code: groupCode,
      community_name: communityName,
      pic_name: picName,
      pic_whatsapp: picWhatsapp,
      city,
      target_event_id: targetEventId,
      notes
    });

    const groupId = Number(groupRes.lastInsertRowid);
    for (const m of cleanMembers) {
      db.createCommunityMember.run({
        group_id: groupId,
        full_name: m.full_name,
        whatsapp: m.whatsapp,
        role: m.role
      });
    }

    return groupId;
  });

  const groupId = insertTx.immediate();
  const createdGroup = db.getCommunityGroupById.get(groupId);
  const createdMembers = db.getCommunityMembersByGroupId.all(groupId);

  res.status(201).json({
    success: true,
    group: buildPublicGroupPayload(createdGroup, createdMembers)
  });
});

// GET /api/admin/community-groups — full admin listing with member credentials & Traccar config
adminRouter.get('/', (req, res) => {
  const groups = db.getAllCommunityGroups.all();
  const allMembers = db.getAllCommunityMembersWithRiders.all();
  const membersByGroup = new Map();

  for (const m of allMembers) {
    if (!membersByGroup.has(m.group_id)) membersByGroup.set(m.group_id, []);
    membersByGroup.get(m.group_id).push(m);
  }

  const fullGroups = groups.map(g => buildAdminGroupPayload(req, g, membersByGroup.get(g.id) || []));
  const summary = {
    total_groups: fullGroups.length,
    pending_groups: fullGroups.filter(g => g.status !== 'SUDAH_MASUK_EVENT').length,
    imported_groups: fullGroups.filter(g => g.status === 'SUDAH_MASUK_EVENT').length,
    total_members: fullGroups.reduce((sum, g) => sum + g.member_count, 0)
  };

  res.json({ summary, groups: fullGroups });
});

// POST /api/admin/community-groups/:id/import-to-event — pull group members into an event roster
adminRouter.post('/:id/import-to-event', (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.getCommunityGroupById.get(groupId);
  if (!group) {
    return res.status(404).json({ error: 'Data pendaftaran grup tidak ditemukan.' });
  }

  const eventId = Number(req.body?.event_id || group.target_event_id);
  if (!eventId) {
    return res.status(400).json({ error: 'Pilih event tujuan terlebih dahulu.' });
  }

  const event = db.getEventById.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event tujuan tidak ditemukan.' });
  }

  const rawStartBib = req.body?.starting_bib;
  let customStartNum = null;
  if (rawStartBib != null && String(rawStartBib).trim() !== '') {
    const parsed = Number(String(rawStartBib).trim());
    if (!Number.isInteger(parsed) || parsed < 1) {
      return res.status(400).json({ error: 'Nomor awal BIB harus berupa angka bulat positif.' });
    }
    customStartNum = parsed;
  }

  const members = db.getCommunityMembersByGroupId.all(groupId);
  if (!members.length) {
    return res.status(400).json({ error: 'Grup ini tidak memiliki daftar anggota.' });
  }

  let importedCount = 0;
  let skippedCount = 0;

  const importTx = db.db.transaction(() => {
    const existingRiders = db.getRidersByEvent.all(eventId);
    const existingBibs = new Set(existingRiders.map(r => String(r.bib).toUpperCase()));
    let nextNum = customStartNum || (existingRiders.length + 1);
    let nextColorIdx = existingRiders.length;

    for (const member of members) {
      // Idempotency: if this member is already linked to a rider in the same event, skip creating a duplicate
      if (member.rider_id && Number(member.rider_event_id) === eventId) {
        skippedCount++;
        continue;
      }

      let bibStr = String(nextNum).padStart(3, '0');
      while (existingBibs.has(bibStr)) {
        nextNum++;
        bibStr = String(nextNum).padStart(3, '0');
      }
      nextNum++;

      const role = normalizeRole(member.role);
      const pin = derivePinFromPhone(member.whatsapp);
      const color = determineColorForRole(role, nextColorIdx++);
      const token = crypto.randomBytes(6).toString('hex');

      const riderRes = db.createRider.run({
        event_id: eventId,
        bib: bibStr,
        name: member.full_name,
        pin,
        phone: member.whatsapp,
        role,
        token,
        color
      });

      existingBibs.add(bibStr);
      db.linkCommunityMemberRider.run({
        id: member.id,
        rider_id: Number(riderRes.lastInsertRowid),
        imported_bib: bibStr
      });
      importedCount++;
    }

    db.markCommunityGroupImported.run({
      id: groupId,
      imported_event_id: eventId
    });
  });

  importTx.immediate();

  recordAdminAudit(
    'COMMUNITY_GROUP_IMPORTED',
    req.adminUser?.email || 'admin',
    getClientIp(req),
    `Group ${group.group_code} (${group.community_name}) -> Event #${eventId} (${event.name}), imported=${importedCount}, skipped=${skippedCount}`
  );

  const updatedGroup = db.getCommunityGroupById.get(groupId);
  const updatedMembers = db.getCommunityMembersByGroupId.all(groupId);

  res.json({
    success: true,
    imported_count: importedCount,
    skipped_count: skippedCount,
    event: { id: event.id, name: event.name, date: event.date },
    group: buildAdminGroupPayload(req, updatedGroup, updatedMembers)
  });
});

// DELETE /api/admin/community-groups/:id — remove a group registration record
adminRouter.delete('/:id', (req, res) => {
  const groupId = Number(req.params.id);
  const existing = db.getCommunityGroupById.get(groupId);
  if (!existing) {
    return res.status(404).json({ error: 'Data pendaftaran grup tidak ditemukan.' });
  }

  db.deleteCommunityGroup.run(groupId);
  recordAdminAudit(
    'COMMUNITY_GROUP_DELETED',
    req.adminUser?.email || 'admin',
    getClientIp(req),
    `Deleted ${existing.group_code} (${existing.community_name})`
  );

  res.json({ success: true });
});

module.exports = {
  publicRouter,
  adminRouter
};
