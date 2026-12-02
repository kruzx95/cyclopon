# CycloPon

CycloPon adalah pelacak GPS langsung untuk event sepeda jarak jauh: gran fondo, audax, tour, sampai ultra-cycling. Rider cukup membawa HP, panitia memantau semua peserta dari satu peta, dan penonton bisa membuka tautan untuk melihat posisi rider secara langsung.

Aplikasi ini dibuat untuk menjawab tiga masalah lapangan: baterai HP cepat habis, aplikasi berhenti saat layar dikunci, dan marker rider yang menumpuk di peta saat dilihat dari jauh.

## Cara kerja

```
HP rider                 Server CycloPon            Penonton
kirim GPS          ->    simpan posisi        ->    peta live
setiap 10-30 detik       hitung km dan progres      leaderboard
```

1. Rider daftar di `/register` atau lewat tautan dari panitia. Sistem menerbitkan nomor BIB dan pengaturan Traccar dalam bentuk QR.
2. HP mengirim koordinat setiap 10 sampai 30 detik, lewat aplikasi Traccar Client (port 5055) atau endpoint `/api/osmand` kalau memakai pelacakan dari browser.
3. Server mencocokkan koordinat ke rute GPX. Dari situ didapat jarak tempuh, persentase progres, status checkpoint, dan status bergerak/diam.
4. Posisi dan hasil hitungan dikirim ke browser lewat WebSocket. Peta, daftar rider, dan leaderboard ikut bergerak tanpa refresh.
5. Panitia memantau semuanya dari `/winata`, lalu menutup event setelah semua rider selesai.

## Teknologi

- **Backend**: Node.js 20 ke atas, Express 5, WebSocket (`ws`)
- **Database**: SQLite mode WAL lewat `better-sqlite3`, tanpa server database terpisah
- **Frontend**: JavaScript tanpa framework, router SPA buatan sendiri, Leaflet dengan marker clustering
- **PWA**: service worker untuk cache shell aplikasi dan file GPX, plus manifest supaya bisa dipasang ke layar utama
- **GPS**: Traccar sebagai penerima data rider, ditambah endpoint OsmAnd native di CycloPon
- **Deploy**: Docker Compose, reverse proxy Caddy untuk HTTPS otomatis, Traccar dalam container
- **Test**: `node:test` lewat `npm test`

## Fitur

- Pelacakan tetap jalan saat layar HP mati, baik lewat Traccar Client maupun mode "Lacak di Kantong" di browser
- Cockpit HUD untuk handlebar: jarak tempuh, waktu bergerak, total idle, grade tanjakan dari GPX, hitung mundur cut-off, dan peringatan keluar rute
- Peta rute GPX dengan titik start, finish, checkpoint, dan posisi semua rider
- Marker clustering supaya peta tetap terbaca saat rider berdekatan
- Leaderboard langsung dengan split time di tiap checkpoint
- Pendaftaran mandiri: rider isi nama dan nomor WhatsApp, BIB dan QR Traccar langsung terbit
- Check-in checkpoint lewat QR poster di `/cp/:token`, tanpa aplikasi tambahan
- Ride Card Studio di `/share` untuk membuat kartu ringkasan ride yang bisa dibagikan
- Registrasi event Ala Ultra dengan export `.xlsx`, plus grup komunitas yang bisa diimpor ke roster event
- Virtual COT: garis cut-off bergerak sepanjang rute, rider yang tertinggal ditandai DNF otomatis
- Replay Time Machine di laporan event untuk memutar ulang perjalanan rider
- Dashboard admin untuk event, rute, checkpoint, rider, SOS, log, dan metrik kunjungan

## Halaman

- `/` beranda dan daftar event
- `/register` pendaftaran rider, roster, dan panduan
- `/rider` login BIB dan PIN, `/r/:token` untuk masuk lewat tautan
- `/rider/cockpit` cockpit HUD
- `/watch/:id` peta publik per event
- `/events/:id/results` hasil dan leaderboard
- `/cp/:token` check-in checkpoint
- `/share` Ride Card Studio
- `/install` panduan pasang PWA
- `/winata` panel admin

## Jalankan di lokal

Prasyarat: Node.js 20 ke atas dan Git.

```bash
npm install
cp .env.example .env
npm run dev
```

Variabel `.env` yang wajib diisi:

```ini
PORT=3000
ADMIN_USER=admin
ADMIN_PASSWORD=ganti_dengan_password_kuat
SESSION_SECRET=string_acak_minimal_32_karakter
TRACCAR_HOST=http://localhost:8082
TRACCAR_USER=admin@cyclopon.local
TRACCAR_PASS=changeme
```

Buka `http://localhost:3000`.

Perintah lain yang tersedia:

```bash
npm test           # test suite (node:test)
npm run benchmark  # uji beban WebSocket dan HTTP
npm run seed:demo  # isi data demo
npm run simulate   # simulasi jalannya balapan
```

## Deploy

```bash
# stack produksi (Caddy HTTPS otomatis, CycloPon, Traccar)
docker compose -f docker-compose.prod.yml up -d --build

# atau jalankan dari laptop
npm run deploy:vps
```

Caddy menangani port 80 dan 443, CycloPon berjalan di port 3000 di dalam jaringan Docker, dan Traccar membuka port 5055 untuk data rider. Langkah lengkap soal DNS, firewall, backup, dan pemulihan ada di [DEPLOYMENT.md](./DEPLOYMENT.md).

## Struktur folder

```
db/database.js      koneksi SQLite dan query
lib/                helper GPX, proxy WebSocket, virtual COT, queue traffic, auth admin
routes/             endpoint API per domain (auth, events, riders, osmand, ala-ultra, ...)
public/             frontend SPA, PWA, CSS, icon, dan file GPX
  js/pages/         satu file per halaman
  js/lib/           kartu share, QR scanner, GPS keeper
scripts/            deploy, backup, restore, benchmark, seed, simulasi
tests/              unit test
docker/             konfigurasi Caddy dan Traccar
server.js           entry point Express dan WebSocket
```

## Lisensi

ISC, sesuai `package.json`.
