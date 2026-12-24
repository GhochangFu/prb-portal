// A candidate in the URL that the admin group does not know, or a text that is not a candidate ID:
// status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { FIND_PATH } from '../../../../lib/contact-view';
import { CONTACT_TEXT } from '../../../../lib/messages';

export const metadata: Metadata = { title: CONTACT_TEXT.candidateNotFoundTitle };

export default function ContactCandidateNotFound() {
  return (
    <>
      <PageHeader title={CONTACT_TEXT.candidateNotFound} />
      <p>
        <a href={FIND_PATH}>{CONTACT_TEXT.backToFind}</a>
      </p>
    </>
  );
}
