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

const router = Router();

router.use('/platform', requirePlatformAdmin);

router.get('/platform/overview', asyncHandler(async (_req, res) => {
  const settings = await getPlatformSettings({ fresh: true });
  const breaker = breakerStore.get() || {};

  const [queueR, tenantsR, demoR] = await Promise.all([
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
      last_active: row.last_active,
    })),
    demo: {
      requests_today: demoR.rows[0]?.requests_today || 0,
      calls_triggered_today: demoR.rows[0]?.calls_triggered_today || 0,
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

module.exports = router;
