const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db/database');
const {
  enqueuePageView,
  flushQueue,
  getQueueSize,
  stopQueue,
  startQueue,
  pruneOldPageViews,
  pruneOldPositions
} = require('../lib/traffic-queue');

test('In-Memory Traffic Analytics Batch Queue', async (t) => {
  const TEST_IP_HASH = 'test_batch_hash_99';

  await t.test('enqueues items in-memory without synchronous DB writes', async () => {
    startQueue(10000); // Set high flush interval to test buffering

    const beforeDbCount = db.db.prepare("SELECT COUNT(*) as count FROM page_views WHERE ip_hash = ?").get(TEST_IP_HASH).count;

    enqueuePageView({
      path: '/watch/1',
      event_id: 1,
      ip_hash: TEST_IP_HASH,
      user_agent: 'BatchTestAgent'
    });
    enqueuePageView({
      path: '/watch/2',
      event_id: 2,
      ip_hash: TEST_IP_HASH,
      user_agent: 'BatchTestAgent'
    });

    assert.equal(getQueueSize(), 2, 'Queue should hold 2 items in memory');

    const midDbCount = db.db.prepare("SELECT COUNT(*) as count FROM page_views WHERE ip_hash = ?").get(TEST_IP_HASH).count;
    assert.equal(midDbCount, beforeDbCount, 'DB should not have written items synchronously yet');
  });

  await t.test('flushQueue writes all buffered items in a single transaction', async () => {
    const flushedCount = flushQueue();
    assert.equal(flushedCount, 2);
    assert.equal(getQueueSize(), 0, 'Queue should be empty after flush');

    const afterDbCount = db.db.prepare("SELECT COUNT(*) as count FROM page_views WHERE ip_hash = ?").get(TEST_IP_HASH).count;
    assert.equal(afterDbCount, 2, 'DB should now contain the 2 flushed records');
  });

  await t.test('auto-flushes when batch size threshold is reached', async () => {
    // Enqueue 55 items when batch threshold is 50
    for (let i = 0; i < 55; i++) {
      enqueuePageView({
        path: `/page/${i}`,
        event_id: 1,
        ip_hash: TEST_IP_HASH,
        user_agent: 'BatchTestAgent'
      });
    }

    // 50 should have auto-flushed, 5 should remain
    assert.equal(getQueueSize(), 5);

    // Final flush
    flushQueue();
    assert.equal(getQueueSize(), 0);
  });

  await t.test('pruneOldPageViews removes records older than retention threshold', async () => {
    const PRUNE_HASH = 'test_prune_hash_88';

    // Insert an old record (>60 days ago) and a recent record (5 days ago)
    db.db.prepare(
      "INSERT INTO page_views (path, ip_hash, user_agent, viewed_at) VALUES ('/old-visit', ?, 'PruneAgent', datetime('now', '-75 days'))"
    ).run(PRUNE_HASH);

    db.db.prepare(
      "INSERT INTO page_views (path, ip_hash, user_agent, viewed_at) VALUES ('/recent-visit', ?, 'PruneAgent', datetime('now', '-5 days'))"
    ).run(PRUNE_HASH);

    const beforeCount = db.db.prepare("SELECT COUNT(*) as count FROM page_views WHERE ip_hash = ?").get(PRUNE_HASH).count;
    assert.equal(beforeCount, 2, 'Should have inserted 2 test records');

    const deleted = pruneOldPageViews(60);
    assert.ok(deleted >= 1, 'Should have pruned at least the old record');

    const remainingRows = db.db.prepare("SELECT path FROM page_views WHERE ip_hash = ?").all(PRUNE_HASH);
    assert.equal(remainingRows.length, 1, 'Only recent record should remain');
    assert.equal(remainingRows[0].path, '/recent-visit');

    // Clean up test prune hash
    db.db.prepare("DELETE FROM page_views WHERE ip_hash = ?").run(PRUNE_HASH);
  });

  await t.test('pruneOldPositions is opt-in and only removes rows older than the threshold', () => {
    const ev = db.createEvent.run({ name: 'Prune Positions Test', date: '2026-01-01' });
    const eventId = Number(ev.lastInsertRowid);
    const rider = db.createRider.run({ event_id: eventId, bib: 'PR-01', name: 'Prune Rider', pin: '1234' });
    const riderId = Number(rider.lastInsertRowid);

    db.db.prepare(
      "INSERT INTO position_history (event_id, rider_id, latitude, longitude, distance_km, recorded_at) VALUES (?, ?, 0, 0, 1, datetime('now', '-5000 days'))"
    ).run(eventId, riderId);
    db.db.prepare(
      "INSERT INTO position_history (event_id, rider_id, latitude, longitude, distance_km, recorded_at) VALUES (?, ?, 0, 0, 2, datetime('now', '-5 days'))"
    ).run(eventId, riderId);

    assert.equal(pruneOldPositions(0), 0, 'disabled when retentionDays <= 0');
    const deleted = pruneOldPositions(4000);
    assert.ok(deleted >= 1, 'old position row should be pruned');
    const remaining = db.db.prepare('SELECT COUNT(*) AS c FROM position_history WHERE event_id = ?').get(eventId).c;
    assert.equal(remaining, 1, 'recent position row must stay');

    db.db.prepare('DELETE FROM position_history WHERE event_id = ?').run(eventId);
    db.db.prepare('DELETE FROM riders WHERE event_id = ?').run(eventId);
    db.db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
  });

  await t.test('teardown', async () => {
    stopQueue();
    db.db.prepare("DELETE FROM page_views WHERE ip_hash = ?").run(TEST_IP_HASH);
  });
});
