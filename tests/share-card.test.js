const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const model = require('../public/js/lib/card-model');
const cardMap = require('../public/js/lib/card-map');
const templates = require('../public/js/lib/card-templates');
const renderer = require('../public/js/lib/card-renderer');
const gpxUtils = require('../public/js/lib/gpx-utils');

// 3 short segments (111 m each, 30 s apart) + one 10-minute coffee stop.
const GPX_WITH_TIME = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="cyclopon-test">
  <trk><name>Test Ride</name><trkseg>
    <trkpt lat="0.000" lon="0.000"><ele>100</ele><time>2026-11-24T05:00:00Z</time></trkpt>
    <trkpt lat="0.000" lon="0.001"><ele>110</ele><time>2026-11-24T05:00:30Z</time></trkpt>
    <trkpt lat="0.000" lon="0.002"><ele>120</ele><time>2026-11-24T05:01:00Z</time></trkpt>
    <trkpt lat="0.000" lon="0.003"><ele>130</ele><time>2026-11-24T05:01:30Z</time></trkpt>
    <trkpt lat="0.000" lon="0.003"><ele>130</ele><time>2026-11-24T05:11:30Z</time></trkpt>
  </trkseg></trk>
</gpx>`;

const GPX_NO_TIME = `<gpx><trk><trkseg>
  <trkpt lat="-6.900" lon="107.600"><ele>700</ele></trkpt>
  <trkpt lat="-6.901" lon="107.601"><ele>705</ele></trkpt>
  <trkpt lat="-6.902" lon="107.602"><ele>710</ele></trkpt>
</trkseg></trk></gpx>`;

const TCX_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Activities><Activity Sport="Biking"><Lap><Track>
    <Trackpoint>
      <Time>2026-11-24T05:00:00Z</Time>
      <Position><LatitudeDegrees>0.000</LatitudeDegrees><LongitudeDegrees>0.000</LongitudeDegrees></Position>
      <AltitudeMeters>100</AltitudeMeters>
    </Trackpoint>
    <Trackpoint>
      <Time>2026-11-24T05:00:30Z</Time>
      <Position><LatitudeDegrees>0.000</LatitudeDegrees><LongitudeDegrees>0.001</LongitudeDegrees></Position>
      <AltitudeMeters>104</AltitudeMeters>
    </Trackpoint>
    <Trackpoint>
      <Time>2026-11-24T05:01:00Z</Time>
      <Position><LatitudeDegrees>0.000</LatitudeDegrees><LongitudeDegrees>0.002</LongitudeDegrees></Position>
      <AltitudeMeters>108</AltitudeMeters>
    </Trackpoint>
  </Track></Lap></Activity></Activities>
</TrainingCenterDatabase>`;

test('share card — formatting helpers', async (t) => {
  await t.test('formatDuration covers seconds, minutes, hours and empty values', () => {
    assert.equal(model.formatDuration(0), '0m');
    assert.equal(model.formatDuration(45), '45s');
    assert.equal(model.formatDuration(59), '59s');
    assert.equal(model.formatDuration(60), '1m');
    assert.equal(model.formatDuration(7020), '1h 57m');
    assert.equal(model.formatDuration(3600), '1h');
    assert.equal(model.formatDuration(null), null);
    assert.equal(model.formatDuration(undefined), null);
  });

  await t.test('distance and speed never render NaN', () => {
    assert.equal(model.formatDistance(45.594), '45.59');
    assert.equal(model.formatDistance(0), '0.00');
    assert.equal(model.formatDistance(undefined), '0.00');
    assert.equal(model.formatSpeed(21.04), '21.0');
    assert.equal(model.formatSpeed(null), '—');
  });

  await t.test('formatDateId is UTC-stable', () => {
    assert.equal(model.formatDateId('2026-11-24T05:12:30.000Z'), '24 NOV 2026');
    assert.equal(model.formatDateId('2026-01-02T23:30:00.000Z'), '02 JAN 2026');
    assert.equal(model.formatDateId(null), null);
    assert.equal(model.formatDateId('bukan tanggal'), null);
  });
});

