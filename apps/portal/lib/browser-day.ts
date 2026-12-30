// The latest date that a date field with `notFuture` accepts in the browser (R1-153 P4): the later of
// the day of the view and the day of the device, both in India, and never after the last date to
// apply. A device with a slow clock does not stop a good date; the server decides at the save.
import type { DraftView } from '@prb/application/form';

const IST_OFFSET_MS = 19_800_000;

function indiaDayOf(at: number): string {
  return new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function browserDayOf(
  view: Pick<DraftView, 'closesAt' | 'latestDay'>,
  now: Date = new Date(),
): string {
  const own = indiaDayOf(now.getTime());
  const day = view.latestDay !== undefined && view.latestDay > own ? view.latestDay : own;
  const last = indiaDayOf(Date.parse(view.closesAt));
  return day < last ? day : last;
}
