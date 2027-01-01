// The result table of the finder (R1-105, ruling R1): only the identity and the masked contact
// values. The link is a plain `a` element, never next/link: a prefetch would read the candidate and
// write an audit event with no action of a person.
import { ConsoleTable, RowLink } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { CANDIDATE_ID, candidateHref, type FindItemView } from '../../lib/contact-view';
import { countCaption, formatDate, formatMaskedMobile } from '../../lib/helpdesk-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

function ChangeLink({ item }: { item: FindItemView }): ReactNode {
  const text = CONTACT_TEXT.changeLink(item.registrationNo);
  if (!CANDIDATE_ID.test(item.candidateId)) return text;
  return <RowLink href={candidateHref(item.candidateId)} text={text} show={CONTACT_TEXT.change} />;
}

export function FindTable({ items }: { items: readonly FindItemView[] }): ReactElement {
  return (
    <ConsoleTable
      caption={countCaption(items.length)}
      columns={[
        { key: 'registrationNo', label: CONTACT_TEXT.registrationNo },
        { key: 'name', label: CONTACT_TEXT.name },
        { key: 'dateOfBirth', label: CONTACT_TEXT.dateOfBirth },
        { key: 'mobile', label: CONTACT_TEXT.presentMobile },
        { key: 'email', label: CONTACT_TEXT.presentEmail },
        { key: 'action', label: CONTACT_TEXT.action, action: true },
      ]}
      rows={items.map((item) => ({
        registrationNo: item.registrationNo,
        name: <span lang={langOf(item.name)}>{item.name}</span>,
        dateOfBirth: formatDate(item.dateOfBirth),
        mobile: formatMaskedMobile(item.mobile),
        email: item.email === '' ? CONTACT_TEXT.noEmail : item.email,
        action: <ChangeLink item={item} />,
      }))}
    />
  );
}
