'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, EmptyState, ErrorState, Skeleton, Segmented, Badge, fmtNumber } from '../components/ui';
import { fetchCallsForTenant, type CallRow, type CallsView } from '@/lib/callsApi';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useTenantId } from '@/app/hooks/useTenantId';
import { isCallStatusLive, labelForCallDbStatus, outcomeLabel as sharedOutcomeLabel } from '@/lib/callStatusUi';
import type { CallMetrics } from '@/types';

const PAGE_SIZE = 50;

function fmtDuration(sec?: number | null) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '—';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function outcomeLabel(outcome: string | null | undefined): string {
  if (!outcome || outcome === 'unknown') return '—';
  return sharedOutcomeLabel(outcome);
}

function plainCallError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('voice_secret') || m.includes('voice_service_url') || m.includes('not configured')) return 'Calling was not switched on, so no call went out.';
  if (m.includes('timeout') || m.includes('abort')) return 'The calling service did not answer in time.';
  if (m.includes('unauthorized') || m.includes('http 401') || m.includes('http 403')) return 'The calling service refused the request.';
  if (m.includes('fetch failed') || m.includes('econnrefused') || m.includes('network')) return 'The calling service could not be reached.';
  if (m.includes('stale')) return 'The call did not start in time and was stopped.';
  return 'The call could not be placed.';
}

function statusTone(status: string): 'teal' | 'gold' | 'danger' | 'muted' {
  const s = (status || '').toLowerCase();
  if (s === 'failed') return 'danger';
  if (s === 'completed' || s === 'ended') return 'teal';
  if (isCallStatusLive(s)) return 'gold';
  return 'muted';
}

