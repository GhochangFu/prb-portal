// A hold in the URL that the admin group does not know, a drive that is not a ready drive, or a
// text that is not a hold ID: status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { HOLD_TEXT } from '../../../../lib/messages';

// The title of the 404 page: without it, the page has the title of the page module or of the layout.
export const metadata: Metadata = {
  title: HOLD_TEXT.notFoundTitle,
};

export default function HoldNotFound() {
  return (
    <>
      <PageHeader title={HOLD_TEXT.notFound} />
      <p>
        <a href="/holds">{HOLD_TEXT.backToList}</a>
      </p>
    </>
  );
}
