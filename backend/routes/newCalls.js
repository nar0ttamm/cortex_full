const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { applyVoiceScheduledAppointment } = require('../services/appointmentFromCall');
const {
  sendAppointmentBookedNotifications,
  sendCallbackNotifications,
} = require('../services/notificationService');
const { trackCallOutcome } = require('../services/usageTracker');
const { scheduleRetry, updateQueueStatus, canAttemptLead } = require('../services/callQueueService');
const { startOutboundCall, StartCallError } = require('../services/startOutboundCall');
const { requireVoiceSecret } = require('../middleware/auth');
const { seesAllLeads } = require('../services/leadAccess');
const { ACTIVE_STATUSES, callAggregateSql, normalizeCallMetrics } = require('../services/callMetrics');
const { applyCallOutcome } = require('../services/campaignService');

// Outcomes that should NOT trigger a retry
const NO_RETRY_OUTCOMES = new Set([
  'not_interested', 'wrong_number', 'appointment_booked',
  'interested', 'callback', 'do_not_call',
]);

// Outcomes that ARE eligible for retry
const RETRY_OUTCOMES = new Set([
  'no_answer', 'user_busy', 'voicemail_or_machine', 'failed',
  'dial_failed', 'technical_failure',
]);

const router = Router();

// Matches any RFC-4122 UUID. Used to reject malformed ids before they hit a
// uuid-typed column (which would otherwise throw a Postgres cast error → 500).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /v1/calls/start
router.post('/calls/start', asyncHandler(async (req, res) => {
  const tenant_id = req.tenantId || (typeof req.body.tenant_id === 'string' ? req.body.tenant_id.trim() : req.body.tenant_id);
  const lead_id = typeof req.body.lead_id === 'string' ? req.body.lead_id.trim() : req.body.lead_id;
  try {
    const result = await startOutboundCall({
      tenantId: tenant_id,
      leadId: lead_id,
      confirmOutsideWindow: req.body.confirm_outside_window === true,
      actorEmail: req.userEmail || null,
    });
    return res.json(result);
  } catch (err) {
    if (err instanceof StartCallError) {
      return res.status(err.status).json({ error: err.message, ...err.extra });
    }
    throw err;
  }
}));

