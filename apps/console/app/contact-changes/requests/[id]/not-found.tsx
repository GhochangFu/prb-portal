// A request in the URL that the admin group does not know, or a text that is not a request ID:
// status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { REQUESTS_PATH } from '../../../../lib/contact-view';
import { CONTACT_TEXT } from '../../../../lib/messages';

export const metadata: Metadata = { title: CONTACT_TEXT.requestNotFoundTitle };

export default function ContactRequestNotFound() {
  return (
    <>
      <PageHeader title={CONTACT_TEXT.requestNotFound} />
      <p>
        <a href={REQUESTS_PATH}>{CONTACT_TEXT.backToList}</a>
      </p>
    </>
  );
}
