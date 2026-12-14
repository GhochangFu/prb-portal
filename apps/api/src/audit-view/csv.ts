// The CSV writer of the audit export (R1-28). First the formula rule (lead decision Q5): a cell
// that starts with = + - @ ＠ ＝ ＋ － , a tab or a carriage return gets a leading '. Then the
// RFC 4180 rule: a cell with , " CR or LF goes into "…" and each " becomes "". Each line ends with
// CRLF. A null value and the empty text give an empty cell.
import type { AuditChangeDetail, AuditEventDetail } from '@prb/audit';

export const CSV_BOM = '﻿';

export const EVENT_CSV_HEADER: readonly string[] = [
  'id',
  'recorded_at',
  'database',
  'actor_id',
  'actor_role',
  'ip',
  'device',
  'action',
  'object_type',
  'object_id',
  'reason',
  'order_no',
  'request_id',
  'old_value',
  'new_value',
];

export const CHANGE_CSV_HEADER: readonly string[] = [
  'id',
  'recorded_at',
  'database',
  'db_user',
  'actor_id',
  'actor_role',
  'ip',
  'device',
  'table_name',
  'operation',
  'row_key',
  'reason',
  'order_no',
  'request_id',
  'old_row',
  'new_row',
];

const FORMULA_START = new Set([
  '=',
  '+',
  '-',
  '@',
  '＠', // ＠
  '＝', // ＝
  '＋', // ＋
  '－', // －
  '\t',
  '\r',
]);
const NEEDS_QUOTES = /[",\r\n]/;

export function csvCell(value: string | null): string {
  if (value === null || value === '') return '';
  const first = String.fromCodePoint(value.codePointAt(0) ?? 0);
  const safe = FORMULA_START.has(first) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function csvLine(cells: readonly (string | null)[]): string {
  return `${cells.map(csvCell).join(',')}\r\n`;
}

// 'YYYY-MM-DDTHH:MM:SS.ffffffZ' to 3 decimals (cut, not rounded) and Z.
function millisecondTime(recordedAt: string): string {
  return `${recordedAt.slice(0, 23)}Z`;
}

export function eventCsvLine(row: AuditEventDetail, database: string): string {
  return csvLine([
    row.id,
    millisecondTime(row.recordedAt),
    database,
    row.actorId,
    row.actorRole,
    row.ip,
    row.device,
    row.action,
    row.objectType,
    row.objectId,
    row.reason,
    row.orderNo,
    row.requestId,
    row.oldValueText,
    row.newValueText,
  ]);
}

export function changeCsvLine(row: AuditChangeDetail, database: string): string {
  return csvLine([
    row.id,
    millisecondTime(row.recordedAt),
    database,
    row.dbUser,
    row.actorId,
    row.actorRole,
    row.ip,
    row.device,
    row.tableName,
    row.operation,
    row.rowKeyText,
    row.reason,
    row.orderNo,
    row.requestId,
    row.oldRowText,
    row.newRowText,
  ]);
}

// The BOM and the header line.
export function csvFileStart(header: readonly string[]): string {
  return `${CSV_BOM}${csvLine(header)}`;
}
