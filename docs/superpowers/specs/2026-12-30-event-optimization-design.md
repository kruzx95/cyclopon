# Optimasi Bertahap CycloPon Sebelum Event 17 Januari 2027

Status: draft untuk approval
Tanggal: 2026-12-30

## Intent dan alasan

Event ALA ALA ULTRA 17 Januari 2027 memakai 50 rider dan jumlah penonton Live Map yang belum diketahui. Audit menemukan arsitektur inti sudah cukup untuk ingest 50 rider, tetapi beban terbesar ada pada distribusi aset ke penonton, fallback polling saat WebSocket bermasalah, dan kesiapan operasional VPS (limit container, log, secret, healthcheck). Tujuannya memperbaiki titik-titik itu secara bertahap dengan risiko regresi kecil sebelum event.

## Goals

- Menurunkan beban origin dan waktu muat pertama Live Map untuk ribuan penonton.
- Menghilangkan ketergantungan Live Map pada CDN pihak ketiga (Leaflet dan plugin-nya).
- Membuat konfigurasi produksi lebih aman dan terukur: limit container sesuai VPS baru, rotasi log Docker, validasi secret saat startup, healthcheck yang memeriksa database.
- Menurunkan bandwidth dan pekerjaan server pada fallback polling, serta mengurangi render ulang leaderboard per posisi.
- Memverifikasi dampak tiap paket dengan test targeted dan `scripts/loadtest-viewers.js`.

## Non-goals (ditunda setelah event)

- Refactor skema database, agregat inkremental results, atau migrasi berversi.
- Indeks klien WebSocket per event dan helper cache LRU global.
- Self-host Google Fonts, konversi massal gambar ke WebP/AVIF, dan code-splitting besar `live-map.js`/`admin-*.js`.
- CI/CD workflow dan perbaikan `scripts/deploy-runner.js` yang auto-commit.
- Menghapus duplikasi fungsi haversine di seluruh repo.

## Anti-goals

- Jangan mengubah skema DB, format payload WebSocket, atau perilaku publik yang sudah dipakai Traccar Client/PWA sebelum event.
- Jangan menaikkan limit container baru sebelum VPS 8 vCPU / 16 GB aktif; total limit baru melebihi RAM 2 GB paket lama.
- Jangan menurunkan keamanan (PIN event, CSP, validasi upload) demi caching atau kecepatan.

## Constraints

- Produksi berjalan lewat `npm run deploy:vps` yang auto-commit, push master, lalu rebuild container di VPS.
- Test security yang ada saat ini menegaskan `no-cache` untuk JS/CSS dan SW network-first (`tests/security.test.js`); test ini harus diperbarui seiring kebijakan caching baru.
- Asset versi dikelola manual via query `?v=` di `public/index.html` dan `public/js/app.js`; SW cache di-bump otomatis oleh deploy runner.
- Semua perubahan harus dapat diuji tanpa merusak data event asli; load test memakai event uji terpisah.

## Approaches yang dipertimbangkan

1. **Semua Prioritas 1 sekaligus** (cache, SW, self-host Leaflet, WS fan-out, LRU cache, query agregat, CI). Paling menyeluruh, tetapi diff besar dan risiko regresi tinggi sebelum event.
2. **Bertahap per paket A → B → C (dipilih)**. Tiap paket dapat diuji, diukur, dan di-deploy sendiri; perubahan berisiko tinggi ditunda.
3. **Minimal darurat** (hanya limit/log/secret/healthcheck + cache aset/SW). Cepat, tetapi fallback polling dan render leaderboard tetap berat.

Dipilih opsi 2 karena memberi dampak terbesar dengan risiko yang dapat dikendalikan.

## Keadaan saat ini (bukti audit)

- `server.js` memberi `Cache-Control: no-cache` untuk CSS/JS non-vendor; `public/sw.js` memakai network-first `fetch(request, { cache: 'no-cache' })` untuk aset aplikasi dan mem-precache banyak halaman admin/gambar.
- `public/js/pages/live-map.js` memuat Leaflet 1.9.4, leaflet.markercluster 1.5.3, dan CSS-nya dari `unpkg.com`; CSP `script-src`/`style-src`/`connect-src` mengizinkan `https://unpkg.com`.
- `docker-compose.prod.yml` memakai `mem_limit` 384m (app), 700m (Traccar, `-Xmx512m`), 192m (Caddy), tanpa konfigurasi `logging`.
- `lib/admin-auth.js` memakai secret acak sementara di production jika `SESSION_SECRET` kosong/lemah sehingga sesi admin hilang saat restart. Compose punya fallback `TRACCAR_PASS=admin`.
- `/api/health` hanya mengembalikan `{ status: 'ok' }` tanpa cek database.
- `routes/history.js` `GET /events/:id/positions/latest` mengembalikan `h.*` + kolom join + perhitungan start/finish; cache 2 detik menyimpan array objek lalu `res.json` men-serialisasi ulang tiap request. Ingest Traccar via `lib/traccar-ws-proxy.js` tidak menginvalidasi `latestPositionsCache`.
- `updateRiderPosition()` di `live-map.js` memanggil `updateLeaderboard()` untuk setiap posisi rider; `updateLeaderboard()` memindai semua rider dan query banyak node DOM.
- `routes/results.js` menghitung hasil dengan iterasi seluruh `position_history` sejak hari-H (cache 2 detik); perlu diukur apakah memblokir event loop pada volume event besar.

