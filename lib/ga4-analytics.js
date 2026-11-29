const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const GA4_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GA4_DATA_API_BASE = 'https://analyticsdata.googleapis.com/v1beta';

const DEFAULT_REPORT_TTL_MS = 60 * 1000;
const TOKEN_REFRESH_BUFFER_MS = 60 * 1000;

let cachedToken = null; // { token, expiresAt, cacheKey }
let cachedMetrics = null; // { data, fetchedAt, cacheKey }

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Resolve GA4 Property ID and Service Account credentials from env or data file.
 * Supports:
 * - GA4_PROPERTY_ID (numeric property ID)
 * - GA4_SERVICE_ACCOUNT_PATH or default data/ga4-service-account.json
 * - GA4_SERVICE_ACCOUNT_JSON (raw JSON string)
 * - GA4_CLIENT_EMAIL + GA4_PRIVATE_KEY
 */
function resolveGa4Config(env = process.env, rootDir = path.join(__dirname, '..')) {
  const propertyId = String(env.GA4_PROPERTY_ID || '').trim();
  if (!propertyId) {
    return { configured: false, reason: 'GA4_PROPERTY_ID belum diatur' };
  }
  if (!/^\d+$/.test(propertyId)) {
    return { configured: false, reason: 'GA4_PROPERTY_ID harus berupa angka (Property ID, bukan G-...)' };
  }

  let clientEmail = String(env.GA4_CLIENT_EMAIL || '').trim();
  let privateKey = String(env.GA4_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  if (!clientEmail || !privateKey) {
    const rawJson = String(env.GA4_SERVICE_ACCOUNT_JSON || '').trim();
    if (rawJson) {
      try {
        const parsed = JSON.parse(rawJson);
        clientEmail = String(parsed.client_email || '').trim();
        privateKey = String(parsed.private_key || '').replace(/\\n/g, '\n').trim();
      } catch {
        return { configured: false, reason: 'Format GA4_SERVICE_ACCOUNT_JSON tidak valid' };
      }
    }
  }

  if (!clientEmail || !privateKey) {
    const candidatePath = env.GA4_SERVICE_ACCOUNT_PATH
      ? path.resolve(rootDir, env.GA4_SERVICE_ACCOUNT_PATH)
      : path.join(rootDir, 'data', 'ga4-service-account.json');
    if (fs.existsSync(candidatePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(candidatePath, 'utf8'));
        clientEmail = String(parsed.client_email || '').trim();
        privateKey = String(parsed.private_key || '').replace(/\\n/g, '\n').trim();
      } catch {
        return { configured: false, reason: 'File JSON Service Account GA4 tidak dapat dibaca' };
      }
    }
  }

  if (!clientEmail || !privateKey) {
    return {
      configured: false,
      reason: 'Kredensial Service Account GA4 (GA4_CLIENT_EMAIL & GA4_PRIVATE_KEY atau data/ga4-service-account.json) belum tersedia'
    };
  }

  return {
    configured: true,
    propertyId,
    clientEmail,
    privateKey
  };
}

function createSignedServiceJwt(clientEmail, privateKey, nowSec = Math.floor(Date.now() / 1000)) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({
    iss: clientEmail,
    scope: GA4_SCOPE,
    aud: OAUTH_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600
  }));

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  return `${signingInput}.${signature}`;
}

async function getAccessToken(config, fetchFn) {
  const now = Date.now();
  const cacheKey = `${config.clientEmail}:${config.propertyId}`;
  if (cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAt - TOKEN_REFRESH_BUFFER_MS > now) {
    return cachedToken.token;
  }

  const assertion = createSignedServiceJwt(config.clientEmail, config.privateKey, Math.floor(now / 1000));
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion
  }).toString();

  const res = await fetchFn(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `Gagal mendapatkan token OAuth Google (${res.status})`);
  }

  const expiresInMs = Math.max(60, Number(json.expires_in || 3600)) * 1000;
  cachedToken = {
    token: json.access_token,
    expiresAt: now + expiresInMs,
    cacheKey
  };
  return cachedToken.token;
}

