// The page of 1 candidate for a contact change (R1-105): the identity and the masked present
// values, the form, and the earlier requests (ruling R8). An ID of a bad form gives 404 with no
// call. The admin group checks candidate.contact_change and writes the audit event of each read.
// The title has no name and no number.
import { PageHeader, ReviewList } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { ContactForm } from '../../../../components/contact/ContactForm';
import { HistoryTable } from '../../../../components/contact/HistoryTable';
import { LockSummary } from '../../../../components/contact/LockSummary';
import { getContactCandidate } from '../../../../lib/contact-api.server';
import { CANDIDATE_ID, candidateHref, FIND_PATH } from '../../../../lib/contact-view';
import { loadedValue, metadataNotFound, pageCall } from '../../../../lib/drive-page.server';
import { contactTokenOf } from '../../../../lib/form-token.server';
import { formatDate, formatMaskedMobile } from '../../../../lib/helpdesk-view';
import { getLockState } from '../../../../lib/lock-api.server';
import { CONTACT_TEXT } from '../../../../lib/messages';
import { allowsAll, langOf } from '../../../../lib/navigation';

type Params = Promise<{ candidateId: string }>;

// 1 call to the admin group for each request (generateMetadata and the page use the same answer).
const readCandidate = cache(async (candidateId: string) => {
  const call = await pageCall(candidateHref(candidateId));
  return { call, loaded: await getContactCandidate(call.token, call.forward, candidateId) };
});

async function idOf(params: Params): Promise<string> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) notFound();
  return candidateId.toLowerCase();
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  metadataNotFound((await readCandidate(await idOf(params))).loaded);
  return { title: CONTACT_TEXT.candidateTitle };
}

export default async function ContactCandidatePage({
  params,
}: {
  params: Params;
}): Promise<ReactElement> {
  const id = await idOf(params);
  const { call, loaded } = await readCandidate(id);
  const candidate = loadedValue(loaded, candidateHref(id));
  // R1-116: only a super admin sees the staff lock (the admin group checks the permission again).
  const seesLock = call.me !== undefined && allowsAll(call.me, 'candidate.account_lock');
  const lock = seesLock ? await getLockState(call.token, call.forward, id) : null;
  return (
    <>
      <PageHeader title={CONTACT_TEXT.candidateHeading} />
      <p>
        <a href={FIND_PATH}>{CONTACT_TEXT.backToFind}</a>
      </p>
      <ReviewList
        title={CONTACT_TEXT.candidateSection}
        rows={[
          {
            label: CONTACT_TEXT.name,
            value: <span lang={langOf(candidate.name)}>{candidate.name}</span>,
          },
          { label: CONTACT_TEXT.dateOfBirth, value: formatDate(candidate.dateOfBirth) },
          { label: CONTACT_TEXT.registrationNo, value: candidate.registrationNo },
          { label: CONTACT_TEXT.presentMobile, value: formatMaskedMobile(candidate.mobile) },
          {
            label: CONTACT_TEXT.presentEmail,
            value: candidate.hasEmail ? candidate.email : CONTACT_TEXT.noEmail,
          },
        ]}
      />
      {lock === null ? null : <LockSummary candidateId={id} loaded={lock} />}
      <ContactForm
        candidateId={id}
        token={contactTokenOf(call.token, id)}
        hasEmail={candidate.hasEmail}
        closingDrives={candidate.closingDrives}
        requests={candidate.requests}
        history={<HistoryTable requests={candidate.requests} />}
      />
    </>
  );
}
