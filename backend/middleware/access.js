/**
 * Role and platform-operator guards. Run after requireUser.
 *
 * Tenant roles: admin, manager, executive. Admins and managers manage
 * campaigns, the agent, and the knowledge base; executives can view.
 *
 * Platform operators are identified by PLATFORM_ADMIN_EMAILS (comma list) or
 * the x-admin-token header. They get operational controls only (suspend,
 * emergency stop, calling window, trial extension), never tenant lead data.
 */

const crypto = require('crypto');
const config = require('../config');

const MANAGER_ROLES = ['admin', 'manager'];

function canManage(req) {
  return MANAGER_ROLES.includes(req.role);
}

function requireRole(...roles) {
  const allowed = roles.length ? roles : MANAGER_ROLES;
  return (req, res, next) => {
    if (!req.tenantId) return res.status(401).json({ error: 'Authentication required' });
    if (!allowed.includes(req.role)) {
      return res.status(403).json({ error: 'You do not have permission to do this' });
    }
    return next();
  };
}

function platformAdminEmails(env = process.env) {
  return String(env.PLATFORM_ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function isPlatformAdmin(req, env = process.env) {
  const token = req.headers?.['x-admin-token'];
  if (config.adminToken && token && safeEqual(token, config.adminToken)) return true;
  const email = String(req.userEmail || '').toLowerCase();
  return Boolean(email) && platformAdminEmails(env).includes(email);
}

function requirePlatformAdmin(req, res, next) {
  if (!isPlatformAdmin(req)) return res.status(403).json({ error: 'Platform operator access required' });
  req.platformActor = req.userEmail || 'admin-token';
  return next();
}

module.exports = { MANAGER_ROLES, canManage, requireRole, isPlatformAdmin, requirePlatformAdmin, platformAdminEmails };
