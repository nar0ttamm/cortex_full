'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { useTenantId } from '@/app/hooks/useTenantId';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API_URL = process.env.NEXT_PUBLIC_API_URL || '';

interface TenantProfile {
  name: string;
  // settings fields
  owner_name: string;
  contact_email: string;
  whatsapp_number: string;
  phone_number: string;
  business_type: string;
  website: string;
  timezone: string;
  call_delay_seconds: string;
  average_deal_value: string;
  default_project_id: string;
}

const TIMEZONES = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo',
  'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles',
  'Australia/Sydney', 'UTC',
];

const BUSINESS_TYPES = [
  'Real Estate', 'Insurance', 'Education', 'Healthcare', 'Finance',
  'E-commerce', 'Consulting', 'Hospitality', 'Automotive', 'Technology', 'Other',
];

const FIELDS: { key: keyof TenantProfile; label: string; type?: string; placeholder?: string; hint?: string; options?: string[] }[] = [
  { key: 'name',              label: 'Business Name',         placeholder: 'e.g. Acme Real Estate',           hint: 'Your company or brand name' },
  { key: 'owner_name',        label: 'Owner / Admin Name',    placeholder: 'e.g. Narottam Sharma',            hint: 'Primary contact person' },
  { key: 'contact_email',     label: 'Lead Notification Email', placeholder: 'e.g. admin@yourbusiness.com',  hint: 'Receive new lead alerts on this email' },
  { key: 'whatsapp_number',   label: 'WhatsApp Number',       placeholder: '+91 XXXXX XXXXX',                 hint: 'Receive WhatsApp lead alerts (E.164 format)', type: 'tel' },
  { key: 'phone_number',      label: 'Phone Number',          placeholder: '+91 XXXXX XXXXX',                 hint: 'Business contact number', type: 'tel' },
  { key: 'website',           label: 'Website',               placeholder: 'https://yourbusiness.com',        hint: 'Your website URL (optional)', type: 'url' },
  { key: 'business_type',     label: 'Industry / Business Type', placeholder: 'Select industry',             hint: 'Helps personalize AI responses', options: BUSINESS_TYPES },
  { key: 'timezone',          label: 'Timezone',              placeholder: 'Select timezone',                 hint: 'Used for scheduling calls and reminders', options: TIMEZONES },
  { key: 'call_delay_seconds', label: 'Call Delay (seconds)', placeholder: '60',                             hint: 'Delay before AI calls a new lead (min 60)', type: 'number' },
  { key: 'average_deal_value', label: 'Average deal value (₹)', placeholder: 'Optional',                     hint: 'Used only for Estimated pipeline. Never shown as revenue.', type: 'number' },
];

