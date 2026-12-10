// The result of the stored test candidates of a version (R1-29, design §8.4 point 2): 1 row for
// each candidate with the ID, the result, the fee, the fields shown and the documents required.
// The admin group gives the IDs of the fields and of the documents (not their labels): each list
// shows 1 item for each ID, and "None" when it is empty. An entry that does not have the form of a
// runner result shows "Not shown" (the console never shows raw JSON).
import { DataTable, formatNumber } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { VersionView } from '../../lib/admin-api.server';
import { formatFee } from '../../lib/drive-view';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT, wordOf } from '../../lib/messages';
import { LangText } from './VersionTable';

interface CandidateRow {
  id: string;
  result: string;
  fee: string;
  fields: ReactNode;
  documents: ReactNode;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFeeAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// The fee of a runner result: the total of each channel, or the text of the fee code.
function feeText(fee: unknown): string {
  if (!isRecord(fee)) return TEXT.notShown;
  if (typeof fee.code === 'string') return formatFee({ code: fee.code });
  if (!isFeeAmount(fee.online)) return TEXT.notShown;
  const online = formatFee(fee.online);
  return isFeeAmount(fee.esahaj)
    ? DRIVE_TEXT.onlineAndEsahajFee(online, formatFee(fee.esahaj))
    : DRIVE_TEXT.onlineFee(online);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

// A list of IDs of the runner result: 1 list item for each ID (a Bengali value in lang="bn"), or
// "None". A value that is not a list of texts: "Not shown".
function listCell(list: unknown): ReactNode {
  if (!isTextList(list)) return TEXT.notShown;
  if (list.length === 0) return DRIVE_TEXT.none;
  return (
    <ul>
      {list.map((item, index) => (
        // The IDs of 1 list can repeat: the position is the key.
        <li key={index}>
          <LangText text={item} />
        </li>
      ))}
    </ul>
  );
}

function rowOf(result: unknown, index: number): CandidateRow {
  if (!isRecord(result)) {
    return {
      id: DRIVE_TEXT.candidate(index + 1),
      result: TEXT.notShown,
      fee: TEXT.notShown,
      fields: TEXT.notShown,
      documents: TEXT.notShown,
    };
  }
  return {
    id: typeof result.id === 'string' ? result.id : DRIVE_TEXT.candidate(index + 1),
    result: wordOf(DRIVE_WORDS.candidateResult, result.overall, TEXT.notShown),
    fee: feeText(result.fee),
    fields: listCell(result.visibleFields),
    documents: listCell(result.requiredDocuments),
  };
}

/** The summary line of the test candidates. */
export function candidateSummary(report: VersionView['testCandidates']): string {
  if (report.status === 'missing') return DRIVE_TEXT.noCandidates;
  const total = formatNumber(report.total);
  if (report.status === 'passed') {
    return report.total === 1 ? DRIVE_TEXT.oneCandidatePasses : DRIVE_TEXT.candidatesPass(total);
  }
  return DRIVE_TEXT.candidatesFail(formatNumber(report.failed), total);
}

export function TestCandidateTable({
  report,
}: {
  report: VersionView['testCandidates'];
}): ReactElement {
  return (
    <>
      <p>{candidateSummary(report)}</p>
      {report.results.length === 0 ? null : (
        <DataTable
          caption={DRIVE_TEXT.candidatesCaption}
          columns={[
            { key: 'id', label: DRIVE_TEXT.candidateColumn },
            { key: 'result', label: DRIVE_TEXT.resultColumn },
            { key: 'fee', label: DRIVE_TEXT.feeColumn },
            { key: 'fields', label: DRIVE_TEXT.fieldsColumn },
            { key: 'documents', label: DRIVE_TEXT.documentsColumn },
          ]}
          rows={report.results.map((result, index) => ({ ...rowOf(result, index) }))}
        />
      )}
    </>
  );
}
