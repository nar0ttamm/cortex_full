'use client';

import { useEffect, useState } from 'react';
import { getBackendAuthHeaders } from '@/lib/backendAuth';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

export function AnnouncementBanner() {
  const [banner, setBanner] = useState<{ title: string; body: string; severity: string } | null>(null);

  useEffect(() => {
    if (!API) return;
    void (async () => {
      const headers = await getBackendAuthHeaders().catch(() => null);
      if (!headers) return;
      const res = await fetch(`${API}/v1/workspace/announcement`, { headers, cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      setBanner(body.announcement || null);
    })();
  }, []);

  if (!banner?.title) return null;
  const warn = banner.severity === 'warning';
  return (
    <div className={`border-b px-4 py-2 text-sm ${warn ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-[var(--border)] bg-[var(--accent-soft)] text-[var(--fg)]'}`}>
      <p className="font-semibold">{banner.title}</p>
      {banner.body && <p className="text-xs opacity-80">{banner.body}</p>}
    </div>
  );
}
