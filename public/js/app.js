/**
 * CycloPon App Entry Point
 * Registers all routes and initialises the SPA router.
 * Page scripts and CSS are loaded lazily on first navigation.
 */

async function loadPageDeps(scripts, cssList) {
  if (cssList) cssList.forEach(loadCss);
  if (scripts) await loadScripts(scripts);
}

// Capture PWA native install prompt globally so /install can trigger it anytime
window.__deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__deferredInstallPrompt = e;
  window.dispatchEvent(new CustomEvent('cyclopon:pwa-prompt-ready'));
});

document.addEventListener('DOMContentLoaded', () => {

  // ── Landing page ──
  Router.register('/', async () => {
    await loadPageDeps(['/js/lib/gpx-utils.js?v=9', '/js/pages/landing.js?v=132']);
    renderLanding();
  });

  // ── Official Guide & Documentation (embedded tab inside /register) ──
  Router.register('/guide', () => Router.navigate('/register?tab=panduan'));

  Router.register('/panduan', () => Router.navigate('/register?tab=panduan'));

  // ── PWA Install Tutorial Page ──
  Router.register('/install', async () => {
    await loadPageDeps(['/js/pages/install.js?v=16'], ['/css/install.css?v=3']);
    renderInstallPage();
  });

  Router.register('/pwa', () => Router.navigate('/install'));

  // ── Ride Card Studio (event participant verification + server track/GPX -> PNG) ──
  Router.register('/share', async () => {
    await loadPageDeps(
      [
        '/js/lib/card-model.js?v=7',
        '/js/lib/card-map.js?v=2',
        '/js/lib/card-templates.js?v=3',
        '/js/lib/card-renderer.js?v=7',
        '/js/pages/share-card.js?v=20'
      ],
      ['/css/share.css?v=9']
    );
    renderSharePage();
  });

  // ── Public Event Registration & Rider Guide Tabs ──
  Router.register('/register', async (params) => {
    await loadPageDeps(
      ['/js/lib/utils.js?v=79', '/js/libs/qrcode.min.js', '/js/pages/guide.js?v=106', '/js/pages/register.js?v=111'],
      ['/css/register.css?v=94']
    );
    renderRegisterPage(params);
  });

  // ── ALA-ALA ULTRA 2027 Dedicated Registration Form ──
  Router.register('/ala-ala-ultra', async () => {
    await loadPageDeps(
      ['/js/lib/utils.js?v=79', '/js/pages/ala-ultra-register.js?v=34'],
      ['/css/ala-ultra.css?v=18']
    );
    renderAlaUltraRegisterPage();
  });

  // ── Pembelian Jersey Mandiri & Nota Pre-Order ──
  Router.register('/jersey', async () => {
    await loadPageDeps(
      ['/js/lib/utils.js?v=79', '/js/libs/qrcode.min.js', '/js/pages/jersey.js?v=3'],
      ['/css/jersey.css?v=3']
    );
    renderJerseyPage({});
  });

  Router.register('/jersey/nota/:orderCode', async (params) => {
    await loadPageDeps(
      ['/js/lib/utils.js?v=79', '/js/libs/qrcode.min.js', '/js/pages/jersey.js?v=3'],
      ['/css/jersey.css?v=3']
    );
    renderJerseyPage(params);
  });

  Router.register('/ala2-ultra', () => Router.navigate('/ala-ala-ultra'));

  Router.register('/daftar', () => Router.navigate('/register'));

  // ── Rider flow ──
  Router.register('/r/:token', async (params) => {
    const token = params.token;
    if (!token) {
      Router.navigate('/rider');
      return;
    }
    document.getElementById('app').innerHTML = `
      <div style="min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px">
        <div style="display:inline-flex;align-items:center;gap:10px;margin-bottom:16px">
          <img src="/icons/cyclopon-mark.svg" alt="" width="30" height="30" style="display:block;flex-shrink:0">
          <span style="font-family:'Barlow','Plus Jakarta Sans',system-ui,sans-serif;font-size:28px;font-weight:900;letter-spacing:-0.03em;color:#0D1117">CYCLOPON</span>
        </div>
        <h2 style="font-size:20px;font-weight:800;color:var(--text-primary)">Menghubungkan Akun Rider...</h2>
        <p style="color:var(--text-secondary);font-size:14px;margin-top:6px">Memvalidasi akses Magic Link Anda</p>
      </div>
    `;
    try {
      const res = await fetch(`/api/auth/token/${encodeURIComponent(token)}`);
      const data = await res.json();
      if (res.ok && data.success) {
        sessionStorage.setItem('riderConfig', JSON.stringify(data));
        localStorage.setItem('riderConfig', JSON.stringify(data));
        if (data.event && data.event.access_pin) {
          sessionStorage.setItem('event_pin_' + data.event.id, data.event.access_pin);
        }
        showToast(`Selamat datang, ${data.rider.name}!`, 'success');
        Router.navigate('/rider/setup');
      } else {
        showToast(data.error || 'Tautan Magic Link tidak valid.', 'error');
        Router.navigate('/rider');
      }
    } catch {
      showToast('Koneksi bermasalah saat login.', 'error');
      Router.navigate('/rider');
    }
  });

  Router.register('/login', () => Router.navigate('/rider'));

  Router.register('/rider', async () => {
    await loadPageDeps(['/js/pages/rider-login.js?v=95'], ['/css/rider.css?v=99']);
    renderRiderLogin();
  });

  Router.register('/rider/setup', async () => {
    await loadPageDeps(
      ['/js/lib/gps-keeper.js?v=4', '/js/libs/jsqr.min.js', '/js/lib/qr-scanner.js?v=7', '/js/pages/rider-setup.js?v=106'],
      ['/css/rider.css?v=99']
    );
    renderRiderSetup();
  });

  Router.register('/rider/cockpit', async () => {
    await loadPageDeps(
      ['/js/lib/gpx-utils.js?v=9', '/js/lib/utils.js?v=79', '/js/lib/gps-keeper.js?v=4', '/js/libs/jsqr.min.js', '/js/lib/qr-scanner.js?v=7', '/js/pages/rider-cockpit.js?v=120'],
      ['/css/cockpit.css?v=109', '/css/rider.css?v=99']
    );
    renderRiderCockpit();
  });

  Router.register('/cp/:token', async (params) => {
    await loadPageDeps(
      ['/js/lib/qr-scanner.js?v=7', '/js/pages/cp-checkin.js?v=4'],
      ['/css/rider.css?v=99']
    );
    renderCpCheckinPage(params);
  });

  Router.register('/cockpit', () => Router.navigate('/rider/cockpit'));

  // ── Live map (public) ──
  Router.register('/watch/:eventId', async (params) => {
    await loadPageDeps(
      ['/js/lib/gpx-utils.js?v=9', '/js/lib/utils.js?v=79', '/js/lib/live-map-helpers.js?v=4', '/js/pages/live-map.js?v=129'],
      ['/css/map.css?v=100']
    );
    renderLiveMap(params);
  });

  // ── Event Activity & Rider Roster Page (Kuyy.app Style) ──
  Router.register('/events/:id', async (params) => {
    await loadPageDeps(
      ['/js/libs/qrcode.min.js', '/js/pages/event-activity.js?v=99'],
      ['/css/activity.css?v=92']
    );
    renderEventActivity(params);
  });

  Router.register('/activities/:id', async (params) => {
    await loadPageDeps(
      ['/js/libs/qrcode.min.js', '/js/pages/event-activity.js?v=99'],
      ['/css/activity.css?v=92']
    );
    renderEventActivity(params);
  });

  // ── Official Event Results & Brevet Certificate ──
  Router.register('/events/:id/results', async (params) => {
    await loadPageDeps(
      ['/js/lib/utils.js?v=79', '/js/pages/event-results.js?v=101'],
      ['/css/results.css?v=89']
    );
    renderEventResults(params);
  });

  // ── Admin panel (/winata) ──
  Router.register('/winata', async () => {
    await loadPageDeps(
      ['/js/pages/admin-dashboard.js?v=105'],
      ['/css/admin.css?v=105']
    );
    renderAdminLogin();
  });

  Router.register('/winata/dashboard', async () => {
    await loadPageDeps(
      ['/js/pages/admin-dashboard.js?v=105'],
      ['/css/admin.css?v=105']
    );
    renderAdminDashboard();
  });

  Router.register('/winata/sos', async () => {
    await loadPageDeps(
      ['/js/pages/admin-dashboard.js?v=105', '/js/pages/admin-sos.js?v=89'],
      ['/css/admin.css?v=105']
    );
    renderAdminSos();
  });

  Router.register('/winata/event-reports', async (params) => {
    await loadPageDeps(
      ['/js/pages/admin-dashboard.js?v=105', '/js/pages/admin-event-reports.js?v=90'],
      ['/css/admin.css?v=105']
    );
    renderAdminEventReports(params);
  });

  Router.register('/winata/reports', async (params) => {
    Router.navigate('/winata/event-reports');
  });

  Router.register('/winata/logs', async (params) => {
    await loadPageDeps(
      ['/js/pages/admin-dashboard.js?v=105', '/js/pages/admin-logs.js?v=91'],
      ['/css/admin.css?v=105']
    );
    renderAdminLogs(params);
  });

  Router.register('/winata/events/:id', async (params) => {
    await loadPageDeps(
      ['/js/libs/qrcode.min.js', '/js/pages/admin-dashboard.js?v=105', '/js/pages/admin-event.js?v=105'],
      ['/css/admin.css?v=105']
    );
    renderAdminEvent(params);
  });

  Router.register('/winata/ala-ultra', async () => {
    await loadPageDeps(
      ['/js/libs/qrcode.min.js', '/js/pages/admin-dashboard.js?v=105', '/js/pages/admin-ala-ultra.js?v=22'],
      ['/css/admin.css?v=105']
    );
    renderAdminAlaUltra();
  });

  Router.register('/winata/groups', async (params) => {
    await loadPageDeps(
      ['/js/libs/qrcode.min.js', '/js/pages/admin-dashboard.js?v=105', '/js/pages/admin-groups.js?v=1'],
      ['/css/admin.css?v=105']
    );
    renderAdminGroups(params);
  });

  Router.register('/winata/jersey', async () => {
    await loadPageDeps(
      ['/js/pages/admin-dashboard.js?v=105', '/js/pages/admin-jersey.js?v=4'],
      ['/css/admin.css?v=105']
    );
    renderAdminJersey();
  });

  // Init router (resolves current URL)
  Router.init();

  // ── Global Mobile Navigation Drawer Controller ──
  function initMobileNav() {
    const drawer = document.getElementById('mobileNavDrawer');
    if (!drawer) return;

    function openDrawer() {
      drawer.classList.add('is-open');
      drawer.setAttribute('aria-hidden', 'false');
      document.body.classList.add('mobile-drawer-open');
    }

    function closeDrawer() {
      drawer.classList.remove('is-open');
      drawer.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('mobile-drawer-open');
    }

    document.addEventListener('click', (e) => {
      const openBtn = e.target.closest('.mobile-menu-btn');
      if (openBtn) {
        e.preventDefault();
        openDrawer();
        return;
      }

      const closeTrigger = e.target.closest('.mobile-nav-close, .mobile-nav-backdrop, .mobile-nav-item');
      if (closeTrigger && drawer.classList.contains('is-open')) {
        closeDrawer();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawer.classList.contains('is-open')) {
        closeDrawer();
      }
    });

    window.addEventListener('popstate', closeDrawer);
  }
  initMobileNav();

  /**
   * Hidden Race Control access for standalone PWA / desktop without cluttering public nav:
   * 1) Tap logo CYCLOPON 5x quickly (< 650ms gap). First click from sub-pages still returns to /.
   * 2) Keyboard shortcut Ctrl+Shift+A (or Cmd+Shift+A on macOS).
   */
  function initAdminAccessTriggers() {
    let logoTapCount = 0;
    let lastLogoTapAt = 0;

    function openAdminFromTrigger() {
      const drawer = document.getElementById('mobileNavDrawer');
      if (drawer && drawer.classList.contains('is-open')) {
        drawer.classList.remove('is-open');
        drawer.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('mobile-drawer-open');
      }
      Router.navigate('/winata');
    }

    document.addEventListener('click', (e) => {
      if (window.location.pathname.startsWith('/winata')) return;
      const logoEl = e.target.closest('.brand-title, .footer-brand-lockup, .mobile-nav-brand');
      if (!logoEl) return;

      const now = Date.now();
      logoTapCount = (now - lastLogoTapAt <= 650) ? (logoTapCount + 1) : 1;
      lastLogoTapAt = now;

      if (logoTapCount >= 5) {
        logoTapCount = 0;
        lastLogoTapAt = 0;
        e.preventDefault();
        e.stopPropagation();
        openAdminFromTrigger();
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey) return;
      if (String(e.key || '').toLowerCase() !== 'a') return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (window.location.pathname.startsWith('/winata')) return;
      e.preventDefault();
      openAdminFromTrigger();
    });
  }
  initAdminAccessTriggers();
});
