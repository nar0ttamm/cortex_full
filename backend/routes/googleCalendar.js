/**
 * Google Calendar OAuth for one central calendar per tenant.
 *
 * GET    /v1/google-calendar/auth        — OAuth URL (session tenant, signed state)
 * GET    /v1/google-calendar/callback    — public; exchanges the code, stores sealed tokens
 * GET    /v1/google-calendar/status      — connection health for the session tenant
 * GET    /v1/google-calendar/calendars   — calendars on the connected account
 * POST   /v1/google-calendar/calendar    — choose the business calendar (admin/manager)
 * POST   /v1/google-calendar/create-event — sync one appointment (kept for older clients)
 * DELETE /v1/google-calendar/disconnect  — revoke at Google and forget tokens (admin/manager)
 */
const { Router } = require('express');
const crypto = require('crypto');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config');
const { seesAllLeads } = require('../services/leadAccess');
const calendar = require('../services/googleCalendarClient');

const router = Router();

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
].join(' ');

const crmUrl = () => (process.env.CRM_URL || 'https://crm.cortexflow.in').replace(/\/$/, '');

function signState(tenantId) {
  const payload = Buffer.from(JSON.stringify({ tenantId, nonce: crypto.randomBytes(8).toString('hex'), exp: Date.now() + 10 * 60 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', process.env.ENCRYPTION_KEY).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function readState(state) {
  const [payload, sig] = String(state || '').split('.');
  if (!payload || !sig || !process.env.ENCRYPTION_KEY) return null;
  const expected = crypto.createHmac('sha256', process.env.ENCRYPTION_KEY).update(payload).digest('base64url');
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!decoded.tenantId || decoded.exp < Date.now()) return null;
    return decoded.tenantId;
  } catch {
    return null;
  }
}

function sessionTenant(req, res) {
  const tenantId = req.tenantId;
  if (!tenantId || (req.query.tenantId && req.query.tenantId !== tenantId)) {
    res.status(403).json({ error: 'Tenant mismatch' });
    return null;
  }
  return tenantId;
}

function requireManager(req, res) {
  if (!seesAllLeads(req.role)) {
    res.status(403).json({ error: 'Only admins and managers can change the business calendar' });
    return false;
  }
  return true;
}

router.get('/google-calendar/auth', asyncHandler(async (req, res) => {
  const tenantId = sessionTenant(req, res);
  if (!tenantId || !requireManager(req, res)) return;
  if (!config.googleClientId || !config.googleClientSecret || !config.googleRedirectUri) {
    return res.status(503).json({ error: 'Google Calendar is not configured on the server yet.' });
  }
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleRedirectUri,
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: signState(tenantId),
  });
  return res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
}));

router.get('/google-calendar/callback', asyncHandler(async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.redirect(`${crmUrl()}/integrations?error=google_calendar_denied#calendar`);

  const tenantId = readState(state);
  if (!tenantId || !code) return res.redirect(`${crmUrl()}/integrations?error=google_calendar_state#calendar`);

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      code: String(code),
      redirect_uri: config.googleRedirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    const err = await tokenRes.json().catch(() => ({}));
    console.error('[google-calendar] token exchange failed:', err.error || tokenRes.status);
    return res.redirect(`${crmUrl()}/integrations?error=google_calendar_token_failed#calendar`);
  }
  const tokens = await tokenRes.json();
  const expiry = new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString();

  // The primary calendar id is the connected account's address.
  let accountEmail = null;
  try {
    const primary = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList/primary', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (primary.ok) accountEmail = (await primary.json()).id || null;
  } catch { /* shown as unknown */ }

  await db.query(
    `INSERT INTO google_calendar_tokens (tenant_id, access_token, refresh_token, token_expiry, sync_enabled, calendar_id, account_email, last_error)
     VALUES ($1, $2, $3, $4, true, 'primary', $5, NULL)
     ON CONFLICT (tenant_id) DO UPDATE SET
       access_token = $2, refresh_token = COALESCE($3, google_calendar_tokens.refresh_token),
       token_expiry = $4, sync_enabled = true, account_email = COALESCE($5, google_calendar_tokens.account_email),
       last_error = NULL, updated_at = now()`,
    [tenantId, calendar.sealToken(tokens.access_token), calendar.sealToken(tokens.refresh_token), expiry, accountEmail]
  );

  await db.query(
    `INSERT INTO activity_logs (tenant_id, action_type, entity_type, entity_id, metadata)
     VALUES ($1, 'integration_connected', 'google_calendar', $1, '{"integration":"google_calendar"}')`,
    [tenantId]
  ).catch(() => {});

  return res.redirect(`${crmUrl()}/integrations?success=google_calendar_connected#calendar`);
}));