test('share card — GPX parsing and metrics', async (t) => {
  await t.test('reads lat/lon, elevation and <time> per trkpt', () => {
    const points = model.parseGpxActivity(GPX_WITH_TIME);
    assert.equal(points.length, 5);
    assert.deepEqual(points[0], { lat: 0, lng: 0, ele: 100, time: Date.parse('2026-11-24T05:00:00Z') });
    assert.equal(points.filter(point => point.time !== null).length, 5);
  });

  await t.test('computes distance, elevation gain and moving time', () => {
    const built = model.buildCardModel({ fileName: 'test-ride.gpx', text: GPX_WITH_TIME });
    assert.equal(built.source, 'gpx');
    assert.equal(built.stats.distanceKm, 0.33);
    assert.equal(built.stats.elevGainM, 30);
    assert.equal(built.stats.minEle, 100);
    assert.equal(built.stats.maxEle, 130);
    assert.equal(built.stats.elapsedSec, 690);
    assert.equal(built.hasTime, true);
    assert.equal(built.startedAt, '2026-11-24T05:00:00.000Z');
  });

  await t.test('discards the 10-minute stop from moving time', () => {
    const stats = model.computeTrackStats(model.parseGpxActivity(GPX_WITH_TIME));
    assert.equal(stats.movingSec, 90);
    assert.equal(stats.elapsedSec, 690);
    assert.equal(stats.avgKmh, 13.3);
    assert.ok(stats.maxKmh >= 13 && stats.maxKmh <= 14, `unexpected maxKmh ${stats.maxKmh}`);
  });

  await t.test('falls back gracefully when the file has no timestamps', () => {
    const built = model.buildCardModel({ fileName: 'no-time.gpx', text: GPX_NO_TIME });
    assert.equal(built.hasTime, false);
    assert.equal(built.startedAt, null);
    assert.equal(built.stats.movingSec, 0);
    assert.equal(built.stats.elapsedSec, 0);
    assert.equal(built.stats.avgKmh, null);
    assert.equal(model.formatDuration(built.stats.movingSec), '0m');
    assert.equal(model.formatDateId(built.startedAt), null);
    assert.equal(built.hasElevation, true);
  });

  await t.test('supports route points (<rtept>) as well as tracks', () => {
    const rte = `<gpx><rte>
      <rtept lat="1.0" lon="1.0"><ele>10</ele></rtept>
      <rtept lat="1.001" lon="1.001"><ele>12</ele></rtept>
    </rte></gpx>`;
    const points = model.parseGpxActivity(rte);
    assert.equal(points.length, 2);
    assert.equal(points[1].ele, 12);
  });
});
test('share card — TCX parsing', async (t) => {
  await t.test('reads Trackpoint time/position/altitude', () => {
    const points = model.parseTcxActivity(TCX_SAMPLE);
    assert.equal(points.length, 3);
    assert.equal(points[0].lat, 0);
    assert.equal(points[2].lng, 0.002);
    assert.equal(points[2].ele, 108);
    assert.equal(points[1].time, Date.parse('2026-11-24T05:00:30Z'));
  });

  await t.test('builds a complete model from a .tcx file', () => {
    const built = model.buildCardModel({ fileName: 'Morning_Ride.tcx', text: TCX_SAMPLE });
    assert.equal(built.source, 'tcx');
    assert.equal(built.title, 'Morning Ride');
    assert.equal(built.stats.distanceKm, 0.22);
    assert.equal(built.stats.elevGainM, 8);
    assert.equal(built.stats.movingSec, 60);
    assert.equal(built.stats.avgKmh, 13.3);
    assert.equal(built.hasTime, true);
    assert.equal(built.hasElevation, true);
  });

  await t.test('detects format from file name even without a readable root tag', () => {
    assert.equal(model.detectActivityFormat('ride.GPX', 'bukan xml'), 'gpx');
    assert.equal(model.detectActivityFormat('ride.tcx', 'bukan xml'), 'tcx');
    assert.equal(model.detectActivityFormat('ride.fit', 'bukan xml'), null);
  });
});

test('share card — model guards', async (t) => {
  await t.test('rejects unsupported files with a typed error', () => {
    assert.throws(
      () => model.buildCardModel({ fileName: 'catatan.txt', text: 'halo dunia' }),
      (err) => err.code === model.ACTIVITY_ERROR_CODES.UNSUPPORTED_FORMAT
    );
  });

  await t.test('rejects tracks with fewer than two points', () => {
    const single = '<gpx><trk><trkseg><trkpt lat="0" lon="0"></trkpt></trkseg></trk></gpx>';
    assert.throws(
      () => model.buildCardModel({ fileName: 'single.gpx', text: single }),
      (err) => err.code === model.ACTIVITY_ERROR_CODES.EMPTY_ACTIVITY
    );
  });

  await t.test('keeps an explicit title/rider and derives one from the file name', () => {
    const derived = model.buildCardModel({ fileName: 'gravel_loop-2026.gpx', text: GPX_NO_TIME });
    assert.equal(derived.title, 'Gravel Loop 2026');
    assert.equal(derived.riderName, '');

    const explicit = model.buildCardModel({
      fileName: 'x.gpx', text: GPX_NO_TIME, title: '  Gowes Subuh  ', riderName: '  Budi  '
    });
    assert.equal(explicit.title, 'Gowes Subuh');
    assert.equal(explicit.riderName, 'Budi');
  });
});

