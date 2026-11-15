import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/backendProxy.server';

/**
 * POST /api/onboarding/complete — creates the signed-in owner's workspace.
 * The API validates the details (or falls back to those saved at signup) and is idempotent.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  return proxyToBackend('/v1/workspace/onboard', { method: 'POST', body });
}
