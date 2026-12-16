// The CSV file of a full re-check list (R1-55, lead decision D4): the BOM and the header line of
// each list, 1 line for each entry, and the file name. The text cells use the cell rule of R1-28
// (../common/csv.ts, lead decision L5). The 3 integer columns are plain integer text with no
// leading ' (lead decision L1); a text that is not an integer text gets the full cell rule.
import type { RecheckExportItem, RecheckExportList } from '@prb/drive-config/publish';
import { csvCell, csvFileStart } from '../common/csv.js';

export const NOT_ELIGIBLE_HEADER = [
  'application_id',
  'status',
  'age_result',
  'failed_rules',
] as const;

export const FEE_CHANGES_HEADER = [
  'application_id',
  'status',
  'channel',
  'old_fee_paise',
  'old_fee_code',
  'new_fee_paise',
  'new_fee_code',
  'difference_paise',
] as const;

/** The text of a bigint column. */
const INTEGER_TEXT = /^-?[0-9]{1,19}$/;

function integerCell(value: string | null): string {
  if (value === null) return '';
  return INTEGER_TEXT.test(value) ? value : csvCell(value);
}

/** The BOM and the header line of a list. */
export function recheckCsvStart(list: RecheckExportList): string {
  return csvFileStart(list === 'fee_changes' ? FEE_CHANGES_HEADER : NOT_ELIGIBLE_HEADER);
}

/** 1 line of a list, with CRLF. */
export function recheckCsvLine(list: RecheckExportList, item: RecheckExportItem): string {
  const cells =
    list === 'fee_changes'
      ? [
          csvCell(item.applicationId),
          csvCell(item.status),
          csvCell(item.channel),
          integerCell(item.oldFeePaise),
          csvCell(item.oldFeeCode),
          integerCell(item.newFeePaise),
          csvCell(item.newFeeCode),
          integerCell(item.differencePaise),
        ]
      : [
          csvCell(item.applicationId),
          csvCell(item.status),
          csvCell(item.ageResult),
          csvCell(item.failedRules.join(';')),
        ];
  return `${cells.join(',')}\r\n`;
}

/** The file name: recheck-<driveCode>-v<version>-<not-eligible|fee-changes>.csv. */
export function recheckExportFileName(
  driveCode: string,
  version: number,
  list: RecheckExportList,
): string {
  const kind = list === 'fee_changes' ? 'fee-changes' : 'not-eligible';
  return `recheck-${driveCode}-v${String(version)}-${kind}.csv`;
}
