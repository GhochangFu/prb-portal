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

// ---- The drive configuration (R1-29). The answers are typed as the API contract of the item. ----

/** The form of a drive code and of a version number in a path or a query (the API contract). */
export const DRIVE_CODE = /^[a-z][a-z0-9_]{0,52}$/;
export const VERSION_NUMBER = /^[1-9][0-9]{0,5}$/;

export interface PersonView {
  id: string;
  name: string;
}

export interface DriveNames {
  en: string;
  bn: string;
}

/** The answer of GET /admin/v1/drives. */
export interface DriveList {
  drives: {
    driveCode: string;
    driveState: string;
    names: DriveNames | null;
    publishedVersion: number | null;
    inProgress: { version: number; state: string } | null;
    latestVersion: number | null;
  }[];
}

/** publishedBy and publishedAt: the publish request. liveAt: the time the version became live. */
export interface VersionEntry {
  version: number;
  state: string;
  contentHash: string;
  recordedAt: string;
  preparedBy: PersonView | null;
  preparedAt: string | null;
  decidedBy: PersonView | null;
  decidedAt: string | null;
  refusalReason: string | null;
  publishedBy: PersonView | null;
  publishedAt: string | null;
  liveAt: string | null;
}

/** The answer of GET /admin/v1/drives/:driveCode/versions. */
export interface VersionList {
  driveCode: string;
  names: DriveNames | null;
  publishedVersion: number | null;
  versions: VersionEntry[];
}

/** The English and Bengali labels by ID (an ID with no label has no entry). */
export type LabelMap = Record<string, DriveNames>;

/**
 * The answer of GET /admin/v1/drives/:driveCode/versions/:version. labels: the labels of the
 * fields and the documents of the configuration of the version (owner answer Q8).
 */
export interface VersionView extends VersionEntry {
  driveCode: string;
  names: DriveNames | null;
  publishedVersion: number | null;
  testCandidates: {
    status: 'passed' | 'failed' | 'missing';
    total: number;
    passed: number;
    failed: number;
    results: unknown[];
  };
  recheck: {
    state: string;
    madeAt: string;
    checked: number;
    notEligible: number;
    feeChanged: number;
    otherVersion: number;
  } | null;
  labels: { fields: LabelMap; documents: LabelMap };
  /** The seat matrix of the configuration of the version (R1-11), or null when it has none. */
  seatMatrix: SeatMatrixView | null;
}

/** A vertical category of a seat matrix, in this order in each answer (R1-11). */
export type SeatCategory = 'UR' | 'SC' | 'ST' | 'OBC-A' | 'OBC-B' | 'EWS';

export interface SeatGenderSplit {
  M: number;
  F: number;
  T: number;
}

/**
 * 1 cell of a post. horizontal: 1 own key for each kind of horizontalKinds (0 when the file has
 * none). byGender: null when the file gives no split for the cell.
 */
export interface SeatCellView {
  seats: number;
  horizontal: Record<string, number>;
  byGender: SeatGenderSplit | null;
}

/** 1 post of a seat matrix with its sums and its 6 cells (lead answer Q4). */
export interface SeatPostView {
  post: string;
  total: number;
  vertical: Record<SeatCategory, number>;
  horizontal: Record<string, number>;
  /** null unless each of the 6 cells has a gender split. */
  byGender: SeatGenderSplit | null;
  names: DriveNames;
  cells: Record<SeatCategory, SeatCellView>;
}

/** The seat matrix of a version (design §8.5): the kinds, the posts and the totals. */
export interface SeatMatrixView {
  horizontalKinds: { code: string; names: DriveNames }[];
  posts: SeatPostView[];
  totals: {
    total: number;
    vertical: Record<SeatCategory, number>;
    horizontal: Record<string, number>;
  };
}

export interface CompareChange {
  path: string;
  item: string;
  change: string;
  old?: unknown;
  new?: unknown;
}

/** The answer of GET /admin/v1/drives/:driveCode/compare?from=<a>&to=<b>. */
export interface CompareView {
  driveCode: string;
  from: number;
  to: number;
  identical: boolean;
  sections: Record<'dates' | 'eligibility' | 'form' | 'fees' | 'other', CompareChange[]>;
}

/** A fee in paise, or the code of a fee that the engine did not calculate. */
export type FeeValue = number | { code: string };