test('share card — geometry helpers', async (t) => {
  const square = [
    { lat: -6.9, lng: 107.6 },
    { lat: -6.8, lng: 107.7 },
    { lat: -7.0, lng: 107.5 }
  ];

  await t.test('computeBbox returns bounds and centre', () => {
    const bbox = model.computeBbox(square);
    assert.equal(bbox.minLat, -7.0);
    assert.equal(bbox.maxLat, -6.8);
    assert.equal(bbox.minLng, 107.5);
    assert.equal(bbox.maxLng, 107.7);
    assert.ok(Math.abs(bbox.centerLat + 6.9) < 1e-12);
    assert.equal(model.computeBbox([]), null);
  });

  await t.test('simplifyTrack keeps endpoints and respects the budget', () => {
    const long = Array.from({ length: 1000 }, (_, i) => ({ lat: i * 1e-5, lng: i * 1e-5 }));
    const simplified = model.simplifyTrack(long, 420);
    assert.equal(simplified.length, 420);
    assert.deepEqual(simplified[0], long[0]);
    assert.deepEqual(simplified[simplified.length - 1], long[long.length - 1]);
    assert.equal(model.simplifyTrack(long.slice(0, 10), 420).length, 10);
  });

  await t.test('chaikinSmooth preserves endpoints and adds points', () => {
    const input = [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }];
    const smoothed = model.chaikinSmooth(input, 1);
    assert.equal(smoothed.length, 6);
    assert.deepEqual(smoothed[0], input[0]);
    assert.deepEqual(smoothed[smoothed.length - 1], input[2]);
  });

  await t.test('formatCaption mentions title, distance and CycloPon without speed', () => {
    const built = model.buildCardModel({ fileName: 'pagi.gpx', text: GPX_WITH_TIME });
    const caption = model.formatCaption(built);
    assert.match(caption, /^Pagi — 0\.33 km/);
    assert.match(caption, /CycloPon/);
    assert.equal(/km\/jam/i.test(caption), false, 'caption must not include speed');

    const official = model.buildCardModel({
      fileName: 'rute.gpx',
      text: GPX_WITH_TIME,
      title: 'Event Resmi',
      isOfficialRoute: true,
      eventDate: '2026-11-21'
    });
    assert.equal(official.isOfficialRoute, true);
    assert.equal(official.hasTime, false);
    assert.equal(model.formatDateId(official.startedAt), '21 NOV 2026');
    const officialCaption = model.formatCaption(official);
    assert.equal(/\d+m|\d+h|\d+s/.test(officialCaption), false, 'official route fallback caption must not emit author duration');
  });
});
test('share card — map projection & tiles', async (t) => {
  await t.test('Web Mercator world coordinates match reference values', () => {
    assert.ok(Math.abs(cardMap.lngToWorldX(107.6, 12) - 837695.7155555557) < 1e-6);
    assert.ok(Math.abs(cardMap.latToWorldY(-6.9, 12) - 544434.4625003615) < 1e-6);

    const x = cardMap.lngToWorldX(107.6, 12);
    const y = cardMap.latToWorldY(-6.9, 12);
    assert.equal(Math.floor(x / cardMap.CARD_TILE_SIZE), 3272);
    assert.equal(Math.floor(y / cardMap.CARD_TILE_SIZE), 2126);

    assert.ok(Math.abs(cardMap.worldXToLng(x, 12) - 107.6) < 1e-9);
    assert.ok(Math.abs(cardMap.worldYToLat(y, 12) - (-6.9)) < 1e-9);
  });

  await t.test('chooseZoom picks the deepest zoom that still fits', () => {
    const small = { minLat: 0, maxLat: 0, minLng: 0, maxLng: 0.003 };
    assert.equal(cardMap.chooseZoom(small, 1080, 900, 60, 16), 16);

    const indonesia = { minLat: -11, maxLat: 6, minLng: 95, maxLng: 141 };
    assert.equal(cardMap.chooseZoom(indonesia, 1080, 900, 60, 16), 4);
  });

  await t.test('tile range respects the ≤24 tile budget', () => {
    const bbox = { minLat: -7.0, maxLat: -6.8, minLng: 107.5, maxLng: 107.7 };
    const fitted = cardMap.fitZoomToTileBudget(bbox, 16, 24);
    const range = cardMap.tileRangeForBbox(bbox, fitted);
    assert.ok(range.count <= 24, `tile count ${range.count} exceeds budget`);
    assert.ok(fitted < 16, 'zoom should step down for a 20 km bbox');

    const tiny = cardMap.tileRangeForBbox({ minLat: 0, maxLat: 0, minLng: 0, maxLng: 0.0001 }, 16);
    assert.equal(tiny.count, 1);
  });

  await t.test('buildProjection keeps every point inside the padded area', () => {
    const points = [
      { lat: -7.35, lng: 108.19 },
      { lat: -7.31, lng: 108.26 },
      { lat: -7.28, lng: 108.33 }
    ];
    const projection = cardMap.buildProjection(points, 1080, 900, 60, 16, 24);
    assert.ok(projection.zoom >= 1 && projection.zoom <= 16);
    assert.ok(projection.tiles.count <= 24);
    for (const point of points) {
      const [x, y] = projection.toPixel(point.lat, point.lng);
      assert.ok(x >= 59 && x <= 1021, `x ${x} outside padded width`);
      assert.ok(y >= 59 && y <= 841, `y ${y} outside padded height`);
    }
  });

  await t.test('tile providers stay OSM-compliant and unique per request', () => {
    assert.equal(cardMap.CARD_TILE_PROVIDER_IDS.length, 3);
    for (const id of cardMap.CARD_TILE_PROVIDER_IDS) {
      const provider = cardMap.getTileProvider(id);
      assert.ok(provider.url(12, 3272, 2126).startsWith('https://'));
      assert.ok(provider.attribution.length > 0);
    }
    assert.match(cardMap.getTileProvider('osm').attribution, /OpenStreetMap/);
    assert.match(cardMap.getTileProvider('cyclosm').attribution, /OpenStreetMap/);
    assert.equal(cardMap.getTileProvider('tidak-ada').id, 'osm');

    const projection = cardMap.buildProjection([{ lat: 0, lng: 0 }, { lat: 0.001, lng: 0.001 }], 600, 400, 20, 16, 24);
    assert.equal(cardMap.tilesForProjection(projection, cardMap.getTileProvider('osm')).length, projection.tiles.count);

    // Full-viewport tile coverage check across a tall card canvas
    const route = [
      { lat: -7.7829, lng: 110.3671 },
      { lat: -7.7345, lng: 110.4022 },
      { lat: -7.7118, lng: 110.3518 }
    ];
    const tallProj = cardMap.buildProjection(route, 1080, 1210, { top: 147, right: 74, bottom: 109, left: 74 }, 16, 24);
    const tilePx = tallProj.tiles.tileSizePx;
    assert.ok(tallProj.tiles.count <= 24, `expected <= 24 tiles, got ${tallProj.tiles.count}`);
    assert.ok(tallProj.tiles.minX * tilePx + tallProj.offsetX <= 0, 'mosaic must cover left edge');
    assert.ok((tallProj.tiles.maxX + 1) * tilePx + tallProj.offsetX >= 1080, 'mosaic must cover right edge');
    assert.ok(tallProj.tiles.minY * tilePx + tallProj.offsetY <= 0, 'mosaic must cover top edge');
    assert.ok((tallProj.tiles.maxY + 1) * tilePx + tallProj.offsetY >= 1210, 'mosaic must cover bottom edge');
  });

  await t.test('falls back to the next provider when the preferred one fails', async () => {
    assert.deepEqual(cardMap.getTileFallbackChain('cyclosm').map(p => p.id), ['cyclosm', 'osm', 'esri']);
    assert.deepEqual(cardMap.getTileFallbackChain('esri').map(p => p.id), ['esri', 'osm']);
    assert.deepEqual(cardMap.getTileFallbackChain('tidak-ada').map(p => p.id), ['osm', 'esri']);

    const originalDocument = globalThis.document;
    const originalImage = globalThis.Image;
    const created = [];
    const urls = [];

    // Minimal DOM: a canvas whose 2D context counts drawn tiles.
    globalThis.document = {
      createElement(tag) {
        if (tag !== 'canvas') return {};
        const canvas = { width: 0, height: 0, drawn: 0 };
        canvas.getContext = () => ({ drawImage() { canvas.drawn++; } });
        created.push(canvas);
        return canvas;
      }
    };
    // CyclOSM host is unreachable, OSM loads fine.
    globalThis.Image = class {
      set src(value) {
        urls.push(value);
        if (value.includes('cyclosm')) this.onerror && this.onerror();
        else this.onload && this.onload();
      }
    };

    try {
      const projection = cardMap.buildProjection([{ lat: 0, lng: 0 }, { lat: 0.002, lng: 0.002 }], 600, 400, 20, 16, 24);
      const mosaic = await cardMap.renderTileMosaic({
        projection,
        provider: cardMap.getTileProvider('cyclosm'),
        width: 600,
        height: 400
      });

      assert.equal(mosaic.ok, true);
      assert.equal(mosaic.providerId, 'osm');
      assert.equal(mosaic.fallbackFrom, 'cyclosm');
      assert.match(mosaic.attribution, /OpenStreetMap/);
      assert.equal(mosaic.tilesLoaded, projection.tiles.count);
      assert.equal(mosaic.partial, false);
      assert.ok(urls.some(url => url.includes('cyclosm')), 'preferred provider is tried first');
      assert.ok(urls.some(url => url.includes('tile.openstreetmap.org')), 'fallback provider is used');
      assert.equal(created.length, 2, 'one canvas per attempted provider');
      assert.equal(created[0].drawn, 0, 'failed provider draws nothing');
      assert.equal(created[1].drawn, projection.tiles.count);
    } finally {
      globalThis.Image = originalImage;
      if (originalDocument === undefined) delete globalThis.document;
      else globalThis.document = originalDocument;
    }
  });

  await t.test('reports every provider failing instead of throwing', async () => {
    const originalDocument = globalThis.document;
    const originalImage = globalThis.Image;
    globalThis.document = {
      createElement() {
        const canvas = { width: 0, height: 0 };
        canvas.getContext = () => ({ drawImage() { throw new Error('tainted'); } });
        return canvas;
      }
    };
    globalThis.Image = class {
      set src(_value) { this.onerror && this.onerror(); }
    };
    try {
      const projection = cardMap.buildProjection([{ lat: 0, lng: 0 }, { lat: 0.002, lng: 0.002 }], 600, 400, 20, 16, 24);
      const mosaic = await cardMap.renderTileMosaic({
        projection,
        provider: cardMap.getTileProvider('cyclosm'),
        width: 600,
        height: 400
      });
      assert.equal(mosaic.ok, false);
      assert.equal(mosaic.reason, 'tiles-unavailable');
    } finally {
      globalThis.Image = originalImage;
      if (originalDocument === undefined) delete globalThis.document;
      else globalThis.document = originalDocument;
    }
  });
});
test('share card — templates & sizes', async (t) => {
  await t.test('ships eight distinct themes across dark, editorial, and offline styles', () => {
    assert.equal(templates.CARD_TEMPLATES.length, 8);
    const ids = templates.CARD_TEMPLATES.map(template => template.id);
    assert.deepEqual(ids, [
      'night-neon',
      'paper-topo',
      'brutalist-mono',
      'peloton-emerald',
      'gravel-clay',
      'audax-blueprint',
      'crimson-crit',
      'dawn-gold'
    ]);
    assert.equal(new Set(templates.CARD_TEMPLATES.map(template => template.palette.bgTop)).size, 8);
    assert.equal(templates.CARD_TEMPLATES.filter(template => template.map.enabled).length, 6);
    assert.equal(templates.getCardTemplate('brutalist-mono').map.enabled, false);
    assert.equal(templates.getCardTemplate('audax-blueprint').map.enabled, false);
  });

  await t.test('exposes Story / Feed / Square at 1080 px wide', () => {
    assert.deepEqual(templates.CARD_SIZE_ORDER, ['story', 'feed', 'square']);
    for (const sizeId of templates.CARD_SIZE_ORDER) {
      assert.equal(templates.getCardSize(sizeId).width, 1080);
    }
    assert.equal(templates.getCardSize('story').height, 1920);
    assert.equal(templates.getCardSize('feed').height, 1350);
    assert.equal(templates.getCardSize('square').height, 1080);
    assert.equal(templates.getCardSize('nope').id, 'story');
  });

  await t.test('metricsFor scales typography and never returns sub-pixel fonts', () => {
    const story = templates.metricsFor(templates.getCardSize('story'));
    assert.equal(story.base, 1);
    assert.ok(story.pad > 0 && story.titleFont > 0 && story.heroFont > 0);
    assert.ok(story.heroFont <= 1920 * 0.135 + 1);
  });
});

