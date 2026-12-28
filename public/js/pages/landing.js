function renderLanding() {
  const app = document.getElementById('app');
  const currentHost = (window.location && window.location.hostname) ? window.location.hostname : '43.173.51.161';
  const traccarServerUrl = `http://${currentHost}:5055`;
  const officialPartners = [
    { order: '01', name: 'Bank Mandiri Taspen', logo: '/img/partners/Logo_Bank_Mandiri_Taspen.png?v=1', width: 1181, height: 649, url: 'https://www.instagram.com/bank.mandiritaspen/' },
    { order: '02', name: 'Rodalink', logo: '/img/partners/01-rodalink.png?v=2', width: 2820, height: 374, url: 'https://www.instagram.com/rodalinkid.tasikmalaya/' },
    { order: '03', name: 'Maris', logo: '/img/partners/02-maris.jpeg?v=2', width: 1061, height: 620, url: 'https://www.instagram.com/marisindonesia/' },
    { order: '04', name: 'Modal Dengkul / MDCC', logo: '/img/partners/03-modal-dengkul.png?v=2', width: 582, height: 601, url: 'https://www.instagram.com/modaldengkulcc/' },
    { order: '05', name: 'AnakanSepeda', logo: '/img/partners/04-anakansepeda.png?v=3', width: 2172, height: 724, url: 'https://www.instagram.com/anakansepeda/' },
    { order: '06', name: 'Temoe Rasa', logo: '/img/partners/05-temoe-rasa.jpeg?v=2', width: 517, height: 456, url: 'https://www.instagram.com/warkoptemoerasa/' },
    { order: '07', name: 'Leafhaus', logo: '/img/partners/06-leafhaus.png?v=2', width: 1400, height: 241, url: 'https://www.instagram.com/leafhaus.id/' },
    { order: '08', name: 'Hollow Space', logo: '/img/partners/07-hollow-space.png?v=1', width: 340, height: 470, url: 'https://www.instagram.com/hollowspace_11/' },
    { order: '09', name: 'STRIVE Sports Nutrition', logo: '/img/partners/08-strive.jpg?v=1', width: 1024, height: 241, url: 'https://www.instagram.com/striveindonesia/' },
    { order: '10', name: 'CLB', logo: '/img/partners/09-clb.png?v=1', width: 1024, height: 758, url: null },
    { order: '11', name: 'shutterbox.id', logo: '/img/partners/10-shutterbox.png?v=1', width: 1024, height: 366, url: null },
    { order: '12', name: 'Kopi Siloka', logo: '/img/partners/11-kopi-siloka.png?v=1', width: 1024, height: 890, url: 'https://www.instagram.com/kopisiloka/' }
  ];

  app.innerHTML = `
    <div class="landing-page-wrapper">
      <!-- ── Pro Editorial Top Navigation Bar ── -->
      <nav class="landing-nav">
        <a href="/" data-link class="brand-title">
          <img src="/icons/cyclopon-mark.svg" alt="" width="28" height="28" class="brand-logo-mark">
          <div class="brand-name-group">
            <span class="brand-name">CYCLOPON</span>
          </div>
        </a>

        <div class="nav-actions-group">
          <a href="/" data-link class="btn-guide-nav active" title="Kembali ke Beranda" aria-label="Beranda">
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

          <a href="/register" data-link class="btn-register-nav" title="Daftar Menjadi Peserta Event" aria-label="Daftar">
            <span class="nav-label-full">DAFTAR</span>
            <span class="nav-label-short">DAFTAR</span>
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

      <!-- ── Split Editorial Hero Section ── -->
      <main class="landing-hero">
        <div class="hero-split-grid">
          <!-- Left Column: High-Impact Editorial Statement -->
          <div class="hero-editorial-col">
            <div class="hero-tech-badge">
              <span class="badge-hash">#</span>
              <span class="badge-text">RACING DOSSIER // ULTRA-ENDURANCE TELEMETRY</span>
            </div>

            <h1 class="hero-title">
              PANTAU SETIAP KILOMETER.<br>
              <span class="title-accent">DETIK DEMI DETIK.</span>
            </h1>

            <p class="hero-subtitle">
              Platform live tracking GPS ultra-presisi untuk event sepeda jarak jauh & brevet.
              Layar HP mati di saku jersey, telemetri tetap berjalan otomatis tanpa jeda & hemat baterai.
            </p>

            <!-- High-Contrast Action CTAs -->
            <div class="hero-cta-row">
              <button id="btnRider" class="btn-hero-primary">
                <span>MASUK SEBAGAI RIDER</span>
                <span class="cta-arrow-icon">→</span>
              </button>
              <button id="btnWatchMap" class="btn-hero-secondary" disabled>
                <span class="cta-pulse-dot"></span>
                <span>PANTAU LIVE MAP</span>
              </button>
            </div>

            <!-- Pro Specification Strip -->
            <div class="hero-spec-strip">
              <div class="spec-strip-item">
                <span class="spec-strip-val">30s</span>
                <span class="spec-strip-lbl">POLL INTERVAL</span>
              </div>
              <div class="spec-strip-sep">/</div>
              <div class="spec-strip-item">
                <span class="spec-strip-val">0%</span>
                <span class="spec-strip-lbl">SCREEN WAKE</span>
              </div>
              <div class="spec-strip-sep">/</div>
              <div class="spec-strip-item">
                <span class="spec-strip-val">GPX</span>
                <span class="spec-strip-lbl">OFF-ROUTE ALERT</span>
              </div>
              <div class="spec-strip-sep">/</div>
              <div class="spec-strip-item">
                <span class="spec-strip-val">COT</span>
                <span class="spec-strip-lbl">SPLIT TIME CHECK</span>
              </div>
            </div>
          </div>

          <!-- Right Column: Interactive Race Cockpit Dossier Card -->
          <div class="hero-dossier-col">
            <div class="hero-dossier-card" id="heroDossierCard">
              <div class="dossier-card-topbar">
                <div class="dossier-live-tag">
                  <span class="live-radar-dot"></span>
                  <span>LIVE COCKPIT FEED</span>
                </div>
                <span class="dossier-stage-code" id="dossierEventCode">STAGE 01</span>
              </div>

              <div class="dossier-event-header">
                <h3 class="dossier-event-title" id="dossierEventName">Memuat Event...</h3>
                <div class="dossier-event-location" id="dossierEventLocation">ENDURANCE CIRCUIT</div>
              </div>

              <!-- High-Contrast Metric Triplets -->
              <div class="dossier-metrics-grid">
                <div class="dossier-metric-cell">
                  <div class="metric-cell-val" id="dossierDistance">-</div>
                  <div class="metric-cell-unit">KILOMETER</div>
                  <div class="metric-cell-lbl">TOTAL DISTANCE</div>
                </div>
                <div class="dossier-metric-cell">
                  <div class="metric-cell-val" id="dossierRiders">-</div>
                  <div class="metric-cell-unit">RIDERS</div>
                  <div class="metric-cell-lbl">ON CIRCUIT</div>
                </div>
                <div class="dossier-metric-cell">
                  <div class="metric-cell-val" id="dossierCps">-</div>
                  <div class="metric-cell-unit">CP</div>
                  <div class="metric-cell-lbl">CHECKPOINT</div>
                </div>
              </div>

              <!-- Real-time Pelotone Telemetry Preview -->
              <div class="dossier-peloton-stream">
                <div class="peloton-stream-header">
                  <span>// ACTIVE PELOTON RADAR</span>
                  <span class="peloton-status-text" id="dossierPelotonStatus">STANDBY</span>
                </div>
                <div id="dossierPelotonList" style="min-height:112px">
                  <div style="padding:36px 14px;font-size:12px;color:#6B7280;text-align:center">
                    Menghubungkan ke telemetri event...
                  </div>
                </div>
              </div>

              <a href="#" id="btnDossierLaunch" data-link class="btn-dossier-launch">
                <span>BUKA RADAR EVENT INI</span>
                <span class="dossier-launch-arrow">→</span>
              </a>
            </div>
          </div>
        </div>

        <!-- ── Active Competitions & Brevets Container ── -->
        <div id="activeEventContainer" class="featured-event-container" style="display:none">
          <div class="featured-section-header">
            <div class="featured-section-title-wrap">
              <span class="section-mono-tag">// LIVE RACE RADAR · ACTIVE CALENDAR</span>
              <h2 class="featured-section-title">
                <span class="mobile-radar-dot"></span>Event Sedang Berlangsung
              </h2>
            </div>
            <div id="activeEventCountBadge"></div>
          </div>

          <div id="activeEventList" class="featured-event-list"></div>
        </div>

        <!-- ── Official Partnership Section (Uniform Grid, Instagram Links) ── -->
        <section class="landing-partners-section" aria-labelledby="landingPartnersTitle">
          <div class="featured-section-header">
            <div class="featured-section-title-wrap">
              <span class="section-mono-tag">// OFFICIAL PARTNERSHIP</span>
              <h2 class="featured-section-title" id="landingPartnersTitle">Official Partnership</h2>
            </div>
            <span class="count-pill"><b>${officialPartners.length}</b> PARTNER</span>
          </div>

          <div class="landing-partners-grid">
            ${officialPartners.map(partner => {
              const cardBody = `
                <div class="partner-logo-box">
                  <img
                    src="${partner.logo}"
                    alt="${partner.name}"
                    width="${partner.width}"
                    height="${partner.height}"
                    loading="lazy"
                    decoding="async"
                    class="partner-logo-img"
                  >
                  <span class="partner-logo-fallback" hidden>[LOGO] ${partner.name}</span>
                </div>
                <div class="partner-card-footer">
                  <span class="partner-order-num">${partner.order}</span>
                  <span class="partner-name">${partner.name}</span>
                  ${partner.url ? `
                    <svg class="partner-link-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                      <rect x="2" y="2" width="20" height="20" rx="5"></rect>
                      <circle cx="12" cy="12" r="4.2"></circle>
                      <line x1="17.6" y1="6.4" x2="17.6" y2="6.4"></line>
                    </svg>
                  ` : ''}
                </div>
              `;

              if (!partner.url) {
                return `<div class="partner-card is-static">${cardBody}</div>`;
              }

              return `
                <a
                  class="partner-card"
                  href="${partner.url}"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Instagram ${partner.name}"
                  aria-label="Instagram ${partner.name} (buka di tab baru)"
                >${cardBody}</a>
              `;
            }).join('')}
          </div>
        </section>

        <!-- ── 3 Pro Technical Equipment Spec Cards ── -->
        <section class="landing-specs-section" aria-labelledby="landingSpecsTitle">
          <div class="featured-section-header">
            <div class="featured-section-title-wrap">
              <span class="section-mono-tag">// SYSTEM ARCHITECTURE · TELEMETRY SPECS</span>
              <h2 class="featured-section-title" id="landingSpecsTitle">Arsitektur Telemetri</h2>
            </div>
            <span class="count-pill"><b>3</b> MODUL</span>
          </div>

          <div class="landing-features-grid">
          <div class="feature-item-card">
            <div class="feature-spec-header">
              <span class="feature-spec-idx">SPEC 01 // TELEMETRY</span>
              <span class="feature-spec-code">SYNC-30S</span>
            </div>
            <div class="feature-item-title">Interval 30 Detik Presisi</div>
            <div class="feature-item-desc">
              Keseimbangan optimal antara akurasi telemetri GPS dan efisiensi baterai smartphone untuk rute ultra 200–600 km tanpa perlu powerbank cadangan.
            </div>
            <div class="feature-spec-footer">
              <div class="feature-spec-stat">
                <span class="spec-kpi-lbl">PROTOCOL:</span>
                <span class="spec-kpi-val">OSMAND 5055</span>
              </div>
              <div class="feature-spec-stat">
                <span class="spec-kpi-lbl">TARGET:</span>
                <span class="spec-kpi-val">14+ HOURS LIFE</span>
              </div>
            </div>
          </div>

          <div class="feature-item-card">
            <div class="feature-spec-header">
              <span class="feature-spec-idx">SPEC 02 // HARDWARE</span>
              <span class="feature-spec-code">ZERO-WAKE</span>
            </div>
            <div class="feature-item-title">Layar Mati Tetap Berjalan</div>
            <div class="feature-item-desc">
              Background service native resmi Traccar Client pada Android & iOS. Simpan smartphone di saku jersey tanpa resiko terhenti akibat battery management OS.
            </div>
            <div class="feature-spec-footer">
              <div class="feature-spec-stat">
                <span class="spec-kpi-lbl">BACKGROUND:</span>
                <span class="spec-kpi-val">OS-INDEPENDENT</span>
              </div>
              <div class="feature-spec-stat">
                <span class="spec-kpi-lbl">SOCKET:</span>
                <span class="spec-kpi-val">PERSISTENT WS</span>
              </div>
            </div>
          </div>

          <div class="feature-item-card">
            <div class="feature-spec-header">
              <span class="feature-spec-idx">SPEC 03 // INTELLIGENCE</span>
              <span class="feature-spec-code">GPX-ENGINE</span>
            </div>
            <div class="feature-item-title">GPX Off-Route & Split COT</div>
            <div class="feature-item-desc">
              Deteksi otomatis deviasi (+100m nyasar), pencatatan Cut-Off Time di setiap pos checkpoint, serta Time Machine Replay untuk monitoring komprehensif panitia.
            </div>
            <div class="feature-spec-footer">
              <div class="feature-spec-stat">
                <span class="spec-kpi-lbl">TOLERANCE:</span>
                <span class="spec-kpi-val">100M ROUTE HALO</span>
              </div>
              <div class="feature-spec-stat">
                <span class="spec-kpi-lbl">REPLAY:</span>
                <span class="spec-kpi-val">UP TO 60X SPEED</span>
              </div>
            </div>
          </div>
          </div>
        </section>
      </main>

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

  document.querySelectorAll('.partner-logo-img').forEach(img => {
    img.addEventListener('error', () => {
      img.hidden = true;
      const fallback = img.parentElement?.querySelector('.partner-logo-fallback');
      if (fallback) fallback.hidden = false;
    }, { once: true });
  });

  document.getElementById('btnRider').addEventListener('click', () => Router.navigate('/rider'));

  let firstEvent = null;
  document.getElementById('btnWatchMap').addEventListener('click', () => {
    const ev = firstEvent || { id: 1 };
    if (ev.access_pin_required && typeof promptEventAccess === 'function') {
      promptEventAccess(ev, () => Router.navigate(`/watch/${ev.id}`));
      return;
    }
    Router.navigate(`/watch/${ev.id}`);
  });

  // Fetch active events for direct access
  fetch('/api/events')
    .then(r => r.json())
    .then(events => {
      const btnWatch = document.getElementById('btnWatchMap');
      const streamEl = document.getElementById('dossierPelotonList');
      const active = Array.isArray(events)
        ? events.filter(e => Number(e.active) === 1)
        : [];

      if (!active.length) {
        if (btnWatch) btnWatch.disabled = true;
        const container = document.getElementById('activeEventContainer');
        if (container) container.style.display = 'none';
        const dossierName = document.getElementById('dossierEventName');
        const dossierLocation = document.getElementById('dossierEventLocation');
        const dossierCode = document.getElementById('dossierEventCode');
        const dossierLaunch = document.getElementById('btnDossierLaunch');
        if (dossierName) dossierName.textContent = 'Belum Ada Event Aktif';
        if (dossierLocation) dossierLocation.textContent = 'MENUNGGU JADWAL RESMI';
        if (dossierCode) dossierCode.textContent = 'OFFLINE';
        if (dossierLaunch) {
          dossierLaunch.setAttribute('href', '/register');
          const labelSpan = dossierLaunch.querySelector('span:first-child');
          if (labelSpan) labelSpan.textContent = 'LIHAT PENDAFTARAN';
        }
        if (streamEl) {
          streamEl.innerHTML = `
            <div style="padding:14px;font-size:12px;color:rgba(255,255,255,0.6);text-align:center">
              Belum ada event balap yang aktif saat ini.
            </div>
          `;
        }
        return;
      }

      if (btnWatch) btnWatch.disabled = false;
      const targetEvents = active;
      firstEvent = targetEvents[0];

      // Update right-column hero dossier card with real event info
      const topEvent = targetEvents[0];
      const dossierName = document.getElementById('dossierEventName');
      const dossierLocation = document.getElementById('dossierEventLocation');
      const dossierCode = document.getElementById('dossierEventCode');
      const dossierLaunch = document.getElementById('btnDossierLaunch');
      const dossierDist = document.getElementById('dossierDistance');

      if (dossierName && topEvent.name) dossierName.textContent = topEvent.name;
      if (dossierLocation) {
        dossierLocation.textContent = topEvent.date ? `EDISI: ${topEvent.date} · RESMI` : 'TASIKMALAYA ENDURANCE CIRCUIT';
      }
      if (dossierCode) {
        if (topEvent.access_pin_required) {
          dossierCode.innerHTML = '<span style="color:#FCA5A5;font-weight:900">DIBATASI (PIN)</span>';
        } else {
          dossierCode.textContent = topEvent.active ? 'LIVE EVENT' : 'STAGE 01';
        }
      }
      if (dossierLaunch) {
        dossierLaunch.setAttribute('href', `/watch/${topEvent.id}`);
        dossierLaunch.onclick = (e) => {
          if (topEvent.access_pin_required) {
            const saved = sessionStorage.getItem('event_pin_' + topEvent.id);
            if (!saved) {
              e.preventDefault();
              e.stopPropagation();
              if (typeof promptEventAccess === 'function') {
                promptEventAccess(topEvent, (pin) => {
                  Router.navigate(`/watch/${topEvent.id}`);
                });
              } else {
                Router.navigate(`/watch/${topEvent.id}`);
              }
            }
          }
        };
      }

      // Update Roster Guide section action links with active event info
      const guideRosterBtn = document.getElementById('btnGuideOpenRoster');
      if (guideRosterBtn) {
        guideRosterBtn.setAttribute('href', `/events/${topEvent.id}`);
        guideRosterBtn.innerHTML = `<span>Buka Roster (${escapeHtml(topEvent.name)})</span><span>→</span>`;
        guideRosterBtn.onclick = (e) => {
          if (topEvent.access_pin_required) {
            const saved = sessionStorage.getItem('event_pin_' + topEvent.id);
            if (!saved) {
              e.preventDefault();
              e.stopPropagation();
              if (typeof promptEventAccess === 'function') {
                promptEventAccess(topEvent, (pin) => {
                  Router.navigate(`/events/${topEvent.id}`);
                });
              }
            }
          }
        };
      }
      const step1Link = document.getElementById('btnRosterGuideStep1Link');
      if (step1Link) {
        step1Link.setAttribute('href', `/events/${topEvent.id}`);
        step1Link.textContent = `Buka Roster (${escapeHtml(topEvent.name)}) →`;
        step1Link.onclick = (e) => {
          if (topEvent.access_pin_required) {
            const saved = sessionStorage.getItem('event_pin_' + topEvent.id);
            if (!saved) {
              e.preventDefault();
              e.stopPropagation();
              if (typeof promptEventAccess === 'function') {
                promptEventAccess(topEvent, (pin) => {
                  Router.navigate(`/events/${topEvent.id}`);
                });
              }
            }
          }
        };
      }

      // If backend already pre-calculated distance_km
      if (dossierDist && topEvent.distance_km != null && Number(topEvent.distance_km) > 0) {
        dossierDist.textContent = Number(topEvent.distance_km).toFixed(1);
      }

      // Fetch accurate count of riders, checkpoints, and GPX distance for the featured event
      const featuredPin = sessionStorage.getItem('event_pin_' + topEvent.id) || '';
      const featuredHeaders = featuredPin ? { 'x-event-pin': featuredPin } : {};
      Promise.all([
        fetch(`/api/events/${topEvent.id}/riders`, { headers: featuredHeaders }).then(r => r.ok ? r.json() : []).catch(() => []),
        fetch(`/api/events/${topEvent.id}/checkpoints`, { headers: featuredHeaders }).then(r => r.ok ? r.json() : []).catch(() => []),
        (topEvent.distance_km == null || Number(topEvent.distance_km) <= 0) && topEvent.gpx_path
          ? fetch(`/api/events/${topEvent.id}/gpx/download`, { headers: featuredHeaders }).then(r => r.ok ? r.text() : '').catch(() => '')
          : Promise.resolve('')
      ]).then(([riders, cps, gpxText]) => {
        const ridersEl = document.getElementById('dossierRiders');
        const cpsEl = document.getElementById('dossierCps');
        const pelotonStatus = document.getElementById('dossierPelotonStatus');
        const ridersTotal = Array.isArray(riders) && riders.length ? riders.length : (topEvent.rider_count || 0);
        if (ridersEl) ridersEl.textContent = ridersTotal;
        if (cpsEl) cpsEl.textContent = Array.isArray(cps) ? cps.length : 0;
        if (pelotonStatus) pelotonStatus.textContent = ridersTotal > 0 ? 'ONLINE' : 'STANDBY';

        // Calculate and display accurate total distance
        let finalDistance = Number(topEvent.distance_km || 0);

        // Fallback 1: Parse GPX text if available
        if (finalDistance <= 0 && gpxText) {
          try {
            if (typeof parseGpxData === 'function') {
              const parsed = parseGpxData(gpxText);
              finalDistance = parsed?.stats?.totalKm || 0;
            } else {
              const ptRegex = /<(?:trkpt|rtept)[^>]*lat="([^"]+)"[^>]*lon="([^"]+)"/gi;
              let match;
              const coords = [];
              while ((match = ptRegex.exec(gpxText)) !== null) {
                const lat = parseFloat(match[1]);
                const lon = parseFloat(match[2]);
                if (!isNaN(lat) && !isNaN(lon)) coords.push([lat, lon]);
              }
              if (coords.length > 1) {
                let total = 0;
                for (let i = 1; i < coords.length; i++) {
                  const dLat = (coords[i][0] - coords[i-1][0]) * Math.PI / 180;
                  const dLng = (coords[i][1] - coords[i-1][1]) * Math.PI / 180;
                  const a = Math.sin(dLat/2)**2 + Math.cos(coords[i-1][0]*Math.PI/180)*Math.cos(coords[i][0]*Math.PI/180)*Math.sin(dLng/2)**2;
                  total += 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
                }
                finalDistance = Math.round(total * 10) / 10;
              }
            }
          } catch (e) {
            console.warn('[Landing] Error parsing GPX distance:', e);
          }
        }

        // Fallback 2: Maximum checkpoint target km
        if (finalDistance <= 0 && Array.isArray(cps) && cps.length) {
          const maxCp = Math.max(...cps.map(c => Number(c.km_distance || 0)));
          if (maxCp > 0) finalDistance = Math.round(maxCp * 10) / 10;
        }

        if (dossierDist) {
          dossierDist.textContent = finalDistance > 0 ? (Math.round(finalDistance * 10) / 10).toFixed(1) : '-';
        }

        if (streamEl) {
          if (Array.isArray(riders) && riders.length) {
            streamEl.innerHTML = riders.slice(0, 3).map(r => `
              <div class="peloton-rider-row">
                <div class="peloton-rider-meta">
                  <span class="peloton-dot" style="background:${escapeHtml(r.color || '#00E5FF')}"></span>
                  <span class="peloton-bib">#${escapeHtml(r.bib)}</span>
                  <span class="peloton-name">${escapeHtml(r.name)}</span>
                </div>
                <span class="peloton-pace">${r.role === 'sweeper' ? 'SWEEPER' : r.role === 'medic' ? 'MEDIS' : r.role === 'media' ? 'MEDIA' : 'PESERTA'}</span>
              </div>
            `).join('');
          } else {
            streamEl.innerHTML = `
              <div style="padding:14px;font-size:12px;color:rgba(255,255,255,0.6);text-align:center">
                Belum ada rider terdaftar pada event ini.
              </div>
            `;
          }
        }
      });

      const container = document.getElementById('activeEventContainer');
      const list = document.getElementById('activeEventList');
      const countBadge = document.getElementById('activeEventCountBadge');
      container.style.display = 'block';

      if (countBadge) {
        countBadge.innerHTML = `<span class="count-pill"><b>${targetEvents.length}</b> EVENT AKTIF</span>`;
      }

      list.innerHTML = targetEvents.map((ev, idx) => `
        <div class="featured-event-card">
          <div class="event-card-left">
            <div class="event-route-icon-badge">
              <span class="event-stage-index">#${String(idx + 1).padStart(2, '0')}</span>
            </div>
            <div class="event-info-col">
              <div class="featured-event-meta">
                <span class="event-live-pill">
                  <span class="pulse-dot"></span>
                  <span>LIVE TRACKING</span>
                </span>
                <span class="event-date-chip">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                  <span>${escapeHtml(ev.date)}</span>
                </span>
                ${ev.distance_km ? `
                  <span class="event-date-chip" style="font-weight:800;color:#059669;background:#ECFDF5;border-color:#A7F3D0">
                    <span>${ev.distance_km} KM</span>
                  </span>
                ` : ''}
                ${ev.access_pin_required ? `
                  <span class="event-date-chip" style="font-weight:800;color:#B91C1C;background:#FEF2F2;border-color:#FCA5A5">
                    <span>DIBATASI (PIN)</span>
                  </span>
                ` : ''}
                ${ev.gpx_path ? `
                  <span class="event-gpx-chip">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                    <span>GPX LOADED</span>
                  </span>
                ` : ''}
              </div>
              <h3 class="featured-event-title" title="${escapeHtml(ev.name)}">
                <a href="/events/${ev.id}" class="btn-card-link-roster" data-event-id="${ev.id}" data-link style="color:inherit;text-decoration:none">${escapeHtml(ev.name)}</a>
              </h3>
            </div>
          </div>

          <div class="featured-event-actions">
            <a href="/events/${ev.id}/results" data-link class="btn-gpx-chip btn-card-action-results" data-event-id="${ev.id}" style="color:#0D1117;border-color:#0D1117;background:#FFFFFF;font-weight:800" title="Lihat Hasil Resmi &amp; Leaderboard Event">
              <span>HASIL</span>
            </a>
            <a href="/events/${ev.id}" data-link class="btn-gpx-chip btn-card-action-roster" data-event-id="${ev.id}" style="color:#0D1117;border-color:#0D1117;background:#FFFFFF;font-weight:800" title="Lihat Roster Peserta &amp; Info Event">
              <span>LIHAT ROSTER</span>
            </a>
            <a href="/watch/${ev.id}" data-link class="btn-watch-action btn-card-action-radar" data-event-id="${ev.id}" title="Buka Live Map Penonton">
              <span>BUKA RADAR</span>
              <svg class="btn-arrow-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
            </a>
          </div>
        </div>
      `).join('');

      list.onclick = (e) => {
        const resultsBtn = e.target.closest('.btn-card-action-results');
        const rosterBtn = e.target.closest('.btn-card-action-roster, .btn-card-link-roster');
        const radarBtn = e.target.closest('.btn-card-action-radar');
        if (resultsBtn) {
          const evId = Number(resultsBtn.dataset.eventId);
          const evObj = targetEvents.find(x => x.id === evId);
          if (evObj && evObj.access_pin_required) {
            const saved = sessionStorage.getItem('event_pin_' + evId);
            if (!saved) {
              e.preventDefault();
              e.stopPropagation();
              if (typeof promptEventAccess === 'function') {
                promptEventAccess(evObj, () => {
                  Router.navigate(`/events/${evId}/results`);
                });
              } else {
                Router.navigate(`/events/${evId}/results`);
              }
            }
          }
        } else if (rosterBtn) {
          const evId = Number(rosterBtn.dataset.eventId);
          const evObj = targetEvents.find(x => x.id === evId);
          if (evObj && evObj.access_pin_required) {
            const saved = sessionStorage.getItem('event_pin_' + evId);
            if (!saved) {
              e.preventDefault();
              e.stopPropagation();
              if (typeof promptEventAccess === 'function') {
                promptEventAccess(evObj, (pin) => {
                  Router.navigate(`/events/${evId}`);
                });
              } else {
                Router.navigate(`/events/${evId}`);
              }
            }
          }
        } else if (radarBtn) {
          const evId = Number(radarBtn.dataset.eventId);
          const evObj = targetEvents.find(x => x.id === evId);
          if (evObj && evObj.access_pin_required) {
            const saved = sessionStorage.getItem('event_pin_' + evId);
            if (!saved) {
              e.preventDefault();
              e.stopPropagation();
              if (typeof promptEventAccess === 'function') {
                promptEventAccess(evObj, (pin) => {
                  Router.navigate(`/watch/${evId}`);
                });
              } else {
                Router.navigate(`/watch/${evId}`);
              }
            }
          }
        }
      };
    })
    .catch(() => {});
}
