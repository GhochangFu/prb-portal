import { languageHref } from '@prb/ui/text';
import { type NextRequest, NextResponse } from 'next/server';

/** The origin of FILES_S3_PUBLIC_ENDPOINT when it is an http or https URL, else undefined. */
function storageOrigin(): string | undefined {
  const value = process.env.FILES_S3_PUBLIC_ENDPOINT;
  if (value === undefined || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
}

// Content-Security-Policy with a new nonce for each request (design §16). Next.js reads the
// policy from the request header and puts the nonce on its own scripts. The browser puts an
// uploaded file to the file store and shows its preview from there (R1-15): img-src and
// connect-src add only the origin of the store. The preview of a PDF (R1-153) runs pdf.js in a worker of
// our own origin: worker-src 'self'.
function buildCsp(nonce: string): string {
  const origin = storageOrigin();
  const store = origin === undefined ? '' : ` ${origin}`;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    `img-src 'self' blob: data:${store}`,
    "font-src 'self'",
    `connect-src 'self'${store}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

// The pages with the data of the candidate (R1-12), the dashboard and the Admit cards page with
// the name of the session (R1-62) and the account pages (R1-44). No browser and no CDN keeps their answers (design §7: shared computers; TC-R1-12-72, TC-R1-44-77).
// apps/ui-gallery keeps a byte copy of this file (TC-R1-38-83), so this file loads nothing from
// lib/. The test proxy-no-store.test.ts keeps the account pages equal to ACCOUNT_ROUTES.
const NO_STORE_PAGES = [
  '/profile',
  '/profile/preview',
  '/dashboard',
  '/admit-cards',
  '/sign-up',
  '/sign-up/done',
  '/log-in',
  '/log-out',
  '/reset-password',
  '/account/change-mobile',
  '/account/change-email',
  '/contact-request',
];
const NO_STORE_PATHS = new Set([
  // The home page (R1-97): its header has the name of the session.
  '/',
  '/bn',
  ...NO_STORE_PAGES.flatMap((page) => [page, `/bn${page}`]),
]);
// The application page of a drive (R1-14) shows profile values: /drives/<code>/apply.
const NO_STORE_PATTERNS = [/^(?:\/bn)?\/drives\/[^/]+\/apply$/];

/**
 * R1-151: with Bengali off (PORTAL_BENGALI is not 1; lib/portal-env.ts checks the value at the
 * start), each /bn address goes to the same English address with its query. The redirect is
 * temporary and no cache keeps it, because the setting can change. languageHref gives only a path of
 * this site, so the answer never leads to another site.
 */
function englishRedirect({ nextUrl }: NextRequest): NextResponse | undefined {
  const { pathname, search } = nextUrl;
  if (process.env.PORTAL_BENGALI === '1') return undefined;
  if (pathname !== '/bn' && !pathname.startsWith('/bn/')) return undefined;
  const response = NextResponse.redirect(
    new URL(languageHref(pathname + search, 'en'), nextUrl.origin),
    307,
  );
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export function proxy(request: NextRequest): NextResponse {
  const redirect = englishRedirect(request);
  if (redirect !== undefined) return redirect;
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
  if (NO_STORE_PATHS.has(pathname) || NO_STORE_PATTERNS.some((pattern) => pattern.test(pathname))) {
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
}

export const config = {
  // No `missing` on the prefetch headers: a client sets them as it likes, and a page that
  // skips the proxy loses the CSP and no-store (TC-R1-44-77, as R1-24 did for the console).
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico).*)' }],
};
