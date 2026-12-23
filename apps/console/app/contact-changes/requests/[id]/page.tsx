// 1 contact change request for a super admin (R1-105): the request, the proof and the reason, and
// the cancel form of a waiting request. An ID of a bad form gives 404 with no call. The admin group
// checks candidate.contact_change_review and writes the audit event of each read. The notice comes
// from the query (a closed list).
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { CancelForm } from '../../../../components/contact/CancelForm';
import { ContactNotice } from '../../../../components/contact/ContactNotice';
import { RequestDetail } from '../../../../components/contact/RequestDetail';
import { getContactRequest } from '../../../../lib/contact-api.server';
import {
  CONTACT_REQUEST_ID,
  readContactNotice,
  requestHref,
  REQUESTS_PATH,
} from '../../../../lib/contact-view';
import { loadedValue, metadataNotFound, pageCall } from '../../../../lib/drive-page.server';
import { contactReviewTokenOf } from '../../../../lib/form-token.server';
import { CONTACT_TEXT } from '../../../../lib/messages';
import type { SearchParams } from '../../../../lib/search-params';

type Params = Promise<{ id: string }>;

// 1 call to the admin group for each request (generateMetadata and the page use the same answer).
const readRequest = cache(async (id: string) => {
  const call = await pageCall(requestHref(id));
  return { call, loaded: await getContactRequest(call.token, call.forward, id) };
});

async function idOf(params: Params): Promise<string> {
  const { id } = await params;
  if (!CONTACT_REQUEST_ID.test(id)) notFound();
  return id.toLowerCase();
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  metadataNotFound((await readRequest(await idOf(params))).loaded);
  return { title: CONTACT_TEXT.requestTitle };
}

export default async function ContactRequestPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const id = await idOf(params);
  const { call, loaded } = await readRequest(id);
  const request = loadedValue(loaded, requestHref(id));
  const notice = readContactNotice(await searchParams);
  return (
    <>
      <PageHeader title={CONTACT_TEXT.requestHeading} />
      {notice === undefined ? null : <ContactNotice notice={notice} />}
      <p>
        <a href={REQUESTS_PATH}>{CONTACT_TEXT.backToList}</a>
      </p>
      <RequestDetail request={request} />
      {request.state === 'waiting' ? (
        <CancelForm id={id} token={contactReviewTokenOf(call.token, id)} />
      ) : null}
    </>
  );
}
