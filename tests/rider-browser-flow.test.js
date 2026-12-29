const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('Browser rider login routes through Rider Hub before tracking setup', async (t) => {
  await t.test('rider login and existing session redirect to /rider/setup', () => {
    const loginJs = readRel('public/js/pages/rider-login.js');
    assert.match(loginJs, /Router\.navigate\('\/rider\/setup'\)/);
    assert.equal(loginJs.includes("Router.navigate('/rider/cockpit')"), false);
  });

  await t.test('magic link success redirects to /rider/setup', () => {
    const appJs = readRel('public/js/app.js');
    const start = appJs.indexOf("Router.register('/r/:token'");
    const end = appJs.indexOf("Router.register('/login'", start);
    assert.ok(start > -1 && end > start, 'magic link route must exist');
    const magicLinkBlock = appJs.slice(start, end);
    assert.match(magicLinkBlock, /Router\.navigate\('\/rider\/setup'\)/);
    assert.equal(magicLinkBlock.includes("Router.navigate('/rider/cockpit')"), false);
  });
});

test('Browser cockpit does not upload telemetry automatically', async (t) => {
  const cockpitJs = readRel('public/js/pages/rider-cockpit.js');

  await t.test('browser geolocation branch only updates the local HUD', () => {
    const start = cockpitJs.indexOf("} else if ('geolocation' in navigator) {");
    const end = cockpitJs.indexOf('// Initial update:', start);
    assert.ok(start > -1 && end > start, 'browser geolocation branch must exist');
    const browserBranch = cockpitJs.slice(start, end);
    assert.match(browserBranch, /navigator\.geolocation\.watchPosition/);
    assert.match(browserBranch, /updateTelemetry\(/);
    assert.equal(browserBranch.includes('fetch('), false);
    assert.equal(browserBranch.includes('/history'), false);
  });

  await t.test('cockpit never posts positions to history endpoint', () => {
    assert.equal(/\/api\/events\/\$\{event\.id\}\/history/.test(cockpitJs), false);
  });
});

test('Guide describes Cockpit as HUD and Traccar Client as tracker', () => {
  const guideJs = readRel('public/js/pages/guide.js');
  assert.match(guideJs, /PELACAKAN VIA TRACCAR CLIENT/);
  assert.equal(guideJs.includes('Mode Kantong Jersey'), false);
  assert.match(guideJs, /Pengiriman posisi ke Live Map dilakukan <strong>Traccar Client<\/strong>/);
});
