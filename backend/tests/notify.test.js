const test = require('node:test');
const assert = require('node:assert/strict');
const { inQuietHours } = require('../services/notify');

test('quiet hours wrap past midnight', () => {
  const hours = { enabled: true, start: '22:00', end: '08:00' };
  const night = new Date();
  night.setHours(23, 30, 0, 0);
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  assert.equal(inQuietHours(hours, night), true);
  assert.equal(inQuietHours(hours, noon), false);
});

test('disabled quiet hours never block', () => {
  assert.equal(inQuietHours({ enabled: false, start: '00:00', end: '23:59' }, new Date()), false);
});
