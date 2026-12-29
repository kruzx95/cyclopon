/**
 * GPX Utilities — parse GPX files, compute elevation profile & rider route progress
 */

/**
 * Haversine distance between two lat/lng points (returns km)
 */
function haversineKm(lat1, lng1, lat2, lng2) {
  const R    = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a    = Math.sin(dLat / 2) ** 2
             + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
             * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Compute total route distance (km) from coordinate array
 * @param {Array<[number, number]>} coords
 * @returns {number}
 */
function totalRouteKm(coords) {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i-1][0], coords[i-1][1], coords[i][0], coords[i][1]);
  }
  return Math.round(total * 10) / 10;
}

/**
 * Parse full GPX text with elevation and compute Komoot-style route statistics
 * @param {string} gpxText
 * @returns {{
 *   coords: Array<[number, number]>,
 *   points: Array<{ lat: number, lng: number, ele: number, distKm: number, gradePct: number }>,
 *   stats: {
 *     totalKm: number,
 *     elevGain: number,
 *     elevLoss: number,
 *     minEle: number,
 *     maxEle: number,
 *     estTime: string,
 *     avgSpeed: string,
 *     difficulty: string
 *   }
 * }}
 */
function parseGpxData(gpxText) {
  const rawPoints = [];
  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc    = parser.parseFromString(gpxText, 'application/xml');
    let pts = Array.from(doc.querySelectorAll('trkpt'));
    if (!pts.length) pts = Array.from(doc.querySelectorAll('rtept'));
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      const lat = parseFloat(pt.getAttribute('lat'));
      const lng = parseFloat(pt.getAttribute('lon'));
      if (isNaN(lat) || isNaN(lng)) continue;
      const eleNode = pt.querySelector('ele');
      const ele = eleNode ? parseFloat(eleNode.textContent) : 0;
      rawPoints.push({ lat, lng, ele });
    }
  } else {
    // Node.js regex fallback for trkpt / rtept
    const ptRegex = /<(?:trkpt|rtept)[^>]*lat="([^"]+)"[^>]*lon="([^"]+)"[^>]*>([\s\S]*?)<\/(?:trkpt|rtept)>/gi;
    let match;
    while ((match = ptRegex.exec(gpxText)) !== null) {
      const lat = parseFloat(match[1]);
      const lng = parseFloat(match[2]);
      if (isNaN(lat) || isNaN(lng)) continue;
      const body = match[3];
      const eleMatch = /<ele>([^<]+)<\/ele>/i.exec(body);
      const ele = eleMatch ? parseFloat(eleMatch[1]) : 0;
      rawPoints.push({ lat, lng, ele });
    }
  }

  const points = [];
  const coords = [];
  let totalDist = 0;
  let elevGain  = 0;
  let elevLoss  = 0;
  let minEle    = Infinity;
  let maxEle    = -Infinity;

  for (let i = 0; i < rawPoints.length; i++) {
    const pt = rawPoints[i];
    const lat = pt.lat;
    const lng = pt.lng;
    const ele = pt.ele;

    if (ele < minEle) minEle = ele;
    if (ele > maxEle) maxEle = ele;

    let dDist = 0;
    let gradePct = 0;

    if (points.length > 0) {
      const prev = points[points.length - 1];
      dDist = haversineKm(prev.lat, prev.lng, lat, lng);
      totalDist += dDist;

      const dEle = ele - prev.ele;
      // Filter small GPS noise (< 0.25m)
      if (dEle > 0.25) elevGain += dEle;
      else if (dEle < -0.25) elevLoss += Math.abs(dEle);

      const distMeters = dDist * 1000;
      if (distMeters > 8) {
        gradePct = Math.round((dEle / distMeters) * 100);
      }
    }

    const item = {
      lat,
      lng,
      ele: Math.round(ele * 10) / 10,
      distKm: Math.round(totalDist * 100) / 100,
      gradePct
    };

    points.push(item);
    coords.push([lat, lng]);
  }

  const roundedKm = Math.round(totalDist * 10) / 10;
  const roundGain = Math.round(elevGain);
  const roundLoss = Math.round(elevLoss);
  const safeMin   = minEle !== Infinity ? Math.round(minEle) : 0;
  const safeMax   = maxEle !== -Infinity ? Math.round(maxEle) : 0;

  // Estimated cycling time (~21 km/h + 1hr per 800m climbing)
  const totalHours = (roundedKm / 21) + (roundGain / 800);
  const estH = Math.floor(totalHours);
  const estM = Math.round((totalHours - estH) * 60);
  const estTimeStr = `${estH}h ${estM < 10 ? '0' : ''}${estM}m`;

  const avgSpeedVal = totalHours > 0 ? (roundedKm / totalHours).toFixed(1) : '20.0';

  let difficulty = 'Moderate';
  if (roundedKm > 100 || roundGain > 1400) difficulty = 'Hard';
  if (roundedKm > 160 || roundGain > 2400) difficulty = 'Expert';
  if (roundedKm < 40 && roundGain < 400) difficulty = 'Easy';

  const climbs = detectClimbs(points);

  return {
    coords,
    points,
    climbs,
    stats: {
      totalKm: roundedKm,
      elevGain: roundGain,
      elevLoss: roundLoss,
      minEle: safeMin,
      maxEle: safeMax,
      estTime: estTimeStr,
      avgSpeed: `${avgSpeedVal} km/h`,
      difficulty
    }
  };
}

