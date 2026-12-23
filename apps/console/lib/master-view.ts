// The pure functions of the master data pages (R1-107): the 5 area lists, the query of a list, the
// links, the form errors before the call, the outcome of an answer of the admin group to a change,
// and who sees the change controls. The admin group checks each value and each permission again:
// these functions only decide what the page shows and when it calls the admin group. No
// 'server-only': the client forms use these functions. It imports no .server module as a value.
import { allows } from '@prb/staff/catalogue';
import { formatNumber } from '@prb/ui';
import { reasonError } from './drive-view';
import type { ActAnswer } from './hold-view';
import { MASTER_TEXT } from './messages';
import { grantsOf, type MeLike } from './navigation';

export const MASTER_LIST_KEYS = [
  'states',
  'commissionerates',
  'districts',
  'subdivisions',
  'police-stations',
] as const;
export type MasterListKey = (typeof MASTER_LIST_KEYS)[number];

export interface MasterListMeta {
  key: MasterListKey;
  label: string;
  /** The word for 1 row, in lower case ('police station'). */
  rowLabel: string;
  /** The list of the parent of a row, or null. */
  parent: MasterListKey | null;
  /** true when a row can name a commissionerate. */
  hasUnit: boolean;
  codePattern: RegExp;
}

// Copies of STATE_CODE_PATTERN and MASTER_CODE_PATTERN of @prb/profile, which is not a dependency
// of the console (test/master-view.test.ts compares them).
const STATE_CODE = /^IN-[A-Z0-9]{2}$/;
const MASTER_CODE = /^[A-Z0-9]{1,16}$/;

function metaOf(key: MasterListKey, parent: MasterListKey | null = null): MasterListMeta {
  return {
    key,
    label: MASTER_TEXT.lists[key],
    rowLabel: MASTER_TEXT.rows[key],
    parent,
    hasUnit: key === 'police-stations',
    codePattern: key === 'states' ? STATE_CODE : MASTER_CODE,
  };
}

export const MASTER_LIST_META: Readonly<Record<MasterListKey, MasterListMeta>> = {
  states: metaOf('states'),
  commissionerates: metaOf('commissionerates'),
  districts: metaOf('districts'),
  subdivisions: metaOf('subdivisions', 'districts'),
  'police-stations': metaOf('police-stations', 'subdivisions'),
};

function oneOf<T extends string>(list: readonly T[], value: unknown): T | undefined {
  return list.find((known) => known === value);
}

/** The list of a path part, or undefined for a name that is not one of the 5 lists. */
export function masterListOf(value: string): MasterListKey | undefined {
  return oneOf(MASTER_LIST_KEYS, value);
}

// ---- The answers of the admin group. ----

export interface MasterRef {
  code: string;
  nameEn: string;
}

/**
 * 1 row. parent: the district of a subdivision, the subdivision of a police station, else null.
 * district: the district of the subdivision of a police station, else null.
 */
export interface MasterRow {
  list: MasterListKey;
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  version: string;
  parent: MasterRef | null;
  district: MasterRef | null;
  commissionerate: MasterRef | null;
}

export interface MasterCount {
  total: number;
  active: number;
}

/** The answer of GET /admin/v1/master-data/:list. */
export interface MasterPageAnswer {
  items: MasterRow[];
  nextCursor: string | null;
  total: number;
}

/** The answer of GET /admin/v1/master-data/:list/:code. null in `use`: does not apply. */
export interface MasterDetailAnswer {
  row: MasterRow;
  parentInactive: boolean;
  use: {
    profiles: number | null;
    residents: number | null;
    subdivisions: MasterCount | null;
    policeStations: MasterCount | null;
    driveVersions: { driveCode: string; version: number; state: string }[] | null;
  };
  /** Why the row cannot become inactive now (a hint: the admin group checks the change). */
  inactiveBlock: 'master_wb_required' | 'master_in_use' | null;
}

// ---- The query of a list page and the links. ----

type Params = Record<string, string | string[] | undefined>;

