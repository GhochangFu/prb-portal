// The audit log (R1-28). The list, the filters and the paging come with Task 10.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { AUDIT_TEXT } from '../../lib/messages';

export const metadata: Metadata = { title: AUDIT_TEXT.listTitle };

export default function AuditLogPage(): ReactElement {
  return <PageHeader title={AUDIT_TEXT.heading} />;
}
