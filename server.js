require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const compression = require('compression');
const db = require('./db/database');
const { enqueuePageView } = require('./lib/traffic-queue');
const { requireEventAccess, getClientIp, hasEventAccess } = require('./lib/event-access');

const app = express();
const PORT = process.env.PORT || 3000;

// Trust reverse proxy (Caddy / Nginx) for accurate IPs and HTTPS detection
app.set('trust proxy', 1);

// Production Security Hardening
app.disable('x-powered-by');
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com https://www.googletagmanager.com https://www.google-analytics.com https://analytics.google.com https://*.google-analytics.com https://*.openstreetmap.org https://*.openstreetmap.fr https://server.arcgisonline.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=()');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Middleware
app.use(compression({
  threshold: 1024
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Route files under /gpx/<eventId>.gpx are event data: guard them before the
// generic static handler so a locked event cannot be bypassed by hitting the
// raw file URL. Only `<digits>.gpx` is intercepted; everything else falls
// through to normal static/404 handling.
app.use('/gpx', requireEventAccess({
  passThroughWhenUnresolved: true,
  resolveEventId: (req) => {
    const match = /^\/(\d+)\.gpx$/i.exec(req.path);
    return match ? match[1] : null;
  }
}), express.static(path.join(__dirname, 'public', 'gpx'), {
  maxAge: 0,
  etag: true,
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-cache');
  }
}));

// Uploaded assets (sponsor logos, jersey photos) are untrusted files: sandbox
// them so a direct visit to an uploaded SVG cannot execute scripts.
app.use('/uploads', express.static(path.join(__dirname, 'public', 'uploads'), {
  maxAge: 0,
  etag: true,
  setHeaders: (res) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}));

app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: 0,
  etag: true,
  setHeaders: (res, filePath) => {
    const normalized = filePath.replace(/\\/g, '/');
    const isVendorLib = normalized.includes('/public/js/libs/');
    const requestedVersion = res.req && res.req.query ? res.req.query.v : null;
    const isVersioned = typeof requestedVersion === 'string' && requestedVersion.trim() !== '';
    const isCssOrJs = /\.(css|js)$/i.test(normalized);
    const isServiceWorker = path.basename(normalized) === 'sw.js';
    if (isCssOrJs && isVersioned && !isServiceWorker) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (
      normalized.endsWith('.html') ||
      isServiceWorker ||
      (!isVendorLib && /\.(css|js|gpx)$/i.test(normalized))
    ) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (/\.(js|svg|png|jpg|jpeg|gif|webp|woff2|woff|ttf|ico)$/i.test(normalized)) {
      res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
    }
  }
}));

// Lightweight Page Views & Traffic Tracker Middleware (Buffered In-Memory)
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.includes('.')) {
    try {
      const clientIp = getClientIp(req);
      const ipHash = crypto.createHash('sha256').update(clientIp).digest('hex').substring(0, 16);
      const userAgent = (req.headers['user-agent'] || '').substring(0, 150);

      let eventId = null;
      const watchMatch = req.path.match(/^\/watch\/(\d+)/);
      const eventMatch = req.path.match(/^\/events\/(\d+)/);
      if (watchMatch) eventId = Number(watchMatch[1]);
      else if (eventMatch) eventId = Number(eventMatch[1]);

      enqueuePageView({
        path: req.path,
        event_id: eventId,
        ip_hash: ipHash,
        user_agent: userAgent
      });
    } catch (err) {
      // Silent error handling to avoid disrupting traffic
    }
  }
  next();
});

// Ensure directories exist
['data', 'data/ala-ultra-proofs', 'data/jersey-proofs', 'public/gpx', 'public/uploads/sponsors', 'public/uploads/jersey'].forEach(dir => {
  const fullPath = path.join(__dirname, dir);
  if (!fs.existsSync(fullPath)) fs.mkdirSync(fullPath, { recursive: true });
});

// Routes
const authRoutes = require('./routes/auth');
const eventRoutes = require('./routes/events');
const riderRoutes = require('./routes/riders');
const alertRoutes = require('./routes/alerts');
const checkpointRoutes = require('./routes/checkpoints');
const historyRoutes = require('./routes/history');
const resultsRoutes = require('./routes/results');
const adminMetricsRoutes = require('./routes/admin-metrics');
const adminReportsRoutes = require('./routes/admin-reports');
const adminBackupsRoutes = require('./routes/admin-backups');
const osmandRoutes = require('./routes/osmand');
const ogRoutes = require('./routes/og');
const alaUltraRoutes = require('./routes/ala-ultra');
const jerseyRoutes = require('./routes/jersey');
const communityGroupRoutes = require('./routes/community-groups');
const {
  getOgData,
  getOgMetadata,
  getHomeOgData,
  getHomeOgMetadata,
  injectOgMeta
} = require('./lib/og-infograph');

// Mount public GPS telemetry endpoints before any generic /api middlewares
app.use('/api/osmand', osmandRoutes);
app.use('/osmand', osmandRoutes);

