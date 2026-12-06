'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { getBackendAuthHeaders } from '@/lib/backendAuth';
import { useNotifications } from '../contexts/NotificationContext';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { createClient } from '@/lib/supabase/client';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0" aria-hidden>
      {children}
    </svg>
  );
}

type NavItem = { href: string; label: string; icon: ReactNode; badge?: boolean; match?: string[] };
type NavGroup = { label: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { href: '/', label: 'Dashboard', icon: <Icon><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></Icon> },
    ],
  },
  {
    label: 'Sales',
    items: [
      { href: '/leads', label: 'Leads', badge: true, icon: <Icon><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Icon> },
      { href: '/data', label: 'Add & import', icon: <Icon><path d="M12 5v14M5 12h14" /></Icon> },
      { href: '/projects', label: 'Projects', icon: <Icon><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" /></Icon> },
      { href: '/campaigns', label: 'Campaigns', icon: <Icon><path d="M4 6h16M4 12h10M4 18h7" /></Icon> },
    ],
  },
  {
    label: 'Engagement',
    items: [
      { href: '/calls', label: 'AI calls', icon: <Icon><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></Icon> },
      { href: '/agent', label: 'AI agent', icon: <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></Icon> },
      { href: '/knowledge', label: 'Knowledge', icon: <Icon><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></Icon> },
      { href: '/communications', label: 'Messages', icon: <Icon><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></Icon> },
      { href: '/appointments', label: 'Appointments', icon: <Icon><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></Icon> },
    ],
  },
  {
    label: 'Connections',
    items: [
      { href: '/integrations', label: 'Integrations', icon: <Icon><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></Icon> },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { href: '/team', label: 'Team', icon: <Icon><circle cx="9" cy="7" r="4" /><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 3.13a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0-3-3.85" /></Icon> },
      { href: '/usage', label: 'Usage', icon: <Icon><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></Icon> },
      { href: '/billing', label: 'Plan & billing', icon: <Icon><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></Icon> },
    ],
  },
];

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

function AvailabilitySwitch({ collapsed }: { collapsed: boolean }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!on || !API) return undefined;
    const beat = () => {
      void getBackendAuthHeaders().then((headers) => fetch(`${API}/v1/presence/heartbeat`, { method: 'POST', headers }));
    };
    const timer = setInterval(beat, 20000);
    return () => clearInterval(timer);
  }, [on]);

  const toggle = async () => {
    if (!API) return;
    setBusy(true);
    const next = !on;
    try {
      const headers = await getBackendAuthHeaders();
      const res = await fetch(`${API}/v1/presence`, { method: 'POST', headers, body: JSON.stringify({ available: next }) });
      if (res.ok) setOn(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" onClick={() => void toggle()} disabled={busy} className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs ${on ? 'bg-[var(--teal-soft)] text-[var(--teal)]' : 'text-[var(--fg-muted)] hover:bg-[var(--bg-warm)]'}`} aria-pressed={on}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${on ? 'bg-[var(--teal)]' : 'bg-[var(--fg-muted)]'}`} />
      {!collapsed && <span className="font-medium">{on ? 'Available for transfers' : 'Off for transfers'}</span>}
    </button>
  );
}

export function titleForPath(pathname: string): string | null {
  if (pathname.startsWith('/tenant')) return 'Workspace settings';
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)) return item.label;
    }
  }
  return null;
}

type Props = {
  collapsed: boolean;
  onToggle: () => void;
  onClose?: () => void;
};

