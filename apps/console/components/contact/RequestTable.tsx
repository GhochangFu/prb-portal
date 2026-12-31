// The list of the contact change requests for the super admin (R1-105): 1 row for each request, with
// no contact value. A request for both values has the text "Both lost" (owner decision D5). The
// link is a plain `a` element (no prefetch: each read writes an audit event).
import { ConsoleTable, RowLink } from '@prb/ui';
import type { ReactElement } from 'react';
import { formatFrom, lostWord, requestHref, type RequestItemView } from '../../lib/contact-view';
import { formatTime } from '../../lib/helpdesk-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { StateText } from './StateText';

export function RequestTable({
  items,
  caption,
}: {
  items: readonly RequestItemView[];
  caption: string;
}): ReactElement {
  return (
    <ConsoleTable
      caption={caption}
      columns={[
        { key: 'request', label: CONTACT_TEXT.request },
        { key: 'lost', label: CONTACT_TEXT.lost },
        { key: 'state', label: CONTACT_TEXT.state },
        { key: 'requestedBy', label: CONTACT_TEXT.requestedBy },
        { key: 'requestedAt', label: CONTACT_TEXT.requestedAt },
        { key: 'completableFrom', label: CONTACT_TEXT.completableFrom },
        { key: 'expiresAt', label: CONTACT_TEXT.expiresAt },
      ]}
      rows={items.map((item) => ({
        request: (
          <RowLink
            href={requestHref(item.id)}
            text={CONTACT_TEXT.viewLink(item.registrationNo)}
            show={item.registrationNo}
          />
        ),
        lost: item.bothLost ? <strong>{lostWord('both')}</strong> : lostWord(item.lost),
        state: <StateText badge state={item.state} endReason={item.endReason} />,
        requestedBy: item.requestedByName,
        requestedAt: formatTime(item.requestedAt),
        completableFrom: formatFrom(item.completableFrom),
        expiresAt: formatTime(item.expiresAt),
      }))}
    />
  );
}
