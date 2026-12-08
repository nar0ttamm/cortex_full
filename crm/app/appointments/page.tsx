'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, Badge, EmptyState, ErrorState, Notice, Segmented, Skeleton } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { CalendarView } from './CalendarView';
import { useWorkspace } from '../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Appointment = {
  id?: string;
  lead_id: string;
  lead_name: string;
  lead_phone: string;
  scheduled_at: string;
  duration_minutes: number;
  title?: string;
  notes?: string | null;
  location?: string | null;
  status: string;
  source?: string;
  on_google_calendar?: boolean;
  calendar_sync_error?: string | null;
  legacy?: boolean;
};

type LeadOption = { id: string; name: string; phone: string };
type View = 'upcoming' | 'past' | 'cancelled';
type Availability = { conflicts: { lead_name: string; scheduled_at: string }[]; google: { connected: boolean; busy: unknown[]; needs_reconnect?: boolean }; available: boolean };

function toLocalInput(date: Date) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

function dayKey(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
}

function timeRange(a: Appointment) {
  const s = new Date(a.scheduled_at);
  const e = new Date(s.getTime() + (a.duration_minutes || 60) * 60000);
  const fmt = (d: Date) => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return `${fmt(s)} – ${fmt(e)}`;
}

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...(await getBackendAuthHeaders()), ...(init?.headers || {}) }, cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || `Request failed (${res.status})`) as Error & { conflicts?: unknown[] };
    err.conflicts = body.conflicts;
    throw err;
  }
  return body;
}

