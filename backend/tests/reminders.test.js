const test = require('node:test');
const assert = require('node:assert/strict');
const { queueDueReminders } = require('../services/reminders');

test('reminders are queued and nothing is sent', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FROM appointments')) {
        return { rows: [{ id: 'a1', tenant_id: 't1', lead_id: 'l1', notify_user: 'u1', scheduled_at: '2026-12-09T10:00:00.000Z' }] };
      }
      if (sql.includes('INSERT INTO outbound_messages')) return { rows: [{ id: 'm1' }] };
      return { rows: [] };
    },
  };
  const result = await queueDueReminders(db, new Date('2026-12-08T12:00:00.000Z'));
  assert.equal(result.queued, 1);
  assert.equal(result.sent, 0);
  assert.equal(calls.some((c) => /whatsapp|msg91|telnyx/i.test(c.sql)), false);
});
