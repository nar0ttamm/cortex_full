/**
 * Demo request route — POST /v1/demo/request
 *
 * Flow:
 * 1. Validate input (name, whatsapp_number)
 * 2. Store demo_request in Supabase
 * 3. Create temporary lead in default tenant for demo call
 * 4. Trigger AI call (primary action)
 * 5. Send WhatsApp template message (fallback/retry)
 * 6. Track all statuses in demo_requests table
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config');

const router = Router();

const FICTIONAL_KB = {
  project: 'Orchid Heights',
  developer: 'Orchid Realty',
  location: 'Baner, Pune',
  rera: 'P52100012345',
  configs: [
    { type: '2BHK', carpet_sqft: 980, price_lakh: 89 },
    { type: '3BHK', carpet_sqft: 1280, price_lakh: 118 },
  ],
};

function demoFlags() {
  const voiceEnabled = process.env.LANDING_DEMO_ENABLED === 'true';
  const chatEnabled = process.env.LANDING_DEMO_CHAT_ENABLED !== 'false';
  return {
    enabled: voiceEnabled || chatEnabled,
    voice_enabled: voiceEnabled,
    chat_enabled: chatEnabled,
    reason: voiceEnabled ? 'landing demo voice on' : 'voice off by default; text uses fictional KB',
  };
}

function fictionalReply(message, language) {
  const text = String(message || '').toLowerCase();
  const hinglish = language !== 'english';
  if (/price|lakh|budget|kitna|cost|rate/.test(text)) {
    return hinglish
      ? 'Orchid Heights mein 2BHK about 89 lakh se start hota hai, 3BHK about 118 lakh. Yeh fictional demo figures hain — real inventory workspace mein aati hai.'
      : 'On this fictional demo, 2BHK starts around 89 lakh and 3BHK around 118 lakh. Real inventory lives inside a workspace.';
  }
  if (/2bhk|3bhk|bhk|carpet|sqft|size/.test(text)) {
    return hinglish
      ? '2BHK roughly 980 sqft carpet, 3BHK roughly 1280 sqft. Main Aisha hun Orchid Realty se — yeh sample project Orchid Heights, Baner, Pune hai.'
      : '2BHK is about 980 sqft carpet and 3BHK about 1280 sqft on the Orchid Heights sample in Baner, Pune.';
  }
  if (/visit|site|saturday|sunday|book|slot|dekh/.test(text)) {
    return hinglish
      ? 'Site visit ke liye main pehle slot check karti hun, phir ek clear haan ke baad book. Demo mein real calendar write nahi hota — workspace mein hota hai.'
      : 'For a site visit I check the slot first, then book only after a clear yes. This demo does not write a real calendar event.';
  }
  if (/ai|bot|human|robot|machine/.test(text)) {
    return hinglish
      ? 'Haan, main ek AI assistant hun Orchid Realty ke liye. Human callback arrange kar sakti hun.'
      : 'Yes — I am an AI assistant for Orchid Realty. I can arrange a human callback.';
  }
  if (/rera|location|baner|pune|where/.test(text)) {
    return hinglish
      ? `Orchid Heights Baner, Pune mein hai. Demo RERA id ${FICTIONAL_KB.rera} hai.`
      : `Orchid Heights is in Baner, Pune. Demo RERA id ${FICTIONAL_KB.rera}.`;
  }
  return hinglish
    ? 'Main Aisha hun Orchid Realty se. Yeh fictional Orchid Heights demo hai — price, BHK, ya Saturday visit ke baare mein poochhiye.'
    : 'I am Aisha from Orchid Realty. This is the fictional Orchid Heights demo — ask about price, BHK, or a Saturday visit.';
}

// GET /v1/demo/status
router.get('/demo/status', asyncHandler(async (_req, res) => {
  res.json(demoFlags());
}));

// POST /v1/demo/chat — fictional KB only; no LLM spend
router.post('/demo/chat', asyncHandler(async (req, res) => {
  const flags = demoFlags();
  if (!flags.chat_enabled) {
    return res.status(403).json({ error: 'Landing demo chat is switched off.' });
  }
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'message is required' });
  if (message.length > 1000) return res.status(400).json({ error: 'message too long' });
  const language = ['english', 'hindi', 'hinglish'].includes(req.body?.language)
    ? req.body.language
    : 'hinglish';
  res.json({
    reply: fictionalReply(message, language),
    project: FICTIONAL_KB.project,
    voice_enabled: flags.voice_enabled,
  });
}));

// POST /v1/demo/request
router.post('/demo/request', asyncHandler(async (req, res) => {
  const { name, whatsapp_number, request_only: requestOnlyRaw } = req.body;
  const requestOnly = requestOnlyRaw === true || requestOnlyRaw === 'true';

  if (!name || !whatsapp_number) {
    return res.status(400).json({ error: 'name and whatsapp_number are required' });
  }

  const cleanedPhone = whatsapp_number.replace(/\s/g, '');
  if (!/^\+?[0-9]{10,15}$/.test(cleanedPhone)) {
    return res.status(400).json({ error: 'Invalid WhatsApp number format' });
  }

  // Normalise to E.164 — if no leading +, assume Indian number
  const phone = cleanedPhone.startsWith('+') ? cleanedPhone : `+91${cleanedPhone}`;

  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || null;

  try {
    const recent = await db.query(
      `SELECT COUNT(*)::int AS n FROM demo_requests
       WHERE created_at > NOW() - INTERVAL '1 hour'
         AND (ip_address = $1 OR whatsapp_number = $2)`,
      [ip, phone]
    );
    if ((recent.rows[0]?.n || 0) >= 3) {
      return res.status(429).json({ error: 'Too many demo requests. Please retry later.' });
    }
  } catch (err) {
    console.warn('[demo] shared rate limit skipped:', err.message);
  }

  // 1. Create demo request record
  const demoResult = await db.query(
    `INSERT INTO demo_requests (name, whatsapp_number, ip_address, status)
     VALUES ($1, $2, $3, 'pending')
     RETURNING id`,
    [name, phone, ip]
  );
  const demoRequestId = demoResult.rows[0].id;

  if (requestOnly) {
    await db.query(
      `UPDATE demo_requests SET status = 'recorded', call_triggered = false WHERE id = $1`,
      [demoRequestId]
    );
    return res.status(201).json({
      success: true,
      demo_request_id: demoRequestId,
      call_triggered: false,
      message: 'Demo request recorded. Our team will follow up on WhatsApp.',
    });
  }

  const errors = [];
  const callsEnabled = process.env.DEMO_CALLS_ENABLED === 'true' && Boolean(config.defaultTenantId);

  // 2. Create temporary lead in demo tenant. Dial only when an operator has enabled demos.
  let callTriggered = false;
  try {
    const tenantId = config.defaultTenantId;
    if (!tenantId) {
      await db.query(`UPDATE demo_requests SET status = 'recorded', call_triggered = false WHERE id = $1`, [demoRequestId]);
      return res.status(201).json({
        success: true,
        demo_request_id: demoRequestId,
        call_triggered: false,
        message: 'Demo request recorded. Calling is not enabled.',
      });
    }

    // Create (or reuse) the demo lead. A repeat demo request from the same
    // number must not violate the UNIQUE (tenant_id, phone) constraint — reuse
    // the existing lead instead of failing.
    const leadResult = await db.query(
      `INSERT INTO leads (tenant_id, name, phone, source, status, metadata)
       VALUES ($1, $2, $3, 'demo', 'new', $4)
       ON CONFLICT (tenant_id, phone) DO UPDATE
         SET name       = EXCLUDED.name,
             source     = EXCLUDED.source,
             metadata   = COALESCE(leads.metadata, '{}'::jsonb) || EXCLUDED.metadata,
             updated_at = now()
       RETURNING id`,
      [
        tenantId,
        name,
        phone,
        JSON.stringify({
          is_demo: true,
          demo_request_id: demoRequestId,
          inquiry: 'Demo request from CortexFlow landing page',
        }),
      ]
    );
    const leadId = leadResult.rows[0].id;

    // Mark call as triggered
    await db.query(
      `UPDATE demo_requests SET status = 'calling', call_triggered = true WHERE id = $1`,
      [demoRequestId]
    );
    callTriggered = callsEnabled;

    if (callsEnabled) {
      const { startOutboundCall } = require('../services/startOutboundCall');
      startOutboundCall({ tenantId, leadId, isDemo: true })
        .then(async () => {
          await db.query(
            `UPDATE demo_requests SET call_completed = true, call_completed_at = now(), status = 'completed' WHERE id = $1`,
            [demoRequestId]
          );
        })
        .catch(async (err) => {
          await db.query(
            `UPDATE demo_requests SET status = 'failed', error_log = error_log || $1::jsonb WHERE id = $2`,
            [JSON.stringify([{ stage: 'call', error: err.message, ts: new Date().toISOString() }]), demoRequestId]
          );
        });
    } else {
      await db.query(`UPDATE demo_requests SET status = 'recorded', call_triggered = false WHERE id = $1`, [demoRequestId]);
    }
  } catch (err) {
    errors.push({ stage: 'lead_creation', error: err.message });
    await db.query(
      `UPDATE demo_requests SET status = 'failed', error_log = error_log || $1::jsonb WHERE id = $2`,
      [JSON.stringify(errors), demoRequestId]
    );
  }

  // 3. Send WhatsApp template message (fire-and-forget fallback)
  sendDemoWhatsApp(phone, name, demoRequestId).catch(() => {});

  return res.json({
    success: true,
    demo_request_id: demoRequestId,
    call_triggered: callTriggered,
    message: callsEnabled
      ? 'Demo request received. Our AI agent will call you shortly.'
      : 'Demo request recorded. Calling is not enabled.',
  });
}));

// POST /v1/demo/whatsapp-interaction
// Called when user clicks the WhatsApp button (retry demo call)
router.post('/demo/whatsapp-interaction', asyncHandler(async (req, res) => {
  const { demo_request_id } = req.body;

  if (!demo_request_id) {
    return res.status(400).json({ error: 'demo_request_id required' });
  }

  // Mark WhatsApp clicked
  await db.query(
    `UPDATE demo_requests SET whatsapp_clicked = true WHERE id = $1`,
    [demo_request_id]
  );

  const demoResult = await db.query(
    `SELECT * FROM demo_requests WHERE id = $1`,
    [demo_request_id]
  );
  if (!demoResult.rows.length) {
    return res.status(404).json({ error: 'Demo request not found' });
  }

  const demo = demoResult.rows[0];
  if (process.env.DEMO_CALLS_ENABLED !== 'true' || !config.defaultTenantId) {
    return res.status(403).json({ error: 'Demo calling is not enabled' });
  }
  const tenantId = config.defaultTenantId;
  const voiceServiceUrl = config.voiceServiceUrl;

  if (!voiceServiceUrl) {
    return res.status(503).json({ error: 'Voice service not available' });
  }

  // Reuse the existing demo lead (same tenant_id + phone) for the retry call.
  const leadResult = await db.query(
    `INSERT INTO leads (tenant_id, name, phone, source, status, metadata)
     VALUES ($1, $2, $3, 'demo_retry', 'new', $4)
     ON CONFLICT (tenant_id, phone) DO UPDATE
       SET name       = EXCLUDED.name,
           source     = EXCLUDED.source,
           metadata   = COALESCE(leads.metadata, '{}'::jsonb) || EXCLUDED.metadata,
           updated_at = now()
     RETURNING id`,
    [
      tenantId,
      demo.name,
      demo.whatsapp_number,
      JSON.stringify({ is_demo: true, demo_request_id: demo_request_id, is_retry: true }),
    ]
  );
  const leadId = leadResult.rows[0].id;

  await db.query(
    `UPDATE demo_requests SET call_triggered = true, status = 'calling' WHERE id = $1`,
    [demo_request_id]
  );

  const { startOutboundCall } = require('../services/startOutboundCall');
  startOutboundCall({ tenantId, leadId, isDemo: true })
    .then(async () => {
      await db.query(
        `UPDATE demo_requests SET call_completed = true, call_completed_at = now(), status = 'completed' WHERE id = $1`,
        [demo_request_id]
      );
    })
    .catch(() => {});

  return res.json({ success: true, message: 'Demo call retry initiated.' });
}));

async function sendDemoWhatsApp(phone, name, demoRequestId) {
  try {
    const tenantId = config.defaultTenantId;
    const { sendWhatsApp } = require('../services/notificationService');

    // Meta Cloud API. Skipped until the default tenant connects WhatsApp and maps demo_welcome.
    const result = await sendWhatsApp({
      tenantId,
      to: phone,
      campaignKey: 'demo_welcome',
      templateParams: [name],
      enforceConsent: false,
    });

    if (result && !result.skipped) {
      await db.query(
        `UPDATE demo_requests SET whatsapp_sent = true WHERE id = $1`,
        [demoRequestId]
      );
    }
  } catch {
    // Best-effort — do not throw
  }
}

module.exports = router;
