const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const db = require('../db/database');
const app = require('../server');
const { generateAdminSession } = require('../lib/admin-auth');

const ROOT = path.join(__dirname, '..');


function holdWriteLock(dbPath, holdMs) {
  return new Promise((resolve, reject) => {
    const script = `
      const Database = require('better-sqlite3');
      const db = new Database(process.argv[1]);
      db.exec('BEGIN IMMEDIATE');
      console.log('LOCKED');
      setTimeout(() => { db.exec('COMMIT'); db.close(); }, ${holdMs});
    `;
    const child = spawn(process.execPath, ['-e', script, dbPath], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const exited = new Promise(resolveExit => child.once('exit', resolveExit));
    let out = '';
    let err = '';
    child.stdout.on('data', chunk => {
      out += chunk.toString();
      if (out.includes('LOCKED')) resolve({ child, exited });
    });
    child.stderr.on('data', chunk => { err += chunk.toString(); });
    child.on('error', reject);
    child.on('exit', code => {
      if (!out.includes('LOCKED')) reject(new Error(`lock helper exited ${code}: ${err}`));
    });
  });
}

function addDaysWib(days) {
  return new Date(Date.now() + 7 * 3600000 + days * 86400000).toISOString().slice(0, 10);
}

// Membaca isi arsip .xlsx (zip tanpa data descriptor) untuk verifikasi ekspor.
function readZipEntries(buffer) {
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString('utf8', offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    const raw = buffer.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? raw : zlib.inflateRawSync(raw);
    entries.set(name, data.toString('utf8'));
    offset = dataStart + compSize;
  }
  return entries;
}

function buildValidFormData(overrides = {}, includeProof = true) {
  const fd = new FormData();
  const base = {
    full_name: 'Raka Pratama',
    birth_date: '1994-05-12',
    gender: 'Laki-laki',
    whatsapp: '081234567890',
    email: 'raka@example.com',
    city: 'Tasikmalaya',
    instagram: '@rakacycling',
    community: 'SUDDENLY.CC',
    occupation: 'Karyawan Swasta',
    jersey_size: 'L',
    emergency_name: 'Dewi Pratama',
    emergency_relation: 'Istri',
    emergency_whatsapp: '081987654321',
    bike_type: 'Road Bike',
    strava_profile_url: 'https://www.strava.com/athletes/123456',
    strava_activity_url: 'https://www.strava.com/activities/987654321',
    longest_distance_km: '142.5',
    has_ultra_experience: 'Pernah',
    past_events: 'Ciamis Loop 120K',
    bike_roadworthy: 'Ya',
    has_helmet_gear: 'Ya',
    medical_conditions: 'Tidak ada',
    terms_agreed: 'Saya menyatakan setuju.',
    media_consent: 'Bersedia',
    partner_data_consent: 'Saya tidak bersedia',
    payer_account_name: 'Raka Pratama',
    payment_amount: '250000',
    payment_date: '2026-11-30',
    ...overrides
  };

  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined && v !== null) {
      fd.append(k, String(v));
    }
  }

  if (includeProof) {
    const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    fd.append('payment_proof', new Blob([pngBytes], { type: 'image/png' }), 'bukti-transfer.png');
  }

  return fd;
}

