'use client';
// The lock or the unlock of a candidate account by a super admin (R1-116): a reason and a
// confirmation (ReasonActionForm). The token is of 1 action, so an old page cannot do the other one.
import type { ReactElement } from 'react';
import { FIELD } from '../../lib/contact-view';
import { lockHref, lockNoticeOf, validateLock, type LockAction } from '../../lib/lock-view';
import { CONTACT_TEXT, LOCK_TEXT } from '../../lib/messages';
import { ReasonActionForm } from './ReasonActionForm';

export function LockForm({
  candidateId,
  action,
  token,
}: {
  candidateId: string;
  action: LockAction;
  token: string;
}): ReactElement {
  return (
    <ReasonActionForm
      page={lockHref(candidateId)}
      token={token}
      extra={{ action }}
      id="account-lock-form"
      reasonField={FIELD.reason}
      variant={action === 'lock' ? 'danger' : 'primary'}
      texts={{
        ...LOCK_TEXT[action],
        reason: LOCK_TEXT.reason,
        reasonHint: LOCK_TEXT.reasonHint,
        confirmLegend: LOCK_TEXT.confirmLegend,
        gone: CONTACT_TEXT.candidateGone,
      }}
      validate={(input) => validateLock(action, input)}
      noticeOf={lockNoticeOf}
    />
  );
}
