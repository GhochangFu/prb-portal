// The pure functions of the audit log pages (R1-28, design §14): the export control, the IST times
// of the form, the form validation, the queries of the page URL and of the admin group, the rows of
// the value table, and the words of the labels and the messages. The admin group checks each value
// again: these functions only decide what the page shows and when it calls the admin group. No
// server module, no setting, no database.
import { allows } from '@prb/staff/catalogue';
import { compactJson, jsonKind, objectMembers } from './json-text';
import { AUDIT_TEXT } from './messages';
import { grantsOf, langOf, type MeLike } from './navigation';

/** The 7 values of ACTOR_ROLES of @prb/audit (the console does not import @prb/audit). */
export const AUDIT_ROLES: readonly string[] = [
  'candidate',
  'prb_user',
  'prb_admin',
  'super_admin',
  'vle_operator',
  'anonymous',
  'system',
];

export type AuditSourceValue = 'event' | 'change';

/** The values of the filter form. The times are the values of the datetime-local fields (IST). */
export interface AuditFormValues {
  db: string;
  fromIst: string;
  toIst: string;
  actorId: string;
  actorRole: string;
  action: string;
  objectType: string;
  objectId: string;
  source: AuditSourceValue;
}

/** The known parameters of a console URL. from and to: the texts of the URL (null: none). */
export interface AuditPageQuery {
  values: AuditFormValues;
  from: string | null;
  to: string | null;
  limit: string | null;
  cursor: string | null;
}

export const EMPTY_FORM: AuditFormValues = {
  db: 'central',
  fromIst: '',
  toIst: '',
  actorId: '',
  actorRole: '',
  action: '',
  objectType: '',
  objectId: '',
  source: 'event',
};

const IST_OFFSET_MS = 330 * 60_000;
const RANGE_DEFAULT_MS = 86_400_000;
const RANGE_MAX_MS = 2_678_400_000;
export const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const IST_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
// The time rule of the admin group: a calendar time with seconds and milliseconds optional, and an
// offset.
const QUERY_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;
export const AUDIT_DB = /^(central|[a-z][a-z0-9_]{0,52})$/;
const LIMIT = /^[1-9]\d{0,2}$/;
const CURSOR = /^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/;

// The text fields of the form with their label and their longest length (code points).
const TEXT_FIELDS = [
  ['actorId', AUDIT_TEXT.actorId, 100],
  ['action', AUDIT_TEXT.action, 100],
  ['objectType', AUDIT_TEXT.objectType, 64],
  ['objectId', AUDIT_TEXT.objectId, 200],
] as const;

/** true only when allows() of @prb/staff gives audit.export (a page uses it to show the control). */
export function canExport(me: MeLike): boolean {
  return allows(me.role, grantsOf(me), 'audit.export', { kind: 'all' });
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function validDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (days[month - 1] ?? 0);
}

// The time in ms of an IST input value, or null.
function istInputMs(value: string): number | null {
  const match = IST_INPUT.exec(value);
  if (match === null) return null;
  const [year, month, day, hour, minute, second] = (match.slice(1) as (string | undefined)[]).map(
    (part) => Number(part ?? 0),
  );
  if (year === undefined || month === undefined || day === undefined) return null;
  if (!validDay(year, month, day)) return null;
  if ((hour ?? 0) > 23 || (minute ?? 0) > 59 || (second ?? 0) > 59) return null;
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  utc.setUTCHours(hour ?? 0, minute ?? 0, second ?? 0, 0);
  return utc.getTime() - IST_OFFSET_MS;
}

/** '2026-12-08T15:30' -> '2026-12-08T15:30:00.000+05:30'. null: not a time of the form. */
export function istInputToQuery(value: string): string | null {
  const match = IST_INPUT.exec(value);
  if (match === null || istInputMs(value) === null) return null;
  return `${value.slice(0, 16)}:${match[6] ?? '00'}.000+05:30`;
}

// The time in ms of a query time (the rule of the admin group), or null.
function queryMs(iso: string): number | null {
  const match = QUERY_TIME.exec(iso);
  if (match === null) return null;
  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  if (!validDay(year, month, day) || (hour ?? 0) > 23 || (minute ?? 0) > 59) return null;
  if (Number(match[6] ?? 0) > 59) return null;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : time;
}

// The parts of a time in IST.
function istParts(ms: number): Date {
  return new Date(ms + IST_OFFSET_MS);
}

