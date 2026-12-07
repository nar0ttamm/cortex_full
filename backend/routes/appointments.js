const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { seesAllLeads } = require('../services/leadAccess');
const svc = require('../services/appointmentService');

const router = Router();
const UUID = '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})';

function requireTenant(req, res) {
  if (!req.tenantId) {
    res.status(401).json({ error: 'Authentication required' });
    return false;
  }
  return true;
}

function canManage(req) {
  return seesAllLeads(req.role);
}

async function canTouchLead(req, leadId) {
  if (seesAllLeads(req.role)) return true;
  const r = await db.query(
    `SELECT 1 FROM leads l
     WHERE l.id = $1 AND l.tenant_id = $2
       AND (l.assigned_to IS NULL OR l.assigned_to = (SELECT id FROM user_profiles WHERE user_id = $3 AND tenant_id = $2 LIMIT 1))`,
    [leadId, req.tenantId, req.userId]
  );
  return Boolean(r.rows[0]);
}

function sendError(res, err) {
  if (err instanceof svc.AppointmentError) return res.status(err.status).json({ error: err.message, ...err.extra });
  throw err;
}

// GET /v1/appointments?from=&to=&status= — tenant appointments with lead context
router.get('/appointments', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const params = [req.tenantId];
  let where = 'a.tenant_id = $1';
  if (req.query.from) { params.push(String(req.query.from)); where += ` AND a.scheduled_at >= $${params.length}`; }
  if (req.query.to) { params.push(String(req.query.to)); where += ` AND a.scheduled_at < $${params.length}`; }
  if (req.query.status && req.query.status !== 'all') { params.push(String(req.query.status)); where += ` AND a.status = $${params.length}`; }
  if (!seesAllLeads(req.role)) {
    params.push(req.userId);
    where += ` AND (l.assigned_to IS NULL OR l.assigned_to = (SELECT id FROM user_profiles WHERE user_id = $${params.length} AND tenant_id = a.tenant_id LIMIT 1))`;
  }
  const result = await db.query(
    `SELECT a.id, a.lead_id, a.scheduled_at, a.duration_minutes, a.title, a.notes, a.location, a.status, a.source,
            a.google_event_id IS NOT NULL AS on_google_calendar, a.calendar_sync_error, a.created_at,
            l.name AS lead_name, l.phone AS lead_phone, l.email AS lead_email
     FROM appointments a
     JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
     WHERE ${where}
     ORDER BY a.scheduled_at ASC
     LIMIT 500`,
    params
  );

  // Older bookings that only exist in lead metadata, shown read-only.
  const legacy = await db.query(
    `SELECT l.id AS lead_id, l.name AS lead_name, l.phone AS lead_phone, l.email AS lead_email,
            (l.metadata->>'appointment_date')::timestamptz AS scheduled_at, l.metadata->>'appointment_location' AS location,
            l.metadata->>'appointment_notes' AS notes
     FROM leads l
     WHERE l.tenant_id = $1 AND l.metadata->>'appointment_status' = 'Scheduled'
       AND l.metadata->>'appointment_date' ~ '^\\d{4}-\\d{2}-\\d{2}'
       AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.lead_id = l.id AND a.tenant_id = l.tenant_id)`,
    [req.tenantId]
  );

  return res.json({
    appointments: result.rows,
    legacy: legacy.rows.map((row) => ({ ...row, status: 'scheduled', legacy: true, duration_minutes: 60 })),
  });
}));

// GET /v1/appointments/availability?start=&duration_minutes= — internal conflicts and Google free/busy
router.get('/appointments/availability', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const start = new Date(String(req.query.start || ''));
  if (isNaN(start.getTime())) return res.status(400).json({ error: 'start must be an ISO date and time' });
  const duration = Math.min(Math.max(parseInt(req.query.duration_minutes, 10) || 60, 15), 480);
  const [conflicts, google] = await Promise.all([
    svc.findConflicts(req.tenantId, start, duration, req.query.exclude || null),
    svc.calendarBusy(req.tenantId, start, duration),
  ]);
  return res.json({ conflicts, google, available: conflicts.length === 0 && google.busy.length === 0 });
}));

