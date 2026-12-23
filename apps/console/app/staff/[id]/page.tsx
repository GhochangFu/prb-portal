// 1 staff account (R1-106, design §10 and §11.2): the details, the login lock, the permissions and
// the links to the confirmation page of each change. An ID of a bad form gives 404 with no call to
// the admin group. The admin group checks staff.manage and writes the audit event of the read. The
// notice and the refusal come from the query (closed lists).
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { StaffDetail } from '../../../components/staff/StaffDetail';
import { StaffNotice } from '../../../components/staff/StaffNotice';
import { loadedValue, metadataNotFound } from '../../../lib/drive-page.server';
import type { SearchParams } from '../../../lib/search-params';
import { readStaffAccount, staffIdOf, staffOffers } from '../../../lib/staff-page.server';
import { STAFF_TEXT } from '../../../lib/staff-text';
import { readStaffNotice, readStaffRefusal, staffHref } from '../../../lib/staff-view';

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { loaded } = await readStaffAccount(staffIdOf((await params).id));
  metadataNotFound(loaded);
  return { title: STAFF_TEXT.accountTitle };
}

export default async function StaffAccountPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const id = staffIdOf((await params).id);
  const { call, loaded } = await readStaffAccount(id);
  const account = loadedValue(loaded, staffHref(id));
  const query = await searchParams;
  const refusal = readStaffRefusal(query);
  const notice = readStaffNotice(query);
  const nowMs = Date.now();
  return (
    <>
      <PageHeader title={STAFF_TEXT.accountHeading} />
      {refusal !== undefined ? (
        <StaffNotice refusal={refusal} />
      ) : notice !== undefined ? (
        <StaffNotice notice={notice} />
      ) : null}
      <p>
        <a href="/staff">{STAFF_TEXT.backToList}</a>
      </p>
      <StaffDetail account={account} offers={staffOffers(call.me, account, nowMs)} nowMs={nowMs} />
    </>
  );
}
