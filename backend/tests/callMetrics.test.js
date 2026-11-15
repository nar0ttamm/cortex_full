const { test } = require('node:test');
const assert = require('node:assert/strict');
const { callAggregateSql, normalizeCallMetrics, NOT_CONNECTED_OUTCOMES } = require('../services/callMetrics');

test('system failures are counted apart from attempted calls', () => {
  const sql = callAggregateSql('c');
  assert.match(sql, /= 'failed'\)::int AS system_failed/);
  assert.match(sql, /<> 'failed'\)::int AS attempted/);
});

test('connected calls need talk time and exclude no-answer outcomes', () => {
  const sql = callAggregateSql('c');
  assert.match(sql, /duration_seconds, 0\) > 0/);
  for (const outcome of NOT_CONNECTED_OUTCOMES) assert.ok(sql.includes(`'${outcome}'`));
});

test('metrics normalise to numbers with zero defaults', () => {
  const m = normalizeCallMetrics({ attempted: '11', connected: '10', system_failed: null });
  assert.equal(m.attempted, 11);
  assert.equal(m.connected, 10);
  assert.equal(m.system_failed, 0);
  assert.equal(m.billable_minutes, 0);
});