// POST /v1/calls/result
// Receives call result from cortex_voice service, updates lead (idempotent per call_id in communications_log)
router.post('/calls/result', requireVoiceSecret, asyncHandler(async (req, res) => {
  const tenant_id =
    typeof req.body.tenant_id === 'string' ? req.body.tenant_id.trim() : req.body.tenant_id;
  const lead_id = typeof req.body.lead_id === 'string' ? req.body.lead_id.trim() : req.body.lead_id;
  const call_id = typeof req.body.call_id === 'string' ? req.body.call_id.trim() : req.body.call_id;
  const {
    transcript,
    summary,
    duration_seconds,
    outcome,
    appointment_requested,
    proposed_appointment_iso,
  } = req.body;
  if (!tenant_id || !lead_id || !call_id) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  // tenant_id and lead_id map to uuid columns — reject non-UUID values with a
  // clean 400 instead of letting Postgres throw a cast error (which becomes 500).
  if (!UUID_RE.test(tenant_id) || !UUID_RE.test(lead_id)) {
    return res.status(400).json({ error: 'Invalid tenant_id or lead_id (must be UUID)' });
  }

  const client = await db.getPool().connect();
  /** @type {{ applied: boolean; reason?: string; appointment_date?: string }} */
  let calendar = { applied: false };

  try {
    await client.query('BEGIN');

    const lockRow = await client.query(
      `SELECT id, metadata FROM leads WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [lead_id, tenant_id]
    );
    if (!lockRow.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Lead not found' });
    }

    const log = lockRow.rows[0].metadata?.communications_log;
    if (Array.isArray(log) && log.some((e) => e && e.call_id === call_id)) {
      await client.query('ROLLBACK');
      return res.json({ status: 'duplicate', lead_id, call_id, message: 'Already processed' });
    }

    const oc = outcome || 'unknown';
    const aiCallStatus = ['dial_failed', 'technical_failure', 'no_answer', 'user_busy', 'voicemail_or_machine'].includes(oc)
      ? 'Failed'
      : 'Completed';

    const metadataUpdate = {
      ai_call_status: aiCallStatus,
      call_result: oc,
      last_call_at: new Date().toISOString(),
      appointment_requested: Boolean(appointment_requested),
      last_summary: summary ? String(summary).slice(0, 500) : undefined,
    };

    let newStatus = null;
    if (outcome === 'interested' || outcome === 'appointment_booked') {
      newStatus = 'interested';
    } else if (outcome === 'not_interested') {
      newStatus = 'not_interested';
    }

    const metaJson = JSON.stringify(metadataUpdate);

    if (newStatus) {
      await client.query(
        `UPDATE leads
         SET metadata = COALESCE(metadata, '{}') || $1::jsonb,
             status = $2,
             updated_at = NOW()
         WHERE id = $3 AND tenant_id = $4`,
        [metaJson, newStatus, lead_id, tenant_id]
      );
    } else {
      await client.query(
        `UPDATE leads
         SET metadata = COALESCE(metadata, '{}') || $1::jsonb,
             updated_at = NOW()
         WHERE id = $2 AND tenant_id = $3`,
        [metaJson, lead_id, tenant_id]
      );
    }

    const commEntry = {
      type: 'call',
      direction: 'outbound',
      message: summary || transcript || '',
      status: outcome || 'completed',
      timestamp: new Date().toISOString(),
      duration_seconds: duration_seconds || 0,
      call_id,
      appointment_requested: Boolean(appointment_requested),
    };

    await client.query(
      `UPDATE leads
       SET metadata = jsonb_set(
         COALESCE(metadata, '{}'),
         '{communications_log}',
         COALESCE(metadata->'communications_log', '[]'::jsonb) || $1::jsonb
       ), updated_at = NOW()
       WHERE id = $2 AND tenant_id = $3`,
      [JSON.stringify([commEntry]), lead_id, tenant_id]
    );

    try {
      calendar = await applyVoiceScheduledAppointment(
        {
          tenant_id,
          lead_id,
          proposed_appointment_iso:
            typeof proposed_appointment_iso === 'string' ? proposed_appointment_iso.trim() : proposed_appointment_iso,
          summary: summary || transcript || '',
        },
        client
      );
      if (calendar.applied) {
        console.log('[calls/result] CRM calendar scheduled from voice', lead_id, calendar.appointment_date);
      }
    } catch (e) {
      console.error('[calls/result] calendar from voice failed', e.message);
      calendar = { applied: false, reason: 'calendar_error' };
    }

    const callStatus = aiCallStatus === 'Failed' ? 'failed' : 'completed';
    await client.query(
      `INSERT INTO calls (id, tenant_id, lead_id, phone, status, outcome, duration_seconds, started_at, ended_at, created_at, updated_at)
       SELECT $1, l.tenant_id, l.id, l.phone, $2, $3, $4, NOW() - ($4::int * interval '1 second'), NOW(), NOW(), NOW()
       FROM leads l WHERE l.id = $5 AND l.tenant_id = $6
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         outcome = EXCLUDED.outcome,
         duration_seconds = EXCLUDED.duration_seconds,
         ended_at = NOW(),
         updated_at = NOW()`,
      [call_id, callStatus, oc, duration_seconds || 0, lead_id, tenant_id]
    );
    await client.query(
      `INSERT INTO call_transcripts (call_id, tenant_id, full_transcript, summary, segments, insights, expires_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, NOW() + INTERVAL '90 days')
       ON CONFLICT (call_id) DO UPDATE SET
         tenant_id = COALESCE(call_transcripts.tenant_id, EXCLUDED.tenant_id),
         full_transcript = EXCLUDED.full_transcript,
         summary = EXCLUDED.summary,
         segments = EXCLUDED.segments,
         insights = EXCLUDED.insights,
         expires_at = COALESCE(call_transcripts.expires_at, EXCLUDED.expires_at)`,
      [
        call_id, tenant_id, transcript || '', summary || '',
        JSON.stringify(Array.isArray(req.body.segments) ? req.body.segments.slice(0, 400) : []),
        JSON.stringify(req.body.insights && typeof req.body.insights === 'object' ? req.body.insights : {}),
      ]
    );

    await client.query('COMMIT');

    // Post-commit: intelligence, callbacks, notifications, usage (best-effort)
    void (async () => {
      try {
        const leadRow = await db.query(
          `SELECT l.id, l.name, l.phone, l.email, l.status, l.project_id, l.metadata,
                  lc.interest_level, lc.budget, lc.preferred_location, lc.property_type,
                  lc.timeline, lc.callback_time, lc.objections, lc.last_summary
             FROM leads l
             LEFT JOIN lead_context lc ON lc.lead_id = l.id
            WHERE l.id = $1 AND l.tenant_id = $2`,
          [lead_id, tenant_id]
        );
        const lead = leadRow.rows[0];
        if (!lead) return;

        const { persistConversion } = require('../services/leadIntentExtractor');
        const { scoreLead } = require('../services/leadScore');
        const { deriveNextAction } = require('../services/nextAction');
        const { parseCallbackWhen } = require('../services/callbackSchedule');
        const { enqueueCall } = require('../services/callQueueService');

        const callbackRaw = req.body.callback_time || req.body.callback_at || lead.callback_time || summary || '';
        const callbackIso = outcome === 'callback' ? parseCallbackWhen(callbackRaw) : parseCallbackWhen(lead.callback_time);
        await applyCallOutcome({
          tenantId: tenant_id,
          callId: call_id,
          leadId: lead_id,
          outcome: oc,
          systemFailure: ['dial_failed', 'technical_failure', 'failed'].includes(oc),
          callbackIso,
        }).catch((err) => console.warn('[calls/result] campaign outcome skipped:', err.message));
        if (outcome === 'callback' && callbackIso) {
          await db.query(
            `UPDATE leads
             SET status = CASE WHEN status IN ('new','contacted') THEN 'callback_scheduled' ELSE status END,
                 metadata = COALESCE(metadata, '{}') || $1::jsonb,
                 updated_at = NOW()
             WHERE id = $2 AND tenant_id = $3`,
            [JSON.stringify({ scheduled_call_at: callbackIso, callback_requested: true }), lead_id, tenant_id]
          );
          await enqueueCall({
            tenantId: tenant_id,
            projectId: lead.project_id,
            leadId: lead_id,
            priority: 3,
            scheduledAt: callbackIso,
          }).catch((err) => console.warn('[calls/result] callback enqueue failed:', err.message));
        } else if (outcome === 'callback' && !callbackIso) {
          await db.query(
            `UPDATE leads
             SET metadata = COALESCE(metadata, '{}') || $1::jsonb, updated_at = NOW()
             WHERE id = $2 AND tenant_id = $3`,
            [JSON.stringify({ callback_requested: true, callback_time_unspecified: true }), lead_id, tenant_id]
          );
        }

        const scored = scoreLead({
          outcome: oc,
          status: outcome === 'callback' && callbackIso ? 'callback_scheduled' : lead.status,
          interest_level: req.body.interest_level || lead.interest_level,
          timeline: req.body.timeline || lead.timeline,
          budget: req.body.budget || lead.budget,
          property_type: req.body.property_type || lead.property_type,
          preferred_location: req.body.preferred_location || lead.preferred_location,
          appointment_status: calendar.applied ? 'Scheduled' : lead.metadata?.appointment_status,
          appointment_requested: Boolean(appointment_requested) || calendar.applied,
          callback_requested: outcome === 'callback',
          callback_time: callbackIso || lead.callback_time,
          last_summary: summary || lead.last_summary,
          objections: lead.objections,
          connected: aiCallStatus === 'Completed',
        });
        const next = deriveNextAction({
          needs_project_assignment: Boolean(lead.metadata?.needs_project_assignment),
          human_handoff: scored.humanHandoff,
          status: outcome === 'appointment_booked' && calendar.applied ? 'appointment_scheduled' : lead.status,
          appointment_status: calendar.applied ? 'Scheduled' : lead.metadata?.appointment_status,
          appointment_date: calendar.appointment_date || lead.metadata?.appointment_date,
          scheduled_call_at: callbackIso || lead.metadata?.scheduled_call_at,
          callback_time: callbackIso,
          callback_requested: outcome === 'callback',
          next_action_at: callbackIso || calendar.appointment_date,
          call_initiated: true,
          ai_call_status: aiCallStatus,
        });
        if (scored.humanHandoff && ['new', 'contacted', 'interested'].includes(String(lead.status))) {
          await db.query(
            `UPDATE leads SET status = 'qualified', updated_at = NOW() WHERE id = $1 AND tenant_id = $2 AND status IN ('new','contacted','interested')`,
            [lead_id, tenant_id]
          ).catch(() => {});
        }
        await persistConversion({
          leadId: lead_id,
          tenantId: tenant_id,
          projectId: lead.project_id,
          last_summary: summary || null,
          last_outcome: oc,
          score: scored.score,
          temperature: scored.temperature,
          next_action: next.key,
          next_action_at: next.at,
          human_handoff: scored.humanHandoff,
          ai_confidence: scored.score == null ? 'unknown' : 'rule',
          score_signals: scored.signals,
          callback_time: callbackIso || lead.callback_time,
          interest_level: req.body.interest_level || lead.interest_level,
        });

        if (outcome === 'appointment_booked' && calendar.applied && calendar.appointment_date) {
          await sendAppointmentBookedNotifications({
            tenantId: tenant_id,
            lead,
            appointmentIso: calendar.appointment_date,
          });
        } else if (outcome === 'callback') {
          await sendCallbackNotifications({ tenantId: tenant_id, lead });
        }
      } catch (notifErr) {
        console.error('[calls/result] post-commit notification failed:', notifErr.message);
      }

      // Track usage outcome (Phase 10) — attempt already counted at call start
      try {
        await trackCallOutcome(tenant_id, {
          outcome: outcome || 'unknown',
          durationSeconds: duration_seconds || 0,
        });
      } catch (usageErr) {
        console.warn('[calls/result] usage tracking failed:', usageErr.message);
      }

      try {
        const { queueOutbound } = require('../services/messageQueue');
        await queueOutbound({
          tenantId: tenant_id,
          leadId: lead_id,
          trigger: outcome || 'unknown',
          callId: call_id,
          dedupeKey: call_id ? `call:${call_id}:${outcome || 'unknown'}` : null,
          note: `Call outcome ${outcome || 'unknown'} needs a WhatsApp message. Connect WhatsApp to send it.`,
        });
      } catch (queueErr) {
        console.warn('[calls/result] message queue failed:', queueErr.message);
      }

      // Phase 2: Retry logic — queue a second attempt for retryable outcomes
      if (RETRY_OUTCOMES.has(outcome)) {
        try {
          // Find the call_queue entry by call_id or lead_id (queue-initiated calls)
          const queueRow = await db.query(
            `SELECT id, attempt_count, tenant_id FROM call_queue
             WHERE (call_id = $1 OR lead_id = $2)
               AND tenant_id = $3
               AND status NOT IN ('cancelled', 'failed', 'max_attempts_reached', 'completed')
             ORDER BY created_at DESC LIMIT 1`,
            [call_id, lead_id, tenant_id]
          );

          if (queueRow.rows.length > 0) {
            const qJob = queueRow.rows[0];
            const canRetry = await canAttemptLead(lead_id);
            if (canRetry) {
              // Retry delay: no_answer → 2h, busy → 1h, voicemail → 3h
              const delayMap = { no_answer: 120, user_busy: 60, voicemail_or_machine: 180 };
              const delay = delayMap[outcome] || 120;
              await scheduleRetry(qJob.id, delay);
              console.log(`[calls/result] Retry scheduled for queue job ${qJob.id} in ${delay}min`);
            } else {
              await updateQueueStatus(qJob.id, 'max_attempts_reached', {
                failureReason: `Max retries reached. Last outcome: ${outcome}`,
              });
            }
          }
        } catch (retryErr) {
          console.warn('[calls/result] retry scheduling failed:', retryErr.message);
        }
      } else if (!NO_RETRY_OUTCOMES.has(outcome)) {
        // Mark queue job as completed for terminal outcomes
        try {
          await db.query(
            `UPDATE call_queue SET status = 'completed', updated_at = NOW()
             WHERE call_id = $1 AND tenant_id = $2
               AND status IN ('calling', 'processing')`,
            [call_id, tenant_id]
          );
        } catch { /* non-critical */ }
      }
    })();

    return res.json({ status: 'updated', lead_id, call_id, calendar });
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      /* ignore */
    }
    throw e;
  } finally {
    client.release();
  }
}));

// GET /v1/calls/:tenantId/summary — active call count from `calls` table (source of truth for live status)
router.get('/calls/:tenantId([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/summary', asyncHandler(async (req, res) => {
  const tenantId = req.tenantId || String(req.params.tenantId || '').trim();
  if (req.tenantId && req.params.tenantId && req.params.tenantId !== req.tenantId) {
    return res.status(403).json({ error: 'Tenant mismatch' });
  }
  const result = await db.query(
    `SELECT
       COUNT(*) FILTER (
         WHERE LOWER(TRIM(status)) = ANY (
           ARRAY['initiating','ringing','answered','active','dialing']::text[]
         )
       )::int AS active_count,
       COUNT(*)::int AS total_calls
     FROM calls WHERE tenant_id = $1`,
    [tenantId]
  );
  const row = result.rows[0] || { active_count: 0, total_calls: 0 };
  return res.json({
    active_count: Number(row.active_count) || 0,
    total_calls: Number(row.total_calls) || 0,
  });
}));

// GET /v1/calls/:tenantId
// List calls for a tenant (reads from calls table)
router.get('/calls/:tenantId([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', asyncHandler(async (req, res) => {
  const tenantId = req.tenantId || String(req.params.tenantId || '').trim();
  if (req.tenantId && req.params.tenantId && req.params.tenantId !== req.tenantId) {
    return res.status(403).json({ error: 'Tenant mismatch' });
  }
  const { status, view = 'all', q } = req.query;
  const leadIdRaw = req.query.lead_id;
  const leadId = typeof leadIdRaw === 'string' ? leadIdRaw.trim() : '';
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

  const params = [tenantId];
  let where = `c.tenant_id = $1`;
  if (!seesAllLeads(req.role) && req.userId) {
    params.push(req.userId);
    where += ` AND (l.assigned_to IS NULL OR l.assigned_to = (SELECT id FROM user_profiles WHERE user_id = $${params.length} AND tenant_id = c.tenant_id LIMIT 1))`;
  }
  if (leadId) {
    params.push(leadId);
    where += ` AND c.lead_id = $${params.length}`;
  }
  if (typeof q === 'string' && q.trim()) {
    params.push(`%${q.trim().slice(0, 80)}%`);
    where += ` AND (l.name ILIKE $${params.length} OR c.phone ILIKE $${params.length})`;
  }
  const scopeWhere = where;
  const scopeParams = [...params];

  if (view === 'calls') where += ` AND LOWER(COALESCE(c.status, '')) <> 'failed'`;
  else if (view === 'failed') where += ` AND LOWER(COALESCE(c.status, '')) = 'failed'`;
  else if (view === 'live') where += ` AND LOWER(COALESCE(c.status, '')) = ANY($${params.push(ACTIVE_STATUSES)}::text[])`;
  if (typeof status === 'string' && status.trim()) {
    params.push(status.trim());
    where += ` AND c.status = $${params.length}`;
  }

  const listParams = [...params, limit + 1, offset];
  const [list, totals] = await Promise.all([
    db.query(
      `SELECT c.id, c.tenant_id, c.lead_id, c.phone, c.status, c.outcome, c.duration_seconds,
              c.error_message, c.started_at, c.ended_at, c.created_at, c.updated_at, c.project_id,
              l.name AS lead_name, l.phone AS lead_phone, ct.summary
       FROM calls c
       LEFT JOIN leads l ON c.lead_id = l.id AND l.tenant_id = c.tenant_id
       LEFT JOIN call_transcripts ct ON c.id = ct.call_id
       WHERE ${where}
       ORDER BY c.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    ),
    db.query(
      `SELECT ${callAggregateSql('c')}
       FROM calls c
       LEFT JOIN leads l ON c.lead_id = l.id AND l.tenant_id = c.tenant_id
       WHERE ${scopeWhere}`,
      scopeParams
    ),
  ]);

  const hasMore = list.rows.length > limit;
  const calls = hasMore ? list.rows.slice(0, limit) : list.rows;
  return res.json({
    calls,
    count: calls.length,
    offset,
    limit,
    has_more: hasMore,
    totals: normalizeCallMetrics(totals.rows[0]),
  });
}));

