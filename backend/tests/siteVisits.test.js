const test = require('node:test');
const assert = require('node:assert/strict');
const { slotDecision, nextSlotStarts, isDirectVisitYes, normalizeSiteVisits, DEFAULT_SITE_VISITS } = require('../services/siteVisits');

const mondayClosed = { ...DEFAULT_SITE_VISITS, days: [0, 2, 3, 4, 5, 6] };

test('defaults are 10:00 to 18:00, 60 minutes, capacity 3', () => {
  const cfg = normalizeSiteVisits({});
  assert.equal(cfg.start, '10:00');
  assert.equal(cfg.end, '18:00');
  assert.equal(cfg.slot_minutes, 60);
  assert.equal(cfg.capacity, 3);
});

test('Saturday 11:00 is bookable when the slot is empty', () => {
  const when = new Date('2026-12-12T11:00:00+05:30');
  const now = new Date('2026-12-07T10:30:00+05:30');
  const decision = slotDecision({ when, settings: mondayClosed, now, booked: 0 });
  assert.equal(decision.ok, true);
  assert.equal(decision.remaining, 3);
});

test('a full slot is refused', () => {
  const when = new Date('2026-12-12T11:00:00+05:30');
  const now = new Date('2026-12-07T10:30:00+05:30');
  const decision = slotDecision({ when, settings: mondayClosed, now, booked: 3 });
  assert.equal(decision.ok, false);
  assert.equal(decision.reason, 'full');
});

test('Monday is closed when the workspace closes Monday', () => {
  const when = new Date('2026-12-07T11:00:00+05:30');
  const now = new Date('2026-12-07T10:30:00+05:30');
  const decision = slotDecision({ when, settings: mondayClosed, now, booked: 0 });
  assert.equal(decision.reason, 'closed');
});

test('a past slot is refused', () => {
  const when = new Date('2026-12-01T11:00:00+05:30');
  const now = new Date('2026-12-07T10:30:00+05:30');
  assert.equal(slotDecision({ when, settings: mondayClosed, now }).reason, 'past');
});

test('a full Saturday 11:00 offers the next two open hours', () => {
  const when = new Date('2026-12-12T11:00:00+05:30');
  const now = new Date('2026-12-07T10:30:00+05:30');
  const alts = nextSlotStarts(when, mondayClosed, 2, now);
  assert.deepEqual(alts, [
    '2026-12-12T06:30:00.000Z',
    '2026-12-12T07:30:00.000Z',
  ]);
});

test('haan is consent only as a direct answer to the exact question', () => {
  assert.equal(isDirectVisitYes('Haan', false), false);
  assert.equal(isDirectVisitYes('Haan haan', true), false);
  assert.equal(isDirectVisitYes('Haan', true), true);
  assert.equal(isDirectVisitYes('ok', true), true);
});
