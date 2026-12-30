const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('live map glides rider markers over the configured fix interval', () => {
  const src = read('public/js/pages/live-map.js');
  const helpers = read('public/js/lib/live-map-helpers.js');
  const css = read('public/css/map.css');

  assert.match(helpers, /class="rider-marker-glide"/);
  assert.match(src, /function animateMarkerToTarget\s*\(/);
  assert.match(src, /function cancelAllMarkerGlides\s*\(/);
  assert.match(src, /computeMarkerGlideDuration\(/);
  assert.match(src, /glideEl\.animate\(/);
  assert.match(src, /map\.on\('zoomstart', cancelAllMarkerGlides\)/);
  assert.match(src, /lastFixTimeMs/);
  assert.match(src, /lastMarkerLatLng/);
  assert.match(css, /\.rider-marker-glide/);
});
