// The master data (R1-107): the links to the 5 area lists. proxy.ts checked the session and
// master.read; the admin group checks each call of the list pages again.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { MASTER_LIST_KEYS, MASTER_LIST_META } from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';

export const metadata: Metadata = { title: MASTER_TEXT.title };

export default function MasterDataPage(): ReactElement {
  return (
    <>
      <PageHeader title={MASTER_TEXT.heading} lead={MASTER_TEXT.lead} />
      <nav aria-label={MASTER_TEXT.listsHeading}>
        <ul>
          {MASTER_LIST_KEYS.map((key) => (
            <li key={key}>
              <a href={`/master-data/${key}`}>{MASTER_LIST_META[key].label}</a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
