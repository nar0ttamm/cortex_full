/**
 * Appointment lifecycle for one tenant. The appointments table is the source of
 * truth; lead metadata is mirrored for reminders and older screens. Google sync
 * is best effort: a calendar failure never loses the appointment.
 */

const db = require('../db');
const calendar = require('./googleCalendarClient');
const { normalizeSiteVisits, slotDecision } = require('./siteVisits');

class AppointmentError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const DUPLICATE_WINDOW_MIN = 30;

function parseWhen(value) {
  const d = new Date(value);
  if (!value || isNaN(d.getTime())) throw new AppointmentError(400, 'scheduled_at must be an ISO date and time');
  return d;
}

function clampDuration(value) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return 60;
  return Math.min(Math.max(n, 15), 480);
}

async function loadAppointment(tenantId, id) {
  const r = await db.query(
    `SELECT a.*, l.name AS lead_name, l.phone AS lead_phone, l.assigned_to
     FROM appointments a
     JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
     WHERE a.tenant_id = $1 AND a.id = $2`,
    [tenantId, id]
  );
  return r.rows[0] || null;
}

async function findConflicts(tenantId, start, durationMin, excludeId = null) {
  const end = new Date(start.getTime() + durationMin * 60000);
  const r = await db.query(
    `SELECT a.id, a.scheduled_at, a.duration_minutes, a.title, l.name AS lead_name
     FROM appointments a
     JOIN leads l ON l.id = a.lead_id
     WHERE a.tenant_id = $1
       AND a.status IN ('scheduled', 'rescheduled')
       AND ($4::uuid IS NULL OR a.id <> $4::uuid)
       AND a.scheduled_at < $3
       AND a.scheduled_at + make_interval(mins => a.duration_minutes) > $2
     ORDER BY a.scheduled_at`,
    [tenantId, start.toISOString(), end.toISOString(), excludeId]
  );
  return r.rows;
}

async function calendarBusy(tenantId, start, durationMin) {
  try {
    const end = new Date(start.getTime() + durationMin * 60000);
    const busy = await calendar.freeBusy(tenantId, start.toISOString(), end.toISOString());
    return { connected: true, busy };
  } catch (err) {
    if (err instanceof calendar.CalendarNotConnected) return { connected: false, busy: [] };
    if (err instanceof calendar.CalendarNeedsReconnect) return { connected: true, needs_reconnect: true, busy: [] };
    return { connected: true, error: err.message, busy: [] };
  }
}

async function mirrorToLead(tenantId, leadId) {
  const next = await db.query(
    `SELECT scheduled_at, location, notes FROM appointments
     WHERE tenant_id = $1 AND lead_id = $2 AND status IN ('scheduled', 'rescheduled') AND scheduled_at >= NOW()
     ORDER BY scheduled_at LIMIT 1`,
    [tenantId, leadId]
  );
  const row = next.rows[0];
  const patch = row
    ? { appointment_status: 'Scheduled', appointment_date: new Date(row.scheduled_at).toISOString(), appointment_location: row.location || '', reminder_1day_sent: false, reminder_3hr_sent: false }
    : { appointment_status: 'Cancelled' };
  await db.query(
    `UPDATE leads SET metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
            status = CASE WHEN $4 AND status IN ('new', 'contacted', 'interested') THEN 'appointment_scheduled' ELSE status END,
            updated_at = NOW()
     WHERE id = $2 AND tenant_id = $1`,
    [tenantId, leadId, JSON.stringify(patch), Boolean(row)]
  );
}

async function syncToGoogle(tenantId, appt) {
  try {
    const { eventId } = await calendar.upsertEvent(tenantId, appt);
    await db.query(
      `UPDATE appointments SET google_event_id = $3, calendar_sync_error = NULL, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, appt.id, eventId]
    );
    return { synced: true, event_id: eventId };
  } catch (err) {
    if (err instanceof calendar.CalendarNotConnected) return { synced: false, reason: 'not_connected' };
    const reason = err instanceof calendar.CalendarNeedsReconnect ? 'needs_reconnect' : 'error';
    await db.query(
      `UPDATE appointments SET calendar_sync_error = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, appt.id, String(err.message).slice(0, 300)]
    ).catch(() => {});
    return { synced: false, reason, error: err.message };
  }
}

