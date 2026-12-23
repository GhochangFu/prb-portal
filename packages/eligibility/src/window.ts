import type { DriveFacts } from '@prb/drives';
import type { DriveListItem, DriveWindow, Overall } from './types.js';

/** The last second of a window is open up to its end (closesAt has whole seconds). */
export const LAST_SECOND_MS = 1000;

/** open: opensAtInstant <= now < closesAtInstant + 1 s. upcoming: now < opensAtInstant. */
export function windowOf(
  facts: Pick<DriveFacts, 'opensAtInstant' | 'closesAtInstant'>,
  now: Date,
): DriveWindow | 'closed' {
  const time = now.getTime();
  if (time < Date.parse(facts.opensAtInstant)) {
    return 'upcoming';
  }
  return time < Date.parse(facts.closesAtInstant) + LAST_SECOND_MS ? 'open' : 'closed';
}

/** true only for (`open`, `eligible`) and (`open`, `unknown`). */
export function canStartOf(window: DriveWindow, overall: Overall): boolean {
  return window === 'open' && (overall === 'eligible' || overall === 'unknown');
}

function compareItems(left: DriveListItem, right: DriveListItem): number {
  if (left.window !== right.window) {
    return left.window === 'open' ? -1 : 1;
  }
  const byClose = Date.parse(left.closesAt) - Date.parse(right.closesAt);
  if (byClose !== 0) {
    return byClose;
  }
  return Number(left.driveCode > right.driveCode) - Number(left.driveCode < right.driveCode);
}

/** The `open` drives, then the `upcoming` drives; in each group by `closesAt`, then `driveCode`. */
export function orderDrives(items: readonly DriveListItem[]): DriveListItem[] {
  return [...items].sort(compareItems);
}
