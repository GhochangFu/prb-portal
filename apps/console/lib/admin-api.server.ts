// The calls of the console server to the admin group (planner decision D1). This is the only
// server file that calls the admin group. Each call sends only the session cookie, the User-Agent
// and the client address of the browser (D8), with no cache and a time limit. The console decides
// no permission: the admin group checks each call.
import 'server-only';
import { consoleEnv } from './console-env';
import { log } from './log';
import { STAFF_COOKIE, type Forward } from './request-info';

export const ADMIN_API_TIMEOUT_MS = 10_000;

/** The answer of GET /admin/v1/me (R1-07). */
export interface MeView {
  id: string;
  email: string;
  name: string;
  role: string;
  passwordMustChange: boolean;
  permissions: {
    code: string;
    driveCode: string | null;
    boardCode: string | null;
    venueCode: string | null;
  }[];
}

export interface StatisticCount {
  value: string | null;
  count: number;
}

/** The answer of GET /admin/v1/dashboard/drives (R1-24 Task 2). */
export interface DrivesBody {
  drives: { driveCode: string; calculatedAt: string | null }[];
}

/** The answer of GET /admin/v1/dashboard/drives/:driveCode/statistics (R1-24 Task 2). */
export interface StatisticsBody {
  driveCode: string;
  calculatedAt: string | null;
  applications: number;
  byStage: StatisticCount[];
  byState: StatisticCount[];
  byCategory: StatisticCount[];
  byGender: StatisticCount[];
  byDistrict: StatisticCount[];
  byPost: StatisticCount[];
}

export type Loaded<T> =
  | { status: 'ok'; value: T }
  | { status: 'unauthorized' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'unavailable' };

const KNOWN: Readonly<Record<number, Exclude<Loaded<unknown>['status'], 'ok' | 'unavailable'>>> = {
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
};

// 1 GET of the admin group. A 200 body that is not JSON throws (the error page). Each other
// status, a time-out, a network error and a bad ADMIN_API_URL give unavailable and 1 log line.
async function load<T>(path: string, token: string, forward: Forward): Promise<Loaded<T>> {
  let res: Response;
  try {
    const headers: Record<string, string> = { cookie: `${STAFF_COOKIE}=${token}` };
    if (forward.userAgent !== undefined) headers['user-agent'] = forward.userAgent;
    if (forward.ip !== undefined) headers['x-forwarded-for'] = forward.ip;
    res = await fetch(new URL(path, consoleEnv().adminApiUrl), {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
    });
  } catch (error) {
    log({
      event: 'admin_api_unavailable',
      requestId: forward.requestId,
      path,
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    return { status: 'unavailable' };
  }
  if (res.status === 200) return { status: 'ok', value: (await res.json()) as T };
  await res.body?.cancel().catch(() => undefined);
  const known = KNOWN[res.status];
  if (known !== undefined) return { status: known };
  log({ event: 'admin_api_unavailable', requestId: forward.requestId, path, status: res.status });
  return { status: 'unavailable' };
}

export function getMe(token: string, forward: Forward): Promise<Loaded<MeView>> {
  return load('/admin/v1/me', token, forward);
}

export function getDashboardDrives(token: string, forward: Forward): Promise<Loaded<DrivesBody>> {
  return load('/admin/v1/dashboard/drives', token, forward);
}

export function getDriveStatistics(
  token: string,
  driveCode: string,
  forward: Forward,
): Promise<Loaded<StatisticsBody>> {
  return load(
    `/admin/v1/dashboard/drives/${encodeURIComponent(driveCode)}/statistics`,
    token,
    forward,
  );
}
