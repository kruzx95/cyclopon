const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBattery } = require('../public/js/lib/utils');

test('Telemetry Precision & Battery Normalization Engine', async (t) => {
  await t.test('normalizeBattery: handles standard percentages (0-100)', () => {
    assert.equal(normalizeBattery(100), 100);
    assert.equal(normalizeBattery(85), 85);
    assert.equal(normalizeBattery(0), 0);
    assert.equal(normalizeBattery('75'), 75);
    assert.equal(normalizeBattery('92%'), 92);
  });

  await t.test('normalizeBattery: handles normalized fractions (0.0 - 1.0)', () => {
    assert.equal(normalizeBattery(0.85), 85);
    assert.equal(normalizeBattery(0.50), 50);
    assert.equal(normalizeBattery(1.0), 100);
    assert.equal(normalizeBattery(0.05), 5);
  });

  await t.test('normalizeBattery: converts Li-ion single-cell voltage (2.8V - 4.5V) accurately', () => {
    // 4.20V should be 100%
    assert.equal(normalizeBattery(4.20), 100);
    // 3.825V should be ~50%
    const mid = normalizeBattery(3.825);
    assert.ok(mid >= 48 && mid <= 52, `Expected ~50%, got ${mid}`);
    // 3.45V should be 0%
    assert.equal(normalizeBattery(3.45), 0);
    // Voltage below 3.45V is clamped to 0%
    assert.equal(normalizeBattery(3.20), 0);
  });

  await t.test('normalizeBattery: converts millivolts (2500mV - 5000mV)', () => {
    assert.equal(normalizeBattery(4200), 100);
    const mid = normalizeBattery(3825);
    assert.ok(mid >= 48 && mid <= 52, `Expected ~50%, got ${mid}`);
    assert.equal(normalizeBattery(3400), 0);
  });

  await t.test('normalizeBattery: handles 12V vehicle battery systems', () => {
    assert.equal(normalizeBattery(12.8), 100);
    assert.equal(normalizeBattery(12.3), 50);
    assert.equal(normalizeBattery(11.5), 0);
  });

  await t.test('normalizeBattery: safely handles invalid or missing inputs', () => {
    assert.equal(normalizeBattery(null), null);
    assert.equal(normalizeBattery(undefined), null);
    assert.equal(normalizeBattery(''), null);
    assert.equal(normalizeBattery('abc'), null);
    assert.equal(normalizeBattery(-10), null);
  });

});

