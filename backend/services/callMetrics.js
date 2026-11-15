/**
 * One definition of call metrics for the dashboard, call history, and usage.
 *
 * system_failed  the voice service never accepted the dial (status failed)
 * attempted      the voice service accepted the dial (any other status)
 * in_progress    still initiating, dialing, ringing, or talking
 * connected      the callee picked up and talked (duration > 0, not a no-answer outcome)
 * completed      the call ended normally (completed / ended)
 * queued         call_queue rows waiting to dial (queued / retry_scheduled)
 */

const ACTIVE_STATUSES = ['initiating', 'ringing', 'answered', 'active', 'dialing'];
const NOT_CONNECTED_OUTCOMES = ['no_answer', 'user_busy', 'dial_failed', 'voicemail_or_machine'];

function callAggregateSql(alias = 'c') {
  const status = `LOWER(TRIM(COALESCE(${alias}.status, '')))`;
  const active = ACTIVE_STATUSES.map((s) => `'${s}'`).join(',');
  const notConnected = NOT_CONNECTED_OUTCOMES.map((s) => `'${s}'`).join(',');
  return `
    COUNT(*) FILTER (WHERE ${status} = 'failed')::int AS system_failed,
    COUNT(*) FILTER (WHERE ${status} <> 'failed')::int AS attempted,
    COUNT(*) FILTER (WHERE ${status} IN (${active}))::int AS in_progress,
    COUNT(*) FILTER (WHERE ${status} IN ('completed', 'ended'))::int AS completed,
    COUNT(*) FILTER (
      WHERE ${status} <> 'failed'
        AND COALESCE(${alias}.duration_seconds, 0) > 0
        AND COALESCE(${alias}.outcome, '') NOT IN (${notConnected})
    )::int AS connected,
    COUNT(*) FILTER (WHERE COALESCE(${alias}.outcome, '') IN ('no_answer', 'user_busy'))::int AS no_answer,
    COALESCE(SUM(
      CASE WHEN ${status} <> 'failed' AND COALESCE(${alias}.duration_seconds, 0) >= 10
           THEN CEIL(${alias}.duration_seconds / 30.0) * 0.5 ELSE 0 END
    ), 0)::float AS billable_minutes,
    COALESCE(ROUND(AVG(NULLIF(${alias}.duration_seconds, 0))), 0)::int AS avg_duration_seconds`;
}

function emptyCallMetrics() {
  return {
    system_failed: 0,
    attempted: 0,
    in_progress: 0,
    completed: 0,
    connected: 0,
    no_answer: 0,
    billable_minutes: 0,
    avg_duration_seconds: 0,
  };
}

function normalizeCallMetrics(row) {
  const base = emptyCallMetrics();
  if (!row) return base;
  for (const key of Object.keys(base)) base[key] = Number(row[key]) || 0;
  return base;
}

module.exports = {
  ACTIVE_STATUSES,
  NOT_CONNECTED_OUTCOMES,
  callAggregateSql,
  emptyCallMetrics,
  normalizeCallMetrics,
};
