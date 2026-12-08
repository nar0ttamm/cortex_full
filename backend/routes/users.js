/**
 * User management routes (Phase 5 — Team + Role System)
 *
 * Admin can create manager/executive users with email + password.
 * Uses Supabase Admin API via direct DB or service key.
 *
 * POST /v1/users/create       — Admin creates new user (email + password)
 * GET  /v1/users?tenantId=... — List all users in tenant
 * PATCH /v1/users/:id         — Update role / active status
 * GET  /v1/users/me?tenantId= — Get current user's profile + role
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { getEntitlements, requireActive, requireRoom, EntitlementError, sendEntitlementError } = require('../services/entitlements');

const router = Router();

router.post('/auth/lookup', asyncHandler(async (req, res) => {
  const login = String(req.body?.login || '').trim();
  if (!login || login.length > 80) return res.status(400).json({ error: 'Check the email or username and try again.' });
  if (login.includes('@')) return res.json({ email: login.toLowerCase() });
  const found = await db.query(
    `SELECT au.email
     FROM user_profiles up
     JOIN auth.users au ON au.id = up.user_id
     WHERE lower(up.username) = lower($1)
     LIMIT 1`,
    [login]
  ).catch(() => ({ rows: [] }));
  if (!found.rows[0]?.email) return res.status(404).json({ error: 'Check the email or username and try again.' });
  res.json({ email: found.rows[0].email });
}));

// GET /v1/users?tenantId=...
router.get('/users', asyncHandler(async (req, res) => {
  const { tenantId } = req.query;
  if (!tenantId) return res.status(400).json({ error: 'tenantId required' });

  const result = await db.query(
    `SELECT up.*, au.email,
            COALESCE(
              json_agg(
                json_build_object('id', t.id, 'name', t.name)
                ORDER BY t.name
              ) FILTER (WHERE t.id IS NOT NULL),
              '[]'::json
            ) AS teams
     FROM user_profiles up
     JOIN auth.users au ON au.id = up.user_id
     LEFT JOIN team_members tm ON tm.user_profile_id = up.id
     LEFT JOIN teams t ON t.id = tm.team_id
     WHERE up.tenant_id = $1
     GROUP BY up.id, au.email
     ORDER BY up.created_at ASC`,
    [tenantId]
  );

  const users = result.rows.map((row) => ({
    ...row,
    team_name: row.teams?.[0]?.name || null,
    team_id: row.teams?.[0]?.id || null,
  }));

  return res.json({ users });
}));

// GET /v1/users/me?tenantId=&userId=
router.get('/users/me', asyncHandler(async (req, res) => {
  const { tenantId, userId } = req.query;
  if (!tenantId || !userId) return res.status(400).json({ error: 'tenantId and userId required' });

  const result = await db.query(
    `SELECT up.*, au.email,
            t.name as team_name, tm.team_id, t.id as team_id_val
     FROM user_profiles up
     JOIN auth.users au ON au.id = up.user_id
     LEFT JOIN team_members tm ON tm.user_profile_id = up.id
     LEFT JOIN teams t ON t.id = tm.team_id
     WHERE up.user_id = $1 AND up.tenant_id = $2
     LIMIT 1`,
    [userId, tenantId]
  );

  if (!result.rows.length) {
    return res.json({ profile: null, role: null });
  }

  return res.json({ profile: result.rows[0], role: result.rows[0].role });
}));

// POST /v1/users/create
// Admin creates a new user with email + password
// Uses Supabase Admin REST API
router.post('/users/create', asyncHandler(async (req, res) => {
  const {
    tenantId, adminUserId,
    email, password, fullName, phone, role = 'executive', position,
    teamId,
  } = req.body;

  if (!tenantId || !email || !password || !fullName) {
    return res.status(400).json({ error: 'tenantId, email, password, fullName are required' });
  }

  if (!['manager', 'executive'].includes(role)) {
    return res.status(400).json({ error: 'Role must be manager or executive' });
  }
  if (!req.role || !['admin', 'manager'].includes(req.role)) {
    return res.status(403).json({ error: 'Only admins and managers can add people' });
  }
  try {
    const ent = await getEntitlements(tenantId);
    requireActive(ent);
    requireRoom(ent, 'users', 1, 'team members');
  } catch (err) {
    if (err instanceof EntitlementError) return sendEntitlementError(res, err);
    throw err;
  }

  // Use Supabase Admin API to create the auth user
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    return res.status(503).json({ error: 'Supabase admin credentials not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' });
  }

  // Create Supabase auth user via Admin API
  const createUserRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        tenant_id: tenantId,
        role,
      },
    }),
  });

  if (!createUserRes.ok) {
    const err = await createUserRes.json().catch(() => ({}));
    return res.status(400).json({ error: err.message || 'Failed to create auth user' });
  }

  const { id: newUserId } = await createUserRes.json();

  // Create user_profile
  const profileResult = await db.query(
    `INSERT INTO user_profiles (user_id, tenant_id, full_name, phone, role, position)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET role = $5, full_name = $3
     RETURNING *`,
    [newUserId, tenantId, fullName, phone || null, role, position || null]
  );

  const userProfile = profileResult.rows[0];

  // Assign to team if teamId provided
  if (teamId) {
    await db.query(
      `INSERT INTO team_members (team_id, user_profile_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (team_id, user_profile_id) DO UPDATE SET role = $3`,
      [teamId, userProfile.id, role]
    );
  }

  // Log activity
  await db.query(
    `INSERT INTO activity_logs (tenant_id, user_id, action_type, entity_type, entity_id, metadata)
     VALUES ($1, $2, 'user_created', 'user', $3, $4)`,
    [tenantId, adminUserId || null, newUserId, JSON.stringify({ email, role, full_name: fullName })]
  ).catch(() => {});

  // Invite email with a one-time "set your password" link (never the password itself).
  let invite = { sent: false, reason: 'not_attempted' };
  try {
    const crmUrl = (process.env.CRM_URL || 'https://crm.cortexflow.in').replace(/\/$/, '');
    const linkRes = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      body: JSON.stringify({ type: 'recovery', email, redirect_to: `${crmUrl}/auth/callback?next=${encodeURIComponent('/reset-password/update?invite=1')}` }),
    });
    const link = await linkRes.json().catch(() => ({}));
    const actionLink = link.action_link || link.properties?.action_link;
    if (actionLink) {
      const tenant = await db.query('SELECT name FROM tenants WHERE id = $1', [tenantId]);
      const { sendTransactionalEmail } = require('../services/comms/dispatcher');
      const result = await sendTransactionalEmail({
        tenantId,
        to: email,
        toName: fullName,
        templateKey: 'team_invite',
        variables: { name: fullName, workspace: tenant.rows[0]?.name || 'your workspace', role, set_password_url: actionLink, login_url: `${crmUrl}/login` },
      });
      invite = { sent: Boolean(result.accepted), reason: result.reason || null };
    } else {
      invite = { sent: false, reason: 'link_not_generated' };
    }
  } catch (err) {
    invite = { sent: false, reason: err.message };
  }

  return res.json({ success: true, user: { id: newUserId, email, role, profile: userProfile }, invite });
}));

// PATCH /v1/users/:userId
router.patch('/users/:userId', asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const { tenantId, role, isActive, fullName, phone, position } = req.body;

  if (!tenantId) return res.status(400).json({ error: 'tenantId required' });
  if (!['admin', 'manager'].includes(req.role)) {
    return res.status(403).json({ error: 'Only admins and managers can change people' });
  }
  if (role !== undefined && role !== null && !['admin', 'manager', 'executive'].includes(role)) {
    return res.status(400).json({ error: 'Role must be admin, manager, or executive' });
  }
  if (userId === req.userId && ((role && role !== req.role) || isActive === false)) {
    return res.status(400).json({ error: 'You cannot change your own role or switch yourself off' });
  }
  const target = await db.query('SELECT role FROM user_profiles WHERE user_id = $1 AND tenant_id = $2', [userId, tenantId]);
  if (!target.rows.length) return res.status(404).json({ error: 'User not found' });
  if (req.role !== 'admin' && (role === 'admin' || target.rows[0].role === 'admin')) {
    return res.status(403).json({ error: 'Only an admin can change an admin or make someone admin' });
  }

  const result = await db.query(
    `UPDATE user_profiles
     SET role = COALESCE($1, role),
         is_active = COALESCE($2, is_active),
         full_name = COALESCE($3, full_name),
         phone = COALESCE($4, phone),
         position = COALESCE($5, position),
         updated_at = now()
     WHERE user_id = $6 AND tenant_id = $7
     RETURNING *`,
    [role, isActive, fullName, phone, position, userId, tenantId]
  );

  if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
  return res.json({ user: result.rows[0] });
}));

module.exports = router;
