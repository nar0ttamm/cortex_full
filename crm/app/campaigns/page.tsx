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
          description="Each campaign freezes its audience at launch. Calls run on the server, inside 9:00–20:00 Monday–Saturday in the recipient's timezone, with at most 3 attempts."
          actions={canManage ? <button type="button" className="cf-btn-primary" onClick={() => setOpen(true)}>New campaign</button> : null}
        />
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
                  {['qualify', 'book_meeting', 'site_visit', 'reactivate', 'follow_up', 'announce_offer', 'custom'].map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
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
                    <p className="text-xs text-[var(--fg-muted)]">{c.objective.replace(/_/g, ' ')}{c.project_name ? ` · ${c.project_name}` : ''} · {c.audience_size || 0} leads</p>
                  </div>
                  <Badge tone={TONE[c.status] || 'muted'}>{c.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </Page>
    </AppShell>
  );
}