test('share card — renderer entry guards', async (t) => {
  await t.test('rejects a missing canvas before touching the DOM', async () => {
    await assert.rejects(
      () => renderer.renderActivityCard({ canvas: null, model: { points: [] } }),
      /Canvas tidak tersedia/
    );
  });

  await t.test('rejects an invalid model', async () => {
    await assert.rejects(
      () => renderer.renderActivityCard({ canvas: { getContext() { return {}; } }, model: { points: [] } }),
      /Model aktivitas tidak valid/
    );
  });
});

test('share card — real GPX fixture stays consistent with gpx-utils', async (t) => {
  const filePath = path.join(__dirname, '..', 'public', 'gpx', '437.gpx');
  if (!fs.existsSync(filePath)) {
    t.skip('public/gpx/437.gpx not present');
    return;
  }
  const text = fs.readFileSync(filePath, 'utf8');

  await t.test('elevation gain matches parseGpxData exactly', () => {
    const built = model.buildCardModel({ fileName: '437.gpx', text });
    const legacy = gpxUtils.parseGpxData(text);
    assert.equal(built.stats.elevGainM, legacy.stats.elevGain);
    assert.equal(built.stats.elevLossM, legacy.stats.elevLoss);
    assert.ok(Math.abs(built.stats.distanceKm - legacy.stats.totalKm) < 0.1, 'distance should match within 0.1 km');
  });

  await t.test('timestamps create a plausible moving/elapsed split', () => {
    const built = model.buildCardModel({ fileName: '437.gpx', text });
    assert.equal(built.hasTime, true);
    assert.ok(built.stats.movingSec > 0);
    assert.ok(built.stats.movingSec < built.stats.elapsedSec, 'moving time must exclude stops');
    assert.ok(built.stats.avgKmh > 5 && built.stats.avgKmh < 45, `unexpected avg ${built.stats.avgKmh}`);
    assert.match(built.startedAt, /^\d{4}-\d{2}-\d{2}T/);
  });

  await t.test('the card projection stays inside the tile budget', () => {
    const built = model.buildCardModel({ fileName: '437.gpx', text });
    const projection = cardMap.buildProjection(built.points, 1080, 1190, 74, 16, 24);
    assert.ok(projection.tiles.count <= 24);
    assert.ok(projection.zoom >= 10 && projection.zoom <= 16, `unexpected zoom ${projection.zoom}`);
  });
});

