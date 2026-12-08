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
const { retrieveKnowledge } = require('../services/kbIngest');
const { FRESH_MS } = require('./presence');
const appointments = require('../services/appointmentService');
const { nextSlotStarts } = require('../services/siteVisits');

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

router.post('/calls/tools/lookup-knowledge', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { tenant_id, project_id, campaign_id, query } = req.body || {};
  if (!tenant_id || !query) return res.status(400).json({ error: 'tenant_id and query are required' });
  const chunks = await retrieveKnowledge({
    tenantId: tenant_id, projectId: project_id || null, campaignId: campaign_id || null, query, limit: 4,
  });
  return res.json({
    chunks: chunks.map((c) => ({
      ref: c.id, title: c.title, heading: c.heading, kind: c.kind, excerpt: String(c.content).slice(0, 700),
    })),
  });
}));

router.post('/calls/tools/request-transfer', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { tenant_id, lead_id, call_id, reason, summary } = req.body || {};
  if (!tenant_id || !lead_id || !call_id) return res.status(400).json({ error: 'tenant_id, lead_id and call_id are required' });
  const lead = await db.query('SELECT assigned_to FROM leads WHERE id = $1 AND tenant_id = $2', [lead_id, tenant_id]);
  const targetId = lead.rows[0]?.assigned_to;
  if (!targetId) {
    return res.json({ available: false, reason: 'unassigned' });
  }
  const person = await db.query(
    `SELECT up.id, up.phone, up.full_name, pr.available, pr.last_heartbeat_at, pr.current_call_id, pr.busy_until
     FROM user_profiles up
     LEFT JOIN user_presence pr ON pr.user_profile_id = up.id
     WHERE up.id = $1 AND up.tenant_id = $2 AND up.is_active IS NOT FALSE`,
    [targetId, tenant_id]
  );
  const row = person.rows[0];
  const fresh = row?.last_heartbeat_at && Date.now() - new Date(row.last_heartbeat_at).getTime() < FRESH_MS;
  const busy = Boolean(row?.current_call_id) && row?.busy_until && new Date(row.busy_until) > new Date();
  const available = Boolean(row?.available && fresh && !busy && row.phone);
  const transfer = await db.query(
    `INSERT INTO call_transfers (tenant_id, call_id, lead_id, target_profile_id, status, reason, summary)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, status`,
    [tenant_id, call_id, lead_id, targetId, available ? 'ringing' : 'unavailable', reason || null, summary ? String(summary).slice(0, 500) : null]
  );
  if (!available) {
    await db.query(
      `INSERT INTO lead_tasks (tenant_id, lead_id, assigned_to, type, title, notes, source, call_id)
       VALUES ($1,$2,$3,'transfer_failed','Missed AI transfer', $4, 'ai', $5)`,
      [tenant_id, lead_id, targetId, reason || 'Salesperson was not available', call_id]
    ).catch(() => {});
    return res.json({ available: false, reason: row ? 'unavailable' : 'unassigned', transfer_id: transfer.rows[0].id });
  }
  await db.query(
    `UPDATE user_presence SET current_call_id = $2, busy_until = NOW() + INTERVAL '2 minutes', updated_at = NOW() WHERE user_profile_id = $1`,
    [targetId, call_id]
  );
  return res.json({
    available: true,
    transfer_id: transfer.rows[0].id,
    phone: row.phone,
    name: row.full_name,
    timeout_seconds: 8,
  });
}));

router.post('/calls/tools/transfer-result', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { transfer_id, tenant_id, status, failure_reason } = req.body || {};
  const allowed = new Set(['accepted', 'bridged', 'declined', 'no_answer', 'failed', 'completed']);
  if (!allowed.has(status)) return res.status(400).json({ error: 'Invalid transfer status' });
  const r = await db.query(
    `UPDATE call_transfers SET status = $3, failure_reason = $4,
        answered_at = CASE WHEN $3 = 'accepted' THEN NOW() ELSE answered_at END,
        bridged_at = CASE WHEN $3 = 'bridged' THEN NOW() ELSE bridged_at END,
        ended_at = CASE WHEN $3 IN ('declined','no_answer','failed','completed') THEN NOW() ELSE ended_at END,
        updated_at = NOW()
     WHERE id = $1 AND tenant_id = $2 RETURNING lead_id, call_id, target_profile_id, status`,
    [transfer_id, tenant_id, status, failure_reason || null]
  );
  if (!r.rows[0]) return res.status(404).json({ error: 'Transfer not found' });
  if (['declined', 'no_answer', 'failed', 'completed'].includes(status)) {
    await db.query(
      `UPDATE user_presence SET current_call_id = NULL, busy_until = NULL, updated_at = NOW() WHERE user_profile_id = $1`,
      [r.rows[0].target_profile_id]
    );
  }
  if (status === 'bridged') {
    await db.query(`UPDATE campaign_leads SET transferred = true, updated_at = NOW() WHERE last_call_id = $1`, [r.rows[0].call_id]);
  }
  if (['declined', 'no_answer', 'failed'].includes(status)) {
    await db.query(
      `INSERT INTO lead_tasks (tenant_id, lead_id, assigned_to, type, title, notes, source, call_id)
       VALUES ($1,$2,$3,'transfer_failed','Transfer was not answered','The AI kept the call.', 'ai', $4)`,
      [tenant_id, r.rows[0].lead_id, r.rows[0].target_profile_id, r.rows[0].call_id]
    ).catch(() => {});
  }
  return res.json({ transfer: r.rows[0] });
}));

