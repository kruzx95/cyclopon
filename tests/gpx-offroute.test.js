const test = require('node:test');
const assert = require('node:assert/strict');
const { checkOffRoute, haversineKm, findNearestRoutePoint, totalRouteKm, hasPassedStartPoint, hasReachedFinishLine } = require('../public/js/lib/gpx-utils');

test('GPX Off-Route Detection Math', async (t) => {
  // A straight route from point A to B
  // [-6.9147, 107.6098] to [-6.9200, 107.6098]
  const route = [
    [-6.9147, 107.6098],
    [-6.9160, 107.6098],
    [-6.9180, 107.6098],
    [-6.9200, 107.6098]
  ];

  await t.test('rider exactly on route returns isOffRoute: false', () => {
    const result = checkOffRoute(-6.9160, 107.6098, route, 100);
    assert.equal(result.isOffRoute, false);
    assert.ok(result.deviationMeters <= 5);
  });

  await t.test('rider 30m away from route is within 100m tolerance', () => {
    // Shifting longitude slightly (~0.0003 deg is ~33m at equator/tropics)
    const result = checkOffRoute(-6.9160, 107.6101, route, 100);
    assert.equal(result.isOffRoute, false);
    assert.ok(result.deviationMeters > 10);
    assert.ok(result.deviationMeters <= 100);
  });

  await t.test('rider 250m away from route triggers isOffRoute: true', () => {
    // Shifting longitude by ~0.0025 deg (~275m)
    const result = checkOffRoute(-6.9160, 107.6125, route, 100);
    assert.equal(result.isOffRoute, true);
    assert.ok(result.deviationMeters > 100);
  });

  await t.test('empty route returns isOffRoute: false', () => {
    const result = checkOffRoute(-6.9160, 107.6098, [], 100);
    assert.equal(result.isOffRoute, false);
    assert.equal(result.deviationMeters, 0);
  });

  await t.test('rider at midpoint of sparse 300m segment is NOT falsely flagged off-route', () => {
    const sparseRoute = [
      [-7.135701, 108.218513],
      [-7.138400, 108.218513] // ~300m straight south
    ];
    const midLat = (-7.135701 + -7.138400) / 2;
    const result = checkOffRoute(midLat, 108.218513, sparseRoute, 100);
    assert.equal(result.isOffRoute, false);
    assert.ok(result.deviationMeters <= 2, `Expected ~0m deviation on segment midpoint, got ${result.deviationMeters}m`);
  });

  await t.test('rider 150m perpendicular from sparse 300m segment IS flagged off-route', () => {
    const sparseRoute = [
      [-7.135701, 108.218513],
      [-7.138400, 108.218513]
    ];
    const midLat = (-7.135701 + -7.138400) / 2;
    const result = checkOffRoute(midLat, 108.218513 + 0.0014, sparseRoute, 100);
    assert.equal(result.isOffRoute, true);
    assert.ok(result.deviationMeters > 100);
  });
});

test('Loop Course False Finish Protection in findNearestRoutePoint', async (t) => {
  // Generate a circular/loop route of 30 points (approx 2.8 km loop)
  // Center: [-7.3300, 108.2200], Radius: ~0.004 deg (~450m)
  const centerLat = -7.3300;
  const centerLng = 108.2200;
  const numPts = 30;
  const loopRoute = [];

  for (let i = 0; i < numPts; i++) {
    const angle = (i / numPts) * 2 * Math.PI;
    const lat = centerLat + 0.004 * Math.sin(angle);
    const lng = centerLng + 0.004 * Math.cos(angle);
    loopRoute.push([lat, lng]);
  }
  // Close the loop (finish = start)
  loopRoute.push([loopRoute[0][0], loopRoute[0][1]]);
  const totalKm = totalRouteKm(loopRoute);

  await t.test('rider at start line of loop route snaps to 0 km (0%), not finish', () => {
    // At start point
    const res = findNearestRoutePoint(loopRoute[0][0], loopRoute[0][1], loopRoute, totalKm, null, 0);
    assert.equal(res.index, 0);
    assert.equal(res.progressPct, 0);
    assert.equal(res.distanceKm, 0);
  });

  await t.test('rider 3.2 km off-route (e.g. at home before race) snaps to start (0%), not finish', () => {
    // Coordinate 3 km north of loop center
    const offLat = centerLat + 0.0300;
    const offLng = centerLng;
    const res = findNearestRoutePoint(offLat, offLng, loopRoute, totalKm, null, 0);
    assert.equal(res.index, 0);
    assert.equal(res.progressPct, 0);
    assert.equal(res.distanceKm, 0);
  });

  await t.test('rider legitimately approaching finish with established progress stays near finish', () => {
    // Point at 90% of loop (index 27 of 30)
    const nearFinishPt = loopRoute[27];
    // Previous established progress at 80% (index 24) and cumulative distance 2.4 km
    const res = findNearestRoutePoint(nearFinishPt[0], nearFinishPt[1], loopRoute, totalKm, 24, 2.4);
    assert.ok(res.index >= 25, 'Should snap to near finish point');
    assert.ok(res.progressPct >= 75, 'Progress should reflect near finish');
    assert.ok(res.distanceKm >= 2.0, 'Distance should reflect near finish');
  });
});

