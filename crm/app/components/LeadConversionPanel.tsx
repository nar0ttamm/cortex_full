'use client';

import { useEffect, useState } from 'react';
import type { Lead } from '@/types';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useTenantId } from '@/app/hooks/useTenantId';
import Link from 'next/link';
import { useWorkspace } from '../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

const NEXT_LABEL: Record<string, string> = {
  assign_project: 'Assign a project',
  call_now: 'Call now',
  callback: 'Callback scheduled',
  appointment: 'Site visit booked',
  request_transfer: 'Wants to talk to a person',
  schedule_visit: 'Book a site visit',
  human_followup: 'Human follow-up required',
  send_whatsapp: 'Send WhatsApp',
  waiting: 'Waiting for customer',
  nurture: 'Nurture',
  closed: 'Closed / not interested',
};

function tempStyle(temp?: string | null) {
  const t = (temp || '').toLowerCase();
  if (t === 'hot') return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-300 dark:border-red-800';
  if (t === 'qualified') return 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-900/20 dark:text-violet-300 dark:border-violet-800';
  if (t === 'warm') return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800';
  if (t === 'cold') return 'bg-[var(--bg-warm)] text-[var(--fg-muted)] border-[var(--border)]';
  return 'bg-[var(--bg)] text-[var(--fg-muted)] border-[var(--border)]';
}

