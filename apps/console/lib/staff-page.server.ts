// The read of 1 staff account for its 2 pages (R1-106): the account page and the confirmation page
// of a change. The console decides no permission: the admin group checks each call.
import 'server-only';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getStaffAccount } from './admin-api.server';
import { pageCall, type PageCall, type PageRead } from './drive-page.server';
import { STAFF_ID, staffActions, staffHref, type StaffDetailAnswer } from './staff-view';

/** The ID of the path in lower case (planner decision P3), or notFound() for a bad form. */
export function staffIdOf(id: string): string {
  if (!STAFF_ID.test(id)) notFound();
  return id.toLowerCase();
}

/**
 * The account for a page. Each read writes 1 audit event, so generateMetadata and the page use the
 * same answer (React cache). After an ended session the person comes back to the account page.
 */
export const readStaffAccount = cache(async (id: string): Promise<PageRead<StaffDetailAnswer>> => {
  const call = await pageCall(staffHref(id));
  return { call, loaded: await getStaffAccount(call.token, call.forward, id) };
});

/**
 * The actions that the page offers. The caller has a session with staff.manage, so a super admin
 * with no first password is 1 other usable super admin: no read of the list (planner decision P4).
 */
export function staffOffers(
  me: PageCall['me'],
  account: StaffDetailAnswer,
  nowMs: number,
): ReturnType<typeof staffActions> {
  const usable = me?.role === 'super_admin' && !me.passwordMustChange;
  return staffActions(account, {
    meId: me?.id,
    otherUsableSuperAdmins: usable ? 1 : 0,
    nowMs,
  });
}
