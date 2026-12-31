// The proxy of the console (Next.js 16.4, Node.js runtime): the security headers of each answer
// and the session check of each page request (R1-24 planner decisions D1 and D4). The console
// decides no permission alone: for each page request it asks the admin group (GET /admin/v1/me),
// and the admin group checks each call of the page again.
import { CONSOLE_FUNCTIONS } from '@prb/ui';
import { type NextRequest, NextResponse } from 'next/server';
import { getMe, type MeView } from './lib/admin-api.server';
import { BUILT_FUNCTIONS, consoleNavigation } from './lib/navigation';
import { consoleFilesOrigin, consoleTrustProxyHops } from './lib/console-env';
import {
  clientIpOf,
  PENDING_COOKIE,
  STAFF_COOKIE,
  TOKEN_PATTERN,
  type Forward,
} from './lib/request-info';
import { readReturnTo } from './lib/return-to';
import { ENDED_PATH } from './lib/session-ended';
import { encodeStaff, REQUEST_ID_HEADER, STAFF_HEADER } from './lib/staff-context';
import { unavailablePage } from './lib/status-page';

// Content-Security-Policy with a new nonce for each request (design §16). Next.js reads the
// policy from the request header and puts the nonce on its own scripts. `store`: an origin that the
// page can also send a file to.
function buildCsp(nonce: string, store: string | undefined): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${store === undefined ? '' : ` ${store}`}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

// R1-131: only the page of the official PDF sends a file from the browser to the store.
const UPLOAD_PAGE = /^\/drives\/[a-z][a-z0-9_]*\/official-pdf$/;

function uploadOrigin(pathname: string): string | undefined {
  if (!UPLOAD_PAGE.test(pathname)) return undefined;
  try {
    return consoleFilesOrigin();
  } catch {
    // A bad setting: the page opens, and an upload gives an error.
    return undefined;
  }
}

