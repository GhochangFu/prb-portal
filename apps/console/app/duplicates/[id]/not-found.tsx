// A pair in the URL that the admin group does not know, or a text that is not an entry ID: status
// 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { DUPLICATE_TEXT } from '../../../lib/messages';

// The title of the 404 page: without it, the page has the title of the page module or of the layout.
export const metadata: Metadata = {
  title: DUPLICATE_TEXT.notFoundTitle,
};

export default function DuplicatePairNotFound() {
  return (
    <>
      <PageHeader title={DUPLICATE_TEXT.notFound} />
      <p>
        <a href="/duplicates">{DUPLICATE_TEXT.backToQueue}</a>
      </p>
    </>
  );
}
