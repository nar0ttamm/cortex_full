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

type NavItem = { href: string; label: string; icon: ReactNode; badge?: boolean; match?: string[]; external?: boolean };
type NavGroup = { label: string; items: NavItem[] };

const home: NavItem = { href: '/', label: 'Home', icon: <Icon><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></Icon> };
const leads: NavItem = { href: '/leads', label: 'Leads', badge: true, icon: <Icon><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Icon> };
const addLeads: NavItem = { href: '/data', label: 'Add leads', icon: <Icon><path d="M12 5v14M5 12h14" /></Icon> };
const projects: NavItem = { href: '/projects', label: 'Projects', icon: <Icon><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" /></Icon> };
const campaigns: NavItem = { href: '/campaigns', label: 'Campaigns', icon: <Icon><path d="M4 6h16M4 12h10M4 18h7" /></Icon> };
const calls: NavItem = { href: '/calls', label: 'Calls', icon: <Icon><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></Icon> };
const messages: NavItem = { href: '/communications', label: 'Messages', icon: <Icon><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></Icon> };
const platformAdmin: NavItem = { href: 'https://cortexflow.in/admin', label: 'Platform admin', external: true, icon: <Icon><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" /></Icon> };
const agent: NavItem = { href: '/agent', label: 'AI agent', match: ['/agent', '/knowledge', '/try-agent'], icon: <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></Icon> };
const visits: NavItem = { href: '/appointments', label: 'Site visits', icon: <Icon><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></Icon> };
const settings: NavItem = { href: '/settings', label: 'Settings', match: ['/settings', '/integrations', '/team', '/usage', '/billing'], icon: <Icon><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></Icon> };

export function navForRole(role: string | null | undefined, isPlatformAdmin = false): NavGroup[] {
  const groups: NavGroup[] = role === 'executive'
    ? [{ label: 'My day', items: [home, leads, visits, calls] }]
    : [
      { label: 'Overview', items: [home] },
      { label: 'Sales', items: [leads, addLeads, campaigns, projects] },
      { label: 'Engagement', items: [calls, visits, messages, agent] },
      { label: 'Workspace', items: [settings] },
    ];
  if (isPlatformAdmin) groups.push({ label: 'CortexFlow team', items: [platformAdmin] });
  return groups;
}

export const NAV_GROUPS: NavGroup[] = navForRole('admin');

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

export function AvailabilitySwitch({ collapsed, compact = false }: { collapsed: boolean; compact?: boolean }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!API) return;
    let cancelled = false;
    void getBackendAuthHeaders()
      .then((headers) => fetch(`${API}/v1/presence`, { headers, cache: 'no-store' }))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { me?: string | null; people?: { id: string; marked_available?: boolean }[] } | null) => {
        if (cancelled || !data?.me) return;
        setOn(Boolean(data.people?.find((p) => p.id === data.me)?.marked_available));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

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
    <button type="button" onClick={() => void toggle()} disabled={busy} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs ${compact ? '' : 'w-full'} ${on ? 'bg-[var(--teal-soft)] text-[var(--teal)]' : 'text-[var(--fg-muted)] hover:bg-[var(--bg-warm)]'}`} aria-pressed={on} aria-label={on ? 'Available for live transfers' : 'Off for live transfers'}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${on ? 'bg-[var(--teal)]' : 'bg-[var(--fg-muted)]'}`} />
      {!collapsed && <span className="font-medium">{on ? (compact ? 'Available for live transfers' : 'Available for transfers') : (compact ? 'Off for transfers' : 'Off for transfers')}</span>}
    </button>
  );
}

