'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

type Item = { label: string; href: string; hint: string; roles?: string[] };

const ITEMS: Item[] = [
  { label: 'Home', href: '/', hint: 'dashboard' },
  { label: 'Leads', href: '/leads', hint: 'pipeline' },
  { label: 'Add leads', href: '/data', hint: 'import csv', roles: ['admin', 'manager'] },
  { label: 'Campaigns', href: '/campaigns', hint: 'new enquiries', roles: ['admin', 'manager'] },
  { label: 'Calls', href: '/calls', hint: 'ai calls' },
  { label: 'Site visits', href: '/appointments', hint: 'appointments calendar' },
  { label: 'Projects', href: '/projects', hint: 'brochure inventory', roles: ['admin', 'manager'] },
  { label: 'AI agent', href: '/agent', hint: 'persona voice', roles: ['admin', 'manager'] },
  { label: 'Knowledge', href: '/knowledge', hint: 'documents', roles: ['admin', 'manager'] },
  { label: 'Settings', href: '/settings', hint: 'preferences visit hours', roles: ['admin', 'manager'] },
  { label: 'Workspace profile', href: '/tenant', hint: 'business name industry timezone', roles: ['admin', 'manager'] },
  { label: 'User management', href: '/team', hint: 'people teams roles invite', roles: ['admin', 'manager'] },
  { label: 'Connections', href: '/integrations', hint: 'whatsapp gmail calendar zapier meta google ads', roles: ['admin', 'manager'] },
  { label: 'Usage and plan', href: '/usage', hint: 'minutes limits', roles: ['admin', 'manager'] },
  { label: 'Billing', href: '/billing', hint: 'payment subscription trial', roles: ['admin'] },
  { label: 'Leaderboard', href: '/leaderboard', hint: 'ranking' },
  { label: 'Messages', href: '/communications', hint: 'whatsapp', roles: ['admin', 'manager'] },
  { label: 'Report a problem', href: '/report', hint: 'support help' },
];

export function CommandPalette({ role }: { role: string | null | undefined }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      } else if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ITEMS.filter((item) => !item.roles || !role || item.roles.includes(role))
      .filter((item) => !q || `${item.label} ${item.hint}`.toLowerCase().includes(q));
  }, [query, role]);

  const go = (href: string) => {
    setOpen(false);
    setQuery('');
    router.push(href);
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="hidden rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--fg-muted)] sm:inline" aria-label="Open command palette">
        Search
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-24 backdrop-blur-sm" onClick={() => setOpen(false)}>
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 shadow-xl" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Search the workspace">
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (results.length === 1 || (results.length > 0 && !query.trim())) go(results[0].href);
            else if (query.trim()) go(results[0]?.label.toLowerCase() === query.trim().toLowerCase() ? results[0].href : `/leads?q=${encodeURIComponent(query.trim())}`);
          }}
          aria-label="Search the workspace" placeholder="Search pages, or type a lead name" className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)] outline-none" />
        <ul className="mt-2 max-h-80 overflow-y-auto">
          {query.trim() && (
            <li>
              <button type="button" className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-[var(--bg-warm)]" onClick={() => go(`/leads?q=${encodeURIComponent(query.trim())}`)}>
                Finding a lead? Search leads for “{query.trim()}”
              </button>
            </li>
          )}
          {results.map((item) => (
            <li key={item.href}>
              <button type="button" className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-[var(--bg-warm)]" onClick={() => go(item.href)}>
                <span className="font-medium text-[var(--fg)]">{item.label}</span>
                <span className="ml-2 text-[var(--fg-muted)]">{item.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
