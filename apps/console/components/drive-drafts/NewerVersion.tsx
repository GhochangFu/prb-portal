// A recorded version of the drive that a draft does not contain (R1-108, decision R13). A draft of
// the same drive can get the next version number; a draft from another drive must be discarded. No
// change goes away with no message (§8.4 step 3).
import { Button, Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftView } from '../../lib/draft-view';
import './drive-drafts.css';

export function NewerVersion({
  draft,
  moveToken,
}: {
  draft: DraftView;
  /** null: the person cannot change the draft. */
  moveToken: string | null;
}): ReactElement | null {
  const { id, driveCode, version, state, revision, source, newerVersion: newer } = draft;
  if (newer === null || state === 'discarded') return null;
  const taken = newer >= version;
  // At the end of a record the own version of the draft is there before the state changes.
  if (taken && state !== 'open') return null;
  const drive = `/drives/${driveCode}`;
  if (source.driveCode !== driveCode) {
    return (
      <div className="draft-points">
        <Notice tone="warning">
          <p>{DRAFT_TEXT.newerOther(newer)}</p>
          <p>
            <a href={`${drive}/versions/${String(newer)}`}>{DRAFT_TEXT.openVersion(newer)}</a>
          </p>
        </Notice>
      </div>
    );
  }
  return (
    <div className="draft-points">
      <Notice tone="warning" title={DRAFT_TEXT.newerTitle}>
        <p>{DRAFT_TEXT.newerChanges(source.version, source.version + 1, newer)}</p>
        <p>
          <a href={`${drive}/compare?from=${String(source.version)}&to=${String(newer)}`}>
            {DRAFT_TEXT.compareLink(source.version, newer)}
          </a>
        </p>
        {taken && moveToken !== null ? (
          <form method="post" action={`/drives/config-drafts/${id}/act`}>
            <input type="hidden" name="action" value="next-version" />
            <input type="hidden" name="token" value={moveToken} />
            <input type="hidden" name="revision" value={String(revision)} />
            <p>{DRAFT_TEXT.moveHelp(newer)}</p>
            <Button type="submit" variant="secondary">
              {DRAFT_TEXT.moveButton(newer + 1)}
            </Button>
          </form>
        ) : null}
      </Notice>
    </div>
  );
}
