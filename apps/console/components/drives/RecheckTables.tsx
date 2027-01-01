// The 2 lists of a re-check of the applications (R1-29, design §8.4 corrigendum point 2): the
// applications that are not eligible now and the fee differences, each with its count, a table or
// "None", and "The first 1000 are shown." when the answer has only a part of the list. Under each
// list with a count above 0: a plain link to the download of the full list as a CSV file (R1-55;
// no next/link, so no prefetch of a file).
import { Button, ConsoleTable, DetailCard, formatNumber, Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import type { RecheckExportList, RecheckView } from '../../lib/admin-api.server';
import { formatFee, formatFeeDifference, recheckExportHref } from '../../lib/drive-view';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT, wordOf } from '../../lib/messages';

function rulesText(rules: unknown[]): string {
  const ids = rules.filter((rule): rule is string => typeof rule === 'string');
  return ids.length === 0 ? TEXT.notShown : ids.join(', ');
}

function Section({
  id,
  title,
  count,
  shown,
  download,
  children,
}: {
  id: string;
  title: string;
  count: number;
  shown: number;
  /** The path and the text of the link to the full list. */
  download: { href: string; text: string };
  children: ReactElement;
}): ReactElement {
  return (
    <DetailCard headingId={id} title={DRIVE_TEXT.listHeadingCount(title, formatNumber(count))}>
      {count === 0 ? <p>{DRIVE_TEXT.none}</p> : children}
      {count > shown ? <p>{TEXT.cutList}</p> : null}
      {count > 0 ? (
        <p>
          <Button variant="secondary" href={download.href}>
            {download.text}
          </Button>
        </p>
      ) : null}
    </DetailCard>
  );
}

/** The word of the state of a re-check. */
export function recheckStateWord(state: string): string {
  return wordOf(DRIVE_WORDS.recheckState, state, TEXT.unknown);
}

/**
 * The counts of a list (R1-92). A list from before R1-92 (`total` null) has only the count of the
 * checked applications and of those of another version.
 */
export function RecheckCounts({ recheck }: { recheck: RecheckView }): ReactElement {
  const { total, changedSince } = recheck;
  return (
    <>
      <p>
        {total === null
          ? DRIVE_TEXT.totalUnknown
          : DRIVE_TEXT.applicationsTotal(formatNumber(total))}
      </p>
      <p>{DRIVE_TEXT.applicationsChecked(formatNumber(recheck.checked))}</p>
      {total === null ? null : (
        <>
          <p>{DRIVE_TEXT.comparedWith}</p>
          <p>{DRIVE_TEXT.applicationsCancelled(formatNumber(recheck.cancelled))}</p>
          {recheck.late === 0 ? null : (
            <p>{DRIVE_TEXT.applicationsLate(formatNumber(recheck.late))}</p>
          )}
          <p>
            {changedSince === null
              ? DRIVE_TEXT.changedSinceUnknown
              : DRIVE_TEXT.changedSince(formatNumber(changedSince))}
          </p>
        </>
      )}
      {recheck.undecided === 0 ? null : (
        <Notice tone="warning">{DRIVE_TEXT.undecided(formatNumber(recheck.undecided))}</Notice>
      )}
    </>
  );
}

export function RecheckTables({ recheck }: { recheck: RecheckView }): ReactElement {
  const download = (list: RecheckExportList, text: string): { href: string; text: string } => ({
    href: recheckExportHref(recheck.driveCode, recheck.toVersion, list),
    text,
  });
  return (
    <>
      <Section
        id="recheck-not-eligible"
        title={DRIVE_TEXT.notEligibleHeading}
        count={recheck.notEligibleCount}
        shown={recheck.notEligible.length}
        download={download('not_eligible', DRIVE_TEXT.recheckDownloadNotEligible)}
      >
        <ConsoleTable
          caption={DRIVE_TEXT.notEligibleCaption}
          columns={[
            { key: 'id', label: DRIVE_TEXT.applicationColumn },
            { key: 'status', label: DRIVE_TEXT.statusColumn },
            { key: 'age', label: DRIVE_TEXT.ageColumn },
            { key: 'rules', label: DRIVE_TEXT.rulesColumn },
          ]}
          rows={recheck.notEligible.map((entry) => ({
            id: entry.applicationId,
            status: wordOf(DRIVE_WORDS.applicationStatus, entry.status, TEXT.notShown),
            age: wordOf(DRIVE_WORDS.age, entry.ageResult, TEXT.notShown),
            rules: rulesText(entry.failedRules),
          }))}
        />
      </Section>
      <Section
        id="recheck-fees"
        title={DRIVE_TEXT.feeDifferencesHeading}
        count={recheck.feeChangedCount}
        shown={recheck.feeChanges.length}
        download={download('fee_changes', DRIVE_TEXT.recheckDownloadFeeChanges)}
      >
        <ConsoleTable
          caption={DRIVE_TEXT.feeDifferencesCaption}
          columns={[
            { key: 'id', label: DRIVE_TEXT.applicationColumn },
            { key: 'status', label: DRIVE_TEXT.statusColumn },
            { key: 'channel', label: DRIVE_TEXT.channelColumn },
            { key: 'old', label: DRIVE_TEXT.oldFeeColumn, numeric: true },
            { key: 'new', label: DRIVE_TEXT.newFeeColumn, numeric: true },
            { key: 'difference', label: DRIVE_TEXT.differenceColumn },
          ]}
          rows={recheck.feeChanges.map((entry) => ({
            id: entry.applicationId,
            status: wordOf(DRIVE_WORDS.applicationStatus, entry.status, TEXT.notShown),
            channel: wordOf(DRIVE_WORDS.channel, entry.channel, TEXT.notShown),
            old: formatFee(entry.oldFee),
            new: formatFee(entry.newFee),
            difference: formatFeeDifference(entry.differencePaise),
          }))}
        />
      </Section>
      {recheck.total === null ? (
        <p>{DRIVE_TEXT.otherVersionCount(formatNumber(recheck.otherVersionCount))}</p>
      ) : null}
    </>
  );
}
