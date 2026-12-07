/**
 * Which WhatsApp template a call or visit outcome may queue.
 * not_interested sends nothing. This does not send a message.
 */

const TEMPLATE_BY_TRIGGER = {
  details_requested: 'project_details',
  interested: 'thanks_slots',
  appointment_booked: 'visit_confirmed',
  no_answer: 'tried_to_reach',
  voicemail: 'tried_to_reach',
  voicemail_or_machine: 'tried_to_reach',
  screened_no_answer: 'tried_to_reach',
  unreachable: 'tried_to_reach',
  callback: 'callback_confirmed',
  no_show: 'reschedule_offer',
  day_before: 'visit_reminder',
  two_hours: 'visit_reminder',
};

function planOutcomeMessage(trigger) {
  const key = String(trigger || '').trim();
  const template = TEMPLATE_BY_TRIGGER[key] || null;
  return { trigger: key, template, send: Boolean(template) };
}

module.exports = { TEMPLATE_BY_TRIGGER, planOutcomeMessage };
