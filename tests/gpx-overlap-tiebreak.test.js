const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseGpxData,
  haversineKm,
  findNearestRoutePoint,
  totalRouteKm
} = require('../public/js/lib/gpx-utils');

function buildCum(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + haversineKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]));
  }
  return cum;
}

function loadFixture() {
  const gpxText = fs.readFileSync(path.join(__dirname, 'fixtures', 'sabtu-syahdu.gpx'), 'utf8');
  const parsed = parseGpxData(gpxText);
  const coords = parsed.coords;
  return { coords, cum: buildCum(coords), totalKm: parsed.stats.totalKm };
}

test('Exact-duplicate out-and-back keeps route progress moving forward', async (t) => {
  // Straight leg north 5 km, then back south retracing the identical coordinates.
  const route = [];
  const steps = 50;
  for (let i = 0; i <= steps; i++) route.push([-7.0 + (i / steps) * 0.045, 108.0]);
  for (let i = steps - 1; i >= 0; i--) route.push([-7.0 + (i / steps) * 0.045, 108.0]);
  const totalKm = Math.round(totalRouteKm(route) * 10) / 10;
  const cum = buildCum(route);

  await t.test('after the apex, identical coordinates resolve to the return leg', () => {
    const apex = 50;
    // Rider has just swung around the apex and is one step onto the retrace.
    const pt = route[apex + 1];
    const res = findNearestRoutePoint(pt[0], pt[1], route, totalKm, apex, cum[apex] + 0.01);
    assert.ok(res.index > apex, `Expected forward index > ${apex}, got ${res.index}`);
    assert.ok(res.distanceKm > cum[apex] - 0.001, `Expected progress past apex, got ${res.distanceKm}`);
  });

  await t.test('full ride never walks progress backward along the outbound leg', () => {
    let prev = null;
    let odo = 0;
    let last = null;
    let worstDrop = 0;
    let wrongLegSamples = 0;
    for (let k = 0; k < route.length; k++) {
      const [lat, lng] = route[k];
      if (last) {
        const step = haversineKm(last[0], last[1], lat, lng);
        if (step >= 0.003 && step < 3) odo = Math.round((odo + step) * 100) / 100;
      }
      last = [lat, lng];
      const res = findNearestRoutePoint(lat, lng, route, totalKm, prev, odo);
      if (prev != null) {
        const drop = cum[prev] - cum[res.index];
        if (drop > worstDrop) worstDrop = drop;
      }
      if (Math.abs(cum[res.index] - cum[k]) > 0.25) wrongLegSamples++;
      prev = res.index;
    }
    assert.equal(wrongLegSamples, 0, `Expected all samples on the ridden leg, got ${wrongLegSamples} wrong-leg samples`);
    assert.ok(worstDrop <= 0.15, `Expected no backward slide past the 150m corridor, got ${worstDrop.toFixed(2)} km`);
  });
});

test('SABTU SYAHDU fixture: apex spur and 6.2 km overlap stay on the ridden leg', async (t) => {
  const { coords, cum, totalKm } = loadFixture();
  const n = coords.length;

  await t.test('apex retrace (km 21.2-21.7) advances after turnaround', () => {
    const apexIdx = cum.findIndex(km => km >= 21.45);
    const afterApex = apexIdx + 1;
    const res = findNearestRoutePoint(
      coords[afterApex][0],
      coords[afterApex][1],
      coords,
      totalKm,
      apexIdx,
      cum[apexIdx]
    );
    assert.ok(res.index > apexIdx, `Expected index forward of apex ${apexIdx}, got ${res.index}`);
  });

  await t.test('full ride: no backward episode and no wrong-leg projection', () => {
    let prev = null;
    let odo = 0;
    let last = null;
    let worstBack = 0;
    let maxErr = 0;
    for (let k = 0; k < n; k++) {
      const [lat, lng] = coords[k];
      if (last) {
        const step = haversineKm(last[0], last[1], lat, lng);
        if (step >= 0.003 && step < 3) odo = Math.round((odo + step) * 100) / 100;
      }
      last = [lat, lng];
      const res = findNearestRoutePoint(lat, lng, coords, totalKm, prev, odo);
      if (prev != null) {
        worstBack = Math.max(worstBack, cum[prev] - cum[res.index]);
      }
      maxErr = Math.max(maxErr, Math.abs(res.distanceKm - cum[k]));
      prev = res.index;
    }
    assert.ok(worstBack <= 0.15, `Expected no backward slide, got ${worstBack.toFixed(2)} km`);
    assert.ok(maxErr <= 0.25, `Expected all projections within 250m of true km, worst ${maxErr.toFixed(2)} km`);
  });

  await t.test('reload on overlapping return leg resumes from server max_distance_km', () => {
    // Rider reloads at ~30 km while retracing the leg ridden earlier at ~15.7 km.
    const reloadIdx = cum.findIndex(km => km >= 30.0);
    const seedKm = Math.round(cum[reloadIdx] * 10) / 10;
    const seed = findNearestRoutePoint(
      coords[reloadIdx][0],
      coords[reloadIdx][1],
      coords,
      totalKm,
      null,
      seedKm
    );
    assert.ok(
      Math.abs(cum[seed.index] - cum[reloadIdx]) <= 0.3,
      `Expected resume index near km ${cum[reloadIdx].toFixed(1)}, got index ${seed.index} (km ${cum[seed.index].toFixed(1)})`
    );
    assert.ok(seed.distanceKm >= 29.7, `Expected resumed display ~30 km, got ${seed.distanceKm} km`);

    // Continue riding from the seeded state: stays on the return leg through the overlap.
    let prev = seed.index;
    let odo = seedKm;
    let maxErr = 0;
    for (let k = reloadIdx + 1; k < n && cum[k] <= 34.0; k++) {
      const step = haversineKm(coords[k - 1][0], coords[k - 1][1], coords[k][0], coords[k][1]);
      if (step >= 0.003 && step < 3) odo += step;
      const res = findNearestRoutePoint(coords[k][0], coords[k][1], coords, totalKm, prev, odo);
      maxErr = Math.max(maxErr, Math.abs(res.distanceKm - cum[k]));
      prev = res.index;
    }
    assert.ok(maxErr <= 0.25, `Expected seeded ride to track true km, worst error ${maxErr.toFixed(2)} km`);
  });
});