function CallsContent() {
  const params = useSearchParams();
  const initialView = (['calls', 'failed', 'live', 'all'] as const).find((v) => v === params.get('view')) || 'calls';
  const { tenantId, ready } = useTenantId();
  const [view, setView] = useState<CallsView>(initialView);
  const [leadFilter, setLeadFilter] = useState<string | null>(params.get('lead'));
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [totals, setTotals] = useState<CallMetrics | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openCall, setOpenCall] = useState<{ summary?: string; full_transcript?: string; segments?: { speaker: string; text: string; t?: number }[] } | null>(null);
  const callsRef = useRef<CallRow[]>([]);
  callsRef.current = calls;

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(async (silent = false) => {
    if (!tenantId) return;
    if (!silent) { setLoading(true); setError(null); }
    try {
      const data = await fetchCallsForTenant(tenantId, { view, q: debounced || undefined, limit: PAGE_SIZE, leadId: leadFilter || undefined });
      setCalls(data.calls || []);
      setHasMore(Boolean(data.has_more));
      if (data.totals) setTotals(data.totals);
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : 'Could not load calls.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [tenantId, view, debounced, leadFilter]);

  useEffect(() => {
    if (ready && tenantId) void load();
  }, [ready, tenantId, load]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && callsRef.current.some((c) => isCallStatusLive(c.status))) void load(true);
    }, 5000);
    return () => clearInterval(t);
  }, [load]);

  const loadMore = async () => {
    if (!tenantId) return;
    setLoadingMore(true);
    try {
      const data = await fetchCallsForTenant(tenantId, { view, q: debounced || undefined, limit: PAGE_SIZE, offset: calls.length, leadId: leadFilter || undefined });
      setCalls((prev) => [...prev, ...(data.calls || [])]);
      setHasMore(Boolean(data.has_more));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load more calls.');
    } finally {
      setLoadingMore(false);
    }
  };

  const [openRow, setOpenRow] = useState<CallRow | null>(null);
  const [transcriptState, setTranscriptState] = useState<'idle' | 'loading' | 'error'>('idle');

  const openTranscript = async (call: CallRow) => {
    if (!tenantId) return;
    setOpenRow(call);
    setOpenCall(null);
    setTranscriptState('loading');
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${(process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '')}/v1/calls/${tenantId}/${call.id}`, { headers, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error();
      setOpenCall(body.call || {});
      setTranscriptState('idle');
    } catch {
      setTranscriptState('error');
    }
  };

  const closeTranscript = () => {
    setOpenRow(null);
    setOpenCall(null);
    setTranscriptState('idle');
  };

  const showFailures = view === 'failed';

  return (
    <Page>
      <PageHeader
        title="Calls"
        description="Every AI call from this workspace. Click a row to read the conversation. Calls that never reached the phone network are listed under System failures."
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segmented<CallsView>
          label="Call view"
          value={view}
          onChange={setView}
          options={[
            { value: 'calls', label: 'Calls', count: totals?.attempted },
            { value: 'live', label: 'In progress', count: totals?.in_progress },
            { value: 'failed', label: 'System failures', count: totals?.system_failed },
            { value: 'all', label: 'Everything' },
          ]}
        />
        <div className="relative w-full lg:w-80">
          <label htmlFor="call-search" className="sr-only">Search calls</label>
          <input
            id="call-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by lead name or phone"
            className="cf-input !rounded-full !py-2 text-sm"
          />
        </div>
      </div>

      {totals && view !== 'failed' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Attempted', totals.attempted],
            ['Connected', totals.connected],
            ['Completed', totals.completed],
            ['No answer or busy', totals.no_answer],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">{label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[var(--fg)]">{fmtNumber(value as number)}</p>
            </div>
          ))}
        </div>
      )}

      {leadFilter && (
        <p className="text-xs text-[var(--fg-muted)]">
          Showing calls for one lead.{' '}
          <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => { setLeadFilter(null); window.history.replaceState(null, '', '/calls'); }}>Show all calls</button>
        </p>
      )}
      {error && <ErrorState message={error} onRetry={() => void load()} />}

      <Section>
        {loading || !ready ? (
          <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : calls.length === 0 ? (
          <EmptyState
            title={debounced ? 'No calls match your search' : showFailures ? 'No system failures' : 'No AI calls yet'}
            description={debounced ? 'Try another name or number.' : showFailures ? 'Every dial request reached the voice service.' : 'Start a call from a lead with Call now. Automatic calling of new leads is turned off for now.'}
            action={!debounced && !showFailures ? <Link href="/leads" className="cf-btn-secondary !px-4 !py-2 text-sm">Open leads</Link> : undefined}
          />
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
                  <th className="px-5 py-3 font-semibold">When</th>
                  <th className="px-3 py-3 font-semibold">Lead</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="hidden px-3 py-3 font-semibold md:table-cell">Duration</th>
                  <th className="hidden px-3 py-3 font-semibold md:table-cell">Outcome</th>
                  <th className="px-5 py-3 font-semibold">{showFailures ? 'Reason' : 'Summary'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {calls.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-[var(--bg-warm)]/50" onClick={() => void openTranscript(c)}>
                    <td className="whitespace-nowrap px-5 py-3 text-xs text-[var(--fg-muted)]">
                      {c.created_at ? new Date(c.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                    <td className="px-3 py-3">
                      {c.lead_id ? (
                        <Link href={`/leads/${c.lead_id}`} onClick={(event) => event.stopPropagation()} className="font-semibold text-[var(--fg)] hover:text-[var(--accent)]">{c.lead_name || 'Unknown lead'}</Link>
                      ) : <span className="text-[var(--fg-muted)]">—</span>}
                      <span className="block text-xs text-[var(--fg-muted)]">{c.phone || c.lead_phone || ''}</span>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={statusTone(c.status)}>
                        {isCallStatusLive(c.status) && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
                        {labelForCallDbStatus(c.status)}
                      </Badge>
                    </td>
                    <td className="hidden px-3 py-3 text-xs tabular-nums text-[var(--fg-muted)] md:table-cell">{fmtDuration(c.duration_seconds)}</td>
                    <td className="hidden px-3 py-3 text-xs md:table-cell">{outcomeLabel(c.outcome)}</td>
                    <td className="max-w-xs truncate px-5 py-3 text-xs text-[var(--fg-muted)]" title={c.summary || c.error_message || ''}>
                      {c.summary || (c.error_message ? <span className="text-red-600 dark:text-red-400">{plainCallError(c.error_message)}</span> : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {openRow && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm" onClick={closeTranscript}>
          <aside className="h-full w-full max-w-lg overflow-y-auto border-l border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-xl" role="dialog" aria-label="Call details" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wider text-[var(--fg-muted)]">Call</p>
                <h2 className="mt-1 font-serif text-2xl text-[var(--fg)]">{openRow.lead_name || 'Unknown lead'}</h2>
                <p className="mt-1 text-xs text-[var(--fg-muted)]">
                  {openRow.created_at ? new Date(openRow.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}
                  {' · '}{fmtDuration(openRow.duration_seconds)} · {outcomeLabel(openRow.outcome)}
                </p>
              </div>
              <button type="button" className="cf-btn-secondary !px-3 !py-1.5 text-xs" onClick={closeTranscript}>Close</button>
            </div>
            {openRow.lead_id && <Link href={`/leads/${openRow.lead_id}`} className="mt-3 inline-block text-xs font-semibold text-[var(--accent)]">Open the lead</Link>}
            <div className="mt-5 border-t border-[var(--border)] pt-4">
              {transcriptState === 'loading' && <p className="text-sm text-[var(--fg-muted)]">Loading the conversation…</p>}
              {transcriptState === 'error' && <p className="text-sm text-red-600">The conversation could not be loaded. Retry in a moment.</p>}
              {openCall && (
                <>
                  {openCall.summary && (
                    <div className="mb-4 rounded-xl bg-[var(--bg-warm)] p-3 text-sm text-[var(--fg)]">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">Summary</p>
                      {openCall.summary}
                    </div>
                  )}
                  {Array.isArray(openCall.segments) && openCall.segments.length > 0 ? (
                    <ul className="space-y-2 text-sm">
                      {openCall.segments.map((seg, i) => (
                        <li key={i} className={`rounded-xl px-3 py-2 ${/agent|ai|assistant|bot/i.test(seg.speaker) ? 'bg-[var(--accent-soft)]' : 'bg-[var(--bg-warm)]'}`}>
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">{/agent|ai|assistant|bot/i.test(seg.speaker) ? 'AI' : 'Lead'}</span>
                          <p className="mt-0.5 text-[var(--fg)]">{seg.text}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <pre className="whitespace-pre-wrap text-sm text-[var(--fg)]">{openCall.full_transcript || (openCall.summary ? '' : 'No conversation text was saved for this call.')}</pre>
                  )}
                  <p className="mt-4 text-xs text-[var(--fg-muted)]">Text only. Audio is not stored. Conversation text is deleted after 90 days.</p>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      {hasMore && !loading && (
        <div className="flex justify-center">
          <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className="cf-btn-secondary !px-5 !py-2 text-sm">
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </Page>
  );
}

export default function CallsPage() {
  return (
    <AppShell>
      <Suspense fallback={<Page><Skeleton className="h-64" /></Page>}>
        <CallsContent />
      </Suspense>
    </AppShell>
  );
}