app.use('/api/auth', authRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/admin/riders', riderRoutes);
app.use('/api/ala-ultra', alaUltraRoutes.publicRouter);
app.use('/api/admin/ala-ultra', alaUltraRoutes.adminRouter);
app.use('/api/jersey', jerseyRoutes.publicRouter);
app.use('/api/admin/jersey', jerseyRoutes.adminRouter);
app.use('/api/community-groups', communityGroupRoutes.publicRouter);
app.use('/api/admin/community-groups', communityGroupRoutes.adminRouter);
app.use('/api', alertRoutes);
app.use('/api', checkpointRoutes);
app.use('/api', historyRoutes);
app.use('/api', resultsRoutes);
app.use('/api/admin/metrics', adminMetricsRoutes);
app.use('/api/admin/reports', adminReportsRoutes);
app.use('/api/admin/backups', adminBackupsRoutes);
app.use('/api/og', ogRoutes);

// Health check
app.get('/api/health', (req, res) => {
  const { checkDatabase } = require('./lib/health-check');
  const ok = checkDatabase(db.db);
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'error',
    db: ok ? 'ok' : 'error',
    time: new Date().toISOString(),
    uptimeSec: Math.floor(process.uptime())
  });
});

let indexHtmlCache = null;
function getCachedIndexHtml() {
  if (!indexHtmlCache || process.env.NODE_ENV !== 'production') {
    indexHtmlCache = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  }
  return indexHtmlCache;
}

// SPA fallback: serve index.html with dynamic Open Graph tags for home, watch & event links
app.use((req, res, next) => {
  if (!req.path.startsWith('/api')) {
    if (req.path === '/admin' || req.path.startsWith('/admin/')) {
      return res.status(404).type('text/plain').send('Not Found');
    }
    const host = req.get('x-forwarded-host') || req.get('host') || 'cyclopon.my.id';
    const protocol = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';

    // 1. Root Domain Share (e.g. cyclopon.my.id or /)
    if (req.path === '/' || req.path === '') {
      try {
        const homeData = getHomeOgData();
        const meta = getHomeOgMetadata(homeData, host, protocol);
        const html = injectOgMeta(getCachedIndexHtml(), meta);
        res.set('Cache-Control', 'no-cache');
        return res.status(200).type('html').send(html);
      } catch (err) {
        // Fallback to static index.html on error
      }
    }

    // 2. Watch or Event Link Share (e.g. /watch/798 or /events/798?bib=...)
    const watchMatch = req.path.match(/^\/(?:watch|events)\/(\d+)/);
    if (watchMatch) {
      const eventId = Number(watchMatch[1]);
      const bib = req.query.bib || req.query.rider || null;
      try {
        const eventRow = db.getEventById.get(eventId);
        const allowProtected = eventRow ? hasEventAccess(req, eventRow) : false;
        const ogData = getOgData(eventId, bib, { allowProtected });
        if (ogData && ogData.event) {
          const meta = getOgMetadata(ogData, host, protocol);
          const html = injectOgMeta(getCachedIndexHtml(), meta);
          res.set('Cache-Control', 'no-cache');
          return res.status(200).type('html').send(html);
        }
      } catch (err) {
        // Fallback to static index.html on error
      }
    }

    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  } else {
    next();
  }
});

// 404 handler for unmatched /api routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan' });
});

// Centralized Express error handler
app.use((err, req, res, _next) => {
  let status = err.status || err.statusCode || 500;
  if (err.name === 'MulterError') {
    status = 400;
  }
  if (process.env.NODE_ENV !== 'test') {
    console.error(`[Server Error] ${req.method} ${req.path}:`, err.message || err);
  }
  // Only expose messages for client errors (validation, not found, etc.).
  // Unexpected 5xx details stay in the server log.
  res.status(status).json({
    error: status < 500
      ? (err.message || 'Permintaan tidak valid')
      : 'Terjadi kesalahan internal pada server'
  });
});

// Create HTTP server (needed for WebSocket proxy)
const httpServer = http.createServer(app);

// Setup Traccar WebSocket proxy
const { setupTraccarWsProxy } = require('./lib/traccar-ws-proxy');
setupTraccarWsProxy(httpServer);

if (require.main === module) {
  if (process.env.NODE_ENV === 'production') {
    const { validateProductionConfig } = require('./lib/runtime-config');
    const { errors, warnings } = validateProductionConfig(process.env);
    warnings.forEach(w => console.warn(`[Runtime Config] ${w}`));
    if (errors.length) {
      errors.forEach(e => console.error(`[Runtime Config] ${e}`));
      process.exit(1);
    }
  }

  httpServer.listen(PORT, () => {
    console.log(`CycloPon server running on http://localhost:${PORT}`);
  });

  const handleShutdown = (signal) => {
    console.log(`[Server] Menerima sinyal ${signal}, menjalankan graceful shutdown...`);

    // 1. Flush and stop traffic queue
    try {
      const { stopQueue } = require('./lib/traffic-queue');
      if (typeof stopQueue === 'function') stopQueue();
    } catch (e) {}

    // 2. Close WS proxy upstream & clients
    try {
      const { closeUpstream } = require('./lib/traccar-ws-proxy');
      if (typeof closeUpstream === 'function') closeUpstream();
    } catch (e) {}

    // 3. Close HTTP server
    httpServer.close(() => {
      console.log('[Server] HTTP server tertutup.');
      try {
        db.db.close();
        console.log('[Server] Database SQLite tertutup dengan aman.');
      } catch (e) {}
      process.exit(0);
    });

    // Force exit if shutdown hangs over 5s
    setTimeout(() => {
      console.error('[Server] Graceful shutdown timeout, mematikan paksa.');
      process.exit(1);
    }, 5000).unref();
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
}

module.exports = app;
module.exports.httpServer = httpServer;

