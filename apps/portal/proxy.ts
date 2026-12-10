import { type NextRequest, NextResponse } from 'next/server';
import { isAccountPath } from './lib/no-store-paths';

// Content-Security-Policy with a new nonce for each request (design §16). Next.js reads the
// policy from the request header and puts the nonce on its own scripts.
function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

// The pages with the data of the candidate (R1-12) and the account pages (R1-44). No browser and
// no CDN keeps their answers (design §7: shared computers; TC-R1-12-72, TC-R1-44-77).
const NO_STORE_PATHS = new Set(['/profile', '/bn/profile']);

export function proxy(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  // The path and query of the page, for the root layout (the returnTo of the display settings).
  // `set` replaces a value that the browser sent.
  requestHeaders.set('x-prb-path', request.nextUrl.pathname + request.nextUrl.search);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  const { pathname } = request.nextUrl;
  if (NO_STORE_PATHS.has(pathname) || isAccountPath(pathname)) {
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
