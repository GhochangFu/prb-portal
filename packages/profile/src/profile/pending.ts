// The sections that are complete for the start rule but miss a value that the final submit needs
// (rule D5, planner decision P7). `personal` is pending when its start rule is met and the marital
// status is not set. `education` is pending when its start rule is met and 1 or more items have
// neither marks nor a grade. The order is `personal`, then `education`. A section that is not in
// completeSections is never pending: the start rule shows it as not complete.
//
// R1-142: `personal` is also pending for the category OBC with no OBC community (a profile from
// before R1-142).
import { OBC_CATEGORY } from '../rules/obc-communities.js';

export function pendingSectionsOf(input: {
  completeSections: readonly string[];
  maritalStatus: string | null;
  category: string | null;
  obcCommunity: string | null;
  education: readonly { marks: number | null; grade: string | null }[];
}): ('personal' | 'education')[] {
  const pending: ('personal' | 'education')[] = [];
  if (
    input.completeSections.includes('personal') &&
    (input.maritalStatus === null ||
      (input.category === OBC_CATEGORY && input.obcCommunity === null))
  ) {
    pending.push('personal');
  }
  if (
    input.completeSections.includes('education') &&
    input.education.some((item) => item.marks === null && item.grade === null)
  ) {
    pending.push('education');
  }
  return pending;
}
