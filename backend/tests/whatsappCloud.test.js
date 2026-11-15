const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('crypto');

// Fake database and mocked Meta Graph responses; these prove routing, isolation,
// idempotency, and failure handling, not a live WhatsApp send.
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'b'.repeat(64);
process.env.META_APP_ID = '111';
process.env.META_APP_SECRET = 'app-secret';
process.env.WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID = 'cfg';

const queries = [];
let handler = () => ({ rows: [] });
const fakeDb = { query: async (text, params) => { queries.push({ text, params }); return handler(text, params); } };
require.cache[path.resolve(__dirname, '../db.js')] = { id: 'db', filename: 'db', loaded: true, exports: fakeDb };

const wa = require('../services/comms/metaWhatsapp');
const hook = require('../services/comms/whatsappWebhook');
const { verifyMetaSignature } = require('../services/comms/webhookAuth');
const { encryptCredentials } = require('../encryption');

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

beforeEach(() => { queries.length = 0; handler = () => ({ rows: [] }); });

test('webhook signature uses the app secret over the raw body', () => {
  const raw = Buffer.from('{"object":"whatsapp_business_account"}');
  const sig = `sha256=${crypto.createHmac('sha256', 'app-secret').update(raw).digest('hex')}`;
  assert.equal(verifyMetaSignature(raw, sig, 'app-secret'), true);
  assert.equal(verifyMetaSignature(Buffer.from('{}'), sig, 'app-secret'), false);
});

test('status events route only to the tenant that owns the phone number', async () => {
  handler = (text, params) => {
    if (text.includes('FROM whatsapp_accounts WHERE phone_number_id')) return { rows: params[0] === 'PN_A' ? [{ tenant_id: A }] : [] };
    if (text.startsWith('INSERT INTO whatsapp_webhook_events')) return { rows: [{ event_key: params[0] }] };
    if (text.includes('FROM communications WHERE tenant_id')) return { rows: [{ id: 'c1', status: 'accepted' }] };
    return { rows: [] };
  };
  const body = (pn) => ({ object: 'whatsapp_business_account', entry: [{ id: 'W', changes: [{ field: 'messages', value: { metadata: { phone_number_id: pn }, statuses: [{ id: 'wamid.1', status: 'delivered', timestamp: '1700000000' }] } }] }] });
  assert.deepEqual(await hook.processWebhook(body('PN_A')), ['updated']);
  const lookup = queries.find((q) => q.text.includes('FROM communications WHERE tenant_id'));
  assert.equal(lookup.params[0], A);
  queries.length = 0;
  assert.deepEqual(await hook.processWebhook(body('PN_OTHER')), ['unknown_number']);
  assert.ok(!queries.some((q) => q.text.includes('UPDATE communications')));
});

test('a repeated webhook delivery is applied once', async () => {
  handler = (text) => {
    if (text.startsWith('INSERT INTO whatsapp_webhook_events')) return { rows: [] };
    return { rows: [] };
  };
  assert.equal(await hook.applyStatus(A, { id: 'wamid.1', status: 'read' }), 'duplicate');
});

test('a late delivered event does not overwrite read', async () => {
  handler = (text, params) => {
    if (text.startsWith('INSERT INTO whatsapp_webhook_events')) return { rows: [{ event_key: params[0] }] };
    if (text.includes('FROM communications WHERE tenant_id')) return { rows: [{ id: 'c1', status: 'read' }] };
    return { rows: [] };
  };
  assert.equal(await hook.applyStatus(A, { id: 'wamid.1', status: 'delivered' }), 'stale');
});

test('a number connected to another workspace cannot be claimed', async () => {
  handler = (text) => (text.includes('SELECT tenant_id FROM whatsapp_accounts WHERE phone_number_id') ? { rows: [{ tenant_id: B }] } : { rows: [] });
  await assert.rejects(
    () => wa.completeEmbeddedSignup(A, { code: 'c', wabaId: '123', phoneNumberId: '456' }, { fetchImpl: async () => { throw new Error('must not call Meta'); } }),
    (err) => err.status === 409
  );
});

test('embedded signup exchanges the code, subscribes, registers, and stores the token encrypted', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(`${init.method} ${new URL(url).pathname}`);
    const p = new URL(url).pathname;
    const json = p.endsWith('/oauth/access_token') ? { access_token: 'BIZ_TOKEN' } : p.endsWith('/456') ? { display_phone_number: '+91 90000 11111', verified_name: 'Acme' } : { success: true };
    return { ok: true, status: 200, json: async () => json };
  };
  handler = (text) => (text.includes('FROM whatsapp_accounts WHERE tenant_id') ? { rows: [{ status: 'active', phone_number_id: '456' }] } : { rows: [] });
  await wa.completeEmbeddedSignup(A, { code: 'c', wabaId: '123', phoneNumberId: '456' }, { fetchImpl });
  assert.deepEqual(calls.slice(0, 3).map((c) => c.split(' ').pop().split('/').pop()), ['access_token', 'subscribed_apps', 'register']);
  const insert = queries.find((q) => q.text.startsWith('INSERT INTO whatsapp_accounts'));
  assert.ok(insert);
  assert.ok(!JSON.stringify(insert.params).includes('BIZ_TOKEN'), 'token is not stored in plaintext');
});

test('coexistence numbers skip registration', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(new URL(url).pathname); return { ok: true, status: 200, json: async () => (new URL(url).pathname.endsWith('/oauth/access_token') ? { access_token: 'T' } : {}) }; };
  await wa.completeEmbeddedSignup(A, { code: 'c', wabaId: '123', phoneNumberId: '456', coexistence: true }, { fetchImpl });
  assert.ok(!calls.some((p) => p.endsWith('/register')));
  assert.ok(calls.some((p) => p.endsWith('/smb_app_data')));
});

test('sending is skipped when the template is not mapped, and 4xx is not retried', async () => {
  handler = (text) => (text.includes('FROM whatsapp_accounts WHERE tenant_id') ? { rows: [{ tenant_id: A, phone_number_id: '456', waba_id: '123', template_map: { lead_welcome: { name: 'welcome', language: 'en' } }, encrypted_credentials: encryptCredentials({ business_token: 'T' }), status: 'active' }] } : { rows: [] });
  assert.equal((await wa.sendTemplate(A, { to: '9876543210', templateKey: 'other' })).reason, 'whatsapp_template_not_mapped');
  let attempts = 0;
  const fetchImpl = async () => { attempts += 1; return { ok: false, status: 400, json: async () => ({ error: { message: 'Invalid parameter', code: 100 } }) }; };
  const result = await wa.sendTemplate(A, { to: '9876543210', templateKey: 'lead_welcome', params: ['Asha'], fetchImpl });
  assert.equal(result.accepted, false);
  assert.equal(attempts, 1);
});

test('a successful send is accepted, not delivered', () => {
  const r = wa.interpretSendResponse({ messages: [{ id: 'wamid.X' }] });
  assert.deepEqual(r, { accepted: true, providerRequestId: 'wamid.X', delivered: false });
});
