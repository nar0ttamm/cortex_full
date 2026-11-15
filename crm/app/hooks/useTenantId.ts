'use client';

import { useWorkspace } from '@/app/contexts/WorkspaceContext';

/**
 * Resolved tenant id from the authenticated session (same as server requireAuth).
 */
export function useTenantId(): {
  tenantId: string | null;
  ready: boolean;
  authError: boolean;
} {
  const { workspace, ready, authError } = useWorkspace();
  return { tenantId: workspace?.tenantId ?? null, ready, authError };
}
