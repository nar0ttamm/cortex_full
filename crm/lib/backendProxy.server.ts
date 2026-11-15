import { NextResponse } from 'next/server';
import { getBackendAuthHeaders } from './backendAuth.server';

const API = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

/** Forward a request to the API with the caller's session token and relay the response. */
export async function proxyToBackend(path: string, init?: { method?: string; body?: unknown }) {
  if (!API) return NextResponse.json({ error: 'NEXT_PUBLIC_API_URL is not set' }, { status: 503 });
  const headers = await getBackendAuthHeaders();
  if (!headers.Authorization) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const res = await fetch(`${API}${path}`, {
      method: init?.method || 'GET',
      headers,
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    const body = await res.json().catch(() => ({}));
    return NextResponse.json(body, { status: res.status, headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'The CortexFlow API did not respond. Retry in a moment.' }, { status: 502 });
  }
}