async function createAppointment(tenantId, input, { userId = null, allowConflict = false } = {}) {
  const leadId = String(input.lead_id || '');
  const start = parseWhen(input.scheduled_at);
  if (start.getTime() < Date.now() - 5 * 60000) throw new AppointmentError(400, 'Appointments must be in the future');
  const duration = clampDuration(input.duration_minutes);

  const lead = await db.query('SELECT id, project_id, name FROM leads WHERE id = $1 AND tenant_id = $2', [leadId, tenantId]);
  if (!lead.rows[0]) throw new AppointmentError(404, 'Lead not found');

  const dup = await db.query(
    `SELECT id FROM appointments
     WHERE tenant_id = $1 AND lead_id = $2 AND status IN ('scheduled', 'rescheduled')
       AND scheduled_at BETWEEN $3::timestamptz - make_interval(mins => $4) AND $3::timestamptz + make_interval(mins => $4)
     LIMIT 1`,
    [tenantId, leadId, start.toISOString(), DUPLICATE_WINDOW_MIN]
  );
  if (dup.rows[0]) {
    return { appointment: await loadAppointment(tenantId, dup.rows[0].id), duplicate: true };
  }

  const conflicts = await findConflicts(tenantId, start, duration);
  if (conflicts.length && !allowConflict) {
    throw new AppointmentError(409, 'Another appointment overlaps this time', { conflicts });
  }

  const inserted = await db.query(
    `INSERT INTO appointments (tenant_id, lead_id, project_id, call_id, scheduled_at, duration_minutes, title, notes, location, status, source, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'scheduled', $10, $11)
     RETURNING id`,
    [
      tenantId,
      leadId,
      lead.rows[0].project_id || null,
      input.call_id || null,
      start.toISOString(),
      duration,
      String(input.title || `Site visit — ${lead.rows[0].name || 'lead'}`).slice(0, 200),
      input.notes ? String(input.notes).slice(0, 2000) : null,
      input.location ? String(input.location).slice(0, 300) : null,
      input.source === 'voice' ? 'voice' : 'crm',
      userId,
    ]
  );
  const id = inserted.rows[0].id;
  await mirrorToLead(tenantId, leadId);
  const appt = await loadAppointment(tenantId, id);
  const sync = await syncToGoogle(tenantId, appt);
  return { appointment: await loadAppointment(tenantId, id), conflicts, calendar: sync };
}

async function updateAppointment(tenantId, id, input, { allowConflict = false } = {}) {
  const current = await loadAppointment(tenantId, id);
  if (!current) throw new AppointmentError(404, 'Appointment not found');
  if (current.status === 'cancelled') throw new AppointmentError(409, 'Cancelled appointments cannot be changed');

  const start = input.scheduled_at ? parseWhen(input.scheduled_at) : new Date(current.scheduled_at);
  const duration = input.duration_minutes != null ? clampDuration(input.duration_minutes) : current.duration_minutes;
  const moved = start.getTime() !== new Date(current.scheduled_at).getTime() || duration !== current.duration_minutes;
  let status = current.status;
  if (input.status === 'completed' || input.status === 'confirmed' || input.status === 'no_show') status = input.status;
  else if (moved) status = 'rescheduled';

  if (moved && status !== 'completed') {
    const conflicts = await findConflicts(tenantId, start, duration, id);
    if (conflicts.length && !allowConflict) throw new AppointmentError(409, 'Another appointment overlaps this time', { conflicts });
  }

  await db.query(
    `UPDATE appointments SET scheduled_at = $3, duration_minutes = $4, status = $5,
            title = COALESCE($6, title), notes = COALESCE($7, notes), location = COALESCE($8, location),
            updated_at = NOW()
     WHERE tenant_id = $1 AND id = $2`,
    [
      tenantId, id, start.toISOString(), duration, status,
      input.title != null ? String(input.title).slice(0, 200) : null,
      input.notes != null ? String(input.notes).slice(0, 2000) : null,
      input.location != null ? String(input.location).slice(0, 300) : null,
    ]
  );
  await mirrorToLead(tenantId, current.lead_id);
  const appt = await loadAppointment(tenantId, id);
  const sync = status === 'completed' || status === 'no_show'
    ? { synced: false, reason: status }
    : await syncToGoogle(tenantId, appt);
  return { appointment: await loadAppointment(tenantId, id), calendar: sync };
}

