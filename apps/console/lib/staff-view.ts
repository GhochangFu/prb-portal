// The pure functions of the staff account pages (R1-106, design §10 and §11.2): the links, the
// permissions to choose from, the check before a call, the filter and the search of the list, the
// actions that a page offers, and the outcome of an answer of the admin group. The admin group
// checks each value and each permission again: these functions only decide what the page shows and
// when it calls the admin group. No 'server-only': the client components use these functions.
import {
  GRANT_ROLES,
  PERMISSIONS,
  STAFF_ROLES,
  checkGrant,
  isStaffRole,
  type GrantScope,
  type PermissionCode,
  type StaffRole,
} from '@prb/staff/catalogue';
import { formatIst } from './audit-view';
import { reasonError } from './drive-view';
import type { ActAnswer } from './hold-view';
import { wordOf } from './messages';
import { langOf, roleLabel } from './navigation';
import { PERMISSION_TEXT, STAFF_TEXT } from './staff-text';

export const STAFF_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const STAFF_ACTIONS = [
  'disable',
  'enable',
  'role',
  'totp-reset',
  'login-unlock',
  'grant',
  'revoke',
] as const;
export type StaffAction = (typeof STAFF_ACTIONS)[number];

export interface StaffGrantView {
  grantId: string;
  code: string;
  driveCode: string | null;
  boardCode: string | null;
  venueCode: string | null;
}

/** 1 account of GET /admin/v1/staff. */
export interface StaffAccountView {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  totpEnabled: boolean;
  passwordMustChange: boolean;
  firstPasswordExpiresAt: string | null;
  permissions: StaffGrantView[];
}

/** The answer of GET /admin/v1/staff/:id. */
export type StaffDetailAnswer = StaffAccountView & {
  loginLock: { lockedSeconds: number; failures: number };
  /** The open contact change requests of the account: a disable ends them (R1-115). */
  openContactRequests: number;
};

type Params = Record<string, string | string[] | undefined>;

// The form of a drive code (DRIVE_CODE of admin-api.server.ts, the rule of the admin group) and of
// a board code or a venue code.
const DRIVE = /^[a-z][a-z0-9_]{0,52}$/;
const PLACE = /^[A-Za-z0-9_-]{1,32}$/;
const STATES = ['active', 'disabled'] as const;
const QUERY_KEYS = ['role', 'state'];

// The 1 value of a key: '' and no value are null; a key given 2 times is an error (undefined).
function single(params: Params, key: string): string | null | undefined {
  const value = params[key];
  if (Array.isArray(value)) return undefined;
  return value === undefined || value === '' ? null : value;
}

function oneOf<T extends string>(list: readonly T[], value: string): T | undefined {
  return list.find((known) => known === value);
}

export function isStaffAction(value: string): value is StaffAction {
  return oneOf(STAFF_ACTIONS, value) !== undefined;
}

/** The link of 1 account: `/staff/<id in lower case>`. */
export function staffHref(id: string): string {
  return `/staff/${id.toLowerCase()}`;
}

/** The link of a confirmation page, with the permission of a grant or the grant of a revoke. */
export function staffActionHref(
  id: string,
  action: StaffAction,
  query: { code?: string; grant?: string } = {},
): string {
  const values = new URLSearchParams();
  if (query.code !== undefined) values.set('code', query.code);
  if (query.grant !== undefined) values.set('grant', query.grant.toLowerCase());
  const text = values.toString();
  return `${staffHref(id)}/${action}${text === '' ? '' : `?${text}`}`;
}

// ---- The permissions. ----

/** The plain text of a permission. A code with no text shows the code: the page still works. */
export function permissionText(code: string): string {
  return wordOf(PERMISSION_TEXT, code, code);
}

// 1 scope of each kind. checkGrant() decides with them which permission and which scope field a
// page offers: no second copy of the catalogue rules here.
const NO_SCOPE: GrantScope = { driveCode: null, boardCode: null, venueCode: null };
const PROBES = {
  all: NO_SCOPE,
  drive: { ...NO_SCOPE, driveCode: 'd' },
  board: { ...NO_SCOPE, driveCode: 'd', boardCode: 'b' },
  venue: { ...NO_SCOPE, driveCode: 'd', venueCode: 'v' },
} as const satisfies Record<string, GrantScope>;

