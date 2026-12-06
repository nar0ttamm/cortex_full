/**
 * Recipient-local calling hours. Pure functions; settings come from platformSettings.
 *
 * A number's timezone is the lead's explicit metadata.timezone when valid,
 * otherwise every zone of its country code. For multi-zone countries the window
 * must hold in all of them, which keeps calls inside hours for every recipient.
 */

const COUNTRY_ZONES = {
  '+1': ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'],
  '+7': ['Europe/Moscow', 'Asia/Vladivostok'],
  '+27': ['Africa/Johannesburg'],
  '+33': ['Europe/Paris'],
  '+44': ['Europe/London'],
  '+49': ['Europe/Berlin'],
  '+52': ['America/Mexico_City', 'America/Tijuana'],
  '+55': ['America/Sao_Paulo', 'America/Manaus'],
  '+60': ['Asia/Kuala_Lumpur'],
  '+61': ['Australia/Perth', 'Australia/Sydney'],
  '+64': ['Pacific/Auckland'],
  '+65': ['Asia/Singapore'],
  '+81': ['Asia/Tokyo'],
  '+86': ['Asia/Shanghai'],
  '+91': ['Asia/Kolkata'],
  '+94': ['Asia/Colombo'],
  '+234': ['Africa/Lagos'],
  '+254': ['Africa/Nairobi'],
  '+353': ['Europe/Dublin'],
  '+852': ['Asia/Hong_Kong'],
  '+880': ['Asia/Dhaka'],
  '+965': ['Asia/Kuwait'],
  '+966': ['Asia/Riyadh'],
  '+968': ['Asia/Muscat'],
  '+971': ['Asia/Dubai'],
  '+973': ['Asia/Bahrain'],
  '+974': ['Asia/Qatar'],
  '+977': ['Asia/Kathmandu'],
};

const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Same normalisation the voice service applies before dialing. */
function toE164(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  if (raw.startsWith('+')) return `+${raw.replace(/\D/g, '')}`;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return digits ? `+${digits}` : '';
}

function isValidPhone(phone) {
  const e164 = toE164(phone);
  const digits = e164.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return false;
  if (e164.startsWith('+91')) return /^\+91[6-9]\d{9}$/.test(e164);
  return true;
}

function validZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function zonesForLead({ phone, metadata } = {}, defaultZone = 'Asia/Kolkata') {
  const explicit = metadata?.timezone;
  if (validZone(explicit)) return [explicit];
  const e164 = toE164(phone);
  for (const len of [4, 3, 2]) {
    const prefix = e164.slice(0, len);
    if (COUNTRY_ZONES[prefix]) return COUNTRY_ZONES[prefix];
  }
  return [validZone(defaultZone) ? defaultZone : 'Asia/Kolkata'];
}

function localParts(date, tz) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;
  return { dow: DOW[parts.weekday], minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function inWindow(date, zones, window) {
  const start = toMinutes(window.start || '09:00');
  const end = toMinutes(window.end || '20:00') - (Number(window.last_dial_buffer_minutes) || 0);
  const days = window.days || [1, 2, 3, 4, 5, 6];
  return zones.every((tz) => {
    const { dow, minutes } = localParts(date, tz);
    return days.includes(dow) && minutes >= start && minutes < end;
  });
}

/** First moment (15-minute steps, up to 8 days ahead) when every zone is inside the window. */
function nextWindowStart(date, zones, window) {
  if (inWindow(date, zones, window)) return new Date(date);
  const step = 15 * 60 * 1000;
  let t = Math.ceil(date.getTime() / step) * step;
  const limit = date.getTime() + 8 * 24 * 3600 * 1000;
  while (t <= limit) {
    if (inWindow(new Date(t), zones, window)) return new Date(t);
    t += step;
  }
  return null;
}

module.exports = { COUNTRY_ZONES, toE164, isValidPhone, validZone, zonesForLead, inWindow, nextWindowStart, localParts };
