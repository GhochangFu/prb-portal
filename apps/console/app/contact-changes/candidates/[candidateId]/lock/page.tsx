// The staff lock of 1 candidate account for a super admin (R1-116): the state, the drives that close
// soon, and the form of the lock or of the unlock. An ID of a bad form gives 404 with no call. The
// admin group checks candidate.account_lock (403 for each other person) and writes the audit event
// of each read. The title has no name and no number. The notice comes from the query (a closed list).
import { DetailCard, DetailGrid, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { FocusNotice } from '../../../../../components/contact/FocusNotice';
import { LockDrives } from '../../../../../components/contact/LockDrives';
import { LockForm } from '../../../../../components/contact/LockForm';
import { LockState } from '../../../../../components/contact/LockState';
import { CANDIDATE_ID, candidateHref } from '../../../../../lib/contact-view';
import { loadedValue, metadataNotFound, pageCall } from '../../../../../lib/drive-page.server';
import { lockTokenOf } from '../../../../../lib/form-token.server';
import { getLockState } from '../../../../../lib/lock-api.server';
import { lockHref, readLockNotice } from '../../../../../lib/lock-view';
import { CONTACT_TEXT, LOCK_TEXT } from '../../../../../lib/messages';
import { langOf } from '../../../../../lib/navigation';
import type { SearchParams } from '../../../../../lib/search-params';

type Params = Promise<{ candidateId: string }>;

// 1 call to the admin group for each request (generateMetadata and the page use the same answer).
const readLock = cache(async (candidateId: string) => {
  const call = await pageCall(lockHref(candidateId));
  return { call, loaded: await getLockState(call.token, call.forward, candidateId) };
});

async function idOf(params: Params): Promise<string> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) notFound();
  return candidateId.toLowerCase();
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  metadataNotFound((await readLock(await idOf(params))).loaded);
  return { title: LOCK_TEXT.title };
}

export default async function LockPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const id = await idOf(params);
  const { call, loaded } = await readLock(id);
  const account = loadedValue(loaded, lockHref(id));
  const notice = readLockNotice(await searchParams, account.lock !== null);
  const action = account.lock === null ? 'lock' : 'unlock';
  return (
    <>
      <PageStrip title={LOCK_TEXT.heading} />
      {notice === undefined ? null : (
        <FocusNotice
          key={notice}
          tone={notice === 'locked' || notice === 'unlocked' ? 'success' : 'warning'}
          text={LOCK_TEXT.notices[notice]}
        />
      )}
      <p>
        <a href={candidateHref(id)}>{LOCK_TEXT.backToCandidate}</a>
      </p>
      <DetailGrid>
        <DetailCard
          title={CONTACT_TEXT.candidateSection}
          rows={[
            {
              label: CONTACT_TEXT.name,
              value: <span lang={langOf(account.name)}>{account.name}</span>,
            },
            { label: CONTACT_TEXT.registrationNo, value: account.registrationNo },
          ]}
        />
        <LockState lock={account.lock} />
      </DetailGrid>
      {action === 'lock' ? <LockDrives drives={account.closingDrives} /> : null}
      <LockForm candidateId={id} action={action} token={lockTokenOf(call.token, id, action)} />
    </>
  );
}
