'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Notice, Skeleton } from '../components/ui';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

const LINKS = [
  { href: '/tenant', label: 'Workspace', detail: 'Business name, industry, time zone, and alert contacts.', roles: ['admin', 'manager'] },
  { href: '/settings#visit-hours', label: 'Site visits', detail: 'Open days, hours, slot length, and capacity per hour.', roles: ['admin', 'manager'] },
  { href: '/team', label: 'User management', detail: 'Admins, managers, and executives.', roles: ['admin', 'manager'] },
  { href: '/integrations', label: 'Connections', detail: 'Lead sources, WhatsApp, and Google Calendar.', roles: ['admin', 'manager'] },
  { href: '/usage', label: 'Usage and plan', detail: 'What this workspace has used this month.', roles: ['admin'] },
  { href: '/billing', label: 'Billing', detail: 'Trial and how to start a paid plan.', roles: ['admin'] },
  { href: '/agent', label: 'AI agent', detail: 'Name, voice, language, and how it sells.', roles: ['admin', 'manager'] },
  { href: '/knowledge', label: 'Knowledge', detail: 'Facts the agent is allowed to say.', roles: ['admin', 'manager'] },
  { href: '/leaderboard', label: 'Leaderboard', detail: 'Leads handled by each salesperson.', roles: ['admin', 'manager', 'executive'] },
  { href: '/report', label: 'Report a problem', detail: 'Send a note to CortexFlow. Lead names and phones are not included.', roles: ['admin', 'manager', 'executive'] },
  { href: '#', label: 'Restart walkthrough', detail: 'Show the first-time tour again.', roles: ['admin', 'manager', 'executive'], action: 'walkthrough' as const },
];

function QuietHours() {
  const [hours, setHours] = useState({ enabled: false, start: '22:00', end: '08:00' });
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/workspace/quiet-hours`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(hours),
    });
    if (res.ok) setSaved(true);
  };
  return (
    <form className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2 className="text-sm font-semibold">Quiet hours</h2>
      <p className="mt-1 text-sm text-[var(--fg-muted)]">In-app alerts wait until this window ends. Nothing is sent by WhatsApp or email.</p>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={hours.enabled} onChange={(e) => { setSaved(false); setHours({ ...hours, enabled: e.target.checked }); }} />
        Pause in-app alerts
      </label>
      <div className="mt-3 flex flex-wrap gap-3">
        <input type="time" className="rounded-xl border border-[var(--border)] px-3 py-2" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
        <input type="time" className="rounded-xl border border-[var(--border)] px-3 py-2" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
        <button type="submit" className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white">Save</button>
      </div>
      {saved && <div className="mt-3"><Notice tone="success">Quiet hours saved.</Notice></div>}
    </form>
  );
}

export default function SettingsPage() {
  const { workspace, ready } = useWorkspace();
  const role = workspace?.role || null;
  const [hours, setHours] = useState({ start: '10:00', end: '18:00', capacity: 3, slot_minutes: 60 });
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!role || role === 'executive' || !API) return;
    void (async () => {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/workspace/site-visits`, { headers, cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      const site = body.site_visits || {};
      setHours({
        start: site.start || '10:00',
        end: site.end || '18:00',
        capacity: site.capacity || 3,
        slot_minutes: site.slot_minutes || 60,
      });
    })();
  }, [role]);

  const saveHours = async () => {
    setError(null);
    setSaved(false);
    if (hours.start >= hours.end) { setError('Opening time must be before closing time.'); return; }
    if (!hours.capacity || hours.capacity < 1) { setError('Capacity must be at least 1 visit.'); return; }
    setSaving(true);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/workspace/site-visits`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ site_visits: hours }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || 'Could not save site visit hours.');
        return;
      }
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  const editHours = (patch: Partial<typeof hours>) => { setSaved(false); setError(null); setHours({ ...hours, ...patch }); };

  if (!ready || !role) {
    return (
      <AppShell>
        <Page>
          <PageHeader title="Settings" />
          <Skeleton className="h-64" />
        </Page>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <Page>
        <PageHeader title="Settings" description="Your workspace, people, connections, and the AI agent." />
        <div className="grid gap-3 sm:grid-cols-2 [&>*:last-child:nth-child(odd)]:sm:col-span-2">
          {LINKS.filter((item) => item.roles.includes(role)).map((item) => (
            'action' in item && item.action === 'walkthrough' ? (
              <button
                key={item.label}
                type="button"
                onClick={() => window.dispatchEvent(new Event('cortex:walkthrough-restart'))}
                className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 text-left hover:bg-[var(--bg-warm)]"
              >
                <p className="text-sm font-semibold text-[var(--fg)]">{item.label}</p>
                <p className="mt-1 text-sm text-[var(--fg-muted)]">{item.detail}</p>
              </button>
            ) : (
              <Link key={item.href} href={item.href} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 hover:bg-[var(--bg-warm)]">
                <p className="text-sm font-semibold text-[var(--fg)]">{item.label}</p>
                <p className="mt-1 text-sm text-[var(--fg-muted)]">{item.detail}</p>
              </Link>
            )
          ))}
        </div>
        <QuietHours />
        {role !== 'executive' && (
          <form id="visit-hours" className="scroll-mt-24 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4" onSubmit={(event) => { event.preventDefault(); void saveHours(); }}>
            <h2 className="text-sm font-semibold text-[var(--fg)]">Site visit hours</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">When the AI and your team can book visits. Minutes is how long each visit lasts; capacity is how many visits can share the same time. India time.</p>
            {saved && <div className="mt-3"><Notice tone="success">Site visit hours saved.</Notice></div>}
            {error && <div className="mt-3"><Notice tone="warn">{error}</Notice></div>}
            <div className="mt-3 flex flex-wrap gap-3">
              <label className="text-xs text-[var(--fg-muted)]">Opens
                <input type="time" value={hours.start} onChange={(event) => editHours({ start: event.target.value })} className="mt-1 block rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
              <label className="text-xs text-[var(--fg-muted)]">Closes
                <input type="time" value={hours.end} onChange={(event) => editHours({ end: event.target.value })} className="mt-1 block rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
              <label className="text-xs text-[var(--fg-muted)]">Minutes
                <input type="number" min={15} max={240} value={hours.slot_minutes} onChange={(event) => editHours({ slot_minutes: Number(event.target.value) })} className="mt-1 block w-24 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
              <label className="text-xs text-[var(--fg-muted)]">Capacity
                <input type="number" min={1} max={50} value={hours.capacity} onChange={(event) => editHours({ capacity: Number(event.target.value) })} className="mt-1 block w-24 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
            </div>
            <button type="submit" disabled={saving} className="cf-btn-primary mt-4 !px-4 !py-2 text-sm">{saving ? 'Saving…' : 'Save hours'}</button>
          </form>
        )}
      </Page>
    </AppShell>
  );
}
