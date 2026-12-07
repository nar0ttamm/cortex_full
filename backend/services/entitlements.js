/**
 * Plan entitlements, enforced server-side.
 *
 * Status comes from tenants.subscription_status / trial_ends_at / current_period_end
 * (written only by the trial signup and verified Razorpay payments). Limits are
 * plan defaults, overridable per deployment with PLAN_LIMITS_JSON and per tenant
 * with tenants.settings.usage_limits. Platform operators can grant access with
 * tenants.settings.comp_until.
 *
 * `null` limit = unlimited. Nothing here deletes data: an expired or downgraded
 * tenant keeps read access but cannot start new billable work.
 */

const db = require('../db');

const DEFAULT_PLAN_LIMITS = {
  trial: {
    leads: 100, ai_calls: 50, call_minutes: 60, active_campaigns: 1, concurrent_calls: 1, users: 25, kb_documents: 10,
    features: ['campaigns', 'knowledge_base', 'warm_transfer', 'calendar', 'whatsapp'],
  },
  starter: {
    leads: 2000, ai_calls: 1000, call_minutes: 1500, active_campaigns: 3, concurrent_calls: 2, users: 5, kb_documents: 25,
    features: ['campaigns', 'knowledge_base', 'warm_transfer', 'calendar', 'whatsapp'],
  },
  growth: {
    leads: 10000, ai_calls: 5000, call_minutes: 7500, active_campaigns: 10, concurrent_calls: 5, users: 20, kb_documents: 200,
    features: ['campaigns', 'knowledge_base', 'warm_transfer', 'calendar', 'whatsapp'],
  },
  enterprise: {
    leads: null, ai_calls: null, call_minutes: null, active_campaigns: null, concurrent_calls: 10, users: null, kb_documents: null,
    features: ['campaigns', 'knowledge_base', 'warm_transfer', 'calendar', 'whatsapp'],
  },
};

const LIMIT_KEYS = ['leads', 'ai_calls', 'call_minutes', 'active_campaigns', 'concurrent_calls', 'users', 'kb_documents'];