router.post('/calls/tools/opt-out', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { tenant_id, lead_id } = req.body || {};
  const lead = await db.query('SELECT phone FROM leads WHERE id = $1 AND tenant_id = $2', [lead_id, tenant_id]);
  if (!lead.rows[0]) return res.status(404).json({ error: 'Lead not found' });
  const { normalizeAddress } = require('../services/consent');
  const address = normalizeAddress('call', lead.rows[0].phone);
  await db.query(
    `INSERT INTO communication_suppressions (tenant_id, channel, address, reason)
     VALUES ($1, 'call', $2, 'opt_out_on_call') ON CONFLICT (tenant_id, channel, address) DO NOTHING`,
    [tenant_id, address]
  );
  await db.query(
    `UPDATE leads SET channel_consent = COALESCE(channel_consent, '{}'::jsonb) || '{"call":"opted_out"}'::jsonb, updated_at = NOW()
     WHERE id = $1 AND tenant_id = $2`,
    [lead_id, tenant_id]
  );
  return res.json({ suppressed: true });
}));

async function slotAlternatives(tenantId, when, settings, now = new Date()) {
  const candidates = nextSlotStarts(when, settings, 8, now);
  const alternatives = [];
  for (const iso of candidates) {
    if (alternatives.length >= 2) break;
    try {
      const alt = await appointments.checkSiteVisit(tenantId, iso);
      if (alt.ok) alternatives.push({ scheduled_at: iso, remaining: alt.remaining });
    } catch {
      /* skip a candidate the parser rejects */
    }
  }
  return alternatives;
}

// POST /v1/calls/tools/check-slot
router.post('/calls/tools/check-slot', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { tenant_id, scheduled_at } = req.body || {};
  if (!tenant_id || !scheduled_at) {
    return res.status(400).json({ ok: false, reason: 'invalid' });
  }
  try {
    const decision = await appointments.checkSiteVisit(tenant_id, scheduled_at);
    const alternatives = await slotAlternatives(tenant_id, decision.scheduled_at, decision.settings);
    return res.json({
      ok: Boolean(decision.ok),
      reason: decision.reason,
      remaining: decision.remaining ?? null,
      scheduled_at: decision.scheduled_at,
      alternatives,
    });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({ ok: false, reason: 'invalid', error: err.message });
  }
}));

// POST /v1/calls/tools/book-site-visit
router.post('/calls/tools/book-site-visit', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { tenant_id, lead_id, scheduled_at, call_id, notes } = req.body || {};
  if (!tenant_id || !lead_id || !scheduled_at) {
    return res.status(400).json({ ok: false, reason: 'invalid' });
  }
  try {
    const result = await appointments.bookSiteVisit(tenant_id, {
      lead_id,
      scheduled_at,
      call_id: call_id || null,
      notes: notes || null,
    });
    if (!result.ok) {
      let alternatives = [];
      try {
        const decision = await appointments.checkSiteVisit(tenant_id, scheduled_at);
        alternatives = await slotAlternatives(tenant_id, scheduled_at, decision.settings);
      } catch {
        alternatives = [];
      }
      return res.json({ ...result, alternatives });
    }
    return res.json(result);
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({ ok: false, reason: 'invalid', error: err.message });
  }
}));

// POST /v1/calls/tools/schedule-callback
router.post('/calls/tools/schedule-callback', requireVoiceSecret, asyncHandler(async (req, res) => {
  const { tenant_id, lead_id, scheduled_at, reason } = req.body || {};
  if (!tenant_id || !lead_id || !scheduled_at) {
    return res.status(400).json({ ok: false, reason: 'invalid' });
  }
  await updateLeadMemory({
    leadId: lead_id,
    tenantId: tenant_id,
    callback_time: scheduled_at,
    last_summary: reason ? String(reason).slice(0, 500) : null,
    last_outcome: 'callback',
  });
  return res.json({ ok: true, scheduled_at });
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
    latency,
    state_timeline,
  } = req.body;

  if (!tenant_id) {
    return res.status(400).json({ error: 'tenant_id is required' });
  }

  try {
    await db.query(
      `INSERT INTO call_analytics (call_id, tenant_id, project_id, lead_id,
         ring_duration_seconds, talk_duration_seconds, tool_call_count, barge_in_count,
         silence_count, filler_phrase_count, pickup_confirmed, appointment_booked,
         callback_scheduled, outcome, retry_count, failure_reason, latency, state_timeline)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        call_id || null, tenant_id, project_id || null, lead_id || null,
        ring_duration_seconds || null, talk_duration_seconds || null,
        tool_call_count || 0, barge_in_count || 0,
        silence_count || 0, filler_phrase_count || 0,
        Boolean(pickup_confirmed), Boolean(appointment_booked),
        Boolean(callback_scheduled), outcome || null,
        retry_count || 0, failure_reason || null,
        latency ? JSON.stringify(latency) : null,
        state_timeline ? JSON.stringify(state_timeline) : null,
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
       FROM tenant_usage WHERE tenant_id = $1 AND month = $2`,
      [tenantId, `${range.month}-01`]
    ).catch(() => ({ rows: [] })),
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
