/**
 * Platform-operator controls. These routes never return tenant lead content.
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { requirePlatformAdmin } = require('../middleware/access');
const { getPlatformSettings, setPlatformSetting } = require('../services/platformSettings');
const { audit } = require('../services/audit');

const router = Router();

router.use('/platform', requirePlatformAdmin);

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
