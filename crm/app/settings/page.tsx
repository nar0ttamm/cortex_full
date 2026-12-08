'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Notice } from '../components/ui';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

const LINKS = [
  { href: '/tenant', label: 'Workspace', detail: 'Company name, industry, and calling defaults.', roles: ['admin'] },
  { href: '/appointments', label: 'Site visits', detail: 'The calendar of booked visits.', roles: ['admin', 'manager'] },
  { href: '/team', label: 'User management', detail: 'Admins, managers, and executives.', roles: ['admin', 'manager'] },
  { href: '/integrations', label: 'Connections', detail: 'Lead sources, WhatsApp, and Google Calendar.', roles: ['admin', 'manager'] },
  { href: '/usage', label: 'Usage and plan', detail: 'What this workspace has used.', roles: ['admin'] },
  { href: '/billing', label: 'Billing', detail: 'Trial and how to start a paid plan.', roles: ['admin'] },
  { href: '/knowledge', label: 'Knowledge', detail: 'Facts the agent is allowed to say.', roles: ['admin', 'manager'] },
  { href: '/communications', label: 'Messages', detail: 'WhatsApp and email history.', roles: ['admin', 'manager'] },
  { href: '/report', label: 'Report a problem', detail: 'Send a note to CortexFlow. Lead names and phones are not included.', roles: ['admin', 'manager', 'executive'] },
];

export default function SettingsPage() {
  const { workspace } = useWorkspace();
  const role = workspace?.role || 'executive';
  const [hours, setHours] = useState({ start: '10:00', end: '18:00', capacity: 3, slot_minutes: 60 });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (role === 'executive' || !API) return;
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
  };

  return (
    <AppShell>
      <Page>
        <PageHeader title="Settings" description="Workspace, site visits, people, and connections. The night and day switch stays in the top bar." />
        {saved && <Notice tone="success">Site visit hours saved.</Notice>}
        {error && <Notice tone="warn">{error}</Notice>}
        <div className="grid gap-3 sm:grid-cols-2 [&>*:last-child:nth-child(odd)]:sm:col-span-2">
          {LINKS.filter((item) => item.roles.includes(role)).map((item) => (
            <Link key={item.href} href={item.href} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 hover:bg-[var(--bg-warm)]">
              <p className="text-sm font-semibold text-[var(--fg)]">{item.label}</p>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">{item.detail}</p>
            </Link>
          ))}
        </div>
        {role !== 'executive' && (
          <form className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4" onSubmit={(event) => { event.preventDefault(); void saveHours(); }}>
            <h2 className="text-sm font-semibold text-[var(--fg)]">Site visit hours</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">Default is 10:00 to 18:00, 60 minutes, 3 visits in the same slot. India time.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <label className="text-xs text-[var(--fg-muted)]">Opens
                <input type="time" value={hours.start} onChange={(event) => setHours({ ...hours, start: event.target.value })} className="mt-1 block rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
              <label className="text-xs text-[var(--fg-muted)]">Closes
                <input type="time" value={hours.end} onChange={(event) => setHours({ ...hours, end: event.target.value })} className="mt-1 block rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
              <label className="text-xs text-[var(--fg-muted)]">Minutes
                <input type="number" min={15} max={240} value={hours.slot_minutes} onChange={(event) => setHours({ ...hours, slot_minutes: Number(event.target.value) })} className="mt-1 block w-24 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
              <label className="text-xs text-[var(--fg-muted)]">Capacity
                <input type="number" min={1} max={50} value={hours.capacity} onChange={(event) => setHours({ ...hours, capacity: Number(event.target.value) })} className="mt-1 block w-24 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)]" />
              </label>
            </div>
            <button type="submit" className="cf-btn-primary mt-4 !px-4 !py-2 text-sm">Save hours</button>
          </form>
        )}
      </Page>
    </AppShell>
  );
}
