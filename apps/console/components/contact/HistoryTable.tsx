// The contact change requests of 1 candidate (R1-105, ruling R8), the newest first, also a request
// that the candidate refused. The candidate page of the contact changes and the helpdesk detail show
// it. It has no contact value, and no link: a helpdesk user cannot open a request.
import { DataTable } from '@prb/ui';
import type { ReactElement } from 'react';
import { formatFrom, lostWord, type CandidateRequestView } from '../../lib/contact-view';
import { formatTime } from '../../lib/helpdesk-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { StateText } from './StateText';

export function HistoryTable({
  requests,
}: {
  requests: readonly CandidateRequestView[];
}): ReactElement {
  return (
    <section aria-labelledby="contact-history-heading">
      <h2 id="contact-history-heading">{CONTACT_TEXT.historyHeading}</h2>
      {requests.length === 0 ? (
        <p>{CONTACT_TEXT.noHistory}</p>
      ) : (
        <DataTable
          caption={CONTACT_TEXT.historyCaption}
          columns={[
            { key: 'requestedAt', label: CONTACT_TEXT.requestedAt },
            { key: 'lost', label: CONTACT_TEXT.lost },
            { key: 'state', label: CONTACT_TEXT.state },
            { key: 'requestedBy', label: CONTACT_TEXT.requestedBy },
            { key: 'completableFrom', label: CONTACT_TEXT.completableFrom },
            { key: 'expiresAt', label: CONTACT_TEXT.expiresAt },
            { key: 'endedAt', label: CONTACT_TEXT.endedAt },
          ]}
          rows={requests.map((request) => ({
            requestedAt: formatTime(request.requestedAt),
            lost: lostWord(request.lost),
            state: <StateText state={request.state} endReason={request.endReason} />,
            requestedBy: request.requestedByName,
            completableFrom: formatFrom(request.completableFrom),
            expiresAt: formatTime(request.expiresAt),
            endedAt: request.endedAt === null ? CONTACT_TEXT.notEnded : formatTime(request.endedAt),
          }))}
        />
      )}
    </section>
  );
}
