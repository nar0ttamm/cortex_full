/**
 * Server-side Google Calendar access for one tenant's central connection.
 * Tokens are stored sealed (encryptCredentials) and never leave the API.
 */

const db = require('../db');
const config = require('../config');
const { encryptCredentials, decryptCredentials } = require('../encryption');

class CalendarNotConnected extends Error {}
class CalendarNeedsReconnect extends Error {}

function sealToken(value) {
  if (!value) return null;
  return encryptCredentials({ value });
}

function openToken(stored) {
  if (!stored) return null;
  if (!String(stored).includes(':')) return stored;
  const parsed = decryptCredentials(stored);
  return parsed?.value || null;
}

async function markNeedsReconnect(tenantId, reason) {
  await db.query(
    `UPDATE google_calendar_tokens SET sync_enabled = false, last_error = $2, updated_at = now() WHERE tenant_id = $1`,
    [tenantId, String(reason || 'Google access was revoked').slice(0, 300)]
  ).catch(() => {});
}

async function getValidToken(tenantId, { requireSync = false } = {}) {
  const result = await db.query(`SELECT * FROM google_calendar_tokens WHERE tenant_id = $1`, [tenantId]);
  const row = result.rows[0];
  if (!row) throw new CalendarNotConnected('Google Calendar is not connected');
  if (requireSync && !row.sync_enabled) throw new CalendarNeedsReconnect(row.last_error || 'Reconnect Google Calendar');

  const accessToken = openToken(row.access_token);
  const refreshToken = openToken(row.refresh_token);
  const expiresAt = new Date(row.token_expiry).getTime();
  if (accessToken && expiresAt - Date.now() > 5 * 60 * 1000) {
    return { accessToken, calendarId: row.calendar_id || 'primary', row };
  }
  if (!refreshToken) {
    await markNeedsReconnect(tenantId, 'No refresh token. Reconnect Google Calendar.');
    throw new CalendarNeedsReconnect('Reconnect Google Calendar');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (body.error === 'invalid_grant' || res.status === 400 || res.status === 401) {
      await markNeedsReconnect(tenantId, 'Google access was revoked or expired. Reconnect Google Calendar.');
      throw new CalendarNeedsReconnect('Reconnect Google Calendar');
    }
    throw new Error(`Google token refresh failed (${res.status})`);
  }
  const newExpiry = new Date(Date.now() + (body.expires_in || 3600) * 1000).toISOString();
  await db.query(
    `UPDATE google_calendar_tokens SET access_token = $1, token_expiry = $2, last_error = NULL, updated_at = now() WHERE tenant_id = $3`,
    [sealToken(body.access_token), newExpiry, tenantId]
  );
  return { accessToken: body.access_token, calendarId: row.calendar_id || 'primary', row };
}

async function googleFetch(tenantId, path, init = {}) {
  const { accessToken, calendarId } = await getValidToken(tenantId, { requireSync: true });
  const url = `https://www.googleapis.com/calendar/v3${path.replace('{calendarId}', encodeURIComponent(calendarId))}`;
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 401) {
    await markNeedsReconnect(tenantId, 'Google rejected the saved access. Reconnect Google Calendar.');
    throw new CalendarNeedsReconnect('Reconnect Google Calendar');
  }
  const body = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(body.error?.message || `Google Calendar error ${res.status}`);
  }
  return { status: res.status, body };
}

async function freeBusy(tenantId, start, end) {
  const { calendarId } = await getValidToken(tenantId, { requireSync: true });
  const { body } = await googleFetch(tenantId, '/freeBusy', {
    method: 'POST',
    body: JSON.stringify({ timeMin: start, timeMax: end, timeZone: 'Asia/Kolkata', items: [{ id: calendarId }] }),
  });
  return body.calendars?.[calendarId]?.busy || [];
}

function eventBody(appt) {
  const start = new Date(appt.scheduled_at);
  const end = new Date(start.getTime() + (appt.duration_minutes || 60) * 60000);
  return {
    summary: appt.title || 'Site visit',
    description: [appt.notes, appt.lead_name && `Lead: ${appt.lead_name}`, appt.lead_phone && `Phone: ${appt.lead_phone}`, 'Booked in CortexFlow']
      .filter(Boolean).join('\n'),
    location: appt.location || undefined,
    start: { dateTime: start.toISOString(), timeZone: 'Asia/Kolkata' },
    end: { dateTime: end.toISOString(), timeZone: 'Asia/Kolkata' },
    extendedProperties: { private: { cortexflow_appointment_id: String(appt.id), cortexflow_tenant_id: String(appt.tenant_id) } },
  };
}

// sendUpdates=none: Google must not email attendees on our behalf.
async function upsertEvent(tenantId, appt) {
  if (appt.google_event_id) {
    const { status, body } = await googleFetch(tenantId, `/calendars/{calendarId}/events/${encodeURIComponent(appt.google_event_id)}?sendUpdates=none`, {
      method: 'PATCH',
      body: JSON.stringify(eventBody(appt)),
    });
    if (status !== 404 && status !== 410) return { eventId: body.id || appt.google_event_id, link: body.htmlLink || null };
  }
  const { body } = await googleFetch(tenantId, '/calendars/{calendarId}/events?sendUpdates=none', {
    method: 'POST',
    body: JSON.stringify(eventBody(appt)),
  });
  return { eventId: body.id, link: body.htmlLink || null };
}

async function deleteEvent(tenantId, eventId) {
  if (!eventId) return;
  await googleFetch(tenantId, `/calendars/{calendarId}/events/${encodeURIComponent(eventId)}?sendUpdates=none`, { method: 'DELETE' });
}

async function revokeAndForget(tenantId) {
  const result = await db.query(`SELECT access_token, refresh_token FROM google_calendar_tokens WHERE tenant_id = $1`, [tenantId]);
  const row = result.rows[0];
  if (row) {
    const token = openToken(row.refresh_token) || openToken(row.access_token);
    if (token) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: AbortSignal.timeout(8000),
      }).catch(() => {});
    }
  }
  await db.query(`DELETE FROM google_calendar_tokens WHERE tenant_id = $1`, [tenantId]);
}

module.exports = {
  CalendarNotConnected,
  CalendarNeedsReconnect,
  sealToken,
  openToken,
  getValidToken,
  googleFetch,
  freeBusy,
  upsertEvent,
  deleteEvent,
  revokeAndForget,
};
