/**
 * Internal routes triggered by Vercel Cron Jobs.
 * These endpoints run background jobs: call scheduling, appointment reminders,
 * and the V3 call queue worker.
 *
 * Vercel Cron uses GET; optional Authorization: Bearer <CRON_SECRET> when CRON_SECRET is set.
 * Set CRON_SECRET in Vercel dashboard. Locally, leave it unset to allow open access.
 */

const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config');
const db = require('../db');
const { runReminderJob } = require('../jobs/reminderJob');
const {
  getQueuedCalls,
  getActiveCalls,
  updateQueueStatus,
  scheduleRetry,
  canAttemptLead,
  MAX_CONCURRENT_CALLS,
  MAX_ATTEMPTS_PER_DAY,
} = require('../services/callQueueService');
const { classifyDialError, nextQueueStatus, retryDelayMinutes } = require('../services/queuePolicy');
const { requireCronSecret } = require('../middleware/auth');
const { startOutboundCall, StartCallError } = require('../services/startOutboundCall');
const { tickCampaigns, releaseLock } = require('../services/campaignService');
const { audit } = require('../services/audit');

const router = Router();

function verifyCronSecret(req, res, next) {
  return requireCronSecret(req, res, next);
}

async function migrateLegacyScheduledLeads() {
  await db.query(
    `INSERT INTO call_queue (tenant_id, project_id, lead_id, priority, scheduled_at, status)
     SELECT l.tenant_id, l.project_id, l.id, 5,
            COALESCE((l.metadata->>'scheduled_call_at')::timestamptz, NOW()),
            'queued'
     FROM leads l
     WHERE COALESCE(l.metadata->>'call_initiated', 'false') NOT IN ('true', 'True')
       AND l.status NOT IN ('not_interested', 'closed')
       AND l.metadata->>'scheduled_call_at' IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM call_queue q
         WHERE q.lead_id = l.id
           AND q.status <> 'cancelled'
       )`
  ).catch((err) => console.warn('[queue-worker] legacy migrate skipped:', err.message));
}

// ─── V3 Queue Worker ──────────────────────────────────────────────────────────
/**
 * Consumes the call_queue table and fires outbound calls via the voice service.
 *
 * Idempotency: a conditional UPDATE claims a row only while it is still
 * queued or retry_scheduled. That is not SELECT FOR UPDATE SKIP LOCKED.
 * Concurrent workers that lose the update skip the row.
 *
 * Retry eligibility: controlled by canAttemptLead (max 2 per day).
 */
async function recoverStaleProcessing() {
  await db.query(
    `UPDATE call_queue
     SET status = CASE WHEN attempt_count >= $1 THEN 'max_attempts_reached' ELSE 'retry_scheduled' END,
         scheduled_at = CASE WHEN attempt_count >= $1 THEN scheduled_at ELSE NOW() + INTERVAL '15 minutes' END,
         failure_reason = 'stale processing lease expired',
         updated_at = NOW()
     WHERE status = 'processing'
       AND lease_expires_at IS NOT NULL
       AND lease_expires_at < NOW()`,
    [MAX_ATTEMPTS_PER_DAY]
  ).catch((err) => console.warn('[queue-worker] stale recovery skipped:', err.message));
}

async function purgeExpiredTranscripts() {
  const removed = await db.query(
    `UPDATE call_transcripts
     SET full_transcript = '', summary = '', segments = '[]'::jsonb, insights = '{}'::jsonb
     WHERE expires_at IS NOT NULL AND expires_at < NOW() AND legal_hold = false AND full_transcript <> ''
     RETURNING call_id, tenant_id`
  );
  for (const row of removed.rows) {
    await audit({ tenantId: row.tenant_id, action: 'transcript_expired', entityType: 'call', entityId: row.call_id, metadata: {} });
  }
  return removed.rowCount;
}

