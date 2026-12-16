// The helpdesk search (R1-25, design §11.2 item 4, planner decision P11): the heading, the lead
// text and the search form. The page makes no call to the admin group: proxy.ts checked the session
// and helpdesk.search; the form sends each search to POST /helpdesk/search with the form token of
// the session, and the admin group checks each search again and writes its audit event. The search
// text is never in the URL of this page.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { SearchForm } from '../../components/helpdesk/SearchForm';
import { pageCall } from '../../lib/drive-page.server';
import { helpdeskTokenOf } from '../../lib/form-token.server';
import { HELPDESK_TEXT } from '../../lib/messages';

export const metadata: Metadata = { title: HELPDESK_TEXT.title };

export default async function HelpdeskPage(): Promise<ReactElement> {
  const call = await pageCall('/helpdesk');
  return (
    <>
      <PageHeader title={HELPDESK_TEXT.heading} lead={HELPDESK_TEXT.lead} />
      <SearchForm token={helpdeskTokenOf(call.token)} />
    </>
  );
}