function formatWhen(iso?: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function shown(value?: string | null) {
  if (!value || value === 'unknown' || value === 'not mentioned') return 'Not mentioned';
  return value;
}

export function LeadConversionPanel({
  lead,
  onUpdated,
  onCallNow,
  calling,
}: {
  lead: Lead;
  onUpdated: () => Promise<void> | void;
  onCallNow: () => void;
  calling?: boolean;
}) {
  const { tenantId } = useTenantId();
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; full_name?: string; email?: string; is_active?: boolean }[]>([]);
  const { workspace } = useWorkspace();
  const [statuses, setStatuses] = useState<{ key: string; label: string }[]>([]);

  useEffect(() => {
    void fetch('/api/crm-data?action=lead-statuses')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setStatuses(((d?.statuses || []) as { key: string; label: string; archived?: boolean }[]).filter((s) => !s.archived)))
      .catch(() => setStatuses([]));
  }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!API || !tenantId) return;
    void (async () => {
      try {
        const headers = await getBackendAuthHeaders();
        const [pRes, uRes] = await Promise.all([
          fetch(`${API}/v1/projects?tenantId=${encodeURIComponent(tenantId)}`, { headers }),
          fetch(`${API}/v1/users?tenantId=${encodeURIComponent(tenantId)}`, { headers }),
        ]);
        if (pRes.ok) {
          const d = await pRes.json();
          setProjects(d.projects || d || []);
        }
        if (uRes.ok) {
          const d = await uRes.json();
          setPeople(d.users || d || []);
        }
      } catch {
        /* optional extras */
      }
    })();
  }, [tenantId]);

  const patch = async (body: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm-data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update', leadId: lead.id, lead: body }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Update failed');
      await onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const score = lead.score;
  const temp = lead.temperature;
  const showHandoff = Boolean(lead.human_handoff) || String(temp || '').toLowerCase() === 'hot' || (score != null && score >= 81);
  const nextKey = lead.next_action || (lead.needs_project_assignment ? 'assign_project' : null);
  const nextLabel = nextKey
    ? NEXT_LABEL[nextKey] || nextKey.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
    : 'No next action scheduled';
  const nextWhen = formatWhen(lead.next_action_at || lead.callback_time || lead.appointment_date || lead.scheduled_call_at);
  const callbackUnspecified = Boolean(lead.metadata?.callback_requested) && !nextWhen && nextKey === 'callback';
  const signals = Array.isArray(lead.score_signals)
    ? lead.score_signals
    : typeof lead.score_signals === 'string'
      ? [lead.score_signals]
      : [];
  const explanation = signals.length ? signals.slice(0, 4).join(' + ') : null;

  const statusOptions = statuses.some((s) => s.key === lead.status) || !lead.status
    ? statuses
    : [{ key: lead.status, label: lead.status.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) }, ...statuses];
  const isExecutive = workspace?.role === 'executive';
  const mine = Boolean(workspace?.profileId) && lead.assigned_to === workspace?.profileId;
  const activePeople = people.filter((u) => u.is_active !== false || u.id === lead.assigned_to);

  return (
    <div className="space-y-4">
      {lead.needs_project_assignment && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3">
          <p className="text-sm font-bold text-amber-900 dark:text-amber-100">Pick a project before the AI can call</p>
          <p className="text-xs text-amber-800/80 dark:text-amber-200/70 mt-1">
            {lead.project_assignment_reason || 'Assign a project so the AI uses the right knowledge.'} Use the Project menu just below.
          </p>
        </div>
      )}

      <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 space-y-3">
        <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider">Status and owner</p>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-xs text-[var(--fg-muted)]">
            Status
            <select
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--fg)]"
              value={lead.status || ''}
              disabled={saving || statusOptions.length === 0}
              onChange={(e) => void patch({ status: e.target.value })}
            >
              {statusOptions.map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-[var(--fg-muted)]">
            Project
            <select
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--fg)]"
              value={lead.project_id || ''}
              disabled={saving}
              onChange={(e) => void patch({ project_id: e.target.value || null })}
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          {isExecutive ? (
            <div className="text-xs text-[var(--fg-muted)]">
              Salesperson
              <p className="mt-1 text-sm text-[var(--fg)]">
                {mine ? 'You' : lead.assigned_to ? (people.find((u) => u.id === lead.assigned_to)?.full_name || 'Someone else') : 'Nobody yet'}
              </p>
              {!lead.assigned_to && workspace?.profileId && (
                <button type="button" disabled={saving} className="mt-1 text-xs font-semibold text-[var(--accent)]" onClick={() => void patch({ assigned_to: workspace.profileId })}>Take this lead</button>
              )}
            </div>
          ) : (
            <label className="text-xs text-[var(--fg-muted)]">
              Salesperson
              <select
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--fg)]"
                value={lead.assigned_to || ''}
                disabled={saving}
                onChange={(e) => void patch({ assigned_to: e.target.value || null })}
              >
                <option value="">Unassigned</option>
                {activePeople.map((u) => (
                  <option key={u.id} value={u.id}>{u.full_name || u.email || 'Team member'}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {saving && <p className="text-xs text-[var(--fg-muted)]">Saving…</p>}
      </div>

      {showHandoff && (
        <div className="rounded-2xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-4 py-3">
          <p className="text-sm font-bold uppercase tracking-wide text-red-800 dark:text-red-200">Human follow-up recommended</p>
          <p className="text-xs text-red-700/80 dark:text-red-300/70 mt-1">
            {explanation || 'This lead looks ready to buy. Give it to a salesperson to call back.'}
          </p>
        </div>
      )}

      <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider">
              {showHandoff ? 'Hot lead' : 'Lead score'}
            </p>
            <p className={`mt-1 font-bold text-[var(--fg)] ${score == null ? 'text-lg' : 'text-3xl'}`}>
              {score == null ? 'Not scored yet' : `${score} / 100`}
            </p>
            {score == null && <p className="text-xs text-[var(--fg-muted)] mt-1">A score appears after the AI has spoken with this lead.</p>}
            {explanation && score != null && (
              <p className="text-xs text-[var(--fg-muted)] mt-1 max-w-md">{explanation}</p>
            )}
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-bold border uppercase tracking-wide ${tempStyle(temp)}`}>
            {temp ? temp : 'Not scored'}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-5">
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Project</p>
            <p className="text-sm font-medium text-[var(--fg)]">{lead.project_name || 'Not assigned'}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Requirement</p>
            <p className="text-sm font-medium">{shown(lead.property_type)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Budget</p>
            <p className="text-sm font-medium">{shown(lead.budget)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Timeline</p>
            <p className="text-sm font-medium">{shown(lead.timeline)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Intent</p>
            <p className="text-sm font-medium">{shown(lead.interest_level)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Main objection</p>
            <p className="text-sm font-medium">{shown(Array.isArray(lead.objections) ? lead.objections[0] : lead.objections)}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">Location</p>
            <p className="text-sm font-medium">{shown(lead.preferred_location)}</p>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-[var(--border)]">
          <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1">AI summary</p>
          <p className="text-sm text-[var(--fg)] leading-relaxed">
            {lead.last_summary || 'Appears after the AI has finished a call with this lead.'}
          </p>
        </div>
      </div>

      <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5">
        <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wider">Next action</p>
        <p className="text-lg font-bold text-[var(--fg)] mt-1">{nextLabel}</p>
        {nextWhen && <p className="text-sm text-[var(--fg-muted)] mt-0.5">{nextWhen}</p>}
        {callbackUnspecified && (
          <p className="text-sm text-amber-700 dark:text-amber-300 mt-0.5">Time not specified — schedule before calling.</p>
        )}
        <div className="flex flex-wrap gap-2 mt-4">
          <button
            type="button"
            onClick={onCallNow}
            disabled={calling || lead.needs_project_assignment}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-ink)] text-white disabled:opacity-40"
          >
            {calling ? 'Connecting…' : 'Call now'}
          </button>
          <Link href={`/communications?lead=${lead.id}`} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
            Messages with this lead
          </Link>
        </div>
        {lead.needs_project_assignment && <p className="mt-2 text-xs text-[var(--fg-muted)]">Call now unlocks after you pick a project.</p>}
      </div>
    </div>
  );
}