export interface MasterQuery {
  q: string;
  parent: string;
  active: '' | 'true' | 'false';
  cursor: string;
}

const SEARCH_MAX = 100;
// The form of a cursor of the admin group.
const CURSOR = /^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/;
const NUL = '\u0000';

/** true when the text has U+0000: PostgreSQL cannot hold it (planner decision P19). */
export function hasNul(text: string): boolean {
  return text.includes(NUL);
}

// The 1 value of a key: '' when there is none; a key given 2 times is an error (undefined).
function single(params: Params, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? undefined : (value ?? '');
}

/**
 * The query of /master-data/:list. An empty value is no filter. An unknown key (`parent` too, for a
 * list with no parent), a key given 2 times or a bad value: { ok: false }.
 */
export function masterQuery(
  list: MasterListKey,
  params: Params,
): { ok: true; query: MasterQuery } | { ok: false } {
  const bad = { ok: false } as const;
  const { parent: parentList } = MASTER_LIST_META[list];
  const keys = ['q', 'active', 'cursor', ...(parentList === null ? [] : ['parent'])];
  if (Object.keys(params).some((key) => !keys.includes(key))) return bad;
  const q = single(params, 'q')?.normalize('NFC');
  const parent = single(params, 'parent');
  const active = oneOf(['', 'true', 'false'] as const, single(params, 'active'));
  const cursor = single(params, 'cursor');
  if (q === undefined || parent === undefined || active === undefined || cursor === undefined) {
    return bad;
  }
  if (hasNul(q) || Array.from(q).length > SEARCH_MAX) return bad;
  if (parent !== '' && !MASTER_CODE.test(parent)) return bad;
  if (cursor !== '' && !CURSOR.test(cursor)) return bad;
  return { ok: true, query: { q, parent, active, cursor } };
}

/** The query text with only the values that are set ('' for none). */
export function masterQueryText(query: MasterQuery): string {
  const params = new URLSearchParams();
  for (const key of ['q', 'parent', 'active', 'cursor'] as const) {
    if (query[key] !== '') params.set(key, query[key]);
  }
  return params.toString();
}

/** The link of a list page with the filters that are set. */
export function masterListHref(list: MasterListKey, query: MasterQuery): string {
  const text = masterQueryText(query);
  return text === '' ? `/master-data/${list}` : `/master-data/${list}?${text}`;
}

/** The link of 1 row: `/master-data/<list>/<code>`. */
export function masterRowHref(list: MasterListKey, code: string): string {
  return `/master-data/${list}/${code}`;
}

// ---- The words of a row. ----

/** A parent, a district or a commissionerate: "name (code)" (planner decision P20). */
export function masterRefText(ref: MasterRef): string {
  return `${ref.nameEn} (${ref.code})`;
}

/** The word for 1 row of the list as a label: 'Police station'. */
export function masterWordOf(list: MasterListKey): string {
  const word = MASTER_TEXT.rows[list];
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}

/** The status of a row as a word. */
export function masterStatusText(active: boolean): string {
  return active ? MASTER_TEXT.active : MASTER_TEXT.inactive;
}

/** "3 police stations", "1 state": a count with the word of the list. */
export function masterCountText(list: MasterListKey, total: number): string {
  const words = total === 1 ? MASTER_TEXT.rows[list] : MASTER_TEXT.lists[list].toLowerCase();
  return `${formatNumber(total)} ${words}`;
}

export interface MasterOption {
  value: string;
  label: string;
}

/** The options of a select (planner decision P15): "name (code)", and "(inactive)" when it is. */
export function masterOptionsOf(rows: readonly MasterRow[]): MasterOption[] {
  return rows.map((row) => ({
    value: row.code,
    label: row.active
      ? masterRefText(row)
      : `${masterRefText(row)} (${MASTER_TEXT.inactive.toLowerCase()})`,
  }));
}

// ---- The change controls and the forms. ----

/**
 * true when the staff member can change the master data (allows() of @prb/staff). A page uses it
 * only to choose its controls.
 */
