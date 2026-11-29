const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');

const {
  resolveGa4Config,
  createSignedServiceJwt,
  getGa4Metrics,
  clearGa4Cache
} = require('../lib/ga4-analytics');

describe('GA4 Analytics Data API Helper & Admin Endpoint', () => {
  beforeEach(() => {
    clearGa4Cache();
  });

  test('resolveGa4Config reports unconfigured cleanly when env vars are missing', () => {
    const res = resolveGa4Config({}, 'C:\\nonexistent-dir');
    assert.equal(res.configured, false);
    assert.match(res.reason, /GA4_PROPERTY_ID/);
  });

  test('resolveGa4Config rejects non-numeric Measurement ID passed as Property ID', () => {
    const res = resolveGa4Config({
      GA4_PROPERTY_ID: 'G-DW7YTBX633',
      GA4_CLIENT_EMAIL: 'reader@test.iam.gserviceaccount.com',
      GA4_PRIVATE_KEY: 'key'
    });
    assert.equal(res.configured, false);
    assert.match(res.reason, /angka/);
  });

  test('createSignedServiceJwt generates valid RS256 signed JWT', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });

    const jwt = createSignedServiceJwt('reader@test.iam.gserviceaccount.com', privateKey, 1700000000);
    const parts = jwt.split('.');
    assert.equal(parts.length, 3);

    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    assert.equal(payload.iss, 'reader@test.iam.gserviceaccount.com');
    assert.equal(payload.iat, 1700000000);
    assert.equal(payload.exp, 1700003600);

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    assert.equal(verifier.verify(publicKey, Buffer.from(parts[2], 'base64url')), true);
  });

  test('getGa4Metrics exchanges JWT for token, queries GA4 endpoints, and caches results', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });

    let callCount = 0;
    const mockFetch = async (url) => {
      callCount++;
      if (url.includes('oauth2.googleapis.com/token')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: 'mock-access-token', expires_in: 3600 })
        };
      }
      if (url.endsWith(':runRealtimeReport')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            rows: [
              {
                dimensionValues: [{ value: 'CycloPon Live' }],
                metricValues: [{ value: '6' }, { value: '31' }]
              }
            ]
          })
        };
      }
      if (url.endsWith(':runReport')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            rows: [
              {
                dimensionValues: [{ value: '/watch/807' }],
                metricValues: [{ value: '142' }, { value: '58' }, { value: '390' }]
              }
            ]
          })
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const env = {
      GA4_PROPERTY_ID: '987654321',
      GA4_CLIENT_EMAIL: 'cyclopon-reader@cyclopon-analytics.iam.gserviceaccount.com',
      GA4_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n')
    };

    const first = await getGa4Metrics({ env, fetchFn: mockFetch, ttlMs: 60000 });
    assert.equal(first.configured, true);
    assert.equal(first.cached, false);
    assert.equal(first.realtime.activeUsers, 6);
    assert.equal(first.realtime.screenPageViews, 31);
    assert.equal(first.last7Days.activeUsers, 142);
    assert.equal(first.last7Days.topPages[0].path, '/watch/807');
    assert.equal(callCount, 5); // 1 token + 4 GA4 report calls

    // Second call within TTL must hit memory cache without extra HTTP calls
    const second = await getGa4Metrics({ env, fetchFn: mockFetch, ttlMs: 60000 });
    assert.equal(second.cached, true);
    assert.equal(second.realtime.activeUsers, 6);
    assert.equal(callCount, 5);
  });

  test('GET /api/admin/metrics/ga4 requires admin auth and returns unconfigured status gracefully', async () => {
    const adminMetricsRouter = require('../routes/admin-metrics');
    const app = express();
    app.use(cookieParser());
    app.use('/api/admin/metrics', adminMetricsRouter);

    const server = await new Promise(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const unauth = await fetch(`${baseUrl}/api/admin/metrics/ga4`, {
        headers: { 'x-enforce-auth': '1' }
      });
      assert.equal(unauth.status, 401);

      const { generateAdminSession } = require('../lib/admin-auth');
      const { token } = generateAdminSession();
      const authed = await fetch(`${baseUrl}/api/admin/metrics/ga4`, {
        headers: { Authorization: `Bearer ${token}`, 'x-enforce-auth': '1' }
      });
      assert.equal(authed.status, 200);
      const data = await authed.json();
      assert.equal(data.success, true);
      assert.equal(typeof data.configured, 'boolean');
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });
});
