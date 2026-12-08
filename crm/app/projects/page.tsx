'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

type Project = {
  id: string;
  name: string;
  description?: string;
  status: string;
  lead_source?: string;
  team_name?: string;
  team_id?: string | null;
  lead_count?: number;
  created_at: string;
};

const SOURCE_LABELS: Record<string, string> = {
  csv: 'CSV / Excel',
  manual: 'Manual',
  meta: 'Meta',
  google: 'Google',
  indiaMart: 'IndiaMART',
  justdial: 'Justdial',
  zapier: 'Webhook',
  other: 'Other',
};

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string; description: string; teamId: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);

  const save = async (id: string, body: Record<string, unknown>) => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/v1/projects/${id}`, {
        method: 'PATCH',
        headers: await getBackendAuthHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save the project');
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the project');
    } finally {
      setSaving(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const meRes = await fetch('/api/me');
      if (!meRes.ok) return;
      const me = await meRes.json();
      const headers = await getBackendAuthHeaders();
      const [res, teamsRes] = await Promise.all([
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/v1/projects?tenantId=${me.tenantId}`, { headers }),
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/v1/teams?tenantId=${me.tenantId}`, { headers }).catch(() => null),
      ]);
      if (!res.ok) throw new Error('Could not load projects');
      const data = await res.json();
      setProjects(data.projects || []);
      if (teamsRes?.ok) setTeams((await teamsRes.json()).teams || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load projects');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onCreated = () => load();
    window.addEventListener('cortex:project-created', onCreated);
    return () => window.removeEventListener('cortex:project-created', onCreated);
  }, [load]);

  return (
    <AppShell title="Projects">
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
        <div className="cf-card p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--fg-muted)]">Projects</p>
          <h2 className="mt-1 font-serif text-xl text-[var(--fg)]">Projects the AI can sell</h2>
          <p className="mt-2 text-sm text-[var(--fg-muted)] leading-relaxed">
            A project is one property or offer the AI talks about. Each lead belongs to one project, so the AI uses that project&apos;s facts on the call. Use New project at the top right to add one.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : projects.length === 0 ? (
          <div className="cf-card px-6 py-14 text-center">
            <p className="font-serif text-2xl text-[var(--fg)]">No projects yet</p>
            <p className="mt-2 text-sm text-[var(--fg-muted)] max-w-md mx-auto">
              Create a project after you have a team. You can still skip team assignment if you are the only operator.
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <Link href="/team" className="cf-btn-secondary">Set up a team</Link>
              <button
                onClick={() => (document.querySelector('[data-action="new-project"]') as HTMLButtonElement)?.click()}
                className="cf-btn-primary"
              >
                New project
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {projects.map((p) => (
              <div key={p.id} className="cf-card p-4">
                {editing?.id === p.id ? (
                  <form
                    className="space-y-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void save(p.id, { name: editing.name.trim(), description: editing.description.trim(), ...(editing.teamId ? { teamId: editing.teamId } : {}) });
                    }}
                  >
                    <label className="block text-xs text-[var(--fg-muted)]">Name
                      <input className="cf-input mt-1 w-full" required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                    </label>
                    <label className="block text-xs text-[var(--fg-muted)]">Short description
                      <textarea className="cf-input mt-1 w-full" rows={2} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
                    </label>
                    {teams.length > 0 && (
                      <label className="block text-xs text-[var(--fg-muted)]">Team that works this project
                        <select className="cf-input mt-1 w-full" value={editing.teamId} onChange={(e) => setEditing({ ...editing, teamId: e.target.value })}>
                          <option value="">Keep as it is</option>
                          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </label>
                    )}
                    <div className="flex gap-2">
                      <button type="submit" disabled={saving || !editing.name.trim()} className="cf-btn-primary !px-4 !py-2 text-sm">{saving ? 'Saving…' : 'Save'}</button>
                      <button type="button" onClick={() => setEditing(null)} className="cf-btn-secondary !px-4 !py-2 text-sm">Cancel</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--fg)]">{p.name}</p>
                      {p.description && <p className="mt-0.5 text-xs text-[var(--fg-muted)] line-clamp-2">{p.description}</p>}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <span className="text-[11px] rounded-lg border border-[var(--border)] px-2 py-0.5 text-[var(--fg-muted)]">
                          {p.team_name ? `Team: ${p.team_name}` : 'No team'}
                        </span>
                        {p.lead_source && (
                          <span className="text-[11px] rounded-lg border border-[var(--border)] px-2 py-0.5 text-[var(--fg-muted)]">
                            {SOURCE_LABELS[p.lead_source] || p.lead_source}
                          </span>
                        )}
                        <span className={`text-[11px] rounded-lg border px-2 py-0.5 ${p.status === 'active' ? 'border-[var(--teal)]/40 text-[var(--teal)]' : 'border-[var(--border)] text-[var(--fg-muted)]'}`}>
                          {p.status === 'active' ? 'Active' : p.status === 'paused' ? 'Paused' : p.status}
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
                        <Link href={`/leads?project=${p.id}`} className="text-[var(--accent)]">See leads</Link>
                        <Link href={`/knowledge?project=${p.id}`} className="text-[var(--accent)]">Knowledge</Link>
                        <button type="button" className="text-[var(--fg-muted)] hover:text-[var(--fg)]" onClick={() => setEditing({ id: p.id, name: p.name, description: p.description || '', teamId: p.team_id || '' })}>Edit</button>
                        <button
                          type="button"
                          disabled={saving}
                          className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          onClick={() => {
                            const next = p.status === 'active' ? 'paused' : 'active';
                            if (next === 'paused' && !window.confirm(`Pause ${p.name}? The AI stops using it for new calls. Its leads stay.`)) return;
                            void save(p.id, { status: next });
                          }}
                        >
                          {p.status === 'active' ? 'Pause' : 'Make active'}
                        </button>
                      </div>
                    </div>
                    <Link href={`/leads?project=${p.id}`} className="text-right shrink-0">
                      <p className="text-2xl font-bold text-[var(--accent)]">{Number(p.lead_count || 0)}</p>
                      <p className="text-[10px] text-[var(--fg-muted)]">leads</p>
                    </Link>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
