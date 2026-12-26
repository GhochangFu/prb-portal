// The search of the sent messages (R1-114, owner decision D2 of 2026-12-23). The page makes no call:
// proxy.ts checked the session and message.search; the form sends each search to
// POST /messages/search, and the admin group checks it again and writes the audit event.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { MessageSearch } from '../../components/messages/MessageSearch';
import { pageCall } from '../../lib/drive-page.server';
import { messageSearchTokenOf } from '../../lib/form-token.server';
import { MESSAGES_TEXT } from '../../lib/message-text';
import { MESSAGES_PATH } from '../../lib/message-view';

export const metadata: Metadata = { title: MESSAGES_TEXT.title };

export default async function MessagesPage(): Promise<ReactElement> {
  const call = await pageCall(MESSAGES_PATH);
  return (
    <>
      <PageHeader title={MESSAGES_TEXT.heading} lead={MESSAGES_TEXT.lead} />
      <MessageSearch token={messageSearchTokenOf(call.token)} />
    </>
  );
}
