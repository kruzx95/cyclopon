# Panduan Backup Anti-Ransomware 3-2-1-1-0 (CycloPon VPS)

Implementasi standar **3-2-1-1-0** untuk melindungi data produksi CycloPon (`cyclopon.db`, `proofs`, `gpx`, `uploads`, `traccar_data`, `.env`) di VPS Sumopod:

- **3 Copies**: Produksi (Docker Volumes) + Backup Lokal VPS + Backup Off-site / Pull PC Lokal.
- **2 Media**: SSD/NVMe VPS + Cloud Object Storage (S3/B2) & Disk PC Lokal.
- **1 Off-site**: Akun & kredensial terpisah dari Sumopod.
- **1 Immutable (WORM)**: Bucket dengan **Object Lock (Compliance Mode)** sehingga *admin maupun penyerang tidak bisa menghapus* file sebelum masa retensi berakhir.
- **0 Errors on Test Restore**: Setiap backup otomatis diuji ekstrak + `PRAGMA integrity_check` sebelum diunggah.

---

## 1. Setup Bucket WORM (Contoh: Backblaze B2 — Gratis 10 GB Pertama)

1. Buat akun Backblaze B2 terpisah (aktifkan 2FA).
2. Buat Bucket baru (misal `cyclopon-backups-worm`):
   - **Private**
   - **Object Lock: Enabled** (Default Retention: **Compliance Mode**, misal **30 days**).
3. Buat **Application Key** khusus untuk VPS Sumopod:
   - Batasi hanya ke bucket `cyclopon-backups-worm`.
   - Beri izin **Read and Write** *(diperlukan oleh `rclone` untuk mengecek header file; file tetap aman dari penghapusan karena bucket sudah dikunci dengan **Object Lock / Compliance Mode**)*.

---

## 2. Konfigurasi di VPS Sumopod

Install `rclone` di VPS:
```bash
curl https://rclone.org/install.sh | sudo bash
rclone config
```
Tambahkan remote baru bernama `b2-worm` (pilih tipe `b2` atau `s3` sesuai provider).

Buat file konfigurasi cron/env terpisah (misal `/root/.cyclopon-backup.env`, `chmod 600`):
```env
BACKUP_DIR=/var/backups/cyclopon
BACKUP_ENCRYPTION_PASSPHRASE=ganti_dengan_passphrase_panjang_yang_aman
RCLONE_REMOTE=b2-worm:cyclopon-backups-worm
BACKUP_KEEP_LOCAL=14
# Opsional notifikasi Discord/Webhook:
# BACKUP_WEBHOOK_URL=https://discord.com/api/webhooks/...
```

Uji jalankan manual:
```bash
cd /root/cyclopon
chmod +x scripts/backup.sh scripts/restore-verify.sh
set -a && source /root/.cyclopon-backup.env && set +a
./scripts/backup.sh
```

Pasang di `crontab -e` (misal jalan otomatis setiap 6 jam):
```cron
0 */6 * * * cd /root/cyclopon && set -a && . /root/.cyclopon-backup.env && set +a && /root/cyclopon/scripts/backup.sh >> /var/log/cyclopon-backup.log 2>&1
```

---

## 3. Pull-Backup ke PC Lokal (Air-Gap)

Dari PC Windows Anda (PowerShell), jalankan:
```powershell
$env:VPS_HOST="root@IP_VPS_SUMOPOD"
$env:VPS_BACKUP_DIR="/var/backups/cyclopon"
npm run backup:pull
```
File backup terenkripsi beserta `.sha256` akan ditarik ke `./backups/pulled/` dan diverifikasi checksum-nya secara otomatis.

---

## 4. Uji Restore Manual

Untuk menguji file backup kapan saja:
```bash
BACKUP_ENCRYPTION_PASSPHRASE="..." ./scripts/restore-verify.sh /var/backups/cyclopon/cyclopon_backup_YYYYMMDD_HHMMSS.tar.gz.enc
```
