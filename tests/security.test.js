const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const app = require('../server');
const db = require('../db/database');
const { verifyAdminSession } = require('../lib/admin-auth');

test('Production Security Hardening & Headers', async (t) => {
  let server;
  let baseUrl;
  let testEventId;

  await t.test('setup server on dynamic port', async () => {
    const res = db.createEvent.run({ name: `Security Test Event ${Date.now()}`, date: '2026-11-12' });
    testEventId = Number(res.lastInsertRowid);
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  await t.test('rejects .env.example SESSION_SECRET as a signing key in production', () => {
    const origEnv = process.env.NODE_ENV;
    const origSecret = process.env.SESSION_SECRET;
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = 'change_this_to_random_32char_string';
    try {
      const payload = `${Date.now() + 3600000}:deadbeefcafe`;
      const forgedHmac = crypto.createHmac('sha256', 'change_this_to_random_32char_string')
        .update(payload).digest('hex');
      assert.equal(verifyAdminSession(`${payload}.${forgedHmac}`), false);
    } finally {
      if (origEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = origEnv;
      if (origSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = origSecret;
    }
  });

  await t.test('disables X-Powered-By header', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null, 'X-Powered-By should not be exposed');
  });

  await t.test('injects standard security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);

    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(res.headers.get('permissions-policy')?.includes('geolocation=(self)'));
    const csp = res.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("object-src 'none'"));
    assert.equal(csp.includes('https://unpkg.com'), false);
  });

  await t.test('rate limits excessive registration attempts', async () => {
    // Attempt rapid requests to registration endpoint with dummy payload
    let hitRateLimit = false;
    for (let i = 0; i < 35; i++) {
      const res = await fetch(`${baseUrl}/api/auth/rider/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_id: testEventId, bib: `TEST-${i}`, name: 'Spam Bot' })
      });
      if (res.status === 429) {
        hitRateLimit = true;
        const data = await res.json();
        assert.ok(data.error?.includes('Terlalu banyak permintaan') || data.error?.includes('Rate limit'));
        break;
      }
    }
    assert.ok(hitRateLimit, 'Should trigger rate limit (429) after excessive rapid attempts');
  });

  await t.test('blocks brute-force attempts on rider login (PIN guessing)', async () => {
    let hitBruteForceBlock = false;
    // Attempt rapid failed logins with wrong PIN
    for (let i = 0; i < 12; i++) {
      const res = await fetch(`${baseUrl}/api/auth/rider`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bib: '001', pin: `wrong_${i}`, event_id: 21 })
      });
      if (res.status === 429) {
        hitBruteForceBlock = true;
        const data = await res.json();
        assert.ok(data.error?.includes('percobaan login') || data.error?.includes('dibekukan'));
        break;
      }
    }
    assert.ok(hitBruteForceBlock, 'Should block rider login (429) after excessive failed attempts');
  });

  await t.test('rate limits rapid SOS emergency alerts flooding', async () => {
    let hitSosRateLimit = false;
    const sosRider = db.createRider.run({
      event_id: testEventId,
      bib: 'SOS-01',
      name: 'SOS Flood Rider',
      pin: '1234'
    });
    const sosRiderId = Number(sosRider.lastInsertRowid);
    const sosToken = db.getRiderById.get(sosRiderId).token;
    for (let i = 0; i < 8; i++) {
      const res = await fetch(`${baseUrl}/api/events/${testEventId}/alerts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rider_id: sosRiderId,
          token: sosToken,
          session_version: db.getEventById.get(testEventId)?.rider_session_version ?? 1,
          type: 'SOS',
          message: 'Test Flood'
        })
      });
      if (res.status === 429) {
        hitSosRateLimit = true;
        const data = await res.json();
        assert.ok(data.error?.includes('panggilan darurat') || data.error?.includes('Rate limit'));
        break;
      }
    }
    assert.ok(hitSosRateLimit, 'Should rate limit rapid SOS requests (429)');
  });

  await t.test('enforces admin authentication guard on admin routes', async () => {
    // 1. Unauthenticated request with enforced security check returns 401
    const unauthRes = await fetch(`${baseUrl}/api/admin/riders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ event_id: testEventId, bib: 'HACK-01', name: 'Unauthorized Rider' })
    });
    assert.equal(unauthRes.status, 401, 'Should block unauthorized access to admin endpoints');
    const unauthData = await unauthRes.json();
    assert.ok(unauthData.error?.includes('Autentikasi admin diperlukan') || unauthData.error?.includes('Akses ditolak'));

    // 2. Authenticated request using x-admin-key passes
    const adminKey = process.env.SESSION_SECRET || 'cyclopon_secret_dev_2026_x8f9a2';
    const authRes = await fetch(`${baseUrl}/api/admin/riders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-enforce-auth': '1',
        'x-admin-key': adminKey
      },
      body: JSON.stringify({ event_id: testEventId, bib: `AUTH-${Date.now()}`, name: 'Authorized Admin Rider' })
    });
    assert.equal(authRes.status, 201, 'Should allow authorized access with valid admin key');
  });

  await t.test('extracts Cloudflare client IP safely and serves sw.js/HTML with no-cache', async () => {
    const { getClientIp } = require('../lib/event-access');
    assert.equal(
      getClientIp({ headers: { 'cf-connecting-ip': '180.244.10.25', 'cf-ray': 'abc123-SIN' }, ip: '172.71.0.1' }),
      '180.244.10.25'
    );
    assert.equal(
      getClientIp({ headers: { 'cf-connecting-ip': 'not-an-ip', 'cf-ray': 'abc123-SIN' }, ip: '172.71.0.1' }),
      '172.71.0.1'
    );
    // Reject spoofed Cloudflare headers when peer IP is not a Cloudflare range
    assert.equal(
      getClientIp({ headers: { 'cf-connecting-ip': '1.2.3.4', 'cf-ray': 'fake-ray', 'x-real-ip': '203.0.113.99' }, ip: '203.0.113.99' }),
      '203.0.113.99'
    );

    const swRes = await fetch(`${baseUrl}/sw.js`);
    assert.equal(swRes.status, 200);
    assert.equal(swRes.headers.get('cache-control'), 'no-cache');

    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.headers.get('cache-control'), 'no-cache');
  });

  await t.test('blocks cross-origin cookie admin mutations (CSRF), separates SESSION_SECRET from ADMIN_KEY in prod, and persists token revocation', async () => {
    const fs = require('fs');
    const path = require('path');
    const crypto = require('crypto');
    const { generateAdminSession, revokeAdminSession, verifyAdminSession, isAdminRequest } = require('../lib/admin-auth');

    // 1. CSRF Origin rejection for cookie-authenticated POST
    const session = generateAdminSession();
    const csrfRes = await fetch(`${baseUrl}/api/admin/riders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `cyclopon_admin=${session.token}`,
        'Origin': 'https://evil.example',
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ event_id: testEventId, bib: 'CSRF-1', name: 'CSRF Test' })
    });
    assert.equal(csrfRes.status, 403);

    // 2. Persistent revocation stored in SQLite
    revokeAdminSession(session.token);
    assert.equal(verifyAdminSession(session.token), false);
    const tokenHash = crypto.createHash('sha256').update(session.token).digest('hex');
    const revokedRow = db.isAdminTokenHashRevoked.get(tokenHash, Date.now());
    assert.ok(revokedRow, 'Revoked token hash should be persisted in SQLite');

    // 3. In production, SESSION_SECRET must not act as static x-admin-key when ADMIN_KEY is unset
    const origEnv = process.env.NODE_ENV;
    const origSec = process.env.SESSION_SECRET;
    const origAdminKey = process.env.ADMIN_KEY;
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = 'prod_session_secret_0123456789abcdef0123456789';
    delete process.env.ADMIN_KEY;
    try {
      assert.equal(isAdminRequest({ headers: { 'x-admin-key': process.env.SESSION_SECRET }, cookies: {} }), false);
    } finally {
      if (origEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = origEnv;
      if (origSec === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = origSec;
      if (origAdminKey === undefined) delete process.env.ADMIN_KEY;
      else process.env.ADMIN_KEY = origAdminKey;
    }

    // 4. Reject SVG sponsor upload containing <script>
    const fd = new FormData();
    fd.append('name', 'Evil Sponsor');
    fd.append('logo', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'evil.svg');
    const svgRes = await fetch(`${baseUrl}/api/events/admin/${testEventId}/sponsors`, {
      method: 'POST',
      headers: {
        'x-enforce-auth': '1',
        'x-admin-key': process.env.SESSION_SECRET || 'cyclopon_secret_dev_2026_x8f9a2'
      },
      body: fd
    });
    assert.equal(svgRes.status, 400);

    // 5. Verify dashboard escapes p.path to prevent Stored XSS
    const dashSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'admin-dashboard.js'), 'utf8');
    assert.ok(dashSrc.includes('escapeHtml(p.path)'), 'admin-dashboard.js must escape p.path in topPages');

    // 6. Legacy /admin UI routes return 404 while /winata serves the SPA
    const legacyAdminRes = await fetch(`${baseUrl}/admin`);
    assert.equal(legacyAdminRes.status, 404);
    const legacyDashRes = await fetch(`${baseUrl}/admin/dashboard`);
    assert.equal(legacyDashRes.status, 404);
    const winataRes = await fetch(`${baseUrl}/winata`);
    assert.equal(winataRes.status, 200);
  });

  await t.test('serves app JS/CSS/SW/GPX with no-cache and auto-reloads on SW controller change', async () => {
    const fs = require('node:fs');
    const path = require('node:path');

    const gpxDir = path.join(__dirname, '..', 'public', 'gpx');
    fs.mkdirSync(gpxDir, { recursive: true });
    const tempGpxPath = path.join(gpxDir, `${testEventId}.gpx`);
    fs.writeFileSync(tempGpxPath, '<?xml version="1.0"?><gpx version="1.1"><trk><trkseg></trkseg></trk></gpx>');

    try {
      const [appJsRes, cssRes, swRes, gpxRes, iconRes] = await Promise.all([
        fetch(`${baseUrl}/js/app.js`),
        fetch(`${baseUrl}/css/global.css`),
        fetch(`${baseUrl}/sw.js`),
        fetch(`${baseUrl}/gpx/${testEventId}.gpx`),
        fetch(`${baseUrl}/icons/cyclopon-mark.svg`)
      ]);

      assert.equal(appJsRes.status, 200);
      assert.equal(appJsRes.headers.get('cache-control'), 'no-cache');
      assert.equal(cssRes.status, 200);
      assert.equal(cssRes.headers.get('cache-control'), 'no-cache');
      assert.equal(swRes.status, 200);
      assert.equal(swRes.headers.get('cache-control'), 'no-cache');
      assert.equal(gpxRes.status, 200);
      assert.equal(gpxRes.headers.get('cache-control'), 'no-cache');
      assert.equal(iconRes.status, 200);
      assert.equal(iconRes.headers.get('cache-control'), 'public, max-age=3600, must-revalidate');
    } finally {
      try { fs.unlinkSync(tempGpxPath); } catch {}
    }

    const indexSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert.match(indexSrc, /hadSwController\s*=\s*!!navigator\.serviceWorker\.controller/);
    assert.match(indexSrc, /addEventListener\('controllerchange'/);

    const swSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
    assert.match(swSrc, /const SHELL_ASSETS = \[/);
    assert.equal(swSrc.includes('admin-event.js'), false);
    assert.match(swSrc, /gpx/);
  });

  await t.test('teardown', async () => {
    if (testEventId) {
      db.db.prepare('DELETE FROM events WHERE id = ?').run(testEventId);
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