/** The answer of GET /admin/v1/drives/:driveCode/versions/:version/recheck. */
export interface RecheckView {
  driveCode: string;
  fromVersion: number;
  toVersion: number;
  state: string;
  madeAt: string;
  checked: number;
  notEligibleCount: number;
  feeChangedCount: number;
  otherVersionCount: number;
  notEligible: {
    applicationId: string;
    status: string;
    ageResult: unknown;
    failedRules: unknown[];
  }[];
  feeChanges: {
    applicationId: string;
    status: string;
    channel: string;
    oldFee: FeeValue;
    newFee: FeeValue;
    differencePaise: number | null;
  }[];
}

export type DriveAction =
  'prepare' | 'approve' | 'refuse' | 'publish' | 'recheck-approve' | 'recheck-refuse';

// The closed map of the actions to the end of the route.
const ACTION_ROUTE: Readonly<Record<DriveAction, string>> = {
  prepare: 'prepare',
  approve: 'approve',
  refuse: 'refuse',
  publish: 'publish',
  'recheck-approve': 'recheck/approve',
  'recheck-refuse': 'recheck/refuse',
};

function checkedPath(code: string, ...versions: string[]): string | undefined {
  if (!DRIVE_CODE.test(code)) return undefined;
  return versions.every((v) => VERSION_NUMBER.test(v)) ? `/admin/v1/drives/${code}` : undefined;
}

// A value that fails the check never goes to the admin group: the answer is the one of an
// unknown drive.
function loadChecked<T>(
  base: string | undefined,
  rest: string,
  token: string,
  forward: Forward,
): Promise<Loaded<T>> {
  if (base === undefined) return Promise.resolve({ status: 'not_found' });
  return load<T>(`${base}${rest}`, token, forward);
}

export function getDrives(token: string, forward: Forward): Promise<Loaded<DriveList>> {
  return load('/admin/v1/drives', token, forward);
}

export function getVersions(
  token: string,
  forward: Forward,
  code: string,
): Promise<Loaded<VersionList>> {
  return loadChecked(checkedPath(code), '/versions', token, forward);
}

export function getVersion(
  token: string,
  forward: Forward,
  code: string,
  version: string,
): Promise<Loaded<VersionView>> {
  return loadChecked(checkedPath(code, version), `/versions/${version}`, token, forward);
}

export function getCompare(
  token: string,
  forward: Forward,
  code: string,
  from: string,
  to: string,
): Promise<Loaded<CompareView>> {
  return loadChecked(checkedPath(code, from, to), `/compare?from=${from}&to=${to}`, token, forward);
}

export function getRecheck(
  token: string,
  forward: Forward,
  code: string,
  version: string,
): Promise<Loaded<RecheckView>> {
  return loadChecked(checkedPath(code, version), `/versions/${version}/recheck`, token, forward);
}

/**
 * 1 POST of an action. The body is the JSON of the given keys. The Origin header is the one of the
 * browser request (never a made value; none when the browser sent none). A drive code, a version
 * or an action that fails the check makes no call and gives 404. A network error or a time-out
 * gives { network: true }; a body that is not JSON gives a null body.
 */
export async function act(
  token: string,
  forward: Forward & { origin: string | null },
  code: string,
  version: string,
  action: DriveAction,
  body: Record<string, string>,
): Promise<{ status: number; body: unknown } | { network: true }> {
  const base = checkedPath(code, version);
  if (base === undefined || !Object.hasOwn(ACTION_ROUTE, action)) {
    return { status: 404, body: null };
  }
  const path = `${base}/versions/${version}/${ACTION_ROUTE[action]}`;
  try {
    const headers: Record<string, string> = {
      cookie: `${STAFF_COOKIE}=${token}`,
      'content-type': 'application/json',
    };
    if (forward.userAgent !== undefined) headers['user-agent'] = forward.userAgent;
    if (forward.ip !== undefined) headers['x-forwarded-for'] = forward.ip;
    if (forward.origin !== null) headers.origin = forward.origin;
    const res = await fetch(new URL(path, consoleEnv().adminApiUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
    });
    const parsed: unknown = await res.json().catch(() => null);
    return { status: res.status, body: parsed };
  } catch (error) {
    log({
      event: 'admin_api_unavailable',
      requestId: forward.requestId,
      path,
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    return { network: true };
  }
}
