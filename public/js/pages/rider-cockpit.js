/**
 * CycloPon Rider Live Cockpit HUD (/rider/cockpit)
 * Tampilan stang sepeda mobile-first: jarak, waktu bergerak, total idle,
 * COT countdown, peringatan off-route, dan SOS.
 *
 * Catatan: cockpit ini sengaja TIDAK menampilkan kecepatan. Basis perhitungan
 * adalah perpindahan nyata (jarak) dan waktu.
 */

let cockpitActive = false;
let cockpitWakeLock = null;
let cockpitWs = null;
let cockpitWsReconnectTimer = null;
let cockpitWsBackoffMs = 2000;
let cockpitGeoWatchId = null;
let cockpitTimerInterval = null;
let cockpitCotTimer = null;
let audioCtx = null;
let audioAlertEnabled = localStorage.getItem('cyclopon_cockpit_audio') !== 'false';
const notifiedCpSet = new Set();

/** Jarak dua koordinat dalam meter (great-circle). */
function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function playCheckpointChime() {
  if (!audioAlertEnabled) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    const now = audioCtx.currentTime;

    // Harmonic two-tone chord chime: D5 (587.33Hz) -> A5 (880Hz)
    const osc1 = audioCtx.createOscillator();
    const gain1 = audioCtx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0.28, now);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(audioCtx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    const osc2 = audioCtx.createOscillator();
    const gain2 = audioCtx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880.00, now + 0.18);
    gain2.gain.setValueAtTime(0.32, now + 0.18);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    osc2.connect(gain2);
    gain2.connect(audioCtx.destination);
    osc2.start(now + 0.18);
    osc2.stop(now + 0.7);

    if ('vibrate' in navigator) {
      navigator.vibrate([150, 100, 250]);
    }
  } catch (err) {
    console.warn('[Audio Alert] Error playing chime:', err);
  }
}

let offRouteAudioTimer = null;
let isCurrentlyOffRoute = false;
let offRouteMutedByUser = false;

function playOffRouteBeep() {
  if (!audioAlertEnabled) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    const now = audioCtx.currentTime;

    // Dual-tone warning pulse: 440Hz (A4) -> 349.23Hz (F4)
    const osc1 = audioCtx.createOscillator();
    const gain1 = audioCtx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(440.0, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc1.connect(gain1);
    gain1.connect(audioCtx.destination);
    osc1.start(now);
    osc1.stop(now + 0.22);

    const osc2 = audioCtx.createOscillator();
    const gain2 = audioCtx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(349.23, now + 0.26);
    gain2.gain.setValueAtTime(0.28, now + 0.26);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    osc2.connect(gain2);
    gain2.connect(audioCtx.destination);
    osc2.start(now + 0.26);
    osc2.stop(now + 0.52);
  } catch (err) {
    console.warn('[OffRoute Audio] Error playing beep:', err);
  }
}

function startOffRouteAlert() {
  if (offRouteMutedByUser || !audioAlertEnabled) return;
  if (!offRouteAudioTimer) {
    playOffRouteBeep();
    offRouteAudioTimer = setInterval(() => {
      if (!offRouteMutedByUser && audioAlertEnabled && isCurrentlyOffRoute) {
        playOffRouteBeep();
      } else {
        stopOffRouteAlert();
      }
    }, 5000);
  }
}

function stopOffRouteAlert() {
  if (offRouteAudioTimer) {
    clearInterval(offRouteAudioTimer);
    offRouteAudioTimer = null;
  }
}

