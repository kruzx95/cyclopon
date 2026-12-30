/* Mobile admin drawer binder — works across all admin pages */
function setupAdminDrawer() {
  const hamburger = document.getElementById('adminHamburger');
  const drawer    = document.getElementById('adminDrawer');
  const overlay   = document.getElementById('adminDrawerOverlay');
  const closeBtn  = document.getElementById('adminDrawerClose');

  if (!hamburger || !drawer) return;

  function openDrawer() {
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    hamburger.setAttribute('aria-expanded', 'true');
    if (overlay) overlay.classList.add('show');
    document.body.style.overflow = 'hidden';
    if (closeBtn) closeBtn.focus();
  }
  function closeDrawer(restoreFocus = false) {
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    hamburger.setAttribute('aria-expanded', 'false');
    if (overlay) overlay.classList.remove('show');
    document.body.style.overflow = '';
    if (restoreFocus && hamburger.isConnected) hamburger.focus();
  }

  hamburger.onclick = openDrawer;
  if (closeBtn) closeBtn.onclick = () => closeDrawer(true);
  if (overlay)  overlay.onclick = () => closeDrawer(true);

  drawer.querySelectorAll('a[data-link]').forEach(link => {
    link.onclick = () => closeDrawer(false);
  });

  if (window._adminDrawerEscHandler) {
    document.removeEventListener('keydown', window._adminDrawerEscHandler);
  }
  window._adminDrawerEscHandler = (e) => {
    if (e.key === 'Escape' && drawer.classList.contains('open')) {
      closeDrawer(true);
    }
  };
  document.addEventListener('keydown', window._adminDrawerEscHandler);
}
window.setupAdminDrawer = setupAdminDrawer;

/* Admin sidebar helper — shared by dashboard and event pages */
function adminSidebar(activeKey) {
  let adminName = 'Admin';
  try {
    const userStr = sessionStorage.getItem('adminUser');
    if (userStr) {
      const u = JSON.parse(userStr);
      adminName = u.name || u.email || 'Admin';
    }
  } catch {}

  const safeAdminName = typeof escapeHtml === 'function' ? escapeHtml(adminName) : String(adminName);

  const navIcons = {
    dashboard: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"></rect><rect x="14" y="3" width="7" height="5" rx="1"></rect><rect x="14" y="12" width="7" height="9" rx="1"></rect><rect x="3" y="16" width="7" height="5" rx="1"></rect></svg>',
    sos: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    reports: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>',
    logs: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>',
    alaUltra: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>',
    groups: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>',
    jersey: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"></path></svg>',
    home: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>',
    shield: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>',
    qrCode: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="5" height="5" x="3" y="3" rx="1"></rect><rect width="5" height="5" x="16" y="3" rx="1"></rect><rect width="5" height="5" x="3" y="16" rx="1"></rect><path d="M21 16h-3a2 2 0 0 0-2 2v3"></path><path d="M21 21v.01"></path><path d="M12 7v3a2 2 0 0 1-2 2H7"></path><path d="M3 12h.01"></path><path d="M12 3h.01"></path><path d="M12 16v.01"></path><path d="M16 12h1"></path><path d="M21 12v.01"></path><path d="M12 21v-1"></path></svg>',
    bell: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>',
    logoutRiders: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><line x1="17" y1="8" x2="22" y2="13"></line><line x1="22" y1="8" x2="17" y2="13"></line></svg>',
    logout: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>'
  };

  const navItemsHtml = `
    <a href="/winata/dashboard" data-link class="${activeKey === 'dashboard' ? 'active' : ''}">
      ${navIcons.dashboard}
      <span>Dashboard</span>
    </a>
    <a href="/winata/sos" data-link class="${activeKey === 'sos' ? 'active' : ''}" style="justify-content:space-between">
      <span style="display:flex;align-items:center;gap:10px">${navIcons.sos}<span>Pusat SOS</span></span>
      <span class="sidebar-sos-badge" style="display:none">0 SOS</span>
    </a>
    <a href="/winata/event-reports" data-link class="${activeKey === 'reports' ? 'active' : ''}">
      ${navIcons.reports}
      <span>Laporan &amp; Riwayat Event</span>
    </a>
    <a href="/winata/logs" data-link class="${activeKey === 'logs' ? 'active' : ''}">
      ${navIcons.logs}
      <span>Log &amp; Rekap Event</span>
    </a>
    <a href="/winata/ala-ultra" data-link class="${activeKey === 'ala-ultra' ? 'active' : ''}">
      ${navIcons.alaUltra}
      <span>ALA-ALA ULTRA</span>
    </a>
    <a href="/winata/groups" data-link class="${activeKey === 'groups' ? 'active' : ''}">
      ${navIcons.groups}
      <span>Pendaftaran Grup</span>
    </a>
    <a href="/winata/jersey" data-link class="${activeKey === 'jersey' ? 'active' : ''}">
      ${navIcons.jersey}
      <span>Jersey Mandiri</span>
    </a>
    <a href="/" data-link>
      ${navIcons.home}
      <span>Beranda</span>
    </a>
  `;

  // Auto-bind drawer & map clustering button after DOM paint
  setTimeout(() => {
    if (typeof setupAdminDrawer === 'function') setupAdminDrawer();
    if (typeof syncMapClusteringButton === 'function') syncMapClusteringButton();
  }, 0);

  return `
    <!-- ── Mobile Top Bar (visible on mobile only) ── -->
    <div class="admin-mobile-topbar">
      <div style="display:flex;align-items:center;gap:8px">
        <a href="/" data-link class="admin-mobile-brand">
          <img src="/icons/cyclopon-mark.svg" alt="" width="22" height="22" class="brand-logo-mark">
          <span>CYCLOPON</span>
        </a>
        <span style="font-family:var(--font-mono);font-size:10px;font-weight:800;background:#0D1117;color:#FFFFFF;padding:2px 6px;border-radius:4px;letter-spacing:0.04em">RC-OPS</span>
      </div>
      <button type="button" class="admin-hamburger" id="adminHamburger" aria-label="Buka menu navigasi" aria-expanded="false" aria-controls="adminDrawer" title="Menu Navigasi">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
          <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
        </svg>
      </button>
    </div>

    <!-- ── Mobile Drawer Overlay ── -->
    <div class="admin-drawer-overlay" id="adminDrawerOverlay"></div>

    <!-- ── Mobile Slide-Out Drawer ── -->
    <div class="admin-drawer" id="adminDrawer" role="dialog" aria-modal="true" aria-label="Menu Admin" aria-hidden="true">
      <div class="admin-drawer-header">
        <div>
          <span style="font-family:var(--font-mono);font-size:9.5px;font-weight:700;color:#6B7280;display:block;letter-spacing:0.08em">// RACE CONTROL</span>
          <span class="admin-drawer-brand">
            <img src="/icons/cyclopon-mark.svg" alt="" width="22" height="22" class="brand-logo-mark">
            <span>CYCLOPON</span>
          </span>
        </div>
        <button type="button" class="admin-drawer-close" id="adminDrawerClose" aria-label="Tutup menu">✕</button>
      </div>
      <div class="admin-drawer-user">
        <div class="sidebar-user-avatar">${navIcons.shield}</div>
        <div style="flex:1;min-width:0">
          <div style="font-family:var(--font-mono);font-size:9.5px;color:#6B7280;font-weight:700;letter-spacing:0.04em">ACCREDITATION</div>
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#0D1117;font-weight:800;font-size:12.5px">${safeAdminName}</div>
        </div>
      </div>
      <nav class="admin-drawer-nav">
        ${navItemsHtml}
      </nav>
      <div class="admin-drawer-footer">
        <button type="button" onclick="toggleMapClustering(this)" class="admin-drawer-share-register btn-cluster-toggle" data-enabled="1" aria-pressed="true" title="Aktifkan/nonaktifkan pengelompokan pin rider (peloton) di Live Map">
          ${navIcons.groups}
          <span class="cluster-toggle-label">Grup Rider: ON</span>
        </button>
        <button type="button" onclick="openRegisterShareQrModal(this)" class="admin-drawer-share-register">
          ${navIcons.qrCode}
          <span>Share QR Pendaftaran</span>
        </button>
        <button type="button" onclick="AdminSosMonitor.requestNotificationPermission()" class="admin-drawer-notif btn-sos-notif">
          ${navIcons.bell}
          <span>Aktifkan Notifikasi SOS</span>
        </button>
        <button type="button" onclick="logoutAllRiders(this)" class="admin-drawer-rider-logout" title="Keluarkan semua sesi rider dari semua event">
          ${navIcons.logoutRiders}
          <span>Logout Semua Rider</span>
        </button>
        <button type="button" onclick="logoutAdmin()" class="admin-drawer-logout">
          ${navIcons.logout}
          <span>Keluar (Logout)</span>
        </button>
      </div>
    </div>

    <!-- ── Desktop Sidebar ── -->
    <aside class="sidebar">
      <div class="sidebar-logo">
        <div style="margin-bottom:8px">
          <span class="sidebar-logo-tag" style="margin-bottom:2px">// RACE CONTROL</span>
          <h2 style="margin:0;font-size:19px">
            <img src="/icons/cyclopon-mark.svg" alt="" width="22" height="22" class="brand-logo-mark">
            <span>CYCLOPON</span>
          </h2>
        </div>
        <small>COMMISSAIRE PANEL</small>
      </div>
      <div class="sidebar-user">
        <div class="sidebar-user-avatar">${navIcons.shield}</div>
        <div style="flex:1;min-width:0">
          <div style="font-family:var(--font-mono);font-size:9.5px;color:#6B7280;font-weight:700;letter-spacing:0.04em">ACCREDITATION</div>
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#0D1117;font-weight:800;font-size:12.5px">${safeAdminName}</div>
        </div>
      </div>
      <nav class="sidebar-nav">
        ${navItemsHtml}
      </nav>
      <div class="sidebar-footer">
        <button type="button" onclick="toggleMapClustering(this)" class="btn-share-register btn-cluster-toggle" data-enabled="1" style="margin-bottom:8px" aria-pressed="true" aria-label="Toggle grup rider di Live Map" title="Aktifkan/nonaktifkan pengelompokan pin rider (peloton) di Live Map">
          ${navIcons.groups}
          <span class="cluster-toggle-label">Grup Rider: ON</span>
        </button>
        <button type="button" onclick="openRegisterShareQrModal(this)" class="btn-share-register" style="margin-bottom:8px" aria-label="Bagikan QR Code pendaftaran rider">
          ${navIcons.qrCode}
          <span>Share QR Pendaftaran</span>
        </button>
        <button type="button" onclick="AdminSosMonitor.requestNotificationPermission()" class="btn-sos-notif" style="margin-bottom:8px" aria-label="Aktifkan notifikasi SOS">
          ${navIcons.bell}
          <span>Aktifkan Notifikasi SOS</span>
        </button>
        <button type="button" onclick="logoutAllRiders(this)" class="btn-rider-logout-all" style="margin-bottom:8px" aria-label="Logout semua sesi rider dari semua event" title="Keluarkan semua sesi rider dari semua event agar tidak nyangkut saat daftar event baru">
          ${navIcons.logoutRiders}
          <span>Logout Semua Rider</span>
        </button>
        <button type="button" onclick="logoutAdmin()" class="btn-logout" aria-label="Keluar dari akun admin">
          ${navIcons.logout}
          <span>Keluar (Logout)</span>
        </button>
      </div>
    </aside>
  `;
}

let _mapClusteringEnabledCache = null;

function applyMapClusteringButtonState(enabled) {
  _mapClusteringEnabledCache = !!enabled;
  document.querySelectorAll('.btn-cluster-toggle').forEach(btn => {
    btn.dataset.enabled = enabled ? '1' : '0';
    btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    const lbl = btn.querySelector('.cluster-toggle-label');
    if (lbl) lbl.textContent = enabled ? 'Grup Rider: ON' : 'Grup Rider: OFF';
    btn.style.background = enabled ? '#ECFDF5' : '#F3F4F6';
    btn.style.color = enabled ? '#047857' : '#4B5563';
    btn.style.borderColor = enabled ? '#A7F3D0' : '#D1D5DB';
  });
}

