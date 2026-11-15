/**
 * Call Tools Route — Phase 6 of V3 Calling Stack Upgrade
 *
 * Runtime tool endpoints used by the AI agent during live calls.
 * All routes scoped to project_id — cross-project access is forbidden.
 *
 * Authentication: x-voice-secret header (same secret as voice service).
 */

const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { requireVoiceSecret } = require('../middleware/auth');
const { searchProducts } = require('../services/productSelector');
const { updateLeadMemory } = require('../services/leadIntentExtractor');
const { callAggregateSql, normalizeCallMetrics } = require('../services/callMetrics');

const router = Router();

// POST /v1/calls/tools/search-products
// Agent calls this to find more products during a call.
// IMPORTANT: project_id is required — never allows global product search.
router.post('/calls/tools/search-products', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { project_id, tenant_id, filters = {}, query = '' } = req.body;

  if (!project_id || !tenant_id) {
    return res.status(400).json({ error: 'project_id and tenant_id are required' });
  }

  // Security: verify project belongs to tenant
  const projCheck = await db.query(
    `SELECT id FROM projects WHERE id = $1 AND tenant_id = $2`,
    [project_id, tenant_id]
  );
  if (projCheck.rows.length === 0) {
    return res.status(403).json({ error: 'Project not found or access denied' });
  }

  const products = await searchProducts({ projectId: project_id, tenantId: tenant_id, filters, query });

  // Return compact format for agent consumption
  const compact = products.map((p) => ({
    id: p.id,
    name: p.name,
    type: p.property_type || null,
    location: p.location || null,
    price: p.price_range || null,
    size: p.size || null,
    possession: p.possession_status || null,
    amenities: p.amenities ? p.amenities.substring(0, 200) : null,
  }));

  return res.json({ products: compact, count: compact.length });
}));

// GET /v1/calls/tools/product/:productId
// Get full details of a specific product — scoped to project.
router.get('/calls/tools/product/:productId', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const { project_id, tenant_id } = req.query;

  if (!project_id || !tenant_id) {
    return res.status(400).json({ error: 'project_id and tenant_id are required' });
  }

  const result = await db.query(
    `SELECT * FROM kb_products WHERE id = $1 AND project_id = $2 AND tenant_id = $3 AND is_active = true`,
    [productId, project_id, tenant_id]
  );

  if (result.rows.length === 0) {
    return res.status(404).json({ error: 'Product not found' });
  }

  const p = result.rows[0];
  return res.json({
    id: p.id,
    name: p.name,
    property_type: p.property_type,
    location: p.location,
    price_range: p.price_range,
    size: p.size,
    possession_status: p.possession_status,
    amenities: p.amenities,
    extra_details: p.extra_details || {},
  });
}));

// POST /v1/calls/tools/update-lead-memory
// Agent calls this to save what it learned during the call.
router.post('/calls/tools/update-lead-memory', requireVoiceSecret, asyncHandler(async (req, res) => {
  const {
    lead_id,
    tenant_id,
    project_id,
    budget,
    preferred_location,
    property_type,
    timeline,
    interest_level,
    objection,
    callback_time,
    appointment_interest,
    last_summary,
    last_outcome,
  } = req.body;

  if (!lead_id || !tenant_id) {
    return res.status(400).json({ error: 'lead_id and tenant_id are required' });
  }

  // Verify lead belongs to tenant
  const leadCheck = await db.query(
    `SELECT id FROM leads WHERE id = $1 AND tenant_id = $2`,
    [lead_id, tenant_id]
  );
  if (leadCheck.rows.length === 0) {
    return res.status(403).json({ error: 'Lead not found or access denied' });
  }

  await updateLeadMemory({
    leadId: lead_id,
    tenantId: tenant_id,
    projectId: project_id || null,
    budget,
    preferred_location,
    property_type,
    timeline,
    interest_level,
    objection,
    callback_time,
    appointment_interest,
    last_summary,
    last_outcome,
  });

  return res.json({ status: 'updated', lead_id });
}));