/**
 * Backward compatible wrapper: Parse GPX XML text → array of [lat, lng]
 * @param {string} gpxText
 * @returns {Array<[number, number]>}
 */
function parseGpxToCoords(gpxText) {
  return parseGpxData(gpxText).coords;
}

const routeCumKmCache = typeof WeakMap === 'function' ? new WeakMap() : null;

/**
 * Compute and cache cumulative route distances (km) per route coordinate index.
 * @param {Array<[number, number]>} routeCoords
 * @returns {Array<number>}
 */
function getRouteCumKm(routeCoords) {
  if (routeCumKmCache) {
    const cached = routeCumKmCache.get(routeCoords);
    if (cached && cached.length === routeCoords.length) {
      return cached.cumKm;
    }
  }
  const cumKm = new Array(routeCoords.length);
  let acc = 0;
  cumKm[0] = 0;
  for (let i = 1; i < routeCoords.length; i++) {
    acc += haversineKm(routeCoords[i - 1][0], routeCoords[i - 1][1], routeCoords[i][0], routeCoords[i][1]);
    cumKm[i] = acc;
  }
  if (routeCumKmCache) {
    routeCumKmCache.set(routeCoords, { length: routeCoords.length, cumKm });
  }
  return cumKm;
}

/**
 * Nearest-point algorithm: find which point in routeCoords the rider is closest to,
 * using monotonic corridor matching when prior index or traveled odometer is known
 * so overlapping out-and-back or crossing legs do not jump forward or backward.
 * @param {number} lat - rider latitude
 * @param {number} lng - rider longitude
 * @param {Array<[number, number]>} routeCoords
 * @param {number} routeTotalKm - pre-computed total distance
 * @param {number|null} [prevIndex=null] - prior established index on route to preserve leg continuity
 * @param {number|null} [cumulativeDistKm=null] - cumulative traveled distance if known
 * @returns {{ index: number, progressPct: number, distanceKm: number }}
 */
