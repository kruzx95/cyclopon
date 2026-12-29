const express = require('express');
const router = express.Router();
const db = require('../db/database');
const fetch = require('node-fetch');
const { generateAdminSession, revokeAdminSession, verifyAdminSession, recordAdminAudit, safeStringCompare } = require('../lib/admin-auth');
const { isAccessPinRequired, verifyAccessPin, getClientIp } = require('../lib/event-access');
const { determineColorForRole, getPublicTraccarConfig } = require('../lib/constants');

// Brute-force protection for 4-digit rider PIN logins
const riderLoginAttempts = new Map();
const riderCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of riderLoginAttempts.entries()) {
    if (now - record.firstAttempt > 15 * 60 * 1000) riderLoginAttempts.delete(key);
  }
}, 5 * 60 * 1000);
if (riderCleanupTimer.unref) riderCleanupTimer.unref();

// Brute-force protection for Admin login (max 5 failures per IP / 10 per account per 15 minutes)
const adminLoginAttempts = new Map();
const adminAccountAttempts = new Map();
const adminCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of adminLoginAttempts.entries()) {
    if (now - record.firstAttempt > 15 * 60 * 1000) adminLoginAttempts.delete(key);
  }
  for (const [key, record] of adminAccountAttempts.entries()) {
    if (now - record.firstAttempt > 15 * 60 * 1000) adminAccountAttempts.delete(key);
  }
}, 5 * 60 * 1000);
if (adminCleanupTimer.unref) adminCleanupTimer.unref();

// POST /api/auth/rider — validate BIB + PIN (+ optional event_id), return Traccar config
router.post('/rider', (req, res) => {
  const { bib, pin, event_id, event_pin } = req.body;
  if (!bib || !pin) {
    return res.status(400).json({ error: 'BIB dan PIN wajib diisi' });
  }

  const clientIp = getClientIp(req);
  const cleanBib = String(bib).trim();
  const cleanPin = String(pin).trim();
  const attemptKey = `${clientIp}_${cleanBib.toUpperCase()}`;

  // Check brute force failure count (max 8 failures in 15 minutes)
  const now = Date.now();
  const attemptRecord = riderLoginAttempts.get(attemptKey);
  if (attemptRecord && (now - attemptRecord.firstAttempt <= 15 * 60 * 1000) && attemptRecord.failures >= 8) {
    return res.status(429).json({
      error: 'Terlalu banyak percobaan login yang gagal. Akun dibekukan sementara selama 15 menit.'
    });
  }

  const recordFailure = () => {
    if (!attemptRecord || (now - attemptRecord.firstAttempt > 15 * 60 * 1000)) {
      riderLoginAttempts.set(attemptKey, { failures: 1, firstAttempt: now });
    } else {
      attemptRecord.failures++;
    }
  };

  let rider = null;
  if (event_id) {
    rider = db.getRiderByEventBibPin.get(Number(event_id), cleanBib, cleanPin);
    if (!rider && cleanBib !== cleanBib.toUpperCase()) {
      rider = db.getRiderByEventBibPin.get(Number(event_id), cleanBib.toUpperCase(), cleanPin);
    }
  } else {
    rider = db.getRiderByBibPin.get(cleanBib, cleanPin);
    if (!rider && cleanBib !== cleanBib.toUpperCase()) {
      rider = db.getRiderByBibPin.get(cleanBib.toUpperCase(), cleanPin);
    }
  }

  if (!rider) {
    recordFailure();
    return res.status(401).json({ error: 'BIB atau PIN tidak valid untuk event yang dipilih' });
  }

  const event = db.getEventById.get(rider.event_id);
  if (!event) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }

  // Event-level access PIN: keeps the event locked for invited trial riders only.
  if (isAccessPinRequired(event)) {
    if (!event_pin || !verifyAccessPin(event, event_pin)) {
      recordFailure();
      return res.status(401).json({
        error: event_pin
          ? 'PIN Akses Event salah. Periksa kembali PIN dari panitia.'
          : 'Event ini terkunci. Masukkan PIN Akses Event dari panitia.'
      });
    }
  }

  // Clear any failed attempts on success
  riderLoginAttempts.delete(attemptKey);

  res.json({
    success: true,
    rider:  { id: rider.id, bib: rider.bib, name: rider.name, role: rider.role || 'rider', phone: rider.phone, color: rider.color, traccar_device_id: rider.traccar_device_id, token: rider.token },
    event:  { id: event.id, name: event.name, date: event.date, rider_session_version: Number(event.rider_session_version || 1) },
    traccar: getPublicTraccarConfig(req, rider)
  });
});