router.get('/appointments/show-up', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const { showUpRate } = require('../services/showUp');
  const r = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
       COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show
     FROM appointments WHERE tenant_id = $1`,
    [req.tenantId]
  );
  const completed = r.rows[0]?.completed || 0;
  const noShow = r.rows[0]?.no_show || 0;
  return res.json({ completed, no_show: noShow, rate: showUpRate(completed, noShow) });
}));

router.get('/appointments/needs-outcome', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const r = await db.query(
    `SELECT a.id, a.lead_id, a.scheduled_at, a.status, l.name AS lead_name
     FROM appointments a
     JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
     WHERE a.tenant_id = $1
       AND a.status IN ('scheduled', 'confirmed', 'rescheduled')
       AND a.scheduled_at < NOW() - INTERVAL '30 minutes'
       AND a.scheduled_at > NOW() - INTERVAL '7 days'
     ORDER BY a.scheduled_at DESC
     LIMIT 50`,
    [req.tenantId]
  );
  return res.json({ visits: r.rows });
}));

router.post('/appointments/check-slot', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  try {
    return res.json(await svc.checkSiteVisit(req.tenantId, req.body?.scheduled_at));
  } catch (err) {
    return sendError(res, err);
  }
}));

router.post('/appointments/book-slot', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  if (!(await canTouchLead(req, req.body?.lead_id))) return res.status(404).json({ error: 'Lead not found' });
  try {
    const result = await svc.bookSiteVisit(req.tenantId, req.body || {}, { userId: req.userId });
    return res.status(result.ok ? 201 : 409).json(result);
  } catch (err) {
    return sendError(res, err);
  }
}));

// POST /v1/appointments
router.post('/appointments', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  if (!(await canTouchLead(req, req.body?.lead_id))) return res.status(404).json({ error: 'Lead not found' });
  try {
    const result = await svc.createAppointment(req.tenantId, req.body || {}, {
      userId: req.userId,
      allowConflict: req.body?.allow_conflict === true,
    });
    return res.status(result.duplicate ? 200 : 201).json(result);
  } catch (err) {
    return sendError(res, err);
  }
}));

router.patch(`/appointments/:id${UUID}`, asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const current = await svc.loadAppointment(req.tenantId, req.params.id);
  if (!current || !(await canTouchLead(req, current.lead_id))) return res.status(404).json({ error: 'Appointment not found' });
  try {
    const result = await svc.updateAppointment(req.tenantId, req.params.id, req.body || {}, { allowConflict: req.body?.allow_conflict === true });
    if (req.body?.status === 'no_show' && result.appointment) {
      const { queueOutbound } = require('../services/messageQueue');
      await queueOutbound({
        tenantId: req.tenantId,
        leadId: result.appointment.lead_id,
        trigger: 'no_show',
        callId: result.appointment.call_id || null,
        dedupeKey: `visit:${req.params.id}:no_show`,
        note: 'The visit was a no-show. Send the reschedule offer, or connect WhatsApp.',
      }).catch(() => {});
    }
    return res.json(result);
  } catch (err) {
    return sendError(res, err);
  }
}));

router.post(`/appointments/:id${UUID}/cancel`, asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const current = await svc.loadAppointment(req.tenantId, req.params.id);
  if (!current || !(await canTouchLead(req, current.lead_id))) return res.status(404).json({ error: 'Appointment not found' });
  try {
    return res.json(await svc.cancelAppointment(req.tenantId, req.params.id));
  } catch (err) {
    return sendError(res, err);
  }
}));

router.post(`/appointments/:id${UUID}/sync`, asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  if (!canManage(req)) return res.status(403).json({ error: 'Only admins and managers can resync the calendar' });
  const appt = await svc.loadAppointment(req.tenantId, req.params.id);
  if (!appt || appt.status === 'cancelled') return res.status(404).json({ error: 'Appointment not found' });
  return res.json({ calendar: await svc.syncToGoogle(req.tenantId, appt) });
}));

// Legacy: POST /v1/appointment/schedule — now tenant-scoped and backed by the appointments table.
router.post('/appointment/schedule', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const { lead_id, appointment_date, appointment_time, location, notes } = req.body || {};
  if (!lead_id || !appointment_date) return res.status(400).json({ error: 'Missing required fields: lead_id, appointment_date' });
  if (!(await canTouchLead(req, lead_id))) return res.status(404).json({ error: 'Lead not found' });
  const when = appointment_time ? `${appointment_date}T${appointment_time}` : appointment_date;
  try {
    const result = await svc.createAppointment(req.tenantId, { lead_id, scheduled_at: when, location, notes }, { userId: req.userId });
    return res.json({ status: 'scheduled', lead_id, appointment_date: result.appointment.scheduled_at, appointment_status: 'Scheduled', ...result });
  } catch (err) {
    return sendError(res, err);
  }
}));

// Legacy: POST /v1/appointment/update — tenant-scoped; updates the lead's next appointment.
router.post('/appointment/update', asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  const { lead_id, appointment_date, appointment_time, location, notes, appointment_status } = req.body || {};
  if (!lead_id) return res.status(400).json({ error: 'Missing required field: lead_id' });
  if (!(await canTouchLead(req, lead_id))) return res.status(404).json({ error: 'Lead not found' });
  const next = await db.query(
    `SELECT id FROM appointments WHERE tenant_id = $1 AND lead_id = $2 AND status IN ('scheduled', 'rescheduled') ORDER BY scheduled_at LIMIT 1`,
    [req.tenantId, lead_id]
  );
  if (!next.rows[0]) return res.status(404).json({ error: 'This lead has no upcoming appointment' });
  try {
    if (String(appointment_status || '').toLowerCase() === 'cancelled') {
      return res.json({ status: 'updated', lead_id, ...(await svc.cancelAppointment(req.tenantId, next.rows[0].id)) });
    }
    const when = appointment_date ? (appointment_time ? `${appointment_date}T${appointment_time}` : appointment_date) : undefined;
    const status = String(appointment_status || '').toLowerCase() === 'completed' ? 'completed' : undefined;
    return res.json({ status: 'updated', lead_id, ...(await svc.updateAppointment(req.tenantId, next.rows[0].id, { scheduled_at: when, location, notes, status })) });
  } catch (err) {
    return sendError(res, err);
  }
}));

// Legacy list kept for older clients; same data as GET /v1/appointments.
router.get(`/appointments/:tenantId${UUID}`, asyncHandler(async (req, res) => {
  if (!requireTenant(req, res)) return;
  if (req.params.tenantId !== req.tenantId) return res.status(403).json({ error: 'Tenant mismatch' });
  const result = await db.query(
    `SELECT a.lead_id, l.name AS lead_name, l.phone AS lead_phone, l.email AS lead_email,
            a.scheduled_at AS appointment_date, a.status AS appointment_status, a.location AS appointment_location,
            a.notes AS appointment_notes, a.google_event_id AS calendar_event_id
     FROM appointments a JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
     WHERE a.tenant_id = $1 AND a.status IN ('scheduled', 'rescheduled')
     ORDER BY a.scheduled_at`,
    [req.tenantId]
  );
  return res.json({ appointments: result.rows, count: result.rows.length });
}));

module.exports = router;
