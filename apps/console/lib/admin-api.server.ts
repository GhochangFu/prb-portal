// The calls of the console server to the admin group (planner decision D1). This is the only
// server file that calls the admin group. Each call sends only the session cookie, the User-Agent
// and the client address of the browser (D8), with no cache and a time limit. The console decides
// no permission: the admin group checks each call.
import 'server-only';
import type { CandidateRequestView } from './contact-view';
import { consoleEnv, consoleFilesOrigin } from './console-env';
import {
  DRAFT_ID,
  type DraftAction,
  type DraftCheckView,
  type DraftList,
  type DraftResultsView,
  type DraftView,
} from './draft-view';
import { versionFileName, type VersionFile } from './drive-view';
import {
  ENTRY_ID,
  type DuplicateAction,
  type DuplicatePairAnswer,
  type DuplicateQueueAnswer,
} from './duplicate-view';
import { CANDIDATE_ID, SLOT_PATH } from './helpdesk-view';
import {
  HOLD_ID,
  type ActAnswer,
  type HoldAnswer,
  type HoldDecision,
  type HoldListAnswer,
} from './hold-view';
import { arrayElements, objectMembers } from './json-text';
import { log } from './log';
import {
  MASTER_LIST_META,
  masterListOf,
  masterQueryText,
  type MasterAction,
  type MasterDetailAnswer,
  type MasterListKey,
  type MasterPageAnswer,
  type MasterQuery,
  type MasterRow,
} from './master-view';
import { STAFF_COOKIE, type Forward } from './request-info';
import type { DraftMatrixView } from './seat-form';
import {
  STAFF_ID,
  type StaffAccountView,
  type StaffAction,
  type StaffDetailAnswer,
} from './staff-view';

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
  /** R1-162: the English name of the code. Not there when the code has no name. */
  name?: string;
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

// The headers of a call: the session cookie, the User-Agent and the client address of the browser.
function callHeaders(token: string, forward: Forward): Record<string, string> {
  const headers: Record<string, string> = { cookie: `${STAFF_COOKIE}=${token}` };
  if (forward.userAgent !== undefined) headers['user-agent'] = forward.userAgent;
  if (forward.ip !== undefined) headers['x-forwarded-for'] = forward.ip;
  return headers;
}