/** The permissions that a grant can give to the role, in the order of the catalogue. */
export function grantableCodes(role: string): PermissionCode[] {
  if (!isStaffRole(role)) return [];
  return (Object.keys(PERMISSIONS) as PermissionCode[]).filter((code) =>
    Object.values(PROBES).some((scope) => checkGrant(role, code, scope) === null),
  );
}

export interface ScopeFields {
  drive: boolean;
  board: boolean;
  venue: boolean;
}

/** The scope fields of the grant form of a permission. null: no grant can give the permission. */
export function scopeFields(code: string): ScopeFields | null {
  const accepts = (scope: GrantScope): boolean =>
    GRANT_ROLES.some((role) => checkGrant(role, code, scope) === null);
  const board = accepts(PROBES.board);
  const venue = accepts(PROBES.venue);
  const drive = accepts(PROBES.drive) || board || venue;
  return drive || accepts(PROBES.all) ? { drive, board, venue } : null;
}

/** The scope of a grant in words. */
export function scopeText(
  grant: Pick<StaffGrantView, 'driveCode' | 'boardCode' | 'venueCode'>,
): string {
  const { driveCode, boardCode, venueCode } = grant;
  if (driveCode === null) return STAFF_TEXT.scope.all;
  if (boardCode !== null) return STAFF_TEXT.scope.board(driveCode, boardCode);
  if (venueCode !== null) return STAFF_TEXT.scope.venue(driveCode, venueCode);
  return STAFF_TEXT.scope.drive(driveCode);
}

// ---- The check before a call. ----

export const STAFF_FORM_ERRORS = [
  'reason_required',
  'reason_too_long',
  'role_invalid',
  'drive_required',
  'drive_invalid',
  'drive_unknown',
  'board_invalid',
  'venue_invalid',
  'board_and_venue',
  'scope_invalid',
  'permission_unknown',
  'permission_not_allowed',
] as const;
export type StaffFormError = (typeof STAFF_FORM_ERRORS)[number];

interface StaffFormFields {
  reason: string;
  role: string;
  code: string;
  drive: string;
  board: string;
  venue: string;
}

// The part of the body with the permission and its scope. A value of a field that the permission
// does not have is ignored; an empty field is not in the body.
function grantPart(fields: StaffFormFields): {
  body: Record<string, string>;
  errors: StaffFormError[];
} {
  const known = scopeFields(fields.code);
  if (known === null) return { body: {}, errors: ['permission_unknown'] };
  const drive = known.drive ? fields.drive.trim() : '';
  const board = known.board ? fields.board.trim() : '';
  const venue = known.venue ? fields.venue.trim() : '';
  const errors: StaffFormError[] = [];
  if (known.drive && drive === '') errors.push('drive_required');
  else if (known.drive && !DRIVE.test(drive)) errors.push('drive_invalid');
  const boardOk = board === '' || PLACE.test(board);
  const venueOk = venue === '' || PLACE.test(venue);
  if (!boardOk) errors.push('board_invalid');
  if (!venueOk) errors.push('venue_invalid');
  if (boardOk && venueOk && board !== '' && venue !== '') errors.push('board_and_venue');
  const body: Record<string, string> = { code: fields.code };
  if (drive !== '') body.driveCode = drive;
  if (board !== '') body.boardCode = board;
  if (venue !== '') body.venueCode = venue;
  return { body, errors };
}

/**
 * The body of the call of an action (with the reason as typed), or the errors in the order of the
 * fields: the role, the drive, the board, the venue, the reason. With an error the console makes
 * no call.
 */
export function staffRequest(
  action: StaffAction,
  fields: StaffFormFields,
): { ok: true; body: Record<string, string> } | { ok: false; errors: StaffFormError[] } {
  let part: { body: Record<string, string>; errors: StaffFormError[] } = { body: {}, errors: [] };
  if (action === 'role') {
    part = isStaffRole(fields.role)
      ? { body: { role: fields.role }, errors: [] }
      : { body: {}, errors: ['role_invalid'] };
  } else if (action === 'grant') {
    part = grantPart(fields);
  }
  // A form POST writes a line end as CRLF, FormData in the browser gives LF: 1 count in the 2 checks.
  const reason = fields.reason.replace(/\r\n?/g, '\n');
  const wrong = reasonError(reason);
  const errors = wrong === null ? part.errors : [...part.errors, wrong];
  return errors.length > 0 ? { ok: false, errors } : { ok: true, body: { ...part.body, reason } };
}

