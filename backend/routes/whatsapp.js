/**
 * WhatsApp Cloud API via Meta Embedded Signup. Each tenant connects its own
 * WhatsApp Business Account and number.
 *
 * GET    /v1/whatsapp/config            — public SDK values (app id, config id) and readiness
 * GET    /v1/whatsapp/status            — the session tenant's connection
 * POST   /v1/whatsapp/embedded-signup   — finish onboarding server-side (admin)
 * GET    /v1/whatsapp/templates         — templates on the tenant's WABA
 * PUT    /v1/whatsapp/template-map      — which template each CortexFlow message uses (admin/manager)
 * DELETE /v1/whatsapp/disconnect        — unsubscribe and forget the token (admin)
 * GET    /v1/whatsapp/webhook           — public; Meta verification handshake
 * POST   /v1/whatsapp/webhook           — public; X-Hub-Signature-256 over the raw body
 */
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config');
const wa = require('../services/comms/metaWhatsapp');
const { processWebhook } = require('../services/comms/whatsappWebhook');
const { verifyMetaSignature, timingSafeEqualText } = require('../services/comms/webhookAuth');
const { seesAllLeads } = require('../services/leadAccess');

const router = Router();

function fail(res, err) {
  if (err instanceof wa.WhatsAppError) return res.status(err.status).json({ error: err.message, ...err.extra });
  throw err;
}

router.get('/whatsapp/config', (_req, res) => {
  res.json({
    configured: wa.whatsappConfigured(),
    app_id: config.metaAppId || null,
    config_id: config.whatsappConfigId || null,
    graph_version: config.metaGraphVersion,
  });
});

router.get('/whatsapp/status', asyncHandler(async (req, res) => {
  res.json(await wa.accountStatus(req.tenantId));
}));

router.post('/whatsapp/embedded-signup', asyncHandler(async (req, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Only the workspace admin can connect WhatsApp' });
  const b = req.body || {};
  try {
    return res.json(await wa.completeEmbeddedSignup(req.tenantId, {
      code: b.code,
      wabaId: b.waba_id,
      phoneNumberId: b.phone_number_id,
      businessId: b.business_id,
      coexistence: b.coexistence === true,
    }));
  } catch (err) {
    console.error('[whatsapp] embedded signup failed:', err.message);
    return fail(res, err);
  }
}));

router.get('/whatsapp/templates', asyncHandler(async (req, res) => {
  try {
    return res.json({ templates: await wa.listTemplates(req.tenantId) });
  } catch (err) {
    return fail(res, err);
  }
}));

router.put('/whatsapp/template-map', asyncHandler(async (req, res) => {
  if (!seesAllLeads(req.role)) return res.status(403).json({ error: 'Only admins and managers can change templates' });
  return res.json({ template_map: await wa.setTemplateMap(req.tenantId, req.body?.template_map) });
}));

router.delete('/whatsapp/disconnect', asyncHandler(async (req, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Only the workspace admin can disconnect WhatsApp' });
  return res.json(await wa.disconnect(req.tenantId));
}));

router.get('/whatsapp/webhook', (req, res) => {
  const ok = req.query['hub.mode'] === 'subscribe'
    && config.whatsappWebhookVerifyToken
    && timingSafeEqualText(String(req.query['hub.verify_token'] || ''), config.whatsappWebhookVerifyToken);
  if (!ok) return res.status(403).send('Forbidden');
  return res.status(200).send(String(req.query['hub.challenge'] || ''));
});

router.post('/whatsapp/webhook', asyncHandler(async (req, res) => {
  if (!verifyMetaSignature(req.rawBody, req.headers['x-hub-signature-256'], config.metaAppSecret)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }
  const results = await processWebhook(req.body);
  return res.status(200).json({ received: true, results: results.length });
}));

module.exports = router;
