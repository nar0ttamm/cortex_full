/**
 * Auth helpers for the Express API.
 *
 * CRM callers send the Supabase access token as Authorization: Bearer <jwt>.
 * Voice/cron callers send x-voice-secret or Authorization: Bearer <CRON_SECRET>.
 * Production fails closed when secrets are missing.
 */

const crypto = require('crypto');
const { timingSafeEqualText } = require('../services/comms/webhookAuth');
const config = require('../config');
const db = require('../db');

// Identity only (who owns the token). Tenant and role are read from the DB on
// every request so permission changes apply immediately.
const TOKEN_CACHE_MS = 60 * 1000;
const TOKEN_CACHE_MAX = 500;
const tokenCache = new Map();

function tokenExpiryMs(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function cachedUser(token) {
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const hit = tokenCache.get(key);
  if (hit && hit.until > Date.now()) return { key, user: hit.user };
  if (hit) tokenCache.delete(key);
  return { key, user: null };
}

function rememberUser(key, token, user) {
  const exp = tokenExpiryMs(token);
  const until = Math.min(Date.now() + TOKEN_CACHE_MS, exp || Date.now() + TOKEN_CACHE_MS);
  if (until <= Date.now()) return;
  if (tokenCache.size >= TOKEN_CACHE_MAX) tokenCache.delete(tokenCache.keys().next().value);
  const meta = user.user_metadata || {};
  tokenCache.set(key, {
    user: { id: user.id, email: user.email || null, user_metadata: { full_name: meta.full_name, onboarding: meta.onboarding } },
    until,
  });
}

function isProduction() {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return '';
}

async function resolveTenantForUser(userId) {
  const result = await db.query(
    `SELECT tenant_id, role, is_active FROM user_profiles WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  const row = result.rows[0];
  if (row) {
    return {
      tenantId: row.tenant_id || userId,
      role: row.role || 'executive',
      isActive: row.is_active !== false,
      hasProfile: true,
    };
  }
  // Legacy owner: tenant id was created as the auth user id.
  // Do not read auth.users.raw_user_meta_data.tenant_id here — that value
  // diverged from user_profiles and caused CRM 403 Tenant mismatch.
  return { tenantId: userId, role: 'admin', isActive: true, hasProfile: false };
}

async function lookupAuthUser(supabaseUrl, anonKey, token) {
  const resp = await fetch(`${String(supabaseUrl).replace(/\/$/, '')}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: anonKey },
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) return null;
  const user = await resp.json();
  return user?.id ? user : null;
}

async function operatorUser(token) {
  const url = process.env.ADMIN_SUPABASE_URL;
  const key = process.env.ADMIN_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return lookupAuthUser(url, key, token);
}

function acceptOperator(req, res, next, user) {
  if (!String(req.path || '').startsWith('/v1/platform')) {
    return res.status(403).json({ error: 'Operator session cannot access the CRM API' });
  }
  req.userId = user.id;
  req.userEmail = user.email || null;
  req.userMetadata = user.user_metadata || {};
  req.operatorAuth = true;
  req.tenantId = null;
  req.role = null;
  req.hasProfile = false;
  return next();
}

/**
 * Require a valid Supabase user JWT. Sets req.userId, req.userEmail, req.tenantId, req.role.
 * If the request names a tenant_id (body/params/query), it must match the session tenant.
 * Tokens from ADMIN_SUPABASE_URL are accepted only on /v1/platform.
 */
