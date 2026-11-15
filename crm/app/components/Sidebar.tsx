'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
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
    ],
  },
  {
    label: 'Engagement',
    items: [
      { href: '/calls', label: 'AI calls', icon: <Icon><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></Icon> },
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
      { href: '/tenant', label: 'Settings', icon: <Icon><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></Icon> },
    ],
  },
];

export function titleForPath(pathname: string): string | null {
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
    <div className={`flex h-full flex-col overflow-x-hidden border-r border-[var(--border)] bg-[var(--bg-elevated)] transition-all duration-200 ${collapsed ? 'w-16' : 'w-[228px]'}`}>
      <div className={`flex shrink-0 items-center border-b border-[var(--border)] ${collapsed ? 'justify-center py-4' : 'justify-between px-4 py-3'}`}>
        {!collapsed && (
          <Link href="/tenant" onClick={onClose} className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[11px] font-bold text-white">{initials}</span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold text-[var(--fg)]">{tenantName || 'Your workspace'}</span>
              <span className="block truncate text-[10px] capitalize text-[var(--fg-muted)]">{workspace?.role || 'member'}</span>
            </span>
          </Link>
        )}
        <button
          onClick={onToggle}
          className="rounded-lg p-1.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-warm)] hover:text-[var(--fg)]"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform duration-200" style={{ transform: collapsed ? 'rotate(180deg)' : 'none' }}>
            <path d="M11 19l-7-7 7-7M18 19l-7-7 7-7" />
          </svg>
        </button>
      </div>

      <nav aria-label="Main" className={`flex-1 space-y-4 overflow-y-auto overflow-x-hidden py-4 ${collapsed ? 'px-2' : 'px-3'}`}>
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--fg-muted)]/80">{group.label}</p>
            )}
            <ul className="space-y-0.5">{group.items.map(renderItem)}</ul>
          </div>
        ))}
      </nav>

      <div className={`shrink-0 border-t border-[var(--border)] ${collapsed ? 'p-2' : 'p-3'}`}>
        {!collapsed && workspace?.email && (
          <p className="truncate px-3 pb-2 text-[11px] text-[var(--fg-muted)]" title={workspace.email}>{workspace.email}</p>
        )}
        <button
          onClick={handleLogout}
          className={`flex w-full items-center gap-3 rounded-xl text-[var(--fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500 ${
            collapsed ? 'justify-center px-0 py-2' : 'px-3 py-2'
          }`}
          aria-label="Log out"
        >
          <Icon><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Icon>
          {!collapsed && <span className="text-sm font-medium leading-none">Log out</span>}
        </button>
      </div>
    </div>
  );
}
