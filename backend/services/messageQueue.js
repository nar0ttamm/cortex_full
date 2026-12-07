/**
 * Queue an outbound WhatsApp row. Never calls Meta.
 * If the workspace has no connected WhatsApp account, the row is needs_manual
 * and a task is created so a person can send it.
 */

const db = require('../db');
const { planOutcomeMessage } = require('./outcomeMessages');

async function whatsAppConnected(tenantId) {
  const r = await db.query(
    `SELECT id FROM whatsapp_accounts WHERE tenant_id = $1 AND status <> 'disconnected' LIMIT 1`,
    [tenantId]
  );
  return Boolean(r.rows[0]);
}

async function queueOutbound({ tenantId, leadId, trigger, callId = null, dedupeKey, note }) {
  const plan = planOutcomeMessage(trigger);
  if (!plan.send) return { skipped: true, reason: 'nothing_to_send' };
  const connected = await whatsAppConnected(tenantId);
  const status = connected ? 'pending' : 'needs_manual';
  const inserted = await db.query(
    `INSERT INTO outbound_messages (tenant_id, lead_id, template, trigger, call_id, status, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (tenant_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id, status`,
    [tenantId, leadId || null, plan.template, plan.trigger, callId || null, status, dedupeKey || null]
  );
  if (!inserted.rows[0]) return { skipped: true, reason: 'duplicate', template: plan.template };
  if (!connected && leadId) {
    const text = note || `Lead asked for a WhatsApp message (${plan.template}). Connect WhatsApp to send it.`;
    await db.query(
      `INSERT INTO lead_tasks (tenant_id, lead_id, type, title, notes, source, call_id)
       VALUES ($1, $2, 'whatsapp', 'Send WhatsApp', $3, 'ai', $4)`,
      [tenantId, leadId, text.slice(0, 500), callId || null]
    ).catch(() => {});
  }
  return { queued: true, id: inserted.rows[0].id, status, template: plan.template, sent: false };
}

async function queueVisitReminders(now = new Date()) {
  const { reminderKind } = require('./visitReminders');
  const rows = await db.query(
    `SELECT id, tenant_id, lead_id, call_id, scheduled_at
     FROM appointments
     WHERE status IN ('scheduled', 'confirmed', 'rescheduled')
       AND scheduled_at > $1
       AND scheduled_at < $1::timestamptz + INTERVAL '26 hours'`,
    [now.toISOString()]
  );
  let queued = 0;
  for (const row of rows.rows) {
    const kind = reminderKind(row.scheduled_at, now);
    if (!kind) continue;
    const result = await queueOutbound({
      tenantId: row.tenant_id,
      leadId: row.lead_id,
      trigger: kind,
      callId: row.call_id,
      dedupeKey: `visit:${row.id}:${kind}`,
      note: `Visit reminder (${kind}) was not sent because WhatsApp is not connected.`,
    });
    if (result.queued) queued += 1;
  }
  return { checked: rows.rows.length, queued };
}

module.exports = { queueOutbound, queueVisitReminders, whatsAppConnected };
