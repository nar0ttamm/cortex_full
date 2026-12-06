/**
 * Explicit availability for warm transfer. A last-seen timestamp alone is not enough:
 * the person must mark themselves available and keep a fresh heartbeat, and not be on a call.
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');

const router = Router();
const FRESH_MS = 45 * 1000;

async function profileId(req) {
  const r = await db.query('SELECT id, phone, full_name FROM user_profiles WHERE user_id = $1 AND tenant_id = $2', [req.userId, req.tenantId]);
  return r.rows[0] || null;
}

router.get('/presence', asyncHandler(async (req, res) => {
  const me = await profileId(req);
  const rows = await db.query(
    `SELECT up.id, up.full_name, pr.available, pr.last_heartbeat_at, pr.current_call_id, pr.busy_until
     FROM user_profiles up
     LEFT JOIN user_presence pr ON pr.user_profile_id = up.id
     WHERE up.tenant_id = $1 AND up.is_active IS NOT FALSE
     ORDER BY up.full_name`,
    [req.tenantId]
  );
  const now = Date.now();
  res.json({
    me: me?.id || null,
    people: rows.rows.map((row) => ({
      id: row.id,
      name: row.full_name,
      available: Boolean(row.available) && row.last_heartbeat_at && now - new Date(row.last_heartbeat_at).getTime() < FRESH_MS && !row.current_call_id,
      marked_available: Boolean(row.available),
      on_call: Boolean(row.current_call_id),
    })),
  });
}));

router.post('/presence', asyncHandler(async (req, res) => {
  const me = await profileId(req);
  if (!me) return res.status(404).json({ error: 'Your user profile is not set up' });
  const available = req.body?.available === true;
  await db.query(
    `INSERT INTO user_presence (user_profile_id, tenant_id, available, last_heartbeat_at, updated_at)
     VALUES ($1, $2, $3, NOW(), NOW())
     ON CONFLICT (user_profile_id) DO UPDATE
       SET available = EXCLUDED.available, last_heartbeat_at = NOW(), updated_at = NOW()`,
    [me.id, req.tenantId, available]
  );
  res.json({ available });
}));

router.post('/presence/heartbeat', asyncHandler(async (req, res) => {
  const me = await profileId(req);
  if (!me) return res.status(404).json({ error: 'Profile not found' });
  await db.query(
    `UPDATE user_presence SET last_heartbeat_at = NOW(), updated_at = NOW()
     WHERE user_profile_id = $1 AND tenant_id = $2 AND available = true`,
    [me.id, req.tenantId]
  );
  res.json({ ok: true });
}));

module.exports = router;
module.exports.FRESH_MS = FRESH_MS;
