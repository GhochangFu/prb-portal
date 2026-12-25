// The state of the database of a drive before the send of its draft (R1-108, owner answer Q4): an
// operator makes the database with a command. The page has no button for it, no host name and no
// login name.
import { Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftView } from '../../lib/draft-view';
import './drive-drafts.css';

export function OperatorStep({
  driveCode,
  database,
}: Pick<DraftView, 'driveCode' | 'database'>): ReactElement {
  return (
    <section className="draft-check" aria-labelledby="database-heading">
      <h2 id="database-heading">{DRAFT_TEXT.databaseHeading}</h2>
      {database === 'ready' ? (
        <p>{DRAFT_TEXT.databaseReady}</p>
      ) : (
        <Notice tone="warning">
          {database === 'none' ? (
            <>
              <p>{DRAFT_TEXT.databaseNone}</p>
              <p className="draft-values">
                <code>{DRAFT_TEXT.databaseCommand(driveCode)}</code>
              </p>
              <p>{DRAFT_TEXT.databaseThen}</p>
            </>
          ) : (
            <p>{DRAFT_TEXT.databaseNotReady}</p>
          )}
        </Notice>
      )}
    </section>
  );
}
