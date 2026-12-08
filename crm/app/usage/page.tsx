'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, Metric, MetricGroup, ErrorState, Skeleton, Notice, fmtNumber, fmtPct } from '../components/ui';
import { HorizontalBars, CHART_COLORS } from '../components/dashboard/DashboardAnalyticsCharts';
import { useTenantId } from '@/app/hooks/useTenantId';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import type { CallMetrics } from '@/types';
import { outcomeLabel } from '@/lib/callStatusUi';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type UsageResponse = {
  month: string;
  plan: string | null;
  trial_ends_at: string | null;
  limits: Record<string, number> | null;
  calls: CallMetrics & { outcomes: { outcome: string; count: number }[] };
  messages: {
    email_sent: number; email_failed: number; email_attempted: number;
    whatsapp_sent: number; whatsapp_failed: number; whatsapp_attempted: number;
    inbound: number;
  };
  appointments_booked: number;
  leads_created: number;
  active_users: number;
  ai_tokens: { input_estimated: number; output_estimated: number };
  ledger: { meter: string; unit: string; quantity: number }[];
  history: { month: string; attempted: number; connected: number; system_failed: number }[];
};

type Quality = {
  total_calls: number;
  pickup_rate_pct: number;
  avg_talk_duration_seconds: number;
  avg_tool_calls_per_call: number;
  avg_silence_events: number;
  avg_barge_in_events: number;
};

function thisMonth() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
}

function monthLabel(m: string) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function fmtMinutes(min: number) {
  if (!min) return '0 min';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? `${h}h ${m}m` : `${min % 1 === 0 ? min : min.toFixed(1)} min`;
}

function fmtDuration(sec: number) {
  if (!sec) return '—';
  const m = Math.floor(sec / 60);
  return m > 0 ? `${m}m ${sec % 60}s` : `${sec}s`;
}

function limitHint(used: number, limit: number | undefined) {
  if (!limit) return undefined;
  return `${fmtNumber(Math.max(limit - used, 0))} of ${fmtNumber(limit)} left`;
}

