'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { BrandMark } from '../../components/BrandMark';

export default function UpdatePasswordPage() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState(false);

  useEffect(() => {
    setInvite(new URLSearchParams(window.location.search).get('invite') === '1');
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      setLoading(false);
      setError(/session/i.test(err.message)
        ? (invite ? 'This invite link has expired. Ask your admin to send a new one.' : 'This reset link has expired. Request a new one.')
        : err.message);
      return;
    }
    window.location.assign('/');
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex justify-center"><BrandMark href="/login" /></div>
        <form onSubmit={submit} className="cf-card space-y-4 p-8">
          <h1 className="font-serif text-3xl text-[var(--fg)]">{invite ? 'Set your password' : 'Choose a new password'}</h1>
          {invite && <p className="text-sm text-[var(--fg-muted)]">Welcome to CortexFlow. Pick a password to finish joining your team.</p>}
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error} {error.includes('reset link has expired') && <Link href="/reset-password" className="font-semibold underline">Request a new link</Link>}
            </p>
          )}
          <div>
            <label htmlFor="new-password" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">New password</label>
            <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="cf-input" required />
          </div>
          <div>
            <label htmlFor="confirm-password" className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--fg-muted)]">Confirm password</label>
            <input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="cf-input" required />
          </div>
          <button type="submit" disabled={loading} className="cf-btn-primary w-full">{loading ? 'Saving…' : invite ? 'Set password and continue' : 'Save password'}</button>
        </form>
      </div>
    </div>
  );
}
