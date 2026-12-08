'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';

export type Workspace = {
  userId: string | null;
  email: string | null;
  tenantId: string | null;
  profileId: string | null;
  role: string | null;
  fullName: string | null;
  tenantName: string | null;
  plan: string | null;
  trialEndsAt: string | null;
  needsOnboarding: boolean;
  mustChangePassword: boolean;
  isPlatformAdmin: boolean;
};

type WorkspaceState = {
  workspace: Workspace | null;
  ready: boolean;
  authError: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  canManage: boolean;
};

const WorkspaceContext = createContext<WorkspaceState | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [ready, setReady] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/me', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthError(true);
        setWorkspace(null);
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || 'Could not load your workspace.');
        return;
      }
      const d = await res.json();
      setAuthError(false);
      setError(null);
      setWorkspace({
        userId: d.user?.id ?? null,
        email: d.user?.email ?? null,
        tenantId: d.tenantId ?? null,
        profileId: d.profileId ?? null,
        role: d.role ?? null,
        fullName: d.fullName ?? null,
        tenantName: d.tenantName ?? null,
        plan: d.plan ?? null,
        trialEndsAt: d.trialEndsAt ?? null,
        needsOnboarding: Boolean(d.needsOnboarding),
        mustChangePassword: Boolean(d.mustChangePassword),
        isPlatformAdmin: Boolean(d.isPlatformAdmin),
      });
    } catch {
      setError('Could not reach the CRM server. Check your connection and retry.');
    } finally {
      setReady(true);
    }
  }, []);

  const pathname = usePathname();
  const onAuthPage = /^\/(login|signup|reset-password|auth)(\/|$)/.test(pathname || '');
  const loaded = Boolean(workspace);
  useEffect(() => {
    if (onAuthPage) {
      setReady(true);
      return;
    }
    if (!loaded) void refresh();
  }, [onAuthPage, loaded, refresh]);

  const value = useMemo<WorkspaceState>(() => ({
    workspace,
    ready,
    authError,
    error,
    refresh,
    canManage: workspace?.role === 'admin' || workspace?.role === 'manager',
  }), [workspace, ready, authError, error, refresh]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceState {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
