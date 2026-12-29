const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseGpxData,
  checkOffRoute,
  resolveOffRouteState
} = require('../public/js/lib/gpx-utils');

test('Off-route debounce, accuracy and hysteresis', async (t) => {
  await t.test('a single drifting fix does not flag the rider', () => {
    const first = resolveOffRouteState(null, 160, null);
    assert.equal(first.isOffRoute, false);
    assert.equal(first.strikes, 1);
    const back = resolveOffRouteState(first, 20, null);
    assert.equal(back.isOffRoute, false);
    assert.equal(back.strikes, 0);
  });

  await t.test('two consecutive fixes outside the corridor flag the rider', () => {
    const first = resolveOffRouteState(null, 130, null);
    const second = resolveOffRouteState(first, 140, null);
    assert.equal(second.isOffRoute, true);
  });

  await t.test('a blatant deviation flags immediately', () => {
    assert.equal(resolveOffRouteState(null, 400, null).isOffRoute, true);
  });

  await t.test('reported GPS accuracy widens the corridor', () => {
    assert.equal(resolveOffRouteState(null, 120, 90).isOffRoute, false);
    assert.equal(resolveOffRouteState(null, 120, 90).strikes, 0);
    const first = resolveOffRouteState(null, 200, 90);
    assert.equal(first.isOffRoute, false);
    assert.equal(first.strikes, 1);
    assert.equal(resolveOffRouteState(first, 200, 90).isOffRoute, true);
    assert.equal(resolveOffRouteState(null, 400, 90).isOffRoute, true);
  });

  await t.test('accuracy cannot widen the corridor without limit', () => {
    // 150m cap on the accuracy allowance: 260m - 150m = 110m still counts as a strike.
    assert.equal(resolveOffRouteState(null, 260, 500).strikes, 1);
  });

  await t.test('rider stays flagged until clearly back on the route', () => {
    let state = resolveOffRouteState(null, 150, null);
    state = resolveOffRouteState(state, 150, null);
    assert.equal(state.isOffRoute, true);
    state = resolveOffRouteState(state, 85, null);
    assert.equal(state.isOffRoute, true, '85m is inside the 100m corridor but above the 70m release line');
    state = resolveOffRouteState(state, 60, null);
    assert.equal(state.isOffRoute, false);
  });

  await t.test('invalid input is treated as on-route', () => {
    assert.equal(resolveOffRouteState(null, NaN, null).isOffRoute, false);
    assert.equal(resolveOffRouteState(null, 120, -5).strikes, 1);
  });
});

test('Overlapping return leg with GPS drift no longer reads as off-route', () => {
  const gpxText = fs.readFileSync(path.join(__dirname, 'fixtures', 'sabtu-syahdu.gpx'), 'utf8');
  const { coords } = parseGpxData(gpxText);

  // Lateral drift up to 60m plus one 180m spike every 97th fix.
  let seed = 42;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  let rawFlagged = 0;
  let debouncedFlagged = 0;
  let state = { isOffRoute: false, strikes: 0 };
  for (let i = 0; i < coords.length; i++) {
    const spike = i % 97 === 0 ? 180 : 0;
    const offset = ((rnd() * 120 - 60) + spike) / 111320;
    const [lat, lng] = coords[i];
    const drift = checkOffRoute(lat + offset, lng, coords, 100);
    if (drift.isOffRoute) rawFlagged++;
    state = resolveOffRouteState(state, drift.deviationMeters, 45);
    if (state.isOffRoute) debouncedFlagged++;
  }

  assert.ok(rawFlagged > 0, 'drift alone should trip the raw 100m check somewhere');
  assert.equal(debouncedFlagged, 0);
});
