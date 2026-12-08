'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { BrandMark } from '../components/BrandMark';
import { INDUSTRIES } from '@/lib/onboarding';

/**
 * Finishes workspace creation for a signed-in account that has no workspace yet
 * (email confirmation, an interrupted signup, or a retry after an error).
 */
export default function WelcomePage() {
  const [state, setState] = useState<'working' | 'form' | 'error'>('working');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ fullName: '', companyName: '', industry: '', phone: '', position: '', address: '', gstin: '' });
  const started = useRef(false);

  const finish = async (body: Record<string, string>) => {
    const res = await fetch('/api/onboarding/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { window.location.assign('/login?next=/welcome'); return 'redirect'; }
    if (res.ok) {
      const plan = new URLSearchParams(window.location.search).get('plan');
      window.location.assign(plan && ['starter', 'growth', 'enterprise'].includes(plan) ? `/billing?plan=${plan}&from=signup` : '/?welcome=1');
      return 'done';
    }
    return { status: res.status, error: data.error as string | undefined };
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const result = await finish({});
      if (typeof result === 'object') {
        const supabase = createClient();
        const { data } = await supabase.auth.getUser();
        setForm((f) => ({ ...f, fullName: (data.user?.user_metadata?.full_name as string) || '' }));
        if (result.status === 400) setState('form');
        else { setError(result.error || 'We could not finish setting up your workspace.'); setState('error'); }
      }
    })();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const result = await finish(form);
    if (typeof result === 'object') {
      setError(result.error || 'We could not create your workspace.');
      setSaving(false);
    }
  };

  const field = (key: keyof typeof form, label: string, required = false, placeholder = '') => (
    <div>
      <label htmlFor={`w-${key}`} className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
        {label} {required && <span className="text-[var(--accent)]">*</span>}
      </label>
      <input id={`w-${key}`} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} placeholder={placeholder} required={required} className="cf-input" />
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] px-4 py-12">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-8 flex justify-center"><BrandMark href="/" /></div>
        <div className="cf-card p-8">
          {state === 'working' && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
              <p className="text-sm text-[var(--fg-muted)]">Setting up your workspace…</p>
            </div>
          )}
          {state === 'error' && (
            <div className="text-center">
              <h1 className="font-serif text-2xl text-[var(--fg)]">Setup did not finish</h1>
              <p className="mt-2 text-sm text-[var(--fg-muted)]">{error}</p>
              <button type="button" onClick={() => window.location.reload()} className="cf-btn-primary mt-6">Try again</button>
            </div>
          )}
          {state === 'form' && (
            <form onSubmit={submit} className="space-y-4">
              <h1 className="font-serif text-3xl text-[var(--fg)]">Create your workspace</h1>
              <p className="text-sm text-[var(--fg-muted)]">Tell us about your business. You can change these later in Settings, then Workspace.</p>
              {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
              {field('fullName', 'Your name', true)}
              {field('companyName', 'Company name', true, 'Acme Real Estate')}
              <div>
                <label htmlFor="w-industry" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
                  Industry <span className="text-[var(--accent)]">*</span>
                </label>
                <select id="w-industry" value={form.industry} onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))} required className="cf-input">
                  <option value="">Select industry…</option>
                  {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
                </select>
              </div>
              {field('phone', 'Phone', false, '+91 98765 43210')}
              <button type="submit" disabled={saving} className="cf-btn-primary w-full">{saving ? 'Creating…' : 'Create workspace'}</button>
            </form>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-[var(--fg-muted)]">
          Wrong account?{' '}
          <button
            type="button"
            className="font-semibold text-[var(--accent)]"
            onClick={async () => {
              await createClient().auth.signOut();
              await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
              window.location.assign('/login');
            }}
          >
            Sign out
          </button>
        </p>
      </div>
    </div>
  );
}