// The paths that need no session: the health route, the display settings (R1-38), the size of
// the menu (R1-161), the public files (fonts and logo, and their folders: a 404) and the internal
// paths of Next.js that the matcher does not exclude.
const OPEN_PATHS = new Set(['/api/health', '/display', '/menu-size', '/fonts', '/logo']);
const OPEN_PREFIXES = ['/fonts/', '/logo/', '/_next/', '/__nextjs'];
// The pages of the staff password reset (R1-45): open as /sign-in.
const RESET_PAGES = new Set(['/sign-in/forgot', '/sign-in/forgot/code']);
// The cleared session cookie (the attributes of R1-07).
const CLEARED_STAFF_COOKIE = `${STAFF_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
// A rewrite target with no page: the 404 page (a browser cannot open a status page).
const NO_PAGE = '/view';
// When the server listens on a loopback address (127.0.0.1 of `next dev`), Next.js 16.4 sends a
// rewrite to itself in a new HTTP request, so it runs the proxy again for the target, with the
// request headers of the rewrite. The production image listens on 0.0.0.0 and has no second run
// (R1-138). This header marks the second run: its value is new in each process, so a browser
// cannot send it, and the proxy removes any other value.
const REWRITE_HEADER = 'x-prb-rewrite';
const REWRITE_MARK = crypto.randomUUID();

interface Context {
  request: NextRequest;
  requestId: string;
  csp: string;
  headers: Headers; // the request headers for the page
}

// The headers of each answer of the proxy.
function finish(response: NextResponse, context: Context): NextResponse {
  response.headers.set('Content-Security-Policy', context.csp);
  response.headers.set('X-Request-Id', context.requestId);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

function next(context: Context): NextResponse {
  return finish(NextResponse.next({ request: { headers: context.headers } }), context);
}

function seeOther(context: Context, target: string, clearCookie = false): NextResponse {
  const response = NextResponse.redirect(new URL(target, context.request.url), 303);
  if (clearCookie) response.headers.append('Set-Cookie', CLEARED_STAFF_COOKIE);
  return finish(response, context);
}

// The page of a path with no page for the browser, or the 403 page. The status of a rewrite is
// not kept by Next.js 16.4 for an App Router page: /view/no-access calls forbidden() (status 403).
function rewrite(context: Context, path: string, status?: number): NextResponse {
  return finish(
    NextResponse.rewrite(new URL(path, context.request.url), {
      ...(status === undefined ? {} : { status }),
      request: { headers: withMark(context.headers) },
    }),
    context,
  );
}

function withMark(headers: Headers): Headers {
  const marked = new Headers(headers);
  marked.set(REWRITE_HEADER, REWRITE_MARK);
  return marked;
}

// The second run for the target of a rewrite: the first run checked the request and set the
// headers of the page, so the page gets them as they are.
function rewritten(request: NextRequest): NextResponse {
  const response = NextResponse.next();
  response.headers.set(
    'Content-Security-Policy',
    request.headers.get('content-security-policy') ?? '',
  );
  response.headers.set('X-Request-Id', request.headers.get(REQUEST_ID_HEADER) ?? '');
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

function unavailable(context: Context): NextResponse {
  return finish(
    new NextResponse(unavailablePage(context.requestId), {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }),
    context,
  );
}

// R1-25 (planner decision P13): the helpdesk pages only read. A method that is not GET or HEAD on
// /helpdesk or a path below it gets 405 before any call, except POST /helpdesk/search (the route
// handler checks the session and the form token itself).
const HELPDESK = '/helpdesk';
const HELPDESK_SEARCH = '/helpdesk/search';

function writeOnHelpdesk(method: string, pathname: string): boolean {
  if (method === 'GET' || method === 'HEAD') return false;
  if (pathname !== HELPDESK && !pathname.startsWith(`${HELPDESK}/`)) return false;
  return !(method === 'POST' && pathname === HELPDESK_SEARCH);
}

// R1-25 Task 12 (lead ruling 4): the file route of the helpdesk has GET only. HEAD gives 405 too
// (before the session check: a HEAD makes no call), with Allow: GET.
const HELPDESK_FILE = /^\/helpdesk\/candidates\/[^/]+\/files\/[^/]+\/[^/]+$/;

function isHelpdeskFile(pathname: string): boolean {
  return HELPDESK_FILE.test(pathname);
}

function notAllowed(context: Context, allow = 'GET, HEAD'): NextResponse {
  return finish(new NextResponse(null, { status: 405, headers: { Allow: allow } }), context);
}

function cookieToken(request: NextRequest, name: string): string | undefined {
  const value = request.cookies.get(name)?.value;
  return value !== undefined && TOKEN_PATTERN.test(value) ? value : undefined;
}

// The key of a built function whose page holds the path, or undefined. The longest path wins:
// /contact-changes/requests has its own permission (R1-105), not the one of /contact-changes.
function functionOf(pathname: string): string | undefined {
  return CONSOLE_FUNCTIONS.filter(
    (f) =>
      BUILT_FUNCTIONS.includes(f.key) && (pathname === f.href || pathname.startsWith(`${f.href}/`)),
  ).sort((a, b) => b.href.length - a.href.length)[0]?.key;
}

// A session page: the session cookie, then the staff member from the admin group.
async function sessionPage(context: Context, forward: Forward): Promise<NextResponse> {
  const { request } = context;
  const { pathname, search } = request.nextUrl;
  const target = `/sign-in?returnTo=${encodeURIComponent(readReturnTo(pathname + search))}`;
  const raw = request.cookies.get(STAFF_COOKIE)?.value;
  if (raw === undefined) return seeOther(context, target);
  const token = cookieToken(request, STAFF_COOKIE);
  if (token === undefined) return seeOther(context, `${target}&notice=session-ended`, true);

  const loaded = await getMe(token, forward);
  if (loaded.status === 'unauthorized') {
    return seeOther(context, `${target}&notice=session-ended`, true);
  }
  if (loaded.status !== 'ok') return unavailable(context);
  const me: MeView = loaded.value;
  if (me.passwordMustChange && pathname !== '/account/password' && pathname !== '/sign-out') {
    return seeOther(context, '/account/password');
  }
  const key = functionOf(pathname);
  if (key !== undefined && !consoleNavigation(me, BUILT_FUNCTIONS).some((item) => item === key)) {
    context.headers.set(STAFF_HEADER, encodeStaff(me));
    return rewrite(context, '/view/no-access', 403);
  }
  context.headers.set(STAFF_HEADER, encodeStaff(me));
  return next(context);
}

// /sign-in/ended?returnTo=: a page got 401 from the admin group (the session ended after the
// check of this proxy). A page cannot set a cookie, so it sends the browser here. The cookie is
// cleared only when the admin group does not know the session: a link of another site cannot sign
// a staff member out.
async function endedPage(context: Context, forward: Forward): Promise<NextResponse> {
  const { request } = context;
  const returnTo = readReturnTo(request.nextUrl.searchParams.get('returnTo'));
  const target = `/sign-in?returnTo=${encodeURIComponent(returnTo)}&notice=session-ended`;
  if (request.cookies.get(STAFF_COOKIE)?.value === undefined) return seeOther(context, target);
  const token = cookieToken(request, STAFF_COOKIE);
  if (token === undefined) return seeOther(context, target, true);
  const loaded = await getMe(token, forward);
  return seeOther(context, target, loaded.status === 'unauthorized');
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  if (request.headers.get(REWRITE_HEADER) === REWRITE_MARK) return rewritten(request);
  const requestId = crypto.randomUUID();
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = buildCsp(nonce, uploadOrigin(request.nextUrl.pathname));
  const headers = new Headers(request.headers);
  // Only the proxy sets these 2 headers: a value of the browser never reaches a page.
  headers.delete(STAFF_HEADER);
  headers.delete(REQUEST_ID_HEADER);
  headers.delete(REWRITE_HEADER);
  headers.set(REQUEST_ID_HEADER, requestId);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  // The path and query of the page, for the root layout (the returnTo of the display settings).
  headers.set('x-prb-path', request.nextUrl.pathname + request.nextUrl.search);
  const context: Context = { request, requestId, csp, headers };

  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  if (!client.ok) return finish(new NextResponse(null, { status: 400 }), context);

  const { pathname } = request.nextUrl;
  if (request.method !== 'GET' && isHelpdeskFile(pathname)) return notAllowed(context, 'GET');
  if (writeOnHelpdesk(request.method, pathname)) return notAllowed(context);
  if (
    (request.method !== 'GET' && request.method !== 'HEAD') ||
    OPEN_PATHS.has(pathname) ||
    OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  ) {
    return next(context);
  }
  if (pathname.startsWith('/view/')) return rewrite(context, NO_PAGE);
  if (pathname === '/sign-in') return next(context);
  // R1-45: the 2 pages of the staff password reset need no cookie (as /sign-in).
  if (RESET_PAGES.has(pathname)) return next(context);
  if (pathname === '/sign-in/code' || pathname === '/sign-in/set-up') {
    if (cookieToken(request, PENDING_COOKIE) === undefined) return seeOther(context, '/sign-in');
    return next(context);
  }
  if (pathname === '/sign-in/recovery-codes') {
    if (
      cookieToken(request, PENDING_COOKIE) === undefined &&
      cookieToken(request, STAFF_COOKIE) === undefined
    ) {
      return seeOther(context, '/sign-in');
    }
    return next(context);
  }
  const forward: Forward = {
    ip: client.ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
    requestId,
  };
  if (pathname === ENDED_PATH) return endedPage(context, forward);
  return sessionPage(context, forward);
}

// Each page request, a prefetch request too: any client can send the headers
// Next-Router-Prefetch and Purpose: prefetch, so a matcher that skips them would skip the session
// check, the CSP and no-store. Only the static files of Next.js need no proxy.
export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico).*)' }],
};