test('Universal Pre-Start & False Finish Protection on Non-Loop / Point-to-Point Routes', async (t) => {
  // A straight point-to-point route from City A (-7.0000, 107.5000) to City B (-7.4000, 107.5000)
  // Approx 44 km north-to-south
  const p2pRoute = [];
  const totalPts = 45;
  for (let i = 0; i <= totalPts; i++) {
    const lat = -7.0000 - (i / totalPts) * 0.4000;
    const lng = 107.5000;
    p2pRoute.push([lat, lng]);
  }
  const totalKm = totalRouteKm(p2pRoute);

  await t.test('rider standing at finish line (City B) before race starts snaps to 0 km (0%), NOT finish', () => {
    // Rider turns on tracker in City B (finish area) before race starts (pedaled = 0 km, prevIndex = null)
    const finishCoord = p2pRoute[p2pRoute.length - 1];
    const res = findNearestRoutePoint(finishCoord[0], finishCoord[1], p2pRoute, totalKm, null, 0);
    assert.equal(res.index, 0, 'Must snap to Start (index 0)');
    assert.equal(res.progressPct, 0, 'Must have 0% progress');
    assert.equal(res.distanceKm, 0, 'Must have 0 km distance');
  });

  await t.test('rider in hotel near km 30 before race starts snaps to 0 km (0%), NOT mid-route', () => {
    // Rider in hotel near index 30 before start (pedaled = 0 km, prevIndex = null)
    const midCoord = p2pRoute[30];
    const res = findNearestRoutePoint(midCoord[0], midCoord[1], p2pRoute, totalKm, null, 0);
    assert.equal(res.index, 0, 'Must snap to Start (index 0)');
    assert.equal(res.progressPct, 0, 'Must have 0% progress');
    assert.equal(res.distanceKm, 0, 'Must have 0 km distance');
  });

  await t.test('rider at home 5 km away from point-to-point route snaps to 0 km (0%)', () => {
    // Rider 5 km east of route before start
    const offLat = -7.2000;
    const offLng = 107.5500;
    const res = findNearestRoutePoint(offLat, offLng, p2pRoute, totalKm, null, 0);
    assert.equal(res.index, 0, 'Must snap to Start (index 0)');
    assert.equal(res.progressPct, 0, 'Must have 0% progress');
    assert.equal(res.distanceKm, 0, 'Must have 0 km distance');
  });

  await t.test('rider who has actually ridden 40 km and reaches near finish legitimately advances', () => {
    // Rider legitimately reaches index 42 with 40 km pedaled
    const nearFinishCoord = p2pRoute[42];
    const res = findNearestRoutePoint(nearFinishCoord[0], nearFinishCoord[1], p2pRoute, totalKm, 40, 40.0);
    assert.ok(res.index >= 40, 'Should locate near end point');
    assert.ok(res.progressPct >= 85, 'Progress should be high');
    assert.ok(res.distanceKm >= 38.0, 'Distance should reflect 40km ridden');
  });

  await t.test('hasReachedFinishLine requires passing Start, cleared CPs, and finish radius', () => {
    const startPt = p2pRoute[0];
    assert.equal(hasPassedStartPoint(startPt[0], startPt[1], p2pRoute), true);
    assert.equal(hasPassedStartPoint(p2pRoute[20][0], p2pRoute[20][1], p2pRoute), false);

    // At index 44 (~1 km before finish, ~98% of 44 km route): must NOT be marked finished
    const beforeFinish = p2pRoute[44];
    const calcBefore = findNearestRoutePoint(beforeFinish[0], beforeFinish[1], p2pRoute, totalKm, 40, 42.0);
    assert.ok(calcBefore.progressPct >= 97);
    assert.equal(hasReachedFinishLine({
      lat: beforeFinish[0],
      lng: beforeFinish[1],
      routeCoords: p2pRoute,
      totalDistKm: totalKm,
      calcDistanceKm: calcBefore.distanceKm,
      remainingKm: totalKm - calcBefore.distanceKm,
      traveledKm: 36.0,
      hasPassedStart: true,
      allCpsCleared: true,
      isOffRoute: false
    }), false);

    // At finish line WITHOUT passing Start: must NOT finish
    const atFinish = p2pRoute[p2pRoute.length - 1];
    assert.equal(hasReachedFinishLine({
      lat: atFinish[0],
      lng: atFinish[1],
      routeCoords: p2pRoute,
      totalDistKm: totalKm,
      calcDistanceKm: totalKm,
      remainingKm: 0,
      traveledKm: totalKm * 0.8,
      hasPassedStart: false,
      allCpsCleared: true,
      isOffRoute: false
    }), false);

    // At actual finish point WITH Start passed, CPs cleared, and >= 50% traveled: must finish
    assert.equal(hasReachedFinishLine({
      lat: atFinish[0],
      lng: atFinish[1],
      routeCoords: p2pRoute,
      totalDistKm: totalKm,
      calcDistanceKm: totalKm,
      remainingKm: 0,
      traveledKm: totalKm * 0.8,
      hasPassedStart: true,
      allCpsCleared: true,
      isOffRoute: false
    }), true);

    // At finish coord on loop start before traveling 50%: must NOT finish
    assert.equal(hasReachedFinishLine({
      lat: atFinish[0],
      lng: atFinish[1],
      routeCoords: p2pRoute,
      totalDistKm: totalKm,
      calcDistanceKm: totalKm,
      remainingKm: 0,
      traveledKm: 0.5,
      hasPassedStart: true,
      allCpsCleared: true,
      isOffRoute: false
    }), false);
  });
});

