'use client';

import { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { AvailabilitySwitch, Sidebar, titleForPath } from './Sidebar';
import { CommandPalette } from './CommandPalette';
import { NotificationToast } from './NotificationToast';
import { ProjectWizard } from './ProjectWizard';
import { BrandMark } from './BrandMark';
import { ThemeToggle } from './ThemeToggle';
import { Walkthrough } from './Walkthrough';
import { InstallPrompt } from './InstallPrompt';
import { AnnouncementBanner } from './AnnouncementBanner';
import { useWorkspace } from '../contexts/WorkspaceContext';

type Props = {
  children: React.ReactNode;
  title?: string;
  actions?: React.ReactNode;
};

export function AppShell({ children, title, actions }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [projectWizardOpen, setProjectWizardOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { workspace, ready, authError, error, refresh, canManage } = useWorkspace();
  const heading = titleForPath(pathname) || title || '';

  useEffect(() => {
    if (localStorage.getItem('sidebar-collapsed') === 'true') setCollapsed(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (authError) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (workspace?.needsOnboarding) router.replace('/welcome');
  }, [ready, authError, workspace?.needsOnboarding, pathname, router]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      localStorage.setItem('sidebar-collapsed', String(!prev));
      return !prev;
    });
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--bg)]">
      <div className={`hidden shrink-0 overflow-x-hidden transition-[width] duration-300 ease-out lg:flex lg:flex-col ${collapsed ? 'lg:w-16' : 'lg:w-[228px]'}`}>
        <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <div className="relative h-full w-[228px] shadow-[var(--shadow-lg)]">
            <Sidebar collapsed={false} onToggle={() => setMobileOpen(false)} onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden pb-14 lg:pb-0">
        <AnnouncementBanner />
        {workspace?.mustChangePassword && (
          <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
            <Link href="/reset-password" className="font-semibold underline">Change your temporary password</Link> before you keep working.
          </div>
        )}
        <header className="flex h-16 shrink-0 items-stretch border-b border-[var(--border)] bg-[var(--bg-elevated)]/90 shadow-[var(--shadow-sm)] backdrop-blur-xl">
          <div className="flex lg:hidden"><BrandMark flush /></div>
          <div className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3 lg:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <button
                onClick={() => setMobileOpen(true)}
                className="shrink-0 rounded-xl p-2 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-warm)] lg:hidden"
                aria-label="Open menu"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-5 w-5">
                  <path d="M3 6h18M3 12h18M3 18h18" />
                </svg>
              </button>
              {heading && <p className="truncate text-sm font-semibold text-[var(--fg)]">{heading}</p>}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <CommandPalette role={workspace?.role} />
              <div className="hidden sm:block"><AvailabilitySwitch collapsed={false} compact /></div>
              {canManage && pathname.startsWith('/projects') && (
                <button
                  onClick={() => setProjectWizardOpen(true)}
                  data-action="new-project"
                  className="flex items-center gap-1.5 rounded-full border border-[var(--accent)]/20 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                  </svg>
                  New project
                </button>
              )}
              <ThemeToggle />
            </div>
          </div>
        </header>
        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 lg:px-5">
            {actions}
          </div>
        )}

        <main className="relative flex-1 overflow-y-auto pb-16 lg:pb-0">
          {error && !workspace ? (
            <div className="mx-auto mt-10 max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-6 text-center">
              <p className="text-sm font-semibold text-[var(--fg)]">We could not load your workspace</p>
              <p className="mt-1 text-sm text-[var(--fg-muted)]">{error}</p>
              <div className="mt-4 flex justify-center gap-2">
                <button onClick={() => void refresh()} className="cf-btn-primary !px-4 !py-2 text-sm">Retry</button>
                <Link href="/login" className="cf-btn-secondary !px-4 !py-2 text-sm">Sign in again</Link>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-[var(--border)] bg-[var(--bg-elevated)] lg:hidden">
        {[
          { href: '/', label: 'Home' },
          { href: '/leads', label: 'Leads' },
          { href: '/appointments', label: 'Site visits' },
          { href: '/calls', label: 'Calls' },
        ].map((item) => (
          <Link key={item.href} href={item.href} className={`flex-1 py-3 text-center text-[11px] font-semibold ${pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href)) ? 'text-[var(--accent)]' : 'text-[var(--fg-muted)]'}`}>{item.label}</Link>
        ))}
        <button type="button" onClick={() => setMobileOpen(true)} className="flex-1 py-3 text-center text-[11px] font-semibold text-[var(--fg-muted)]">More</button>
      </nav>
      <NotificationToast />
      <Walkthrough />
      <InstallPrompt />
      {canManage && (
        <ProjectWizard
          open={projectWizardOpen}
          onClose={() => setProjectWizardOpen(false)}
          onCreated={() => setProjectWizardOpen(false)}
        />
      )}
    </div>
  );
}
