/**
 * Tenant Gmail and Outlook.
 * The tenant clicks Connect. Google or Microsoft returns a code to our callback.
 * We store the refresh token encrypted and, when that mailbox is the sender,
 * send through Gmail API or Microsoft Graph instead of the CortexFlow domain.
 *
 * An older MSG91 integration id can still be stored and used until the tenant reconnects.
 *
 * GET    /v1/email/mailboxes
 * GET    /v1/email/mailboxes/:provider/auth
 * GET    /v1/email/mailboxes/:provider/callback   public
 * POST   /v1/email/mailboxes
 * DELETE /v1/email/mailboxes/:provider
 */
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config');
const { signState, readState } = require('../services/oauthState');
const mailboxes = require('../services/comms/emailMailboxes');

const router = Router();
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email';
const OUTLOOK_SCOPE = 'offline_access https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read';

function canManage(req, res) {
  if (req.role === 'admin' || req.role === 'manager') return true;
  res.status(403).json({ error: 'Only an admin or manager can change the sending mailbox' });
  return false;
}

function crmUrl() {
  return (config.crmUrl || 'https://crm.cortexflow.in').replace(/\/$/, '');
}

function redirectUri(provider) {
  const base = (config.backendUrl || 'http://localhost:4000').replace(/\/$/, '');
  if (provider === 'gmail') return config.googleEmailRedirectUri || `${base}/v1/email/mailboxes/gmail/callback`;
  return config.microsoftEmailRedirectUri || `${base}/v1/email/mailboxes/outlook/callback`;
}

function providerReady(provider) {
  if (provider === 'gmail') return Boolean(config.googleClientId && config.googleClientSecret);
  return Boolean(config.microsoftClientId && config.microsoftClientSecret);
}

router.get('/email/mailboxes', asyncHandler(async (req, res) => {
  const rows = await mailboxes.listMailboxes(req.tenantId);
  res.json({
    mailboxes: rows,
    domain_sender: {
      email: process.env.MSG91_EMAIL_FROM || null,
      name: process.env.MSG91_EMAIL_FROM_NAME || 'CortexFlow',
      active: !rows.some((row) => row.is_default),
    },
    oauth: {
      gmail: providerReady('gmail'),
      outlook: providerReady('outlook'),
    },
  });
}));

router.get('/email/mailboxes/:provider/auth', asyncHandler(async (req, res) => {
  if (!req.tenantId) return res.status(403).json({ error: 'No workspace' });
  if (!canManage(req, res)) return;
  const provider = req.params.provider;
  if (provider !== 'gmail' && provider !== 'outlook') return res.status(400).json({ error: 'Choose Gmail or Outlook' });
  if (!providerReady(provider)) {
    return res.status(503).json({ error: provider === 'gmail'
      ? 'Gmail sign-in is not configured on the server yet.'
      : 'Outlook sign-in is not configured on the server yet.' });
  }
  const state = signState({ tenantId: req.tenantId, provider });
  if (provider === 'gmail') {
    const params = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: redirectUri('gmail'),
      response_type: 'code',
      scope: GMAIL_SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
  }
  const params = new URLSearchParams({
    client_id: config.microsoftClientId,
    redirect_uri: redirectUri('outlook'),
    response_type: 'code',
    scope: OUTLOOK_SCOPE,
    prompt: 'consent',
    state,
  });
  return res.json({ url: `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params}` });
}));

router.get('/email/mailboxes/:provider/callback', asyncHandler(async (req, res) => {
  const provider = req.params.provider === 'gmail' ? 'gmail' : req.params.provider === 'outlook' ? 'outlook' : null;
  const back = (error) => res.redirect(`${crmUrl()}/integrations?${error ? `error=${error}` : `success=${provider}_connected`}#messaging`);
  if (!provider) return back('mailbox_provider');
  if (req.query.error) return back(`${provider}_denied`);
  const state = readState(req.query.state);
  if (!state?.tenantId || state.provider !== provider || !req.query.code) return back(`${provider}_state`);
  if (!providerReady(provider)) return back(`${provider}_not_configured`);

  try {
    const saved = provider === 'gmail'
      ? await exchangeGoogle(state.tenantId, String(req.query.code))
      : await exchangeMicrosoft(state.tenantId, String(req.query.code));
    if (!saved) return back(`${provider}_token`);
    return back(null);
  } catch (err) {
    console.error(`[mailbox] ${provider} connect failed:`, err.message);
    return back(`${provider}_token`);
  }
}));

async function exchangeGoogle(tenantId, code) {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      code,
      redirect_uri: redirectUri('gmail'),
      grant_type: 'authorization_code',
    }),
  });
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokens.access_token) return null;
  const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = await profileRes.json().catch(() => ({}));
  if (!profile.email) return null;
  await mailboxes.saveOAuthMailbox(tenantId, {
    provider: 'gmail',
    email: profile.email,
    tokens: {
      refresh_token: tokens.refresh_token,
      access_token: tokens.access_token,
      expires_at: new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
    },
  });
  return true;
}

async function exchangeMicrosoft(tenantId, code) {
  const tokenRes = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.microsoftClientId,
      client_secret: config.microsoftClientSecret,
      code,
      redirect_uri: redirectUri('outlook'),
      grant_type: 'authorization_code',
      scope: OUTLOOK_SCOPE,
    }),
  });
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokens.access_token) return null;
  const profileRes = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = await profileRes.json().catch(() => ({}));
  const email = profile.mail || profile.userPrincipalName;
  if (!email) return null;
  await mailboxes.saveOAuthMailbox(tenantId, {
    provider: 'outlook',
    email,
    tokens: {
      refresh_token: tokens.refresh_token,
      access_token: tokens.access_token,
      expires_at: new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
    },
  });
  return true;
}

router.post('/email/mailboxes', asyncHandler(async (req, res) => {
  if (!req.tenantId) return res.status(403).json({ error: 'No workspace' });
  if (!canManage(req, res)) return;
  const body = req.body || {};
  try {
    const saved = await mailboxes.saveMailbox(req.tenantId, {
      provider: body.provider,
      email: body.email,
      integrationId: body.integration_id,
      useForSending: body.use_for_sending !== false,
    });
    return res.json({ mailbox: saved });
  } catch (err) {
    if (err instanceof mailboxes.MailboxError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}));

router.post('/email/mailboxes/:provider/default', asyncHandler(async (req, res) => {
  if (!req.tenantId) return res.status(403).json({ error: 'No workspace' });
  if (!canManage(req, res)) return;
  try {
    return res.json(await mailboxes.useMailbox(req.tenantId, req.params.provider));
  } catch (err) {
    if (err instanceof mailboxes.MailboxError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}));

router.delete('/email/mailboxes/:provider', asyncHandler(async (req, res) => {
  if (!req.tenantId) return res.status(403).json({ error: 'No workspace' });
  if (!canManage(req, res)) return;
  try {
    return res.json(await mailboxes.removeMailbox(req.tenantId, req.params.provider));
  } catch (err) {
    if (err instanceof mailboxes.MailboxError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}));

module.exports = router;
