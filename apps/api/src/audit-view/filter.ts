// The filter of the audit log view (R1-28, planner decisions D4 and D7): a pure function of the
// raw query (req.query). A bad query gives null, and the route answers 400 bad_request with no
// detail: an unknown key, a value that is not 1 text (an array or an object), or a value outside
// its rule. No file of this folder that is pure imports NestJS or a database.
import {
  ACTOR_ROLES,
  AUDIT_CHANGE_OPERATIONS,
  type ActorRole,
  type AuditChangeOperation,
} from '@prb/audit';
import { decodeAuditCursor, filterDigest, type AuditCursorPosition } from './cursor.js';

export const AUDIT_PAGE_DEFAULT = 50;
export const AUDIT_PAGE_MAX = 200;
export const AUDIT_RANGE_DEFAULT_MS = 86_400_000; // 24 h
export const AUDIT_RANGE_MAX_MS = 2_678_400_000; // 31 days
export const AUDIT_EXPORT_MAX_ROWS = 100_000;
export const AUDIT_DB_PATTERN = /^(central|[a-z][a-z0-9_]{0,52})$/;

export type AuditSource = 'event' | 'change';

export interface AuditViewFilter {
  source: AuditSource;
  db: string; // 'central' or a drive code (the form only; not yet resolved)
  from: Date;
  to: Date;
  actorId: string | null;
  actorRole: ActorRole | null;
  action: string | null; // source event
  objectType: string | null; // source event
  objectId: string | null; // source event, only with objectType
  tableName: string | null; // source change
  operation: AuditChangeOperation | null; // source change
  rowId: string | null; // source change, only with tableName
}

export interface AuditListQuery {
  filter: AuditViewFilter;
  limit: number;
  position: AuditCursorPosition | null; // the decoded cursor (null: the first page)
}

const TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;
const ACTOR_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;
const ACTION_PATTERN = /^[a-z0-9_.]{1,100}$/;
const OBJECT_TYPE_PATTERN = /^[a-z_]{1,64}$/;
const TABLE_NAME_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;
const LIMIT_PATTERN = /^[1-9]\d{0,2}$/;
const EVENT_ID_PATTERN = /^[1-9]\d{0,18}$/;
// eslint-disable-next-line no-control-regex -- the rule refuses each control character
const CONTROL = /[\u0000-\u001f\u007f]/;
const MAX_EVENT_ID = 9223372036854775807n;
const FREE_TEXT_MAX = 200;
// 0001-01-01T00:00:00.000Z: PostgreSQL has no year 0, so an earlier time is refused (R1-28 gate).
const MIN_TIME_MS = -62_135_596_800_000;
// 9999-12-31T23:59:59.999Z: a later time has an expanded year that PostgreSQL does not read
// (R1-28 gate run 3).
const MAX_TIME_MS = 253_402_300_799_999;

const FILTER_KEYS = [
  'source',
  'db',
  'from',
  'to',
  'actorId',
  'actorRole',
  'action',
  'objectType',
  'objectId',
  'tableName',
  'operation',
  'rowId',
] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

