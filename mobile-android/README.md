# CycloPon Rider — Android APK (Prototipe Uji Coba)

Proyek Android native Kotlin terpisah untuk menggantikan **Traccar Client + tab browser rider** ke dalam **1 aplikasi hemat baterai**.

> Proyek ini 100% terisolasi dari web server produksi (`public/`, `routes/`, `db/`, `docker-compose.prod.yml`).

## Fitur Utama
- **Foreground Location Service Native (`FusedLocationProviderClient`)**: berjalan stabil saat layar mati di saku jersey tanpa trik audio senyap browser.
- **Mode Adaptif Hemat Baterai**:
  - Bergerak: interval GPS `10 detik` (`distanceFilter = 12 m`, `PRIORITY_HIGH_ACCURACY`), upload batch tiap `25 detik`.
  - Diam / Istirahat (`>= 3` titik diam beruntun): otomatis turun ke `45 detik` (`PRIORITY_BALANCED_POWER_ACCURACY`).
- **Offline Queue SQLite**: titik GPS saat blank spot otomatis disimpan lokal (batas 5.000 titik) dan dikirim ulang saat sinyal kembali ke `POST https://cyclopon.my.id/api/osmand`.
- **Format Kompatibel Event**: memakai identifier `{event_id}-{bib}` (contoh: `816-003`) agar tidak pernah bentrok antar event.
- **Deteksi Otomatis Sesi Rider**: membaca `riderConfig` langsung dari halaman web CycloPon setelah rider login BIB/PIN.
- **WebView Lengkap**: mendukung kamera scan QR CP (`getUserMedia`), geolokasi halaman, unggah bukti transfer, dan tautan eksternal (WhatsApp).
- **1-Tap Pengaturan Baterai**: tombol **Baterai** untuk membuka pengecualian optimasi baterai Android.

## Cara Build APK (Debug / Uji Coba)
Pastikan JDK 17 dan Android SDK (`local.properties`) sudah tersedia:

```powershell
cd mobile-android
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
& "$env:USERPROFILE\.gradle\wrapper\dists\gradle-9.1.0-all\7wzd0jkjit61aq2p43wpjgij9\gradle-9.1.0\bin\gradle.bat" assembleDebug --no-daemon
```

Hasil `.apk` berada di:
`mobile-android/app/build/outputs/apk/debug/cyclopon-rider.apk`

## Cara Uji Coba di HP Teman
1. Kirim `cyclopon-rider.apk` ke teman (misal via WhatsApp / Google Drive).
2. Install di Android (izinkan *Install from unknown sources* bila diminta).
3. Login BIB/PIN rider seperti biasa di dalam aplikasi.
4. Tekan tombol **Baterai** -> izinkan CycloPon tanpa pembatasan baterai (penting untuk Xiaomi/Oppo/Vivo/Samsung).
5. Tekan **Mulai GPS** -> pilih **Izinkan sepanjang waktu** bila diminta.
6. Pastikan notifikasi `CycloPon GPS Aktif · BIB #...` muncul dan jumlah titik `Terkirim` bertambah di Live Map `cyclopon.my.id`.
7. Jangan jalankan **Traccar Client** bersamaan agar posisi tidak dobel dan baterai benar-benar hemat.
