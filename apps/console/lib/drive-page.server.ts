// The request values and the answer mapping of the drive configuration pages (R1-29), in the
// pattern of the dashboard page: the session cookie and the values of the browser request go to
// the read functions of admin-api.server.ts, and each answer that is not 200 gives the page of
// R1-24 (the sign-in after an ended session, 403, 404, or the error page). The console decides no
// permission: the admin group checks each call.
import 'server-only';
import { cookies, headers } from 'next/headers';
import { forbidden, notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import {
  getRecheck,
  getVersion,
  getVersions,
  type Loaded,
  type MeView,
  type RecheckView,
  type VersionList,
  type VersionView,
} from './admin-api.server';
import { consoleTrustProxyHops } from './console-env';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN, type Forward } from './request-info';
import { endedPath } from './session-ended';
import { requestIdOfRequest, staffOfRequest } from './staff-context';

/** The session token, the values of the browser request and the staff member for 1 page. */
export interface PageCall {
  token: string;
  forward: Forward;
  /** The staff member that proxy.ts read from the admin group (only to choose the controls). */
  me: MeView | undefined;
}

/**
 * An error of the admin group (no answer, or a status that is not known). The page then shows the
 * error page of the console with no detail (design §16).
 */
export class AdminApiUnavailable extends Error {
  constructor() {
    super('admin_api_unavailable');
    this.name = 'AdminApiUnavailable';
  }
}

/** The values of the request of the page `path`. No session cookie: the sign-in after an end. */
export async function pageCall(path: string): Promise<PageCall> {
  const requestHeaders = await headers();
  const get = (name: string): string | null => requestHeaders.get(name);
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) redirect(endedPath(path));
  const client = clientIpOf(get('x-forwarded-for'), consoleTrustProxyHops());
  return {
    token,
    forward: {
      ip: client.ok ? client.ip : undefined,
      userAgent: get('user-agent') ?? undefined,
      requestId: requestIdOfRequest(get) ?? crypto.randomUUID(),
    },
    me: staffOfRequest(get),
  };
}

/**
 * The value of a 200 answer. 401: the session ended after the check of proxy.ts (the proxy path
 * /sign-in/ended clears the cookie); 403: the 403 page; 404: the not-found page of the segment;
 * each other answer: the error page.
 */
export function loadedValue<T>(loaded: Loaded<T>, path: string): T {
  if (loaded.status === 'ok') return loaded.value;
  if (loaded.status === 'unauthorized') redirect(endedPath(path));
  if (loaded.status === 'forbidden') forbidden();
  if (loaded.status === 'not_found') notFound();
  throw new AdminApiUnavailable();
}

/** The request values of a page and the answer of the admin group for it. */
export interface PageRead<T> {
  call: PageCall;
  loaded: Loaded<T>;
}

/**
 * 1 version for the page `path`. generateMetadata and the page use the same answer: 1 call to the
 * admin group for each request (React cache).
 */
export const readVersion = cache(
  async (path: string, code: string, version: string): Promise<PageRead<VersionView>> => {
    const call = await pageCall(path);
    return { call, loaded: await getVersion(call.token, call.forward, code, version) };
  },
);

/** The versions of 1 drive for the page `path`, 1 time for each request (as readVersion). */
export const readVersions = cache(
  async (path: string, code: string): Promise<PageRead<VersionList>> => {
    const call = await pageCall(path);
    return { call, loaded: await getVersions(call.token, call.forward, code) };
  },
);

/**
 * For generateMetadata: a 404 answer calls notFound(). Next.js uses the metadata of the
 * not-found.tsx of the segment (its title) only when the metadata of the page calls notFound();
 * else the 404 page has the title of the page.
 */
export function metadataNotFound(loaded: Loaded<unknown>): void {
  if (loaded.status === 'not_found') notFound();
}

/** The re-check of 1 version for the page `path`, 1 time for each request (as readVersion). */
export const readRecheck = cache(
  async (path: string, code: string, version: string): Promise<PageRead<RecheckView>> => {
    const call = await pageCall(path);
    return { call, loaded: await getRecheck(call.token, call.forward, code, version) };
  },
);