export default function TenantPage() {
  const { tenantId } = useTenantId();
  const [form, setForm] = useState<TenantProfile>({
    name: '', owner_name: '', contact_email: '', whatsapp_number: '',
    phone_number: '', business_type: '', website: '', timezone: 'Asia/Kolkata',
    call_delay_seconds: '60',
    average_deal_value: '',
    default_project_id: '',
  });
  const [projects, setProjects] = useState<{ id: string; name: string; status?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tenantId) void fetchTenant();
  }, [tenantId]);

  const fetchTenant = async () => {
    if (!tenantId || !API_URL) return;
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/v1/tenant/${tenantId}`, {
        headers: await getBackendAuthHeaders(),
      });
      if (!res.ok) throw new Error('Failed to fetch tenant');
      const data = await res.json();
      const t = data.tenant;
      const s = t.settings || {};
      setForm({
        name:                t.name || '',
        owner_name:          s.owner_name || '',
        contact_email:       s.contact_email || '',
        whatsapp_number:     s.whatsapp_number || '',
        phone_number:        s.phone_number || '',
        business_type:       s.business_type || '',
        website:             s.website || '',
        timezone:            s.timezone || 'Asia/Kolkata',
        call_delay_seconds:  String(s.call_delay_seconds ?? 60),
        average_deal_value: s.average_deal_value != null ? String(s.average_deal_value) : '',
        default_project_id: s.default_project_id || '',
      });
      try {
        const pRes = await fetch(`${API_URL}/v1/projects?tenantId=${encodeURIComponent(tenantId)}`, {
          headers: await getBackendAuthHeaders(),
        });
        if (pRes.ok) {
          const pData = await pRes.json();
          setProjects(pData.projects || []);
        }
      } catch {
        setProjects([]);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!tenantId || !API_URL) return;
    setSaving(true);
    setError(null);
    try {
      const { name, ...rest } = form;
      const res = await fetch(`${API_URL}/v1/tenant/${tenantId}`, {
        method: 'PATCH',
        headers: await getBackendAuthHeaders(),
        body: JSON.stringify({
          name,
          settings: {
            ...rest,
            call_delay_seconds: parseInt(rest.call_delay_seconds) || 60,
            average_deal_value: rest.average_deal_value ? Number(rest.average_deal_value) : null,
            default_project_id: rest.default_project_id || null,
          },
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Save failed');
      }
      setSaved(true);
      setEditing(false);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const initials = form.name
    ? form.name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)
    : 'T';

  const inputCls = (disabled: boolean) =>
    `w-full px-4 py-2.5 border rounded-xl text-sm transition-all outline-none ${
      disabled
        ? 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-muted)] cursor-default'
        : 'cf-input !py-2.5'
    }`;

  const actions = (
    <div className="flex items-center gap-2">
      {saved && (
        <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--accent)]">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
          Saved
        </span>
      )}
      {editing ? (
        <>
          <button
            onClick={() => { setEditing(false); fetchTenant(); }}
            className="px-3 py-1.5 bg-[var(--bg-warm)] hover:bg-[var(--bg-warm)] text-[var(--fg-muted)] rounded-lg text-xs font-medium transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-lg text-xs font-semibold transition-colors shadow-sm disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </>
      ) : (
        <button
          onClick={() => setEditing(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg-warm)] hover:bg-[var(--bg-warm)] text-[var(--fg-muted)] rounded-lg text-xs font-medium transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          Edit
        </button>
      )}
    </div>
  );

  if (loading) {
    return (
      <AppShell title="Tenant Settings" actions={actions}>
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-2 border-[var(--accent)]/40 border-t-transparent rounded-full animate-spin" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Tenant Settings" actions={actions}>
      <div className="p-4 sm:p-6 lg:p-8">

        {/* Profile header card */}
        <div className="relative mb-6 overflow-hidden rounded-[1.5rem] bg-[var(--accent)] p-6 text-white shadow-[var(--shadow-md)] sm:p-8">
          <div className="pointer-events-none absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(circle at 80% 20%, white 0%, transparent 60%)' }} />
          <div className="relative flex flex-col items-start gap-5 sm:flex-row sm:items-center">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-white/30 bg-white/15 font-serif text-3xl shadow-xl backdrop-blur-sm">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-serif text-2xl sm:text-3xl">{form.name || 'My Business'}</h2>
              <p className="mt-1 text-sm text-white/85">{form.business_type || 'Business'} · {form.timezone}</p>
              <p className="mt-1 break-all font-mono text-xs text-white/60">{tenantId || '—'}</p>
            </div>
            {!editing && (
              <button
                onClick={() => setEditing(true)}
                className="shrink-0 rounded-full border border-white/30 bg-white/15 px-5 py-2 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/25"
              >
                Edit profile
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Form sections */}
        <div className="cf-card overflow-hidden">
          <div className="border-b border-[var(--border)] px-5 py-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--fg)]">
              <span className="h-4 w-1 rounded-full bg-[var(--accent)]" />
              Business Profile
            </h3>
            {!editing && (
              <p className="mt-0.5 text-xs text-[var(--fg-muted)]">Click Edit to modify your tenant settings</p>
            )}
          </div>

          <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FIELDS.map(f => (
              <div key={f.key} className={f.key === 'name' || f.key === 'website' ? 'sm:col-span-2 lg:col-span-3' : ''}>
                <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1.5">
                  {f.label}
                </label>
                {f.options ? (
                  <select
                    value={form[f.key]}
                    onChange={e => setForm({ ...form, [f.key]: e.target.value })}
                    disabled={!editing}
                    className={inputCls(!editing)}
                  >
                    <option value="">{f.placeholder}</option>
                    {f.options.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input
                    type={f.type || 'text'}
                    value={form[f.key]}
                    onChange={e => setForm({ ...form, [f.key]: e.target.value })}
                    disabled={!editing}
                    placeholder={f.placeholder}
                    className={inputCls(!editing)}
                    min={f.type === 'number' ? 60 : undefined}
                  />
                )}
                {f.hint && (
                  <p className="text-[10px] text-[var(--fg-muted)] mt-1 leading-snug">{f.hint}</p>
                )}
              </div>
            ))}
            <div>
              <label className="block text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wider mb-1.5">
                Default project
              </label>
              <select
                value={form.default_project_id}
                onChange={(e) => setForm({ ...form, default_project_id: e.target.value })}
                disabled={!editing}
                className={inputCls(!editing)}
              >
                <option value="">None — assign only if one project exists</option>
                {projects.filter((p) => p.status !== 'archived').map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <p className="text-[10px] text-[var(--fg-muted)] mt-1 leading-snug">
                Used when a lead arrives without a project and more than one project exists.
              </p>
            </div>
          </div>

          {editing && (
            <div className="px-5 sm:px-6 pb-5 sm:pb-6 flex gap-3">
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-6 py-2.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
              <button
                onClick={() => { setEditing(false); fetchTenant(); }}
                className="px-6 py-2.5 bg-[var(--bg-warm)] hover:bg-[var(--bg-warm)] text-[var(--fg-muted)] rounded-xl text-sm font-medium transition-colors"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {/* Info cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 mt-4">
          {[
            { icon: '👤', label: 'Owner', value: form.owner_name || 'Not set', color: 'bg-[var(--gold-soft)] border-[var(--border)]' },
            { icon: '📧', label: 'Lead Emails To', value: form.contact_email || 'Not set', color: 'bg-[var(--teal-soft)] border-[var(--border)]' },
            { icon: '💬', label: 'WhatsApp Alerts', value: form.whatsapp_number || 'Not set', color: 'bg-[var(--accent-soft)] border-[var(--border)]' },
            { icon: '⏱️', label: 'Call Delay', value: `${form.call_delay_seconds}s after lead entry`, color: 'bg-[var(--bg-elevated)] border-[var(--border)]' },
          ].map(item => (
            <div key={item.label} className={`rounded-xl border p-4 ${item.color}`}>
              <p className="text-lg mb-1">{item.icon}</p>
              <p className="text-[10px] font-semibold text-[var(--fg-muted)] uppercase tracking-wide">{item.label}</p>
              <p className="text-xs font-semibold text-[var(--fg)] mt-1 break-all">{item.value}</p>
            </div>
          ))}
        </div>

      </div>
    </AppShell>
  );
}