// POST /v1/calls/tools/log-analytics
// Agent/voice service logs call quality metrics.
router.post('/calls/tools/log-analytics', requireVoiceSecret, asyncHandler(async (req, res) => {
  const {
    call_id,
    tenant_id,
    project_id,
    lead_id,
    ring_duration_seconds,
    talk_duration_seconds,
    tool_call_count,
    barge_in_count,
    silence_count,
    filler_phrase_count,
    pickup_confirmed,
    appointment_booked,
    callback_scheduled,
    outcome,
    retry_count,
    failure_reason,
  } = req.body;

  if (!tenant_id) {
    return res.status(400).json({ error: 'tenant_id is required' });
  }

  try {
    await db.query(
      `INSERT INTO call_analytics (call_id, tenant_id, project_id, lead_id,
         ring_duration_seconds, talk_duration_seconds, tool_call_count, barge_in_count,
         silence_count, filler_phrase_count, pickup_confirmed, appointment_booked,
         callback_scheduled, outcome, retry_count, failure_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        call_id || null, tenant_id, project_id || null, lead_id || null,
        ring_duration_seconds || null, talk_duration_seconds || null,
        tool_call_count || 0, barge_in_count || 0,
        silence_count || 0, filler_phrase_count || 0,
        Boolean(pickup_confirmed), Boolean(appointment_booked),
        Boolean(callback_scheduled), outcome || null,
        retry_count || 0, failure_reason || null,
      ]
    );
  } catch (err) {
    console.warn('[callTools] log-analytics failed:', err.message);
  }

  return res.json({ status: 'logged' });
}));

function monthRange(raw) {
  const match = typeof raw === 'string' ? raw.match(/^(\d{4})-(\d{2})/) : null;
  const now = new Date();
  const year = match ? Number(match[1]) : now.getUTCFullYear();
  const month = match ? Number(match[2]) : now.getUTCMonth() + 1;
  if (month < 1 || month > 12 || year < 2020 || year > 2100) return null;
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  return { month: `${year}-${String(month).padStart(2, '0')}`, start, end };
}

function ensureTenant(req, res, tenantId) {
  if (!tenantId) {
    res.status(400).json({ error: 'tenant_id is required' });
    return false;
  }
  if (req.tenantId && tenantId !== req.tenantId) {
    res.status(403).json({ error: 'Tenant mismatch' });
    return false;
  }
  return true;
}

// GET /v1/calls/analytics?tenant_id=&from=&to= — call quality aggregates for the session tenant
router.get('/calls/analytics', asyncHandler(async (req, res) => {
  const tenantId = String(req.query.tenant_id || req.tenantId || '');
  if (!ensureTenant(req, res, tenantId)) return;
  const params = [tenantId];
  let where = 'ca.tenant_id = $1';
  if (req.query.project_id) {
    params.push(String(req.query.project_id));
    where += ` AND ca.project_id = $${params.length}`;
  }
  if (req.query.from) {
    params.push(String(req.query.from));
    where += ` AND ca.created_at >= $${params.length}`;
  }
  if (req.query.to) {
    params.push(String(req.query.to));
    where += ` AND ca.created_at < $${params.length}`;
  }

  const [summary, outcomes] = await Promise.all([
    db.query(
      `SELECT COUNT(*)::int AS total_calls,
              COALESCE(ROUND(100.0 * COUNT(*) FILTER (WHERE ca.pickup_confirmed) / NULLIF(COUNT(*), 0), 1), 0)::float AS pickup_rate_pct,
              COALESCE(ROUND(AVG(NULLIF(ca.talk_duration_seconds, 0))), 0)::int AS avg_talk_duration_seconds,
              COUNT(*) FILTER (WHERE ca.appointment_booked)::int AS appointments_booked,
              COALESCE(ROUND(AVG(COALESCE(ca.tool_call_count, 0)), 1), 0)::float AS avg_tool_calls_per_call,
              COALESCE(ROUND(AVG(COALESCE(ca.silence_count, 0)), 1), 0)::float AS avg_silence_events,
              COALESCE(ROUND(AVG(COALESCE(ca.barge_in_count, 0)), 1), 0)::float AS avg_barge_in_events
       FROM call_analytics ca WHERE ${where}`,
      params
    ),
    db.query(
      `SELECT ca.outcome, COUNT(*)::int AS count
       FROM call_analytics ca WHERE ${where} AND ca.outcome IS NOT NULL
       GROUP BY ca.outcome ORDER BY count DESC`,
      params
    ),
  ]);

  const outcomeMap = {};
  for (const row of outcomes.rows) outcomeMap[row.outcome] = row.count;
  return res.json({ summary: { ...summary.rows[0], outcomes: outcomeMap } });
}));

// GET /v1/calls/usage/:tenantId?month=YYYY-MM — usage derived from the source records
router.get('/calls/usage/:tenantId', asyncHandler(async (req, res) => {
  const { tenantId } = req.params;
  if (!ensureTenant(req, res, tenantId)) return;
  const range = monthRange(req.query.month);
  if (!range) return res.status(400).json({ error: 'month must be YYYY-MM' });
  const params = [tenantId, range.start.toISOString(), range.end.toISOString()];

  const [calls, outcomes, comms, appts, leads, ledger, counters, tenant, history] = await Promise.all([
    db.query(
      `SELECT ${callAggregateSql('c')} FROM calls c
       WHERE c.tenant_id = $1 AND c.created_at >= $2 AND c.created_at < $3`,
      params
    ),
    db.query(
      `SELECT COALESCE(NULLIF(c.outcome, ''), 'unknown') AS outcome, COUNT(*)::int AS count
       FROM calls c
       WHERE c.tenant_id = $1 AND c.created_at >= $2 AND c.created_at < $3
         AND LOWER(COALESCE(c.status, '')) <> 'failed'
       GROUP BY 1 ORDER BY count DESC`,
      params
    ),
    db.query(
      `SELECT LOWER(COALESCE(channel, 'other')) AS channel,
              COUNT(*) FILTER (WHERE COALESCE(direction, 'outbound') = 'outbound')::int AS outbound,
              COUNT(*) FILTER (WHERE COALESCE(direction, 'outbound') = 'outbound'
                                 AND LOWER(COALESCE(status, '')) IN ('sent', 'delivered', 'read', 'opened'))::int AS sent,
              COUNT(*) FILTER (WHERE LOWER(COALESCE(status, '')) IN ('failed', 'bounced', 'rejected', 'undelivered'))::int AS failed,
              COUNT(*) FILTER (WHERE direction = 'inbound')::int AS inbound
       FROM communications
       WHERE tenant_id = $1 AND created_at >= $2 AND created_at < $3
       GROUP BY 1`,
      params
    ),
    db.query(
      `SELECT COUNT(*)::int AS booked FROM appointments
       WHERE tenant_id = $1 AND created_at >= $2 AND created_at < $3`,
      params
    ).catch(() => ({ rows: [{ booked: 0 }] })),
    db.query(
      `SELECT COUNT(*)::int AS created,
              (SELECT COUNT(*)::int FROM user_profiles WHERE tenant_id = $1 AND is_active IS NOT FALSE) AS active_users
       FROM leads WHERE tenant_id = $1 AND created_at >= $2 AND created_at < $3`,
      params
    ),
    db.query(
      `SELECT meter, unit, COALESCE(SUM(quantity), 0)::float AS quantity
       FROM usage_ledger
       WHERE tenant_id = $1 AND occurred_at >= $2 AND occurred_at < $3
       GROUP BY meter, unit`,
      params
    ),
    db.query(
      `SELECT ai_input_tokens_estimated, ai_output_tokens_estimated
       FROM tenant_usage WHERE tenant_id = $1 AND month = $2::date`,
      [tenantId, range.start.toISOString().slice(0, 10)]
    ),
    db.query(`SELECT plan, trial_ends_at, settings->'usage_limits' AS usage_limits FROM tenants WHERE id = $1`, [tenantId]),
    db.query(
      `SELECT to_char(date_trunc('month', c.created_at), 'YYYY-MM') AS month,
              COUNT(*) FILTER (WHERE LOWER(COALESCE(c.status, '')) <> 'failed')::int AS attempted,
              COUNT(*) FILTER (WHERE LOWER(COALESCE(c.status, '')) <> 'failed' AND COALESCE(c.duration_seconds, 0) > 0)::int AS connected,
              COUNT(*) FILTER (WHERE LOWER(COALESCE(c.status, '')) = 'failed')::int AS system_failed
       FROM calls c
       WHERE c.tenant_id = $1 AND c.created_at >= ($3::timestamptz - INTERVAL '6 months') AND c.created_at < $3
         AND $2::timestamptz IS NOT NULL
       GROUP BY 1 ORDER BY 1`,
      params
    ),
  ]);

  const channels = {};
  for (const row of comms.rows) channels[row.channel] = row;
  const email = channels.email || {};
  const whatsapp = channels.whatsapp || {};
  const counter = counters.rows[0] || {};
  const tenantRow = tenant.rows[0] || {};
  const callMetrics = normalizeCallMetrics(calls.rows[0]);

  return res.json({
    tenant_id: tenantId,
    month: range.month,
    plan: tenantRow.plan || null,
    trial_ends_at: tenantRow.trial_ends_at || null,
    limits: tenantRow.usage_limits || null,
    calls: { ...callMetrics, outcomes: outcomes.rows },
    messages: {
      email_sent: email.sent || 0,
      email_failed: email.failed || 0,
      email_attempted: email.outbound || 0,
      whatsapp_sent: whatsapp.sent || 0,
      whatsapp_failed: whatsapp.failed || 0,
      whatsapp_attempted: whatsapp.outbound || 0,
      inbound: Object.values(channels).reduce((sum, row) => sum + (row.inbound || 0), 0),
    },
    appointments_booked: appts.rows[0]?.booked || 0,
    leads_created: leads.rows[0]?.created || 0,
    active_users: leads.rows[0]?.active_users || 0,
    ai_tokens: {
      input_estimated: Number(counter.ai_input_tokens_estimated) || 0,
      output_estimated: Number(counter.ai_output_tokens_estimated) || 0,
    },
    ledger: ledger.rows,
    history: history.rows,
  });
}));

module.exports = router;
