/**
 * Platform-operator controls. These routes never return tenant lead content.
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { requirePlatformAdmin } = require('../middleware/access');
const { getPlatformSettings, setPlatformSetting } = require('../services/platformSettings');
const { audit } = require('../services/audit');
const breakerStore = require('../services/breakerStore');
const { resetBreaker } = require('../services/circuitBreaker');

const PLANS = new Set(['starter', 'growth', 'enterprise']);
const TENANT_STATUSES = new Set(['active', 'paused', 'suspended']);

const router = Router();

router.use('/platform', requirePlatformAdmin);

router.get('/platform/overview', asyncHandler(async (_req, res) => {
  const settings = await getPlatformSettings({ fresh: true });
  const breaker = breakerStore.get() || {};

  const [queueR, tenantsR, demoR, sizeR, liveR] = await Promise.all([
    db.query(
      `SELECT COUNT(*)::int AS size,
              EXTRACT(EPOCH FROM (NOW() - MIN(created_at)))::int AS oldest_wait_seconds
       FROM call_queue
       WHERE status IN ('queued', 'retry_scheduled')`
    ).catch(() => ({ rows: [{ size: 0, oldest_wait_seconds: null }] })),
    db.query(
      `SELECT t.id, t.name, t.plan, t.status, t.trial_ends_at,
              (SELECT COUNT(*)::int FROM user_profiles up WHERE up.tenant_id = t.id AND up.is_active IS DISTINCT FROM false) AS users,
              (SELECT COUNT(*)::int FROM leads l WHERE l.tenant_id = t.id) AS leads,
              (SELECT COUNT(*)::int FROM calls c WHERE c.tenant_id = t.id) AS calls,
              (SELECT COUNT(*)::int FROM calls c WHERE c.tenant_id = t.id AND c.status = 'failed') AS failed_calls,
              GREATEST(
                t.created_at,
                (SELECT MAX(c.created_at) FROM calls c WHERE c.tenant_id = t.id),
                (SELECT MAX(l.created_at) FROM leads l WHERE l.tenant_id = t.id)
              ) AS last_active
       FROM tenants t
       ORDER BY last_active DESC NULLS LAST
       LIMIT 100`
    ).catch(() => ({ rows: [] })),
    db.query(
      `SELECT
         COUNT(*)::int AS requests_today,
         COUNT(*) FILTER (WHERE call_triggered IS TRUE)::int AS calls_triggered_today
       FROM demo_requests
       WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata')
         AT TIME ZONE 'Asia/Kolkata'`
    ).catch(() => ({ rows: [{ requests_today: 0, calls_triggered_today: 0 }] })),
    db.query(`SELECT pg_database_size(current_database())::bigint AS bytes`).catch(() => ({ rows: [{ bytes: null }] })),
    db.query(
      `SELECT COUNT(*)::int AS n FROM calls WHERE status IN ('initiating','ringing','in_progress')`
    ).catch(() => ({ rows: [{ n: 0 }] })),
  ]);

  res.json({
    health: {
      status: 'healthy',
      automatic_calling: process.env.CALL_QUEUE_ENABLED === 'true' ? 'enabled' : 'disabled',
      demo_calls: process.env.DEMO_CALLS_ENABLED === 'true' ? 'enabled' : 'disabled',
    },
    queue: {
      size: queueR.rows[0]?.size || 0,
      oldest_wait_seconds: queueR.rows[0]?.oldest_wait_seconds ?? null,
    },
    breaker: {
      open: Boolean(breaker.open),
      paused_until: breaker.pausedUntil || null,
      probe: Boolean(breaker.probe),
    },
    tenants: (tenantsR.rows || []).map((row) => ({
      id: row.id,
      name: row.name,
      plan: row.plan,
      status: row.status,
      trial_ends_at: row.trial_ends_at,
      users: row.users || 0,
      leads: row.leads || 0,
      calls: row.calls || 0,
      failed_calls: row.failed_calls || 0,
      last_active: row.last_active,
    })),
    demo: {
      requests_today: demoR.rows[0]?.requests_today || 0,
      calls_triggered_today: demoR.rows[0]?.calls_triggered_today || 0,
    },
    system: {
      database_bytes: sizeR.rows[0]?.bytes == null ? null : Number(sizeR.rows[0].bytes),
      active_calls: liveR.rows[0]?.n || 0,
      cost_snapshot: settings.usage_rates || {},
    },
    settings,
  });
}));

router.get('/platform/settings', asyncHandler(async (_req, res) => {
  res.json({ settings: await getPlatformSettings({ fresh: true }) });
}));

router.put('/platform/settings/:key', asyncHandler(async (req, res) => {
  try {
    const settings = await setPlatformSetting(req.params.key, req.body?.value || {}, req.platformActor);
    await audit({ action: 'platform_setting_updated', entityType: 'platform_settings', entityId: req.params.key, metadata: { actor: req.platformActor } });
    res.json({ settings });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    throw err;
  }
}));

router.post('/platform/emergency-stop', asyncHandler(async (req, res) => {
  const active = req.body?.active !== false;
  if (active && req.body?.confirm !== 'STOP CALLING') {
    return res.status(400).json({ error: 'Type STOP CALLING to confirm the emergency stop.' });
  }
  const settings = await setPlatformSetting('emergency_stop', { active, reason: req.body?.reason || null }, req.platformActor);
  if (active) {
    await db.query(
      `UPDATE campaigns SET status = 'paused', pause_reason = 'Platform emergency stop', updated_at = NOW()
       WHERE status IN ('running','scheduled')`
    );
    await db.query(`UPDATE call_queue SET status = 'cancelled', updated_at = NOW() WHERE status IN ('queued','retry_scheduled')`);
  }
  await audit({ action: active ? 'platform_emergency_stop' : 'platform_emergency_cleared', entityType: 'platform', metadata: { actor: req.platformActor } });
  res.json({ settings });
}));

router.post('/platform/breaker/reset', asyncHandler(async (req, res) => {
  breakerStore.set(resetBreaker());
  await audit({ action: 'platform_breaker_reset', entityType: 'platform', metadata: { actor: req.platformActor } });
  res.json({ breaker: { open: false } });
}));

router.patch('/platform/tenants/:tenantId', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const sets = [];
  const params = [req.params.tenantId];
  if (body.plan != null) {
    if (!PLANS.has(body.plan)) return res.status(400).json({ error: 'plan must be starter, growth, or enterprise' });
    params.push(body.plan);
    sets.push(`plan = $${params.length}`);
  }
  if (body.status != null) {
    if (!TENANT_STATUSES.has(body.status)) return res.status(400).json({ error: 'status must be active, paused, or suspended' });
    params.push(body.status);
    sets.push(`status = $${params.length}`);
  }
  if (body.concurrency != null || body.flags) {
    const current = await db.query(`SELECT settings FROM tenants WHERE id = $1`, [req.params.tenantId]);
    if (!current.rows[0]) return res.status(404).json({ error: 'Tenant not found' });
    const settings = { ...(current.rows[0].settings || {}) };
    if (body.concurrency != null) {
      const n = Number(body.concurrency);
      if (!Number.isInteger(n) || n < 1 || n > 20) return res.status(400).json({ error: 'concurrency must be 1-20' });
      settings.concurrency_override = n;
    }
    if (body.flags && typeof body.flags === 'object') {
      settings.feature_flags = {
        ...(settings.feature_flags || {}),
        new_enquiries: Boolean(body.flags.new_enquiries),
        landing_demo: Boolean(body.flags.landing_demo),
      };
    }
    params.push(JSON.stringify(settings));
    sets.push(`settings = $${params.length}::jsonb`);
  }
  if (body.trial_ends_at !== undefined) {
    if (body.trial_ends_at === null || body.trial_ends_at === '') {
      sets.push('trial_ends_at = NULL');
    } else {
      const until = new Date(body.trial_ends_at);
      if (Number.isNaN(until.getTime())) return res.status(400).json({ error: 'trial_ends_at must be a date' });
      params.push(until.toISOString());
      sets.push(`trial_ends_at = $${params.length}`);
    }
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  const r = await db.query(
    `UPDATE tenants SET ${sets.join(', ')} WHERE id = $1 RETURNING id, name, plan, status, trial_ends_at`,
    params
  );
  if (!r.rows[0]) return res.status(404).json({ error: 'Tenant not found' });
  await audit({
    tenantId: req.params.tenantId,
    action: 'platform_tenant_updated',
    entityType: 'tenant',
    entityId: req.params.tenantId,
    metadata: { actor: req.platformActor, plan: body.plan, status: body.status },
  });
  res.json(r.rows[0]);
}));

router.post('/platform/tenants/:tenantId/comp', asyncHandler(async (req, res) => {
  const until = req.body?.until ? new Date(req.body.until) : null;
  if (!until || Number.isNaN(until.getTime())) return res.status(400).json({ error: 'until must be an ISO date' });
  const r = await db.query(
    `UPDATE tenants SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb WHERE id = $1 RETURNING id`,
    [req.params.tenantId, JSON.stringify({ comp_until: until.toISOString() })]
  );
  if (!r.rows[0]) return res.status(404).json({ error: 'Tenant not found' });
  await audit({ tenantId: req.params.tenantId, action: 'comp_granted', entityType: 'tenant', entityId: req.params.tenantId, metadata: { until: until.toISOString(), actor: req.platformActor } });
  res.json({ id: r.rows[0].id, comp_until: until.toISOString() });
}));

router.get('/platform/numbers', asyncHandler(async (_req, res) => {
  const r = await db.query(
    `SELECT id, e164, provider, status, tenant_id, series_type, daily_cap, kyc_reference, created_at
     FROM phone_numbers ORDER BY created_at DESC LIMIT 200`
  ).catch(() => ({ rows: [] }));
  res.json({ numbers: r.rows });
}));

router.post('/platform/numbers', asyncHandler(async (req, res) => {
  const e164 = String(req.body?.e164 || '').trim();
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) return res.status(400).json({ error: 'e164 must look like +9198xxxxxxx' });
  const status = req.body?.status || 'available';
  if (!['available', 'assigned', 'quarantined', 'retired'].includes(status)) {
    return res.status(400).json({ error: 'status must be available, assigned, quarantined, or retired' });
  }
  const r = await db.query(
    `INSERT INTO phone_numbers (e164, provider, status, tenant_id, series_type, daily_cap, kyc_reference)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, e164, status`,
    [e164, req.body?.provider || 'telnyx', status, req.body?.tenant_id || null, req.body?.series_type || null, req.body?.daily_cap || null, req.body?.kyc_reference || null]
  );
  await audit({ action: 'platform_number_added', entityType: 'phone_number', entityId: r.rows[0].id, metadata: { actor: req.platformActor, status } });
  res.status(201).json(r.rows[0]);
}));

router.get('/platform/support', asyncHandler(async (_req, res) => {
  const r = await db.query(
    `SELECT id, category, left(description, 280) AS description, created_at
     FROM support_reports ORDER BY created_at DESC LIMIT 50`
  ).catch(() => ({ rows: [] }));
  res.json({ reports: r.rows });
}));

router.get('/platform/flags', asyncHandler(async (_req, res) => {
  const r = await db.query(
    `SELECT COALESCE(NULLIF(reason, ''), 'unspecified') AS reason, COUNT(*)::int AS n
     FROM call_flags GROUP BY 1 ORDER BY n DESC`
  ).catch(() => ({ rows: [] }));
  res.json({ counts: r.rows });
}));

router.get('/platform/usage', asyncHandler(async (_req, res) => {
  const r = await db.query(
    `SELECT tenant_id, kind, SUM(quantity)::float AS quantity
     FROM usage_events
     WHERE created_at > NOW() - INTERVAL '30 days'
     GROUP BY tenant_id, kind
     ORDER BY quantity DESC
     LIMIT 100`
  ).catch(() => ({ rows: [] }));
  res.json({ rows: r.rows });
}));

router.get('/platform/activity', asyncHandler(async (_req, res) => {
  const r = await db.query(
    `SELECT action_type, entity_type, created_at
     FROM activity_logs
     WHERE action_type LIKE 'platform%' OR action_type = 'comp_granted'
     ORDER BY created_at DESC
     LIMIT 40`
  ).catch(() => ({ rows: [] }));
  res.json({
    events: r.rows.map((row) => ({
      action: row.action_type,
      entity: row.entity_type,
      at: row.created_at,
    })),
  });
}));

module.exports = router;
