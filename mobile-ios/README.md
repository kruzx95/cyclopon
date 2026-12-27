# CycloPon Rider iOS

Prototipe iOS native untuk rider, terpisah dari aplikasi Android dan server. Minimum iOS 16.

## Fitur

- Cockpit SwiftUI dengan status GPS, BIB, event, jumlah terkirim dan antrean.
- WKWebView untuk login BIB/PIN dan halaman rider, serta Live Map per event.
- Sinkronisasi `riderConfig` dari storage halaman CycloPon.
- Core Location dengan background location saat GPS aktif. Akurasi dan distance filter disesuaikan saat rider bergerak atau diam.
- Antrean lokal persisten hingga 5.000 titik dan pengiriman batch ke `/api/osmand` dengan device_id `eventId-bib`.
- Antrean dicoba kembali saat GPS menghasilkan titik atau GPS dimulai/dihentikan.

## Build di Mac

Diperlukan macOS, Xcode, dan XcodeGen. Dari folder ini jalankan:

```sh
brew install xcodegen
xcodegen generate
open CycloPonRider.xcodeproj
```

Di Xcode pilih target CycloPonRider, atur Signing & Capabilities → Team dan bundle identifier yang tersedia untuk akun Apple Developer Anda. Pilih iPhone dan Run. Untuk distribusi TestFlight/App Store, gunakan akun Apple Developer dan proses Archive/Distribute di Xcode.

## Uji di iPhone

1. Buka tab Rider, login dengan BIB/PIN, lalu kembali ke Cockpit. Pastikan identitas muncul.
2. Tekan Mulai GPS. Pada permintaan pertama izinkan lokasi, aktifkan Lokasi Tepat, lalu tekan Mulai GPS lagi.
3. Kunci layar dan lakukan perjalanan singkat. Periksa titik di Live Map dan jumlah terkirim setelah membuka aplikasi.
4. Uji mode pesawat, lalu sambungkan kembali jaringan dan periksa pengiriman antrean.
5. Tekan Stop GPS setelah selesai.

## Batasan

iOS mengatur jadwal pembaruan lokasi. Interval persis 10/45 detik seperti target Android tidak dijamin. Pelacakan latar belakang memerlukan izin lokasi dan sesi GPS yang dimulai saat aplikasi terbuka. Jika pengguna menutup paksa aplikasi, iOS dapat menghentikan pelacakan. Pengujian layar terkunci, kamera QR di WebView, konsumsi baterai, dan pengiriman nyata perlu dilakukan pada iPhone. Build dan signing memerlukan Xcode di macOS.