async function callGa4Endpoint(endpoint, token, payload, fetchFn) {
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = json.error && json.error.message ? json.error.message : `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return json;
}

function parseMetricRow(row, metricIndex = 0) {
  if (!row || !Array.isArray(row.metricValues) || !row.metricValues[metricIndex]) return 0;
  return Number(row.metricValues[metricIndex].value) || 0;
}

/**
 * Fetch cached GA4 realtime + 7-day summary for the Admin Dashboard.
 */
async function getGa4Metrics(options = {}) {
  const env = options.env || process.env;
  const rootDir = options.rootDir;
  const fetchFn = options.fetchFn || (typeof fetch === 'function' ? fetch : require('node-fetch'));
  const ttlMs = options.ttlMs != null ? Number(options.ttlMs) : DEFAULT_REPORT_TTL_MS;
  const forceRefresh = !!options.forceRefresh;

  const config = resolveGa4Config(env, rootDir);
  if (!config.configured) {
    return {
      configured: false,
      measurementId: 'G-DW7YTBX633',
      reason: config.reason
    };
  }

  const cacheKey = `${config.propertyId}:${config.clientEmail}`;
  const now = Date.now();
  if (!forceRefresh && cachedMetrics && cachedMetrics.cacheKey === cacheKey && (now - cachedMetrics.fetchedAt) < ttlMs) {
    return { ...cachedMetrics.data, cached: true };
  }

  const token = await getAccessToken(config, fetchFn);
  const propBase = `${GA4_DATA_API_BASE}/properties/${config.propertyId}`;

  const [rtTotals, rtScreens, weekTotals, weekTopPages] = await Promise.all([
    callGa4Endpoint(`${propBase}:runRealtimeReport`, token, {
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }]
    }, fetchFn),
    callGa4Endpoint(`${propBase}:runRealtimeReport`, token, {
      dimensions: [{ name: 'unifiedScreenName' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
      limit: 5
    }, fetchFn),
    callGa4Endpoint(`${propBase}:runReport`, token, {
      dateRanges: [{ startDate: '6daysAgo', endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }]
    }, fetchFn),
    callGa4Endpoint(`${propBase}:runReport`, token, {
      dateRanges: [{ startDate: '6daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'pagePath' }],
      metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }],
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
      limit: 6
    }, fetchFn)
  ]);

  const rtRow = Array.isArray(rtTotals.rows) ? rtTotals.rows[0] : null;
  const wkRow = Array.isArray(weekTotals.rows) ? weekTotals.rows[0] : null;

  const result = {
    configured: true,
    propertyId: config.propertyId,
    measurementId: 'G-DW7YTBX633',
    fetchedAt: new Date(now).toISOString(),
    cached: false,
    realtime: {
      activeUsers: parseMetricRow(rtRow, 0),
      screenPageViews: parseMetricRow(rtRow, 1),
      topScreens: (rtScreens.rows || []).map(r => ({
        title: (r.dimensionValues && r.dimensionValues[0] && r.dimensionValues[0].value) || '(tanpa judul)',
        activeUsers: parseMetricRow(r, 0),
        views: parseMetricRow(r, 1)
      }))
    },
    last7Days: {
      activeUsers: parseMetricRow(wkRow, 0),
      sessions: parseMetricRow(wkRow, 1),
      screenPageViews: parseMetricRow(wkRow, 2),
      topPages: (weekTopPages.rows || []).map(r => ({
        path: (r.dimensionValues && r.dimensionValues[0] && r.dimensionValues[0].value) || '/',
        views: parseMetricRow(r, 0),
        activeUsers: parseMetricRow(r, 1)
      }))
    }
  };

  cachedMetrics = { data: result, fetchedAt: now, cacheKey };
  return result;
}

function clearGa4Cache() {
  cachedToken = null;
  cachedMetrics = null;
}

module.exports = {
  resolveGa4Config,
  createSignedServiceJwt,
  getGa4Metrics,
  clearGa4Cache
};
