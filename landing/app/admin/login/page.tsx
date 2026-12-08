"use client";

import Link from "next/link";
import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "../../../lib/supabase/client";
import { CRM_URL } from "../../lib/site";

function AdminLoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    params.get("error") === "config"
      ? "Admin login is not configured yet (Supabase env missing on landing)."
      : ""
  );
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError) throw authError;
      router.replace(params.get("next") || "/admin");
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-[1.6rem] border border-[var(--border)] bg-[var(--bg-elevated)] p-8 shadow-[var(--shadow-lg)]">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">CortexFlow platform</p>
      <h1 className="mt-2 font-serif text-3xl">Operator sign in</h1>
        <p className="mt-2 text-sm text-[var(--fg-muted)]">
          Same email and password as the CRM. There is no separate admin password. Only emails listed in platform admin can use the controls.
        </p>
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <label className="block text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
          Email
          <input className="input-field mt-1.5" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
        </label>
        <label className="block text-xs font-bold uppercase tracking-[0.14em] text-[var(--fg-muted)]">
          Password
          <input className="input-field mt-1.5" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </label>
        {error && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="mt-5 text-sm text-[var(--fg-muted)]">
        Forgot it?{" "}
        <a className="font-semibold text-[var(--accent)]" href={`${CRM_URL}/reset-password`}>
          Reset on the CRM
        </a>
        , then come back here.
      </p>
      <Link href="/" className="mt-3 inline-block text-sm font-semibold text-[var(--fg-muted)]">
        Back to site
      </Link>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4">
      <Suspense fallback={<p className="text-sm text-[var(--fg-muted)]">Loading…</p>}>
        <AdminLoginForm />
      </Suspense>
    </main>
  );
}