export default function AppointmentsPage() {
  const { canManage } = useWorkspace();
  const [items, setItems] = useState<Appointment[]>([]);
  const [calendarConnected, setCalendarConnected] = useState<boolean | null>(null);
  const [calendarNeedsReconnect, setCalendarNeedsReconnect] = useState(false);
  const [view, setView] = useState<View>('upcoming');
  const [mode, setMode] = useState<'calendar' | 'list'>('calendar');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Appointment | 'new' | null>(null);
  const [leads, setLeads] = useState<LeadOption[]>([]);
  const [form, setForm] = useState({ lead_id: '', when: '', duration: 60, location: '', notes: '' });
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showUp, setShowUp] = useState<{ completed: number; no_show: number; rate: number | null } | null>(null);
  const [needsOutcome, setNeedsOutcome] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, cal, rate, pending] = await Promise.all([
        api('/v1/appointments'),
        api('/v1/google-calendar/status').catch(() => null),
        api('/v1/appointments/show-up').catch(() => null),
        api('/v1/appointments/needs-outcome').catch(() => null),
      ]);
      setShowUp(rate);
      setNeedsOutcome(Array.isArray(pending?.visits) ? pending.visits.length : 0);
      setItems([...(list.appointments || []), ...(list.legacy || [])]);
      setCalendarConnected(cal ? Boolean(cal.connected) : null);
      setCalendarNeedsReconnect(Boolean(cal?.needs_reconnect));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load site visits.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const silentReload = useCallback(() => {
    api('/v1/appointments')
      .then((list) => setItems([...(list.appointments || []), ...(list.legacy || [])]))
      .catch(() => {});
  }, []);

  const openNew = async () => {
    setEditing('new');
    setFormError(null);
    setAvailability(null);
    const start = new Date(Date.now() + 86400000);
    start.setHours(11, 0, 0, 0);
    setForm({ lead_id: '', when: toLocalInput(start), duration: 60, location: '', notes: '' });
    if (!leads.length) {
      const res = await fetch('/api/crm-data?action=leads', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      setLeads((body.leads || []).map((l: { id: string; name: string; phone: string }) => ({ id: l.id, name: l.name, phone: l.phone })));
    }
  };

  const openEdit = (a: Appointment) => {
    setEditing(a);
    setFormError(null);
    setAvailability(null);
    setForm({ lead_id: a.lead_id, when: toLocalInput(new Date(a.scheduled_at)), duration: a.duration_minutes || 60, location: a.location || '', notes: a.notes || '' });
  };

  useEffect(() => {
    if (!editing || !form.when) return;
    const t = setTimeout(() => {
      const start = new Date(form.when).toISOString();
      const exclude = editing !== 'new' && editing.id ? `&exclude=${editing.id}` : '';
      api(`/v1/appointments/availability?start=${encodeURIComponent(start)}&duration_minutes=${form.duration}${exclude}`)
        .then(setAvailability)
        .catch(() => setAvailability(null));
    }, 400);
    return () => clearTimeout(t);
  }, [editing, form.when, form.duration]);

  const save = async (allowConflict = false) => {
    if (!editing) return;
    if (editing === 'new' && !form.lead_id) { setFormError('Choose a lead.'); return; }
    if (!form.when) { setFormError('Choose a date and time.'); return; }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        scheduled_at: new Date(form.when).toISOString(),
        duration_minutes: form.duration,
        location: form.location,
        notes: form.notes,
        allow_conflict: allowConflict,
      };
      const result = editing === 'new'
        ? await api('/v1/appointments', { method: 'POST', body: JSON.stringify({ ...payload, lead_id: form.lead_id }) })
        : await api(`/v1/appointments/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      const cal = result.calendar;
      setNotice(
        result.duplicate ? 'This lead already has a site visit at that time, so no new one was created.'
          : cal?.synced ? 'Saved and added to Google Calendar.'
            : cal?.reason === 'not_connected' ? 'Saved. Connect Google Calendar to see site visits there too.'
              : cal?.reason === 'needs_reconnect' ? 'Saved in CortexFlow. Google Calendar needs to be reconnected.'
                : cal?.error ? `Saved in CortexFlow. Google Calendar did not accept it: ${cal.error}` : 'Saved.'
      );
      setEditing(null);
      await load();
    } catch (e) {
      const err = e as Error & { conflicts?: unknown[] };
      setFormError(err.conflicts?.length ? 'This overlaps another site visit. Pick another time, or save anyway.' : err.message);
    } finally {
      setSaving(false);
    }
  };

  const act = async (a: Appointment, action: 'cancel' | 'complete' | 'sync' | 'no_show' | 'confirmed') => {
    if (!a.id) return;
    if (action === 'cancel' && !window.confirm(`Cancel the site visit with ${a.lead_name}? It will also be removed from Google Calendar.`)) return;
    if (action === 'no_show' && !window.confirm(`Mark ${a.lead_name} as a no-show?`)) return;
    setError(null);
    try {
      if (action === 'cancel') await api(`/v1/appointments/${a.id}/cancel`, { method: 'POST' });
      if (action === 'complete') await api(`/v1/appointments/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) });
      if (action === 'no_show') await api(`/v1/appointments/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'no_show' }) });
      if (action === 'confirmed') await api(`/v1/appointments/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed' }) });
      if (action === 'sync') {
        const r = await api(`/v1/appointments/${a.id}/sync`, { method: 'POST' });
        setNotice(r.calendar?.synced ? 'Added to Google Calendar.' : `Google Calendar did not accept it${r.calendar?.error ? `: ${r.calendar.error}` : '.'}`);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The change was not saved.');
    }
  };

  const now = Date.now();
  const filtered = useMemo(() => items
    .filter((a) => {
      if (view === 'cancelled') return a.status === 'cancelled';
      if (a.status === 'cancelled') return false;
      const t = new Date(a.scheduled_at).getTime();
      const closed = a.status === 'completed' || a.status === 'no_show';
      return view === 'upcoming' ? t >= now - 3600000 && !closed : t < now - 3600000 || closed;
    })
    .sort((x, y) => (view === 'upcoming' ? 1 : -1) * (new Date(x.scheduled_at).getTime() - new Date(y.scheduled_at).getTime())), [items, view, now]);

  const groups = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const a of filtered) {
      const k = dayKey(a.scheduled_at);
      map.set(k, [...(map.get(k) || []), a]);
    }
    return [...map.entries()];
  }, [filtered]);

  const counts = {
    upcoming: items.filter((a) => a.status !== 'cancelled' && a.status !== 'completed' && a.status !== 'no_show' && new Date(a.scheduled_at).getTime() >= now - 3600000).length,
    cancelled: items.filter((a) => a.status === 'cancelled').length,
  };

  return (
    <AppShell>
      <Page>
        <PageHeader
          title="Site visits"
          description="Site visits and meetings booked by the AI or your team."
          actions={
            <>
              <Segmented<'calendar' | 'list'> label="Site visits layout" value={mode} onChange={setMode} options={[{ value: 'calendar', label: 'Calendar' }, { value: 'list', label: 'List' }]} />
              <button type="button" onClick={() => void openNew()} className="cf-btn-primary !px-4 !py-2 text-sm">Book a site visit</button>
              {canManage && <Link href="/settings#visit-hours" className="cf-btn-secondary !px-4 !py-2 text-sm">Visit hours</Link>}
            </>
          }
        />

        {mode === 'list' && calendarConnected === false && (
          <Notice>
            Google Calendar is not connected, so site visits stay in CortexFlow only.{' '}
            {canManage ? <Link href="/integrations#calendar" className="font-semibold underline">Connect Google Calendar</Link> : 'Ask your admin to connect it.'}
          </Notice>
        )}
        {mode === 'list' && calendarNeedsReconnect && (
          <Notice tone="warn">
            Google Calendar access expired. New site visits are saved here but not on Google.{' '}
            {canManage ? <Link href="/integrations#calendar" className="font-semibold underline">Reconnect</Link> : 'Ask your admin to reconnect it.'}
          </Notice>
        )}
        {showUp && (
          <Notice>
            Show-up rate {showUp.rate == null ? 'appears after your first completed visit or no-show' : `${showUp.rate}%`}
            {needsOutcome > 0 && (
              <>
                {' · '}
                <button type="button" className="font-semibold underline" onClick={() => { setMode('list'); setView('past'); }}>
                  {needsOutcome} visit{needsOutcome === 1 ? '' : 's'} need an outcome
                </button>
              </>
            )}
          </Notice>
        )}
        {notice && <Notice tone="success">{notice}</Notice>}
        {error && <ErrorState message={error} onRetry={() => void load()} />}

        {mode === 'list' && <Segmented<View>
          label="Which site visits"
          value={view}
          onChange={setView}
          options={[
            { value: 'upcoming', label: 'Upcoming', count: counts.upcoming },
            { value: 'past', label: 'Past and completed' },
            { value: 'cancelled', label: 'Cancelled', count: counts.cancelled },
          ]}
        />}

        {editing && (
          <Section title={editing === 'new' ? 'Book a site visit' : `Reschedule · ${editing.lead_name}`}>
            <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
              {editing === 'new' && (
                <div className="sm:col-span-2">
                  <label htmlFor="ap-lead" className="mb-1 block text-xs font-semibold text-[var(--fg)]">Lead</label>
                  <select id="ap-lead" required value={form.lead_id} onChange={(e) => setForm((f) => ({ ...f, lead_id: e.target.value }))} className="cf-input">
                    <option value="">Choose a lead…</option>
                    {leads.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.phone}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="ap-when" className="mb-1 block text-xs font-semibold text-[var(--fg)]">Date and time</label>
                <input id="ap-when" type="datetime-local" required value={form.when} onChange={(e) => setForm((f) => ({ ...f, when: e.target.value }))} className="cf-input" />
              </div>
              <div>
                <label htmlFor="ap-dur" className="mb-1 block text-xs font-semibold text-[var(--fg)]">Duration</label>
                <select id="ap-dur" value={form.duration} onChange={(e) => setForm((f) => ({ ...f, duration: Number(e.target.value) }))} className="cf-input">
                  {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="ap-loc" className="mb-1 block text-xs font-semibold text-[var(--fg)]">Location (optional)</label>
                <input id="ap-loc" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} placeholder="Project site, office, or video call" className="cf-input" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="ap-notes" className="mb-1 block text-xs font-semibold text-[var(--fg)]">Notes (optional)</label>
                <textarea id="ap-notes" rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="cf-input" />
              </div>
              <div className="sm:col-span-2 text-xs">
                {availability && (availability.available ? (
                  <span className="text-[var(--teal)]">This time is free{availability.google.connected ? ' on your calendar and in CortexFlow' : ' in CortexFlow'}.</span>
                ) : (
                  <span className="text-[var(--gold)]">
                    {availability.conflicts.length > 0 && `Overlaps ${availability.conflicts.map((c) => c.lead_name).join(', ')}. `}
                    {availability.google.busy.length > 0 && 'Your Google Calendar is busy at this time.'}
                  </span>
                ))}
              </div>
              {formError && <p role="alert" className="text-sm text-red-600 dark:text-red-400 sm:col-span-2">{formError}</p>}
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button type="submit" disabled={saving} className="cf-btn-primary !px-4 !py-2 text-sm">{saving ? 'Saving…' : 'Save site visit'}</button>
                {formError?.includes('overlaps') && <button type="button" disabled={saving} onClick={() => void save(true)} className="cf-btn-secondary !px-4 !py-2 text-sm">Save anyway</button>}
                <button type="button" onClick={() => setEditing(null)} className="cf-btn-secondary !px-4 !py-2 text-sm">Close</button>
              </div>
            </form>
          </Section>
        )}

        {mode === 'calendar' ? (
          loading ? <Skeleton className="h-96" /> : <CalendarView appointments={items} onRefreshAppointments={silentReload} />
        ) : loading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}</div>
        ) : groups.length === 0 ? (
          <EmptyState
            title={view === 'upcoming' ? 'No upcoming site visits' : view === 'cancelled' ? 'No cancelled site visits' : 'No past site visits'}
            description={view === 'upcoming' ? 'Book one here or from a lead. Visits the AI books on a call appear here on their own.' : undefined}
          />
        ) : (
          <div className="space-y-6">
            {groups.map(([day, list]) => (
              <section key={day}>
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">{day}</h2>
                <ul className="space-y-2">
                  {list.map((a) => (
                    <li key={a.id || `legacy-${a.lead_id}`} className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 sm:flex-row sm:items-center">
                      <div className="w-36 shrink-0 text-sm font-semibold tabular-nums text-[var(--fg)]">{timeRange(a)}</div>
                      <div className="min-w-0 flex-1">
                        <Link href={`/leads/${a.lead_id}`} className="text-sm font-semibold text-[var(--fg)] hover:text-[var(--accent)]">{a.lead_name}</Link>
                        <p className="truncate text-xs text-[var(--fg-muted)]">{[a.lead_phone, a.location, a.notes].filter(Boolean).join(' · ')}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {a.status === 'rescheduled' && <Badge tone="gold">Rescheduled</Badge>}
                          {a.status === 'confirmed' && <Badge tone="teal">Visit confirmed</Badge>}
                          {a.status === 'completed' && <Badge tone="teal">Completed</Badge>}
                          {a.status === 'no_show' && <Badge tone="danger">No-show</Badge>}
                          {a.status === 'cancelled' && <Badge tone="muted">Cancelled</Badge>}
                          {a.source === 'voice' && <Badge tone="accent">Booked by AI</Badge>}
                          {a.on_google_calendar && <Badge tone="teal">On Google Calendar</Badge>}
                          {a.calendar_sync_error && a.status !== 'cancelled' && <Badge tone="danger">Not on Google</Badge>}
                          {a.legacy && <Badge tone="muted">Older booking</Badge>}
                        </div>
                      </div>
                      {!a.legacy && a.status !== 'cancelled' && a.status !== 'completed' && (
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" onClick={() => openEdit(a)} className="cf-btn-secondary !px-3 !py-1.5 text-xs">Reschedule</button>
                          {a.status !== 'confirmed' && a.status !== 'no_show' && <button type="button" onClick={() => void act(a, 'confirmed')} className="cf-btn-secondary !px-3 !py-1.5 text-xs">Visit confirmed</button>}
                          {a.status !== 'no_show' && new Date(a.scheduled_at).getTime() < now && <button type="button" onClick={() => void act(a, 'complete')} className="cf-btn-secondary !px-3 !py-1.5 text-xs">Mark done</button>}
                          {a.status !== 'no_show' && new Date(a.scheduled_at).getTime() < now && <button type="button" onClick={() => void act(a, 'no_show')} className="cf-btn-secondary !px-3 !py-1.5 text-xs">No-show</button>}
                          {canManage && a.calendar_sync_error && calendarConnected && <button type="button" onClick={() => void act(a, 'sync')} className="cf-btn-secondary !px-3 !py-1.5 text-xs">Retry Google</button>}
                          <button type="button" onClick={() => void act(a, 'cancel')} className="rounded-full px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400">Cancel</button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Page>
    </AppShell>
  );
}
