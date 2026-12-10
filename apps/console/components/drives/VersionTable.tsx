// The versions of 1 drive, highest version first (R1-29, the version list of the drive page). A
// state is a word. A Bengali text (a name of a staff member) is in an element with lang="bn".
import { DataTable } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { PersonView, VersionEntry } from '../../lib/admin-api.server';
import { formatIstDateTime, stateWord } from '../../lib/drive-view';
import { DRIVE_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

/** A text of the API: in an element with lang="bn" when it has a Bengali character. */
export function LangText({ text }: { text: string }): ReactNode {
  return langOf(text) === 'bn' ? <span lang="bn">{text}</span> : text;
}

/** The name of a staff member, or "None" (no step done yet). */
export function PersonName({ person }: { person: PersonView | null }): ReactNode {
  return person === null ? DRIVE_TEXT.none : <LangText text={person.name} />;
}

export function VersionTable({
  code,
  versions,
}: {
  code: string;
  versions: readonly VersionEntry[];
}): ReactElement {
  return (
    <DataTable
      caption={DRIVE_TEXT.versionsCaption}
      columns={[
        { key: 'version', label: DRIVE_TEXT.versionColumn },
        { key: 'state', label: DRIVE_TEXT.stateColumn },
        { key: 'prepared', label: DRIVE_TEXT.preparedByColumn },
        { key: 'decided', label: DRIVE_TEXT.decidedByColumn },
        { key: 'published', label: DRIVE_TEXT.publishedColumn },
      ]}
      rows={versions.map((entry) => ({
        version: (
          <a href={`/drives/${code}/versions/${String(entry.version)}`}>
            {DRIVE_TEXT.viewVersion(entry.version)}
          </a>
        ),
        state: stateWord(entry.state),
        prepared: <PersonName person={entry.preparedBy} />,
        decided: <PersonName person={entry.decidedBy} />,
        published:
          entry.publishedAt === null
            ? DRIVE_TEXT.notPublished
            : formatIstDateTime(entry.publishedAt),
      }))}
    />
  );
}
