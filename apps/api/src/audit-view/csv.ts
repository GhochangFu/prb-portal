// The CSV writer of the audit export (R1-28): the headers and the lines of the events and of the
// changes. The cell rule (the formula rule, then RFC 4180) is in ../common/csv.ts (lead decision
// L5 of R1-55); this file exports its names again, so the imports of R1-28 do not change.
import type { AuditChangeDetail, AuditEventDetail } from '@prb/audit';
import { csvLine } from '../common/csv.js';
import { millisOf } from './shared.js';

export { CSV_BOM, csvCell, csvFileStart, csvLine } from '../common/csv.js';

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

export function eventCsvLine(row: AuditEventDetail, database: string): string {
  return csvLine([
    row.id,
    millisOf(row.recordedAt),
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
    millisOf(row.recordedAt),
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
