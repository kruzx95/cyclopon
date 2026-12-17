/**
 * CycloPon Fast-Track Public Rider Registration & Traccar Auto-Setup Page (/register)
 * Zero-friction onboarding: Name + WhatsApp -> Auto BIB -> Traccar 1-Click / QR Auto-Config.
 */

async function renderRegisterPage(params) {
  const app = document.getElementById('app');
  document.title = 'Daftar Event — CycloPon Live Tracker';

  app.innerHTML = `
    <div class="register-page">
      <!-- ── Pro Editorial Top Navigation Bar ── -->
      <nav class="landing-nav">
        <a href="/" data-link class="brand-title">
          <img src="/icons/cyclopon-mark.svg" alt="" width="28" height="28" class="brand-logo-mark">
          <div class="brand-name-group">
            <span class="brand-name">CYCLOPON</span>
          </div>
        </a>

        <div class="nav-actions-group">
          <a href="/" data-link class="btn-guide-nav" title="Kembali ke Beranda" aria-label="Beranda">
            <span class="nav-label-full">BERANDA</span>
            <span class="nav-label-short">BERANDA</span>
          </a>

          <a href="/ala-ala-ultra" data-link class="btn-guide-nav" title="Pendaftaran Peserta ALA-ALA ULTRA 2027" aria-label="ALA-ALA ULTRA">
            <span class="nav-label-full">ALA-ALA ULTRA</span>
            <span class="nav-label-short">ALA-ALA ULTRA</span>
          </a>

          <a href="/jersey" data-link class="btn-guide-nav" title="Pembelian Jersey Mandiri" aria-label="Jersey">
            <span class="nav-label-full">JERSEY</span>
            <span class="nav-label-short">JERSEY</span>
          </a>

          <a href="/install" data-link class="btn-guide-nav" title="Tutorial Install Aplikasi PWA di HP" aria-label="Install aplikasi">
            <span class="nav-label-full">INSTALL</span>
            <span class="nav-label-short">INSTALL</span>
          </a>

          <a href="/login" data-link class="btn-login-nav" title="Login Cockpit Rider" aria-label="Login rider">
            <span class="nav-label-full">LOGIN RIDER</span>
            <span class="nav-label-short">LOGIN</span>
          </a>
        </div>

        <button type="button" class="mobile-menu-btn" aria-label="Buka menu navigasi" aria-expanded="false">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
      </nav>

      <div class="register-container">
        <!-- Hero Section -->
        <div class="register-hero">
          <div class="register-hero-tag">PENDAFTARAN PESERTA INSTAN</div>
          <h1 class="register-hero-title">Gabung &amp; Pantau <span>Live di Peta</span></h1>
          <p class="register-hero-lead register-hero-desc">
            Cukup masukkan nama &amp; nomor WhatsApp. Nomor BIB diterbitkan otomatis, dan aplikasi Traccar Client ponsel Anda langsung siap disetting dalam 1 klik.
          </p>
        </div>

        <!-- Tab Switcher: Pendaftaran & Roster | Panduan Pengguna -->
        <div class="reg-tabs-bar" role="tablist" aria-label="Menu daftar event dan panduan">
          <button type="button" class="reg-tab-btn active" id="tabBtnRegForm" role="tab" aria-selected="true" aria-controls="regTabPanelForm" data-reg-tab="register">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <line x1="19" y1="8" x2="19" y2="14"></line>
              <line x1="22" y1="11" x2="16" y2="11"></line>
            </svg>
            <span>Pendaftaran &amp; Roster</span>
          </button>
          <button type="button" class="reg-tab-btn" id="tabBtnRegGuide" role="tab" aria-selected="false" aria-controls="regTabPanelGuide" data-reg-tab="panduan" tabindex="-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
            </svg>
            <span>Panduan Pengguna</span>
          </button>
        </div>

        <div id="regTabPanelForm" class="reg-tab-panel" role="tabpanel" aria-labelledby="tabBtnRegForm">
        <!-- Mode Switcher: Perorangan | Grup / Komunitas -->
        <div class="reg-mode-switch" role="group" aria-label="Jenis pendaftaran peserta">
          <button type="button" class="reg-mode-btn active" id="btnModeIndividual" data-reg-mode="individual" aria-pressed="true">
            <span class="reg-mode-title">Daftar Perorangan</span>
            <span class="reg-mode-sub">Langsung terbit BIB dan QR Traccar</span>
          </button>
          <button type="button" class="reg-mode-btn" id="btnModeGroup" data-reg-mode="group" aria-pressed="false">
            <span class="reg-mode-title">Daftar Grup / Komunitas</span>
            <span class="reg-mode-sub">Input banyak peserta, ditarik panitia ke event</span>
          </button>
        </div>

        <div id="individualRegSection">
        <!-- Success Result Card (Hidden by default) -->
        <div id="regSuccessCard" class="reg-success-card" style="display:none">
          <div class="reg-success-banner">
            <div class="success-header-badge">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
              PENDAFTARAN RESMI BERHASIL
            </div>
            <h2 class="reg-success-title">Selamat Bergabung di Lintasan!</h2>
            <p class="reg-success-subtitle">Simpan BIB Anda dan hubungkan GPS Traccar Client di ponsel agar posisi langsung muncul di Live Map publik.</p>
          </div>
          
          <!-- Official Race Bib Ticket Pass -->
          <div class="ticket-pass">
            <div class="ticket-pass-header">
              <div class="ticket-event-tag">
                <span class="ticket-event-label" id="resEventLabel">Nama Event</span>
              </div>
              <span class="ticket-role-badge rider" id="resRoleBadge">PESERTA</span>
            </div>

            <div class="ticket-pass-body">
              <div class="ticket-rider-info">
                <span class="ticket-bib-label">NOMOR DADA RESMI (BIB)</span>
                <div class="ticket-bib-big" id="resBibBig">#---</div>
                <div class="ticket-name-big" id="resNameBig">Nama Rider</div>
              </div>

              <div class="ticket-pin-card">
                <div class="ticket-pin-head">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                  </svg>
                  <span>PIN AKSES COCKPIT</span>
                </div>
                <div class="ticket-pin-val" id="resPinBig">----</div>
                <div class="ticket-pin-hint">4 digit terakhir nomor WA</div>
              </div>
            </div>

            <div class="ticket-pass-footer">
              <span class="ticket-watermark">CYCLOPON OFFICIAL TELEMETRY ACCREDITED</span>
              <span class="ticket-status-pill">✓ STATUS TERVERIFIKASI</span>
            </div>
          </div>

          <!-- Traccar Auto-Setup Hub -->
          <div class="traccar-setup-box">
            <div class="traccar-setup-header">
              <div>
                <div class="traccar-setup-title">Hubungkan GPS Traccar Client Ponsel</div>
                <div class="traccar-setup-desc">
                  Pilih salah satu metode cepat di bawah untuk mengisi konfigurasi Traccar tanpa mengetik manual:
                </div>
              </div>
            </div>

            <!-- Interval Selector -->
            <div class="interval-section">
              <div class="interval-header">
                <span class="interval-label">INTERVAL PENGIRIMAN GPS</span>
                <span class="interval-rec-tag">Disarankan: 45s</span>
              </div>
              <div class="interval-grid">
                <button type="button" class="interval-pill-btn active" data-interval="45">
                  <span class="interval-btn-sec">45 Detik</span>
                  <span class="interval-btn-desc">Standar Endurance (Hemat Baterai)</span>
                </button>
                <button type="button" class="interval-pill-btn" data-interval="30">
                  <span class="interval-btn-sec">30 Detik</span>
                  <span class="interval-btn-desc">Sedang</span>
                </button>
                <button type="button" class="interval-pill-btn" data-interval="15">
                  <span class="interval-btn-sec">15 Detik</span>
                  <span class="interval-btn-desc">Balap Sprint</span>
                </button>
              </div>
            </div>

            <!-- Method 1: 1-Click Launch Traccar -->
            <div class="setup-method-block">
              <div class="setup-method-label">
                <span class="method-step-num">1</span> METODE TERCEPAT (1-KLIK)
              </div>
              <a id="btnTraccarDeepLink" href="#" class="btn-launch-traccar" target="_blank" rel="noopener noreferrer">
                <div class="btn-launch-text">
                  <div class="btn-launch-main">Buka &amp; Setting Otomatis di Traccar Client</div>
                  <div class="btn-launch-sub">Langsung membuka aplikasi &amp; mengonfigurasi Server URL + Device ID</div>
                </div>
              </a>
            </div>

            <!-- Method 2: Scan QR Barcode -->
            <div class="setup-method-block">
              <div class="setup-method-label">
                <span class="method-step-num">2</span> ATAU SCAN QR DARI APLIKASI TRACCAR
              </div>
              <div class="qr-scan-card">
                <div class="qr-code-graphic" id="traccarQrGraphic">
                  <!-- SVG QR will be rendered here -->
                </div>
                <div class="qr-instructions">
                  <div class="qr-step-item">
                    <span class="qr-step-badge">1</span>
                    <span>Buka aplikasi <strong>Traccar Client</strong> di ponsel Anda.</span>
                  </div>
                  <div class="qr-step-item">
                    <span class="qr-step-badge">2</span>
                    <span>Buka menu <strong>Settings</strong> → ketuk ikon <strong>QR / Barcode</strong> di kanan atas.</span>
                  </div>
                  <div class="qr-step-item">
                    <span class="qr-step-badge">3</span>
                    <span>Arahkan kamera ke QR Code di samping. Pengaturan otomatis terisi!</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Method 3: Manual Copy Fallback -->
            <div class="setup-method-block" style="margin-bottom:0">
              <div class="setup-method-label">
                <span class="method-step-num">3</span> ATAU SALIN PARAMETER MANUAL
              </div>
              <div class="manual-param-list">
                <div class="param-copy-chip">
                  <div class="param-info-col">
                    <div class="param-label">SERVER URL</div>
                    <div class="param-value" id="valServerUrl">https://...</div>
                  </div>
                  <button type="button" class="btn-copy-chip" id="btnCopyServerUrl" title="Salin URL">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                    Salin
                  </button>
                </div>
                <div class="param-copy-chip">
                  <div class="param-info-col">
                    <div class="param-label">DEVICE IDENTIFIER (BIB)</div>
                    <div class="param-value" id="valDeviceIdentifier">---</div>
                  </div>
                  <button type="button" class="btn-copy-chip" id="btnCopyDeviceId" title="Salin BIB">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                    Salin
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div class="reg-success-actions">
            <a href="/rider/setup" data-link id="btnGoRiderHub" class="btn-action-map">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"></path>
                <polyline points="10 17 15 12 10 7"></polyline>
                <line x1="15" y1="12" x2="3" y2="12"></line>
              </svg>
              Masuk ke Rider Hub
            </a>
            <a id="btnGoLiveMap" href="#" data-link class="btn-action-another">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon>
                <line x1="8" y1="2" x2="8" y2="18"></line>
                <line x1="16" y1="6" x2="16" y2="22"></line>
              </svg>
              Buka Peta Live Event
            </a>
            <a href="/jersey" data-link class="btn-action-another reg-action-jersey">
              Pesan Jersey Mandiri
            </a>
          </div>
        </div>

        <!-- Registration Form Card -->
        <div id="regFormCard" class="register-card">
          <div id="regActiveSessionBanner" class="reg-session-banner" style="display:none">
            <div class="reg-session-info">
              <div class="reg-session-title">Akun Rider Sudah Login</div>
              <div class="reg-session-desc" id="regActiveSessionDesc">-</div>
            </div>
            <div class="reg-session-actions">
              <a href="/rider/setup" data-link class="reg-session-btn-primary">Masuk ke Rider Hub</a>
              <button type="button" id="btnRegClearSession" class="reg-session-btn-secondary">Daftar Akun Baru</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px 14px;margin-bottom:16px;border-radius:10px;background:#ECFDF5;border:1px solid #A7F3D0">
            <span style="font-size:13px;font-weight:700;color:#065F46">Butuh jersey resmi event? Pre-order Pembelian Jersey Mandiri (Rp 200.000, L / XL).</span>
            <a href="/jersey" data-link style="display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:6px 14px;border-radius:7px;background:#1C3E24;color:#FFFFFF;font-size:12.5px;font-weight:800;text-decoration:none;white-space:nowrap">Pesan Jersey</a>
          </div>
          <div class="form-section-title">
            Formulir Pendaftaran Rider
          </div>

          <form id="riderRegForm" autocomplete="off">
            <!-- Event Selection -->
            <div class="form-group-reg">
              <label class="form-label-reg" for="regEventSelect">
                Pilih Event <span class="req">*</span>
              </label>
              <div class="reg-field-wrap">
                <select id="regEventSelect" class="form-select-reg grp-input-plain" required>
                  <option value="">Memuat daftar event...</option>
                </select>
                <span class="reg-select-chevron">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m6 9 6 6 6-6"/>
                  </svg>
                </span>
              </div>
            </div>

            <!-- Rider Name -->
            <div class="form-group-reg">
              <label class="form-label-reg" for="regName">
                Nama Lengkap Peserta <span class="req">*</span>
                <span class="hint">(Sesuai KTP / Nama Panggilan Komunitas)</span>
              </label>
              <div class="reg-field-wrap">
                <input type="text" id="regName" class="form-input-reg grp-input-plain" placeholder="Contoh: Budi Santoso" required maxlength="60">
              </div>
            </div>

            <!-- WhatsApp Phone -->
            <div class="form-group-reg">
              <label class="form-label-reg" for="regPhone">
                Nomor WhatsApp / HP <span class="req">*</span>
                <span class="hint">(Untuk konfirmasi panitia &amp; 4-digit PIN)</span>
              </label>
              <div class="reg-field-wrap">
                <input type="tel" id="regPhone" class="form-input-reg grp-input-plain" placeholder="Contoh: 081234567890" required pattern="[0-9+ -]{9,16}">
              </div>
            </div>

            <!-- Optional Role Selection -->
            <div class="form-group-reg" style="margin-bottom:20px">
              <label class="form-label-reg" for="regRole">
                Kategori Keikutsertaan
              </label>
              <div class="reg-field-wrap">
                <select id="regRole" class="form-select-reg grp-input-plain">
                  <option value="rider" selected>Peserta Balap / Touring (Rider)</option>
                  <option value="sweeper">Official Sweeper (Penyapu Belakang)</option>
                  <option value="marshall">Race Marshall (Petugas Lintasan)</option>
                  <option value="medic">Tim Medis / Evakuasi</option>
                </select>
                <span class="reg-select-chevron">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m6 9 6 6 6-6"/>
                  </svg>
                </span>
              </div>
            </div>

            <!-- Conditional Event Access PIN (shown only when selected event is locked) -->
            <div class="form-group-reg" id="regEventPinGroup" style="display:none;margin-bottom:20px">
              <label class="form-label-reg" for="regEventPin">
                PIN Akses Event <span class="req">*</span>
                <span class="hint">(Khusus event yang dikunci panitia)</span>
              </label>
              <div class="reg-field-wrap">
                <input type="password" id="regEventPin" class="form-input-reg grp-input-plain" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="Masukkan PIN akses dari panitia">
              </div>
              <p style="margin:6px 0 0;font-size:11.5px;line-height:1.45;color:#475569">
                Event ini sedang dikunci panitia. Jika seharusnya terbuka untuk umum, panitia dapat mengosongkan PIN Akses Event di Panel Panitia.
              </p>
            </div>

            <!-- Privacy Guarantee Banner -->
            <div class="privacy-notice">
              <span><strong>Jaminan Privasi:</strong> Nomor WhatsApp Anda dirahasiakan dan <strong>tidak akan ditampilkan di daftar publik</strong>. Hanya digunakan panitia untuk keperluan briefing atau darurat event.</span>
            </div>

            <!-- Error Banner -->
            <div id="regErrMsg" style="display:none;background:#FEE2E2;border:1.5px solid #F87171;color:#991B1B;padding:10px 14px;border-radius:8px;font-size:13px;font-weight:700;margin-bottom:18px"></div>

            <!-- Submit Button -->
            <button type="submit" id="btnSubmitReg" class="btn-submit-reg">
              DAFTAR EVENT SEKARANG
            </button>
          </form>
        </div>

        <!-- Public Roster Section -->
        <div class="roster-section">
          <div class="roster-header-row">
            <h2 class="roster-title">
              Daftar Peserta Terdaftar
              <span class="roster-count-badge" id="rosterCountBadge">0 Rider</span>
            </h2>
            <div class="roster-search-box">
              <input type="text" id="rosterSearchInput" class="roster-search-input grp-search-plain" placeholder="Cari nama atau nomor BIB...">
            </div>
          </div>

          <div class="roster-table-wrap" id="rosterTableWrap">
            <table class="roster-table">
              <thead>
                <tr>
                  <th style="width:75px">No. BIB</th>
                  <th>Nama Peserta</th>
                  <th style="width:110px">Kategori</th>
                  <th style="width:95px;text-align:center">Status</th>
                </tr>
              </thead>
              <tbody id="rosterTableBody">
                <tr>
                  <td colspan="4" style="text-align:center;padding:24px;color:#64748B">
                    Memuat daftar peserta...
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="roster-slider-bar" id="rosterSliderBar" hidden>
            <span class="roster-slider-hint">← Geser →</span>
            <input type="range" id="rosterScrollSlider" class="roster-scroll-slider" min="0" max="100" value="0" aria-label="Geser tabel daftar peserta ke kiri atau kanan">
          </div>
        </div>
        </div>

        <!-- Group / Community Registration Section -->
        <div id="groupRegSection" hidden>
          <!-- Group Success Card -->
          <div id="groupSuccessCard" class="reg-success-card" style="display:none">
            <div class="reg-success-banner">
              <div class="success-header-badge">TERKIRIM KE PANITIA</div>
              <h2 class="reg-success-title">Data Grup Berhasil Disimpan</h2>
              <p class="reg-success-subtitle">
                Panitia akan memeriksa dan memasukkan data anggota grup Anda ke event terkait. Status terbaru langsung terlihat pada daftar status grup di bawah.
              </p>
            </div>
            <div class="grp-summary-box">
              <div class="grp-summary-item">
                <span class="grp-summary-lbl">KODE GRUP</span>
                <strong class="grp-summary-val" id="grpResCode">GRP-0001</strong>
              </div>
              <div class="grp-summary-item">
                <span class="grp-summary-lbl">KOMUNITAS</span>
                <strong class="grp-summary-val" id="grpResName">-</strong>
              </div>
              <div class="grp-summary-item">
                <span class="grp-summary-lbl">ANGGOTA</span>
                <strong class="grp-summary-val" id="grpResCount">0 Peserta</strong>
              </div>
              <div class="grp-summary-item">
                <span class="grp-summary-lbl">STATUS EVENT</span>
                <span class="grp-status-pill is-pending" id="grpResStatus">Belum Dimasukkan ke Event</span>
              </div>
            </div>
            <div class="reg-success-actions">
              <button type="button" id="btnGroupScrollStatus" class="btn-action-map">Lihat Status Grup di Bawah</button>
              <button type="button" id="btnRegisterAnotherGroup" class="btn-action-another">Daftarkan Grup Lain</button>
            </div>
          </div>

          <!-- Group Registration Form Card -->
          <div id="groupFormCard" class="register-card">
            <div class="form-section-title">
              Formulir Pendaftaran Grup / Komunitas
            </div>
            <p class="grp-form-intro">
              Isi identitas komunitas dan daftar peserta dalam satu kali pengiriman. Setelah data diterima, panitia akan menarik seluruh anggota ke event dan membagikan QR login aplikasi serta settingan Traccar.
            </p>

            <form id="groupRegForm" autocomplete="off">
              <div class="grp-meta-grid">
                <div class="form-group-reg">
                  <label class="form-label-reg" for="grpCommunityName">
                    Nama Grup / Komunitas <span class="req">*</span>
                  </label>
                  <input type="text" id="grpCommunityName" class="form-input-reg grp-input-plain" placeholder="Contoh: Bandung Gravel Club" required maxlength="80">
                </div>

                <div class="form-group-reg">
                  <label class="form-label-reg" for="grpCity">
                    Kota / Asal Komunitas
                  </label>
                  <input type="text" id="grpCity" class="form-input-reg grp-input-plain" placeholder="Contoh: Bandung" maxlength="60">
                </div>

                <div class="form-group-reg">
                  <label class="form-label-reg" for="grpPicName">
                    Nama Koordinator (PIC) <span class="req">*</span>
                  </label>
                  <input type="text" id="grpPicName" class="form-input-reg grp-input-plain" placeholder="Contoh: Andi Wijaya" required maxlength="80">
                </div>

                <div class="form-group-reg">
                  <label class="form-label-reg" for="grpPicWhatsapp">
                    Nomor WhatsApp PIC <span class="req">*</span>
                  </label>
                  <input type="tel" id="grpPicWhatsapp" class="form-input-reg grp-input-plain" placeholder="Contoh: 081234567890" required maxlength="20">
                  <div class="grp-field-note">Untuk pengiriman rekap akses grup.</div>
                </div>
              </div>

              <div class="grp-meta-grid">
                <div class="form-group-reg">
                  <label class="form-label-reg" for="grpTargetEvent">
                    Event yang Diminati <span class="hint">(Opsional)</span>
                  </label>
                  <div class="reg-field-wrap">
                    <select id="grpTargetEvent" class="form-select-reg grp-input-plain">
                      <option value="">Belum ditentukan (tunggu panitia)</option>
                    </select>
                    <span class="reg-select-chevron">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="m6 9 6 6 6-6"/>
                      </svg>
                    </span>
                  </div>
                  <div class="grp-field-note">Penentuan akhir tetap oleh panitia.</div>
                </div>

                <div class="form-group-reg">
                  <label class="form-label-reg" for="grpNotes">
                    Catatan untuk Panitia
                  </label>
                  <input type="text" id="grpNotes" class="form-input-reg grp-input-plain" placeholder="Contoh: Rombongan start bareng gelombang 1" maxlength="200">
                </div>
              </div>

              <!-- Members List Editor -->
              <div class="grp-members-block">
                <div class="grp-members-head">
                  <div>
                    <div class="grp-members-title">Daftar Anggota Grup (<span id="grpMemberCountLabel">1</span> Peserta)</div>
                    <div class="grp-members-sub">Nomor WhatsApp tiap peserta dipakai otomatis untuk 4 digit terakhir PIN login mereka.</div>
                  </div>
                  <div class="grp-members-tools">
                    <button type="button" id="btnToggleBulkPaste" class="grp-tool-btn">Tempel Daftar Massal</button>
                    <button type="button" id="btnAddGroupMember" class="grp-tool-btn is-primary">+ Tambah Anggota</button>
                  </div>
                </div>

                <div id="grpBulkPasteBox" class="grp-bulk-box" hidden>
                  <label class="form-label-reg" for="grpBulkText">
                    Tempel Daftar Peserta (1 baris per peserta: <code>Nama, Nomor WA, Kategori</code>)
                  </label>
                  <textarea id="grpBulkText" class="grp-bulk-textarea" rows="4" placeholder="Budi Santoso, 081234567890, rider&#10;Siti Rahma, 081987654321, rider&#10;Doni Kurnia, 085611223344, sweeper"></textarea>
                  <div class="grp-bulk-actions">
                    <button type="button" id="btnApplyBulkPaste" class="grp-tool-btn is-primary">Masukkan ke Daftar Anggota</button>
                    <button type="button" id="btnCancelBulkPaste" class="grp-tool-btn">Tutup</button>
                  </div>
                </div>

                <div id="grpMemberRows" class="grp-member-rows"></div>
              </div>

              <div class="privacy-notice">
                <span><strong>Jaminan Privasi:</strong> Nomor WhatsApp PIC dan seluruh anggota grup dirahasiakan serta tidak ditampilkan pada tabel status publik.</span>
              </div>

              <div id="grpErrMsg" class="grp-error-banner" role="alert" style="display:none"></div>

              <button type="submit" id="btnSubmitGroup" class="btn-submit-reg">
                Kirim Pendaftaran Grup
              </button>
            </form>
          </div>
        </div>

        <!-- Public Group Status List -->
        <section class="roster-section grp-status-section" id="groupStatusSection" aria-labelledby="grpStatusHeading">
          <div class="roster-header-row">
            <div>
              <h2 class="roster-title" id="grpStatusHeading">
                Status Pendaftaran Grup &amp; Komunitas
                <span class="roster-count-badge" id="grpStatusCountBadge">0 Grup</span>
              </h2>
              <p class="grp-status-desc">
                Pantau apakah data grup Anda sudah ditarik oleh panitia ke dalam event atau masih menunggu.
              </p>
            </div>
            <div class="roster-search-box">
              <input type="text" id="grpStatusSearch" class="roster-search-input grp-search-plain" placeholder="Cari nama grup, kode, atau PIC..." aria-label="Cari grup atau komunitas">
            </div>
          </div>

          <div class="grp-status-filters" role="group" aria-label="Filter status masuk event">
            <button type="button" class="grp-filter-btn active" data-grp-filter="all">Semua</button>
            <button type="button" class="grp-filter-btn" data-grp-filter="BELUM_MASUK_EVENT">Belum Masuk Event</button>
            <button type="button" class="grp-filter-btn" data-grp-filter="SUDAH_MASUK_EVENT">Sudah Masuk Event</button>
          </div>

          <div id="grpStatusBody" class="grp-status-list">
            <div class="grp-state-box">Memuat status pendaftaran grup...</div>
          </div>
        </section>
        </div>

        <div id="regTabPanelGuide" class="reg-tab-panel guide-page reg-guide-embedded" role="tabpanel" aria-labelledby="tabBtnRegGuide" hidden></div>
      </div>

      <!-- ── Pro Editorial Footer ── -->
      <footer class="landing-footer">
        <div class="footer-inner">
          <div class="footer-left">
            <a href="/" data-link class="footer-brand-lockup">
              <img src="/icons/cyclopon-mark.svg" alt="" width="28" height="28" class="brand-logo-mark">
              <div class="footer-brand-info">
                <span class="footer-brand-title">CYCLOPON</span>
                <span class="footer-brand-tagline">PRECISION LIVE TELEMETRY FOR CYCLING EVENTS</span>
              </div>
            </a>
          </div>

          <div class="footer-right">
            <div class="footer-meta-row">
              <span class="footer-chip">POWERED BY TRACCAR ENGINE</span>
              <span class="footer-sep">·</span>
              <span class="footer-author">CREATED BY <a href="https://www.instagram.com/kruzamidiwinata/" target="_blank" rel="noopener noreferrer" class="footer-author-link" title="Instagram @kruzamidiwinata">@KRUZAMIDIWINATA</a></span>
            </div>
            <div class="footer-copy">© 2026 CYCLOPON TELEMETRY · ALL RIGHTS RESERVED</div>
          </div>
        </div>
      </footer>
    </div>
  `;

  // ── Safe HTML Escape Helper ──
  const escapeHtml = window.escapeHtml || function (str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  };

  // ── State Variables ──
  let allEvents = [];
  let currentEventId = null;
  let currentRiders = [];
  let registeredRiderData = null;
  let currentInterval = 45;

  // ── Elements ──
  const eventSelect = document.getElementById('regEventSelect');
  const regForm = document.getElementById('riderRegForm');
  const btnSubmit = document.getElementById('btnSubmitReg');
  const errMsg = document.getElementById('regErrMsg');
  const successCard = document.getElementById('regSuccessCard');
  const formCard = document.getElementById('regFormCard');
  const rosterBody = document.getElementById('rosterTableBody');
  const rosterCountBadge = document.getElementById('rosterCountBadge');
  const rosterSearchInput = document.getElementById('rosterSearchInput');
  const rosterTableWrap = document.getElementById('rosterTableWrap');
  const rosterSliderBar = document.getElementById('rosterSliderBar');
  const rosterScrollSlider = document.getElementById('rosterScrollSlider');

  function syncRosterSlider() {
    if (!rosterTableWrap || !rosterSliderBar || !rosterScrollSlider || !rosterTableWrap.isConnected) return;
    const maxScroll = Math.max(0, rosterTableWrap.scrollWidth - rosterTableWrap.clientWidth);
    if (maxScroll <= 2) {
      rosterSliderBar.hidden = true;
      return;
    }
    rosterSliderBar.hidden = false;
    rosterScrollSlider.max = String(maxScroll);
    rosterScrollSlider.value = String(Math.round(rosterTableWrap.scrollLeft));
  }

  rosterTableWrap?.addEventListener('scroll', () => {
    if (!rosterScrollSlider || rosterSliderBar?.hidden) return;
    rosterScrollSlider.value = String(Math.round(rosterTableWrap.scrollLeft));
  }, { passive: true });

  rosterScrollSlider?.addEventListener('input', () => {
    if (!rosterTableWrap) return;
    rosterTableWrap.scrollLeft = Number(rosterScrollSlider.value);
  });

  window.addEventListener('resize', syncRosterSlider);

  // ── QR Code SVG Helper ──
  function generateQrSvg(text) {
    if (typeof qrcode !== 'function') {
      return '<div style="padding:10px;font-size:11px;color:#6B7280">QR generator belum siap</div>';
    }
    try {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      // qrcode-generator expects positional arguments: (cellSize, margin)
      return qr.createSvgTag(4, 4);
    } catch (err) {
      console.error('[QR] Failed to generate SVG:', err);
      return '<div style="padding:10px;font-size:11px;color:#DC2626">Gagal membuat QR</div>';
    }
  }

  // ── Update Traccar Auto-Config (QR & Deep Link) ──
  function updateTraccarConfig(intervalSec) {
    if (intervalSec) currentInterval = intervalSec;

    const rider = registeredRiderData?.rider || { bib: '001' };
    const traccar = registeredRiderData?.traccar || {};
    const osmandUrl = traccar?.osmandUrl || `${window.location.origin}/api/osmand`;

    // Normalize numeric bib to 3 digits (e.g. 001)
    let rawBib = rider.bib != null ? String(rider.bib).trim() : '001';
    const bib = (/^\d+$/.test(rawBib) && rawBib.length < 3) ? rawBib.padStart(3, '0') : rawBib;

    // Configuration matching Traccar Client settings screenshot:
    // - url: Server URL (https://cyclopon.my.id/api/osmand)
    // - id: Device identifier 3-digit (001)
    // - interval: 45
    // - accuracy: highest
    // - distance: 0 (Disabled)
    // - angle: 0 (Disabled)
    // - heartbeat: 0 (Disabled)
    // - buffer: true (Offline buffering: ON)
    // - wakelock: false (Wake lock: OFF)
    // - stopDetection: false (Stop detection: OFF)
    const configQuery = `url=${encodeURIComponent(osmandUrl)}&id=${encodeURIComponent(bib)}&interval=${currentInterval}&accuracy=highest&distance=0&angle=0&heartbeat=0&buffer=true&wakelock=false&stopDetection=false`;
    const qrText = `url=${osmandUrl}&id=${bib}&interval=${currentInterval}&accuracy=highest&distance=0&angle=0&heartbeat=0&buffer=true&wakelock=false&stopDetection=false`;
    const intentUrl = `intent://config?${configQuery}#Intent;scheme=org.traccar.client;package=org.traccar.client;end`;
    const iosUrl = `org.traccar.client://config?${configQuery}`;

    // Detect iOS vs Android
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const deepLinkUrl = isIos ? iosUrl : intentUrl;

    // Update Deep Link Button
    const btnDeepLink = document.getElementById('btnTraccarDeepLink');
    if (btnDeepLink) {
      btnDeepLink.href = deepLinkUrl;
      btnDeepLink.onclick = function (e) {
        const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        if (!isMobile) {
          e.preventDefault();
          if (typeof showToast === 'function') {
            showToast('Tautan 1-Klik membuka aplikasi Traccar Client di ponsel. Di komputer, silakan scan QR code di samping menggunakan aplikasi Traccar Client.', 'info');
          }
          const qrSec = document.getElementById('traccarQrGraphic');
          if (qrSec) qrSec.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      };
    }

    // Update QR Code SVG
    const qrContainer = document.getElementById('traccarQrGraphic');
    if (qrContainer) {
      qrContainer.innerHTML = generateQrSvg(qrText);
    }

    // Update Manual Chips
    const elUrl = document.getElementById('valServerUrl');
    const elId = document.getElementById('valDeviceIdentifier');
    if (elUrl) elUrl.textContent = osmandUrl;
    if (elId) elId.textContent = bib;
  }

  const eventPinGroup = document.getElementById('regEventPinGroup');
  const eventPinInput = document.getElementById('regEventPin');

  function syncRegEventPinField() {
    if (!eventPinGroup || !eventPinInput) return;
    const ev = allEvents.find(item => Number(item.id) === Number(eventSelect.value));
    const required = !!(ev && ev.access_pin_required);
    eventPinGroup.style.display = required ? 'block' : 'none';
    eventPinInput.required = required;
    if (required) {
      const savedPin = sessionStorage.getItem('event_pin_' + ev.id) || '';
      if (savedPin && !eventPinInput.value) eventPinInput.value = savedPin;
    } else {
      eventPinInput.value = '';
    }
  }

  // ── Fetch Events ──
  async function loadEvents() {
    try {
      const res = await fetch('/api/events');
      if (!res.ok) throw new Error('Gagal memuat event');
      const rawEvents = await res.json();
      allEvents = Array.isArray(rawEvents)
        ? rawEvents.filter(ev => Number(ev.active) === 1)
        : [];

      if (!allEvents.length) {
        eventSelect.innerHTML = '<option value="">Belum ada event aktif</option>';
        if (btnSubmit) btnSubmit.disabled = true;
        if (rosterBody) {
          rosterBody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:24px;color:#64748B">Belum ada event aktif saat ini.</td></tr>';
        }
        if (rosterCountBadge) rosterCountBadge.textContent = '0 Rider';
        syncRegEventPinField();
        return;
      }

      if (btnSubmit) btnSubmit.disabled = false;

      // Check query param for pre-selected event (must be active)
      const urlParams = new URLSearchParams(window.location.search);
      const paramEventId = Number(urlParams.get('event') || params?.eventId);
      const hasParamMatch = paramEventId && allEvents.some(ev => Number(ev.id) === paramEventId);

      eventSelect.innerHTML = allEvents.map((ev, idx) => {
        const isSelected = hasParamMatch ? Number(ev.id) === paramEventId : idx === 0;
        const lockLabel = ev.access_pin_required ? ' · Terkunci PIN' : '';
        return `<option value="${ev.id}" ${isSelected ? 'selected' : ''}>${escapeHtml(ev.name)} (${escapeHtml(ev.date || 'TBA')})${lockLabel}</option>`;
      }).join('');

      const grpTargetSelect = document.getElementById('grpTargetEvent');
      if (grpTargetSelect) {
        grpTargetSelect.innerHTML = [
          '<option value="">Belum ditentukan (tunggu panitia)</option>',
          ...allEvents.map(ev => `<option value="${ev.id}">${escapeHtml(ev.name)} (${escapeHtml(ev.date || 'TBA')})</option>`)
        ].join('');
      }

      currentEventId = Number(eventSelect.value) || allEvents[0].id;
      syncRegEventPinField();
      loadRoster(currentEventId);
    } catch (err) {
      eventSelect.innerHTML = `<option value="">${escapeHtml(err.message)}</option>`;
      syncRegEventPinField();
    }
  }

  // ── Fetch Roster of Event ──
  async function loadRoster(eventId) {
    if (!eventId) return;
    try {
      const savedPin = sessionStorage.getItem('event_pin_' + eventId) || '';
      const res = await fetch(`/api/events/${eventId}/riders`, {
        headers: savedPin ? { 'x-event-pin': savedPin } : {}
      });
      if (!res.ok) {
        rosterBody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:20px;color:#DC2626">Akses roster dibatasi panitia.</td></tr>`;
        rosterCountBadge.textContent = '0 Rider';
        return;
      }
      currentRiders = await res.json();
      renderRosterTable(currentRiders);
    } catch {
      rosterBody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:20px;color:#DC2626">Gagal memuat peserta.</td></tr>`;
    }
  }

  // ── Render Roster Table ──
  function renderRosterTable(list) {
    const q = (rosterSearchInput?.value || '').trim().toLowerCase();
    const filtered = q
      ? list.filter(r => (r.name || '').toLowerCase().includes(q) || String(r.bib).toLowerCase().includes(q))
      : list;

    rosterCountBadge.textContent = `${list.length} Rider`;

    if (!filtered.length) {
      rosterBody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:24px;color:#64748B">${q ? 'Tidak ada peserta yang cocok dengan pencarian.' : 'Belum ada peserta terdaftar di event ini.'}</td></tr>`;
      requestAnimationFrame(syncRosterSlider);
      return;
    }

    rosterBody.innerHTML = filtered.map(r => {
      const role = r.role || 'rider';
      const roleClass = role === 'sweeper' ? 'sweeper' : (role === 'marshall' ? 'marshall' : (role === 'medic' ? 'medic' : 'rider'));
      const roleLabel = role === 'sweeper' ? 'SWEEPER' : (role === 'marshall' ? 'MARSHALL' : (role === 'medic' ? 'MEDIS' : 'RIDER'));

      return `
        <tr>
          <td>
            <span class="roster-bib-pill" style="background:${r.color || '#FFE600'}22;border-color:${r.color || '#0D1117'}">
              #${escapeHtml(r.bib)}
            </span>
          </td>
          <td>
            <div class="roster-name-cell">${escapeHtml(r.name)}</div>
          </td>
          <td>
            <span class="role-badge-pill ${roleClass}">${roleLabel}</span>
          </td>
          <td style="text-align:center">
            <span style="display:inline-flex;align-items:center;gap:3px;font-size:11px;font-weight:800;color:#16A34A;white-space:nowrap">
              ✓ Terdaftar
            </span>
          </td>
        </tr>
      `;
    }).join('');
    requestAnimationFrame(syncRosterSlider);
  }

  // ── Event Selection Changed ──
  eventSelect.addEventListener('change', () => {
    currentEventId = Number(eventSelect.value);
    syncRegEventPinField();
    loadRoster(currentEventId);
  });

  // ── Search Roster ──
  rosterSearchInput?.addEventListener('input', () => {
    renderRosterTable(currentRiders);
  });

  // ── Form Submission ──
  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    errMsg.style.display = 'none';
    errMsg.textContent = '';

    const eventId = Number(eventSelect.value);
    const name = document.getElementById('regName').value.trim();
    const phone = document.getElementById('regPhone').value.trim();
    const role = document.getElementById('regRole').value;
    const eventPin = eventPinInput ? eventPinInput.value.trim() : '';
    const selectedEvent = allEvents.find(item => Number(item.id) === eventId);

    if (!eventId) {
      errMsg.textContent = 'Pilih event terlebih dahulu.';
      errMsg.style.display = 'block';
      return;
    }
    if (!name) {
      errMsg.textContent = 'Nama lengkap peserta wajib diisi.';
      errMsg.style.display = 'block';
      return;
    }
    if (!phone || phone.length < 8) {
      errMsg.textContent = 'Nomor WhatsApp / HP tidak valid.';
      errMsg.style.display = 'block';
      return;
    }
    if (selectedEvent && selectedEvent.access_pin_required && !eventPin) {
      errMsg.textContent = 'Event ini terkunci panitia. Masukkan PIN Akses Event dari panitia.';
      errMsg.style.display = 'block';
      eventPinInput?.focus();
      return;
    }

    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Mendaftarkan...';

    try {
      const res = await fetch('/api/auth/rider/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_id: eventId,
          name,
          phone,
          role,
          event_pin: eventPin || undefined
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Pendaftaran gagal. Silakan coba lagi.');
      }

      if (eventPin) {
        sessionStorage.setItem('event_pin_' + eventId, eventPin);
      }
      try {
        sessionStorage.setItem('riderConfig', JSON.stringify(data));
        localStorage.setItem('riderConfig', JSON.stringify(data));
      } catch {}
      syncActiveRiderSessionBanner();
      registeredRiderData = data;

      // Populate Success Card
      document.getElementById('resBibBig').textContent = `#${data.rider.bib}`;
      document.getElementById('resNameBig').textContent = data.rider.name;
      document.getElementById('resEventLabel').textContent = data.event?.name || 'Event CycloPon';
      document.getElementById('resPinBig').textContent = data.rider.pin || '1234';

      const roleBadge = document.getElementById('resRoleBadge');
      if (roleBadge) {
        const rRole = (data.rider.role || 'rider').toLowerCase();
        const roleNames = { rider: 'PESERTA', sweeper: 'SWEEPER', marshall: 'MARSHALL', medic: 'MEDIS' };
        roleBadge.textContent = roleNames[rRole] || 'PESERTA';
        roleBadge.className = `ticket-role-badge ${rRole}`;
      }

      const btnGoMap = document.getElementById('btnGoLiveMap');
      if (btnGoMap) {
        btnGoMap.href = `/watch/${eventId}`;
      }

      // Initialize Traccar Auto-Config
      updateTraccarConfig(45);

      // Transition views: hide form, show success
      formCard.style.display = 'none';
      successCard.style.display = 'block';
      window.scrollTo({ top: successCard.offsetTop - 40, behavior: 'smooth' });

      // Add to current roster list and re-render
      if (eventPin) {
        loadRoster(eventId);
      } else {
        currentRiders.unshift({
          id: data.rider.id,
          bib: data.rider.bib,
          name: data.rider.name,
          role: data.rider.role,
          color: data.rider.color
        });
        renderRosterTable(currentRiders);
      }

      showToast(`Pendaftaran berhasil! Nomor BIB Anda: #${data.rider.bib}`, 'success');
    } catch (err) {
      errMsg.textContent = err.message;
      errMsg.style.display = 'block';
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = 'DAFTAR EVENT SEKARANG';
    }
  });

  // ── Interval Selector Buttons ──
  document.querySelectorAll('.interval-pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.interval-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const intervalSec = Number(btn.dataset.interval) || 45;
      updateTraccarConfig(intervalSec);
    });
  });

  // ── Copy Buttons ──
  document.getElementById('btnCopyServerUrl')?.addEventListener('click', () => {
    const val = document.getElementById('valServerUrl')?.textContent || '';
    navigator.clipboard?.writeText(val);
    showToast('Server URL disalin!', 'success');
  });

  document.getElementById('btnCopyDeviceId')?.addEventListener('click', () => {
    const val = document.getElementById('valDeviceIdentifier')?.textContent || '';
    navigator.clipboard?.writeText(val);
    showToast('Device Identifier disalin!', 'success');
  });

  // ── Active Rider Session Banner ──
  function syncActiveRiderSessionBanner() {
    const banner = document.getElementById('regActiveSessionBanner');
    const descEl = document.getElementById('regActiveSessionDesc');
    if (!banner || !descEl) return;

    let saved = null;
    try {
      const raw = sessionStorage.getItem('riderConfig') || localStorage.getItem('riderConfig');
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = null;
    }

    if (saved && saved.rider && saved.event) {
      descEl.textContent = `Anda sudah login sebagai #${saved.rider.bib || '-'} ${saved.rider.name || ''} (${saved.event.name || 'Event'}).`;
      banner.style.display = 'flex';
    } else {
      banner.style.display = 'none';
    }
  }

  document.getElementById('btnRegClearSession')?.addEventListener('click', () => {
    sessionStorage.removeItem('riderConfig');
    localStorage.removeItem('riderConfig');
    syncActiveRiderSessionBanner();
    showToast('Sesi sebelumnya ditutup. Silakan daftar akun rider baru.', 'info');
  });

  syncActiveRiderSessionBanner();

  // ── Tab Switcher (Pendaftaran & Roster <-> Panduan Pengguna) ──
  const tabBtns = Array.from(document.querySelectorAll('.reg-tab-btn'));
  const tabPanelForm = document.getElementById('regTabPanelForm');
  const tabPanelGuide = document.getElementById('regTabPanelGuide');
  let guideRendered = false;

  function ensureGuideRendered() {
    if (guideRendered || !tabPanelGuide) return;
    if (typeof window.renderGuidePanel === 'function') {
      window.renderGuidePanel(tabPanelGuide, {
        onOpenRegister: () => {
          switchRegTab('register', { updateUrl: true });
          const targetCard = successCard && successCard.style.display !== 'none' ? successCard : formCard;
          if (targetCard) {
            targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      });
      guideRendered = true;
    }
  }

  function switchRegTab(tabName, opts = {}) {
    const isGuide = tabName === 'panduan' || tabName === 'guide';
    const nextTab = isGuide ? 'panduan' : 'register';
    const updateUrl = opts.updateUrl !== false;

    tabBtns.forEach(btn => {
      const active = btn.dataset.regTab === nextTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.setAttribute('tabindex', active ? '0' : '-1');
    });

    if (tabPanelForm) tabPanelForm.hidden = isGuide;
    if (tabPanelGuide) tabPanelGuide.hidden = !isGuide;

    if (isGuide) {
      ensureGuideRendered();
      document.title = 'Panduan Pengguna - Daftar Event CycloPon';
      if (typeof tabPanelGuide?._refreshGuideScroll === 'function') {
        requestAnimationFrame(() => tabPanelGuide._refreshGuideScroll());
      }
      if (opts.scrollToSection) {
        const sec = tabPanelGuide?.querySelector(`#${opts.scrollToSection}`);
        if (sec) {
          requestAnimationFrame(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        }
      }
    } else {
      document.title = 'Daftar Event — CycloPon Live Tracker';
      if (typeof tabPanelGuide?._refreshGuideScroll === 'function') {
        tabPanelGuide._refreshGuideScroll();
      }
      requestAnimationFrame(syncRosterSlider);
    }

    if (updateUrl && window.history && typeof window.history.replaceState === 'function') {
      const nextUrl = new URL(window.location.href);
      if (isGuide) {
        nextUrl.searchParams.set('tab', 'panduan');
      } else {
        nextUrl.searchParams.delete('tab');
        nextUrl.searchParams.delete('section');
      }
      window.history.replaceState({}, '', nextUrl.pathname + nextUrl.search + nextUrl.hash);
    }
  }

  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      switchRegTab(btn.dataset.regTab, { updateUrl: true });
    });

    btn.addEventListener('keydown', (e) => {
      let targetIdx = null;
      if (e.key === 'ArrowRight') targetIdx = (idx + 1) % tabBtns.length;
      else if (e.key === 'ArrowLeft') targetIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
      else if (e.key === 'Home') targetIdx = 0;
      else if (e.key === 'End') targetIdx = tabBtns.length - 1;

      if (targetIdx !== null) {
        e.preventDefault();
        const targetBtn = tabBtns[targetIdx];
        targetBtn.focus();
        switchRegTab(targetBtn.dataset.regTab, { updateUrl: true });
      }
    });
  });

  // ── Community / Group Registration & Status Controller ──
  const btnModeIndividual = document.getElementById('btnModeIndividual');
  const btnModeGroup = document.getElementById('btnModeGroup');
  const individualSection = document.getElementById('individualRegSection');
  const groupSection = document.getElementById('groupRegSection');
  const groupForm = document.getElementById('groupRegForm');
  const groupFormCard = document.getElementById('groupFormCard');
  const groupSuccessCard = document.getElementById('groupSuccessCard');
  const grpErrMsg = document.getElementById('grpErrMsg');
  const btnSubmitGroup = document.getElementById('btnSubmitGroup');
  const grpMemberRowsEl = document.getElementById('grpMemberRows');
  const grpMemberCountLabel = document.getElementById('grpMemberCountLabel');
  const grpBulkBox = document.getElementById('grpBulkPasteBox');
  const grpBulkText = document.getElementById('grpBulkText');
  const grpStatusBody = document.getElementById('grpStatusBody');
  const grpStatusCountBadge = document.getElementById('grpStatusCountBadge');
  const grpStatusSearch = document.getElementById('grpStatusSearch');
  const grpFilterBtns = Array.from(document.querySelectorAll('.grp-filter-btn'));

  let regMode = 'individual';
  let groupMembersDraft = [{ full_name: '', whatsapp: '', role: 'rider' }];
  let publicGroups = [];
  let publicGroupsState = 'loading'; // 'loading' | 'ready' | 'error'
  let publicGroupsError = '';
  let grpStatusFilter = 'all';

  function switchRegMode(nextMode, opts = {}) {
    const isGroup = nextMode === 'group' || nextMode === 'grup';
    regMode = isGroup ? 'group' : 'individual';
    if (btnModeIndividual) {
      btnModeIndividual.classList.toggle('active', !isGroup);
      btnModeIndividual.setAttribute('aria-pressed', !isGroup ? 'true' : 'false');
    }
    if (btnModeGroup) {
      btnModeGroup.classList.toggle('active', isGroup);
      btnModeGroup.setAttribute('aria-pressed', isGroup ? 'true' : 'false');
    }
    if (individualSection) individualSection.hidden = isGroup;
    if (groupSection) groupSection.hidden = !isGroup;

    if (!isGroup) {
      requestAnimationFrame(syncRosterSlider);
    }

    if (opts.updateUrl !== false && window.history && typeof window.history.replaceState === 'function') {
      const nextUrl = new URL(window.location.href);
      if (isGroup) nextUrl.searchParams.set('mode', 'grup');
      else nextUrl.searchParams.delete('mode');
      window.history.replaceState({}, '', nextUrl.pathname + nextUrl.search + nextUrl.hash);
    }
  }

  btnModeIndividual?.addEventListener('click', () => switchRegMode('individual', { updateUrl: true }));
  btnModeGroup?.addEventListener('click', () => switchRegMode('group', { updateUrl: true }));

  function renderGroupMemberRows() {
    if (!grpMemberRowsEl) return;
    if (grpMemberCountLabel) grpMemberCountLabel.textContent = String(groupMembersDraft.length);

    grpMemberRowsEl.innerHTML = groupMembersDraft.map((m, idx) => `
      <div class="grp-member-row" data-member-idx="${idx}">
        <div class="grp-member-num">#${idx + 1}</div>
        <div class="grp-member-field">
          <label class="grp-mini-label" for="grpMemName_${idx}">Nama Lengkap</label>
          <input type="text" id="grpMemName_${idx}" class="form-input-reg grp-input-plain grp-mem-name" data-idx="${idx}" value="${escapeHtml(m.full_name)}" placeholder="Nama peserta" maxlength="80" required>
        </div>
        <div class="grp-member-field">
          <label class="grp-mini-label" for="grpMemWa_${idx}">No. WhatsApp / HP</label>
          <input type="tel" id="grpMemWa_${idx}" class="form-input-reg grp-input-plain grp-mem-wa" data-idx="${idx}" value="${escapeHtml(m.whatsapp)}" placeholder="081234567890" maxlength="20" required>
        </div>
        <div class="grp-member-field grp-member-role-col">
          <label class="grp-mini-label" for="grpMemRole_${idx}">Kategori</label>
          <div class="reg-field-wrap">
            <select id="grpMemRole_${idx}" class="form-select-reg grp-input-plain grp-mem-role" data-idx="${idx}">
              <option value="rider" ${m.role === 'rider' ? 'selected' : ''}>Rider</option>
              <option value="sweeper" ${m.role === 'sweeper' ? 'selected' : ''}>Sweeper</option>
              <option value="marshall" ${m.role === 'marshall' ? 'selected' : ''}>Marshall</option>
              <option value="medic" ${m.role === 'medic' ? 'selected' : ''}>Medis</option>
            </select>
            <span class="reg-select-chevron">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6"/>
              </svg>
            </span>
          </div>
        </div>
        <div class="grp-member-remove-col">
          <button type="button" class="grp-remove-btn" data-remove-idx="${idx}" aria-label="Hapus anggota baris ${idx + 1}" ${groupMembersDraft.length <= 1 ? 'disabled' : ''}>
            Hapus
          </button>
        </div>
      </div>
    `).join('');
  }

  grpMemberRowsEl?.addEventListener('input', (e) => {
    const idx = Number(e.target.dataset.idx);
    if (!Number.isInteger(idx) || !groupMembersDraft[idx]) return;
    if (e.target.classList.contains('grp-mem-name')) groupMembersDraft[idx].full_name = e.target.value;
    if (e.target.classList.contains('grp-mem-wa')) groupMembersDraft[idx].whatsapp = e.target.value;
  });

  grpMemberRowsEl?.addEventListener('change', (e) => {
    const idx = Number(e.target.dataset.idx);
    if (!Number.isInteger(idx) || !groupMembersDraft[idx]) return;
    if (e.target.classList.contains('grp-mem-role')) groupMembersDraft[idx].role = e.target.value;
  });

  grpMemberRowsEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-idx]');
    if (!btn || groupMembersDraft.length <= 1) return;
    const idx = Number(btn.dataset.removeIdx);
    groupMembersDraft.splice(idx, 1);
    renderGroupMemberRows();
  });

  document.getElementById('btnAddGroupMember')?.addEventListener('click', () => {
    if (groupMembersDraft.length >= 100) {
      if (typeof showToast === 'function') showToast('Maksimal 100 anggota per pengiriman grup.', 'error');
      return;
    }
    groupMembersDraft.push({ full_name: '', whatsapp: '', role: 'rider' });
    renderGroupMemberRows();
    const lastIdx = groupMembersDraft.length - 1;
    document.getElementById(`grpMemName_${lastIdx}`)?.focus();
  });

  document.getElementById('btnToggleBulkPaste')?.addEventListener('click', () => {
    if (!grpBulkBox) return;
    grpBulkBox.hidden = !grpBulkBox.hidden;
    if (!grpBulkBox.hidden) grpBulkText?.focus();
  });

  document.getElementById('btnCancelBulkPaste')?.addEventListener('click', () => {
    if (grpBulkBox) grpBulkBox.hidden = true;
  });

  document.getElementById('btnApplyBulkPaste')?.addEventListener('click', () => {
    const raw = (grpBulkText?.value || '').trim();
    if (!raw) {
      if (typeof showToast === 'function') showToast('Tempel minimal satu baris data peserta.', 'error');
      return;
    }
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const parsed = [];
    for (const line of lines) {
      const parts = line.split(/[,;\t|]+/).map(p => p.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      const roleRaw = (parts[2] || 'rider').toLowerCase();
      const role = ['rider', 'sweeper', 'marshall', 'medic'].includes(roleRaw) ? roleRaw : 'rider';
      parsed.push({ full_name: parts[0], whatsapp: parts[1], role });
    }
    if (!parsed.length) {
      if (typeof showToast === 'function') showToast('Format baris tidak terbaca. Gunakan: Nama, Nomor WA', 'error');
      return;
    }
    const existingNonEmpty = groupMembersDraft.filter(m => m.full_name.trim() || m.whatsapp.trim());
    const combined = [...existingNonEmpty, ...parsed].slice(0, 100);
    groupMembersDraft = combined;
    renderGroupMemberRows();
    if (grpBulkText) grpBulkText.value = '';
    if (grpBulkBox) grpBulkBox.hidden = true;
    if (typeof showToast === 'function') showToast(`${parsed.length} anggota ditambahkan ke daftar.`, 'success');
  });

  function renderPublicGroupsStatus() {
    if (!grpStatusBody || !grpStatusCountBadge) return;
    grpStatusCountBadge.textContent = `${publicGroups.length} Grup`;

    if (publicGroupsState === 'loading') {
      grpStatusBody.innerHTML = `<div class="grp-state-box">Memuat status pendaftaran grup...</div>`;
      return;
    }
    if (publicGroupsState === 'error') {
      grpStatusBody.innerHTML = `
        <div class="grp-state-box is-error">
          <div>${escapeHtml(publicGroupsError || 'Gagal memuat status grup.')}</div>
          <button type="button" id="btnRetryGroupStatus" class="grp-tool-btn">Muat Ulang</button>
        </div>
      `;
      document.getElementById('btnRetryGroupStatus')?.addEventListener('click', loadPublicGroups);
      return;
    }

    const q = (grpStatusSearch?.value || '').trim().toLowerCase();
    const filtered = publicGroups.filter(g => {
      if (grpStatusFilter !== 'all' && g.status !== grpStatusFilter) return false;
      if (!q) return true;
      return [g.group_code, g.community_name, g.pic_name, g.city, g.imported_event_name, g.target_event_name]
        .some(v => String(v || '').toLowerCase().includes(q));
    });

    if (!filtered.length) {
      grpStatusBody.innerHTML = `
        <div class="grp-state-box">
          ${publicGroups.length === 0
            ? 'Belum ada grup atau komunitas yang mendaftar.'
            : 'Tidak ada grup yang cocok dengan filter atau pencarian.'}
        </div>
      `;
      return;
    }

    grpStatusBody.innerHTML = filtered.map(g => {
      const isImported = g.status === 'SUDAH_MASUK_EVENT';
      const statusBadge = isImported
        ? `<span class="grp-status-pill is-imported">✓ Sudah Dimasukkan ke Event</span>`
        : `<span class="grp-status-pill is-pending">◷ Belum Dimasukkan ke Event</span>`;

      const eventMeta = isImported
        ? `<div class="grp-card-event">Event: <strong>${escapeHtml(g.imported_event_name || 'Event CycloPon')}</strong> (${escapeHtml(g.imported_event_date || '')})</div>`
        : (g.target_event_name
          ? `<div class="grp-card-event">Minat event: ${escapeHtml(g.target_event_name)}</div>`
          : `<div class="grp-card-event">Menunggu penarikan panitia ke event</div>`);

      const previewNames = (g.members_preview || []).slice(0, 6).map(m =>
        `<span class="grp-member-chip">${escapeHtml(m.full_name)}${m.imported_bib ? ` (#${escapeHtml(m.imported_bib)})` : ''}</span>`
      ).join('');
      const extraCount = Math.max(0, (g.members_preview || []).length - 6);

      return `
        <article class="grp-status-card">
          <div class="grp-status-card-top">
            <div>
              <div class="grp-card-code-row">
                <span class="grp-code-tag">${escapeHtml(g.group_code)}</span>
                <span class="grp-count-tag">${g.member_count} Peserta</span>
              </div>
              <h3 class="grp-card-title">${escapeHtml(g.community_name)}</h3>
              <div class="grp-card-meta">
                PIC: <strong>${escapeHtml(g.pic_name)}</strong>${g.city ? ` · ${escapeHtml(g.city)}` : ''}
              </div>
            </div>
            <div class="grp-card-status-col">
              ${statusBadge}
              ${eventMeta}
            </div>
          </div>
          ${previewNames ? `
            <div class="grp-member-chips">
              ${previewNames}
              ${extraCount > 0 ? `<span class="grp-member-chip is-more">+${extraCount} lainnya</span>` : ''}
            </div>
          ` : ''}
        </article>
      `;
    }).join('');
  }

  async function loadPublicGroups() {
    publicGroupsState = 'loading';
    renderPublicGroupsStatus();
    try {
      const res = await fetch('/api/community-groups');
      if (!res.ok) throw new Error('Gagal mengambil daftar status grup.');
      const data = await res.json();
      publicGroups = Array.isArray(data.groups) ? data.groups : [];
      publicGroupsState = 'ready';
    } catch (err) {
      publicGroupsState = 'error';
      publicGroupsError = err.message || 'Koneksi bermasalah.';
    }
    renderPublicGroupsStatus();
  }

  grpStatusSearch?.addEventListener('input', renderPublicGroupsStatus);
  grpFilterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      grpFilterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      grpStatusFilter = btn.dataset.grpFilter || 'all';
      renderPublicGroupsStatus();
    });
  });

  groupForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!grpErrMsg || !btnSubmitGroup) return;
    grpErrMsg.style.display = 'none';
    grpErrMsg.textContent = '';

    const communityName = document.getElementById('grpCommunityName')?.value.trim() || '';
    const city = document.getElementById('grpCity')?.value.trim() || '';
    const picName = document.getElementById('grpPicName')?.value.trim() || '';
    const picWhatsapp = document.getElementById('grpPicWhatsapp')?.value.trim() || '';
    const targetEventId = document.getElementById('grpTargetEvent')?.value || '';
    const notes = document.getElementById('grpNotes')?.value.trim() || '';

    const members = groupMembersDraft.map(m => ({
      full_name: m.full_name.trim(),
      whatsapp: m.whatsapp.trim(),
      role: m.role
    }));

    btnSubmitGroup.disabled = true;
    btnSubmitGroup.textContent = 'Mengirim Data Grup...';

    try {
      const res = await fetch('/api/community-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          community_name: communityName,
          city,
          pic_name: picName,
          pic_whatsapp: picWhatsapp,
          target_event_id: targetEventId ? Number(targetEventId) : null,
          notes,
          members
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal mengirim pendaftaran grup.');
      }

      document.getElementById('grpResCode').textContent = data.group.group_code;
      document.getElementById('grpResName').textContent = data.group.community_name;
      document.getElementById('grpResCount').textContent = `${data.group.member_count} Peserta`;

      if (groupFormCard) groupFormCard.style.display = 'none';
      if (groupSuccessCard) groupSuccessCard.style.display = 'block';
      groupSuccessCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      await loadPublicGroups();
      if (typeof showToast === 'function') {
        showToast(`Grup ${data.group.community_name} terdaftar (${data.group.group_code}).`, 'success');
      }
    } catch (err) {
      grpErrMsg.textContent = err.message;
      grpErrMsg.style.display = 'block';
    } finally {
      btnSubmitGroup.disabled = false;
      btnSubmitGroup.textContent = 'Kirim Pendaftaran Grup';
    }
  });

  document.getElementById('btnGroupScrollStatus')?.addEventListener('click', () => {
    document.getElementById('groupStatusSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  document.getElementById('btnRegisterAnotherGroup')?.addEventListener('click', () => {
    groupForm?.reset();
    groupMembersDraft = [{ full_name: '', whatsapp: '', role: 'rider' }];
    renderGroupMemberRows();
    if (groupSuccessCard) groupSuccessCard.style.display = 'none';
    if (groupFormCard) groupFormCard.style.display = 'block';
    groupFormCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Initial load
  const initQuery = params?.query || {};
  const initUrlParams = new URLSearchParams(window.location.search);
  const initialTab = initQuery.tab || initUrlParams.get('tab');
  const initialMode = initQuery.mode || initUrlParams.get('mode');
  const initialSection = initQuery.section || initUrlParams.get('section') || (window.location.hash ? window.location.hash.slice(1) : null);

  if (initialMode === 'grup' || initialMode === 'group') {
    switchRegMode('group', { updateUrl: false });
  }

  if (initialTab === 'panduan' || initialTab === 'guide') {
    switchRegTab('panduan', { updateUrl: false, scrollToSection: initialSection });
  }

  renderGroupMemberRows();
  loadPublicGroups();
  updateTraccarConfig(45);
  loadEvents();
}

window.renderRegisterPage = renderRegisterPage;
