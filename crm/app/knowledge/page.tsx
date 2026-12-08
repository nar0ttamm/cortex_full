'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, EmptyState, ErrorState, Badge, Notice } from '../components/ui';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useWorkspace } from '../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

type Doc = {
  id: string;
  title: string;
  scope: string;
  kind: string;
  status: string;
  error?: string | null;
  file_name: string;
  chunk_count: number;
  preview?: string | null;
  document_group_id: string;
  project_id?: string | null;
  created_at?: string;
};

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv',
};

const KIND_LABEL: Record<string, string> = {
  facts: 'Facts',
  instructions: 'Sales instructions',
  restrictions: 'Never say',
};

const STATUS_LABEL: Record<string, string> = {
  indexed: 'Ready',
  processing: 'Reading…',
  uploaded: 'Waiting',
  failed: 'Failed',
};

export default function KnowledgePage() {
  const { canManage } = useWorkspace();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scope, setScope] = useState('tenant');
  const [kind, setKind] = useState('facts');
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProjectId] = useState('');
  const [filterProject, setFilterProject] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('project');
    if (p) { setFilterProject(p); setScope('project'); setProjectId(p); }
  }, []);

  const load = useCallback(async () => {
    const headers = await getBackendAuthHeaders();
    const [dRes, pRes] = await Promise.all([
      fetch(`${API}/v1/kb/documents`, { headers, cache: 'no-store' }),
      fetch(`${API}/v1/projects`, { headers, cache: 'no-store' }),
    ]);
    const body = await dRes.json().catch(() => ({}));
    if (!dRes.ok) throw new Error(body.error || 'Could not load documents');
    setDocs(body.documents || []);
    const pBody = await pRes.json().catch(() => ({}));
    setProjects(pBody.projects || []);
  }, []);

  useEffect(() => {
    void load()
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load'))
      .finally(() => setLoading(false));
  }, [load]);

  const projectName = useCallback((id?: string | null) => projects.find((p) => p.id === id)?.name || 'A project', [projects]);

  const shown = useMemo(
    () => (filterProject ? docs.filter((d) => d.project_id === filterProject || d.scope === 'tenant') : docs),
    [docs, filterProject],
  );

  const upload = async (file: File) => {
    setError(null);
    setNotice(null);
    if (scope === 'project' && !projectId) { setError('Choose which project this file is for, then upload again.'); return; }
    if (file.size > 4 * 1024 * 1024) { setError('That file is bigger than 4 MB. Split it or compress it, then try again.'); return; }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!MIME[ext]) { setError('Use a PDF, Word (.docx), text, Markdown, or CSV file.'); return; }
    setUploading(true);
    try {
      const headers = await getBackendAuthHeaders();
      delete headers['Content-Type'];
      headers['x-file-name'] = file.name;
      headers['x-mime-type'] = MIME[ext] || file.type || 'text/plain';
      headers['x-scope'] = scope;
      headers['x-kind'] = kind;
      if (scope === 'project' && projectId) headers['x-project-id'] = projectId;
      const res = await fetch(`${API}/v1/kb/documents/upload`, { method: 'POST', headers, body: await file.arrayBuffer() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'Upload failed'); return; }
      setNotice(`${file.name} uploaded. The agent can use it once it shows Ready.`);
      await load();
      setTimeout(() => void load(), 2500);
      setTimeout(() => void load(), 8000);
    } finally {
      setUploading(false);
    }
  };

  const remove = async (d: Doc) => {
    if (!window.confirm(`Delete "${d.title}"? The AI agent will stop using it on calls.`)) return;
    const headers = await getBackendAuthHeaders();
    const res = await fetch(`${API}/v1/kb/documents/${d.id}`, { method: 'DELETE', headers });
    if (!res.ok) { setError('Could not delete that document. Try again.'); return; }
    setNotice(`Deleted ${d.title}.`);
    await load();
  };

  const retry = async (id: string) => {
    const headers = await getBackendAuthHeaders();
    await fetch(`${API}/v1/kb/documents/${id}/retry`, { method: 'POST', headers });
    setNotice('Reading the file again.');
    await load();
    setTimeout(() => void load(), 4000);
  };

  return (
    <AppShell>
      <Page>
        <PageHeader
          title="Knowledge"
          description="Brochures, price sheets, and FAQs the AI agent can quote on calls. Upload for the whole workspace or for one project."
        />
        {error && <ErrorState message={error} />}
        {notice && <Notice tone="success">{notice}</Notice>}
        {filterProject && (
          <Notice>
            Showing files for {projectName(filterProject)} and files shared by the whole workspace.{' '}
            <button type="button" className="font-semibold underline" onClick={() => { setFilterProject(''); window.history.replaceState(null, '', '/knowledge'); }}>Show all files</button>
          </Notice>
        )}
        {canManage ? (
          <Section title="Upload a file" description="PDF, Word (.docx), text, Markdown, or CSV, up to 4 MB. Scanned PDFs with no selectable text cannot be read.">
            <div className="mb-3 grid gap-3 sm:grid-cols-3">
              <label className="text-sm">Who it is for
                <select className="cf-input mt-1 w-full" value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="tenant">Whole workspace</option>
                  <option value="project">One project</option>
                </select>
              </label>
              {scope === 'project' && (
                <label className="text-sm">Project
                  <select className="cf-input mt-1 w-full" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                    <option value="">Choose a project</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}
              <label className="text-sm">What it contains
                <select className="cf-input mt-1 w-full" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="facts">Facts (prices, sizes, amenities)</option>
                  <option value="instructions">Sales instructions</option>
                  <option value="restrictions">Things never to say</option>
                </select>
              </label>
            </div>
            <label
              className={`flex flex-col items-center rounded-2xl border border-dashed border-[var(--border)] px-6 py-8 text-sm text-[var(--fg-muted)] ${uploading ? 'cursor-wait opacity-60' : 'cursor-pointer hover:bg-[var(--bg-warm)]'}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f && !uploading) void upload(f); }}
            >
              {uploading ? 'Uploading…' : 'Drop a file here or click to choose one'}
              <input type="file" className="sr-only" disabled={uploading} accept=".pdf,.docx,.txt,.md,.csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
            </label>
          </Section>
        ) : (
          <Notice>Only admins and managers can upload or delete files.</Notice>
        )}
        <Section title="Files">
          {loading ? (
            <p className="py-6 text-center text-sm text-[var(--fg-muted)]">Loading files…</p>
          ) : shown.length === 0 ? (
            <EmptyState title="No files yet" description="Upload a brochure, FAQ, or price sheet so the agent can answer questions with real facts." />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {shown.map((d) => (
                <li key={d.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{d.title}</p>
                      <p className="text-xs text-[var(--fg-muted)]">
                        {d.scope === 'project' ? projectName(d.project_id) : d.scope === 'campaign' ? 'One campaign' : 'Whole workspace'}
                        {' · '}{KIND_LABEL[d.kind] || d.kind}
                        {' · '}{d.file_name}
                        {d.status === 'indexed' ? ` · ${d.chunk_count} ${d.chunk_count === 1 ? 'section' : 'sections'} read` : ''}
                      </p>
                      {d.error && <p className="mt-1 text-xs text-red-600">{d.error}</p>}
                      {d.preview && <p className="mt-1 line-clamp-2 text-xs text-[var(--fg-muted)]">{d.preview}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Badge tone={d.status === 'indexed' ? 'teal' : d.status === 'failed' ? 'danger' : 'gold'}>{STATUS_LABEL[d.status] || d.status}</Badge>
                      {canManage && d.status === 'failed' && <button type="button" className="text-xs font-semibold text-[var(--accent)] underline" onClick={() => void retry(d.id)}>Try again</button>}
                      {canManage && <button type="button" className="text-xs text-red-600 underline" onClick={() => void remove(d)}>Delete</button>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </Page>
    </AppShell>
  );
}