// ---- The list. ----

/** The filter of the list: only the keys `role` and `state`, each with a value of its closed list. */
export function staffListQuery(
  params: Params,
): { role: StaffRole | null; state: 'active' | 'disabled' | null } | { error: true } {
  const bad = { error: true } as const;
  if (Object.keys(params).some((key) => !QUERY_KEYS.includes(key))) return bad;
  const roleValue = single(params, 'role');
  const stateValue = single(params, 'state');
  if (roleValue === undefined || stateValue === undefined) return bad;
  const role = roleValue === null ? null : oneOf(STAFF_ROLES, roleValue);
  const state = stateValue === null ? null : oneOf(STATES, stateValue);
  return role === undefined || state === undefined ? bad : { role, state };
}

/** The accounts with the role and the state (null: each one), in the order of the list. */
export function filterStaff<T extends Pick<StaffAccountView, 'role' | 'status'>>(
  accounts: readonly T[],
  query: { role: string | null; state: string | null },
): T[] {
  return accounts.filter(
    (account) =>
      (query.role === null || account.role === query.role) &&
      (query.state === null || account.status === query.state),
  );
}

// NFC: a Bengali vowel sign can have 2 forms of code points.
function searchForm(text: string): string {
  return text.normalize('NFC').trim().toLowerCase();
}

/** The rows with the text in the name or in the e-mail address. The text is not a pattern. */
export function searchStaff<T extends { name: string; email: string }>(
  rows: readonly T[],
  text: string,
): T[] {
  const wanted = searchForm(text);
  return rows.filter(
    (row) => searchForm(row.name).includes(wanted) || searchForm(row.email).includes(wanted),
  );
}

/** The state of the first password. `ended`: the end time is now or before now. */
export function firstPasswordState(
  account: Pick<StaffAccountView, 'firstPasswordExpiresAt'>,
  nowMs: number,
): 'none' | 'pending' | 'ended' {
  if (account.firstPasswordExpiresAt === null) return 'none';
  return Date.parse(account.firstPasswordExpiresAt) > nowMs ? 'pending' : 'ended';
}

/** A super admin that can sign in now: active, and with no first password that ended (L7). */
export function isUsableSuperAdmin(
  account: Pick<StaffAccountView, 'role' | 'status' | 'firstPasswordExpiresAt'>,
  nowMs: number,
): boolean {
  return (
    account.role === 'super_admin' &&
    account.status === 'active' &&
    firstPasswordState(account, nowMs) !== 'ended'
  );
}

export function usableSuperAdmins(accounts: readonly StaffAccountView[], nowMs: number): number {
  return accounts.filter((account) => isUsableSuperAdmin(account, nowMs)).length;
}

/**
 * The warning of the list when fewer than 2 super admins can sign in, else null. `accounts` is the
 * full list, not the filtered list.
 */
export function listWarning(accounts: readonly StaffAccountView[], nowMs: number): string | null {
  const count = usableSuperAdmins(accounts, nowMs);
  return count < 2 ? STAFF_TEXT.fewSuperAdmins(count) : null;
}

export interface StaffRow {
  id: string;
  href: string;
  name: string;
  nameLang: 'bn' | undefined;
  email: string;
  role: string;
  state: string;
  secondFactor: string;
  firstPassword: string;
}

function firstPasswordText(account: StaffAccountView, nowMs: number): string {
  const end = account.firstPasswordExpiresAt;
  if (end === null) return STAFF_TEXT.firstPassword.none;
  return firstPasswordState(account, nowMs) === 'pending'
    ? STAFF_TEXT.firstPassword.pending(formatIst(end))
    : STAFF_TEXT.firstPassword.ended(formatIst(end));
}

