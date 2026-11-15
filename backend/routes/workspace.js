/**
 * Workspace session, setup checklist, and self-serve provisioning.
 *
 * GET  /v1/workspace/me     — identity, membership, role, workspace name
 * GET  /v1/workspace/setup  — setup checklist derived from real records
 * POST /v1/workspace/onboard — create the owner's workspace (idempotent)
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { parseBusinessDetails, provisionWorkspace } = require('../services/onboarding');

const router = Router();

router.get('/workspace/me', asyncHandler(async (req, res) => {
  const [profile, tenant] = await Promise.all([
    db.query(`SELECT id, role, full_name, is_active FROM user_profiles WHERE user_id = $1`, [req.userId]),
    db.query(`SELECT id, name, plan, trial_ends_at FROM tenants WHERE id = $1`, [req.tenantId]),
  ]);
  const p = profile.rows[0];
  const t = tenant.rows[0];
  const hasWorkspace = Boolean(p || t);
  res.set('Cache-Control', 'private, no-store');
  return res.json({
    user: { id: req.userId, email: req.userEmail },
    tenantId: hasWorkspace ? req.tenantId : null,
    profileId: p?.id || null,
    role: hasWorkspace ? req.role : null,
    fullName: p?.full_name || req.userMetadata?.full_name || null,
    isActive: p ? p.is_active !== false : true,
    tenantName: t?.name || null,
    plan: t?.plan || null,
    trialEndsAt: t?.trial_ends_at || null,
    needsOnboarding: !hasWorkspace,
  });
}));

router.get('/workspace/setup', asyncHandler(async (req, res) => {
  const r = await db.query(
    `SELECT
       (SELECT name IS NOT NULL AND industry IS NOT NULL FROM tenants WHERE id = $1) AS business,
       (SELECT COUNT(*)::int FROM projects WHERE tenant_id = $1) AS projects,
       (SELECT COUNT(*)::int FROM kb_products WHERE tenant_id = $1) AS products,
       (SELECT COUNT(*)::int FROM user_profiles WHERE tenant_id = $1 AND is_active IS NOT FALSE) AS members,
       (SELECT COUNT(*)::int FROM google_calendar_tokens WHERE tenant_id = $1) AS calendar,
       (SELECT COUNT(*)::int FROM integrations WHERE tenant_id = $1 AND status = 'active') AS sources,
       (SELECT COUNT(*)::int FROM leads WHERE tenant_id = $1) AS leads`,
    [req.tenantId]
  );
  const c = r.rows[0] || {};
  const steps = [
    { id: 'business', label: 'Business details', description: 'Company name and industry so the AI introduces your business correctly.', href: '/tenant', done: Boolean(c.business), required: true },
    { id: 'project', label: 'First project', description: 'A project tells the AI what it is selling and which properties to suggest.', href: '/projects', done: c.projects > 0, required: true },
    { id: 'inventory', label: 'Project inventory', description: 'Add units or listings so calls can recommend real options.', href: '/projects', done: c.products > 0, required: false },
    { id: 'team', label: 'Invite your team', description: 'Add sales executives so leads can be assigned and claimed.', href: '/team', done: c.members > 1, required: false },
    { id: 'calendar', label: 'Connect Google Calendar', description: 'Site visits booked by the AI land on your business calendar.', href: '/integrations#calendar', done: c.calendar > 0, required: false },
    { id: 'sources', label: 'Connect a lead source', description: 'Meta Lead Ads, Google Ads, your website, or a webhook.', href: '/integrations#sources', done: c.sources > 0, required: false },
    { id: 'leads', label: 'Add your first leads', description: 'Add one manually or import a CSV.', href: '/data', done: c.leads > 0, required: false },
  ];
  res.set('Cache-Control', 'private, no-store');
  return res.json({ steps, completed: steps.filter((s) => s.done).length, total: steps.length });
}));

router.post('/workspace/onboard', asyncHandler(async (req, res) => {
  if (req.hasProfile) {
    return res.json({ success: true, tenantId: req.tenantId, existing: true });
  }
  const body = req.body && typeof req.body === 'object' && Object.keys(req.body).length ? req.body : req.userMetadata?.onboarding;
  const parsed = parseBusinessDetails(body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  try {
    const result = await provisionWorkspace(req.userId, parsed.value);
    return res.status(result.existing ? 200 : 201).json({ success: true, ...result });
  } catch (err) {
    console.error('[workspace] provisioning failed:', err.message);
    return res.status(500).json({ error: 'We could not create your workspace. Retry in a moment.' });
  }
}));

module.exports = router;
