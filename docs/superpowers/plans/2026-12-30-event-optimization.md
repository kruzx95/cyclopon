# Optimasi Bertahap Event Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menurunkan beban origin/aset dan fallback polling untuk penonton Live Map, serta mengamankan konfigurasi operasional produksi sebelum event 17 Januari 2027.

**Architecture:** Tiga paket berurutan. Paket A mengubah kebijakan cache aset, Service Worker, dan memindahkan Leaflet ke domain sendiri. Paket B menambah validasi konfigurasi produksi, healthcheck database, limit container, dan rotasi log. Paket C merampingkan `positions/latest` dengan ETag/304 dan invalidasi ingest, menjadwalkan render leaderboard per frame, serta menambah alat profiling query.

**Tech Stack:** Node.js 22, Express 5, better-sqlite3, Service Worker, Docker Compose, Caddy, Node test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-30-event-optimization-design.md`

## Global Constraints

- Jangan mengubah skema database, format payload WebSocket, atau perilaku Traccar Client/PWA sebelum event.
- Limit container baru (`1536m` app/Traccar, `384m` Caddy) hanya dideploy setelah VPS 8 vCPU / 16 GB aktif; jangan diterapkan di VPS 2 GB.
- Aset berversi (`?v=`) memakai `public, max-age=31536000, immutable`; `sw.js`, HTML, dan `/gpx/*` tetap `no-cache`.
- Service Worker tidak boleh mencegat request cross-origin (tile peta, Google Fonts, Google Analytics).
- `SESSION_SECRET` dan `ADMIN_PASSWORD` wajib valid di production; `TRACCAR_PASS` default hanya menghasilkan peringatan.
- Semua perubahan diuji dengan `node --test` targeted + `node --check`; jangan menjalankan load test terhadap event asli.

## Review Focus

1. **PWA lama setelah deploy**: browser dengan cache Service Worker lama harus mengambil aset versi baru tanpa error deklarasi ganda; cache lama terhapus saat activate.
2. **Event ber-PIN pada `/positions/latest`**: request tanpa PIN sah tetap 403 sebelum 304; respons 304 tidak boleh membocorkan data event terkunci.
3. **Aset Leaflet self-host**: semua gambar marker/layer yang direferensikan CSS harus ada di path relatif yang benar dan CSP tidak memblokir tile/font yang masih eksternal.
4. **Startup production dengan `.env` salah**: server harus gagal jelas saat secret/admin password hilang/lemah, tetapi import modul untuk test/dev dan mode non-production tetap berjalan.
5. **Polling bersamaan dengan ingest Traccar**: invalidasi cache dilakukan setelah batch tersimpan, satu kali per event, dan data baru terlihat pada poll berikutnya tanpa menunggu TTL habis.

---

### Task 1: Kebijakan cache HTTP aset berversi

**Files:**
- Modify: `server.js`
- Modify: `docker/caddy/Caddyfile`
- Test: `tests/asset-cache.test.js`

**Interfaces:**
- Consumes: middleware `express.static(path.join(__dirname, 'public'), ...)` di `server.js`.
- Produces: header `Cache-Control: public, max-age=31536000, immutable` untuk `/js/**` dan `/css/**` yang punya query `v`; `no-cache` untuk aset tanpa `v`, `sw.js`, HTML, `/gpx/*`.

- [ ] **Step 1: Tulis test gagal**

Buat `tests/asset-cache.test.js` yang membuat event uji + file GPX sementara, menjalankan `http.createServer(app)` di port dinamis, lalu assert:

```js
assert.match(versionedJs.headers.get('cache-control'), /max-age=31536000/);
assert.match(versionedJs.headers.get('cache-control'), /immutable/);
assert.equal(unversionedJs.headers.get('cache-control'), 'no-cache');
assert.equal(sw.headers.get('cache-control'), 'no-cache');
assert.equal(html.headers.get('cache-control'), 'no-cache');
assert.equal(gpx.headers.get('cache-control'), 'no-cache');
```

Gunakan `/js/app.js?v=192`, `/css/global.css?v=124`, `/js/app.js`, `/sw.js`, `/`, `/gpx/${testEventId}.gpx`, dan `/js/libs/qrcode.min.js?v=1` (harus immutable). Cleanup event dan file GPX di teardown.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/asset-cache.test.js`
Expected: FAIL karena aset berversi masih `no-cache`.

- [ ] **Step 3: Implementasi header cache di `server.js`**

Di `setHeaders` static handler, baca `res.req?.query?.v`; tentukan `isVersioned = typeof v === 'string' && v.trim() !== ''`. Untuk file `.css`/`.js` (kecuali `sw.js`) yang `isVersioned`, set `Cache-Control: public, max-age=31536000, immutable`. Pertahankan aturan lama untuk HTML, `sw.js`, `gpx`, dan aset non-versioned (`no-cache`), serta ikon/gambar existing (`public, max-age=3600, must-revalidate`).

Di `docker/caddy/Caddyfile`, pisahkan rule vendor dan ikon:

```caddy
@vendor path /js/libs/*
header @vendor Cache-Control "public, max-age=31536000, immutable"

@icons path /icons/*
header @icons Cache-Control "public, max-age=86400, stale-while-revalidate=604800"
```

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `node --test tests/asset-cache.test.js tests/security.test.js`
Expected: PASS (test security lama untuk URL tanpa query tetap valid).

- [ ] **Step 5: Commit**

```bash
git add server.js docker/caddy/Caddyfile tests/asset-cache.test.js
git commit -m "perf(assets): cache versioned js and css as immutable"
```

---

### Task 2: Self-host Leaflet dan markercluster

**Files:**
- Create: `public/js/libs/leaflet/leaflet.js`
- Create: `public/js/libs/leaflet/leaflet.css`
- Create: `public/js/libs/leaflet/images/marker-icon.png`
- Create: `public/js/libs/leaflet/images/marker-icon-2x.png`
- Create: `public/js/libs/leaflet/images/marker-shadow.png`
- Create: `public/js/libs/leaflet/images/layers.png`
- Create: `public/js/libs/leaflet/images/layers-2x.png`
- Create: `public/js/libs/leaflet.markercluster/leaflet.markercluster.js`
- Create: `public/js/libs/leaflet.markercluster/MarkerCluster.css`
- Create: `public/js/libs/leaflet.markercluster/MarkerCluster.Default.css`
- Modify: `public/js/pages/live-map.js`
- Modify: `server.js`
- Test: `tests/asset-cache.test.js`

**Interfaces:**
- Consumes: `loadScripts([...])` dan `loadCss(url)` di `live-map.js`.
- Produces: URL lokal `/js/libs/leaflet/leaflet.js?v=1`, `/js/libs/leaflet.markercluster/leaflet.markercluster.js?v=1`, tiga CSS lokal dengan `?v=1`; CSP tanpa `https://unpkg.com`.

- [ ] **Step 1: Tambah test gagal**

Di `tests/asset-cache.test.js` tambah test:

```js
const leafletRes = await fetch(`${baseUrl}/js/libs/leaflet/leaflet.js?v=1`);
assert.equal(leafletRes.status, 200);
assert.match(await leafletRes.text(), /Leaflet/);
for (const p of [
  '/js/libs/leaflet/leaflet.css?v=1',
  '/js/libs/leaflet/images/marker-icon.png',
  '/js/libs/leaflet/images/marker-shadow.png',
  '/js/libs/leaflet.markercluster/leaflet.markercluster.js?v=1',
  '/js/libs/leaflet.markercluster/MarkerCluster.css?v=1',
  '/js/libs/leaflet.markercluster/MarkerCluster.Default.css?v=1'
]) {
  assert.equal((await fetch(`${baseUrl}${p}`)).status, 200, p);
}
const csp = (await fetch(`${baseUrl}/api/health`)).headers.get('content-security-policy');
assert.equal(csp.includes('unpkg.com'), false);
const src = fs.readFileSync('public/js/pages/live-map.js', 'utf8');
assert.equal(src.includes('unpkg.com'), false);
```

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/asset-cache.test.js`
Expected: FAIL karena file belum ada dan CSP masih mengizinkan `unpkg.com`.

- [ ] **Step 3: Vendor library dan ubah loader**

Unduh/salin file dari paket Leaflet 1.9.4 dan leaflet.markercluster 1.5.3 (termasuk lisensi asli) ke path di atas. Pastikan `leaflet.css` tetap memakai referensi relatif `images/...`.

Di `live-map.js`, ganti `loadScripts` menjadi:

```js
await loadScripts([
  '/js/libs/leaflet/leaflet.js?v=1',
  '/js/libs/leaflet.markercluster/leaflet.markercluster.js?v=1',
  '/js/lib/gpx-utils.js?v=9'
]);
```

Ganti tiga `loadCss('https://unpkg.com/...')` menjadi:

```js
loadCss('/js/libs/leaflet/leaflet.css?v=1');
loadCss('/js/libs/leaflet.markercluster/MarkerCluster.css?v=1');
loadCss('/js/libs/leaflet.markercluster/MarkerCluster.Default.css?v=1');
```

Hapus `https://unpkg.com` dari `script-src`, `style-src`, dan `connect-src` CSP di `server.js`. Bump `live-map.js?v=126` menjadi `?v=127` di `public/js/app.js`, dan `app.js?v=192` menjadi `?v=193` di `public/index.html`.

- [ ] **Step 4: Jalankan test dan smoke check**

Run: `node --test tests/asset-cache.test.js tests/security.test.js tests/live-map-helpers.test.js`
Expected: PASS.

Smoke lokal: buka `/watch/<event uji>`, pastikan tile peta, marker, clustering, dan panel elevasi tampil tanpa error 404 aset.

- [ ] **Step 5: Commit**

```bash
git add public/js/libs/leaflet public/js/libs/leaflet.markercluster public/js/pages/live-map.js public/js/app.js public/index.html server.js tests/asset-cache.test.js
git commit -m "perf(live-map): self-host leaflet and markercluster"
```

---

### Task 3: Service Worker minimal dan cache-first aset berversi

**Files:**
- Modify: `public/sw.js`
- Modify: `tests/security.test.js`
- Test: `tests/service-worker.test.js`

**Interfaces:**
- Consumes: request URL query `v` untuk aset lokal.
- Produces: `SHELL_ASSETS` hanya `/index.html`, `manifest.json`, dan ikon utama; handler fetch: same-origin saja, navigasi network-first, aset `.js/.css` dengan `v` cache-first, aset lokal lain network-first, `/api/*` network-only, `/gpx/*` & `/uploads/*` network-first, cross-origin diabaikan.

- [ ] **Step 1: Tulis test gagal**

Buat `tests/service-worker.test.js` yang membaca `public/sw.js` dan assert:

```js
assert.match(swSrc, /url\.origin\s*!==\s*self\.location\.origin/);
assert.match(swSrc, /searchParams\.has\('v'\)/);
assert.equal(swSrc.includes('url.hostname !== self.location.hostname'), false);
const shellBlock = swSrc.match(/const SHELL_ASSETS = \[[\s\S]*?\];/)[0];
assert.equal(shellBlock.includes('admin-event.js'), false);
assert.equal(shellBlock.includes('html2canvas.min.js'), false);
assert.equal(shellBlock.includes('/index.html'), true);
assert.equal(shellBlock.includes('/manifest.json'), true);
assert.match(swSrc, /caches\.keys\(\)/);
assert.match(swSrc, /caches\.delete\(/);
```

Di `tests/security.test.js`, hapus assertion lama `assert.match(swSrc, /cache:\s*'no-cache'/)` dan ganti dengan assertion bahwa SW memuat `SHELL_ASSETS` minimal.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/service-worker.test.js tests/security.test.js`
Expected: FAIL pada SW lama.

- [ ] **Step 3: Implementasi ulang fetch handler `public/sw.js`**

Perkecil `SHELL_ASSETS` ke `/index.html`, `/manifest.json`, dan ikon utama (`cyclopon-mark.svg`, `app-icon-192.png`, `app-icon-512.png`, `apple-touch-icon.png`).

Ganti handler `fetch`:

```js
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // /api network-only + offline JSON 503; /gpx network-first + delete cache on non-ok;
  // /uploads network-first; navigation network-first fallback /index.html;
  // .js/.css dengan searchParams.has('v') => cache-first simpan response ok;
  // aset lokal lain network-first fallback cache; selain itu return.
});
```

Pertahankan notificationclick dan pembersihan cache lama. Bump `CACHE_NAME` satu angka (atau biarkan deploy runner melakukannya saat deploy; minimal naikkan saat task ini).

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `node --test tests/service-worker.test.js tests/security.test.js tests/asset-cache.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/sw.js tests/security.test.js tests/service-worker.test.js
git commit -m "perf(pwa): cache versioned assets first and trim precache"
```

---

### Task 4: Validasi konfigurasi production

**Files:**
- Create: `lib/runtime-config.js`
- Modify: `server.js`
- Test: `tests/runtime-config.test.js`

**Interfaces:**
- Produces: `validateProductionConfig(env = process.env) -> { errors: string[], warnings: string[] }`.
- Consumes: dipanggil di blok `if (require.main === module)` sebelum `httpServer.listen` hanya saat `NODE_ENV === 'production'`.

- [ ] **Step 1: Tulis test gagal**

`tests/runtime-config.test.js`:

```js
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateProductionConfig } = require('../lib/runtime-config');

test('production config validation', () => {
  assert.ok(validateProductionConfig({ SESSION_SECRET: '', ADMIN_PASSWORD: 'x' }).errors.length > 0);
  assert.ok(validateProductionConfig({ SESSION_SECRET: 'change_this_to_a_random_32char_secret', ADMIN_PASSWORD: 'x' }).errors.length > 0);
  assert.ok(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'ganti_dengan_password_admin_yang_sangat_kuat' }).errors.length > 0);
  assert.equal(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'x', TRACCAR_PASS: 'admin' }).errors.length, 0);
  assert.equal(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'x', TRACCAR_PASS: 'admin' }).warnings.length, 1);
  assert.equal(validateProductionConfig({ SESSION_SECRET: 'a'.repeat(32), ADMIN_PASSWORD: 'x', TRACCAR_PASS: 'rahasia' }).warnings.length, 0);
});

test('production startup refuses weak env before listening', () => {
  const res = spawnSync(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: '', ADMIN_PASSWORD: 'x', PORT: '0' },
    encoding: 'utf8',
    timeout: 5000
  });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /Runtime Config/);
});
```

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/runtime-config.test.js`
Expected: FAIL karena modul belum ada.

- [ ] **Step 3: Implementasi validator dan guard startup**

`lib/runtime-config.js` memakai daftar secret lemah yang sama dengan `lib/admin-auth.js` (`cyclopon_secret_dev_2026_x8f9a2`, `change_this_to_a_random_32char_secret`, `change_this_to_random_32char_string`). Error untuk `SESSION_SECRET` kosong/lemah dan `ADMIN_PASSWORD` kosong/placeholder `.env.example`; warning untuk `TRACCAR_PASS` kosong/`admin`/`changeme`.

Di `server.js`, di dalam `if (require.main === module)` dan sebelum `listen`, saat `NODE_ENV === 'production'`:

```js
const { validateProductionConfig } = require('./lib/runtime-config');
const { errors, warnings } = validateProductionConfig(process.env);
warnings.forEach(w => console.warn(`[Runtime Config] ${w}`));
if (errors.length) {
  errors.forEach(e => console.error(`[Runtime Config] ${e}`));
  process.exit(1);
}
```

Jangan jalankan validasi saat modul di-import test (`require('../server')`) atau di mode non-production.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `node --test tests/runtime-config.test.js tests/security.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/runtime-config.js server.js tests/runtime-config.test.js
git commit -m "feat(ops): fail fast on unsafe production secrets"
```

---

### Task 5: Healthcheck membaca database

**Files:**
- Create: `lib/health-check.js`
- Modify: `server.js`
- Test: `tests/health-check.test.js`

**Interfaces:**
- Produces: `checkDatabase(db) -> boolean`, membaca `sqlite_master` dan tabel `events`.
- Endpoint: `GET /api/health` → 200 `{ status: 'ok', db: 'ok', time, uptimeSec }` atau 503 `{ status: 'error', db: 'error' }`.

- [ ] **Step 1: Tulis test gagal**

`tests/health-check.test.js`:

```js
const Database = require('better-sqlite3');
const { checkDatabase } = require('../lib/health-check');

test('checkDatabase reads schema and events table', () => {
  const db = new Database(':memory:');
  assert.equal(checkDatabase(db), false);
  db.exec('CREATE TABLE events (id INTEGER PRIMARY KEY)');
  assert.equal(checkDatabase(db), true);
  db.close();
  assert.equal(checkDatabase(db), false);
});
```

Tambah test endpoint di file yang sama: buat server `http.createServer(app)` di port dinamis, `fetch('/api/health')`, assert status 200 dan `body.db === 'ok'`, `typeof body.uptimeSec === 'number'`.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/health-check.test.js`
Expected: FAIL karena modul/endpoint belum diperbarui.

- [ ] **Step 3: Implementasi**

Buat `lib/health-check.js`:

```js
function checkDatabase(db) {
  try {
    db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get();
    db.prepare('SELECT 1 FROM events LIMIT 1').get();
    return true;
  } catch {
    return false;
  }
}
module.exports = { checkDatabase };
```

Di `server.js`, route `/api/health` memakai `checkDatabase(db.db)`, membentuk payload di atas, dan mengembalikan status 503 saat gagal.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `node --test tests/health-check.test.js tests/security.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/health-check.js server.js tests/health-check.test.js
git commit -m "feat(ops): verify sqlite schema in healthcheck"
```

---

### Task 6: Limit container, rotasi log, dan dokumentasi event

**Files:**
- Modify: `docker-compose.prod.yml`
- Modify: `docker/traccar/traccar.xml`
- Modify: `EVENT-JANUARI-2027.md`
- Test: `tests/ops-config.test.js`

**Interfaces:**
- Compose: `mem_limit` app 1536m, Traccar 1536m, Caddy 384m; `NODE_OPTIONS=--max-old-space-size=1024`; `JAVA_TOOL_OPTIONS=-Xms128m -Xmx1024m`; logging json-file `max-size: "10m"`, `max-file: "3"` di ketiga service.
- Traccar: `logger.console` true; hapus `logger.file` agar log keluar ke stdout Docker.

- [ ] **Step 1: Tulis test gagal**

`tests/ops-config.test.js` membaca file dan assert: `mem_limit: 1536m`, `NODE_OPTIONS=--max-old-space-size=1024`, `JAVA_TOOL_OPTIONS=-Xms128m -Xmx1024m`, `max-size: "10m"`, `max-file: "3"`; `traccar.xml` memuat `logger.console` `true` dan tidak memuat `logger.file`; `EVENT-JANUARI-2027.md` memuat `16 GB` dan batas container baru.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/ops-config.test.js`
Expected: FAIL.

- [ ] **Step 3: Implementasi konfigurasi**

Update `docker-compose.prod.yml` sesuai nilai di atas. Tambahkan blok yang sama di tiap service:

```yaml
logging:
  driver: json-file
  options:
    max-size: "10m"
    max-file: "3"
```

Di `docker/traccar/traccar.xml`, ganti entri `logger.file` dengan `<entry key='logger.console'>true</entry>` (pertahankan `logger.level`). Update `EVENT-JANUARI-2027.md`: target limit RAM baru, ambang monitoring untuk VPS 16 GB, dan catatan bahwa perubahan limit RAM baru hanya untuk VPS baru.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `node --test tests/ops-config.test.js`
Expected: PASS. Jika Docker tersedia, jalankan `docker compose -f docker-compose.prod.yml config` dan pastikan valid.

- [ ] **Step 5: Commit**

```bash
git add docker-compose.prod.yml docker/traccar/traccar.xml EVENT-JANUARI-2027.md tests/ops-config.test.js
git commit -m "chore(ops): raise container limits and rotate logs"
```

---

### Task 7: `positions/latest` ramping, ETag/304, dan invalidasi ingest Traccar

**Files:**
- Modify: `routes/history.js`
- Modify: `lib/traccar-ws-proxy.js`
- Test: `tests/positions-latest-cache.test.js`

**Interfaces:**
- Cache entry: `{ timestamp, json, etag, data }`.
- Field respons: `rider_id`, `latitude`, `longitude`, `recorded_at`, `moved_m`, `is_idle`, `max_distance_km`, `has_passed_start`, `is_finished`, `finish_time`.
- Export baru dari `lib/traccar-ws-proxy.js`: `processTraccarIngestion` untuk test langsung (sudah ada sebagai fungsi internal).
- `routes/history.js` sudah mengekspor `router.invalidateLatestPositionsCache`.

- [ ] **Step 1: Tulis test gagal**

Buat `tests/positions-latest-cache.test.js` dengan setup event, rider, dan server port dinamis. Test:
1. POST posisi via `/api/events/:id/history`; GET `/positions/latest`, simpan `etag = res.headers.get('etag')`; assert field hanya daftar di atas dan tidak ada `speed`/`accuracy`/`rider_bib`/`created_at`.
2. GET kedua dengan header `If-None-Match: etag` → status `304`, body kosong.
3. POST posisi baru; GET dengan etag lama → status `200`, etag berubah, koordinat baru.
4. Event dengan `access_pin`: GET `If-None-Match` tanpa PIN tetap `403`, dengan PIN benar `200`.
5. Panggil `processTraccarIngestion(JSON.stringify({ positions: [{ rider_id, event_id, deviceId, latitude, longitude, fixTime: new Date().toISOString() }] }))` setelah cache terisi, lalu GET tanpa etag → koordinat dari ingest Traccar langsung terlihat (tidak menunggu TTL 2 detik).

Cleanup event dan file sementara di teardown.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/positions-latest-cache.test.js`
Expected: FAIL (payload masih lebar, belum ada ETag/304, cache belum invalid dari Traccar).

- [ ] **Step 3: Implementasi**

Di `routes/history.js`:
- Tambah `const crypto = require('crypto');`.
- Query cukup ambil `h.rider_id, h.latitude, h.longitude, h.recorded_at, h.moved_m, h.is_idle, h.distance_km` + `agg.max_distance_km` (tidak perlu join riders).
- Saat cache hit: set `ETag` dan `Cache-Control: no-cache`; jika `req.headers['if-none-match'] === cached.etag` balas `res.status(304).end()`, else `res.type('application/json').send(cached.json)`.
- Saat cache miss: buat array `enriched` dengan field final di atas, `const json = JSON.stringify(enriched)`, `etag = '"' + sha256(json).slice(0,32) + '"'`, simpan `{ timestamp: now, json, etag, data: enriched }`, set header `ETag` + `Cache-Control: no-cache`, kirim `json`.
- Pastikan middleware `requireEventAccessForHistory` tetap berjalan sebelum pengecekan cache.

Di `lib/traccar-ws-proxy.js`:
- Di `processTraccarIngestion`, kumpulkan `const touchedEventIds = new Set()` dan tambahkan `rider.event_id` setelah `db.recordPositionHistory.run(...)` berhasil.
- Setelah loop selesai, untuk tiap id panggil `require('../routes/history').invalidateLatestPositionsCache(id)` dalam try/catch (pola lazy require sama seperti `routes/osmand.js`).
- Tambahkan `processTraccarIngestion` ke `module.exports`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `node --test tests/positions-latest-cache.test.js tests/history.test.js tests/scale-optimizations.test.js tests/telemetry-ingest.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add routes/history.js lib/traccar-ws-proxy.js tests/positions-latest-cache.test.js
git commit -m "perf(history): slim latest payload with etag and ingest invalidation"
```

---

### Task 8: Batch render leaderboard Live Map

**Files:**
- Modify: `public/js/pages/live-map.js`
- Modify: `public/js/app.js`
- Modify: `public/index.html`
- Test: `tests/live-map-batch-render.test.js`

**Interfaces:**
- Produces: `scheduleLeaderboardUpdate()` yang memanggil `updateLeaderboard()` sekali per animation frame (fallback `setTimeout(cb, 16)`).
- `updateRiderPosition()` memanggil `scheduleLeaderboardUpdate()`, bukan `updateLeaderboard()` langsung.

- [ ] **Step 1: Tulis test gagal**

`tests/live-map-batch-render.test.js` membaca `public/js/pages/live-map.js`:

```js
assert.match(src, /function scheduleLeaderboardUpdate\s*\(/);
assert.match(src, /requestAnimationFrame/);
const start = src.indexOf('function updateRiderPosition(');
const rest = src.slice(start + 1);
const nextFn = rest.indexOf('\n  function ');
const body = rest.slice(0, nextFn === -1 ? undefined : nextFn);
assert.match(body, /scheduleLeaderboardUpdate\(\)/);
assert.equal(body.includes('updateLeaderboard();'), false);
```

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/live-map-batch-render.test.js`
Expected: FAIL.

- [ ] **Step 3: Implementasi**

Di dekat definisi `updateLeaderboard()`, tambah:

```js
let leaderboardRafId = null;
function scheduleLeaderboardUpdate() {
  if (leaderboardRafId !== null) return;
  const raf = typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : (cb) => setTimeout(cb, 16);
  leaderboardRafId = raf(() => {
    leaderboardRafId = null;
    if (isLiveMapMounted) updateLeaderboard();
  });
}
```

Ganti pemanggilan `updateLeaderboard();` di akhir `updateRiderPosition()` dengan `scheduleLeaderboardUpdate();`. Biarkan pemanggilan langsung dari handler aksi (sort, tombol, modal) dan ekspor canvas tetap sinkron. Di blok update in-place baris checkpoint, simpan string HTML ke variabel dan hanya set `cpRow.innerHTML` jika berbeda dari `cpRow.dataset.cpHtml`.

Bump `live-map.js?v=127` → `?v=128` di `public/js/app.js`, dan `app.js?v=193` → `?v=194` di `public/index.html`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `node --test tests/live-map-batch-render.test.js tests/live-map-helpers.test.js tests/security.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/pages/live-map.js public/js/app.js public/index.html tests/live-map-batch-render.test.js
git commit -m "perf(live-map): coalesce leaderboard renders per frame"
```

---

### Task 9: Profiling query results dan Virtual COT

**Files:**
- Modify: `db/database.js`
- Modify: `routes/results.js`
- Create: `scripts/profile-queries.js`
- Test: `tests/positions-latest-cache.test.js` (tidak berubah) dan verifikasi manual skrip.

**Interfaces:**
- `db/database.js` memakai `process.env.DB_PATH || path.join(dbDir, 'cyclopon.db')`.
- `routes/results.js` mengekspor tambahan `module.exports.calculateEventResults = calculateEventResults`.
- Script: `node scripts/profile-queries.js` membuat DB sementara, 50 rider × 12 jam interval 45 detik, mencetak JSON berisi `resultsMs`, `virtualCotMs`, `maxEventLoopLagMs`, lalu menghapus DB/GPX sementara dan exit 0.

- [ ] **Step 1: Tambah test env DB_PATH**

Di `tests/runtime-config.test.js` tidak tepat; buat `tests/db-path.test.js`:

```js
const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawnSync } = require('child_process');

test('DB_PATH isolates database file', () => {
  const tmp = path.join(os.tmpdir(), `cyclopon-dbpath-${Date.now()}.db`);
  const res = spawnSync(process.execPath, ['-e', "const db=require('./db/database'); console.log(db.db.name)"], {
    env: { ...process.env, DB_PATH: tmp },
    encoding: 'utf8'
  });
  assert.equal(res.status, 0);
  assert.ok(res.stdout.includes(tmp));
  for (const ext of ['', '-wal', '-shm']) { try { fs.unlinkSync(tmp + ext); } catch {} }
});
```

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `node --test tests/db-path.test.js`
Expected: FAIL karena DB_PATH diabaikan.

- [ ] **Step 3: Implementasi DB_PATH, export, dan skrip profiling**

Di `db/database.js`, gunakan `const dbPath = process.env.DB_PATH || path.join(dbDir, 'cyclopon.db'); const db = new Database(dbPath);`. Pastikan direktori parent `path.dirname(dbPath)` dibuat bila belum ada.

Di `routes/results.js`, tambah `module.exports.calculateEventResults = calculateEventResults;` di akhir file.

Buat `scripts/profile-queries.js`:
- Set `DB_PATH` ke file sementara di `os.tmpdir()` sebelum `require('../db/database')`.
- Buat event + 50 rider; set konfigurasi COT (`cot_mode='live'`, `cot_start_time='00:00'`, `cot_start_ms=Date.now()-3600000`, `cot_pace=15`, `distance_km=150`); tulis GPX sementara `public/gpx/<eventId>.gpx` dengan beberapa titik; hapus di `finally`.
- Insert 50 × 960 titik (12 jam / 45 detik) dalam satu transaksi dengan `distance_km` bertambah dan `recorded_at` tersebar.
- Ukur dengan `performance.now()`: panggil `calculateEventResults(eventId)` 3× dan `virtualCot.evaluateVirtualCot(eventId, { force: true })` 3×, sambil memasang timer 10ms untuk menghitung `maxEventLoopLagMs`.
- Cetak JSON `{ riders: 50, points: 48000, resultsMs: { median, max }, virtualCotMs: { median, max }, maxEventLoopLagMs }`.
- Hapus file DB sementara (`db.close()` lalu unlink file + `-wal`/`-shm`) dan GPX sementara.

- [ ] **Step 4: Jalankan test dan skrip**

Run: `node --test tests/db-path.test.js tests/results.test.js`
Expected: PASS.

Run: `node scripts/profile-queries.js`
Expected: exit 0 dan mencetak JSON. Catat hasil. Jika median `resultsMs` > 50 ms atau `maxEventLoopLagMs` > 100 ms, laporkan hasil untuk tugas optimasi terpisah dan jangan ubah skema DB di plan ini.

- [ ] **Step 5: Commit**

```bash
git add db/database.js routes/results.js scripts/profile-queries.js tests/db-path.test.js
git commit -m "test(perf): add isolated query profiling for results and virtual cot"
```

---

## Final Verification & Rollout

- [ ] **Jalankan seluruh test terkait**:
  `node --test tests/asset-cache.test.js tests/service-worker.test.js tests/runtime-config.test.js tests/health-check.test.js tests/ops-config.test.js tests/positions-latest-cache.test.js tests/live-map-batch-render.test.js tests/db-path.test.js tests/security.test.js tests/history.test.js tests/results.test.js tests/live-map-helpers.test.js tests/scale-optimizations.test.js`
- [ ] **Cek syntax** file JS yang berubah dengan `node --check`.
- [ ] **Smoke browser lokal**: `/watch/<event uji>` memuat peta, route, marker, leaderboard, replay; DevTools Network menunjukkan aset berversi dari cache/immutable, tanpa request `unpkg.com`.
- [ ] **Load test before/after** untuk Paket A dan C di VPS produksi/event uji terpisah (jam sepi, backup dulu, generator dari luar): jalankan `npm run loadtest -- --url ... --event <id> --pin <pin> --label before-<paket> --mode ws` lalu setelah deploy `--label after-<paket>`, lanjut mode polling di tahap terpisah. Catat hasil.
- [ ] **Deploy berurutan**: A → C boleh sebelum upgrade VPS; Paket B baru setelah VPS 16 GB aktif dan `.env` (`SESSION_SECRET`, `ADMIN_PASSWORD`, `TRACCAR_PASS`) siap. Setelah deploy, cek `curl https://<domain>/api/health` mengembalikan `db: "ok"`.
- [ ] **Validasi Cloudflare**: satu putaran load test via domain oranye, pastikan aset statis kena cache edge dan WebSocket/polling tidak diblokir.
