function renderRiderSetup() {
  loadCss('/css/rider.css?v=98');

  const configStr = sessionStorage.getItem('riderConfig') || localStorage.getItem('riderConfig');
  if (!configStr) {
    Router.navigate('/rider');
    return;
  }

  let config;
  try {
    config = JSON.parse(configStr);
  } catch {
    sessionStorage.removeItem('riderConfig');
    localStorage.removeItem('riderConfig');
    Router.navigate('/rider');
    return;
  }

  const { rider, event, traccar } = config;
  if (typeof verifyStoredRiderSession === 'function') {
    verifyStoredRiderSession().then((check) => {
      if (check && !check.ok && check.reason === 'SESSION_REVOKED' && window.location.pathname.startsWith('/rider/setup')) {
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
  // A locked event guards its GPX file; riders access it via their setup PIN or token
  const setupPin = event ? (sessionStorage.getItem('event_pin_' + event.id) || '') : '';
  const gpxParams = new URLSearchParams();
  if (setupPin) gpxParams.set('pin', setupPin);
  if (rider && rider.token) gpxParams.set('token', rider.token);
  const gpxDownloadHref = `/api/events/${event.id}/gpx/download${gpxParams.toString() ? '?' + gpxParams.toString() : ''}`;
  const osmandEndpointUrl = traccar.osmandUrl || `${window.location.origin}/api/osmand`;

  const bib3Digit = (/^\d+$/.test(String(rider.bib || '')) && String(rider.bib).length < 3)
    ? String(rider.bib).padStart(3, '0')
    : String(rider.bib || '001');
  const deviceIdentifier = bib3Digit;
  const endpointWithEvent = (traccar && traccar.osmandUrl)
    ? traccar.osmandUrl
    : `${window.location.origin}/api/osmand?event_id=${event.id}`;
  const traccarQuery = `url=${encodeURIComponent(endpointWithEvent)}&id=${encodeURIComponent(deviceIdentifier)}&interval=45&accuracy=highest&distance=0&angle=0&heartbeat=0&buffer=true&wakelock=false&stopDetection=false`;
  const isIosDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const traccarDeepLinkUrl = isIosDevice
    ? `org.traccar.client://config?${traccarQuery}`
    : `intent://config?${traccarQuery}#Intent;scheme=org.traccar.client;package=org.traccar.client;end`;

  const nameParts = (rider.name || 'Rider').trim().split(/\s+/);
  const riderInitials = nameParts.length > 1
    ? (nameParts[0][0] + nameParts[1][0]).toUpperCase()
    : nameParts[0].slice(0, 2).toUpperCase();

  const riderBgColor = rider.color || '#0D1117';
  let avatarTextColor = '#FFFFFF';
  if (riderBgColor.startsWith('#') && riderBgColor.length === 7) {
    const r = parseInt(riderBgColor.slice(1, 3), 16) || 0;
    const g = parseInt(riderBgColor.slice(3, 5), 16) || 0;
    const b = parseInt(riderBgColor.slice(5, 7), 16) || 0;
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    avatarTextColor = yiq >= 160 ? '#0D1117' : '#FFFFFF';
  }

  const app = document.getElementById('app');
  app.innerHTML = `
    <div style="max-width:780px;margin:0 auto;padding:28px 16px;min-height:100vh">

      <!-- ── Top Hub Header ── -->
      <div class="rider-hub-header">
        <div class="hub-header-left">
          <a href="/" data-link class="hub-back-btn" title="Kembali ke Beranda">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Beranda</span>
          </a>
          <div class="hub-brand-group">
            <h1 class="hub-title">
              <img src="/icons/cyclopon-mark.svg" alt="" width="22" height="22" class="brand-logo-mark">
              <span class="hub-title-main">CYCLOPON</span>
            </h1>
          </div>
        </div>
        <div class="hub-header-right">
          <div class="hub-badges-group">
            ${rider.role && rider.role !== 'rider' ? `
              <span class="hub-role-badge ${rider.role}">
                ${rider.role === 'sweeper' ? 'SWEEPER' : (rider.role === 'marshall' ? 'MARSHALL' : rider.role.toUpperCase())}
              </span>
            ` : ''}
            <span class="hub-bib-badge">
              BIB #${escapeHtml(rider.bib)}
            </span>
          </div>
          <button id="btnRiderLogout" class="hub-logout-btn" title="Keluar dari sesi rider">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
              <polyline points="16 17 21 12 16 7"></polyline>
              <line x1="21" y1="12" x2="9" y2="12"></line>
            </svg>
            <span>Keluar</span>
          </button>
        </div>
      </div>

      <!-- ── Welcome Banner ── -->
      <div class="rider-welcome-card fade-in">
        <div class="rider-avatar-halo">
          <div class="rider-avatar-inner" style="background:${riderBgColor};color:${avatarTextColor}">
            ${riderInitials}
          </div>
        </div>
        <div class="rider-welcome-info">
          <div class="rider-greeting-row">
            <h2 class="rider-welcome-name">Halo, ${escapeHtml(rider.name)}</h2>
            <span class="rider-event-tag">${escapeHtml(event.name)}</span>
          </div>
          <p class="rider-welcome-meta">
            Tanggal: <strong>${escapeHtml(event.date)}</strong> &nbsp;·&nbsp; Status: <span style="color:#047857;font-weight:700">Terdaftar Aktif</span>
          </p>
        </div>
        <div class="rider-device-pill" title="Device Identifier Traccar Client (Gunakan saat mengatur aplikasi Traccar)">
          <div class="device-pill-content">
            <span class="device-label">DEVICE IDENTIFIER</span>
            <span class="device-val">${escapeHtml(deviceIdentifier)}</span>
          </div>
          <button id="btnCopyDeviceIdHeader" class="device-copy-btn" title="Salin Device Identifier">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            <span>Salin</span>
          </button>
        </div>
      </div>

      <!-- ── 4 Main Action Hub Cards ── -->
      <div style="margin-bottom:30px">
        <div style="font-size:12px;font-weight:800;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.08em;margin-bottom:14px">
          Pilihan Menu Rider
        </div>

        <div class="hub-actions-grid">

          <!-- Action 1: Setup Traccar Instructions (Rekomendasi Utama Paling Hemat Baterai) -->
          <div class="hub-action-card fade-in">
            <div class="hub-action-top">
              <div class="hub-action-header-row">
                <div class="hub-action-badge emerald">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="5" y="2" width="14" height="20" rx="3" ry="3"/>
                    <line x1="12" y1="18" x2="12.01" y2="18"/>
                  </svg>
                </div>
                <span class="hub-action-tag emerald">PALING HEMAT BATERAI</span>
              </div>
              <div class="hub-action-title">Aplikasi Traccar Client</div>
              <p class="hub-action-desc">
                Layar HP mati 100% di saku jersey! Sangat hemat baterai (2-3%/jam) dan pelacakan GPS tidak pernah tertidur.
              </p>
              <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:11px">
                <div style="margin-bottom:6px">
                  <span style="color:#64748B;font-weight:700">SERVER URL:</span><br>
                  <code style="font-weight:800;color:#0D1117;word-break:break-all">${escapeHtml(osmandEndpointUrl)}</code>
                </div>
                <div>
                  <span style="color:#64748B;font-weight:700">DEVICE IDENTIFIER:</span><br>
                  <code style="font-weight:900;color:#047857;font-size:14px">${escapeHtml(deviceIdentifier)}</code>
                </div>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px">
              <a href="${traccarDeepLinkUrl}" id="btnHubTraccarDeepLink" class="btn-hub-primary" style="font-size:12px;padding:9px;text-align:center;background:#047857;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;gap:6px;text-decoration:none;border-radius:8px">
                <span>Buka &amp; Setting Otomatis (1-Klik)</span>
              </a>
              <button id="btnCopyTraccarConfig" class="btn-hub-secondary" style="font-size:11px;padding:8px">
                Salin URL &amp; Device Identifier
              </button>
              <a href="/register?tab=panduan&section=traccarGuideSection" data-link class="btn-hub-secondary" style="font-size:11px;padding:8px;text-align:center">
                Lihat Panduan Lengkap →
              </a>
            </div>
          </div>

          <!-- Action 2: Cockpit HUD -->
          <div class="hub-action-card fade-in">
            <div class="hub-action-top">
              <div class="hub-action-header-row">
                <div class="hub-action-badge sky">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"/>
                    <polyline points="12 6 12 12 16 14"/>
                  </svg>
                </div>
                <span class="hub-action-tag sky">LAYAR STANG (HANDLEBAR HUD)</span>
              </div>
              <div class="hub-action-title">Cockpit HUD</div>
              <p class="hub-action-desc">
                Layar speedometer stang sepeda: timer batas Cut-Off Time (COT), peringatan off-route, dan anti-layar mati.
              </p>
            </div>
            <a href="/rider/cockpit" data-link class="btn-hub-primary">
              <span>Buka Layar Kemudi →</span>
            </a>
          </div>

          <!-- Action 3: Live Map -->
          <div class="hub-action-card fade-in">
            <div class="hub-action-top">
              <div class="hub-action-header-row">
                <div class="hub-action-badge sky">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/>
                    <line x1="8" y1="2" x2="8" y2="18"/>
                    <line x1="16" y1="6" x2="16" y2="22"/>
                  </svg>
                </div>
                <span class="hub-action-tag sky">PENONTON</span>
              </div>
              <div class="hub-action-title">Live Map Event</div>
              <p class="hub-action-desc">
                Peta pelacakan langsung spectator untuk memantau rute dan posisi semua rider di lintasan.
              </p>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px">
              <a href="/watch/${event.id}" data-link class="btn-hub-secondary">
                Buka Live Map →
              </a>
              <button id="btnShareTrackingSetup" class="btn-hub-primary" style="font-size:12px;padding:10px">
                Bagikan Link Tracking
              </button>
            </div>
          </div>

          <!-- Action 4: Download GPX Route (temporarily hidden) -->
          <div class="hub-action-card fade-in" style="display:none">
            <div class="hub-action-top">
              <div class="hub-action-header-row">
                <div class="hub-action-badge earth">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7 10 12 15 17 10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                </div>
                <span class="hub-action-tag earth">BIKE COMPUTER</span>
              </div>
              <div class="hub-action-title">File GPX Rute</div>
              <p class="hub-action-desc">
                Unduh file GPX rute event untuk disinkronkan ke bike computer (Garmin, Wahoo, Hammerhead).
              </p>
            </div>
            <a href="${gpxDownloadHref}" download class="btn-hub-secondary">
              Unduh GPX Rute
            </a>
          </div>

          <!-- Action 5: Check-In QR Checkpoint -->
          <div class="hub-action-card fade-in">
            <div class="hub-action-top">
              <div class="hub-action-header-row">
                <div class="hub-action-badge emerald">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="7" height="7"/>
                    <rect x="14" y="3" width="7" height="7"/>
                    <rect x="3" y="14" width="7" height="7"/>
                    <path d="M14 14h3v3h-3zM17 17h4v4h-4zM14 20h2"/>
                  </svg>
                </div>
                <span class="hub-action-tag emerald" id="hubCpProgressTag">SELF CHECK-IN</span>
              </div>
              <div class="hub-action-title">Scan QR Checkpoint</div>
              <p class="hub-action-desc">
                Pindai poster QR di setiap pos kontrol (CP) untuk mencatat waktu tiba dan status Cut-Off Time secara mandiri.
              </p>
              <div class="hub-cp-status-strip" id="hubCpStatusStrip" style="display:none" aria-label="Status check-in pos"></div>
            </div>
            <button type="button" id="btnOpenHubCpScanner" class="btn-hub-primary" style="min-height:44px;cursor:pointer">
              Buka Pemindai QR CP
            </button>
          </div>

          <!-- Action 6: Ride Card (temporarily hidden) -->
          <div class="hub-action-card fade-in" style="display:none">
            <div class="hub-action-top">
              <div class="hub-action-header-row">
                <div class="hub-action-badge">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="3"/>
                    <path d="M7 15l3.5-4 3 3.5L16 11l3 4"/>
                    <circle cx="9" cy="8.5" r="1.2"/>
                  </svg>
                </div>
                <span class="hub-action-tag">SIAP POSTING</span>
              </div>
              <div class="hub-action-title">Ride Card</div>
              <p class="hub-action-desc">
                Buat ride card ringkasan gowes langsung dari jejak event atau file GPX/TCX Anda untuk media sosial.
              </p>
            </div>
            <a href="/share" data-link class="btn-hub-secondary">
              Buka Studio Ride Card
            </a>
          </div>

        </div>
      </div>



      <!-- ── Emergency SOS Container Card ── -->
      <div class="rider-sos-container-card fade-in">
        <div class="sos-card-header">
          <div class="sos-header-left">
            <span class="sos-mono-tag">// SAFETY PROTOCOL · EVACUATION &amp; MEDICAL</span>
            <h3 class="sos-card-title">Pusat Bantuan &amp; Keselamatan Rider</h3>
          </div>
          <span class="sos-priority-badge">PRIORITY LEVEL 1</span>
        </div>
        <p class="sos-card-desc">
          Jika Anda mengalami kecelakaan, cedera fisik, atau kendala mekanikal berat di tengah rute dan membutuhkan evakuasi panitia segera:
        </p>
        <button id="btnOpenSosModal" class="btn-sos-emergency-trigger">
          <span class="sos-pulse-dot"></span>
          <span>KIRIM SINYAL DARURAT (SOS)</span>
          <span class="sos-arrow">→</span>
        </button>
      </div>

    </div>

    <!-- SOS Modal Container -->
    <div id="sosModalOverlay" class="sos-modal-overlay" style="display:none">
      <div class="sos-modal-content">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
          <div style="display:flex;align-items:center;gap:8px">
            <h3 style="font-size:17px;font-weight:800;color:#EF4444;margin:0">Kirim Sinyal SOS Darurat</h3>
          </div>
          <button id="btnCloseSosModal" style="background:none;border:none;color:var(--text-secondary);font-size:20px;cursor:pointer">✕</button>
        </div>
        <p style="font-size:12px;color:var(--text-secondary);margin-bottom:14px">
          Pemberitahuan darurat ini akan langsung dibroadcast ke panitia, tim medis, dan ditampilkan di layar Live Map utama.
        </p>

        <label style="font-size:12px;font-weight:700;color:var(--text-primary);display:block;margin-bottom:6px">Pilih Jenis Situasi:</label>
        <div class="sos-type-grid">
          <button type="button" class="sos-type-btn active" data-type="MEDICAL">
            <strong>Medis / Cedera</strong>
            <small>Kram parah / pusing / luka</small>
          </button>
          <button type="button" class="sos-type-btn" data-type="CRASH">
            <strong>Tabrakan / Jatuh</strong>
            <small>Butuh penanganan ambulans</small>
          </button>
          <button type="button" class="sos-type-btn" data-type="MECHANICAL">
            <strong>Kerusakan Sepeda</strong>
            <small>Patah rantai / frame / roda</small>
          </button>
          <button type="button" class="sos-type-btn" data-type="EVACUATION">
            <strong>Evakuasi DNF</strong>
            <small>Tidak bisa lanjut gowes</small>
          </button>
        </div>

        <div style="margin-top:12px;margin-bottom:16px">
          <label style="font-size:12px;font-weight:700;color:var(--text-primary);display:block;margin-bottom:6px">
            Apa yang sedang Anda alami? <span style="font-weight:600;color:var(--text-secondary)">(opsional)</span>
          </label>
          <div class="sos-reason-chips" id="setupSosReasonChips">
            <button type="button" class="sos-reason-chip" data-reason="Pingsan">Pingsan</button>
            <button type="button" class="sos-reason-chip" data-reason="Patah tulang">Patah tulang</button>
            <button type="button" class="sos-reason-chip" data-reason="Dehidrasi">Dehidrasi</button>
            <button type="button" class="sos-reason-chip" data-reason="Sesak napas">Sesak napas</button>
            <button type="button" class="sos-reason-chip" data-reason="Luka / berdarah">Luka / berdarah</button>
            <button type="button" class="sos-reason-chip" data-reason="Ban bocor">Ban bocor</button>
            <button type="button" class="sos-reason-chip" data-reason="Rantai putus">Rantai putus</button>
            <button type="button" class="sos-reason-chip" data-reason="Tidak bisa lanjut">Tidak bisa lanjut</button>
          </div>
          <input type="text" id="sosMessageInput" placeholder="Contoh: Pingsan, sesak napas, lutut berdarah"
                 style="width:100%;padding:10px 12px;background:#FFFFFF;border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:13px">
          <small style="display:block;margin-top:6px;font-size:10.5px;color:var(--text-secondary)">
            Boleh dikosongkan. Panitia tetap menerima jenis situasi dan lokasi GPS Anda.
          </small>
        </div>

        <div style="display:flex;gap:10px">
          <button type="button" id="btnCancelSos" class="btn btn-outline" style="flex:1;padding:12px">Batal</button>
          <button type="button" id="btnSubmitSos" class="btn" style="flex:2;background:#EF4444;color:#FFF;font-weight:800;padding:12px;box-shadow:0 0 15px rgba(239,68,68,0.5)">
            KIRIM SEKARANG
          </button>
        </div>
      </div>
    </div>
  `;

  // ── Self Check-In QR Checkpoint Loader & Trigger ──
  let hubCheckpoints = [];
  let hubSplits = [];
  const cpTagEl = document.getElementById('hubCpProgressTag');
  const cpStripEl = document.getElementById('hubCpStatusStrip');
  const btnOpenCpScan = document.getElementById('btnOpenHubCpScanner');
  const checkIconSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

  function fmtHubWibTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function updateHubCpTag() {
    if (cpTagEl) {
      if (hubCheckpoints.length > 0) {
        cpTagEl.textContent = `${hubSplits.length} / ${hubCheckpoints.length} POS SELESAI`;
      } else {
        cpTagEl.textContent = 'SELF CHECK-IN';
      }
    }
    if (!cpStripEl) return;
    if (!hubCheckpoints.length) {
      cpStripEl.style.display = 'none';
      cpStripEl.innerHTML = '';
      return;
    }
    const sorted = [...hubCheckpoints].sort((a, b) => Number(a.km_distance) - Number(b.km_distance));
    const splitMap = new Map(hubSplits.map(s => [Number(s.checkpoint_id), s]));
    cpStripEl.style.display = 'flex';
    cpStripEl.innerHTML = sorted.map((cp, idx) => {
      const label = typeof formatCheckpointCode === 'function'
        ? formatCheckpointCode(sorted, idx)
        : (cp.name || `CP ${idx + 1}`);
      const sp = splitMap.get(Number(cp.id));
      if (sp) {
        const isPending = sp.verification_status === 'PENDING_VERIFY';
        const isOver = sp.status === 'OVER_COT';
        const cls = isPending || isOver ? 'is-warn' : 'is-done';
        const timeTxt = fmtHubWibTime(sp.arrival_time);
        const suffix = isPending ? 'Pending' : (isOver ? 'COT' : '');
        return `<span class="hub-cp-chip ${cls}" title="${escapeHtml(cp.name)}">${checkIconSvg}<span>${escapeHtml(label)} · ${escapeHtml(timeTxt)}${suffix ? ' ' + suffix : ''}</span></span>`;
      }
      return `<span class="hub-cp-chip is-pending" title="${escapeHtml(cp.name)}">${escapeHtml(label)} · Belum</span>`;
    }).join('');
  }

  async function refreshHubCpStatus() {
    try {
      const headers = setupPin ? { 'x-event-pin': setupPin } : {};
      const [cpRes, spRes] = await Promise.all([
        fetch(`/api/events/${event.id}/checkpoints`, { headers, cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`/api/riders/${rider.id}/splits`, { headers, cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
      ]);
      if (Array.isArray(cpRes)) hubCheckpoints = cpRes;
      if (Array.isArray(spRes)) hubSplits = spRes;
      updateHubCpTag();
    } catch {}
  }

  refreshHubCpStatus();
  const onHubVisibilityChange = () => {
    if (!document.getElementById('hubCpStatusStrip')) {
      document.removeEventListener('visibilitychange', onHubVisibilityChange);
      return;
    }
    if (document.visibilityState === 'visible') {
      refreshHubCpStatus();
    }
  };
  document.addEventListener('visibilitychange', onHubVisibilityChange);

  if (btnOpenCpScan) {
    btnOpenCpScan.addEventListener('click', () => {
      if (typeof window.openCpQrScanner !== 'function') {
        showToast('Komponen scanner belum siap. Muat ulang halaman.', 'error');
        return;
      }
      window.openCpQrScanner({
        riderConfig: config,
        checkpoints: hubCheckpoints,
        existingSplits: hubSplits,
        onSplitsSynced: (freshSplits, freshCps) => {
          if (Array.isArray(freshCps) && freshCps.length) hubCheckpoints = freshCps;
          if (Array.isArray(freshSplits)) hubSplits = freshSplits;
          updateHubCpTag();
        },
        onCheckInSuccess: (data) => {
          if (data && data.split && !hubSplits.some(s => Number(s.checkpoint_id) === Number(data.split.checkpoint_id))) {
            hubSplits.push(data.split);
            updateHubCpTag();
          }
        }
      });
    });
  }

  // ── Logout rider ──
  document.getElementById('btnRiderLogout').addEventListener('click', () => {
    if (confirm('Keluar dari sesi rider?')) {
      sessionStorage.removeItem('riderConfig');
      localStorage.removeItem('riderConfig');
      sessionStorage.removeItem('posterRiderToken');
      showToast('Berhasil logout rider.', 'info');
      Router.navigate('/rider');
    }
  });


  // ── Share Live Tracking Link ──
  const btnShareSetup = document.getElementById('btnShareTrackingSetup');
  if (btnShareSetup) {
    btnShareSetup.addEventListener('click', async () => {
      const shareUrl = `${window.location.origin}/watch/${event.id}?bib=${encodeURIComponent(rider.bib)}`;
      const shareText = `Pantau posisi gowes saya (${rider.name} - BIB #${rider.bib}) secara langsung di ${event.name} via CycloPon Live Map:\n${shareUrl}`;

      if (navigator.share) {
        try {
          await navigator.share({
            title: `Live Tracking ${rider.name} - CycloPon`,
            text: shareText,
            url: shareUrl
          });
          showToast('Tautan pelacakan berhasil dibagikan!', 'success');
          return;
        } catch (err) {
          if (err.name === 'AbortError') return;
        }
      }

      if (navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(shareUrl);
          showToast('✓ Tautan Live Tracking disalin ke clipboard!', 'success');
        } catch {
          prompt('Salin link tracking ini:', shareUrl);
        }
      } else {
        prompt('Salin link tracking ini:', shareUrl);
      }
    });
  }

  // Copy Traccar Client Configuration
  const btnHubDeepLink = document.getElementById('btnHubTraccarDeepLink');
  if (btnHubDeepLink) {
    btnHubDeepLink.addEventListener('click', (e) => {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (!isMobile) {
        e.preventDefault();
        showToast('Tautan 1-Klik membuka aplikasi Traccar Client di ponsel Anda.', 'info');
      }
    });
  }

  const btnCopyHeader = document.getElementById('btnCopyDeviceIdHeader');
  if (btnCopyHeader) {
    btnCopyHeader.addEventListener('click', (e) => {
      e.stopPropagation();
      const val = deviceIdentifier;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(val).then(() => {
          showToast(`✓ Device Identifier "${val}" disalin!`, 'success');
        }).catch(() => {
          prompt('Device Identifier Anda:', val);
        });
      } else {
        prompt('Device Identifier Anda:', val);
      }
    });
  }

  const btnCopyTraccar = document.getElementById('btnCopyTraccarConfig');
  if (btnCopyTraccar) {
    btnCopyTraccar.addEventListener('click', () => {
      const textToCopy = `Server URL: ${osmandEndpointUrl}\nDevice Identifier: ${deviceIdentifier}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(textToCopy).then(() => {
          showToast('✓ Konfigurasi Traccar berhasil disalin!', 'success');
        }).catch(() => {
          prompt('Salin konfigurasi Traccar di bawah ini:', textToCopy);
        });
      } else {
        prompt('Salin konfigurasi Traccar di bawah ini:', textToCopy);
      }
    });
  }

  // ── SOS Modal Logic ──
  const modalOverlay = document.getElementById('sosModalOverlay');
  const btnOpenSos   = document.getElementById('btnOpenSosModal');
  const btnCloseSos  = document.getElementById('btnCloseSosModal');
  const btnCancelSos = document.getElementById('btnCancelSos');
  const btnSubmitSos = document.getElementById('btnSubmitSos');
  let selectedType   = 'MEDICAL';

  btnOpenSos.addEventListener('click', () => {
    modalOverlay.style.display = 'flex';
  });

  function closeSosModal() {
    modalOverlay.style.display = 'none';
  }

  btnCloseSos.addEventListener('click', closeSosModal);
  btnCancelSos.addEventListener('click', closeSosModal);
  modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) closeSosModal();
  });

  document.querySelectorAll('.sos-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sos-type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedType = btn.dataset.type;
    });
  });

  initSosReasonChips(
    document.getElementById('setupSosReasonChips'),
    document.getElementById('sosMessageInput')
  );

  btnSubmitSos.addEventListener('click', async () => {
    btnSubmitSos.disabled = true;
    btnSubmitSos.textContent = 'Mengirim Sinyal GPS...';

    const message = document.getElementById('sosMessageInput').value.trim();

    let lat = null;
    let lng = null;

    // 1. Prefer instant coordinate from active GpsKeeper tracker if available
    if (window.GpsKeeper && typeof window.GpsKeeper.getLastCoord === 'function') {
      const keeperCoord = window.GpsKeeper.getLastCoord();
      if (keeperCoord && keeperCoord.lat && keeperCoord.lng) {
        lat = keeperCoord.lat;
        lng = keeperCoord.lng;
      }
    }

    // 2. If no prior GPS lock, attempt rapid geolocation
    if (!lat && navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 3000,
            maximumAge: 15000
          });
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch (err) {
        console.warn('Geolocation warning/denied:', err);
      }
    }

    try {
      const sosPin = sessionStorage.getItem('event_pin_' + event.id) || '';
      const res = await fetch(`/api/events/${event.id}/alerts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sosPin ? { 'x-event-pin': sosPin } : {})
        },
        body: JSON.stringify({
          rider_id: rider.id,
          type: selectedType,
          latitude: lat,
          longitude: lng,
          message: message
        })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Gagal mengirim sinyal darurat');
      }

      closeSosModal();
      const sentLabel = sosTypeLabel(selectedType);
      showToast(`SOS terkirim: ${sentLabel}${message ? ` — ${message}` : ''}`, 'success');

      btnOpenSos.innerHTML = '<span>✓</span><span>SINYAL SOS AKTIF (PANITIA TERNOTIFIKASI)</span>';
      btnOpenSos.style.background = '#10B981';
      btnOpenSos.style.animation = 'none';
    } catch (err) {
      showToast(err.message || 'Gagal mengirim SOS', 'error');
      btnSubmitSos.disabled = false;
      btnSubmitSos.textContent = 'KIRIM SEKARANG';
    }
  });
}
