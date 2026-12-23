// The next action of the dashboard (R1-97 P10): the open draft that closes first; else the
// incomplete profile; else an open edit window; else a drive that the candidate can start; else the
// advertisements. Pure. The API decides what is open at the service clock (`continue`, `edit`,
// `canStart`); the last dates only give the order.
import type { ProfileSection } from '@prb/eligibility';
import type { DashboardData } from './data';

export type NextAction =
  | { kind: 'draft'; driveCode: string }
  | { kind: 'profile'; section: ProfileSection }
  // The href of the API has no language part.
  | { kind: 'edit'; href: string }
  | { kind: 'start'; driveCode: string }
  | { kind: 'adverts' }
  // The applications are not known: a new application can be the wrong action.
  | { kind: 'none' };

type Parts = Omit<DashboardData, 'draft'>;

/** The item with the earliest end; an item with no known end is after the others. */
function firstToEnd<T>(items: readonly T[], endOf: (item: T) => string | undefined): T | undefined {
  const time = (item: T): number => {
    const end = endOf(item);
    return end === undefined ? Number.MAX_VALUE : Date.parse(end);
  };
  return [...items].sort((left, right) => time(left) - time(right))[0];
}

export function nextActionOf(data: Parts): NextAction {
  const applications = data.applications.status === 'ok' ? data.applications.value : [];
  const drives = data.drives.status === 'ok' ? data.drives.value : [];
  const facts = data.clock.status === 'ok' ? data.clock.value.drives : [];
  const factsOf = (code: string) => facts.find((drive) => drive.driveCode === code);

  const draft = firstToEnd(
    applications.filter((item) => item.nextAction.kind === 'continue'),
    ({ driveCode }) =>
      (factsOf(driveCode) ?? drives.find((drive) => drive.driveCode === driveCode))?.closesAt,
  );
  if (draft !== undefined) return { kind: 'draft', driveCode: draft.driveCode };

  if (data.profile.status === 'ok' && data.profile.value.firstMissing !== null) {
    return { kind: 'profile', section: data.profile.value.firstMissing };
  }

  const edits = applications.flatMap(({ driveCode, nextAction }) =>
    nextAction.kind === 'download' && nextAction.edit !== undefined
      ? [{ driveCode, href: nextAction.edit }]
      : [],
  );
  const edit = firstToEnd(edits, ({ driveCode }) => factsOf(driveCode)?.editWindow?.closesAt);
  if (edit !== undefined) return { kind: 'edit', href: edit.href };

  if (data.applications.status === 'failed') return { kind: 'none' };
  // The drives are in the order of their last date.
  const start = drives.find(
    (drive) => drive.canStart && !applications.some((item) => item.driveCode === drive.driveCode),
  );
  return start === undefined ? { kind: 'adverts' } : { kind: 'start', driveCode: start.driveCode };
}