export default function UsagePage() {
  const { tenantId, ready } = useTenantId();
  const [month, setMonth] = useState(thisMonth());
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!tenantId || !API) return;
    setLoading(true);
    setError(null);
    try {
      const headers = await getBackendAuthHeaders();
      const start = `${month}-01T00:00:00Z`;
      const end = `${shiftMonth(month, 1)}-01T00:00:00Z`;
      const [uRes, qRes] = await Promise.all([
        fetch(`${API}/v1/calls/usage/${encodeURIComponent(tenantId)}?month=${month}`, { headers, cache: 'no-store' }),
        fetch(`${API}/v1/calls/analytics?tenant_id=${encodeURIComponent(tenantId)}&from=${start}&to=${end}`, { headers, cache: 'no-store' }),
      ]);
      if (!uRes.ok) {
        const body = await uRes.json().catch(() => ({}));
        throw new Error(body.error || `Usage request failed (${uRes.status})`);
      }
      setUsage(await uRes.json());
      setQuality(qRes.ok ? (await qRes.json()).summary : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load usage.');
    } finally {
      setLoading(false);
    }
  }, [tenantId, month]);

  useEffect(() => {
    if (ready && tenantId) void load();
  }, [ready, tenantId, load]);

  const u = usage;
  const isCurrent = month === thisMonth();
  const limits = u?.limits || {};

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Settings"
          title="Usage and plan"
          description="What your workspace used this month. Calls that failed on our side are shown separately and never count."
          actions={
            <div className="flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] p-1">
              <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} className="rounded-full px-2.5 py-1 text-sm text-[var(--fg-muted)] hover:text-[var(--fg)]" aria-label="Previous month">‹</button>
              <span className="min-w-[8.5rem] text-center text-xs font-semibold text-[var(--fg)]">{monthLabel(month)}</span>
              <button type="button" disabled={isCurrent} onClick={() => setMonth((m) => shiftMonth(m, 1))} className="rounded-full px-2.5 py-1 text-sm text-[var(--fg-muted)] hover:text-[var(--fg)] disabled:opacity-30" aria-label="Next month">›</button>
            </div>
          }
        />

        {error && <ErrorState message={error} onRetry={() => void load()} />}

        {(loading && !u) || !ready ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
          </div>
        ) : u ? (
          <div className={`space-y-6 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
            <Notice>
              Plan: <span className="font-semibold capitalize">{u.plan || 'Not set'}</span>
              {u.trial_ends_at && new Date(u.trial_ends_at) > new Date() && <> · Trial ends {new Date(u.trial_ends_at).toLocaleDateString('en-IN')}</>}
              {' · '}
              {Object.keys(limits).length
                ? 'The amounts left below come from your plan.'
                : 'Your workspace has no limits set, so nothing is capped.'}
            </Notice>

            <MetricGroup title="AI calling" columns={5}>
              <Metric label="Calls attempted" value={fmtNumber(u.calls.attempted)} hint={limitHint(u.calls.attempted, limits.ai_calls) || 'Calls the AI tried to place'} />
              <Metric label="Connected" value={fmtNumber(u.calls.connected)} hint={`${fmtPct(u.calls.connected, u.calls.attempted)} pickup`} tone="teal" />
              <Metric label="Billable minutes" value={fmtMinutes(u.calls.billable_minutes)} hint={limitHint(u.calls.billable_minutes, limits.call_minutes) || 'Calls of 10s or more, in 30s steps'} tone="accent" />
              <Metric label="Average talk time" value={fmtDuration(u.calls.avg_duration_seconds)} hint={`${fmtNumber(u.calls.no_answer)} no answer or busy`} />
              <Metric label="System failures" value={fmtNumber(u.calls.system_failed)} hint="Not billed. The call never went out." tone={u.calls.system_failed ? 'danger' : 'default'} href="/calls?view=failed" />
            </MetricGroup>

            <MetricGroup title="Messages and workspace" columns={5}>
              <Metric label="Emails sent" value={fmtNumber(u.messages.email_sent)} hint={u.messages.email_failed ? `${u.messages.email_failed} failed` : limitHint(u.messages.email_sent, limits.emails)} />
              <Metric label="WhatsApp sent" value={fmtNumber(u.messages.whatsapp_sent)} hint={u.messages.whatsapp_failed ? `${u.messages.whatsapp_failed} failed` : limitHint(u.messages.whatsapp_sent, limits.whatsapp)} />
              <Metric label="Site visits booked" value={fmtNumber(u.appointments_booked)} href="/appointments" />
              <Metric label="Leads created" value={fmtNumber(u.leads_created)} hint={limitHint(u.leads_created, limits.leads)} />
              <Metric label="Active users" value={fmtNumber(u.active_users)} hint={limitHint(u.active_users, limits.users)} />
            </MetricGroup>

            <div className="grid gap-6 lg:grid-cols-2">
              <Section title="How calls ended" description="Calls that went out this month.">
                {u.calls.outcomes.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No AI calls this month.</p>
                ) : (
                  <HorizontalBars data={u.calls.outcomes.map((o, i) => ({ label: outcomeLabel(o.outcome), value: o.count, color: CHART_COLORS[i % CHART_COLORS.length] }))} />
                )}
              </Section>

              <Section title="Last six months" description="Attempted and connected calls by month.">
                {u.history.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--fg-muted)]">No call history yet.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                        <th className="pb-2 font-semibold">Month</th>
                        <th className="pb-2 text-right font-semibold">Attempted</th>
                        <th className="pb-2 text-right font-semibold">Connected</th>
                        <th className="pb-2 text-right font-semibold">System failures</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {u.history.map((h) => (
                        <tr key={h.month}>
                          <td className="py-2"><button type="button" onClick={() => setMonth(h.month)} className="font-medium hover:text-[var(--accent)]">{monthLabel(h.month)}</button></td>
                          <td className="py-2 text-right tabular-nums">{fmtNumber(h.attempted)}</td>
                          <td className="py-2 text-right tabular-nums">{fmtNumber(h.connected)}</td>
                          <td className="py-2 text-right tabular-nums text-[var(--fg-muted)]">{fmtNumber(h.system_failed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Section>
            </div>

            <Section title="Call quality" description="Measured by the AI agent during calls.">
              {!quality || !quality.total_calls ? (
                <p className="py-4 text-center text-sm text-[var(--fg-muted)]">No call-quality data for this month.</p>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                  {[
                    ['Calls measured', fmtNumber(quality.total_calls)],
                    ['Pickup confirmed', `${quality.pickup_rate_pct}%`],
                    ['Avg talk', fmtDuration(quality.avg_talk_duration_seconds)],
                    ['Product lookups', String(quality.avg_tool_calls_per_call)],
                    ['Silences', String(quality.avg_silence_events)],
                    ['Interruptions', String(quality.avg_barge_in_events)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">{label}</p>
                      <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--fg)]">{value}</p>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            {(u.ai_tokens.input_estimated > 0 || u.ledger.length > 0) && (
              <Section title="Other usage" description="Messages and AI work counted by our providers.">
                <ul className="grid gap-3 text-sm sm:grid-cols-3">
                  {u.ai_tokens.input_estimated > 0 && <li>AI input tokens (estimated): <span className="font-semibold">{fmtNumber(u.ai_tokens.input_estimated)}</span></li>}
                  {u.ai_tokens.output_estimated > 0 && <li>AI output tokens (estimated): <span className="font-semibold">{fmtNumber(u.ai_tokens.output_estimated)}</span></li>}
                  {u.ledger.map((row) => (
                    <li key={`${row.meter}-${row.unit}`}>{row.meter.replace(/_/g, ' ')}: <span className="font-semibold">{fmtNumber(row.quantity)} {row.unit}</span></li>
                  ))}
                </ul>
              </Section>
            )}

            <p className="text-xs text-[var(--fg-muted)]">
              Need higher limits or a different plan? See <Link href="/billing" className="underline">Billing</Link> or <Link href="/report" className="underline">contact CortexFlow</Link>. Nothing is charged from this page.
            </p>
          </div>
        ) : null}
      </Page>
    </AppShell>
  );
}
