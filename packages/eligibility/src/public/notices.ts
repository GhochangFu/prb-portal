// The notices of the home page (R1-97 D-4). They come only from the public facts and the clock: no
// person writes them. R1-132 (owner decision of 2026-12-29): each drive has only its newest notice.
// R1-168 (owner decision of 2027-01-01): a new version of the advertisement gives no notice of its own. The
// notice of an open drive says that the applications are open; its link opens the newest version.
import { LAST_SECOND_MS } from '../window.js';
import { publicDrivesAt } from './drive.js';
import type { NoticeType, PublicDrive, PublicNotice } from './types.js';

/** "The last date is near": this number of days or less is left. */
export const NEAR_DAYS = 7;

const NEAR_MS = NEAR_DAYS * 86_400_000;

/** Of 2 notices of a drive with the same date, the lower number is the newest one. */
const TYPE_ORDER: Record<NoticeType, number> = { edit: 0, near: 1, open: 2 };

function noticesOfDrive(drive: PublicDrive): PublicNotice[] {
  const notice = (type: NoticeType, atMs: number): PublicNotice => ({
    id: `${type}-${drive.driveCode}`,
    type,
    driveCode: drive.driveCode,
    names: drive.names,
    atMs,
    closesAt: drive.closesAt,
  });
  const notices: PublicNotice[] = [];
  if (drive.window === 'open') {
    notices.push(
      notice('open', Date.parse(drive.opensAtInstant)),
      notice('near', Date.parse(drive.closesAtInstant) + LAST_SECOND_MS - NEAR_MS),
    );
  }
  if (drive.editWindow?.state === 'open') {
    notices.push(notice('edit', Date.parse(drive.editWindow.opensAtInstant)));
  }
  return notices;
}

function compareNotices(left: PublicNotice, right: PublicNotice): number {
  return (
    right.atMs - left.atMs ||
    Number(left.driveCode > right.driveCode) - Number(left.driveCode < right.driveCode) ||
    TYPE_ORDER[left.type] - TYPE_ORDER[right.type]
  );
}

/**
 * The newest notice of each drive, newest first; then by drive code. The state of each drive is made
 * again from `now`. A notice with a date after `now` is not made: thus "near" starts 7 days before
 * the end.
 */
export function noticesOf(drives: readonly PublicDrive[], now: Date): PublicNotice[] {
  return publicDrivesAt(drives, now)
    .flatMap(noticesOfDrive)
    .filter((notice) => notice.atMs <= now.getTime())
    .sort(compareNotices)
    .filter(
      ({ driveCode }, index, all) =>
        all.findIndex((notice) => notice.driveCode === driveCode) === index,
    );
}