// Lightweight rate limiter for public token lookups (30 req / minute per IP)
const tokenLookupRateMap = new Map();
const tokenLookupCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of tokenLookupRateMap.entries()) {
    if (now - record.resetTime > 60000) tokenLookupRateMap.delete(ip);
  }
}, 60000);
if (tokenLookupCleanupTimer.unref) tokenLookupCleanupTimer.unref();

function tokenLookupRateLimiter(req, res, next) {
  const ip = getClientIp(req);
  const now = Date.now();
  let record = tokenLookupRateMap.get(ip);
  if (!record || now - record.resetTime > 60000) {
    record = { count: 1, resetTime: now };
    tokenLookupRateMap.set(ip, record);
  } else {
    record.count++;
  }
  if (record.count > 30) {
    return res.status(429).json({ error: 'Terlalu banyak permintaan tautan. Coba lagi sebentar.' });
  }
  next();
}

// GET /api/auth/token/:token — Magic Link instant login without typing BIB or PIN
router.get('/token/:token', tokenLookupRateLimiter, (req, res) => {
  const { token } = req.params;
  if (!token) {
    return res.status(400).json({ error: 'Token akses wajib disertakan' });
  }

  const cleanToken = String(token).trim();
  const rider = db.getRiderByToken.get(cleanToken);
  if (!rider) {
    return res.status(404).json({ error: 'Tautan Magic Link tidak valid atau sudah kedaluwarsa' });
  }

  const event = db.getEventById.get(rider.event_id);
  if (!event) {
    return res.status(404).json({ error: 'Event untuk rider ini tidak ditemukan' });
  }

  const traccarHost = process.env.TRACCAR_HOST || 'http://localhost:8082';

  res.json({
    success: true,
    rider: {
      id: rider.id,
      bib: rider.bib,
      name: rider.name,
      role: rider.role || 'rider',
      phone: rider.phone,
      color: rider.color,
      traccar_device_id: rider.traccar_device_id,
      token: rider.token
    },
    event: { id: event.id, name: event.name, date: event.date, access_pin: event.access_pin || undefined, rider_session_version: Number(event.rider_session_version || 1) },
    traccar: getPublicTraccarConfig(req, rider)
  });
});

// Lightweight In-Memory Rate Limiter for Public Registration (30 req / minute per IP)
const registrationRateMap = new Map();
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of registrationRateMap.entries()) {
    if (now - record.resetTime > 60000) registrationRateMap.delete(ip);
  }
}, 60000);
if (cleanupInterval.unref) cleanupInterval.unref();

function registerRateLimiter(req, res, next) {
  const ip = getClientIp(req);
  const now = Date.now();
  let record = registrationRateMap.get(ip);
  if (!record || now - record.resetTime > 60000) {
    record = { count: 1, resetTime: now };
    registrationRateMap.set(ip, record);
  } else {
    record.count++;
  }

  if (record.count > 30) {
    return res.status(429).json({ error: 'Terlalu banyak permintaan pendaftaran. Silakan coba lagi beberapa saat.' });
  }
  next();
}

