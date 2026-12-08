/**
 * GET /v1/communications/threads           — one row per lead with its latest message
 * GET /v1/communications/threads/:leadId   — the lead's messages and AI calls, oldest first
 * Both honour lead visibility (executives see unassigned leads and their own).
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { seesAllLeads } = require('../services/leadAccess');

const router = Router();
const UUID = '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})';
const CHANNELS = new Set(['whatsapp', 'email', 'call']);

function visibility(req, params, alias = 'l') {
  if (seesAllLeads(req.role)) return '';
  params.push(req.userId);
  return ` AND (${alias}.assigned_to IS NULL OR ${alias}.assigned_to = (SELECT id FROM user_profiles WHERE user_id = $${params.length} AND tenant_id = ${alias}.tenant_id LIMIT 1))`;
}

router.get('/communications/threads', asyncHandler(async (req, res) => {
  const params = [req.tenantId];
  const vis = visibility(req, params);
  const channel = CHANNELS.has(String(req.query.channel)) ? String(req.query.channel) : null;
  const includeAdmin = req.query.include_admin === 'true';
  let filter = includeAdmin ? '' : ` AND COALESCE(m.direction, '') <> 'to_admin'`;
  if (channel) { params.push(channel); filter += ` AND m.channel = $${params.length}`; }
  let search = '';
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    params.push(`%${req.query.q.trim().slice(0, 80)}%`);
    search = ` AND (l.name ILIKE $${params.length} OR l.phone ILIKE $${params.length} OR l.email ILIKE $${params.length})`;
  }

  const result = await db.query(
    `WITH msgs AS (
       SELECT c.lead_id, c.channel, c.direction, COALESCE(c.subject, c.message) AS preview, c.status, c.created_at
       FROM communications c WHERE c.tenant_id = $1 AND c.channel <> 'call'
       UNION ALL
       SELECT k.lead_id, 'call', 'outbound', COALESCE(ct.summary, INITCAP(REPLACE(COALESCE(k.outcome, k.status, 'call'), '_', ' '))), k.status, k.created_at
       FROM calls k LEFT JOIN call_transcripts ct ON ct.call_id = k.id
       WHERE k.tenant_id = $1 AND LOWER(COALESCE(k.status, '')) <> 'failed'
     )
     SELECT l.id AS lead_id, l.name, l.phone, l.email,
            COUNT(*)::int AS total,
            ARRAY_AGG(DISTINCT m.channel) AS channels,
            MAX(m.created_at) AS last_at,
            (ARRAY_AGG(m.preview ORDER BY m.created_at DESC))[1] AS last_preview,
            (ARRAY_AGG(m.channel ORDER BY m.created_at DESC))[1] AS last_channel,
            (ARRAY_AGG(m.direction ORDER BY m.created_at DESC))[1] AS last_direction
     FROM msgs m
     JOIN leads l ON l.id = m.lead_id AND l.tenant_id = $1
     WHERE true${filter}${vis}${search}
     GROUP BY l.id
     ORDER BY last_at DESC
     LIMIT 200`,
    params
  );
  res.json({ threads: result.rows });
}));

router.get(`/communications/threads/:leadId${UUID}`, asyncHandler(async (req, res) => {
  const params = [req.tenantId, req.params.leadId];
  const vis = visibility(req, params);
  const lead = await db.query(
    `SELECT l.id, l.name, l.phone, l.email, l.status FROM leads l WHERE l.tenant_id = $1 AND l.id = $2${vis}`,
    params
  );
  if (!lead.rows[0]) return res.status(404).json({ error: 'Lead not found' });

  const [messages, calls] = await Promise.all([
    db.query(
      `SELECT id, channel, direction, subject, message, status, provider, created_at,
              metadata->>'last_provider_reason' AS failure_reason
       FROM communications WHERE tenant_id = $1 AND lead_id = $2 AND channel <> 'call'
       ORDER BY created_at ASC LIMIT 500`,
      [req.tenantId, req.params.leadId]
    ),
    db.query(
      `SELECT k.id, k.status, k.outcome, k.duration_seconds, k.created_at, ct.summary
       FROM calls k LEFT JOIN call_transcripts ct ON ct.call_id = k.id
       WHERE k.tenant_id = $1 AND k.lead_id = $2 AND LOWER(COALESCE(k.status, '')) <> 'failed'
       ORDER BY k.created_at ASC LIMIT 100`,
      [req.tenantId, req.params.leadId]
    ),
  ]);

  const items = [
    ...messages.rows.map((m) => ({ kind: 'message', ...m })),
    ...calls.rows.map((c) => ({ kind: 'call', channel: 'call', direction: 'outbound', ...c })),
  ].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  res.json({ lead: lead.rows[0], items });
}));

module.exports = router;