// GET /v1/calls/:tenantId/:callId — one call with its transcript
router.get('/calls/:tenantId([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/:callId([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', asyncHandler(async (req, res) => {
  const tenantId = req.tenantId || String(req.params.tenantId || '').trim();
  if (req.tenantId && req.params.tenantId !== req.tenantId) {
    return res.status(403).json({ error: 'Tenant mismatch' });
  }
  const result = await db.query(
    `SELECT c.*, l.name AS lead_name, l.phone AS lead_phone, l.assigned_to,
            ct.summary, ct.full_transcript
     FROM calls c
     LEFT JOIN leads l ON c.lead_id = l.id AND l.tenant_id = c.tenant_id
     LEFT JOIN call_transcripts ct ON c.id = ct.call_id
     WHERE c.tenant_id = $1 AND c.id = $2`,
    [tenantId, req.params.callId]
  );
  const call = result.rows[0];
  if (!call) return res.status(404).json({ error: 'Call not found' });
  if (!seesAllLeads(req.role) && call.assigned_to) {
    const me = await db.query('SELECT id FROM user_profiles WHERE user_id = $1 AND tenant_id = $2', [req.userId, tenantId]);
    if (String(me.rows[0]?.id || '') !== String(call.assigned_to)) {
      return res.status(404).json({ error: 'Call not found' });
    }
  }
  delete call.assigned_to;
  return res.json({ call });
}));

router.post('/calls/:callId([0-9a-fA-F-]{36})/legal-hold', asyncHandler(async (req, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Only a workspace admin can place a legal hold' });
  const hold = req.body?.hold !== false;
  const reason = hold ? String(req.body?.reason || '').trim() : null;
  if (hold && reason.length < 3) return res.status(400).json({ error: 'A reason is required for a legal hold' });
  const r = await db.query(
    `UPDATE call_transcripts ct SET legal_hold = $3, legal_hold_reason = $4, legal_hold_by = $5, legal_hold_at = CASE WHEN $3 THEN NOW() ELSE NULL END
     FROM calls c
     WHERE ct.call_id = c.id AND c.id = $1 AND c.tenant_id = $2
     RETURNING ct.call_id, ct.legal_hold`,
    [req.params.callId, req.tenantId, hold, reason, req.userId || null]
  );
  if (!r.rows[0]) return res.status(404).json({ error: 'Transcript not found' });
  const { audit } = require('../services/audit');
  await audit({ tenantId: req.tenantId, userId: req.userId, action: hold ? 'legal_hold_set' : 'legal_hold_cleared', entityType: 'call', entityId: req.params.callId, metadata: { reason } });
  return res.json(r.rows[0]);
}));

module.exports = router;
