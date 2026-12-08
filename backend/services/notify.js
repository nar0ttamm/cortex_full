/**
 * In-app alerts only. WhatsApp and email adapters stay off so this cannot spend.
 */

const db = require('../db');

function inQuietHours(hours, now = new Date()) {
  if (!hours?.enabled) return false;
  const [sh, sm] = String(hours.start || '22:00').split(':').map(Number);
  const [eh, em] = String(hours.end || '08:00').split(':').map(Number);
  const mins = now.getHours() * 60 + now.getMinutes();
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  if (start === end) return false;
  if (start < end) return mins >= start && mins < end;
  return mins >= start || mins < end;
}

async function notifyInApp({ tenantId, userId, title, body }) {
  if (!tenantId || !userId || !title) return { skipped: 'missing' };
  const profile = await db.query(
    `SELECT quiet_hours FROM user_profiles WHERE user_id = $1 AND tenant_id = $2`,
    [userId, tenantId]
  ).catch(() => ({ rows: [] }));
  if (inQuietHours(profile.rows[0]?.quiet_hours)) return { skipped: 'quiet_hours', channel: 'in_app' };
  await db.query(
    `INSERT INTO in_app_notifications (tenant_id, user_id, title, body) VALUES ($1, $2, $3, $4)`,
    [tenantId, userId, title, body || null]
  );
  return { sent: 'in_app', whatsapp: 'off', email: 'off' };
}

module.exports = { notifyInApp, inQuietHours };
