const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadHelpers() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'lib', 'live-map-helpers.js'), 'utf8');
  const sandbox = {
    window: {},
    escapeHtml: (v) => String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;'),
    L: { divIcon: (opts) => opts },
    Date,
    Math,
    Number,
    String,
    parseInt,
    isNaN
  };
  vm.runInNewContext(code, sandbox, { filename: 'live-map-helpers.js' });
  return sandbox.window.LiveMapHelpers;
}

test('live-map display helpers are extracted and loaded before the map page', () => {
  const helpers = loadHelpers();
  for (const name of ['getRiderMarkerMeta', 'createRiderIcon', 'formatTimeAgo', 'getRiderStatus', 'cotDivIcon', 'cotStatusLabel', 'getGradeColor', 'findNearestPointByDist']) {
    assert.equal(typeof helpers[name], 'function', `${name} should be exported`);
  }

  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  const helperIdx = appJs.indexOf('/js/lib/live-map-helpers.js?v=');
  const mapIdx = appJs.indexOf('/js/pages/live-map.js?v=');
  assert.ok(helperIdx > 0, 'app.js should load live-map-helpers');
  assert.ok(mapIdx > helperIdx, 'helpers must load before live-map.js');

  const swJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
  assert.ok(swJs.includes('/js/lib/live-map-helpers.js'));
});

test('marker meta, icon, status, and COT helpers keep expected output', () => {
  const helpers = loadHelpers();

  const riderMeta = helpers.getRiderMarkerMeta({ bib: '007', name: 'Raka', role: 'rider', color: '#00E5FF' });
  assert.equal(riderMeta.label, '#007 Raka');
  assert.equal(riderMeta.isRole, false);

  const sweeperMeta = helpers.getRiderMarkerMeta({ name: 'Doni', role: 'sweeper' });
  assert.equal(sweeperMeta.isRole, true);
  assert.equal(sweeperMeta.roleLabel, 'SWEEPER');

  const status = helpers.getRiderStatus(new Date().toISOString(), 0);
  assert.equal(status.text, 'Online');
  assert.equal(helpers.getRiderStatus(null).text, 'Offline');

  const dnfIcon = helpers.createRiderIcon({ bib: '007', name: 'Raka', role: 'rider' }, false, status, true);
  assert.equal(dnfIcon.className, 'rider-marker-pin');
  assert.match(dnfIcon.html, />DNF</);
  assert.match(dnfIcon.html, /Tertinggal COT Virtual/);

  assert.equal(helpers.cotStatusLabel('MOVING'), 'BERGERAK');
  assert.equal(helpers.cotDivIcon().iconSize[0], 34);
});