/** The rows of the list: each value is a word. */
export function staffRows(accounts: readonly StaffAccountView[], nowMs: number): StaffRow[] {
  return accounts.map((account) => ({
    id: account.id,
    href: staffHref(account.id),
    name: account.name,
    nameLang: langOf(account.name),
    email: account.email,
    role: roleLabel(account.role),
    state: wordOf(STAFF_TEXT.stateWords, account.status, STAFF_TEXT.unknown),
    secondFactor: account.totpEnabled ? STAFF_TEXT.secondFactorOn : STAFF_TEXT.secondFactorOff,
    firstPassword: firstPasswordText(account, nowMs),
  }));
}

// ---- The actions of 1 account. ----

export type StaffWhy =
  | 'own_account'
  | 'last_super_admin'
  | 'grants_exist'
  | 'no_second_factor'
  | 'no_login_lock'
  | 'role_takes_no_grants';

/** `why` null: the page does not show the action at all. */
export type Offer = { offered: true } | { offered: false; why: StaffWhy | null };

const OFFERED: Offer = { offered: true };
const HIDDEN: Offer = { offered: false, why: null };

function refusedFor(why: StaffWhy): Offer {
  return { offered: false, why };
}

/**
 * The actions that the page of an account offers (L6), with the reason for an action that the
 * admin group would refuse. `otherUsableSuperAdmins` does not count the target.
 */
export function staffActions(
  target: StaffDetailAnswer,
  context: { meId: string | undefined; otherUsableSuperAdmins: number; nowMs: number },
): Record<Exclude<StaffAction, 'revoke'>, Offer> {
  // The own ID can be in upper case in a path.
  if (context.meId?.toLowerCase() === target.id.toLowerCase()) {
    const own = refusedFor('own_account');
    return {
      disable: own,
      enable: HIDDEN,
      role: own,
      'totp-reset': own,
      'login-unlock': own,
      grant: own,
    };
  }
  const last =
    context.otherUsableSuperAdmins === 0 && isUsableSuperAdmin(target, context.nowMs)
      ? refusedFor('last_super_admin')
      : OFFERED;
  const { lockedSeconds, failures } = target.loginLock;
  return {
    disable: target.status === 'active' ? last : HIDDEN,
    enable: target.status === 'disabled' ? OFFERED : HIDDEN,
    role: target.permissions.length > 0 ? refusedFor('grants_exist') : last,
    'totp-reset': target.totpEnabled ? OFFERED : refusedFor('no_second_factor'),
    'login-unlock': lockedSeconds > 0 || failures > 0 ? OFFERED : refusedFor('no_login_lock'),
    grant: grantableCodes(target.role).length > 0 ? OFFERED : refusedFor('role_takes_no_grants'),
  };
}

/**
 * The actions that also end sessions, and that the admin group can do again: a 500 can come after
 * the change is saved, before the sessions end. A second send ends them (409 no_change).
 */
export function endsSessionsAgain(action: StaffAction): action is 'disable' | 'totp-reset' {
  return action === 'disable' || action === 'totp-reset';
}

/** The roles of the role select: each role but the present role. */
export function otherRoles(role: string): StaffRole[] {
  return STAFF_ROLES.filter((known) => known !== role);
}

// ---- The outcome of an answer of the admin group. ----

export const STAFF_NOTICES = [
  'disabled',
  'enabled',
  'role-changed',
  'second-factor-reset',
  'login-unlocked',
  'permission-given',
  'permission-removed',
] as const;
export type StaffNoticeKey = (typeof STAFF_NOTICES)[number];

export const STAFF_REFUSALS = [
  'own-account',
  'last-super-admin',
  'grants-exist',
  'role-takes-no-grants',
  'already-disabled',
  'already-enabled',
  'same-role',
  'no-second-factor',
  'no-login-lock',
  'grant-exists',
  'permission-gone',
  'email-taken',
] as const;
export type StaffRefusalKey = (typeof STAFF_REFUSALS)[number];

export type StaffOutcome =
  | { kind: 'notice'; notice: StaffNoticeKey }
  | { kind: 'form-error'; error: StaffFormError }
  | { kind: 'refused'; refusal: StaffRefusalKey }
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed' };