## Design

### Paket A — Cache aset, Service Worker minimal, self-host Leaflet

**1. Kebijakan cache HTTP (`server.js`, Caddyfile)**
- Aset lokal `/js/**` dan `/css/**` yang memiliki query `v` (mis. `app.js?v=192`) diberi `Cache-Control: public, max-age=31536000, immutable`.
- Aset tanpa `v` tetap `no-cache`; `sw.js`, `index.html`, dan `/gpx/*` tetap `no-cache`.
- `/js/libs/*` (termasuk Leaflet self-host) memakai cache immutable jangka panjang; `/icons/*` tetap cache sedang. Caddyfile disesuaikan agar tidak menimpa header immutable aset berversi.
- `server.js` tetap memakai ETag sebagai fallback untuk aset tanpa versi.

**2. Service Worker (`public/sw.js`)**
- `SHELL_ASSETS` diperkecil menjadi shell offline minimum: `/index.html` (atau `/`), ikon utama, dan `manifest.json`. Halaman admin, `html2canvas`, `jsqr`, gambar panduan, dan seluruh halaman publik tidak di-precache.
- Strategi fetch:
  - request navigasi (`mode === 'navigate'`): network-first, fallback `/index.html`;
  - aset lokal `/js/**` atau `/css/**` dengan query `v`: cache-first, simpan hasil network;
  - aset lokal lain (tanpa `v`): network-first dengan fallback cache;
  - `/api/*`: network-only;
  - `/gpx/*`, `/uploads/*`: network-first dengan fallback cache (perilaku sekarang dipertahankan);
  - request cross-origin (tile peta, Google Fonts, Google Analytics/Tag Manager): tidak dicegat sama sekali; browser/Leaflet memakai cache HTTP standarnya. Tile peta tidak boleh disimpan SW karena jumlahnya besar, cepat basi, dan mengikuti aturan penggunaan tile masing-masing penyedia.
- CACHE_NAME tetap di-bump otomatis oleh deploy runner; cache lama dihapus saat activate.

**3. Self-host Leaflet**
- Salin Leaflet 1.9.4 (`leaflet.js`, `leaflet.css`, gambar marker/layer) dan leaflet.markercluster 1.5.3 (`leaflet.markercluster.js`, CSS) ke bawah `public/js/libs/` dan `public/css/` dengan lisensi asli.
- `live-map.js` memuat semua library tersebut dari domain sendiri dengan query versi (mis. `?v=1`); tidak ada lagi URL `unpkg.com`.
- CSP di `server.js` menghapus `https://unpkg.com` dari `script-src`, `style-src`, dan `connect-src`; host tile peta dan font tetap diizinkan.

**4. Test/verifikasi**
- Perbarui `tests/security.test.js` untuk ekspektasi cache baru dan pola SW baru.
- Tambah test yang memastikan: aset berversi `immutable`, aset tanpa versi/`sw.js`/HTML/GPX `no-cache`, CSP tidak memuat `unpkg.com`, dan `live-map.js` tidak memuat URL `unpkg.com`.
- Smoke test Live Map lokal: peta, marker, clustering, replay, dan panel elevasi tetap tampil; cek tidak ada error console.

### Paket B — Operasional produksi

**1. Container dan log (`docker-compose.prod.yml`)**
- Saat VPS 8 vCPU / 16 GB sudah aktif: `cyclopon` `mem_limit: 1536m` + `NODE_OPTIONS=--max-old-space-size=1024`; `traccar` `mem_limit: 1536m` + `JAVA_TOOL_OPTIONS=-Xms128m -Xmx1024m`; `caddy` `mem_limit: 384m`.
- Tambah `logging` driver `json-file` dengan `max-size: "10m"` dan `max-file: "3"` untuk ketiga service.
- Pastikan log internal Traccar (`./logs/tracker-server.log` di volume) tidak tumbuh tanpa batas; builder memilih cara yang didukung image Traccar (konfigurasi rotasi bila ada, atau cleanup terjadwal) dan mendokumentasikannya.
- Jangan menerapkan limit RAM baru di VPS 2 GB; perubahan secret, healthcheck, dan rotasi log boleh dideploy lebih awal.

**2. Validasi konfigurasi production**
- Saat `server.js` dijalankan sebagai proses utama dengan `NODE_ENV=production`, validasi sebelum `listen`:
  - `SESSION_SECRET` wajib ada dan bukan salah satu nilai lemah di `WEAK_SECRETS`; jika gagal, log pesan jelas dan exit non-zero.
  - `ADMIN_PASSWORD` wajib ada dan bukan placeholder `.env.example`; jika gagal, exit non-zero.
  - `TRACCAR_PASS` kosong/`admin`/`changeme` memicu peringatan startup yang jelas (tidak menggagalkan start karena Traccar dikelola terpisah).