async function runQueueWorker() {
  if (process.env.CALL_QUEUE_ENABLED !== 'true') {
    return { skipped: true, reason: 'CALL_QUEUE_ENABLED is not true. Automatic dialing stays off until an operator enables it.' };
  }
  await tickCampaigns().catch((err) => console.warn('[queue-worker] campaign tick skipped:', err.message));
  if (!config.voiceServiceUrl) {
    return { skipped: true, reason: 'VOICE_SERVICE_URL not configured' };
  }

  await recoverStaleProcessing();
  await migrateLegacyScheduledLeads();

  const active = await getActiveCalls();
  if (active >= MAX_CONCURRENT_CALLS) {
    return { skipped: true, reason: `at capacity (${active}/${MAX_CONCURRENT_CALLS} active)` };
  }

  const slots = MAX_CONCURRENT_CALLS - active;
  const candidates = await getQueuedCalls(slots * 2); // fetch extra to account for skips
  if (candidates.length === 0) {
    return { processed: 0, skipped: 0, reason: 'queue empty' };
  }

  let processed = 0;
  let skipped = 0;
  const errors = [];

  for (const job of candidates) {
    if (processed >= slots) break;

    // Daily attempt gate
    const eligible = job.campaign_id ? true : await canAttemptLead(job.lead_id);
    if (!eligible) {
      await updateQueueStatus(job.id, 'max_attempts_reached', {
        failureReason: 'Max 2 attempts per day reached',
      });
      skipped++;
      continue;
    }

    // Lock the row inside a transaction — prevents double-processing under concurrent crons
    const client = await db.getPool().connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query(
        `UPDATE call_queue
         SET status = 'processing',
             claimed_at = NOW(),
             lease_expires_at = NOW() + INTERVAL '5 minutes',
             attempt_count = attempt_count + 1,
             last_attempt_at = NOW(),
             updated_at = NOW()
         WHERE id = $1 AND status IN ('queued','retry_scheduled')
         RETURNING attempt_count`,
        [job.id]
      );
      if (locked.rows.length === 0) {
        await client.query('ROLLBACK');
        skipped++;
        continue; // Another worker already grabbed this row
      }
      await client.query('COMMIT');
      job.claimed_attempts = locked.rows[0].attempt_count;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      errors.push(`lock failed for ${job.id}: ${err.message}`);
      continue;
    } finally {
      client.release();
    }

    // ── Fire the call ──
    try {
      const tenantId = job.tenant_id;
      const leadId = job.lead_id;

      try {
        const result = await startOutboundCall({
          tenantId, leadId, campaignId: job.campaign_id || null, campaignLeadId: job.campaign_lead_id || null,
        });
        await updateQueueStatus(job.id, 'calling', { callId: result.call_id });
        processed++;
      } catch (err) {
        const message = err instanceof StartCallError ? err.message : err.message;
        if (job.campaign_lead_id && err instanceof StartCallError && [402, 423, 429].includes(err.status)) {
          await db.query(
            `UPDATE call_queue SET attempt_count = GREATEST(attempt_count - 1, 0), status = 'retry_scheduled',
               scheduled_at = NOW() + INTERVAL '30 minutes', failure_reason = $2, updated_at = NOW() WHERE id = $1`,
            [job.id, message.slice(0, 300)]
          );
          if (job.phone) await releaseLock(tenantId, job.phone);
          skipped++;
          continue;
        }
        errors.push(`job ${job.id}: ${message}`);
        const classified = classifyDialError({
          status: err instanceof StartCallError ? err.status : 0,
          message,
        });
        const next = nextQueueStatus({
          attemptCount: job.claimed_attempts || 1,
          maxAttempts: MAX_ATTEMPTS_PER_DAY,
          retriable: classified.retriable,
        });
        if (next === 'retry_scheduled') {
          await scheduleRetry(job.id, retryDelayMinutes(job.claimed_attempts || 1));
        } else {
          await updateQueueStatus(job.id, next, { failureReason: message });
        }
        if (job.campaign_lead_id) {
          if (job.phone) await releaseLock(tenantId, job.phone);
          if (next !== 'retry_scheduled') {
            await db.query(
              `UPDATE campaign_leads SET status = 'technical_failure', last_outcome = 'dial_failed', updated_at = NOW()
               WHERE id = $1 AND status = 'queued'`,
              [job.campaign_lead_id]
            );
          }
        }
        if (err instanceof StartCallError && err.status === 409) skipped++;
      }
    } catch (err) {
      errors.push(`job ${job.id}: ${err.message}`);
    }
  }

  return { processed, skipped, errors: errors.length ? errors : undefined };
}

