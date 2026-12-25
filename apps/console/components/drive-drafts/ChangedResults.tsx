// The test candidates of a draft whose result is not the expected one (R1-108): the ID, the note,
// and the old and the new value of each change, as text. In the accept form each row has a box.
import { DataTable } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { resultChangeText, type DraftResultsView } from '../../lib/draft-view';
import { LangText } from '../drives/VersionTable';
import './drive-drafts.css';

export function ChangedResults({
  changed,
  selectable,
}: {
  changed: NonNullable<DraftResultsView['changed']>;
  /** true: in the accept form. */
  selectable: boolean;
}): ReactElement {
  return (
    <div className="draft-list-text draft-results">
      <DataTable
        caption={DRAFT_TEXT.resultsHeading}
        columns={[
          { key: 'candidate', label: DRAFT_TEXT.candidateColumn },
          { key: 'note', label: DRAFT_TEXT.noteColumn },
          { key: 'changes', label: DRAFT_TEXT.changesColumn },
        ]}
        rows={changed.map(({ id, note, changes }) => ({
          candidate: selectable ? (
            <label className="rb-choice">
              <input type="checkbox" name="id" value={id} />
              <span>{id}</span>
            </label>
          ) : (
            id
          ),
          note: <LangText text={note} />,
          changes: (
            <ul className="draft-points-list">
              {changes.map((change) => {
                const { label, text } = resultChangeText(change);
                return (
                  <li key={change.path}>
                    <strong>{label}</strong>: {text}
                  </li>
                );
              })}
            </ul>
          ),
        }))}
        stackOnPhone
      />
    </div>
  );
}
