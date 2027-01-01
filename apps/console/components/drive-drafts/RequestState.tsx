// The state of the newest send of a draft (R1-108): the time, the wait and the result, each with a
// text of a closed list. A super admin can cancel a request that waits, but not when its version is
// already recorded (R31). The page has no script for the state: the link loads it again. A discarded
// draft has no result to act on.
import { Button, DetailCard, Notice, type NoticeTone } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { requestText, type DraftView, type SendRequest } from '../../lib/draft-view';
import './drive-drafts.css';

const TONES: Readonly<Record<SendRequest['state'], NoticeTone>> = {
  queued: 'info',
  running: 'info',
  recorded: 'success',
  refused: 'danger',
  failed: 'danger',
  cancelled: 'info',
};

export function RequestState({
  draft,
  now,
  cancelToken,
}: {
  draft: Pick<DraftView, 'id' | 'driveCode' | 'state' | 'revision' | 'request'>;
  now: Date;
  /** null: the person cannot cancel. */
  cancelToken: string | null;
}): ReactElement | null {
  const { id, driveCode, state, revision, request } = draft;
  if (request === null || state === 'discarded') return null;
  const page = `/drives/config-drafts/${id}`;
  const { title, texts } = requestText(request, now);
  return (
    <DetailCard headingId="request-heading" title={DRAFT_TEXT.requestHeading}>
      <Notice tone={TONES[request.state]} title={title}>
        {texts.map((text) => (
          <p key={text}>{text}</p>
        ))}
        {request.state === 'recorded' ? (
          <p>
            <a href={`/drives/${driveCode}/versions/${String(request.version)}`}>
              {DRAFT_TEXT.openVersion(request.version)}
            </a>
          </p>
        ) : null}
      </Notice>
      {request.state === 'queued' || request.state === 'running' ? (
        <p>
          <Button variant="secondary" href={page}>
            {DRAFT_TEXT.requestReload}
          </Button>
        </p>
      ) : null}
      {request.state === 'queued' && request.versionStored ? (
        <p>{DRAFT_TEXT.cancelStored(request.version)}</p>
      ) : null}
      {request.state === 'queued' && !request.versionStored && cancelToken !== null ? (
        <form method="post" action={`${page}/act`}>
          <input type="hidden" name="action" value="cancel" />
          <input type="hidden" name="token" value={cancelToken} />
          <input type="hidden" name="revision" value={String(revision)} />
          <input type="hidden" name="requestId" value={request.id} />
          <p>{DRAFT_TEXT.cancelHelp}</p>
          <Button type="submit" variant="secondary">
            {DRAFT_TEXT.cancelButton}
          </Button>
        </form>
      ) : null}
    </DetailCard>
  );
}
