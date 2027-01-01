// The versions of 1 drive, highest version first (R1-29, the version list of the drive page). A
// state is a word. A Bengali text (a name of a staff member) is in an element with lang="bn". The
// time of the publish request and the time the version went live are 2 columns: a version that
// waits for the re-check approval has a publish request, but it never went live ("None"). A
// superseded version keeps the time it went live; its state word says it is replaced.
import { ConsoleTable, StateBadge } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { PersonView, VersionEntry } from '../../lib/admin-api.server';
import { formatIstDateTime, stateWord } from '../../lib/drive-view';
import { DRIVE_TEXT } from '../../lib/messages';
import { versionTone } from '../../lib/state-tone';
import { langOf } from '../../lib/navigation';

/** A text of the API: in an element with lang="bn" when it has a Bengali character. */
export function LangText({ text }: { text: string }): ReactNode {
  return langOf(text) === 'bn' ? <span lang="bn">{text}</span> : text;
}

/** The name of a staff member, or "None" (no step done yet). */
export function PersonName({ person }: { person: PersonView | null }): ReactNode {
  return person === null ? DRIVE_TEXT.none : <LangText text={person.name} />;
}

/** A time in IST, or "None" (the step is not done). */
export function timeOrNone(at: string | null): string {
  return at === null ? DRIVE_TEXT.none : formatIstDateTime(at);
}

/** The word of the state of a version, with its tone. */
export function VersionState({ state }: { state: string }): ReactElement {
  return <StateBadge tone={versionTone(state)}>{stateWord(state)}</StateBadge>;
}

export function VersionTable({
  code,
  versions,
}: {
  code: string;
  versions: readonly VersionEntry[];
}): ReactElement {
  return (
    <ConsoleTable
      caption={DRIVE_TEXT.versionsCaption}
      columns={[
        { key: 'version', label: DRIVE_TEXT.versionColumn },
        { key: 'state', label: DRIVE_TEXT.stateColumn },
        { key: 'prepared', label: DRIVE_TEXT.preparedByColumn },
        { key: 'decided', label: DRIVE_TEXT.decidedByColumn },
        { key: 'requested', label: DRIVE_TEXT.publishRequestedColumn },
        { key: 'live', label: DRIVE_TEXT.wentLiveColumn },
      ]}
      rows={versions.map((entry) => ({
        version: (
          <a className="rb-console-open" href={`/drives/${code}/versions/${String(entry.version)}`}>
            {DRIVE_TEXT.viewVersion(entry.version)}
          </a>
        ),
        state: <VersionState state={entry.state} />,
        prepared: <PersonName person={entry.preparedBy} />,
        decided: <PersonName person={entry.decidedBy} />,
        requested: timeOrNone(entry.publishedAt),
        live: timeOrNone(entry.liveAt),
      }))}
    />
  );
}
