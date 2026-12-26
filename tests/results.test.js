const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const db = require('../db/database');
const app = require('../server');

test('Official Results & CSV Export API', async (t) => {
  let server;
  let baseUrl;

  await t.test('setup server and test event data', async () => {
    // 1. Create event
    const eventResult = db.createEvent.run({
      name: 'Audax Brevet 200 Results Test',
      date: '2026-10-20'
    });
    const eventId = Number(eventResult.lastInsertRowid);

    // 2. Create 2 riders
    const rider1 = db.createRider.run({
      event_id: eventId,
      bib: '101',
      name: 'Finisher Rider A',
      pin: '1111',
      traccar_device_id: 201,
      color: '#00E5FF'
    });
    const riderId1 = Number(rider1.lastInsertRowid);

    const rider2 = db.createRider.run({
      event_id: eventId,
      bib: '102',
      name: 'DNF Rider B',
      pin: '2222',
      traccar_device_id: 202,
      color: '#FFE600'
    });
    const riderId2 = Number(rider2.lastInsertRowid);

    // 3. Create 2 checkpoints
    const cp1 = db.createCheckpoint.run({
      event_id: eventId,
      name: 'CP 1 Waduk Cirata',
      km_distance: 50.0,
      open_time: '06:00',
      close_time: '10:00',
      latitude: -6.72,
      longitude: 107.35,
      order_index: 1
    });
    const cpId1 = Number(cp1.lastInsertRowid);

    const cp2 = db.createCheckpoint.run({
      event_id: eventId,
      name: 'Finish Gate',
      km_distance: 100.0,
      open_time: '08:00',
      close_time: '14:00',
      latitude: -6.90,
      longitude: 107.60,
      order_index: 2
    });
    const cpId2 = Number(cp2.lastInsertRowid);

    // 4. Record splits: Rider 1 finished both, Rider 2 only CP 1
    db.recordSplit.run({
      event_id: eventId,
      rider_id: riderId1,
      checkpoint_id: cpId1,
      arrival_time: '08:15:00',
      status: 'IN_TIME'
    });
    db.recordSplit.run({
      event_id: eventId,
      rider_id: riderId1,
      checkpoint_id: cpId2,
      arrival_time: '12:30:00',
      status: 'IN_TIME'
    });

    db.recordSplit.run({
      event_id: eventId,
      rider_id: riderId2,
      checkpoint_id: cpId1,
      arrival_time: '09:45:00',
      status: 'IN_TIME'
    });

    // 5. Add position history (including a stationary stop <= 2 km/h that must not drag avg_speed)
    db.recordPositionHistory.run({
      event_id: eventId,
      rider_id: riderId1,
      latitude: -6.70,
      longitude: 107.30,
      speed: 25.5,
      distance_km: 10.0,
      recorded_at: '2026-10-20T06:00:00Z'
    });
    db.recordPositionHistory.run({
      event_id: eventId,
      rider_id: riderId1,
      latitude: -6.80,
      longitude: 107.45,
      speed: 0.5,
      distance_km: 50.0,
      recorded_at: '2026-10-20T08:15:00Z'
    });
    db.recordPositionHistory.run({
      event_id: eventId,
      rider_id: riderId1,
      latitude: -6.90,
      longitude: 107.60,
      speed: 28.0,
      distance_km: 100.0,
      recorded_at: '2026-10-20T12:30:00Z'
    });

    t.context = { eventId, riderId1, riderId2, cpId1, cpId2 };

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  await t.test('GET /api/events/:id/results returns official results with status and ranks', async () => {
    const { eventId, riderId1 } = t.context;

    const res = await fetch(`${baseUrl}/api/events/${eventId}/results`);
    assert.equal(res.status, 200);

    const data = await res.json();
    assert.ok(data.event);
    assert.equal(data.event.id, eventId);
    assert.ok(Array.isArray(data.results));
    assert.equal(data.results.length, 2);

    // Rider 1 should be ranked 1 as FINISHER
    const r1 = data.results.find(r => r.rider_id === riderId1);
    assert.ok(r1);
    assert.equal(r1.status, 'FINISHER');
    assert.equal(r1.bib, '101');
    assert.equal(r1.checkpoints_cleared, 2);
    assert.equal(r1.total_checkpoints, 2);
    assert.equal(r1.distance_km, 100);
    assert.equal(r1.elapsed_seconds, 23400);
    assert.ok(r1.elapsed_time);
    assert.equal(r1.moving_seconds, 0);
    assert.equal(r1.idle_seconds, 23400);
    assert.equal(r1.stop_seconds, 23400, 'stop_seconds dipertahankan sebagai alias idle');
    assert.equal(r1.moving_time, '00:00:00');
    assert.equal(r1.idle_time, '06:30:00');
    assert.equal(r1.idle_pct, 100);
    assert.ok(Array.isArray(r1.splits));
    assert.equal(r1.splits.length, 2);
    assert.equal(r1.splits[0].checkpoint_name, 'CP 1 Waduk Cirata');
    assert.equal(r1.splits[0].arrival_time, '08:15:00');

    // Rider 2 only cleared 1 CP and has no GPS points, so DNF and null moving/stop time
    const r2 = data.results.find(r => r.bib === '102');
    assert.ok(r2);
    assert.equal(r2.status, 'DNF');
    assert.equal(r2.checkpoints_cleared, 1);
    assert.equal(r2.moving_seconds, null);
    assert.equal(r2.moving_time, '--:--:--');
    assert.equal(r2.stop_time, '--:--:--');
  });

  await t.test('calculates moving_time and stop_time accurately from dense GPS segments and long stops', async () => {
    const evRes = db.createEvent.run({ name: 'Moving Stop Time Event', date: '2026-11-30' });
    const evId = Number(evRes.lastInsertRowid);
    try {
      const rRes = db.createRider.run({
        event_id: evId,
        bib: '301',
        name: 'Segment Rider',
        pin: '3010'
      });
      const rId = Number(rRes.lastInsertRowid);

      // 06:00:00 -> 06:00:45 moving (45s), 06:00:45 -> 06:01:30 moving (45s),
      // 06:01:30 -> 06:02:15 stopped (45s, speed 0.4), 06:02:15 -> 06:12:15 long rest (600s)
      const pts = [
        { lat: -7.0000, lon: 108.0000, speed: 24.0, km: 0.0, t: '2026-11-30T06:00:00Z' },
        { lat: -7.0025, lon: 108.0000, speed: 25.0, km: 0.3, t: '2026-11-30T06:00:45Z' },
        { lat: -7.0050, lon: 108.0000, speed: 26.0, km: 0.6, t: '2026-11-30T06:01:30Z' },
        { lat: -7.0050, lon: 108.0000, speed: 0.4,  km: 0.6, t: '2026-11-30T06:02:15Z' },
        { lat: -7.0050, lon: 108.0000, speed: 0.0,  km: 0.6, t: '2026-11-30T06:12:15Z' }
      ];
      for (const p of pts) {
        db.recordPositionHistory.run({
          event_id: evId,
          rider_id: rId,
          latitude: p.lat,
          longitude: p.lon,
          speed: p.speed,
          distance_km: p.km,
          recorded_at: p.t
        });
      }

      const res = await fetch(`${baseUrl}/api/events/${evId}/results`);
      assert.equal(res.status, 200);
      const data = await res.json();
      const rider = data.results[0];
      assert.equal(rider.elapsed_seconds, 735); // 12m 15s
      assert.equal(rider.moving_seconds, 90);   // 45s + 45s
      assert.equal(rider.stop_seconds, 645);    // 45s + 600s
      assert.equal(rider.moving_time, '00:01:30');
      assert.equal(rider.stop_time, '00:10:45');
    } finally {
      db.db.prepare('DELETE FROM events WHERE id = ?').run(evId);
    }
  });

  await t.test('idle dihitung dari jarak (moved_m), bukan dari kecepatan', async () => {
    const evRes = db.createEvent.run({ name: 'Idle Basis Jarak Event', date: '2026-12-01' });
    const evId = Number(evRes.lastInsertRowid);
    try {
      const rRes = db.createRider.run({
        event_id: evId, bib: '401', name: 'Idle Rider', pin: '4010'
      });
      const rId = Number(rRes.lastInsertRowid);

      // Empat titik, tiap segmen 45 detik.
      // Titik 2: speed TINGGI (60 km/h) tapi hanya bergeser 10 m → harus IDLE.
      // Titik 3: speed NOL tapi bergeser 200 m             → harus BERGERAK.
      // Titik 4: speed nol, bergeser 0 m                   → harus IDLE.
      const rows = [
        { lat: -7.0000, lon: 108.0000, speed: 25, moved: 0,   idle: 0, t: 0 },
        // ~10 m: 10/111000 derajat
        { lat: -7.0000 - (10 / 111000), lon: 108.0000, speed: 60, moved: 10,  idle: 1, t: 45 },
        // ~200 m ke selatan dari titik sebelumnya
        { lat: -7.0000 - (210 / 111000), lon: 108.0000, speed: 0, moved: 200, idle: 0, t: 90 },
        { lat: -7.0000 - (210 / 111000), lon: 108.0000, speed: 0, moved: 0,   idle: 1, t: 135 }
      ];

      const baseMs = new Date('2026-12-01T06:00:00Z').getTime();
      for (const r of rows) {
        db.recordPositionHistory.run({
          event_id: evId,
          rider_id: rId,
          latitude: r.lat,
          longitude: r.lon,
          speed: r.speed,
          distance_km: 0,
          recorded_at: new Date(baseMs + r.t * 1000).toISOString(),
          moved_m: r.moved,
          is_idle: r.idle
        });
      }

      const res = await fetch(`${baseUrl}/api/events/${evId}/results`);
      assert.equal(res.status, 200);
      const data = await res.json();
      const rider = data.results[0];

      // Elapsed 135s. Segmen bergerak hanya segmen ke-3 (45s).
      assert.equal(rider.elapsed_seconds, 135);
      assert.equal(rider.moving_seconds, 45, 'Hanya segmen dengan pergeseran nyata yang dihitung bergerak');
      assert.equal(rider.idle_seconds, 90);
      assert.equal(rider.idle_time, '00:01:30');
      assert.equal(rider.idle_pct, 66.7);

      // Kecepatan tidak boleh mempengaruhi hasil sama sekali.
      assert.equal(rider.avg_speed, undefined, 'avg_speed tidak lagi diekspos');
    } finally {
      db.db.prepare('DELETE FROM events WHERE id = ?').run(evId);
    }
  });

  await t.test('campuran data lama (tanpa moved_m) dan baru tetap konsisten', async () => {
    const evRes = db.createEvent.run({ name: 'Mixed Data Event', date: '2026-12-02' });
    const evId = Number(evRes.lastInsertRowid);
    try {
      const rRes = db.createRider.run({
        event_id: evId, bib: '402', name: 'Mixed Rider', pin: '4020'
      });
      const rId = Number(rRes.lastInsertRowid);

      const baseMs = new Date('2026-12-02T06:00:00Z').getTime();

      // Baris 1: gaya lama (moved_m NULL), dipakai sebagai titik acuan.
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rId,
        latitude: -7.0000, longitude: 108.0000, speed: 25, distance_km: 0,
        recorded_at: new Date(baseMs).toISOString()
      });
      // Baris 2: gaya lama, bergeser ~278 m → fallback haversine menilai BERGERAK.
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rId,
        latitude: -7.0025, longitude: 108.0000, speed: 25, distance_km: 0.3,
        recorded_at: new Date(baseMs + 45000).toISOString()
      });
      // Baris 3: gaya baru, idle (moved_m 0).
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rId,
        latitude: -7.0025, longitude: 108.0000, speed: 25, distance_km: 0.3,
        recorded_at: new Date(baseMs + 90000).toISOString(),
        moved_m: 0, is_idle: 1
      });

      const res = await fetch(`${baseUrl}/api/events/${evId}/results`);
      const data = await res.json();
      const rider = data.results[0];

      assert.equal(rider.elapsed_seconds, 90);
      assert.equal(rider.moving_seconds, 45, 'Baris lama dinilai lewat haversine, baris baru lewat is_idle');
      assert.equal(rider.idle_seconds, 45);
    } finally {
      db.db.prepare('DELETE FROM events WHERE id = ?').run(evId);
    }
  });

  await t.test('GET /api/events/:id/export/csv exports results as CSV file', async () => {
    const { eventId } = t.context;

    const res = await fetch(`${baseUrl}/api/events/${eventId}/export/csv`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    assert.match(res.headers.get('content-disposition'), /cyclopon-event/);

    const csvText = await res.text();
    assert.ok(csvText.includes('Rank,BIB,Rider Name,Status,Total Time,Moving Time,Stop Time'));
    assert.equal(/Avg Speed/i.test(csvText), false, 'CSV export must not expose speed metrics');
    assert.ok(csvText.includes('Finisher Rider A'));
    assert.ok(csvText.includes('FINISHER'));
    assert.ok(csvText.includes('DNF Rider B'));

    const resultsPageSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'js', 'pages', 'event-results.js'), 'utf8');
    assert.equal(/KECEPATAN|avg_speed|km\/h/i.test(resultsPageSrc), false, 'event-results.js must not display speed metrics');
  });

  await t.test('GET /api/events/:id/gpx/download handles missing and existing GPX download', async () => {
    const { eventId } = t.context;
    const fs = require('fs');
    const path = require('path');

    // 1. When GPX does not exist
    const resNoGpx = await fetch(`${baseUrl}/api/events/${eventId}/gpx/download`);
    assert.equal(resNoGpx.status, 404);

    // 2. When GPX exists
    const gpxFilePath = path.join(__dirname, '..', 'public', 'gpx', `${eventId}.gpx`);
    fs.writeFileSync(gpxFilePath, '<?xml version="1.0"?><gpx></gpx>');

    try {
      const resGpx = await fetch(`${baseUrl}/api/events/${eventId}/gpx/download`);
      assert.equal(resGpx.status, 200);
      assert.match(resGpx.headers.get('content-type'), /gpx\+xml/);
      assert.match(resGpx.headers.get('content-disposition'), /attachment/);
      assert.match(resGpx.headers.get('content-disposition'), /Audax_Brevet_200_Results_Test_Route\.gpx/);
    } finally {
      if (fs.existsSync(gpxFilePath)) fs.unlinkSync(gpxFilePath);
    }
  });

  await t.test('POST /api/events/admin/:id/gpx validates GPX file content', async () => {
    const { eventId } = t.context;
    const fs = require('fs');
    const path = require('path');

    // 1. Non-.gpx file extension should be rejected with 400
    const invalidExtForm = new FormData();
    invalidExtForm.append('gpx', new Blob(['plain text'], { type: 'text/plain' }), 'test.txt');
    const resInvalidExt = await fetch(`${baseUrl}/api/events/admin/${eventId}/gpx`, {
      method: 'POST',
      body: invalidExtForm
    });
    assert.equal(resInvalidExt.status, 400);

    // 2. .gpx extension with invalid content should be rejected with 400
    const invalidContentForm = new FormData();
    invalidContentForm.append('gpx', new Blob(['plain text not xml'], { type: 'application/gpx+xml' }), 'fake.gpx');
    const resInvalidContent = await fetch(`${baseUrl}/api/events/admin/${eventId}/gpx`, {
      method: 'POST',
      body: invalidContentForm
    });
    assert.equal(resInvalidContent.status, 400);
    const invalidContentData = await resInvalidContent.json();
    assert.match(invalidContentData.error, /bukan format GPX yang valid/);

    // 3. Valid GPX XML content should succeed
    const validForm = new FormData();
    const gpxXml = '<?xml version="1.0"?><gpx version="1.1"><trk><name>Test</name><trkseg><trkpt lat="-6.9" lon="107.6"></trkpt></trkseg></trk></gpx>';
    validForm.append('gpx', new Blob([gpxXml], { type: 'application/gpx+xml' }), 'route.gpx');
    const resValid = await fetch(`${baseUrl}/api/events/admin/${eventId}/gpx`, {
      method: 'POST',
      body: validForm
    });
    assert.equal(resValid.status, 200);
    const validData = await resValid.json();
    assert.equal(validData.success, true);
    assert.equal(validData.gpx_path, `/gpx/${eventId}.gpx`);

    // Clean up uploaded file
    const uploadedPath = path.join(__dirname, '..', 'public', 'gpx', `${eventId}.gpx`);
    if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
  });

  await t.test('mengabaikan titik tes sebelum hari-H (00:00 WIB) dan memakai jarak GPX untuk status FINISHER', async () => {
    const fs = require('fs');
    const path = require('path');
    const evRes = db.createEvent.run({ name: 'Hari-H & GPX Distance Test', date: '2026-12-16' });
    const evId = Number(evRes.lastInsertRowid);
    const gpxFilePath = path.join(__dirname, '..', 'public', 'gpx', `${evId}.gpx`);

    // GPX ~11.1 km (0.1 derajat lat di ekuator)
    const gpxXml = '<?xml version="1.0"?><gpx><trk><trkseg><trkpt lat="-7.0000" lon="108.0000"></trkpt><trkpt lat="-7.1000" lon="108.0000"></trkpt></trkseg></trk></gpx>';
    fs.writeFileSync(gpxFilePath, gpxXml);

    try {
      const r1 = db.createRider.run({ event_id: evId, bib: '501', name: 'Belum Finis', pin: '5010' });
      const r2 = db.createRider.run({ event_id: evId, bib: '502', name: 'Sudah Finis', pin: '5020' });
      const rider1Id = Number(r1.lastInsertRowid);
      const rider2Id = Number(r2.lastInsertRowid);

      // Titik tes 3 hari sebelumnya + malam H-1 pukul 23:59 WIB (16:59Z) -> wajib diabaikan
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rider1Id,
        latitude: -7.0, longitude: 108.0, speed: 20, distance_km: 15.0,
        recorded_at: '2026-12-12T12:00:00.000Z', moved_m: 100, is_idle: 0
      });
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rider1Id,
        latitude: -7.0, longitude: 108.0, speed: 0, distance_km: 15.0,
        recorded_at: '2026-12-15T16:59:59.000Z', moved_m: 0, is_idle: 1
      });

      // Titik hari-H (2026-12-16 >= 00:00 WIB = 2026-12-15T17:00:00Z): start 06:00 WIB -> 07:00 WIB (5.0 km < 95% dari 11.1 km)
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rider1Id,
        latitude: -7.0000, longitude: 108.0000, speed: 25, distance_km: 0,
        recorded_at: '2026-12-15T23:00:00.000Z', moved_m: 0, is_idle: 0
      });
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rider1Id,
        latitude: -7.0450, longitude: 108.0000, speed: 25, distance_km: 5.0,
        recorded_at: '2026-12-16T00:00:00.000Z', moved_m: 5000, is_idle: 0
      });

      // Rider 2: menempuh 10.8 km (>= 95% dari 11.1 km) hingga lewat tengah malam H+1
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rider2Id,
        latitude: -7.0000, longitude: 108.0000, speed: 25, distance_km: 0,
        recorded_at: '2026-12-16T15:00:00.000Z', moved_m: 0, is_idle: 0
      });
      db.recordPositionHistory.run({
        event_id: evId, rider_id: rider2Id,
        latitude: -7.0970, longitude: 108.0000, speed: 25, distance_km: 10.8,
        recorded_at: '2026-12-16T18:00:00.000Z', moved_m: 10800, is_idle: 0
      });

      const res = await fetch(`${baseUrl}/api/events/${evId}/results`);
      assert.equal(res.status, 200);
      const data = await res.json();

      const res1 = data.results.find(r => r.rider_id === rider1Id);
      assert.equal(res1.elapsed_seconds, 3600, 'Waktu tempuh hanya 1 jam hari-H, bukan dari 12 Des');
      assert.equal(res1.elapsed_time, '01:00:00');
      assert.equal(res1.distance_km, 5.0, 'Jarak hari-H 5.0 km, bukan 15.0 km dari tes sebelumnya');
      assert.equal(res1.status, 'DNF', 'Baru 5.0 km dari 11.1 km tidak boleh dianggap FINISHER');

      const res2 = data.results.find(r => r.rider_id === rider2Id);
      assert.equal(res2.elapsed_seconds, 10800);
      assert.equal(res2.status, 'FINISHER', 'Menempuh >= 95% rute GPX berstatus FINISHER');
    } finally {
      if (fs.existsSync(gpxFilePath)) fs.unlinkSync(gpxFilePath);
      db.db.prepare('DELETE FROM events WHERE id = ?').run(evId);
    }
  });

  await t.test('PUT /api/events/admin/:id/riders/:riderId/status mengizinkan panitia menentukan dan mereset status peserta', async () => {
    const { eventId, riderId2 } = t.context;

    // 1. Tolak nilai status tidak valid
    const badRes = await fetch(`${baseUrl}/api/events/admin/${eventId}/riders/${riderId2}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'UNKNOWN_STATUS' })
    });
    assert.equal(badRes.status, 400);

    // 2. Tetapkan status IN_PROGRESS beserta catatan panitia
    const progRes = await fetch(`${baseUrl}/api/events/admin/${eventId}/riders/${riderId2}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'IN_PROGRESS', note: 'Masih di jalur menuju finish' })
    });
    assert.equal(progRes.status, 200);
    const progData = await progRes.json();
    assert.equal(progData.success, true);
    assert.equal(progData.summary.in_progress, 1);
    assert.equal(progData.summary.dnf, 0);

    const updatedR2 = progData.results.find(r => r.rider_id === riderId2);
    assert.equal(updatedR2.status, 'IN_PROGRESS');
    assert.equal(updatedR2.auto_status, 'DNF');
    assert.equal(updatedR2.status_source, 'MANUAL');
    assert.equal(updatedR2.manual_status_note, 'Masih di jalur menuju finish');

    // 3. Cek endpoint admin results & public results konsisten
    const adminResultsRes = await fetch(`${baseUrl}/api/events/admin/${eventId}/results`);
    assert.equal(adminResultsRes.status, 200);
    const adminResultsData = await adminResultsRes.json();
    assert.equal(adminResultsData.results.find(r => r.rider_id === riderId2).status, 'IN_PROGRESS');

    // 4. Ubah ke FINISHER manual
    const finRes = await fetch(`${baseUrl}/api/events/admin/${eventId}/riders/${riderId2}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'FINISHER', note: 'Disahkan panitia di garis finish' })
    });
    assert.equal(finRes.status, 200);
    const finData = await finRes.json();
    assert.equal(finData.summary.finishers, 2);
    assert.equal(finData.results.find(r => r.rider_id === riderId2).status, 'FINISHER');

    // 5. Reset ke AUTO mengembalikan ke perhitungan sistem (DNF karena belum CP2)
    const resetRes = await fetch(`${baseUrl}/api/events/admin/${eventId}/riders/${riderId2}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'AUTO' })
    });
    assert.equal(resetRes.status, 200);
    const resetData = await resetRes.json();
    const resetR2 = resetData.results.find(r => r.rider_id === riderId2);
    assert.equal(resetR2.status, 'DNF');
    assert.equal(resetR2.status_source, 'AUTO');
    assert.equal(resetR2.manual_status, null);
    assert.equal(resetR2.manual_status_note, null);
  });

  await t.test('uses START/FINISH split window for elapsed/idle time, sorts by recorded_at, and falls back to CP km when GPS distance is 0', async () => {
    const evRes = db.createEvent.run({ name: 'Results Timing Window Event', date: '2026-12-26' });
    const evId = Number(evRes.lastInsertRowid);
    try {
      const rRes = db.createRider.run({ event_id: evId, bib: '808', name: 'Dadang Test', pin: '8080' });
      const rId = Number(rRes.lastInsertRowid);

      const cpStart = Number(db.createCheckpoint.run({
        event_id: evId, name: 'START', km_distance: 0, open_time: '05:00', close_time: '07:00', order_index: 1
      }).lastInsertRowid);
      const cpMid = Number(db.createCheckpoint.run({
        event_id: evId, name: 'CP 1', km_distance: 20, open_time: '06:00', close_time: '09:00', order_index: 2
      }).lastInsertRowid);
      const cpFin = Number(db.createCheckpoint.run({
        event_id: evId, name: 'FINISH', km_distance: 40, open_time: '07:00', close_time: '12:00', order_index: 3
      }).lastInsertRowid);

      // Official splits: START 06:00:00Z -> FINISH 07:00:00Z (3600s)
      db.recordSplit.run({ event_id: evId, rider_id: rId, checkpoint_id: cpStart, arrival_time: '2026-12-26T06:00:00.000Z', status: 'IN_TIME' });
      db.recordSplit.run({ event_id: evId, rider_id: rId, checkpoint_id: cpMid, arrival_time: '2026-12-26T06:30:00.000Z', status: 'IN_TIME' });
      db.recordSplit.run({ event_id: evId, rider_id: rId, checkpoint_id: cpFin, arrival_time: '2026-12-26T07:00:00.000Z', status: 'IN_TIME' });

      // GPS points have distance_km = 0 (like Dadang), plus pre-start (05:30Z) and post-finish (09:00Z) pings,
      // and an out-of-order batch upload (06:01:00Z inserted after 06:02:00Z)
      const pts = [
        { t: '2026-12-26T05:30:00.000Z', moved: 0, idle: 1 },
        { t: '2026-12-26T06:00:00.000Z', moved: 0, idle: 0 },
        { t: '2026-12-26T06:02:00.000Z', moved: 200, idle: 0 },
        { t: '2026-12-26T06:01:00.000Z', moved: 200, idle: 0 }, // out-of-order batch
        { t: '2026-12-26T07:00:00.000Z', moved: 0, idle: 1 },
        { t: '2026-12-26T09:00:00.000Z', moved: 0, idle: 1 }
      ];
      for (const p of pts) {
        db.recordPositionHistory.run({
          event_id: evId, rider_id: rId,
          latitude: -7.0, longitude: 108.0, speed: 0, distance_km: 0,
          recorded_at: p.t, moved_m: p.moved, is_idle: p.idle
        });
      }

      const res = await fetch(`${baseUrl}/api/events/${evId}/results`);
      assert.equal(res.status, 200);
      const data = await res.json();
      const rider = data.results[0];

      assert.equal(rider.status, 'FINISHER');
      assert.equal(rider.distance_km, 40, 'Should fall back to max verified CP km when GPS odometer is 0');
      assert.equal(rider.elapsed_seconds, 3600, 'Should measure START->FINISH (1h), not 05:30->09:00 (3.5h)');
      assert.equal(rider.elapsed_time, '01:00:00');
      assert.equal(rider.moving_seconds, 120, 'Out-of-order timestamps must be sorted by recorded_at ASC (60s + 60s)');
      assert.equal(rider.idle_seconds, 3480);
    } finally {
      db.db.prepare('DELETE FROM events WHERE id = ?').run(evId);
    }
  });

  await t.test('GET /api/events/admin/:id/export/xlsx returns a valid Excel workbook', async () => {
    const { eventId } = t.context;
    const res = await fetch(`${baseUrl}/api/events/admin/${eventId}/export/xlsx`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /spreadsheetml\.sheet/);
    assert.match(res.headers.get('content-disposition') || '', /\.xlsx"/);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf[0], 0x50); // 'P'
    assert.equal(buf[1], 0x4b); // 'K'
    assert.ok(buf.length > 500);
  });

  await t.test('locks elapsed/idle time to GPX START/FINISH line on events with 0 checkpoints', async () => {
    const fs = require('fs');
    const path = require('path');
    const evRes = db.createEvent.run({ name: 'No CP Finish Lock Test', date: '2026-12-26' });
    const evId = Number(evRes.lastInsertRowid);
    const gpxFilePath = path.join(__dirname, '..', 'public', 'gpx', `${evId}.gpx`);
    // ~11.1 km straight route from (-7.0000, 108.0000) to (-7.1000, 108.0000)
    const gpxXml = '<?xml version="1.0"?><gpx><trk><trkseg><trkpt lat="-7.0000" lon="108.0000"></trkpt><trkpt lat="-7.1000" lon="108.0000"></trkpt></trkseg></trk></gpx>';
    fs.writeFileSync(gpxFilePath, gpxXml);

    try {
      const rId = Number(db.createRider.run({ event_id: evId, bib: '002', name: 'Mangepi Test', pin: '0020' }).lastInsertRowid);
      const pts = [
        // Pre-start wait (should not count)
        { lat: -7.0000, lon: 108.0000, km: 0, moved: 0, idle: 1, t: '2026-12-26T05:30:00.000Z' },
        // Start pass at 06:00Z
        { lat: -7.0000, lon: 108.0000, km: 0, moved: 0, idle: 0, t: '2026-12-26T06:00:00.000Z' },
        // Moving mid-route
        { lat: -7.0500, lon: 108.0000, km: 5.6, moved: 5600, idle: 0, t: '2026-12-26T06:02:00.000Z' },
        // Finish pass at 09:00Z (3h elapsed from 06:00Z)
        { lat: -7.1000, lon: 108.0000, km: 11.1, moved: 5500, idle: 0, t: '2026-12-26T09:00:00.000Z' },
        // Post-finish ride home 5h later (should NOT inflate elapsed or idle!)
        { lat: -7.2000, lon: 108.0000, km: 25.0, moved: 0, idle: 1, t: '2026-12-26T14:00:00.000Z' }
      ];
      for (const p of pts) {
        db.recordPositionHistory.run({
          event_id: evId, rider_id: rId,
          latitude: p.lat, longitude: p.lon, speed: 0, distance_km: p.km,
          recorded_at: p.t, moved_m: p.moved, is_idle: p.idle
        });
      }

      const res = await fetch(`${baseUrl}/api/events/${evId}/results`);
      assert.equal(res.status, 200);
      const data = await res.json();
      const rider = data.results[0];

      assert.equal(rider.status, 'FINISHER');
      // First START hit was 05:30Z, first FINISH hit was 09:00Z => 3h30m (12600s), NOT 8h30m (30600s)
      assert.equal(rider.elapsed_seconds, 12600, 'Must stop clock at first GPX Finish pass (09:00Z)');
      assert.equal(rider.elapsed_time, '03:30:00');
    } finally {
      if (fs.existsSync(gpxFilePath)) fs.unlinkSync(gpxFilePath);
      db.db.prepare('DELETE FROM events WHERE id = ?').run(evId);
    }
  });

  await t.test('teardown', async () => {
    const { eventId } = t.context;
    db.db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
  });
});
