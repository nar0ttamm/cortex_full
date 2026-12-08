'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AppShell } from './components/AppShell';
import { Page, PageHeader, Section, Metric, MetricGroup, EmptyState, ErrorState, Skeleton, Notice, Badge, fmtNumber, fmtPct } from './components/ui';
import { BarChart, Funnel, HorizontalBars, CHART_COLORS } from './components/dashboard/DashboardAnalyticsCharts';
import { useWorkspace } from './contexts/WorkspaceContext';
import { outcomeLabel } from '@/lib/callStatusUi';
import type { DashboardAnalyticsPayload, DashboardOverview, RecentActivity } from '@/types';

type SetupStep = { id: string; label: string; description: string; href: string; done: boolean; required: boolean };

const PRESETS = [
  { id: '7', label: '7 days', days: 7 },
  { id: '30', label: '30 days', days: 30 },
  { id: '90', label: '90 days', days: 90 },
] as const;

function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatTimeAgo(timestamp: string): string {
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return '';
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function fmtSeconds(sec: number | null | undefined) {
  if (sec == null || !sec) return '—';
  if (sec < 90) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${(sec / 3600).toFixed(1)} h`;
}

function labelize(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function downloadCsv(overview: DashboardOverview) {
  const rows: (string | number)[][] = [
    ['Section', 'Metric', 'Value'],
    ['Period', 'From', overview.from],
    ['Period', 'To', overview.to],
    ['Leads', 'Total', overview.leads.total],
    ['Leads', 'New', overview.leads.new],
    ['Leads', 'Unassigned', overview.leads.unassigned],
    ['Leads', 'Interested or better', overview.leads.interested],
    ['Leads', 'Confirmed', overview.leads.confirmed],
    ['Leads', 'Conversion rate %', overview.leads.conversion_rate],
    ['AI calls', 'Attempted', overview.calls.attempted],
    ['AI calls', 'Connected', overview.calls.connected],
    ['AI calls', 'Completed', overview.calls.completed],
    ['AI calls', 'Queued now', overview.calls.queued],
    ['AI calls', 'System failures (not dialed)', overview.calls.system_failed],
    ['AI calls', 'Billable minutes', overview.calls.billable_minutes],
    ['Appointments', 'Scheduled in period', overview.appointments],
    ...overview.sources.map((s) => ['Source', s.source, s.count]),
    ...overview.calls.outcomes.map((o) => ['Call outcome', o.outcome, o.count]),
    ...overview.team.map((t) => ['Team', t.name, t.leads]),
  ];
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `cortexflow-dashboard-${overview.from}-to-${overview.to}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function DashboardPage() {
  const { workspace, canManage } = useWorkspace();
  const today = istToday();
  const [range, setRange] = useState({ from: shiftDays(today, -29), to: today });
  const [draft, setDraft] = useState(range);
  const [preset, setPreset] = useState<string>('30');
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [analytics, setAnalytics] = useState<DashboardAnalyticsPayload | null>(null);
  const [activities, setActivities] = useState<RecentActivity[]>([]);
  const [setup, setSetup] = useState<SetupStep[] | null>(null);
  const [hideSetup, setHideSetup] = useState(false);
  const [setupMinimized, setSetupMinimized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams(range);
      const [statsRes, activityRes] = await Promise.all([
        fetch(`/api/stats?${params}`, { cache: 'no-store' }),
        fetch('/api/activity', { cache: 'no-store' }),
      ]);
      if (!statsRes.ok) {
        const body = await statsRes.json().catch(() => ({}));
        throw new Error(body.error || 'Could not load the dashboard.');
      }
      const data = await statsRes.json();
      if (!data.overview) throw new Error('The reporting service did not respond. Retry in a moment.');
      setOverview(data.overview);
      setAnalytics(data.analytics ?? null);
      if (activityRes.ok) setActivities((await activityRes.json()).activities || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the dashboard.');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { void load(); }, [load]);

  const [statusNames, setStatusNames] = useState<Record<string, string>>({});
  useEffect(() => {
    fetch('/api/crm-data?action=lead-statuses', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const map: Record<string, string> = {};
        for (const s of (d?.statuses || []) as { key: string; label: string }[]) map[s.key] = s.label;
        setStatusNames(map);
      })
      .catch(() => {});
  }, []);
  const statusName = (key: string) => statusNames[key] || labelize(key);

  useEffect(() => {
    setHideSetup(localStorage.getItem('cf-hide-setup') === 'true');
    setSetupMinimized(localStorage.getItem('cf-setup-minimized') === 'true');
    fetch('/api/setup-status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSetup(d?.steps ?? null))
      .catch(() => setSetup(null));
  }, []);

  const applyPreset = (days: number, id: string) => {
    const next = { from: shiftDays(today, -(days - 1)), to: today };
    setPreset(id);
    setDraft(next);
    setRange(next);
  };

  const c = analytics?.conversion ?? null;
  const funnel = useMemo(() => (c ? [
    { label: 'Leads', value: c.funnel.leads, color: 'var(--accent)' },
    { label: 'Contacted', value: c.funnel.called, color: 'var(--teal)' },
    { label: 'Connected', value: c.funnel.connected, color: '#3d9d93' },
    { label: 'Qualified', value: c.funnel.qualified, color: 'var(--gold)' },
    { label: 'Appointments', value: c.funnel.appointments, color: '#f06a3a' },
    { label: 'Confirmed', value: c.funnel.confirmed, color: 'var(--accent)' },
  ] : []), [c]);

  const setupRemaining = setup?.filter((s) => !s.done) ?? [];
  const showSetup = canManage && setup && setupRemaining.length > 0 && !(hideSetup && setupRemaining.every((s) => !s.required));
  const o = overview;
  const attentionTotal = o ? o.attention.stale_unassigned + o.attention.uncontacted + o.attention.needs_project : 0;

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow={workspace?.tenantName || undefined}
          title={workspace?.fullName ? `Welcome back, ${workspace.fullName.split(' ')[0]}` : 'Dashboard'}
          description="How your pipeline and AI calling performed in the selected period. Dates use India Standard Time."
          actions={
            <>
              <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] p-1" role="group" aria-label="Reporting period">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.days, p.id)}
                    aria-pressed={preset === p.id}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${preset === p.id ? 'bg-[var(--accent)] text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <form
                className="flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.from > draft.to) { setError('The start date must be on or before the end date.'); return; }
                  setPreset('custom');
                  setRange(draft);
                }}
              >
                <label className="sr-only" htmlFor="dash-from">From</label>
                <input id="dash-from" type="date" max={draft.to} value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} className="rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--fg)]" />
                <span className="text-xs text-[var(--fg-muted)]">to</span>
                <label className="sr-only" htmlFor="dash-to">To</label>
                <input id="dash-to" type="date" min={draft.from} max={today} value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} className="rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--fg)]" />
                <button type="submit" className="cf-btn-secondary !px-3 !py-1.5 text-xs">Apply</button>
              </form>
              <button type="button" disabled={!o} onClick={() => o && downloadCsv(o)} className="cf-btn-secondary !px-3 !py-1.5 text-xs disabled:opacity-50">
                Export CSV
              </button>
            </>
          }
        />

        {showSetup && setupMinimized && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
            <p className="min-w-0 flex-1 text-sm font-medium text-[var(--fg)]">
              Finish setting up your workspace
              <span className="ml-2 text-xs font-normal text-[var(--fg-muted)]">{setup!.length - setupRemaining.length} of {setup!.length} done</span>
            </p>
            <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-[var(--bg-warm)] sm:block">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${((setup!.length - setupRemaining.length) / setup!.length) * 100}%` }} />
            </div>
            <button type="button" onClick={() => { localStorage.setItem('cf-setup-minimized', 'false'); setSetupMinimized(false); }} className="cf-btn-secondary !px-3 !py-1.5 text-xs">
              Show steps
            </button>
          </div>
        )}

        {showSetup && !setupMinimized && (
          <Section
            title={`Finish setting up · ${setup!.length - setupRemaining.length} of ${setup!.length} done`}
            description="Required steps give the AI agent what it needs to sell for you. Optional steps can be done any time."
            actions={
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => { localStorage.setItem('cf-setup-minimized', 'true'); setSetupMinimized(true); }} className="rounded-full px-3 py-1 text-xs font-semibold text-[var(--fg-muted)] hover:bg-[var(--bg-warm)] hover:text-[var(--fg)]" aria-label="Minimize setup steps">
                  Minimize
                </button>
                {!setupRemaining.some((s) => s.required) && (
                  <button type="button" onClick={() => { localStorage.setItem('cf-hide-setup', 'true'); setHideSetup(true); }} className="rounded-full px-3 py-1 text-xs font-semibold text-[var(--fg-muted)] hover:bg-[var(--bg-warm)] hover:text-[var(--fg)]">
                    Hide
                  </button>
                )}
              </div>
            }
          >
            <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-[var(--bg-warm)]">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${((setup!.length - setupRemaining.length) / setup!.length) * 100}%` }} />
            </div>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {setup!.map((step) => (
                <li key={step.id}>
                  <Link href={step.href} className={`flex h-full items-start gap-3 rounded-xl border px-3 py-3 transition-colors ${step.done ? 'border-transparent bg-[var(--bg-warm)]/60' : 'border-[var(--border)] hover:border-[var(--accent)]/40'}`}>
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${step.done ? 'bg-[var(--teal)] text-white' : 'border border-[var(--border)] text-[var(--fg-muted)]'}`}>
                      {step.done ? '✓' : ''}
                    </span>
                    <span className="min-w-0">
                      <span className={`flex items-center gap-2 text-sm font-semibold ${step.done ? 'text-[var(--fg-muted)] line-through' : 'text-[var(--fg)]'}`}>
                        {step.label}
                        {!step.done && step.required && <Badge tone="accent">Required</Badge>}
                      </span>
                      {!step.done && <span className="mt-0.5 block text-xs text-[var(--fg-muted)]">{step.description}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {error && <ErrorState message={error} onRetry={() => void load()} />}

        {loading && !o ? (
          <div className="space-y-6">
            {[0, 1].map((g) => (
              <div key={g} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
              </div>
            ))}
            <Skeleton className="h-72" />
          </div>
        ) : o ? (
          <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
            <MetricGroup title="Pipeline" columns={5}>
              <Metric label="New leads" value={fmtNumber(o.leads.total)} hint={`${fmtNumber(o.leads.new)} still new`} href="/leads" />
              <Metric label="Unassigned" value={fmtNumber(o.leads.unassigned)} hint={`${fmtNumber(o.leads.assigned)} assigned`} tone={o.leads.unassigned ? 'gold' : 'default'} href="/leads?assignment=unassigned" />
              <Metric label="Interested or better" value={fmtNumber(o.leads.interested)} hint={fmtPct(o.leads.interested, o.leads.total) + ' of leads'} tone="teal" href="/leads?status=interested,appointment_scheduled,confirmed" />
              <Metric label="Confirmed" value={fmtNumber(o.leads.confirmed)} hint={`${o.leads.conversion_rate}% conversion`} tone="accent" href="/leads?status=confirmed" />
              <Metric label="Site visits" value={fmtNumber(o.appointments)} hint={`${fmtNumber(o.appointments_upcoming_week)} in the next 7 days`} href="/appointments" />
            </MetricGroup>

            <MetricGroup title="Follow-through" columns={3}>
              <Metric label="Time to first contact" value={o.pace?.median_first_contact_seconds == null ? '—' : fmtSeconds(o.pace.median_first_contact_seconds)} hint={o.pace ? `${o.pace.within_5_minutes} of ${o.pace.contacted} within 5 minutes` : 'No contacted leads in this period'} />
              <Metric label="Show-up rate" value={o.pace?.show_up_rate == null ? '—' : `${o.pace.show_up_rate}%`} hint="Completed visits divided by completed plus no-shows" href="/appointments" />
              <Metric label="Visits needing an outcome" value={fmtNumber(o.pace?.visits_needing_outcome || 0)} hint="Started more than 30 minutes ago" tone={o.pace?.visits_needing_outcome ? 'gold' : 'default'} href="/appointments" />
            </MetricGroup>

            <MetricGroup title="Calls" columns={5}>
              <Metric label="Calls attempted" value={fmtNumber(o.calls.attempted)} hint="Calls the AI placed" href="/calls" />
              <Metric label="Connected" value={fmtNumber(o.calls.connected)} hint={o.calls.attempted ? `${fmtPct(o.calls.connected, o.calls.attempted)} picked up` : 'No calls in this period'} tone="teal" href="/calls" />
              <Metric label="Completed" value={fmtNumber(o.calls.completed)} hint={o.calls.completed ? `Average talk ${fmtSeconds(o.calls.avg_duration_seconds)}` : 'No completed calls'} href="/calls" />
              <Metric label="Queued" value={fmtNumber(o.calls.queued)} hint={o.calls.in_progress ? `${o.calls.in_progress} in progress` : 'Calling is off, so these wait'} />
              <Metric label="System failures" value={fmtNumber(o.calls.system_failed)} hint="Failed on our side, never went out" tone={o.calls.system_failed ? 'danger' : 'default'} href="/calls?view=failed" />
            </MetricGroup>

            <div className="grid gap-6 lg:grid-cols-3">
              <Section title="Needs attention" description="Leads that are waiting on your team." className="lg:col-span-1">
                {attentionTotal === 0 && !(c?.needsAttention.length) ? (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">Nothing is waiting on you right now.</p>
                ) : (
                  <div className="space-y-4">
                    <ul className="space-y-2 text-sm">
                      {o.attention.stale_unassigned > 0 && (
                        <li><Link href="/leads?assignment=unassigned" className="flex justify-between rounded-xl bg-[var(--gold-soft)] px-3 py-2 hover:opacity-90"><span>Unassigned for over a day</span><span className="font-semibold tabular-nums">{o.attention.stale_unassigned}</span></Link></li>
                      )}
                      {o.attention.uncontacted > 0 && (
                        <li><Link href="/leads?status=new" className="flex justify-between rounded-xl bg-[var(--accent-soft)] px-3 py-2 hover:opacity-90"><span>New and never reached</span><span className="font-semibold tabular-nums">{o.attention.uncontacted}</span></Link></li>
                      )}
                      {o.attention.needs_project > 0 && (
                        <li><Link href="/leads?needs_project=1" className="flex justify-between rounded-xl bg-[var(--bg-warm)] px-3 py-2 hover:opacity-90"><span>Missing a project (AI cannot call)</span><span className="font-semibold tabular-nums">{o.attention.needs_project}</span></Link></li>
                      )}
                    </ul>
                    {c && c.needsAttention.length > 0 && (
                      <ul className="divide-y divide-[var(--border)]">
                        {c.needsAttention.slice(0, 5).map((row) => (
                          <li key={row.id}>
                            <Link href={`/leads/${row.id}`} className="block py-2.5 hover:text-[var(--accent)]">
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold">{row.name}</span>
                                {row.score != null && <span className="text-xs tabular-nums text-[var(--fg-muted)]">{row.score}/100</span>}
                              </span>
                              <span className="block truncate text-xs text-[var(--fg-muted)]">
                                {[row.requirement, row.location, row.next_action ? labelize(row.next_action) : null].filter(Boolean).join(' · ') || 'Review next step'}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </Section>

              <Section title="Conversion, all time" description="Every lead in the workspace, counted once by the furthest stage reached. The date range above does not apply here." className="lg:col-span-2">
                {funnel.length && funnel[0].value > 0 ? (
                  <Funnel steps={funnel} hrefFor={(label) => ({ Leads: '/leads', Contacted: '/calls', Connected: '/calls', Qualified: '/leads?status=interested', Appointments: '/appointments', Confirmed: '/leads?status=confirmed' } as Record<string, string>)[label]} />
                ) : (
                  <EmptyState title="No leads in this period" description="Pick a wider period, or add leads to see the funnel." action={<Link href="/data" className="cf-btn-secondary !px-4 !py-2 text-sm">Add leads</Link>} />
                )}
                {c && (
                  <p className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--fg-muted)]">
                    Estimated pipeline:{' '}
                    {c.estimatedPipeline == null ? (
                      <Link href="/tenant" className="font-semibold text-[var(--accent)] underline">set an average deal value in Workspace</Link>
                    ) : (
                      <span className="font-semibold text-[var(--fg)]">{new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(c.estimatedPipeline)}</span>
                    )}
                  </p>
                )}
              </Section>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Section title="Lead sources" description="Where leads came from and how far they progressed.">
                {o.sources.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No leads in this period.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                          <th className="pb-2 font-semibold">Source</th>
                          <th className="pb-2 text-right font-semibold">Leads</th>
                          <th className="pb-2 text-right font-semibold">Interested</th>
                          <th className="pb-2 text-right font-semibold">Confirmed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {o.sources.map((s) => (
                          <tr key={s.source}>
                            <td className="py-2"><Link href={`/leads?source=${encodeURIComponent(s.source)}`} className="font-medium hover:text-[var(--accent)]">{labelize(s.source)}</Link></td>
                            <td className="py-2 text-right tabular-nums">{s.count}</td>
                            <td className="py-2 text-right tabular-nums">{s.interested}<span className="ml-1.5 text-xs text-[var(--fg-muted)]">({fmtPct(s.interested, s.count)})</span></td>
                            <td className="py-2 text-right tabular-nums">{s.confirmed}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              <Section title="How calls ended" description="Calls that went out. Failures on our side are left out.">
                {o.calls.outcomes.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No AI calls in this period.</p>
                ) : (
                  <HorizontalBars
                    data={o.calls.outcomes.map((row, i) => ({ label: outcomeLabel(row.outcome), value: row.count, color: CHART_COLORS[i % CHART_COLORS.length] }))}
                    hrefFor={() => '/calls'}
                  />
                )}
              </Section>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Section title="New leads over time">
                {analytics && analytics.trend.some((d) => d.value > 0) ? (
                  <BarChart data={analytics.trend.map((d) => ({ ...d, color: 'var(--accent)' }))} hrefFor={() => '/leads'} />
                ) : (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No leads in this period.</p>
                )}
              </Section>
              <Section title="Lead status">
                {o.statuses.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No leads in this period.</p>
                ) : (
                  <HorizontalBars
                    data={o.statuses.map((s, i) => ({ label: statusName(s.status), value: s.count, color: CHART_COLORS[i % CHART_COLORS.length] }))}
                    hrefFor={(label) => `/leads?status=${encodeURIComponent(o.statuses.find((s) => statusName(s.status) === label)?.status || '')}`}
                  />
                )}
              </Section>
            </div>

            <div className="grid gap-6 lg:grid-cols-5">
              {canManage && (
                <Section title="Team performance" description="Leads created in this period, by owner." className="lg:col-span-3" actions={<Link href="/leaderboard" className="text-xs font-semibold text-[var(--accent)]">Leaderboard</Link>}>
                  {o.team.length === 0 ? (
                    <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No leads in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                            <th className="pb-2 font-semibold">Owner</th>
                            <th className="pb-2 text-right font-semibold">Leads</th>
                            <th className="pb-2 text-right font-semibold">Interested</th>
                            <th className="pb-2 text-right font-semibold">Confirmed</th>
                            <th className="pb-2 text-right font-semibold">Conversion</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {o.team.map((t) => (
                            <tr key={t.profile_id || 'unassigned'}>
                              <td className={`py-2 font-medium ${t.profile_id ? '' : 'text-[var(--fg-muted)]'}`}>{t.name}</td>
                              <td className="py-2 text-right tabular-nums">{t.leads}</td>
                              <td className="py-2 text-right tabular-nums">{t.interested}</td>
                              <td className="py-2 text-right tabular-nums">{t.confirmed}</td>
                              <td className="py-2 text-right tabular-nums">{fmtPct(t.confirmed, t.leads)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Section>
              )}
              <Section title="Recent activity" className={canManage ? 'lg:col-span-2' : 'lg:col-span-5'}>
                {activities.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No recent activity.</p>
                ) : (
                  <ul className="divide-y divide-[var(--border)]">
                    {activities.slice(0, 8).map((act, i) => {
                      const body = (
                        <>
                          <span className="block text-sm text-[var(--fg)]">{act.message}</span>
                          <span className="text-xs text-[var(--fg-muted)]">{formatTimeAgo(act.timestamp)}</span>
                        </>
                      );
                      return (
                        <li key={i} className="py-2.5">
                          {act.leadId ? <Link href={`/leads/${act.leadId}`} className="block hover:text-[var(--accent)]">{body}</Link> : body}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Section>
            </div>

            {o.calls.system_failed > 0 && (
              <Notice tone="warn">
                {fmtNumber(o.calls.system_failed)} dial requests in this period failed before reaching the carrier. They are not counted as calls.{' '}
                <Link href="/calls?view=failed" className="font-semibold underline">Review failures</Link>
              </Notice>
            )}
          </div>
        ) : null}
      </Page>
    </AppShell>
  );
}
