// The result table of the helpdesk search (R1-25): 1 row for each candidate of the answer, with
// the link to the detail page, the name (a Bengali name has lang="bn"), the date of birth, the
// masked mobile number and e-mail address, the number of applications and the last activity (IST).
// The link is a plain `a` element, never next/link: a prefetch would read the detail and write an
// audit event with no action of a person. Each value is a React text child (no value is HTML).
import { ConsoleTable, RowLink } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { HelpdeskItem } from '../../lib/admin-api.server';
import {
  CANDIDATE_ID,
  countCaption,
  formatDate,
  formatMaskedMobile,
  formatTime,
} from '../../lib/helpdesk-view';
import { HELPDESK_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

function NameCell({ name }: { name: string }): ReactNode {
  const lang = langOf(name);
  return lang === undefined ? name : <span lang={lang}>{name}</span>;
}

// The link of the row; a candidate ID of a bad form gives the text with no link.
function ViewLink({ item }: { item: HelpdeskItem }): ReactNode {
  const text = HELPDESK_TEXT.viewLink(item.registrationNo);
  if (!CANDIDATE_ID.test(item.candidateId)) return text;
  return (
    <RowLink
      href={`/helpdesk/candidates/${item.candidateId.toLowerCase()}`}
      text={text}
      show={item.registrationNo}
    />
  );
}

export function ResultTable({ items }: { items: readonly HelpdeskItem[] }): ReactElement {
  const { columns } = HELPDESK_TEXT;
  return (
    <ConsoleTable
      caption={countCaption(items.length)}
      columns={[
        { key: 'registrationNo', label: columns.registrationNo },
        { key: 'name', label: columns.name },
        { key: 'dateOfBirth', label: columns.dateOfBirth },
        { key: 'mobile', label: columns.mobile },
        { key: 'email', label: columns.email },
        { key: 'applications', label: columns.applications, numeric: true },
        { key: 'lastActivity', label: columns.lastActivity },
      ]}
      rows={items.map((item) => ({
        registrationNo: <ViewLink item={item} />,
        name: <NameCell name={item.name} />,
        dateOfBirth: formatDate(item.dateOfBirth),
        mobile: formatMaskedMobile(item.mobile),
        email: item.email,
        applications: String(item.applications),
        lastActivity: formatTime(item.lastActivityAt),
      }))}
    />
  );
}