export function canChangeMasters(me: MeLike | undefined): boolean {
  return me !== undefined && allows(me.role, grantsOf(me), 'master.manage', { kind: 'all' });
}

export type MasterAction = 'add' | 'names' | 'active' | 'unit';
export type MasterFormErrorCode = keyof typeof MASTER_TEXT.formErrors;

/** field: the name of the form field; 'active' is the page "make inactive" itself. */
export interface MasterFormError {
  field: string;
  error: MasterFormErrorCode;
}

// The field of each error, for each form that has the field. name_en_invalid and name_bn_invalid
// come from the check of the console: master_name_invalid of the admin group names no field.
const REASON_ERRORS = { reason_required: 'reason', reason_too_long: 'reason' } as const;
const NAME_ERRORS = {
  master_name_invalid: 'nameEn',
  name_en_invalid: 'nameEn',
  name_bn_invalid: 'nameBn',
} as const;
const UNIT_ERRORS = {
  master_commissionerate_unknown: 'unit',
  master_commissionerate_inactive: 'unit',
} as const;
const ERROR_FIELDS: Readonly<
  Record<MasterAction, Readonly<Partial<Record<MasterFormErrorCode, string>>>>
> = {
  add: {
    master_code_invalid: 'code',
    master_duplicate: 'code',
    master_parent_unknown: 'parent',
    ...UNIT_ERRORS,
    ...NAME_ERRORS,
    ...REASON_ERRORS,
  },
  names: { ...NAME_ERRORS, ...REASON_ERRORS },
  active: { master_in_use: 'active', master_wb_required: 'active', ...REASON_ERRORS },
  unit: { ...UNIT_ERRORS, ...REASON_ERRORS },
};

/** The error of 1 value of the query key `error`: only a code that the form of the action has. */
export function readMasterFormError(
  action: MasterAction,
  value: unknown,
): MasterFormError | undefined {
  const fields = ERROR_FIELDS[action];
  if (typeof value !== 'string' || !Object.hasOwn(fields, value)) return undefined;
  const error = value as MasterFormErrorCode;
  const field = fields[error];
  return field === undefined ? undefined : { field, error };
}

/**
 * The form errors of the query of a page: `form=<action>` and `error` 1 or more times, each a
 * different code of the form. Another query: [].
 */
export function readMasterFormErrors(action: MasterAction, params: Params): MasterFormError[] {
  if (single(params, 'form') !== action) return [];
  const raw = params.error;
  const values = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  if (new Set(values).size !== values.length) return [];
  const errors = values.map((value) => readMasterFormError(action, value));
  return errors.every((error) => error !== undefined) ? errors : [];
}

/** The text of a form error. */
export function masterFormErrorText(error: MasterFormErrorCode): string {
  return MASTER_TEXT.formErrors[error];
}

/** The typed values of the add form with no reason. unit: the commissionerate. */
export interface AddValues {
  code: string;
  parent: string;
  unit: string;
  nameEn: string;
  nameBn: string;
}

const NAME_MAX = 100;
const TYPED_MAX = 200;

/**
 * The values of the add form that the redirect after an error carries (planner decision P16). A
 * typed text (the code, the names) stays when it is wrong, so the person can correct it, with a
 * limit of 200 code points and no U+0000; a parent or a commissionerate must have the form of a
 * code. Each other value is ''.
 */
export function addValuesOf(params: Params): AddValues {
  const typed = (key: string): string => {
    const value = single(params, key) ?? '';
    return hasNul(value) || Array.from(value).length > TYPED_MAX ? '' : value;
  };
  const codeOf = (key: string): string => {
    const value = single(params, key) ?? '';
    return MASTER_CODE.test(value) ? value : '';
  };
  return {
    code: typed('code'),
    parent: codeOf('parent'),
    unit: codeOf('unit'),
    nameEn: typed('nameEn'),
    nameBn: typed('nameBn'),
  };
}

// The name rule of the loader: 1 to 100 code points in NFC, not only white space.
function nameOk(value: string): boolean {
  return value.trim() !== '' && Array.from(value.normalize('NFC')).length <= NAME_MAX;
}

