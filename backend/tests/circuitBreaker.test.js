const test = require('node:test');
const assert = require('node:assert/strict');
const { emptyState, recordSystemFailure, canDial, recordProbeResult, resetBreaker } = require('../services/circuitBreaker');

test('five system failures within 10 minutes open the breaker', () => {
  let state = emptyState();
  const start = Date.parse('2026-12-08T10:00:00Z');
  for (let i = 0; i < 5; i += 1) state = recordSystemFailure(state, start + i * 1000);
  const gate = canDial(state, start + 6000);
  assert.equal(gate.ok, false);
  assert.match(gate.reason, /paused/);
});

test('after the pause one probe is allowed and success closes the breaker', () => {
  let state = emptyState();
  const start = Date.parse('2026-12-08T10:00:00Z');
  for (let i = 0; i < 5; i += 1) state = recordSystemFailure(state, start);
  const later = start + 16 * 60 * 1000;
  const gate = canDial(state, later);
  assert.equal(gate.ok, true);
  assert.equal(gate.probe, true);
  state = recordProbeResult(state, true, later);
  assert.equal(canDial(state, later).ok, true);
  assert.equal(canDial(state, later).probe, false);
});

test('a failed probe pauses again and manual reset clears it', () => {
  let state = emptyState();
  const start = Date.parse('2026-12-08T10:00:00Z');
  for (let i = 0; i < 5; i += 1) state = recordSystemFailure(state, start);
  const later = start + 16 * 60 * 1000;
  state = recordProbeResult(state, false, later);
  assert.equal(canDial(state, later + 1000).ok, false);
  state = resetBreaker();
  assert.equal(canDial(state, later).ok, true);
});
