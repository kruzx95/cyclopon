const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'live-map.js'), 'utf8');

test('live map coalesces leaderboard renders through a frame scheduler', () => {
  assert.match(src, /function scheduleLeaderboardUpdate\s*\(/);
  assert.match(src, /requestAnimationFrame/);
  const start = src.indexOf('function updateRiderPosition(');
  assert.ok(start !== -1, 'updateRiderPosition must exist');
  const rest = src.slice(start + 1);
  const nextFn = rest.indexOf('\n  function ');
  const body = rest.slice(0, nextFn === -1 ? undefined : nextFn);
  assert.match(body, /scheduleLeaderboardUpdate\(\)/);
  assert.equal(body.includes('updateLeaderboard();'), false);
});
