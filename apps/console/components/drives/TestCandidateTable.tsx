// The result of the stored test candidates of a version (R1-29, design §8.4 point 2): 1 row for
// each candidate with the ID, the result, the fee, the fields shown and the documents required.
// The runner result has the IDs of the fields and of the documents; the admin group also gives the
// labels of the configuration of the version (owner answer Q8). Each list shows 1 item for each ID:
// the English label and the Bengali label (lang="bn"), or the ID when it has no label; "None" when
// the list is empty. An entry that does not have the form of a runner result shows "Not shown"
// (the console never shows raw JSON). A long list folds: the first CANDIDATE_TABLE_FIRST rows are
// in the table, the others in a second table in a details element (it opens with no JavaScript).
import { ConsoleTable, formatNumber } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { LabelMap, VersionView } from '../../lib/admin-api.server';
import { formatFee } from '../../lib/drive-view';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT, wordOf } from '../../lib/messages';
import { LangText } from './VersionTable';

/** The rows of the table before the fold. */
export const CANDIDATE_TABLE_FIRST = 20;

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

// 1 ID of a list: its English and Bengali labels, or the ID (a Bengali value in lang="bn").
function itemOf(id: string, labels: LabelMap): ReactNode {
  // Only an own entry: an ID such as "toString" is not a label.
  const label = Object.hasOwn(labels, id) ? labels[id] : undefined;
  if (label === undefined) return <LangText text={id} />;
  return (
    <>
      {`${label.en} (`}
      <span lang="bn">{label.bn}</span>
      {')'}
    </>
  );
}

// A list of IDs of the runner result: 1 list item for each ID, or "None". A value that is not a
// list of texts: "Not shown".
function listCell(list: unknown, labels: LabelMap): ReactNode {
  if (!isTextList(list)) return TEXT.notShown;
  if (list.length === 0) return DRIVE_TEXT.none;
  return (
    <ul>
      {list.map((item, index) => (
        // The IDs of 1 list can repeat: the position is the key.
        <li key={index}>{itemOf(item, labels)}</li>
      ))}
    </ul>
  );
}

function rowOf(result: unknown, index: number, labels: VersionView['labels']): CandidateRow {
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
    fields: listCell(result.visibleFields, labels.fields),
    documents: listCell(result.requiredDocuments, labels.documents),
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

const COLUMNS = [
  { key: 'id', label: DRIVE_TEXT.candidateColumn },
  { key: 'result', label: DRIVE_TEXT.resultColumn },
  { key: 'fee', label: DRIVE_TEXT.feeColumn },
  { key: 'fields', label: DRIVE_TEXT.fieldsColumn },
  { key: 'documents', label: DRIVE_TEXT.documentsColumn },
] as const;

export function TestCandidateTable({
  report,
  labels,
}: {
  report: VersionView['testCandidates'];
  labels: VersionView['labels'];
}): ReactElement {
  const rows = report.results.map((result, index) => ({ ...rowOf(result, index, labels) }));
  const first = rows.slice(0, CANDIDATE_TABLE_FIRST);
  const rest = rows.slice(CANDIDATE_TABLE_FIRST);
  return (
    <>
      <p>{candidateSummary(report)}</p>
      {first.length === 0 ? null : (
        <ConsoleTable caption={DRIVE_TEXT.candidatesCaption} columns={COLUMNS} rows={first} />
      )}
      {rest.length === 0 ? null : (
        <details>
          <summary>{DRIVE_TEXT.otherCandidates(rest.length, formatNumber(rest.length))}</summary>
          <ConsoleTable
            caption={DRIVE_TEXT.otherCandidatesCaption(
              formatNumber(CANDIDATE_TABLE_FIRST + 1),
              formatNumber(rows.length),
            )}
            columns={COLUMNS}
            rows={rest}
          />
        </details>
      )}
    </>
  );
}
