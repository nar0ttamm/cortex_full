/**
 * WhatsApp Cloud API (Meta) for tenant-owned WhatsApp Business Accounts.
 * Each tenant connects its own number through Embedded Signup; CortexFlow
 * stores that tenant's business token encrypted and never shares numbers.
 */

const crypto = require('crypto');
const db = require('../../db');
const config = require('../../config');
const { encryptCredentials, decryptCredentials } = require('../../encryption');

const graph = (path) => `https://graph.facebook.com/${config.metaGraphVersion}${path}`;

class WhatsAppError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

async function graphCall(path, { method = 'GET', token, body, query, fetchImpl = fetch } = {}) {
  const url = new URL(graph(path));
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const res = await fetchImpl(url, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = json.error || {};
    throw new WhatsAppError(res.status, err.message || `Meta API error ${res.status}`, { code: err.code, subcode: err.error_subcode, fbtrace_id: err.fbtrace_id });
  }
  return json;
}

function whatsappConfigured() {
  return Boolean(config.metaAppId && config.metaAppSecret && config.whatsappConfigId);
}

/** Server-side Embedded Signup completion (Tech Provider flow). */
async function completeEmbeddedSignup(tenantId, { code, wabaId, phoneNumberId, businessId, coexistence = false }, { fetchImpl } = {}) {
  if (!whatsappConfigured()) throw new WhatsAppError(503, 'WhatsApp is not configured on the server yet');
  if (!code || !/^\d+$/.test(String(wabaId || '')) || !/^\d+$/.test(String(phoneNumberId || ''))) {
    throw new WhatsAppError(400, 'Embedded Signup did not return a code, WhatsApp Business Account, and phone number');
  }

  const taken = await db.query('SELECT tenant_id FROM whatsapp_accounts WHERE phone_number_id = $1', [String(phoneNumberId)]);
  if (taken.rows[0] && taken.rows[0].tenant_id !== tenantId) {
    throw new WhatsAppError(409, 'This WhatsApp number is already connected to another CortexFlow workspace');
  }

  // 1. Exchange the code for the customer's business integration system user token.
  const tokenRes = await graphCall('/oauth/access_token', {
    query: { client_id: config.metaAppId, client_secret: config.metaAppSecret, code: String(code) },
    fetchImpl,
  });
  const token = tokenRes.access_token;
  if (!token) throw new WhatsAppError(502, 'Meta did not return a business token');

  // 2. Subscribe our app to the customer's WABA webhooks.
  await graphCall(`/${wabaId}/subscribed_apps`, { method: 'POST', token, fetchImpl });

  // 3. Register the number for Cloud API, except coexistence numbers (already registered).
  const pin = String(crypto.randomInt(100000, 1000000));
  if (!coexistence) {
    await graphCall(`/${phoneNumberId}/register`, { method: 'POST', token, body: { messaging_product: 'whatsapp', pin }, fetchImpl });
  }

  const phone = await graphCall(`/${phoneNumberId}`, {
    token,
    query: { fields: 'display_phone_number,verified_name,quality_rating,is_on_biz_app,platform_type' },
    fetchImpl,
  }).catch(() => ({}));

  if (coexistence || phone.is_on_biz_app) {
    // Coexistence: contacts and history must be requested within 24 hours of onboarding.
    for (const syncType of ['smb_app_state_sync', 'history']) {
      await graphCall(`/${phoneNumberId}/smb_app_data`, { method: 'POST', token, body: { messaging_product: 'whatsapp', sync_type: syncType }, fetchImpl })
        .catch((err) => console.warn(`[whatsapp] ${syncType} request failed:`, err.message));
    }
  }

  const sealed = encryptCredentials({ business_token: token, pin: coexistence ? null : pin });
  await db.query(
    `INSERT INTO whatsapp_accounts (tenant_id, waba_id, phone_number_id, business_id, display_phone_number, verified_name, coexistence, encrypted_credentials, status, last_error, connected_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', NULL, NOW(), NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET
       waba_id = EXCLUDED.waba_id, phone_number_id = EXCLUDED.phone_number_id, business_id = EXCLUDED.business_id,
       display_phone_number = EXCLUDED.display_phone_number, verified_name = EXCLUDED.verified_name,
       coexistence = EXCLUDED.coexistence, encrypted_credentials = EXCLUDED.encrypted_credentials,
       status = 'active', last_error = NULL, connected_at = NOW(), updated_at = NOW()`,
    [tenantId, String(wabaId), String(phoneNumberId), businessId ? String(businessId) : null,
      phone.display_phone_number || null, phone.verified_name || null, Boolean(coexistence || phone.is_on_biz_app), sealed]
  );
  return accountStatus(tenantId);
}

async function loadAccount(tenantId) {
  const r = await db.query(`SELECT * FROM whatsapp_accounts WHERE tenant_id = $1 AND status <> 'disconnected'`, [tenantId]);
  const row = r.rows[0];
  if (!row) return null;
  const creds = decryptCredentials(row.encrypted_credentials) || {};
  return { ...row, token: creds.business_token || null };
}

