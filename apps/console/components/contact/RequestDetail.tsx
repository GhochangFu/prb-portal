// 1 contact change request for the super admin (R1-105): the request, the masked contact values,
// the proof and the reason, so that the super admin can check them, and the end of the request.
import { DetailCard, DetailGrid } from '@prb/ui';
import type { ReactElement } from 'react';
import { formatFrom, lostWord, proofWord, type RequestDetailView } from '../../lib/contact-view';
import { formatMaskedMobile, formatTime } from '../../lib/helpdesk-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { StateText } from './StateText';

export function RequestDetail({ request }: { request: RequestDetailView }): ReactElement {
  const T = CONTACT_TEXT;
  const { newMobile, newEmail, endedAt, endedByName, endText } = request;
  return (
    <DetailGrid>
      <DetailCard
        title={T.requestSection}
        rows={[
          { label: T.registrationNo, value: request.registrationNo },
          { label: T.lost, value: lostWord(request.lost) },
          {
            label: T.state,
            value: <StateText state={request.state} endReason={request.endReason} />,
          },
          { label: T.requestedBy, value: request.requestedByName },
          { label: T.requestedAt, value: formatTime(request.requestedAt) },
          { label: T.completableFrom, value: formatFrom(request.completableFrom) },
          { label: T.expiresAt, value: formatTime(request.expiresAt) },
          ...(endedAt === null ? [] : [{ label: T.endedAt, value: formatTime(endedAt) }]),
          ...(endedByName === null ? [] : [{ label: T.endedBy, value: endedByName }]),
          ...(endText === null ? [] : [{ label: T.cancelReason, value: endText }]),
        ]}
      />
      <DetailCard
        title={T.valuesSection}
        rows={[
          // The values at the time of the request.
          { label: T.oldMobile, value: formatMaskedMobile(request.oldMobile) },
          { label: T.oldEmail, value: request.oldEmail === '' ? T.noEmail : request.oldEmail },
          {
            label: T.newMobile,
            value: newMobile === null ? T.noChange : formatMaskedMobile(newMobile),
          },
          { label: T.newEmail, value: newEmail ?? T.noChange },
        ]}
      />
      <DetailCard
        title={T.proofSection}
        rows={[
          { label: T.proofKind, value: proofWord(request.proofKind) },
          { label: T.proofReference, value: request.proofReference },
          { label: T.requestReason, value: request.reason },
        ]}
      />
    </DetailGrid>
  );
}
