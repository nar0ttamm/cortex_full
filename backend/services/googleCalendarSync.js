/**
 * Two-way Google Calendar sync for a tenant's central calendar.
 *
 * CortexFlow → Google: appointmentService writes events (create/patch/delete).
 * Google → CortexFlow: a push channel (events.watch) notifies us of changes;
 * we pull them with an incremental sync token. Deleting or moving an event
 * that belongs to a CortexFlow appointment cancels or reschedules it here.
 * Events created directly in Google are read live for the calendar view.
 */

const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const calendar = require('./googleCalendarClient');

const CHANNEL_TTL_S = 7 * 24 * 3600;

function eventTimes(ev) {
  const allDay = Boolean(ev.start?.date && !ev.start?.dateTime);
  const start = ev.start?.dateTime || (ev.start?.date ? `${ev.start.date}T00:00:00+05:30` : null);
  const end = ev.end?.dateTime || (ev.end?.date ? `${ev.end.date}T00:00:00+05:30` : null);
  return { start, end, allDay };
}

function appointmentIdOf(ev) {
  return ev.extendedProperties?.private?.cortexflow_appointment_id || null;
}

async function applyGoogleChange(tenantId, ev) {
  const linkedId = appointmentIdOf(ev);
  const r = await db.query(
    `SELECT id, lead_id, scheduled_at, duration_minutes, status FROM appointments
     WHERE tenant_id = $1 AND (google_event_id = $2 OR ($3::uuid IS NOT NULL AND id = $3::uuid))
     LIMIT 1`,
    [tenantId, ev.id, linkedId && /^[0-9a-f-]{36}$/i.test(linkedId) ? linkedId : null]
  );
  const appt = r.rows[0];
  if (!appt || appt.status === 'cancelled' || appt.status === 'completed') return 'ignored';

  if (ev.status === 'cancelled') {
    await db.query(
      `UPDATE appointments SET status = 'cancelled', calendar_sync_error = NULL, updated_at = NOW() WHERE id = $1 AND tenant_id = $2`,
      [appt.id, tenantId]
    );
    const { mirrorToLead } = require('./appointmentService');
    await mirrorToLead(tenantId, appt.lead_id);
    return 'cancelled';
  }

  const { start, end } = eventTimes(ev);
  if (!start) return 'ignored';
  const startMs = new Date(start).getTime();
  const duration = end ? Math.max(15, Math.round((new Date(end).getTime() - startMs) / 60000)) : appt.duration_minutes;
  if (startMs === new Date(appt.scheduled_at).getTime() && duration === appt.duration_minutes) return 'unchanged';
  await db.query(
    `UPDATE appointments SET scheduled_at = $3, duration_minutes = $4, status = 'rescheduled', updated_at = NOW()
     WHERE id = $1 AND tenant_id = $2`,
    [appt.id, tenantId, new Date(startMs).toISOString(), duration]
  );
  const { mirrorToLead } = require('./appointmentService');
  await mirrorToLead(tenantId, appt.lead_id);
  return 'rescheduled';
}

/** Pull changes since the last sync token (full 30-day window on first run or after 410). */
async function syncFromGoogle(tenantId) {
  const row = (await db.query(`SELECT sync_token FROM google_calendar_tokens WHERE tenant_id = $1`, [tenantId])).rows[0];
  if (!row) return { synced: false, reason: 'not_connected' };
  let syncToken = row.sync_token;
  let pageToken = null;
  const results = {};
  let nextSyncToken = null;

  for (let page = 0; page < 20; page += 1) {
    const qs = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250' });
    if (pageToken) qs.set('pageToken', pageToken);
    if (syncToken) qs.set('syncToken', syncToken);
    else qs.set('timeMin', new Date(Date.now() - 30 * 86400000).toISOString());
    const { status, body } = await calendar.googleFetch(tenantId, `/calendars/{calendarId}/events?${qs}`);
    if (status === 410) {
      // Token expired: start over with a full sync.
      syncToken = null;
      pageToken = null;
      await db.query(`UPDATE google_calendar_tokens SET sync_token = NULL WHERE tenant_id = $1`, [tenantId]);
      continue;
    }
    for (const ev of body.items || []) {
      const outcome = await applyGoogleChange(tenantId, ev);
      results[outcome] = (results[outcome] || 0) + 1;
    }
    pageToken = body.nextPageToken || null;
    if (!pageToken) {
      nextSyncToken = body.nextSyncToken || null;
      break;
    }
  }
  await db.query(
    `UPDATE google_calendar_tokens SET sync_token = COALESCE($2, sync_token), last_synced_at = NOW() WHERE tenant_id = $1`,
    [tenantId, nextSyncToken]
  );
  return { synced: true, results };
}

