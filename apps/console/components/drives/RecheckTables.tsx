// The 2 lists of a re-check of the applications (R1-29, design §8.4 corrigendum point 2): the
// applications that are not eligible now and the fee differences, each with its count, a table or
// "None", and "The first 1000 are shown." when the answer has only a part of the list.
import { DataTable, formatNumber } from '@prb/ui';
import type { ReactElement } from 'react';
import type { RecheckView } from '../../lib/admin-api.server';
import { formatFee, formatFeeDifference } from '../../lib/drive-view';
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
  children,
}: {
  id: string;
  title: string;
  count: number;
  shown: number;
  children: ReactElement;
}): ReactElement {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{DRIVE_TEXT.listHeadingCount(title, formatNumber(count))}</h2>
      {count === 0 ? <p>{DRIVE_TEXT.none}</p> : children}
      {count > shown ? <p>{TEXT.cutList}</p> : null}
    </section>
  );
}

/** The word of the state of a re-check. */
export function recheckStateWord(state: string): string {
  return wordOf(DRIVE_WORDS.recheckState, state, TEXT.stateUnknown);
}

export function RecheckTables({ recheck }: { recheck: RecheckView }): ReactElement {
  return (
    <>
      <Section
        id="recheck-not-eligible"
        title={DRIVE_TEXT.notEligibleHeading}
        count={recheck.notEligibleCount}
        shown={recheck.notEligible.length}
      >
        <DataTable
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
      >
        <DataTable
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
      <p>{DRIVE_TEXT.otherVersionCount(formatNumber(recheck.otherVersionCount))}</p>
    </>
  );
}
