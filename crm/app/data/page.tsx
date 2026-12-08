'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { useTenantId } from '@/app/hooks/useTenantId';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useWorkspace } from '../contexts/WorkspaceContext';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

export default function DataManagementPage() {
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [leadCount, setLeadCount] = useState<number | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string; details?: string[]; leadId?: string | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const { canManage, ready } = useWorkspace();

  useEffect(() => {
    fetch('/api/crm-data?action=leads')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setLeadCount(Array.isArray(d?.leads) ? d.leads.length : null))
      .catch(() => setLeadCount(null));
  }, []);
  const { tenantId } = useTenantId();
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    inquiry: '',
    source: 'Manual Entry',
    project_id: '',
  });

  useEffect(() => {
    if (!API || !tenantId) return;
    void (async () => {
      try {
        const headers = await getBackendAuthHeaders();
        const res = await fetch(`${API}/v1/projects?tenantId=${encodeURIComponent(tenantId)}`, { headers });
        if (res.ok) {
          const d = await res.json();
          setProjects(d.projects || []);
        }
      } catch {
        setProjects([]);
      }
    })();
  }, [tenantId]);

  const downloadCsvTemplate = () => {
    const header = 'name,phone,email,inquiry,source,project';
    const example =
      `"Jane Doe","+919876543210","jane@example.com","2BHK in Indiranagar","CSV Import","${(projects[0]?.name || '').replace(/"/g, '""')}"`;
    const csv = `${header}\n${example}\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'leads-import-template.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const handleFileImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setMessage({ tone: 'error', text: 'Only CSV files can be imported. In Excel, use File, Save as, CSV, then choose that file.' });
      event.target.value = '';
      return;
    }

    if (!window.confirm(`Import leads from “${file.name}”? Existing leads are kept. A row whose phone number already exists is skipped.`)) {
      event.target.value = '';
      return;
    }

    setImporting(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await fetch('/api/import', { method: 'POST', body: formData });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'The import failed. Check that the file has name and phone columns.');
      setMessage({
        tone: 'ok',
        text: `Imported ${data.imported || 0} of ${data.total || 0} rows. ${data.skipped || 0} skipped.`,
        details: (data.errors || []).slice(0, 20),
      });
      setLeadCount((count) => (count == null ? count : count + (data.imported || 0)));
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'The import failed.' });
    } finally {
      setImporting(false);
      event.target.value = '';
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const response = await fetch('/api/crm-data?action=leads');
      const data = await response.json();
      const leads = data.leads || [];
      const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const headers = ['Name', 'Phone', 'Email', 'Inquiry', 'Source', 'Status', 'Project', 'Created'];
      const csvRows = [
        headers.join(','),
        ...leads.map((lead: Record<string, unknown>) =>
          [lead.name, lead.phone, lead.email, lead.inquiry, lead.source, lead.status, lead.project_name, lead.created_at].map(cell).join(',')
        ),
      ];

      const csvContent = csvRows.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `leads-export-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      setMessage({ tone: 'error', text: 'The export failed. Retry in a moment.' });
    } finally {
      setExporting(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch('/api/crm-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'append', lead: formData }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409) {
        setMessage({ tone: 'error', text: data.error || 'A lead with this phone number already exists.', leadId: data.leadId });
        return;
      }
      if (!response.ok) throw new Error(data.error || 'The lead could not be added.');
      setMessage({ tone: 'ok', text: `${formData.name} was added.`, leadId: data.leadId });
      setLeadCount((count) => (count == null ? count : count + 1));
      setFormData({
        name: '',
        phone: '',
        email: '',
        inquiry: '',
        source: 'Manual Entry',
        project_id: '',
      });
      setShowManualForm(false);
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'The lead could not be added.' });
    } finally {
      setSaving(false);
    }
  };

  const inputCls = "w-full px-4 py-2.5 border border-[var(--border)] rounded-xl focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]/40 transition-all text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none bg-[var(--bg-elevated)]";

  return (
    <AppShell title="Add leads">
      <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
        <div className="mb-6">
          <h1 className="font-serif text-3xl text-[var(--fg)]">Add leads</h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">Add one lead, import a spreadsheet, or connect a source so leads arrive on their own.</p>
        </div>
        {ready && !canManage && (
          <div className="mb-6 rounded-2xl border border-[var(--border)] bg-[var(--bg-warm)] px-4 py-3 text-sm text-[var(--fg)]">
            Only admins and managers can import or export leads. You can still add one lead below.
          </div>
        )}
        {message && (
          <div className={`mb-6 rounded-2xl border px-4 py-3 text-sm ${message.tone === 'ok' ? 'border-[var(--teal)]/40 bg-[var(--teal-soft)] text-[var(--fg)]' : 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300'}`}>
            <p className="font-medium">
              {message.text}
              {message.leadId && <Link href={`/leads/${message.leadId}`} className="ml-2 font-semibold text-[var(--accent)]">Open the lead</Link>}
            </p>
            {message.details && message.details.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                {message.details.map((line) => <li key={line}>{line}</li>)}
              </ul>
            )}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {/* Import */}
          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 hover:shadow-md transition-shadow">
            <div className="w-10 h-10 bg-[var(--accent-soft)] border border-[var(--accent)]/30 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-5 h-5 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
            </div>
            <h2 className="text-sm font-bold text-[var(--fg)] mb-1">Import a CSV file</h2>
            <p className="text-xs text-[var(--fg-muted)] mb-3">Name and phone are required. Put a project name in the project column to file leads under it. Save Excel sheets as CSV first.</p>
            <label className="block cursor-pointer mb-2">
              <span className={`inline-flex items-center gap-2 px-4 py-2 bg-[var(--accent)] text-white rounded-xl text-xs font-semibold hover:bg-[var(--accent-hover)] transition-colors ${importing ? 'opacity-50' : ''}`}>
                {importing ? 'Importing…' : 'Choose file'}
              </span>
              <input type="file" accept=".csv,text/csv" onChange={handleFileImport} disabled={importing} className="hidden" />
            </label>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              Download CSV template
            </button>
          </div>

          {/* Export */}
          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 hover:shadow-md transition-shadow">
            <div className="w-10 h-10 bg-[var(--accent-soft)] border border-[var(--accent)]/40 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-5 h-5 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
            </div>
            <h2 className="text-sm font-bold text-[var(--fg)] mb-1">Export leads</h2>
            <p className="text-xs text-[var(--fg-muted)] mb-2">Download every lead you can see as a CSV file.</p>
            {leadCount !== null && (
              <p className="text-[11px] font-medium text-[var(--accent)] bg-[var(--accent-soft)] border border-[var(--accent)]/40 rounded-lg px-2.5 py-1.5 mb-3">
                {leadCount} lead{leadCount !== 1 ? 's' : ''} will be included
              </p>
            )}
            <button onClick={handleExport} disabled={exporting} className="px-4 py-2 bg-[var(--accent)] text-white rounded-xl text-xs font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors">
              {exporting ? 'Exporting...' : 'Export CSV'}
            </button>
          </div>

          {/* Manual Entry */}
          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 hover:shadow-md transition-shadow">
            <div className="w-10 h-10 bg-[var(--teal-soft)] border border-[var(--teal)]/30 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-5 h-5 text-[var(--teal)]" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
            </div>
            <h2 className="text-sm font-bold text-[var(--fg)] mb-1">Add one lead</h2>
            <p className="text-xs text-[var(--fg-muted)] mb-4">Type in a name, phone, and what they asked about.</p>
            <button onClick={() => setShowManualForm(!showManualForm)} className="px-4 py-2 bg-[var(--teal)] text-white rounded-xl text-xs font-semibold hover:opacity-90 transition-opacity">
              {showManualForm ? 'Close the form' : 'Add a lead'}
            </button>
          </div>

          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 hover:shadow-md transition-shadow">
            <div className="w-10 h-10 bg-[var(--gold-soft)] border border-[var(--gold)]/30 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-5 h-5 text-[var(--gold)]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
              </svg>
            </div>
            <h2 className="text-sm font-bold text-[var(--fg)] mb-1">Connect a source</h2>
            <p className="text-xs text-[var(--fg-muted)] mb-4">Meta, Google, your website form, or another tool sends leads in automatically.</p>
            <Link href="/integrations" className="inline-block px-4 py-2 bg-[var(--bg-warm)] text-[var(--fg)] rounded-xl text-xs font-semibold hover:opacity-90">
              Open connections
            </Link>
          </div>
        </div>

        {/* Manual form */}
        {showManualForm && (
          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 sm:p-6">
            <h2 className="text-sm font-bold text-[var(--fg)] mb-5 flex items-center gap-2">
              <span className="w-1 h-4 bg-[var(--accent)] rounded-full" />
              Add a lead
            </h2>
            <form onSubmit={handleManualSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">Name *</label>
                <input type="text" required value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className={inputCls} placeholder="Full name" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">Phone *</label>
                  <input type="tel" required value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} className={inputCls} placeholder="+91 XXXXX XXXXX" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">Email</label>
                  <input type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className={inputCls} placeholder="email@example.com" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">What they asked about</label>
                <textarea value={formData.inquiry} onChange={(e) => setFormData({ ...formData, inquiry: e.target.value })} rows={3} className={inputCls} placeholder="What is the lead interested in?" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">Source</label>
                <input type="text" value={formData.source} onChange={(e) => setFormData({ ...formData, source: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">Project</label>
                <select
                  value={formData.project_id}
                  onChange={(e) => setFormData({ ...formData, project_id: e.target.value })}
                  className={inputCls}
                >
                  <option value="">Assign automatically if only one project exists</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-3 pt-1">
                <button type="submit" disabled={saving} className="px-5 py-2.5 bg-[var(--accent)] text-white rounded-xl text-sm font-semibold hover:bg-[var(--accent-hover)] shadow-sm transition-colors disabled:opacity-50">{saving ? 'Adding…' : 'Add lead'}</button>
                <button type="button" onClick={() => setShowManualForm(false)} className="px-5 py-2.5 bg-[var(--bg-warm)] text-[var(--fg-muted)] rounded-xl text-sm font-medium hover:bg-[var(--bg-warm)] transition-colors">Cancel</button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}

