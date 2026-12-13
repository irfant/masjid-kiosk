import type { NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Not the device API (hubs carry no cookies), the cron endpoint (secret header, no session),
  // Next's assets or files with an extension.
  matcher: ['/((?!api/device|api/cron|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico|woff2)$).*)'],
};
