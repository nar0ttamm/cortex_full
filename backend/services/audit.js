/**
 * Audit trail for sensitive actions, stored in activity_logs.
 * Never put conversation content or credentials in metadata.
 */

const db = require('../db');

async function audit({ tenantId = null, userId = null, projectId = null, action, entityType = null, entityId = null, metadata = {} }) {
  if (!action) return;
  try {
    await db.query(
      `INSERT INTO activity_logs (tenant_id, project_id, user_id, action_type, entity_type, entity_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [tenantId, projectId, userId, action, entityType, entityId ? String(entityId) : null, JSON.stringify(metadata || {})]
    );
  } catch (err) {
    console.warn('[audit] write failed:', err.message);
  }
}

function auditFromReq(req, action, entityType, entityId, metadata = {}) {
  return audit({
    tenantId: req.tenantId || null,
    userId: req.userId || null,
    action,
    entityType,
    entityId,
    metadata: req.platformActor ? { ...metadata, platform_actor: req.platformActor } : metadata,
  });
}

module.exports = { audit, auditFromReq };
