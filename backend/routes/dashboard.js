const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { seesAllLeads, hierarchyVisibilitySql } = require('../services/leadAccess');
const { parseDashboardRange } = require('../services/dateRange');
const { callAggregateSql, normalizeCallMetrics } = require('../services/callMetrics');

const router = Router();

const INTERESTED = `('interested', 'appointment_scheduled', 'confirmed')`;

router.get('/analytics/dashboard', asyncHandler(async (req, res) => {
  const range = parseDashboardRange(req.query.from, req.query.to);
  if (!range.ok) return res.status(400).json({ error: range.error });
  const tenantId = req.tenantId;
  if (!tenantId) return res.status(403).json({ error: 'Tenant mismatch' });
  const seesAll = seesAllLeads(req.role);
  const scopeSql = hierarchyVisibilitySql('l', req.role, 4).sql;
  const params = scopeSql
    ? [tenantId, range.start.toISOString(), range.endExclusive.toISOString(), req.userId || null]
    : [tenantId, range.start.toISOString(), range.endExclusive.toISOString()];
  const leadWhere = `l.tenant_id = $1 AND l.created_at >= $2 AND l.created_at < $3${scopeSql}`;
  const callWhere = `c.tenant_id = $1 AND c.created_at >= $2 AND c.created_at < $3${scopeSql}`;
  const visibleOnly = `l.tenant_id = $1${scopeSql}`;

  const [totals, sources, statuses, calls, outcomes, queue, appointments, attention, team, pace, visits] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE l.status = 'new')::int AS new_leads,
         COUNT(*) FILTER (WHERE l.assigned_to IS NOT NULL)::int AS assigned,
         COUNT(*) FILTER (WHERE l.assigned_to IS NULL)::int AS unassigned,
         COUNT(*) FILTER (WHERE l.status IN ${INTERESTED})::int AS interested,
         COUNT(*) FILTER (WHERE l.status = 'not_interested')::int AS not_interested,
         COUNT(*) FILTER (WHERE l.status = 'confirmed')::int AS confirmed
       FROM leads l
       WHERE ${leadWhere}`,
      params
    ),
    db.query(
      `SELECT COALESCE(NULLIF(l.source, ''), 'Direct') AS source,
              COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE l.status IN ${INTERESTED})::int AS interested,
              COUNT(*) FILTER (WHERE l.status = 'confirmed')::int AS confirmed
       FROM leads l
       WHERE ${leadWhere}
       GROUP BY 1
       ORDER BY count DESC
       LIMIT 8`,
      params
    ),
    db.query(
      `SELECT COALESCE(NULLIF(l.status, ''), 'new') AS status, COUNT(*)::int AS count
       FROM leads l
       WHERE ${leadWhere}
       GROUP BY 1
       ORDER BY count DESC`,
      params
    ),
    db.query(
      `SELECT ${callAggregateSql('c')}
       FROM calls c
       JOIN leads l ON l.id = c.lead_id AND l.tenant_id = c.tenant_id
       WHERE ${callWhere}`,
      params
    ),
    db.query(
      `SELECT COALESCE(NULLIF(c.outcome, ''), 'unknown') AS outcome, COUNT(*)::int AS count
       FROM calls c
       JOIN leads l ON l.id = c.lead_id AND l.tenant_id = c.tenant_id
       WHERE ${callWhere} AND LOWER(COALESCE(c.status, '')) <> 'failed'
       GROUP BY 1
       ORDER BY count DESC
       LIMIT 12`,
      params
    ),
    db.query(
      `SELECT COUNT(*)::int AS queued
       FROM call_queue q
       JOIN leads l ON l.id = q.lead_id AND l.tenant_id = q.tenant_id
       WHERE q.tenant_id = $1 AND q.status IN ('queued', 'retry_scheduled')${scopeSql}
         AND $2::timestamptz IS NOT NULL AND $3::timestamptz IS NOT NULL`,
      params
    ),
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE a.scheduled_at >= $2 AND a.scheduled_at < $3)::int AS in_range,
         COUNT(*) FILTER (WHERE a.scheduled_at >= NOW() AND a.scheduled_at < NOW() + INTERVAL '7 days'
                            AND COALESCE(a.status, 'scheduled') NOT IN ('cancelled', 'completed'))::int AS upcoming_week
       FROM appointments a
       JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1${scopeSql}`,
      params
    ).catch((err) => {
      console.warn('[dashboard] appointments skipped:', err.message);
      return { rows: [{ in_range: 0, upcoming_week: 0 }] };
    }),
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE l.assigned_to IS NULL AND l.created_at < NOW() - INTERVAL '24 hours'
                            AND COALESCE(l.status, 'new') NOT IN ('not_interested', 'closed', 'confirmed'))::int AS stale_unassigned,
         COUNT(*) FILTER (WHERE COALESCE(l.status, 'new') = 'new' AND l.created_at < NOW() - INTERVAL '24 hours'
                            AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.lead_id = l.id AND LOWER(COALESCE(c.status, '')) <> 'failed'))::int AS uncontacted,
         COUNT(*) FILTER (WHERE l.metadata->>'needs_project_assignment' = 'true')::int AS needs_project
       FROM leads l
       WHERE ${visibleOnly} AND $2::timestamptz IS NOT NULL AND $3::timestamptz IS NOT NULL`,
      params
    ),
    seesAll
      ? db.query(
        `SELECT COALESCE(up.full_name, 'Unassigned') AS name,
                up.id AS profile_id,
                COUNT(*)::int AS leads,
                COUNT(*) FILTER (WHERE l.status IN ${INTERESTED})::int AS interested,
                COUNT(*) FILTER (WHERE l.status = 'confirmed')::int AS confirmed
         FROM leads l
         LEFT JOIN user_profiles up ON up.id = l.assigned_to
         WHERE ${leadWhere}
         GROUP BY up.id, up.full_name
         ORDER BY leads DESC
         LIMIT 12`,
        params
      )
      : Promise.resolve({ rows: [] }),
    db.query(
      `WITH firsts AS (
         SELECT l.created_at, MIN(c.created_at) AS first_call
         FROM leads l
         JOIN calls c ON c.lead_id = l.id AND c.tenant_id = l.tenant_id
           AND LOWER(COALESCE(c.status, '')) <> 'failed'
         WHERE ${leadWhere}
         GROUP BY l.id, l.created_at
       )
       SELECT
         PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_call - created_at))) AS median_seconds,
         COUNT(*) FILTER (WHERE first_call <= created_at + INTERVAL '5 minutes')::int AS within_5,
         COUNT(*)::int AS contacted
       FROM firsts`,
      params
    ).catch((err) => {
      console.warn('[dashboard] pace skipped:', err.message);
      return { rows: [{}] };
    }),
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE a.status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE a.status = 'no_show')::int AS no_show,
         COUNT(*) FILTER (WHERE a.status IN ('scheduled', 'confirmed', 'rescheduled')
           AND a.scheduled_at < NOW() - INTERVAL '30 minutes'
           AND a.scheduled_at > NOW() - INTERVAL '7 days')::int AS needs_outcome
       FROM appointments a
       JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1${scopeSql}
         AND $2::timestamptz IS NOT NULL AND $3::timestamptz IS NOT NULL`,
      params
    ).catch((err) => {
      console.warn('[dashboard] visits skipped:', err.message);
      return { rows: [{}] };
    }),
  ]);

  const row = totals.rows[0] || {};
  const total = row.total || 0;
  const callMetrics = normalizeCallMetrics(calls.rows[0]);
  const apptRow = appointments.rows[0] || {};
  const attentionRow = attention.rows[0] || {};

  return res.json({
    from: range.from,
    to: range.to,
    timezone: 'Asia/Kolkata',
    leads: {
      total,
      new: row.new_leads || 0,
      assigned: row.assigned || 0,
      unassigned: row.unassigned || 0,
      interested: row.interested || 0,
      not_interested: row.not_interested || 0,
      confirmed: row.confirmed || 0,
      conversion_rate: total > 0 ? Math.round(((row.confirmed || 0) / total) * 1000) / 10 : 0,
    },
    calls: {
      ...callMetrics,
      queued: queue.rows[0]?.queued || 0,
      // Kept for older CRM builds; equals attempted, never includes system failures.
      made: callMetrics.attempted,
      outcomes: outcomes.rows,
    },
    appointments: apptRow.in_range || 0,
    appointments_upcoming_week: apptRow.upcoming_week || 0,
    attention: {
      stale_unassigned: attentionRow.stale_unassigned || 0,
      uncontacted: attentionRow.uncontacted || 0,
      needs_project: attentionRow.needs_project || 0,
      system_failed_calls: callMetrics.system_failed,
    },
    sources: sources.rows,
    statuses: statuses.rows,
    team: team.rows,
    pace: {
      median_first_contact_seconds: pace.rows[0]?.median_seconds == null ? null : Math.round(Number(pace.rows[0].median_seconds)),
      within_5_minutes: pace.rows[0]?.within_5 || 0,
      contacted: pace.rows[0]?.contacted || 0,
      show_up_rate: (() => {
        const done = visits.rows[0]?.completed || 0;
        const missed = visits.rows[0]?.no_show || 0;
        const denom = done + missed;
        return denom > 0 ? Math.round((done / denom) * 1000) / 10 : null;
      })(),
      visits_needing_outcome: visits.rows[0]?.needs_outcome || 0,
    },
  });
}));

