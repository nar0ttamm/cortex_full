import { createServerClient } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';

const PROTECTED_PREFIXES = [
  '/',
  '/leads',
  '/calls',
  '/data',
  '/communications',
  '/pipeline',
  '/analytics',
  '/appointments',
  '/tenant',
  '/integrations',
  '/team',
  '/projects',
  '/usage',
  '/billing',
  '/campaigns',
  '/agent',
  '/knowledge',
  '/platform',
  '/admin',
  '/settings',
  '/leaderboard',
  '/try-agent',
  '/report',
  '/site-visits',
  '/welcome',
  '/reset-password/update',
];
const AUTH_PAGES = ['/login', '/signup'];

function isProtected(pathname: string): boolean {
  if (pathname === '/') return true;
  return PROTECTED_PREFIXES.some((p) => p !== '/' && pathname.startsWith(p));
}

function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname === '/platform' ||
    pathname.startsWith('/platform/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  ) {
    return NextResponse.redirect('https://cortexflow.in/admin');
  }
  if (pathname === '/site-visits' || pathname.startsWith('/site-visits/')) {
    return NextResponse.redirect(new URL('/appointments', request.url));
  }
  if (pathname === '/communications' || pathname.startsWith('/communications/')) {
    const lead = request.nextUrl.searchParams.get('lead');
    return NextResponse.redirect(new URL(lead ? `/leads/${lead}?tab=conversation` : '/leads', request.url));
  }
  // /leads?add=1 is the Add leads entry; /data remains the import form for now.

  if (pathname.startsWith('/_next') || pathname.startsWith('/api') || pathname.startsWith('/auth')) {
    return NextResponse.next();
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    // Env not set: allow through so /login loads; protected routes will 401 from API
    return NextResponse.next();
  }

  const response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: Record<string, unknown> }[]) {
        // Write to BOTH request (so API routes on same cycle see fresh token)
        // and response (so browser saves the refreshed token for future requests).
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();

  if (isAuthPage(pathname)) {
    if (user) return NextResponse.redirect(new URL('/', request.url));
    return response;
  }

  if (isProtected(pathname) && !user) {
    const login = new URL(pathname.startsWith('/reset-password') ? '/reset-password' : '/login', request.url);
    if (!pathname.startsWith('/reset-password')) login.searchParams.set('next', pathname);
    return NextResponse.redirect(login);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
