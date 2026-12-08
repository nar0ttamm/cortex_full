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
const { normalizeSiteVisits } = require('../services/siteVisits');
const { isPlatformAdmin } = require('../middleware/access');

const router = Router();

router.get('/workspace/me', asyncHandler(async (req, res) => {
  const [profile, tenant] = await Promise.all([
    db.query(`SELECT id, role, full_name, is_active, must_change_password, quiet_hours FROM user_profiles WHERE user_id = $1`, [req.userId]),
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
    mustChangePassword: Boolean(p?.must_change_password),
    quietHours: p?.quiet_hours || null,
    isPlatformAdmin: isPlatformAdmin(req),
  });
}));

router.get('/workspace/setup', asyncHandler(async (req, res) => {
  const r = await db.query(
    `SELECT
       (SELECT name IS NOT NULL AND (industry IS NOT NULL OR NULLIF(settings->>'business_type', '') IS NOT NULL) FROM tenants WHERE id = $1) AS business,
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
    { id: 'inventory', label: 'Project inventory', description: 'Add units or listings so calls can recommend real options.', href: '/projects', done: c.products > 0, required: true },
    { id: 'team', label: 'Invite your team', description: 'Add sales executives so leads can be assigned and claimed.', href: '/team', done: c.members > 1, required: false },
    { id: 'calendar', label: 'Connect Google Calendar', description: 'Site visits booked by the AI land on your business calendar.', href: '/integrations#calendar', done: c.calendar > 0, required: false },
    { id: 'sources', label: 'A lead source or your first leads', description: 'Connect Meta, Google, a webhook, or add leads yourself.', href: '/data', done: c.sources > 0 || c.leads > 0, required: true },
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

router.get('/workspace/site-visits', asyncHandler(async (req, res) => {
  if (!req.tenantId) return res.status(401).json({ error: 'Authentication required' });
  const r = await db.query(`SELECT settings->'site_visits' AS site_visits FROM tenants WHERE id = $1`, [req.tenantId]);
  return res.json({ site_visits: normalizeSiteVisits(r.rows[0]?.site_visits) });
}));

router.put('/workspace/site-visits', asyncHandler(async (req, res) => {
  if (!req.tenantId) return res.status(401).json({ error: 'Authentication required' });
  if (req.role !== 'admin' && req.role !== 'manager') {
    return res.status(403).json({ error: 'Only an admin or manager can change site-visit hours' });
  }
  const siteVisits = normalizeSiteVisits(req.body?.site_visits || req.body || {});
  await db.query(
    `UPDATE tenants SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{site_visits}', $2::jsonb, true) WHERE id = $1`,
    [req.tenantId, JSON.stringify(siteVisits)]
  );
  return res.json({ site_visits: siteVisits });
}));

router.post('/support/reports', asyncHandler(async (req, res) => {
  if (!req.tenantId) return res.status(401).json({ error: 'Authentication required' });
  const description = String(req.body?.description || '').trim();
  if (description.length < 8) return res.status(400).json({ error: 'Describe the problem in a sentence' });
  const r = await db.query(
    `INSERT INTO support_reports (tenant_id, user_id, category, description, page_url, browser, app_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
    [
      req.tenantId,
      req.userId || null,
      String(req.body?.category || 'other').slice(0, 40),
      description.slice(0, 2000),
      String(req.body?.page_url || '').slice(0, 500),
      String(req.body?.browser || '').slice(0, 300),
      String(req.body?.app_version || '').slice(0, 40),
    ]
  );
  return res.status(201).json({ report: r.rows[0] });
}));

router.put('/workspace/quiet-hours', asyncHandler(async (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  const start = String(req.body?.start || '22:00');
  const end = String(req.body?.end || '08:00');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) {
    return res.status(400).json({ error: 'Use HH:MM for quiet hours' });
  }
  await db.query(
    `UPDATE user_profiles SET quiet_hours = $2::jsonb WHERE user_id = $1`,
    [req.userId, JSON.stringify({ enabled, start, end })]
  );
  res.json({ quiet_hours: { enabled, start, end } });
}));

router.get('/workspace/announcement', asyncHandler(async (_req, res) => {
  const { getPlatformSettings } = require('../services/platformSettings');
  const settings = await getPlatformSettings();
  const banner = settings.announcement || {};
  const expired = banner.expires_at && new Date(banner.expires_at).getTime() < Date.now();
  if (!banner.title || expired) return res.json({ announcement: null });
  res.json({ announcement: { title: banner.title, body: banner.body || '', severity: banner.severity || 'info' } });
}));

router.get('/notifications', asyncHandler(async (req, res) => {
  const r = await db.query(
    `SELECT id, title, body, created_at, read_at
     FROM in_app_notifications
     WHERE tenant_id = $1 AND user_id = $2
     ORDER BY created_at DESC LIMIT 20`,
    [req.tenantId, req.userId]
  ).catch(() => ({ rows: [] }));
  res.json({ notifications: r.rows });
}));

router.post('/notifications/:id/read', asyncHandler(async (req, res) => {
  await db.query(
    `UPDATE in_app_notifications SET read_at = NOW() WHERE id = $1 AND tenant_id = $2 AND user_id = $3`,
    [req.params.id, req.tenantId, req.userId]
  ).catch(() => {});
  res.json({ ok: true });
}));

module.exports = router;
