// The finder of the contact changes (R1-105, ruling R1): a PRB admin has no helpdesk search, so the
// finder has its own page and shows only the data of the task. The page makes no call: proxy.ts
// checked the session and candidate.contact_change; the form sends each search to
// POST /contact-changes/find, and the admin group checks it again and writes the audit event.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { FindForm } from '../../components/contact/FindForm';
import { FIND_PATH } from '../../lib/contact-view';
import { pageCall } from '../../lib/drive-page.server';
import { contactFindTokenOf } from '../../lib/form-token.server';
import { CONTACT_TEXT } from '../../lib/messages';

export const metadata: Metadata = { title: CONTACT_TEXT.findTitle };

export default async function ContactChangesPage(): Promise<ReactElement> {
  const call = await pageCall(FIND_PATH);
  return (
    <>
      <PageHeader title={CONTACT_TEXT.findHeading} lead={CONTACT_TEXT.findLead} />
      <FindForm token={contactFindTokenOf(call.token)} />
    </>
  );
}
