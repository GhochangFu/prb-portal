'use client';
// An error of a page: the text inside the shell, with the request ID of proxy.ts, and no technical
// detail, no message and no digest of the error (design §16). Error boundaries of Next.js are
// client components.
import { PageHeader } from '@prb/ui';
import type { ReactElement } from 'react';
import { useRequestId } from '../components/RequestId';
import { TEXT } from '../lib/messages';

export default function PageError(): ReactElement {
  const requestId = useRequestId();
  return (
    <>
      <PageHeader title="The console is not available now" lead={TEXT.unavailable} />
      {requestId === undefined ? null : <p>Request ID: {requestId}</p>}
      <p>
        <a href="/">Go to the home page</a>
      </p>
    </>
  );
}
