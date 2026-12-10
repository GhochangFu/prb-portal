'use client';
// The notice of a drive configuration page after an action (R1-29): the text in an element with
// role="status" and tabindex="-1", which takes the focus after the load. The text comes only from
// the closed list of the notices (DriveNotice), never from the query text.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import { actionMessage, type DriveNotice } from '../../lib/drive-view';
import { TEXT } from '../../lib/messages';

const TEXTS: Readonly<Record<Exclude<DriveNotice, 'in_progress'>, string>> = {
  prepared: TEXT.noticePrepared,
  approved: TEXT.noticeApproved,
  refused: TEXT.noticeRefused,
  published: TEXT.noticePublished,
  awaiting_recheck: TEXT.noticeAwaitingRecheck,
  recheck_approved: TEXT.noticeRecheckApproved,
  recheck_refused: TEXT.noticeRecheckRefused,
  changed: TEXT.versionChanged,
  not_newer: TEXT.notNewer,
  own_version: TEXT.ownVersion,
  reason_required: TEXT.reasonRequired,
  reason_too_long: TEXT.reasonTooLong,
  approval_reason_too_long: TEXT.reasonTooLong,
  recheck_stale: TEXT.recheckStale,
  candidates_missing: TEXT.candidatesMissing,
  candidates_failed: TEXT.candidatesFailed,
  not_ready: TEXT.driveNotReady,
  unreadable: TEXT.versionUnreadable,
};

// The notices of a completed action.
const DONE: readonly DriveNotice[] = [
  'prepared',
  'approved',
  'refused',
  'published',
  'awaiting_recheck',
  'recheck_approved',
  'recheck_refused',
];

function textOf(notice: DriveNotice, version: number | undefined): string {
  if (notice === 'in_progress') {
    return actionMessage({ status: 409, error: 'version_in_progress', version });
  }
  return TEXTS[notice];
}

export function StatusMessage({
  notice,
  version,
}: {
  notice: DriveNotice;
  version?: number | undefined;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [notice]);
  return (
    <div role="status" tabIndex={-1} ref={box}>
      <Notice tone={DONE.includes(notice) ? 'success' : 'warning'}>
        {textOf(notice, version)}
      </Notice>
    </div>
  );
}