// The texts of the query, or null when the query is not a plain object of texts with only the
// allowed keys.
function textsOf(query: unknown, allowed: readonly string[]): Map<string, string> | null {
  if (typeof query !== 'object' || query === null || Array.isArray(query)) return null;
  const texts = new Map<string, string>();
  for (const key of Object.keys(query)) {
    if (!allowed.includes(key)) return null;
    const value: unknown = (query as Record<string, unknown>)[key];
    if (typeof value !== 'string') return null;
    texts.set(key, value);
  }
  return texts;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function daysIn(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return month === 2 && leap ? 29 : (MONTH_DAYS[month - 1] ?? 0);
}

// The time of a text of the rule, or null. A real calendar time with an offset, not before
// 0001-01-01T00:00Z after the offset.
function parseTime(text: string): Date | null {
  const match = TIME_PATTERN.exec(text);
  if (match === null) return null;
  const [, y, mo, d, h, mi, s, ms, zone] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = s === undefined ? 0 : Number(s);
  const millis = ms === undefined ? 0 : Number(ms.padEnd(3, '0'));
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  let offsetMinutes = 0;
  if (zone !== undefined && zone !== 'Z') {
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 14 || offsetMinute > 59) return null;
    offsetMinutes = (offsetHour * 60 + offsetMinute) * (zone.startsWith('-') ? -1 : 1);
  }
  // setUTCFullYear: Date.UTC reads the years 0 to 99 as 1900 to 1999.
  const time = new Date(0);
  time.setUTCFullYear(year, month - 1, day);
  time.setUTCHours(hour, minute, second, millis);
  const utc = time.getTime() - offsetMinutes * 60_000;
  return utc < MIN_TIME_MS || utc > MAX_TIME_MS ? null : new Date(utc);
}

// NFC, then 1 to 200 code points with no control character, or null.
function freeText(text: string): string | null {
  const nfc = text.normalize('NFC');
  const length = Array.from(nfc).length;
  if (length < 1 || length > FREE_TEXT_MAX || CONTROL.test(nfc)) return null;
  return nfc;
}

function isActorRole(value: string): value is ActorRole {
  return (ACTOR_ROLES as readonly string[]).includes(value);
}

// The filter of the texts, or null.
function parseFilter(texts: Map<string, string>, now: Date): AuditViewFilter | null {
  const get = (key: FilterKey): string | undefined => texts.get(key);
  const sourceText = get('source') ?? 'event';
  if (sourceText !== 'event' && sourceText !== 'change') return null;
  const source: AuditSource = sourceText;
  const eventKeys = (['action', 'objectType', 'objectId'] as const).some(
    (key) => get(key) !== undefined,
  );
  const changeKeys = (['tableName', 'operation', 'rowId'] as const).some(
    (key) => get(key) !== undefined,
  );
  if ((source === 'event' && changeKeys) || (source === 'change' && eventKeys)) return null;

  const db = get('db') ?? 'central';
  if (!AUDIT_DB_PATTERN.test(db)) return null;

  const fromText = get('from');
  const toText = get('to');
  let from: Date;
  let to: Date;
  if (fromText === undefined && toText === undefined) {
    to = new Date(now.getTime());
    from = new Date(now.getTime() - AUDIT_RANGE_DEFAULT_MS);
  } else {
    if (fromText === undefined || toText === undefined) return null;
    const parsedFrom = parseTime(fromText);
    const parsedTo = parseTime(toText);
    if (parsedFrom === null || parsedTo === null) return null;
    from = parsedFrom;
    to = parsedTo;
    if (from.getTime() >= to.getTime()) return null;
    if (to.getTime() - from.getTime() > AUDIT_RANGE_MAX_MS) return null;
  }

  const actorId = get('actorId') ?? null;
  if (actorId !== null && !ACTOR_ID_PATTERN.test(actorId)) return null;
  const roleText = get('actorRole');
  if (roleText !== undefined && !isActorRole(roleText)) return null;
  const actorRole = roleText ?? null;

  const action = get('action') ?? null;
  if (action !== null && !ACTION_PATTERN.test(action)) return null;
  const objectType = get('objectType') ?? null;
  if (objectType !== null && !OBJECT_TYPE_PATTERN.test(objectType)) return null;
  const objectIdText = get('objectId');
  if (objectIdText !== undefined && objectType === null) return null;
  const objectId = objectIdText === undefined ? null : freeText(objectIdText);
  if (objectIdText !== undefined && objectId === null) return null;

  const tableName = get('tableName') ?? null;
  if (tableName !== null && !TABLE_NAME_PATTERN.test(tableName)) return null;
  const operationText = get('operation') ?? null;
  const operation =
    operationText === null
      ? null
      : (AUDIT_CHANGE_OPERATIONS.find((one) => one === operationText) ?? null);
  if (operationText !== null && operation === null) return null;
  const rowIdText = get('rowId');
  if (rowIdText !== undefined && tableName === null) return null;
  const rowId = rowIdText === undefined ? null : freeText(rowIdText);
  if (rowIdText !== undefined && rowId === null) return null;

  return {
    source,
    db,
    from,
    to,
    actorId,
    actorRole,
    action,
    objectType,
    objectId,
    tableName,
    operation,
    rowId,
  };
}

