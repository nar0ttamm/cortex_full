import type { ActiveCallMeta } from '@/types';
import { labelCallOutcome } from './glossary';

export type { ActiveCallMeta };

/** Human-readable labels for `calls.status` and live `active_call.phase` values */

export function labelForCallDbStatus(status: string | undefined | null): string {
  const s = (status || '').toLowerCase();
  const map: Record<string, string> = {
    initiating: 'Connecting…',
    dialing: 'Connecting…',
    ringing: 'Ringing…',
    answered: 'Answered',
    active: 'Call in progress',
    completed: 'Completed',
    failed: 'Failed',
    ended: 'Ended',
  };
  return map[s] || status || '—';
}

export function formatCountdownSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** True while a row in `calls` is not in a final state */
export function isCallStatusLive(status: string | undefined | null): boolean {
  const s = (status || '').toLowerCase();
  return ['initiating', 'dialing', 'ringing', 'answered', 'active'].includes(s);
}

const OUTCOME_LABELS: Record<string, string> = {
  appointment_booked: 'Site visit booked',
  screened_no_answer: 'Screened, no answer',
  unreachable: 'Unreachable',
  lost_connection: 'Line dropped',
  not_interested: 'Not interested',
  interested: 'Interested',
  technical_failure: 'Technical problem',
  callback: 'Callback requested',
  dial_failed: 'Could not dial',
  no_answer: 'No answer',
  user_busy: 'Busy',
  voicemail_or_machine: 'Voicemail',
  request_transfer: 'Asked for a person',
  wrong_number: 'Wrong number',
  do_not_call: 'Asked not to be called',
  unknown: 'Not recorded',
};

/** Plain-language label for a call outcome key. */
export function outcomeLabel(outcome: string | null | undefined): string {
  if (!outcome) return '—';
  if (OUTCOME_LABELS[outcome]) return OUTCOME_LABELS[outcome];
  return labelCallOutcome(outcome);
}

