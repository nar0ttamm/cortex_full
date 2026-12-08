const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { encryptCredentials } = require('../encryption');
const { requireAdminToken } = require('../middleware/auth');
const { boardFromSettings, validateBoard } = require('../services/leadStatuses');

const router = Router();

// GET /v1/tenant/:tenantId — session tenant only (requireUser already ran)
router.get('/tenant/:tenantId', asyncHandler(async (req, res) => {
  if (!sameTenant(req)) return res.status(403).json({ error: 'Tenant mismatch' });
  const { tenantId } = req.params;
  const result = await db.query(
    'SELECT id, name, slug, status, settings, industry, address, gstin, created_at FROM tenants WHERE id = $1',
    [tenantId]
  );
  if (result.rows.length === 0) return res.status(404).json({ error: 'Tenant not found' });
  res.json({ tenant: result.rows[0] });
}));

// PATCH /v1/tenant/:tenantId — update tenant name + settings fields
router.patch('/tenant/:tenantId', asyncHandler(async (req, res) => {
  if (!sameTenant(req)) return res.status(403).json({ error: 'Tenant mismatch' });
  if (req.role !== 'admin' && req.role !== 'manager') {
    return res.status(403).json({ error: 'Only admins and managers can change tenant settings' });
  }
  const { tenantId } = req.params;
  const { name, settings, address, gstin } = req.body;

  const existing = await db.query('SELECT id, name, settings FROM tenants WHERE id = $1', [tenantId]);
  if (existing.rows.length === 0) return res.status(404).json({ error: 'Tenant not found' });

  const cleanGstin = typeof gstin === 'string' ? gstin.trim().toUpperCase() : undefined;
  if (cleanGstin && !/^[0-9A-Z]{15}$/.test(cleanGstin)) {
    return res.status(400).json({ error: 'A GSTIN has 15 letters and digits.' });
  }
  const cleanAddress = typeof address === 'string' ? address.trim().slice(0, 300) : undefined;

  const merged = { ...(existing.rows[0].settings || {}), ...(settings || {}) };
  const newName = name || existing.rows[0].name;

  const industry = typeof merged.business_type === 'string' ? merged.business_type.trim() : '';
  const result = await db.query(
    `UPDATE tenants SET name = $1, settings = $2,
       industry = CASE WHEN $4 <> '' THEN $4 ELSE industry END,
       address = CASE WHEN $5::boolean THEN NULLIF($6, '') ELSE address END,
       gstin = CASE WHEN $7::boolean THEN NULLIF($8, '') ELSE gstin END
     WHERE id = $3
     RETURNING id, name, slug, status, settings, industry, address, gstin`,
    [newName, JSON.stringify(merged), tenantId, industry,
      cleanAddress !== undefined, cleanAddress || '', cleanGstin !== undefined, cleanGstin || '']
  );
  res.json({ tenant: result.rows[0] });
}));

function sameTenant(req) {
  return req.tenantId && req.params.tenantId === req.tenantId;
}

router.get('/tenant/:tenantId/lead-statuses', asyncHandler(async (req, res) => {
  if (!sameTenant(req)) return res.status(403).json({ error: 'Tenant mismatch' });
  const result = await db.query('SELECT settings FROM tenants WHERE id = $1', [req.params.tenantId]);
  if (result.rows.length === 0) return res.status(404).json({ error: 'Tenant not found' });
  return res.json({ statuses: boardFromSettings(result.rows[0].settings) });
}));

router.put('/tenant/:tenantId/lead-statuses', asyncHandler(async (req, res) => {
  if (!sameTenant(req)) return res.status(403).json({ error: 'Tenant mismatch' });
  if (req.role !== 'admin' && req.role !== 'manager') {
    return res.status(403).json({ error: 'Only admins and managers can change lead statuses' });
  }
  const validated = validateBoard(req.body?.statuses);
  if (!validated.ok) return res.status(400).json({ error: validated.error });
  const existing = await db.query('SELECT settings FROM tenants WHERE id = $1', [req.params.tenantId]);
  if (existing.rows.length === 0) return res.status(404).json({ error: 'Tenant not found' });
  const settings = { ...(existing.rows[0].settings || {}), lead_statuses: validated.statuses };
  await db.query('UPDATE tenants SET settings = $1::jsonb WHERE id = $2', [JSON.stringify(settings), req.params.tenantId]);
  const archived = validated.statuses.filter((row) => row.archived).map((row) => row.key);
  let leadsOnArchived = [];
  if (archived.length > 0) {
    const counts = await db.query(
      `SELECT status, COUNT(*)::int AS count
       FROM leads
       WHERE tenant_id = $1 AND status = ANY($2::text[])
       GROUP BY status`,
      [req.params.tenantId, archived]
    );
    leadsOnArchived = counts.rows;
  }
  return res.json({ statuses: validated.statuses, leads_on_archived: leadsOnArchived });
}));

// POST /v1/admin/tenant
router.post('/admin/tenant', requireAdminToken, asyncHandler(async (req, res) => {
  const { name, slug } = req.body;
  if (!name || !slug) return res.status(400).json({ error: 'Missing required fields: name, slug' });

  const existing = await db.query('SELECT id FROM tenants WHERE slug = $1', [slug]);
  if (existing.rows.length > 0) return res.status(409).json({ error: 'Tenant with this slug already exists' });

  const result = await db.query(
    `INSERT INTO tenants (name, slug, status, settings, created_at)
     VALUES ($1, $2, 'active', $3, NOW())
     RETURNING id, name, slug, status, created_at`,
    [name, slug, JSON.stringify({})]
  );

  return res.status(201).json({ status: 'created', tenant: result.rows[0] });
}));

// POST /v1/admin/credentials
router.post('/admin/credentials', requireAdminToken, asyncHandler(async (req, res) => {
  const { tenant_id, service, credentials } = req.body;
  if (!tenant_id || !service || !credentials) {
    return res.status(400).json({ error: 'Missing required fields: tenant_id, service, credentials' });
  }

  const encryptedData = encryptCredentials(credentials);

  const result = await db.query(
    `INSERT INTO credentials (tenant_id, service, encrypted_data, is_active, created_at)
     VALUES ($1, $2, $3, true, NOW())
     ON CONFLICT (tenant_id, service)
     DO UPDATE SET encrypted_data = $3, is_active = true
     RETURNING id, tenant_id, service, created_at`,
    [tenant_id, service, encryptedData]
  );

  return res.status(201).json({ status: 'created', credential: result.rows[0] });
}));

// DELETE /v1/admin/credentials/:tenantId/:service
router.delete('/admin/credentials/:tenantId/:service', requireAdminToken, asyncHandler(async (req, res) => {
  const { tenantId, service } = req.params;
  const result = await db.query(
    'DELETE FROM credentials WHERE tenant_id = $1 AND service = $2 RETURNING id, service',
    [tenantId, service]
  );
  if (result.rows.length === 0) return res.status(404).json({ error: 'Credential not found' });
  return res.json({ status: 'deleted', credential: result.rows[0] });
}));

module.exports = router;
