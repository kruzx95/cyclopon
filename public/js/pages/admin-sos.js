/* ── Admin SOS Emergency Console ── */
async function renderAdminSos() {
  loadCss('/css/admin.css?v=88');

  // Route guard: check if admin is logged in
  const adminUser = sessionStorage.getItem('adminUser') || localStorage.getItem('adminUser');
  if (!adminUser) {
    Router.navigate('/winata');
    return;
  }
  if (!sessionStorage.getItem('adminUser')) sessionStorage.setItem('adminUser', adminUser);

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="admin-layout">
      ${adminSidebar('sos')}
      <main class="admin-content">
        <div class="page-header">
          <div class="page-header-title-col">
            <span class="page-header-tag">// EMERGENCY RESPONSE &middot; SOS CONSOLE</span>
            <h1>Pusat Peringatan SOS</h1>
            <p class="sos-page-subtitle">
              Pantau setiap sinyal darurat yang dikirim rider. Segera hubungi rider, buka lokasi terakhirnya, lalu tandai selesai setelah ditangani.
            </p>
          </div>
          <div class="sos-console-toolbar">
            <button class="btn btn-outline" id="sosRefreshBtn" title="Muat ulang data SOS">↻ Segarkan</button>
            <button class="btn btn-outline" id="sosMuteBtn" title="Heningkan atau bunyikan sirene">Heningkan Sirene</button>
            <button class="btn btn-primary btn-sos-notif" id="sosNotifBtn" title="Aktifkan notifikasi browser">Aktifkan Notifikasi SOS</button>
          </div>
        </div>

        <div class="sos-stats-grid">
          <div class="sos-stat-card is-alert">
            <div class="sos-stat-lbl">SOS Aktif</div>
            <div class="sos-stat-val" id="sosStatActive">0</div>
            <div class="sos-stat-sub">Menunggu penanganan panitia</div>
          </div>
          <div class="sos-stat-card">
            <div class="sos-stat-lbl">Event Terdampak</div>
            <div class="sos-stat-val" id="sosStatEvents">0</div>
            <div class="sos-stat-sub">Event dengan insiden aktif</div>
          </div>
          <div class="sos-stat-card">
            <div class="sos-stat-lbl">SOS Terlama</div>
            <div class="sos-stat-val" id="sosStatOldest">—</div>
            <div class="sos-stat-sub">Durasi sejak sinyal pertama</div>
          </div>
          <div class="sos-stat-card">
            <div class="sos-stat-lbl">Notifikasi Browser</div>
            <div class="sos-stat-val" id="sosStatNotif">—</div>
            <div class="sos-stat-sub">Status izin di perangkat ini</div>
          </div>
        </div>

        <section class="sos-console-section">
          <div class="sos-console-section-head">
            <h2>Insiden Aktif</h2>
            <input type="search" id="sosSearchInput" class="sos-console-search" placeholder="Cari BIB, nama rider, atau event...">
          </div>
          <div id="sosActiveList"></div>
        </section>

        <section class="sos-console-section">
          <div class="sos-console-section-head">
            <h2>Riwayat SOS Terakhir</h2>
            <span class="sos-console-hint" id="sosHistoryHint">Memuat riwayat...</span>
          </div>
          <div id="sosHistoryList"></div>
        </section>
      </main>
    </div>
  `;

  // ── Initialize Mobile Navigation Drawer ──
  if (typeof setupAdminDrawer === 'function') setupAdminDrawer();

  const activeListEl = document.getElementById('sosActiveList');
  const historyListEl = document.getElementById('sosHistoryList');
  const historyHintEl = document.getElementById('sosHistoryHint');
  const searchInput = document.getElementById('sosSearchInput');
  const muteBtn = document.getElementById('sosMuteBtn');
  const refreshBtn = document.getElementById('sosRefreshBtn');
  const notifBtn = document.getElementById('sosNotifBtn');

  let searchTerm = '';
  let historyAlerts = [];
  let elapsedTimer = null;
  let unsubscribe = null;

  const responseLabels = {
    SENT: 'Menunggu konfirmasi', ACKNOWLEDGED: 'Dikonfirmasi',
    DISPATCHED: 'Bantuan menuju lokasi', RESOLVED: 'Selesai'
  };
  const responseDialog = document.createElement('dialog');
  responseDialog.className = 'sos-response-dialog';
  responseDialog.setAttribute('aria-labelledby', 'sosResponseTitle');
  responseDialog.innerHTML = `
    <form>
      <header class="sos-response-header">
        <span class="sos-response-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></svg>
        </span>
        <div><h2 id="sosResponseTitle">Respons SOS</h2><p class="sos-response-rider"></p></div>
        <button type="button" data-cancel class="sos-response-close" aria-label="Tutup dialog">×</button>
      </header>
      <div class="sos-response-body">
        <section class="sos-response-conversation">
          <h3>Percakapan</h3>
          <div class="sos-response-history" aria-label="Riwayat percakapan"></div>
        </section>
        <label>Status penanganan
          <select name="status">
            <option value="ACKNOWLEDGED">Konfirmasi laporan</option>
            <option value="DISPATCHED">Bantuan menuju lokasi</option>
            <option value="RESOLVED">Tandai selesai</option>
          </select>
        </label>
        <label>Pesan untuk rider
          <textarea name="message" maxlength="500" rows="3" placeholder="Tulis informasi penanganan"></textarea>
        </label>
        <div class="sos-response-templates">
          <span>Pesan cepat</span>
          <div class="sos-response-quick">
            <button type="button" data-message="Laporan Anda sudah kami terima.">Laporan diterima</button>
            <button type="button" data-message="Tim bantuan sedang menuju lokasi Anda.">Bantuan dikirim</button>
            <button type="button" data-message="Mohon hubungi panitia untuk informasi lokasi terbaru.">Minta kontak</button>
          </div>
        </div>
        <label>Telepon panitia <small>Opsional</small>
          <input name="contact" type="tel" placeholder="Contoh +628123456789" maxlength="16">
        </label>
        <p class="sos-response-error" role="alert"></p>
      </div>
      <footer class="sos-response-footer">
        <button type="button" data-cancel class="btn btn-outline">Batal</button>
        <button type="submit" class="btn btn-primary">Kirim respons</button>
      </footer>
    </form>`;
  document.body.append(responseDialog);
  const responseForm = responseDialog.querySelector('form');
  let responseAlertId = null;
  responseDialog.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-cancel')) responseDialog.close();
    if (button.dataset.message) responseForm.elements.message.value = button.dataset.message;
  });
  activeListEl.addEventListener('click', e => {
    const button = e.target.closest('[data-response-id]');
    if (!button) return;
    const alert = (window.AdminSosMonitor?.activeAlerts || []).find(a => Number(a.id) === Number(button.dataset.responseId));
    if (!alert) return;
    responseAlertId = alert.id;
    responseForm.reset();
    responseDialog.querySelector('.sos-response-rider').textContent = `BIB #${alert.rider_bib || '-'} · ${alert.rider_name || 'Rider'}`;
    const current = alert.response_status || 'SENT';
    const order = ['SENT', 'ACKNOWLEDGED', 'DISPATCHED', 'RESOLVED'];
    Array.from(responseForm.elements.status.options).forEach(opt => {
      opt.disabled = order.indexOf(opt.value) < order.indexOf(current);
    });
    responseForm.elements.status.value = current === 'SENT' ? 'ACKNOWLEDGED' : current;
    responseForm.elements.message.value = alert.response_message || '';
    responseForm.elements.contact.value = alert.response_contact || '';
    responseDialog.querySelector('.sos-response-error').textContent = '';
    responseDialog.querySelector('.sos-response-history').textContent = 'Memuat percakapan...';
    responseDialog.showModal();
    loadResponseConversation(alert.id);
  });
  function loadResponseConversation(requestedId) {
    const history = responseDialog.querySelector('.sos-response-history');
    fetch(`/api/alerts/${requestedId}/responses`, { credentials: 'include' })
      .then(res => { if (!res.ok) throw new Error(); return res.json(); })
      .then(data => {
        if (responseAlertId !== requestedId) return;
        history.replaceChildren();
        const messages = (data.responses || []).filter(r => r.message);
        if (!messages.length) history.textContent = 'Belum ada pesan.';
        messages.forEach(r => {
          const p = document.createElement('p');
          p.textContent = `${r.sender === 'RIDER' ? 'Rider' : 'Panitia'}: ${r.message}`;
          history.append(p);
        });
      }).catch(() => { if (responseAlertId === requestedId) history.textContent = 'Percakapan gagal dimuat.'; });
  }
  const conversationTimer = setInterval(() => {
    if (!document.hidden && responseDialog.open && responseAlertId != null) loadResponseConversation(responseAlertId);
  }, 5000);
  responseForm.addEventListener('submit', async e => {
    e.preventDefault();
    const submit = responseForm.querySelector('[type="submit"]');
    const error = responseDialog.querySelector('.sos-response-error');
    submit.disabled = true;
    error.textContent = '';
    try {
      const res = await fetch(`/api/alerts/${responseAlertId}/response`, {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: responseForm.elements.status.value, message: responseForm.elements.message.value,
          contact: responseForm.elements.contact.value })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Respons gagal dikirim.');
      responseDialog.close();
      showToast('Respons SOS tersimpan.', 'success');
      await window.AdminSosMonitor?.poll();
      await loadHistory();
    } catch (err) { error.textContent = err.message || 'Periksa koneksi dan coba lagi.'; }
    finally { submit.disabled = false; }
  });

  // ── Helpers ──────────────────────────────────────────────────────────────
  function parseAlertDate(value) {
    if (!value) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    const iso = raw.includes('T') ? raw : raw.replace(' ', 'T');
    const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
    const date = new Date(withZone);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatClock(value) {
    const date = parseAlertDate(value);
    if (!date) return '-';
    try {
      return date.toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return date.toLocaleString('id-ID');
    }
  }

  function timeAgo(value) {
    const date = parseAlertDate(value);
    if (!date) return '-';
    const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (diffSec < 60) return 'baru saja';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins} menit lalu`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} jam lalu`;
    const days = Math.floor(hours / 24);
    return `${days} hari lalu`;
  }

  function waLink(alert) {
    if (!alert.rider_phone) return '';
    const cleanPhone = String(alert.rider_phone).replace(/[^0-9]/g, '').replace(/^0/, '62');
    if (!cleanPhone) return '';
    const text = encodeURIComponent(
      `Halo ${alert.rider_name || 'Rider'}, kami Panitia Race Control ${alert.event_name || ''} menerima sinyal SOS Anda (${sosTypeLabel(alert.type)}: ${sosDisplayMessage(alert)}). Apakah Anda membutuhkan bantuan evakuasi/medis?`
    );
    return `https://wa.me/${cleanPhone}?text=${text}`;
  }

  function liveMapLink(alert) {
    if (!alert.event_id) return '';
    return alert.rider_bib
      ? `/watch/${alert.event_id}?bib=${encodeURIComponent(alert.rider_bib)}`
      : `/watch/${alert.event_id}`;
  }

  function gpsLink(alert) {
    if (alert.latitude == null || alert.longitude == null) return '';
    return `https://www.google.com/maps?q=${alert.latitude},${alert.longitude}`;
  }

  function gpsText(alert) {
    if (alert.latitude == null || alert.longitude == null) return 'Lokasi GPS tidak tersedia';
    return `${Number(alert.latitude).toFixed(5)}, ${Number(alert.longitude).toFixed(5)}`;
  }

  function matchesSearch(alert) {
    if (!searchTerm) return true;
    const haystack = [
      alert.rider_bib,
      alert.rider_name,
      alert.event_name,
      alert.message,
      alert.type
    ].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(searchTerm);
  }

  // ── Rendering ────────────────────────────────────────────────────────────
  function renderStats(alerts) {
    const activeEl = document.getElementById('sosStatActive');
    const eventsEl = document.getElementById('sosStatEvents');
    const oldestEl = document.getElementById('sosStatOldest');
    const notifEl = document.getElementById('sosStatNotif');
    if (!activeEl || !eventsEl || !oldestEl || !notifEl) return;

    activeEl.textContent = String(alerts.length);

    const eventIds = new Set(alerts.map(a => a.event_id));
    eventsEl.textContent = String(eventIds.size);

    if (alerts.length === 0) {
      oldestEl.textContent = '—';
    } else {
      const oldest = alerts
        .map(a => parseAlertDate(a.created_at))
        .filter(Boolean)
        .sort((a, b) => a - b)[0];
      oldestEl.textContent = oldest ? timeAgo(oldest.toISOString()) : '—';
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      notifEl.textContent = 'TIDAK DIDUKUNG';
    } else if (Notification.permission === 'granted') {
      notifEl.textContent = 'AKTIF';
    } else if (Notification.permission === 'denied') {
      notifEl.textContent = 'DIBLOKIR';
    } else {
      notifEl.textContent = 'BELUM AKTIF';
    }
  }

  function renderActiveList(alerts) {
    if (!activeListEl) return;
    renderStats(alerts);

    if (alerts.length === 0) {
      activeListEl.innerHTML = `
        <div class="sos-empty-state">
          <div>
            <h3>Tidak ada SOS aktif</h3>
            <p>Semua sinyal darurat rider sudah ditangani. Halaman ini otomatis diperbarui setiap 3,5 detik.</p>
          </div>
        </div>
      `;
      return;
    }

    const visible = alerts.filter(matchesSearch);
    if (visible.length === 0) {
      activeListEl.innerHTML = `
        <div class="sos-empty-state">
          <div>
            <h3>Tidak ada hasil</h3>
            <p>Tidak ada insiden yang cocok dengan pencarian "${escapeHtml(searchTerm)}".</p>
          </div>
        </div>
      `;
      return;
    }

    activeListEl.innerHTML = visible.map(alert => {
      const bib = alert.rider_bib ? `#${escapeHtml(alert.rider_bib)}` : '#-';
      const name = alert.rider_name ? escapeHtml(alert.rider_name) : 'Rider Tanpa Nama';
      const eventName = alert.event_name ? escapeHtml(alert.event_name) : 'Event tidak diketahui';
      const type = escapeHtml(sosTypeLabel(alert.type));
      const message = escapeHtml(sosDisplayMessage(alert));
      const phone = alert.rider_phone ? escapeHtml(alert.rider_phone) : 'Nomor tidak tersedia';
      const wa = waLink(alert);
      const map = liveMapLink(alert);
      const gps = gpsLink(alert);

      return `
        <article class="sos-console-item">
          <div class="sos-item-head">
            <span class="sos-item-type">${type}</span>
            <span class="sos-item-bib">${bib}</span>
            <strong class="sos-item-name">${name}</strong>
            <span class="sos-item-event">${eventName}</span>
            <span class="sos-item-time" title="${escapeHtml(formatClock(alert.created_at))}">
              ${timeAgo(alert.created_at)} <span class="sos-item-clock">· ${escapeHtml(formatClock(alert.created_at))}</span>
            </span>
          </div>
          <p class="sos-item-message">${message}</p>
          <p class="sos-response-status">${escapeHtml(responseLabels[alert.response_status] || responseLabels.SENT)}${alert.response_message ? ` · ${escapeHtml(alert.response_message)}` : ''}</p>
          <div class="sos-item-meta">
            <span>Telp: ${phone}</span>
            <span>GPS: ${escapeHtml(gpsText(alert))}</span>
          </div>
          <div class="sos-item-actions">
            ${wa ? `<a href="${wa}" target="_blank" rel="noopener" class="btn-sos-action wa">Hubungi Rider</a>` : ''}
            ${map ? `<a href="${map}" target="_blank" rel="noopener" class="btn-sos-action map">Live Map</a>` : ''}
            ${gps ? `<a href="${gps}" target="_blank" rel="noopener" class="btn-sos-action gps">Lokasi GPS</a>` : ''}
            <button type="button" data-response-id="${Number(alert.id)}" class="btn-sos-action resolve">Kelola respons</button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderHistory() {
    if (!historyListEl) return;

    if (!Array.isArray(historyAlerts) || historyAlerts.length === 0) {
      historyHintEl.textContent = 'Belum ada riwayat';
      historyListEl.innerHTML = `
        <div class="sos-empty-state is-compact">
          <div>
            <h3>Belum ada riwayat SOS</h3>
            <p>Riwayat akan muncul setelah rider pernah mengirim sinyal darurat.</p>
          </div>
        </div>
      `;
      return;
    }

    historyHintEl.textContent = `${historyAlerts.length} insiden terakhir`;

    historyListEl.innerHTML = `
      <div class="sos-history-list">
        ${historyAlerts.map(alert => {
          const resolved = Number(alert.resolved) === 1;
          const bib = alert.rider_bib ? `#${escapeHtml(alert.rider_bib)}` : '#-';
          const name = alert.rider_name ? escapeHtml(alert.rider_name) : 'Rider Tanpa Nama';
          const eventName = alert.event_name ? escapeHtml(alert.event_name) : 'Event tidak diketahui';
          const type = escapeHtml(sosTypeLabel(alert.type));
          const map = liveMapLink(alert);

          return `
            <div class="sos-history-row">
              <span class="sos-history-status ${resolved ? 'is-resolved' : 'is-active'}">
                ${resolved ? '✓ SELESAI' : 'AKTIF'}
              </span>
              <span class="sos-history-bib">${bib}</span>
              <span class="sos-history-name">${name}</span>
              <span class="sos-history-event">${eventName}</span>
              <span class="sos-history-type">${type}</span>
              <span class="sos-history-time" title="${escapeHtml(formatClock(alert.created_at))}">
                ${escapeHtml(formatClock(alert.created_at))} · ${timeAgo(alert.created_at)}
              </span>
              <span class="sos-history-actions" style="display:inline-flex;align-items:center;justify-content:flex-end;gap:8px;white-space:nowrap">
                <button type="button" class="sos-history-detail-btn" data-history-id="${alert.id}" style="background:#F8FAFC;color:#0D1117;border:1px solid #CBD5E1;border-radius:6px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer">Detail</button>
                ${map ? `<a href="${map}" target="_blank" rel="noopener" class="sos-history-link">Peta</a>` : ''}
              </span>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function syncMuteButton() {
    if (!muteBtn || !window.AdminSosMonitor) return;
    muteBtn.textContent = window.AdminSosMonitor.isMuted
      ? 'Bunyikan Sirene'
      : 'Heningkan Sirene';
  }

  // ── Data loading ─────────────────────────────────────────────────────────
  async function loadHistory() {
    try {
      const res = await fetch('/api/admin/alerts/history?limit=100', { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      historyAlerts = Array.isArray(data) ? data : (data.alerts || []);
      renderHistory();
    } catch (err) {
      if (historyHintEl) historyHintEl.textContent = 'Gagal memuat riwayat';
      if (historyListEl) {
        historyListEl.innerHTML = `
          <div class="sos-empty-state is-compact">
            <div>
              <h3>Riwayat tidak dapat dimuat</h3>
              <p>Periksa koneksi ke server lalu klik "Segarkan".</p>
            </div>
          </div>
        `;
      }
    }
  }

  // Read-only detail & conversation timeline dialog for past SOS incidents
  const historyDialog = document.createElement('dialog');
  historyDialog.className = 'sos-response-dialog';
  historyDialog.setAttribute('aria-labelledby', 'sosHistoryDetailTitle');
  historyDialog.innerHTML = `
    <header class="sos-response-header">
      <span class="sos-response-icon" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      </span>
      <div><h2 id="sosHistoryDetailTitle">Riwayat &amp; Detail SOS</h2><p class="sos-history-detail-meta" style="margin:2px 0 0;font-size:12px;color:#475569"></p></div>
      <button type="button" data-close-history class="sos-response-close" aria-label="Tutup detail riwayat">×</button>
    </header>
    <div class="sos-response-body">
      <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:10px 12px;font-size:12.5px">
        <div style="font-size:10px;font-weight:800;color:#64748B;letter-spacing:0.06em;margin-bottom:4px">LAPORAN AWAL</div>
        <div class="sos-history-detail-message" style="color:#0D1117;line-height:1.45"></div>
      </div>
      <section class="sos-response-conversation">
        <h3>Kronologi &amp; Percakapan</h3>
        <div class="sos-history-detail-timeline" aria-label="Kronologi penanganan SOS"></div>
      </section>
      <div class="sos-response-actions" style="display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:6px">
        <a href="#" target="_blank" rel="noopener" class="btn btn-outline sos-history-detail-map" style="display:none;font-size:12px;padding:7px 14px">Buka Peta</a>
        <button type="button" data-close-history class="btn btn-primary" style="font-size:12px;padding:7px 16px">Tutup</button>
      </div>
    </div>
  `;
  document.body.append(historyDialog);
  historyDialog.querySelectorAll('[data-close-history]').forEach(b => b.addEventListener('click', () => historyDialog.close()));

  const STATUS_LABEL_ID = {
    SENT: 'Terkirim',
    ACKNOWLEDGED: 'Diterima Panitia',
    DISPATCHED: 'Bantuan Menuju Lokasi',
    RESOLVED: 'Selesai Ditangani'
  };

  historyListEl?.addEventListener('click', async e => {
    const btn = e.target.closest('[data-history-id]');
    if (!btn) return;
    const alertId = Number(btn.dataset.historyId);
    const alert = historyAlerts.find(a => Number(a.id) === alertId);
    if (!alert) return;

    const metaEl = historyDialog.querySelector('.sos-history-detail-meta');
    const msgEl = historyDialog.querySelector('.sos-history-detail-message');
    const timelineEl = historyDialog.querySelector('.sos-history-detail-timeline');
    const mapLinkEl = historyDialog.querySelector('.sos-history-detail-map');

    const statusText = Number(alert.resolved) === 1 ? 'SELESAI' : 'AKTIF';
    metaEl.textContent = `BIB #${alert.rider_bib || '-'} · ${alert.rider_name || 'Rider'} · ${alert.event_name || '-'} · ${sosTypeLabel(alert.type)} (${statusText})`;
    msgEl.textContent = alert.message || 'Tidak ada catatan tambahan dari rider.';

    const mapUrl = liveMapLink(alert);
    if (mapUrl) {
      mapLinkEl.href = mapUrl;
      mapLinkEl.style.display = 'inline-flex';
    } else {
      mapLinkEl.style.display = 'none';
    }

    timelineEl.innerHTML = '<p style="color:#64748B;font-size:12px;margin:4px 0">Memuat kronologi...</p>';
    historyDialog.showModal();

    try {
      const res = await fetch(`/api/alerts/${alertId}/responses`, { credentials: 'include' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      const rows = Array.isArray(data.responses) ? data.responses : [];
      timelineEl.replaceChildren();
      if (!rows.length) {
        const emptyP = document.createElement('p');
        emptyP.style.cssText = 'color:#64748B;font-size:12px;margin:4px 0';
        emptyP.textContent = `SOS dikirim pada ${formatClock(alert.created_at)}. Belum ada catatan balasan.`;
        timelineEl.append(emptyP);
        return;
      }
      rows.forEach(r => {
        const p = document.createElement('p');
        p.style.cssText = 'font-size:12px;line-height:1.45;margin:6px 0;padding:6px 9px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:6px';
        const who = r.sender === 'RIDER' ? 'Rider' : 'Panitia';
        const stLabel = STATUS_LABEL_ID[r.status] || r.status || '';
        const tStr = r.created_at ? formatClock(r.created_at) : '';
        const body = r.message ? `: ${r.message}` : '';
        p.textContent = `[${tStr}] ${who}${stLabel ? ` (${stLabel})` : ''}${body}`;
        timelineEl.append(p);
      });
    } catch {
      timelineEl.innerHTML = '<p style="color:#B91C1C;font-size:12px;margin:4px 0">Kronologi gagal dimuat.</p>';
    }
  });

  // ── Events ───────────────────────────────────────────────────────────────
  searchInput?.addEventListener('input', (e) => {
    searchTerm = String(e.target.value || '').trim().toLowerCase();
    renderActiveList(window.AdminSosMonitor ? window.AdminSosMonitor.activeAlerts : []);
  });

  muteBtn?.addEventListener('click', () => {
    if (window.AdminSosMonitor) window.AdminSosMonitor.toggleMute();
    syncMuteButton();
  });

  refreshBtn?.addEventListener('click', async () => {
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Memuat...';
    try {
      if (window.AdminSosMonitor) await window.AdminSosMonitor.poll();
      await loadHistory();
      showToast('Data SOS diperbarui.', 'success');
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = '↻ Segarkan';
    }
  });

  notifBtn?.addEventListener('click', () => {
    if (window.AdminSosMonitor) window.AdminSosMonitor.requestNotificationPermission();
  });

  // ── Monitor subscription (single shared 3.5s poller) ─────────────────────
  if (window.AdminSosMonitor) {
    window.AdminSosMonitor.init();
    let lastActiveCount = -1;
    unsubscribe = window.AdminSosMonitor.subscribe((alerts) => {
      const list = alerts || [];
      renderActiveList(list);
      syncMuteButton();
      if (window.AdminSosMonitor.updateNotificationButtons) {
        window.AdminSosMonitor.updateNotificationButtons();
      }
      const count = list.length;
      if (lastActiveCount !== -1 && count !== lastActiveCount) {
        loadHistory();
      }
      lastActiveCount = count;
    });
    renderActiveList(window.AdminSosMonitor.activeAlerts || []);
    syncMuteButton();
  } else {
    renderActiveList([]);
  }

  // Keep relative timestamps ("x menit lalu") fresh
  elapsedTimer = setInterval(() => {
    if (window.AdminSosMonitor) {
      renderActiveList(window.AdminSosMonitor.activeAlerts || []);
    }
    renderHistory();
  }, 30000);

  await loadHistory();

  // ── Cleanup ──────────────────────────────────────────────────────────────
  if (typeof Router !== 'undefined' && typeof Router.onUnmount === 'function') {
    Router.onUnmount(() => {
      clearInterval(conversationTimer);
      responseDialog.remove();
      historyDialog.remove();
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      if (elapsedTimer) {
        clearInterval(elapsedTimer);
        elapsedTimer = null;
      }
    });
  }
}
