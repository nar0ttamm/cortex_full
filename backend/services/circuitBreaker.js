/**
 * Dial circuit breaker. Pure state machine so tests do not need Postgres.
 * Five system failures in 10 minutes open the breaker for 15 minutes, then one probe.
 */

const WINDOW_MS = 10 * 60 * 1000;
const PAUSE_MS = 15 * 60 * 1000;
const TRIP_COUNT = 5;

function emptyState() {
  return { failures: [], pausedUntil: 0, probe: false, open: false };
}

function recordSystemFailure(state, now = Date.now()) {
  const next = { ...state, failures: (state.failures || []).filter((t) => now - t < WINDOW_MS).concat(now) };
  if (next.failures.length >= TRIP_COUNT && !next.probe) {
    next.open = true;
    next.pausedUntil = now + PAUSE_MS;
    next.failures = [];
  }
  return next;
}

function canDial(state, now = Date.now()) {
  if (!state || !state.open) return { ok: true, probe: false };
  if (now < (state.pausedUntil || 0)) {
    return { ok: false, probe: false, reason: 'Calling is paused after repeated system failures. It will try one call when the pause ends.' };
  }
  return { ok: true, probe: true };
}

function recordProbeResult(state, success, now = Date.now()) {
  if (!state?.open) return state || emptyState();
  if (success) return emptyState();
  return { ...state, open: true, probe: false, pausedUntil: now + PAUSE_MS, failures: [] };
}

function resetBreaker() {
  return emptyState();
}

module.exports = {
  WINDOW_MS,
  PAUSE_MS,
  TRIP_COUNT,
  emptyState,
  recordSystemFailure,
  canDial,
  recordProbeResult,
  resetBreaker,
};
