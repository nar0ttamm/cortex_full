/**
 * Site-visit slots. Pure rules. The database booking path uses these results.
 *
 * Defaults from the locked decision: 60-minute slots, 3 visits per slot, 10:00–18:00.
 * Days default to every day. A workspace can close days in settings.site_visits.
 */

const DEFAULT_SITE_VISITS = {
  days: [0, 1, 2, 3, 4, 5, 6],
  start: '10:00',
  end: '18:00',
  slot_minutes: 60,
  capacity: 3,
  timezone: 'Asia/Kolkata',
};

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return h * 60 + m;
}

function normalizeSiteVisits(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const days = Array.isArray(src.days)
    ? src.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    : DEFAULT_SITE_VISITS.days;
  const slot = Number(src.slot_minutes);
  const capacity = Number(src.capacity);
  return {
    days: days.length ? days : DEFAULT_SITE_VISITS.days.slice(),
    start: /^\d{2}:\d{2}$/.test(src.start || '') ? src.start : DEFAULT_SITE_VISITS.start,
    end: /^\d{2}:\d{2}$/.test(src.end || '') ? src.end : DEFAULT_SITE_VISITS.end,
    slot_minutes: Number.isFinite(slot) && slot >= 15 && slot <= 240 ? slot : DEFAULT_SITE_VISITS.slot_minutes,
    capacity: Number.isFinite(capacity) && capacity >= 1 && capacity <= 50 ? capacity : DEFAULT_SITE_VISITS.capacity,
    timezone: typeof src.timezone === 'string' && src.timezone ? src.timezone : DEFAULT_SITE_VISITS.timezone,
  };
}

function localParts(date, tz) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday];
  return {
    dow,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

function slotDecision({ when, settings, now = new Date(), booked = 0, duplicate = false }) {
  const cfg = normalizeSiteVisits(settings);
  const start = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(start.getTime())) return { ok: false, reason: 'invalid' };
  if (start.getTime() < now.getTime() - 60 * 1000) return { ok: false, reason: 'past', alternatives: [] };
  if (duplicate) return { ok: false, reason: 'duplicate', alternatives: [] };
  const local = localParts(start, cfg.timezone);
  if (!cfg.days.includes(local.dow)) return { ok: false, reason: 'closed', alternatives: [] };
  const open = toMinutes(cfg.start);
  const close = toMinutes(cfg.end);
  if (local.minutes < open || local.minutes + cfg.slot_minutes > close) {
    return { ok: false, reason: 'closed', alternatives: [] };
  }
  if (local.minutes % cfg.slot_minutes !== 0) {
    return { ok: false, reason: 'closed', alternatives: [] };
  }
  if (booked >= cfg.capacity) return { ok: false, reason: 'full', alternatives: [] };
  return { ok: true, reason: 'available', remaining: cfg.capacity - booked };
}

/**
 * Up to `count` later openings, ignoring capacity. The caller checks capacity.
 * Search stays inside seven days of the requested time.
 */
function nextSlotStarts(when, settings, count = 2, now = new Date()) {
  const cfg = normalizeSiteVisits(settings);
  const start = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(start.getTime())) return [];
  const step = cfg.slot_minutes * 60 * 1000;
  const found = [];
  let cursor = new Date(start.getTime() + step);
  const limit = start.getTime() + 7 * 24 * 60 * 60 * 1000;
  let guard = 0;
  while (found.length < count && cursor.getTime() < limit && guard < 400) {
    guard += 1;
    const decision = slotDecision({ when: cursor, settings: cfg, now, booked: 0 });
    if (decision.ok) found.push(cursor.toISOString());
    cursor = new Date(cursor.getTime() + step);
  }
  return found;
}

/**
 * A bare "haan" is consent only when the agent has just asked one exact
 * confirmation question that names the day and time.
 */
function isDirectVisitYes(leadText, agentAskedExact) {
  const text = String(leadText || '').trim().toLowerCase();
  const yes = /^(haan|ha+|ok|okay|yes|theek hai|theek|sahi|confirm)[.!]?$/.test(text);
  return Boolean(agentAskedExact) && yes;
}

module.exports = {
  DEFAULT_SITE_VISITS,
  normalizeSiteVisits,
  slotDecision,
  nextSlotStarts,
  isDirectVisitYes,
  localParts,
};