test('share card — Ride Card participant metadata & naming', async (t) => {
  await t.test('formatRoleLabel maps rider, sweeper, marshall, medic and defaults to Rider', () => {
    assert.equal(model.formatRoleLabel('rider'), 'Rider');
    assert.equal(model.formatRoleLabel('SWEEPER'), 'Sweeper');
    assert.equal(model.formatRoleLabel('marshall'), 'Marshall');
    assert.equal(model.formatRoleLabel('medic'), 'Medis');
    assert.equal(model.formatRoleLabel(''), 'Rider');
  });

  await t.test('formatParticipantPosterMeta locks event title and participant identity for all roles', () => {
    const riderMeta = model.formatParticipantPosterMeta(
      { name: 'Budi Santoso', bib: '001', role: 'rider' },
      { name: 'Tour de Gravel 2026', date: '2026-11-25' }
    );
    assert.equal(riderMeta.title, 'Tour de Gravel 2026');
    assert.equal(riderMeta.riderName, 'Budi Santoso · BIB #001');
    assert.equal(riderMeta.roleLabel, 'Rider');
    assert.equal(riderMeta.roleKey, 'rider');

    const sweeperMeta = model.formatParticipantPosterMeta(
      { name: 'Doni', bib: 'SWEEP-01', role: 'sweeper' },
      { name: 'Audax 300K', date: '2026-10-10' }
    );
    assert.equal(sweeperMeta.title, 'Audax 300K');
    assert.equal(sweeperMeta.riderName, 'Doni · BIB #SWEEP-01 · SWEEPER');
    assert.equal(sweeperMeta.roleLabel, 'Sweeper');
    assert.equal(sweeperMeta.roleKey, 'sweeper');

    const medicMeta = model.formatParticipantPosterMeta(
      { name: 'Sari', bib: 'MED-1', role: 'medic' },
      { name: 'Audax 300K', date: '2026-10-10' }
    );
    assert.equal(medicMeta.riderName, 'Sari · BIB #MED-1 · MEDIS');
    assert.equal(medicMeta.roleLabel, 'Medis');
  });

  await t.test('buildCardModel preserves roleLabel and formatCaption uses Ride card wording', () => {
    const built = model.buildCardModel({
      fileName: 'track.gpx',
      text: GPX_WITH_TIME,
      title: 'Tour de Gravel 2026',
      riderName: 'Agus · BIB #RC-1 · MARSHALL',
      roleLabel: 'Marshall'
    });
    assert.equal(built.title, 'Tour de Gravel 2026');
    assert.equal(built.riderName, 'Agus · BIB #RC-1 · MARSHALL');
    assert.equal(built.roleLabel, 'Marshall');
    assert.equal(model.formatCaption(null), 'Ride card dari CycloPon');
  });

  await t.test('poster renderer never displays speed metrics', () => {
    const rendererSrc = fs.readFileSync(path.join(__dirname, '..', 'public/js/lib/card-renderer.js'), 'utf8');
    assert.equal(/KECEPATAN RATA-RATA|AVG SPEED|MAX SPEED/i.test(rendererSrc), false, 'card-renderer.js must not display speed metrics');
  });

  await t.test('UI labels use RIDE CARD instead of POSTER GOWES or KARTU AKTIVITAS and nav hides RIDE CARD', () => {
    const root = path.join(__dirname, '..');
    const allChecked = [
      'public/index.html',
      'public/js/pages/landing.js',
      'public/js/pages/install.js',
      'public/js/pages/ala-ultra-register.js',
      'public/js/pages/jersey.js',
      'public/js/pages/share-card.js',
      'public/js/lib/card-renderer.js'
    ];
    for (const rel of allChecked) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.equal(/KARTU AKTIVITAS/i.test(content), false, `${rel} should not contain KARTU AKTIVITAS`);
      assert.equal(/POSTER GOWES/i.test(content), false, `${rel} should not contain POSTER GOWES`);
    }
    for (const rel of ['public/js/pages/share-card.js', 'public/js/lib/card-renderer.js']) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.match(content, /RIDE CARD/);
    }
    for (const rel of ['public/index.html', 'public/js/pages/landing.js', 'public/js/pages/install.js', 'public/js/pages/ala-ultra-register.js', 'public/js/pages/jersey.js', 'public/js/pages/share-card.js']) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.equal(/href="\/share"/i.test(content), false, `${rel} navbar/drawer should hide /share link for now`);
    }
    const installSrc = fs.readFileSync(path.join(root, 'public/js/pages/install.js'), 'utf8');
    assert.equal(/cyclopon\.com/i.test(installSrc), false, 'install.js must not reference cyclopon.com');
    assert.match(installSrc, /https:\/\/cyclopon\.my\.id/);
  });

  await t.test('no UI, manifest, service worker, or page references deprecated CP logo assets', () => {
    const root = path.join(__dirname, '..');
    const filesToCheck = [
      'public/index.html',
      'public/manifest.json',
      'public/sw.js',
      'public/js/lib/gps-keeper.js'
    ];
    const pagesDir = path.join(root, 'public', 'js', 'pages');
    for (const entry of fs.readdirSync(pagesDir)) {
      if (entry.endsWith('.js')) filesToCheck.push(`public/js/pages/${entry}`);
    }
    const deprecatedRe = /\/icons\/(?:logo-emblem|logo-emblem-dark|logo\.svg|icon-192|icon-512)/i;
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.equal(deprecatedRe.test(content), false, `${rel} still references deprecated logo icon`);
    }
  });

  await t.test('no header, drawer, or page renders inline // tagline after CYCLOPON wordmark', () => {
    const root = path.join(__dirname, '..');
    const filesToCheck = ['public/index.html'];
    const pagesDir = path.join(root, 'public', 'js', 'pages');
    for (const entry of fs.readdirSync(pagesDir)) {
      if (entry.endsWith('.js')) filesToCheck.push(`public/js/pages/${entry}`);
    }
    const taglineClassRe = /(?:brand-spec-label|mobile-nav-spec|hub-title-accent|header-meta-tag)/;
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.equal(taglineClassRe.test(content), false, `${rel} should not render inline tagline next to CYCLOPON`);
    }
  });

  await t.test('top navigation bars and mobile drawer include explicit BERANDA link', () => {
    const root = path.join(__dirname, '..');
    const navFiles = [
      'public/index.html',
      'public/js/pages/landing.js',
      'public/js/pages/share-card.js',
      'public/js/pages/install.js',
      'public/js/pages/guide.js',
      'public/js/pages/register.js'
    ];
    for (const rel of navFiles) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.match(content, /href="\/"[^>]*>[\s\S]*?BERANDA/);
    }
  });

  await t.test('top navigation bars and mobile drawer hide RACE CONTROL link and app.js exposes secret admin triggers', () => {
    const root = path.join(__dirname, '..');
    const navFiles = [
      'public/index.html',
      'public/js/pages/landing.js',
      'public/js/pages/share-card.js',
      'public/js/pages/install.js',
      'public/js/pages/ala-ultra-register.js'
    ];
    for (const rel of navFiles) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.match(content, /href="\/register"[^>]*>[\s\S]*?>DAFTAR(?:<\/span>)/);
      assert.equal(/href="\/(admin|winata)"/.test(content), false, `${rel} should keep admin panel hidden from public navigation`);
    }
    const appSrc = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
    assert.match(appSrc, /initAdminAccessTriggers/);
    assert.match(appSrc, /Router\.navigate\('\/winata'\)/);
  });

  await t.test('buildCardModelFromPoints builds stats from server position_history rows', () => {
    const built = model.buildCardModelFromPoints({
      points: [
        { latitude: -7.7829, longitude: 110.3671, recorded_at: '2026-11-15 06:00:00' },
        { latitude: -7.7612, longitude: 110.3814, recorded_at: '2026-11-15 06:10:00' },
        { latitude: -7.7345, longitude: 110.4022, recorded_at: '2026-11-15 06:22:00' }
      ],
      source: 'traccar',
      title: 'CycloPon Gravel Test',
      riderName: 'Budi · BIB #007 · RIDER',
      roleLabel: 'Rider'
    });
    assert.equal(built.source, 'traccar');
    assert.equal(built.points.length, 3);
    assert.ok(built.stats.distanceKm > 5);
    assert.equal(built.stats.elapsedSec, 1320);
    assert.equal(built.hasElevation, false);
    assert.equal(built.title, 'CycloPon Gravel Test');
  });

  await t.test('share-card auto-loads server history/GPX and Rider Hub + Results link to /share', () => {
    const root = path.join(__dirname, '..');
    const shareSrc = fs.readFileSync(path.join(root, 'public/js/pages/share-card.js'), 'utf8');
    const riderSetupSrc = fs.readFileSync(path.join(root, 'public/js/pages/rider-setup.js'), 'utf8');
    const resultsSrc = fs.readFileSync(path.join(root, 'public/js/pages/event-results.js'), 'utf8');

    assert.match(shareSrc, /<main class="share-main">/);
    assert.match(shareSrc, /share-gate-grid/);
    assert.match(shareSrc, /\/history\?rider_id=/);
    assert.match(shareSrc, /\/gpx\/download/);
    assert.match(riderSetupSrc, /href="\/share"/);
    assert.match(resultsSrc, /href="\/share\?event=\$\{event\.id\}"/);
  });

  await t.test('mobile footer centers CYCLOPON brand block cleanly', () => {
    const globalCss = fs.readFileSync(path.join(__dirname, '..', 'public/css/global.css'), 'utf8');
    assert.match(globalCss, /@media\s*\(max-width:\s*768px\)[\s\S]*?\.footer-brand-info\s*\{[^}]*align-items:\s*center;[^}]*text-align:\s*center;/);
  });

  await t.test('desktop top header hides brand logo mark while mobile header keeps it visible', () => {
    const globalCss = fs.readFileSync(path.join(__dirname, '..', 'public/css/global.css'), 'utf8');
    assert.match(globalCss, /\.landing-nav\s+\.brand-logo-mark\s*\{[^}]*display:\s*none;/);
    assert.match(globalCss, /@media\s*\(max-width:\s*768px\)[\s\S]*?\.landing-nav\s+\.brand-logo-mark\s*\{[^}]*display:\s*block;/);
  });

  await t.test('official new CycloPon logo assets exist and are wired into HTML, manifest, SW, and pages', () => {
    const root = path.join(__dirname, '..');
    const requiredAssets = [
      'public/icons/cyclopon-mark.svg',
      'public/icons/cyclopon-mark-dark.svg',
      'public/icons/app-icon-192.png',
      'public/icons/app-icon-512.png',
      'public/icons/apple-touch-icon.png'
    ];
    for (const rel of requiredAssets) {
      assert.equal(fs.existsSync(path.join(root, rel)), true, `missing logo asset ${rel}`);
    }

    const indexHtml = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
    const manifestJson = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8'));
    const swJs = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');

    assert.match(indexHtml, /\/icons\/cyclopon-mark\.svg/);
    assert.match(indexHtml, /\/icons\/apple-touch-icon\.png/);
    assert.ok(Array.isArray(manifestJson.icons) && manifestJson.icons.length >= 2);
    assert.ok(manifestJson.icons.some(icon => icon.src === '/icons/app-icon-192.png'));
    assert.ok(manifestJson.icons.some(icon => icon.src === '/icons/app-icon-512.png'));
    assert.match(swJs, /\/icons\/cyclopon-mark\.svg/);
    assert.match(swJs, /\/icons\/app-icon-512\.png/);
  });
});