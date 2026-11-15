const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
process.env.RAZORPAY_KEY_SECRET = 'test_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'hook_secret';
process.env.RAZORPAY_PRICE_STARTER_PAISE = '99900';
delete process.env.RAZORPAY_PRICE_GROWTH_PAISE;

const billing = require('../services/billing');

test('checkout signature is HMAC-SHA256 of order_id|payment_id with the key secret', () => {
  const sig = crypto.createHmac('sha256', 'test_secret').update('order_1|pay_1').digest('hex');
  assert.equal(billing.checkoutSignatureValid('order_1', 'pay_1', sig), true);
  assert.equal(billing.checkoutSignatureValid('order_1', 'pay_2', sig), false);
  assert.equal(billing.checkoutSignatureValid('order_1', 'pay_1', ''), false);
});

test('webhook signature is HMAC-SHA256 of the raw body with the webhook secret', () => {
  const raw = Buffer.from('{"event":"payment.captured"}');
  const sig = crypto.createHmac('sha256', 'hook_secret').update(raw).digest('hex');
  assert.equal(billing.webhookSignatureValid(raw, sig), true);
  assert.equal(billing.webhookSignatureValid(Buffer.from('{"event":"x"}'), sig), false);
});

test('plans are purchasable only with keys and a configured price', () => {
  const plans = Object.fromEntries(billing.listPlans().map((p) => [p.id, p]));
  assert.equal(plans.starter.amount_paise, 99900);
  assert.equal(plans.starter.purchasable, true);
  assert.equal(plans.growth.purchasable, false);
  assert.equal(plans.enterprise.purchasable, false);
});

test('enterprise and unknown plans cannot create orders', async () => {
  await assert.rejects(() => billing.createOrder('11111111-1111-1111-1111-111111111111', 'enterprise'), (e) => e.status === 400);
  await assert.rejects(() => billing.createOrder('11111111-1111-1111-1111-111111111111', 'gold'), (e) => e.status === 400);
  await assert.rejects(() => billing.createOrder('11111111-1111-1111-1111-111111111111', 'growth'), (e) => e.status === 503);
});
