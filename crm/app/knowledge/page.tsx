'use client';

import { useCallback, useEffect, useState } from 'react';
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
};

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv',
};

export default function KnowledgePage() {
  const { canManage } = useWorkspace();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState('tenant');
  const [kind, setKind] = useState('facts');
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProjectId] = useState('');

  const load = useCallback(async () => {
    const headers = await getBackendAuthHeaders();
    const [dRes, pRes] = await Promise.all([
      fetch(`${API}/v1/kb/documents`, { headers, cache: 'no-store' }),
      fetch(`${API}/v1/projects?tenantId=ignored`, { headers, cache: 'no-store' }),
    ]);
    const body = await dRes.json().catch(() => ({}));
    if (!dRes.ok) throw new Error(body.error || 'Could not load documents');
    setDocs(body.documents || []);
    const pBody = await pRes.json().catch(() => ({}));
    setProjects(pBody.projects || []);
  }, []);

  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : 'Could not load')); }, [load]);

  const upload = async (file: File) => {
    setError(null);
    if (file.size > 4 * 1024 * 1024) { setError('File must be under 4 MB'); return; }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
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
    await load();
    setTimeout(() => void load(), 2500);
  };

  const remove = async (id: string) => {
    const headers = await getBackendAuthHeaders();
    await fetch(`${API}/v1/kb/documents/${id}`, { method: 'DELETE', headers });
    await load();
  };

  const retry = async (id: string) => {
    const headers = await getBackendAuthHeaders();
    await fetch(`${API}/v1/kb/documents/${id}/retry`, { method: 'POST', headers });
    await load();
  };

  return (
    <AppShell>
      <Page>
        <PageHeader title="Knowledge" description="Tenant, project, and campaign documents the agent can quote. Facts stay separate from sales instructions." />
        {error && <ErrorState message={error} />}
        {canManage && (
          <Section title="Upload" description="PDF, DOCX, TXT, CSV, or Markdown, up to 4 MB. Scanned PDFs without a text layer are rejected.">
            <div className="mb-3 flex flex-wrap gap-2">
              <select className="cf-input" value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="tenant">Whole workspace</option>
                <option value="project">One project</option>
              </select>
              {scope === 'project' && (
                <select className="cf-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  <option value="">Choose a project</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <select className="cf-input" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="facts">Facts</option>
                <option value="instructions">Sales instructions</option>
                <option value="restrictions">Restrictions</option>
              </select>
            </div>
            <label
              className="flex cursor-pointer flex-col items-center rounded-2xl border border-dashed border-[var(--border)] px-6 py-8 text-sm text-[var(--fg-muted)]"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void upload(f); }}
            >
              Drop a file or click to upload
              <input type="file" className="sr-only" accept=".pdf,.docx,.txt,.md,.csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
            </label>
          </Section>
        )}
        <Section title="Documents">
          {docs.length === 0 ? <EmptyState title="No documents yet" description="Upload a brochure, FAQ, or price sheet." /> : (
            <ul className="divide-y divide-[var(--border)]">
              {docs.map((d) => (
                <li key={d.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{d.title}</p>
                      <p className="text-xs text-[var(--fg-muted)]">{d.scope} · {d.kind} · {d.file_name} · {d.chunk_count} chunks</p>
                      {d.error && <p className="mt-1 text-xs text-red-600">{d.error}</p>}
                      {d.preview && <p className="mt-1 line-clamp-2 text-xs text-[var(--fg-muted)]">{d.preview}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={d.status === 'indexed' ? 'teal' : d.status === 'failed' ? 'danger' : 'gold'}>{d.status}</Badge>
                      {canManage && d.status === 'failed' && <button type="button" className="text-xs underline" onClick={() => void retry(d.id)}>Retry</button>}
                      {canManage && <button type="button" className="text-xs underline" onClick={() => void remove(d.id)}>Delete</button>}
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
