// The check of a configuration draft (R1-108): the link that runs it, and the result for 1 revision
// of the draft (decision P9): the errors, the status and the numbers of the test candidates. An
// error of the basic data has a link to its input when the page has the forms. The result is never
// stored: the page reads it again each time (decision P3).
import { Button, ErrorSummary, formatNumber, Notice, ReviewList, type NoticeTone } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftCheckView, PlacedErrors } from '../../lib/draft-view';
import './drive-drafts.css';

export type ShownCheck =
  | { kind: 'none' }
  /** The admin group gave no answer. */
  | { kind: 'unavailable' }
  /** The result is of another revision than the page. */
  | { kind: 'changed' }
  | { kind: 'result'; check: DraftCheckView; errors: PlacedErrors };

const TONES: Readonly<Record<DraftCheckView['status'], NoticeTone>> = {
  passed: 'success',
  failed: 'warning',
  invalid_config: 'danger',
  invalid_file: 'danger',
};

function statusTexts({ status, candidates }: DraftCheckView): string[] {
  if (status === 'passed') return [DRAFT_TEXT.checkPassed];
  if (status !== 'failed') return [DRAFT_TEXT.checkNotRun];
  const { total, failed, gaps } = candidates;
  return [
    ...(failed === 0
      ? []
      : [
          DRAFT_TEXT.checkResultsChanged(formatNumber(failed), formatNumber(total)),
          DRAFT_TEXT.checkAccept,
        ]),
    ...(gaps === 0 ? [] : [DRAFT_TEXT.checkGaps]),
  ];
}

function TextList({ title, texts }: { title: string; texts: readonly string[] }): ReactNode {
  if (texts.length === 0) return null;
  return (
    <Notice tone="danger" title={title}>
      <ul className="draft-points-list">
        {texts.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </Notice>
  );
}

function Result({
  draftPath,
  check,
  errors,
  year,
  editable,
}: {
  draftPath: string;
  check: DraftCheckView;
  errors: PlacedErrors;
  year: string;
  editable: boolean;
}): ReactElement {
  const { status, candidates } = check;
  const ran = status === 'passed' || status === 'failed';
  const basic = errors.fields.map(({ field, label, text }) => ({
    field,
    message: DRAFT_TEXT.errorAt(label, text),
  }));
  return (
    <div className="rb-stack-panels draft-result">
      {editable ? (
        <ErrorSummary errors={basic} />
      ) : (
        <TextList title={DRAFT_TEXT.basicErrors} texts={basic.map(({ message }) => message)} />
      )}
      <TextList title={DRAFT_TEXT.generalErrors} texts={errors.general} />
      <Notice tone={TONES[status]} title={DRAFT_TEXT.checkTitles[status]}>
        {[...statusTexts(check), DRAFT_TEXT.checkRevision(check.revision)].map((text) => (
          <p key={text}>{text}</p>
        ))}
        {status === 'failed' && candidates.failed > 0 ? (
          <p>
            <a href={`${draftPath}/results`}>{DRAFT_TEXT.resultsLink}</a>
          </p>
        ) : null}
      </Notice>
      {check.warnings.map(({ drive, prefix }) => (
        <Notice key={drive} tone="warning">
          {DRAFT_TEXT.samePrefix(drive, `${prefix}${year}`)}
        </Notice>
      ))}
      {ran ? (
        <ReviewList
          title={DRAFT_TEXT.candidatesHeading}
          rows={[
            { label: DRAFT_TEXT.candidatesTotal, value: formatNumber(candidates.total) },
            { label: DRAFT_TEXT.candidatesPassed, value: formatNumber(candidates.passed) },
            { label: DRAFT_TEXT.candidatesFailed, value: formatNumber(candidates.failed) },
            { label: DRAFT_TEXT.candidatesGaps, value: formatNumber(candidates.gaps) },
          ]}
          locked
        />
      ) : null}
    </div>
  );
}

export function CheckResult({
  path,
  draftPath,
  shown,
  opensAt,
  editable,
}: {
  /** The page that shows the check: the draft or the send. */
  path: string;
  /** The page of the draft. */
  draftPath: string;
  shown: ShownCheck;
  /** The opening time of the draft: an application number has the 2 digits of its year. */
  opensAt: string;
  /** true: the page has the forms. */
  editable: boolean;
}): ReactElement {
  return (
    <section className="draft-check" aria-labelledby="check">
      <h2 id="check" tabIndex={-1}>
        {DRAFT_TEXT.checkHeading}
      </h2>
      <p>{DRAFT_TEXT.checkHelp}</p>
      {shown.kind === 'result' ? (
        <Result
          draftPath={draftPath}
          check={shown.check}
          errors={shown.errors}
          year={opensAt.slice(2, 4)}
          editable={editable}
        />
      ) : null}
      {shown.kind === 'changed' ? <Notice tone="warning">{DRAFT_TEXT.checkChanged}</Notice> : null}
      {shown.kind === 'unavailable' ? (
        <Notice tone="warning">{DRAFT_TEXT.checkUnavailable}</Notice>
      ) : null}
      <p>
        {/* After a check the link has no fragment: the same URL with one does not load again. */}
        <Button
          variant="secondary"
          href={shown.kind === 'none' ? `${path}?check=1#check` : `${path}?check=1`}
        >
          {shown.kind === 'none' ? DRAFT_TEXT.checkLink : DRAFT_TEXT.checkAgain}
        </Button>
      </p>
    </section>
  );
}
