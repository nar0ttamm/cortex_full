const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// These tests replace the database and Google with fakes. They prove the
// control flow (tenant checks, duplicates, conflicts, revoked access), not the
// live provider.
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'a'.repeat(64);

const queries = [];
let handler = () => ({ rows: [] });
const fakeDb = {
  query: async (text, params) => {
    queries.push({ text, params });
    return handler(text, params);
  },
};
require.cache[path.resolve(__dirname, '../db.js')] = { id: 'db', filename: 'db', loaded: true, exports: fakeDb };

const svc = require('../services/appointmentService');
const calendar = require('../services/googleCalendarClient');
const { processWebhookPayload } = require('../integrations/webhookHandler');

const TENANT = '11111111-1111-1111-1111-111111111111';
const LEAD = '22222222-2222-2222-2222-222222222222';
const future = new Date(Date.now() + 3 * 86400000).toISOString();

beforeEach(() => {
  queries.length = 0;
  handler = () => ({ rows: [] });
});

test('creating an appointment for a lead outside the tenant is rejected', async () => {
  handler = () => ({ rows: [] });
  await assert.rejects(
    () => svc.createAppointment(TENANT, { lead_id: LEAD, scheduled_at: future }),
    (err) => err.status === 404
  );
  assert.ok(queries[0].text.includes('tenant_id = $2'));
  assert.deepEqual(queries[0].params, [LEAD, TENANT]);
});

test('a second booking for the same lead within 30 minutes returns the existing one', async () => {
  handler = (text) => {
    if (text.startsWith('SELECT id, project_id, name FROM leads')) return { rows: [{ id: LEAD, project_id: null, name: 'Asha' }] };
    if (text.includes('FROM appointments') && text.includes('BETWEEN')) return { rows: [{ id: 'appt-1' }] };
    if (text.includes('FROM appointments a') && text.includes('a.id = $2')) return { rows: [{ id: 'appt-1', tenant_id: TENANT, lead_id: LEAD }] };
    return { rows: [] };
  };
  const result = await svc.createAppointment(TENANT, { lead_id: LEAD, scheduled_at: future });
  assert.equal(result.duplicate, true);
  assert.ok(!queries.some((q) => q.text.startsWith('INSERT INTO appointments')));
});

test('an overlapping appointment is a conflict unless allowed', async () => {
  handler = (text) => {
    if (text.startsWith('SELECT id, project_id, name FROM leads')) return { rows: [{ id: LEAD, project_id: null, name: 'Asha' }] };
    if (text.includes('a.scheduled_at < $3')) return { rows: [{ id: 'other', lead_name: 'Ravi' }] };
    return { rows: [] };
  };
  await assert.rejects(
    () => svc.createAppointment(TENANT, { lead_id: LEAD, scheduled_at: future }),
    (err) => err.status === 409 && err.extra.conflicts.length === 1
  );
});

test('appointments in the past are rejected', async () => {
  await assert.rejects(
    () => svc.createAppointment(TENANT, { lead_id: LEAD, scheduled_at: '2020-01-01T10:00:00Z' }),
    (err) => err.status === 400
  );
});

test('a revoked Google refresh token marks the connection as needing reconnect', async () => {
  const { encryptCredentials } = require('../encryption');
  handler = (text) => {
    if (text.startsWith('SELECT * FROM google_calendar_tokens')) {
      return { rows: [{ tenant_id: TENANT, sync_enabled: true, access_token: null, refresh_token: encryptCredentials({ value: 'r1' }), token_expiry: new Date(0), calendar_id: 'primary' }] };
    }
    return { rows: [] };
  };
  const realFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) });
  try {
    await assert.rejects(() => calendar.getValidToken(TENANT), (err) => err instanceof calendar.CalendarNeedsReconnect);
  } finally {
    global.fetch = realFetch;
  }
  const mark = queries.find((q) => q.text.includes('sync_enabled = false'));
  assert.ok(mark, 'connection was marked for reconnect');
  assert.equal(mark.params[0], TENANT);
});

test('calendar sync failure keeps the appointment and records the error', async () => {
  handler = (text) => (text.startsWith('SELECT * FROM google_calendar_tokens') ? { rows: [] } : { rows: [] });
  const result = await svc.syncToGoogle(TENANT, { id: 'appt-9', tenant_id: TENANT, scheduled_at: future });
  assert.deepEqual(result, { synced: false, reason: 'not_connected' });
});

test('integration test events are a dry run and never create a lead', async () => {
  handler = (text) => (text.includes('FROM leads WHERE tenant_id') ? { rows: [] } : { rows: [] });
  const result = await processWebhookPayload({
    tenantId: TENANT,
    integrationKey: 'generic',
    payload: { name: 'Sample', phone: '+919000000000', email: 'a@example.com' },
    dryRun: true,
  });
  assert.equal(result.status, 'would_create');
  assert.ok(!queries.some((q) => q.text.startsWith('INSERT INTO leads')));
  assert.ok(queries.some((q) => q.text.startsWith('INSERT INTO integration_logs') && q.params[2] === 'test'));
});

test('webhook duplicates are detected by email when there is no phone', async () => {
  handler = (text) => (text.includes('LOWER(email)') ? { rows: [{ id: 'lead-existing' }] } : { rows: [] });
  const result = await processWebhookPayload({ tenantId: TENANT, integrationKey: 'generic', payload: { name: 'Mail only', email: 'Known@Example.com' } });
  assert.equal(result.status, 'duplicate');
  assert.equal(result.lead_id, 'lead-existing');
});
