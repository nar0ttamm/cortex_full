const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { buildEmailPayload, interpretEmailResponse } = require('../services/comms/msg91Email');
const {
  verifyMetaSignature,
  msg91WebhookAuthorized,
  mapEmailEvent,
} = require('../services/comms/webhookAuth');

test('email payload uses the documented template contract and CRQID', () => {
  const payload = buildEmailPayload({
    templateId: 'lead_thanks',
    to: 'lead@example.com',
    toName: 'Asha',
    variables: { name: 'Asha' },
    fromEmail: 'hello@example.com',
    fromName: 'CortexFlow',
    domain: 'example.com',
    crqid: 'comm-1',
  });
  assert.equal(payload.template_id, 'lead_thanks');
  assert.equal(payload.recipients[0].to[0].email, 'lead@example.com');
  assert.equal(payload.recipients[0].to[0].CRQID, 'comm-1');
  assert.equal(payload.domain, 'example.com');
  assert.equal(payload.html, undefined);
});

test('a Gmail or Outlook connection sends with integration_id and no from address', () => {
  const payload = buildEmailPayload({
    templateId: 'lead_thanks',
    to: 'lead@example.com',
    variables: { name: 'Asha' },
    integrationId: 'conn_123',
    replyTo: 'hello@cortexflow.in',
  });
  assert.equal(payload.integration_id, 'conn_123');
  assert.equal(payload.domain, undefined);
  assert.equal(payload.from, undefined);
  assert.equal(payload.reply_to[0].email, 'hello@cortexflow.in');
});

test('a queued email response is not treated as delivered', () => {
  const result = interpretEmailResponse(200, {
    status: 'success',
    hasError: false,
    data: { unique_id: 'abc' },
    message: 'Thank you. Your request has been queued.',
  });
  assert.equal(result.accepted, true);
  assert.equal(result.delivered, false);
  assert.equal(result.providerRequestId, 'abc');
});

test('meta signature rejects a missing or mismatched secret', () => {
  const body = Buffer.from('{"object":"page"}');
  const secret = 'app-secret';
  const good = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
  assert.equal(verifyMetaSignature(body, good, secret), true);
  assert.equal(verifyMetaSignature(body, good, 'other'), false);
  assert.equal(verifyMetaSignature(body, '', secret), false);
});

test('msg91 webhook requires the configured header and maps delivery events', () => {
  assert.equal(msg91WebhookAuthorized('secret', 'secret'), true);
  assert.equal(msg91WebhookAuthorized('nope', 'secret'), false);
  assert.equal(msg91WebhookAuthorized('secret', ''), false);
  const email = mapEmailEvent({ requestId: 'r1', eventId: '4', eventName: 'Delivered', crqid: 'c1', recipient: 'a@b.com' });
  assert.equal(email.status, 'delivered');
  assert.equal(email.crqid, 'c1');
});
