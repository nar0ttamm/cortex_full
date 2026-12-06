/**
 * Provider-independent outbound messaging.
 * Email: MSG91. WhatsApp: Meta Cloud API from the tenant's own connected number.
 * Provider acceptance is recorded as accepted, never as delivered; delivery
 * arrives later through each provider's signed webhook.
 */

const config = require('../../config');
const db = require('../../db');
const { buildEmailPayload, postEmail } = require('./msg91Email');
const { defaultMailbox, saveOAuthTokens } = require('./emailMailboxes');
const { renderMailboxMessage } = require('./mailboxMessages');
const { sendMailboxEmail } = require('./mailboxSend');
const metaWhatsapp = require('./metaWhatsapp');
const { channelDecision, normalizeAddress, readConsent } = require('../consent');

function parseMap(raw) {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function emailTemplateId(templateKey) {
  const map = parseMap(process.env.MSG91_EMAIL_TEMPLATES);
  return map[templateKey] || null;
}

async function suppressed(tenantId, channel, address) {
  const normalized = normalizeAddress(channel, address);
  if (!tenantId || !normalized) return false;
  try {
    const result = await db.query(
      `SELECT 1 FROM communication_suppressions
       WHERE tenant_id = $1 AND channel = $2 AND address = $3 LIMIT 1`,
      [tenantId, channel, normalized]
    );
    return result.rows.length > 0;
  } catch (err) {
    if (String(err.message || '').includes('communication_suppressions')) return false;
    throw err;
  }
}

async function leadConsent(leadId, tenantId) {
  if (!leadId) return {};
  const result = await db.query(
    `SELECT channel_consent, metadata FROM leads WHERE id = $1 AND tenant_id = $2`,
    [leadId, tenantId]
  );
  return readConsent(result.rows[0]);
}

async function gate({ tenantId, leadId, channel, address, enforceConsent }) {
  const isSuppressed = await suppressed(tenantId, channel, address);
  if (!enforceConsent) {
    if (isSuppressed) return { allowed: false, reason: 'suppressed' };
    return { allowed: true, reason: 'business_notification' };
  }
  const consent = await leadConsent(leadId, tenantId);
  const requireGrant = process.env[`REQUIRE_${channel.toUpperCase()}_CONSENT`] === 'true';
  return channelDecision({ channel, consent, suppressed: isSuppressed, requireGrant });
}

async function recordUsage({ tenantId, provider, meter, quantity, unit, status, idempotencyKey, metadata }) {
  try {
    await db.query(
      `INSERT INTO usage_ledger
         (tenant_id, provider, meter, quantity, unit, status, idempotency_key, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
      [tenantId, provider, meter, quantity, unit, status, idempotencyKey, JSON.stringify(metadata || {})]
    );
  } catch (err) {
    console.warn('[usage] ledger write skipped:', err.message);
  }
}

async function sendTransactionalEmail({
  tenantId,
  to,
  toName,
  templateKey,
  variables = {},
  replyTo,
  leadId,
  enforceConsent = false,
  fetchImpl,
}) {
  if (!to) return { skipped: true, reason: 'no recipient', accepted: false, delivered: false };
  const decision = await gate({ tenantId, leadId, channel: 'email', address: to, enforceConsent });
  if (!decision.allowed) return { skipped: true, reason: decision.reason, accepted: false, delivered: false };

  const templateId = emailTemplateId(templateKey);
  const mailbox = await defaultMailbox(tenantId);
  if (mailbox?.oauth?.refresh_token) {
    const message = renderMailboxMessage(templateKey, variables);
    if (!message) return { skipped: true, reason: 'mailbox_template_missing', accepted: false, delivered: false };
    try {
      const result = await sendMailboxEmail({
        mailbox,
        to,
        toName,
        subject: message.subject,
        html: message.html,
        replyTo: replyTo || null,
        fetchImpl,
        google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret },
        microsoft: { clientId: config.microsoftClientId, clientSecret: config.microsoftClientSecret },
        persistTokens: (tokens) => saveOAuthTokens(tenantId, mailbox.provider, tokens),
      });
      if (result.accepted) {
        await recordUsage({
          tenantId,
          provider: mailbox.provider,
          meter: 'email_accepted',
          quantity: 1,
          unit: 'message',
          status: 'accepted',
          idempotencyKey: result.providerRequestId || `${mailbox.provider}:${templateKey}:${Date.now()}`,
          metadata: { templateKey, delivered: false },
        });
      }
      return { ...result, provider: mailbox.provider, templateKey };
    } catch (err) {
      return { skipped: true, reason: err.reason || 'mailbox_send_failed', accepted: false, delivered: false, error: err.message };
    }
  }
  if (!config.msg91AuthKey || !templateId || (!mailbox && (!config.msg91EmailDomain || !config.msg91EmailFrom))) {
    return { skipped: true, reason: 'msg91_email_not_configured', accepted: false, delivered: false };
  }

  const crqid = leadId ? `${leadId}:${templateKey}:${Date.now()}` : undefined;
  const payload = buildEmailPayload({
    templateId,
    to,
    toName,
    variables,
    fromEmail: config.msg91EmailFrom,
    fromName: config.msg91EmailFromName,
    domain: config.msg91EmailDomain,
    replyTo: replyTo || config.msg91EmailReplyTo,
    crqid,
    integrationId: mailbox?.integrationId,
  });
  const result = await postEmail({ authKey: config.msg91AuthKey, payload, fetchImpl });
  if (result.accepted) {
    await recordUsage({
      tenantId,
      provider: 'msg91',
      meter: 'email_accepted',
      quantity: 1,
      unit: 'message',
      status: 'accepted',
      idempotencyKey: result.providerRequestId || crqid,
      metadata: { templateKey, delivered: false },
    });
  }
  return { ...result, provider: 'msg91', crqid, templateKey };
}

async function sendTransactionalWhatsApp({
  tenantId,
  to,
  templateKey,
  templateParams = [],
  leadId,
  enforceConsent = false,
  fetchImpl,
}) {
  if (!to) return { skipped: true, reason: 'no recipient', accepted: false, delivered: false };
  const decision = await gate({ tenantId, leadId, channel: 'whatsapp', address: to, enforceConsent });
  if (!decision.allowed) return { skipped: true, reason: decision.reason, accepted: false, delivered: false };

  const result = await metaWhatsapp.sendTemplate(tenantId, { to, templateKey, params: templateParams, fetchImpl });
  if (result.skipped) return { ...result, delivered: false, templateKey };
  if (result.accepted) {
    await recordUsage({
      tenantId,
      provider: 'meta_whatsapp',
      meter: 'whatsapp_accepted',
      quantity: 1,
      unit: 'message',
      status: 'accepted',
      idempotencyKey: result.providerRequestId,
      metadata: { templateKey, delivered: false },
    });
  }
  return { ...result, delivered: false, templateKey };
}

module.exports = {
  sendTransactionalEmail,
  sendTransactionalWhatsApp,
  emailTemplateId,
};
