'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, EmptyState, ErrorState, Badge, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useWorkspace } from '../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Campaign = {
  id: string;
  name: string;
  objective: string;
  status: string;
  project_name?: string | null;
  audience_size?: number;
  starts_at?: string | null;
  ends_at?: string | null;
};

const OBJECTIVES: { value: string; label: string }[] = [
  { value: 'qualify', label: 'Qualify the lead' },
  { value: 'site_visit', label: 'Book a site visit' },
  { value: 'book_meeting', label: 'Book a meeting' },
  { value: 'follow_up', label: 'Follow up' },
  { value: 'reactivate', label: 'Win back old leads' },
  { value: 'announce_offer', label: 'Announce an offer' },
  { value: 'custom', label: 'Something else' },
];

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', scheduled: 'Scheduled', running: 'Running', paused: 'Paused', completed: 'Finished', cancelled: 'Cancelled', failed: 'Failed',
};

function objectiveLabel(value: string) {
  return OBJECTIVES.find((o) => o.value === value)?.label || value.replace(/_/g, ' ');
}

const TONE: Record<string, 'muted' | 'accent' | 'teal' | 'gold' | 'danger'> = {
  draft: 'muted', scheduled: 'gold', running: 'teal', paused: 'gold', completed: 'accent', cancelled: 'danger', failed: 'danger',
};

export default function CampaignsPage() {
  const { canManage, ready } = useWorkspace();
  const [rows, setRows] = useState<Campaign[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', objective: 'qualify', instructions: '' });
  const [saving, setSaving] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const setupNewEnquiries = async () => {
    setSaving(true);
    setError(null);
    setInfo(null);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/campaigns/new-enquiries`, { method: 'POST', headers, body: '{}' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not set up New enquiries');
      setInfo('A "New enquiries" campaign now exists for each project. Each one stays off until you open it and switch it on.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not set up New enquiries');
    } finally {
      setSaving(false);
    }
  };

  const load = useCallback(async () => {
    if (!API) return;
    setLoading(true);
    setError(null);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/campaigns`, { headers, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not load campaigns');
      setRows(body.campaigns || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load campaigns');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (ready) void load(); }, [ready, load]);

  const create = async () => {
    setSaving(true);
    setError(null);
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/campaigns`, { method: 'POST', headers, body: JSON.stringify(form) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not create the campaign');
      setOpen(false);
      window.location.assign(`/campaigns/${body.campaign.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the campaign');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <Page>
        <PageHeader
          title="Campaigns"
          description="A campaign is a list of leads the AI calls for one goal. The list is fixed when you launch it. Calls happen Monday to Saturday, 9:00 to 20:00 India time, up to 3 tries per lead."
          actions={canManage ? (
            <>
              <button type="button" className="cf-btn-secondary" disabled={saving} onClick={() => void setupNewEnquiries()}>Set up New enquiries</button>
              <button type="button" className="cf-btn-primary" onClick={() => setOpen(true)}>New campaign</button>
            </>
          ) : null}
        />
        {info && <Notice tone="success">{info}</Notice>}
        <Notice>Automatic dialing is off. You can still draft, schedule, and review campaigns. Calls start only when you turn calling on.</Notice>
        {error && <ErrorState message={error} onRetry={() => void load()} />}
        {open && (
          <Section title="New campaign">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Name
                <input className="cf-input mt-1 w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="text-sm">Objective
                <select className="cf-input mt-1 w-full" value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })}>
                  {OBJECTIVES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="text-sm sm:col-span-2">Instructions for the agent
                <textarea className="cf-input mt-1 w-full" rows={3} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
              </label>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" className="cf-btn-primary" disabled={saving || !form.name.trim()} onClick={() => void create()}>{saving ? 'Saving…' : 'Save draft'}</button>
              <button type="button" className="cf-btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </Section>
        )}
        <Section>
          {loading ? <p className="text-sm text-[var(--fg-muted)]">Loading…</p> : rows.length === 0 ? (
            <EmptyState title="No campaigns yet" description="Create a draft, choose who to call, then launch when you are ready." />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {rows.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <Link href={`/campaigns/${c.id}`} className="font-semibold hover:text-[var(--accent)]">{c.name}</Link>
                    <p className="text-xs text-[var(--fg-muted)]">{objectiveLabel(c.objective || 'custom')}{c.project_name ? ` · ${c.project_name}` : ''} · {c.audience_size || 0} leads</p>
                  </div>
                  <Badge tone={TONE[c.status] || 'muted'}>{STATUS_LABEL[c.status] || c.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </Page>
    </AppShell>
  );
}
