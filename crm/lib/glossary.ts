/** Shared status and outcome labels for boards, filters, dashboard, and call lists. */

export const LEAD_STATUS_LABELS: Record<string, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  appointment_scheduled: 'Visit confirmed',
  confirmed: 'Visit confirmed',
  completed: 'Completed',
  no_show: 'No-show',
  cancelled: 'Cancelled',
  not_interested: 'Not interested',
  needs_project: 'Needs a project',
};

export const CALL_OUTCOME_LABELS: Record<string, string> = {
  interested: 'Interested',
  not_interested: 'Not interested',
  callback: 'Callback requested',
  appointment_booked: 'Visit booked',
  no_answer: 'No answer',
  voicemail: 'Voicemail',
  screened_no_answer: 'Screened, no answer',
  unreachable: 'Unreachable',
  lost_connection: 'Lost connection',
  transferred: 'Transferred',
  failed: 'Failed',
};

export function labelLeadStatus(raw: string | null | undefined): string {
  if (!raw) return '—';
  const key = raw.toLowerCase().replace(/\s+/g, '_');
  return LEAD_STATUS_LABELS[key] || raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function labelCallOutcome(raw: string | null | undefined): string {
  if (!raw) return '—';
  const key = raw.toLowerCase().replace(/\s+/g, '_');
  if (CALL_OUTCOME_LABELS[key]) return CALL_OUTCOME_LABELS[key];
  if (/voicemail|machine/i.test(raw)) return 'Voicemail';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