async function requireUser(req, res, next) {
  const token = bearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const supabaseUrl = config.supabaseUrl;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    config.supabaseServiceKey;
  if (!supabaseUrl || !anonKey) {
    return res.status(503).json({ error: 'Auth is not configured' });
  }

  try {
    const cached = cachedUser(token);
    let user = cached.user;
    if (!user) {
      const resp = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: anonKey,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        const operator = await operatorUser(token);
        if (operator) return acceptOperator(req, res, next, operator);
        return res.status(401).json({ error: 'Invalid or expired session' });
      }
      user = await resp.json();
      if (!user?.id) {
        return res.status(401).json({ error: 'Invalid session' });
      }
      rememberUser(cached.key, token, user);
    }

    const membership = await resolveTenantForUser(user.id);
    if (!membership.isActive) {
      return res.status(403).json({ error: 'Account is disabled' });
    }

    req.userId = user.id;
    req.userEmail = user.email || null;
    req.userMetadata = user.user_metadata || {};
    req.hasProfile = membership.hasProfile;
    req.tenantId = membership.tenantId;
    req.role = membership.role;

    const claimed =
      (typeof req.body?.tenant_id === 'string' && req.body.tenant_id.trim()) ||
      (typeof req.body?.tenantId === 'string' && req.body.tenantId.trim()) ||
      (typeof req.params?.tenantId === 'string' && req.params.tenantId.trim()) ||
      (typeof req.query?.tenantId === 'string' && req.query.tenantId.trim()) ||
      (typeof req.query?.tenant_id === 'string' && req.query.tenant_id.trim()) ||
      null;

    if (claimed && claimed !== req.tenantId) {
      return res.status(403).json({ error: 'Tenant mismatch' });
    }

    // Routes that read tenantId from the request always get the session tenant,
    // so an omitted field can never widen or break a tenant-scoped query.
    if (req.query && !req.query.tenantId && !req.query.tenant_id) req.query.tenantId = req.tenantId;
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body) && !req.body.tenantId && !req.body.tenant_id) {
      req.body.tenantId = req.tenantId;
    }

    return next();
  } catch (err) {
    console.error('[auth] requireUser failed:', err.message);
    return res.status(401).json({ error: 'Authentication failed' });
  }
}

function requireVoiceSecret(req, res, next) {
  if (!config.voiceSecret) {
    if (isProduction()) {
      return res.status(503).json({ error: 'VOICE_SECRET is not configured' });
    }
    console.warn('[auth] VOICE_SECRET unset — voice routes are open in development');
    return next();
  }
  const secret = req.headers['x-voice-secret'] || '';
  if (!timingSafeEqualText(secret, config.voiceSecret)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

function requireCronSecret(req, res, next) {
  const expected = config.cronSecret || config.voiceSecret;
  if (!expected) {
    if (isProduction()) {
      return res.status(503).json({ error: 'CRON_SECRET is not configured' });
    }
    return next();
  }
  const auth = bearerToken(req);
  const voice = req.headers['x-voice-secret'] || '';
  const cronOk = timingSafeEqualText(auth, expected);
  const voiceOk = config.voiceSecret && timingSafeEqualText(voice, config.voiceSecret);
  if (cronOk || voiceOk) {
    return next();
  }
  return res.status(401).json({ error: 'Unauthorized' });
}

function requireAdminToken(req, res, next) {
  if (!config.adminToken) {
    if (isProduction()) {
      return res.status(503).json({ error: 'ADMIN_TOKEN is not configured' });
    }
    return next();
  }
  const token = req.headers['x-admin-token'] || bearerToken(req);
  if (!timingSafeEqualText(token, config.adminToken)) {
    return res.status(401).json({ error: 'Unauthorized: invalid admin token' });
  }
  return next();
}

function isPublicPath(path) {
  const publicPrefixes = [
    '/health',
    '/v1/webhook/',
    '/v1/demo/',
    '/v1/calls/result',
    '/v1/calls/tools',
    '/v1/internal/',
    '/v1/email/inbound',
    '/v1/meta/webhook',
    '/v1/meta/callback',
    '/v1/google-calendar/callback',
    '/v1/email/mailboxes/gmail/callback',
    '/v1/email/mailboxes/outlook/callback',
    '/v1/google-ads/lead/',
    '/v1/msg91/webhook',
    '/v1/billing/plans',
    '/v1/whatsapp/webhook',
    '/v1/google-calendar/webhook',
    '/v1/billing/razorpay/webhook',
    '/v1/auth/lookup',
  ];
  return publicPrefixes.some((p) => path === p || path.startsWith(p));
}

module.exports = {
  isProduction,
  requireUser,
  requireVoiceSecret,
  requireCronSecret,
  requireAdminToken,
  isPublicPath,
};
