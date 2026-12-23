# Event Januari 2027 — Checklist Monitoring & Aksi Hari-H

Panduan ringkas operasional untuk memantau **CycloPon Live Tracker** (`https://cyclopon.my.id`) selama event **ALA-ALA ULTRA — Minggu, 17 Januari 2027**.

---

## 1. Persiapan H-1 (Sabtu, 16 Januari 2027)

- [ ] **Backup database** sekali dari panel admin agar ada cadangan aman sebelum hari-H.
- [ ] **Nonaktifkan event lama yang sudah selesai** (`active = 0`) agar daftar event tetap rapi dan tidak mengganggu peserta.
- [ ] **Bersihkan / reset data uji coba** pada event aktif supaya leaderboard dan peta mulai dari `0 km`.
- [ ] **Pastikan container sehat** lewat SSH VPS:
  ```bash
  cd ~/cyclopon && docker compose -f docker-compose.prod.yml ps && docker stats --no-stream
  ```
  Target batas RAM (`LIMIT`) aktif:
  - `cyclopon-proxy`: `192MiB`
  - `cyclopon-app`: `384MiB`
  - `cyclopon-traccar`: `700MiB` (JVM `-Xms128m -Xmx512m`)
- [ ] **Pastikan perlindungan aktif:**
  - Cloudflare `Security → Security rules` → rule **`Block HTTP Flood (Allow OsmAnd)`** berstatus **`Active`** (`60 req / 10 detik`, Action: `Block`, pengecualian path `/api/osmand`).
  - `fail2ban` SSH aktif (`sudo fail2ban-client status sshd`).
- [ ] **Bagikan materi peserta:** kirim file [Panduan-Peserta-CycloPon.pptx](./Panduan-Peserta-CycloPon.pptx) ke grup WA peserta (pengingat: pasang *Traccar Client* bukan *Traccar Manager*, Setup 1-Klik, izin lokasi `Allow all the time` / `Always`, nyalakan `Continuous tracking` + `Send location`, dan scan QR Start/CP/Finish).

---

## 2. Yang Harus Dimonitor Saat Hari-H (Realtime)

Cukup buka **3 layar** ini selama acara berlangsung (terutama saat jam **Start**, **jam ramai penonton**, dan **Finish**):

### Layar 1 — Panel Admin CycloPon (*Status Beban & Kesehatan Server VPS*)
| Metrik | Normal | Waspada |
| :--- | :--- | :--- |
| **CPU & Load Avg** | `< 50%` (Load `< 1.5`) | `> 80%` terus selama 2+ menit |
| **RAM** | `< 65%` (`< 1.2 GB`) | `> 80%` (`> 1.5 GB`) |
| **Engine GPS Traccar** | Aktif menerima titik GPS | `STANDBY` padahal peserta sudah start |
| **Alerts / SOS** | Kosong / terkendali | Ada laporan medis atau mekanik dari rider |

### Layar 2 — Dashboard Cloudflare
1. **Menu `Security → Security rules` → kolom `Events` pada rule `Block HTTP Flood (Allow OsmAnd)`:**
   - Normal: `0` atau angka kecil.
   - Melonjak cepat → ada flood/bot yang **sedang ditahan otomatis di Cloudflare**.
2. **Menu `Analytics`:**
   - **`5xx error rate`:** target **`0%`**. Waspada jika naik `> 1%`.
   - **`Total requests` vs `Unique visitors`:** jika request melonjak puluhan kali lipat padahal pengunjung unik sedikit, berarti bukan trafik penonton asli.

### Layar 3 — Terminal SSH VPS *(Opsional, saat jam sibuk)*
Jalankan live monitor (tekan `Ctrl + C` untuk keluar):
```bash
docker stats
```
Arti singkat kolom penting:
- **`CPU %`:** pemakaian prosesor (VPS 2 vCPU, maksimal `200%`). Normal jauh di bawah `100%`.
- **`MEM USAGE / LIMIT` & `MEM %`:** pemakaian RAM terhadap batas container. Normal `< 80%`.

---

## 3. Aksi Cepat Jika Terjadi Masalah di Hari-H

| Gejala | Penyebab / Arti | Yang Harus Dilakukan |
| :--- | :--- | :--- |
| **`Events` Cloudflare naik, tapi CPU/RAM VPS tetap santai** | Cloudflare sukses memblokir flood/bot sebelum masuk VPS | **Biarkan saja**, tidak perlu panik atau restart. |
| **`5xx` / `502` muncul dan CPU/RAM VPS `> 85%`** | Lonjakan trafik lolos terlalu besar | Aktifkan **`Under Attack Mode`** di halaman *Overview* Cloudflare (kanan bawah) sementara. **Matikan lagi** setelah reda agar ping GPS Traccar tidak terganggu. |
| **Semua rider tiba-tiba tidak update GPS** | Engine Traccar macet/hang | Jalankan `docker restart cyclopon-traccar` di SSH VPS *(aman, database SQLite tidak terhapus)*. |
| **1 rider tertentu tidak muncul / `Blank Spot` (>5 menit)** | Masalah setelan HP rider | Minta rider cek: (1) toggle `Continuous tracking` **ON** (`Service started`), (2) izin lokasi `Allow all the time` (Android) / `Always` + `Precise Location` (iOS), (3) *Battery Saver* / *Low Power Mode* **OFF**, (4) ketuk `Send location` sekali. |
| **Rider bingung apakah sudah check-in Start / CP / Finish** | Belum yakin hasil scan QR | Cek chip status di **Rider Hub / Cockpit**: wajib berwarna **hijau** (`✓ START · jam`, `✓ CP · jam`, `✓ FINISH · jam`). |
| **Ada percobaan brute-force SSH di log** | Bot internet acak | Sudah ditahan otomatis oleh `PermitRootLogin no` & `fail2ban` (ban 24 jam). Cek: `sudo fail2ban-client status sshd`. |

---

## 4. Perintah Darurat SSH VPS (Siap Copy-Paste)

> **Catatan waktu:** Jam sistem VPS menggunakan **`UTC+8`** (1 jam lebih cepat dari **WIB / UTC+7**).

```bash
# Cek status 3 container
cd ~/cyclopon && docker compose -f docker-compose.prod.yml ps

# Cek beban CPU & RAM realtime (Ctrl+C untuk keluar)
docker stats

# Cek log aplikasi 100 baris terakhir
cd ~/cyclopon && docker compose -f docker-compose.prod.yml logs --tail 100 cyclopon

# Restart Traccar saja (tanpa menghapus data)
docker restart cyclopon-traccar

# Cek IP yang di-ban Fail2ban
sudo fail2ban-client status sshd
```

---

## 5. Setelah Event Selesai

- [ ] Ingatkan seluruh peserta di grup WA untuk menggeser toggle **`Continuous tracking` ke `OFF`** di Traccar Client.
- [ ] Lakukan **backup database** final dari panel admin.
- [ ] Pastikan **`Under Attack Mode`** Cloudflare dalam posisi **`OFF`** jika sempat dinyalakan.
- [ ] Arsipkan / nonaktifkan event (`active = 0`) setelah seluruh data hasil & sertifikat selesai dicek.
