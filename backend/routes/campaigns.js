/**
 * Tenant campaign management. Managers create and run campaigns.
 * Platform operators can suspend one, but cannot read the audience.
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { requireRole, requirePlatformAdmin } = require('../middleware/access');
const { EntitlementError, sendEntitlementError } = require('../services/entitlements');
const campaigns = require('../services/campaignService');

const router = Router();

function fail(res, err) {
  if (err instanceof campaigns.CampaignError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err instanceof EntitlementError) return sendEntitlementError(res, err);
  throw err;
}

router.get('/campaigns', asyncHandler(async (req, res) => {
  res.json({ campaigns: await campaigns.listCampaigns(req.tenantId) });
}));

router.post('/campaigns/new-enquiries', requireRole(), asyncHandler(async (req, res) => {
  try {
    if (req.body?.project_id) {
      const campaign = await campaigns.ensureNewEnquiries(req.tenantId, req.userId, req.body.project_id);
      return res.status(201).json({ campaign, campaigns: [campaign], calling: false });
    }
    const projects = await db.query('SELECT id FROM projects WHERE tenant_id = $1 ORDER BY created_at', [req.tenantId]);
    if (projects.rows.length === 0) return res.status(400).json({ error: 'Create a project first. New enquiries are set up per project.' });
    const created = [];
    for (const project of projects.rows) {
      created.push(await campaigns.ensureNewEnquiries(req.tenantId, req.userId, project.id));
    }
    return res.status(201).json({ campaign: created[0], campaigns: created, calling: false });
  } catch (err) { fail(res, err); }
}));

router.post('/campaigns', requireRole(), asyncHandler(async (req, res) => {
  try {
    const campaign = await campaigns.createCampaign(req.tenantId, req.userId, req.body || {});
    res.status(201).json({ campaign });
  } catch (err) { fail(res, err); }
}));

router.post('/campaigns/audience-preview', requireRole(), asyncHandler(async (req, res) => {
  const preview = await campaigns.previewAudience(req.tenantId, req.body?.audience_filter || req.body || {});
  res.json(preview);
}));

router.post('/campaigns/emergency-stop', requireRole('admin'), asyncHandler(async (req, res) => {
  await campaigns.emergencyStop(req.tenantId, req.userId, req.body?.reason);
  res.json({ stopped: true });
}));

router.post('/campaigns/resume-calling', requireRole('admin'), asyncHandler(async (req, res) => {
  await campaigns.resumeCalling(req.tenantId, req.userId);
  res.json({ resumed: true });
}));

router.get('/campaigns/:id', asyncHandler(async (req, res) => {
  try {
    const campaign = await campaigns.loadCampaign(req.tenantId, req.params.id);
    const stats = await campaigns.campaignStats(req.tenantId, req.params.id);
    res.json({ campaign, stats });
  } catch (err) { fail(res, err); }
}));

router.patch('/campaigns/:id', requireRole(), asyncHandler(async (req, res) => {
  try {
    res.json({ campaign: await campaigns.updateCampaign(req.tenantId, req.userId, req.params.id, req.body || {}) });
  } catch (err) { fail(res, err); }
}));

router.get('/campaigns/:id/leads', asyncHandler(async (req, res) => {
  try {
    await campaigns.loadCampaign(req.tenantId, req.params.id);
    const leads = await campaigns.listCampaignLeads(req.tenantId, req.params.id, {
      status: req.query.status || null,
      limit: Number(req.query.limit) || 50,
      offset: Number(req.query.offset) || 0,
    });
    res.json({ leads });
  } catch (err) { fail(res, err); }
}));

router.post('/campaigns/:id/launch', requireRole(), asyncHandler(async (req, res) => {
  try {
    res.json(await campaigns.launchCampaign(req.tenantId, req.userId, req.params.id, { schedule: req.body?.schedule === true }));
  } catch (err) { fail(res, err); }
}));

router.post('/campaigns/:id/pause', requireRole(), asyncHandler(async (req, res) => {
  try {
    res.json({ campaign: await campaigns.setStatus(req.tenantId, req.userId, req.params.id, 'paused', { reason: req.body?.reason }) });
  } catch (err) { fail(res, err); }
}));

router.post('/campaigns/:id/resume', requireRole(), asyncHandler(async (req, res) => {
  try {
    res.json({ campaign: await campaigns.setStatus(req.tenantId, req.userId, req.params.id, 'running') });
  } catch (err) { fail(res, err); }
}));

router.post('/campaigns/:id/cancel', requireRole(), asyncHandler(async (req, res) => {
  try {
    res.json({ campaign: await campaigns.setStatus(req.tenantId, req.userId, req.params.id, 'cancelled', { reason: req.body?.reason }) });
  } catch (err) { fail(res, err); }
}));

router.post('/campaigns/:id/refresh-audience', requireRole(), asyncHandler(async (req, res) => {
  try {
    res.json(await campaigns.refreshAudience(req.tenantId, req.userId, req.params.id));
  } catch (err) { fail(res, err); }
}));

router.get('/tasks', asyncHandler(async (req, res) => {
  const r = await db.query(
    `SELECT t.id, t.type, t.title, t.notes, t.due_at, t.status, t.lead_id, t.campaign_id, l.name AS lead_name
     FROM lead_tasks t
     LEFT JOIN leads l ON l.id = t.lead_id
     WHERE t.tenant_id = $1 AND ($2::text IS NULL OR t.status = $2)
     ORDER BY t.due_at NULLS LAST, t.created_at DESC LIMIT 100`,
    [req.tenantId, req.query.status || null]
  );
  res.json({ tasks: r.rows });
}));

router.patch('/tasks/:id', asyncHandler(async (req, res) => {
  const status = req.body?.status;
  if (!['open', 'done', 'cancelled'].includes(status)) return res.status(400).json({ error: 'status must be open, done, or cancelled' });
  const r = await db.query(
    `UPDATE lead_tasks SET status = $3, completed_at = CASE WHEN $3 = 'done' THEN NOW() ELSE completed_at END
     WHERE id = $1 AND tenant_id = $2 RETURNING id, status`,
    [req.params.id, req.tenantId, status]
  );
  if (!r.rows[0]) return res.status(404).json({ error: 'Task not found' });
  res.json({ task: r.rows[0] });
}));

router.post('/platform/campaigns/:id/suspend', requirePlatformAdmin, asyncHandler(async (req, res) => {
  try {
    res.json(await campaigns.suspendCampaign(req.params.id, req.platformActor, req.body?.reason));
  } catch (err) { fail(res, err); }
}));

module.exports = router;
