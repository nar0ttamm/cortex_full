const db = require('../../db');
const { encryptCredentials, decryptCredentials } = require('../../encryption');

const PROVIDERS = new Set(['gmail', 'outlook']);

class MailboxError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));
}

function validIntegrationId(value) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(String(value || ''));
}

function missingTable(err) {
  return String(err?.message || '').includes('email_mailboxes');
}

async function listMailboxes(tenantId) {
  if (!tenantId) return [];
  try {
    const result = await db.query(
      `SELECT provider, email, is_default, status, updated_at
       FROM email_mailboxes
       WHERE tenant_id = $1 AND status = 'active'
       ORDER BY provider`,
      [tenantId]
    );
    return result.rows;
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

async function defaultMailbox(tenantId) {
  if (!tenantId) return null;
  try {
    const result = await db.query(
      `SELECT provider, email, encrypted_credentials
       FROM email_mailboxes
       WHERE tenant_id = $1 AND is_default = true AND status = 'active'
       LIMIT 1`,
      [tenantId]
    );
    const row = result.rows[0];
    if (!row) return null;
    const creds = decryptCredentials(row.encrypted_credentials) || {};
    if (creds.refresh_token) {
      return {
        provider: row.provider,
        email: row.email,
        oauth: {
          refresh_token: creds.refresh_token,
          access_token: creds.access_token || null,
          expires_at: creds.expires_at || null,
        },
      };
    }
    if (!creds.integration_id) return null;
    return { provider: row.provider, email: row.email, integrationId: creds.integration_id };
  } catch (err) {
    if (missingTable(err)) return null;
    throw err;
  }
}

async function saveMailbox(tenantId, { provider, email, integrationId, useForSending }) {
  if (!PROVIDERS.has(provider)) throw new MailboxError('Choose Gmail or Outlook');
  const address = String(email || '').trim().toLowerCase();
  const id = String(integrationId || '').trim();
  if (!validEmail(address)) throw new MailboxError('Enter the mailbox address MSG91 shows after connecting');
  if (!validIntegrationId(id)) throw new MailboxError('Enter the integration id from MSG91 → Email → Connections');

  const encrypted = encryptCredentials({ integration_id: id });
  if (useForSending) {
    await db.query(
      `UPDATE email_mailboxes SET is_default = false, updated_at = now() WHERE tenant_id = $1`,
      [tenantId]
    );
  }
  const result = await db.query(
    `INSERT INTO email_mailboxes (tenant_id, provider, email, encrypted_credentials, is_default, status, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'active', now())
     ON CONFLICT (tenant_id, provider) DO UPDATE
       SET email = EXCLUDED.email,
           encrypted_credentials = EXCLUDED.encrypted_credentials,
           is_default = EXCLUDED.is_default,
           status = 'active',
           updated_at = now()
     RETURNING provider, email, is_default, status`,
    [tenantId, provider, address, encrypted, useForSending === true]
  );
  return result.rows[0];
}

async function saveOAuthMailbox(tenantId, { provider, email, tokens, useForSending = true }) {
  if (!PROVIDERS.has(provider)) throw new MailboxError('Choose Gmail or Outlook');
  const address = String(email || '').trim().toLowerCase();
  if (!validEmail(address)) throw new MailboxError('The provider did not return a mailbox address');
  let refreshToken = String(tokens?.refresh_token || '').trim();
  if (!refreshToken) {
    const existing = await db.query(
      `SELECT encrypted_credentials FROM email_mailboxes WHERE tenant_id = $1 AND provider = $2`,
      [tenantId, provider]
    );
    refreshToken = decryptCredentials(existing.rows[0]?.encrypted_credentials)?.refresh_token || '';
  }
  if (!refreshToken) throw new MailboxError('The provider did not return a refresh token. Disconnect and connect again.');

  const encrypted = encryptCredentials({
    refresh_token: refreshToken,
    access_token: tokens.access_token,
    expires_at: tokens.expires_at,
  });
  if (useForSending) {
    await db.query(
      `UPDATE email_mailboxes SET is_default = false, updated_at = now() WHERE tenant_id = $1`,
      [tenantId]
    );
  }
  const result = await db.query(
    `INSERT INTO email_mailboxes (tenant_id, provider, email, encrypted_credentials, is_default, status, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'active', now())
     ON CONFLICT (tenant_id, provider) DO UPDATE
       SET email = EXCLUDED.email,
           encrypted_credentials = EXCLUDED.encrypted_credentials,
           is_default = EXCLUDED.is_default,
           status = 'active',
           updated_at = now()
     RETURNING provider, email, is_default, status`,
    [tenantId, provider, address, encrypted, useForSending === true]
  );
  return result.rows[0];
}

async function saveOAuthTokens(tenantId, provider, tokens) {
  if (!PROVIDERS.has(provider) || !tokens?.access_token) return;
  const existing = await db.query(
    `SELECT encrypted_credentials FROM email_mailboxes WHERE tenant_id = $1 AND provider = $2`,
    [tenantId, provider]
  );
  const previous = decryptCredentials(existing.rows[0]?.encrypted_credentials) || {};
  const encrypted = encryptCredentials({
    refresh_token: tokens.refresh_token || previous.refresh_token,
    access_token: tokens.access_token,
    expires_at: tokens.expires_at,
  });
  await db.query(
    `UPDATE email_mailboxes SET encrypted_credentials = $3, updated_at = now() WHERE tenant_id = $1 AND provider = $2`,
    [tenantId, provider, encrypted]
  );
}

async function useMailbox(tenantId, provider) {
  if (!PROVIDERS.has(provider)) throw new MailboxError('Choose Gmail or Outlook');
  const existing = await db.query(
    `SELECT provider FROM email_mailboxes WHERE tenant_id = $1 AND provider = $2 AND status = 'active'`,
    [tenantId, provider]
  );
  if (!existing.rows[0]) throw new MailboxError('Connect that mailbox first');
  await db.query(`UPDATE email_mailboxes SET is_default = false, updated_at = now() WHERE tenant_id = $1`, [tenantId]);
  await db.query(
    `UPDATE email_mailboxes SET is_default = true, updated_at = now() WHERE tenant_id = $1 AND provider = $2`,
    [tenantId, provider]
  );
  return { provider, is_default: true };
}

async function removeMailbox(tenantId, provider) {
  if (!PROVIDERS.has(provider)) throw new MailboxError('Choose Gmail or Outlook');
  const result = await db.query(
    `DELETE FROM email_mailboxes WHERE tenant_id = $1 AND provider = $2 RETURNING provider`,
    [tenantId, provider]
  );
  return { removed: result.rows.length > 0 };
}

module.exports = {
  MailboxError,
  listMailboxes,
  defaultMailbox,
  saveMailbox,
  saveOAuthMailbox,
  saveOAuthTokens,
  removeMailbox,
  useMailbox,
};
