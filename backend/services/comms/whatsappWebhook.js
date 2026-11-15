/**
 * Processes signed Meta webhooks for WhatsApp Business Accounts.
 * Every event is routed by phone_number_id to exactly one tenant and applied
 * once (whatsapp_webhook_events). Unknown numbers are ignored.
 */

const db = require('../../db');

const STATUS_RANK = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
const OPT_OUT = /^\s*(stop|unsubscribe|stop all|band karo|opt out)\s*$/i;

async function firstTime(eventKey, tenantId) {
  const r = await db.query(
    `INSERT INTO whatsapp_webhook_events (event_key, tenant_id) VALUES ($1, $2) ON CONFLICT (event_key) DO NOTHING RETURNING event_key`,
    [eventKey, tenantId]
  );
  return Boolean(r.rows[0]);
}

async function tenantForPhoneNumber(phoneNumberId) {
  if (!phoneNumberId) return null;
  const r = await db.query(
    `SELECT tenant_id FROM whatsapp_accounts WHERE phone_number_id = $1 AND status <> 'disconnected'`,
    [String(phoneNumberId)]
  );
  return r.rows[0]?.tenant_id || null;
}

async function applyStatus(tenantId, st) {
  if (!st?.id || !st?.status) return 'skipped';
  if (!(await firstTime(`status:${st.id}:${st.status}`, tenantId))) return 'duplicate';
  const row = await db.query(
    `SELECT id, status FROM communications WHERE tenant_id = $1 AND metadata->>'provider_request_id' = $2 LIMIT 1`,
    [tenantId, st.id]
  );
  const current = row.rows[0];
  if (!current) return 'unknown_message';
  const next = String(st.status).toLowerCase();
  if ((STATUS_RANK[current.status] ?? -1) > (STATUS_RANK[next] ?? -1) && next !== 'failed') return 'stale';
  const err = Array.isArray(st.errors) && st.errors[0] ? st.errors[0] : null;
  await db.query(
    `UPDATE communications SET status = $3, provider = 'meta_whatsapp',
            metadata = COALESCE(metadata, '{}'::jsonb) || $4::jsonb
     WHERE id = $1 AND tenant_id = $2`,
    [current.id, tenantId, next, JSON.stringify({
      last_provider_status: next,
      last_provider_reason: err ? `${err.code || ''} ${err.title || err.message || ''}`.trim() : null,
      status_at: st.timestamp ? new Date(Number(st.timestamp) * 1000).toISOString() : null,
      conversation_category: st.pricing?.category || null,
    })]
  );
  return 'updated';
}

async function leadForNumber(tenantId, waNumber) {
  const digits = String(waNumber || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const r = await db.query(
    `SELECT id FROM leads WHERE tenant_id = $1 AND RIGHT(regexp_replace(phone, '\\D', '', 'g'), 10) = $2 ORDER BY created_at DESC LIMIT 1`,
    [tenantId, digits.slice(-10)]
  );
  return r.rows[0]?.id || null;
}

function messageText(msg) {
  if (msg.type === 'text') return msg.text?.body || '';
  if (msg.type === 'button') return msg.button?.text || '';
  if (msg.type === 'interactive') return msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '';
  return `[${msg.type || 'message'}]`;
}

async function applyMessage(tenantId, msg, direction) {
  if (!msg?.id) return 'skipped';
  if (!(await firstTime(`msg:${msg.id}`, tenantId))) return 'duplicate';
  const counterpart = direction === 'inbound' ? msg.from : msg.to;
  const leadId = await leadForNumber(tenantId, counterpart);
  if (!leadId) return 'no_lead';
  const text = messageText(msg).slice(0, 4000);
  await db.query(
    `INSERT INTO communications (tenant_id, lead_id, channel, direction, message, status, provider, metadata, created_at)
     VALUES ($1, $2, 'whatsapp', $3, $4, $5, 'meta_whatsapp', $6::jsonb, $7)`,
    [tenantId, leadId, direction, text, direction === 'inbound' ? 'received' : 'sent',
      JSON.stringify({ provider_request_id: msg.id, wa_type: msg.type, via: direction === 'outbound' ? 'whatsapp_business_app' : null }),
      msg.timestamp ? new Date(Number(msg.timestamp) * 1000).toISOString() : new Date().toISOString()]
  );
  if (direction === 'inbound' && OPT_OUT.test(text)) {
    const digits = String(counterpart).replace(/\D/g, '');
    await db.query(
      `INSERT INTO communication_suppressions (tenant_id, channel, address, reason)
       VALUES ($1, 'whatsapp', $2, 'opt_out_reply') ON CONFLICT (tenant_id, channel, address) DO NOTHING`,
      [tenantId, digits]
    ).catch((err) => console.warn('[whatsapp] suppression skipped:', err.message));
  }
  return 'stored';
}

async function processWebhook(body) {
  const results = [];
  if (body?.object !== 'whatsapp_business_account') return results;
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      if (change.field === 'account_update' && /PARTNER_REMOVED|ACCOUNT_DELETED|DISCONNECTED/i.test(String(value.event || ''))) {
        await db.query(`UPDATE whatsapp_accounts SET status = 'disconnected', last_error = $2, updated_at = NOW() WHERE waba_id = $1`, [String(entry.id), `Meta: ${value.event}`]);
        results.push('account_disconnected');
        continue;
      }
      const tenantId = await tenantForPhoneNumber(value.metadata?.phone_number_id);
      if (!tenantId) {
        results.push('unknown_number');
        continue;
      }
      for (const st of value.statuses || []) results.push(await applyStatus(tenantId, st));
      for (const msg of value.messages || []) results.push(await applyMessage(tenantId, msg, 'inbound'));
      if (change.field === 'smb_message_echoes') {
        for (const echo of value.message_echoes || []) results.push(await applyMessage(tenantId, echo, 'outbound'));
      }
    }
  }
  return results;
}

module.exports = { processWebhook, tenantForPhoneNumber, applyStatus, applyMessage, STATUS_RANK };