// The success status of each action and its notice.
const SUCCESS: Readonly<Record<StaffAction, { status: number; notice: StaffNoticeKey }>> = {
  disable: { status: 200, notice: 'disabled' },
  enable: { status: 200, notice: 'enabled' },
  role: { status: 200, notice: 'role-changed' },
  'totp-reset': { status: 204, notice: 'second-factor-reset' },
  'login-unlock': { status: 204, notice: 'login-unlocked' },
  grant: { status: 201, notice: 'permission-given' },
  revoke: { status: 204, notice: 'permission-removed' },
};

// 409 no_change: the account already has the wanted state. It is never a success.
const NO_CHANGE: Readonly<Partial<Record<StaffAction, StaffRefusalKey>>> = {
  disable: 'already-disabled',
  enable: 'already-enabled',
  role: 'same-role',
  'totp-reset': 'no-second-factor',
  'login-unlock': 'no-login-lock',
};

const refused = (refusal: StaffRefusalKey): StaffOutcome => ({ kind: 'refused', refusal });
const formError = (error: StaffFormError): StaffOutcome => ({ kind: 'form-error', error });

const CONFLICTS: Readonly<Record<string, StaffOutcome>> = {
  self_change_refused: refused('own-account'),
  last_super_admin: refused('last-super-admin'),
  grants_exist: refused('grants-exist'),
  grant_exists: refused('grant-exists'),
  staff_email_taken: refused('email-taken'),
};

const REFUSED_INPUT: Readonly<Record<string, StaffOutcome>> = {
  reason_required: formError('reason_required'),
  invalid_role: formError('role_invalid'),
  unknown_permission: formError('permission_unknown'),
  permission_not_allowed: formError('permission_not_allowed'),
  scope_not_allowed: formError('scope_invalid'),
  unknown_drive: formError('drive_unknown'),
  role_takes_no_grants: refused('role-takes-no-grants'),
};

function errorCodeOf(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { error } = body as { error?: unknown };
  return typeof error === 'string' ? error : undefined;
}

/**
 * What the console shows after an answer of the admin group to an action. Only the success status
 * of the action gives a notice. An answer that is not known, and no answer, give `failed`.
 */
export function staffOutcome(action: StaffAction, answer: ActAnswer): StaffOutcome {
  const failed: StaffOutcome = { kind: 'failed' };
  if (!('status' in answer)) return failed;
  const { status, body } = answer;
  const success = SUCCESS[action];
  if (status === success.status) return { kind: 'notice', notice: success.notice };
  if (status === 401) return { kind: 'session-ended' };
  if (status === 403) return { kind: 'no-access' };
  const code = errorCodeOf(body);
  // The account is there, but another person removed the permission.
  if (status === 404 && code === 'grant_not_found') return refused('permission-gone');
  if (status === 404) return { kind: 'not-found' };
  if (code === undefined) return failed;
  if (status === 409 && code === 'no_change') {
    const refusal = NO_CHANGE[action];
    return refusal === undefined ? failed : refused(refusal);
  }
  const known = status === 409 ? CONFLICTS : status === 422 ? REFUSED_INPUT : {};
  return Object.hasOwn(known, code) ? (known[code] ?? failed) : failed;
}

/** The notice of the query of an account page: only a key of the closed list, given 1 time. */
export function readStaffNotice(params: Params): StaffNoticeKey | undefined {
  const value = single(params, 'notice');
  return typeof value === 'string' ? oneOf(STAFF_NOTICES, value) : undefined;
}

/** The refusal of the query of an account page: only a key of the closed list, given 1 time. */
export function readStaffRefusal(params: Params): StaffRefusalKey | undefined {
  const value = single(params, 'refusal');
  return typeof value === 'string' ? oneOf(STAFF_REFUSALS, value) : undefined;
}

/**
 * The form errors of the query of a confirmation page: `error` 1 to 4 times, each a different key
 * of the closed list. Another query: [].
 */
export function readStaffFormErrors(params: Params): StaffFormError[] {
  const raw = params.error;
  const values = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  if (values.length > 4 || new Set(values).size !== values.length) return [];
  const errors: StaffFormError[] = [];
  for (const value of values) {
    const error = oneOf(STAFF_FORM_ERRORS, value);
    if (error === undefined) return [];
    errors.push(error);
  }
  return errors;
}
