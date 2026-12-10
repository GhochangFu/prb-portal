// The versions of 1 drive, highest version first (R1-29, the version list of the drive page). A
// state is a word. A Bengali text (a name of a staff member) is in an element with lang="bn".
import { DataTable } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { PersonView, VersionEntry } from '../../lib/admin-api.server';
import { formatIstDateTime, stateWord } from '../../lib/drive-view';
import { langOf } from '../../lib/navigation';

/** The text of a person that is not set (no step done yet). */
export const NO_PERSON = 'None';

/** A text of the API: in an element with lang="bn" when it has a Bengali character. */
export function LangText({ text }: { text: string }): ReactNode {
  return langOf(text) === 'bn' ? <span lang="bn">{text}</span> : text;
}

/** The name of a staff member, or "None". */
export function PersonName({ person }: { person: PersonView | null }): ReactNode {
  return person === null ? NO_PERSON : <LangText text={person.name} />;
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
      caption="Versions of the configuration"
      columns={[
        { key: 'version', label: 'Version' },
        { key: 'state', label: 'State' },
        { key: 'prepared', label: 'Prepared by' },
        { key: 'decided', label: 'Approved or refused by' },
        { key: 'published', label: 'Published' },
      ]}
      rows={versions.map((entry) => ({
        version: (
          <a href={`/drives/${code}/versions/${String(entry.version)}`}>
            {`View version ${String(entry.version)}`}
          </a>
        ),
        state: stateWord(entry.state),
        prepared: <PersonName person={entry.preparedBy} />,
        decided: <PersonName person={entry.decidedBy} />,
        published:
          entry.publishedAt === null ? 'Not published' : formatIstDateTime(entry.publishedAt),
      }))}
    />
  );
}
