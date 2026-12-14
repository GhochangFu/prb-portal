// An audit event that the admin group does not know, or a URL of the detail that is not of its
// form: status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { AUDIT_TEXT } from '../../../lib/messages';

// The title of the 404 page: without it, the page has the title of the page module.
export const metadata: Metadata = {
  title: AUDIT_TEXT.eventNotFoundTitle,
};

export default function AuditEventNotFound() {
  return (
    <>
      <PageHeader title={AUDIT_TEXT.eventNotFound} />
      <p>
        <a href="/audit-log">{AUDIT_TEXT.backToLog}</a>
      </p>
    </>
  );
}