class EntitlementError extends Error {
  constructor(message, code = 'entitlement', status = 402) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function planLimits(env = process.env) {
  if (!env.PLAN_LIMITS_JSON) return DEFAULT_PLAN_LIMITS;
  try {
    const custom = JSON.parse(env.PLAN_LIMITS_JSON);
    const merged = {};
    for (const plan of Object.keys(DEFAULT_PLAN_LIMITS)) merged[plan] = { ...DEFAULT_PLAN_LIMITS[plan], ...(custom[plan] || {}) };
    return merged;
  } catch {
    console.warn('[entitlements] PLAN_LIMITS_JSON is not valid JSON; using defaults');
    return DEFAULT_PLAN_LIMITS;
  }
}

/** Pure: derive subscription state from a tenant row. */
function subscriptionState(tenant, now = Date.now()) {
  if (!tenant) return { status: 'missing', active: false, reason: 'Workspace not found' };
  if (String(tenant.status || 'active') === 'suspended') {
    return { status: 'suspended', active: false, reason: 'This workspace is suspended. Contact CortexFlow support.' };
  }
  const t = (v) => (v ? new Date(v).getTime() : 0);
  const comp = t(tenant.settings?.comp_until);
  if (comp > now) return { status: 'active', active: true, comp: true, ends_at: tenant.settings.comp_until };
  const periodEnd = t(tenant.current_period_end);
  const sub = String(tenant.subscription_status || 'trialing');
  if ((sub === 'active' || sub === 'cancelled') && periodEnd > now) {
    return { status: sub, active: true, ends_at: tenant.current_period_end };
  }
  if (sub === 'trialing') {
    const trialEnd = t(tenant.trial_ends_at);
    if (trialEnd > now) return { status: 'trialing', active: true, ends_at: tenant.trial_ends_at };
    return { status: 'trial_ended', active: false, reason: 'Your free trial has ended. Choose a plan to keep calling.' };
  }
  return { status: 'expired', active: false, reason: 'Your plan has expired. Renew to keep calling.' };
}

/** Pure: limits for a tenant given its state. */
function effectiveLimits(tenant, state, env = process.env) {
  const plans = planLimits(env);
  const planKey = state.status === 'trialing' ? 'trial' : (plans[tenant?.plan] ? tenant.plan : 'starter');
  const base = plans[planKey];
  const override = tenant?.settings?.usage_limits && typeof tenant.settings.usage_limits === 'object' ? tenant.settings.usage_limits : {};
  const limits = {};
  for (const key of LIMIT_KEYS) {
    const value = Object.prototype.hasOwnProperty.call(override, key) ? override[key] : base[key];
    limits[key] = value === null || value === undefined ? null : Number(value);
  }
  const featureOverride = tenant?.settings?.features;
  const features = Array.isArray(featureOverride) ? featureOverride : base.features;
  return { planKey, limits, features };
}

function monthStartIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

async function loadUsage(tenantId) {
  const r = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM leads WHERE tenant_id = $1) AS leads,
       (SELECT COUNT(*)::int FROM calls WHERE tenant_id = $1 AND created_at >= $2 AND LOWER(COALESCE(status,'')) <> 'failed') AS ai_calls,
       (SELECT COALESCE(SUM(CEIL(GREATEST(duration_seconds, 0) / 30.0) * 0.5), 0)::float
          FROM calls WHERE tenant_id = $1 AND created_at >= $2 AND COALESCE(duration_seconds, 0) >= 10) AS call_minutes,
       (SELECT COUNT(*)::int FROM campaigns WHERE tenant_id = $1 AND status IN ('scheduled','running','paused')) AS active_campaigns,
       (SELECT COUNT(*)::int FROM calls WHERE tenant_id = $1
          AND LOWER(COALESCE(status,'')) IN ('initiating','dialing','ringing','answered','active')
          AND created_at > NOW() - INTERVAL '30 minutes') AS concurrent_calls,
       (SELECT COUNT(*)::int FROM user_profiles WHERE tenant_id = $1 AND is_active IS NOT FALSE) AS users,
       (SELECT COUNT(*)::int FROM kb_documents WHERE tenant_id = $1 AND is_current) AS kb_documents`,
    [tenantId, monthStartIso()]
  );
  return r.rows[0] || {};
}

async function getEntitlements(tenantId, { withUsage = true } = {}) {
  const t = await db.query(
    `SELECT id, plan, status, settings, subscription_status, trial_ends_at, current_period_end, created_at FROM tenants WHERE id = $1`,
    [tenantId]
  );
  const tenant = t.rows[0];
  const state = subscriptionState(tenant);
  const { planKey, limits, features } = effectiveLimits(tenant, state);
  const usage = withUsage && tenant ? await loadUsage(tenantId) : {};
  return {
    plan: tenant?.plan || null,
    effective_plan: planKey,
    ...state,
    limits,
    features,
    usage,
    calling_paused: Boolean(tenant?.settings?.calling_paused),
  };
}

function remaining(ent, key, adding = 1) {
  const limit = ent.limits[key];
  if (limit === null || limit === undefined) return { ok: true, limit: null };
  const used = Number(ent.usage?.[key]) || 0;
  return { ok: used + adding <= limit, used, limit };
}

function requireActive(ent) {
  if (!ent.active) throw new EntitlementError(ent.reason || 'Your plan is not active', 'plan_inactive');
}

function requireFeature(ent, feature) {
  if (!ent.features.includes(feature)) throw new EntitlementError(`Your plan does not include ${feature.replace(/_/g, ' ')}`, 'feature');
}

function requireRoom(ent, key, adding = 1, label = key.replace(/_/g, ' ')) {
  const r = remaining(ent, key, adding);
  if (!r.ok) throw new EntitlementError(`Plan limit reached: ${r.used} of ${r.limit} ${label}. Upgrade or contact CortexFlow to raise it.`, `limit_${key}`);
}

/** Every outbound AI dial passes through here. */
async function assertCanCall(tenantId) {
  const ent = await getEntitlements(tenantId);
  requireActive(ent);
  if (ent.calling_paused) throw new EntitlementError('Calling is paused for this workspace (emergency stop).', 'tenant_paused', 423);
  requireRoom(ent, 'ai_calls', 1, 'AI calls this month');
  const minutes = remaining(ent, 'call_minutes', 0);
  if (!minutes.ok || (minutes.limit !== null && minutes.used >= minutes.limit)) {
    throw new EntitlementError(`Plan limit reached: ${minutes.used} of ${minutes.limit} call minutes this month.`, 'limit_call_minutes');
  }
  const conc = remaining(ent, 'concurrent_calls', 1);
  if (!conc.ok) throw new EntitlementError(`Concurrent call limit reached (${conc.limit}). The call will be retried shortly.`, 'limit_concurrent_calls', 429);
  return ent;
}

async function assertCanAddLeads(tenantId, count = 1) {
  const ent = await getEntitlements(tenantId);
  requireActive(ent);
  requireRoom(ent, 'leads', count, 'leads');
  return ent;
}

function sendEntitlementError(res, err) {
  return res.status(err.status || 402).json({ error: err.message, code: err.code });
}

module.exports = {
  DEFAULT_PLAN_LIMITS,
  LIMIT_KEYS,
  EntitlementError,
  planLimits,
  subscriptionState,
  effectiveLimits,
  getEntitlements,
  remaining,
  requireActive,
  requireFeature,
  requireRoom,
  assertCanCall,
  assertCanAddLeads,
  sendEntitlementError,
};
