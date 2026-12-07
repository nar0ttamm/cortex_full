const test = require('node:test');
const assert = require('node:assert/strict');
const { isDialableStatus, DIALABLE_STATUSES } = require('../services/queueDial');

test('only queued and retry_scheduled are dialable', () => {
  assert.deepEqual(DIALABLE_STATUSES, ['queued', 'retry_scheduled']);
  for (const status of ['failed', 'cancelled', 'processing', 'calling', 'max_attempts_reached', '']) {
    assert.equal(isDialableStatus(status), false, status);
  }
  assert.equal(isDialableStatus('queued'), true);
  assert.equal(isDialableStatus('retry_scheduled'), true);
});