export function Sidebar({ collapsed, onToggle, onClose }: Props) {
  const pathname = usePathname();
  const { workspace } = useWorkspace();
  const { badge, markSeen } = useNotifications();
  const tenantName = workspace?.tenantName || '';

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.assign('/login');
  };

  useEffect(() => {
    if (pathname.startsWith('/leads')) markSeen();
  }, [pathname, markSeen]);

  const initials = tenantName
    ? tenantName.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toUpperCase().slice(0, 2)
    : 'CF';

  const renderItem = (item: NavItem) => {
    const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
    const showBadge = item.badge && badge > 0;
    return (
      <li key={item.href} className="group/item relative">
        <Link
          href={item.href}
          onClick={onClose}
          aria-current={isActive ? 'page' : undefined}
          className={`relative flex items-center gap-3 rounded-xl transition-colors duration-150 ${
            collapsed ? 'justify-center px-0 py-2.5' : 'px-3 py-2'
          } ${
            isActive
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--fg-muted)] hover:bg-[var(--bg-warm)] hover:text-[var(--fg)]'
          }`}
        >
          <span className="relative">
            {item.icon}
            {showBadge && collapsed && (
              <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-[var(--bg-elevated)] bg-[var(--accent)]" />
            )}
          </span>
          {!collapsed && <span className="flex-1 text-sm font-medium leading-none">{item.label}</span>}
          {!collapsed && showBadge && (
            <span className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-bold text-white">
              {badge > 9 ? '9+' : badge}
            </span>
          )}
        </Link>
        {collapsed && (
          <div className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 opacity-0 transition-opacity duration-150 group-hover/item:opacity-100">
            <div className="whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--bg-ink)] px-2.5 py-1.5 text-xs font-medium text-[var(--bg)] shadow-lg">
              {item.label}
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className={`flex h-full flex-col overflow-x-hidden border-r border-[var(--border)] bg-[var(--bg-elevated)] transition-[width] duration-300 ease-out ${collapsed ? 'w-16' : 'w-[228px]'}`}>
      <div className="flex h-16 shrink-0 items-center border-b border-[var(--border)] px-4">
        <Link href="/" onClick={onClose} aria-label="CortexFlow dashboard" className="relative flex h-9 w-full items-center">
          <img
            src="/favicon.png"
            alt=""
            width={32}
            height={32}
            className={`absolute left-0 h-8 w-8 object-contain transition-all duration-300 ease-out ${collapsed ? 'scale-100 opacity-100' : 'pointer-events-none scale-75 opacity-0'}`}
          />
          <img
            src="/logo-light.png"
            alt="CortexFlow"
            width={855}
            height={187}
            className={`h-7 w-auto max-w-[170px] object-contain object-left transition-all duration-300 ease-out dark:hidden ${collapsed ? 'pointer-events-none -translate-x-2 opacity-0' : 'translate-x-0 opacity-100'}`}
          />
          <img
            src="/logo-dark.png"
            alt="CortexFlow"
            width={959}
            height={223}
            className={`hidden h-7 w-auto max-w-[170px] object-contain object-left transition-all duration-300 ease-out dark:block ${collapsed ? 'pointer-events-none -translate-x-2 opacity-0' : 'translate-x-0 opacity-100'}`}
          />
        </Link>
      </div>

      <nav aria-label="Main" className={`flex-1 space-y-4 overflow-y-auto overflow-x-hidden py-4 ${collapsed ? 'px-2' : 'px-3'}`}>
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className={`overflow-hidden whitespace-nowrap px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--fg-muted)]/80 transition-all duration-300 ${collapsed ? 'h-0 pb-0 opacity-0' : 'h-5 pb-1.5 opacity-100'}`}>{group.label}</p>
            <ul className="space-y-0.5">{group.items.map(renderItem)}</ul>
          </div>
        ))}
      </nav>

      <div className={`shrink-0 space-y-1 border-t border-[var(--border)] ${collapsed ? 'p-2' : 'p-3'}`}>
        <AvailabilitySwitch collapsed={collapsed} />
        <div className="group/item relative">
          <Link
            href="/tenant"
            onClick={onClose}
            aria-current={pathname.startsWith('/tenant') ? 'page' : undefined}
            className={`flex items-center gap-2.5 rounded-xl transition-colors ${collapsed ? 'justify-center py-2' : 'px-2.5 py-2'} ${
              pathname.startsWith('/tenant') ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-warm)]'
            }`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[11px] font-bold text-white">{initials}</span>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-[var(--fg)]">{tenantName || 'Your workspace'}</span>
                <span className="block truncate text-[10px] text-[var(--fg-muted)]">
                  <span className="capitalize">{workspace?.role || 'member'}</span> · Workspace settings
                </span>
              </span>
            )}
          </Link>
          {collapsed && (
            <div className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 opacity-0 transition-opacity duration-150 group-hover/item:opacity-100">
              <div className="whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--bg-ink)] px-2.5 py-1.5 text-xs font-medium text-[var(--bg)] shadow-lg">
                {tenantName || 'Workspace'} settings
              </div>
            </div>
          )}
        </div>
        {!collapsed && workspace?.email && (
          <p className="truncate px-3 text-[11px] text-[var(--fg-muted)]" title={workspace.email}>{workspace.email}</p>
        )}
        <div className={`flex ${collapsed ? 'flex-col items-center gap-1' : 'items-center gap-1'}`}>
          <button
            onClick={handleLogout}
            className={`flex items-center gap-3 rounded-xl text-[var(--fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500 ${collapsed ? 'justify-center p-2' : 'flex-1 px-3 py-2'}`}
            aria-label="Log out"
          >
            <Icon><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Icon>
            {!collapsed && <span className="text-sm font-medium leading-none">Log out</span>}
          </button>
          <button
            onClick={onToggle}
            className="rounded-xl p-2 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-warm)] hover:text-[var(--fg)]"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform duration-300" style={{ transform: collapsed ? 'rotate(180deg)' : 'none' }}>
              <path d="M11 19l-7-7 7-7M18 19l-7-7 7-7" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}