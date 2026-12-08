'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { Lead } from '@/types';
import { AppShell } from '../../components/AppShell';
import { fetchCallsForTenant, startAiCall, type CallRow } from '@/lib/callsApi';
import { useTenantId } from '@/app/hooks/useTenantId';
import { isCallStatusLive, labelForCallDbStatus } from '@/lib/callStatusUi';
import { formatCallOutcome } from '@/lib/leadOutcomeLabels';
import { LeadConversionPanel } from '../../components/LeadConversionPanel';
import { LeadTimeline } from '../../components/LeadTimeline';

interface Note {
  id: string;
  text: string;
  author: string;
  timestamp: string;
}

interface TranscriptLine {
  speaker: 'ai' | 'lead';
  text: string;
}

function parseTranscript(raw: string): TranscriptLine[] {
  if (!raw) return [];
  return raw
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const lower = line.toLowerCase();
      const aiPrefixes = ['ai:', 'agent:', 'assistant:', 'bot:'];
      const leadPrefixes = ['customer:', 'lead:', 'user:', 'caller:'];
      if (aiPrefixes.some(p => lower.startsWith(p))) {
        const idx = line.indexOf(':');
        return { speaker: 'ai' as const, text: line.slice(idx + 1).trim() };
      }
      if (leadPrefixes.some(p => lower.startsWith(p))) {
        const idx = line.indexOf(':');
        return { speaker: 'lead' as const, text: line.slice(idx + 1).trim() };
      }
      return null;
    })
    .filter((l): l is TranscriptLine => l !== null);
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function fmtDuration(sec?: number | null) {
  if (sec == null || !Number.isFinite(sec)) return null;
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function fmtIst(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function statusBadge(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'failed') return 'text-red-700 dark:text-red-400';
  if (s === 'ringing' || s === 'active' || s === 'answered') return 'text-amber-700 dark:text-amber-400';
  if (s === 'completed' || s === 'ended') return 'text-emerald-700 dark:text-emerald-400';
  if (s === 'initiating' || s === 'dialing') return 'text-sky-700 dark:text-sky-400';
  return 'text-[var(--fg-muted)]';
}

export default function LeadDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const leadId = params.id as string;
  const initialTab = searchParams.get('tab') === 'conversation' ? 'conversation' : 'overview';
  const [tab, setTab] = useState<'overview' | 'conversation'>(initialTab);
  const [conversationItems, setConversationItems] = useState<{ id: string; channel: string; preview: string; at: string }[]>([]);
  const [conversationError, setConversationError] = useState<string | null>(null);
  const { tenantId } = useTenantId();
  const leadCallsRef = useRef<CallRow[]>([]);
  const [lead, setLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteText, setNoteText] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [leadCalls, setLeadCalls] = useState<CallRow[]>([]);
  leadCallsRef.current = leadCalls;
  const [callsLoading, setCallsLoading] = useState(false);
  const [callActionError, setCallActionError] = useState<string | null>(null);
  const [callActionOk, setCallActionOk] = useState<string | null>(null);
  const [startingCall, setStartingCall] = useState(false);
  const [sendingNotif, setSendingNotif] = useState(false);

  useEffect(() => { fetchLead(); }, [leadId]);

  const fetchLeadCalls = useCallback(async (silent = false) => {
    if (!leadId || !tenantId) return;
    if (!silent) setCallsLoading(true);
    try {
      const data = await fetchCallsForTenant(tenantId, { leadId, limit: 25 });
      setLeadCalls(data.calls || []);
    } catch {
      if (!silent) setLeadCalls([]);
    } finally {
      if (!silent) setCallsLoading(false);
    }
  }, [leadId, tenantId]);

  useEffect(() => {
    if (leadId && tenantId) void fetchLeadCalls();
  }, [leadId, tenantId, fetchLeadCalls]);

  useEffect(() => {
    if (tab !== 'conversation') return;
    let cancelled = false;
    void (async () => {
      try {
        const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');
        const headers = await getBackendAuthHeaders();
        const res = await fetch(`${API}/v1/communications/threads/${encodeURIComponent(leadId)}`, { headers, cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Could not load conversation');
        const items = Array.isArray(body.items) ? body.items : [];
        if (cancelled) return;
        setConversationItems(items.slice(0, 40).map((item: { id?: string; channel?: string; message?: string; summary?: string; subject?: string; outcome?: string; created_at?: string }, index: number) => ({
          id: String(item.id || index),
          channel: String(item.channel || 'message'),
          preview: String(item.message || item.summary || item.subject || item.outcome || '—'),
          at: String(item.created_at || ''),
        })));
        setConversationError(null);
      } catch (err: unknown) {
        if (!cancelled) setConversationError(err instanceof Error ? err.message : 'Could not load conversation');
      }
    })();
    return () => { cancelled = true; };
  }, [tab, leadId]);

  // Background poll only while call is live — no spinner flash
  useEffect(() => {
    if (!tenantId) return;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (leadCallsRef.current.some((c) => isCallStatusLive(c.status))) {
        void fetchLeadCalls(true);
      }
    }, 3500);
    return () => clearInterval(t);
  }, [tenantId, fetchLeadCalls]);

  const handleStartAiCall = async () => {
    if (!tenantId) return;
    setCallActionError(null);
    setCallActionOk(null);
    setStartingCall(true);
    try {
      try {
        await startAiCall(tenantId, leadId);
      } catch (err: unknown) {
        const coded = err as Error & { code?: string };
        if (coded.code === 'outside_window') {
          const proceed = window.confirm('This is outside normal calling hours. Calls now may annoy leads and may not comply with calling-hour rules.');
          if (!proceed) throw err;
          await startAiCall(tenantId, leadId, true);
        } else {
          throw err;
        }
      }
      setCallActionOk('Call started. Connecting now…');
      await fetchLeadCalls();
      await fetchLead(true);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to start call';
      setCallActionError(msg);
    } finally {
      setStartingCall(false);
    }
  };

  const fetchLead = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const response = await fetch(`/api/crm-data?action=lead&id=${leadId}`);
      if (response.status === 401) { window.location.href = `/login?next=/leads/${leadId}`; return; }
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const notFound = response.status === 404 || /not found/i.test(String(body.error || ''));
        throw new Error(notFound ? 'This lead does not exist or is not assigned to you.' : 'Could not load this lead. Try again.');
      }
      const data = await response.json();
      if (!data.lead) throw new Error('This lead does not exist or is not assigned to you.');
      setLead(data.lead);
      setNotes(data.lead.metadata?.notes || []);
    } catch (err: unknown) {
      if (!silent) setError(err instanceof Error ? err.message : 'Could not load this lead.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleAddNote = async () => {
    if (!noteText.trim()) return;
    setAddingNote(true);
    try {
      const res = await fetch(`/api/leads/${leadId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: noteText.trim() }),
      });
      if (!res.ok) throw new Error('The note was not saved. Try again.');
      const data = await res.json();
      const note = data.note;
      if (note) setNotes((prev) => [...prev, note]);
      setNoteText('');
      setCallActionError(null);
    } catch (e: unknown) {
      setCallActionError(e instanceof Error ? e.message : 'The note was not saved. Try again.');
    } finally {
      setAddingNote(false);
    }
  };

  const handleSendNotification = async (type: 'appointment_booked' | 'callback') => {
    const what = type === 'callback' ? 'a callback reminder' : 'a visit confirmation';
    if (!window.confirm(`Send ${what} to ${lead?.name || 'this lead'} now? It goes out by email, and by WhatsApp if WhatsApp is connected.`)) return;
    setCallActionError(null);
    setCallActionOk(null);
    setSendingNotif(true);
    try {
      const res = await fetch(`/api/leads/${leadId}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to send notification');
      const channels = (data.channels || []).join(' and ');
      setCallActionOk(channels ? `Sent by ${channels}.` : 'Nothing was sent. Connect email or WhatsApp under Settings, then Connections.');
    } catch (e: unknown) {
      setCallActionError(e instanceof Error ? e.message : 'Failed to send notification');
    } finally {
      setSendingNotif(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    try {
      await fetch(`/api/leads/${leadId}/notes/${noteId}`, { method: 'DELETE' });
      setNotes(prev => prev.filter(n => n.id !== noteId));
    } catch {}
  };

  const backAction = (
    <Link href="/leads" className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg-warm)] hover:bg-[var(--bg-warm)] text-[var(--fg-muted)] rounded-lg text-xs font-medium transition-colors">
      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
      Back
    </Link>
  );

  const SectionTitle = ({ label }: { label: string }) => (
    <h2 className="text-xs font-bold text-[var(--fg-muted)] uppercase tracking-wider mb-4 flex items-center gap-2">
      <span className="w-1 h-4 bg-[var(--accent)] rounded-full" />
      {label}
    </h2>
  );

  const Field = ({ label, value }: { label: string; value?: string | null }) => (
    <div>
      <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">{label}</p>
      <p className="text-sm text-[var(--fg)] font-medium">{value || '—'}</p>
    </div>
  );

  const card = 'bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 sm:p-6';

  if (loading) {
    return (
      <AppShell title="Lead" actions={backAction}>
        <div className="p-4 sm:p-6 lg:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 animate-pulse">
            <div className="lg:col-span-2 space-y-4">
              {[160, 120, 200].map(h => (
                <div key={h} className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5" style={{ minHeight: h }}>
                  <div className="h-3 bg-[var(--bg-warm)] rounded-full w-32 mb-5" />
                  <div className="grid grid-cols-2 gap-4">
                    {[1, 2, 3, 4].map(i => (
                      <div key={i}><div className="h-2 bg-[var(--bg-warm)] rounded-full w-16 mb-2" /><div className="h-3 bg-[var(--bg-warm)] rounded-full w-28" /></div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-4">
              {[120, 100].map(h => (
                <div key={h} className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5" style={{ minHeight: h }}>
                  <div className="h-3 bg-[var(--bg-warm)] rounded-full w-24 mb-4" />
                  <div className="space-y-3">
                    {[1, 2, 3].map(i => <div key={i} className="h-2 bg-[var(--bg-warm)] rounded-full" />)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  if (error || !lead) {
    return (
      <AppShell title="Lead" actions={backAction}>
        <div className="p-6 text-center">
          <p className="text-[var(--fg-muted)] text-sm">{error || 'Lead not found'}</p>
          <Link href="/leads" className="text-[var(--accent)] text-sm underline mt-2 inline-block">Back to Leads</Link>
        </div>
      </AppShell>
    );
  }

  const transcriptLines = parseTranscript(lead.call_transcript || '');

  return (
    <AppShell title={lead.name || 'Lead'} actions={backAction}>
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="mb-4 flex flex-wrap gap-2">
          {([
            ['overview', 'Overview'],
            ['conversation', 'Conversation'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${tab === id ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--fg-muted)]'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'conversation' ? (
          <div className={card}>
            <SectionTitle label="Conversation" />
            <p className="mb-4 text-sm text-[var(--fg-muted)]">WhatsApp, email, and call touches for this lead. Messages left the sidebar; they live here.</p>
            {conversationError && <p className="text-sm text-red-600">{conversationError}</p>}
            {!conversationError && conversationItems.length === 0 && (
              <p className="text-sm text-[var(--fg-muted)]">No messages yet for this lead.</p>
            )}
            <ul className="space-y-3">
              {conversationItems.map((item) => (
                <li key={item.id} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">{item.channel}{item.at ? ` · ${fmtIst(item.at)}` : ''}</p>
                  <p className="mt-1 text-sm text-[var(--fg)]">{item.preview}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {tab === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

          {/* Left column */}
          <div className="lg:col-span-2 space-y-4">
            <LeadConversionPanel
              lead={lead}
              onUpdated={() => fetchLead(true)}
              onCallNow={handleStartAiCall}
              calling={startingCall}
            />
            <LeadTimeline leadId={leadId} />

            {/* Basic info */}
            <div className={card}>
              <SectionTitle label="Contact Information" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <Field label="Full Name" value={lead.name} />
                <Field label="Phone" value={lead.phone} />
                <Field label="Email" value={lead.email} />
                <Field label="Source" value={lead.source} />
                <div className="sm:col-span-2">
                  <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Inquiry</p>
                  <div className="bg-[var(--bg)] rounded-xl border border-[var(--border)] px-4 py-3">
                    <p className="text-sm text-[var(--fg)] leading-relaxed">{lead.inquiry || '—'}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className={card}>
              <SectionTitle label="Calls and site visit" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                <Field label="AI call" value={lead.ai_call_status && lead.ai_call_status !== 'Pending' ? lead.ai_call_status : 'Not called yet'} />
                <Field label="Site visit" value={lead.appointment_status === 'Scheduled' ? 'Booked' : 'Not booked'} />
                {lead.appointment_date && <Field label="Visit time" value={fmtIst(lead.appointment_date)} />}
              </div>
            </div>

            {/* Call History */}
            <div className={card}>
              <SectionTitle label="Call History" />
              {callsLoading ? (
                <div className="space-y-2 animate-pulse">
                  {[1, 2].map(i => <div key={i} className="h-8 bg-[var(--bg-warm)] rounded-xl" />)}
                </div>
              ) : leadCalls.length === 0 ? (
                <p className="text-xs text-[var(--fg-muted)] py-2">No calls made yet for this lead.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--bg)] text-[var(--fg-muted)] uppercase tracking-wide">
                      <tr>
                        <th className="px-3 py-2.5">Date &amp; Time</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 hidden sm:table-cell">Duration</th>
                        <th className="px-3 py-2.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {leadCalls.map((c) => (
                        <tr key={c.id} className="hover:bg-[var(--bg-warm)] transition-colors">
                          <td className="px-3 py-2.5 text-[var(--fg-muted)] whitespace-nowrap">
                            {fmtIst(c.created_at)}
                          </td>
                          <td className={`px-3 py-2.5 font-semibold transition-colors duration-300 ${statusBadge(c.status)}`}>
                            {isCallStatusLive(c.status) && (
                              <span className="inline-block w-1.5 h-1.5 rounded-full bg-current animate-pulse mr-1" />
                            )}
                            {labelForCallDbStatus(c.status)}
                          </td>
                          <td className="px-3 py-2.5 text-[var(--fg-muted)] hidden sm:table-cell">
                            {fmtDuration(c.duration_seconds) || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-[var(--fg-muted)] max-w-xs truncate" title={c.summary || ''}>
                            {c.summary || (c.error_message ? <span className="text-red-500">The call could not be placed.</span> : '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Link href={`/calls?lead=${leadId}`} className="inline-block mt-3 text-xs font-semibold text-[var(--accent)] hover:underline">
                All calls with this lead →
              </Link>
            </div>

            {/* Call Transcript */}
            {lead.call_transcript && (
              <div className={card}>
                <SectionTitle label="Call Transcript" />
                {transcriptLines.length > 0 ? (
                  <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                    {transcriptLines.map((line, i) => (
                      <div
                        key={i}
                        className={`flex gap-2.5 ${line.speaker === 'lead' ? 'flex-row-reverse' : ''}`}
                      >
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold mt-0.5 ${
                          line.speaker === 'ai'
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--bg-warm)] text-[var(--fg)]'
                        }`}>
                          {line.speaker === 'ai' ? 'AI' : (lead.name?.charAt(0)?.toUpperCase() || 'L')}
                        </div>
                        <div className={`max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          line.speaker === 'ai'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] rounded-tl-sm'
                            : 'bg-[var(--bg-warm)] text-[var(--fg)] rounded-tr-sm'
                        }`}>
                          {line.text}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bg-[var(--bg)] rounded-xl border border-[var(--border)] px-4 py-4">
                    <p className="text-xs text-[var(--fg)] whitespace-pre-wrap leading-relaxed">{lead.call_transcript}</p>
                  </div>
                )}
                {lead.call_result && (
                  <div className="mt-4 pt-4 border-t border-[var(--border)]">
                    <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Outcome</p>
                    <p className="text-sm font-semibold text-[var(--fg)]">{formatCallOutcome(lead.call_result)}</p>
                    {(lead.appointment_requested === true || (lead as any).metadata?.appointment_requested === true) && (
                      <p className="mt-2 text-xs font-medium text-violet-700 dark:text-violet-300">
                        Site visit booked. See Site visits.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Notes */}
            <div className={card}>
              <SectionTitle label={`Notes (${notes.length})`} />

              <div className="mb-4">
                <textarea
                  ref={noteRef}
                  value={noteText}
                  onChange={e => setNoteText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleAddNote(); }}
                  placeholder="Add a note… (Ctrl+Enter to save)"
                  rows={3}
                  className="w-full px-3.5 py-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-xl text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]/40 resize-none"
                />
                <div className="flex justify-end mt-2">
                  <button
                    onClick={handleAddNote}
                    disabled={!noteText.trim() || addingNote}
                    className="px-4 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-40"
                  >
                    {addingNote ? 'Saving…' : 'Add Note'}
                  </button>
                </div>
              </div>

              {notes.length === 0 ? (
                <p className="text-xs text-[var(--fg-muted)] text-center py-4">No notes yet</p>
              ) : (
                <div className="space-y-2">
                  {[...notes].reverse().map(note => (
                    <div key={note.id} className="bg-amber-50 dark:bg-amber-900/15 border border-amber-100 dark:border-amber-900/30 rounded-xl px-4 py-3 group relative">
                      <p className="text-sm text-[var(--fg)] leading-relaxed whitespace-pre-wrap">{note.text}</p>
                      <div className="flex items-center justify-between mt-2">
                        <p className="text-[10px] text-[var(--fg-muted)]">{note.author} · {timeAgo(note.timestamp)}</p>
                        <button
                          onClick={() => { if (window.confirm('Delete this note?')) void handleDeleteNote(note.id); }}
                          className="text-[var(--fg-muted)] hover:text-red-500 transition-all"
                          aria-label="Delete note"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right column */}
          <div className="space-y-4">
            {/* Timeline */}
            <div className={card.replace('sm:p-6', '')}>
              <SectionTitle label="Key dates" />
              <ol className="space-y-4">
                {lead.timestamp && (
                  <li className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-500 mt-1 shrink-0 shadow-sm shadow-sky-200" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg)]">Lead created</p>
                      <p className="text-xs text-[var(--fg-muted)] mt-0.5">{fmtIst(lead.timestamp)}</p>
                    </div>
                  </li>
                )}
                {lead.ai_call_status && lead.ai_call_status !== 'Pending' && (
                  <li className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)] mt-1 shrink-0 shadow-sm shadow-teal-200" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg)]">AI call made</p>
                      <p className="text-xs text-[var(--fg-muted)] mt-0.5">{lead.ai_call_status}</p>
                    </div>
                  </li>
                )}
                {(lead.callback_time || lead.next_action === 'callback' || lead.status === 'callback_scheduled') && (
                  <li className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 mt-1 shrink-0 shadow-sm shadow-amber-200" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg)]">Callback requested</p>
                      <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                        {(lead.next_action_at || lead.callback_time)
                          ? fmtIst(lead.next_action_at || lead.callback_time)
                          : 'Time not extracted'}
                      </p>
                    </div>
                  </li>
                )}
                {lead.appointment_status === 'Scheduled' && (
                  <li className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-violet-500 mt-1 shrink-0 shadow-sm shadow-violet-200" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg)]">Site visit booked</p>
                      <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                        {fmtIst(lead.appointment_date)}
                      </p>
                    </div>
                  </li>
                )}
                {lead.human_handoff && (
                  <li className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500 mt-1 shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg)]">Human follow-up recommended</p>
                      <p className="text-xs text-[var(--fg-muted)] mt-0.5">{lead.temperature || 'Qualified lead'}</p>
                    </div>
                  </li>
                )}
                {lead.last_update && (
                  <li className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-300 mt-1 shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg)]">Last updated</p>
                      <p className="text-xs text-[var(--fg-muted)] mt-0.5">{fmtIst(lead.last_update)}</p>
                    </div>
                  </li>
                )}
              </ol>
            </div>

            {/* Actions */}
            <div className={card.replace('sm:p-6', '')}>
              <SectionTitle label="Actions" />
              {callActionError && (
                <div className="mb-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {callActionError}
                </div>
              )}
              {callActionOk && (
                <div className="mb-3 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent)]">
                  {callActionOk}
                </div>
              )}
              <div className="space-y-2">
                <p className="text-xs text-[var(--fg-muted)]">
                  To call this lead with the AI, use Call now under Next action.
                </p>
                {/* Manual notifications */}
                <div className="pt-2 border-t border-[var(--border)]">
                  <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-2">Send a message</p>
                  <div className="flex flex-col gap-1.5">
                    {lead.appointment_status === 'Scheduled' && (
                      <button
                        type="button"
                        onClick={() => handleSendNotification('appointment_booked')}
                        disabled={sendingNotif}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 bg-violet-50 dark:bg-violet-900/20 border border-violet-200 dark:border-violet-800 rounded-xl text-xs font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/30 transition-colors disabled:opacity-50"
                      >
                        {sendingNotif ? 'Sending…' : 'Site visit confirmation'}
                        <span>📅</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSendNotification('callback')}
                      disabled={sendingNotif}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors disabled:opacity-50"
                    >
                      {sendingNotif ? 'Sending…' : 'Callback reminder'}
                      <span>📲</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTab('conversation')}
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 py-3 text-sm font-semibold text-[var(--accent)]"
                >
                  Open conversation tab
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Notes summary */}
            {notes.length > 0 && (
              <div className={`${card.replace('sm:p-6', '')} bg-amber-50 dark:bg-amber-900/10 border-amber-100 dark:border-amber-900/20`}>
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-2">
                  <span>📝</span>
                  {notes.length} note{notes.length > 1 ? 's' : ''}
                </p>
                <p className="text-[10px] text-amber-600/70 dark:text-amber-500/60 mt-1">Last: {timeAgo(notes[notes.length - 1]?.timestamp)}</p>
              </div>
            )}
          </div>
        </div>
        ) : null}
      </div>
    </AppShell>
  );
}
