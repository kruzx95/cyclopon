/**
 * Minimal client-side router for CycloPon SPA
 * Supports parameterized paths like /watch/:eventId
 */
const Router = {
  routes: {},
  _unmountCallbacks: [],
  _gaTimer: null,
  _lastGaPath: null,

  _trackPageView(cleanPath, rawPath) {
    if (typeof window.gtag !== 'function' || !window.__cycloponGaId) return;
    if (cleanPath === '/winata' || cleanPath.startsWith('/winata/') || cleanPath.startsWith('/r/')) {
      return;
    }

    const searchStr = rawPath.includes('?')
      ? rawPath.split('?')[1].split('#')[0]
      : (window.location.search ? window.location.search.slice(1) : '');
    const qs = new URLSearchParams(searchStr);
    qs.delete('pin');
    qs.delete('event_pin');
    qs.delete('token');
    const safeQuery = qs.toString();
    const pagePath = safeQuery ? `${cleanPath}?${safeQuery}` : cleanPath;

    if (this._gaTimer) clearTimeout(this._gaTimer);
    this._gaTimer = setTimeout(() => {
      if (this._lastGaPath === pagePath) return;
      this._lastGaPath = pagePath;
      window.gtag('event', 'page_view', {
        send_to: window.__cycloponGaId,
        page_title: document.title,
        page_path: pagePath,
        page_location: `${window.location.origin}${pagePath}`
      });
    }, 150);
  },

  register(path, handler) {
    this.routes[path] = handler;
  },

  onUnmount(callback) {
    if (typeof callback === 'function') {
      this._unmountCallbacks.push(callback);
    }
  },

  teardown() {
    while (this._unmountCallbacks.length > 0) {
      const cb = this._unmountCallbacks.pop();
      try {
        cb();
      } catch (err) {
        console.warn('[Router] unmount error:', err);
      }
    }
  },

  navigate(path, force = false) {
    const currentFull = window.location.pathname + window.location.search;
    if (!force && path === currentFull) {
      return;
    }
    window.history.pushState({}, '', path);
    this.resolve(path);
  },

  resolve(path) {
    // Strip query string and hash fragment for matching
    const cleanPath = path.split('?')[0].split('#')[0];

    // Run registered unmount hooks from previous page
    this.teardown();

    // Clean up cockpit state and document classes when navigating away
    if (cleanPath !== '/rider/cockpit' && cleanPath !== '/cockpit') {
      if (typeof window.teardownRiderCockpit === 'function') {
        try {
          window.teardownRiderCockpit();
        } catch (e) {
          console.warn('[Router] Error during cockpit teardown:', e);
        }
      }
      document.body.classList.remove('cockpit-active', 'night-mode');
    }

    for (const [pattern, handler] of Object.entries(this.routes)) {
      const regex = new RegExp('^' + pattern.replace(/:([^/]+)/g, '([^/]+)') + '$');
      const match = cleanPath.match(regex);
      if (match) {
        const paramNames = [...pattern.matchAll(/:([^/]+)/g)].map(m => m[1]);
        const params = {};
        paramNames.forEach((name, i) => { params[name] = match[i + 1]; });

        // Parse query string (e.g. ?bib=001)
        const searchStr = path.includes('?') ? path.split('?')[1] : (window.location.search ? window.location.search.slice(1) : '');
        params.query = {};
        if (searchStr) {
          new URLSearchParams(searchStr).forEach((val, key) => { params.query[key] = val; });
        }

        handler(params);
        this._trackPageView(cleanPath, path);
        return;
      }
    }

    // 404 fallback
    document.getElementById('app').innerHTML = `
      <div style="min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:40px;">
        <div style="font-family:var(--font-mono);font-size:48px;font-weight:800;color:#8B949E;margin-bottom:12px;letter-spacing:0.04em">404</div>
        <h1 style="font-size:24px;font-weight:700;margin-bottom:8px">Halaman tidak ditemukan</h1>
        <p style="color:#8B949E;margin-bottom:24px">Path: ${typeof escapeHtml === 'function' ? escapeHtml(cleanPath) : String(cleanPath).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
        <a href="/" data-link style="color:var(--color-yellow);text-decoration:none;font-weight:700">← Kembali ke beranda</a>
      </div>
    `;
  },

  init() {
    window.addEventListener('popstate', () => this.resolve(window.location.pathname));

    // Intercept all data-link anchors for SPA navigation
    document.addEventListener('click', e => {
      const a = e.target.closest('a[data-link]');
      if (a) {
        e.preventDefault();
        const href = a.getAttribute('href');
        if (href) this.navigate(href);
      }
    });

    this.resolve(window.location.pathname);
  }
};