// ─── Route handlers ───────────────────────────────────────────────────────────

const processPendingCalls = asyncHandler(async (req, res) => {
  const result = await runQueueWorker();
  return res.json({ status: 'ok', ...result });
});

const processReminders = asyncHandler(async (req, res) => {
  const result = await runReminderJob();
  const transcripts_purged = await purgeExpiredTranscripts().catch((err) => {
    console.warn('[reminders] transcript purge skipped:', err.message);
    return 0;
  });
  return res.json({ status: 'ok', ...result, transcripts_purged });
});

const processQueueWorker = asyncHandler(async (req, res) => {
  const result = await runQueueWorker();
  return res.json({ status: 'ok', ...result });
});

// GET/POST /v1/internal/process-pending-calls — Vercel Cron: * * * * *
router.get('/internal/process-pending-calls', verifyCronSecret, processPendingCalls);
router.post('/internal/process-pending-calls', verifyCronSecret, processPendingCalls);

// GET/POST /v1/internal/process-reminders — Vercel Cron: 0 * * * *
router.get('/internal/process-reminders', verifyCronSecret, processReminders);
router.post('/internal/process-reminders', verifyCronSecret, processReminders);

// Google Calendar push channels last up to 7 days; renew those expiring soon.
async function renewCalendarChannels(_req, res) {
  const { renewChannels } = require('../services/googleCalendarSync');
  const results = await renewChannels();
  res.json({ renewed: results.filter((r) => r.watching).length, results });
}
router.get('/internal/calendar-renew', verifyCronSecret, renewCalendarChannels);
router.post('/internal/calendar-renew', verifyCronSecret, renewCalendarChannels);

// GET/POST /v1/internal/queue-worker — production schedule is pg_cron every minute on the Mumbai project.
// The Vercel cron in vercel.json is daily and is not the worker. The worker still no-ops unless CALL_QUEUE_ENABLED is exactly true.
router.get('/internal/queue-worker', verifyCronSecret, processQueueWorker);
router.post('/internal/queue-worker', verifyCronSecret, processQueueWorker);

async function runStuckCallCleanup() {
  const maxCall = parseInt(process.env.MAX_CALL_DURATION_S || '300', 10);
  const initiating = await db.query(
    `UPDATE calls SET status = 'failed', outcome = 'technical_failure', error_message = 'stuck initiating', ended_at = NOW(), updated_at = NOW()
     WHERE status = 'initiating' AND created_at < NOW() - INTERVAL '2 minutes'
     RETURNING id, phone, tenant_id`
  );
  const lost = await db.query(
    `UPDATE calls SET status = 'ended', outcome = 'lost_connection', error_message = 'stuck active call', ended_at = NOW(), updated_at = NOW()
     WHERE status IN ('dialing','ringing','answered','active')
       AND COALESCE(started_at, created_at) < NOW() - ($1 * INTERVAL '1 second')
     RETURNING id, phone, tenant_id`,
    [maxCall + 120]
  );
  const phones = [...initiating.rows, ...lost.rows].map((r) => r.phone).filter(Boolean);
  if (phones.length) {
    await db.query(
      `DELETE FROM contact_locks WHERE phone = ANY($1::text[])`,
      [phones]
    ).catch(() => {});
  }
  return { initiating: initiating.rowCount, lost_connection: lost.rowCount };
}

async function runQueueRetention() {
  const removed = await db.query(
    `DELETE FROM call_queue
     WHERE status IN ('failed', 'cancelled')
       AND updated_at < NOW() - INTERVAL '30 days'`
  );
  return { deleted: removed.rowCount };
}

const processStuck = asyncHandler(async (_req, res) => {
  res.json({ status: 'ok', ...(await runStuckCallCleanup()) });
});
const processRetention = asyncHandler(async (_req, res) => {
  res.json({ status: 'ok', ...(await runQueueRetention()) });
});
router.get('/internal/stuck-calls', verifyCronSecret, processStuck);
router.post('/internal/stuck-calls', verifyCronSecret, processStuck);
router.get('/internal/retention', verifyCronSecret, processRetention);
router.post('/internal/retention', verifyCronSecret, processRetention);

module.exports = router;
module.exports.runQueueWorker = runQueueWorker;