// 1 GET of the admin group, or undefined after a time-out, a network error or a bad ADMIN_API_URL
// (1 log line). The log line has the path only: the query (the filter values) is not in it.
export async function get(
  path: string,
  query: string,
  token: string,
  forward: Forward,
): Promise<Response | undefined> {
  try {
    return await fetch(
      new URL(query === '' ? path : `${path}?${query}`, consoleEnv().adminApiUrl),
      {
        headers: callHeaders(token, forward),
        cache: 'no-store',
        signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
      },
    );
  } catch (error) {
    log({
      event: 'admin_api_unavailable',
      requestId: forward.requestId,
      path,
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    return undefined;
  }
}

// The Loaded value of an answer. A 200 body that is not JSON throws (the error page). Each other
// status gives unavailable and 1 log line (the path only).
export async function loadedOf<T>(
  res: Response | undefined,
  path: string,
  forward: Forward,
): Promise<Loaded<T>> {
  if (res === undefined) return { status: 'unavailable' };
  if (res.status === 200) return { status: 'ok', value: (await res.json()) as T };
  await res.body?.cancel().catch(() => undefined);
  const known = KNOWN[res.status];
  if (known !== undefined) return { status: known };
  log({ event: 'admin_api_unavailable', requestId: forward.requestId, path, status: res.status });
  return { status: 'unavailable' };
}

// 1 GET of the admin group with no query.
export async function load<T>(path: string, token: string, forward: Forward): Promise<Loaded<T>> {
  return loadedOf<T>(await get(path, '', token, forward), path, forward);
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
  /** The withdraw of an approved version (R1-56): null unless the state is withdrawn. */
  withdrawnBy: PersonView | null;
  withdrawnAt: string | null;
  withdrawalReason: string | null;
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
    /** All submitted applications of the drive (R1-92). null: a list from before R1-92. */
    total: number | null;
    cancelled: number;
    undecided: number;
    late: number;
  } | null;
  /** The newest re-check run when it works or failed (R1-92), else null. */
  recheckRun: {
    state: 'running' | 'failed';
    checked: number;
    total: number;
    startedAt: string;
    failure: string | null;
  } | null;
  /**
   * Only for a prepared version (R1-108, owner answer Q1): why the caller cannot decide on it, and
   * whether an active super admin is left who can.
   */
  decision: { mine: 'preparer' | 'writer' | null; anySuperAdminLeft: boolean } | null;
  /** The source of the draft of the version (R1-108), or null for a version from the command. */
  origin: { sourceDrive: string; sourceVersion: number } | null;
  labels: { fields: LabelMap; documents: LabelMap };
  /** The seat matrix of the configuration of the version (R1-11), or null when it has none. */
  seatMatrix: SeatMatrixView | null;
}

/** A vertical category of a seat matrix (R1-11). `OBC`: the single form (R1-89). */
export type SeatCategory = 'UR' | 'SC' | 'ST' | 'OBC' | 'OBC-A' | 'OBC-B' | 'EWS';

/** 1 value for each category of the form of the matrix: `OBC`, or `OBC-A` and `OBC-B`. */
export type SeatRecord<T> = Record<'UR' | 'SC' | 'ST' | 'EWS', T> &
  Partial<Record<'OBC' | 'OBC-A' | 'OBC-B', T>>;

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

/** 1 post of a seat matrix with its sums and its cells (lead answer Q4). */
export interface SeatPostView {
  post: string;
  total: number;
  vertical: SeatRecord<number>;
  horizontal: Record<string, number>;
  /** null unless each of the cells has a gender split. */
  byGender: SeatGenderSplit | null;
  names: DriveNames;
  cells: SeatRecord<SeatCellView>;
}

/** The seat matrix of a version (design §8.5): the kinds, the posts and the totals. */
export interface SeatMatrixView {
  horizontalKinds: { code: string; names: DriveNames }[];
  posts: SeatPostView[];
  totals: {
    total: number;
    vertical: SeatRecord<number>;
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
  /** The ID of this list, for the approval. */
  recheckId: string;
  fromVersion: number;
  toVersion: number;
  state: string;
  madeAt: string;
  checked: number;
  notEligibleCount: number;
  feeChangedCount: number;
  otherVersionCount: number;
  /** All submitted applications of the drive (R1-92). null: a list from before R1-92. */
  total: number | null;
  /** Not checked, because PRB cancelled them. */
  cancelled: number;
  /** The new version gives no clear result for them. */
  undecided: number;
  /** Checked at the approval: they changed after the list. */
  late: number;
  /** Changes under an older version after this list. null: not known now. */
  changedSince: number | null;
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
  'prepare' | 'approve' | 'refuse' | 'publish' | 'recheck-approve' | 'recheck-refuse' | 'withdraw';

// The closed map of the actions to the end of the route.
const ACTION_ROUTE: Readonly<Record<DriveAction, string>> = {
  prepare: 'prepare',
  approve: 'approve',
  refuse: 'refuse',
  publish: 'publish',
  'recheck-approve': 'recheck/approve',
  'recheck-refuse': 'recheck/refuse',
  withdraw: 'withdraw',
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
  body: Record<string, string | boolean>,
): Promise<{ status: number; body: unknown } | { network: true }> {
  const base = checkedPath(code, version);
  if (base === undefined || !Object.hasOwn(ACTION_ROUTE, action)) {
    return { status: 404, body: null };
  }
  return post(`${base}/versions/${version}/${ACTION_ROUTE[action]}`, token, forward, body);
}

/** A JSON value and the JSON body of a change. */
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonBody = Record<string, JsonValue>;

/** The answer of a POST: the status, the body and the wait of a 429, or no answer. */
export type PostAnswer =
  { status: number; body: unknown; retryAfterSeconds?: number } | { network: true };

// 1 POST of the admin group with send().
export function post(
  path: string,
  token: string,
  forward: Forward & { origin: string | null },
  body: JsonBody,
): Promise<PostAnswer> {
  return send('POST', path, token, forward, body);
}

// 1 change of the admin group. The body is the JSON of the given keys. The Origin header is the one
// of the browser request (never a made value; none when the browser sent none). A network error
// or a time-out gives { network: true } and 1 log line; a body that is not JSON gives a null body.
// retryAfterSeconds: only when the answer has the header Retry-After in seconds.
async function send(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  token: string,
  forward: Forward & { origin: string | null },
  body: JsonBody,
): Promise<PostAnswer> {
  try {
    const headers = { ...callHeaders(token, forward), 'content-type': 'application/json' };
    const withOrigin: Record<string, string> =
      forward.origin === null ? headers : { ...headers, origin: forward.origin };
    const res = await fetch(new URL(path, consoleEnv().adminApiUrl), {
      method,
      headers: withOrigin,
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
    });
    const parsed: unknown = await res.json().catch(() => null);
    const wait = res.headers.get('retry-after');
    return {
      status: res.status,
      body: parsed,
      ...(wait !== null && /^[0-9]{1,9}$/.test(wait) ? { retryAfterSeconds: Number(wait) } : {}),
    };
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

// ---- The duplicate queue (R1-26). The console calls only the admin group (planner decision D3
// of R1-24): the queue store of @prb/duplicates is not a dependency of the console. ----

const DUPLICATES_PATH = '/admin/v1/duplicates';

// The closed map of the actions to the end of the route.
const DUPLICATE_ROUTE: Readonly<Record<DuplicateAction, string>> = {
  confirm: 'decision',
  refuse: 'decision',
  unlink: 'unlink',
};

export type DuplicateListLoaded = Loaded<DuplicateQueueAnswer> | { status: 'bad_request' };

/** GET /admin/v1/duplicates with the query of queueQuery(). The log line has only the path. */
export async function getDuplicates(
  token: string,
  forward: Forward,
  query: Record<string, string>,
): Promise<DuplicateListLoaded> {
  const res = await get(DUPLICATES_PATH, new URLSearchParams(query).toString(), token, forward);
  if (res?.status === 400) {
    await res.body?.cancel().catch(() => undefined);
    return { status: 'bad_request' };
  }
  return loadedOf<DuplicateQueueAnswer>(res, DUPLICATES_PATH, forward);
}

/** GET /admin/v1/duplicates/:id. An id that is not a UUID makes no call and gives not_found. */
export function getDuplicate(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<DuplicatePairAnswer>> {
  if (!ENTRY_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${DUPLICATES_PATH}/${id.toLowerCase()}`, token, forward);
}

/**
 * 1 POST of an action: confirm and refuse go to /decision, unlink goes to /unlink (a closed map).
 * The body is the JSON of the given keys. An id that is not a UUID or an action that is not known
 * makes no call and gives { status: 404, body: null }.
 */
export function actDuplicate(
  token: string,
  forward: Forward & { origin: string | null },
  id: string,
  action: DuplicateAction,
  body: Record<string, string>,
): Promise<{ status: number; body: unknown } | { network: true }> {
  if (!ENTRY_ID.test(id) || !Object.hasOwn(DUPLICATE_ROUTE, action)) {
    return Promise.resolve({ status: 404, body: null });
  }
  const path = `${DUPLICATES_PATH}/${id.toLowerCase()}/${DUPLICATE_ROUTE[action]}`;
  return post(path, token, forward, body);
}

// ---- The helpdesk search (R1-25). The search text goes only in the POST body: never in a URL or
// a log line. ----

/** 1 item of the search answer (the mobile number and the e-mail address are masked). */
export interface HelpdeskItem {
  candidateId: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  applications: number;
  lastActivityAt: string | null;
}

/** The answer of POST /admin/v1/helpdesk/search. */
export interface HelpdeskSearchAnswer {
  kind: string;
  items: HelpdeskItem[];
  more: boolean;
}

const HELPDESK_SEARCH_PATH = '/admin/v1/helpdesk/search';

/** 1 POST of /admin/v1/helpdesk/search with post(). The log line has only the path. */
export function searchHelpdesk(
  token: string,
  forward: Forward & { origin: string | null },
  body: Record<string, string>,
): Promise<{ status: number; body: unknown } | { network: true }> {
  return post(HELPDESK_SEARCH_PATH, token, forward, body);
}

/** 1 checked file of an application (no object key, no upload ID, no sha256, no link). */
export interface HelpdeskFile {
  slot: string;
  label: { en: string; bn: string } | null;
  contentType: string;
  sizeBytes: number;
  checkedAt: string | null;
}

/** 1 application of the detail; files null: the drive database did not answer (P7). */
export interface HelpdeskApplication {
  driveCode: string;
  applicationNo: string | null;
  applicationState: string | null;
  paymentState: string | null;
  changedAt: string;
  files: HelpdeskFile[] | null;
}

/** The answer of GET /admin/v1/helpdesk/candidates/:id (the full values, owner Q2). */
export interface HelpdeskCandidateAnswer {
  candidateId: string;
  registrationNo: string;
  registeredAt: string;
  profile: unknown; // the ProfileView of the admin group, shown with profileGroups()
  applications: HelpdeskApplication[];
  contactRequests: CandidateRequestView[]; // R1-105: newest first, with no contact value
}

/** GET /admin/v1/helpdesk/candidates/:id. An id that fails CANDIDATE_ID makes no call: not_found. */
export function getHelpdeskCandidate(
  token: string,
  forward: Forward,
  candidateId: string,
): Promise<Loaded<HelpdeskCandidateAnswer>> {
  if (!CANDIDATE_ID.test(candidateId)) return Promise.resolve({ status: 'not_found' });
  return load(`/admin/v1/helpdesk/candidates/${candidateId.toLowerCase()}`, token, forward);
}

/** The answer of the file route of the console for the link route of the admin group. */
export type HelpdeskLinkLoaded =
  | { status: 'ok'; url: string }
  | { status: 'unauthorized' }
  | { status: 'forbidden' }
  | { status: 'bad_request' }
  | { status: 'not_found'; code: 'drive_not_found' | 'slot_not_found' | 'file_not_found' | null }
  | { status: 'scan'; code: HelpdeskScanCode } // R1-173: no clean virus scan of the file
  | { status: 'unavailable' };

/** The codes of a 409 of the link route: the virus scan of the file is not clean (R1-173). */
export type HelpdeskScanCode = 'file_scan_pending' | 'file_scan_threat' | 'file_not_scanned';
const SCAN_CODES = new Set<unknown>(['file_scan_pending', 'file_scan_threat', 'file_not_scanned']);

// The pattern of the link route: the only path of a log line of a link call (the path has the
// candidate ID, and the answer has the signed link).
const HELPDESK_LINK_PATTERN =
  '/admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link';
const LINK_NOT_FOUND = new Set(['drive_not_found', 'slot_not_found', 'file_not_found']);

// A link text of the admin group: printable ASCII with no space (a signed link of S3 is in this
// form). Control characters (CR, LF, tab, NUL) never reach the URL parser, which drops some.
const LINK_TEXT = /^[\x21-\x7e]+$/;

// The url of a link answer: the href of an absolute URL of the origin of the store (storeOrigin),
// with no user part, else null. Only the href goes to Location, never the text of the answer.
export function linkUrlOf(body: unknown, storeOrigin: string): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const { url } = body as { url?: unknown };
  if (typeof url !== 'string' || !LINK_TEXT.test(url) || !URL.canParse(url)) return null;
  const parsed = new URL(url);
  if (parsed.origin !== storeOrigin || parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  return parsed.href;
}

/**
 * GET /admin/v1/helpdesk/candidates/:id/files/:driveCode/:slot/link. A candidate ID, a drive code
 * (DRIVE_CODE) or a slot (SLOT_PATH: the slot rule of parseSlot) that fails its check makes no
 * call: bad_request. A bad FILES_S3_PUBLIC_ENDPOINT makes no call: unavailable, with a log line
 * that names only the setting. ok only for a link of the origin of the store (its href). The log
 * line has only the route pattern, never the url.
 */
export async function getHelpdeskFileLink(
  token: string,
  forward: Forward,
  target: { candidateId: string; driveCode: string; slot: string },
): Promise<HelpdeskLinkLoaded> {
  const { candidateId, driveCode, slot } = target;
  if (!CANDIDATE_ID.test(candidateId) || !DRIVE_CODE.test(driveCode) || !SLOT_PATH.test(slot)) {
    return { status: 'bad_request' };
  }
  let storeOrigin: string;
  try {
    storeOrigin = consoleFilesOrigin();
  } catch (error) {
    logUnavailable(forward, HELPDESK_LINK_PATTERN, {
      errorName: error instanceof Error ? error.name : 'unknown',
      setting: 'FILES_S3_PUBLIC_ENDPOINT',
    });
    return { status: 'unavailable' };
  }
  const path = `/admin/v1/helpdesk/candidates/${candidateId.toLowerCase()}/files/${driveCode}/${slot}/link`;
  let res: Response;
  try {
    res = await fetch(new URL(path, consoleEnv().adminApiUrl), {
      headers: callHeaders(token, forward),
      cache: 'no-store',
      signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
    });
  } catch (error) {
    logUnavailable(forward, HELPDESK_LINK_PATTERN, {
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    return { status: 'unavailable' };
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.status === 200) {
    const url = linkUrlOf(body, storeOrigin);
    if (url !== null) return { status: 'ok', url };
    logUnavailable(forward, HELPDESK_LINK_PATTERN, { status: 200 });
    return { status: 'unavailable' };
  }
  if (res.status === 400) return { status: 'bad_request' };
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status === 403) return { status: 'forbidden' };
  if (res.status === 404) {
    const error = (body as { error?: unknown } | null)?.error;
    const code =
      typeof error === 'string' && LINK_NOT_FOUND.has(error)
        ? (error as 'drive_not_found' | 'slot_not_found' | 'file_not_found')
        : null;
    return { status: 'not_found', code };
  }
  if (res.status === 409) {
    const error = (body as { error?: unknown } | null)?.error;
    if (SCAN_CODES.has(error)) return { status: 'scan', code: error as HelpdeskScanCode };
  }
  // 503 drive_unavailable or storage_unavailable: a known state of the admin group, no log line.
  if (res.status !== 503) logUnavailable(forward, HELPDESK_LINK_PATTERN, { status: res.status });
  return { status: 'unavailable' };
}

// ---- The held applications (R1-68). The console calls only the admin group: the store of
// @prb/holds is not a dependency of the console. ----

// The path of the holds of a drive, or undefined for a drive code that fails the check.
function holdsPath(drive: string): string | undefined {
  return DRIVE_CODE.test(drive) ? `/admin/v1/drives/${drive}/holds` : undefined;
}

export type HoldListLoaded = Loaded<HoldListAnswer> | { status: 'bad_request' };

/**
 * GET /admin/v1/drives/:drive/holds (with the cursor). A drive code that fails the check makes no
 * call and gives not_found. The log line has only the path.
 */
export async function getHolds(
  token: string,
  forward: Forward,
  drive: string,
  cursor: string | null,
): Promise<HoldListLoaded> {
  const path = holdsPath(drive);
  if (path === undefined) return { status: 'not_found' };
  const query = cursor === null ? '' : new URLSearchParams({ cursor }).toString();
  const res = await get(path, query, token, forward);
  if (res?.status === 400) {
    await res.body?.cancel().catch(() => undefined);
    return { status: 'bad_request' };
  }
  return loadedOf<HoldListAnswer>(res, path, forward);
}

/** GET /admin/v1/drives/:drive/holds/:id. A bad drive or ID makes no call and gives not_found. */
export function getHold(
  token: string,
  forward: Forward,
  drive: string,
  id: string,
): Promise<Loaded<HoldAnswer>> {
  const path = holdsPath(drive);
  if (path === undefined || !HOLD_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${path}/${id.toLowerCase()}`, token, forward);
}

/**
 * POST /admin/v1/drives/:drive/holds/:id/decision with only { decision, reason }. A bad drive or
 * ID makes no call and gives { status: 404, body: null }.
 */
export function actHold(
  token: string,
  forward: Forward & { origin: string | null },
  drive: string,
  id: string,
  body: { decision: HoldDecision; reason: string },
): Promise<ActAnswer> {
  const path = holdsPath(drive);
  if (path === undefined || !HOLD_ID.test(id)) {
    return Promise.resolve({ status: 404, body: null });
  }
  return post(`${path}/${id.toLowerCase()}/decision`, token, forward, {
    decision: body.decision,
    reason: body.reason,
  });
}

// ---- The staff accounts (R1-106). ----

const STAFF_PATH = '/admin/v1/staff';

/** GET /admin/v1/staff: all accounts. Each read writes 1 audit event. */
export function getStaffList(token: string, forward: Forward): Promise<Loaded<StaffAccountView[]>> {
  return load(STAFF_PATH, token, forward);
}

/** GET /admin/v1/staff/:id. An id that is not a UUID makes no call and gives not_found. */
export function getStaffAccount(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<StaffDetailAnswer>> {
  if (!STAFF_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${STAFF_PATH}/${id.toLowerCase()}`, token, forward);
}

// The closed map of the actions to the method and the end of the route. A revoke also has the ID
// of the grant at the end.
const STAFF_ROUTE: Readonly<
  Record<StaffAction, { method: 'POST' | 'PUT' | 'DELETE'; end: string }>
> = {
  disable: { method: 'POST', end: 'disable' },
  enable: { method: 'POST', end: 'enable' },
  role: { method: 'PUT', end: 'role' },
  'totp-reset': { method: 'POST', end: 'totp-reset' },
  'login-unlock': { method: 'POST', end: 'login-unlock' },
  grant: { method: 'POST', end: 'permissions' },
  revoke: { method: 'DELETE', end: 'permissions' },
};

/**
 * 1 change of a staff account. The IDs go in lower case: the admin group compares the own ID as a
 * text. A bad ID, an action that is not known, or a revoke with no good grant ID makes no call and
 * gives { status: 404, body: null }.
 */
export function actStaff(
  token: string,
  forward: Forward & { origin: string | null },
  id: string,
  action: StaffAction,
  body: Record<string, string>,
  grantId?: string,
): Promise<ActAnswer> {
  const none = { status: 404, body: null };
  if (!STAFF_ID.test(id) || !Object.hasOwn(STAFF_ROUTE, action)) return Promise.resolve(none);
  const { method, end } = STAFF_ROUTE[action];
  let path = `${STAFF_PATH}/${id.toLowerCase()}/${end}`;
  if (action === 'revoke') {
    if (grantId === undefined || !STAFF_ID.test(grantId)) return Promise.resolve(none);
    path = `${path}/${grantId.toLowerCase()}`;
  }
  return send(method, path, token, forward, body);
}

// ---- The audit log view (R1-28). ----

/** The answers of the audit routes that the pages of a drive list do not have. */
export type AuditLoaded<T> =
  | Exclude<Loaded<T>, { status: 'not_found' }>
  | { status: 'not_found'; code: 'drive_not_found' | 'audit_event_not_found' | null }
  /** field: the parameter that the admin group names, when it names one. */
  | { status: 'bad_request'; field?: string }
  | { status: 'database_unavailable' };

/**
 * 1 item of GET /admin/v1/audit/events. Source event: action, objectType, objectId. Source change
 * (planner decision D8): tableName, operation, rowKey (the raw JSON text, D6) and dbUser.
 */
export interface AuditItem {
  id: string;
  database: string;
  recordedAt: string;
  actorId: string | null;
  actorRole: string | null;
  ip: string | null;
  device: string | null;
  reason: string | null;
  orderNo: string | null;
  requestId: string | null;
  linked: boolean;
  action?: string;
  objectType?: string | null;
  objectId?: string | null;
  tableName?: string;
  operation?: string;
  rowKey?: string | null;
  dbUser?: string;
}

/** The answer of GET /admin/v1/audit/events. */
export interface AuditListAnswer {
  range: { from: string; to: string };
  databases: string[];
  items: AuditItem[];
  nextCursor: string | null;
}

/** The fields of GET /admin/v1/audit/events/:id with no old and new value (rowKey: raw text). */
export type AuditDetailFields = Partial<AuditItem> & {
  seq?: string | null;
  prevHash?: string | null;
  hash?: string | null;
  linkedAt?: string | null;
  txid?: string;
} & Record<string, unknown>;

/** The answer of GET /admin/v1/audit/chains (lead decision Q2). */
// R1-65: the last anchor time of each chain from the run rows of the anchor job; anchorState
// 'stale' when it is more than 2 hours old. R1-43: firstCheckedSeq of the last check (the first
// seq of a windowed check; null for a check without a window).
export interface AuditChainAnswer {
  anchorSource: 'run_table';
  chains: {
    database: string;
    driveCode: string | null;
    table: string;
    lastAnchorAt: string | null;
    anchorState: 'not_recorded' | 'recent' | 'stale';
    lastRunStatus: 'anchored' | 'skipped' | 'unavailable' | 'failed' | 'not_put' | null;
    lastCheck: {
      checkedAt: string;
      status: 'ok' | 'broken' | 'unavailable';
      reason: string | null;
      checkedRows: string | null;
      lastSeq: string | null;
      firstBrokenSeq: string | null;
      firstCheckedSeq: string | null;
    } | null;
  }[];
}

export type AuditExportOpened =
  | {
      status: 'ok';
      contentType: string;
      contentDisposition: string;
      body: ReadableStream<Uint8Array>;
    }
  | { status: 'too_large' }
  | { status: 'bad_request' }
  | { status: 'unauthorized' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'unavailable' };

const AUDIT_PATH = '/admin/v1/audit';
const AUDIT_DB = /^(central|[a-z][a-z0-9_]{0,52})$/;
const AUDIT_ID = /^[1-9]\d{0,18}$/;
const CSV_TYPE = 'text/csv; charset=utf-8';
const CSV_DISPOSITION =
  /^attachment; filename="audit-(changes-)?[a-z0-9_]{1,53}-\d{8}T\d{6}Z-\d{8}T\d{6}Z\.csv"$/;

/** true when the Content-Disposition of the export has the form of the admin group. */
export function exportDispositionOk(value: string): boolean {
  return CSV_DISPOSITION.test(value);
}

function auditHeaders(token: string, forward: Forward): Record<string, string> {
  const headers: Record<string, string> = { cookie: `${STAFF_COOKIE}=${token}` };
  if (forward.userAgent !== undefined) headers['user-agent'] = forward.userAgent;
  if (forward.ip !== undefined) headers['x-forwarded-for'] = forward.ip;
  return headers;
}

function withQuery(path: string, query: URLSearchParams): string {
  const text = query.toString();
  return text === '' ? path : `${path}?${text}`;
}

// The code of an error body { error }, or null.
// The error code and the parameter that an error answer names (null: none).
async function errorBody(res: Response): Promise<{ code: string | null; field: string | null }> {
  const body: unknown = await res.json().catch(() => null);
  if (typeof body !== 'object' || body === null) return { code: null, field: null };
  const { error, field } = body as { error?: unknown; field?: unknown };
  return {
    code: typeof error === 'string' ? error : null,
    field: typeof field === 'string' ? field : null,
  };
}

function logUnavailable(forward: Forward, path: string, detail: Record<string, unknown>): void {
  // The path only: the query has the filter values.
  log({ event: 'admin_api_unavailable', requestId: forward.requestId, path, ...detail });
}

// 1 GET of an audit route. The text of a 200 answer goes to read (null: unavailable).
async function loadAudit<T>(
  path: string,
  query: URLSearchParams,
  token: string,
  forward: Forward,
  read: (text: string) => T | null,
): Promise<AuditLoaded<T>> {
  let res: Response;
  try {
    res = await fetch(new URL(withQuery(path, query), consoleEnv().adminApiUrl), {
      headers: auditHeaders(token, forward),
      cache: 'no-store',
      signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
    });
  } catch (error) {
    logUnavailable(forward, path, { errorName: error instanceof Error ? error.name : 'unknown' });
    return { status: 'unavailable' };
  }
  if (res.status === 200) {
    const value = read(await res.text());
    if (value !== null) return { status: 'ok', value };
    logUnavailable(forward, path, { status: 200, body: 'unreadable' });
    return { status: 'unavailable' };
  }
  const { code, field } = await errorBody(res);
  if (res.status === 400)
    return field === null ? { status: 'bad_request' } : { status: 'bad_request', field };
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status === 403) return { status: 'forbidden' };
  if (res.status === 404) {
    return {
      status: 'not_found',
      code: code === 'drive_not_found' || code === 'audit_event_not_found' ? code : null,
    };
  }
  if (res.status === 503 && code === 'audit_database_unavailable') {
    return { status: 'database_unavailable' };
  }
  logUnavailable(forward, path, { status: res.status });
  return { status: 'unavailable' };
}

// The members of an object text as values (JSON.parse of each member), with the raw texts of the
// keys of `raw` (planner decision D6). null: not an object.
function readObject(
  text: string,
  raw: readonly string[],
): { fields: Record<string, unknown>; raws: Record<string, string | null> } | null {
  const members = objectMembers(text);
  if (members === null) return null;
  const fields: Record<string, unknown> = {};
  const raws: Record<string, string | null> = {};
  for (const member of members) {
    if (raw.includes(member.key)) {
      raws[member.key] = member.raw === 'null' ? null : member.raw;
    } else {
      fields[member.key] = JSON.parse(member.raw) as unknown;
    }
  }
  return { fields, raws };
}

function readList(text: string): AuditListAnswer | null {
  const top = objectMembers(text);
  if (top === null) return null;
  const answer: Record<string, unknown> = {};
  for (const member of top) {
    if (member.key !== 'items') {
      answer[member.key] = JSON.parse(member.raw) as unknown;
      continue;
    }
    const elements = arrayElements(member.raw);
    if (elements === null) return null;
    const items: AuditItem[] = [];
    for (const element of elements) {
      const item = readObject(element, ['rowKey']);
      if (item === null) return null;
      items.push({ ...item.fields, ...item.raws } as unknown as AuditItem);
    }
    answer.items = items;
  }
  if (!Array.isArray(answer.items) || !Array.isArray(answer.databases)) return null;
  return answer as unknown as AuditListAnswer;
}

/** GET /admin/v1/audit/events with the query of auditApiQuery(). */
export function getAuditEvents(
  token: string,
  forward: Forward,
  query: URLSearchParams,
): Promise<AuditLoaded<AuditListAnswer>> {
  return loadAudit(`${AUDIT_PATH}/events`, query, token, forward, readList);
}

/**
 * GET /admin/v1/audit/events/:id. fields: the body with no old and new value; oldJson and newJson:
 * the raw texts of oldValue and newValue (source change: oldRow and newRow), so each digit stays.
 * A db or an id that is not of the form of the admin group makes no call and gives bad_request.
 */
export function getAuditEvent(
  token: string,
  forward: Forward,
  target: { db: string; id: string; source: 'event' | 'change' },
): Promise<
  AuditLoaded<{ fields: AuditDetailFields; oldJson: string | null; newJson: string | null }>
> {
  if (!AUDIT_DB.test(target.db) || !AUDIT_ID.test(target.id)) {
    return Promise.resolve({ status: 'bad_request' });
  }
  const query = new URLSearchParams({ db: target.db });
  if (target.source === 'change') query.set('source', 'change');
  const [oldKey, newKey] =
    target.source === 'change' ? ['oldRow', 'newRow'] : ['oldValue', 'newValue'];
  return loadAudit(`${AUDIT_PATH}/events/${target.id}`, query, token, forward, (text) => {
    const read = readObject(text, [oldKey, newKey, 'rowKey']);
    if (read === null) return null;
    const fields: AuditDetailFields = { ...read.fields };
    if (Object.hasOwn(read.raws, 'rowKey')) fields.rowKey = read.raws.rowKey ?? null;
    return { fields, oldJson: read.raws[oldKey] ?? null, newJson: read.raws[newKey] ?? null };
  });
}

/** GET /admin/v1/audit/chains. */
export function getAuditChains(
  token: string,
  forward: Forward,
): Promise<AuditLoaded<AuditChainAnswer>> {
  return loadAudit(`${AUDIT_PATH}/chains`, new URLSearchParams(), token, forward, (text) => {
    try {
      return JSON.parse(text) as AuditChainAnswer;
    } catch {
      return null;
    }
  });
}

const EXPORT_STATUS: Readonly<Record<number, Exclude<AuditExportOpened['status'], 'ok'>>> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  422: 'too_large',
};

/**
 * GET /admin/v1/audit/export: the answer headers, then the body as a stream. The time limit is for
 * the headers only; `signal` (the request of the browser) aborts the call. ok only for 200 with the
 * Content-Type and the Content-Disposition of the admin group.
 */
export async function openAuditExport(
  token: string,
  forward: Forward,
  query: URLSearchParams,
  signal: AbortSignal,
): Promise<AuditExportOpened> {
  const path = `${AUDIT_PATH}/export`;
  const headersLimit = new AbortController();
  const timer = setTimeout(() => {
    headersLimit.abort();
  }, ADMIN_API_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(new URL(withQuery(path, query), consoleEnv().adminApiUrl), {
      headers: auditHeaders(token, forward),
      cache: 'no-store',
      signal: AbortSignal.any([signal, headersLimit.signal]),
    });
  } catch (error) {
    logUnavailable(forward, path, { errorName: error instanceof Error ? error.name : 'unknown' });
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
  const contentType = res.headers.get('content-type');
  const contentDisposition = res.headers.get('content-disposition');
  if (
    res.status === 200 &&
    res.body !== null &&
    contentType === CSV_TYPE &&
    contentDisposition !== null &&
    exportDispositionOk(contentDisposition)
  ) {
    return { status: 'ok', contentType, contentDisposition, body: res.body };
  }
  await res.body?.cancel().catch(() => undefined);
  const known = EXPORT_STATUS[res.status];
  if (known !== undefined) return { status: known };
  logUnavailable(forward, path, { status: res.status });
  return { status: 'unavailable' };
}

// ---- The download of a full re-check list (R1-55). ----

/** The 2 lists of a re-check that the admin group gives as a CSV file. */
export type RecheckExportList = 'not_eligible' | 'fee_changes';

/** The answers of the download: the audit export answers with no too_large. */
export type RecheckExportOpened = Exclude<AuditExportOpened, { status: 'too_large' }>;

const JSON_TYPE = 'application/json; charset=utf-8';
const RECHECK_DISPOSITION =
  /^attachment; filename="recheck-[a-z][a-z0-9_]{0,52}-v[1-9][0-9]{0,5}-(not-eligible|fee-changes)\.csv"$/;

const RECHECK_STATUS: Readonly<
  Record<number, Exclude<RecheckExportOpened['status'], 'ok' | 'unavailable'>>
> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
};

// 1 GET of a file: the answer headers, then the body as a stream (as openAuditExport). ok only for
// 200 with the Content-Type `type` and a file name that `isName` accepts. A log line has the path
// with no query and the status only.
async function openFile(
  token: string,
  forward: Forward,
  path: string,
  query: URLSearchParams,
  expected: { type: string; isName: (contentDisposition: string) => boolean },
  signal: AbortSignal,
): Promise<RecheckExportOpened> {
  const headersLimit = new AbortController();
  const timer = setTimeout(() => {
    headersLimit.abort();
  }, ADMIN_API_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(new URL(withQuery(path, query), consoleEnv().adminApiUrl), {
      headers: callHeaders(token, forward),
      cache: 'no-store',
      signal: AbortSignal.any([signal, headersLimit.signal]),
    });
  } catch (error) {
    logUnavailable(forward, path, { errorName: error instanceof Error ? error.name : 'unknown' });
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
  const contentType = res.headers.get('content-type');
  const contentDisposition = res.headers.get('content-disposition');
  if (
    res.status === 200 &&
    res.body !== null &&
    contentType === expected.type &&
    contentDisposition !== null &&
    expected.isName(contentDisposition)
  ) {
    return { status: 'ok', contentType, contentDisposition, body: res.body };
  }
  await res.body?.cancel().catch(() => undefined);
  const known = RECHECK_STATUS[res.status];
  if (known !== undefined) return { status: known };
  logUnavailable(forward, path, { status: res.status });
  return { status: 'unavailable' };
}

/**
 * GET /admin/v1/drives/:code/versions/:version/recheck/export?list=<list>: the CSV file. A drive
 * code or a version that fails the check makes no call and gives not_found.
 */
export async function openRecheckExport(
  token: string,
  forward: Forward,
  code: string,
  version: string,
  list: RecheckExportList,
  signal: AbortSignal,
): Promise<RecheckExportOpened> {
  const base = checkedPath(code, version);
  if (base === undefined) return { status: 'not_found' };
  return openFile(
    token,
    forward,
    `${base}/versions/${version}/recheck/export`,
    new URLSearchParams({ list }),
    { type: CSV_TYPE, isName: (text) => RECHECK_DISPOSITION.test(text) },
    signal,
  );
}

// ---- The files of a recorded version for git (R1-108, owner answer Q3). ----

/**
 * GET /admin/v1/drives/:code/versions/:version/files/:name: the file as openRecheckExport. ok only
 * with the exact name of this file.
 */
export async function openVersionFile(
  token: string,
  forward: Forward,
  code: string,
  version: string,
  file: VersionFile,
  signal: AbortSignal,
): Promise<RecheckExportOpened> {
  const base = checkedPath(code, version);
  if (base === undefined) return { status: 'not_found' };
  const disposition = `attachment; filename="${versionFileName(version, file)}"`;
  return openFile(
    token,
    forward,
    `${base}/versions/${version}/files/${file}`,
    new URLSearchParams(),
    { type: JSON_TYPE, isName: (text) => text === disposition },
    signal,
  );
}

// ---- The master data (R1-107): the 5 area lists. The console calls only the admin group. ----

const MASTERS_PATH = '/admin/v1/master-data';

/** The session token and the values of the browser request of a read (a PageCall has them). */
export interface MasterCall {
  token: string;
  forward: Forward;
}

/** The values of a change: also the Origin header of the browser request. */
export interface MasterActCall {
  token: string;
  forward: Forward & { origin: string | null };
}

// The path of a list, or undefined for a name that is not one of the 5 lists.
function masterListPath(list: string): string | undefined {
  const known = masterListOf(list);
  return known === undefined ? undefined : `${MASTERS_PATH}/${known}`;
}

// The path of a row, or undefined for a bad list or a code that fails the pattern of the list.
function masterRowPath(list: string, code: string): string | undefined {
  const known = masterListOf(list);
  if (known === undefined || !MASTER_LIST_META[known].codePattern.test(code)) return undefined;
  return `${MASTERS_PATH}/${known}/${code}`;
}

/** GET /admin/v1/master-data/:list with the filters that are set. The log line has no query. */
export async function getMasterRows(
  list: MasterListKey,
  query: MasterQuery,
  call: MasterCall,
): Promise<Loaded<MasterPageAnswer> | { status: 'bad_request' }> {
  const path = masterListPath(list);
  if (path === undefined) return { status: 'not_found' };
  const res = await get(path, masterQueryText(query), call.token, call.forward);
  if (res?.status === 400) {
    await res.body?.cancel().catch(() => undefined);
    return { status: 'bad_request' };
  }
  return loadedOf<MasterPageAnswer>(res, path, call.forward);
}

/**
 * The rows of a list for a select (planner decision P15): 1 call with limit=100. null: the list has
 * more than 100 rows, so the form has a field for the code.
 */
export async function getMasterOptions(
  list: MasterListKey,
  filter: { active?: true },
  call: MasterCall,
): Promise<Loaded<MasterRow[] | null>> {
  const path = masterListPath(list);
  if (path === undefined) return { status: 'not_found' };
  const query = filter.active === true ? 'limit=100&active=true' : 'limit=100';
  const res = await get(path, query, call.token, call.forward);
  const loaded = await loadedOf<MasterPageAnswer>(res, path, call.forward);
  if (loaded.status !== 'ok') return loaded;
  return { status: 'ok', value: loaded.value.nextCursor === null ? loaded.value.items : null };
}

/** GET /admin/v1/master-data/:list/:code. A bad list or code makes no call and gives not_found. */
export function getMasterRow(
  list: MasterListKey,
  code: string,
  call: MasterCall,
): Promise<Loaded<MasterDetailAnswer>> {
  const path = masterRowPath(list, code);
  if (path === undefined) return Promise.resolve({ status: 'not_found' });
  return load(path, call.token, call.forward);
}

// The path of a change: the list for an add (no code), else the row and the action. Only a police
// station has a commissionerate.
function masterActPath(
  list: MasterListKey,
  code: string | null,
  action: MasterAction,
): string | undefined {
  if (code === null) return action === 'add' ? masterListPath(list) : undefined;
  const row = masterRowPath(list, code);
  if (row === undefined) return undefined;
  switch (action) {
    case 'names':
    case 'active':
      return `${row}/${action}`;
    case 'unit':
      return MASTER_LIST_META[list].hasUnit ? `${row}/unit` : undefined;
    default:
      return undefined;
  }
}

/**
 * 1 POST of a change. The body is the JSON of the given keys. A bad list, code or action makes no
 * call and gives { status: 404, body: null }.
 */
export function actMaster(
  target: { list: MasterListKey; code: string | null; action: MasterAction },
  body: Record<string, string | boolean | null>,
  call: MasterActCall,
): Promise<ActAnswer> {
  const path = masterActPath(target.list, target.code, target.action);
  if (path === undefined) return Promise.resolve({ status: 404, body: null });
  return post(path, call.token, call.forward, body);
}

export type MasterExportOpened =
  | {
      status: 'ok';
      contentType: string;
      contentDisposition: string;
      body: ReadableStream<Uint8Array>;
    }
  /** 409 master_wb_required: the tables have no active row of West Bengal. */
  | { status: 'load_first' }
  | { status: 'unauthorized' }
  | { status: 'forbidden' }
  | { status: 'unavailable' };

const MASTERS_FILE = /^masters-\d{8}T\d{6}Z\.json$/;
const ATTACHMENT = /^attachment; filename="([^"]+)"$/;

/**
 * GET /admin/v1/master-data/export: the answer headers, then the body as a stream (as
 * openAuditExport). ok only for 200 with the Content-Type and the file name of the admin group.
 */
export async function openMasterExport(
  call: MasterCall,
  signal: AbortSignal,
): Promise<MasterExportOpened> {
  const path = `${MASTERS_PATH}/export`;
  const { token, forward } = call;
  const headersLimit = new AbortController();
  const timer = setTimeout(() => {
    headersLimit.abort();
  }, ADMIN_API_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(new URL(path, consoleEnv().adminApiUrl), {
      headers: callHeaders(token, forward),
      cache: 'no-store',
      signal: AbortSignal.any([signal, headersLimit.signal]),
    });
  } catch (error) {
    logUnavailable(forward, path, { errorName: error instanceof Error ? error.name : 'unknown' });
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
  const contentType = res.headers.get('content-type');
  const contentDisposition = res.headers.get('content-disposition');
  const fileName = ATTACHMENT.exec(contentDisposition ?? '')?.[1];
  if (
    res.status === 200 &&
    res.body !== null &&
    contentType === JSON_TYPE &&
    contentDisposition !== null &&
    fileName !== undefined &&
    MASTERS_FILE.test(fileName)
  ) {
    return { status: 'ok', contentType, contentDisposition, body: res.body };
  }
  if (res.status === 409 && (await errorBody(res)).code === 'master_wb_required') {
    return { status: 'load_first' };
  }
  await res.body?.cancel().catch(() => undefined);
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status === 403) return { status: 'forbidden' };
  logUnavailable(forward, path, { status: res.status });
  return { status: 'unavailable' };
}

// ---- The configuration drafts (R1-108). ----

const DRAFTS_PATH = '/admin/v1/drive-drafts';

// The closed map of the actions of a draft to the end of the route. The start has no draft.
const DRAFT_ROUTE: Readonly<Record<Exclude<DraftAction, 'start'>, string>> = {
  names: 'basic',
  dates: 'basic',
  'edit-window': 'basic',
  posts: 'basic',
  fees: 'basic',
  'seat-matrix': 'seat-matrix',
  accept: 'results/accept',
  send: 'send',
  cancel: 'send/cancel',
  'next-version': 'next-version',
  discard: 'discard',
};

/** GET /admin/v1/drive-drafts: the open and the sent drafts. */
export function getDrafts(token: string, forward: Forward): Promise<Loaded<DraftList>> {
  return load(DRAFTS_PATH, token, forward);
}

/** GET /admin/v1/drive-drafts/:id. An id that is not a UUID makes no call and gives not_found. */
export function getDraft(token: string, forward: Forward, id: string): Promise<Loaded<DraftView>> {
  if (!DRAFT_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${DRAFTS_PATH}/${id.toLowerCase()}`, token, forward);
}

/** GET /admin/v1/drive-drafts/:id/check: the check of the present state of the draft. */
export function getDraftCheck(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<DraftCheckView>> {
  if (!DRAFT_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${DRAFTS_PATH}/${id.toLowerCase()}/check`, token, forward);
}

/** GET /admin/v1/drive-drafts/:id/seat-matrix: also a matrix that the check refuses. */
export function getDraftMatrix(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<DraftMatrixView>> {
  if (!DRAFT_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${DRAFTS_PATH}/${id.toLowerCase()}/seat-matrix`, token, forward);
}

/** GET /admin/v1/drive-drafts/:id/results: the changed results of the test candidates. */
export function getDraftResults(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<DraftResultsView>> {
  if (!DRAFT_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${DRAFTS_PATH}/${id.toLowerCase()}/results`, token, forward);
}

/**
 * 1 POST of an action: the start (no id) or a change of a draft. An id that is not a UUID, or an
 * action that does not fit, makes no call and gives { status: 404, body: null }.
 */
export function actDraft(
  target: { id: string | null; action: DraftAction },
  body: JsonBody,
  call: { token: string; forward: Forward & { origin: string | null } },
): Promise<PostAnswer> {
  const { id, action } = target;
  let path: string | undefined;
  if (action === 'start') {
    if (id === null) path = DRAFTS_PATH;
  } else if (id !== null && DRAFT_ID.test(id) && Object.hasOwn(DRAFT_ROUTE, action)) {
    path = `${DRAFTS_PATH}/${id.toLowerCase()}/${DRAFT_ROUTE[action]}`;
  }
  if (path === undefined) return Promise.resolve({ status: 404, body: null });
  return post(path, call.token, call.forward, body);
}