function findNearestRoutePoint(lat, lng, routeCoords, routeTotalKm, prevIndex = null, cumulativeDistKm = null) {
  if (!routeCoords || !routeCoords.length) return { index: 0, progressPct: 0, distanceKm: 0 };

  const n = routeCoords.length;
  const cumKm = getRouteCumKm(routeCoords);
  const dists = new Array(n);
  let globalNearestIndex = 0;
  let globalMinDist = Infinity;

  for (let i = 0; i < n; i++) {
    const d = haversineKm(lat, lng, routeCoords[i][0], routeCoords[i][1]);
    dists[i] = d;
    if (d < globalMinDist) {
      globalMinDist = d;
      globalNearestIndex = i;
    }
  }

  let nearestIndex = globalNearestIndex;
  const minDist = globalMinDist;

  // Universal Pre-Start & False-Finish Protection (Applies to ALL GPX / Routes):
  // A rider who has not started gowes (no prior progress and no pedaled distance)
  // CANNOT be placed in the middle or at the finish of ANY route.
  const hasNoPriorProgress = prevIndex == null || prevIndex < Math.max(3, n * 0.2);
  const hasLowTraveledDist = cumulativeDistKm == null || (routeTotalKm > 0 ? (cumulativeDistKm < Math.min(1.0, routeTotalKm * 0.4)) : (cumulativeDistKm < 0.3));

  if (hasNoPriorProgress && hasLowTraveledDist) {
    // If the end/finish overlaps the Start area, keep early riders anchored to the Start leg.
    const startLimitIdx = Math.min(n - 1, Math.max(5, Math.floor(n * 0.15)));
    let startNearestIdx = -1;
    let startMinDist = Infinity;
    for (let i = 0; i <= startLimitIdx; i++) {
      if (dists[i] < startMinDist) {
        startMinDist = dists[i];
        startNearestIdx = i;
      }
    }
    if (startNearestIdx !== -1 && startMinDist <= Math.max(0.2, minDist + 0.12) && startMinDist <= 0.3) {
      nearestIndex = startNearestIdx;
    } else {
      const isBeyondStartArea = nearestIndex > Math.max(5, n * 0.15);
      // If rider is off-route (> 300m away) or candidate point is beyond start line area,
      // anchor strictly to Start (index 0, 0 km, 0%).
      if (minDist > 0.3 || isBeyondStartArea) {
        return { index: 0, progressPct: 0, distanceKm: 0 };
      }
    }
  }

  // Loop / semi-loop circuit protection:
  // On a loop or town-to-town semi-loop course (Start and Finish within 2.5 km),
  // a rider near the Start/Finish zone who has not made significant prior progress
  // or sufficient pedaled distance (< 50% of route) MUST NOT snap to the Finish segment (> 60%).
  // Also prevent any rider with no prior progress and < 2.5 km pedaled on >= 10 km routes
  // from jumping straight to > 60% / Finish.
  let snappedToLoopStart = false;
  if (n > 20) {
    const loopGap = haversineKm(
      routeCoords[0][0], routeCoords[0][1],
      routeCoords[n - 1][0], routeCoords[n - 1][1]
    );
    const isLoopCourse = loopGap <= 2.5;
    const isNearEnd = nearestIndex > (n * 0.6);
    const isNearStartOverlap = dists[0] <= Math.max(1.5, loopGap + 0.8);
    const hasMinimalDistance = cumulativeDistKm == null || (routeTotalKm > 0 ? cumulativeDistKm < Math.min(2.5, routeTotalKm * 0.25) : cumulativeDistKm < 0.5);
    const hasLittleOrNoPriorProgress = prevIndex == null || prevIndex < (n * 0.25);
    const hasLowTraveledDistLoop = cumulativeDistKm == null || (routeTotalKm > 0 && cumulativeDistKm < (routeTotalKm * 0.5));
    const isTooEarlyForEndSegment = prevIndex == null && routeTotalKm >= 10 && isNearEnd && (cumulativeDistKm == null || cumulativeDistKm < Math.min(2.5, routeTotalKm * 0.1));

    if ((isLoopCourse && isNearEnd && (isNearStartOverlap || hasMinimalDistance) && hasLittleOrNoPriorProgress && hasLowTraveledDistLoop) || isTooEarlyForEndSegment) {
      // Prioritize Start (index 0) over Finish to prevent false finish / 100% progress before start!
      nearestIndex = 0;
      snappedToLoopStart = true;
    }
  }

  // Overlapping / Out-and-Back / Crossing Route Protection:
  // Keep rider snapped to the active route leg using prevIndex continuity (or cumulativeDistKm
  // on initial map load), with safe fallback if the rider genuinely shortcuts to a distant leg.
  const hasValidPrev = Number.isInteger(prevIndex) && prevIndex >= 0 && prevIndex < n;
  const hasTraveledDist = cumulativeDistKm != null && Number.isFinite(cumulativeDistKm) && cumulativeDistKm > 0;
  const ROUTE_JUMP_WEIGHT = 0.05; // 50m GPS equivalent penalty per 1 km jump in route distance

  if (!snappedToLoopStart && !(hasNoPriorProgress && hasLowTraveledDist)) {
    const pickBestByTarget = (targetKm, minIdx, maxIdx) => {
      let bestIdx = -1;
      let bestScore = Infinity;
      let bestRawDist = Infinity;
      const snapLimit = Math.max(0.15, minDist + 0.08);
      for (let i = minIdx; i <= maxIdx; i++) {
        if (dists[i] > snapLimit) continue;
        const score = dists[i] + ROUTE_JUMP_WEIGHT * Math.abs(cumKm[i] - targetKm);
        const better = score < bestScore - 1e-12 ||
          (Math.abs(score - bestScore) <= 1e-12 && bestIdx !== -1 && i > bestIdx);
        if (better) {
          bestScore = score;
          bestIdx = i;
        }
        if (dists[i] < bestRawDist) bestRawDist = dists[i];
      }
      return { bestIdx, bestRawDist };
    };

    if (hasValidPrev) {
      const prevKm = cumKm[prevIndex];
      const winMinKm = Math.max(0, prevKm - 0.15);
      const odoReachKm = (hasTraveledDist && cumulativeDistKm > prevKm) ? (cumulativeDistKm + 3.0) : 0;
      const winMaxKm = Math.max(prevKm + 5.0, odoReachKm);

      let winMinDist = Infinity;
      let winBestIdx = -1;
      let winBestScore = Infinity;

      for (let i = 0; i < n; i++) {
        if (cumKm[i] < winMinKm || cumKm[i] > winMaxKm) continue;
        if (dists[i] < winMinDist) winMinDist = dists[i];
        const kmDelta = Math.abs(cumKm[i] - prevKm);
        // Backward candidates get double the jump weight: on an out-and-back with
        // identical coordinates both legs sit at the same distance, so without this
        // the lower index (outbound leg) wins the tie and drags progress backward.
        const backwardWeight = cumKm[i] < prevKm ? 2 : 1;
        const score = dists[i] + ROUTE_JUMP_WEIGHT * backwardWeight * kmDelta;
        const better = score < winBestScore - 1e-12 ||
          (Math.abs(score - winBestScore) <= 1e-12 && winBestIdx !== -1 && i > winBestIdx);
        if (better) {
          winBestScore = score;
          winBestIdx = i;
        }
      }

      const corridorLimit = Math.max(0.25, minDist + 0.15);
      if (winBestIdx !== -1 && winMinDist <= corridorLimit) {
        nearestIndex = winBestIdx;
      } else if (hasTraveledDist) {
        const fb = pickBestByTarget(cumulativeDistKm, 0, n - 1);
        if (fb.bestIdx !== -1) nearestIndex = fb.bestIdx;
      }
    } else if (hasTraveledDist && cumulativeDistKm >= 0.5) {
      const initMatch = pickBestByTarget(cumulativeDistKm, 0, n - 1);
      if (initMatch.bestIdx !== -1) {
        nearestIndex = initMatch.bestIdx;
      }
    }
  }

  const coveredKm = cumKm[nearestIndex] || 0;
  const progressPct = routeTotalKm > 0
    ? Math.min(100, Math.round((coveredKm / routeTotalKm) * 100))
    : 0;

  return {
    index:       nearestIndex,
    progressPct,
    distanceKm:  Math.round(coveredKm * 10) / 10
  };
}