async function renderRiderCockpit() {
  document.body.classList.add('cockpit-active');
  cockpitActive = true;

  // Retrieve saved rider configuration
  let configStr = sessionStorage.getItem('riderConfig') || localStorage.getItem('riderConfig');
  let config = null;

  if (configStr) {
    try {
      config = JSON.parse(configStr);
    } catch {
      config = null;
    }
  }

  // Validate rider session
  if (!config || !config.rider || !config.event) {
    document.body.classList.remove('cockpit-active');
    cockpitActive = false;
    const app = document.getElementById('app');
    app.innerHTML = `
      <div style="min-height:80vh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center">
        <div style="max-width:440px;background:var(--card-bg, #fff);border:1px solid var(--border-color, #e5e7eb);border-radius:12px;padding:36px 28px;box-shadow:0 8px 24px rgba(0,0,0,0.06)">
          <h2 style="font-size:20px;font-weight:700;margin-bottom:8px;color:var(--text-primary, #111827)">Sesi Rider Belum Ditemukan</h2>
          <p style="font-size:14px;color:var(--text-secondary, #6b7280);line-height:1.5;margin-bottom:24px">
            Anda belum masuk ke sesi rider aktif. Masuk menggunakan nomor BIB dan PIN atau gunakan tautan personal registrasi Anda untuk mengakses Cockpit Telemetri.
          </p>
          <a href="/rider" data-link class="btn btn-primary" style="display:inline-block;padding:12px 24px;font-weight:700;text-decoration:none">
            Masuk ke Rider Portal →
          </a>
        </div>
      </div>
    `;
    return;
  }

  const { rider, event } = config;
  if (typeof verifyStoredRiderSession === 'function') {
    verifyStoredRiderSession().then((check) => {
      if (check && !check.ok && check.reason === 'SESSION_REVOKED' && window.location.pathname.startsWith('/rider/cockpit')) {
        if (typeof teardownRiderCockpit === 'function') teardownRiderCockpit();
        if (typeof showToast === 'function') {
          showToast('Sesi rider Anda telah diakhiri oleh panitia. Silakan login kembali.', 'info');
        }
        Router.navigate('/rider');
      }
    });
  }
  if (event && event.access_pin && !sessionStorage.getItem('event_pin_' + event.id)) {
    sessionStorage.setItem('event_pin_' + event.id, event.access_pin);
  }

  const app = document.getElementById('app');
  const nativeAndroid = /CycloPonRiderAPK\//.test(navigator.userAgent);
  app.innerHTML = `
    <div class="cockpit-container">

      <!-- Top Bar -->
      <div class="cockpit-topbar">
        <!-- Baris 1: Hub (Kiri) & BIB (Kanan) -->
        <div class="cockpit-topbar-row">
          <a href="/rider/setup" data-link class="cockpit-hub-link" title="Kembali ke Rider Hub">Hub</a>
          <span class="cockpit-bib-badge" title="Nomor Peserta BIB #${rider.bib}">BIB #${rider.bib}</span>
        </div>

        <!-- Baris 2: Toggle Layar Melek (Penuh 100%) -->
        <div class="cockpit-wake-row">
          <button id="btnToggleWakeLock" class="cockpit-pill-btn wake-lock-btn" title="Kunci Layar Selalu Menyala (Screen Wake Lock)">
            <span id="wakeStatusText">Layar Selalu Menyala: OFF</span>
          </button>
        </div>

        <!-- Baris 3: Menu Alat & Kontrol -->
        <div class="cockpit-tools-row">
          <button type="button" id="btnCockpitCpScan" class="cockpit-pill-btn tool-btn" title="Scan QR Check-In Pos Kontrol">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7"/>
              <rect x="14" y="3" width="7" height="7"/>
              <rect x="3" y="14" width="7" height="7"/>
              <path d="M14 14h3v3h-3zM17 17h4v4h-4z"/>
            </svg>
            <span id="cockpitCpScanLabel">Scan CP</span>
          </button>
          <button type="button" id="btnToggleTheme" class="cockpit-pill-btn tool-btn" title="Ganti Mode Terang / Gelap">
            <span id="themeText">Terang</span>
          </button>
          <button type="button" id="btnToggleFullscreen" class="cockpit-pill-btn tool-btn" title="Layar Penuh (Fullscreen)">
            <span>Fullscreen</span>
          </button>
          <button type="button" id="btnCockpitLogout" class="cockpit-pill-btn tool-btn danger" title="Keluar / Logout">
            <span>Keluar</span>
          </button>
        </div>
      </div>

      <!-- Check-In QR Checkpoint Status Strip -->
      <div id="cockpitCpStatusStrip" class="cockpit-cp-status-strip" style="display:none" aria-label="Status check-in pos"></div>

      <!-- Off-Route Warning Alert Banner -->
      <div id="cockpitOffRouteAlert" class="cockpit-offroute-banner">
        <div style="display:flex;align-items:center;gap:10px">
          <div>
            <div style="font-size:14px;letter-spacing:0.02em">KELUAR DARI RUTE RESMI!</div>
            <div id="cockpitDeviationText" style="font-size:12px;font-weight:600;opacity:0.9">Deviasi: +0m</div>
          </div>
        </div>
        <button id="btnDismissOffRoute" class="cockpit-offroute-mute-btn" title="Heningkan suara alarm peringatan">
          Matikan Suara
        </button>
      </div>

      <!-- Checkpoint Proximity Alert Banner (<200m) -->
      <div id="cockpitCpProximityAlert" class="cockpit-proximity-banner">
        <div style="display:flex;align-items:center;gap:10px">
          <div>
            <div id="cockpitProximityTitle" style="font-size:14px;letter-spacing:0.02em">MENDEKATI CHECKPOINT!</div>
            <div id="cockpitProximitySub" style="font-size:12px;font-weight:600;opacity:0.95">Jarak tersisa: 150m — Persiapkan kartu brevet / stampel kontrol</div>
          </div>
        </div>
        <button id="btnDismissProximityAlert" style="background:rgba(0,0,0,0.25);border:none;color:#FFF;padding:4px 8px;border-radius:4px;font-size:11px;font-weight:700;cursor:pointer">
          OK
        </button>
      </div>

      <!-- Primary Metrics Grid (4-box High Contrast) -->
      <section id="cockpitSosStatus" class="cockpit-sos-status" aria-live="polite" hidden>
        <div class="sos-status-heading">Status SOS</div>
        <strong id="cockpitSosStatusTitle"></strong>
        <p id="cockpitSosStatusTime"></p>
        <ol id="cockpitSosSteps"></ol>
        <div id="cockpitSosMessages"></div>
        <form id="cockpitSosReply">
          <label for="cockpitSosReplyText">Pesan untuk panitia</label>
          <input id="cockpitSosReplyText" maxlength="500" placeholder="Tambahkan informasi lokasi atau kondisi" required>
          <button type="submit">Kirim pesan</button>
          <span id="cockpitSosReplyResult" role="status"></span>
        </form>
        <p id="cockpitSosConnection" role="status"></p>
        <a id="cockpitSosCall" hidden>Hubungi panitia</a>
        <button id="cockpitSosDismiss" type="button" hidden>Tutup status selesai</button>
        <button id="cockpitSosAgain" type="button" hidden>Masih butuh bantuan</button>
      </section>
      <div class="cockpit-grid">
        <div class="cockpit-stat-box">
          <div class="cockpit-stat-label">
            Waktu Bergerak
          </div>
          <div class="cockpit-stat-value" id="cockpitMovingTime" style="font-size:22px">
            00:00:00
          </div>
          <div class="cockpit-stat-sub">Idle <span id="cockpitIdleTime">00:00:00</span></div>
        </div>

        <div class="cockpit-stat-box">
          <div class="cockpit-stat-label">
            Status Sinyal
          </div>
          <div class="cockpit-stat-value" id="cockpitGpsStatus" style="font-size:18px;color:var(--cockpit-green)">
            GPS Standby
          </div>
          <div class="cockpit-stat-sub" id="cockpitCoordsSub">Menunggu lokasi</div>
            ${nativeAndroid ? '<a id="cockpitOpenNativeGps" class="cockpit-gps-action" href="cyclopon://gps" hidden>Buka GPS</a>' : ''}
        </div>
      </div>

      <!-- Virtual COT Status -->
      <div class="cockpit-cp-card" id="cockpitCotCard" style="display:none;margin-top:10px">
        <div class="cockpit-cp-header">
          <div class="cockpit-cp-title">
            <span id="cockpitCotTitle">Virtual COT</span>
          </div>
          <span id="cockpitCotPill" class="cockpit-cp-status-pill safe">—</span>
        </div>
        <div class="cockpit-cp-details" style="margin-top:8px">
          <div class="cockpit-cp-detail-box">
            <div class="cockpit-cp-detail-lbl">Posisi COT</div>
            <div class="cockpit-cp-detail-val" id="cockpitCotKm">-- km</div>
          </div>
          <div class="cockpit-cp-detail-box">
            <div class="cockpit-cp-detail-lbl">Selisih</div>
            <div class="cockpit-cp-detail-val" id="cockpitCotDiff">-- km</div>
          </div>
        </div>
      </div>

    </div>

    <!-- Sticky Bottom Emergency Action Bar -->
    <div class="cockpit-bottom-bar">
      <button id="btnCockpitSos" class="cockpit-sos-btn" title="Kirim Sinyal SOS Darurat">
        <span class="sos-beacon">
          <span class="sos-beacon-ring"></span>
          <span class="sos-beacon-core"></span>
        </span>
        <span>SOS DARURAT</span>
      </button>
      <a href="/watch/${event.id}?from=cockpit" data-link class="cockpit-nav-btn" title="Buka Live Map">
        <svg class="nav-btn-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/>
          <line x1="8" y1="2" x2="8" y2="18"/>
          <line x1="16" y1="6" x2="16" y2="22"/>
        </svg>
        <span>LIVE MAP</span>
      </a>
    </div>

    <!-- SOS Modal Overlay -->
    <div id="cockpitSosModalOverlay" class="sos-modal-overlay" style="display:none">
      <div class="sos-modal-content">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
          <div style="display:flex;align-items:center;gap:8px">
            <h3 style="font-size:17px;font-weight:800;color:#EF4444;margin:0">Kirim Sinyal SOS Darurat</h3>
          </div>
          <button id="btnCloseCockpitSos" style="background:none;border:none;color:var(--cockpit-muted);font-size:20px;cursor:pointer">✕</button>
        </div>
        <p style="font-size:12px;color:var(--cockpit-muted);margin-bottom:14px">
          Sinyal SOS beserta posisi GPS Anda akan langsung dibroadcast ke panitia dan tim medis.
        </p>

        <label style="font-size:12px;font-weight:700;color:var(--cockpit-text);display:block;margin-bottom:6px">Pilih Jenis Situasi:</label>
        <div class="sos-type-grid">
          <button type="button" class="sos-type-btn active" data-type="MEDICAL">
            <strong>Medis / Cedera</strong>
            <small>Kram parah / dehidrasi</small>
          </button>
          <button type="button" class="sos-type-btn" data-type="CRASH">
            <strong>Tabrakan / Jatuh</strong>
            <small>Butuh ambulans</small>
          </button>
          <button type="button" class="sos-type-btn" data-type="MECHANICAL">
            <strong>Masalah Sepeda</strong>
            <small>Patah rantai / ban sobek</small>
          </button>
          <button type="button" class="sos-type-btn" data-type="EVACUATION">
            <strong>Evakuasi DNF</strong>
            <small>Menyerah / tidak kuat</small>
          </button>
        </div>

        <div style="margin-top:12px;margin-bottom:16px">
          <label style="font-size:12px;font-weight:700;color:var(--cockpit-text);display:block;margin-bottom:6px">
            Apa yang sedang Anda alami? <span style="font-weight:600;color:var(--cockpit-muted)">(opsional)</span>
          </label>
          <div class="sos-reason-chips" id="cockpitSosReasonChips">
            <button type="button" class="sos-reason-chip" data-reason="Pingsan">Pingsan</button>
            <button type="button" class="sos-reason-chip" data-reason="Patah tulang">Patah tulang</button>
            <button type="button" class="sos-reason-chip" data-reason="Dehidrasi">Dehidrasi</button>
            <button type="button" class="sos-reason-chip" data-reason="Sesak napas">Sesak napas</button>
            <button type="button" class="sos-reason-chip" data-reason="Luka / berdarah">Luka / berdarah</button>
            <button type="button" class="sos-reason-chip" data-reason="Ban bocor">Ban bocor</button>
            <button type="button" class="sos-reason-chip" data-reason="Rantai putus">Rantai putus</button>
            <button type="button" class="sos-reason-chip" data-reason="Tidak bisa lanjut">Tidak bisa lanjut</button>
          </div>
          <input type="text" id="cockpitSosMsgInput" placeholder="Contoh: Pingsan, sesak napas, lutut berdarah"
                 style="width:100%;padding:10px 12px;background:#FFFFFF;border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:13px">
          <small style="display:block;margin-top:6px;font-size:10.5px;color:var(--cockpit-muted)">
            Boleh dikosongkan. Lokasi GPS terakhir dikirim jika tersedia.
          </small>
        </div>

        <div style="display:flex;gap:10px">
          <button type="button" id="btnCancelCockpitSos" class="btn btn-outline" style="flex:1;padding:12px">Batal</button>
          <button type="button" id="btnConfirmCockpitSos" class="btn" style="flex:2;background:#EF4444;color:#FFF;font-weight:800;padding:12px;box-shadow:0 0 15px rgba(239,68,68,0.5)">
            KIRIM SEKARANG
          </button>
        </div>
        <p id="cockpitSosSendError" role="alert" style="color:#B91C1C" hidden></p>
      </div>
    </div>
  `;

  const sosPanel = document.getElementById('cockpitSosStatus');
  const sosConnection = document.getElementById('cockpitSosConnection');
  const sosLabels = ['Terkirim', 'Dikonfirmasi panitia', 'Bantuan menuju lokasi', 'Selesai'];
  const sosStates = ['SENT', 'ACKNOWLEDGED', 'DISPATCHED', 'RESOLVED'];
  let currentSos = null;
  let nativeTracking = false;
  let nativeSosBoost = false;
  let nativeSosBoostAt = 0;
  function nativeCommand(path) {
    const link = document.createElement('a');
    link.href = 'cyclopon://' + path;
    link.click();
  }
  function syncNativeSosMode() {
    if (!nativeAndroid) return;
    const wanted = nativeTracking && !!currentSos && !currentSos.resolved && currentSos.response_status !== 'RESOLVED';
    if (wanted && (!nativeSosBoost || Date.now() - nativeSosBoostAt >= 300000)) {
      nativeCommand('sos-tracking?active=1');
      nativeSosBoost = true;
      nativeSosBoostAt = Date.now();
    } else if (!wanted && nativeSosBoost) {
      if (nativeTracking) nativeCommand('sos-tracking?active=0');
      nativeSosBoost = false;
    }
  }
  let lastSosSnapshot = '';
  let sosPolling = false;
  let sosDisposed = false;
  let sosStatusTimer = null;
  function isSosOpen(alert = currentSos) {
    if (!alert) return false;
    return !alert.resolved && (alert.response_status || 'SENT') !== 'RESOLVED';
  }
  function stopSosPolling() {
    if (sosStatusTimer) {
      clearInterval(sosStatusTimer);
      sosStatusTimer = null;
    }
  }
  function syncSosPolling() {
    if (sosDisposed || document.hidden || !isSosOpen()) {
      stopSosPolling();
      return;
    }
    if (!sosStatusTimer) {
      sosStatusTimer = setInterval(pollSosStatus, 5000);
    }
  }
  function renderSosStatus(alert, responses = []) {
    if (sosDisposed || !alert) return;
    if (currentSos && Number(alert.id) < Number(currentSos.id)) return;
    const snapshot = JSON.stringify([alert, responses]);
    if (snapshot === lastSosSnapshot) return;
    lastSosSnapshot = snapshot;
    currentSos = alert;
    syncNativeSosMode();
    syncSosPolling();
    const status = alert.resolved ? 'RESOLVED' : (alert.response_status || 'SENT');
    const index = Math.max(0, sosStates.indexOf(status));
    if (status === 'RESOLVED' && localStorage.getItem(`sosDismissed_${alert.id}`)) {
      sosPanel.hidden = true;
      return;
    }
    sosPanel.hidden = false;
    sosPanel.dataset.status = status;
    document.getElementById('cockpitSosStatusTitle').textContent = index === 0
      ? 'Laporan terkirim, menunggu respons panitia' : sosLabels[index];
    const date = new Date(String(alert.response_at || alert.created_at).replace(' ', 'T') +
      (String(alert.response_at || alert.created_at).includes('T') ? '' : 'Z'));
    document.getElementById('cockpitSosStatusTime').textContent = Number.isNaN(date.getTime()) ? '' :
      `Pembaruan ${date.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB`;
    const steps = document.getElementById('cockpitSosSteps');
    steps.replaceChildren();
    sosLabels.forEach((label, i) => {
      const li = document.createElement('li');
      li.textContent = label;
      li.dataset.reached = String(i === 0 || i === index || responses.some(r => r.status === sosStates[i]));
      steps.append(li);
    });
    const messages = document.getElementById('cockpitSosMessages');
    messages.replaceChildren();
    const notes = responses.filter(r => r.message).slice(-5);
    if (!notes.length && alert.response_message) notes.push({ message: alert.response_message });
    notes.forEach(note => {
      const p = document.createElement('p');
      p.textContent = `${note.sender === 'RIDER' ? 'Anda' : 'Panitia'}: ${note.message}`;
      messages.append(p);
    });
    const call = document.getElementById('cockpitSosCall');
    const contact = String(alert.response_contact || '');
    call.hidden = !/^\+?[0-9]{8,15}$/.test(contact);
    if (!call.hidden) call.href = `tel:${contact}`;
    document.getElementById('cockpitSosDismiss').hidden = status !== 'RESOLVED';
    document.getElementById('cockpitSosAgain').hidden = status !== 'RESOLVED';
    document.getElementById('cockpitSosReply').hidden = status === 'RESOLVED';
  }
  async function pollSosStatus() {
    if (sosPolling || sosDisposed || document.hidden || !rider.token) return;
    sosPolling = true;
    try {
      const res = await fetch(`/api/events/${event.id}/sos/status`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rider_id: rider.id, token: rider.token, session_version: event.rider_session_version ?? 1 })
      });
      if (!res.ok) throw new Error('Status tidak tersedia');
      const data = await res.json();
      if (data.alert) renderSosStatus(data.alert, data.responses || []);
      syncNativeSosMode();
      syncSosPolling();
      sosConnection.textContent = '';
    } catch {
      if (currentSos && !sosDisposed) sosConnection.textContent = 'Status belum dapat diperbarui. Periksa koneksi Anda.';
    } finally { sosPolling = false; }
  }
  document.getElementById('cockpitSosDismiss').addEventListener('click', () => {
    if (currentSos) localStorage.setItem(`sosDismissed_${currentSos.id}`, '1');
    sosPanel.hidden = true;
  });
  document.getElementById('cockpitSosReply').addEventListener('submit', async e => {
    e.preventDefault();
    const input = document.getElementById('cockpitSosReplyText');
    const result = document.getElementById('cockpitSosReplyResult');
    const button = e.currentTarget.querySelector('button');
    if (!currentSos || !input.value.trim()) return;
    button.disabled = true;
    try {
      const res = await fetch(`/api/events/${event.id}/sos/reply`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rider_id: rider.id, token: rider.token, session_version: event.rider_session_version ?? 1,
          alert_id: currentSos.id, message: input.value.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Pesan gagal dikirim.');
      input.value = '';
      result.textContent = 'Pesan terkirim.';
      pollSosStatus();
    } catch (err) { result.textContent = err.message || 'Periksa koneksi.'; }
    finally { button.disabled = false; }
  });
  function onSosVisibilityChange() {
    if (sosDisposed) return;
    if (document.hidden) {
      stopSosPolling();
      return;
    }
    if (isSosOpen()) {
      pollSosStatus();
      syncSosPolling();
    }
  }
  document.addEventListener('visibilitychange', onSosVisibilityChange);
  Router.onUnmount(() => {
    sosDisposed = true;
    stopSosPolling();
    document.removeEventListener('visibilitychange', onSosVisibilityChange);
  });
  pollSosStatus();

  // ── State Variables ──
  let routeCoords = [];
  let gpxPoints = [];
  let routeClimbs = [];
  let totalElevGain = 0;
  let checkpoints = [];
  let riderSplits = [];
  let totalKm = 0;
  let currentLat = null;
  let currentLng = null;
  let coveredKm = 0;
  let totalGroundKm = null;
  let lastNearestIndex = null;
  let lastOdoLat = null;
  let lastOdoLng = null;
  let movingSeconds = 0;
  // Idle dihitung dari jarak tempuh antar fix GPS, bukan dari kecepatan.
  let idleSeconds = 0;
  let lastMoveLat = null;
  let lastMoveLng = null;
  let lastMoveTimeMs = null;
  const IDLE_THRESHOLD_M = 30;
  let currentBatteryLevel = null;
  let deviceBatteryManager = null;
  let batteryChangeHandler = null;
  let startTime = Date.now();
  let lastCoveredKm = 0;
  let cotStatusCache = null;

  // ── Device Battery API Listener ──
  if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
    navigator.getBattery().then(batt => {
      deviceBatteryManager = batt;
      batteryChangeHandler = () => {
        const norm = typeof normalizeBattery === 'function' ? normalizeBattery(batt.level) : Math.round(batt.level * 100);
        if (norm != null) {
          currentBatteryLevel = norm;
          const el = document.getElementById('cockpitBattery');
          if (el) el.textContent = `${norm}%`;
        }
      };
      batteryChangeHandler();
      batt.addEventListener('levelchange', batteryChangeHandler);
      batt.addEventListener('chargingchange', batteryChangeHandler);
    }).catch(err => {
      console.log('[Cockpit Battery API] Info:', err.message);
    });
  }

  // ── 1. Wake Lock API ──
  const btnWakeLock = document.getElementById('btnToggleWakeLock');
  const wakeStatusText = document.getElementById('wakeStatusText');
  let screenAwakeWanted = nativeAndroid ? localStorage.getItem('cyclopon_screen_awake') === '1' : true;

  async function activateWakeLock() {
    if ('wakeLock' in navigator) {
      try {
        cockpitWakeLock = await navigator.wakeLock.request('screen');
        cockpitWakeLock.addEventListener('release', () => {
          btnWakeLock?.classList.remove('wake-active');
          if (wakeStatusText) wakeStatusText.textContent = 'Layar Selalu Menyala: OFF';
        });
        btnWakeLock?.classList.add('wake-active');
        if (wakeStatusText) wakeStatusText.textContent = 'Layar Selalu Menyala: AKTIF';
      } catch (err) {
        console.warn('[Cockpit WakeLock] Failed to request:', err);
        btnWakeLock?.classList.remove('wake-active');
        if (wakeStatusText) wakeStatusText.textContent = 'Layar Selalu Menyala: OFF';
      }
    } else {
      if (wakeStatusText) wakeStatusText.textContent = 'Layar Selalu Menyala (Tidak Didukung)';
    }
  }

  async function releaseWakeLock() {
    if (cockpitWakeLock) {
      try {
        await cockpitWakeLock.release();
        cockpitWakeLock = null;
      } catch { /* ignore */ }
    }
    btnWakeLock?.classList.remove('wake-active');
    if (wakeStatusText) wakeStatusText.textContent = 'Layar Selalu Menyala: OFF';
  }

  btnWakeLock?.addEventListener('click', () => {
    if (nativeAndroid) {
      screenAwakeWanted = !screenAwakeWanted;
      localStorage.setItem('cyclopon_screen_awake', screenAwakeWanted ? '1' : '0');
      nativeCommand('screen?active=' + (screenAwakeWanted ? '1' : '0'));
      btnWakeLock.classList.toggle('wake-active', screenAwakeWanted);
      if (wakeStatusText) wakeStatusText.textContent = 'Layar Selalu Menyala: ' + (screenAwakeWanted ? 'AKTIF' : 'OFF');
      return;
    }
    screenAwakeWanted = !screenAwakeWanted;
    if (cockpitWakeLock) releaseWakeLock();
    else activateWakeLock();
  });

  function onWakeLockVisibilityChange() {
    if (cockpitActive && !nativeAndroid && screenAwakeWanted && document.visibilityState === 'visible' && !cockpitWakeLock) {
      activateWakeLock();
    }
  }
  document.addEventListener('visibilitychange', onWakeLockVisibilityChange);

  if (nativeAndroid) {
    nativeCommand('screen?active=' + (screenAwakeWanted ? '1' : '0'));
    btnWakeLock?.classList.toggle('wake-active', screenAwakeWanted);
    if (wakeStatusText) wakeStatusText.textContent = 'Layar Selalu Menyala: ' + (screenAwakeWanted ? 'AKTIF' : 'OFF');
  } else if (screenAwakeWanted) activateWakeLock();
  Router.onUnmount(() => {
    document.removeEventListener('visibilitychange', onWakeLockVisibilityChange);
    if (nativeAndroid) nativeCommand('screen?active=0');
  });

  // ── 2. Fullscreen Toggle ──
  const btnFullscreen = document.getElementById('btnToggleFullscreen');
  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      btnFullscreen.textContent = 'Keluar Fullscreen';
    } else {
      document.exitFullscreen().catch(() => {});
      btnFullscreen.textContent = 'Fullscreen';
    }
  });

  // Register teardown on router unmount
  if (typeof Router !== 'undefined' && typeof Router.onUnmount === 'function') {
    Router.onUnmount(teardownRiderCockpit);
  }

  // ── 3. Moving & Idle Clock ──
  // Durasi dihitung dari perpindahan nyata (lihat updateTelemetry), bukan dari kecepatan.
  const movingTimeEl = document.getElementById('cockpitMovingTime');
  const idleTimeEl = document.getElementById('cockpitIdleTime');
  const formatClock = (totalSec) => {
    const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    return `${hrs}:${mins}:${secs}`;
  };
  if (cockpitTimerInterval) clearInterval(cockpitTimerInterval);
  cockpitTimerInterval = setInterval(() => {
    if (!cockpitActive) return;
    if (movingTimeEl) movingTimeEl.textContent = formatClock(movingSeconds);
    if (idleTimeEl) idleTimeEl.textContent = formatClock(idleSeconds);
  }, 1000);

  // ── 4. Fetch Event & Checkpoints & GPX ──
  try {
    const cockpitEventPin = sessionStorage.getItem('event_pin_' + event.id) || '';
    const cockpitEventHeaders = cockpitEventPin ? { 'x-event-pin': cockpitEventPin } : {};
    const [eventRes, cpRes, splitRes] = await Promise.all([
      fetch(`/api/events/${event.id}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null),
      fetch(`/api/events/${event.id}/checkpoints`, { headers: cockpitEventHeaders, cache: 'no-store' }).then(r => r.json()).catch(() => []),
      fetch(`/api/riders/${rider.id}/splits`, { headers: cockpitEventHeaders, cache: 'no-store' }).then(r => r.json()).catch(() => [])
    ]);

    if (cpRes && Array.isArray(cpRes)) {
      checkpoints = cpRes.sort((a, b) => a.km_distance - b.km_distance);
    }
    if (splitRes && Array.isArray(splitRes)) {
      riderSplits = splitRes;
    }
    renderCockpitCpStatus();

    if (eventRes && eventRes.gpx_path) {
      try {
        const savedPin = sessionStorage.getItem('event_pin_' + event.id) || '';
        const gpxRes = await fetch(eventRes.gpx_path, {
          headers: savedPin ? { 'x-event-pin': savedPin } : {}
        });
        if (!gpxRes.ok) throw new Error(`HTTP ${gpxRes.status}`);
        const gpxText = await gpxRes.text();
        const parsed = parseGpxData(gpxText);
        routeCoords = parsed.coords || [];
        gpxPoints = parsed.points || [];
        routeClimbs = parsed.climbs || (typeof detectClimbs === 'function' ? detectClimbs(gpxPoints) : []);
        totalKm = parsed.stats?.totalKm || totalRouteKm(routeCoords);
        totalElevGain = parsed.stats?.elevGain || 0;
      } catch (e) {
        console.warn('[Cockpit] Failed to parse GPX:', e);
      }
    }
  } catch (err) {
    console.warn('[Cockpit] Init fetch error:', err);
  }

  // Empty route fallback handling
  if (!routeCoords.length) {
    totalKm = 0;
    gpxPoints = [];
    routeClimbs = [];
    totalElevGain = 0;
  }

  // Resume progress after a reload / reopen from the rider's last server-persisted
  // position, so the corridor starts on the correct leg instead of at km 0.
  let resumePoint = null;
  if (routeCoords.length) {
    try {
      const resumePin = sessionStorage.getItem('event_pin_' + event.id) || '';
      const latestRes = await fetch(`/api/events/${event.id}/positions/latest`, {
        headers: resumePin ? { 'x-event-pin': resumePin } : {}
      });
      if (latestRes.ok) {
        const latestList = await latestRes.json();
        const mine = Array.isArray(latestList)
          ? latestList.find(p => Number(p.rider_id) === Number(rider.id))
          : null;
        if (mine) {
          const seedLat = Number(mine.latitude);
          const seedLng = Number(mine.longitude);
          const seedKm = Number(mine.max_distance_km ?? mine.distance_km ?? 0) || 0;
          if (Number.isFinite(seedLat) && Number.isFinite(seedLng) && seedKm > 0) {
            const seedNearest = findNearestRoutePoint(seedLat, seedLng, routeCoords, totalKm, null, seedKm);
            if (seedNearest.distanceKm > 0) {
              lastNearestIndex = seedNearest.index;
              totalGroundKm = Math.round(Math.max(seedKm, seedNearest.distanceKm) * 100) / 100;
              lastOdoLat = seedLat;
              lastOdoLng = seedLng;
              resumePoint = { lat: seedLat, lng: seedLng };
            }
          }
        }
      }
    } catch (e) {
      console.warn('[Cockpit] Resume progress failed:', e);
    }
  }

  const climbSumInit = document.getElementById('cockpitClimbSummarySub');
  if (climbSumInit) climbSumInit.textContent = routeClimbs.length ? `${routeClimbs.length} Tanjakan Terdeteksi` : 'Tidak ada data tanjakan';

  // Initial Checkpoint state
  updateCheckpointWidget(0, 0);

  // Initial Virtual COT state + polling (10s)
  refreshCotStatus();
  if (cockpitCotTimer) clearInterval(cockpitCotTimer);
  cockpitCotTimer = setInterval(refreshCotStatus, 10000);

  // ── 5. Telemetry Update Handler ──
  // Parameter speed dipertahankan agar pemanggil lama tetap valid, tetapi tidak dipakai:
  // cockpit ini fokus pada pergerakan, jarak, dan idle.
  function updateTelemetry(lat, lng, speedKmh, batteryLevel = null, isKmh = true) {
    currentLat = lat;
    currentLng = lng;

    // Hitung perpindahan nyata sejak fix terakhir untuk menentukan bergerak / diam.
    const nowMs = Date.now();
    if (lastMoveLat != null && lastMoveLng != null && lastMoveTimeMs != null) {
      const elapsedSec = Math.round((nowMs - lastMoveTimeMs) / 1000);
      // Abaikan celah panjang (sinyal hilang) agar tidak dihitung sebagai waktu diam.
      if (elapsedSec > 0 && elapsedSec <= 180) {
        const movedM = haversineMeters(lastMoveLat, lastMoveLng, lat, lng);
        if (movedM >= IDLE_THRESHOLD_M) {
          movingSeconds += elapsedSec;
        } else {
          idleSeconds += elapsedSec;
        }
      }
    }
    lastMoveLat = lat;
    lastMoveLng = lng;
    lastMoveTimeMs = nowMs;

    // Battery Display with Multi-Format Normalization
    if (batteryLevel != null) {
      const norm = typeof normalizeBattery === 'function' ? normalizeBattery(batteryLevel) : Math.round(Number(batteryLevel));
      if (norm != null) {
        currentBatteryLevel = norm;
      }
    }
    const battEl = document.getElementById('cockpitBattery');
    if (battEl) {
      battEl.textContent = currentBatteryLevel != null ? `${currentBatteryLevel}%` : '--%';
    }

    // Nearest point & distance covered (protecting loop course from false finish)
    const nearest = findNearestRoutePoint(lat, lng, routeCoords, totalKm, lastNearestIndex, totalGroundKm);
    lastNearestIndex = nearest.index;
    const offRouteInfo = checkOffRoute(lat, lng, routeCoords, 100);

    // Ground odometer: accumulate real GPS displacement across fixes (especially active when off-route)
    if (lastOdoLat != null && lastOdoLng != null) {
      const stepKm = typeof haversineKm === 'function' ? haversineKm(lastOdoLat, lastOdoLng, lat, lng) : 0;
      if (stepKm >= 0.003 && stepKm < 3.0) {
        totalGroundKm = Math.round(((totalGroundKm || nearest.distanceKm) + stepKm) * 100) / 100;
      }
    } else {
      totalGroundKm = (nearest.distanceKm > 0 && nearest.progressPct < 50) ? nearest.distanceKm : 0;
    }
    lastOdoLat = lat;
    lastOdoLng = lng;

    coveredKm = offRouteInfo.isOffRoute
      ? Math.max(nearest.distanceKm, Math.round((totalGroundKm || nearest.distanceKm) * 10) / 10)
      : nearest.distanceKm;
    document.getElementById('cockpitGpsStatus').textContent = 'GPS Terhubung';
    document.getElementById('cockpitCoordsSub').textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    // Update OLED Dark Pocket Mode Display
    const oledDist = document.getElementById('oledDistVal');
    if (oledDist) {
      const hrs = String(Math.floor(movingSeconds / 3600)).padStart(2, '0');
      const mins = String(Math.floor((movingSeconds % 3600) / 60)).padStart(2, '0');
      const secs = String(movingSeconds % 60).padStart(2, '0');
      oledDist.textContent = `${coveredKm.toFixed(1)} km • Gowes ${hrs}:${mins}:${secs}`;
    }

    // Off-Route Check (Sound-Only Alert, No Vibration)
    const offRouteBanner = document.getElementById('cockpitOffRouteAlert');
    if (offRouteInfo.isOffRoute) {
      isCurrentlyOffRoute = true;
      if (offRouteBanner) {
        offRouteBanner.classList.add('active');
      }
      const devEl = document.getElementById('cockpitDeviationText');
      if (devEl) {
        devEl.textContent = `Deviasi: +${offRouteInfo.deviationMeters}m dari trek${offRouteMutedByUser ? ' (Suara diheningkan)' : ''}`;
      }
      if (!offRouteMutedByUser) {
        startOffRouteAlert();
      }
    } else {
      // Rider kembali ke rute resmi (Auto-Stop & Reset status)
      if (isCurrentlyOffRoute) {
        isCurrentlyOffRoute = false;
        offRouteMutedByUser = false;
        stopOffRouteAlert();
        const btnMute = document.getElementById('btnDismissOffRoute');
        if (btnMute) {
          btnMute.innerHTML = 'Matikan Suara';
          btnMute.classList.remove('muted');
        }
      }
      if (offRouteBanner) {
        offRouteBanner.classList.remove('active');
      }
      stopOffRouteAlert();
    }

    // Checkpoint Calculation (simple progress fill towards next checkpoint)
    updateCheckpointWidget(coveredKm);
  }

  function updateCheckpointWidget(currentCoveredKm) {
    lastCoveredKm = currentCoveredKm;
    renderCotWidget(currentCoveredKm);

    if (!checkpoints.length) return;

    // Find next checkpoint
    const nextCp = checkpoints.find(cp => cp.km_distance > currentCoveredKm) || checkpoints[checkpoints.length - 1];
    const isPastAll = currentCoveredKm >= checkpoints[checkpoints.length - 1].km_distance;

    if (isPastAll) {
      document.getElementById('cockpitCpProximityAlert')?.classList.remove('active');
      return;
    }

    const distToCp = Math.max(0, Math.round((nextCp.km_distance - currentCoveredKm) * 10) / 10);

    // Checkpoint Proximity Detection (< 200m / 0.2km)
    const proxBanner = document.getElementById('cockpitCpProximityAlert');
    const proxTitle = document.getElementById('cockpitProximityTitle');
    const proxSub = document.getElementById('cockpitProximitySub');

    if (distToCp <= 0.2 && distToCp >= 0) {
      const cpKey = nextCp.id != null ? `cp_${nextCp.id}` : `cp_${nextCp.name}_${nextCp.km_distance}`;
      if (!notifiedCpSet.has(cpKey)) {
        notifiedCpSet.add(cpKey);
        playCheckpointChime();
      }
      if (proxBanner) {
        proxBanner.classList.add('active');
        if (proxTitle) proxTitle.textContent = `MENDEKATI ${nextCp.name.toUpperCase()}!`;
        if (proxSub) {
          const meters = Math.max(10, Math.round(distToCp * 1000));
          proxSub.textContent = `Jarak tersisa: ${meters}m (KM ${nextCp.km_distance}) • Siapkan kartu brevet / stampel kontrol`;
        }
      }
    } else if (distToCp > 0.3) {
      if (proxBanner) proxBanner.classList.remove('active');
    }
  }

  // ── Virtual COT widget ──────────────────────────────────────
  function renderCotWidget(km) {
    const card = document.getElementById('cockpitCotCard');
    if (!card) return;

    const data = cotStatusCache;
    if (!data || !data.enabled) {
      card.style.display = 'none';
      return;
    }

    card.style.display = 'block';

    const titleEl = document.getElementById('cockpitCotTitle');
    const pillEl = document.getElementById('cockpitCotPill');
    const kmEl = document.getElementById('cockpitCotKm');
    const diffEl = document.getElementById('cockpitCotDiff');

    const cotKm = Number(data.distance_km) || 0;
    const riderKm = Number(km) || 0;
    const diff = riderKm - cotKm;
    const diffStr = `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} km`;
    const paceStr = data.pace ? ` · ${data.pace} km/jam` : '';

    const setPill = (text, cls) => {
      if (!pillEl) return;
      pillEl.textContent = text;
      pillEl.className = `cockpit-cp-status-pill ${cls}`;
    };

    if (kmEl) kmEl.textContent = `${cotKm.toFixed(1)} km`;
    if (diffEl) diffEl.textContent = diffStr;

    // DNF is sticky — checked first
    const dnfIds = (data.dnf_riders || []).map(r => Number(r.rider_id));
    if (dnfIds.includes(Number(rider.id))) {
      if (titleEl) titleEl.textContent = 'Virtual COT — DNF';
      setPill('DNF', 'late');
      return;
    }

    if (data.status === 'NOT_STARTED') {
      if (titleEl) titleEl.textContent = `Virtual COT · mulai ${data.start_time || '—'} WIB · selesai ±${data.end_time || '—'} WIB${paceStr}`;
      setPill('BELUM MULAI', 'warning');
      return;
    }

    if (data.status === 'FINISHED') {
      if (titleEl) titleEl.textContent = `Virtual COT — selesai ±${data.end_time || '—'} WIB`;
      setPill('SELESAI', 'safe');
      return;
    }

    if (data.evaluation && (data.evaluation.state === 'deferred' || data.evaluation.state === 'disabled')) {
      if (titleEl) titleEl.textContent = `Virtual COT${paceStr}`;
      setPill('TERTUNDA', 'warning');
      return;
    }

    if (titleEl) titleEl.textContent = `Virtual COT${paceStr}`;

    if (diff >= 1) {
      setPill(`AMAN (+${diff.toFixed(1)} km)`, 'safe');
    } else if (diff >= -1) {
      setPill(`ME PET (${diffStr})`, 'warning');
    } else {
      setPill(`TERTINGGAL (${diffStr})`, 'late');
    }
  }

  async function refreshCotStatus() {
    if (!cockpitActive) return;
    try {
      const savedPin = sessionStorage.getItem('event_pin_' + event.id) || '';
      const res = await fetch(`/api/events/${event.id}/virtual-cot`, {
        headers: savedPin ? { 'x-event-pin': savedPin } : {}
      });
      if (!res.ok) return;
      cotStatusCache = await res.json();
      renderCotWidget(lastCoveredKm);
    } catch (err) {
      // Silent: COT widget is an enhancement, never break the cockpit
    }
  }

  // ── 7. Resilient WebSocket Live Telemetry Listener ──
  function connectCockpitWs() {
    if (!cockpitActive) return;
    if (cockpitWsReconnectTimer) {
      clearTimeout(cockpitWsReconnectTimer);
      cockpitWsReconnectTimer = null;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const cockpitPin = sessionStorage.getItem('event_pin_' + event.id) || '';
    const cockpitWsQuery = `event_id=${event.id}${cockpitPin ? `&pin=${encodeURIComponent(cockpitPin)}` : ''}`;
    cockpitWs = new WebSocket(`${proto}//${window.location.host}/traccar-ws?${cockpitWsQuery}`);

    cockpitWs.onopen = () => {
      if (!cockpitActive) return;
      cockpitWsBackoffMs = 2000;
      console.log('[Cockpit WS] Connected to live telemetri stream');
    };

    cockpitWs.onmessage = e => {
      try {
        const data = JSON.parse(e.data);
        if (data.positions && Array.isArray(data.positions)) {
          data.positions.forEach(pos => {
            // Check if this position matches our rider BIB or traccar device
            const rawUnique = String(pos.uniqueId || pos.deviceId || '').trim();
            const matchesRider = rawUnique.includes(rider.bib) ||
                                 rawUnique === config.traccar?.deviceIdentifier ||
                                 pos.deviceId === rider.traccar_device_id;

            if (matchesRider) {
              const rawSpeed = Number(pos.speed || 0);
              const isKmh = !!pos.isKmh;
              const rawBatt = pos.attributes?.batteryLevel != null
                ? pos.attributes.batteryLevel
                : (pos.battery != null ? pos.battery : null);
              updateTelemetry(pos.latitude, pos.longitude, rawSpeed, rawBatt, isKmh);
            }
          });
        }
      } catch (err) {
        console.warn('[Cockpit WS] Error processing message:', err);
      }
    };

    cockpitWs.onclose = () => {
      if (!cockpitActive) return;
      console.log(`[Cockpit WS] Connection closed. Reconnecting in ${cockpitWsBackoffMs / 1000}s...`);
      cockpitWsReconnectTimer = setTimeout(() => {
        if (cockpitActive) connectCockpitWs();
      }, cockpitWsBackoffMs);
      cockpitWsBackoffMs = Math.min(Math.round(cockpitWsBackoffMs * 1.5), 15000);
    };

    cockpitWs.onerror = err => {
      console.warn('[Cockpit WS] Error:', err);
    };
  }

  connectCockpitWs();

  // ── 8. Real Browser Geolocation Watcher with Offline Resilience ──
  let lastCockpitReportTime = 0;
  let offlineTelemetryQueue = [];
  try {
    const saved = localStorage.getItem('cyclopon_cockpit_offline');
    if (saved) offlineTelemetryQueue = JSON.parse(saved);
  } catch (e) {
    offlineTelemetryQueue = [];
  }

  if (nativeAndroid) {
    let lastNativeFixTime = 0;
    const gpsStatus = document.getElementById('cockpitGpsStatus');
    const coordsStatus = document.getElementById('cockpitCoordsSub');
    const openGps = document.getElementById('cockpitOpenNativeGps');
    function applyNativeLocation(state) {
      const sameRider = Number(state?.eventId) === Number(event.id) &&
        Number(state?.bib) === Number(rider.bib) && !!String(rider.bib || '').trim();
      nativeTracking = !!state?.tracking && sameRider;
      syncNativeSosMode();
      const loc = state?.location;
      const fresh = nativeTracking && loc && Number.isFinite(Number(loc.lat)) &&
        Number.isFinite(Number(loc.lng)) && Number(loc.time) > 0 && Date.now() - Number(loc.time) < 120000;
      openGps.hidden = nativeTracking;
      if (!fresh) {
        currentLat = null;
        currentLng = null;
        lastMoveTimeMs = null;
        gpsStatus.textContent = nativeTracking ? 'Menunggu GPS' : 'GPS Standby';
        coordsStatus.textContent = nativeTracking ? 'Menunggu lokasi akurat' : 'Pelacakan belum aktif';
        return;
      }
      if (Number(loc.time) === lastNativeFixTime) return;
      lastNativeFixTime = Number(loc.time);
      updateTelemetry(Number(loc.lat), Number(loc.lng), Math.max(0, Number(loc.speed) || 0) * 3.6, currentBatteryLevel, true);
    }
    const onNativeLocation = e => applyNativeLocation(e.detail);
    window.addEventListener('cyclopon-native-location', onNativeLocation);
    applyNativeLocation(window.CycloPonNativeLocation);
    const nativeFreshnessTimer = setInterval(() => applyNativeLocation(window.CycloPonNativeLocation), 15000);
    Router.onUnmount(() => {
      window.removeEventListener('cyclopon-native-location', onNativeLocation);
      clearInterval(nativeFreshnessTimer);
    });
  } else if ('geolocation' in navigator) {
    cockpitGeoWatchId = navigator.geolocation.watchPosition(
      pos => {
        // GPS Accuracy & Jitter Filter: Ignore fixes with excessive error (> 100m)
        if (pos.coords.accuracy && pos.coords.accuracy > 100) {
          return;
        }

        const rawSpeed = pos.coords.speed != null ? pos.coords.speed * 3.6 : 0;
        updateTelemetry(pos.coords.latitude, pos.coords.longitude, rawSpeed, currentBatteryLevel, true);

        // If Pocket Mode (GpsKeeper) is actively running, let GpsKeeper handle server reporting
        // to prevent duplicate simultaneous telemetry submissions & distance jumps!
        if (window.GpsKeeper && GpsKeeper.isActive()) {
          return;
        }

        // Auto-report telemetry to server every 5 seconds for live tracking
        const now = Date.now();
        if (now - lastCockpitReportTime >= 5000) {
          lastCockpitReportTime = now;
          const point = {
            rider_id: rider.id,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            // Cockpit tidak menghitung kecepatan; kirim 0 agar kolom warisan tetap terisi.
            speed: 0,
            distance_km: coveredKm,
            battery: currentBatteryLevel,
            recorded_at: new Date().toISOString()
          };

          const payload = offlineTelemetryQueue.length > 0
            ? { positions: [...offlineTelemetryQueue, point] }
            : point;

          const historyPin = sessionStorage.getItem('event_pin_' + event.id) || '';
          fetch(`/api/events/${event.id}/history`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(historyPin ? { 'x-event-pin': historyPin } : {}),
              ...(rider && rider.token ? { 'x-rider-token': rider.token } : {})
            },
            body: JSON.stringify(payload)
          }).then(res => {
            if (res.ok) {
              offlineTelemetryQueue = [];
              try { localStorage.removeItem('cyclopon_cockpit_offline'); } catch (e) {}
            } else {
              offlineTelemetryQueue.push(point);
              if (offlineTelemetryQueue.length > 100) offlineTelemetryQueue.shift();
              try { localStorage.setItem('cyclopon_cockpit_offline', JSON.stringify(offlineTelemetryQueue)); } catch (e) {}
            }
          }).catch(() => {
            offlineTelemetryQueue.push(point);
            if (offlineTelemetryQueue.length > 100) offlineTelemetryQueue.shift();
            try { localStorage.setItem('cyclopon_cockpit_offline', JSON.stringify(offlineTelemetryQueue)); } catch (e) {}
          });
        }
      },
      err => console.log('[Cockpit Geolocation] Info:', err.message),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }

  // Initial update: resume from the persisted position when available, otherwise route start
  if (!nativeAndroid && routeCoords.length) {
    if (resumePoint) {
      updateTelemetry(resumePoint.lat, resumePoint.lng, 0, currentBatteryLevel, true);
    } else {
      updateTelemetry(routeCoords[0][0], routeCoords[0][1], 0, currentBatteryLevel, true);
    }
  }

  // Manual Mute / Unmute off-route audio alert button
  const btnDismissOffRoute = document.getElementById('btnDismissOffRoute');
  btnDismissOffRoute?.addEventListener('click', () => {
    if (!offRouteMutedByUser) {
      // Rider menonaktifkan suara secara manual
      offRouteMutedByUser = true;
      stopOffRouteAlert();
      btnDismissOffRoute.innerHTML = 'Terhening';
      btnDismissOffRoute.classList.add('muted');
      const devEl = document.getElementById('cockpitDeviationText');
      if (devEl) {
        devEl.textContent = devEl.textContent.replace(' (Suara diheningkan)', '') + ' (Suara diheningkan)';
      }
      showToast('Suara keluar rute diheningkan', 'info');
    } else {
      // Rider mengaktifkan kembali suara
      offRouteMutedByUser = false;
      btnDismissOffRoute.innerHTML = 'Matikan Suara';
      btnDismissOffRoute.classList.remove('muted');
      startOffRouteAlert();
      const devEl = document.getElementById('cockpitDeviationText');
      if (devEl) {
        devEl.textContent = devEl.textContent.replace(' (Suara diheningkan)', '');
      }
      showToast('Suara keluar rute diaktifkan kembali', 'info');
    }
  });

  // Dismiss Checkpoint Proximity banner button
  document.getElementById('btnDismissProximityAlert')?.addEventListener('click', () => {
    document.getElementById('cockpitCpProximityAlert')?.classList.remove('active');
  });

  // ── Scan QR Checkpoint Status Strip & Sync ──
  const cockpitCheckIconSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

  function fmtCockpitWibTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function renderCockpitCpStatus() {
    const scanLabel = document.getElementById('cockpitCpScanLabel');
    if (scanLabel && checkpoints.length) {
      scanLabel.textContent = `Scan CP (${riderSplits.length}/${checkpoints.length})`;
    }
    const stripEl = document.getElementById('cockpitCpStatusStrip');
    if (!stripEl) return;
    if (!checkpoints.length) {
      stripEl.style.display = 'none';
      stripEl.innerHTML = '';
      return;
    }
    const sorted = [...checkpoints].sort((a, b) => Number(a.km_distance) - Number(b.km_distance));
    const splitMap = new Map(riderSplits.map(s => [Number(s.checkpoint_id), s]));
    stripEl.style.display = 'flex';
    stripEl.innerHTML = sorted.map((cp, idx) => {
      const label = typeof formatCheckpointCode === 'function'
        ? formatCheckpointCode(sorted, idx)
        : (cp.name || `CP ${idx + 1}`);
      const sp = splitMap.get(Number(cp.id));
      if (sp) {
        const isPending = sp.verification_status === 'PENDING_VERIFY';
        const isOver = sp.status === 'OVER_COT';
        const cls = isPending || isOver ? 'is-warn' : 'is-done';
        const timeTxt = fmtCockpitWibTime(sp.arrival_time);
        const suffix = isPending ? 'Pending' : (isOver ? 'COT' : '');
        return `<span class="cockpit-cp-chip ${cls}" title="${escapeHtml(cp.name)}">${cockpitCheckIconSvg}<span>${escapeHtml(label)} · ${escapeHtml(timeTxt)}${suffix ? ' ' + suffix : ''}</span></span>`;
      }
      return `<span class="cockpit-cp-chip is-pending" title="${escapeHtml(cp.name)}">${escapeHtml(label)} · Belum</span>`;
    }).join('');
  }

  async function refreshCockpitSplits() {
    if (!cockpitActive) return;
    try {
      const pin = sessionStorage.getItem('event_pin_' + event.id) || '';
      const headers = pin ? { 'x-event-pin': pin } : {};
      const res = await fetch(`/api/riders/${rider.id}/splits`, { headers, cache: 'no-store' });
      if (!res.ok) return;
      const fresh = await res.json();
      if (Array.isArray(fresh) && cockpitActive) {
        riderSplits = fresh;
        renderCockpitCpStatus();
      }
    } catch {}
  }

  const onCockpitVisibilityChange = () => {
    if (!cockpitActive) {
      document.removeEventListener('visibilitychange', onCockpitVisibilityChange);
      return;
    }
    if (document.visibilityState === 'visible') {
      refreshCockpitSplits();
    }
  };
  document.addEventListener('visibilitychange', onCockpitVisibilityChange);

  // ── Scan QR Checkpoint from Cockpit ──
  document.getElementById('btnCockpitCpScan')?.addEventListener('click', () => {
    if (typeof window.openCpQrScanner !== 'function') {
      showToast('Komponen scanner belum siap. Muat ulang halaman.', 'error');
      return;
    }
    window.openCpQrScanner({
      riderConfig: config,
      checkpoints,
      existingSplits: riderSplits,
      onSplitsSynced: (freshSplits, freshCps) => {
        if (Array.isArray(freshCps) && freshCps.length && !checkpoints.length) {
          checkpoints = [...freshCps].sort((a, b) => Number(a.km_distance) - Number(b.km_distance));
        }
        if (Array.isArray(freshSplits)) {
          riderSplits = freshSplits;
        }
        renderCockpitCpStatus();
      },
      onCheckInSuccess: (data) => {
        if (data && data.split && !riderSplits.some(s => Number(s.checkpoint_id) === Number(data.split.checkpoint_id))) {
          riderSplits.push(data.split);
          renderCockpitCpStatus();
        }
      }
    });
  });

  // ── Auto & Manual Dark / Light Mode ──
  const btnToggleTheme = document.getElementById('btnToggleTheme');
  const themeText = document.getElementById('themeText');
  const savedNight = localStorage.getItem('cyclopon_cockpit_night');
  let nightModeActive = false;
  if (savedNight !== null) {
    nightModeActive = savedNight === 'true';
  } else {
    const curHour = new Date().getHours();
    nightModeActive = curHour < 6 || curHour >= 18;
  }
  const cockpitContainer = document.querySelector('.cockpit-container');
  const bottomBar = document.querySelector('.cockpit-bottom-bar');

  function updateThemeButton(isNight) {
    if (themeText) themeText.textContent = isNight ? 'Terang' : 'Gelap';
    if (btnToggleTheme) {
      btnToggleTheme.title = isNight ? 'Beralih ke Mode Terang (Siang)' : 'Beralih ke Mode Gelap (Malam/AMOLED)';
    }
  }

  function applyNightMode(isNight) {
    if (isNight) {
      document.body.classList.add('night-mode');
      cockpitContainer?.classList.add('night-mode');
      bottomBar?.classList.add('night-mode');
    } else {
      document.body.classList.remove('night-mode');
      cockpitContainer?.classList.remove('night-mode');
      bottomBar?.classList.remove('night-mode');
    }
    updateThemeButton(isNight);
  }

  applyNightMode(nightModeActive);

  btnToggleTheme?.addEventListener('click', () => {
    nightModeActive = !nightModeActive;
    try {
      localStorage.setItem('cyclopon_cockpit_night', String(nightModeActive));
    } catch (e) {}
    applyNightMode(nightModeActive);
    if (window.showToast) {
      showToast(nightModeActive ? 'Mode Gelap Aktif' : 'Mode Terang Aktif', 'info');
    }
  });

  // ── Logout Rider from Cockpit ──
  const btnCockpitLogout = document.getElementById('btnCockpitLogout');
  if (btnCockpitLogout) {
    btnCockpitLogout.addEventListener('click', () => {
      if (window.GpsKeeper && GpsKeeper.isActive()) {
        GpsKeeper.stop();
      }
      teardownRiderCockpit();
      sessionStorage.removeItem('riderConfig');
      localStorage.removeItem('riderConfig');
      sessionStorage.removeItem('posterRiderToken');
      sessionStorage.setItem('cycloponRiderLoggedOut', '1');
      if (window.showToast) showToast('Berhasil keluar dari Cockpit.', 'info');
      Router.navigate('/rider');
    });
  }

  // ── 10. Emergency SOS Modal Handlers ──
  const sosModal = document.getElementById('cockpitSosModalOverlay');
  const btnOpenSos = document.getElementById('btnCockpitSos');
  const btnCloseSos = document.getElementById('btnCloseCockpitSos');
  const btnCancelSos = document.getElementById('btnCancelCockpitSos');
  const btnConfirmSos = document.getElementById('btnConfirmCockpitSos');
  document.getElementById('cockpitSosAgain').addEventListener('click', () => btnOpenSos.click());
  let selectedSosType = 'MEDICAL';

  btnOpenSos.addEventListener('click', () => {
    document.getElementById('cockpitSosSendError').hidden = true;
    sosModal.style.display = 'flex';
  });

  function closeSos() {
    sosModal.style.display = 'none';
  }

  btnCloseSos.addEventListener('click', closeSos);
  btnCancelSos.addEventListener('click', closeSos);
  sosModal.addEventListener('click', (e) => {
    if (e.target === sosModal) closeSos();
  });

  document.querySelectorAll('.sos-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sos-type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedSosType = btn.dataset.type;
    });
  });

  initSosReasonChips(
    document.getElementById('cockpitSosReasonChips'),
    document.getElementById('cockpitSosMsgInput')
  );

  btnConfirmSos.addEventListener('click', async () => {
    const sendError = document.getElementById('cockpitSosSendError');
    sendError.hidden = true;
    const note = document.getElementById('cockpitSosMsgInput').value.trim();
    btnConfirmSos.disabled = true;
    btnConfirmSos.textContent = 'MENGIRIM...';

    const requestKey = `pendingSosRequest_${event.id}_${rider.id}`;
    let requestId = sessionStorage.getItem(requestKey);
    if (!requestId) {
      requestId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      sessionStorage.setItem(requestKey, requestId);
    }
    const payload = {
      rider_id: rider.id,
      client_request_id: requestId,
      type: selectedSosType,
      lat: currentLat,
      lng: currentLng,
      message: note
    };

    try {
      const sosPin = sessionStorage.getItem('event_pin_' + event.id) || '';
      const res = await fetch(`/api/events/${event.id}/alerts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sosPin ? { 'x-event-pin': sosPin } : {})
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const result = await res.json();
        sessionStorage.removeItem(requestKey);
        if (result.alert) renderSosStatus(result.alert);
        const sentLabel = sosTypeLabel(selectedSosType);
        showToast(`SOS terkirim: ${sentLabel}${note ? ` — ${note}` : ''}`, 'success');
        closeSos();
      } else {
        const errJson = await res.json().catch(() => ({}));
        sendError.textContent = errJson.error || 'SOS gagal dikirim. Coba lagi atau hubungi panitia.';
        sendError.hidden = false;
      }
    } catch (err) {
      sendError.textContent = 'Pengiriman SOS belum terkonfirmasi. Periksa koneksi dan hubungi panitia melalui telepon jika mendesak.';
      sendError.hidden = false;
      pollSosStatus();
    } finally {
      btnConfirmSos.disabled = false;
      btnConfirmSos.textContent = 'KIRIM SEKARANG';
    }
  });
}

// Teardown function when navigating away or unmounting Cockpit HUD
function teardownRiderCockpit() {
  document.body.classList.remove('cockpit-active', 'night-mode');
  document.querySelector('.cockpit-bottom-bar')?.classList.remove('night-mode');
  if (cockpitActive) {
    cockpitActive = false;
    notifiedCpSet.clear();
    if (cockpitTimerInterval) {
      clearInterval(cockpitTimerInterval);
      cockpitTimerInterval = null;
    }
    if (cockpitCotTimer) {
      clearInterval(cockpitCotTimer);
      cockpitCotTimer = null;
    }
    if (cockpitWakeLock) {
      cockpitWakeLock.release().catch(() => {});
      cockpitWakeLock = null;
    }
    if (cockpitWsReconnectTimer) {
      clearTimeout(cockpitWsReconnectTimer);
      cockpitWsReconnectTimer = null;
    }
    if (cockpitWs) {
      try { cockpitWs.close(); } catch (e) {}
      cockpitWs = null;
    }
    if (cockpitGeoWatchId != null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(cockpitGeoWatchId);
      cockpitGeoWatchId = null;
    }
    // Note: Do NOT stop GpsKeeper here so Pocket Mode keeps tracking in the background
    // even when the rider views Live Map or navigates between pages!
    stopOffRouteAlert();
    isCurrentlyOffRoute = false;
    offRouteMutedByUser = false;
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    if (deviceBatteryManager && batteryChangeHandler) {
      try {
        deviceBatteryManager.removeEventListener('levelchange', batteryChangeHandler);
        deviceBatteryManager.removeEventListener('chargingchange', batteryChangeHandler);
      } catch (e) {}
      deviceBatteryManager = null;
      batteryChangeHandler = null;
    }
  }
}

window.teardownRiderCockpit = teardownRiderCockpit;
window.addEventListener('popstate', teardownRiderCockpit);

