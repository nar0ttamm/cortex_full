'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AppShell } from '../../components/AppShell';
import { Page, PageHeader, Section, Metric, MetricGroup, ErrorState, EmptyState, Badge, Notice, fmtNumber, fmtPct } from '../../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useWorkspace } from '../../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', scheduled: 'Scheduled', running: 'Running', paused: 'Paused', completed: 'Finished', cancelled: 'Cancelled', failed: 'Failed',
};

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
  const [leads, setLeads] = useState<{ id: string; lead_id?: string; name: string; phone: string; status: string; attempt_count: number }[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [preview, setPreview] = useState<{ count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState({ project_id: '', statuses: '' });
  const [statusOptions, setStatusOptions] = useState<{ key: string; label: string }[]>([]);

  useEffect(() => {
    void fetch('/api/crm-data?action=lead-statuses')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setStatusOptions(((d?.statuses || []) as { key: string; label: string; archived?: boolean }[]).filter((s) => !s.archived)))
      .catch(() => setStatusOptions([]));
  }, []);

  const selectedStatuses = filter.statuses.split(',').map((s) => s.trim()).filter(Boolean);
  const toggleStatus = (key: string) => {
    const next = selectedStatuses.includes(key) ? selectedStatuses.filter((s) => s !== key) : [...selectedStatuses, key];
    setFilter({ ...filter, statuses: next.join(',') });
  };

  const load = useCallback(async () => {
    const headers = await getBackendAuthHeaders();
    const [cRes, lRes, pRes] = await Promise.all([
      fetch(`${API}/v1/campaigns/${params.id}`, { headers, cache: 'no-store' }),
      fetch(`${API}/v1/campaigns/${params.id}/leads`, { headers, cache: 'no-store' }),
      fetch(`${API}/v1/projects`, { headers, cache: 'no-store' }),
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

  const CONFIRM: Record<string, string> = {
    launch: 'Launch this campaign? The list of leads is fixed now. Calls only start when calling is switched on for the product.',
    cancel: 'Cancel this campaign? It cannot be restarted. Leads stay in your CRM.',
    pause: 'Pause this campaign? No new calls start until you resume it.',
  };

  const act = async (path: string, body?: object) => {
    const key = path === 'launch' && (body as { schedule?: boolean } | undefined)?.schedule ? '' : path;
    if (CONFIRM[key] && !window.confirm(CONFIRM[key])) return;
    setError(null);
    setNotice(null);
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/campaigns/${params.id}/${path}`, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'That action failed'); return; }
    const done: Record<string, string> = {
      'refresh-audience': `Added ${data.added || 0} leads.`,
      launch: (body as { schedule?: boolean } | undefined)?.schedule ? 'Scheduled.' : 'Launched.',
      pause: 'Paused.',
      resume: 'Resumed.',
      cancel: 'Cancelled.',
    };
    setNotice(done[path] || 'Saved.');
    await load();
  };

  const [startAt, setStartAt] = useState('');
  const scheduleAt = async () => {
    const when = new Date(startAt);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) { setError('Pick a start time in the future.'); return; }
    if (!window.confirm(`Schedule this campaign to start ${when.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}? The list of leads is fixed now.`)) return;
    setError(null);
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/campaigns/${params.id}`, { method: 'PATCH', headers, body: JSON.stringify({ starts_at: when.toISOString() }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Could not set the start time'); return; }
    await act('launch', { schedule: true });
  };

  const context = (campaign?.context || {}) as { kind?: string; enabled?: boolean };
  const evergreen = context.kind === 'evergreen';

  const setEvergreen = async (enabled: boolean) => {
    if (enabled && !window.confirm('Switch on New enquiries for this project? New leads will be added to this campaign. Calls still only start when calling is switched on for the product.')) return;
    setError(null);
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/campaigns/${params.id}`, {
      method: 'PATCH', headers, body: JSON.stringify({ context: { ...context, enabled } }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Could not change the switch'); return; }
    setNotice(enabled ? 'New enquiries is on for this project.' : 'New enquiries is off for this project.');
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
    setPreview(previewRes.ok ? await previewRes.json() : null);
    setNotice('Audience saved. The list is fixed when you launch.');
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
          actions={campaign ? <Badge tone={status === 'running' ? 'teal' : status === 'cancelled' ? 'danger' : 'muted'}>{STATUS_LABEL[status] || status}</Badge> : null}
        />
        {error && !campaign ? (
          <EmptyState title="Campaign not found" description={error} action={<Link href="/campaigns" className="cf-btn-secondary !px-4 !py-2 text-sm">All campaigns</Link>} />
        ) : error ? <ErrorState message={error} /> : null}
        {notice && <Notice tone="success">{notice}</Notice>}
        {evergreen && canManage && (
          <Section title="New enquiries switch" description="When this is on, new leads for this project join this campaign. It starts off.">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`text-sm font-semibold ${context.enabled ? 'text-[var(--teal)]' : 'text-[var(--fg-muted)]'}`}>{context.enabled ? 'On' : 'Off'}</span>
              <button type="button" className={context.enabled ? 'cf-btn-secondary' : 'cf-btn-primary'} onClick={() => void setEvergreen(!context.enabled)}>
                {context.enabled ? 'Switch off' : 'Switch on'}
              </button>
            </div>
          </Section>
        )}
        {s && (
          <MetricGroup title="Results" columns={5}>
            <Metric label="Audience" value={fmtNumber(s.audience)} hint={`${fmtNumber(s.eligible)} eligible`} />
            <Metric label="Attempted" value={fmtNumber(s.calls_attempted)} />
            <Metric label="Connected" value={fmtNumber(s.connected)} />
            <Metric label="Interested" value={fmtNumber(s.interested)} hint={s.conversion_rate != null ? `${s.conversion_rate}% of reached` : undefined} tone="teal" />
            <Metric label="Meetings" value={fmtNumber(s.meetings)} />
            <Metric label="Callbacks" value={fmtNumber(s.callbacks)} />
            <Metric label="Not interested" value={fmtNumber(s.not_interested)} />
            <Metric label="Transfers" value={fmtNumber(s.transfers)} />
            <Metric label="Skipped (opted out)" value={fmtNumber(s.suppressed)} />
            <Metric label="Technical failures" value={fmtNumber(s.technical_failures)} hint={`${s.talk_minutes || 0} minutes talked`} />
          </MetricGroup>
        )}
        {canManage && ['draft', 'scheduled', 'paused'].includes(status) && (
          <Section title="Who to call" description="Pick a project and which lead statuses to include. New leads do not join after launch unless you press Add eligible leads.">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm">Project
                <select className="cf-input mt-1 w-full" value={filter.project_id} onChange={(e) => setFilter({ ...filter, project_id: e.target.value })}>
                  <option value="">Any project</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <fieldset className="text-sm">
                <legend>Lead statuses</legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {statusOptions.map((option) => (
                    <label key={option.key} className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${selectedStatuses.includes(option.key) ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--fg-muted)]'}`}>
                      <input type="checkbox" className="sr-only" checked={selectedStatuses.includes(option.key)} onChange={() => toggleStatus(option.key)} />
                      {option.label}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-[var(--fg-muted)]">Nothing picked means every status.</p>
              </fieldset>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="cf-btn-secondary" onClick={() => void saveAudience()}>Save and count</button>
              {preview && <span className="text-sm text-[var(--fg-muted)]">{fmtNumber(preview.count)} leads match. People who opted out or have a bad number are left out at launch.</span>}
            </div>
          </Section>
        )}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {['draft', 'scheduled', 'paused'].includes(status) && <button type="button" className="cf-btn-primary" onClick={() => void act('launch')}>Launch</button>}
            {status === 'draft' && (
              <span className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="start-at">Start at</label>
                <input id="start-at" type="datetime-local" className="cf-input !w-auto !py-2 text-sm" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
                <button type="button" className="cf-btn-secondary" disabled={!startAt || new Date(startAt).getTime() <= Date.now()} onClick={() => void scheduleAt()}>Schedule</button>
              </span>
            )}
            {['running', 'scheduled'].includes(status) && <button type="button" className="cf-btn-secondary" onClick={() => void act('pause')}>Pause</button>}
            {status === 'paused' && <button type="button" className="cf-btn-primary" onClick={() => void act('resume')}>Resume</button>}
            {['running', 'paused', 'scheduled'].includes(status) && <button type="button" className="cf-btn-secondary" onClick={() => void act('refresh-audience')}>Add eligible leads</button>}
            {!['completed', 'cancelled'].includes(status) && <button type="button" className="cf-btn-secondary text-red-600" onClick={() => void act('cancel')}>Cancel campaign</button>}
          </div>
        )}
        <Section title="Leads in this campaign">
          {leads.length === 0 ? <p className="text-sm text-[var(--fg-muted)]">No leads yet. Save an audience and launch.</p> : (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {leads.map((l) => (
                <li key={l.id} className="flex items-center justify-between py-2">
                  <Link href={`/leads/${l.lead_id || l.id}`} className="hover:text-[var(--accent)]">{l.name} <span className="text-[var(--fg-muted)]">{l.phone}</span></Link>
                  <span className="text-xs text-[var(--fg-muted)]">{(l.status || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())} · {l.attempt_count} {l.attempt_count === 1 ? 'try' : 'tries'}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </Page>
    </AppShell>
  );
}