test('Out-and-Back & Overlapping Route Continuity in findNearestRoutePoint', async (t) => {
  // Construct a ~55 km route modeled after SABTU SYAHDU:
  // - 0..10 km: Start (-7.32, 108.22) west to Junction (-7.32, 108.13) (~10 km)
  // - 10..22 km: North climb to Turnaround (-7.21, 108.13) (~12 km)
  // - 22..34 km: Exact overlapping return down to Junction (-7.32, 108.13) (~12 km)
  // - 34..54 km: Branch south-east back toward Finish (-7.322, 108.22) (~20 km)
  const route = [];
  const stepCount = (fromLat, fromLng, toLat, toLng, steps, includeFirst) => {
    for (let i = includeFirst ? 0 : 1; i <= steps; i++) {
      const r = i / steps;
      route.push([fromLat + (toLat - fromLat) * r, fromLng + (toLng - fromLng) * r]);
    }
  };

  stepCount(-7.320, 108.220, -7.320, 108.130, 50, true);  // idx 0..50 (~10 km)
  stepCount(-7.320, 108.130, -7.212, 108.130, 60, false); // idx 51..110 (~12 km outbound climb)
  // Return track overlaps the exact same road (~0.00001 deg offset = ~1.1m parallel lane)
  stepCount(-7.212, 108.13001, -7.320, 108.13001, 60, false); // idx 111..170 (~12 km return)
  stepCount(-7.320, 108.130, -7.380, 108.175, 45, false); // idx 171..215
  stepCount(-7.380, 108.175, -7.321, 108.220, 45, false); // idx 216..260 (~ends near Start!)

  const totalKm = totalRouteKm(route);

  await t.test('outbound rider at ~16 km stays on outbound leg even if return point is closer', () => {
    // Index 80 (~16 km outbound) overlaps index 140 (~28 km return). Offset 3m closer to return lane.
    const ptReturn = route[140];
    const res = findNearestRoutePoint(ptReturn[0], ptReturn[1] + 0.00001, route, totalKm, 78, 15.8);
    assert.ok(res.index >= 76 && res.index <= 84, `Expected outbound index ~80, got ${res.index}`);
    assert.ok(res.distanceKm >= 15.0 && res.distanceKm <= 17.0, `Expected ~16 km, got ${res.distanceKm}`);
  });

  await t.test('turnaround ping skipping apex advances onto return leg instead of pulling backward', () => {
    // prevIndex = 108 (~21.6 km, just before apex at 110). Next ping is ~500m down return leg (idx 113)
    const ptAfterTurn = route[113];
    const res = findNearestRoutePoint(ptAfterTurn[0], ptAfterTurn[1], route, totalKm, 108, 22.6);
    assert.ok(res.index >= 111 && res.index <= 116, `Expected return leg index ~113, got ${res.index}`);
    assert.ok(res.distanceKm >= 22.0, `Expected distance >= 22.0 km, got ${res.distanceKm}`);
  });

  await t.test('returning rider at ~28 km stays on return leg even if outbound point is closer', () => {
    // Index 140 (~28 km return) overlaps index 80 (~16 km outbound). Place rider closer to outbound lane!
    const ptOutbound = route[80];
    const res = findNearestRoutePoint(ptOutbound[0], ptOutbound[1] - 0.00001, route, totalKm, 138, 28.0);
    assert.ok(res.index >= 136 && res.index <= 144, `Expected return index ~140, got ${res.index}`);
    assert.ok(res.distanceKm >= 27.0 && res.distanceKm <= 29.0, `Expected ~28 km, got ${res.distanceKm}`);
  });

  await t.test('mid-race spectator load (prevIndex=null) uses odometer to pick return leg', () => {
    const ptReturn = route[140]; // ~28 km
    const res = findNearestRoutePoint(ptReturn[0], ptReturn[1], route, totalKm, null, 28.0);
    assert.ok(res.index >= 135 && res.index <= 145, `Expected return index ~140, got ${res.index}`);
    assert.ok(res.distanceKm >= 27.0, `Expected ~28 km, got ${res.distanceKm}`);
  });

  await t.test('early rider near Start does not snap to overlapping Finish leg', () => {
    // Rider is 300m west of Start (idx 2, cum ~0.4 km), even though Finish (idx 260) is ~110m from Start
    const ptEarly = route[2];
    const res = findNearestRoutePoint(ptEarly[0], ptEarly[1], route, totalKm, 0, 0.4);
    assert.ok(res.index <= 5, `Expected early start index <= 5, got ${res.index}`);
    assert.ok(res.distanceKm <= 1.0, `Expected <= 1.0 km, got ${res.distanceKm}`);
  });

  await t.test('rider who shortcuts out-and-back straight onto branch leg unlocks cleanly', () => {
    // Rider skipped KM 10..34 climb and rode straight from junction (idx 50) onto branch (idx 195, > 5 km away)
    const ptBranch = route[195];
    const res = findNearestRoutePoint(ptBranch[0], ptBranch[1], route, totalKm, 50, 14.5);
    assert.ok(res.index >= 190 && res.index <= 200, `Expected branch index ~195, got ${res.index}`);
  });

  await t.test('rider near Finish with low distance (< 2.5 km) on semi-loop (Start/Finish ~1.5 km apart) does not snap to 100% Finish', () => {
    const semiLoop = route.slice();
    // Shift final point ~1.5 km south-east of Start (-7.320, 108.220)
    semiLoop[semiLoop.length - 1] = [-7.3335, 108.220];
    const semiKm = totalRouteKm(semiLoop);
    const finishPt = semiLoop[semiLoop.length - 1];
    // Rider is 200m from Finish with only 1.2 km traveled and no prior progress
    const res = findNearestRoutePoint(finishPt[0] + 0.0018, finishPt[1], semiLoop, semiKm, null, 1.2);
    assert.equal(res.index, 0, `Must anchor to Start (0), got ${res.index}`);
    assert.equal(res.progressPct, 0, `Must stay at 0%, got ${res.progressPct}%`);
    assert.equal(res.distanceKm, 0, `Must stay at 0 km, got ${res.distanceKm}`);
  });
});
