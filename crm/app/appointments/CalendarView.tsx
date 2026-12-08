'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Badge, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const REFRESH_MS = 60000;

export type CalendarAppointment = {
  id?: string;
  lead_id: string;
  lead_name: string;
  scheduled_at: string;
  duration_minutes: number;
  status: string;
  location?: string | null;
  on_google_calendar?: boolean;
};

type GoogleEvent = { id: string; title: string; start: string | null; end: string | null; all_day: boolean; location: string | null; link: string | null; appointment_id: string | null };
type Entry = { key: string; kind: 'appointment' | 'google'; title: string; start: Date; end: Date; allDay: boolean; href?: string; external?: string; status?: string; onGoogle?: boolean };

function startOfGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  return new Date(first.getFullYear(), first.getMonth(), 1 - offset);
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function fmtTime(d: Date) {
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export function CalendarView({ appointments, onRefreshAppointments }: { appointments: CalendarAppointment[]; onRefreshAppointments: () => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selectedDay, setSelectedDay] = useState<Date>(new Date());
  const [google, setGoogle] = useState<{ connected: boolean; needs_reconnect?: boolean; events: GoogleEvent[]; synced_at?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gridStart = useMemo(() => startOfGrid(month), [month]);
  const gridEnd = useMemo(() => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + 42), [gridStart]);

  const loadGoogle = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ from: gridStart.toISOString(), to: gridEnd.toISOString() });
      const res = await fetch(`${API}/v1/google-calendar/events?${qs}`, { headers: await getBackendAuthHeaders(), cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok && !body.connected) throw new Error(body.error || 'Could not load Google Calendar');
      setGoogle(body);
      setError(res.ok ? null : body.error || 'Google Calendar did not respond');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load Google Calendar');
    }
  }, [gridStart, gridEnd]);

  useEffect(() => { void loadGoogle(); }, [loadGoogle]);

  // Keep both sides current: Google changes arrive via push on the server; we re-read here.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      void loadGoogle();
      onRefreshAppointments();
    };
    const timer = setInterval(tick, REFRESH_MS);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, [loadGoogle, onRefreshAppointments]);

  const entries = useMemo<Entry[]>(() => {
    const appts: Entry[] = appointments
      .filter((a) => a.status !== 'cancelled')
      .map((a) => {
        const start = new Date(a.scheduled_at);
        return {
          key: `a-${a.id || a.lead_id}`,
          kind: 'appointment',
          title: a.lead_name,
          start,
          end: new Date(start.getTime() + (a.duration_minutes || 60) * 60000),
          allDay: false,
          href: `/leads/${a.lead_id}`,
          status: a.status,
          onGoogle: a.on_google_calendar,
        };
      });
    const ownIds = new Set(appointments.map((a) => a.id).filter(Boolean));
    const ext: Entry[] = (google?.events || [])
      .filter((e) => e.start && !(e.appointment_id && ownIds.has(e.appointment_id)))
      .map((e) => ({
        key: `g-${e.id}`,
        kind: 'google',
        title: e.title,
        start: new Date(e.start as string),
        end: new Date((e.end || e.start) as string),
        allDay: e.all_day,
        external: e.link || undefined,
      }));
    return [...appts, ...ext].sort((x, y) => x.start.getTime() - y.start.getTime());
  }, [appointments, google]);

  const days = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));
  const dayEntries = (d: Date) => entries.filter((e) => sameDay(e.start, d));
  const today = new Date();

  return (
    <div className="space-y-3">
      {google && !google.connected && (
        <Notice>Showing CortexFlow site visits only. <Link href="/integrations#calendar" className="font-semibold underline">Connect Google Calendar</Link> to see your other meetings here too.</Notice>
      )}
      {google?.needs_reconnect && <Notice tone="warn">Google Calendar access expired. <Link href="/integrations#calendar" className="font-semibold underline">Reconnect</Link> to resume two-way sync.</Notice>}
      {error && <Notice tone="warn">{error}</Notice>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="rounded-full px-3 py-1.5 text-sm text-[var(--fg-muted)] hover:bg-[var(--bg-warm)]" aria-label="Previous month">‹</button>
          <h2 className="min-w-[10rem] text-center text-sm font-semibold text-[var(--fg)]">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2>
          <button type="button" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="rounded-full px-3 py-1.5 text-sm text-[var(--fg-muted)] hover:bg-[var(--bg-warm)]" aria-label="Next month">›</button>
          <button type="button" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setSelectedDay(d); }} className="cf-btn-secondary ml-1 !px-3 !py-1 text-xs">Today</button>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[var(--fg-muted)]">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--accent)]" /> CortexFlow</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[var(--teal)]" /> Google Calendar</span>
          {google?.synced_at && <span>Synced {new Date(google.synced_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]">
        <div className="grid grid-cols-7 border-b border-[var(--border)] text-center text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
          {WEEKDAYS.map((d) => <div key={d} className="py-2">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const list = dayEntries(d);
            const inMonth = d.getMonth() === month.getMonth();
            const selected = sameDay(d, selectedDay);
            return (
              <button
                key={d.toISOString()}
                type="button"
                onClick={() => setSelectedDay(d)}
                className={`flex min-h-[64px] flex-col gap-1 border-b border-r border-[var(--border)] p-1.5 text-left align-top transition-colors sm:min-h-[96px] ${
                  selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-warm)]'
                } ${inMonth ? '' : 'opacity-45'}`}
                aria-label={`${d.toDateString()}, ${list.length} events`}
              >
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${sameDay(d, today) ? 'bg-[var(--accent)] font-semibold text-white' : 'text-[var(--fg)]'}`}>{d.getDate()}</span>
                <span className="hidden flex-col gap-0.5 sm:flex">
                  {list.slice(0, 3).map((e) => (
                    <span key={e.key} className={`truncate rounded px-1 py-0.5 text-[10px] font-medium ${e.kind === 'appointment' ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : 'bg-[var(--teal-soft)] text-[var(--teal)]'}`}>
                      {e.allDay ? '' : `${fmtTime(e.start)} `}{e.title}
                    </span>
                  ))}
                  {list.length > 3 && <span className="text-[10px] text-[var(--fg-muted)]">+{list.length - 3} more</span>}
                </span>
                {list.length > 0 && (
                  <span className="flex gap-0.5 sm:hidden">
                    {list.slice(0, 4).map((e) => <span key={e.key} className={`h-1.5 w-1.5 rounded-full ${e.kind === 'appointment' ? 'bg-[var(--accent)]' : 'bg-[var(--teal)]'}`} />)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
        <h3 className="mb-2 text-sm font-semibold text-[var(--fg)]">{selectedDay.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        {dayEntries(selectedDay).length === 0 ? (
          <p className="text-sm text-[var(--fg-muted)]">Nothing scheduled.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {dayEntries(selectedDay).map((e) => (
              <li key={e.key} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className={`h-2 w-2 shrink-0 rounded-full ${e.kind === 'appointment' ? 'bg-[var(--accent)]' : 'bg-[var(--teal)]'}`} />
                <span className="w-32 shrink-0 tabular-nums text-[var(--fg-muted)]">{e.allDay ? 'All day' : `${fmtTime(e.start)} – ${fmtTime(e.end)}`}</span>
                {e.href ? <Link href={e.href} className="min-w-0 flex-1 truncate font-medium text-[var(--fg)] hover:text-[var(--accent)]">{e.title}</Link> : <span className="min-w-0 flex-1 truncate font-medium text-[var(--fg)]">{e.title}</span>}
                {e.kind === 'appointment' && e.status === 'rescheduled' && <Badge tone="gold">Rescheduled</Badge>}
                {e.kind === 'appointment' && e.onGoogle && <Badge tone="teal">On Google</Badge>}
                {e.kind === 'google' && e.external && <a href={e.external} target="_blank" rel="noreferrer" className="text-xs font-semibold text-[var(--teal)] hover:underline">Open in Google</a>}
              </li>
            ))}
          </ul>
        )}
        {dayEntries(selectedDay).some((e) => e.kind === 'appointment') && (
          <p className="mt-2 text-xs text-[var(--fg-muted)]">To reschedule, confirm, or mark a visit done, switch to List at the top.</p>
        )}
      </div>
    </div>
  );
}
