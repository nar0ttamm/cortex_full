/**
 * Platform-wide settings owned by CortexFlow operators (never tenants):
 * calling window, campaign retry limits, and the global emergency stop.
 */

const db = require('../db');

const DEFAULTS = {
  calling_window: { start: '09:00', end: '20:00', days: [1, 2, 3, 4, 5, 6], default_timezone: 'Asia/Kolkata', last_dial_buffer_minutes: 5 },
  campaign_limits: {
    max_attempts: 3,
    min_retry_minutes: 60,
    max_retry_minutes: 2880,
    max_callbacks: 2,
    retry_outcomes: ['no_answer', 'user_busy', 'voicemail_or_machine', 'no_response', 'technical_failure'],
  },
  emergency_stop: { active: false },
  announcement: { title: '', body: '', severity: 'info', expires_at: null },
  usage_rates: { telephony_per_minute: 0, stt_per_minute: 0, tts_per_1k_chars: 0, llm_per_1k_tokens: 0 },
};

const CACHE_MS = 15 * 1000;
let cache = null;

async function getPlatformSettings({ fresh = false } = {}) {
  if (!fresh && cache && cache.until > Date.now()) return cache.value;
  const value = JSON.parse(JSON.stringify(DEFAULTS));
  try {
    const r = await db.query('SELECT key, value FROM platform_settings');
    for (const row of r.rows) {
      if (row.key in value) value[row.key] = { ...value[row.key], ...(row.value || {}) };
    }
  } catch (err) {
    console.warn('[platformSettings] read failed, using defaults:', err.message);
  }
  cache = { value, until: Date.now() + CACHE_MS };
  return value;
}

function validateCallingWindow(w) {
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!w || !hhmm.test(w.start) || !hhmm.test(w.end)) return 'start and end must be HH:MM';
  if (w.start >= w.end) return 'end must be after start';
  if (!Array.isArray(w.days) || !w.days.length || w.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return 'days must be 0-6 (Sunday=0)';
  if (w.default_timezone) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: w.default_timezone }); } catch { return 'default_timezone is not a valid IANA zone'; }
  }
  return null;
}

async function setPlatformSetting(key, value, actor) {
  if (!(key in DEFAULTS)) throw Object.assign(new Error('Unknown setting'), { status: 400 });
  if (key === 'calling_window') {
    const err = validateCallingWindow({ ...DEFAULTS.calling_window, ...value });
    if (err) throw Object.assign(new Error(err), { status: 400 });
  }
  if (key === 'announcement') {
    const severity = value.severity || 'info';
    if (!['info', 'warning'].includes(severity)) throw Object.assign(new Error('severity must be info or warning'), { status: 400 });
  }
  if (key === 'campaign_limits') {
    const max = Number(value.max_attempts ?? 3);
    if (!Number.isInteger(max) || max < 1 || max > 3) throw Object.assign(new Error('max_attempts must be 1-3'), { status: 400 });
  }
  await db.query(
    `INSERT INTO platform_settings (key, value, updated_at, updated_by) VALUES ($1, $2, NOW(), $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
    [key, JSON.stringify(value), actor || null]
  );
  cache = null;
  return getPlatformSettings({ fresh: true });
}

module.exports = { DEFAULTS, getPlatformSettings, setPlatformSetting, validateCallingWindow };
