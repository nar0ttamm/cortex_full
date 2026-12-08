'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Badge, EmptyState, ErrorState, Segmented, Skeleton } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { outcomeLabel } from '@/lib/callStatusUi';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Channel = 'all' | 'whatsapp' | 'email' | 'call';
type Thread = {
  lead_id: string;
  name: string;
  phone: string;
  email: string | null;
  total: number;
  channels: string[];
  last_at: string;
  last_preview: string | null;
  last_channel: string;
  last_direction: string;
};
type Item = {
  kind: 'message' | 'call';
  id: string;
  channel: string;
  direction: string;
  subject?: string | null;
  message?: string | null;
  status?: string | null;
  failure_reason?: string | null;
  outcome?: string | null;
  duration_seconds?: number | null;
  summary?: string | null;
  created_at: string;
};

const CHANNEL_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', email: 'Email', call: 'AI call' };
const INBOUND = new Set(['inbound', 'from_lead']);

function ChannelIcon({ channel, className = 'h-3.5 w-3.5' }: { channel: string; className?: string }) {
  if (channel === 'whatsapp') {
    return <svg viewBox="0 0 24 24" className={className} fill="#25D366" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.6-.1 1.1Z" /></svg>;
  }
  if (channel === 'email') {
    return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;
  }
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" /></svg>;
}

