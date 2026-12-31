// The staff accounts (R1-106, design §10 and §11.2): the warning when fewer than 2 super admins can
// sign in, the filter form, and the list. A bad query (a key given 2 times, another key, a value
// that is not in the list) shows the form with the ErrorSummary (status 200) and makes no read.
// proxy.ts checked the session and staff.manage; the admin group checks the call again and writes
// the audit event of the read.
import { ErrorSummary, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { cache, type ReactElement } from 'react';
import { StaffFilterForm } from '../../components/staff/StaffFilterForm';
import { StaffList } from '../../components/staff/StaffList';
import { getStaffList } from '../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../lib/drive-page.server';
import type { SearchParams } from '../../lib/search-params';
import { STAFF_TEXT } from '../../lib/staff-text';
import {
  filterStaff,
  listWarning,
  staffListQuery,
  staffRows,
  type StaffAccountView,
} from '../../lib/staff-view';

const PATH = '/staff';

// All accounts and the time of the read: 1 read (1 audit event) for each request.
const readAccounts = cache(async (): Promise<{ accounts: StaffAccountView[]; nowMs: number }> => {
  const call = await pageCall(PATH);
  const accounts = loadedValue(await getStaffList(call.token, call.forward), PATH);
  return { accounts, nowMs: Date.now() };
});

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const bad = 'error' in staffListQuery(await searchParams);
  return { title: `${bad ? STAFF_TEXT.errorPrefix : ''}${STAFF_TEXT.listTitle}` };
}

export default async function StaffListPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const query = staffListQuery(await searchParams);
  const header = (
    <PageStrip
      title={STAFF_TEXT.heading}
      actions={[{ label: STAFF_TEXT.newAccount, href: '/staff/new', variant: 'primary' }]}
    />
  );
  if ('error' in query) {
    return (
      <>
        {header}
        <ErrorSummary errors={[{ field: 'role', message: STAFF_TEXT.badQuery }]} />
        <StaffFilterForm role={null} state={null} hasError />
      </>
    );
  }
  const { accounts, nowMs } = await readAccounts();
  // The warning counts in the full list, not in the rows of the filter (L7).
  const warning = listWarning(accounts, nowMs);
  return (
    <>
      {header}
      {warning === null ? null : <Notice tone="warning">{warning}</Notice>}
      <StaffFilterForm role={query.role} state={query.state} />
      <StaffList rows={staffRows(filterStaff(accounts, query), nowMs)} total={accounts.length} />
    </>
  );
}