async function accountStatus(tenantId) {
  const r = await db.query(
    `SELECT waba_id, phone_number_id, display_phone_number, verified_name, coexistence, status, last_error, template_map, connected_at
     FROM whatsapp_accounts WHERE tenant_id = $1`,
    [tenantId]
  );
  const row = r.rows[0];
  return {
    configured: whatsappConfigured(),
    connected: Boolean(row && row.status !== 'disconnected'),
    ...(row || {}),
  };
}

async function listTemplates(tenantId, { fetchImpl } = {}) {
  const acct = await loadAccount(tenantId);
  if (!acct?.token) throw new WhatsAppError(404, 'WhatsApp is not connected');
  const res = await graphCall(`/${acct.waba_id}/message_templates`, {
    token: acct.token,
    query: { fields: 'name,status,language,category,components', limit: '100' },
    fetchImpl,
  });
  return (res.data || []).map((t) => ({
    name: t.name,
    status: t.status,
    language: t.language,
    category: t.category,
    body: (t.components || []).find((c) => c.type === 'BODY')?.text || '',
    variables: ((t.components || []).find((c) => c.type === 'BODY')?.text?.match(/\{\{\d+\}\}/g) || []).length,
  }));
}

async function setTemplateMap(tenantId, map) {
  const clean = {};
  for (const [key, value] of Object.entries(map || {})) {
    if (!/^[a-z0-9_]{1,64}$/.test(key) || !value || typeof value !== 'object') continue;
    const name = String(value.name || '').trim();
    const language = String(value.language || 'en').trim();
    if (/^[a-z0-9_]{1,512}$/.test(name) && /^[a-zA-Z_]{2,10}$/.test(language)) clean[key] = { name, language };
  }
  await db.query(`UPDATE whatsapp_accounts SET template_map = $2::jsonb, updated_at = NOW() WHERE tenant_id = $1`, [tenantId, JSON.stringify(clean)]);
  return clean;
}

function interpretSendResponse(json) {
  const id = json?.messages?.[0]?.id || null;
  return { accepted: Boolean(id), providerRequestId: id, delivered: false };
}

/** Send an approved template from the tenant's own number. Returns accepted, never delivered. */
async function sendTemplate(tenantId, { to, templateKey, params = [], fetchImpl }) {
  const acct = await loadAccount(tenantId);
  if (!acct?.token) return { accepted: false, skipped: true, reason: 'whatsapp_not_connected' };
  const mapped = acct.template_map?.[templateKey];
  if (!mapped?.name) return { accepted: false, skipped: true, reason: 'whatsapp_template_not_mapped' };
  const digits = String(to || '').replace(/\D/g, '');
  if (digits.length < 10) return { accepted: false, skipped: true, reason: 'invalid_recipient' };

  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: digits.length === 10 ? `91${digits}` : digits,
    type: 'template',
    template: {
      name: mapped.name,
      language: { code: mapped.language || 'en' },
      ...(params.length ? { components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p).slice(0, 1024) })) }] } : {}),
    },
  };

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const json = await graphCall(`/${acct.phone_number_id}/messages`, { method: 'POST', token: acct.token, body, fetchImpl });
      return { ...interpretSendResponse(json), provider: 'meta_whatsapp' };
    } catch (err) {
      lastErr = err;
      // 4xx other than rate limits will not improve on retry.
      if (err.status && err.status < 500 && err.status !== 429) break;
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }
  if (lastErr?.status === 401 || lastErr?.extra?.code === 190) {
    await db.query(`UPDATE whatsapp_accounts SET status = 'error', last_error = $2, updated_at = NOW() WHERE tenant_id = $1`, [tenantId, 'Meta rejected the saved token. Reconnect WhatsApp.']);
  }
  return { accepted: false, provider: 'meta_whatsapp', reason: lastErr?.message || 'send_failed', code: lastErr?.extra?.code || null };
}

async function disconnect(tenantId, { fetchImpl } = {}) {
  const acct = await loadAccount(tenantId);
  if (acct?.token) {
    await graphCall(`/${acct.waba_id}/subscribed_apps`, { method: 'DELETE', token: acct.token, fetchImpl })
      .catch((err) => console.warn('[whatsapp] unsubscribe failed:', err.message));
  }
  await db.query(
    `UPDATE whatsapp_accounts SET status = 'disconnected', encrypted_credentials = $2, updated_at = NOW() WHERE tenant_id = $1`,
    [tenantId, encryptCredentials({ business_token: null })]
  );
  return { disconnected: true };
}

module.exports = {
  WhatsAppError,
  whatsappConfigured,
  completeEmbeddedSignup,
  accountStatus,
  listTemplates,
  setTemplateMap,
  sendTemplate,
  disconnect,
  interpretSendResponse,
  loadAccount,
};