export function titleForPath(pathname: string): string | null {
  if (pathname.startsWith('/settings')) return 'Settings';
  if (pathname.startsWith('/leaderboard')) return 'Leaderboard';
  if (pathname.startsWith('/admin') || pathname.startsWith('/platform')) return 'Platform admin';
  if (pathname.startsWith('/tenant')) return 'Settings / Workspace';
  if (pathname.startsWith('/team')) return 'Settings / User management';
  if (pathname.startsWith('/integrations')) return 'Settings / Connections';
  if (pathname.startsWith('/usage')) return 'Settings / Usage and plan';
  if (pathname.startsWith('/billing')) return 'Settings / Billing';
  if (pathname.startsWith('/knowledge')) return 'AI agent / Knowledge';
  if (pathname.startsWith('/communications')) return 'Messages';
  if (pathname.startsWith('/try-agent')) return 'AI agent / Try the agent';
  if (pathname.startsWith('/data')) return 'Leads / Add leads';
  if (/^\/leads\/[^/]+/.test(pathname)) return 'Leads / Lead';
  if (/^\/campaigns\/[^/]+/.test(pathname)) return 'Campaigns / Campaign';
  if (pathname.startsWith('/report')) return 'Report a problem';
  for (const group of navForRole('admin')) {
    for (const item of group.items) {
      const matches = item.match || [item.href];
      if (matches.some((href) => (href === '/' ? pathname === '/' : pathname.startsWith(href)))) return item.label;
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
  const groups = navForRole(workspace?.role, workspace?.isPlatformAdmin);
  const isExecutive = workspace?.role === 'executive';
  const profileHref = isExecutive ? '/leaderboard' : '/tenant';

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
    const matches = item.match || (item.external ? [] : [item.href]);
    const isActive = matches.some((href) => (href === '/' ? pathname === '/' : pathname.startsWith(href)));
    const showBadge = item.badge && badge > 0;
    const className = `relative flex items-center gap-3 rounded-xl transition-colors duration-150 ${
      collapsed ? 'justify-center px-0 py-2.5' : 'px-3 py-2'
    } ${
      isActive
        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
        : 'text-[var(--fg-muted)] hover:bg-[var(--bg-warm)] hover:text-[var(--fg)]'
    }`;
    return (
      <li key={item.href} className="group/item relative">
        {item.external ? (
          <a href={item.href} target="_blank" rel="noopener noreferrer" onClick={onClose} className={className}>
            <span className="relative">{item.icon}</span>
            {!collapsed && <span className="flex-1 text-sm font-medium leading-none">{item.label}</span>}
          </a>
        ) : (
        <Link
          href={item.href}
          onClick={onClose}
          aria-current={isActive ? 'page' : undefined}
          className={className}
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
        )}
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
        {groups.map((group) => (
          <div key={group.label}>
            <p className={`overflow-hidden whitespace-nowrap px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--fg-muted)]/80 transition-all duration-300 ${collapsed ? 'h-0 pb-0 opacity-0' : 'h-5 pb-1.5 opacity-100'}`}>{group.label}</p>
            <ul className="space-y-0.5">{group.items.map(renderItem)}</ul>
          </div>
        ))}
      </nav>

      <div className={`shrink-0 space-y-1 border-t border-[var(--border)] ${collapsed ? 'p-2' : 'p-3'}`}>
        <div className="group/item relative">
          <Link
            href={profileHref}
            onClick={onClose}
            aria-current={pathname.startsWith(profileHref) ? 'page' : undefined}
            className={`flex items-center gap-2.5 rounded-xl transition-colors ${collapsed ? 'justify-center py-2' : 'px-2.5 py-2'} ${
              pathname.startsWith(profileHref) ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-warm)]'
            }`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[11px] font-bold text-white">{initials}</span>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-[var(--fg)]">{tenantName || 'Your workspace'}</span>
                <span className="block truncate text-[10px] text-[var(--fg-muted)]">
                  <span className="capitalize">{workspace?.role || 'member'}</span> · {isExecutive ? 'Team ranking' : 'Business profile'}
                </span>
              </span>
            )}
          </Link>
          {collapsed && (
            <div className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 opacity-0 transition-opacity duration-150 group-hover/item:opacity-100">
              <div className="whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--bg-ink)] px-2.5 py-1.5 text-xs font-medium text-[var(--bg)] shadow-lg">
                {tenantName || 'Workspace'} · {isExecutive ? 'Team ranking' : 'Business profile'}
              </div>
            </div>
          )}
        </div>
        {!collapsed && workspace?.email && (
          <p className="truncate px-3 text-[11px] text-[var(--fg-muted)]" title={workspace.email}>{workspace.email}</p>
        )}
        <Link href="/report" onClick={onClose} className={`flex items-center gap-2 rounded-xl text-xs font-medium text-[var(--fg-muted)] hover:bg-[var(--bg-warm)] hover:text-[var(--fg)] ${collapsed ? 'justify-center p-2' : 'px-3 py-2'}`}>
          {!collapsed && <span>Report a problem</span>}
          {collapsed && <span aria-label="Report a problem">?</span>}
        </Link>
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