/**
 * Check if a rider has deviated from the GPX route
 * @param {number} lat
 * @param {number} lng
 * @param {Array<[number, number]>} routeCoords
 * @param {number} [thresholdMeters=100]
 * @returns {{ isOffRoute: boolean, deviationMeters: number, nearestIndex: number, nearestPoint: [number, number] | null }}
 */
function checkOffRoute(lat, lng, routeCoords, thresholdMeters = 100) {
  if (!routeCoords || !routeCoords.length) {
    return { isOffRoute: false, deviationMeters: 0, nearestIndex: 0, nearestPoint: null };
  }

  if (routeCoords.length === 1) {
    const deviationMeters = Math.round(haversineKm(lat, lng, routeCoords[0][0], routeCoords[0][1]) * 1000);
    return {
      isOffRoute: deviationMeters > thresholdMeters,
      deviationMeters,
      nearestIndex: 0,
      nearestPoint: routeCoords[0]
    };
  }

  const cosLat = Math.cos(lat * Math.PI / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * cosLat;

  let minDistSq = Infinity;
  let nearestIndex = 0;
  let nearestPoint = routeCoords[0];

  for (let i = 0; i < routeCoords.length - 1; i++) {
    const a = routeCoords[i];
    const b = routeCoords[i + 1];

    const ax = (a[1] - lng) * metersPerDegLng;
    const ay = (a[0] - lat) * metersPerDegLat;
    const bx = (b[1] - lng) * metersPerDegLng;
    const by = (b[0] - lat) * metersPerDegLat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let t = 0;
    if (lenSq > 0) {
      t = -(ax * dx + ay * dy) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }

    const px = ax + t * dx;
    const py = ay + t * dy;
    const distSq = px * px + py * py;

    if (distSq < minDistSq) {
      minDistSq = distSq;
      nearestIndex = t <= 0.5 ? i : i + 1;
      nearestPoint = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    }
  }

  const deviationMeters = Math.round(Math.sqrt(minDistSq));
  const isOffRoute = deviationMeters > thresholdMeters;

  return {
    isOffRoute,
    deviationMeters,
    nearestIndex,
    nearestPoint
  };
}

/**
 * Debounced off-route state. One drifting fix must not flag a rider, and a rider
 * coming back must stay flagged until clearly inside the corridor again.
 * Reported GPS accuracy widens the corridor: a 90 m fix cannot prove a 120 m deviation.
 * @param {{ isOffRoute?: boolean, strikes?: number }|null} previous
 * @param {number} deviationMeters
 * @param {number|null} accuracyMeters
 * @param {number} [thresholdMeters=100]
 * @returns {{ isOffRoute: boolean, strikes: number }}
 */
function resolveOffRouteState(previous, deviationMeters, accuracyMeters, thresholdMeters = 100) {
  const wasOffRoute = !!(previous && previous.isOffRoute);
  const strikes = (previous && Number(previous.strikes)) || 0;
  const accuracy = Number.isFinite(accuracyMeters) && accuracyMeters > 0
    ? Math.min(accuracyMeters, thresholdMeters * 1.5)
    : 0;
  const deviation = Number.isFinite(deviationMeters) ? deviationMeters : 0;
  const effective = Math.max(0, deviation - accuracy);

  if (wasOffRoute) {
    if (effective <= thresholdMeters * 0.7) return { isOffRoute: false, strikes: 0 };
    return { isOffRoute: true, strikes };
  }
  if (effective <= thresholdMeters) return { isOffRoute: false, strikes: 0 };

  const nextStrikes = strikes + 1;
  if (nextStrikes >= 2 || effective >= thresholdMeters * 2.5) {
    return { isOffRoute: true, strikes: nextStrikes };
  }
  return { isOffRoute: false, strikes: nextStrikes };
}

/**
 * Smooth elevation values to remove sensor jitter using a 5-point moving average
 * @param {Array<{ele: number}>} points
 * @returns {Array<number>}
 */
function smoothElevations(points) {
  const n = points.length;
  if (n < 5) return points.map(p => p.ele);
  const smoothed = new Array(n);
  smoothed[0] = points[0].ele;
  smoothed[1] = (points[0].ele + points[1].ele + points[2].ele) / 3;
  smoothed[n - 1] = points[n - 1].ele;
  smoothed[n - 2] = (points[n - 3].ele + points[n - 2].ele + points[n - 1].ele) / 3;

  for (let i = 2; i < n - 2; i++) {
    smoothed[i] = (points[i - 2].ele + points[i - 1].ele + points[i].ele + points[i + 1].ele + points[i + 2].ele) / 5;
  }
  return smoothed;
}

/**
 * Detect climbs along route based on UCI / Strava standards
 * @param {Array<{ lat: number, lng: number, ele: number, distKm: number, gradePct: number }>} points
 * @param {object} [options]
 * @returns {Array<object>}
 */
function detectClimbs(points, options = {}) {
  if (!points || points.length < 5) return [];

  const minGainMeters = options.minGainMeters || 30;
  const minDistKm = options.minDistKm || 0.5;
  const minAvgGradePct = options.minAvgGradePct || 3.0;

  const smoothed = smoothElevations(points);
  const n = points.length;
  const rawClimbs = [];

  let inAscent = false;
  let startIdx = 0;
  let peakIdx = 0;
  let maxEleInSegment = -Infinity;

  for (let i = 1; i < n; i++) {
    const prevEle = smoothed[i - 1];
    const currEle = smoothed[i];
    const dEle = currEle - prevEle;

    if (!inAscent) {
      if (dEle > 0.05) {
        inAscent = true;
        startIdx = i - 1;
        peakIdx = i;
        maxEleInSegment = currEle;
      }
    } else {
      if (currEle > maxEleInSegment) {
        maxEleInSegment = currEle;
        peakIdx = i;
      }

      const dropFromPeak = maxEleInSegment - currEle;
      const distFromPeak = points[i].distKm - points[peakIdx].distKm;

      if (dropFromPeak > 15 || (distFromPeak > 0.35 && dropFromPeak > 5) || i === n - 1) {
        const endIdx = peakIdx;
        const startKm = points[startIdx].distKm;
        const endKm = points[endIdx].distKm;
        const lengthKm = Math.round((endKm - startKm) * 100) / 100;
        const startEle = Math.round(smoothed[startIdx] * 10) / 10;
        const topEle = Math.round(smoothed[endIdx] * 10) / 10;
        const elevGain = Math.round(topEle - startEle);
        const avgGrade = lengthKm > 0 ? Math.round(((elevGain / (lengthKm * 1000)) * 100) * 10) / 10 : 0;

        if (lengthKm >= minDistKm && elevGain >= minGainMeters && avgGrade >= minAvgGradePct) {
          let maxGrade = avgGrade;
          for (let k = startIdx + 1; k <= endIdx; k++) {
            const segDist = (points[k].distKm - points[k - 1].distKm) * 1000;
            if (segDist > 10) {
              const segGrade = Math.round(((points[k].ele - points[k - 1].ele) / segDist) * 100);
              if (segGrade > maxGrade && segGrade < 45) {
                maxGrade = segGrade;
              }
            }
          }

          const score = (lengthKm * 1000) * avgGrade;
          let category = 'CAT 4';
          let color = '#10B981';

          if (score >= 80000) {
            category = 'HC';
            color = '#8B5CF6';
          } else if (score >= 64000) {
            category = 'CAT 1';
            color = '#EF4444';
          } else if (score >= 32000) {
            category = 'CAT 2';
            color = '#F97316';
          } else if (score >= 16000) {
            category = 'CAT 3';
            color = '#F59E0B';
          }

          rawClimbs.push({
            id: rawClimbs.length + 1,
            name: `Tanjakan ${rawClimbs.length + 1}`,
            category,
            color,
            startIndex: startIdx,
            endIndex: endIdx,
            startKm,
            endKm,
            lengthKm,
            elevGain,
            startEle,
            topEle,
            avgGrade,
            maxGrade
          });
        }

        inAscent = false;
        maxEleInSegment = -Infinity;
        i = peakIdx;
      }
    }
  }

  return rawClimbs;
}

/**
 * Compute instantaneous grade % and altitude at given distance along route
 * @param {number} distKm
 * @param {Array<{ele: number, distKm: number}>} points
 * @returns {{ gradePct: number, ele: number }}
 */
function getLiveGrade(distKm, points) {
  if (!points || !points.length) return { gradePct: 0, ele: 0 };
  if (points.length === 1) return { gradePct: 0, ele: points[0].ele };

  let low = 0;
  let high = points.length - 1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (points[mid].distKm < distKm) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const idx = Math.min(points.length - 1, Math.max(0, low));
  const currentPt = points[idx];

  const prevIdx = Math.max(0, idx - 1);
  const nextIdx = Math.min(points.length - 1, idx + 1);

  const p0 = points[prevIdx];
  const p1 = points[nextIdx];
  const dDistM = (p1.distKm - p0.distKm) * 1000;
  const dEleM = p1.ele - p0.ele;

  let gradePct = 0;
  if (dDistM > 2) {
    gradePct = Math.round((dEleM / dDistM) * 100 * 10) / 10;
  }

  return {
    gradePct,
    ele: Math.round(currentPt.ele * 10) / 10
  };
}

/**
 * Find active or upcoming climb for rider at distKm
 * @param {number} distKm
 * @param {Array<object>} climbs
 * @returns {{ activeClimb: object|null, isUpcoming: boolean, distRemainingKm: number, elevRemainingM: number }}
 */
function getCurrentClimbStatus(distKm, climbs) {
  if (!climbs || !climbs.length) {
    return { activeClimb: null, isUpcoming: false, distRemainingKm: 0, elevRemainingM: 0 };
  }

  for (let i = 0; i < climbs.length; i++) {
    const climb = climbs[i];
    if (distKm >= climb.startKm - 0.3 && distKm <= climb.endKm) {
      const isUpcoming = distKm < climb.startKm;
      const distRemainingKm = Math.round((climb.endKm - distKm) * 10) / 10;
      
      const progressInClimb = Math.max(0, Math.min(1, (distKm - climb.startKm) / climb.lengthKm));
      const currentClimbEle = climb.startEle + (climb.elevGain * progressInClimb);
      const elevRemainingM = Math.max(0, Math.round(climb.topEle - currentClimbEle));

      return {
        activeClimb: climb,
        isUpcoming,
        distRemainingKm,
        elevRemainingM
      };
    }
  }

  return { activeClimb: null, isUpcoming: false, distRemainingKm: 0, elevRemainingM: 0 };
}

/**
 * Extract exact interpolated lat/lng coordinates for every whole kilometer along the route.
 * @param {Array<{lat: number, lng: number, distKm: number}>} points
 * @param {number} totalKm
 * @returns {Array<{km: number, lat: number, lng: number}>}
 */
function extractKilometerMilestones(points, totalKm) {
  if (!points || points.length < 2 || !totalKm || totalKm < 1) return [];
  const milestones = [];
  const maxKm = Math.floor(totalKm);
  let ptIdx = 0;

  for (let km = 1; km <= maxKm; km++) {
    while (ptIdx < points.length - 1 && points[ptIdx + 1].distKm < km) {
      ptIdx++;
    }
    if (ptIdx >= points.length - 1) break;

    const p0 = points[ptIdx];
    const p1 = points[ptIdx + 1];
    const span = p1.distKm - p0.distKm;
    let lat = p0.lat;
    let lng = p0.lng;

    if (span > 0.000001) {
      const ratio = Math.max(0, Math.min(1, (km - p0.distKm) / span));
      lat = p0.lat + ratio * (p1.lat - p0.lat);
      lng = p0.lng + ratio * (p1.lng - p0.lng);
    }

    milestones.push({
      km,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6
    });
  }

  return milestones;
}

/**
 * Check whether a rider coordinate lies within the Start area of the GPX route.
 * @param {number} lat
 * @param {number} lng
 * @param {Array<[number, number]>} routeCoords
 * @param {number} [startRadiusKm=0.5]
 * @returns {boolean}
 */
function hasPassedStartPoint(lat, lng, routeCoords, startRadiusKm = 0.5) {
  if (!Array.isArray(routeCoords) || routeCoords.length === 0) return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const startPt = routeCoords[0];
  return haversineKm(lat, lng, startPt[0], startPt[1]) <= startRadiusKm;
}

/**
 * Check whether a rider has actually reached the GPX finish line without premature
 * percentage cutoffs (e.g. 98% on long routes) or false loop-start triggers.
 * Requires passing Start first when routeCoords is present.
 * @param {object} opts
 * @returns {boolean}
 */
function hasReachedFinishLine({
  lat,
  lng,
  routeCoords,
  totalDistKm = 0,
  calcDistanceKm = 0,
  remainingKm = null,
  traveledKm = 0,
  hasPassedStart = false,
  allCpsCleared = true,
  isOffRoute = false,
  finishRadiusKm = 0.25
}) {
  if (!hasPassedStart || !allCpsCleared || isOffRoute) return false;
  if (!Array.isArray(routeCoords) || routeCoords.length < 2) return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (!Number.isFinite(totalDistKm) || totalDistKm <= 0) return false;

  const minTraveledKm = totalDistKm > 1.0 ? (totalDistKm * 0.5) : (totalDistKm * 0.35);
  if ((traveledKm || 0) < minTraveledKm) return false;

  const endPt = routeCoords[routeCoords.length - 1];
  const directDistKm = haversineKm(lat, lng, endPt[0], endPt[1]);
  const remKm = remainingKm != null
    ? Number(remainingKm)
    : Math.max(0, totalDistKm - (Number(calcDistanceKm) || 0));

  return directDistKm <= finishRadiusKm && remKm <= Math.max(finishRadiusKm, 0.3);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    haversineKm,
    totalRouteKm,
    parseGpxData,
    parseGpxToCoords,
    findNearestRoutePoint,
    checkOffRoute,
    resolveOffRouteState,
    hasPassedStartPoint,
    hasReachedFinishLine,
    smoothElevations,
    detectClimbs,
    getLiveGrade,
    getCurrentClimbStatus,
    extractKilometerMilestones
  };
}
