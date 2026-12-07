import { getBackendAuthHeaders } from './backendAuth';
import type { CallMetrics } from '@/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || '';

export type CallRow = {
  id: string;
  tenant_id: string;
  lead_id: string;
  phone: string;
  status: string;
  error_message?: string | null;
  outcome?: string | null;
  duration_seconds?: number | null;
  created_at: string;
  updated_at?: string;
  lead_name?: string | null;
  lead_phone?: string | null;
  summary?: string | null;
  full_transcript?: string | null;
};

export type CallsView = 'all' | 'calls' | 'live' | 'failed';

export async function fetchCallsForTenant(
  tenantId: string,
  opts?: { limit?: number; offset?: number; status?: string; leadId?: string; view?: CallsView; q?: string }
): Promise<{ calls: CallRow[]; count: number; has_more?: boolean; totals?: CallMetrics }> {
  if (!API_URL) throw new Error('NEXT_PUBLIC_API_URL is not set');

  const q = new URLSearchParams();
  if (opts?.limit) q.set('limit', String(opts.limit));
  if (opts?.offset) q.set('offset', String(opts.offset));
  if (opts?.status) q.set('status', opts.status);
  if (opts?.leadId) q.set('lead_id', opts.leadId);
  if (opts?.view) q.set('view', opts.view);
  if (opts?.q) q.set('q', opts.q);

  const url = `${API_URL}/v1/calls/${encodeURIComponent(tenantId.trim())}${q.toString() ? `?${q}` : ''}`;
  const res = await fetch(url, { cache: 'no-store', headers: await getBackendAuthHeaders() });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export async function startAiCall(tenantId: string, leadId: string, confirmOutsideWindow = false): Promise<{ call_id: string }> {
  if (!API_URL) throw new Error('NEXT_PUBLIC_API_URL is not set');

  const tid = tenantId.trim();
  const lid = leadId.trim();

  const res = await fetch(`${API_URL}/v1/calls/start`, {
    method: 'POST',
    headers: await getBackendAuthHeaders(),
    body: JSON.stringify({ tenant_id: tid, lead_id: lid, confirm_outside_window: confirmOutsideWindow }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = data.details as { error?: string } | string | undefined;
    const detailMsg =
      typeof details === 'string'
        ? details
        : details && typeof details.error === 'string'
          ? details.error
          : null;
    // Prefer voice VM / upstream detail (e.g. Unauthorized) over generic backend wrapper text.
    const msg = detailMsg || data.error || `HTTP ${res.status}`;
    const error = new Error(msg) as Error & { code?: string };
    error.code = typeof data.code === 'string' ? data.code : undefined;
    throw error;
  }
  return data;
}
