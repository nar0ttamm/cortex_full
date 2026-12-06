'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AppShell } from '../../components/AppShell';
import { Page, PageHeader, Section, Metric, MetricGroup, ErrorState, Badge, Notice, fmtNumber, fmtPct } from '../../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useWorkspace } from '../../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Stats = {
  audience: number; eligible: number; calls_attempted: number; connected: number; reached: number;
  interested: number; not_interested: number; callbacks: number; meetings: number; transfers: number;
  suppressed: number; technical_failures: number; talk_minutes: number; conversion_rate: number | null;
};

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const { canManage } = useWorkspace();
  const [campaign, setCampaign] = useState<Record<string, unknown> | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [leads, setLeads] = useState<{ id: string; name: string; phone: string; status: string; attempt_count: number }[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [preview, setPreview] = useState<{ count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState({ project_id: '', statuses: '' });

  const load = useCallback(async () => {
    const headers = await getBackendAuthHeaders();
    const [cRes, lRes, pRes] = await Promise.all([
      fetch(`${API}/v1/campaigns/${params.id}`, { headers, cache: 'no-store' }),
      fetch(`${API}/v1/campaigns/${params.id}/leads`, { headers, cache: 'no-store' }),
      fetch(`${API}/v1/projects?tenantId=ignored`, { headers, cache: 'no-store' }),
    ]);
    const cBody = await cRes.json().catch(() => ({}));
    if (!cRes.ok) throw new Error(cBody.error || 'Campaign not found');
    setCampaign(cBody.campaign);
    setStats(cBody.stats);
    const lBody = await lRes.json().catch(() => ({}));
    setLeads(lBody.leads || []);
    const pBody = await pRes.json().catch(() => ({}));
    setProjects(pBody.projects || []);
    const saved = cBody.campaign?.audience_filter || {};
    setFilter({ project_id: saved.project_id || cBody.campaign?.project_id || '', statuses: (saved.statuses || []).join(',') });
  }, [params.id]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : 'Could not load'));
  }, [load]);

  const act = async (path: string, body?: object) => {
    setError(null);
    setNotice(null);
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/campaigns/${params.id}/${path}`, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'That action failed'); return; }
    setNotice(path === 'refresh-audience' ? `Added ${data.added || 0} leads` : 'Updated');
    await load();
  };

  const saveAudience = async () => {
    const headers = await getBackendAuthHeaders();
    const audience_filter = {
      project_id: filter.project_id || null,
      statuses: filter.statuses.split(',').map((s) => s.trim()).filter(Boolean),
    };
    const res = await fetch(`${API}/v1/campaigns/${params.id}`, {
      method: 'PATCH', headers, body: JSON.stringify({ audience_filter, project_id: filter.project_id || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Could not save the audience'); return; }
    const previewRes = await fetch(`${API}/v1/campaigns/audience-preview`, { method: 'POST', headers, body: JSON.stringify({ audience_filter }) });
    setPreview(await previewRes.json());
    setNotice('Audience saved. It freezes when you launch.');
  };

  const status = String(campaign?.status || '');
  const s = stats;

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Campaign"
          title={String(campaign?.name || 'Campaign')}
          description={<Link href="/campaigns" className="underline">All campaigns</Link>}
          actions={campaign ? <Badge tone={status === 'running' ? 'teal' : status === 'cancelled' ? 'danger' : 'muted'}>{status}</Badge> : null}
        />
        {error && <ErrorState message={error} />}
        {notice && <Notice tone="success">{notice}</Notice>}
        {s && (
          <MetricGroup title="From call records" columns={5}>
            <Metric label="Audience" value={fmtNumber(s.audience)} hint={`${fmtNumber(s.eligible)} eligible`} />
            <Metric label="Attempted" value={fmtNumber(s.calls_attempted)} />
            <Metric label="Connected" value={fmtNumber(s.connected)} />
            <Metric label="Interested" value={fmtNumber(s.interested)} hint={s.conversion_rate != null ? `${s.conversion_rate}% of reached` : undefined} tone="teal" />
            <Metric label="Meetings" value={fmtNumber(s.meetings)} />
            <Metric label="Callbacks" value={fmtNumber(s.callbacks)} />
            <Metric label="Not interested" value={fmtNumber(s.not_interested)} />
            <Metric label="Transfers" value={fmtNumber(s.transfers)} />
            <Metric label="Suppressed" value={fmtNumber(s.suppressed)} />
            <Metric label="Technical failures" value={fmtNumber(s.technical_failures)} hint={`${s.talk_minutes || 0} talk min`} />
          </MetricGroup>
        )}
        {canManage && ['draft', 'scheduled', 'paused'].includes(status) && (
          <Section title="Audience" description="New leads do not join after launch unless you refresh.">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Project
                <select className="cf-input mt-1 w-full" value={filter.project_id} onChange={(e) => setFilter({ ...filter, project_id: e.target.value })}>
                  <option value="">Any project</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className="text-sm">Lead statuses (comma separated)
                <input className="cf-input mt-1 w-full" value={filter.statuses} placeholder="new, contacted" onChange={(e) => setFilter({ ...filter, statuses: e.target.value })} />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="cf-btn-secondary" onClick={() => void saveAudience()}>Save and preview</button>
              {preview && <span className="text-sm text-[var(--fg-muted)]">{fmtNumber(preview.count)} leads match. {fmtPct(preview.count, preview.count)} selected before exclusions for consent and bad numbers.</span>}
            </div>
          </Section>
        )}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {['draft', 'scheduled', 'paused'].includes(status) && <button type="button" className="cf-btn-primary" onClick={() => void act('launch')}>Launch</button>}
            {status === 'draft' && <button type="button" className="cf-btn-secondary" onClick={() => void act('launch', { schedule: true })}>Schedule</button>}
            {['running', 'scheduled'].includes(status) && <button type="button" className="cf-btn-secondary" onClick={() => void act('pause')}>Pause</button>}
            {status === 'paused' && <button type="button" className="cf-btn-primary" onClick={() => void act('resume')}>Resume</button>}
            {['running', 'paused', 'scheduled'].includes(status) && <button type="button" className="cf-btn-secondary" onClick={() => void act('refresh-audience')}>Add eligible leads</button>}
            {!['completed', 'cancelled'].includes(status) && <button type="button" className="cf-btn-secondary" onClick={() => void act('cancel')}>Cancel</button>}
          </div>
        )}
        <Section title="Leads in this campaign">
          {leads.length === 0 ? <p className="text-sm text-[var(--fg-muted)]">No leads yet. Save an audience and launch.</p> : (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {leads.map((l) => (
                <li key={l.id} className="flex items-center justify-between py-2">
                  <span>{l.name} <span className="text-[var(--fg-muted)]">{l.phone}</span></span>
                  <span className="text-xs text-[var(--fg-muted)]">{l.status.replace(/_/g, ' ')} · {l.attempt_count} attempts</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </Page>
    </AppShell>
  );
}