async function syncMapClusteringButton() {
  if (_mapClusteringEnabledCache !== null) {
    applyMapClusteringButtonState(_mapClusteringEnabledCache);
  }
  try {
    const res = await fetch('/api/events/settings/map', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    applyMapClusteringButtonState(data.clustering_enabled !== false);
  } catch {}
}

async function toggleMapClustering(btn) {
  const curEnabled = btn ? btn.dataset.enabled !== '0' : (_mapClusteringEnabledCache !== false);
  const nextEnabled = !curEnabled;
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/events/admin/settings/map', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ clustering_enabled: nextEnabled })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    applyMapClusteringButtonState(data.clustering_enabled !== false);
    if (typeof showToast === 'function') {
      showToast(
        data.clustering_enabled
          ? 'Grup rider (peloton) di Live Map diaktifkan.'
          : 'Grup rider (peloton) di Live Map dinonaktifkan.',
        'success'
      );
    }
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast('Gagal mengubah pengaturan grup rider: ' + err.message, 'error');
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

/**
 * Open a shareable QR Code modal for the public rider registration page (/register).
 * Dynamically loads qrcode.min.js so it works from any admin route.
 */
async function openRegisterShareQrModal(triggerBtn) {
  const drawer = document.getElementById('adminDrawer');
  const backdrop = document.getElementById('adminDrawerBackdrop');
  if (drawer) drawer.classList.remove('open');
  if (backdrop) backdrop.classList.remove('open');
  document.body.classList.remove('admin-drawer-open');

  const prevModal = document.getElementById('registerShareQrModal');
  if (prevModal) prevModal.remove();

  const origin = (window.location && window.location.origin && window.location.origin.startsWith('http'))
    ? window.location.origin
    : 'https://cyclopon.my.id';
  const registerUrl = `${origin}/register`;

  const modal = document.createElement('div');
  modal.id = 'registerShareQrModal';
  modal.className = 'qr-modal-overlay';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'registerQrModalTitle');
  modal.innerHTML = `
    <div class="qr-modal-card">
      <div class="qr-modal-header">
        <h3 class="qr-modal-title" id="registerQrModalTitle">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="5" height="5" x="3" y="3" rx="1"></rect><rect width="5" height="5" x="16" y="3" rx="1"></rect><rect width="5" height="5" x="3" y="16" rx="1"></rect><path d="M21 16h-3a2 2 0 0 0-2 2v3"></path><path d="M21 21v.01"></path><path d="M12 7v3a2 2 0 0 1-2 2H7"></path><path d="M3 12h.01"></path><path d="M12 3h.01"></path><path d="M12 16v.01"></path><path d="M16 12h1"></path><path d="M21 12v.01"></path><path d="M12 21v-1"></path></svg>
          <span>QR PENDAFTARAN RIDER</span>
        </h3>
        <button type="button" class="qr-modal-close" id="btnCloseRegisterQrModal" aria-label="Tutup dialog QR pendaftaran">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>
        </button>
      </div>

      <div class="qr-pass-container">
        <div class="qr-bib-card">
          <div class="qr-bib-top">
            <div style="display:flex;align-items:center;gap:8px">
              <img src="/icons/cyclopon-mark.svg" alt="" width="24" height="24" style="display:block;flex-shrink:0">
              <span class="qr-bib-event-title" style="color:#0D1117;font-size:13px;letter-spacing:0.06em">CYCLOPON</span>
            </div>
            <span style="font-family:var(--font-mono);font-weight:900;background:#1C3E24;color:#FFFFFF;padding:4px 10px;border-radius:6px;font-size:11px">REGISTER</span>
          </div>

          <div class="qr-bib-rider-name" style="font-size:18px;margin-bottom:4px">Pendaftaran Peserta Event</div>
          <p style="font-size:12px;color:#374151;margin:0 0 14px 0;line-height:1.45">
            Scan QR Code ini dengan kamera HP untuk langsung membuka halaman registrasi rider.
          </p>

          <div class="qr-image-wrapper" id="registerQrCanvasContainer">
            <div style="width:170px;height:170px;display:flex;align-items:center;justify-content:center;font-size:12px;color:#4B5563;font-family:var(--font-mono)">Memuat QR...</div>
          </div>

          <div class="qr-credentials-strip">
            <div class="qr-cred-item" style="width:100%">
              <span class="qr-cred-label">TAUTAN HALAMAN PENDAFTARAN</span>
              <span class="qr-cred-value" style="font-size:12.5px;word-break:break-all">${escapeHtml(registerUrl)}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="qr-modal-actions" style="flex-wrap:wrap">
        <button type="button" class="btn btn-primary" id="btnDownloadRegisterQrPng" style="flex:1;min-width:140px;font-size:12px;padding:9px 12px;min-height:44px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
          <span>Unduh Poster PNG</span>
        </button>
        <button type="button" class="btn btn-outline" id="btnCopyRegisterQrUrl" style="font-size:12px;padding:9px 12px;min-height:44px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>
          <span>Salin Link</span>
        </button>
        <button type="button" class="btn btn-outline" id="btnNativeShareRegisterQr" style="font-size:12px;padding:9px 12px;min-height:44px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
          <span>Bagikan</span>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const closeBtn = modal.querySelector('#btnCloseRegisterQrModal');
  const closeModal = () => {
    document.removeEventListener('keydown', onEsc);
    modal.remove();
    if (triggerBtn && typeof triggerBtn.focus === 'function' && triggerBtn.isConnected) {
      triggerBtn.focus();
    }
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', onEsc);
  closeBtn.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  closeBtn.focus();

  const copyRegisterUrl = () => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(registerUrl).then(() => {
        showToast('Link pendaftaran disalin.', 'success');
      }).catch(() => prompt('Salin link pendaftaran:', registerUrl));
    } else {
      prompt('Salin link pendaftaran:', registerUrl);
    }
  };

  modal.querySelector('#btnCopyRegisterQrUrl').addEventListener('click', copyRegisterUrl);
  modal.querySelector('#btnNativeShareRegisterQr').addEventListener('click', async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Pendaftaran Rider CycloPon',
          text: 'Daftar event CycloPon melalui tautan berikut:',
          url: registerUrl
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    copyRegisterUrl();
  });

  let qrCanvas = null;
  try {
    if (typeof window.qrcode !== 'function') {
      await loadScript('/js/libs/qrcode.min.js');
    }
    if (!modal.isConnected) return;

    const container = modal.querySelector('#registerQrCanvasContainer');
    container.innerHTML = '';
    const canvas = document.createElement('canvas');
    const qr = qrcode(0, 'M');
    qr.addData(registerUrl);
    qr.make();
    qr.renderToCanvas(canvas, 6, 8);
    canvas.style.maxWidth = '170px';
    canvas.style.maxHeight = '170px';
    canvas.style.width = '100%';
    canvas.style.height = 'auto';
    container.appendChild(canvas);
    qrCanvas = canvas;
  } catch (err) {
    const container = modal.querySelector('#registerQrCanvasContainer');
    if (container) {
      container.innerHTML = '<div style="width:170px;height:170px;display:flex;align-items:center;justify-content:center;font-size:12px;color:#B91C1C;padding:8px">Gagal membuat QR Code.</div>';
    }
    showToast('Gagal memuat generator QR Code.', 'error');
  }

  modal.querySelector('#btnDownloadRegisterQrPng').addEventListener('click', () => {
    try {
      let sourceCanvas = qrCanvas;
      if (!sourceCanvas && typeof window.qrcode === 'function') {
        const offscreen = document.createElement('canvas');
        const qr = qrcode(0, 'M');
        qr.addData(registerUrl);
        qr.make();
        qr.renderToCanvas(offscreen, 6, 8);
        sourceCanvas = offscreen;
      }
      if (!sourceCanvas) {
        showToast('QR Code belum siap diunduh.', 'warning');
        return;
      }

      const poster = document.createElement('canvas');
      poster.width = 720;
      poster.height = 900;
      const ctx = poster.getContext('2d');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, poster.width, poster.height);

      ctx.strokeStyle = '#0D1117';
      ctx.lineWidth = 6;
      ctx.strokeRect(24, 24, poster.width - 48, poster.height - 48);

      ctx.fillStyle = '#1C3E24';
      ctx.fillRect(24, 24, poster.width - 48, 96);

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText('CYCLOPON', poster.width / 2, 82);

      ctx.fillStyle = '#0D1117';
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('Pendaftaran Peserta Event', poster.width / 2, 186);

      ctx.drawImage(sourceCanvas, (poster.width - 440) / 2, 224, 440, 440);

      ctx.font = 'bold 22px monospace';
      ctx.fillStyle = '#1C3E24';
      ctx.fillText(registerUrl, poster.width / 2, 725);

      ctx.font = '600 18px sans-serif';
      ctx.fillStyle = '#374151';
      ctx.fillText('Scan QR Code dengan kamera HP untuk langsung mendaftar', poster.width / 2, 780);

      const link = document.createElement('a');
      link.download = 'QR_Pendaftaran_CycloPon.png';
      link.href = poster.toDataURL('image/png');
      link.click();
      showToast('Poster QR pendaftaran diunduh.', 'success');
    } catch {
      showToast('Gagal mengunduh poster QR pendaftaran.', 'error');
    }
  });
}
window.openRegisterShareQrModal = openRegisterShareQrModal;

/* ── Race Control Global SOS Monitor & Siren System ── */
const AdminSosMonitor = {
  intervalId: null,
  activeAlerts: [],
  isMuted: false,
  audioCtx: null,
  sirenOsc: null,
  sirenGain: null,
  sirenTimer: null,
  isSirenPlaying: false,
  knownAlertIds: new Set(),
  subscribers: new Set(),

  subscribe(callback) {
    if (typeof callback !== 'function') return () => {};
    this.subscribers.add(callback);
    try {
      callback(this.activeAlerts, this.isMuted);
    } catch {}
    return () => this.subscribers.delete(callback);
  },

  notifySubscribers() {
    this.subscribers.forEach(cb => {
      try {
        cb(this.activeAlerts, this.isMuted);
      } catch (e) {
        console.warn('[AdminSosMonitor] subscriber error:', e);
      }
    });
  },

  init() {
    if (!sessionStorage.getItem('adminUser')) {
      this.stop();
      return;
    }

    // Refresh immediately in case we changed routes
    this.updateBadges(this.activeAlerts.length);
    this.updateNotificationButtons();
    if (this.activeAlerts.length > 0) {
      this.renderBanner(this.activeAlerts);
      this.renderDashboardCard(this.activeAlerts);
    }

    if (this.intervalId) return;

    this.poll();
    this.intervalId = setInterval(() => this.poll(), 3500);

    if (!window._adminSosVisibilityAttached) {
      window._adminSosVisibilityAttached = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && AdminSosMonitor.intervalId) AdminSosMonitor.poll();
      });
    }

    // Audio gesture unlock
    if (!window._adminSosUserGestureAttached) {
      window._adminSosUserGestureAttached = true;
      const unlockAudio = () => {
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
          this.audioCtx.resume();
        }
      };
      window.addEventListener('click', unlockAudio);
      window.addEventListener('keydown', unlockAudio);
    }
  },

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.stopSiren();
    this.hideBanner();
    this.updateBadges(0);
    this.activeAlerts = [];
    this.knownAlertIds.clear();
  },

  async poll() {
    if (document.hidden) return;
    if (window._isLoggingOut) {
      this.stop();
      return;
    }
    if (!window.location.pathname.startsWith('/winata') || window.location.pathname === '/winata' || !sessionStorage.getItem('adminUser')) {
      this.stop();
      return;
    }
    try {
      const res = await fetch('/api/admin/alerts/active', { credentials: 'include' });
      if (window._isLoggingOut) {
        this.stop();
        return;
      }
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) this.stop();
        return;
      }
      const data = await res.json();
      const alerts = Array.isArray(data) ? data : (data.alerts || []);
      this.handleAlertsUpdate(alerts);
    } catch (e) {
      // transient network error, retry next tick
    }
  },

  handleAlertsUpdate(alerts) {
    const freshAlerts = alerts.filter(a => !this.knownAlertIds.has(a.id));
    this.activeAlerts = alerts;

    alerts.forEach(a => this.knownAlertIds.add(a.id));

    this.updateBadges(alerts.length);

    if (alerts.length > 0) {
      this.renderBanner(alerts);
      this.renderDashboardCard(alerts);

      if (freshAlerts.length > 0) {
        const first = freshAlerts[0];
        const firstLabel = first.rider_name
          ? `#${first.rider_bib || '?'} ${first.rider_name}`
          : `#${first.rider_bib || '?'}`;
        const extra = freshAlerts.length > 1 ? ` (+${freshAlerts.length - 1} SOS lain)` : '';
        const summary = `${firstLabel} — ${first.event_name || 'Event'}: ${sosTypeLabel(first.type)} — ${sosDisplayMessage(first)}${extra}`;

        this.notifyDesktop(
          freshAlerts.length > 1 ? `${freshAlerts.length} SOS RACE CONTROL` : `SOS RACE CONTROL: ${firstLabel}`,
          summary
        );

        // Always surface an in-app toast, even when browser notifications are blocked.
        showToast(`SOS BARU: ${summary}`, 'error');

        if (!this.isMuted) {
          this.startSiren();
        }
      } else if (!this.isMuted && !this.isSirenPlaying) {
        this.startSiren();
      }
    } else {
      this.stopSiren();
      this.hideBanner();
      this.renderDashboardCard([]);
      this.knownAlertIds.clear();
    }

    this.notifySubscribers();
  },

  updateBadges(count) {
    const badges = document.querySelectorAll('.sidebar-sos-badge');
    badges.forEach(b => {
      if (count > 0) {
        b.textContent = `${count} SOS`;
        b.style.display = 'inline-block';
      } else {
        b.style.display = 'none';
      }
    });
  },

  updateNotificationButtons() {
    const supported = typeof window !== 'undefined' && 'Notification' in window;
    const granted = supported && Notification.permission === 'granted';

    document.querySelectorAll('.btn-sos-notif').forEach(btn => {
      if (!supported) {
        btn.textContent = 'Notifikasi tidak didukung';
        btn.disabled = true;
        btn.style.opacity = '0.6';
      } else if (granted) {
        btn.textContent = 'Notifikasi SOS Aktif';
        btn.disabled = true;
        btn.style.opacity = '0.7';
      } else {
        btn.textContent = 'Aktifkan Notifikasi SOS';
        btn.disabled = false;
        btn.style.opacity = '1';
      }
    });
  },

  async requestNotificationPermission() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser ini tidak mendukung notifikasi.', 'error');
      return;
    }

    if (Notification.permission === 'granted') {
      this.updateNotificationButtons();
      showToast('Notifikasi SOS sudah aktif di perangkat ini.', 'success');
      return;
    }

    if (Notification.permission === 'denied') {
      showToast('Notifikasi diblokir browser. Aktifkan lewat ikon gembok/pengaturan situs.', 'error');
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      this.updateNotificationButtons();
      if (permission === 'granted') {
        showToast('Notifikasi SOS berhasil diaktifkan!', 'success');
        this.notifyDesktop(
          'Notifikasi SOS Aktif',
          'Admin akan menerima pemberitahuan saat rider menekan tombol SOS.'
        );
      } else {
        showToast('Izin notifikasi tidak diberikan.', 'error');
      }
    } catch (e) {
      showToast('Gagal meminta izin notifikasi: ' + e.message, 'error');
    }
  },

  renderBanner(alerts) {
    // The dedicated SOS console already lists every incident, so skip the global bar there.
    if (typeof window !== 'undefined' && window.location.pathname === '/winata/sos') {
      this.hideBanner();
      return;
    }
    const mainContent = document.querySelector('.admin-content');
    if (!mainContent) return;

    let bar = document.getElementById('adminGlobalSosBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'adminGlobalSosBar';
      bar.className = 'admin-global-sos-bar';
      mainContent.insertBefore(bar, mainContent.firstChild);
    } else {
      bar.style.display = 'flex';
    }

    const latest = alerts[0];
    const riderDisplay = latest.rider_name
      ? `BIB #${escapeHtml(latest.rider_bib || '-')} &bull; ${escapeHtml(latest.rider_name)}`
      : `BIB #${escapeHtml(latest.rider_bib || 'Rider')}`;
    const typeLabel = escapeHtml(sosTypeLabel(latest.type));
    const alertMsg = escapeHtml(sosDisplayMessage(latest));
    const extraCount = alerts.length > 1 ? ` (+${alerts.length - 1} SOS lainnya)` : '';

    let waBtn = '';
    if (latest.rider_phone) {
      const cleanPhone = latest.rider_phone.replace(/[^0-9]/g, '').replace(/^0/, '62');
      const waText = encodeURIComponent(`Halo ${latest.rider_name || 'Rider'}, kami Panitia Race Control ${latest.event_name} menerima sinyal SOS Anda (${sosTypeLabel(latest.type)}: ${sosDisplayMessage(latest)}). Apakah Anda membutuhkan bantuan evakuasi/medis?`);
      waBtn = `
        <a href="https://wa.me/${cleanPhone}?text=${waText}" target="_blank" rel="noopener" class="btn-sos-action" style="background:#25D366;color:#FFFFFF">
          WA Rider
        </a>
      `;
    }

    const mapUrl = latest.rider_bib
      ? `/watch/${latest.event_id}?bib=${encodeURIComponent(latest.rider_bib)}`
      : `/watch/${latest.event_id}`;

    bar.innerHTML = `
      <div class="sos-bar-content">
        <span class="sos-bar-badge">SOS RACE CONTROL</span>
        <div class="sos-bar-text">
          <strong>${riderDisplay} (${escapeHtml(latest.event_name)})</strong>:
          <span>${typeLabel} · ${alertMsg}${extraCount}</span>
        </div>
      </div>
      <div class="sos-bar-actions">
        ${waBtn}
        <a href="${mapUrl}" target="_blank" rel="noopener" class="btn-sos-action map">
          Buka Peta
        </a>
        <button onclick="AdminSosMonitor.resolveAlert(${latest.id})" class="btn-sos-action resolve">
          ✓ Selesaikan
        </button>
        <button onclick="AdminSosMonitor.toggleMute()" class="btn-sos-action mute">
          ${this.isMuted ? 'Bunyikan' : 'Heningkan'}
        </button>
      </div>
    `;
  },

  hideBanner() {
    const bar = document.getElementById('adminGlobalSosBar');
    if (bar) bar.style.display = 'none';
  },

  renderDashboardCard(alerts) {
    const container = document.getElementById('dashboardActiveAlertsContainer');
    if (!container) return;

    if (!alerts || alerts.length === 0) {
      container.innerHTML = '';
      container.style.display = 'none';
      return;
    }

    container.style.display = 'block';
    container.innerHTML = `
      <div class="dashboard-sos-card">
        <div class="dashboard-sos-header">
          <div style="display:flex;align-items:center;gap:10px">
            <div>
              <h2 style="font-size:16px;font-weight:800;color:var(--color-red);margin:0">
                PERINGATAN SOS AKTIF (${alerts.length} Insiden Menunggu Penanganan)
              </h2>
              <small style="color:var(--text-secondary);font-size:12px">
                Rider membutuhkan pertolongan evakuasi, medis, atau mekanik dari panitia/marshal.
              </small>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <button onclick="AdminSosMonitor.toggleMute()" class="btn btn-outline" style="font-size:12px;padding:6px 12px;color:var(--color-red);border-color:rgba(239,68,68,0.4)">
              ${this.isMuted ? 'Bunyikan Sirene' : 'Heningkan Sirene'}
            </button>
          </div>
        </div>
        <div class="dashboard-sos-list">
          ${alerts.map(a => {
            const rName = a.rider_name ? `${escapeHtml(a.rider_name)}` : 'Rider Tanpa Nama';
            const rBib = a.rider_bib ? `#${escapeHtml(a.rider_bib)}` : '-';
            const phone = a.rider_phone ? escapeHtml(a.rider_phone) : '-';
            const mapUrl = a.rider_bib ? `/watch/${a.event_id}?bib=${encodeURIComponent(a.rider_bib)}` : `/watch/${a.event_id}`;
            let waBtn = '';
            if (a.rider_phone) {
              const cleanPhone = a.rider_phone.replace(/[^0-9]/g, '').replace(/^0/, '62');
              const waText = encodeURIComponent(`Halo ${a.rider_name || 'Rider'}, kami Panitia Race Control ${a.event_name} menerima sinyal SOS Anda (${sosTypeLabel(a.type)}: ${sosDisplayMessage(a)}).`);
              waBtn = `<a href="https://wa.me/${cleanPhone}?text=${waText}" target="_blank" rel="noopener" class="btn btn-outline" style="padding:6px 12px;font-size:12px;color:#25D366;border-color:rgba(37,211,102,0.4)">WA Rider</a>`;
            }
            return `
              <div class="dashboard-sos-item">
                <div style="flex:1;min-width:0;width:100%">
                  <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap">
                    <span style="font-weight:900;color:var(--color-red);font-size:14px">${rBib}</span>
                    <strong style="color:var(--text-primary);font-size:14px">${rName}</strong>
                    <span style="background:rgba(239,68,68,0.12);color:var(--color-red);font-weight:800;font-size:11px;padding:2px 8px;border-radius:4px;border:1px solid rgba(239,68,68,0.25)">
                      ${escapeHtml(sosTypeLabel(a.type))}
                    </span>
                    <span style="font-size:12px;color:var(--text-secondary)">· Event: <b>${escapeHtml(a.event_name)}</b></span>
                  </div>
                  <div style="font-size:13px;color:var(--text-primary);margin-bottom:6px">
                    <strong>Kondisi:</strong> ${escapeHtml(sosDisplayMessage(a))}
                  </div>
                  <div style="font-size:11px;color:var(--text-secondary);display:flex;gap:12px;flex-wrap:wrap">
                    <span>Telp: ${phone}</span>
                    <span>GPS: ${a.latitude ? a.latitude.toFixed(5) : '-'}, ${a.longitude ? a.longitude.toFixed(5) : '-'}</span>
                    <span>Waktu: ${formatSosTime(a.created_at)} WIB</span>
                  </div>
                </div>
                <div class="dashboard-sos-actions">
                  ${waBtn}
                  <a href="${mapUrl}" target="_blank" rel="noopener" class="btn btn-outline" style="padding:6px 12px;font-size:12px">Live Map</a>
                  <button onclick="AdminSosMonitor.resolveAlert(${a.id})" class="btn btn-primary" style="padding:6px 14px;font-size:12px;background:#10B981;border-color:#10B981">✓ Tandai Selesai</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  },

  async resolveAlert(alertId) {
    if (!confirm('Tandai peringatan darurat SOS ini sebagai SELESAI / TERTANGANI?')) return;
    try {
      const res = await fetch(`/api/alerts/${alertId}/resolve`, {
        method: 'PUT',
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('Peringatan SOS berhasil diselesaikan.', 'success');
        await this.poll();
        this.notifySubscribers();
      } else {
        showToast(data.error || 'Gagal menyelesaikan SOS', 'error');
      }
    } catch (e) {
      showToast('Koneksi terputus saat menyelesaikan SOS', 'error');
    }
  },

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.isMuted) {
      this.stopSiren();
      showToast('Sirene darurat diheningkan.', 'info');
    } else {
      showToast('Sirene darurat diaktifkan kembali.', 'info');
      if (this.activeAlerts.length > 0) {
        this.startSiren();
      }
    }
    if (this.activeAlerts.length > 0) {
      this.renderBanner(this.activeAlerts);
      this.renderDashboardCard(this.activeAlerts);
    }
    this.notifySubscribers();
  },

  startSiren() {
    if (this.isMuted || this.isSirenPlaying) return;
    try {
      const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtxClass) return;
      if (!this.audioCtx) this.audioCtx = new AudioCtxClass();
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      this.sirenOsc = this.audioCtx.createOscillator();
      this.sirenGain = this.audioCtx.createGain();

      this.sirenOsc.type = 'sawtooth';
      this.sirenGain.gain.setValueAtTime(0.12, this.audioCtx.currentTime);

      this.sirenOsc.frequency.setValueAtTime(960, this.audioCtx.currentTime);
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.audioCtx.destination);
      this.sirenOsc.start();
      this.isSirenPlaying = true;

      let isHi = true;
      this.sirenTimer = setInterval(() => {
        if (!this.isSirenPlaying || !this.audioCtx) return;
        const t = this.audioCtx.currentTime;
        if (isHi) {
          this.sirenOsc.frequency.setValueAtTime(770, t);
          isHi = false;
        } else {
          this.sirenOsc.frequency.setValueAtTime(960, t);
          isHi = true;
        }
      }, 400);
    } catch (e) {
      console.warn('[AdminSosMonitor] Web Audio siren error:', e);
    }
  },

  stopSiren() {
    if (this.sirenTimer) {
      clearInterval(this.sirenTimer);
      this.sirenTimer = null;
    }
    if (this.sirenOsc) {
      try {
        this.sirenOsc.stop();
        this.sirenOsc.disconnect();
      } catch {}
      this.sirenOsc = null;
    }
    if (this.sirenGain) {
      try {
        this.sirenGain.disconnect();
      } catch {}
      this.sirenGain = null;
    }
    this.isSirenPlaying = false;
  },

  playTestAlarm() {
    this.isMuted = false;
    this.startSiren();
    showToast('Sirene darurat panitia aktif selama 3 detik...', 'info');

    if ('Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission().then(perm => {
          if (perm === 'granted') {
            this.notifyDesktop('UJI COBA NOTIFIKASI PANITIA', 'Sistem Peringatan Darurat CycloPon berfungsi sempurna!');
          }
        });
      } else if (Notification.permission === 'granted') {
        this.notifyDesktop('UJI COBA NOTIFIKASI PANITIA', 'Sistem Peringatan Darurat CycloPon berfungsi sempurna!');
      }
    }

    setTimeout(() => {
      if (this.activeAlerts.length === 0) {
        this.stopSiren();
      }
    }, 3000);
  },

  async notifyDesktop(title, body, url = '/winata/sos') {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;

    const options = {
      body,
      tag: 'cyclopon-sos-alert',
      renotify: true,
      requireInteraction: true,
      data: { url }
    };

    // Prefer the service worker so clicking the notification can focus/open the admin panel.
    try {
      if (navigator.serviceWorker) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration && typeof registration.showNotification === 'function') {
          await registration.showNotification(title, options);
          return;
        }
      }
    } catch {}

    try {
      const notification = new Notification(title, options);
      notification.onclick = () => {
        window.focus();
        window.location.href = url;
        notification.close();
      };
    } catch {}
  }
};
window.AdminSosMonitor = AdminSosMonitor;

let trafficInterval = null;
let ga4Interval = null;

function stopAdminBackgroundTasks() {
  if (trafficInterval) {
    clearInterval(trafficInterval);
    trafficInterval = null;
  }
  if (window._adminTrafficInterval) {
    clearInterval(window._adminTrafficInterval);
    window._adminTrafficInterval = null;
  }
  if (ga4Interval) {
    clearInterval(ga4Interval);
    ga4Interval = null;
  }
  if (window._adminGa4Interval) {
    clearInterval(window._adminGa4Interval);
    window._adminGa4Interval = null;
  }
  if (window._adminEventMetricInterval) {
    clearInterval(window._adminEventMetricInterval);
    window._adminEventMetricInterval = null;
  }
  if (window.AdminSosMonitor) {
    window.AdminSosMonitor.stop();
  }
}
window.stopAdminBackgroundTasks = stopAdminBackgroundTasks;

async function logoutAllRiders(btnEl) {
  if (!confirm('Logout semua sesi rider di semua event?\nSemua perangkat peserta akan keluar dari sesi lama sehingga tidak nyangkut saat mendaftar di event baru (Magic Link QR dan login ulang tetap berfungsi).')) {
    return;
  }
  const allBtns = document.querySelectorAll('.btn-rider-logout-all, .admin-drawer-rider-logout');
  allBtns.forEach(b => {
    b.disabled = true;
    const span = b.querySelector('span');
    if (span) span.textContent = 'Memproses...';
  });
  try {
    const res = await fetch('/api/admin/riders/logout-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'all' }),
      credentials: 'include'
    });
    const data = await res.json();
    if (res.ok && data.success) {
      if (typeof showToast === 'function') {
        showToast(`Semua sesi rider di ${data.updated_events} event berhasil di-logout.`, 'success');
      }
    } else if (typeof showToast === 'function') {
      showToast(data.error || 'Gagal melogoutkan semua rider.', 'error');
    }
  } catch {
    if (typeof showToast === 'function') {
      showToast('Koneksi terputus saat melogoutkan rider.', 'error');
    }
  } finally {
    allBtns.forEach(b => {
      b.disabled = false;
      const span = b.querySelector('span');
      if (span) span.textContent = 'Logout Semua Rider';
    });
  }
}
window.logoutAllRiders = logoutAllRiders;

async function logoutAdmin() {
  if (!confirm('Keluar dari Admin Panel?')) return;

  // 1. Immediately flag logging-out state to suppress 401 interceptors, warnings & redirect loops
  window._isLoggingOut = true;

  // 2. Stop all polling and sound monitors immediately
  stopAdminBackgroundTasks();

  // 3. Clear local storage & session storage immediately
  sessionStorage.removeItem('adminUser');
  localStorage.removeItem('adminUser');
  sessionStorage.removeItem('adminToken');
  localStorage.removeItem('adminToken');

  // 4. Request backend session teardown in background (non-blocking)
  try {
    fetch('/api/auth/admin/logout', {
      method: 'POST',
      credentials: 'include',
      keepalive: true
    }).catch(() => {});
  } catch {}

  // 5. User feedback
  if (typeof showToast === 'function') {
    showToast('Berhasil logout dari Admin.', 'info');
  }

  // 6. Navigate to login if not already there
  if (window.location.pathname !== '/winata') {
    Router.navigate('/winata');
  }

  // Release the guard flag after UI has settled
  setTimeout(() => {
    window._isLoggingOut = false;
  }, 600);
}
window.logoutAdmin = logoutAdmin;

/* ── Admin Login ── */
function renderAdminLogin() {
  loadCss('/css/admin.css?v=101');

  // Stop any lingering background intervals from dashboard
  stopAdminBackgroundTasks();

  // If already logged in and not currently logging out, verify cookie session with server first before redirecting to dashboard
  const user = sessionStorage.getItem('adminUser') || localStorage.getItem('adminUser');

  if (user && !window._isLoggingOut) {
    fetch('/api/auth/admin/session', { credentials: 'include' })
      .then(r => r.json())
      .then(data => {
        if (data && data.ok) {
          if (!sessionStorage.getItem('adminUser')) sessionStorage.setItem('adminUser', user);
          Router.navigate('/winata/dashboard');
        } else {
          sessionStorage.removeItem('adminUser');
          localStorage.removeItem('adminUser');
          sessionStorage.removeItem('adminToken');
          localStorage.removeItem('adminToken');
        }
      })
      .catch(() => {
        sessionStorage.removeItem('adminUser');
        localStorage.removeItem('adminUser');
        sessionStorage.removeItem('adminToken');
        localStorage.removeItem('adminToken');
      });
  }

  document.getElementById('app').innerHTML = `
    <div class="admin-login-wrapper">
      <div class="admin-login-card fade-in">
        <!-- Top Nav -->
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px">
          <a href="/" data-link style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:6px;background:#FFFFFF;border:1.5px solid #0D1117;font-size:11.5px;font-weight:800;color:#0D1117;text-decoration:none;transition:all 0.15s ease">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>BERANDA</span>
          </a>
          <span class="login-pass-badge">
            RACE CONTROL HQ
          </span>
        </div>

        <!-- Header Center -->
        <div style="margin-bottom:22px">
          <div style="display:inline-flex;align-items:center;gap:8px;margin-bottom:8px">
            <img src="/icons/cyclopon-mark.svg" alt="" width="24" height="24" style="display:block;flex-shrink:0">
            <span style="font-family:var(--font-display);font-size:20px;font-weight:900;color:#0D1117;letter-spacing:-0.03em">CYCLOPON</span>
          </div>
          <span class="login-pass-tag">// COMMISSAIRE ACCREDITATION PASS</span>
          <h1 style="font-size:22px;font-weight:900;color:#0D1117;letter-spacing:-0.03em;line-height:1.2;text-transform:uppercase;margin:4px 0">Akses Administrator</h1>
          <p style="font-size:13px;color:#4B5563;margin:0">Masuk ke panel Race Control &amp; Manajemen Event</p>
        </div>

        <form id="adminLoginForm">
          <div style="margin-bottom:14px">
            <label for="adminEmail" style="display:block;font-family:var(--font-mono);font-size:11px;font-weight:800;color:#6B7280;letter-spacing:0.05em;text-transform:uppercase;margin-bottom:6px">USERNAME / EMAIL</label>
            <div class="admin-input-group">
              <input class="admin-input-field" type="text" id="adminEmail" placeholder="Username atau email admin" required autocomplete="username">
            </div>
          </div>
          <div style="margin-bottom:16px">
            <label for="adminPassword" style="display:block;font-family:var(--font-mono);font-size:11px;font-weight:800;color:#6B7280;letter-spacing:0.05em;text-transform:uppercase;margin-bottom:6px">PASSWORD</label>
            <div class="admin-input-group">
              <input class="admin-input-field" type="password" id="adminPassword" placeholder="••••••••" required autocomplete="current-password">
            </div>
          </div>

          <p id="loginError" style="color:#DC2626;font-size:13px;margin-bottom:10px;min-height:18px;text-align:center;font-weight:700"></p>

          <button class="btn btn-primary" type="submit" id="loginSubmit" style="width:100%;padding:13px;font-size:13.5px;letter-spacing:0.04em">
            MASUK KE ADMIN PANEL →
          </button>
        </form>
      </div>
    </div>
  `;

  document.getElementById('adminLoginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email    = document.getElementById('adminEmail').value;
    const password = document.getElementById('adminPassword').value;
    const errEl    = document.getElementById('loginError');
    const btn      = document.getElementById('loginSubmit');
    errEl.textContent = '';
    btn.textContent = 'Masuk...';
    btn.disabled = true;

    try {
      const res  = await fetch('/api/auth/admin/login', {
        method:      'POST',
        headers:     { 'Content-Type': 'application/json' },
        body:        JSON.stringify({ email, password }),
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok) {
        sessionStorage.setItem('adminUser', JSON.stringify(data.user));
        localStorage.setItem('adminUser', JSON.stringify(data.user));
        sessionStorage.removeItem('adminToken');
        localStorage.removeItem('adminToken');
        Router.navigate('/winata/dashboard');
      } else {
        errEl.textContent = data.error || 'Login gagal.';
        btn.textContent = 'Masuk ke Admin Panel';
        btn.disabled = false;
      }
    } catch {
      errEl.textContent = 'Tidak dapat terhubung ke server.';
      btn.textContent = 'Masuk ke Admin Panel';
      btn.disabled = false;
    }
  });
}

/* ── Admin Dashboard ── */
function applyActiveRidersIndicator(indicator, activeEventCount, activeRidersCount) {
  if (!indicator) return;
  if (activeEventCount > 0) {
    indicator.textContent = `${activeRidersCount.toLocaleString()} Rider Aktif (${activeEventCount} Event Berjalan)`;
    indicator.style.color = '#047857';
    indicator.style.background = '#ECFDF5';
    indicator.style.border = '1px solid #A7F3D0';
  } else {
    indicator.textContent = '0 Rider Aktif (Tidak Ada Event Berjalan)';
    indicator.style.color = '#6B7280';
    indicator.style.background = '#F3F4F6';
    indicator.style.border = '1px solid #E5E7EB';
  }
  indicator.style.display = 'inline-flex';
}

function updateEventListAfterDelete() {
  const grid = document.getElementById('eventsGrid');
  if (grid && !grid.querySelector('.event-card')) {
    grid.innerHTML = `
      <div class="card" style="text-align:center;padding:40px;grid-column:1/-1">
        <p style="color:var(--text-secondary);margin-bottom:16px">Belum ada event. Buat event pertama Anda!</p>
        <button class="btn btn-primary" onclick="Router.navigate('/winata/events/new')">+ Buat Event</button>
      </div>
    `;
  }
  const cards = grid ? Array.from(grid.querySelectorAll('.event-card')) : [];
  const activeCards = cards.filter(card => card.dataset.eventActive === '1');
  const activeRidersCount = activeCards.reduce((sum, card) => sum + (Number(card.dataset.riderCount) || 0), 0);
  applyActiveRidersIndicator(document.getElementById('activeRidersIndicator'), activeCards.length, activeRidersCount);
}

async function renderAdminDashboard() {
  loadCss('/css/admin.css?v=101');

  // Route guard: check if admin is logged in
  const user = sessionStorage.getItem('adminUser') || localStorage.getItem('adminUser');
  if (!user) {
    Router.navigate('/winata');
    return;
  }
  if (!sessionStorage.getItem('adminUser')) sessionStorage.setItem('adminUser', user);
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="admin-layout">
      ${adminSidebar('dashboard')}
      <main class="admin-content">
        <div class="page-header">
          <div class="page-header-title-col">
            <span class="page-header-tag">// RACE CONTROL HQ · TELEMETRY OVERVIEW</span>
            <h1>Dashboard Event</h1>
          </div>
          <button class="btn btn-primary" id="btnNewEvent">+ Event Baru</button>
        </div>

        <!-- Dedicated Emergency SOS Incident Card for Race Control -->
        <div id="dashboardActiveAlertsContainer" style="display:none;margin-bottom:24px"></div>

        <!-- Real-Time Visitor & Spectator Traffic Analytics -->
        <div class="traffic-analytics-card" id="trafficAnalyticsCard">
          <div class="traffic-card-header">
            <div style="display:flex;align-items:center;gap:10px">
              <div>
                <h2 style="font-size:15px;font-weight:900;color:#0D1117;text-transform:uppercase;letter-spacing:-0.02em;margin:0">Analitik Trafik Pengunjung &amp; Penonton Live</h2>
                <small style="font-size:11px;color:#6B7280;font-weight:600">Data real-time dari koneksi penonton dan log kunjungan web</small>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              <span class="live-pulse-dot" id="trafficLivePulse"></span>
              <span id="trafficLiveBadge" style="font-family:var(--font-mono);font-size:11px;font-weight:800;color:#047857">SINKRONISASI REALTIME...</span>
            </div>
          </div>
          <div class="traffic-metrics-grid">
            <div class="traffic-metric-item">
              <div class="traffic-metric-lbl">Penonton Live Sekarang</div>
              <div class="traffic-metric-val" id="metricLiveViewers">0</div>
              <div class="traffic-metric-sub">Koneksi WebSocket Aktif</div>
            </div>
            <div class="traffic-metric-item">
              <div class="traffic-metric-lbl">Puncak Serentak (Peak)</div>
              <div class="traffic-metric-val" id="metricPeakViewers">0</div>
              <div class="traffic-metric-sub">Rekor Penonton Bersamaan</div>
            </div>
            <div class="traffic-metric-item">
              <div class="traffic-metric-lbl">Pengunjung Unik Hari Ini</div>
              <div class="traffic-metric-val" id="metricTodayVisitors">0</div>
              <div class="traffic-metric-sub">Perangkat Unik Berbeda</div>
            </div>
            <div class="traffic-metric-item">
              <div class="traffic-metric-lbl">Total Tayangan Halaman</div>
              <div class="traffic-metric-val" id="metricTodayViews">0</div>
              <div class="traffic-metric-sub">Total Kunjungan Hari Ini</div>
            </div>
          </div>
          <div class="traffic-sub-bar" id="trafficSurgeBar" style="border-top:1px solid #E5E7EB;margin-top:14px;padding-top:12px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:12px">
              <span style="display:inline-flex;align-items:center;gap:5px;color:#0D1117;font-weight:700" title="Batas teknis izin koneksi sistem operasi dibuka hingga 65.535 socket agar server tidak memblokir penonton di angka default 1.024. Daya tahan riil bergantung pada RAM/CPU VPS.">
                <span>Plafon Socket OS:</span> <code style="font-family:var(--font-mono);color:#047857;background:#ECFDF5;padding:1px 6px;border-radius:4px;border:1px solid #A7F3D0">65.535 FD</code>
              </span>
              <span style="color:#64748B">·</span>
              <span style="display:inline-flex;align-items:center;gap:5px;color:#0D1117;font-weight:700" title="Jumlah titik koordinat GPS yang diterima server per menit (t/m = titik per menit)">
                <span>Update GPS:</span> <span id="metricTelemetryRate" style="color:#0284C7;font-family:var(--font-mono);font-weight:800">-- titik/mnt</span>
              </span>
              <span style="color:#64748B">·</span>
              <span style="display:inline-flex;align-items:center;gap:5px;color:#0D1117;font-weight:700" title="Jumlah rider yang GPS-nya terdeteksi aktif mengirim sinyal dalam 5 menit terakhir">
                <span>Rider Mengirim Sinyal:</span> <span id="metricActiveRiders" style="color:#0D1117;font-family:var(--font-mono);font-weight:800">-- online</span>
              </span>
            </div>
            <div id="metricSurgeBadge" style="font-family:var(--font-mono);font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:6px;background:#ECFDF5;color:#047857;border:1px solid #A7F3D0">
              ✓ KAPASITAS AMAN (NORMAL)
            </div>
          </div>
          <div class="traffic-sub-bar" id="trafficSubBar" style="display:none">
            <div style="font-size:12px;color:#4B5563;display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <strong>Halaman Terpopuler Hari Ini:</strong>
              <span id="trafficTopPagesList" style="color:#0D1117;font-weight:700">--</span>
            </div>
          </div>

          <div class="ga4-panel-block" id="ga4PanelBlock">
            <div class="ga4-panel-header">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span style="font-family:var(--font-mono);font-size:10.5px;font-weight:900;color:#0D1117;letter-spacing:0.04em">GOOGLE ANALYTICS 4</span>
                <code style="font-family:var(--font-mono);font-size:10.5px;font-weight:700;background:#F1F5F9;color:#334155;padding:2px 7px;border-radius:4px;border:1px solid #CBD5E1">G-DW7YTBX633</code>
                <span id="ga4StatusBadge" class="ga4-status-badge status-pending">MEMUAT...</span>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <button type="button" id="btnRefreshGa4" class="btn btn-outline" style="font-size:11.5px;padding:5px 10px;min-height:32px">↻ Muat Ulang</button>
                <a href="https://analytics.google.com/" target="_blank" rel="noopener noreferrer" class="btn btn-outline" style="font-size:11.5px;padding:5px 10px;min-height:32px;text-decoration:none">Buka GA4 ↗</a>
              </div>
            </div>
            <div class="traffic-metrics-grid" id="ga4MetricsGrid" style="display:none">
              <div class="traffic-metric-item">
                <div class="traffic-metric-lbl">Aktif 30 Menit (GA4)</div>
                <div class="traffic-metric-val" id="ga4RtUsers">0</div>
                <div class="traffic-metric-sub">Pengguna Realtime</div>
              </div>
              <div class="traffic-metric-item">
                <div class="traffic-metric-lbl">Tayangan 30 Menit (GA4)</div>
                <div class="traffic-metric-val" id="ga4RtViews">0</div>
                <div class="traffic-metric-sub">Tampilan Halaman Realtime</div>
              </div>
              <div class="traffic-metric-item">
                <div class="traffic-metric-lbl">Pengguna 7 Hari (GA4)</div>
                <div class="traffic-metric-val" id="ga4WeekUsers">0</div>
                <div class="traffic-metric-sub" id="ga4WeekSessionsSub">Sesi: 0</div>
              </div>
              <div class="traffic-metric-item">
                <div class="traffic-metric-lbl">Tayangan 7 Hari (GA4)</div>
                <div class="traffic-metric-val" id="ga4WeekViews">0</div>
                <div class="traffic-metric-sub" id="ga4FetchedAtSub">Sinkronisasi GA4 Data API</div>
              </div>
            </div>
            <div class="traffic-sub-bar" id="ga4TopPagesBar" style="display:none">
              <div style="font-size:12px;color:#4B5563;display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <strong>Top Halaman 7 Hari (GA4):</strong>
                <span id="ga4TopPagesList" style="color:#0D1117;font-weight:700">--</span>
              </div>
            </div>
            <div class="ga4-notice-box" id="ga4NoticeBox" style="display:none"></div>
          </div>
        </div>

        <!-- Real-Time Server Health & Load Monitor -->
        <div class="system-health-card" id="systemHealthCard">
          <div class="system-card-header">
            <div style="display:flex;align-items:center;gap:10px">
              <div>
                <h2 style="font-size:15px;font-weight:900;color:#0D1117;text-transform:uppercase;letter-spacing:-0.02em;margin:0">Status Beban &amp; Kesehatan Server VPS</h2>
                <small style="font-size:11px;color:#6B7280;font-weight:600">Telemetri real-time penggunaan RAM, CPU, Database SQLite &amp; Engine GPS</small>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              <span class="live-pulse-dot" id="systemLivePulse"></span>
              <span id="systemHealthBadge" style="font-family:var(--font-mono);font-size:11px;font-weight:800;color:#047857">SISTEM NORMAL (OPTIMAL)</span>
            </div>
          </div>
          <div class="system-metrics-grid">
            <div class="system-metric-item">
              <div class="system-metric-lbl">Penggunaan Memori RAM</div>
              <div class="system-metric-val" id="sysMetricRam">-- MB</div>
              <div class="health-progress-bar">
                <div class="health-progress-fill" id="sysRamBar" style="width:0%;background:#10B981"></div>
              </div>
              <div class="system-metric-sub" id="sysMetricRamSub">VPS 2 GB · Membaca...</div>
            </div>
            <div class="system-metric-item">
              <div class="system-metric-lbl">Beban CPU &amp; Load Avg</div>
              <div class="system-metric-val" id="sysMetricCpu">-- %</div>
              <div class="health-progress-bar">
                <div class="health-progress-fill" id="sysCpuBar" style="width:0%;background:#10B981"></div>
              </div>
              <div class="system-metric-sub" id="sysMetricCpuSub">2 Core CPU · Load: --</div>
            </div>
            <div class="system-metric-item">
              <div class="system-metric-lbl">Engine GPS Traccar</div>
              <div class="system-metric-val" id="sysMetricTraccar">STANDBY</div>
              <div class="health-progress-bar">
                <div class="health-progress-fill" id="sysTraccarBar" style="width:100%;background:#9CA3AF"></div>
              </div>
              <div class="system-metric-sub" id="sysMetricTraccarSub">Pipa OsmAnd :5055</div>
            </div>
            <div class="system-metric-item">
              <div class="system-metric-lbl">Database &amp; Uptime</div>
              <div class="system-metric-val" id="sysMetricDb">WAL AKTIF</div>
              <div class="health-progress-bar">
                <div class="health-progress-fill" id="sysDbBar" style="width:100%;background:#10B981"></div>
              </div>
              <div class="system-metric-sub" id="sysMetricDbSub">Ukuran: -- KB · Uptime: --</div>
            </div>
          </div>
          <div class="system-sub-bar" id="systemSubBar">
            <div>
              <span><strong>Spek Server:</strong> <span id="sysFooterSpec">2 Core CPU · RAM 2 GB</span></span>
              <span style="margin:0 6px">·</span>
              <span><strong>Runtime:</strong> <span id="sysFooterNode">Node.js · SQLite WAL Mode</span></span>
            </div>
            <div>
              <span><strong>Uptime Server:</strong> <span id="sysFooterUptime">--</span></span>
            </div>
          </div>
        </div>

        <!-- Diagnostic Trial & VPS Pre-Deployment Report Widget -->
        <div class="diagnostic-report-card" id="diagnosticReportCard">
          <div class="diagnostic-card-header">
            <div style="display:flex;align-items:center;gap:10px">
              <div>
                <div style="display:flex;align-items:center;gap:8px">
                  <span style="font-family:var(--font-mono);font-size:10px;font-weight:900;color:#6B7280">// PRE-DEPLOYMENT TRIAL</span>
                  <span id="diagnosticStatusBadge" class="diagnostic-badge status-idle">MEMERIKSA LAPORAN...</span>
                </div>
                <h2 style="font-size:15px;font-weight:900;color:#0D1117;text-transform:uppercase;letter-spacing:-0.02em;margin:2px 0 0 0">
                  Hasil Uji Coba Lapangan &amp; Diagnostik VPS
                </h2>
              </div>
            </div>
            <div class="diagnostic-header-actions">
              <button id="btnRunDiagnostic" class="btn btn-outline" style="font-size:12px;padding:7px 13px;border-color:#0D1117;color:#0D1117;display:inline-flex;align-items:center;gap:6px" title="Jalankan simulasi uji beban telemetri, WebSocket, dan sistem darurat">
                <span id="btnRunDiagnosticLabel">Jalankan Uji Coba</span>
              </button>
              <button id="btnViewFullReport" class="btn btn-primary" style="font-size:12px;padding:7px 14px;display:inline-flex;align-items:center;gap:6px">
                <span>Baca Laporan Lengkap</span>
              </button>
            </div>
          </div>

          <div class="diagnostic-metrics-grid" id="diagnosticMetricsGrid">
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">Kecepatan Tulis Telemetri</div>
              <div class="diagnostic-metric-val" id="diagMetricIngest">--</div>
              <div class="diagnostic-metric-sub" id="diagMetricIngestSub">Batch Ingestion SQLite WAL</div>
            </div>
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">WebSocket Fan-Out Broadcast</div>
              <div class="diagnostic-metric-val" id="diagMetricWs">--</div>
              <div class="diagnostic-metric-sub" id="diagMetricWsSub">30 Penonton Simultan</div>
            </div>
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">Pipa Darurat SOS</div>
              <div class="diagnostic-metric-val" id="diagMetricSos">--</div>
              <div class="diagnostic-metric-sub" id="diagMetricSosSub">Respon Asinkron Non-blocking</div>
            </div>
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">Penggunaan Memori RAM</div>
              <div class="diagnostic-metric-val" id="diagMetricMemory">--</div>
              <div class="diagnostic-metric-sub" id="diagMetricMemorySub">Jejak Heap &amp; Delta RSS</div>
            </div>
          </div>

          <div class="diagnostic-footer-bar" id="diagnosticFooterBar">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11.5px;color:#4B5563">
              <div>
                <span><strong>Uji Terakhir:</strong> <span id="diagTestedAtText">Memeriksa riwayat...</span></span>
                <span style="margin:0 6px">·</span>
                <span><strong>Durasi:</strong> <span id="diagDurationText">-</span></span>
              </div>
              <div>
                <span><strong>Lingkungan:</strong> <span id="diagEnvText">Node.js · SQLite WAL Mode</span></span>
              </div>
            </div>
          </div>
        </div>

        <!-- 3-2-1-1-0 Data Backup & Integrity Control Card -->
        <div class="diagnostic-report-card" id="backupControlCard">
          <div class="diagnostic-card-header">
            <div style="display:flex;align-items:center;gap:10px">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  <span style="font-family:var(--font-mono);font-size:10px;font-weight:900;color:#4B5563">// DATA SAFETY &amp; BACKUP</span>
                  <span id="backupStatusBadge" class="diagnostic-badge status-idle">MEMERIKSA STATUS...</span>
                </div>
                <h2 style="font-size:15px;font-weight:900;color:#0D1117;text-transform:uppercase;letter-spacing:-0.02em;margin:2px 0 0 0">
                  Snapshot Database &amp; Aset Event
                </h2>
              </div>
            </div>
            <div class="diagnostic-header-actions">
              <button type="button" id="btnRunBackup" class="btn btn-primary backup-action-btn" style="font-size:12px;padding:8px 14px">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><path d="m9 12 2 2 4-4"></path></svg>
                <span id="btnRunBackupLabel">Buat Backup Sekarang</span>
              </button>
              <button type="button" id="btnDownloadBackup" class="btn btn-outline backup-action-btn" style="font-size:12px;padding:8px 14px" disabled aria-disabled="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                <span id="btnDownloadBackupLabel">Unduh Arsip Terakhir</span>
              </button>
            </div>
          </div>

          <div class="diagnostic-metrics-grid" id="backupMetricsGrid">
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">Integritas SQLite</div>
              <div class="diagnostic-metric-val" id="backupMetricIntegrity">Belum ada</div>
              <div class="diagnostic-metric-sub" id="backupMetricIntegritySub">Menunggu verifikasi snapshot</div>
            </div>
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">Ukuran &amp; Enkripsi</div>
              <div class="diagnostic-metric-val" id="backupMetricSize">-</div>
              <div class="diagnostic-metric-sub" id="backupMetricEncSub">Memeriksa konfigurasi...</div>
            </div>
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">Cloud Backblaze B2</div>
              <div class="diagnostic-metric-val" id="backupMetricB2">-</div>
              <div class="diagnostic-metric-sub" id="backupMetricB2Sub">Memeriksa koneksi B2...</div>
            </div>
            <div class="diagnostic-metric-item">
              <div class="diagnostic-metric-lbl">Isi Snapshot</div>
              <div class="diagnostic-metric-val" id="backupMetricContents">-</div>
              <div class="diagnostic-metric-sub" id="backupMetricContentsSub">DB, GPX, Uploads, Proofs</div>
            </div>
          </div>

          <div class="diagnostic-footer-bar" id="backupFooterBar">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11.5px;color:#4B5563">
              <div>
                <span><strong>Backup Terakhir:</strong> <span id="backupLastTimeText">Memeriksa riwayat backup...</span></span>
              </div>
              <div>
                <span><strong>SHA-256:</strong> <code id="backupShaText" style="font-family:var(--font-mono);color:#0D1117">-</code></span>
              </div>
            </div>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span style="font-family:var(--font-mono);font-size:11px;font-weight:900;color:#6B7280">// EVENT LIST</span>
            <h2 style="font-size:16px;font-weight:900;color:#0D1117;margin:0;text-transform:uppercase">Daftar Event Balapan</h2>
            <span id="activeRidersIndicator" style="display:none;font-family:var(--font-mono);font-size:11px;font-weight:700;padding:2px 8px;border-radius:12px"></span>
          </div>
        </div>

        <div class="events-grid" id="eventsGrid">
          <p style="color:#6B7280;font-weight:600">Memuat data event...</p>
        </div>
      </main>
    </div>
  `;

  document.getElementById('btnNewEvent').addEventListener('click', () => Router.navigate('/winata/events/new'));

  // ── Mobile Hamburger Drawer ──
  setupAdminDrawer();

  // Initialize Race Control SOS Monitor
  AdminSosMonitor.init();

  // ── Real-Time Traffic Metrics Polling ──
  function stopTrafficInterval() {
    if (trafficInterval) {
      clearInterval(trafficInterval);
      trafficInterval = null;
    }
    if (window._adminTrafficInterval) {
      clearInterval(window._adminTrafficInterval);
      window._adminTrafficInterval = null;
    }
  }

  async function fetchTrafficMetrics() {
    if (window._isLoggingOut) return;
    if (!window.location.pathname.startsWith('/winata') || window.location.pathname === '/winata' || !sessionStorage.getItem('adminUser')) {
      stopAdminBackgroundTasks();
      return;
    }
    if (!window.location.pathname.startsWith('/winata/dashboard')) {
      stopTrafficInterval();
      return;
    }
    try {
      const res = await fetch('/api/admin/metrics/traffic', { credentials: 'include' });
      if (window._isLoggingOut) return;
      if (!res.ok) {
        if (res.status === 401) {
          stopAdminBackgroundTasks();
          sessionStorage.removeItem('adminUser');
          localStorage.removeItem('adminUser');
          sessionStorage.removeItem('adminToken');
          localStorage.removeItem('adminToken');
          if (!window._isLoggingOut && window.location.pathname !== '/winata') {
            if (typeof showToast === 'function') {
              showToast('Sesi akses Panitia telah berakhir. Silakan login kembali.', 'warning');
            }
            Router.navigate('/winata');
          }
        }
        return;
      }
      const data = await res.json();
      if (!data.success) return;

      const liveEl = document.getElementById('metricLiveViewers');
      const peakEl = document.getElementById('metricPeakViewers');
      const visitorsEl = document.getElementById('metricTodayVisitors');
      const viewsEl = document.getElementById('metricTodayViews');
      const badgeEl = document.getElementById('trafficLiveBadge');
      const subBar = document.getElementById('trafficSubBar');
      const topPagesEl = document.getElementById('trafficTopPagesList');

      if (liveEl) liveEl.textContent = Number(data.liveViewers || 0).toLocaleString();
      if (peakEl) peakEl.textContent = Number(data.peakViewers || 0).toLocaleString();
      if (visitorsEl) visitorsEl.textContent = Number(data.todayUniqueVisitors || 0).toLocaleString();
      if (viewsEl) viewsEl.textContent = Number(data.todayViews || 0).toLocaleString();

      if (badgeEl) {
        if (data.liveViewers > 0) {
          badgeEl.textContent = `${data.liveViewers} Penonton Online`;
          badgeEl.style.color = 'var(--color-sage)';
        } else {
          badgeEl.textContent = 'Standby (0 Live)';
          badgeEl.style.color = 'var(--text-secondary)';
        }
      }

      if (data.surgeMitigation) {
        const sm = data.surgeMitigation;
        const rateEl = document.getElementById('metricTelemetryRate');
        const ridersEl = document.getElementById('metricActiveRiders');
        const surgeBadge = document.getElementById('metricSurgeBadge');
        if (rateEl) rateEl.textContent = `${sm.telemetryRatePerMin} titik/mnt`;
        if (ridersEl) ridersEl.textContent = `${sm.activeRidersCount} online`;
        if (surgeBadge) {
          if (sm.surgeLevel === 'HIGH_SURGE') {
            surgeBadge.textContent = 'LONJAKAN PENONTON TINGGI';
            surgeBadge.style.background = '#FEF2F2';
            surgeBadge.style.color = '#B91C1C';
            surgeBadge.style.borderColor = '#FCA5A5';
          } else if (sm.surgeLevel === 'MODERATE') {
            surgeBadge.textContent = 'TRAFIK PENONTON MENINGKAT';
            surgeBadge.style.background = '#FFFBEB';
            surgeBadge.style.color = '#D97706';
            surgeBadge.style.borderColor = '#FDE68A';
          } else {
            surgeBadge.textContent = '✓ KAPASITAS AMAN (NORMAL)';
            surgeBadge.style.background = '#ECFDF5';
            surgeBadge.style.color = '#047857';
            surgeBadge.style.borderColor = '#A7F3D0';
          }
        }
      }

      if (data.topPages && data.topPages.length && subBar && topPagesEl) {
        subBar.style.display = 'block';
        topPagesEl.innerHTML = data.topPages.map(p => `
          <span style="background:#FFFFFF;border:1px solid var(--border-subtle);padding:2px 8px;border-radius:4px;margin-right:6px">
            <code>${escapeHtml(p.path)}</code> (${Number(p.views || 0)}x)
          </span>
        `).join('');
      }

      // ── Update System Health & Load Monitor ──
      if (data.system) {
        const sys = data.system;
        const ramVal = document.getElementById('sysMetricRam');
        const ramSub = document.getElementById('sysMetricRamSub');
        const ramBar = document.getElementById('sysRamBar');

        const cpuVal = document.getElementById('sysMetricCpu');
        const cpuSub = document.getElementById('sysMetricCpuSub');
        const cpuBar = document.getElementById('sysCpuBar');

        const traccarVal = document.getElementById('sysMetricTraccar');
        const traccarSub = document.getElementById('sysMetricTraccarSub');
        const traccarBar = document.getElementById('sysTraccarBar');

        const dbVal = document.getElementById('sysMetricDb');
        const dbSub = document.getElementById('sysMetricDbSub');
        const dbBar = document.getElementById('sysDbBar');

        const sysBadge = document.getElementById('systemHealthBadge');
        const footerSpec = document.getElementById('sysFooterSpec');
        const footerNode = document.getElementById('sysFooterNode');
        const footerUptime = document.getElementById('sysFooterUptime');

        // 1. RAM Usage
        if (ramVal && sys.vps) {
          const used = sys.vps.usedMemMB;
          const total = sys.vps.totalMemMB;
          const pct = sys.vps.memUsagePct;
          const freeMB = sys.vps.freeMemMB !== undefined ? sys.vps.freeMemMB : Math.max(0, total - used);
          ramVal.textContent = `${used.toLocaleString()} MB`;
          if (ramSub) ramSub.textContent = `${pct}% dari ${total.toLocaleString()} MB (Sisa Bebas: ${freeMB.toLocaleString()} MB)`;
          if (ramBar) {
            ramBar.style.width = `${Math.min(100, Math.max(5, pct))}%`;
            ramBar.style.background = pct > 85 ? '#EF4444' : (pct > 70 ? '#F59E0B' : '#10B981');
          }
        }

        // 2. CPU Load
        if (cpuVal && sys.vps) {
          const load1m = sys.vps.cpuLoadAvg ? sys.vps.cpuLoadAvg[0] : 0;
          const pct = sys.vps.cpuLoadPct || 0;
          cpuVal.textContent = `${pct}%`;
          if (cpuSub) cpuSub.textContent = `${sys.vps.cpuCount} vCPU · Load 1m: ${load1m}`;
          if (cpuBar) {
            cpuBar.style.width = `${Math.min(100, Math.max(5, pct))}%`;
            cpuBar.style.background = pct > 80 ? '#EF4444' : (pct > 60 ? '#F59E0B' : '#10B981');
          }
        }

        // 3. Traccar Upstream
        if (traccarVal && sys.traccar) {
          if (sys.traccar.connected) {
            traccarVal.textContent = 'TERHUBUNG';
            traccarVal.style.color = '#047857';
            if (traccarSub) traccarSub.textContent = 'Pipa GPS OsmAnd :5055 Aktif';
            if (traccarBar) {
              traccarBar.style.width = '100%';
              traccarBar.style.background = '#10B981';
            }
          } else if (sys.traccar.connecting) {
            traccarVal.textContent = 'MENGHUBUNGKAN';
            traccarVal.style.color = '#D97706';
            if (traccarSub) traccarSub.textContent = 'Mencoba konek ke Traccar...';
            if (traccarBar) {
              traccarBar.style.width = '60%';
              traccarBar.style.background = '#F59E0B';
            }
          } else {
            traccarVal.textContent = 'STANDBY';
            traccarVal.style.color = '#4B5563';
            if (traccarSub) traccarSub.textContent = 'Pipa OsmAnd :5055 (Siap)';
            if (traccarBar) {
              traccarBar.style.width = '100%';
              traccarBar.style.background = '#9CA3AF';
            }
          }
        }

        // 4. Database SQLite
        if (dbVal && sys.database) {
          dbVal.textContent = 'WAL AKTIF';
          if (dbSub) {
            const dbKB = sys.database.totalSizeKB || 0;
            const diskInfo = sys.disk ? ` · Disk: ${sys.disk.usedGB}/${sys.disk.totalGB} GB` : '';
            dbSub.textContent = `DB: ${dbKB.toLocaleString()} KB${diskInfo}`;
          }
          if (dbBar) {
            dbBar.style.width = '100%';
            dbBar.style.background = '#10B981';
          }
        }

        // 5. System Badge & Footers
        if (sysBadge) {
          const isHighRam = sys.vps?.memUsagePct > 85;
          const isHighCpu = sys.vps?.cpuLoadPct > 80;
          if (isHighRam || isHighCpu) {
            sysBadge.textContent = 'BEBAN TINGGI';
            sysBadge.style.color = '#DC2626';
          } else {
            sysBadge.textContent = 'SISTEM NORMAL (OPTIMAL)';
            sysBadge.style.color = '#047857';
          }
        }

        if (footerSpec && sys.vps) {
          const diskTotal = sys.disk ? ` · ${sys.disk.totalGB} GB Storage (Sisa: ${sys.disk.freeGB} GB)` : '';
          footerSpec.textContent = `${sys.vps.cpuCount} vCPU · RAM ${sys.vps.totalMemMB.toLocaleString()} MB${diskTotal}`;
        }
        if (footerNode && sys.process) {
          footerNode.textContent = `Node ${sys.process.nodeVersion} (App Heap: ${sys.process.heapUsedMB} MB) · SQLite WAL`;
        }
        if (footerUptime && sys.process) {
          const uptimeSec = sys.process.uptimeSec || 0;
          const hours = Math.floor(uptimeSec / 3600);
          const mins = Math.floor((uptimeSec % 3600) / 60);
          const secs = uptimeSec % 60;
          footerUptime.textContent = `${hours}j ${mins}m ${secs}d`;
        }
      }
    } catch (e) {
      console.warn('[Admin Dashboard] Gagal mengambil metrik trafik:', e);
    }
  }

  stopTrafficInterval();
  fetchTrafficMetrics();
  trafficInterval = setInterval(fetchTrafficMetrics, 5000);
  window._adminTrafficInterval = trafficInterval;

  async function fetchGa4Metrics(forceRefresh = false) {
    if (window._isLoggingOut) return;
    if (!window.location.pathname.startsWith('/winata/dashboard') || !sessionStorage.getItem('adminUser')) {
      if (ga4Interval) {
        clearInterval(ga4Interval);
        ga4Interval = null;
      }
      return;
    }

    const badgeEl = document.getElementById('ga4StatusBadge');
    const gridEl = document.getElementById('ga4MetricsGrid');
    const topBarEl = document.getElementById('ga4TopPagesBar');
    const topListEl = document.getElementById('ga4TopPagesList');
    const noticeEl = document.getElementById('ga4NoticeBox');

    try {
      const url = forceRefresh ? '/api/admin/metrics/ga4?refresh=1' : '/api/admin/metrics/ga4';
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.success) return;

      if (!data.configured) {
        if (badgeEl) {
          badgeEl.textContent = 'BELUM DIKONFIGURASI';
          badgeEl.className = 'ga4-status-badge status-pending';
        }
        if (gridEl) gridEl.style.display = 'none';
        if (topBarEl) topBarEl.style.display = 'none';
        if (noticeEl) {
          noticeEl.style.display = 'block';
          noticeEl.innerHTML = `Koneksi laporan GA4 di dashboard memerlukan <code>GA4_PROPERTY_ID</code> dan kunci Service Account (<code>data/ga4-service-account.json</code> atau <code>GA4_CLIENT_EMAIL</code> &amp; <code>GA4_PRIVATE_KEY</code>) di environment VPS. Status: ${escapeHtml(data.reason || 'belum diatur')}.`;
        }
        return;
      }

      if (data.error) {
        if (badgeEl) {
          badgeEl.textContent = 'GAGAL MEMUAT';
          badgeEl.className = 'ga4-status-badge status-error';
        }
        if (gridEl) gridEl.style.display = 'none';
        if (topBarEl) topBarEl.style.display = 'none';
        if (noticeEl) {
          noticeEl.style.display = 'block';
          noticeEl.textContent = `Gagal menarik data GA4: ${data.error}`;
        }
        return;
      }

      if (badgeEl) {
        badgeEl.textContent = `TERHUBUNG · PROPERTY ${data.propertyId}`;
        badgeEl.className = 'ga4-status-badge status-ok';
      }
      if (noticeEl) noticeEl.style.display = 'none';
      if (gridEl) gridEl.style.display = 'grid';

      const rt = data.realtime || {};
      const wk = data.last7Days || {};
      const rtUsersEl = document.getElementById('ga4RtUsers');
      const rtViewsEl = document.getElementById('ga4RtViews');
      const wkUsersEl = document.getElementById('ga4WeekUsers');
      const wkViewsEl = document.getElementById('ga4WeekViews');
      const wkSessionsEl = document.getElementById('ga4WeekSessionsSub');
      const fetchedAtEl = document.getElementById('ga4FetchedAtSub');

      if (rtUsersEl) rtUsersEl.textContent = Number(rt.activeUsers || 0).toLocaleString();
      if (rtViewsEl) rtViewsEl.textContent = Number(rt.screenPageViews || 0).toLocaleString();
      if (wkUsersEl) wkUsersEl.textContent = Number(wk.activeUsers || 0).toLocaleString();
      if (wkViewsEl) wkViewsEl.textContent = Number(wk.screenPageViews || 0).toLocaleString();
      if (wkSessionsEl) wkSessionsEl.textContent = `Sesi: ${Number(wk.sessions || 0).toLocaleString()}`;
      if (fetchedAtEl && data.fetchedAt) {
        const d = new Date(data.fetchedAt);
        const tStr = !isNaN(d.getTime())
          ? d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false })
          : '';
        fetchedAtEl.textContent = tStr ? `Update ${tStr} WIB` : 'Sinkronisasi GA4 Data API';
      }

      if (wk.topPages && wk.topPages.length && topBarEl && topListEl) {
        topBarEl.style.display = 'block';
        topListEl.innerHTML = wk.topPages.map(p => `
          <span style="background:#FFFFFF;border:1px solid var(--border-subtle);padding:2px 8px;border-radius:4px;margin-right:6px">
            <code>${escapeHtml(p.path)}</code> (${Number(p.views || 0).toLocaleString()}x)
          </span>
        `).join('');
      } else if (topBarEl) {
        topBarEl.style.display = 'none';
      }
    } catch (err) {
      if (badgeEl) {
        badgeEl.textContent = 'OFFLINE';
        badgeEl.className = 'ga4-status-badge status-error';
      }
    }
  }

  document.getElementById('btnRefreshGa4')?.addEventListener('click', () => {
    fetchGa4Metrics(true);
  });

  fetchGa4Metrics(false);
  ga4Interval = setInterval(() => fetchGa4Metrics(false), 60000);
  window._adminGa4Interval = ga4Interval;

  if (typeof Router !== 'undefined' && typeof Router.onUnmount === 'function') {
    Router.onUnmount(stopTrafficInterval);
    Router.onUnmount(() => {
      if (ga4Interval) {
        clearInterval(ga4Interval);
        ga4Interval = null;
      }
    });
  }

  // ── Pre-Deployment Diagnostic Report Controller ──
  let cachedReportData = null;

  function renderDiagnosticMarkdown(md) {
    if (!md) return '<p>Tidak ada konten laporan.</p>';
    let text = escapeHtml(md);

    // Code blocks
    text = text.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/g, (_m, _lang, code) => {
      return `<pre><code>${code.trim()}</code></pre>`;
    });

    // Inline code
    text = text.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Headings
    text = text.replace(/^### (.*$)/gim, '<h3>$1</h3>');
    text = text.replace(/^## (.*$)/gim, '<h2>$1</h2>');
    text = text.replace(/^# (.*$)/gim, '<h1>$1</h1>');

    // Blockquotes
    text = text.replace(/^> (.*$)/gim, '<blockquote>$1</blockquote>');

    // Horizontal rules
    text = text.replace(/^---$/gim, '<hr>');

    // Bold & Italic
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // Markdown Tables
    text = text.replace(/((?:^\|.+?\|\r?\n)+)/gm, (match) => {
      const lines = match.trim().split('\n').filter(l => l.trim().startsWith('|'));
      if (lines.length < 2) return match;
      let tableHtml = '<table>';
      lines.forEach((line, idx) => {
        if (line.includes('---')) return;
        const cells = line.split('|').slice(1, -1).map(c => c.trim());
        if (idx === 0) {
          tableHtml += '<thead><tr>' + cells.map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>';
        } else {
          tableHtml += '<tr>' + cells.map(c => `<td>${c}</td>`).join('') + '</tr>';
        }
      });
      tableHtml += '</tbody></table>';
      return tableHtml;
    });

    // Lists
    text = text.replace(/^\s*[-*]\s+(.*$)/gim, '<li>$1</li>');
    text = text.replace(/(<li>[\s\S]*?<\/li>)/gm, '<ul>$1</ul>');
    text = text.replace(/<\/ul>\s*<ul>/g, '');

    // Paragraphs
    return text.split('\n\n').map(p => {
      p = p.trim();
      if (!p) return '';
      if (p.startsWith('<h') || p.startsWith('<table') || p.startsWith('<pre') || p.startsWith('<blockquote') || p.startsWith('<ul') || p.startsWith('<hr')) {
        return p;
      }
      return `<p>${p.replace(/\n/g, '<br>')}</p>`;
    }).join('\n');
  }

  function openDiagnosticReportModal(markdown, parsed) {
    let modalOverlay = document.getElementById('diagnosticReportModalOverlay');
    if (modalOverlay) modalOverlay.remove();

    modalOverlay = document.createElement('div');
    modalOverlay.id = 'diagnosticReportModalOverlay';
    modalOverlay.className = 'report-modal-overlay';
    modalOverlay.innerHTML = `
      <div class="report-modal-card">
        <div class="report-modal-header">
          <div style="display:flex;align-items:center;gap:10px">
            <div>
              <h3 style="font-size:16px;font-weight:900;color:#0D1117;margin:0">Laporan Diagnostik Kesiapan VPS</h3>
              <small style="font-size:11.5px;color:#6B7280;font-weight:600">${escapeHtml(parsed?.testedAt || 'Hasil Pengujian Terkini')}</small>
            </div>
          </div>
          <button id="btnCloseReportModal" style="background:transparent;border:none;font-size:20px;cursor:pointer;color:#6B7280;padding:4px 8px" title="Tutup">✕</button>
        </div>
        <div class="report-modal-body">
          ${renderDiagnosticMarkdown(markdown)}
        </div>
        <div class="report-modal-footer">
          <div style="font-size:12px;color:#6B7280">
            <span>Status: <strong>${escapeHtml(parsed?.verdict || 'SIAP')}</strong></span>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <button id="btnDownloadReportMd" class="btn btn-outline" style="font-size:12px;padding:7px 12px">Unduh Berkas .md</button>
            <button id="btnCloseReportFooter" class="btn btn-primary" style="font-size:12px;padding:7px 14px">Tutup</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modalOverlay);
    document.body.style.overflow = 'hidden';

    const closeModal = () => {
      modalOverlay.remove();
      document.body.style.overflow = '';
    };

    document.getElementById('btnCloseReportModal').addEventListener('click', closeModal);
    document.getElementById('btnCloseReportFooter').addEventListener('click', closeModal);
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) closeModal();
    });

    document.getElementById('btnDownloadReportMd').addEventListener('click', () => {
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cyclopon-diagnostic-report-${new Date().toISOString().substring(0, 10)}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  }

  async function fetchDiagnosticReport() {
    if (window._isLoggingOut) return;
    if (!sessionStorage.getItem('adminUser') || window.location.pathname === '/winata') return;
    try {
      const res = await fetch('/api/admin/reports/latest', { credentials: 'include' });
      if (window._isLoggingOut) return;
      if (!res.ok) {
        if (res.status === 401) {
          stopAdminBackgroundTasks();
          sessionStorage.removeItem('adminUser');
          localStorage.removeItem('adminUser');
          sessionStorage.removeItem('adminToken');
          localStorage.removeItem('adminToken');
          if (!window._isLoggingOut && window.location.pathname !== '/winata') {
            if (typeof showToast === 'function') {
              showToast('Sesi akses Panitia telah berakhir. Silakan login kembali.', 'warning');
            }
            Router.navigate('/winata');
          }
        }
        return;
      }
      const data = await res.json();
      if (!data.success) return;

      const badge = document.getElementById('diagnosticStatusBadge');
      const ingestVal = document.getElementById('diagMetricIngest');
      const wsVal = document.getElementById('diagMetricWs');
      const sosVal = document.getElementById('diagMetricSos');
      const memVal = document.getElementById('diagMetricMemory');
      const testedAt = document.getElementById('diagTestedAtText');
      const duration = document.getElementById('diagDurationText');
      const envText = document.getElementById('diagEnvText');

      if (!data.hasReport || !data.parsed) {
        if (badge) {
          badge.className = 'diagnostic-badge status-idle';
          badge.textContent = 'BELUM DIUJI';
        }
        if (testedAt) testedAt.textContent = 'Belum pernah dijalankan';
        return;
      }

      cachedReportData = data;
      const p = data.parsed;

      if (badge) {
        badge.className = `diagnostic-badge ${p.isReady ? 'status-ready' : 'status-warn'}`;
        badge.textContent = p.isReady ? '100% SIAP VPS' : 'CATATAN PERBAIKAN';
      }

      if (ingestVal) ingestVal.textContent = p.metricsSummary?.ingest || '--';
      if (wsVal) wsVal.textContent = p.metricsSummary?.wsFanOut?.split(',')[0] || '--';
      if (sosVal) sosVal.textContent = p.metricsSummary?.sos || '--';
      if (memVal) memVal.textContent = p.metricsSummary?.memory?.split('(')[0]?.trim() || '--';

      if (testedAt) testedAt.textContent = p.testedAt || '-';
      if (duration) duration.textContent = p.duration || '-';
      if (envText && p.system) {
        envText.textContent = `${p.system.node} · ${p.system.os} · WAL [${p.system.walMode}]`;
      }
    } catch (e) {
      console.warn('[Admin Dashboard] Gagal mengambil laporan diagnostik:', e);
    }
  }

  fetchDiagnosticReport();

  // Run Diagnostic Trial Button
  const btnRun = document.getElementById('btnRunDiagnostic');
  const btnRunLabel = document.getElementById('btnRunDiagnosticLabel');
  const btnRunIcon = document.getElementById('btnRunDiagnosticIcon');

  if (btnRun) {
    btnRun.addEventListener('click', async () => {
      if (btnRun.disabled) return;
      btnRun.disabled = true;
      if (btnRunLabel) btnRunLabel.textContent = 'Menjalankan Simulasi...';
      showToast('Memulai simulasi uji diagnostik sistem... Harap tunggu sebentar.', 'info');

      try {
        const res = await fetch('/api/admin/reports/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include'
        });
        const result = await res.json();
        if (res.ok && result.success) {
          showToast('Uji diagnostik selesai! Laporan telah diperbarui.', 'success');
          await fetchDiagnosticReport();
        } else {
          showToast(result.error || 'Gagal menjalankan uji diagnostik.', 'error');
        }
      } catch (err) {
        showToast('Koneksi terputus saat menjalankan uji diagnostik.', 'error');
      } finally {
        btnRun.disabled = false;
        if (btnRunLabel) btnRunLabel.textContent = 'Jalankan Uji Coba';
      }
    });
  }

  // View Full Report Modal Button
  const btnViewReport = document.getElementById('btnViewFullReport');
  if (btnViewReport) {
    btnViewReport.addEventListener('click', () => {
      if (!cachedReportData || !cachedReportData.markdown) {
        showToast('Belum ada laporan tersedia. Jalankan pengujian terlebih dahulu.', 'info');
        return;
      }
      openDiagnosticReportModal(cachedReportData.markdown, cachedReportData.parsed);
    });
  }

  // ── 3-2-1-1-0 Panel Backup Controller ──
  let latestPanelBackupFilename = null;

  function formatBackupBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatBackupTimeWib(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }) + ' WIB';
  }

  function applyBackupStatusToUi(data) {
    const badge = document.getElementById('backupStatusBadge');
    const integrityEl = document.getElementById('backupMetricIntegrity');
    const integritySub = document.getElementById('backupMetricIntegritySub');
    const sizeEl = document.getElementById('backupMetricSize');
    const encSub = document.getElementById('backupMetricEncSub');
    const b2El = document.getElementById('backupMetricB2');
    const b2Sub = document.getElementById('backupMetricB2Sub');
    const contentsEl = document.getElementById('backupMetricContents');
    const contentsSub = document.getElementById('backupMetricContentsSub');
    const lastTimeEl = document.getElementById('backupLastTimeText');
    const shaEl = document.getElementById('backupShaText');
    const btnDownload = document.getElementById('btnDownloadBackup');

    const latest = data?.latest || null;
    latestPanelBackupFilename = latest ? latest.filename : null;

    if (btnDownload) {
      const canDownload = Boolean(latestPanelBackupFilename);
      btnDownload.disabled = !canDownload;
      btnDownload.setAttribute('aria-disabled', canDownload ? 'false' : 'true');
      btnDownload.title = canDownload
        ? `Unduh ${latestPanelBackupFilename}`
        : 'Buat backup terlebih dahulu sebelum mengunduh arsip';
    }

    if (!latest) {
      if (badge) {
        badge.className = 'diagnostic-badge status-idle';
        badge.textContent = 'BELUM ADA BACKUP PANEL';
      }
      if (integrityEl) integrityEl.textContent = 'Belum diuji';
      if (integritySub) integritySub.textContent = 'Klik "Buat Backup Sekarang"';
      if (sizeEl) sizeEl.textContent = '-';
      if (encSub) {
        encSub.textContent = data?.encryptionConfigured
          ? 'Enkripsi AES-256 aktif'
          : 'Arsip .tar.gz standar';
      }
      if (b2El) b2El.textContent = data?.b2Configured ? 'SIAP' : 'OFF';
      if (b2Sub) {
        b2Sub.textContent = data?.b2Configured
          ? 'Bucket B2 siap menerima upload'
          : 'Hanya backup lokal / cron VPS';
      }
      if (contentsEl) contentsEl.textContent = '-';
      if (contentsSub) contentsSub.textContent = 'DB, GPX, Uploads, Proofs';
      if (lastTimeEl) lastTimeEl.textContent = 'Belum ada backup dari panel. Klik "Buat Backup Sekarang" untuk membuat snapshot.';
      if (shaEl) shaEl.textContent = '-';
      return;
    }

    if (badge) {
      if (latest.integrityOk) {
        badge.className = 'diagnostic-badge status-ready';
        badge.textContent = 'TERVERIFIKASI (0 ERROR)';
      } else {
        badge.className = 'diagnostic-badge status-warn';
        badge.textContent = 'PERLU PERHATIAN';
      }
    }

    if (integrityEl) integrityEl.textContent = latest.integrityOk ? 'OK (WAL)' : 'GAGAL';
    if (integritySub) integritySub.textContent = 'PRAGMA integrity_check lolos';
    if (sizeEl) sizeEl.textContent = formatBackupBytes(latest.sizeBytes);
    if (encSub) {
      encSub.textContent = latest.encrypted
        ? 'Terenkripsi AES-256 (.enc)'
        : 'Arsip terkompresi (.tar.gz)';
    }

    if (b2El) {
      if (latest.b2Uploaded) {
        b2El.textContent = 'TERUNGGAH';
      } else if (latest.b2Error) {
        b2El.textContent = 'GAGAL UPLOAD';
      } else {
        b2El.textContent = data?.b2Configured ? 'SIAP' : 'LOKAL';
      }
    }
    if (b2Sub) {
      if (latest.b2Uploaded) {
        b2Sub.textContent = `Bucket: ${latest.b2Bucket || 'Backblaze B2'}`;
      } else if (latest.b2Error) {
        b2Sub.textContent = latest.b2Error;
      } else {
        b2Sub.textContent = data?.b2Configured
          ? 'Klik Buat Backup untuk unggah ke B2'
          : 'Isi B2_KEY_ID di .env untuk upload panel';
      }
    }

    const c = latest.counts || {};
    if (contentsEl) {
      contentsEl.textContent = `${Number(c.events || 0)} Event · ${Number(c.riders || 0)} Rider`;
    }
    if (contentsSub) {
      const assets = Number(c.dataAssetFiles || 0) + Number(c.gpxFiles || 0) + Number(c.uploadFiles || 0);
      contentsSub.textContent = `${assets} berkas GPX, Upload, dan Bukti`;
    }

    if (lastTimeEl) {
      lastTimeEl.textContent = `${formatBackupTimeWib(latest.createdAt)} (${latest.filename})`;
    }
    if (shaEl) {
      shaEl.textContent = latest.sha256 ? `${latest.sha256.slice(0, 16)}...` : '-';
      shaEl.title = latest.sha256 || '';
    }
  }

  async function fetchBackupStatus() {
    if (window._isLoggingOut) return;
    if (!sessionStorage.getItem('adminUser') || window.location.pathname === '/winata') return;
    try {
      const res = await fetch('/api/admin/backups/status', { credentials: 'include' });
      if (window._isLoggingOut) return;
      if (!res.ok) {
        const badge = document.getElementById('backupStatusBadge');
        const lastTimeEl = document.getElementById('backupLastTimeText');
        if (badge) {
          badge.className = 'diagnostic-badge status-warn';
          badge.textContent = 'GAGAL MEMUAT';
        }
        if (lastTimeEl) lastTimeEl.textContent = `Gagal membaca status backup (HTTP ${res.status}). Muat ulang halaman.`;
        return;
      }
      const data = await res.json();
      if (data && data.success) {
        applyBackupStatusToUi(data);
      }
    } catch (e) {
      const badge = document.getElementById('backupStatusBadge');
      const lastTimeEl = document.getElementById('backupLastTimeText');
      if (badge) {
        badge.className = 'diagnostic-badge status-warn';
        badge.textContent = 'KONEKSI TERPUTUS';
      }
      if (lastTimeEl) lastTimeEl.textContent = 'Tidak dapat terhubung ke server untuk memeriksa status backup.';
    }
  }

  fetchBackupStatus();

  const btnRunBackup = document.getElementById('btnRunBackup');
  const btnRunBackupLabel = document.getElementById('btnRunBackupLabel');
  if (btnRunBackup) {
    btnRunBackup.addEventListener('click', async () => {
      if (btnRunBackup.disabled) return;
      const badge = document.getElementById('backupStatusBadge');
      btnRunBackup.disabled = true;
      btnRunBackup.setAttribute('aria-disabled', 'true');
      if (btnRunBackupLabel) btnRunBackupLabel.textContent = 'Membuat Snapshot...';
      if (badge) {
        badge.className = 'diagnostic-badge status-idle';
        badge.textContent = 'MEMBUAT SNAPSHOT...';
      }

      try {
        const res = await fetch('/api/admin/backups/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include'
        });
        const data = await res.json();
        if (res.ok && data.success) {
          applyBackupStatusToUi(data);
          const b2Msg = data.backup?.b2Uploaded ? ' dan diunggah ke Backblaze B2' : '';
          showToast(`Backup terverifikasi selesai${b2Msg}.`, 'success');
        } else {
          showToast(data.error || 'Gagal membuat backup.', 'error');
          await fetchBackupStatus();
        }
      } catch (err) {
        showToast('Koneksi terputus saat membuat backup.', 'error');
        await fetchBackupStatus();
      } finally {
        btnRunBackup.disabled = false;
        btnRunBackup.setAttribute('aria-disabled', 'false');
        if (btnRunBackupLabel) btnRunBackupLabel.textContent = 'Buat Backup Sekarang';
      }
    });
  }

  const btnDownloadBackup = document.getElementById('btnDownloadBackup');
  if (btnDownloadBackup) {
    btnDownloadBackup.addEventListener('click', () => {
      if (!latestPanelBackupFilename || btnDownloadBackup.disabled) return;
      const link = document.createElement('a');
      link.href = `/api/admin/backups/download/${encodeURIComponent(latestPanelBackupFilename)}`;
      link.download = latestPanelBackupFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    });
  }

  // Register cleanup when navigating away from dashboard
  if (typeof Router !== 'undefined' && typeof Router.onUnmount === 'function') {
    Router.onUnmount(() => {
      stopAdminBackgroundTasks();
    });
  }

  window.addEventListener('popstate', () => {
    stopAdminBackgroundTasks();
  }, { once: true });

  try {
    const events = await fetch('/api/events', { credentials: 'include' }).then(r => r.json());
    const grid   = document.getElementById('eventsGrid');

    if (!Array.isArray(events) || !events.length) {
      grid.innerHTML = `
        <div class="card" style="text-align:center;padding:40px;grid-column:1/-1">
          <p style="color:var(--text-secondary);margin-bottom:16px">Belum ada event. Buat event pertama Anda!</p>
          <button class="btn btn-primary" onclick="Router.navigate('/winata/events/new')">+ Buat Event</button>
        </div>
      `;
      return;
    }

    const activeEvents = events.filter(e => e.active);
    const activeRidersCount = activeEvents.reduce((acc, ev) => acc + (Number(ev.rider_count) || 0), 0);
    const indicator = document.getElementById('activeRidersIndicator');
    applyActiveRidersIndicator(indicator, activeEvents.length, activeRidersCount);

    grid.innerHTML = events.map(ev => `
      <div class="event-card" data-event-id="${ev.id}" data-event-active="${ev.active ? '1' : '0'}" data-rider-count="${Number(ev.rider_count) || 0}">
        <div>
          <div class="event-card-header">
            <h3 title="${escapeHtml(ev.name)}">${escapeHtml(ev.name)}</h3>
            <span class="badge ${ev.active ? 'badge-active' : 'badge-finished'}">${ev.active ? '● AKTIF' : 'SELESAI'}</span>
          </div>
          <div class="event-meta">
            <div class="event-meta-row">
              <span>Tanggal:</span>
              <strong style="color:#0D1117">${escapeHtml(ev.date)}</strong>
            </div>
            <div class="event-meta-row">
              <span>Lintasan:</span>
              <strong style="color:${ev.gpx_path ? '#047857' : '#D97706'}">${ev.gpx_path ? '✓ GPX Terpasang' : 'Belum Ada GPX'}</strong>
            </div>
            <div class="event-meta-row">
              <span>Akses Rider:</span>
              <strong style="color:${ev.access_pin_required ? '#B91C1C' : '#047857'}">${ev.access_pin_required ? 'PIN Aktif (dibatasi)' : 'Terbuka'}</strong>
            </div>
          </div>
        </div>
        <div class="event-actions">
          <button class="btn btn-primary" style="font-size:12px;padding:7px 14px"
                  onclick="Router.navigate('/winata/events/${ev.id}')">Kelola Event</button>
          <a class="btn btn-outline" style="font-size:12px;padding:7px 14px"
             href="/watch/${ev.id}?admin=1" target="_blank" rel="noopener">Live Map</a>
          <a class="btn btn-outline" style="font-size:12px;padding:7px 14px"
             href="/events/${ev.id}/results" target="_blank" rel="noopener">Hasil &amp; Brevet</a>
          <button type="button" class="btn btn-outline btn-delete-event" style="font-size:12px;padding:7px 12px;color:#DC2626;border-color:#FCA5A5"
                  data-event-id="${ev.id}" data-event-name="${escapeHtml(ev.name)}"
                  title="Hapus Event Ini">Hapus</button>
        </div>
      </div>
    `).join('');
    if (!grid.dataset.deleteBound) {
      grid.dataset.deleteBound = '1';
      grid.addEventListener('click', (e) => {
        const delBtn = e.target.closest('.btn-delete-event');
        if (!delBtn) return;
        confirmDeleteEvent(Number(delBtn.dataset.eventId), delBtn.dataset.eventName || '');
      });
    }
  } catch (err) {
    document.getElementById('eventsGrid').innerHTML =
      `<p style="color:var(--color-red)">Gagal memuat event: ${err.message}</p>`;
  }
}

window.confirmDeleteEvent = async function(id, name) {
  if (!confirm(`Hapus event "${name}"?\nSemua peserta, checkpoint, dan rute GPX akan dihapus permanen.`)) {
    return;
  }
  try {
    const res = await fetch(`/api/events/admin/${id}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('Event berhasil dihapus!', 'success');
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      const deleteBtn = document.querySelector(`.btn-delete-event[data-event-id="${id}"]`);
      const card = deleteBtn ? deleteBtn.closest('.event-card') : null;
      if (card && typeof card.remove === 'function') card.remove();
      updateEventListAfterDelete();
      if (typeof window.scrollTo === 'function') window.scrollTo(scrollX, scrollY);
    } else {
      showToast(data.error || 'Gagal menghapus event', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan saat menghubungi server', 'error');
  }
};
