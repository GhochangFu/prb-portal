// A row in the URL that the admin group does not know, or a code of a bad form: status 404. The page
// never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { MASTER_TEXT } from '../../../../lib/messages';

// The title of the 404 page: without it, the page has the title of the page module or of the layout.
export const metadata: Metadata = {
  title: MASTER_TEXT.notFoundTitle,
};

export default function MasterRowNotFound() {
  return (
    <>
      <PageHeader title={MASTER_TEXT.notFound} />
      <p>
        <a href="/master-data">{MASTER_TEXT.backToMasters}</a>
      </p>
    </>
  );
}
