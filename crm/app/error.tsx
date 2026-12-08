'use client';

import Link from 'next/link';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 text-[var(--fg)]">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold uppercase tracking-wider text-[var(--accent)]">Something went wrong</p>
        <h1 className="mt-2 font-serif text-4xl">This screen did not load</h1>
        <p className="mt-3 text-sm text-[var(--fg-muted)]">Try again. If it keeps happening, tell us from Report a problem and we will fix it.</p>
        <div className="mt-6 flex justify-center gap-3">
          <button type="button" onClick={reset} className="cf-btn-primary">Try again</button>
          <Link href="/report" className="cf-btn-secondary">Report a problem</Link>
        </div>
      </div>
    </main>
  );
}
