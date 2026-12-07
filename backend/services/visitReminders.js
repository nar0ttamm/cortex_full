/**
 * Reminder windows read from an appointment time, not lead metadata.
 * Day-before is 23–25 hours out. Two-hours is 1.5–2.5 hours out.
 */

function reminderKind(scheduledAt, now = new Date()) {
  const start = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  if (Number.isNaN(start.getTime())) return null;
  const hours = (start.getTime() - now.getTime()) / (60 * 60 * 1000);
  if (hours >= 23 && hours <= 25) return 'day_before';
  if (hours >= 1.5 && hours <= 2.5) return 'two_hours';
  return null;
}

function needsOutcome(scheduledAt, status, now = new Date()) {
  const start = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  if (Number.isNaN(start.getTime())) return false;
  if (!['scheduled', 'confirmed', 'rescheduled'].includes(status)) return false;
  return start.getTime() + 30 * 60 * 1000 < now.getTime();
}

module.exports = { reminderKind, needsOutcome };
