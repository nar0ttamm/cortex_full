'use client';

import { useEffect } from 'react';

const ADMIN_URL = 'https://cortexflow.in/admin';

export default function PlatformRedirectPage() {
  useEffect(() => {
    window.location.replace(ADMIN_URL);
  }, []);

  return (
    <main className="flex min-h-[50vh] items-center justify-center p-8 text-sm text-[var(--muted)]">
      <p>
        Platform admin moved to{' '}
        <a className="font-semibold underline" href={ADMIN_URL}>
          cortexflow.in/admin
        </a>
        …
      </p>
    </main>
  );
}
