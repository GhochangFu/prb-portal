// The missing profile sections of a 409 profile_incomplete body of the candidate group (R1-14 item
// gate): the server read of the draft and the save of a section in the browser use it.
import type { ProfileSection } from '@prb/eligibility';

const PROFILE_SECTIONS: readonly ProfileSection[] = [
  'personal',
  'address',
  'education',
  'languages',
];

/** The known profile sections of the body, in their order; a body with no list gives []. */
export function missingSectionsOf(body: Readonly<Record<string, unknown>>): ProfileSection[] {
  const list: unknown = body.missingSections;
  if (!Array.isArray(list)) return [];
  return PROFILE_SECTIONS.filter((section) => list.includes(section));
}
