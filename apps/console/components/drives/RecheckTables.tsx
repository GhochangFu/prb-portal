// The 2 lists of a re-check of the applications (R1-29, design §8.4 corrigendum point 2): the
// applications that are not eligible now and the fee differences, each with its count, a table or
// "None", and "The first 1000 are shown." when the answer has only a part of the list.
import { DataTable, formatNumber } from '@prb/ui';
import type { ReactElement } from 'react';
import type { RecheckView } from '../../lib/admin-api.server';
import { formatFee, formatFeeDifference } from '../../lib/drive-view';
import { TEXT } from '../../lib/messages';

const STATUS_WORDS: Readonly<Record<string, string>> = {
  draft: 'Draft',
  submitted: 'Submitted',
};

const CHANNEL_WORDS: Readonly<Record<string, string>> = {
  online: 'Online',
  esahaj: 'e-Sahaj',
};

const AGE_WORDS: Readonly<Record<string, string>> = {
  meets: 'Meets the age limit',
  over_age: 'Over the age limit',
  under_age: 'Under the age limit',
  no_band: 'No age limit applies',
  unknown: 'Not known',
};

const RECHECK_STATE_WORDS: Readonly<Record<string, string>> = {
  awaiting_approval: 'Waiting for the approval of a PRB admin',
  approved: 'Approved',
  refused: 'Refused',
  stale: 'Replaced by a new list',
};

function wordOf(words: Readonly<Record<string, string>>, value: unknown): string {
  return typeof value === 'string' && Object.hasOwn(words, value)
    ? (words[value] as string)
    : TEXT.notShown;
}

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
      <h2 id={id}>{`${title} (${formatNumber(count)})`}</h2>
      {count === 0 ? <p>None</p> : children}
      {count > shown ? <p>{TEXT.cutList}</p> : null}
    </section>
  );
}

/** The word of the state of a re-check. */
export function recheckStateWord(state: string): string {
  return Object.hasOwn(RECHECK_STATE_WORDS, state)
    ? (RECHECK_STATE_WORDS[state] as string)
    : TEXT.stateUnknown;
}

export function RecheckTables({ recheck }: { recheck: RecheckView }): ReactElement {
  return (
    <>
      <Section
        id="recheck-not-eligible"
        title="Applications that are not eligible now"
        count={recheck.notEligibleCount}
        shown={recheck.notEligible.length}
      >
        <DataTable
          caption="Applications that are not eligible with the new version"
          columns={[
            { key: 'id', label: 'Application' },
            { key: 'status', label: 'Status' },
            { key: 'age', label: 'Age' },
            { key: 'rules', label: 'Rules not met' },
          ]}
          rows={recheck.notEligible.map((entry) => ({
            id: entry.applicationId,
            status: wordOf(STATUS_WORDS, entry.status),
            age: wordOf(AGE_WORDS, entry.ageResult),
            rules: rulesText(entry.failedRules),
          }))}
        />
      </Section>
      <Section
        id="recheck-fees"
        title="Fee differences"
        count={recheck.feeChangedCount}
        shown={recheck.feeChanges.length}
      >
        <DataTable
          caption="Applications with another fee in the new version"
          columns={[
            { key: 'id', label: 'Application' },
            { key: 'status', label: 'Status' },
            { key: 'channel', label: 'Channel' },
            { key: 'old', label: 'Old fee', numeric: true },
            { key: 'new', label: 'New fee', numeric: true },
            { key: 'difference', label: 'Difference' },
          ]}
          rows={recheck.feeChanges.map((entry) => ({
            id: entry.applicationId,
            status: wordOf(STATUS_WORDS, entry.status),
            channel: wordOf(CHANNEL_WORDS, entry.channel),
            old: formatFee(entry.oldFee),
            new: formatFee(entry.newFee),
            difference: formatFeeDifference(entry.differencePaise),
          }))}
        />
      </Section>
      <p>
        {`Applications of another configuration version (not checked): ${formatNumber(recheck.otherVersionCount)}`}
      </p>
    </>
  );
}
