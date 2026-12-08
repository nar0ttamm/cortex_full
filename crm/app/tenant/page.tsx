'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../components/AppShell';
import { Page, PageHeader, Section, ErrorState, Notice, Skeleton } from '../components/ui';
import { useTenantId } from '@/app/hooks/useTenantId';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API_URL = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

interface TenantProfile {
  name: string;
  owner_name: string;
  contact_email: string;
  whatsapp_number: string;
  phone_number: string;
  business_type: string;
  website: string;
  timezone: string;
  average_deal_value: string;
  default_project_id: string;
  address: string;
  gstin: string;
}

const EMPTY: TenantProfile = {
  name: '', owner_name: '', contact_email: '', whatsapp_number: '',
  phone_number: '', business_type: '', website: '', timezone: 'Asia/Kolkata',
  average_deal_value: '', default_project_id: '', address: '', gstin: '',
};

const TIMEZONES = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo',
  'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles',
  'Australia/Sydney', 'UTC',
];

const BUSINESS_TYPES = [
  'Real Estate', 'Insurance', 'Education', 'Healthcare', 'Finance',
  'E-commerce', 'Consulting', 'Hospitality', 'Automotive', 'Technology', 'Other',
];

type Field = { key: keyof TenantProfile; label: string; type?: string; placeholder?: string; hint?: string; options?: string[]; wide?: boolean };

const BUSINESS: Field[] = [
  { key: 'name', label: 'Business name', placeholder: 'Acme Real Estate', hint: 'The AI says this name on calls.', wide: true },
  { key: 'business_type', label: 'Industry', placeholder: 'Choose an industry', options: BUSINESS_TYPES },
  { key: 'website', label: 'Website (optional)', placeholder: 'https://yourbusiness.com', type: 'url' },
  { key: 'timezone', label: 'Time zone', placeholder: 'Choose a time zone', hint: 'Calls, reminders, and site visits use this clock.', options: TIMEZONES },
  { key: 'average_deal_value', label: 'Average deal value in ₹ (optional)', placeholder: 'e.g. 5000000', type: 'number', hint: 'Only used for the estimated pipeline on Home. Never shown as revenue.' },
  { key: 'gstin', label: 'GSTIN (optional)', placeholder: '22AAAAA0000A1Z5', hint: 'Printed on your invoices. 15 letters and digits.' },
  { key: 'address', label: 'Business address (optional)', placeholder: 'Office address', wide: true },
];

const CONTACT: Field[] = [
  { key: 'owner_name', label: 'Owner name', placeholder: 'Your name' },
  { key: 'phone_number', label: 'Business phone', placeholder: '+91 98765 43210', type: 'tel' },
  { key: 'contact_email', label: 'Email for new-lead alerts', placeholder: 'sales@yourbusiness.com', type: 'email', hint: 'New leads and site visit bookings are emailed here.' },
  { key: 'whatsapp_number', label: 'WhatsApp number for alerts', placeholder: '+91 98765 43210', type: 'tel', hint: 'Include the country code, like +91.' },
];

