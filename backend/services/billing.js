/**
 * Plans, the 3-day trial, and Razorpay one-time orders (30-day periods).
 * Prices come from env (RAZORPAY_PRICE_<PLAN>_PAISE); nothing is charged
 * unless the key id, key secret, and a price are all set.
 */

const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const { timingSafeEqualText } = require('./comms/webhookAuth');

const TRIAL_DAYS = 3;
const PERIOD_DAYS = 30;

const PLANS = [
  { id: 'starter', name: 'Starter', tagline: 'Small teams starting with AI calling.' },
  { id: 'growth', name: 'Growth', tagline: 'Growing sales teams with integrations and assignment.' },
  { id: 'enterprise', name: 'Enterprise', tagline: 'Custom limits and onboarding with our team.', contactSales: true },
];

function priceFor(planId) {
  const raw = process.env[`RAZORPAY_PRICE_${String(planId).toUpperCase()}_PAISE`];
  const n = parseInt(raw || '', 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function billingConfigured() {
  return Boolean(config.razorpayKeyId && config.razorpayKeySecret);
}

function listPlans() {
  return PLANS.map((p) => {
    const amount = p.contactSales ? null : priceFor(p.id);
    return { ...p, amount_paise: amount, currency: 'INR', period_days: PERIOD_DAYS, purchasable: billingConfigured() && Boolean(amount) };
  });
}

class BillingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function createOrder(tenantId, planId) {
  const plan = PLANS.find((p) => p.id === planId);
  if (!plan) throw new BillingError(400, 'Unknown plan');
  if (plan.contactSales) throw new BillingError(400, 'Enterprise is arranged with our team');
  if (!billingConfigured()) throw new BillingError(503, 'Online payment is not live yet');
  const amount = priceFor(plan.id);
  if (!amount) throw new BillingError(503, `No price is configured for ${plan.name}`);

  const receipt = `cf_${tenantId.slice(0, 8)}_${Date.now()}`;
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount, currency: 'INR', receipt, notes: { tenant_id: tenantId, plan: plan.id } }),
    signal: AbortSignal.timeout(10000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id) throw new BillingError(502, body.error?.description || 'Razorpay did not create the order');

  await db.query(
    `INSERT INTO billing_payments (tenant_id, plan, amount_paise, currency, order_id, status, period_days, raw)
     VALUES ($1, $2, $3, 'INR', $4, 'created', $5, $6)`,
    [tenantId, plan.id, amount, body.id, PERIOD_DAYS, JSON.stringify({ order: body })]
  );
  return { key_id: config.razorpayKeyId, order_id: body.id, amount_paise: amount, currency: 'INR', plan: plan.id, plan_name: plan.name };
}

function checkoutSignatureValid(orderId, paymentId, signature) {
  if (!config.razorpayKeySecret || !orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', config.razorpayKeySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return timingSafeEqualText(String(signature), expected);
}

function webhookSignatureValid(rawBody, signature) {
  if (!config.razorpayWebhookSecret || !rawBody || !signature) return false;
  const expected = crypto.createHmac('sha256', config.razorpayWebhookSecret).update(rawBody).digest('hex');
  return timingSafeEqualText(String(signature), expected);
}

/** Mark an order paid once and extend the tenant's period. Safe to call repeatedly. */
async function markPaid(orderId, paymentId, raw = {}, { amountPaise = null, currency = null } = {}) {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const row = await client.query(`SELECT * FROM billing_payments WHERE order_id = $1 FOR UPDATE`, [orderId]);
    const payment = row.rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      return { applied: false, reason: 'unknown_order' };
    }
    if (payment.status === 'paid') {
      await client.query('ROLLBACK');
      return { applied: false, reason: 'already_paid', tenant_id: payment.tenant_id };
    }
    if ((amountPaise !== null && Number(amountPaise) !== Number(payment.amount_paise))
      || (currency && String(currency).toUpperCase() !== String(payment.currency).toUpperCase())) {
      await client.query('ROLLBACK');
      console.warn(`[billing] amount mismatch for order ${orderId}; plan not applied`);
      return { applied: false, reason: 'amount_mismatch', tenant_id: payment.tenant_id };
    }
    await client.query(
      `UPDATE billing_payments SET status = 'paid', payment_id = $2, raw = raw || $3::jsonb, updated_at = NOW() WHERE order_id = $1`,
      [orderId, paymentId, JSON.stringify({ payment: raw })]
    );
    await client.query(
      `UPDATE tenants SET plan = $2, subscription_status = 'active',
              current_period_end = GREATEST(COALESCE(current_period_end, NOW()), NOW()) + make_interval(days => $3)
       WHERE id = $1`,
      [payment.tenant_id, payment.plan, payment.period_days]
    );
    await client.query('COMMIT');
    return { applied: true, tenant_id: payment.tenant_id, plan: payment.plan };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function markFailed(orderId, raw = {}) {
  await db.query(
    `UPDATE billing_payments SET status = 'failed', raw = raw || $2::jsonb, updated_at = NOW() WHERE order_id = $1 AND status = 'created'`,
    [orderId, JSON.stringify({ failure: raw })]
  );
}

/** Stop renewal. Access continues until current_period_end; nothing is refunded here. */
async function cancelSubscription(tenantId) {
  const r = await db.query(
    `UPDATE tenants SET subscription_status = 'cancelled'
     WHERE id = $1 AND subscription_status = 'active'
     RETURNING current_period_end`,
    [tenantId]
  );
  if (!r.rows[0]) throw new BillingError(409, 'There is no active paid plan to cancel');
  return { cancelled: true, access_until: r.rows[0].current_period_end };
}

async function billingStatus(tenantId) {
  const r = await db.query(
    `SELECT plan, subscription_status, trial_ends_at, current_period_end FROM tenants WHERE id = $1`,
    [tenantId]
  );
  const t = r.rows[0] || {};
  const now = Date.now();
  const trialActive = t.subscription_status === 'trialing' && t.trial_ends_at && new Date(t.trial_ends_at).getTime() > now;
  const paidActive = ['active', 'cancelled'].includes(t.subscription_status) && t.current_period_end && new Date(t.current_period_end).getTime() > now;
  return {
    plan: t.plan || null,
    status: paidActive ? t.subscription_status : trialActive ? 'trialing' : ['active', 'cancelled'].includes(t.subscription_status) ? 'expired' : t.subscription_status === 'trialing' ? 'trial_ended' : t.subscription_status || 'trialing',
    trial_ends_at: t.trial_ends_at || null,
    current_period_end: t.current_period_end || null,
    billing_configured: billingConfigured(),
  };
}

module.exports = {
  TRIAL_DAYS,
  PERIOD_DAYS,
  PLANS,
  BillingError,
  listPlans,
  billingConfigured,
  createOrder,
  checkoutSignatureValid,
  webhookSignatureValid,
  markPaid,
  markFailed,
  cancelSubscription,
  billingStatus,
};
