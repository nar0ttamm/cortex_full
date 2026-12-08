'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, ErrorState, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

export default function PlatformPage() {
  const [settings, setSettings] = useState<Record<string, { start?: string; end?: string; active?: boolean }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hours, setHours] = useState({ start: '09:00', end: '20:00' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/platform/settings`, { headers, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(res.status === 403 ? 'This page is only for the CortexFlow team.' : body.error || 'Could not load platform settings.');
        return;
      }
      setSettings(body.settings);
      setHours({ start: body.settings?.calling_window?.start || '09:00', end: body.settings?.calling_window?.end || '20:00' });
    })();
  }, []);

  const saveWindow = async () => {
    setError(null);
    setNotice(null);
    if (hours.start >= hours.end) { setError('Start time must be before end time.'); return; }
    setBusy(true);
    try {
      const headers = await getBackendAuthHeaders();
      const current = settings?.calling_window || {};
      const res = await fetch(`${API}/v1/platform/settings/calling_window`, {
        method: 'PUT', headers, body: JSON.stringify({ value: { ...current, ...hours } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || 'Could not save'); return; }
      setSettings(body.settings);
      setNotice('Calling hours saved.');
    } finally {
      setBusy(false);
    }
  };

  const emergency = async (active: boolean) => {
    setError(null);
    setNotice(null);
    let confirm: string | undefined;
    if (active) {
      confirm = window.prompt('Type STOP CALLING to pause calling in every workspace.') || '';
      if (confirm !== 'STOP CALLING') return;
    } else if (!window.confirm('Clear the emergency stop? Campaigns that are running can dial again.')) {
      return;
    }
    setBusy(true);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/platform/emergency-stop`, { method: 'POST', headers, body: JSON.stringify({ active, confirm, reason: 'Operator stop' }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || 'Could not update the stop'); return; }
      setSettings(body.settings);
      setNotice(active ? 'Emergency stop is on.' : 'Emergency stop cleared.');
    } finally {
      setBusy(false);
    }
  };

  const stopped = Boolean(settings?.emergency_stop?.active);

  return (
    <AppShell>
      <Page>
        <PageHeader title="Platform admin" description="For the CortexFlow team: calling hours for every workspace and the emergency stop. No leads or transcripts are shown here." />
        {error && <ErrorState message={error} />}
        {notice && <Notice tone="success">{notice}</Notice>}
        {!settings && !error && <p className="text-sm text-[var(--fg-muted)]">Checking access…</p>}
        {settings && (
          <>
            <Notice tone={stopped ? 'warn' : 'info'}>
              Emergency stop is {stopped ? 'on. No campaign will dial.' : 'off.'}
            </Notice>
            <Section title="Calling hours" description="Workspaces cannot widen these. Times are in each lead's local time zone.">
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm">Start
                  <input type="time" className="cf-input mt-1" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
                </label>
                <label className="text-sm">End
                  <input type="time" className="cf-input mt-1" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
                </label>
                <button type="button" className="cf-btn-primary" disabled={busy} onClick={() => void saveWindow()}>{busy ? 'Saving…' : 'Save hours'}</button>
              </div>
            </Section>
            <div className="flex gap-2">
              {stopped ? (
                <button type="button" className="cf-btn-secondary" disabled={busy} onClick={() => void emergency(false)}>Clear the stop</button>
              ) : (
                <button type="button" className="rounded-full border border-red-500/40 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400" disabled={busy} onClick={() => void emergency(true)}>Stop all calling</button>
              )}
            </div>
          </>
        )}
      </Page>
    </AppShell>
  );
}