- Logika validasi dibuat fungsi murni yang dapat diuji (mis. `lib/runtime-config.js`), tidak dijalankan saat modul di-import test.

**3. Healthcheck (`server.js`)**
- `GET /api/health` membaca halaman database/skema lewat query ringan (mis. `SELECT 1 FROM sqlite_master LIMIT 1` dan `SELECT 1 FROM events LIMIT 1`), bukan sekadar `SELECT 1` konstan; sukses → 200 `{ status: 'ok', db: 'ok', time, uptimeSec }`, gagal → 503 `{ status: 'error', db: 'error' }`.
- Docker healthcheck tetap memakai endpoint ini; tambah test untuk respons sehat dan (bila praktis) jalur error.

**4. Dokumentasi operasional**
- Perbarui `EVENT-JANUARI-2027.md`: target limit container baru dan ambang monitoring RAM/CPU untuk VPS 16 GB; catat syarat `.env` (`SESSION_SECRET`, `ADMIN_PASSWORD`, kredensial Traccar) sebelum deploy paket B.

### Paket C — Payload polling, batch render, audit query

**1. `/api/events/:id/positions/latest` (`routes/history.js`, `lib/traccar-ws-proxy.js`)**
- Pangkas field respons ke yang dipakai konsumen Live Map: `rider_id`, `latitude`, `longitude`, `recorded_at`, `max_distance_km`, `moved_m`, `is_idle`, `has_passed_start`, `is_finished`, `finish_time`. Tambahkan field lain hanya jika test/konsumen sah membutuhkannya.
- Cache menyimpan JSON terserialisasi dan ETag; request dengan `If-None-Match` yang cocok dibalas `304` tanpa body. TTL 2 detik dipertahankan sebagai batas atas, tetapi cache diinvalidasi saat posisi baru benar-benar tersimpan, termasuk dari jalur ingest Traccar (`processTraccarIngestion`) yang saat ini belum memanggil invalidasi. Invalidasi dilakukan sekali per payload/event setelah batch ingest selesai agar tidak berulang per rider. Dengan 50 rider interval 45 detik, cache dibangun ulang sekitar sekali per detik (bukan per request penonton), sementara polling di antara update mendapat `304`.
- Perbarui/tambah test di `tests/history.test.js` untuk payload ramping, ETag/304, dan invalidasi setelah posisi baru.

**2. Batch render leaderboard (`public/js/pages/live-map.js`)**
- Tambah penjadwal `scheduleLeaderboardUpdate()` berbasis `requestAnimationFrame` (fallback timer) yang menggabungkan banyak update dalam satu frame.
- `updateRiderPosition()` memanggil penjadwal, bukan `updateLeaderboard()` langsung. Proses batch posisi WebSocket dan replay memicu satu render per frame.
- Aksi yang butuh render sinkron (mis. ekspor canvas yang membaca DOM) memakai fungsi flush eksplisit.
- Hindari menulis ulang `innerHTML` baris checkpoint bila isinya tidak berubah.
- Update versi aset (`live-map.js?v=`) dan bump SW melalui mekanisme yang ada.

**3. Profiling query results/Virtual COT**
- Tambah skrip profiling read-only (mis. `scripts/profile-queries.js`) yang membuat data sintetis 50 rider × 12 jam interval 45 detik di database terisolasi, lalu mengukur durasi `calculateEventResults` dan evaluasi Virtual COT serta event-loop lag.
- Jika satu panggilan sinkron > 50 ms atau lag > 100 ms, optimasi dilanjutkan dengan perubahan terpisah (mis. cache lebih panjang dengan invalidasi atau agregasi SQL) setelah hasil pengukuran ditinjau; jika di bawah ambang, tidak ada perubahan skema/query di paket ini.

## Verifikasi dan rollout

- Tiap paket dikerjakan sebagai commit terpisah dan dideploy berurutan.
- Untuk setiap paket: `node --check` file JS yang berubah, jalankan test targeted + test terkait, lalu smoke test lokal.
- Paket A dan C diukur dengan `scripts/loadtest-viewers.js` (sebelum vs sesudah) memakai event uji terpisah di VPS produksi yang sedang aktif, pada jam sepi setelah backup database, dengan generator dari mesin luar dan tahap dimulai dari jumlah kecil lalu berhenti di bottleneck pertama. Label hasil mencatat spesifikasi VPS. Jika upgrade VPS terjadi di antara paket, ambil baseline ulang di spesifikasi baru sebelum membandingkan. Catat egress, latency, error, dan beban server.
- Paket B dideploy setelah VPS baru aktif dan `.env` produksi siap; perubahan secret akan membuat sesi admin lama tidak berlaku.
- Setelah semua paket lulus, jalankan satu putaran load test via domain Cloudflare dan catat hasilnya di laporan event.

## Yang diserahkan ke builder

- Detail implementasi header cache di Express/Caddy dan struktur folder aset Leaflet.
- Metode rotasi log internal Traccar yang paling aman di image yang dipakai.
- Detail skrip profiling dan ambang optimasi lanjutan.
- Penamaan fungsi/helper dan penempatan test tambahan, selama mengikuti pola repo.
