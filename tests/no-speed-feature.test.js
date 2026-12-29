const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Rider speed feature is absent from Android Rider Hub and browser UI', () => {
  const layout = read('mobile-android/app/src/main/res/layout/activity_main.xml');
  assert.equal(/KECEPATAN|tvMetricSpeed/.test(layout), false);

  const mainActivity = read('mobile-android/app/src/main/java/id/my/cyclopon/rider/MainActivity.kt');
  assert.equal(/tvMetricSpeed|getLastSpeedKmh|km\/j/.test(mainActivity), false);

  const prefs = read('mobile-android/app/src/main/java/id/my/cyclopon/rider/TrackingPrefs.kt');
  assert.equal(/KEY_LAST_SPEED_KMH|getLastSpeedKmh|setLastSpeedKmh/.test(prefs), false);

  const service = read('mobile-android/app/src/main/java/id/my/cyclopon/rider/TrackingService.kt');
  assert.equal(/speedMps|setLastSpeedKmh|"speed"/.test(service), false);

  const queueDb = read('mobile-android/app/src/main/java/id/my/cyclopon/rider/LocationQueueDb.kt');
  assert.equal(/speedMps|speed_mps/.test(queueDb), false);

  const gpsKeeper = read('public/js/lib/gps-keeper.js');
  assert.equal(/latestSpeedKmh|speedKmh:|km\/h/.test(gpsKeeper), false);

  const liveMap = read('public/js/pages/live-map.js');
  assert.equal(/normalizeSpeedKmh|elevStatSpeed|movingAvg|currentSpeed/.test(liveMap), false);
  assert.equal(/speedBadge|speed-badge/.test(liveMap), false);

  const cockpit = read('public/js/pages/rider-cockpit.js');
  assert.equal(/rawSpeed|speedKmh|km\/h/.test(cockpit), false);

  const gpxUtils = read('public/js/lib/gpx-utils.js');
  assert.equal(/avgSpeed/.test(gpxUtils), false);

  const utils = read('public/js/lib/utils.js');
  assert.equal(/normalizeSpeedKmh/.test(utils), false);

  const cardModel = read('public/js/lib/card-model.js');
  assert.equal(/formatSpeed|maxKmh|avgKmh/.test(cardModel), false);

  const guide = read('public/js/pages/guide.js');
  assert.equal(/Tanpa Metrik Speed/.test(guide), false);

  const indexHtml = read('public/index.html');
  assert.equal(/radar rute, kecepatan/.test(indexHtml), false);
});
