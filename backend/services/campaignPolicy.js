/**
 * Pure campaign rules. The scheduler, worker, and call-result handler must
 * follow these results so retries, locks, and terminal outcomes stay consistent.
 */

const TERMINAL_LEAD_STATUSES = new Set([
  'completed', 'interested', 'callback_requested', 'not_interested', 'meeting_booked',
  'suppressed', 'invalid_number', 'opted_out', 'cancelled',
]);

const RETRYABLE_OUTCOMES = new Set([
  'no_answer', 'user_busy', 'voicemail_or_machine', 'no_response', 'technical_failure', 'dial_failed', 'failed',
]);

const OUTCOME_STATUS = {
  interested: 'interested',
  not_interested: 'not_interested',
  appointment_booked: 'meeting_booked',
  callback: 'callback_requested',
  do_not_call: 'opted_out',
  wrong_number: 'invalid_number',
  no_answer: 'no_answer',
  user_busy: 'no_answer',
  voicemail_or_machine: 'no_answer',
  no_response: 'no_answer',
  dial_failed: 'technical_failure',
  technical_failure: 'technical_failure',
  failed: 'technical_failure',
};

const OBJECTIVES = ['qualify', 'book_meeting', 'site_visit', 'reactivate', 'follow_up', 'announce_offer', 'custom'];

function clampAttempts(value, platformMax = 3) {
  const n = Number(value);
  const cap = Math.min(3, Math.max(1, Number(platformMax) || 3));
  if (!Number.isInteger(n) || n < 1) return cap;
  return Math.min(n, cap);
}

function clampRetryMinutes(value, limits = {}) {
  const min = Number(limits.min_retry_minutes) || 60;
  const max = Number(limits.max_retry_minutes) || 2880;
  const n = Number(value);
  if (!Number.isFinite(n)) return 240;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** What a finished call does to the campaign lead. */
function classifyCampaignOutcome({
  outcome,
  attemptCount = 0,
  maxAttempts = 3,
  systemFailure = false,
  callbackCount = 0,
  maxCallbacks = 2,
} = {}) {
  const status = OUTCOME_STATUS[outcome] || 'technical_failure';
  if (status === 'opted_out' || status === 'invalid_number' || status === 'interested'
    || status === 'not_interested' || status === 'meeting_booked') {
    return { status, retry: false, consumeAttempt: true };
  }
  if (status === 'callback_requested') {
    const more = callbackCount + 1 <= maxCallbacks;
    return { status: 'callback_requested', retry: false, scheduleCallback: more, consumeAttempt: true };
  }
  if (systemFailure || status === 'technical_failure') {
    return {
      status: 'retry_scheduled',
      retry: true,
      consumeAttempt: false,
      reason: 'technical_failure',
    };
  }
  if (RETRYABLE_OUTCOMES.has(outcome) || status === 'no_answer') {
    if (attemptCount >= maxAttempts) {
      return { status: 'no_answer', retry: false, consumeAttempt: true, reason: 'max_attempts' };
    }
    return { status: 'retry_scheduled', retry: true, consumeAttempt: true };
  }
  return { status: 'completed', retry: false, consumeAttempt: true };
}

function canDialLead({
  campaignStatus,
  leadStatus,
  attemptCount = 0,
  maxAttempts = 3,
  nextAttemptAt = null,
  now = new Date(),
  inWindow = true,
  locked = false,
  consentAllowed = true,
  suppressed = false,
  budgetRemaining = true,
  dailyRemaining = true,
  callbackDue = false,
} = {}) {
  if (campaignStatus !== 'running') return { ok: false, reason: 'campaign_not_running' };
  if (suppressed || leadStatus === 'suppressed' || leadStatus === 'opted_out') return { ok: false, reason: 'suppressed' };
  if (TERMINAL_LEAD_STATUSES.has(leadStatus) && !(leadStatus === 'callback_requested' && callbackDue)) {
    return { ok: false, reason: 'terminal' };
  }
  if (!consentAllowed) return { ok: false, reason: 'no_consent' };
  if (!budgetRemaining) return { ok: false, reason: 'budget' };
  if (!dailyRemaining) return { ok: false, reason: 'daily_limit' };
  if (locked) return { ok: false, reason: 'locked' };
  if (!callbackDue && attemptCount >= maxAttempts) return { ok: false, reason: 'max_attempts' };
  if (nextAttemptAt && new Date(nextAttemptAt).getTime() > now.getTime()) return { ok: false, reason: 'not_due' };
  if (!inWindow) return { ok: false, reason: 'outside_window' };
  return { ok: true, reason: 'eligible' };
}

function campaignIsFinished({ endsAt, now = new Date(), openLeads = 0 }) {
  if (endsAt && new Date(endsAt).getTime() <= now.getTime()) return true;
  return openLeads === 0;
}

module.exports = {
  TERMINAL_LEAD_STATUSES,
  RETRYABLE_OUTCOMES,
  OBJECTIVES,
  clampAttempts,
  clampRetryMinutes,
  classifyCampaignOutcome,
  canDialLead,
  campaignIsFinished,
};
