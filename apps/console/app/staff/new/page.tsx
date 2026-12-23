// The new staff account (R1-106, design §10): the heading, the notice for a browser with no
// JavaScript, and the form. The page makes no call to the admin group: proxy.ts checked the session
// and staff.manage; the form sends the create from the browser directly to the admin group, which
// checks it again and writes the audit event. The first password never goes through this server.
import { Notice, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { NewStaffForm } from '../../../components/staff/NewStaffForm';
import { pageCall } from '../../../lib/drive-page.server';
import { STAFF_TEXT } from '../../../lib/staff-text';

export const metadata: Metadata = { title: STAFF_TEXT.new.title };

export default async function NewStaffPage(): Promise<ReactElement> {
  await pageCall('/staff/new');
  return (
    <>
      <PageHeader title={STAFF_TEXT.new.heading} />
      <p>
        <a href="/staff">{STAFF_TEXT.backToList}</a>
      </p>
      <noscript>
        <Notice tone="warning">{STAFF_TEXT.new.needsJs}</Notice>
      </noscript>
      <NewStaffForm />
    </>
  );
}