function inputOf(ms: number): string {
  const d = istParts(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** An ISO time with an offset -> 'YYYY-MM-DDTHH:MM' in IST (the seconds are cut). */
export function queryToIstInput(iso: string): string | null {
  const ms = queryMs(iso);
  return ms === null ? null : inputOf(ms);
}

/** '8 Dec 2026, 12:30:00 IST'. A text that is not a time shows as it is. */
export function formatIst(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = istParts(ms);
  const month = MONTHS[d.getUTCMonth()] ?? '';
  return `${String(d.getUTCDate())} ${month} ${String(d.getUTCFullYear())}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} IST`;
}

/** The default range of the form: the last 24 hours, to the minute. */
export function defaultFormRange(now: Date): { fromIst: string; toIst: string } {
  const to = Math.floor(now.getTime() / 60_000) * 60_000;
  return { fromIst: inputOf(to - RANGE_DEFAULT_MS), toIst: inputOf(to) };
}

function codePoints(text: string): number {
  return Array.from(text).length;
}

/** The errors of the form (the field is the name and the id of the field). [] when it is valid. */
export function validateAuditForm(values: AuditFormValues): { field: string; message: string }[] {
  const errors: { field: string; message: string }[] = [];
  const hasFrom = values.fromIst !== '';
  const hasTo = values.toIst !== '';
  if (hasFrom !== hasTo) {
    errors.push({ field: hasFrom ? 'toIst' : 'fromIst', message: AUDIT_TEXT.bothTimes });
  } else if (hasFrom) {
    const from = istInputMs(values.fromIst);
    const to = istInputMs(values.toIst);
    if (from === null) errors.push({ field: 'fromIst', message: AUDIT_TEXT.badFilter });
    else if (to === null) errors.push({ field: 'toIst', message: AUDIT_TEXT.badFilter });
    else if (from >= to) errors.push({ field: 'fromIst', message: AUDIT_TEXT.startBeforeEnd });
    else if (to - from > RANGE_MAX_MS) {
      errors.push({ field: 'fromIst', message: AUDIT_TEXT.rangeTooLong });
    }
  }
  for (const [field, label, max] of TEXT_FIELDS) {
    if (codePoints(values[field]) > max) {
      errors.push({ field, message: AUDIT_TEXT.tooLong(label, max) });
    }
  }
  if (values.objectId !== '' && values.objectType === '') {
    errors.push({ field: 'objectType', message: AUDIT_TEXT.objectTypeFirst });
  }
  if (!AUDIT_DB.test(values.db)) errors.push({ field: 'db', message: AUDIT_TEXT.badFilter });
  if (values.actorRole !== '' && !AUDIT_ROLES.includes(values.actorRole)) {
    errors.push({ field: 'actorRole', message: AUDIT_TEXT.badFilter });
  }
  return errors;
}

// The text filters in the order of the URL.
const FILTER_KEYS = ['actorId', 'actorRole', 'action', 'objectType', 'objectId'] as const;

/**
 * The query of the console URL of a valid form: only the values that are not empty; from and to
 * with +05:30. The default database and the default source are not in the URL.
 */
export function auditPageQuery(
  values: AuditFormValues,
  extra: { limit?: string; cursor?: string } = {},
): URLSearchParams {
  const query = new URLSearchParams();
  if (values.db !== 'central') query.set('db', values.db);
  const from = istInputToQuery(values.fromIst);
  const to = istInputToQuery(values.toIst);
  if (from !== null && to !== null) {
    query.set('from', from);
    query.set('to', to);
  }
  for (const key of FILTER_KEYS) if (values[key] !== '') query.set(key, values[key]);
  if (values.source !== 'event') query.set('source', values.source);
  if (extra.limit !== undefined) query.set('limit', extra.limit);
  if (extra.cursor !== undefined) query.set('cursor', extra.cursor);
  return query;
}

/**
 * The query of a link of the page (a page of the list, the CSV file): the URL values of the page,
 * with from and to as the URL had them (or the range of the answer), so a cursor stays valid.
 */
export function auditLinkQuery(
  page: AuditPageQuery,
  range: { from: string; to: string } | null,
  extra: { limit?: string | null; cursor?: string | null } = {},
): URLSearchParams {
  const query = new URLSearchParams();
  const { values } = page;
  if (values.db !== 'central') query.set('db', values.db);
  const from = page.from ?? range?.from ?? null;
  const to = page.to ?? range?.to ?? null;
  if (from !== null && to !== null) {
    query.set('from', from);
    query.set('to', to);
  }
  for (const key of FILTER_KEYS) if (values[key] !== '') query.set(key, values[key]);
  if (values.source !== 'event') query.set('source', values.source);
  if (extra.limit != null) query.set('limit', extra.limit);
  if (extra.cursor != null) query.set('cursor', extra.cursor);
  return query;
}

const PAGE_KEYS = [
  'db',
  'from',
  'to',
  'actorId',
  'actorRole',
  'action',
  'objectType',
  'objectId',
  'source',
  'limit',
  'cursor',
] as const;
type PageKey = (typeof PAGE_KEYS)[number];

// The 1 value of each known key (an unknown key is dropped). null: a key with 2 or more values.
function pageTexts(params: URLSearchParams): Map<PageKey, string> | null {
  const texts = new Map<PageKey, string>();
  for (const key of PAGE_KEYS) {
    const all = params.getAll(key);
    if (all.length > 1) return null;
    const [one] = all;
    if (one !== undefined) texts.set(key, one);
  }
  return texts;
}

// The values of the texts. bad: the keys whose value is not valid.
function formOf(texts: Map<PageKey, string>): { page: AuditPageQuery; bad: PageKey[] } {
  const bad: PageKey[] = [];
  const values: AuditFormValues = { ...EMPTY_FORM };
  const db = texts.get('db');
  if (db !== undefined) {
    if (AUDIT_DB.test(db)) values.db = db;
    else bad.push('db');
  }
  let from: string | null = null;
  let to: string | null = null;
  for (const key of ['from', 'to'] as const) {
    const text = texts.get(key);
    if (text === undefined) continue;
    const input = queryToIstInput(text);
    if (input === null) {
      bad.push(key);
      continue;
    }
    if (key === 'from') {
      from = text;
      values.fromIst = input;
    } else {
      to = text;
      values.toIst = input;
    }
  }
  for (const key of FILTER_KEYS) {
    const text = texts.get(key);
    if (text === undefined) continue;
    if (key === 'actorRole' && !AUDIT_ROLES.includes(text)) bad.push(key);
    else values[key] = text;
  }
  const source = texts.get('source');
  if (source === 'change') values.source = 'change';
  else if (source !== undefined && source !== 'event') bad.push('source');
  const limit = texts.get('limit') ?? null;
  if (limit !== null && !LIMIT.test(limit)) bad.push('limit');
  const cursor = texts.get('cursor') ?? null;
  if (cursor !== null && !CURSOR.test(cursor)) bad.push('cursor');
  return { page: { values, from, to, limit, cursor }, bad };
}

/** The known parameters of a console URL (1 value each; each other key is dropped). null: a bad value. */
export function readAuditPageQuery(params: URLSearchParams): AuditPageQuery | null {
  const texts = pageTexts(params);
  if (texts === null) return null;
  const { page, bad } = formOf(texts);
  return bad.length === 0 ? page : null;
}

/** The form values of the valid parameters of a URL (for the form of a bad URL). */
export function validFormValues(params: URLSearchParams): AuditFormValues {
  const texts = new Map<PageKey, string>();
  for (const key of PAGE_KEYS) {
    const value = params.get(key);
    if (value !== null) texts.set(key, value);
  }
  return formOf(texts).page.values;
}

/** A field of the filter form (its name and the id of its control). */
export type AuditFormField = keyof AuditFormValues;

// The field of the form of each key of a console URL (limit and cursor have no field).
const PAGE_KEY_FIELD: Record<PageKey, AuditFormField | null> = {
  db: 'db',
  from: 'fromIst',
  to: 'toIst',
  actorId: 'actorId',
  actorRole: 'actorRole',
  action: 'action',
  objectType: 'objectType',
  objectId: 'objectId',
  source: 'source',
  limit: null,
  cursor: null,
};

/**
 * The field of the first bad key of a console URL, in the order of the form. null: the URL is
 * valid, a key has 2 or more values, or the bad key has no field (limit, cursor).
 */
export function badQueryField(params: URLSearchParams): AuditFormField | null {
  const texts = pageTexts(params);
  if (texts === null) return null;
  const [first] = formOf(texts).bad;
  return first === undefined ? null : PAGE_KEY_FIELD[first];
}

// The field of the form of each parameter of the admin group (D12: source change sends Action as
// operation, Object type as tableName and Object ID as rowId).
const API_PARAM_FIELD = new Map<string, AuditFormField>([
  ['db', 'db'],
  ['from', 'fromIst'],
  ['to', 'toIst'],
  ['actorId', 'actorId'],
  ['actorRole', 'actorRole'],
  ['action', 'action'],
  ['objectType', 'objectType'],
  ['objectId', 'objectId'],
  ['operation', 'action'],
  ['tableName', 'objectType'],
  ['rowId', 'objectId'],
  ['source', 'source'],
]);

/** The field of the form of the parameter that a 400 of the admin group names. null: none. */
export function apiQueryField(name: string | undefined): AuditFormField | null {
  return name === undefined ? null : (API_PARAM_FIELD.get(name) ?? null);
}

/**
 * The errors of a bad filter: for a known field, the summary links to it and the field shows the
 * message; for no known field, 1 general message (it links to the first field) and no field marked.
 */
export function badFilterErrors(field: AuditFormField | null): {
  summary: { field: string; message: string }[];
  form: { field: string; message: string }[];
} {
  if (field === null)
    return { summary: [{ field: 'db', message: AUDIT_TEXT.badFilter }], form: [] };
  const errors = [{ field, message: AUDIT_TEXT.badFilter }];
  return { summary: errors, form: errors };
}

/**
 * The query for the admin group. Source change sends Action as operation, Object type as tableName
 * and Object ID as rowId (planner decision D12).
 */
export function auditApiQuery(page: AuditPageQuery): URLSearchParams {
  const query = new URLSearchParams();
  const { values } = page;
  const change = values.source === 'change';
  if (change) query.set('source', 'change');
  if (values.db !== 'central') query.set('db', values.db);
  if (page.from !== null) query.set('from', page.from);
  if (page.to !== null) query.set('to', page.to);
  if (values.actorId !== '') query.set('actorId', values.actorId);
  if (values.actorRole !== '') query.set('actorRole', values.actorRole);
  const fields: [string, string][] = change
    ? [
        ['operation', values.action],
        ['tableName', values.objectType],
        ['rowId', values.objectId],
      ]
    : [
        ['action', values.action],
        ['objectType', values.objectType],
        ['objectId', values.objectId],
      ];
  for (const [key, value] of fields) if (value !== '') query.set(key, value);
  if (page.limit !== null) query.set('limit', page.limit);
  if (page.cursor !== null) query.set('cursor', page.cursor);
  return query;
}

/** 1 row of the value table. */
export interface ValueRow {
  field: string;
  oldText: string;
  newText: string;
  changed: boolean;
  oldLang?: 'bn';
  newLang?: 'bn';
}

// The marker of a redacted value: an object with exactly the keys redacted (true) and changed (a
// boolean). The value of changed, or null when the raw text is not a marker.
function redactedChanged(raw: string): boolean | null {
  const members = objectMembers(raw);
  if (members?.length !== 2) return null;
  const redacted = members.find((member) => member.key === 'redacted');
  const changed = members.find((member) => member.key === 'changed');
  if (redacted?.raw !== 'true' || changed === undefined) return null;
  if (changed.raw === 'true') return true;
  return changed.raw === 'false' ? false : null;
}

// The text of a member (undefined: the member is absent).
function memberText(raw: string | undefined): string {
  if (raw === undefined) return AUDIT_TEXT.none;
  const kind = jsonKind(raw);
  if (kind === 'null') return AUDIT_TEXT.none;
  if (kind === 'string') return JSON.parse(raw) as string;
  if (kind === 'object') {
    const marker = redactedChanged(raw);
    if (marker !== null) return marker ? AUDIT_TEXT.redactedChanged : AUDIT_TEXT.redacted;
  }
  return compactJson(raw);
}

function rowOf(field: string, oldRaw: string | undefined, newRaw: string | undefined): ValueRow {
  const oldText = memberText(oldRaw);
  const newText = memberText(newRaw);
  const oldCompact = oldRaw === undefined ? 'null' : compactJson(oldRaw);
  const newCompact = newRaw === undefined ? 'null' : compactJson(newRaw);
  const changed =
    oldCompact !== newCompact || (newRaw !== undefined && redactedChanged(newRaw) === true);
  const row: ValueRow = { field, oldText, newText, changed };
  if (langOf(oldText) === 'bn') row.oldLang = 'bn';
  if (langOf(newText) === 'bn') row.newLang = 'bn';
  return row;
}

// The code point order of 2 keys.
function byCodePoint(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
    const diff = (left[i]?.codePointAt(0) ?? 0) - (right[i]?.codePointAt(0) ?? 0);
    if (diff !== 0) return diff;
  }
  return left.length - right.length;
}

/** The rows of the value table of the old value and the new value (JSON texts or null). */
export function valueRows(oldJson: string | null, newJson: string | null): ValueRow[] {
  if (oldJson === null && newJson === null) return [];
  const oldMembers = oldJson === null ? [] : objectMembers(oldJson);
  const newMembers = newJson === null ? [] : objectMembers(newJson);
  if (oldMembers === null || newMembers === null) {
    const oldText = oldJson === null ? AUDIT_TEXT.none : compactJson(oldJson);
    const newText = newJson === null ? AUDIT_TEXT.none : compactJson(newJson);
    const row: ValueRow = {
      field: AUDIT_TEXT.value,
      oldText,
      newText,
      changed: oldText !== newText,
    };
    if (langOf(oldText) === 'bn') row.oldLang = 'bn';
    if (langOf(newText) === 'bn') row.newLang = 'bn';
    return [row];
  }
  const oldMap = new Map(oldMembers.map((member) => [member.key, member.raw]));
  const newMap = new Map(newMembers.map((member) => [member.key, member.raw]));
  const keys = [...new Set([...oldMap.keys(), ...newMap.keys()])].sort(byCodePoint);
  return keys.map((key) => rowOf(key, oldMap.get(key), newMap.get(key)));
}

const ROLE_WORDS: Readonly<Record<string, string>> = {
  candidate: 'Candidate',
  prb_user: 'PRB user',
  prb_admin: 'PRB admin',
  super_admin: 'Super admin',
  vle_operator: 'VLE operator',
  anonymous: 'No login',
  system: 'System',
};

/** The word of an actor role; an unknown role shows its text; null shows "None". */
export function actorRoleLabel(role: string | null): string {
  if (role === null) return AUDIT_TEXT.none;
  return Object.hasOwn(ROLE_WORDS, role) ? (ROLE_WORDS[role] as string) : role;
}

const CHAIN_WORDS: Readonly<Record<string, string>> = {
  ok: 'OK',
  broken: 'Broken',
  unavailable: 'Not reachable',
};

/** The word of a chain status; null (no check) gives "No data". */
export function chainStatusLabel(status: string | null): string {
  if (status === null) return AUDIT_TEXT.noData;
  return Object.hasOwn(CHAIN_WORDS, status) ? (CHAIN_WORDS[status] as string) : status;
}

/** 'central' -> 'Central'; a drive code stays. */
export function databaseLabel(db: string): string {
  return db === 'central' ? AUDIT_TEXT.central : db;
}

export type AuditMessage = { kind: 'heading'; text: string } | { kind: 'text'; text: string };

/** The message of an answer of the admin group. No message has the code of the answer. */
export function auditMessage(status: number, code: string | null, db: string): AuditMessage {
  if (status === 400) return { kind: 'text', text: AUDIT_TEXT.badFilter };
  if (status === 404 && code === 'drive_not_found') {
    return { kind: 'heading', text: AUDIT_TEXT.driveNotFound };
  }
  if (status === 404 && code === 'audit_event_not_found') {
    return { kind: 'heading', text: AUDIT_TEXT.eventNotFound };
  }
  if (status === 422 && code === 'export_too_large') {
    return { kind: 'text', text: AUDIT_TEXT.exportTooLarge };
  }
  if (status === 503 && code === 'audit_database_unavailable') {
    return { kind: 'text', text: AUDIT_TEXT.driveUnavailable(db) };
  }
  return { kind: 'text', text: AUDIT_TEXT.cannotShow };
}

/** The text of a query for a URL. A ':' stays as it is (the times read '…%2B05:30'). */
export function queryText(query: URLSearchParams): string {
  return query.toString().replace(/%3A/gi, ':');
}

export type AuditNoticeKey = 'export-too-large' | 'export-failed';

/** The notice of the query value `notice` of the list page, or undefined. */
export function auditNoticeOf(value: string | string[] | undefined): AuditNoticeKey | undefined {
  return value === 'export-too-large' || value === 'export-failed' ? value : undefined;
}
