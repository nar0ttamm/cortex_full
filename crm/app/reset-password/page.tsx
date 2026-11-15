'use client';

import { useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { BrandMark } from '../components/BrandMark';

export default function ResetPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password/update`,
    });
    setLoading(false);
    // Same message whether or not the address has an account.
    if (err && !/rate|too many/i.test(err.message)) setSent(true);
    else if (err) setError('Too many requests. Wait a minute and try again.');
    else setSent(true);
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex justify-center"><BrandMark href="/login" /></div>
        <div className="cf-card p-8">
          <h1 className="font-serif text-3xl text-[var(--fg)]">Reset your password</h1>
          {sent ? (
            <>
              <p className="mt-2 text-sm text-[var(--fg-muted)]">
                If an account exists for <span className="font-semibold text-[var(--fg)]">{email}</span>, a reset link is on its way. The link opens a page where you choose a new password.
              </p>
              <Link href="/login" className="cf-btn-secondary mt-6 inline-flex">Back to sign in</Link>
            </>
          ) : (
            <form onSubmit={submit} className="mt-4 space-y-4">
              <p className="text-sm text-[var(--fg-muted)]">Enter the email you sign in with. We will send you a link to choose a new password.</p>
              {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
              <label htmlFor="reset-email" className="sr-only">Email</label>
              <input id="reset-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="cf-input" placeholder="you@company.com" required />
              <button type="submit" disabled={loading} className="cf-btn-primary w-full">{loading ? 'Sending…' : 'Send reset link'}</button>
              <p className="text-center text-sm"><Link href="/login" className="text-[var(--fg-muted)] hover:text-[var(--fg)]">Back to sign in</Link></p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
