const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('production compose uses raised limits, JVM heap, and bounded logs', () => {
  const compose = read('docker-compose.prod.yml');

  const appBlock = compose.slice(compose.indexOf('container_name: cyclopon-app'), compose.indexOf('container_name: cyclopon-traccar'));
  assert.match(appBlock, /mem_limit:\s*1536m/);
  assert.match(appBlock, /NODE_OPTIONS=--max-old-space-size=1024/);

  const traccarBlock = compose.slice(compose.indexOf('container_name: cyclopon-traccar'));
  assert.match(traccarBlock, /mem_limit:\s*1536m/);
  assert.match(traccarBlock, /JAVA_TOOL_OPTIONS=-Xms128m -Xmx1024m/);

  const proxyBlock = compose.slice(compose.indexOf('container_name: cyclopon-proxy'), compose.indexOf('container_name: cyclopon-app'));
  assert.match(proxyBlock, /mem_limit:\s*384m/);

  assert.ok((compose.match(/max-size:\s*"10m"/g) || []).length >= 3);
  assert.ok((compose.match(/max-file:\s*"3"/g) || []).length >= 3);
});

test('Traccar logs to stdout for Docker rotation', () => {
  const config = read('docker/traccar/traccar.xml');
  assert.match(config, /<entry key='logger\.console'>true<\/entry>/);
  assert.equal(config.includes('logger.file'), false);
});

test('event checklist documents new VPS and container limits', () => {
  const checklist = read('EVENT-JANUARI-2027.md');
  assert.match(checklist, /16 GB/);
  assert.match(checklist, /1536MiB/);
  assert.match(checklist, /384MiB/);
  assert.match(checklist, /hanya diterapkan setelah VPS/i);
  assert.match(checklist, /SESSION_SECRET/);
  assert.match(checklist, /ADMIN_PASSWORD/);
  assert.match(checklist, /TRACCAR_PASS/);
});
