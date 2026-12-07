'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, ErrorState, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

export default function PlatformPage() {
  const [settings, setSettings] = useState<Record<string, { start?: string; end?: string; active?: boolean }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hours, setHours] = useState({ start: '09:00', end: '20:00' });

  useEffect(() => {
    void (async () => {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/platform/settings`, { headers, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || 'Platform access required'); return; }
      setSettings(body.settings);
      setHours({ start: body.settings?.calling_window?.start || '09:00', end: body.settings?.calling_window?.end || '20:00' });
    })();
  }, []);

  const saveWindow = async () => {
    const headers = await getBackendAuthHeaders();
    const current = settings?.calling_window || {};
    const res = await fetch(`${API}/v1/platform/settings/calling_window`, {
      method: 'PUT', headers, body: JSON.stringify({ value: { ...current, ...hours } }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error || 'Could not save'); return; }
    setSettings(body.settings);
  };

  const emergency = async (active: boolean) => {
    let confirm: string | undefined;
    if (active) {
      confirm = window.prompt('Type STOP CALLING to pause every workspace.') || '';
      if (confirm !== 'STOP CALLING') return;
    }
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/platform/emergency-stop`, { method: 'POST', headers, body: JSON.stringify({ active, confirm, reason: 'Operator stop' }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error || 'Could not update the stop'); return; }
    setSettings(body.settings);
  };

  return (
    <AppShell>
      <Page>
        <PageHeader title="Platform" description="Calling hours and the emergency stop. This page does not show tenant leads or transcripts." />
        {error && <ErrorState message={error} />}
        {!settings && !error && <p className="text-sm text-[var(--fg-muted)]">Checking access…</p>}
        {settings && (
          <>
            <Notice tone={settings.emergency_stop?.active ? 'warn' : 'info'}>
              Emergency stop is {settings.emergency_stop?.active ? 'on. No campaign will dial.' : 'off.'}
            </Notice>
            <Section title="Calling window" description="Tenants cannot widen this. Times are in each recipient's local timezone.">
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm">Start
                  <input className="cf-input mt-1" value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} />
                </label>
                <label className="text-sm">End
                  <input className="cf-input mt-1" value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} />
                </label>
                <button type="button" className="cf-btn-primary" onClick={() => void saveWindow()}>Save</button>
              </div>
            </Section>
            <div className="flex gap-2">
              <button type="button" className="cf-btn-secondary" onClick={() => void emergency(true)}>Stop all calling</button>
              <button type="button" className="cf-btn-secondary" onClick={() => void emergency(false)}>Clear stop</button>
            </div>
          </>
        )}
      </Page>
    </AppShell>
  );
}