async function cancelAppointment(tenantId, id) {
  const current = await loadAppointment(tenantId, id);
  if (!current) throw new AppointmentError(404, 'Appointment not found');
  if (current.status === 'cancelled') return { appointment: current, calendar: { synced: true } };

  await db.query(`UPDATE appointments SET status = 'cancelled', updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
  let sync = { synced: false, reason: 'no_event' };
  if (current.google_event_id) {
    try {
      await calendar.deleteEvent(tenantId, current.google_event_id);
      sync = { synced: true };
    } catch (err) {
      sync = { synced: false, reason: err instanceof calendar.CalendarNeedsReconnect ? 'needs_reconnect' : 'error', error: err.message };
    }
  }
  await mirrorToLead(tenantId, current.lead_id);
  return { appointment: await loadAppointment(tenantId, id), calendar: sync };
}

async function siteVisitSettings(tenantId) {
  const r = await db.query('SELECT settings FROM tenants WHERE id = $1', [tenantId]);
  return normalizeSiteVisits(r.rows[0]?.settings?.site_visits);
}

async function countSlot(client, tenantId, startIso) {
  const r = await client.query(
    `SELECT COUNT(*)::int AS n FROM appointments
     WHERE tenant_id = $1 AND scheduled_at = $2::timestamptz
       AND status IN ('scheduled', 'rescheduled', 'confirmed')`,
    [tenantId, startIso]
  );
  return r.rows[0].n;
}

async function checkSiteVisit(tenantId, when) {
  const settings = await siteVisitSettings(tenantId);
  const start = parseWhen(when);
  const client = await db.getPool().connect();
  try {
    const booked = await countSlot(client, tenantId, start.toISOString());
    const decision = slotDecision({ when: start, settings, booked });
    return { ...decision, settings, scheduled_at: start.toISOString() };
  } finally {
    client.release();
  }
}

async function bookSiteVisit(tenantId, input, { userId = null } = {}) {
  const settings = await siteVisitSettings(tenantId);
  const start = parseWhen(input.scheduled_at);
  const lead = await db.query('SELECT id, project_id, name FROM leads WHERE id = $1 AND tenant_id = $2', [input.lead_id, tenantId]);
  if (!lead.rows[0]) throw new AppointmentError(404, 'Lead not found');
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${tenantId}:${start.toISOString()}`]);
    const dup = await client.query(
      `SELECT id FROM appointments
       WHERE tenant_id = $1 AND lead_id = $2 AND scheduled_at = $3::timestamptz
         AND status IN ('scheduled', 'rescheduled', 'confirmed')
       LIMIT 1`,
      [tenantId, input.lead_id, start.toISOString()]
    );
    if (dup.rows[0]) {
      await client.query('ROLLBACK');
      return {
        ok: true,
        appointment_id: dup.rows[0].id,
        duplicate: true,
        scheduled_at: start.toISOString(),
      };
    }
    const booked = await countSlot(client, tenantId, start.toISOString());
    const decision = slotDecision({ when: start, settings, booked });
    if (!decision.ok) {
      await client.query('ROLLBACK');
      return { ok: false, reason: decision.reason, scheduled_at: start.toISOString() };
    }
    const inserted = await client.query(
      `INSERT INTO appointments (tenant_id, lead_id, project_id, call_id, scheduled_at, duration_minutes, title, notes, status, source, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'scheduled', 'voice', $9)
       RETURNING id`,
      [
        tenantId,
        input.lead_id,
        lead.rows[0].project_id || null,
        input.call_id || null,
        start.toISOString(),
        settings.slot_minutes,
        `Site visit — ${lead.rows[0].name || 'lead'}`.slice(0, 200),
        input.notes ? String(input.notes).slice(0, 2000) : null,
        userId,
      ]
    );
    await client.query('COMMIT');
    const id = inserted.rows[0].id;
    await mirrorToLead(tenantId, input.lead_id);
    const appt = await loadAppointment(tenantId, id);
    const sync = await syncToGoogle(tenantId, appt);
    return { ok: true, appointment_id: id, appointment: appt, calendar: sync };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  AppointmentError,
  createAppointment,
  checkSiteVisit,
  bookSiteVisit,
  updateAppointment,
  cancelAppointment,
  findConflicts,
  calendarBusy,
  loadAppointment,
  syncToGoogle,
  mirrorToLead,
};