// The list query: the filter, limit (1 to 200, default 50) and the position of the cursor (a
// cursor of this filter; checked and decoded once, here).
export function parseListQuery(query: unknown, now: Date): AuditListQuery | null {
  const texts = textsOf(query, [...FILTER_KEYS, 'limit', 'cursor']);
  if (texts === null) return null;
  const filter = parseFilter(texts, now);
  if (filter === null) return null;
  const limitText = texts.get('limit');
  let limit = AUDIT_PAGE_DEFAULT;
  if (limitText !== undefined) {
    if (!LIMIT_PATTERN.test(limitText)) return null;
    limit = Number(limitText);
    if (limit > AUDIT_PAGE_MAX) return null;
  }
  const cursor = texts.get('cursor');
  if (cursor === undefined) return { filter, limit, position: null };
  const position = decodeAuditCursor(cursor, filterDigest(filter));
  return position === null ? null : { filter, limit, position };
}

// The export query: the filter only (no limit, no cursor).
export function parseExportQuery(query: unknown, now: Date): AuditViewFilter | null {
  const texts = textsOf(query, FILTER_KEYS);
  if (texts === null) return null;
  return parseFilter(texts, now);
}

// The detail query: only source and db.
export function parseDetailQuery(query: unknown): { source: AuditSource; db: string } | null {
  const texts = textsOf(query, ['source', 'db']);
  if (texts === null) return null;
  const source = texts.get('source') ?? 'event';
  if (source !== 'event' && source !== 'change') return null;
  const db = texts.get('db') ?? 'central';
  if (!AUDIT_DB_PATTERN.test(db)) return null;
  return { source, db };
}

// The text of an id from 1 to 9223372036854775807 with no leading zero, or null.
export function parseEventId(value: string): string | null {
  if (!EVENT_ID_PATTERN.test(value)) return null;
  return BigInt(value) <= MAX_EVENT_ID ? value : null;
}

// F of the audit event: db, from, to (toISOString), source (only for source change), then each
// given text filter. No cursor and no limit.
export function filterRecord(filter: AuditViewFilter): Record<string, string> {
  const record: Record<string, string> = {
    db: filter.db,
    from: filter.from.toISOString(),
    to: filter.to.toISOString(),
  };
  if (filter.source === 'change') record.source = 'change';
  const texts: [string, string | null][] =
    filter.source === 'change'
      ? [
          ['actorId', filter.actorId],
          ['actorRole', filter.actorRole],
          ['tableName', filter.tableName],
          ['operation', filter.operation],
          ['rowId', filter.rowId],
        ]
      : [
          ['actorId', filter.actorId],
          ['actorRole', filter.actorRole],
          ['action', filter.action],
          ['objectType', filter.objectType],
          ['objectId', filter.objectId],
        ];
  for (const [key, value] of texts) if (value !== null) record[key] = value;
  return record;
}

// YYYYMMDDTHHMMSSZ (the milliseconds are cut).
function compactTime(time: Date): string {
  return `${time.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
}

// 'audit-central-20261208T060000Z-20261208T100000Z.csv'; 'audit-changes-…' for source change.
export function exportFileName(filter: AuditViewFilter): string {
  const prefix = filter.source === 'change' ? 'audit-changes' : 'audit';
  return `${prefix}-${filter.db}-${compactTime(filter.from)}-${compactTime(filter.to)}.csv`;
}