// POST /api/auth/rider/register — On-the-spot self-registration (for walk-in riders, sweepers, marshalls)
router.post('/rider/register', registerRateLimiter, (req, res) => {
  const { event_id, bib, name, phone, pin, role, event_pin } = req.body;
  if (!event_id || !name || !String(name).trim()) {
    return res.status(400).json({ error: 'Event dan nama peserta wajib diisi' });
  }

  const event = db.getEventById.get(Number(event_id));
  if (!event) {
    return res.status(404).json({ error: 'Event tidak ditemukan' });
  }

  if (isAccessPinRequired(event)) {
    if (!event_pin || !verifyAccessPin(event, event_pin)) {
      return res.status(403).json({
        error: event_pin
          ? 'PIN Akses Event salah. Periksa kembali PIN dari panitia.'
          : 'Event ini terkunci. Masukkan PIN Akses Event dari panitia.'
      });
    }
  }

  const existing = db.getRidersByEvent.all(Number(event_id));
  const existingBibs = new Set(existing.map(r => String(r.bib).toUpperCase()));

  let cleanBib = bib ? String(bib).trim().toUpperCase() : '';
  if (cleanBib && /^\d+$/.test(cleanBib) && cleanBib.length < 3) {
    cleanBib = cleanBib.padStart(3, '0');
  }
  if (!cleanBib) {
    // Auto-generate BIB if not provided: 001, 002, 003...
    let nextNum = existing.length + 1;
    while (existingBibs.has(String(nextNum).padStart(3, '0'))) {
      nextNum++;
    }
    cleanBib = String(nextNum).padStart(3, '0');
  }

  const cleanRole = role && ['rider', 'sweeper', 'marshall', 'medic', 'media'].includes(String(role).toLowerCase())
    ? String(role).toLowerCase()
    : 'rider';

  const rawPin = pin != null ? String(pin).trim() : '';
  if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
    return res.status(400).json({ error: 'PIN harus 4-6 digit angka' });
  }
  let finalPin = rawPin;
  if (!finalPin) {
    const digits = phone ? String(phone).replace(/\D/g, '') : '';
    finalPin = digits.length >= 4 ? digits.slice(-4) : '1234';
  }

  try {
    const color = determineColorForRole(cleanRole, existing.length);

    const result = db.createRider.run({
      event_id: Number(event_id),
      bib: cleanBib,
      name: name.trim(),
      phone: phone ? String(phone).trim() : null,
      pin: finalPin,
      role: cleanRole,
      color
    });

    const newRider = db.getRiderById.get(result.lastInsertRowid);

    res.status(201).json({
      success: true,
      rider: {
        id: newRider.id,
        bib: newRider.bib,
        name: newRider.name,
        role: newRider.role || 'rider',
        phone: newRider.phone,
        color: newRider.color,
        traccar_device_id: newRider.traccar_device_id,
        token: newRider.token,
        pin: newRider.pin
      },
      event: { id: event.id, name: event.name, date: event.date, access_pin: event.access_pin || undefined, rider_session_version: Number(event.rider_session_version || 1) },
      traccar: getPublicTraccarConfig(req, newRider)
    });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: `Nomor BIB ${cleanBib} sudah terdaftar di event ini` });
    }
    console.error('[Auth] Gagal mendaftarkan rider:', err.message);
    res.status(500).json({ error: 'Gagal mendaftarkan rider. Coba lagi beberapa saat.' });
  }
});

// POST /api/auth/rider/session — verify whether a client-cached rider session is still valid
router.post('/rider/session', (req, res) => {
  const { rider_id, token, event_id, session_version } = req.body || {};
  const riderId = Number(rider_id);
  const eventId = Number(event_id);
  if (!Number.isInteger(riderId) || riderId <= 0 || !Number.isInteger(eventId) || eventId <= 0) {
    return res.status(401).json({ ok: false, reason: 'INVALID_SESSION' });
  }

  const rider = db.getRiderById.get(riderId);
  if (!rider || Number(rider.event_id) !== eventId) {
    return res.status(401).json({ ok: false, reason: 'RIDER_NOT_FOUND' });
  }

  if (rider.token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken || !safeStringCompare(cleanToken, String(rider.token).trim())) {
      return res.status(401).json({ ok: false, reason: 'INVALID_TOKEN' });
    }
  }

  const event = db.getEventById.get(eventId);
  if (!event) {
    return res.status(401).json({ ok: false, reason: 'EVENT_NOT_FOUND' });
  }

  const activeVersion = Number(event.rider_session_version || 1);
  const clientVersion = Number(session_version != null ? session_version : 1);
  if (!Number.isFinite(clientVersion) || clientVersion !== activeVersion) {
    return res.status(401).json({ ok: false, reason: 'SESSION_REVOKED' });
  }

  return res.json({ ok: true, rider_session_version: activeVersion });
});