router.get('/google-calendar/status', asyncHandler(async (req, res) => {
  const tenantId = sessionTenant(req, res);
  if (!tenantId) return;
  const result = await db.query(
    `SELECT sync_enabled, calendar_id, account_email, last_error, token_expiry, created_at, updated_at,
            refresh_token IS NOT NULL AS has_refresh_token
     FROM google_calendar_tokens WHERE tenant_id = $1`,
    [tenantId]
  );
  const row = result.rows[0];
  if (!row) return res.json({ connected: false, configured: Boolean(config.googleClientId && config.googleClientSecret) });
  const synced = await db.query(
    `SELECT COUNT(*) FILTER (WHERE google_event_id IS NOT NULL)::int AS synced,
            COUNT(*) FILTER (WHERE calendar_sync_error IS NOT NULL AND status IN ('scheduled', 'rescheduled'))::int AS failing,
            MAX(updated_at) FILTER (WHERE google_event_id IS NOT NULL) AS last_synced_at
     FROM appointments WHERE tenant_id = $1`,
    [tenantId]
  );
  return res.json({
    connected: true,
    configured: true,
    needs_reconnect: !row.sync_enabled || !row.has_refresh_token,
    account_email: row.account_email,
    calendar_id: row.calendar_id,
    last_error: row.last_error,
    connected_at: row.created_at,
    events_synced: synced.rows[0]?.synced || 0,
    events_failing: synced.rows[0]?.failing || 0,
    last_synced_at: synced.rows[0]?.last_synced_at || null,
  });
}));

router.get('/google-calendar/calendars', asyncHandler(async (req, res) => {
  const tenantId = sessionTenant(req, res);
  if (!tenantId) return;
  try {
    const { body } = await calendar.googleFetch(tenantId, '/users/me/calendarList?minAccessRole=writer');
    return res.json({
      calendars: (body.items || []).map((item) => ({ id: item.id, summary: item.summaryOverride || item.summary, primary: Boolean(item.primary) })),
    });
  } catch (err) {
    if (err instanceof calendar.CalendarNotConnected) return res.status(404).json({ error: 'Google Calendar is not connected' });
    if (err instanceof calendar.CalendarNeedsReconnect) return res.status(409).json({ error: 'Reconnect Google Calendar to continue', needs_reconnect: true });
    return res.status(502).json({ error: err.message });
  }
}));

router.post('/google-calendar/calendar', asyncHandler(async (req, res) => {
  const tenantId = sessionTenant(req, res);
  if (!tenantId || !requireManager(req, res)) return;
  const calendarId = String(req.body?.calendarId || '').trim();
  if (!calendarId) return res.status(400).json({ error: 'calendarId is required' });
  const updated = await db.query(
    `UPDATE google_calendar_tokens SET calendar_id = $1, updated_at = now() WHERE tenant_id = $2 RETURNING calendar_id`,
    [calendarId.slice(0, 300), tenantId]
  );
  if (!updated.rows.length) return res.status(404).json({ error: 'Google Calendar is not connected' });
  return res.json({ calendar_id: updated.rows[0].calendar_id });
}));

router.post('/google-calendar/create-event', asyncHandler(async (req, res) => {
  const tenantId = sessionTenant(req, res);
  if (!tenantId) return;
  const { appointmentId } = req.body || {};
  if (!appointmentId) return res.status(400).json({ error: 'appointmentId is required' });
  const { loadAppointment, syncToGoogle } = require('../services/appointmentService');
  const appt = await loadAppointment(tenantId, appointmentId);
  if (!appt || appt.status === 'cancelled') return res.status(404).json({ error: 'Appointment not found' });
  const result = await syncToGoogle(tenantId, appt);
  return res.status(result.synced ? 200 : 502).json(result);
}));

router.delete('/google-calendar/disconnect', asyncHandler(async (req, res) => {
  const tenantId = sessionTenant(req, res);
  if (!tenantId || !requireManager(req, res)) return;
  await calendar.revokeAndForget(tenantId);
  await db.query(
    `INSERT INTO activity_logs (tenant_id, action_type, entity_type, entity_id, metadata)
     VALUES ($1, 'integration_disconnected', 'google_calendar', $1, '{"integration":"google_calendar"}')`,
    [tenantId]
  ).catch(() => {});
  return res.json({ success: true });
}));

module.exports = router;
