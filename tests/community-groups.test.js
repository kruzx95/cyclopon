const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const db = require('../db/database');
const app = require('../server');
const { generateAdminSession } = require('../lib/admin-auth');

const ROOT = path.join(__dirname, '..');

test('Community / Group Registration, Status Tracking, Event Import & Dual-QR Flow', async (t) => {
  let server;
  let baseUrl;
  let testEventId = null;
  let createdGroupId = null;
  let adminToken = '';

  await t.test('setup server, admin token, and test event', async () => {
    const ev = db.createEvent.run({
      name: 'Group Intake Test Event',
      date: '2026-12-01'
    });
    testEventId = Number(ev.lastInsertRowid);
    adminToken = generateAdminSession({ email: 'test-admin@cyclopon.local' }).token;

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  await t.test('POST /api/community-groups validates required fields and WhatsApp digits', async () => {
    const badRes = await fetch(`${baseUrl}/api/community-groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        community_name: 'Komunitas Uji',
        pic_name: 'Andi',
        pic_whatsapp: '123',
        members: [{ full_name: 'Budi', whatsapp: '081234567890' }]
      })
    });
    assert.equal(badRes.status, 400);

    const noMembersRes = await fetch(`${baseUrl}/api/community-groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        community_name: 'Komunitas Uji',
        pic_name: 'Andi',
        pic_whatsapp: '081234567890',
        members: []
      })
    });
    assert.equal(noMembersRes.status, 400);
  });

  await t.test('POST /api/community-groups creates group with status BELUM_MASUK_EVENT and hides phone publicly', async () => {
    const res = await fetch(`${baseUrl}/api/community-groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        community_name: 'Bandung Gravel Test',
        city: 'Bandung',
        pic_name: 'Raka PIC',
        pic_whatsapp: '081299990001',
        target_event_id: testEventId,
        notes: 'Rombongan pagi',
        members: [
          { full_name: 'Peserta Satu', whatsapp: '081211112222', role: 'rider' },
          { full_name: 'Peserta Dua', whatsapp: '081333334444', role: 'sweeper' }
        ]
      })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.match(data.group.group_code, /^GRP-\d{4,}$/);
    assert.equal(data.group.status, 'BELUM_MASUK_EVENT');
    assert.equal(data.group.member_count, 2);
    assert.equal(data.group.pic_whatsapp, undefined);
    createdGroupId = data.group.id;

    const pubRes = await fetch(`${baseUrl}/api/community-groups`);
    assert.equal(pubRes.status, 200);
    const pubData = await pubRes.json();
    const found = pubData.groups.find(g => g.id === createdGroupId);
    assert.ok(found);
    assert.equal(found.status, 'BELUM_MASUK_EVENT');
    assert.equal(found.pic_whatsapp, undefined);
    assert.equal(found.members_preview.length, 2);
    assert.equal(found.members_preview[0].whatsapp, undefined);
  });

  await t.test('admin routes reject unauthenticated access when auth is enforced', async () => {
    const res = await fetch(`${baseUrl}/api/admin/community-groups`, {
      headers: { 'x-enforce-auth': '1' }
    });
    assert.equal(res.status, 401);
  });

  let firstMemberToken = '';

  await t.test('POST /api/admin/community-groups/:id/import-to-event imports members, sets status SUDAH_MASUK_EVENT, and exposes Traccar + Magic Link', async () => {
    const res = await fetch(`${baseUrl}/api/admin/community-groups/${createdGroupId}/import-to-event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ event_id: testEventId, starting_bib: 101 })
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.imported_count, 2);
    assert.equal(data.skipped_count, 0);
    assert.equal(data.group.status, 'SUDAH_MASUK_EVENT');
    assert.equal(data.group.imported_event_id, testEventId);
    assert.equal(data.group.members.length, 2);

    const m1 = data.group.members[0];
    const m2 = data.group.members[1];
    assert.equal(m1.imported_bib, '101');
    assert.equal(m1.rider_pin, '2222');
    assert.ok(m1.rider_token);
    assert.ok(m1.traccar.osmandUrl.includes(`event_id=${testEventId}`));
    assert.equal(m1.traccar.deviceIdentifier, `${testEventId}-101`);
    assert.equal(m2.imported_bib, '102');
    assert.equal(m2.rider_pin, '4444');
    firstMemberToken = m1.rider_token;

    // Public status now reflects SUDAH_MASUK_EVENT
    const pubRes = await fetch(`${baseUrl}/api/community-groups`);
    const pubData = await pubRes.json();
    const pubGroup = pubData.groups.find(g => g.id === createdGroupId);
    assert.equal(pubGroup.status, 'SUDAH_MASUK_EVENT');
    assert.equal(pubGroup.imported_event_name, 'Group Intake Test Event');
    assert.equal(pubGroup.members_preview[0].imported_bib, '101');

    // Idempotent re-import does not duplicate riders
    const repeatRes = await fetch(`${baseUrl}/api/admin/community-groups/${createdGroupId}/import-to-event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ event_id: testEventId })
    });
    assert.equal(repeatRes.status, 200);
    const repeatData = await repeatRes.json();
    assert.equal(repeatData.imported_count, 0);
    assert.equal(repeatData.skipped_count, 2);
  });

  await t.test('imported member magic link logs in immediately with Traccar config', async () => {
    const res = await fetch(`${baseUrl}/api/auth/token/${firstMemberToken}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.rider.bib, '101');
    assert.equal(data.event.id, testEventId);
    assert.equal(data.traccar.deviceIdentifier, `${testEventId}-101`);
  });

  await t.test('UI & antislop checks pass for register.js, admin-groups.js, sidebar, and router', () => {
    const registerJs = fs.readFileSync(path.join(ROOT, 'public/js/pages/register.js'), 'utf8');
    const adminGroupsJs = fs.readFileSync(path.join(ROOT, 'public/js/pages/admin-groups.js'), 'utf8');
    const adminDashJs = fs.readFileSync(path.join(ROOT, 'public/js/pages/admin-dashboard.js'), 'utf8');
    const appJs = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');

    assert.match(registerJs, /id="btnModeGroup"/);
    assert.match(registerJs, /id="groupRegForm"/);
    assert.match(registerJs, /id="groupStatusSection"/);
    assert.match(registerJs, /Status Pendaftaran Grup/);

    assert.equal(/—/.test(adminGroupsJs), false, 'admin-groups.js must not contain em dashes (R-02)');
    assert.match(adminGroupsJs, /1\. QR Login Aplikasi/);
    assert.match(adminGroupsJs, /2\. QR Setting Traccar/);
    assert.match(adminGroupsJs, /Masukkan ke Event/);

    assert.match(adminDashJs, /href="\/winata\/groups"/);
    assert.match(appJs, /Router\.register\('\/winata\/groups'[\s\S]*?\/js\/libs\/qrcode\.min\.js/);
  });

  await t.test('teardown: delete test group and test event', async () => {
    if (createdGroupId) {
      await fetch(`${baseUrl}/api/admin/community-groups/${createdGroupId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${adminToken}`,
          'x-enforce-auth': '1'
        }
      });
    }
    if (testEventId) {
      db.deleteEvent.run(testEventId);
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
