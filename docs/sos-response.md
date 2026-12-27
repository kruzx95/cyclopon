# Respons SOS rider

Rider mengirim SOS dari Cockpit HUD. Panel menampilkan laporan terkirim, konfirmasi panitia, pengiriman bantuan, dan penyelesaian berdasarkan tindakan panitia. Rider dapat mengirim pesan selama laporan aktif. Panitia membuka **Pusat Peringatan SOS → Kelola respons** untuk membaca percakapan, mengubah status, mengirim pesan, dan memasukkan nomor telepon yang dapat dihubungi.

## Pengujian

1. Jalankan server dengan database uji dan login sebagai rider pada Cockpit HUD.
2. Kirim SOS dan buka Pusat Peringatan SOS dengan akun admin.
3. Konfirmasi laporan, kirim pesan, lalu ubah status menjadi Bantuan menuju lokasi. Periksa panel rider.
4. Kirim balasan dari rider dan periksa percakapan di dialog panitia.
5. Tandai selesai. Rider dapat menutup status atau mengirim SOS baru.
6. Uji koneksi terputus saat mengirim dan saat menunggu respons. Pastikan status tidak menyatakan bantuan dikirim tanpa konfirmasi panitia.

Status dan percakapan diperbarui setiap lima detik ketika Cockpit HUD terbuka dan jaringan tersedia. Android menggunakan halaman web Cockpit HUD yang sama. Notifikasi push saat aplikasi ditutup belum tersedia. Nomor telepon hanya tampil bila panitia mengisinya.

Sebelum deploy, buat cadangan database. Migrasi kolom dan tabel respons dijalankan saat server memuat database. Jalankan uji dengan perangkat nyata dan panitia sebelum digunakan pada event.
