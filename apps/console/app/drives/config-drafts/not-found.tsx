// A draft in the URL that the admin group does not know, or a text that is not a UUID: status 404.
// The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { DRAFT_TEXT } from '../../../lib/draft-messages';

// The title of the 404 page: without it, the page has the title of the page module or of the layout.
export const metadata: Metadata = {
  title: DRAFT_TEXT.notFoundTitle,
};

export default function DraftNotFound() {
  return (
    <>
      <PageHeader title={DRAFT_TEXT.notFound} />
      <p>
        <a href="/drives/config-drafts">{DRAFT_TEXT.backToList}</a>
      </p>
    </>
  );
}
