import type { DriveFacts } from './types.js';

const IST_OFFSET_MS = 19_800_000;

/** The calendar day in India (`YYYY-MM-DD`) of a time. */
function indiaDayOf(at: number): string {
  return new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * R1-153 (owner decision): the latest date that a date field with `notFuture` accepts at the time
 * `at`: the day in India, but never after the last date to apply of the drive. `at` is the present
 * time for a draft, and the time of the submit or of the last edit for an application.
 */
export function latestDayOf(facts: Pick<DriveFacts, 'closesAtInstant'>, at: Date): string {
  return indiaDayOf(Math.min(at.getTime(), Date.parse(facts.closesAtInstant)));
}
