// The result of the stored test candidates of a version (R1-29, design §8.4 point 2): 1 row for
// each candidate with the ID, the result, the fee, the count of the fields shown and the count of
// the documents required. An entry that does not have the form of a runner result shows "Not
// shown" (the console never shows raw JSON).
import { DataTable, formatNumber } from '@prb/ui';
import type { ReactElement } from 'react';
import type { VersionView } from '../../lib/admin-api.server';
import { formatFee } from '../../lib/drive-view';
import { TEXT } from '../../lib/messages';

const RESULT_WORDS: Readonly<Record<string, string>> = {
  eligible: 'Eligible',
  not_eligible: 'Not eligible',
  unknown: 'Not known',
};

interface CandidateRow {
  id: string;
  result: string;
  fee: string;
  fields: string;
  documents: string;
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
  const online = `${formatFee(fee.online)} online`;
  return isFeeAmount(fee.esahaj) ? `${online}, ${formatFee(fee.esahaj)} e-Sahaj` : online;
}

function countText(list: unknown): string {
  return Array.isArray(list) ? formatNumber(list.length) : TEXT.notShown;
}

function rowOf(result: unknown, index: number): CandidateRow {
  if (!isRecord(result)) {
    return {
      id: `Candidate ${String(index + 1)}`,
      result: TEXT.notShown,
      fee: TEXT.notShown,
      fields: TEXT.notShown,
      documents: TEXT.notShown,
    };
  }
  const overall = typeof result.overall === 'string' ? result.overall : '';
  return {
    id: typeof result.id === 'string' ? result.id : `Candidate ${String(index + 1)}`,
    result: Object.hasOwn(RESULT_WORDS, overall)
      ? (RESULT_WORDS[overall] as string)
      : TEXT.notShown,
    fee: feeText(result.fee),
    fields: countText(result.visibleFields),
    documents: countText(result.requiredDocuments),
  };
}

/** The summary line of the test candidates. */
export function candidateSummary(report: VersionView['testCandidates']): string {
  if (report.status === 'missing') return 'This version has no test candidates.';
  const total = formatNumber(report.total);
  if (report.status === 'passed') {
    return report.total === 1
      ? 'The test candidate passes with this version.'
      : `The ${total} test candidates pass with this version.`;
  }
  return `Test candidates that do not pass with this version: ${formatNumber(report.failed)} of ${total}.`;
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
          caption="Results of the test candidates"
          columns={[
            { key: 'id', label: 'Candidate' },
            { key: 'result', label: 'Result' },
            { key: 'fee', label: 'Fee' },
            { key: 'fields', label: 'Fields shown', numeric: true },
            { key: 'documents', label: 'Documents required', numeric: true },
          ]}
          rows={report.results.map((result, index) => ({ ...rowOf(result, index) }))}
        />
      )}
    </>
  );
}