function timeShort(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 1) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (days < 7) return d.toLocaleDateString('en-IN', { weekday: 'short' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function statusLabel(item: Item) {
  const s = (item.status || '').toLowerCase();
  if (INBOUND.has(item.direction)) return null;
  if (s === 'read') return { text: 'Read', tone: 'teal' as const };
  if (s === 'delivered' || s === 'opened') return { text: s === 'opened' ? 'Opened' : 'Delivered', tone: 'teal' as const };
  if (s === 'failed' || s === 'bounced') return { text: 'Failed', tone: 'danger' as const };
  if (s === 'sent' || s === 'accepted') return { text: 'Sent', tone: 'muted' as const };
  if (s === 'queued' || s === 'pending') return { text: 'Queued', tone: 'muted' as const };
  if (s === 'skipped') return { text: 'Not sent (channel not connected)', tone: 'danger' as const };
  if (s === 'needs_manual') return { text: 'Waiting for someone to send it', tone: 'muted' as const };
  return s ? { text: s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' '), tone: 'muted' as const } : null;
}

async function api(path: string) {
  const res = await fetch(`${API}${path}`, { headers: await getBackendAuthHeaders(), cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export default function MessagesPage() {
  const [channel, setChannel] = useState<Channel>('all');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [showInternal, setShowInternal] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ lead: { id: string; name: string; phone: string; email: string | null; status: string }; items: Item[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const lead = new URLSearchParams(window.location.search).get('lead');
    if (lead) setSelected(lead);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const loadThreads = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (channel !== 'all') qs.set('channel', channel);
      if (debounced) qs.set('q', debounced);
      if (showInternal) qs.set('include_admin', 'true');
      const d = await api(`/v1/communications/threads?${qs}`);
      setThreads(d.threads || []);
      setSelected((cur) => cur ?? (window.innerWidth >= 1024 ? d.threads?.[0]?.lead_id ?? null : null));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load messages.');
    } finally {
      setLoading(false);
    }
  }, [channel, debounced, showInternal]);

  useEffect(() => { void loadThreads(); }, [loadThreads]);

  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    setDetailLoading(true);
    api(`/v1/communications/threads/${selected}`)
      .then((d) => setDetail(d))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load this conversation.'))
      .finally(() => setDetailLoading(false));
  }, [selected]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end' }); }, [detail]);

  const visibleItems = useMemo(() => (detail?.items || []).filter((i) => {
    if (!showInternal && i.direction === 'to_admin') return false;
    return channel === 'all' || i.channel === channel;
  }), [detail, channel, showInternal]);

  const grouped = useMemo(() => {
    const out: { day: string; items: Item[] }[] = [];
    for (const item of visibleItems) {
      const day = new Date(item.created_at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      if (!out.length || out[out.length - 1].day !== day) out.push({ day, items: [] });
      out[out.length - 1].items.push(item);
    }
    return out;
  }, [visibleItems]);

  return (
    <AppShell>
      <div className="flex h-[calc(100vh-4rem)] flex-col px-4 py-4 sm:px-6 lg:px-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl leading-tight text-[var(--fg)]">Messages</h1>
            <p className="text-sm text-[var(--fg-muted)]">WhatsApp, email, and AI calls with each lead in one conversation.</p>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--fg-muted)]">
            <input type="checkbox" checked={showInternal} onChange={(e) => setShowInternal(e.target.checked)} className="accent-[var(--accent)]" />
            Show alerts sent to your team
          </label>
        </div>

        {error && <div className="mb-3"><ErrorState message={error} onRetry={() => void loadThreads()} /></div>}

        <div className="grid min-h-0 flex-1 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] lg:grid-cols-[340px_1fr]">
          <aside className={`flex min-h-0 flex-col border-r border-[var(--border)] ${selected ? 'hidden lg:flex' : 'flex'}`}>
            <div className="space-y-2 border-b border-[var(--border)] p-3">
              <label htmlFor="msg-search" className="sr-only">Search conversations</label>
              <input id="msg-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, phone, or email" className="cf-input !rounded-full !py-2 text-sm" />
              <Segmented<Channel>
                label="Channel"
                value={channel}
                onChange={setChannel}
                options={[{ value: 'all', label: 'All' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'email', label: 'Email' }, { value: 'call', label: 'Calls' }]}
              />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => <li key={i} className="p-3"><Skeleton className="h-12" /></li>)
              ) : threads.length === 0 ? (
                <li className="p-6 text-center text-sm text-[var(--fg-muted)]">{debounced ? 'No conversations match.' : 'No messages yet.'}</li>
              ) : threads.map((t) => (
                <li key={t.lead_id}>
                  <button
                    type="button"
                    onClick={() => setSelected(t.lead_id)}
                    className={`flex w-full items-start gap-3 border-b border-[var(--border)]/60 px-3 py-3 text-left transition-colors ${selected === t.lead_id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-warm)]'}`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-warm)] text-sm font-semibold text-[var(--fg)]">{(t.name || '?').slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-[var(--fg)]">{t.name || t.phone}</span>
                        <span className="shrink-0 text-[11px] text-[var(--fg-muted)]">{timeShort(t.last_at)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--fg-muted)]">
                        <ChannelIcon channel={t.last_channel} className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {t.last_channel === 'call'
                            ? (t.last_preview ? `AI call: ${t.last_preview}` : 'AI call')
                            : `${INBOUND.has(t.last_direction) ? '' : 'You: '}${t.last_preview || ''}`}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className={`min-h-0 flex-col ${selected ? 'flex' : 'hidden lg:flex'}`}>
            {!selected ? (
              <div className="m-auto p-6"><EmptyState title="Choose a conversation" description="Pick a lead on the left to see every message and call with them." /></div>
            ) : detailLoading && !detail ? (
              <div className="space-y-3 p-6">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
            ) : detail ? (
              <>
                <header className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3">
                  <button type="button" onClick={() => setSelected(null)} className="rounded-full p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-warm)] lg:hidden" aria-label="Back to conversations">‹</button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--fg)]">{detail.lead.name}</p>
                    <p className="truncate text-xs text-[var(--fg-muted)]">{[detail.lead.phone, detail.lead.email].filter(Boolean).join(' · ')}</p>
                  </div>
                  <Link href={`/leads/${detail.lead.id}`} className="cf-btn-secondary !px-3 !py-1.5 text-xs">Open lead</Link>
                </header>
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-[var(--bg)] px-4 py-5">
                  {grouped.length === 0 && (
                    <p className="text-center text-sm text-[var(--fg-muted)]">
                      {(detail.items || []).length === 0 ? 'No messages or calls with this lead yet.' : 'Nothing on this channel yet. Pick All to see everything.'}
                    </p>
                  )}
                  {grouped.map((g) => (
                    <div key={g.day} className="space-y-3">
                      <p className="text-center text-[11px] font-medium text-[var(--fg-muted)]"><span className="rounded-full bg-[var(--bg-elevated)] px-3 py-1">{g.day}</span></p>
                      {g.items.map((item) => {
                        if (item.kind === 'call') {
                          return (
                            <div key={`call-${item.id}`} className="mx-auto max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm">
                              <p className="flex items-center gap-2 text-xs font-semibold text-[var(--fg)]">
                                <ChannelIcon channel="call" /> AI call
                                {item.outcome && <Badge tone="muted">{outcomeLabel(item.outcome)}</Badge>}
                                {item.duration_seconds ? <span className="font-normal text-[var(--fg-muted)]">{Math.round(item.duration_seconds / 60)} min</span> : null}
                                <span className="ml-auto font-normal text-[var(--fg-muted)]">{new Date(item.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>
                              </p>
                              {item.summary && <p className="mt-1.5 text-[var(--fg-muted)]">{item.summary}</p>}
                            </div>
                          );
                        }
                        const inbound = INBOUND.has(item.direction);
                        const internal = item.direction === 'to_admin';
                        const st = statusLabel(item);
                        return (
                          <div key={item.id} className={`flex ${inbound ? 'justify-start' : 'justify-end'}`}>
                            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm sm:max-w-[70%] ${
                              internal ? 'border border-dashed border-[var(--border)] bg-[var(--bg-elevated)]' : inbound ? 'rounded-bl-md bg-[var(--bg-elevated)]' : 'rounded-br-md bg-[var(--accent-soft)]'
                            }`}>
                              <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--fg-muted)]">
                                <ChannelIcon channel={item.channel} className="h-3 w-3" />
                                {CHANNEL_LABEL[item.channel] || item.channel}{internal ? ' · to your team' : ''}
                              </p>
                              {item.subject && <p className="font-semibold text-[var(--fg)]">{item.subject}</p>}
                              <p className="whitespace-pre-wrap break-words text-[var(--fg)]">{item.message || ''}</p>
                              <p className="mt-1 flex items-center justify-end gap-2 text-[10px] text-[var(--fg-muted)]">
                                {st && <span className={st.tone === 'danger' ? 'font-semibold text-red-600 dark:text-red-400' : st.tone === 'teal' ? 'text-[var(--teal)]' : ''}>{st.text}</span>}
                                {new Date(item.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                              </p>
                              {st?.tone === 'danger' && item.failure_reason && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{item.failure_reason}</p>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                  <div ref={bottomRef} />
                </div>
                <p className="border-t border-[var(--border)] px-4 py-2 text-[11px] text-[var(--fg-muted)]">
                  CortexFlow sends these on its own after calls and bookings. WhatsApp goes from your connected number. Set it up in <Link href="/integrations" className="underline">Connections</Link>.
                </p>
              </>
            ) : null}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
