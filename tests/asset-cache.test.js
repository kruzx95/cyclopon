const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db/database');
const rootDir = path.join(__dirname, '..');
const app = require('../server');

test('HTTP cache policy for versioned assets', async (t) => {
  let server;
  let baseUrl;
  let testEventId;
  let tempGpxPath;

  await t.test('setup server and temporary event GPX', async () => {
    const event = db.createEvent.run({ name: `Asset Cache Test ${Date.now()}`, date: '2026-12-30' });
    testEventId = Number(event.lastInsertRowid);
    const gpxDir = path.join(__dirname, '..', 'public', 'gpx');
    fs.mkdirSync(gpxDir, { recursive: true });
    tempGpxPath = path.join(gpxDir, `${testEventId}.gpx`);
    fs.writeFileSync(tempGpxPath, '<?xml version="1.0"?><gpx version="1.1"><trk><trkseg></trkseg></trk></gpx>');

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  await t.test('versioned JS and CSS are immutable', async () => {
    const [jsRes, cssRes, vendorRes] = await Promise.all([
      fetch(`${baseUrl}/js/app.js?v=192`),
      fetch(`${baseUrl}/css/global.css?v=124`),
      fetch(`${baseUrl}/js/libs/qrcode.min.js?v=1`)
    ]);
    assert.equal(jsRes.status, 200);
    assert.equal(cssRes.status, 200);
    assert.equal(vendorRes.status, 200);
    for (const res of [jsRes, cssRes, vendorRes]) {
      assert.match(res.headers.get('cache-control') || '', /max-age=31536000/);
      assert.match(res.headers.get('cache-control') || '', /immutable/);
    }
  });

  await t.test('unversioned assets, SW, HTML, and GPX stay no-cache', async () => {
    const [jsRes, cssRes, swRes, htmlRes, gpxRes] = await Promise.all([
      fetch(`${baseUrl}/js/app.js`),
      fetch(`${baseUrl}/css/global.css`),
      fetch(`${baseUrl}/sw.js`),
      fetch(`${baseUrl}/`),
      fetch(`${baseUrl}/gpx/${testEventId}.gpx`)
    ]);
    assert.equal(jsRes.status, 200);
    assert.equal(cssRes.status, 200);
    assert.equal(swRes.status, 200);
    assert.equal(htmlRes.status, 200);
    assert.equal(gpxRes.status, 200);
    assert.equal(jsRes.headers.get('cache-control'), 'no-cache');
    assert.equal(cssRes.headers.get('cache-control'), 'no-cache');
    assert.equal(swRes.headers.get('cache-control'), 'no-cache');
    assert.equal(htmlRes.headers.get('cache-control'), 'no-cache');
    assert.equal(gpxRes.headers.get('cache-control'), 'no-cache');
  });

  await t.test('self-hosted Leaflet assets exist and CSP has no unpkg', async () => {
    const leafletRes = await fetch(`${baseUrl}/js/libs/leaflet/leaflet.js?v=1`);
    assert.equal(leafletRes.status, 200);
    assert.match(await leafletRes.text(), /Leaflet/);
    for (const p of [
      '/js/libs/leaflet/leaflet.css?v=1',
      '/js/libs/leaflet/images/marker-icon.png',
      '/js/libs/leaflet/images/marker-shadow.png',
      '/js/libs/leaflet.markercluster/leaflet.markercluster.js?v=1',
      '/js/libs/leaflet.markercluster/MarkerCluster.css?v=1',
      '/js/libs/leaflet.markercluster/MarkerCluster.Default.css?v=1'
    ]) {
      assert.equal((await fetch(`${baseUrl}${p}`)).status, 200, p);
    }
    const csp = (await fetch(`${baseUrl}/api/health`)).headers.get('content-security-policy') || '';
    assert.equal(csp.includes('unpkg.com'), false);
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'live-map.js'), 'utf8');
    assert.equal(src.includes('unpkg.com'), false);
  });

  await t.test('no application JS loads assets from unpkg', () => {
    const jsRoot = path.join(__dirname, '..', 'public', 'js');
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'libs') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith('.js')) files.push(full);
      }
    };
    walk(jsRoot);
    assert.ok(files.length > 0);
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      assert.equal(text.includes('unpkg.com'), false, `unexpected unpkg dependency in ${path.relative(rootDir, file)}`);
    }
  });

  await t.test('teardown', async () => {
    if (testEventId) db.db.prepare('DELETE FROM events WHERE id = ?').run(testEventId);
    if (tempGpxPath) {
      try { fs.unlinkSync(tempGpxPath); } catch {}
    }
    if (server) await new Promise(resolve => server.close(resolve));
  });
});
