const test = require('node:test');
const assert = require('node:assert/strict');
const { planOutcomeMessage } = require('../services/outcomeMessages');
const { reminderKind, needsOutcome } = require('../services/visitReminders');
const { showUpRate } = require('../services/showUp');

test('not interested sends nothing', () => {
  assert.equal(planOutcomeMessage('not_interested').send, false);
});

test('missed calls share the tried-to-reach template', () => {
  for (const trigger of ['no_answer', 'voicemail', 'screened_no_answer', 'unreachable']) {
    assert.equal(planOutcomeMessage(trigger).template, 'tried_to_reach');
  }
});

test('a visit booked queues a confirmation', () => {
  assert.equal(planOutcomeMessage('appointment_booked').template, 'visit_confirmed');
});

test('reminder windows are the day before and two hours before', () => {
  const visit = new Date('2026-12-12T11:00:00+05:30');
  assert.equal(reminderKind(visit, new Date('2026-12-11T11:00:00+05:30')), 'day_before');
  assert.equal(reminderKind(visit, new Date('2026-12-12T09:00:00+05:30')), 'two_hours');
  assert.equal(reminderKind(visit, new Date('2026-12-12T10:30:00+05:30')), null);
});

test('a visit needs an outcome thirty minutes after it starts', () => {
  const visit = new Date('2026-12-12T11:00:00+05:30');
  assert.equal(needsOutcome(visit, 'scheduled', new Date('2026-12-12T11:20:00+05:30')), false);
  assert.equal(needsOutcome(visit, 'scheduled', new Date('2026-12-12T11:31:00+05:30')), true);
  assert.equal(needsOutcome(visit, 'completed', new Date('2026-12-12T12:00:00+05:30')), false);
});

test('show-up rate is completed over completed plus no-show', () => {
  assert.equal(showUpRate(0, 0), null);
  assert.equal(showUpRate(3, 1), 75);
});
