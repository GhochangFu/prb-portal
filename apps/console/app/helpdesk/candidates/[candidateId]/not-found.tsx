// A candidate in the URL that the admin group does not show to the staff member, or a text that is
// not a candidate ID: status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { HELPDESK_TEXT } from '../../../../lib/messages';

// The title of the 404 page: without it, the page has the title of the page module or of the layout.
export const metadata: Metadata = {
  title: HELPDESK_TEXT.notFoundTitle,
};

export default function HelpdeskCandidateNotFound() {
  return (
    <>
      <PageHeader title={HELPDESK_TEXT.notFound} />
      <p>
        <a href="/helpdesk">{HELPDESK_TEXT.newSearch}</a>
      </p>
    </>
  );
}
