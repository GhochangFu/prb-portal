// A database in the URL of the audit log that is not central and not a ready drive (404
// drive_not_found of the admin group): status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { AUDIT_TEXT } from '../../lib/messages';

// The title of the 404 page: without it, the page has the title of the page module.
export const metadata: Metadata = {
  title: AUDIT_TEXT.driveNotFoundTitle,
};

export default function AuditNotFound() {
  return (
    <>
      <PageHeader title={AUDIT_TEXT.driveNotFound} />
      <p>
        <a href="/audit-log">{AUDIT_TEXT.heading}</a>
      </p>
    </>
  );
}
