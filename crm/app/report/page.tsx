'use client';

import { useState } from 'react';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

const CATEGORIES = [
  { id: 'call', label: 'A call' },
  { id: 'lead', label: 'A lead' },
  { id: 'visit', label: 'A site visit' },
  { id: 'billing', label: 'Billing' },
  { id: 'other', label: 'Something else' },
];

export default function ReportPage() {
  const [category, setCategory] = useState('other');
  const [description, setDescription] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/support/reports`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          category,
          description,
          page_url: window.location.href,
          browser: navigator.userAgent,
          app_version: 'crm',
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || 'Could not send the report.');
        return;
      }
      setSent(true);
      setDescription('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell>
      <Page>
        <PageHeader title="Report a problem" description="Tell us what went wrong. The CortexFlow team reads every report. Lead names and phone numbers are not included." />
        {sent && <Notice tone="success">Thanks. Your report reached the CortexFlow team.</Notice>}
        {error && <Notice tone="warn">{error}</Notice>}
        <form className="max-w-xl space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <label className="block text-sm text-[var(--fg)]">What is it about?
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              {CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label className="block text-sm text-[var(--fg)]">What happened?
            <textarea required minLength={8} rows={5} value={description} onChange={(event) => { setSent(false); setDescription(event.target.value); }} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2" placeholder="A sentence is enough." />
          </label>
          <button type="submit" disabled={busy} className="cf-btn-primary !px-4 !py-2 text-sm disabled:opacity-50">{busy ? 'Sending…' : 'Send report'}</button>
        </form>
      </Page>
    </AppShell>
  );
}
