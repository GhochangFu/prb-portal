// The list of the contact change requests for a super admin (R1-105): the open requests, or all
// with `view=all`, and the keyset paging links. A bad query makes no call to the admin group.
// proxy.ts checked candidate.contact_change_review; the admin group checks each call again and
// writes the audit event of the read.
import { Button, EmptyState, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { RequestTable } from '../../../components/contact/RequestTable';
import { getContactRequests } from '../../../lib/contact-api.server';
import {
  requestListHref,
  requestQuery,
  REQUESTS_PATH,
  type RequestListAnswer,
} from '../../../lib/contact-view';
import { loadedValue, pageCall } from '../../../lib/drive-page.server';
import { CONTACT_TEXT } from '../../../lib/messages';
import type { SearchParams } from '../../../lib/search-params';

export const metadata: Metadata = { title: CONTACT_TEXT.listTitle };

function List({
  all,
  cursor,
  answer,
}: {
  all: boolean;
  cursor: string | null;
  answer: RequestListAnswer;
}): ReactElement {
  const { items, nextCursor } = answer;
  return (
    <>
      {items.length === 0 ? (
        <EmptyState
          title={CONTACT_TEXT.emptyTitle}
          body={all ? CONTACT_TEXT.noRequests : CONTACT_TEXT.noOpen}
        />
      ) : (
        <RequestTable
          items={items}
          caption={all ? CONTACT_TEXT.allCaption : CONTACT_TEXT.openCaption}
        />
      )}
      {nextCursor === null && cursor === null ? null : (
        <nav aria-label={CONTACT_TEXT.paging} className="rb-actions rb-console-pages">
          {cursor === null ? null : (
            <Button variant="secondary" size="sm" href={requestListHref(all, null)}>
              {CONTACT_TEXT.firstPage}
            </Button>
          )}
          {nextCursor === null ? null : (
            <Button variant="secondary" size="sm" href={requestListHref(all, nextCursor)}>
              {CONTACT_TEXT.nextPage}
            </Button>
          )}
        </nav>
      )}
    </>
  );
}

function BadQuery(): ReactElement {
  return (
    <>
      <Notice tone="danger">{CONTACT_TEXT.badQuery}</Notice>
      <p>
        <a href={REQUESTS_PATH}>{CONTACT_TEXT.showOpen}</a>
      </p>
    </>
  );
}

export default async function ContactRequestsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const header = <PageStrip title={CONTACT_TEXT.listHeading} />;
  const query = requestQuery(await searchParams);
  if (query === null) {
    return (
      <>
        {header}
        <BadQuery />
      </>
    );
  }
  const { all, cursor } = query;
  const path = requestListHref(all, cursor);
  const call = await pageCall(path);
  const loaded = await getContactRequests(call.token, call.forward, all, cursor);
  if (loaded.status === 'bad_request' || loaded.status === 'unavailable') {
    return (
      <>
        {header}
        {loaded.status === 'bad_request' ? (
          <BadQuery />
        ) : (
          <Notice tone="danger">
            <p>{CONTACT_TEXT.listError}</p>
            <p>{CONTACT_TEXT.requestId(call.forward.requestId)}</p>
          </Notice>
        )}
      </>
    );
  }
  return (
    <>
      <PageStrip
        title={CONTACT_TEXT.listHeading}
        actions={[
          {
            label: all ? CONTACT_TEXT.showOpen : CONTACT_TEXT.showAll,
            href: requestListHref(!all, null),
            variant: 'secondary',
          },
        ]}
      />
      <List all={all} cursor={cursor} answer={loadedValue(loaded, path)} />
    </>
  );
}