export default function TenantPage() {
  const { tenantId } = useTenantId();
  const { canManage } = useWorkspace();
  const [form, setForm] = useState<TenantProfile>(EMPTY);
  const [original, setOriginal] = useState<TenantProfile>(EMPTY);
  const [projects, setProjects] = useState<{ id: string; name: string; status?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTenant = useCallback(async () => {
    if (!tenantId || !API_URL) return;
    try {
      setLoading(true);
      setError(null);
      const headers = await getBackendAuthHeaders();
      const [res, pRes] = await Promise.all([
        fetch(`${API_URL}/v1/tenant/${tenantId}`, { headers, cache: 'no-store' }),
        fetch(`${API_URL}/v1/projects?tenantId=${encodeURIComponent(tenantId)}`, { headers, cache: 'no-store' }).catch(() => null),
      ]);
      if (!res.ok) throw new Error('Could not load your workspace details. Try again.');
      const t = (await res.json()).tenant;
      const s = t.settings || {};
      const next: TenantProfile = {
        name: t.name || '',
        owner_name: s.owner_name || '',
        contact_email: s.contact_email || '',
        whatsapp_number: s.whatsapp_number || '',
        phone_number: s.phone_number || '',
        business_type: s.business_type || t.industry || '',
        website: s.website || '',
        timezone: s.timezone || 'Asia/Kolkata',
        average_deal_value: s.average_deal_value != null ? String(s.average_deal_value) : '',
        default_project_id: s.default_project_id || '',
        address: t.address || '',
        gstin: t.gstin || '',
      };
      setForm(next);
      setOriginal(next);
      if (pRes?.ok) setProjects((await pRes.json()).projects || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your workspace details.');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => { void fetchTenant(); }, [fetchTenant]);

  const dirty = JSON.stringify(form) !== JSON.stringify(original);

  const handleSave = async () => {
    if (!tenantId || !API_URL) return;
    if (!form.name.trim()) { setError('Business name cannot be empty.'); return; }
    if (form.gstin.trim() && !/^[0-9A-Z]{15}$/i.test(form.gstin.trim())) { setError('A GSTIN has 15 letters and digits.'); return; }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { name, address, gstin, ...rest } = form;
      const res = await fetch(`${API_URL}/v1/tenant/${tenantId}`, {
        method: 'PATCH',
        headers: await getBackendAuthHeaders(),
        body: JSON.stringify({
          name: name.trim(),
          address,
          gstin,
          settings: {
            ...rest,
            average_deal_value: rest.average_deal_value ? Number(rest.average_deal_value) : null,
            default_project_id: rest.default_project_id || null,
          },
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not save. Try again.');
      }
      setOriginal(form);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const renderField = (f: Field) => (
    <label key={f.key} className={`block text-sm ${f.wide ? 'sm:col-span-2' : ''}`}>
      <span className="font-medium text-[var(--fg)]">{f.label}</span>
      {f.options ? (
        <select className="cf-input mt-1 w-full" disabled={!canManage} value={form[f.key]} onChange={(e) => { setSaved(false); setForm({ ...form, [f.key]: e.target.value }); }}>
          <option value="">{f.placeholder}</option>
          {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input
          className="cf-input mt-1 w-full"
          type={f.type || 'text'}
          disabled={!canManage}
          value={form[f.key]}
          placeholder={f.placeholder}
          min={f.type === 'number' ? 0 : undefined}
          onChange={(e) => { setSaved(false); setForm({ ...form, [f.key]: e.target.value }); }}
        />
      )}
      {f.hint && <span className="mt-1 block text-xs text-[var(--fg-muted)]">{f.hint}</span>}
    </label>
  );

  return (
    <AppShell>
      <Page>
        <PageHeader
          eyebrow="Settings"
          title="Workspace"
          description="Your business details. The AI agent uses the name and industry on every call."
          actions={<Link href="/settings" className="cf-btn-secondary !px-3 !py-1.5 text-xs">Back to Settings</Link>}
        />
        {error && <ErrorState message={error} onRetry={loading ? () => void fetchTenant() : undefined} />}
        {saved && <Notice tone="success">Saved. New calls use these details.</Notice>}
        {!canManage && <Notice>Only admins and managers can change workspace details.</Notice>}
        {loading ? (
          <Skeleton className="h-96" />
        ) : (
          <>
            <Section title="Business">
              <div className="grid gap-4 sm:grid-cols-2">
                {BUSINESS.map(renderField)}
                <label className="block text-sm">
                  <span className="font-medium text-[var(--fg)]">Default project</span>
                  <select className="cf-input mt-1 w-full" disabled={!canManage} value={form.default_project_id} onChange={(e) => { setSaved(false); setForm({ ...form, default_project_id: e.target.value }); }}>
                    <option value="">None</option>
                    {projects.filter((p) => p.status !== 'archived').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <span className="mt-1 block text-xs text-[var(--fg-muted)]">New leads that arrive without a project go here.</span>
                </label>
              </div>
            </Section>
            <Section title="Contact and alerts">
              <div className="grid gap-4 sm:grid-cols-2">{CONTACT.map(renderField)}</div>
            </Section>
            {canManage && (
              <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 shadow-[var(--shadow-md)]">
                <button type="button" className="cf-btn-primary" disabled={saving || !dirty} onClick={() => void handleSave()}>
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
                <button type="button" className="cf-btn-secondary" disabled={saving || !dirty} onClick={() => { setForm(original); setError(null); }}>
                  Undo changes
                </button>
                <span className="text-xs text-[var(--fg-muted)]">{dirty ? 'You have unsaved changes.' : 'Everything is saved.'}</span>
              </div>
            )}
          </>
        )}
      </Page>
    </AppShell>
  );
}