/** Compact home summary: parallel widgets with per-query timeout (P6.2). */
const summaryCache = new Map();

router.get('/dashboard/summary', asyncHandler(async (req, res) => {
  const range = parseDashboardRange(req.query.from, req.query.to);
  if (!range.ok) return res.status(400).json({ error: range.error });
  const tenantId = req.tenantId;
  if (!tenantId) return res.status(403).json({ error: 'Tenant mismatch' });
  const seesAll = seesAllLeads(req.role);
  const scopeSql = hierarchyVisibilitySql('l', req.role, 4).sql;
  const params = scopeSql
    ? [tenantId, range.start.toISOString(), range.endExclusive.toISOString(), req.userId || null]
    : [tenantId, range.start.toISOString(), range.endExclusive.toISOString()];
  const cacheKey = [tenantId, req.role || '', req.userId || '', range.start.toISOString(), range.endExclusive.toISOString()].join('|');
  const hit = summaryCache.get(cacheKey);
  if (hit && hit.until > Date.now()) return res.json(hit.body);
  const leadWhere = `l.tenant_id = $1 AND l.created_at >= $2 AND l.created_at < $3${scopeSql}`;
  const callWhere = `c.tenant_id = $1 AND c.created_at >= $2 AND c.created_at < $3${scopeSql}`;

  const withTimeout = (promise, ms, label) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label}_timeout`)), ms)),
  ]).catch((err) => ({ error: err.message }));

  const [totals, calls, pace, visits] = await Promise.all([
    withTimeout(db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE l.status = 'new')::int AS new_leads,
              COUNT(*) FILTER (WHERE l.status = 'confirmed')::int AS confirmed
       FROM leads l WHERE ${leadWhere}`,
      params
    ), 2500, 'totals'),
    withTimeout(db.query(
      `SELECT ${callAggregateSql('c')}
       FROM calls c
       JOIN leads l ON l.id = c.lead_id AND l.tenant_id = c.tenant_id
       WHERE ${callWhere}`,
      params
    ), 2500, 'calls'),
    withTimeout(db.query(
      `WITH firsts AS (
         SELECT l.created_at, MIN(c.created_at) AS first_call
         FROM leads l
         JOIN calls c ON c.lead_id = l.id AND c.tenant_id = l.tenant_id
           AND LOWER(COALESCE(c.status, '')) <> 'failed'
         WHERE ${leadWhere}
         GROUP BY l.id, l.created_at
       )
       SELECT
         PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_call - created_at))) AS median_seconds,
         COUNT(*) FILTER (WHERE first_call <= created_at + INTERVAL '5 minutes')::int AS within_5,
         COUNT(*)::int AS contacted
       FROM firsts`,
      params
    ), 2500, 'pace'),
    withTimeout(db.query(
      `SELECT
         COUNT(*) FILTER (WHERE a.status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE a.status = 'no_show')::int AS no_show,
         COUNT(*) FILTER (WHERE a.status IN ('scheduled', 'confirmed', 'rescheduled')
           AND a.scheduled_at < NOW() - INTERVAL '30 minutes'
           AND a.scheduled_at > NOW() - INTERVAL '7 days')::int AS needs_outcome
       FROM appointments a
       JOIN leads l ON l.id = a.lead_id AND l.tenant_id = a.tenant_id
       WHERE a.tenant_id = $1${scopeSql}
         AND $2::timestamptz IS NOT NULL AND $3::timestamptz IS NOT NULL`,
      params
    ), 2500, 'visits'),
  ]);

  const totalRow = totals.rows?.[0] || {};
  const callMetrics = calls.rows ? normalizeCallMetrics(calls.rows[0]) : normalizeCallMetrics({});
  const paceRow = pace.rows?.[0] || {};
  const visitRow = visits.rows?.[0] || {};
  const done = visitRow.completed || 0;
  const missed = visitRow.no_show || 0;

  const body = {
    cache_hint_seconds: 45,
    widgets: {
      leads: totals.error ? { error: totals.error } : { total: totalRow.total || 0, new_leads: totalRow.new_leads || 0, confirmed: totalRow.confirmed || 0 },
      calls: calls.error ? { error: calls.error } : callMetrics,
      pace: pace.error ? { error: pace.error } : {
        median_first_contact_seconds: paceRow.median_seconds == null ? null : Math.round(Number(paceRow.median_seconds)),
        within_5_minutes: paceRow.within_5 || 0,
        contacted: paceRow.contacted || 0,
      },
      visits: visits.error ? { error: visits.error } : {
        show_up_rate: (done + missed) > 0 ? Math.round((done / (done + missed)) * 1000) / 10 : null,
        visits_needing_outcome: visitRow.needs_outcome || 0,
      },
    },
    visibility: seesAll ? 'workspace' : 'scoped',
  };
  if (summaryCache.size > 200) summaryCache.clear();
  summaryCache.set(cacheKey, { until: Date.now() + 45000, body });
  res.json(body);
}));

module.exports = router;
