const db = require('../db');

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Normalise and validate onboarding input from the form or saved account metadata. */
function parseBusinessDetails(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const value = {
    fullName: text(r.fullName, 120),
    companyName: text(r.companyName, 120),
    phone: text(r.phone, 32),
    position: text(r.position, 80),
    industry: text(r.industry, 60),
    address: text(r.address, 300),
    gstin: text(r.gstin, 15).toUpperCase(),
  };
  if (!value.fullName) return { ok: false, error: 'Enter your full name.' };
  if (!value.companyName) return { ok: false, error: 'Enter your company name.' };
  if (!value.industry) return { ok: false, error: 'Select your industry.' };
  if (value.gstin && !/^[0-9A-Z]{15}$/.test(value.gstin)) return { ok: false, error: 'A GSTIN has 15 letters and digits.' };
  const plan = text(r.plan, 20).toLowerCase();
  value.plan = ['starter', 'growth', 'enterprise'].includes(plan) ? plan : 'trial';
  return { ok: true, value };
}

/**
 * Create the owner's workspace in one transaction. Safe to repeat: an existing
 * membership is returned unchanged and the default team is created only once.
 */
async function provisionWorkspace(userId, details) {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT tenant_id FROM user_profiles WHERE user_id = $1 FOR UPDATE', [userId]);
    if (existing.rows[0]?.tenant_id) {
      await client.query('ROLLBACK');
      return { tenantId: existing.rows[0].tenant_id, existing: true };
    }

    const tenantId = userId;
    const slug = `${details.companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)}-${tenantId.slice(0, 8)}`;
    await client.query(
      `INSERT INTO tenants (id, name, slug, status, onboarding_completed, plan, subscription_status, industry, address, gstin, trial_ends_at, settings)
       VALUES ($1, $2, $3, 'active', true, $7, 'trialing', $4, $5, $6, NOW() + INTERVAL '3 days', $8::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [tenantId, details.companyName, slug, details.industry, details.address || null, details.gstin || null,
        details.plan, JSON.stringify(details.plan === 'trial' ? {} : { requested_plan: details.plan })]
    );
    const profile = await client.query(
      `INSERT INTO user_profiles (user_id, tenant_id, full_name, phone, role, position, is_active)
       VALUES ($1, $2, $3, $4, 'admin', $5, true)
       ON CONFLICT (user_id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, full_name = EXCLUDED.full_name, updated_at = NOW()
       RETURNING id`,
      [userId, tenantId, details.fullName, details.phone || null, details.position || null]
    );
    const profileId = profile.rows[0].id;
    const teams = await client.query('SELECT id FROM teams WHERE tenant_id = $1 LIMIT 1', [tenantId]);
    if (!teams.rows[0]) {
      const team = await client.query(
        `INSERT INTO teams (tenant_id, name, manager_id, description) VALUES ($1, $2, $3, 'Default team for this workspace.') RETURNING id`,
        [tenantId, `${details.companyName} team`.slice(0, 80), profileId]
      );
      await client.query(`INSERT INTO team_members (team_id, user_profile_id, role) VALUES ($1, $2, 'manager')`, [team.rows[0].id, profileId]);
    }
    await client.query(
      `INSERT INTO activity_logs (tenant_id, user_id, action_type, entity_type, entity_id, metadata)
       VALUES ($1, $2, 'user_created', 'tenant', $4, $3::jsonb)`,
      [tenantId, userId, JSON.stringify({ company_name: details.companyName, industry: details.industry, source: 'self_serve_onboarding' }), tenantId]
    );
    await client.query('COMMIT');
    return { tenantId, existing: false };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { parseBusinessDetails, provisionWorkspace };
