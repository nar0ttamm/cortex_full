import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 text-[var(--fg)]">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold uppercase tracking-wider text-[var(--accent)]">Page not found</p>
        <h1 className="mt-2 font-serif text-4xl">This page does not exist</h1>
        <p className="mt-3 text-sm text-[var(--fg-muted)]">The link may be old or mistyped. Go back to your home screen to carry on.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/" className="cf-btn-primary">Go to Home</Link>
          <Link href="/leads" className="cf-btn-secondary">Open Leads</Link>
        </div>
      </div>
    </main>
  );
}
