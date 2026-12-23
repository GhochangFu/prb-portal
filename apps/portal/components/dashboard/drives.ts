// The public drives that have a date for the candidate (R1-97 Task B3). Pure.
import type { PublicDrive } from '@prb/eligibility';
import type { DashboardData } from './data';

/**
 * The open drives in the order of their last date, without the drives of a sent application: their
 * last date is not a date for this candidate. With no application list, each open drive.
 */
export function openDrivesOf({ clock, applications }: DashboardData): PublicDrive[] {
  if (clock.status === 'failed') return [];
  const sent = new Set(
    (applications.status === 'ok' ? applications.value : [])
      .filter((item) => item.state !== 'draft')
      .map((item) => item.driveCode),
  );
  return clock.value.drives.filter(
    (drive) => drive.window === 'open' && !sent.has(drive.driveCode),
  );
}
