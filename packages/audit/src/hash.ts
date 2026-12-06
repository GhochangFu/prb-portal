// The hash of an audit row (design 14.3): the TypeScript copy of the database function
// audit_row_hash. The canonical text is the jsonb::text of an object with the 19 hash columns of
// the table, as to_jsonb of the row writes them in time zone UTC. It gives the same value as the
// database for the same row.
import { createHash } from 'node:crypto';
import { canonicalJson, JsonNumber, parseLossless, type JsonValue } from './canonical-json.js';

export type AuditTable = 'audit_event' | 'audit_change';
// The columns of one audit row.
export type AuditRow = Record<string, unknown>;

const COMMON_COLUMNS = [
  'id',
  'seq',
  'prev_hash',
  'linked_at',
  'recorded_at',
  'db_user',
  'txid',
  'request_id',
  'actor_id',
  'actor_role',
  'ip',
  'device',
  'reason',
  'order_no',
] as const;

// The hash columns, in the order of audit_row_hash. A column that a later migration adds is not
// a hash column: the hashes of old rows stay correct.
export const AUDIT_EVENT_COLUMNS: readonly string[] = Object.freeze([
  ...COMMON_COLUMNS,
  'action',
  'object_type',
  'object_id',
  'old_value',
  'new_value',
]);
export const AUDIT_CHANGE_COLUMNS: readonly string[] = Object.freeze([
  ...COMMON_COLUMNS,
  'table_name',
  'operation',
  'row_key',
  'old_row',
  'new_row',
]);

const BIGINT_COLUMNS = new Set(['id', 'seq', 'txid']);
const TIME_COLUMNS = new Set(['linked_at', 'recorded_at']);
const JSON_COLUMNS = new Set(['old_value', 'new_value', 'row_key', 'old_row', 'new_row']);

const INT8_MIN = -(2n ** 63n);
const INT8_MAX = 2n ** 63n - 1n;
const INTEGER = /^-?[0-9]+$/;
// A timestamptz in UTC: YYYY-MM-DDTHH:MM:SS[.f] with Z or +00:00, at most 6 fraction digits.
const TIMESTAMP =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{1,6}))?(?:Z|\+00:00)$/;

// The table of a row: the table that the caller gives. Without it, audit_change when the row has
// the key `operation`. A caller that knows the table gives it: a later column named operation of
// audit_event is not a hash column.
function tableOf(row: AuditRow, table: AuditTable | undefined): AuditTable {
  if (table !== undefined) return table;
  return Object.hasOwn(row, 'operation') ? 'audit_change' : 'audit_event';
}

// A bigint column as a JSON number: a string of digits, a safe integer, a bigint or a JsonNumber.
function bigintValue(value: unknown): JsonNumber {
  let text: string;
  if (typeof value === 'bigint') text = value.toString();
  else if (typeof value === 'number' && Number.isSafeInteger(value)) text = String(value);
  else if (typeof value === 'string') text = value;
  else if (value instanceof JsonNumber) text = value.source;
  else throw new TypeError('not a bigint value');
  if (!INTEGER.test(text)) throw new TypeError('not a bigint value');
  const number = BigInt(text);
  if (number < INT8_MIN || number > INT8_MAX) throw new TypeError('not a bigint value');
  return new JsonNumber(number.toString());
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

// A timestamptz as to_jsonb writes it in time zone UTC: YYYY-MM-DDTHH:MM:SS[.ffffff]+00:00, with
// no zeros at the end of the fraction and no fraction when it is 0. Never a Date: a Date has no
// microseconds.
function timeValue(value: unknown): string {
  const parts = typeof value === 'string' ? TIMESTAMP.exec(value) : null;
  if (parts === null) throw new TypeError('not a UTC timestamp text');
  const [year, month, day, hour, minute, second] = parts.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const valid =
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59;
  if (!valid) throw new TypeError('not a UTC timestamp text');
  const fraction = (parts[7] ?? '').replace(/0+$/, '');
  const base = `${parts.slice(1, 4).join('-')}T${parts.slice(4, 7).join(':')}`;
  return `${base}${fraction === '' ? '' : `.${fraction}`}+00:00`;
}

function textValue(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('not a text value');
  return value;
}

// The JSON value of one column of the row. A missing key is null.
function columnValue(row: AuditRow, column: string): JsonValue {
  const value = Object.hasOwn(row, column) ? row[column] : undefined;
  if (value === undefined || value === null) return null;
  if (BIGINT_COLUMNS.has(column)) return bigintValue(value);
  if (TIME_COLUMNS.has(column)) return timeValue(value);
  // canonicalJson checks the value of a JSON column.
  if (JSON_COLUMNS.has(column)) return value as JsonValue;
  return textValue(value);
}

// The object of the hash columns of the row (and `hash` for a line).
function columnsObject(
  row: AuditRow,
  withHash: boolean,
  table: AuditTable | undefined,
): Record<string, JsonValue> {
  const columns =
    tableOf(row, table) === 'audit_change' ? AUDIT_CHANGE_COLUMNS : AUDIT_EVENT_COLUMNS;
  const object: Record<string, JsonValue> = {};
  for (const column of columns) object[column] = columnValue(row, column);
  if (withHash) object.hash = columnValue(row, 'hash');
  return object;
}

// SHA-256 (64 lowercase hexadecimal characters) of the canonical text of the hash columns.
export function auditHash(row: AuditRow, table?: AuditTable): string {
  const text = canonicalJson(columnsObject(row, false, table));
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// One line of a copy: the canonical text of the hash columns and `hash`.
export function auditLine(row: AuditRow, table?: AuditTable): string {
  return canonicalJson(columnsObject(row, true, table));
}

// A line (or a to_jsonb(row)::text) as a row, without loss: each number is a JsonNumber.
export function parseAuditLine(line: string): AuditRow {
  const value = parseLossless(line);
  const isObject =
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof JsonNumber);
  if (!isObject) throw new TypeError('an audit line is a JSON object');
  return value;
}
