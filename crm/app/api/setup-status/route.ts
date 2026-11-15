import { proxyToBackend } from '@/lib/backendProxy.server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return proxyToBackend('/v1/workspace/setup');
}
