import { proxyToBackend } from '@/lib/backendProxy.server';

export const dynamic = 'force-dynamic';

/** Session + workspace summary for the CRM shell, resolved by the API (same rules as every API call). */
export async function GET() {
  return proxyToBackend('/v1/workspace/me');
}
