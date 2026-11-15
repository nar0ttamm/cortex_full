'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { useTenantId } from '@/app/hooks/useTenantId';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

export default function DataManagementPage() {
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [leadCount, setLeadCount] = useState<number | null>(null);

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
    const header = 'name,phone,email,inquiry,source,project_id';
    const example =
      '"Jane Doe","+919876543210","jane@example.com","2BHK in Indiranagar","CSV Import",""';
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

    if (
      !window.confirm(
        `Import leads from “${file.name}”?\n\nExisting rows are not deleted; duplicates may be rejected by the server depending on phone number.`
      )
    ) {
      event.target.value = '';
      return;
    }

    setImporting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/import', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        throw new Error('Import failed');
      }

      alert('Import successful!');
      window.location.reload();
    } catch (error) {
      alert('Import failed. Please check the file format.');
      console.error('Import error:', error);
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const response = await fetch('/api/crm-data?action=leads');
      const data = await response.json();
      const leads = data.leads || [];

      // Convert to CSV
      const headers = ['Name', 'Phone', 'Email', 'Inquiry', 'Source', 'Status'];
      const csvRows = [
        headers.join(','),
        ...leads.map((lead: any) =>
          [
            `"${lead.name || ''}"`,
            `"${lead.phone || ''}"`,
            `"${lead.email || ''}"`,
            `"${lead.inquiry || ''}"`,
            `"${lead.source || ''}"`,
            `"${lead.status || ''}"`,
          ].join(',')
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
    } catch (error) {
      alert('Export failed');
      console.error('Export error:', error);
    } finally {
      setExporting(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/crm-data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'append',
          lead: formData,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to add lead');
      }

      alert('Lead added successfully!');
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
      alert('Failed to add lead');
      console.error('Submit error:', error);
    }
  };

  const inputCls = "w-full px-4 py-2.5 border border-[var(--border)] rounded-xl focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]/40 transition-all text-sm text-[var(--fg)] placeholder:text-[var(--fg-muted)] outline-none bg-[var(--bg-elevated)]";

  return (
    <AppShell title="Data Management">
      <div className="p-4 sm:p-6 lg:p-8 max-w-4xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {/* Import */}
          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 hover:shadow-md transition-shadow">
            <div className="w-10 h-10 bg-sky-50 border border-sky-100 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-5 h-5 text-sky-500" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
            </div>
            <h2 className="text-sm font-bold text-[var(--fg)] mb-1">Import Data</h2>
            <p className="text-xs text-[var(--fg-muted)] mb-3">CSV or Excel — name & phone required</p>
            <label className="block cursor-pointer mb-2">
              <span className={`inline-flex items-center gap-2 px-4 py-2 bg-sky-500 text-white rounded-xl text-xs font-semibold hover:bg-sky-600 transition-colors ${importing ? 'opacity-50' : ''}`}>
                {importing ? 'Importing...' : 'Choose File'}
              </span>
              <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileImport} disabled={importing} className="hidden" />
            </label>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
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
            <h2 className="text-sm font-bold text-[var(--fg)] mb-1">Export Data</h2>
            <p className="text-xs text-[var(--fg-muted)] mb-2">Download all leads as a CSV file</p>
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
            <div className="w-10 h-10 bg-violet-50 border border-violet-100 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-5 h-5 text-violet-500" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
            </div>
            <h2 className="text-sm font-bold text-[var(--fg)] mb-1">Manual Entry</h2>
            <p className="text-xs text-[var(--fg-muted)] mb-4">Add a single lead manually</p>
            <button onClick={() => setShowManualForm(!showManualForm)} className="px-4 py-2 bg-violet-500 text-white rounded-xl text-xs font-semibold hover:bg-violet-600 transition-colors">
              {showManualForm ? 'Cancel' : 'Add Lead'}
            </button>
          </div>

          {/* Tips */}
          <div className="bg-gradient-to-br from-slate-50 to-teal-50/50 rounded-2xl border border-[var(--border)] p-5">
            <h2 className="text-sm font-bold text-[var(--fg)] mb-2">Data tips</h2>
            <ul className="text-xs text-[var(--fg-muted)] space-y-2 list-disc list-inside leading-relaxed">
              <li>Use E.164 phone numbers (+country) for best deduplication.</li>
              <li>Export includes current snapshot — refresh the page after imports.</li>
              <li>Integrations tab can feed leads automatically from ads and forms.</li>
            </ul>
          </div>
        </div>

        {/* Manual form */}
        {showManualForm && (
          <div className="bg-[var(--bg-elevated)] rounded-2xl border border-[var(--border)] shadow-sm p-5 sm:p-6">
            <h2 className="text-sm font-bold text-[var(--fg)] mb-5 flex items-center gap-2">
              <span className="w-1 h-4 bg-[var(--accent)] rounded-full" />
              Add New Lead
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
                <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">Inquiry *</label>
                <textarea required value={formData.inquiry} onChange={(e) => setFormData({ ...formData, inquiry: e.target.value })} rows={3} className={inputCls} placeholder="What is the lead interested in?" />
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
                <button type="submit" className="px-5 py-2.5 bg-[var(--accent)] text-white rounded-xl text-sm font-semibold hover:bg-[var(--accent-hover)] shadow-sm transition-colors">Add Lead</button>
                <button type="button" onClick={() => setShowManualForm(false)} className="px-5 py-2.5 bg-[var(--bg-warm)] text-[var(--fg-muted)] rounded-xl text-sm font-medium hover:bg-[var(--bg-warm)] transition-colors">Cancel</button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}

