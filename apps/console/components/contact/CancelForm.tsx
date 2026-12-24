'use client';
// The cancel of a waiting contact change request by a super admin (R1-105): a reason and a
// confirmation (ReasonActionForm).
import type { ReactElement } from 'react';
import {
  FIELD,
  requestHref,
  validateCancel,
  type ContactNoticeKey,
  type ContactOutcome,
} from '../../lib/contact-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { ReasonActionForm } from './ReasonActionForm';

function noticeOf(outcome: ContactOutcome): ContactNoticeKey | undefined {
  if (outcome.kind === 'cancelled') return 'cancelled';
  return outcome.kind === 'error' && outcome.code === 'request_not_open' ? 'not-open' : undefined;
}

export function CancelForm({ id, token }: { id: string; token: string }): ReactElement {
  return (
    <ReasonActionForm
      page={requestHref(id)}
      token={token}
      id="contact-cancel"
      reasonField={FIELD.cancelReason}
      variant="danger"
      texts={{
        heading: CONTACT_TEXT.cancelHeading,
        lead: [CONTACT_TEXT.cancelLead],
        reason: CONTACT_TEXT.cancelReason,
        confirmLegend: CONTACT_TEXT.confirmLegend,
        confirmLabel: CONTACT_TEXT.confirmLabel,
        submit: CONTACT_TEXT.cancel,
        renewed: CONTACT_TEXT.renewedCancel,
        gone: CONTACT_TEXT.requestGone,
      }}
      validate={validateCancel}
      noticeOf={noticeOf}
    />
  );
}
