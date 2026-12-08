/**
 * Queue visit reminders. Never sends WhatsApp, email, or a call.
 * Rows stay status 'queued' until a later dispatcher is switched on.
 */

async function queueDueReminders(db, now = new Date()) {
  const upcoming = await db.query(
    `SELECT a.id, a.tenant_id, a.lead_id, up.user_id AS notify_user, a.scheduled_at
     FROM appointments a
     LEFT JOIN leads l ON l.id = a.lead_id
     LEFT JOIN user_profiles up ON up.id = l.assigned_to
     WHERE a.status = 'scheduled'
       AND a.scheduled_at > $1
       AND a.scheduled_at < $1::timestamptz + INTERVAL '26 hours'`,
    [now.toISOString()]
  );
  let queued = 0;
  for (const row of upcoming.rows) {
    const key = `reminder:${row.id}:${String(row.scheduled_at).slice(0, 13)}`;
    const inserted = await db.query(
      `INSERT INTO outbound_messages (tenant_id, lead_id, template, trigger, status, dedupe_key)
       VALUES ($1, $2, 'visit_reminder', 'reminder', 'queued', $3)
       ON CONFLICT (tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [row.tenant_id, row.lead_id, key]
    );
    if (!inserted.rows[0]) continue;
    queued += 1;
    if (row.notify_user) {
      await db.query(
        `INSERT INTO in_app_notifications (tenant_id, user_id, title, body)
         VALUES ($1, $2, 'Site visit coming up', 'A visit on your list is inside the reminder window.')`,
        [row.tenant_id, row.notify_user]
      );
    }
  }
  return { queued, sent: 0 };
}

module.exports = { queueDueReminders };