// POST /api/auth/admin/login — authenticate admin (local fallback + Traccar proxy)
router.post('/admin/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email dan password wajib diisi' });
  }

  const clientIp = getClientIp(req);
  const cleanEmailKey = String(email).trim().toLowerCase();
  const now = Date.now();
  const adminRecord = adminLoginAttempts.get(clientIp);
  const accountRecord = adminAccountAttempts.get(cleanEmailKey);
  if ((adminRecord && (now - adminRecord.firstAttempt <= 15 * 60 * 1000) && adminRecord.failures >= 5) ||
      (accountRecord && (now - accountRecord.firstAttempt <= 15 * 60 * 1000) && accountRecord.failures >= 10)) {
    recordAdminAudit('ADMIN_LOGIN_BLOCKED', cleanEmailKey, clientIp, 'Rate limit exceeded');
    return res.status(429).json({
      error: 'Terlalu banyak percobaan login admin yang gagal. Silakan coba lagi setelah 15 menit.'
    });
  }

  const recordFailedAdminAttempt = (reason) => {
    const cur = adminLoginAttempts.get(clientIp);
    if (!cur || (now - cur.firstAttempt > 15 * 60 * 1000)) {
      adminLoginAttempts.set(clientIp, { failures: 1, firstAttempt: now });
    } else {
      cur.failures++;
    }
    const accCur = adminAccountAttempts.get(cleanEmailKey);
    if (!accCur || (now - accCur.firstAttempt > 15 * 60 * 1000)) {
      adminAccountAttempts.set(cleanEmailKey, { failures: 1, firstAttempt: now });
    } else {
      accCur.failures++;
    }
    recordAdminAudit('ADMIN_LOGIN_FAILED', cleanEmailKey, clientIp, reason || 'Invalid credentials');
  };

  const isProduction = process.env.NODE_ENV === 'production';
  const adminUser = process.env.ADMIN_USER || process.env.TRACCAR_USER || 'admin';
  const configuredAdminPass = process.env.ADMIN_PASSWORD || process.env.ADMIN_PASS || '';
  const adminPass = isProduction
    ? configuredAdminPass
    : (configuredAdminPass || process.env.TRACCAR_PASS || 'admin');

  // Tolak password default/placeholder dari .env.example atau yang mudah ditebak di production.
  const weakProductionPasswords = new Set([
    'admin',
    'changeme',
    'password',
    'ganti_dengan_password_admin_yang_sangat_kuat'
  ]);
  if (isProduction && (weakProductionPasswords.has(password) || weakProductionPasswords.has(adminPass))) {
    recordFailedAdminAttempt('Default password rejected in production');
    console.error('[SECURITY ALERT] Login admin ditolak: ADMIN_PASSWORD default/placeholder dilarang pada mode production!');
    return res.status(403).json({
      error: 'Akses ditolak: Password default/placeholder dinonaktifkan di VPS/Production. Silakan perbarui ADMIN_PASSWORD di .env.'
    });
  }

  // Verifikasi kredensial admin CycloPon secara timing-safe
  const isUserMatch = isProduction
    ? safeStringCompare(email, adminUser)
    : (safeStringCompare(email, adminUser) || email === 'admin' || email === 'admin@example.com' || email === 'admin@cyclopon.local');

  if (isUserMatch) {
    if (isProduction && (!adminPass || weakProductionPasswords.has(adminPass))) {
      recordFailedAdminAttempt('ADMIN_PASSWORD missing or default in production');
      console.error('[SECURITY ALERT] Login admin ditolak: ADMIN_PASSWORD default/placeholder dilarang pada mode production!');
      return res.status(403).json({
        error: 'Akses ditolak: Password default/placeholder dinonaktifkan di VPS/Production. Silakan perbarui ADMIN_PASSWORD di .env.'
      });
    }
    if (safeStringCompare(password, adminPass)) {
      adminLoginAttempts.delete(clientIp);
      adminAccountAttempts.delete(cleanEmailKey);
      const session = generateAdminSession();
      const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
      res.cookie('cyclopon_admin', session.token, {
        httpOnly: true,
        secure: isHttps,
        sameSite: 'strict',
        maxAge: 24 * 60 * 60 * 1000,
        path: '/'
      });
      recordAdminAudit('ADMIN_LOGIN_SUCCESS', adminUser, clientIp, 'Local admin login');
      return res.json({
        success: true,
        user: { id: 1, name: 'Admin CycloPon', email: adminUser, administrator: true }
      });
    } else {
      recordFailedAdminAttempt('Wrong admin password');
      return res.status(401).json({ error: 'Login gagal: Kredensial tidak valid.' });
    }
  }

  try {
    const traccarHost = process.env.TRACCAR_HOST || 'http://localhost:8082';
    const response = await fetch(`${traccarHost}/api/session`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:    `email=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}`
    });

    if (!response.ok) {
      recordFailedAdminAttempt('Traccar credentials rejected');
      return res.status(401).json({ error: 'Login gagal. Kredensial tidak valid.' });
    }

    const data = await response.json();
    if (!data || data.administrator !== true) {
      recordFailedAdminAttempt('Traccar non-administrator rejected');
      return res.status(403).json({ error: 'Akses ditolak: Akun Traccar bukan administrator.' });
    }

    // Forward the Set-Cookie header so browser stores the Traccar session
    const cookies = response.headers.raw()['set-cookie'];
    if (cookies) res.setHeader('Set-Cookie', cookies);

    adminLoginAttempts.delete(clientIp);
    adminAccountAttempts.delete(cleanEmailKey);
    const session = generateAdminSession();
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.cookie('cyclopon_admin', session.token, {
      httpOnly: true,
      secure: isHttps,
      sameSite: 'strict',
      maxAge: 24 * 60 * 60 * 1000,
      path: '/'
    });
    recordAdminAudit('ADMIN_LOGIN_SUCCESS', data.email || cleanEmailKey, clientIp, 'Traccar admin login');

    res.json({ success: true, user: data });
  } catch (err) {
    recordFailedAdminAttempt('Traccar auth service unreachable');
    res.status(503).json({ error: 'Layanan server autentikasi tidak dapat dijangkau saat ini.' });
  }
});

// GET /api/auth/admin/session — check session validity
router.get('/admin/session', (req, res) => {
  const cookieToken = req.cookies?.cyclopon_admin;
  const headerToken = req.headers['authorization']?.replace(/^Bearer\s+/i, '') || req.headers['x-admin-token'];
  const isValid = (cookieToken && verifyAdminSession(cookieToken)) ||
                  (headerToken && verifyAdminSession(headerToken));
  res.json({ ok: !!isValid });
});

// POST /api/auth/admin/logout — revoke admin token and clear cookies
router.post('/admin/logout', (req, res) => {
  const cookieToken = req.cookies?.cyclopon_admin;
  const headerToken = req.headers['authorization']?.replace(/^Bearer\s+/i, '') || req.headers['x-admin-token'];
  if (cookieToken) revokeAdminSession(cookieToken);
  if (headerToken) revokeAdminSession(headerToken);
  recordAdminAudit('ADMIN_LOGOUT', null, getClientIp(req), 'Admin session revoked');

  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie('cyclopon_admin', {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'strict',
    path: '/'
  });
  res.clearCookie('JSESSIONID', { path: '/' });
  res.json({ success: true });
});

module.exports = router;
