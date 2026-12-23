// An account in the URL that the admin group does not know, an action or a permission that the
// account does not have, or a text that is not an ID: status 404. The page never shows the value of
// the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { STAFF_TEXT } from '../../../lib/staff-text';

// The title of the 404 page: without it, the page has the title of the page module or of the layout.
export const metadata: Metadata = {
  title: STAFF_TEXT.notFoundTitle,
};

export default function StaffNotFound() {
  return (
    <>
      <PageHeader title={STAFF_TEXT.notFound} />
      <p>
        <a href="/staff">{STAFF_TEXT.backToList}</a>
      </p>
    </>
  );
}
