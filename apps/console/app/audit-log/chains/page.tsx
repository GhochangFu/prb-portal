// The chain status of the audit tables (R1-28, design §14 points 3 and 4, lead decision Q2): the
// central database and each ready drive database, with the last chain check and the last anchor
// time of the anchor job (R1-65: "Not recorded" only for a chain with no anchored run row). proxy.ts
// checked the session and audit.read; the admin group checks the call again and writes the read
// event.
import { Notice, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden, redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { AuditChainTable } from '../../../components/audit/AuditChainTable';
import { getAuditChains } from '../../../lib/admin-api.server';
import { pageCall } from '../../../lib/drive-page.server';
import { AUDIT_TEXT } from '../../../lib/messages';
import { endedPath } from '../../../lib/session-ended';

const PATH = '/audit-log/chains';

export const metadata: Metadata = {
  title: AUDIT_TEXT.chainsTitle,
};

export default async function AuditChainsPage(): Promise<ReactElement> {
  const call = await pageCall(PATH);
  const loaded = await getAuditChains(call.token, call.forward);
  if (loaded.status === 'unauthorized') redirect(endedPath(PATH));
  if (loaded.status === 'forbidden') forbidden();
  const back = (
    <p>
      <a href="/audit-log">{AUDIT_TEXT.backToLog}</a>
    </p>
  );
  return (
    <>
      <PageHeader title={AUDIT_TEXT.chainsHeading} />
      {loaded.status === 'ok' ? (
        <AuditChainTable chains={loaded.value.chains} />
      ) : (
        <Notice tone="danger" announce>
          <p>{AUDIT_TEXT.cannotShow}</p>
          <p>{AUDIT_TEXT.requestId(call.forward.requestId)}</p>
        </Notice>
      )}
      {back}
    </>
  );
}