/**
 * The errors of a form before the call, in the order of the fields. Only the fields of the action
 * and of the list count. An empty commissionerate is "none". An empty list: the form can go.
 */
export function masterFormErrors(
  list: MasterListKey,
  action: MasterAction,
  values: AddValues & { reason: string },
): MasterFormErrorCode[] {
  const { parent, hasUnit, codePattern } = MASTER_LIST_META[list];
  const errors: MasterFormErrorCode[] = [];
  if (action === 'add') {
    if (!codePattern.test(values.code)) errors.push('master_code_invalid');
    if (parent !== null && !MASTER_CODE.test(values.parent)) errors.push('master_parent_unknown');
  }
  if (action === 'unit' || (action === 'add' && hasUnit)) {
    if (values.unit !== '' && !MASTER_CODE.test(values.unit)) {
      errors.push('master_commissionerate_unknown');
    }
  }
  if (action === 'add' || action === 'names') {
    if (!nameOk(values.nameEn)) errors.push('name_en_invalid');
    if (!nameOk(values.nameBn)) errors.push('name_bn_invalid');
  }
  const reason = reasonError(values.reason);
  if (reason !== null) errors.push(reason);
  return errors;
}

// ---- The answer of a change. ----

export type MasterNoticeKey = keyof typeof MASTER_TEXT.notices;
const NOTICES = Object.keys(MASTER_TEXT.notices) as MasterNoticeKey[];

export type MasterOutcome =
  | { kind: 'notice'; notice: MasterNoticeKey }
  | ({ kind: 'form-error' } & MasterFormError)
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed'; status: 500 | 503 };

// The statuses of the admin group that is busy (masters_busy) and of a gateway in front of it.
const NO_ANSWER = new Set([502, 503, 504]);

function errorCodeOf(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { error } = body as { error?: unknown };
  return typeof error === 'string' ? error : undefined;
}

// The active value of the row of a good answer { row }, or undefined.
function activeOf(body: unknown): boolean | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { row } = body as { row?: unknown };
  if (typeof row !== 'object' || row === null) return undefined;
  const { active } = row as { active?: unknown };
  return typeof active === 'boolean' ? active : undefined;
}

function doneOf(action: MasterAction, body: unknown): MasterOutcome {
  switch (action) {
    case 'add':
      return { kind: 'notice', notice: 'added' };
    case 'names':
      return { kind: 'notice', notice: 'renamed' };
    case 'unit':
      return { kind: 'notice', notice: 'unit' };
    case 'active': {
      const active = activeOf(body);
      if (active === undefined) return { kind: 'failed', status: 500 };
      return { kind: 'notice', notice: active ? 'active' : 'inactive' };
    }
  }
}

/** What the console shows after an answer of the admin group to a change. */
export function masterOutcome(action: MasterAction, answer: ActAnswer): MasterOutcome {
  if (!('status' in answer)) return { kind: 'failed', status: 503 };
  const { status, body } = answer;
  if (status === 200 || status === 201) return doneOf(action, body);
  if (status === 401) return { kind: 'session-ended' };
  if (status === 403) return { kind: 'no-access' };
  if (status === 404) return { kind: 'not-found' };
  const code = errorCodeOf(body);
  if (status === 409 && code === 'master_changed') return { kind: 'notice', notice: 'changed' };
  if (status === 409 && code === 'no_change') return { kind: 'notice', notice: 'no-change' };
  if (status === 409 || status === 422) {
    const error = readMasterFormError(action, code);
    if (error !== undefined) return { kind: 'form-error', ...error };
    if (code === 'master_wb_required') return { kind: 'notice', notice: 'load-first' };
  }
  return { kind: 'failed', status: NO_ANSWER.has(status) ? 503 : 500 };
}

/** The notice of the query of a page: only a key of the closed list. */
export function readMasterNotice(
  value: unknown,
): { kind: 'notice'; notice: MasterNoticeKey } | undefined {
  const notice = oneOf(NOTICES, value);
  return notice === undefined ? undefined : { kind: 'notice', notice };
}
