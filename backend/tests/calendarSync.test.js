const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Fake database; Google responses are not called. Proves how Google-side changes map to appointments.
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'c'.repeat(64);
const queries = [];
let handler = () => ({ rows: [] });
require.cache[path.resolve(__dirname, '../db.js')] = {
  id: 'db', filename: 'db', loaded: true,
  exports: { query: async (text, params) => { queries.push({ text, params }); return handler(text, params); } },
};
const sync = require('../services/googleCalendarSync');
const T = '11111111-1111-1111-1111-111111111111';
const appt = { id: '33333333-3333-3333-3333-333333333333', lead_id: '44444444-4444-4444-4444-444444444444', scheduled_at: '2026-12-01T10:00:00.000Z', duration_minutes: 60, status: 'scheduled' };

beforeEach(() => { queries.length = 0; handler = (text) => (text.includes('FROM appointments') ? { rows: [appt] } : { rows: [] }); });

test('deleting the event in Google cancels the linked appointment', async () => {
  assert.equal(await sync.applyGoogleChange(T, { id: 'g1', status: 'cancelled' }), 'cancelled');
  const upd = queries.find((q) => q.text.includes("SET status = 'cancelled'"));
  assert.deepEqual(upd.params, [appt.id, T]);
});

test('moving the event in Google reschedules the appointment', async () => {
  const r = await sync.applyGoogleChange(T, { id: 'g1', status: 'confirmed', start: { dateTime: '2026-12-01T12:00:00Z' }, end: { dateTime: '2026-12-01T12:30:00Z' } });
  assert.equal(r, 'rescheduled');
  const upd = queries.find((q) => q.text.includes("status = 'rescheduled'"));
  assert.equal(upd.params[3], 30);
});

test('events that are not CortexFlow appointments are left alone', async () => {
  handler = () => ({ rows: [] });
  assert.equal(await sync.applyGoogleChange(T, { id: 'external', status: 'confirmed', start: { dateTime: '2026-12-01T12:00:00Z' } }), 'ignored');
  assert.ok(!queries.some((q) => q.text.startsWith('UPDATE appointments')));
});

test('push notifications need the channel token we issued', async () => {
  handler = (text) => (text.includes('FROM google_calendar_tokens WHERE channel_id') ? { rows: [{ tenant_id: T, channel_token: 'secret-token' }] } : { rows: [] });
  assert.equal(await sync.tenantForChannel('ch1', 'secret-token'), T);
  assert.equal(await sync.tenantForChannel('ch1', 'forged'), null);
  assert.equal(await sync.tenantForChannel('ch1', ''), null);
});

test('all-day events map to IST day bounds', () => {
  const t = sync.eventTimes({ start: { date: '2026-12-01' }, end: { date: '2026-12-02' } });
  assert.equal(t.allDay, true);
  assert.equal(t.start, '2026-12-01T00:00:00+05:30');
});
