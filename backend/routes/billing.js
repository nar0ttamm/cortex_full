/**
 * GET  /v1/billing/plans              — catalog with prices from env
 * GET  /v1/billing/status             — the session tenant's plan and trial/period state
 * POST /v1/billing/checkout {plan}    — create a Razorpay order (admins only)
 * POST /v1/billing/verify             — verify Checkout's signature and activate the plan
 * POST /v1/billing/razorpay/webhook   — public; X-Razorpay-Signature over the raw body
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const billing = require('../services/billing');
const { getEntitlements } = require('../services/entitlements');
const { auditFromReq } = require('../services/audit');

const router = Router();

router.get('/billing/plans', (_req, res) => {
  res.json({ plans: billing.listPlans(), trial_days: billing.TRIAL_DAYS, billing_configured: billing.billingConfigured() });
});

router.get('/billing/status', asyncHandler(async (req, res) => {
  res.json(await billing.billingStatus(req.tenantId));
}));

router.get('/entitlements', asyncHandler(async (req, res) => {
  res.json(await getEntitlements(req.tenantId));
}));

router.post('/billing/cancel', asyncHandler(async (req, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Only the workspace admin can cancel the plan' });
  try {
    const result = await billing.cancelSubscription(req.tenantId);
    void auditFromReq(req, 'subscription_cancelled', 'tenant', req.tenantId, { access_until: result.access_until });
    return res.json(result);
  } catch (err) {
    if (err instanceof billing.BillingError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}));

router.post('/billing/checkout', asyncHandler(async (req, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Only the workspace admin can change the plan' });
  try {
    return res.json(await billing.createOrder(req.tenantId, String(req.body?.plan || '')));
  } catch (err) {
    if (err instanceof billing.BillingError) {
      return res.status(err.status).json({ error: err.message, billing_configured: billing.billingConfigured() });
    }
    throw err;
  }
}));

router.post('/billing/verify', asyncHandler(async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
  if (!billing.checkoutSignatureValid(orderId, paymentId, signature)) {
    return res.status(400).json({ error: 'Payment could not be verified' });
  }
  const owner = await db.query('SELECT tenant_id FROM billing_payments WHERE order_id = $1', [orderId]);
  if (owner.rows[0]?.tenant_id !== req.tenantId) return res.status(404).json({ error: 'Order not found' });
  const result = await billing.markPaid(orderId, paymentId, { source: 'checkout' });
  return res.json({ ...result, status: await billing.billingStatus(req.tenantId) });
}));

router.post('/billing/razorpay/webhook', asyncHandler(async (req, res) => {
  if (!billing.webhookSignatureValid(req.rawBody, req.headers['x-razorpay-signature'])) {
    return res.status(401).json({ error: 'Invalid signature' });
  }
  const eventId = String(req.headers['x-razorpay-event-id'] || '');
  const event = String(req.body?.event || '');
  if (eventId) {
    const seen = await db.query(
      `INSERT INTO billing_webhook_events (event_id, event) VALUES ($1, $2) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
      [eventId, event]
    );
    if (!seen.rows[0]) return res.json({ status: 'duplicate' });
  }
  const payment = req.body?.payload?.payment?.entity || {};
  if ((event === 'payment.captured' || event === 'order.paid') && payment.order_id) {
    await billing.markPaid(
      payment.order_id,
      payment.id,
      { source: 'webhook', event, status: payment.status },
      { amountPaise: payment.amount ?? null, currency: payment.currency || null }
    );
  } else if (event === 'payment.failed' && payment.order_id) {
    await billing.markFailed(payment.order_id, { event, error: payment.error_description || null });
  }
  return res.json({ status: 'ok' });
}));

module.exports = router;