test('ALA-ALA ULTRA 2027 Registration & Race Control Flow', async (t) => {
  let server;
  let baseUrl;
  let adminToken;
  let origConfig;
  let testEventId;
  let initialActiveCount = 0;
  const createdRegIds = [];
  // Relative dates keep the active Early Bid period valid no matter when tests run.
  const activeOpenDate = addDaysWib(-1);
  const activeCloseDate = addDaysWib(30);
  const activeEarlyBidEndDate = addDaysWib(20);

  await t.test('setup server, snapshot config, and create test event', async () => {
    origConfig = db.getAlaUltraConfig.get();
    initialActiveCount = Number(db.countActiveAlaUltraRegistrations.get()?.c || 0);
    const ev = db.createEvent.run({ name: 'ALA-ALA ULTRA Test Event', date: '2027-01-17' });
    testEventId = Number(ev.lastInsertRowid);
    adminToken = generateAdminSession().token;

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  await t.test('admin routes reject unauthenticated access when auth enforced', async () => {
    const res = await fetch(`${baseUrl}/api/admin/ala-ultra/registrations`, {
      headers: { 'x-enforce-auth': '1' }
    });
    assert.equal(res.status, 401);
  });

  await t.test('Race Control can configure payment, quota, and WA group link without leaking WA group link publicly', async () => {
    const putRes = await fetch(`${baseUrl}/api/admin/ala-ultra/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({
        linked_event_id: testEventId,
        is_open: true,
        open_date: activeOpenDate,
        open_time: '17:00',
        close_date: activeCloseDate,
        max_quota: initialActiveCount + 2,
        min_strava_km: 100,
        fee_amount: '250000',
        bank_name: 'BCA',
        account_holder: 'SUDDENLY CC',
        account_number: '1234567890',
        admin_whatsapp: '08111111111',
        wa_group_link: 'https://chat.whatsapp.com/SecretInviteToken123',
        refund_policy: 'Kesempatan perbaiki link Strava 2x24 jam.',
        event_date_label: 'Minggu, 24 Januari 2027',
        event_distance: '150 KM',
        event_elevation: '2.500 Meter',
        event_location: 'Garut',
        early_bid_price: '275000',
        early_bid_end_date: activeEarlyBidEndDate,
        early_bid_quota: initialActiveCount + 20,
        early_bid_period_label: 'Periode sampai 20 Desember 2026.',
        early_bid_benefit: 'Bonus jersey resmi event untuk pendaftar Early Bid (pilihan ukuran M, L, XL).',
        early_bid_jersey_enabled: true,
        early_bid_jersey_sizes: 'M, L, XL',
        regular_bid_price: '375000',
        regular_bid_period_label: 'Periode 21 Desember 2026 - 7 Januari 2027.',
        regular_bid_benefit: 'Benefit spesial Regular Bid.'
      })
    });
    assert.equal(putRes.status, 200);
    const putData = await putRes.json();
    assert.equal(putData.success, true);
    assert.equal(putData.config.bank_name, 'BCA');
    assert.equal(putData.config.event_date_label, 'Minggu, 24 Januari 2027');
    assert.equal(putData.config.event_distance, '150 KM');
    assert.equal(putData.config.event_elevation, '2.500 Meter');
    assert.equal(putData.config.event_location, 'Garut');
    assert.equal(putData.config.early_bid_price, '275000');
    assert.deepEqual(putData.config.early_bid_jersey_options, ['M', 'L', 'XL']);

    const pubRes = await fetch(`${baseUrl}/api/ala-ultra/info`);
    assert.equal(pubRes.status, 200);
    const pubData = await pubRes.json();
    assert.equal(pubData.bank_name, 'BCA');
    assert.equal(pubData.fee_amount, '250000');
    assert.equal(pubData.min_strava_km, 100);
    assert.equal(pubData.event_date_label, 'Minggu, 24 Januari 2027');
    assert.equal(pubData.event_distance, '150 KM');
    assert.equal(pubData.event_elevation, '2.500 Meter');
    assert.equal(pubData.event_location, 'Garut');
    assert.equal(pubData.early_bid_price, '275000');
    assert.equal(pubData.early_bid_end_date, activeEarlyBidEndDate);
    assert.equal(pubData.early_bid_period_label, 'Periode sampai 20 Desember 2026.');
    assert.equal(pubData.early_bid_jersey_enabled, true);
    assert.deepEqual(pubData.early_bid_jersey_options, ['M', 'L', 'XL']);
    assert.equal(pubData.regular_bid_price, '375000');
    assert.equal(pubData.can_register, true);
    assert.equal(pubData.wa_group_link, undefined, 'WA group invite link must stay hidden from GET /info before registration');
  });

  await t.test('rejects submission when safety check or terms agreement is negative, or Strava URL is malformed', async () => {
    const badSafety = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ bike_roadworthy: 'Tidak' })
    });
    assert.equal(badSafety.status, 400);

    const badTerms = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ terms_agreed: 'Saya tidak setuju.' })
    });
    assert.equal(badTerms.status, 400);

    const badUrl = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ strava_activity_url: 'Check out my activity on Strava: https://strava.app.link/abc' })
    });
    assert.equal(badUrl.status, 400);
    const urlData = await badUrl.json();
    assert.match(urlData.error, /tanpa teks tambahan/i);

    const nonStravaDomain = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ strava_profile_url: 'https://google.com/search?q=strava' })
    });
    assert.equal(nonStravaDomain.status, 400);
    assert.match((await nonStravaDomain.json()).error, /domain resmi Strava/i);

    const spoofedAtUrl = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ strava_activity_url: 'https://www.strava.com@evil.example/activities/123' })
    });
    assert.equal(spoofedAtUrl.status, 400);

    const spoofedSubdomain = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ strava_profile_url: 'https://strava.com.evil.example/athletes/123' })
    });
    assert.equal(spoofedSubdomain.status, 400);

    const plainHttpUrl = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ strava_activity_url: 'http://www.strava.com/activities/987654321' })
    });
    assert.equal(plainHttpUrl.status, 400);

    const wrongPathKind = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ strava_activity_url: 'https://www.strava.com/athletes/123456' })
    });
    assert.equal(wrongPathKind.status, 400);

    const missingProof = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({}, false)
    });
    assert.equal(missingProof.status, 400);

    const truncatedMultipart = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=----CycloPonTruncatedBoundary' },
      body: '------CycloPonTruncatedBoundary\r\nContent-Disposition: form-data; name="payment_proof"; filename="bukti.png"\r\nContent-Type: image/png\r\n\r\nabc'
    });
    assert.equal(truncatedMultipart.status, 400);
    const truncatedData = await truncatedMultipart.json();
    assert.match(truncatedData.error, /terputus sebelum selesai/i);

    const missingPartnerConsent = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ partner_data_consent: '' })
    });
    assert.equal(missingPartnerConsent.status, 400);

    const missingOccupation = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ occupation: '' })
    });
    assert.equal(missingOccupation.status, 400);

    const numericName = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ full_name: '3274050810950003' })
    });
    assert.equal(numericName.status, 400);
    assert.match((await numericName.json()).error, /tidak boleh berisi angka/i);

    const mixedNumericName = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ full_name: 'Reza 123' })
    });
    assert.equal(mixedNumericName.status, 400);
    assert.match((await mixedNumericName.json()).error, /tidak boleh berisi angka/i);

    const symbolOnlyName = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ full_name: '...' })
    });
    assert.equal(symbolOnlyName.status, 400);
    assert.match((await symbolOnlyName.json()).error, /harus berisi huruf/i);

    const numericEmergencyName = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ emergency_name: '08123456789' })
    });
    assert.equal(numericEmergencyName.status, 400);
    assert.match((await numericEmergencyName.json()).error, /tidak boleh berisi angka/i);

    const numericPayerName = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ payer_account_name: '123456789' })
    });
    assert.equal(numericPayerName.status, 400);
    assert.match((await numericPayerName.json()).error, /tidak boleh berisi angka/i);

    const infoPayload = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    if (infoPayload.early_bid_active) {
      const missingJersey = await fetch(`${baseUrl}/api/ala-ultra/register`, {
        method: 'POST',
        body: buildValidFormData({ jersey_size: '' })
      });
      assert.equal(missingJersey.status, 400);

      const invalidJersey = await fetch(`${baseUrl}/api/ala-ultra/register`, {
        method: 'POST',
        body: buildValidFormData({ jersey_size: 'S' })
      });
      assert.equal(invalidJersey.status, 400);
    }
  });

  await t.test('accepts valid registration with upload, serves proof to admin, supports verification, syncs rider, and exports Excel', async () => {
    const lock = await holdWriteLock(db.db.name, 200);
    const regRes = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({
        full_name: '=CMD() Budi',
        occupation: 'Wiraswasta',
        jersey_size: 'XL',
        media_consent: 'Tidak bersedia',
        partner_data_consent: 'Saya bersedia',
        strava_profile_url: 'https://www.strava.com/athletes/budirider',
        strava_activity_url: 'https://strava.app.link/Ride2026Abc'
      })
    });
    await lock.exited;
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.equal(regData.success, true);
    assert.equal(regData.wa_group_link, undefined, 'WA group invite link must stay hidden after registration until admin approves');
    assert.match(regData.registration.reg_code, /^AAU-\d{3,}$/);
    const regId = regData.registration.id;
    createdRegIds.push(regId);

    // Proof endpoint requires admin auth
    const unauthProof = await fetch(`${baseUrl}/api/admin/ala-ultra/registrations/${regId}/proof`, {
      headers: { 'x-enforce-auth': '1' }
    });
    assert.equal(unauthProof.status, 401);

    const authProof = await fetch(`${baseUrl}/api/admin/ala-ultra/registrations/${regId}/proof`, {
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(authProof.status, 200);
    assert.match(authProof.headers.get('content-type') || '', /image\/png/);

    // Cannot sync rider before approval
    const syncEarly = await fetch(`${baseUrl}/api/admin/ala-ultra/registrations/${regId}/sync-rider`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(syncEarly.status, 400);

    // Admin updates verification & approves
    const patchRes = await fetch(`${baseUrl}/api/admin/ala-ultra/registrations/${regId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({
        verify_data: 'Valid',
        verify_strava: 'Valid',
        verify_payment: 'Valid',
        registration_status: 'Disetujui',
        wa_invite_status: 'Terkirim',
        wa_group_status: 'Sudah Bergabung',
        admin_notes: 'Lolos verifikasi awal'
      })
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.registration.registration_status, 'Disetujui');
    assert.equal(patched.registration.wa_group_status, 'Sudah Bergabung');

    // Sync approved participant into linked CycloPon event riders
    const syncOk = await fetch(`${baseUrl}/api/admin/ala-ultra/registrations/${regId}/sync-rider`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(syncOk.status, 201);
    const syncData = await syncOk.json();
    assert.equal(syncData.rider.bib, '001');
    assert.equal(syncData.rider.pin, '7890');

    // Export Excel: berkas .xlsx valid berisi sheet Ringkasan + Data Peserta
    const xlsxRes = await fetch(`${baseUrl}/api/admin/ala-ultra/export.xlsx`, {
      headers: { 'Authorization': `Bearer ${adminToken}`, 'x-enforce-auth': '1' }
    });
    assert.equal(xlsxRes.status, 200);
    assert.match(xlsxRes.headers.get('content-type') || '', /spreadsheetml\.sheet/);
    assert.match(xlsxRes.headers.get('content-disposition') || '', /ala-ala-ultra-2027-registrations-\d{4}-\d{2}-\d{2}\.xlsx/);
    const xlsxBuffer = Buffer.from(await xlsxRes.arrayBuffer());
    assert.ok(xlsxBuffer.length > 2000, 'workbook buffer should not be empty');
    assert.equal(xlsxBuffer.subarray(0, 2).toString('latin1'), 'PK', 'xlsx must be a zip archive');
    assert.equal(Number(xlsxRes.headers.get('content-length')), xlsxBuffer.length);

    const entries = readZipEntries(xlsxBuffer);
    for (const name of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
      assert.ok(entries.has(name), `workbook should contain ${name}`);
    }

    const workbookXml = entries.get('xl/workbook.xml');
    assert.match(workbookXml, /name="Ringkasan"/);
    assert.match(workbookXml, /name="Data Peserta"/);

    const summaryXml = entries.get('xl/worksheets/sheet1.xml');
    assert.match(summaryXml, /LAPORAN PENDAFTARAN PESERTA/);
    assert.match(summaryXml, /RINGKASAN STATUS/);
    assert.match(summaryXml, /RINGKASAN PEMBAYARAN/);

    const dataXml = entries.get('xl/worksheets/sheet2.xml');
    assert.match(dataXml, /1\. REGISTRASI &amp; STATUS/);
    assert.match(dataXml, /3\. DATA DIRI PESERTA/);
    assert.match(dataXml, /Nomor Registrasi/);
    assert.match(dataXml, /Verifikasi Strava/);
    assert.match(dataXml, /Undangan Grup WA/);
    assert.match(dataXml, /Pekerjaan \/ Profesi/);
    assert.match(dataXml, /Ukuran Jersey/);
    assert.match(dataXml, /Persetujuan Data Mandiri Taspen/);
    assert.match(dataXml, /Wiraswasta/);
    assert.match(dataXml, /XL/);
    assert.match(dataXml, /Saya bersedia/);
    assert.match(dataXml, /TOTAL PENDAFTAR/);
    assert.match(dataXml, /<mergeCell /, 'grouped header bands should be merged');
    assert.match(dataXml, /<pane[^>]*state="frozen"/, 'data sheet should freeze the header rows');
    assert.match(dataXml, /<autoFilter /, 'data sheet should expose a header filter');
    // Nilai yang diawali "=" tetap ditulis sebagai teks, bukan formula.
    assert.match(dataXml, /=CMD\(\) Budi/);
    assert.equal(/<f>/.test(dataXml), false, 'exported cells must not contain formulas');
  });

  await t.test('enforces max quota and admin closed toggle', async () => {
    // Fill remaining slot(s) up to max_quota = initialActiveCount + 2
    const targetQuota = initialActiveCount + 2;
    const infoBefore = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    for (let count = infoBefore.registered_count; count < targetQuota; count++) {
      const regMore = await fetch(`${baseUrl}/api/ala-ultra/register`, {
        method: 'POST',
        body: buildValidFormData({ full_name: `Siti Aminah ${String.fromCharCode(65 + count)}`, whatsapp: `0812000000${String(count).padStart(2, '0')}` })
      });
      assert.equal(regMore.status, 201);
      createdRegIds.push((await regMore.json()).registration.id);
    }

    const quotaBlocked = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ full_name: 'Terlambat', whatsapp: '081200000003' })
    });
    assert.equal(quotaBlocked.status, 409);

    // Close toggle (partial update) returns closed status without wiping existing payment fields
    await fetch(`${baseUrl}/api/admin/ala-ultra/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ is_open: false })
    });
    const closedInfo = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    assert.equal(closedInfo.effective_status, 'closed');
    assert.equal(closedInfo.can_register, false);
    assert.equal(closedInfo.bank_name, 'BCA');
    assert.equal(closedInfo.fee_amount, '250000');
    assert.equal(closedInfo.account_number, '1234567890');
    assert.equal(closedInfo.event_location, 'Garut');
    assert.equal(closedInfo.event_distance, '150 KM');
  });

  await t.test('enforces auto-open WIB schedule gate and Early Bid 20-quota cutoff automatically', async () => {
    const futureRes = await fetch(`${baseUrl}/api/admin/ala-ultra/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({
        is_open: true,
        open_date: '2099-12-03',
        open_time: '17:00',
        max_quota: initialActiveCount + 10
      })
    });
    assert.equal(futureRes.status, 200);
    const futureInfo = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    assert.equal(futureInfo.effective_status, 'not_open_yet');
    assert.equal(futureInfo.can_register, false);
    assert.equal(futureInfo.is_not_open_yet, true);

    const earlySubmitRes = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ jersey_size: 'L' })
    });
    assert.equal(earlySubmitRes.status, 403);

    // Admin can manually force-open the gate before scheduled WIB open time
    const forceOpenRes = await fetch(`${baseUrl}/api/admin/ala-ultra/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ gate_mode: 'manual_open' })
    });
    assert.equal(forceOpenRes.status, 200);
    const forceOpenData = await forceOpenRes.json();
    assert.equal(forceOpenData.config.manual_open_override, true);

    const forceOpenInfo = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    assert.equal(forceOpenInfo.effective_status, 'open');
    assert.equal(forceOpenInfo.can_register, true);
    assert.equal(forceOpenInfo.manual_open_override, true);
    assert.equal(forceOpenInfo.is_not_open_yet, false);

    // Switching back to auto schedule re-engages future WIB gate lock
    await fetch(`${baseUrl}/api/admin/ala-ultra/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ gate_mode: 'auto' })
    });
    const reLockedInfo = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    assert.equal(reLockedInfo.effective_status, 'not_open_yet');
    assert.equal(reLockedInfo.can_register, false);
    assert.equal(reLockedInfo.manual_open_override, false);

    const cutoffRes = await fetch(`${baseUrl}/api/admin/ala-ultra/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({
        is_open: true,
        open_date: '2026-11-29',
        open_time: '17:00',
        early_bid_end_date: '2099-12-19',
        early_bid_quota: Math.max(1, initialActiveCount + 1),
        max_quota: null
      })
    });
    assert.equal(cutoffRes.status, 200);
    const cutoffInfo = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    assert.equal(cutoffInfo.can_register, true);
    assert.equal(cutoffInfo.max_quota, null);
    // Slot >= 20 before end_date keeps Early Bid price active, but turns off Free Event Jersey benefit/field
    assert.equal(cutoffInfo.early_bid_active, true);
    assert.equal(cutoffInfo.early_bid_jersey_active, false);
    assert.equal(cutoffInfo.early_bid_quota_reached, true);
    assert.equal(cutoffInfo.early_bid_remaining, 0);

    const regNoJersey = await fetch(`${baseUrl}/api/ala-ultra/register`, {
      method: 'POST',
      body: buildValidFormData({ jersey_size: 'L', payment_amount: '250000' })
    });
    assert.equal(regNoJersey.status, 201);
    const regNoJerseyData = await regNoJersey.json();
    if (regNoJerseyData?.registration?.reg_code) {
      const created = await (await fetch(`${baseUrl}/api/admin/ala-ultra/registrations`, {
        headers: {
          'Authorization': `Bearer ${adminToken}`,
          'x-enforce-auth': '1'
        }
      })).json();
      const row = (created.registrations || []).find(r => r.reg_code === regNoJerseyData.registration.reg_code);
      if (row) {
        createdRegIds.push(row.id);
        assert.equal(row.jersey_size, null, 'slot after jersey quota cap must not store jersey_size');
      }
    }

    // After early_bid_end_date (00:00 next day), Early Bid ends completely and switches to Regular Bid
    await fetch(`${baseUrl}/api/admin/ala-ultra/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
        'x-enforce-auth': '1'
      },
      body: JSON.stringify({ early_bid_end_date: '2020-01-01' })
    });
    const expiredEarlyInfo = await (await fetch(`${baseUrl}/api/ala-ultra/info`)).json();
    assert.equal(expiredEarlyInfo.early_bid_active, false);
    assert.equal(expiredEarlyInfo.early_bid_jersey_active, false);
    assert.equal(expiredEarlyInfo.early_bid_date_expired, true);
  });

  await t.test('header navigation, route, exact copy, and antislop compliance checks pass', () => {
    const navFiles = [
      'public/index.html',
      'public/js/pages/landing.js',
      'public/js/pages/share-card.js',
      'public/js/pages/install.js',
      'public/js/pages/register.js',
      'public/js/pages/guide.js'
    ];
    for (const rel of navFiles) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(content, /href="\/ala-ala-ultra"[^>]*>[\s\S]*?ALA-ALA ULTRA/, `${rel} should expose ALA-ALA ULTRA header link`);
    }

    const regPage = fs.readFileSync(path.join(ROOT, 'public/js/pages/ala-ultra-register.js'), 'utf8');
    assert.equal(/—/.test(regPage), false, 'ala-ultra-register.js must not contain em dashes (R-02)');
    assert.equal(/Gabung Grup WhatsApp Peserta/.test(regPage), false, 'public confirmation must not expose direct WhatsApp group join button');
    assert.match(regPage, /ALA-ALA ULTRA 2027 - FORMULIR PENDAFTARAN PESERTA/);
    assert.match(regPage, /SECTION 4 - KESELAMATAN DAN PERLENGKAPAN/);
    assert.match(regPage, /3\. Apakah ada kondisi kesehatan/);
    assert.match(regPage, /PERSETUJUAN PENGGUNAAN DAN PEMBAGIAN DATA PESERTA/);
    assert.match(regPage, /Saya bersedia/);
    assert.match(regPage, /Saya tidak bersedia/);
    assert.match(regPage, /TERIMA KASIH TELAH MENDAFTAR ALA-ALA ULTRA 2027!/);
    assert.match(regPage, /FREE EVENT JERSEY/);
    assert.match(regPage, /SISA \$\{earlyRemaining\} SLOT JERSEY/);
    assert.match(regPage, /Peserta Terdaftar/);
    assert.match(regPage, /FREE KAOS KAKI MILDNESS/);
    assert.match(regPage, /name="jersey_size"/);
    assert.match(regPage, /9\. Pekerjaan, profesi, atau bidang usaha <span class="aau-req">\*<\/span>/);
    assert.equal(/rekening tabungan|saldo awal Rp100\.000/i.test(regPage), false, 'ala-ultra-register.js must not show legacy Regular Bid savings benefit');
    assert.match(regPage, /function stripPersonNameDigits/);
    assert.match(regPage, /bindPersonNameInput\('aauFullName'\)/);
    assert.match(regPage, /bindPersonNameInput\('aauEmergencyName'\)/);
    assert.match(regPage, /bindPersonNameInput\('aauPayerName'\)/);
    assert.match(regPage, /test\(e\.key\)\) e\.preventDefault\(\)/);
    assert.match(regPage, /matchedInactiveTier/);
    assert.match(regPage, /f\.payment_amount = feeExampleDigits/);
    assert.match(regPage, /tierDigitsFallback/);

    const adminSidebarSrc = fs.readFileSync(path.join(ROOT, 'public/js/pages/admin-dashboard.js'), 'utf8');
    assert.match(adminSidebarSrc, /href="\/winata\/ala-ultra"[\s\S]*?ALA-ALA ULTRA/);

    const appJsSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
    assert.match(appJsSrc, /Router\.register\('\/winata\/ala-ultra'[\s\S]*?\/js\/libs\/qrcode\.min\.js/);

    const adminAauSrc = fs.readFileSync(path.join(ROOT, 'public/js/pages/admin-ala-ultra.js'), 'utf8');
    assert.equal(/—/.test(adminAauSrc), false, 'admin-ala-ultra.js must not contain em dashes (R-02)');
    assert.match(adminAauSrc, /id="btnAauQrShare"/);
    assert.match(adminAauSrc, /id="btnDownloadAauQrPoster"/);
    assert.match(adminAauSrc, /id="btnDownloadAauQrPlain"/);
    assert.match(adminAauSrc, /id="btnCopyAauShareUrl"/);
    assert.match(adminAauSrc, /formatWibTimestamp/);

    const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
    assert.match(swSrc, /if \(request\.method !== 'GET'\) return;/);
  });

  await t.test('teardown: clean test registrations, test event, and restore config', async () => {
    for (const id of createdRegIds) {
      await fetch(`${baseUrl}/api/admin/ala-ultra/registrations/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
    }
    if (testEventId) db.deleteEvent.run(testEventId);
    if (origConfig) {
      db.updateAlaUltraConfig.run({
        linked_event_id: origConfig.linked_event_id ?? null,
        is_open: origConfig.is_open ?? 1,
        manual_open_override: origConfig.manual_open_override ?? 0,
        open_date: origConfig.open_date ?? '2026-12-03',
        open_time: origConfig.open_time ?? '17:00',
        close_date: origConfig.close_date ?? null,
        max_quota: origConfig.max_quota ?? null,
        min_strava_km: origConfig.min_strava_km ?? null,
        fee_amount: origConfig.fee_amount ?? null,
        bank_name: origConfig.bank_name ?? null,
        account_holder: origConfig.account_holder ?? null,
        account_number: origConfig.account_number ?? null,
        admin_whatsapp: origConfig.admin_whatsapp ?? null,
        wa_group_link: origConfig.wa_group_link ?? null,
        refund_policy: origConfig.refund_policy ?? null,
        insurance_note: origConfig.insurance_note ?? null,
        event_date_label: origConfig.event_date_label ?? 'Minggu, 17 Januari 2027',
        event_distance: origConfig.event_distance ?? '130 KM',
        event_elevation: origConfig.event_elevation ?? '2.200 Meter',
        event_location: origConfig.event_location ?? 'Tasikmalaya',
        early_bid_price: origConfig.early_bid_price ?? '250000',
        early_bid_end_date: origConfig.early_bid_end_date ?? '2026-12-19',
        early_bid_quota: origConfig.early_bid_quota ?? 20,
        early_bid_period_label: origConfig.early_bid_period_label ?? 'Periode: Sampai 19 Desember 2026',
        early_bid_benefit: origConfig.early_bid_benefit ?? 'FREE EVENT JERSEY - Untuk 20 pendaftar pertama yang menyelesaikan pembayaran.',
        early_bid_jersey_enabled: origConfig.early_bid_jersey_enabled ?? 1,
        early_bid_jersey_sizes: origConfig.early_bid_jersey_sizes ?? 'L, XL',
        regular_bid_price: origConfig.regular_bid_price ?? '350000',
        regular_bid_period_label: origConfig.regular_bid_period_label ?? 'Periode: 20 Desember 2026 - 7 Januari 2027',
        regular_bid_benefit: origConfig.regular_bid_benefit ?? 'FREE KAOS KAKI MILDNESS - Untuk 12 pendaftar Regular Bid pertama yang menyelesaikan pembayaran.'
      });
    }
    await new Promise(resolve => server.close(resolve));
  });
});
