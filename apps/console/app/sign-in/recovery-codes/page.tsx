// The server page of /sign-in/recovery-codes: after a reload or the back button. The console keeps
// no recovery code (planner decision D5): the codes show only 1 time, in the page of the
// enrolment.
import { Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { TEXT } from '../../../lib/messages';

export const metadata: Metadata = { title: 'Recovery codes – WBPRB Admin Console' };

export default function RecoveryCodesPage() {
  return (
    <>
      <PageStrip icon="shield" title="Recovery codes" />
      <Notice tone="info">{TEXT.codesOnce}</Notice>
      <p>
        <a href="/">Continue</a>
      </p>
    </>
  );
}