/** Events in [from, to) straight from Google, including ones created outside CortexFlow. */
async function listGoogleEvents(tenantId, from, to) {
  const qs = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin: from, timeMax: to, maxResults: '500' });
  const { body } = await calendar.googleFetch(tenantId, `/calendars/{calendarId}/events?${qs}`);
  return (body.items || [])
    .filter((ev) => ev.status !== 'cancelled')
    .map((ev) => {
      const { start, end, allDay } = eventTimes(ev);
      return {
        id: ev.id,
        title: ev.summary || '(No title)',
        start,
        end,
        all_day: allDay,
        location: ev.location || null,
        link: ev.htmlLink || null,
        appointment_id: appointmentIdOf(ev),
      };
    });
}

async function stopChannel(tenantId) {
  const row = (await db.query(`SELECT channel_id, channel_resource_id FROM google_calendar_tokens WHERE tenant_id = $1`, [tenantId])).rows[0];
  if (row?.channel_id && row.channel_resource_id) {
    await calendar.googleFetch(tenantId, '/channels/stop', {
      method: 'POST',
      body: JSON.stringify({ id: row.channel_id, resourceId: row.channel_resource_id }),
    }).catch(() => {});
  }
  await db.query(
    `UPDATE google_calendar_tokens SET channel_id = NULL, channel_resource_id = NULL, channel_token = NULL, channel_expiration = NULL WHERE tenant_id = $1`,
    [tenantId]
  );
}

/** Open (or replace) the push channel. Google requires a public HTTPS address. */
async function startChannel(tenantId) {
  const backendUrl = (config.backendUrl || '').replace(/\/$/, '');
  if (!backendUrl.startsWith('https://')) return { watching: false, reason: 'backend_url_not_https' };
  await stopChannel(tenantId);
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(24).toString('hex');
  const { body } = await calendar.googleFetch(tenantId, '/calendars/{calendarId}/events/watch', {
    method: 'POST',
    body: JSON.stringify({ id, type: 'web_hook', address: `${backendUrl}/v1/google-calendar/webhook`, token, params: { ttl: String(CHANNEL_TTL_S) } }),
  });
  await db.query(
    `UPDATE google_calendar_tokens SET channel_id = $2, channel_resource_id = $3, channel_token = $4, channel_expiration = $5 WHERE tenant_id = $1`,
    [tenantId, id, body.resourceId || null, token, body.expiration ? new Date(Number(body.expiration)).toISOString() : null]
  );
  return { watching: true, expires: body.expiration || null };
}

async function tenantForChannel(channelId, channelToken) {
  if (!channelId || !channelToken) return null;
  const row = (await db.query(`SELECT tenant_id, channel_token FROM google_calendar_tokens WHERE channel_id = $1`, [channelId])).rows[0];
  if (!row?.channel_token) return null;
  const { timingSafeEqualText } = require('./comms/webhookAuth');
  return timingSafeEqualText(String(channelToken), row.channel_token) ? row.tenant_id : null;
}

/** Renew channels that expire within two days (run daily). */
async function renewChannels() {
  const due = await db.query(
    `SELECT tenant_id FROM google_calendar_tokens
     WHERE sync_enabled = true AND (channel_expiration IS NULL OR channel_expiration < NOW() + INTERVAL '2 days')`
  );
  const out = [];
  for (const { tenant_id: tenantId } of due.rows) {
    try {
      out.push({ tenantId, ...(await startChannel(tenantId)) });
    } catch (err) {
      out.push({ tenantId, watching: false, error: err.message });
    }
  }
  return out;
}

module.exports = { syncFromGoogle, listGoogleEvents, startChannel, stopChannel, tenantForChannel, renewChannels, applyGoogleChange, eventTimes };
